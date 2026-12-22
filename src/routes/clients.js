const express = require("express");
const { findConflict } = require("../utils/editConflicts");
const { query } = require("../db");
const asyncHandler = require("../utils/asyncHandler");
const { requireAuth } = require("../middleware/auth");
const { matterVisibilityClause } = require("../utils/permissions");
const { AREA_BY_KEY } = require("../config/areas");
const { conflictCheck } = require("../utils/conflicts");
const { providerFor: idProviderFor } = require("../integrations/idProviders");
const { clientCdd, canSignOffClient, requestEid, refreshEid, recordManual, signOff, cancelCheck } = require("../services/cdd");
const { addMonths } = require("../services/compliance");

const router = express.Router();
router.use(requireAuth);

const ID_METHODS = ["Passport", "Driving licence", "Electronic ID check", "Certified copies", "In person — other ID", "Company search (Companies House)"];
const RISK_LEVELS = ["low", "medium", "high"];

/**
 * Which client records someone can see: those on a matter they can see,
 * ones not yet on any matter, and ones they added. Clients known only
 * from other departments stay hidden (the conflict check still flags them,
 * by department only).
 */
function clientVisibilityClause(user, startIndex) {
  const v = matterVisibilityClause(user, startIndex + 1);
  return {
    clause: `AND (
      EXISTS (SELECT 1 FROM matter_clients mc JOIN matters m ON m.id = mc.matter_id WHERE mc.client_id = c.id ${v.clause})
      OR NOT EXISTS (SELECT 1 FROM matter_clients mc2 WHERE mc2.client_id = c.id)
      OR c.created_by = $${startIndex}
    )`,
    params: [user.id, ...v.params],
  };
}

async function findVisibleClient(user, clientId) {
  const v = clientVisibilityClause(user, 3);
  const result = await query(`SELECT c.* FROM clients c WHERE c.id = $1 AND c.firm_id = $2 ${v.clause}`, [clientId, user.firmId, ...v.params]);
  return result.rows[0] || null;
}

const FIELDS = {
  clientType: "client_type", name: "name", dateOfBirth: "date_of_birth", companyNumber: "company_number",
  address: "address", email: "email", phone: "phone", salutation: "salutation", notes: "notes",
};

/** Validates a client body; returns an error message or null. */
function checkClient(body, { partial = false } = {}) {
  if (!partial || body.name !== undefined) {
    if (!String(body.name || "").trim()) return "The client's name is required.";
  }
  if (body.clientType !== undefined && !["individual", "organisation"].includes(body.clientType)) return "clientType must be individual or organisation.";
  if (body.dateOfBirth && !/^\d{4}-\d{2}-\d{2}$/.test(body.dateOfBirth)) return "dateOfBirth must be a date (YYYY-MM-DD).";
  return null;
}

/** Creates a client record (also used when opening a matter for a new client). */
async function createClient(db, user, body) {
  const result = await db.query(
    `INSERT INTO clients (firm_id, client_type, name, date_of_birth, company_number, address, email, phone, salutation, notes, created_by)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) RETURNING *`,
    [user.firmId, body.clientType || "individual", String(body.name).trim(), body.dateOfBirth || null, body.companyNumber || null,
     body.address || null, body.email || null, body.phone || null, body.salutation || null, body.notes || "", user.id]
  );
  return result.rows[0];
}

/** The client's matters: full details where the user can see them, department only otherwise. */
async function clientMatters(user, clientId) {
  const v = matterVisibilityClause(user, 2);
  const [all, visible] = await Promise.all([
    query(
      `SELECT m.id, m.reference, m.address, m.type, m.department, m.current_stage_index, m.date_instructed
       FROM matter_clients mc JOIN matters m ON m.id = mc.matter_id WHERE mc.client_id = $1 ORDER BY m.date_instructed DESC NULLS LAST`,
      [clientId]
    ),
    query(
      `SELECT m.id FROM matter_clients mc JOIN matters m ON m.id = mc.matter_id WHERE mc.client_id = $1 ${v.clause}`,
      [clientId, ...v.params]
    ),
  ]);
  const seen = new Set(visible.rows.map((r) => r.id));
  return all.rows.map((m) => (seen.has(m.id)
    ? { ...m, departmentName: AREA_BY_KEY[m.department]?.name }
    : { hidden: true, department: m.department, departmentName: AREA_BY_KEY[m.department]?.name }));
}

// -----------------------------------------------------------------------
// POST /clients/conflict-check — { names: [...] }
// -----------------------------------------------------------------------
router.post(
  "/conflict-check",
  asyncHandler(async (req, res) => {
    const names = Array.isArray(req.body.names) ? req.body.names : [];
    if (!names.some((n) => String(n || "").trim())) return res.status(400).json({ error: "Enter at least one name to check." });
    if (names.length > 30) return res.status(400).json({ error: "Check at most 30 names at a time." });
    const excludeClientIds = Array.isArray(req.body.excludeClientIds) ? req.body.excludeClientIds : [];
    res.json({ results: await conflictCheck({ query }, req.user, names, { excludeClientIds, excludeMatterId: req.body.matterId || null }) });
  })
);

// -----------------------------------------------------------------------
// GET /clients?search=&limit= — the client register
// -----------------------------------------------------------------------
router.get(
  "/",
  asyncHandler(async (req, res) => {
    const limit = Math.min(parseInt(req.query.limit, 10) || 50, 200);
    const params = [req.user.firmId];
    const conditions = ["c.firm_id = $1"];
    const v = clientVisibilityClause(req.user, 2);
    params.push(...v.params);
    conditions.push(v.clause.replace(/^AND /, ""));
    const search = String(req.query.search || "").trim();
    if (search) {
      params.push(`%${search}%`);
      conditions.push(`(c.name ILIKE $${params.length} OR c.email ILIKE $${params.length} OR c.company_number ILIKE $${params.length})`);
    }
    // Count only the matters this user can see (others aren't even hinted at).
    const mv = matterVisibilityClause(req.user, params.length + 1);
    params.push(...mv.params);
    const result = await query(
      `SELECT c.*, (SELECT count(*)::int FROM matter_clients mc JOIN matters m ON m.id = mc.matter_id
                    WHERE mc.client_id = c.id ${mv.clause}) AS matter_count
       FROM clients c WHERE ${conditions.join(" AND ")}
       ORDER BY lower(c.name) LIMIT ${limit}`,
      params
    );
    res.json(result.rows);
  })
);

router.post(
  "/",
  asyncHandler(async (req, res) => {
    const problem = checkClient(req.body);
    if (problem) return res.status(400).json({ error: problem });
    res.status(201).json(await createClient({ query }, req.user, req.body));
  })
);

router.get(
  "/:id",
  asyncHandler(async (req, res) => {
    const client = await findVisibleClient(req.user, req.params.id);
    if (!client) return res.status(404).json({ error: "Client not found." });
    const verifier = client.id_verified_by
      ? (await query(`SELECT name FROM users WHERE id = $1`, [client.id_verified_by])).rows[0]?.name
      : null;
    const open = (await query(
      `SELECT status FROM cdd_checks WHERE client_id = $1 AND status IN ('requested', 'collected') ORDER BY created_at DESC LIMIT 1`,
      [client.id]
    )).rows[0];
    res.json({ ...client, id_verified_by_name: verifier, cdd_open_status: open?.status || null, matters: await clientMatters(req.user, client.id) });
  })
);

router.patch(
  "/:id",
  asyncHandler(async (req, res) => {
    const client = await findVisibleClient(req.user, req.params.id);
    if (!client) return res.status(404).json({ error: "Client not found." });
    const problem = checkClient(req.body, { partial: true });
    if (problem) return res.status(400).json({ error: problem });
    if (req.body.expected) {
      const current = (await query(
        `SELECT c.*, to_char(c.date_of_birth, 'YYYY-MM-DD') AS date_of_birth, u.name AS last_edited_by_name
         FROM clients c LEFT JOIN users u ON u.id = c.last_edited_by WHERE c.id = $1`,
        [client.id]
      )).rows[0];
      const conflict = findConflict(current, req.body, FIELDS);
      if (conflict) return res.status(409).json(conflict);
    }
    const sets = [];
    const params = [];
    for (const [key, column] of Object.entries(FIELDS)) {
      if (req.body[key] === undefined) continue;
      const value = typeof req.body[key] === "string" ? req.body[key].trim() : req.body[key];
      params.push(column === "notes" ? value || "" : value === "" ? null : value);
      sets.push(`${column} = $${params.length}`);
    }
    if (!sets.length) return res.status(400).json({ error: "No recognised fields to update." });
    params.push(req.user.id);
    sets.push(`last_edited_by = $${params.length}`, "last_edited_at = now()");
    params.push(client.id);
    const result = await query(`UPDATE clients SET ${sets.join(", ")} WHERE id = $${params.length} RETURNING *`, params);
    res.json(result.rows[0]);
  })
);

/** Record the client's ID / AML check. */
router.post(
  "/:id/id-check",
  asyncHandler(async (req, res) => {
    const client = await findVisibleClient(req.user, req.params.id);
    if (!client) return res.status(404).json({ error: "Client not found." });
    // The AML risk assessment is a fee earner's judgment (support staff can collect the ID documents).
    if (req.user.role === "secretary" || req.user.role === "assistant") {
      return res.status(403).json({ error: "The ID check and AML risk level must be recorded by a fee earner or supervisor." });
    }
    const { verifiedOn, method, riskLevel } = req.body;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(String(verifiedOn || ""))) return res.status(400).json({ error: "Enter the date ID was checked." });
    if (!ID_METHODS.includes(method)) return res.status(400).json({ error: "Choose how ID was checked." });
    if (!RISK_LEVELS.includes(riskLevel)) return res.status(400).json({ error: "Choose the AML risk level." });
    // One step (the fee earner saw the ID themselves): a signed-off check with its re-check date.
    const firm = (await query(`SELECT cdd_recheck_months_high, cdd_recheck_months_standard FROM firms WHERE id = $1`, [req.user.firmId])).rows[0];
    const reviewDue = addMonths(verifiedOn, riskLevel === "high" ? firm.cdd_recheck_months_high : firm.cdd_recheck_months_standard);
    await query(`UPDATE cdd_checks SET status = 'cancelled', updated_at = now() WHERE client_id = $1 AND status IN ('requested', 'collected')`, [client.id]);
    await query(
      `INSERT INTO cdd_checks (firm_id, client_id, status, method, verified_on, identity_verified, risk_level, signed_off_by, signed_off_at, review_due, created_by)
       VALUES ($1,$2,'signed_off',$3,$4,true,$5,$6,now(),$7,$6)`,
      [req.user.firmId, client.id, method, verifiedOn, riskLevel, req.user.id, reviewDue]
    );
    const result = await query(
      `UPDATE clients SET id_verified_on = $2, id_method = $3, risk_level = $4, id_verified_by = $5, id_review_due = $6 WHERE id = $1 RETURNING *`,
      [client.id, verifiedOn, method, riskLevel, req.user.id, reviewDue]
    );
    // Note it on each of the client's matters the checker can see.
    const v = matterVisibilityClause(req.user, 4);
    await query(
      `INSERT INTO activity_log (matter_id, user_id, type, text)
       SELECT m.id, $2, 'note', $3 FROM matter_clients mc JOIN matters m ON m.id = mc.matter_id
       WHERE mc.client_id = $1 ${v.clause}`,
      [client.id, req.user.id, `ID checked for ${client.name} (${method}) — ${riskLevel} risk`, ...v.params]
    );
    res.json(result.rows[0]);
  })
);

// -----------------------------------------------------------------------
// Client due diligence (see src/services/cdd.js)
// -----------------------------------------------------------------------

/** The client (visible to the user) and, if given, a file of theirs the user can see. */
async function clientAndMatter(req, res) {
  const client = await findVisibleClient(req.user, req.params.id);
  if (!client) { res.status(404).json({ error: "Client not found." }); return null; }
  let matter = null;
  const matterId = req.body?.matterId;
  if (matterId) {
    const v = matterVisibilityClause(req.user, 4);
    matter = (await query(
      `SELECT m.* FROM matters m JOIN matter_clients mc ON mc.matter_id = m.id AND mc.client_id = $3
       WHERE m.id = $1 AND m.firm_id = $2 ${v.clause}`,
      [matterId, req.user.firmId, client.id, ...v.params]
    )).rows[0];
    if (!matter) { res.status(400).json({ error: "That file wasn't found for this client." }); return null; }
  }
  return { client, matter };
}

const sendError = (res, err) => {
  if (err.status) return res.status(err.status).json({ error: err.message });
  throw err;
};

// GET /clients/:id/cdd — where the client's ID / AML checks stand
router.get(
  "/:id/cdd",
  asyncHandler(async (req, res) => {
    const client = await findVisibleClient(req.user, req.params.id);
    if (!client) return res.status(404).json({ error: "Client not found." });
    const firm = (await query(`SELECT id_provider FROM firms WHERE id = $1`, [req.user.firmId])).rows[0];
    const provider = idProviderFor(firm.id_provider);
    res.json({
      ...(await clientCdd(client.id)),
      canSignOff: await canSignOffClient(req.user, client.id),
      provider: provider ? { key: provider.key, name: provider.name, configured: provider.isConfigured(), missing: provider.missingSettings() } : null,
      methods: ID_METHODS,
    });
  })
);

router.post(
  "/:id/cdd/request",
  asyncHandler(async (req, res) => {
    const found = await clientAndMatter(req, res);
    if (!found) return;
    try { res.status(201).json(await requestEid({ user: req.user, ...found })); } catch (err) { sendError(res, err); }
  })
);

router.post(
  "/:id/cdd/record",
  asyncHandler(async (req, res) => {
    const found = await clientAndMatter(req, res);
    if (!found) return;
    if (!ID_METHODS.includes(req.body.method)) return res.status(400).json({ error: "Choose how ID was checked." });
    try { res.status(201).json(await recordManual({ user: req.user, client: found.client, matterId: found.matter?.id, body: req.body })); } catch (err) { sendError(res, err); }
  })
);

router.post(
  "/:id/cdd/:checkId/refresh",
  asyncHandler(async (req, res) => {
    const client = await findVisibleClient(req.user, req.params.id);
    if (!client) return res.status(404).json({ error: "Client not found." });
    try {
      const { row, changed } = await refreshEid(req.params.checkId, req.user.id);
      if (row.client_id !== client.id) return res.status(404).json({ error: "ID check not found." });
      res.json({ status: row.status, changed });
    } catch (err) { sendError(res, err); }
  })
);

// Demo provider only: pretend the client has completed the check, then fetch the result.
router.post(
  "/:id/cdd/:checkId/simulate",
  asyncHandler(async (req, res) => {
    const client = await findVisibleClient(req.user, req.params.id);
    if (!client) return res.status(404).json({ error: "Client not found." });
    const row = (await query(`SELECT * FROM cdd_checks WHERE id = $1 AND client_id = $2`, [req.params.checkId, client.id])).rows[0];
    if (!row || row.provider !== "demo") return res.status(404).json({ error: "Only demo checks can be simulated." });
    await query(`UPDATE cdd_checks SET provider_state = $2::jsonb WHERE id = $1`, [row.id, JSON.stringify(idProviderFor("demo").simulate(row))]);
    try {
      const { row: after } = await refreshEid(row.id, req.user.id);
      res.json({ status: after.status });
    } catch (err) { sendError(res, err); }
  })
);

router.post(
  "/:id/cdd/:checkId/sign-off",
  asyncHandler(async (req, res) => {
    const client = await findVisibleClient(req.user, req.params.id);
    if (!client) return res.status(404).json({ error: "Client not found." });
    try {
      res.json(await signOff({ user: req.user, client, checkId: req.params.checkId, riskLevel: req.body.riskLevel, riskNotes: req.body.riskNotes }));
    } catch (err) { sendError(res, err); }
  })
);

router.post(
  "/:id/cdd/:checkId/cancel",
  asyncHandler(async (req, res) => {
    const client = await findVisibleClient(req.user, req.params.id);
    if (!client) return res.status(404).json({ error: "Client not found." });
    try { res.json(await cancelCheck({ user: req.user, client, checkId: req.params.checkId })); } catch (err) { sendError(res, err); }
  })
);

/** POST /integrations/id/:provider/webhook — a provider telling us a check has finished (no login; the provider verifies itself). */
const idWebhookRouter = express.Router();
idWebhookRouter.post(
  "/:provider/webhook",
  asyncHandler(async (req, res) => {
    const provider = idProviderFor(req.params.provider);
    if (!provider) return res.status(404).json({ error: "Unknown provider." });
    try {
      const { providerRef } = await provider.handleWebhook(req);
      const row = (await query(`SELECT id FROM cdd_checks WHERE provider = $1 AND provider_ref = $2`, [provider.key, providerRef])).rows[0];
      if (!row) return res.status(404).json({ error: "Unknown check." });
      await refreshEid(row.id, null);
      res.json({ ok: true });
    } catch (err) { sendError(res, err); }
  })
);

module.exports = router;
module.exports.idWebhookRouter = idWebhookRouter;
module.exports.createClient = createClient;
module.exports.checkClient = checkClient;
module.exports.findVisibleClient = findVisibleClient;
module.exports.ID_METHODS = ID_METHODS;
