/**
 * Precedents & legal figures: the firm's standard letter wording and the
 * legal figures the system calculates with, who owns each one, when it is due
 * a review against current law, and the review log.
 *
 * Anyone can read. Admins, supervisors and an item's owner can change it or
 * mark it reviewed. Only admins choose owners and review frequency.
 */
const crypto = require("crypto");
const express = require("express");
const { query, pool } = require("../db");
const asyncHandler = require("../utils/asyncHandler");
const { requireAuth, requireRole } = require("../middleware/auth");
const { PRECEDENTS } = require("../reports/letters");
const { validate, FIELD_HELP, CONDITIONS } = require("../reports/precedentEngine");
const { BUILT_IN_FIGURES, isCustomKey, cleanFigureValue } = require("../config/legalFigures");
const {
  figuresAsAt, precedentWording, precedentVersions, reviewSchedule, recordReview, addMonths,
} = require("../services/compliance");
const { ukToday } = require("../utils/dates");

const router = express.Router();
router.use(requireAuth);

const KINDS = ["precedent", "figure"];
const isDate = (s) => {
  if (typeof s !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const d = new Date(`${s}T12:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s; // rejects 30 February
};
const clean = (s, max = 500) => String(s ?? "").trim().slice(0, max);

async function itemOwner(firmId, kind, key) {
  const r = (await query(`SELECT owner_id FROM compliance_items WHERE firm_id = $1 AND kind = $2 AND item_key = $3`, [firmId, kind, key])).rows[0];
  return r ? r.owner_id : null;
}

/** Admins, supervisors and the item's owner. Sends 403 and returns false otherwise. */
async function assertCanChange(req, res, kind, key) {
  if (["admin", "supervisor"].includes(req.user.role)) return true;
  if ((await itemOwner(req.user.firmId, kind, key)) === req.user.id) return true;
  res.status(403).json({ error: "Only the owner of this item, a supervisor or an admin can change it." });
  return false;
}

async function figureExists(firmId, key) {
  if (BUILT_IN_FIGURES[key]) return true;
  if (!isCustomKey(key)) return false;
  return (await query(`SELECT 1 FROM legal_figures WHERE firm_id = $1 AND figure_key = $2 LIMIT 1`, [firmId, key])).rows.length > 0;
}

// GET /compliance — everything for the Precedents & legal figures page
router.get(
  "/",
  asyncHandler(async (req, res) => {
    const firmId = req.user.firmId;
    const [schedule, figures, staff, log] = await Promise.all([
      reviewSchedule(firmId),
      figuresAsAt(firmId),
      query(`SELECT id, name FROM users WHERE firm_id = $1 AND active ORDER BY name`, [firmId]),
      query(
        `SELECT r.kind, r.item_key, r.outcome, r.note, r.reviewed_at, u.name AS reviewed_by_name
         FROM compliance_reviews r LEFT JOIN users u ON u.id = r.reviewed_by
         WHERE r.firm_id = $1 ORDER BY r.reviewed_at DESC LIMIT 100`,
        [firmId]
      ),
    ]);
    const sched = Object.fromEntries(schedule.map((s) => [`${s.kind}:${s.key}`, s]));
    const precedents = [];
    for (const [key, p] of Object.entries(PRECEDENTS)) {
      const w = await precedentWording(firmId, key);
      precedents.push({ ...sched[`precedent:${key}`], key, title: p.title, department: p.department, version: w.version, isStandard: w.isStandard });
    }
    const titles = Object.fromEntries(schedule.map((s) => [`${s.kind}:${s.key}`, s.title]));
    res.json({
      canManage: req.user.role === "admin",
      canEditAll: ["admin", "supervisor"].includes(req.user.role),
      me: req.user.id,
      precedents,
      figures: Object.values(figures).map((f) => ({ ...f, ...sched[`figure:${f.key}`], title: f.label })),
      fields: FIELD_HELP,
      conditions: Object.keys(CONDITIONS),
      staff: staff.rows,
      log: log.rows.map((r) => ({ ...r, title: titles[`${r.kind}:${r.item_key}`] || r.item_key })),
    });
  })
);

// GET /compliance/reviews-due?mine=true — overdue reviews and those due in the next month
router.get(
  "/reviews-due",
  asyncHandler(async (req, res) => {
    const schedule = await reviewSchedule(req.user.firmId);
    const mine = req.query.mine === "true";
    const isAdmin = req.user.role === "admin";
    res.json(schedule.filter((s) => (s.overdue || s.dueSoon) && (!mine || s.ownerId === req.user.id || (!s.ownerId && isAdmin))));
  })
);

// GET /compliance/precedents/:key — current wording, standard wording, versions
router.get(
  "/precedents/:key",
  asyncHandler(async (req, res) => {
    const p = PRECEDENTS[req.params.key];
    if (!p) return res.status(404).json({ error: "Unknown precedent." });
    const [current, versions] = await Promise.all([
      precedentWording(req.user.firmId, req.params.key),
      precedentVersions(req.user.firmId, req.params.key),
    ]);
    res.json({ key: req.params.key, title: p.title, current, standard: p.standard, versions });
  })
);

/** Saves a new version of a precedent (and logs it as an "updated" review). */
async function saveVersion(req, res, { salutation, subject, body, isStandard, changeNote }) {
  const key = req.params.key;
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    await client.query(`SELECT pg_advisory_xact_lock(hashtext($1))`, [`precedent:${req.user.firmId}:${key}`]);
    const next = (await client.query(
      `SELECT COALESCE(MAX(version), 0) + 1 AS v FROM precedent_versions WHERE firm_id = $1 AND template_key = $2`,
      [req.user.firmId, key]
    )).rows[0].v;
    await client.query(
      `INSERT INTO precedent_versions (firm_id, template_key, version, salutation, subject, body, is_standard, change_note, created_by)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
      [req.user.firmId, key, next, salutation, subject, body, isStandard, changeNote, req.user.id]
    );
    await recordReview(client, { firmId: req.user.firmId, kind: "precedent", key, outcome: "updated", note: `Version ${next}: ${changeNote}`, userId: req.user.id });
    await client.query("COMMIT");
    res.status(201).json({ version: next });
  } catch (err) {
    await client.query("ROLLBACK");
    throw err;
  } finally {
    client.release();
  }
}

// PUT /compliance/precedents/:key { salutation, subject, body, changeNote } — new wording
router.put(
  "/precedents/:key",
  asyncHandler(async (req, res) => {
    const p = PRECEDENTS[req.params.key];
    if (!p) return res.status(404).json({ error: "Unknown precedent." });
    if (!(await assertCanChange(req, res, "precedent", req.params.key))) return;
    const salutation = clean(req.body.salutation, 200);
    const subject = clean(req.body.subject, 300);
    const body = String(req.body.body ?? "").replace(/\r\n/g, "\n").trim();
    const changeNote = clean(req.body.changeNote);
    if (!salutation || !subject || !body) return res.status(400).json({ error: "The salutation, heading and wording are all needed." });
    if (!changeNote) return res.status(400).json({ error: "Say what changed and why (for example, the change in the law)." });
    for (const [label, text, opts] of [["Salutation", salutation, { allowCosts: false }], ["Heading", subject, { allowCosts: false }], ["Wording", body, {}]]) {
      const problem = validate(text, opts);
      if (problem) return res.status(400).json({ error: `${label}: ${problem}` });
    }
    await saveVersion(req, res, { salutation, subject, body, isStandard: false, changeNote });
  })
);

// POST /compliance/precedents/:key/standard { changeNote } — go back to the system's standard wording
router.post(
  "/precedents/:key/standard",
  asyncHandler(async (req, res) => {
    const p = PRECEDENTS[req.params.key];
    if (!p) return res.status(404).json({ error: "Unknown precedent." });
    if (!(await assertCanChange(req, res, "precedent", req.params.key))) return;
    const changeNote = clean(req.body.changeNote) || "Went back to the standard wording";
    await saveVersion(req, res, { ...p.standard, isStandard: true, changeNote });
  })
);

/** Validates a new value for a figure: returns { value, effectiveFrom, source, changeNote } or sends 400. */
function figureInput(req, res, type) {
  const { value, error } = cleanFigureValue(type, req.body.value);
  if (error) { res.status(400).json({ error }); return null; }
  const effectiveFrom = req.body.effectiveFrom || ukToday();
  if (!isDate(effectiveFrom)) { res.status(400).json({ error: "Give the date the figure takes effect." }); return null; }
  return { value, effectiveFrom, source: clean(req.body.source), changeNote: clean(req.body.changeNote) };
}

// POST /compliance/figures { label, value, effectiveFrom, source, changeNote } — a figure the firm tracks
router.post(
  "/figures",
  requireRole("admin", "supervisor"),
  asyncHandler(async (req, res) => {
    const label = clean(req.body.label, 120);
    if (!label) return res.status(400).json({ error: "Give the figure a name." });
    const input = figureInput(req, res, "text");
    if (!input) return;
    const slug = label.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 40) || "figure";
    const key = `custom-${slug}-${crypto.randomBytes(3).toString("hex")}`;
    await query(
      `INSERT INTO legal_figures (firm_id, figure_key, label, value, effective_from, source, change_note, created_by)
       VALUES ($1,$2,$3,$4::jsonb,$5,$6,$7,$8)`,
      [req.user.firmId, key, label, JSON.stringify(input.value), input.effectiveFrom, input.source, input.changeNote || "Added", req.user.id]
    );
    await recordReview({ query }, { firmId: req.user.firmId, kind: "figure", key, outcome: "updated", note: `Added: ${label}`, userId: req.user.id });
    res.status(201).json({ key });
  })
);

// POST /compliance/figures/:key { value, effectiveFrom, source, changeNote } — a new value
router.post(
  "/figures/:key",
  asyncHandler(async (req, res) => {
    const key = req.params.key;
    if (!(await figureExists(req.user.firmId, key))) return res.status(404).json({ error: "Unknown figure." });
    if (!(await assertCanChange(req, res, "figure", key))) return;
    const current = (await figuresAsAt(req.user.firmId))[key];
    const input = figureInput(req, res, current.type);
    if (!input) return;
    if (!input.changeNote) return res.status(400).json({ error: "Say what changed and why (for example, the Budget announcement)." });
    await query(
      `INSERT INTO legal_figures (firm_id, figure_key, label, value, effective_from, source, change_note, created_by)
       VALUES ($1,$2,$3,$4::jsonb,$5,$6,$7,$8)`,
      [req.user.firmId, key, current.label, JSON.stringify(input.value), input.effectiveFrom, input.source || current.source || "", input.changeNote, req.user.id]
    );
    const when = new Date(`${input.effectiveFrom}T12:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric" });
    await recordReview({ query }, { firmId: req.user.firmId, kind: "figure", key, outcome: "updated", note: `New value from ${when}: ${input.changeNote}`, userId: req.user.id });
    res.status(201).json({ key });
  })
);

// POST /compliance/review/:kind/:key { note } — checked against current law, no change needed
router.post(
  "/review/:kind/:key",
  asyncHandler(async (req, res) => {
    const { kind, key } = req.params;
    if (!KINDS.includes(kind)) return res.status(404).json({ error: "Unknown item." });
    if (kind === "precedent" ? !PRECEDENTS[key] : !(await figureExists(req.user.firmId, key))) return res.status(404).json({ error: "Unknown item." });
    if (!(await assertCanChange(req, res, kind, key))) return;
    await reviewSchedule(req.user.firmId); // make sure the item has a schedule
    await recordReview({ query }, { firmId: req.user.firmId, kind, key, outcome: "no_change", note: clean(req.body.note) || "Checked against current law — no change needed", userId: req.user.id });
    res.status(201).json({ ok: true });
  })
);

// PATCH /compliance/items/:kind/:key { ownerId, reviewEveryMonths } — admin only
router.patch(
  "/items/:kind/:key",
  requireRole("admin"),
  asyncHandler(async (req, res) => {
    const { kind, key } = req.params;
    if (!KINDS.includes(kind)) return res.status(404).json({ error: "Unknown item." });
    if (kind === "precedent" ? !PRECEDENTS[key] : !(await figureExists(req.user.firmId, key))) return res.status(404).json({ error: "Unknown item." });
    await reviewSchedule(req.user.firmId);
    const item = (await query(`SELECT * FROM compliance_items WHERE firm_id = $1 AND kind = $2 AND item_key = $3`, [req.user.firmId, kind, key])).rows[0];
    let { owner_id: ownerId, review_every_months: months, next_review_due: due } = item;
    if (req.body.ownerId !== undefined) {
      if (req.body.ownerId === null) ownerId = null;
      else {
        const u = (await query(`SELECT id FROM users WHERE id::text = $1 AND firm_id = $2 AND active`, [String(req.body.ownerId), req.user.firmId])).rows[0];
        if (!u) return res.status(400).json({ error: "Choose a member of staff." });
        ownerId = u.id;
      }
    }
    if (req.body.reviewEveryMonths !== undefined) {
      const m = Number(req.body.reviewEveryMonths);
      if (!Number.isInteger(m) || m < 1 || m > 24) return res.status(400).json({ error: "Review every 1 to 24 months." });
      months = m;
      const from = item.last_reviewed_at ? String(item.last_reviewed_at).slice(0, 10) : ukToday();
      due = addMonths(from, months);
    }
    await query(
      `UPDATE compliance_items SET owner_id = $4, review_every_months = $5, next_review_due = $6 WHERE firm_id = $1 AND kind = $2 AND item_key = $3`,
      [req.user.firmId, kind, key, ownerId, months, due]
    );
    res.json({ ok: true });
  })
);

module.exports = router;
