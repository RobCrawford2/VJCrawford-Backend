/**
 * Keeping standard documents and legal figures in line with the law:
 * the firm's precedent wording, its legal figures (with the date each value
 * takes effect), who owns each one, when it is next due a review, and the log.
 */
const { query } = require("../db");
const { ukToday } = require("../utils/dates");
const { BUILT_IN_FIGURES } = require("../config/legalFigures");
const { PRECEDENTS } = require("../reports/letters");

const addMonths = (isoDate, months) => {
  const d = new Date(`${isoDate}T12:00:00Z`);
  const day = d.getUTCDate();
  d.setUTCDate(1);
  d.setUTCMonth(d.getUTCMonth() + months);
  const last = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate();
  d.setUTCDate(Math.min(day, last));
  return d.toISOString().slice(0, 10);
};
const iso = (d) => (d instanceof Date ? d.toISOString().slice(0, 10) : d ? String(d).slice(0, 10) : null);

/** Every value recorded for each figure, newest first. key → rows */
async function figureHistory(firmId, db = { query }) {
  const rows = (await db.query(
    `SELECT f.*, u.name AS created_by_name FROM legal_figures f LEFT JOIN users u ON u.id = f.created_by
     WHERE f.firm_id = $1 ORDER BY f.figure_key, f.effective_from DESC, f.created_at DESC`,
    [firmId]
  )).rows;
  const out = {};
  for (const r of rows) (out[r.figure_key] ||= []).push({ ...r, effective_from: iso(r.effective_from) });
  return out;
}

/**
 * The firm's figures as at a date: key → { key, label, type, usedFor, value,
 * effectiveFrom, source, builtIn, upcoming: { value, effectiveFrom } | null, history }.
 */
async function figuresAsAt(firmId, date = ukToday(), db = { query }) {
  const history = await figureHistory(firmId, db);
  const out = {};
  const keys = [...Object.keys(BUILT_IN_FIGURES), ...Object.keys(history).filter((k) => !BUILT_IN_FIGURES[k])];
  for (const key of keys) {
    const def = BUILT_IN_FIGURES[key];
    const rows = history[key] || [];
    const inForce = rows.find((r) => r.effective_from <= date);
    // Values not yet in force, soonest first.
    const upcoming = rows.filter((r) => r.effective_from > date).sort((a, b) => a.effective_from.localeCompare(b.effective_from))[0];
    const current = inForce
      ? { value: inForce.value, effectiveFrom: inForce.effective_from, source: inForce.source }
      : def
        ? { value: def.value, effectiveFrom: def.effectiveFrom, source: def.source }
        : null;
    out[key] = {
      key,
      label: rows[0]?.label || def?.label,
      type: def ? def.type : "text",
      usedFor: def ? def.usedFor : "Tracked by the firm (not used in calculations)",
      builtIn: !!def,
      ...(current || { value: null, effectiveFrom: null, source: "" }),
      upcoming: upcoming ? { value: upcoming.value, effectiveFrom: upcoming.effective_from } : null,
      history: rows.map((r) => ({
        value: r.value, effectiveFrom: r.effective_from, source: r.source, changeNote: r.change_note,
        by: r.created_by_name, at: r.created_at,
      })),
    };
  }
  return out;
}

/** The figures the screens calculate with: { vatPercent, sdlt: { ...rates, asOf } }. */
async function calculationFigures(firmId, db = { query }) {
  const f = await figuresAsAt(firmId, ukToday(), db);
  return {
    vatPercent: Number(f.vat_rate.value),
    sdlt: { ...f.sdlt_residential.value, asOf: f.sdlt_residential.effectiveFrom },
  };
}

async function vatPercent(firmId, db = { query }) {
  return (await calculationFigures(firmId, db)).vatPercent;
}

/** The firm's wording for a precedent: { version, salutation, subject, body, isStandard, ... } */
async function precedentWording(firmId, key, db = { query }) {
  const row = (await db.query(
    `SELECT * FROM precedent_versions WHERE firm_id = $1 AND template_key = $2 ORDER BY version DESC LIMIT 1`,
    [firmId, key]
  )).rows[0];
  const std = PRECEDENTS[key].standard;
  if (!row || row.is_standard) return { version: row ? row.version : 0, ...std, isStandard: true };
  return { version: row.version, salutation: row.salutation, subject: row.subject, body: row.body, isStandard: false };
}

async function precedentVersions(firmId, key) {
  return (await query(
    `SELECT v.version, v.salutation, v.subject, v.body, v.is_standard, v.change_note, v.created_at, u.name AS created_by_name
     FROM precedent_versions v LEFT JOIN users u ON u.id = v.created_by
     WHERE v.firm_id = $1 AND v.template_key = $2 ORDER BY v.version DESC`,
    [firmId, key]
  )).rows;
}

/** Every item that needs reviewing: precedents, then figures. [{ kind, key, title }] */
async function allItems(firmId) {
  const figures = await figuresAsAt(firmId);
  return [
    ...Object.entries(PRECEDENTS).map(([key, p]) => ({ kind: "precedent", key, title: p.title })),
    ...Object.values(figures).map((f) => ({ kind: "figure", key: f.key, title: f.label })),
  ];
}

/**
 * Review details for every item, creating a schedule (first review due in
 * three months) for any item that doesn't have one yet.
 */
async function reviewSchedule(firmId) {
  const items = await allItems(firmId);
  const today = ukToday();
  for (const it of items) {
    await query(
      `INSERT INTO compliance_items (firm_id, kind, item_key, next_review_due) VALUES ($1, $2, $3, $4)
       ON CONFLICT DO NOTHING`,
      [firmId, it.kind, it.key, addMonths(today, 3)]
    );
  }
  const rows = (await query(
    `SELECT c.*, u.name AS owner_name, r.name AS last_reviewed_by_name
     FROM compliance_items c
     LEFT JOIN users u ON u.id = c.owner_id
     LEFT JOIN LATERAL (
       SELECT ru.name FROM compliance_reviews cr LEFT JOIN users ru ON ru.id = cr.reviewed_by
       WHERE cr.firm_id = c.firm_id AND cr.kind = c.kind AND cr.item_key = c.item_key ORDER BY cr.reviewed_at DESC LIMIT 1
     ) r ON true
     WHERE c.firm_id = $1`,
    [firmId]
  )).rows;
  const byKey = Object.fromEntries(rows.map((r) => [`${r.kind}:${r.item_key}`, r]));
  return items.map((it) => {
    const r = byKey[`${it.kind}:${it.key}`];
    const due = iso(r.next_review_due);
    return {
      ...it,
      ownerId: r.owner_id, ownerName: r.owner_name,
      reviewEveryMonths: r.review_every_months,
      lastReviewedAt: iso(r.last_reviewed_at), lastReviewedBy: r.last_reviewed_by_name || null,
      nextReviewDue: due,
      overdue: due < today,
      dueSoon: due >= today && due <= addMonths(today, 1), // within the next month
    };
  });
}

/** Records a review (and moves the next review date on). */
async function recordReview(db, { firmId, kind, key, outcome, note, userId }) {
  await db.query(
    `INSERT INTO compliance_reviews (firm_id, kind, item_key, outcome, note, reviewed_by) VALUES ($1,$2,$3,$4,$5,$6)`,
    [firmId, kind, key, outcome, note || "", userId]
  );
  const today = ukToday();
  await db.query(
    `INSERT INTO compliance_items (firm_id, kind, item_key, next_review_due, last_reviewed_at) VALUES ($1,$2,$3,$4,$5)
     ON CONFLICT (firm_id, kind, item_key) DO NOTHING`,
    [firmId, kind, key, addMonths(today, 3), today]
  );
  const months = (await db.query(
    `SELECT review_every_months FROM compliance_items WHERE firm_id = $1 AND kind = $2 AND item_key = $3`,
    [firmId, kind, key]
  )).rows[0].review_every_months;
  await db.query(
    `UPDATE compliance_items SET last_reviewed_at = $4, next_review_due = $5 WHERE firm_id = $1 AND kind = $2 AND item_key = $3`,
    [firmId, kind, key, today, addMonths(today, months)]
  );
}

/** A precedent's review state, for the warning on drafts. */
async function precedentReviewWarning(firmId, key) {
  const r = (await query(
    `SELECT next_review_due FROM compliance_items WHERE firm_id = $1 AND kind = 'precedent' AND item_key = $2`,
    [firmId, key]
  )).rows[0];
  if (!r) return null;
  const due = iso(r.next_review_due);
  if (due >= ukToday()) return null;
  const when = new Date(`${due}T12:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric" });
  return `NOTE: this precedent was due for review against current law on ${when} — check the wording carefully`;
}

module.exports = {
  addMonths, figuresAsAt, calculationFigures, vatPercent, precedentWording, precedentVersions,
  reviewSchedule, recordReview, precedentReviewWarning,
};
