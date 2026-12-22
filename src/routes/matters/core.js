/** Matters: the list, opening and creating files, importing, the home-screen feeds, editing a file's details, linked files, clients and parties. */
const { AREA_BY_KEY, CLOSED_INDEX_SQL, FUNDING_TYPES, stagesFor } = require("../../config/areas");
const { CLOSED_INDEX, STAGE_NAMES } = require("../../utils/stages");
const { TEMPLATE_LIST } = require("../../reports/letters");
const { addStageTasks } = require("../../utils/stageTasks");
const asyncHandler = require("../../utils/asyncHandler");
const { canUseDepartment, matterVisibilityClause } = require("../../utils/permissions");
const { checkClient, createClient, findVisibleClient } = require("../clients");
const { conflictCheck, countMatches, summariseCheck } = require("../../utils/conflicts");
const { ensureFolders } = require("../folders");
const { findConflict } = require("../../utils/editConflicts");
const { matterQuality } = require("../../services/quality");
const { pool, query } = require("../../db");
const { requireRole } = require("../../middleware/auth");
const { ukToday } = require("../../utils/dates");
const { validateRows } = require("../../utils/matterImport");
const { EXTRA_CREATE_FIELDS, JSON_FIELDS, MAX_IMPORT_ROWS, PATCHABLE_FIELDS, SIGNOFF_CLAUSE, TENURES, assertMatterVisible, blankToNull, canReassign, checkTeamMember, formatReference, loadMatterDetail, logActivity, matterStages, nextReferenceNumber, router } = require("./shared");

// -----------------------------------------------------------------------
// GET /matters — paginated, filtered list
// -----------------------------------------------------------------------
router.get(
  "/",
  asyncHandler(async (req, res) => {
    const {
      limit = 20,
      offset = 0,
      type,
      department,
      showClosed = "true",
      feeEarnerId,
      search,
    } = req.query;

    const pageSize = Math.min(parseInt(limit, 10) || 20, 100); // hard ceiling so a client can't request the whole table at once
    const pageOffset = Math.max(parseInt(offset, 10) || 0, 0);

    const conditions = ["m.firm_id = $1"];
    const params = [req.user.firmId];

    const visibility = matterVisibilityClause(req.user, params.length + 1);
    if (visibility.clause) {
      conditions.push(visibility.clause.replace(/^AND /, ""));
      params.push(...visibility.params);
    }

    if (type && type !== "All") {
      params.push(type);
      conditions.push(`m.type = $${params.length}`);
    }
    if (department && department !== "All") {
      params.push(department);
      conditions.push(`m.department = $${params.length}`);
    }
    if (showClosed === "false") {
      conditions.push(`m.current_stage_index < ${CLOSED_INDEX_SQL}`);
    }
    if (feeEarnerId) {
      params.push(feeEarnerId);
      conditions.push(`m.fee_earner_id = $${params.length}`);
    }
    if (search && search.trim()) {
      params.push(search.trim());
      conditions.push(
        `to_tsvector('english', coalesce(m.address,'') || ' ' || coalesce(m.client,'') || ' ' || coalesce(m.reference,'')) @@ plainto_tsquery('english', $${params.length})`
      );
    }

    const whereClause = conditions.join(" AND ");

    const [rows, count] = await Promise.all([
      query(
        `SELECT m.*, fe.name AS fee_earner_name,
                (SELECT max(a.occurred_at) FROM activity_log a WHERE a.matter_id = m.id) AS last_activity_at
         FROM matters m LEFT JOIN users fe ON fe.id = m.fee_earner_id
         WHERE ${whereClause}
         ORDER BY m.updated_at DESC
         LIMIT ${pageSize} OFFSET ${pageOffset}`,
        params
      ),
      query(`SELECT count(*) FROM matters m WHERE ${whereClause}`, params),
    ]);

    res.json({
      matters: rows.rows,
      pagination: {
        total: parseInt(count.rows[0].count, 10),
        limit: pageSize,
        offset: pageOffset,
      },
    });
  })
);

// -----------------------------------------------------------------------
// POST /matters — create
// -----------------------------------------------------------------------
router.post(
  "/",
  asyncHandler(async (req, res) => {
    const { address, client, type, price, feeEarnerId, supervisorId, otherSideSolicitor, otherSideSolicitorEmail, estateAgent, lender, targetExchange, targetCompletion, mortgageOfferExpiry } = req.body;

    const department = req.body.department || "conveyancing";
    const area = AREA_BY_KEY[department];
    if (!address || !client || !type) {
      return res.status(400).json({ error: "address, client and type are required." });
    }
    if (!area) return res.status(400).json({ error: "Unknown department." });
    const funding = req.body.funding || area.defaultFunding;
    if (!FUNDING_TYPES.includes(funding)) return res.status(400).json({ error: `funding must be one of: ${FUNDING_TYPES.join(", ")}.` });
    if (!area.types.includes(type)) {
      return res.status(400).json({ error: `type must be one of: ${area.types.join(", ")}.` });
    }
    const firmHas = await query(`SELECT 1 FROM firm_departments WHERE firm_id = $1 AND department = $2`, [req.user.firmId, department]);
    if (!firmHas.rows.length) return res.status(400).json({ error: `The firm doesn't have a ${area.name} department switched on.` });
    if (!canUseDepartment(req.user, department)) {
      return res.status(403).json({ error: `You don't have access to the ${area.name} department.` });
    }
    if (req.body.tenure && !TENURES.includes(req.body.tenure)) {
      return res.status(400).json({ error: `tenure must be one of: ${TENURES.join(", ")}.` });
    }

    // Client records: existing ones chosen, new ones to add, or (older
    // callers) one made from the matter's own client details.
    const clientIds = Array.isArray(req.body.clientIds) ? [...new Set(req.body.clientIds)] : [];
    const newClients = Array.isArray(req.body.newClients) ? req.body.newClients : [];
    const parties = (Array.isArray(req.body.parties) ? req.body.parties : []).filter((p) => p && String(p.name || "").trim());
    for (const nc of newClients) {
      const problem = checkClient(nc || {});
      if (problem) return res.status(400).json({ error: problem });
    }
    if (parties.some((p) => !String(p.role || "").trim())) return res.status(400).json({ error: "Each other party needs a role (e.g. Other side)." });
    const existingClients = [];
    for (const id of clientIds) {
      const found = await findVisibleClient(req.user, id);
      if (!found) return res.status(400).json({ error: "One of the chosen clients wasn't found." });
      existingClients.push(found);
    }
    const autoClient = !existingClients.length && !newClients.length
      ? { name: client, address: req.body.clientAddress, email: req.body.clientEmail, phone: req.body.clientPhone, salutation: req.body.clientSalutation }
      : null;

    // Conflict check, run here so what's recorded doesn't depend on the screen.
    const checkNames = [...existingClients.map((c) => c.name), ...newClients.map((c) => c.name), ...(autoClient ? [client] : []), ...parties.map((p) => p.name)];
    const conflicts = await conflictCheck({ query }, req.user, checkNames, { excludeClientIds: clientIds });
    const conflictNote = String(req.body.conflictReview?.note || "").trim();
    if (req.body.conflictReview && countMatches(conflicts) && !conflictNote) {
      return res.status(400).json({ error: "The conflict check found possible matches. Review them and note why there's no conflict before opening the matter.", conflicts });
    }

    // Reference generation: CV-<year>-<next number for the firm>. Two staff
    // opening a matter at the same instant could pick the same number; the
    // unique (firm_id, reference) constraint turns that into a 409 retry
    // rather than a duplicate.
    for (const [id, label] of [[feeEarnerId, "fee earner"], [supervisorId, "supervisor"]]) {
      const problem = await checkTeamMember({ query }, req.user.firmId, id, department, label);
      if (problem) return res.status(400).json({ error: problem });
    }

    const year = new Date().getFullYear();
    const client_ = await pool.connect();
    try {
      await client_.query("BEGIN");
      // Same lock as the import, so two matters opened at once can't take the same number.
      await client_.query(`SELECT pg_advisory_xact_lock(hashtext($1))`, [`matter-refs:${req.user.firmId}`]);
      const reference = formatReference(year, await nextReferenceNumber(client_, req.user.firmId, year, area.prefix), area.prefix);
      const result = await client_.query(
        `INSERT INTO matters (
           firm_id, reference, address, client, type, price, fee_earner_id, supervisor_id,
           other_side_solicitor, other_side_solicitor_email, estate_agent, lender,
           date_instructed, target_exchange, target_completion, mortgage_offer_expiry, department, funding, fee_estimate
         ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12, CURRENT_DATE, $13,$14,$15,$16,$17,$18)
         RETURNING *`,
        [req.user.firmId, reference, address, client, type, price || null, feeEarnerId || null, supervisorId || null,
         otherSideSolicitor || null, otherSideSolicitorEmail || null, estateAgent || null, lender || null,
         targetExchange || null, targetCompletion || null, mortgageOfferExpiry || null, department,
         funding, req.body.feeEstimate === "" || req.body.feeEstimate === undefined ? null : req.body.feeEstimate]
      );
      let matter = result.rows[0];
      const extras = EXTRA_CREATE_FIELDS.filter((k) => req.body[k] !== undefined && req.body[k] !== "");
      if (extras.length) {
        const updated = await client_.query(
          `UPDATE matters SET ${extras.map((k, i) => `${PATCHABLE_FIELDS[k]} = $${i + 1}`).join(", ")}
           WHERE id = $${extras.length + 1} RETURNING *`,
          [...extras.map((k) => req.body[k]), matter.id]
        );
        matter = updated.rows[0];
      }
      await logActivity(client_, matter.id, req.user.id, "stage", "Matter opened at Instructed");

      const linkIds = [...clientIds];
      for (const nc of [...newClients, ...(autoClient ? [autoClient] : [])]) linkIds.push((await createClient(client_, req.user, nc)).id);
      for (const id of linkIds) {
        await client_.query(`INSERT INTO matter_clients (matter_id, client_id) VALUES ($1, $2) ON CONFLICT DO NOTHING`, [matter.id, id]);
      }
      for (const p of parties) {
        await client_.query(`INSERT INTO matter_parties (matter_id, name, role, notes) VALUES ($1,$2,$3,$4)`,
          [matter.id, String(p.name).trim(), String(p.role).trim(), p.notes || null]);
      }
      await client_.query(
        `UPDATE matters SET conflict_checked_by = $2, conflict_checked_at = now(), conflict_check_note = $3 WHERE id = $1`,
        [matter.id, req.user.id, conflictNote || null]
      );
      await logActivity(client_, matter.id, req.user.id, "note", `${summariseCheck(conflicts)}${conflictNote ? ` — reviewed: ${conflictNote}` : ""}`);
      await client_.query("COMMIT");
      await addStageTasks({ query }, matter.id, req.user.id, matter.current_stage_index);
      res.status(201).json(matter);
    } catch (err) {
      await client_.query("ROLLBACK");
      throw err;
    } finally {
      client_.release();
    }
  })
);

router.post(
  "/import",
  requireRole("admin"),
  asyncHandler(async (req, res) => {
    const { rows, dryRun = true } = req.body;
    if (!Array.isArray(rows) || !rows.length) {
      return res.status(400).json({ error: "The file has no rows to import." });
    }
    if (rows.length > MAX_IMPORT_ROWS) {
      return res.status(400).json({ error: `Import at most ${MAX_IMPORT_ROWS} rows at a time — split the file and import each part.` });
    }
    if (!rows.every((r) => r && typeof r === "object" && !Array.isArray(r))) {
      return res.status(400).json({ error: "Rows must be objects keyed by column header." });
    }

    const [users, refs] = await Promise.all([
      query(`SELECT id, name, email, active FROM users WHERE firm_id = $1`, [req.user.firmId]),
      query(`SELECT lower(reference) AS reference FROM matters WHERE firm_id = $1`, [req.user.firmId]),
    ]);
    const { matters, errors, ignoredHeaders } = validateRows(rows, {
      users: users.rows,
      existingReferences: new Set(refs.rows.map((r) => r.reference)),
    });

    const summary = { valid: matters.length, errors, ignoredHeaders };
    if (dryRun) return res.json(summary);
    if (errors.length) return res.status(400).json({ error: "Some rows have problems — nothing was imported.", ...summary });
    if (!matters.length) return res.status(400).json({ error: "The file has no rows to import." });

    const client_ = await pool.connect();
    try {
      await client_.query("BEGIN");
      // Serialise imports/new-matter numbering for this firm within the transaction.
      await client_.query(`SELECT pg_advisory_xact_lock(hashtext($1))`, [`matter-refs:${req.user.firmId}`]);
      const year = new Date().getFullYear();
      let next = await nextReferenceNumber(client_, req.user.firmId, year);

      for (const m of matters) {
        const reference = m.reference || formatReference(year, next++);
        const result = await client_.query(
          `INSERT INTO matters (
             firm_id, reference, address, client, type, price, current_stage_index,
             fee_earner_id, supervisor_id, other_side_solicitor, other_side_solicitor_email,
             estate_agent, lender, date_instructed, target_exchange, target_completion,
             actual_exchange, actual_completion, mortgage_offer_expiry, notes,
             client_address, client_email, client_phone, client_salutation, tenure, title_number,
             registered_proprietor, lease_term, ground_rent, service_charge, deposit, sdlt, mortgage_conditions, funding
           ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13, coalesce($14::date, CURRENT_DATE),$15,$16,$17,$18,$19,$20,
                     $21,$22,$23,$24,$25,$26,$27,$28,$29,$30,$31,$32,$33, 'fixed_fee')
           RETURNING id`,
          [req.user.firmId, reference, m.address, m.client, m.type, m.price ?? null, m.stage,
           m.feeEarnerId || null, m.supervisorId || null, m.otherSideSolicitor || null, m.otherSideSolicitorEmail || null,
           m.estateAgent || null, m.lender || null, m.dateInstructed || null, m.targetExchange || null, m.targetCompletion || null,
           m.actualExchange || null, m.actualCompletion || null, m.mortgageOfferExpiry || null, m.notes || "",
           m.clientAddress || null, m.clientEmail || null, m.clientPhone || null, m.clientSalutation || null, m.tenure || null,
           m.titleNumber || null, m.registeredProprietor || null, m.leaseTerm || null, m.groundRent || null,
           m.serviceCharge || null, m.deposit ?? null, m.sdlt ?? null, m.mortgageConditions || null]
        );
        await logActivity(client_, result.rows[0].id, req.user.id, "stage", `Matter imported at ${STAGE_NAMES[m.stage]}`);
      }
      await client_.query("COMMIT");
      res.status(201).json({ imported: matters.length });
    } catch (err) {
      await client_.query("ROLLBACK");
      throw err;
    } finally {
      client_.release();
    }
  })
);

// -----------------------------------------------------------------------
// GET /matters/upcoming?days=7 — exchanges and completions due soon (or
// overdue), with what's still outstanding on each. Powers "This week".
// -----------------------------------------------------------------------
router.get(
  "/upcoming",
  asyncHandler(async (req, res) => {
    const days = Math.min(Math.max(parseInt(req.query.days, 10) || 7, 1), 60);
    const params = [req.user.firmId, days];
    const visibility = matterVisibilityClause(req.user, 3);
    params.push(...visibility.params);
    const result = await query(
      `SELECT m.id, m.reference, m.address, m.client, m.type, m.current_stage_index, m.lender,
              fe.name AS fee_earner_name,
              to_char(m.target_exchange, 'YYYY-MM-DD') AS target_exchange,
              to_char(m.target_completion, 'YYYY-MM-DD') AS target_completion,
              to_char(m.actual_exchange, 'YYYY-MM-DD') AS actual_exchange,
              to_char(m.mortgage_offer_expiry, 'YYYY-MM-DD') AS mortgage_offer_expiry,
              (m.pre_exchange_confirmed_by IS NOT NULL AND m.pre_exchange_confirmed_by <> '') AS pre_exchange_confirmed,
              (m.deposit_received_date IS NOT NULL) AS deposit_received,
              (SELECT status FROM client_bank_details b WHERE b.matter_id = m.id AND b.status <> 'superseded' LIMIT 1) AS bank_details_status,
              (SELECT count(*) FROM tasks t WHERE t.matter_id = m.id AND t.status = 'Open')::int AS open_tasks,
              (SELECT count(*) FROM enquiries q WHERE q.matter_id = m.id AND q.status <> 'Answered')::int AS open_enquiries,
              (SELECT count(*) FROM searches x WHERE x.matter_id = m.id AND x.date_received IS NULL)::int AS searches_awaited
       FROM matters m LEFT JOIN users fe ON fe.id = m.fee_earner_id
       WHERE m.firm_id = $1 ${visibility.clause}
         AND m.department = 'conveyancing'
         AND m.current_stage_index < ${CLOSED_INDEX}
         AND (
           (m.actual_exchange IS NULL AND m.target_exchange <= CURRENT_DATE + $2::int)
           OR (m.actual_completion IS NULL AND m.target_completion <= CURRENT_DATE + $2::int)
         )
       ORDER BY LEAST(
         CASE WHEN m.actual_exchange IS NULL THEN m.target_exchange END,
         CASE WHEN m.actual_completion IS NULL THEN m.target_completion END
       ) ASC
       LIMIT 200`,
      params
    );
    res.json({ today: ukToday(), days, matters: result.rows });
  })
);

// -----------------------------------------------------------------------
// GET /matters/sign-offs/pending — requests waiting for this user's sign-off
// -----------------------------------------------------------------------
router.get(
  "/sign-offs/pending",
  asyncHandler(async (req, res) => {
    const signoffVisibility = matterVisibilityClause(req.user, 4);
    const result = await query(
      `SELECT r.id, r.matter_id, r.from_stage, r.to_stage, r.note, r.requested_at,
              rq.name AS requested_by_name, m.reference, m.address, m.client, m.department, m.type
       FROM stage_requests r
       JOIN matters m ON m.id = r.matter_id
       LEFT JOIN users fe ON fe.id = m.fee_earner_id
       LEFT JOIN users rq ON rq.id = r.requested_by
       WHERE r.status = 'pending' AND m.firm_id = $1 AND r.requested_by IS DISTINCT FROM $3
         AND ${SIGNOFF_CLAUSE(2)} ${signoffVisibility.clause}
       ORDER BY r.requested_at ASC`,
      [req.user.firmId, req.user.role, req.user.id, ...signoffVisibility.params]
    );
    res.json(result.rows.map((r) => {
      const names = stagesFor(r.department, r.type);
      return { ...r, to_stage_name: names[r.to_stage], from_stage_name: names[r.from_stage] };
    }));
  })
);

// GET /matters/document-templates — letters and statements we can draft (before /:id)
router.get("/document-templates", (req, res) => res.json(TEMPLATE_LIST));

// -----------------------------------------------------------------------
// GET /matters/:id — full detail
// -----------------------------------------------------------------------
router.get(
  "/:id",
  asyncHandler(async (req, res) => {
    // One read for the matter (if the user can see it), the firm's settings and whether
    // the user can sign off on it, instead of a separate query for each.
    const visibility = matterVisibilityClause(req.user, 5);
    const head = (await query(
      `SELECT m.*, ${SIGNOFF_CLAUSE(3)} AS can_sign_off,
              f.require_stage_signoff, f.file_review_months, f.cqs_training_months, f.require_other_side_check
       FROM matters m LEFT JOIN users fe ON fe.id = m.fee_earner_id JOIN firms f ON f.id = m.firm_id
       WHERE m.id = $1 AND m.firm_id = $2 ${visibility.clause}`,
      [req.params.id, req.user.firmId, req.user.role, req.user.id, ...visibility.params]
    )).rows[0];
    if (!head) return res.status(404).json({ error: "Matter not found." });
    const { can_sign_off: canSign, require_stage_signoff: requireSignoff, file_review_months, cqs_training_months, require_other_side_check, ...row } = head;
    // First opening only: set up the standard folders and this stage's tasks (then re-read).
    const needsSetup = !row.folders_ready || !(row.task_stages_added || []).includes(row.current_stage_index);
    if (needsSetup) {
      await ensureFolders({ query }, req.params.id, row);
      await addStageTasks({ query }, req.params.id, req.user.id, null, row);
    }
    const fresh = needsSetup ? null : row;
    const [detail, pending, quality] = await Promise.all([
      loadMatterDetail(req.params.id, req.user, fresh),
      query(
        `SELECT r.*, u.name AS requested_by_name FROM stage_requests r LEFT JOIN users u ON u.id = r.requested_by
         WHERE r.matter_id = $1 AND r.status = 'pending'`,
        [req.params.id]
      ),
      matterQuality(req.user, row, { file_review_months, cqs_training_months, require_other_side_check }),
    ]);
    if (!detail) return res.status(404).json({ error: "Matter not found." });
    res.json({
      ...detail,
      pendingStageRequest: pending.rows[0] || null,
      canSignOffStages: canSign,
      canReassign: req.user.role === "admin" || (req.user.role === "supervisor" && canSign),
      stageMovesNeedSignoff: (requireSignoff ?? true) && !canSign,
      quality,
    });
  })
);

router.patch(
  "/:id",
  asyncHandler(async (req, res) => {
    if (!(await assertMatterVisible(req, res, req.params.id))) return;

    const setClauses = [];
    const params = [];
    if (req.body.tenure && !TENURES.includes(req.body.tenure)) {
      return res.status(400).json({ error: `tenure must be one of: ${TENURES.join(", ")}.` });
    }
    if (req.body.funding !== undefined && !FUNDING_TYPES.includes(req.body.funding)) {
      return res.status(400).json({ error: `funding must be one of: ${FUNDING_TYPES.join(", ")}.` });
    }
    if (req.body.feeEstimate !== undefined && req.body.feeEstimate !== "" && req.body.feeEstimate !== null && !(Number(req.body.feeEstimate) >= 0)) {
      return res.status(400).json({ error: "The estimate must be £0 or more." });
    }
    if (req.body.feeEarnerId !== undefined || req.body.supervisorId !== undefined) {
      // Changing who is responsible for a file is for an admin or the supervisor, not the file's own team.
      const team = (await query(`SELECT fee_earner_id, supervisor_id FROM matters WHERE id = $1`, [req.params.id])).rows[0];
      const changing = (req.body.feeEarnerId !== undefined && (req.body.feeEarnerId || null) !== team.fee_earner_id)
        || (req.body.supervisorId !== undefined && (req.body.supervisorId || null) !== team.supervisor_id);
      if (changing && !(await canReassign(req.user, req.params.id))) {
        return res.status(403).json({ error: "Only an admin or the matter's supervisor can change its fee earner or supervisor." });
      }
      const { department } = await matterStages({ query }, req.params.id);
      for (const [key, label] of [["feeEarnerId", "fee earner"], ["supervisorId", "supervisor"]]) {
        if (req.body[key] === undefined) continue;
        const problem = await checkTeamMember({ query }, req.user.firmId, req.body[key], department, label);
        if (problem) return res.status(400).json({ error: problem });
      }
    }
    if (req.body.type !== undefined) {
      const { department, type, current_stage_index: idx, stages: before } = await matterStages({ query }, req.params.id);
      const types = AREA_BY_KEY[department].types;
      if (!types.includes(req.body.type)) return res.status(400).json({ error: `type must be one of: ${types.join(", ")}.` });
      // Types can have different stages (e.g. a will vs probate): keep a closed matter closed, and the rest in range.
      const after = stagesFor(department, req.body.type);
      if (req.body.type !== type && after !== before) {
        const next = idx >= before.length - 1 ? after.length - 1 : Math.min(idx, after.length - 2);
        params.push(next);
        setClauses.push(`current_stage_index = $${params.length}`);
      }
    }
    if (req.body.costs !== undefined) {
      const ok = Array.isArray(req.body.costs) && req.body.costs.length <= 50 && req.body.costs.every((c) =>
        c && typeof c.description === "string" && c.description.trim() && Number.isFinite(Number(c.amount)) && Number(c.amount) >= 0);
      if (!ok) return res.status(400).json({ error: "Each cost needs a description and an amount of £0 or more." });
      req.body.costs = req.body.costs.map((c) => ({ description: c.description.trim(), amount: Math.round(Number(c.amount) * 100) / 100, vat: !!c.vat }));
    }
    if (req.body.sdltBuyerType && !["standard", "first_time", "additional"].includes(req.body.sdltBuyerType)) {
      return res.status(400).json({ error: "sdltBuyerType must be standard, first_time or additional." });
    }
    if (req.body.expected) {
      // Someone else may have changed these fields since this person opened the file.
      const current = (await query(
        `SELECT m.*, u.name AS last_edited_by_name FROM matters m LEFT JOIN users u ON u.id = m.last_edited_by WHERE m.id = $1`,
        [req.params.id]
      )).rows[0];
      const conflict = findConflict(current, req.body, PATCHABLE_FIELDS);
      if (conflict) return res.status(409).json(conflict);
    }
    for (const [bodyKey, column] of Object.entries(PATCHABLE_FIELDS)) {
      if (bodyKey in req.body) {
        params.push(JSON_FIELDS.has(bodyKey) ? JSON.stringify(req.body[bodyKey]) : blankToNull(bodyKey, req.body[bodyKey]));
        setClauses.push(`${column} = $${params.length}`);
      }
    }
    if (!setClauses.length) return res.status(400).json({ error: "No recognised fields to update." });
    params.push(req.user.id);
    setClauses.push(`last_edited_by = $${params.length}`, "last_edited_at = now()");

    params.push(req.params.id);
    const result = await query(
      `UPDATE matters SET ${setClauses.join(", ")} WHERE id = $${params.length} RETURNING *`,
      params
    );
    if (!result.rows.length) return res.status(404).json({ error: "Matter not found." });

    await query(
      `INSERT INTO activity_log (matter_id, user_id, type, text) VALUES ($1,$2,'edit','Matter details updated')`,
      [req.params.id, req.user.id]
    );
    res.json(result.rows[0]);
  })
);

// -----------------------------------------------------------------------
// Chain / linked matters (reciprocal)
// -----------------------------------------------------------------------
router.put(
  "/:id/links/:linkedId",
  asyncHandler(async (req, res) => {
    if (!(await assertMatterVisible(req, res, req.params.id))) return;
    if (!(await assertMatterVisible(req, res, req.params.linkedId))) return;

    await query(
      `INSERT INTO matter_links (matter_id, linked_matter_id) VALUES ($1,$2), ($2,$1)
       ON CONFLICT DO NOTHING`,
      [req.params.id, req.params.linkedId]
    );
    res.status(204).send();
  })
);

router.delete(
  "/:id/links/:linkedId",
  asyncHandler(async (req, res) => {
    if (!(await assertMatterVisible(req, res, req.params.id))) return;
    await query(
      `DELETE FROM matter_links WHERE (matter_id = $1 AND linked_matter_id = $2) OR (matter_id = $2 AND linked_matter_id = $1)`,
      [req.params.id, req.params.linkedId]
    );
    res.status(204).send();
  })
);

// -----------------------------------------------------------------------
// Clients and other parties on a matter (each addition is conflict-checked)
// -----------------------------------------------------------------------
router.post(
  "/:id/clients",
  asyncHandler(async (req, res) => {
    if (!(await assertMatterVisible(req, res, req.params.id))) return;
    let target;
    if (req.body.clientId) {
      target = await findVisibleClient(req.user, req.body.clientId);
      if (!target) return res.status(404).json({ error: "Client not found." });
    } else {
      const problem = checkClient(req.body.newClient || {});
      if (problem) return res.status(400).json({ error: problem });
    }
    const name = target ? target.name : String(req.body.newClient.name).trim();
    const conflicts = await conflictCheck({ query }, req.user, [name], { excludeMatterId: req.params.id, excludeClientIds: target ? [target.id] : [] });
    if (!target) target = await createClient({ query }, req.user, req.body.newClient);
    await query(`INSERT INTO matter_clients (matter_id, client_id) VALUES ($1, $2) ON CONFLICT DO NOTHING`, [req.params.id, target.id]);
    await logActivity({ query }, req.params.id, req.user.id, "note", `Client ${target.name} added to the matter. ${summariseCheck(conflicts)}`);
    res.status(201).json({ client: target, conflicts });
  })
);

router.delete(
  "/:id/clients/:clientId",
  asyncHandler(async (req, res) => {
    if (!(await assertMatterVisible(req, res, req.params.id))) return;
    const linked = await query(`SELECT c.id, c.name FROM matter_clients mc JOIN clients c ON c.id = mc.client_id WHERE mc.matter_id = $1`, [req.params.id]);
    const row = linked.rows.find((r) => r.id === req.params.clientId);
    if (!row) return res.status(404).json({ error: "That client isn't on this matter." });
    if (linked.rows.length === 1) return res.status(400).json({ error: "A matter needs at least one client. Add the right client first, then remove this one." });
    await query(`DELETE FROM matter_clients WHERE matter_id = $1 AND client_id = $2`, [req.params.id, row.id]);
    await logActivity({ query }, req.params.id, req.user.id, "edit", `Client ${row.name} removed from the matter`);
    res.status(204).send();
  })
);

router.post(
  "/:id/parties",
  asyncHandler(async (req, res) => {
    if (!(await assertMatterVisible(req, res, req.params.id))) return;
    const name = String(req.body.name || "").trim();
    const role = String(req.body.role || "").trim();
    if (!name || !role) return res.status(400).json({ error: "Enter the party's name and their role." });
    const conflicts = await conflictCheck({ query }, req.user, [name], { excludeMatterId: req.params.id });
    const result = await query(
      `INSERT INTO matter_parties (matter_id, name, role, notes) VALUES ($1,$2,$3,$4) RETURNING *`,
      [req.params.id, name, role, req.body.notes || null]
    );
    await logActivity({ query }, req.params.id, req.user.id, "note", `${role} added: ${name}. ${summariseCheck(conflicts)}`);
    res.status(201).json({ party: result.rows[0], conflicts });
  })
);
