const express = require("express");
const { query } = require("../db");
const asyncHandler = require("../utils/asyncHandler");
const { requireAuth, requireRole } = require("../middleware/auth");
const { AREAS, AREA_BY_KEY } = require("../config/areas");
const { providerList, PROVIDERS } = require("../integrations/searchProviders");
const { calculationFigures } = require("../services/compliance");
const { providerList: idProviderList, PROVIDERS: ID_PROVIDERS } = require("../integrations/idProviders");

/** Each switched-on department's standard document folders (the firm's own list, or the default). */
async function folderTemplates(firmId, departments) {
  const own = (await query(`SELECT department, folders FROM firm_folder_templates WHERE firm_id = $1`, [firmId])).rows;
  return departments.map((d) => {
    const mine = own.find((r) => r.department === d);
    return { department: d, folders: mine ? mine.folders : AREA_BY_KEY[d].folders, customised: !!mine };
  });
}

/** Validates a folder list: trimmed, non-empty, unique (ignoring case). Returns { folders } or { error }. */
function cleanFolderList(list) {
  if (!Array.isArray(list)) return { error: "folders must be a list." };
  const folders = [];
  const seen = new Set();
  for (const raw of list) {
    const n = String(raw ?? "").trim().replace(/\s+/g, " ");
    if (!n || seen.has(n.toLowerCase())) continue;
    if (n.length > 80) return { error: "Folder names can be at most 80 characters." };
    seen.add(n.toLowerCase());
    folders.push(n);
  }
  if (!folders.length) return { error: "Give at least one folder." };
  if (folders.length > 40) return { error: "At most 40 standard folders." };
  return { folders };
}

/** The firm's switched-on departments, in catalogue order. */
async function firmDepartments(firmId) {
  const rows = (await query(`SELECT department FROM firm_departments WHERE firm_id = $1`, [firmId])).rows.map((r) => r.department);
  return AREAS.map((a) => a.key).filter((k) => rows.includes(k));
}

const router = express.Router();
router.use(requireAuth);

router.get(
  "/",
  asyncHandler(async (req, res) => {
    const result = await query(`SELECT name, domain, stale_days, require_stage_signoff, dictation_enabled, require_exchange_checks, search_provider, require_cdd, cdd_recheck_months_high, cdd_recheck_months_standard, id_provider FROM firms WHERE id = $1`, [req.user.firmId]);
    if (!result.rows.length) return res.status(404).json({ error: "Firm not found." });
    const departments = await firmDepartments(req.user.firmId);
    res.json({
      ...result.rows[0],
      departments,
      folderTemplates: await folderTemplates(req.user.firmId, departments),
      searchProviders: providerList(),
      idProviders: idProviderList(),
      // Legal figures the screens calculate with (VAT rate, SDLT rates) — see Precedents & legal figures.
      figures: await calculationFigures(req.user.firmId),
      // Every department the system supports, with its matter types and stages.
      areas: AREAS.map(({ key, name, prefix, types, stages, typeStages, typeStageHints, deadlines, defaultFunding }) =>
        ({ key, name, prefix, types, stages, typeStages, typeStageHints, deadlines, defaultFunding })),
    });
  })
);

/** Admin only — these affect the whole firm (matter mailbox domain, review-reminder threshold). */
router.patch(
  "/",
  requireRole("admin"),
  asyncHandler(async (req, res) => {
    const { domain, staleDays, requireStageSignoff, dictationEnabled, requireExchangeChecks, departments, folderTemplate, searchProvider, requireCdd, cddRecheckMonthsHigh, cddRecheckMonthsStandard, idProvider } = req.body;
    if (folderTemplate !== undefined) {
      // { department, folders: [...] } sets that department's standard folders; folders: null goes back to the default.
      const dept = folderTemplate && folderTemplate.department;
      if (!AREA_BY_KEY[dept]) return res.status(400).json({ error: "Choose a department." });
      if (folderTemplate.folders === null) {
        await query(`DELETE FROM firm_folder_templates WHERE firm_id = $1 AND department = $2`, [req.user.firmId, dept]);
      } else {
        const { folders, error } = cleanFolderList(folderTemplate.folders);
        if (error) return res.status(400).json({ error });
        await query(
          `INSERT INTO firm_folder_templates (firm_id, department, folders) VALUES ($1, $2, $3::jsonb)
           ON CONFLICT (firm_id, department) DO UPDATE SET folders = EXCLUDED.folders`,
          [req.user.firmId, dept, JSON.stringify(folders)]
        );
      }
    }
    if (departments !== undefined) {
      if (!Array.isArray(departments) || !departments.length || !departments.every((d) => AREA_BY_KEY[d])) {
        return res.status(400).json({ error: "Choose at least one department." });
      }
      const current = await firmDepartments(req.user.firmId);
      const removed = current.filter((d) => !departments.includes(d));
      if (removed.length) {
        const open = await query(
          `SELECT department, count(*)::int AS n FROM matters WHERE firm_id = $1 AND department = ANY($2::text[]) GROUP BY department`,
          [req.user.firmId, removed]
        );
        if (open.rows.length) {
          const r = open.rows[0];
          return res.status(400).json({ error: `${AREA_BY_KEY[r.department].name} can't be switched off while it has matters (${r.n}).` });
        }
      }
      await query(`DELETE FROM firm_departments WHERE firm_id = $1 AND NOT (department = ANY($2::text[]))`, [req.user.firmId, departments]);
      await query(
        `INSERT INTO firm_departments (firm_id, department) SELECT $1, unnest($2::text[]) ON CONFLICT DO NOTHING`,
        [req.user.firmId, departments]
      );
    }
    const setClauses = [];
    const params = [];
    if (domain !== undefined) { params.push(domain); setClauses.push(`domain = $${params.length}`); }
    if (staleDays !== undefined) { params.push(staleDays); setClauses.push(`stale_days = $${params.length}`); }
    if (requireStageSignoff !== undefined) {
      if (typeof requireStageSignoff !== "boolean") return res.status(400).json({ error: "requireStageSignoff must be true or false." });
      params.push(requireStageSignoff); setClauses.push(`require_stage_signoff = $${params.length}`);
    }
    if (dictationEnabled !== undefined) {
      if (typeof dictationEnabled !== "boolean") return res.status(400).json({ error: "dictationEnabled must be true or false." });
      params.push(dictationEnabled); setClauses.push(`dictation_enabled = $${params.length}`);
    }
    if (requireExchangeChecks !== undefined) {
      if (typeof requireExchangeChecks !== "boolean") return res.status(400).json({ error: "requireExchangeChecks must be true or false." });
      params.push(requireExchangeChecks); setClauses.push(`require_exchange_checks = $${params.length}`);
    }
    if (searchProvider !== undefined) {
      // null = order searches by hand; otherwise one of the providers (it may not be connected yet).
      if (searchProvider !== null && !Object.hasOwn(PROVIDERS, searchProvider)) return res.status(400).json({ error: "Unknown search provider." });
      params.push(searchProvider); setClauses.push(`search_provider = $${params.length}`);
    }
    if (requireCdd !== undefined) {
      if (typeof requireCdd !== "boolean") return res.status(400).json({ error: "requireCdd must be true or false." });
      params.push(requireCdd); setClauses.push(`require_cdd = $${params.length}`);
    }
    for (const [value, column] of [[cddRecheckMonthsHigh, "cdd_recheck_months_high"], [cddRecheckMonthsStandard, "cdd_recheck_months_standard"]]) {
      if (value === undefined) continue;
      if (!Number.isInteger(value) || value < 1 || value > 60) return res.status(400).json({ error: "Re-check periods must be 1 to 60 months." });
      params.push(value); setClauses.push(`${column} = $${params.length}`);
    }
    if (idProvider !== undefined) {
      if (idProvider !== null && !Object.hasOwn(ID_PROVIDERS, idProvider)) return res.status(400).json({ error: "Unknown ID provider." });
      params.push(idProvider); setClauses.push(`id_provider = $${params.length}`);
    }
    if (!setClauses.length && departments === undefined && folderTemplate === undefined) return res.status(400).json({ error: "No recognised fields to update." });

    params.push(req.user.firmId);
    const result = await query(
      setClauses.length
        ? `UPDATE firms SET ${setClauses.join(", ")} WHERE id = $${params.length} RETURNING name, domain, stale_days, require_stage_signoff, dictation_enabled, require_exchange_checks, search_provider, require_cdd, cdd_recheck_months_high, cdd_recheck_months_standard, id_provider`
        : `SELECT name, domain, stale_days, require_stage_signoff, dictation_enabled, require_exchange_checks, search_provider, require_cdd, cdd_recheck_months_high, cdd_recheck_months_standard, id_provider FROM firms WHERE id = $1`,
      params
    );
    const current = await firmDepartments(req.user.firmId);
    res.json({ ...result.rows[0], departments: current, folderTemplates: await folderTemplates(req.user.firmId, current), searchProviders: providerList(), idProviders: idProviderList() });
  })
);

module.exports = router;
