/**
 * /reports — management reports.
 *
 * GET /reports/department?department=conveyancing&period=month|quarter|year
 *   The department head's summary (see services/departmentReport.js). For admins
 *   (the whole firm) and supervisors (their team's files).
 */
const express = require("express");
const { query } = require("../db");
const asyncHandler = require("../utils/asyncHandler");
const { requireAuth, requireRole } = require("../middleware/auth");
const { matterVisibilityClause, canUseDepartment } = require("../utils/permissions");
const { AREA_BY_KEY } = require("../config/areas");
const { departmentReport, PERIODS } = require("../services/departmentReport");

const router = express.Router();
router.use(requireAuth);

router.get(
  "/department",
  requireRole("admin", "supervisor"),
  asyncHandler(async (req, res) => {
    const firmDepts = (await query(`SELECT department FROM firm_departments WHERE firm_id = $1 ORDER BY department`, [req.user.firmId])).rows
      .map((r) => r.department).filter((d) => canUseDepartment(req.user, d));
    const department = req.query.department ? String(req.query.department) : null;
    if (department && !firmDepts.includes(department)) return res.status(400).json({ error: "You don't have access to that department." });
    const period = Object.hasOwn(PERIODS, req.query.period) ? req.query.period : "month";
    const report = await departmentReport(req.user, matterVisibilityClause(req.user, 2), { department, period });
    res.json({
      ...report,
      scope: req.user.role === "admin" ? "firm" : "team",
      departments: firmDepts.map((key) => ({ key, name: AREA_BY_KEY[key]?.name || key })),
      periods: Object.entries(PERIODS).map(([key, label]) => ({ key, label })),
    });
  })
);

module.exports = router;
