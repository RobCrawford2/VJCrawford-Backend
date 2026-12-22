/** Matters: moving stages, stage sign-off requests and the pre-exchange review. */
const { addStageTasks } = require("../../utils/stageTasks");
const asyncHandler = require("../../utils/asyncHandler");
const { pool, query } = require("../../db");
const { ukToday } = require("../../utils/dates");
const { assertCanSignOff, assertMatterVisible, badStage, blockedResponse, canSignOff, firmRequiresSignoff, logActivity, matterStages, router, stageBlockers } = require("./shared");

// -----------------------------------------------------------------------
// Pre-exchange review: confirmed by the fee earner or their supervisor, in
// their own name (it unlocks exchange, so it can't be typed in for someone).
// -----------------------------------------------------------------------
router.post(
  "/:id/pre-exchange-review/confirm",
  asyncHandler(async (req, res) => {
    if (!(await assertMatterVisible(req, res, req.params.id))) return;
    if (!(await assertCanSignOff(req, res, req.params.id, "confirm the pre-exchange review"))) return;
    const r = await query(
      `UPDATE matters SET pre_exchange_confirmed_by = $2, pre_exchange_confirmed_date = $3 WHERE id = $1 RETURNING pre_exchange_confirmed_by, pre_exchange_confirmed_date`,
      [req.params.id, req.user.name, ukToday()]
    );
    await logActivity({ query }, req.params.id, req.user.id, "note", `Pre-exchange review confirmed by ${req.user.name}`);
    res.json(r.rows[0]);
  })
);

router.post(
  "/:id/pre-exchange-review/reset",
  asyncHandler(async (req, res) => {
    if (!(await assertMatterVisible(req, res, req.params.id))) return;
    if (!(await assertCanSignOff(req, res, req.params.id, "reset the pre-exchange review"))) return;
    await query(`UPDATE matters SET pre_exchange_confirmed_by = NULL, pre_exchange_confirmed_date = NULL WHERE id = $1`, [req.params.id]);
    await logActivity({ query }, req.params.id, req.user.id, "note", "Pre-exchange review reset — re-confirmation required");
    res.status(204).send();
  })
);

// -----------------------------------------------------------------------
// POST /matters/:id/stage — move the stage tracker
// -----------------------------------------------------------------------

router.post(
  "/:id/stage",
  asyncHandler(async (req, res) => {
    if (!(await assertMatterVisible(req, res, req.params.id))) return;
    const { stageIndex } = req.body;
    const { stages } = await matterStages({ query }, req.params.id);
    if (typeof stageIndex !== "number" || stageIndex < 0 || stageIndex >= stages.length) return badStage(res, stages);

    const blockers = await stageBlockers({ query }, req.user.firmId, req.params.id, stageIndex);
    if (blockers.reasons.length) return blockedResponse(res, blockers);

    if ((await firmRequiresSignoff(req.user.firmId)) && !(await canSignOff(req.user, req.params.id))) {
      return res.status(403).json({
        error: "Moving this matter to another stage needs the fee earner's sign-off. Send a sign-off request instead.",
        needsSignoff: true,
      });
    }

    const result = await query(
      `UPDATE matters SET current_stage_index = $1 WHERE id = $2 RETURNING *`,
      [stageIndex, req.params.id]
    );
    if (!result.rows.length) return res.status(404).json({ error: "Matter not found." });

    // A direct move by the fee earner / supervisor supersedes any waiting request.
    await query(
      `UPDATE stage_requests SET status = 'withdrawn', decided_by = $2, decided_at = now(),
         decision_note = 'Superseded by a direct stage change'
       WHERE matter_id = $1 AND status = 'pending'`,
      [req.params.id, req.user.id]
    );
    await query(
      `INSERT INTO activity_log (matter_id, user_id, type, text) VALUES ($1,$2,'stage',$3)`,
      [req.params.id, req.user.id, `Moved to ${stages[stageIndex]}`]
    );
    await addStageTasks({ query }, req.params.id, req.user.id, stageIndex);
    res.json(result.rows[0]);
  })
);

// -----------------------------------------------------------------------
// Stage sign-off requests
// -----------------------------------------------------------------------

/** Ask for sign-off to move the matter to another stage. Replaces any request already waiting. */
router.post(
  "/:id/stage-requests",
  asyncHandler(async (req, res) => {
    if (!(await assertMatterVisible(req, res, req.params.id))) return;
    const { stageIndex, note = "" } = req.body;
    const { stages } = await matterStages({ query }, req.params.id);
    if (typeof stageIndex !== "number" || stageIndex < 0 || stageIndex >= stages.length) return badStage(res, stages);
    const client_ = await pool.connect();
    try {
      await client_.query("BEGIN");
      const matter = (await client_.query(`SELECT current_stage_index FROM matters WHERE id = $1 FOR UPDATE`, [req.params.id])).rows[0];
      if (matter.current_stage_index === stageIndex) {
        await client_.query("ROLLBACK");
        return res.status(400).json({ error: "The matter is already at that stage." });
      }
      const blockers = await stageBlockers(client_, req.user.firmId, req.params.id, stageIndex);
      if (blockers.reasons.length) {
        await client_.query("ROLLBACK");
        return blockedResponse(res, blockers);
      }
      await client_.query(
        `UPDATE stage_requests SET status = 'withdrawn', decided_by = $2, decided_at = now(), decision_note = 'Replaced by a new request'
         WHERE matter_id = $1 AND status = 'pending'`,
        [req.params.id, req.user.id]
      );
      const created = await client_.query(
        `INSERT INTO stage_requests (matter_id, from_stage, to_stage, note, requested_by) VALUES ($1,$2,$3,$4,$5) RETURNING *`,
        [req.params.id, matter.current_stage_index, stageIndex, String(note).trim(), req.user.id]
      );
      await logActivity(client_, req.params.id, req.user.id, "signoff",
        `Sign-off requested to move to ${stages[stageIndex]}${String(note).trim() ? ` — ${String(note).trim()}` : ""}`);
      await client_.query("COMMIT");
      res.status(201).json(created.rows[0]);
    } catch (err) {
      await client_.query("ROLLBACK");
      throw err;
    } finally {
      client_.release();
    }
  })
);

/** Approve (moves the stage) or decline a waiting request. The matter's fee earner or their supervisor only. */
router.post(
  "/:id/stage-requests/:requestId/decision",
  asyncHandler(async (req, res) => {
    if (!(await assertMatterVisible(req, res, req.params.id))) return;
    const { approve, note = "" } = req.body;
    if (typeof approve !== "boolean") return res.status(400).json({ error: "approve must be true or false." });
    if (!approve && !String(note).trim()) return res.status(400).json({ error: "Please give a reason for declining." });
    if (!(await canSignOff(req.user, req.params.id))) {
      return res.status(403).json({ error: "Only the matter's fee earner (or their supervisor) can sign off stage moves." });
    }

    const client_ = await pool.connect();
    try {
      await client_.query("BEGIN");
      const request = (await client_.query(
        `SELECT * FROM stage_requests WHERE id = $1 AND matter_id = $2 FOR UPDATE`,
        [req.params.requestId, req.params.id]
      )).rows[0];
      if (!request) {
        await client_.query("ROLLBACK");
        return res.status(404).json({ error: "Sign-off request not found." });
      }
      if (request.status !== "pending") {
        await client_.query("ROLLBACK");
        return res.status(409).json({ error: "That request has already been dealt with." });
      }
      if (request.requested_by === req.user.id) {
        await client_.query("ROLLBACK");
        return res.status(403).json({ error: "You can't sign off your own request." });
      }

      await client_.query(
        `UPDATE stage_requests SET status = $1, decided_by = $2, decided_at = now(), decision_note = $3 WHERE id = $4`,
        [approve ? "approved" : "declined", req.user.id, String(note).trim(), request.id]
      );
      const stageName = (await matterStages(client_, req.params.id)).stages[request.to_stage];
      if (approve) {
        const blockers = await stageBlockers(client_, req.user.firmId, req.params.id, request.to_stage);
        if (blockers.reasons.length) {
          await client_.query("ROLLBACK");
          return blockedResponse(res, blockers);
        }
        await client_.query(`UPDATE matters SET current_stage_index = $1 WHERE id = $2`, [request.to_stage, req.params.id]);
        await logActivity(client_, req.params.id, req.user.id, "stage", `Moved to ${stageName}`);
        await logActivity(client_, req.params.id, req.user.id, "signoff",
          `Move to ${stageName} signed off by ${req.user.name}${String(note).trim() ? ` — ${String(note).trim()}` : ""}`);
      } else {
        await logActivity(client_, req.params.id, req.user.id, "signoff",
          `Move to ${stageName} declined by ${req.user.name} — ${String(note).trim()}`);
      }
      await client_.query("COMMIT");
      if (approve) await addStageTasks({ query }, req.params.id, req.user.id, request.to_stage);
      res.json({ status: approve ? "approved" : "declined" });
    } catch (err) {
      await client_.query("ROLLBACK");
      throw err;
    } finally {
      client_.release();
    }
  })
);

/** The requester withdraws their own waiting request. */
router.delete(
  "/:id/stage-requests/:requestId",
  asyncHandler(async (req, res) => {
    if (!(await assertMatterVisible(req, res, req.params.id))) return;
    const result = await query(
      `UPDATE stage_requests SET status = 'withdrawn', decided_by = $3, decided_at = now(), decision_note = 'Withdrawn by requester'
       WHERE id = $1 AND matter_id = $2 AND status = 'pending' AND requested_by = $3 RETURNING to_stage`,
      [req.params.requestId, req.params.id, req.user.id]
    );
    if (!result.rows.length) return res.status(404).json({ error: "No waiting request of yours to withdraw." });
    await query(`INSERT INTO activity_log (matter_id, user_id, type, text) VALUES ($1,$2,'signoff',$3)`,
      [req.params.id, req.user.id, `Sign-off request to move to ${(await matterStages({ query }, req.params.id)).stages[result.rows[0].to_stage]} withdrawn`]);
    res.status(204).send();
  })
);
