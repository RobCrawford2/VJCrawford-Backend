/**
 * Client due diligence (ID & AML checks) as a process:
 *
 *   1. anyone on the file starts it: sends an electronic ID check through the
 *      firm's provider, or records the ID documents seen by hand ("collected")
 *   2. the result comes back (provider) — the report is filed on the file
 *   3. a fee earner or supervisor responsible for one of the client's files
 *      reviews it, sets the AML risk level and signs it off
 *   4. the client is due a re-check after the firm's period (sooner if high risk)
 *
 * While the firm has "hold files until ID is checked" on, a file can't move
 * past its ID & AML stage (or have bank details verified for payment) until
 * every client on it has a signed-off check that is still in date.
 */
const { query, pool } = require("../db");
const { ukToday } = require("../utils/dates");
const { providerFor } = require("../integrations/idProviders");
const { addMonths } = require("./compliance");

const OPEN = ["requested", "collected"];
const SCREENING = ["not_done", "clear", "match_reviewed"];
const ID_STAGE_INDEX = 1; // every department's second stage is its ID / AML stage

const httpError = (status, message) => Object.assign(new Error(message), { status });
const fmt = (d) => new Date(`${String(d).slice(0, 10)}T12:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric" });

/** Where a client's checks stand. */
async function clientCdd(clientId, db = { query }) {
  const rows = (await db.query(
    `SELECT k.*, to_char(k.verified_on, 'YYYY-MM-DD') AS verified_on, to_char(k.review_due, 'YYYY-MM-DD') AS review_due,
            cu.name AS created_by_name, su.name AS signed_off_by_name, d.name AS document_name, m.reference AS matter_reference
     FROM cdd_checks k
     LEFT JOIN users cu ON cu.id = k.created_by LEFT JOIN users su ON su.id = k.signed_off_by
     LEFT JOIN documents d ON d.id = k.document_id LEFT JOIN matters m ON m.id = k.matter_id
     WHERE k.client_id = $1 ORDER BY k.created_at DESC`,
    [clientId]
  )).rows;
  const open = rows.find((r) => OPEN.includes(r.status)) || null;
  const current = rows.find((r) => r.status === "signed_off") || null;
  const today = ukToday();
  let state = "none";
  if (open) state = open.status === "requested" ? "requested" : "awaiting_signoff";
  else if (current) {
    if (current.review_due && current.review_due < today) state = "overdue";
    else if (current.review_due && current.review_due <= addMonths(today, 1)) state = "due_soon";
    else state = "current";
  }
  return { state, open, current, history: rows };
}

/** Whether a client (row with the clients.id_* summary) has an in-date, signed-off check. */
const isCurrent = (c, today = ukToday()) => !!c.id_verified_on && (!c.id_review_due || String(c.id_review_due).slice(0, 10) >= today);

/** Why a file can't move forward to `toStage` yet because of client ID — empty means OK. */
async function cddBlockers(db, firmId, matterId, toStage, stageCount) {
  const firm = (await db.query(`SELECT require_cdd FROM firms WHERE id = $1`, [firmId])).rows[0];
  if (!firm || !firm.require_cdd) return [];
  const m = (await db.query(`SELECT department, current_stage_index FROM matters WHERE id = $1`, [matterId])).rows[0];
  // Criminal defence work is outside the Money Laundering Regulations; closing a file is always allowed.
  if (!m || m.department === "crime") return [];
  if (toStage <= ID_STAGE_INDEX || toStage <= m.current_stage_index || toStage >= stageCount - 1) return [];
  const clients = (await db.query(
    `SELECT c.name, c.id_verified_on, to_char(c.id_review_due, 'YYYY-MM-DD') AS id_review_due
     FROM matter_clients mc JOIN clients c ON c.id = mc.client_id WHERE mc.matter_id = $1 ORDER BY c.name`,
    [matterId]
  )).rows;
  const today = ukToday();
  return clients.filter((c) => !isCurrent(c, today)).map((c) => (c.id_verified_on
    ? `${c.name}'s ID check is out of date (a re-check was due on ${fmt(c.id_review_due)}).`
    : `${c.name}'s ID check hasn't been signed off by the fee earner.`));
}

/** Clients on a file who aren't checked, for holding payments. Returns names. */
async function uncheckedClients(db, firmId, matterId) {
  const firm = (await db.query(`SELECT require_cdd FROM firms WHERE id = $1`, [firmId])).rows[0];
  if (!firm || !firm.require_cdd) return [];
  const m = (await db.query(`SELECT department FROM matters WHERE id = $1`, [matterId])).rows[0];
  if (!m || m.department === "crime") return [];
  const clients = (await db.query(
    `SELECT c.name, c.id_verified_on, to_char(c.id_review_due, 'YYYY-MM-DD') AS id_review_due
     FROM matter_clients mc JOIN clients c ON c.id = mc.client_id WHERE mc.matter_id = $1`,
    [matterId]
  )).rows;
  return clients.filter((c) => !isCurrent(c)).map((c) => c.name);
}

/** Whether the user can sign off this client's check: fee earner or responsible supervisor on one of their files. */
async function canSignOffClient(user, clientId) {
  if (user.role === "secretary" || user.role === "assistant") return false;
  const onFiles = (await query(`SELECT 1 FROM matter_clients WHERE client_id = $1 LIMIT 1`, [clientId])).rows.length > 0;
  if (!onFiles) return true; // a client not yet on a file: any fee earner, supervisor or admin
  const r = await query(
    `SELECT 1 FROM matter_clients mc JOIN matters m ON m.id = mc.matter_id LEFT JOIN users fe ON fe.id = m.fee_earner_id
     WHERE mc.client_id = $1 AND m.firm_id = $2 AND (
       m.fee_earner_id = $3 OR ($4 = 'supervisor' AND (m.supervisor_id = $3 OR fe.supervisor_id = $3))
     ) LIMIT 1`,
    [clientId, user.firmId, user.id, user.role]
  );
  return r.rows.length > 0;
}

async function logOnFiles(db, clientId, userId, text, onlyMatterId = null) {
  await db.query(
    `INSERT INTO activity_log (matter_id, user_id, type, text)
     SELECT mc.matter_id, $2, 'note', $3 FROM matter_clients mc WHERE mc.client_id = $1 ${onlyMatterId ? "AND mc.matter_id = $4" : ""}`,
    onlyMatterId ? [clientId, userId, text, onlyMatterId] : [clientId, userId, text]
  );
}

async function openCheck(db, clientId) {
  return (await db.query(`SELECT * FROM cdd_checks WHERE client_id = $1 AND status = ANY($2::text[]) ORDER BY created_at DESC LIMIT 1`, [clientId, OPEN])).rows[0] || null;
}

/** Sends the client an electronic ID check through the firm's provider. */
async function requestEid({ user, client, matter }) {
  const firm = (await query(`SELECT name, id_provider FROM firms WHERE id = $1`, [user.firmId])).rows[0];
  const provider = providerFor(firm.id_provider);
  if (!provider) throw httpError(400, "Choose an electronic ID provider in Settings first.");
  if (!provider.isConfigured()) throw httpError(503, `${provider.name} isn't connected yet: ${provider.missingSettings().join("; ")}.`);
  if (await openCheck({ query }, client.id)) throw httpError(409, "There's already an ID check in progress for this client.");
  if (!client.email && !client.phone) throw httpError(400, `Add ${client.name}'s email or mobile number first, so the provider can send them the link.`);
  const sent = await provider.requestCheck({ client, matter, firm, user });
  const row = (await query(
    `INSERT INTO cdd_checks (firm_id, client_id, matter_id, status, provider, provider_ref, provider_state, created_by)
     VALUES ($1,$2,$3,'requested',$4,$5,$6::jsonb,$7) RETURNING *`,
    [user.firmId, client.id, matter ? matter.id : null, provider.key, sent.providerRef, JSON.stringify({ ...(sent.state || {}), link: sent.link || null }), user.id]
  )).rows[0];
  await logOnFiles({ query }, client.id, user.id, `ID check sent to ${client.name} through ${provider.name} (${sent.providerRef})`, matter ? matter.id : null);
  return row;
}

/** Asks the provider for the result; files the report and records the result when it's back. */
async function refreshEid(checkId, userId) {
  const row = (await query(
    `SELECT k.*, c.name AS client_name FROM cdd_checks k JOIN clients c ON c.id = k.client_id WHERE k.id = $1`, [checkId]
  )).rows[0];
  if (!row) throw httpError(404, "ID check not found.");
  if (row.status !== "requested") return { row, changed: false };
  const provider = providerFor(row.provider);
  if (!provider) throw httpError(400, "That provider is no longer available.");
  const reply = await provider.getCheck(row);
  if (reply.status === "pending") return { row, changed: false };

  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const locked = (await client.query(`SELECT * FROM cdd_checks WHERE id = $1 FOR UPDATE`, [checkId])).rows[0];
    if (locked.status !== "requested") { await client.query("ROLLBACK"); return { row: locked, changed: false }; }
    if (reply.status === "failed") {
      const updated = (await client.query(
        `UPDATE cdd_checks SET status = 'cancelled', notes = $2, updated_at = now() WHERE id = $1 RETURNING *`,
        [checkId, `The provider couldn't complete the check: ${reply.error || "no reason given"}`]
      )).rows[0];
      await client.query("COMMIT");
      return { row: updated, changed: true };
    }
    let documentId = null;
    if (reply.report?.data && row.matter_id) {
      const folder = (await client.query(
        `SELECT id FROM document_folders WHERE matter_id = $1 AND lower(name) LIKE '%id%' ORDER BY (lower(name) = 'client care & id') DESC LIMIT 1`,
        [row.matter_id]
      )).rows[0];
      const doc = (await client.query(
        `INSERT INTO documents (matter_id, name, category, doc_date, notes, created_by, folder_id, file_name, file_mime, file_size)
         VALUES ($1,$2,'ID / AML',$3,$4,$5,$6,$7,$8,$9) RETURNING id`,
        [row.matter_id, `ID report — ${row.client_name}`, reply.result.verifiedOn || ukToday(), reply.result.summary || null, userId,
          folder ? folder.id : null, reply.report.fileName, reply.report.mime, reply.report.data.length]
      )).rows[0];
      await client.query(`INSERT INTO document_files (document_id, data, uploaded_by) VALUES ($1,$2,$3)`, [doc.id, reply.report.data, userId]);
      documentId = doc.id;
    }
    const r = reply.result;
    const updated = (await client.query(
      `UPDATE cdd_checks SET status = 'collected', method = $2, verified_on = $3, identity_verified = $4, address_verified = $5,
         screening = $6, pep = $7, source_of_funds = $8, source_of_wealth = $9, notes = $10, document_id = $11, updated_at = now()
       WHERE id = $1 RETURNING *`,
      [checkId, r.method || "Electronic ID check", r.verifiedOn || ukToday(), !!r.identityVerified, !!r.addressVerified,
        SCREENING.includes(r.screening) ? r.screening : "not_done", !!r.pep, r.sourceOfFunds || "", r.sourceOfWealth || "", r.summary || "", documentId]
    )).rows[0];
    await logOnFiles(client, row.client_id, userId, `ID check result back for ${row.client_name} — waiting for the fee earner's sign-off`, row.matter_id);
    await client.query("COMMIT");
    return { row: updated, changed: true };
  } catch (err) {
    await client.query("ROLLBACK");
    throw err;
  } finally {
    client.release();
  }
}

/** Records ID documents seen by hand (or completes an open check). Support staff can do this. */
async function recordManual({ user, client, matterId, body }) {
  const verifiedOn = String(body.verifiedOn || "");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(verifiedOn)) throw httpError(400, "Enter the date the ID was checked.");
  if (!body.method) throw httpError(400, "Choose how ID was checked.");
  const screening = SCREENING.includes(body.screening) ? body.screening : "not_done";
  const values = [
    String(body.method).slice(0, 100), verifiedOn, !!body.identityVerified, !!body.addressVerified, screening, !!body.pep,
    String(body.sourceOfFunds || "").trim().slice(0, 2000), String(body.sourceOfWealth || "").trim().slice(0, 2000), String(body.notes || "").trim().slice(0, 2000),
  ];
  const open = await openCheck({ query }, client.id);
  let row;
  if (open) {
    row = (await query(
      `UPDATE cdd_checks SET status = 'collected', method = $2, verified_on = $3, identity_verified = $4, address_verified = $5,
         screening = $6, pep = $7, source_of_funds = $8, source_of_wealth = $9, notes = $10, updated_at = now() WHERE id = $1 RETURNING *`,
      [open.id, ...values]
    )).rows[0];
  } else {
    row = (await query(
      `INSERT INTO cdd_checks (firm_id, client_id, matter_id, status, method, verified_on, identity_verified, address_verified,
         screening, pep, source_of_funds, source_of_wealth, notes, created_by)
       VALUES ($1,$2,$3,'collected',$4,$5,$6,$7,$8,$9,$10,$11,$12,$13) RETURNING *`,
      [user.firmId, client.id, matterId || null, ...values, user.id]
    )).rows[0];
  }
  await logOnFiles({ query }, client.id, user.id, `ID documents recorded for ${client.name} (${values[0]}) — waiting for the fee earner's sign-off`, matterId || null);
  return row;
}

/** The fee earner's review: sets the risk level and makes the check current. */
async function signOff({ user, client, checkId, riskLevel, riskNotes }) {
  if (!["low", "medium", "high"].includes(riskLevel)) throw httpError(400, "Choose the AML risk level.");
  if (!(await canSignOffClient(user, client.id))) throw httpError(403, "The ID check is signed off by the fee earner (or their supervisor) on one of the client's files.");
  const row = (await query(`SELECT * FROM cdd_checks WHERE id = $1 AND client_id = $2`, [checkId, client.id])).rows[0];
  if (!row) throw httpError(404, "ID check not found.");
  if (row.status !== "collected") throw httpError(400, row.status === "requested" ? "The client hasn't completed the check yet." : "This check can't be signed off.");
  if (!row.identity_verified) throw httpError(400, "Identity hasn't been verified on this check.");
  if (row.screening === "not_done") throw httpError(400, "Sanctions and PEP screening hasn't been done.");
  if ((riskLevel === "high" || row.pep || row.screening === "match_reviewed") && !String(riskNotes || "").trim()) {
    throw httpError(400, "Explain the risk assessment (and any enhanced due diligence) for a high-risk client, a PEP or a screening match.");
  }
  const firm = (await query(`SELECT cdd_recheck_months_high, cdd_recheck_months_standard FROM firms WHERE id = $1`, [user.firmId])).rows[0];
  const months = riskLevel === "high" || row.pep ? firm.cdd_recheck_months_high : firm.cdd_recheck_months_standard;
  const reviewDue = addMonths(ukToday(), months);
  const db = await pool.connect();
  try {
    await db.query("BEGIN");
    const updated = (await db.query(
      `UPDATE cdd_checks SET status = 'signed_off', risk_level = $2, risk_notes = $3, signed_off_by = $4, signed_off_at = now(),
         review_due = $5, updated_at = now() WHERE id = $1 AND status = 'collected' RETURNING *`,
      [checkId, riskLevel, String(riskNotes || "").trim().slice(0, 2000), user.id, reviewDue]
    )).rows[0];
    if (!updated) { await db.query("ROLLBACK"); throw httpError(409, "This check has just been signed off."); }
    await db.query(
      `UPDATE clients SET id_verified_on = $2, id_method = $3, risk_level = $4, id_verified_by = $5, id_review_due = $6 WHERE id = $1`,
      [client.id, row.verified_on, row.method, riskLevel, user.id, reviewDue]
    );
    await logOnFiles(db, client.id, user.id, `ID check for ${client.name} signed off by ${user.name} — ${riskLevel} risk, re-check due ${fmt(reviewDue)}`);
    await db.query("COMMIT");
    return updated;
  } catch (err) {
    if (!err.status) await db.query("ROLLBACK").catch(() => {});
    throw err;
  } finally {
    db.release();
  }
}

async function cancelCheck({ user, client, checkId }) {
  const row = (await query(
    `UPDATE cdd_checks SET status = 'cancelled', updated_at = now() WHERE id = $1 AND client_id = $2 AND status = ANY($3::text[]) RETURNING *`,
    [checkId, client.id, OPEN]
  )).rows[0];
  if (!row) throw httpError(404, "There's no open check to cancel.");
  await logOnFiles({ query }, client.id, user.id, `ID check for ${client.name} cancelled`, row.matter_id);
  return row;
}

module.exports = {
  clientCdd, cddBlockers, uncheckedClients, canSignOffClient, requestEid, refreshEid, recordManual, signOff, cancelCheck,
  isCurrent, SCREENING, ID_STAGE_INDEX,
};
