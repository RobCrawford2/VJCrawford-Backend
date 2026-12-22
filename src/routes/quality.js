/**
 * /quality — the records the Conveyancing Quality Scheme expects a firm to keep:
 * other side checks and file reviews on each matter; training, complaints,
 * policies and the risk register for the firm. See services/quality.js.
 */
const express = require("express");
const { query } = require("../db");
const asyncHandler = require("../utils/asyncHandler");
const { requireAuth } = require("../middleware/auth");
const { matterVisibilityClause } = require("../utils/permissions");
const q = require("../services/quality");

const router = express.Router();
router.use(requireAuth);

const sendError = (res, err) => {
  if (err.status) return res.status(err.status).json({ error: err.message });
  throw err;
};
const run = (fn) => asyncHandler(async (req, res) => {
  try { await fn(req, res); } catch (err) { sendError(res, err); }
});

/** The matter, if the user can see it (otherwise a 404 has been sent). */
async function visibleMatter(req, res, matterId) {
  const v = matterVisibilityClause(req.user, 3);
  const m = (await query(`SELECT m.* FROM matters m WHERE m.id = $1 AND m.firm_id = $2 ${v.clause}`, [matterId, req.user.firmId, ...v.params])).rows[0];
  if (!m) res.status(404).json({ error: "Matter not found." });
  return m || null;
}

/* Matter level ----------------------------------------------------------- */

router.get("/matters/:id", run(async (req, res) => {
  const m = await visibleMatter(req, res, req.params.id);
  if (m) res.json(await q.matterQuality(req.user, m));
}));

router.post("/matters/:id/other-side-check", run(async (req, res) => {
  const m = await visibleMatter(req, res, req.params.id);
  if (m) res.status(201).json(await q.recordOtherSideCheck(req.user, m, req.body));
}));

router.post("/matters/:id/file-reviews", run(async (req, res) => {
  const m = await visibleMatter(req, res, req.params.id);
  if (m) res.status(201).json(await q.recordFileReview(req.user, m, req.body));
}));

router.post("/matters/:id/file-reviews/:reviewId/actions-done", run(async (req, res) => {
  const m = await visibleMatter(req, res, req.params.id);
  if (m) res.json(await q.completeReviewActions(req.user, m, req.params.reviewId, req.body));
}));

/* Firm level ------------------------------------------------------------- */

router.get("/overview", run(async (req, res) => {
  const visibility = matterVisibilityClause(req.user, 2);
  const [settings, todo] = await Promise.all([q.firmQualitySettings(req.user.firmId), q.myToDos(req.user, visibility)]);
  res.json({
    settings: {
      fileReviewMonths: settings.file_review_months,
      cqsTrainingMonths: settings.cqs_training_months,
      requireOtherSideCheck: settings.require_other_side_check,
    },
    canManage: q.isManager(req.user),
    isAdmin: req.user.role === "admin",
    todo,
    complaintCategories: q.COMPLAINT_CATEGORIES,
  });
}));

router.patch("/settings", run(async (req, res) => {
  res.json(await q.updateQualitySettings(req.user, req.body));
}));

router.get("/file-reviews", run(async (req, res) => {
  res.json(await q.fileReviewList(req.user, matterVisibilityClause(req.user, 2)));
}));

router.get("/training", run(async (req, res) => {
  res.json(await q.trainingOverview(req.user));
}));

router.post("/training", run(async (req, res) => {
  res.status(201).json(await q.addTraining(req.user, req.body));
}));

router.delete("/training/:id", run(async (req, res) => {
  const row = (await query(`SELECT * FROM training_records WHERE id = $1 AND firm_id = $2`, [req.params.id, req.user.firmId])).rows[0];
  if (!row) return res.status(404).json({ error: "Not found." });
  if (!q.isManager(req.user) && row.created_by !== req.user.id) return res.status(403).json({ error: "Only whoever added it, a supervisor or an admin can delete it." });
  await query(`DELETE FROM training_records WHERE id = $1`, [row.id]);
  res.status(204).end();
}));

router.patch("/training/staff/:userId", run(async (req, res) => {
  if (!q.isManager(req.user)) return res.status(403).json({ error: "A supervisor or admin decides who needs CQS training." });
  if (typeof req.body.cqsTrainingRequired !== "boolean") return res.status(400).json({ error: "cqsTrainingRequired must be true or false." });
  const row = (await query(
    `UPDATE users SET cqs_training_required = $3 WHERE id = $1 AND firm_id = $2 RETURNING id`,
    [req.params.userId, req.user.firmId, req.body.cqsTrainingRequired]
  )).rows[0];
  if (!row) return res.status(404).json({ error: "Not found." });
  res.json({ ok: true });
}));

router.get("/complaints", run(async (req, res) => {
  res.json(await q.listComplaints(req.user));
}));

router.post("/complaints", run(async (req, res) => {
  let matter = null;
  if (req.body.matterId) {
    matter = await visibleMatter(req, res, req.body.matterId);
    if (!matter) return;
  }
  res.status(201).json(await q.addComplaint(req.user, req.body, matter));
}));

router.patch("/complaints/:id", run(async (req, res) => {
  res.json(await q.updateComplaint(req.user, req.params.id, req.body));
}));

router.get("/policies", run(async (req, res) => {
  res.json(await q.listPolicies(req.user));
}));

router.post("/policies", run(async (req, res) => {
  res.status(201).json(await q.savePolicy(req.user, null, req.body));
}));

router.patch("/policies/:id", run(async (req, res) => {
  res.json(await q.savePolicy(req.user, req.params.id, req.body));
}));

router.post("/policies/:id/review", run(async (req, res) => {
  res.json(await q.reviewPolicy(req.user, req.params.id, req.body));
}));

module.exports = router;
