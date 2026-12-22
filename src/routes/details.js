/**
 * PATCH /matters/:id/details — the details recorded for the matter's
 * department and type (see src/config/matterDetails.js). Send any of the
 * fields; a blank value clears it.
 */
const express = require("express");
const { findConflict } = require("../utils/editConflicts");
const { query } = require("../db");
const asyncHandler = require("../utils/asyncHandler");
const { requireAuth } = require("../middleware/auth");
const { matterVisibilityClause } = require("../utils/permissions");
const { detailFieldsFor } = require("../config/matterDetails");
const { validDate, isBlank } = require("../utils/validate");

const router = express.Router();
router.use(requireAuth);

/** Checks one value against its field definition; returns [value, error]. A null value clears the field. */
function cleanDetail(field, raw) {
  if (field.kind === "bool") return [raw === true, null];
  if (isBlank(raw)) return [null, null];
  switch (field.kind) {
    case "date":
      return validDate(String(raw)) ? [String(raw), null] : [null, `${field.label} must be a date.`];
    case "datetime": {
      const v = String(raw).slice(0, 16);
      return /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(v) && validDate(v.slice(0, 10)) && Number(v.slice(11, 13)) < 24 && Number(v.slice(14, 16)) < 60
        ? [v, null] : [null, `${field.label} must be a date and time.`];
    }
    case "number": {
      const v = Number(raw);
      return Number.isFinite(v) && v >= 0 ? [v, null] : [null, `${field.label} must be a number (0 or more).`];
    }
    case "money": {
      const v = Number(raw);
      return Number.isFinite(v) && v >= 0 ? [Math.round(v * 100) / 100, null] : [null, `${field.label} must be £0 or more.`];
    }
    case "percent": {
      const v = Number(raw);
      return Number.isFinite(v) && v >= 0 && v <= 100 ? [v, null] : [null, `${field.label} must be between 0 and 100.`];
    }
    case "select":
      return field.options.includes(raw) ? [raw, null] : [null, `${field.label} must be one of: ${field.options.join(", ")}.`];
    default:
      if (typeof raw !== "string") return [null, `${field.label} must be text.`];
      return raw.length > 2000 ? [null, `${field.label} is too long.`] : [raw.trim(), null];
  }
}

router.patch(
  "/:id/details",
  asyncHandler(async (req, res) => {
    const v = matterVisibilityClause(req.user, 3);
    const m = (await query(
      `SELECT m.id, m.department, m.type, m.details, m.last_edited_at, u.name AS last_edited_by_name
       FROM matters m LEFT JOIN users u ON u.id = m.last_edited_by WHERE m.id = $1 AND m.firm_id = $2 ${v.clause}`,
      [req.params.id, req.user.firmId, ...v.params])).rows[0];
    if (!m) return res.status(404).json({ error: "Matter not found." });
    const fields = detailFieldsFor(m.department, m.type);
    if (!fields.length) return res.status(400).json({ error: "There are no extra details for this kind of matter." });
    const body = req.body && typeof req.body === "object" && !Array.isArray(req.body) ? req.body : {};
    const conflict = findConflict({ ...(m.details || {}), last_edited_at: m.last_edited_at, last_edited_by_name: m.last_edited_by_name },
      body, Object.fromEntries(fields.map((f) => [f.key, f.key])));
    if (conflict) return res.status(409).json(conflict);
    const set = {};
    const cleared = [];
    for (const field of fields) {
      if (!Object.hasOwn(body, field.key)) continue;
      const [value, error] = cleanDetail(field, body[field.key]);
      if (error) return res.status(400).json({ error });
      if (value === null) cleared.push(field.key);
      else set[field.key] = value;
    }
    if (!Object.keys(set).length && !cleared.length) return res.status(400).json({ error: "No recognised fields to update." });
    // Merge in the database, so two people saving different fields at once both keep their changes.
    const r = await query(
      `UPDATE matters SET details = (COALESCE(details, '{}'::jsonb) || $2::jsonb) - $3::text[], last_edited_by = $4, last_edited_at = now()
       WHERE id = $1 RETURNING details`,
      [m.id, JSON.stringify(set), cleared, req.user.id]
    );
    await query(`INSERT INTO activity_log (matter_id, user_id, type, text) VALUES ($1,$2,'edit',$3)`, [m.id, req.user.id, `${m.type} details updated`]);
    res.json(r.rows[0].details);
  })
);

module.exports = { router, cleanDetail };
