/**
 * Matters: the router every matters/*.js file adds its routes to, and the helpers
 * and rules they share (who can see or sign off a file, stage checks, loading a
 * file's details…).
 */
const { AREA_BY_KEY, CONVEYANCING_STAGES, stagesFor } = require("../../config/areas");
const asyncHandler = require("../../utils/asyncHandler");
const { billingSummary } = require("../billing");
const { canUseDepartment, loadUserAccess, matterVisibilityClause } = require("../../utils/permissions");
const { cddBlockers } = require("../../services/cdd");
const { detailFieldsFor } = require("../../config/matterDetails");
const express = require("express");
const { familyDetail } = require("../family");
const multer = require("multer");
const { otherSideBlockers } = require("../../services/quality");
const { pool, query } = require("../../db");
const { practiceDetail } = require("../lists");
const { privateClientDetail } = require("../privateClient");
const { requireAuth } = require("../../middleware/auth");
const { searchOrdersFor } = require("../searchOrders");
const { standardTasksFor } = require("../../utils/stageTasks");
const { ukToday, DATE_RE } = require("../../utils/dates");

const router = express.Router();

router.use(requireAuth);

function logActivity(client, matterId, userId, type, text) {
  return client.query(
    `INSERT INTO activity_log (matter_id, user_id, type, text) VALUES ($1, $2, $3, $4)`,
    [matterId, userId, type, text]
  );
}

/**
 * Loads a matter's full nested detail: the matter row plus every related
 * collection. Run as parallel queries rather than one giant join — simpler
 * to read and reason about, and each of these hits an indexed matter_id
 * column so it's cheap even on a large caseload.
 */
async function loadMatterDetail(matterId, user, row = null) {
  // Linked matters are only shown if the user could open them.
  const linkVisibility = matterVisibilityClause(user, 2);
  const [matter, documents, emails, enquiries, searches, undertakings, tasks, activity, links, replies, comments, bank, clients, parties, deadlines, folders] = await Promise.all([
    row ? { rows: [row] } : query(`SELECT * FROM matters WHERE id = $1`, [matterId]),
    query(`SELECT * FROM documents WHERE matter_id = $1 ORDER BY doc_date DESC NULLS LAST, created_at DESC`, [matterId]),
    query(`SELECT * FROM emails WHERE matter_id = $1 ORDER BY email_date DESC, created_at DESC`, [matterId]),
    query(`SELECT * FROM enquiries WHERE matter_id = $1 ORDER BY number ASC`, [matterId]),
    query(`SELECT * FROM searches WHERE matter_id = $1 ORDER BY date_ordered DESC NULLS LAST`, [matterId]),
    query(`SELECT * FROM undertakings WHERE matter_id = $1 ORDER BY date_given DESC NULLS LAST`, [matterId]),
    query(
      `SELECT t.*, u.name AS assigned_to_name FROM tasks t LEFT JOIN users u ON u.id = t.assigned_to
       WHERE t.matter_id = $1 ORDER BY (t.status = 'Open') DESC, t.due_date ASC NULLS LAST`,
      [matterId]
    ),
    query(`SELECT * FROM activity_log WHERE matter_id = $1 ORDER BY occurred_at DESC LIMIT 100`, [matterId]),
    query(
      `SELECT linked_matter_id AS id, m.reference, m.address, m.client, m.type, m.current_stage_index, m.target_completion
       FROM matter_links l JOIN matters m ON m.id = l.linked_matter_id
       WHERE l.matter_id = $1 ${linkVisibility.clause}`,
      [matterId, ...linkVisibility.params]
    ),
    query(
      `SELECT r.*, u.name AS created_by_name, em.subject AS source_email_subject
       FROM enquiry_replies r JOIN enquiries e ON e.id = r.enquiry_id
       LEFT JOIN users u ON u.id = r.created_by LEFT JOIN emails em ON em.id = r.source_email_id
       WHERE e.matter_id = $1 ORDER BY r.date_received ASC, r.created_at ASC`,
      [matterId]
    ),
    query(
      `SELECT c.*, u.name AS created_by_name
       FROM enquiry_comments c JOIN enquiries e ON e.id = c.enquiry_id LEFT JOIN users u ON u.id = c.created_by
       WHERE e.matter_id = $1 ORDER BY c.created_at ASC`,
      [matterId]
    ),
    query(
      `SELECT b.*, eu.name AS entered_by_name, vu.name AS verified_by_name
       FROM client_bank_details b LEFT JOIN users eu ON eu.id = b.entered_by LEFT JOIN users vu ON vu.id = b.verified_by
       WHERE b.matter_id = $1 ORDER BY b.entered_at DESC`,
      [matterId]
    ),
    query(
      `SELECT c.*, to_char(c.id_review_due, 'YYYY-MM-DD') AS id_review_due, vu.name AS id_verified_by_name,
              (SELECT k.status FROM cdd_checks k WHERE k.client_id = c.id AND k.status IN ('requested', 'collected')
               ORDER BY k.created_at DESC LIMIT 1) AS cdd_open_status
       FROM matter_clients mc JOIN clients c ON c.id = mc.client_id
       LEFT JOIN users vu ON vu.id = c.id_verified_by WHERE mc.matter_id = $1 ORDER BY c.name`,
      [matterId]
    ),
    query(`SELECT * FROM matter_parties WHERE matter_id = $1 ORDER BY created_at`, [matterId]),
    query(
      `SELECT d.*, to_char(d.due_date, 'YYYY-MM-DD') AS due_date, to_char(d.due_time, 'HH24:MI') AS due_time, u.name AS done_by_name
       FROM deadlines d LEFT JOIN users u ON u.id = d.done_by WHERE d.matter_id = $1 ORDER BY d.due_date, d.due_time NULLS FIRST`,
      [matterId]
    ),
    query(`SELECT id, name, position FROM document_folders WHERE matter_id = $1 ORDER BY position, lower(name)`, [matterId]),
  ]);

  if (!matter.rows.length) return null;

  return {
    ...matter.rows[0],
    documents: documents.rows,
    folders: folders.rows,
    emails: emails.rows,
    enquiries: enquiries.rows.map((q) => ({
      ...q,
      replies: replies.rows.filter((r) => r.enquiry_id === q.id),
      comments: comments.rows.filter((c) => c.enquiry_id === q.id),
    })),
    searches: searches.rows,
    undertakings: undertakings.rows,
    tasks: tasks.rows,
    activity: activity.rows,
    linkedMatters: links.rows,
    bankDetails: bank.rows,
    clients: clients.rows,
    parties: parties.rows,
    deadlines: deadlines.rows,
    billing: await billingSummary({ query }, matterId),
    detailFields: detailFieldsFor(matter.rows[0].department, matter.rows[0].type),
    standardTasks: standardTasksFor(matter.rows[0].type),
    ...(matter.rows[0].department === "private_client" ? await privateClientDetail(matter.rows[0]) : {}),
    ...(matter.rows[0].department === "family" ? await familyDetail(matter.rows[0]) : {}),
    ...(matter.rows[0].department === "conveyancing" ? { searchOrders: await searchOrdersFor(matterId) } : {}),
    ...(await practiceDetail(matter.rows[0])),
  };
}

/**
 * Next free number for <prefix>-<year>-NNNN references in this firm (each
 * department has its own prefix: CV for conveyancing, FAM for family…). Uses the
 * highest existing number rather than a count, so imported references (which
 * can have gaps or start high) never collide with newly created ones.
 */
async function nextReferenceNumber(db, firmId, year, prefix = "CV") {
  const result = await db.query(
    `SELECT coalesce(max(substring(reference FROM '^' || $3 || '-[0-9]{4}-([0-9]+)$')::int), 0) AS max
     FROM matters WHERE firm_id = $1 AND reference LIKE $2`,
    [firmId, `${prefix}-${year}-%`, prefix]
  );
  return result.rows[0].max + 1;
}

const formatReference = (year, n, prefix = "CV") => `${prefix}-${year}-${String(n).padStart(4, "0")}`;

/** A matter's department, type and stage names (for validating / naming stage moves). */
async function matterStages(db, matterId) {
  const m = (await db.query(`SELECT department, type, current_stage_index FROM matters WHERE id = $1`, [matterId])).rows[0];
  if (!m) return null;
  return { ...m, stages: stagesFor(m.department, m.type) };
}

function badStage(res, stages) {
  return res.status(400).json({ error: `stageIndex must be between 0 and ${stages.length - 1}.` });
}

const EXCHANGE_INDEX = CONVEYANCING_STAGES.indexOf("Exchange");

/**
 * Checks before a matter may move to Exchange or beyond (from before it),
 * when the firm has them switched on. Returns a list of plain-English
 * reasons it can't yet — empty means OK.
 */
async function exchangeBlockers(db, firmId, matterId, toStage) {
  if (toStage < EXCHANGE_INDEX) return [];
  const firm = (await db.query(`SELECT require_exchange_checks FROM firms WHERE id = $1`, [firmId])).rows[0];
  if (firm && firm.require_exchange_checks === false) return [];
  const m = (await db.query(
    `SELECT current_stage_index, department, type, lender, pre_exchange_confirmed_by, deposit_received_date,
            to_char(mortgage_offer_expiry, 'YYYY-MM-DD') AS expiry, to_char(target_completion, 'YYYY-MM-DD') AS completion
     FROM matters WHERE id = $1`,
    [matterId]
  )).rows[0];
  if (!m || m.department !== "conveyancing" || m.current_stage_index >= EXCHANGE_INDEX) return [];

  const reasons = [];
  if (!m.pre_exchange_confirmed_by) reasons.push("The pre-exchange review hasn't been confirmed.");
  if (m.lender && (m.type === "Purchase" || m.type === "Remortgage")) {
    const needed = m.completion || ukToday();
    if (!m.expiry) reasons.push("The mortgage offer expiry date isn't recorded.");
    else if (m.expiry < needed) {
      reasons.push(m.completion
        ? `The mortgage offer expires (${m.expiry}) before the target completion date (${m.completion}).`
        : `The mortgage offer expired on ${m.expiry}.`);
    }
  }
  if (m.type === "Purchase" && !m.deposit_received_date) reasons.push("The deposit hasn't been marked as received.");
  return reasons;
}

/** Everything holding a move to `toStage`: client ID checks, then the pre-exchange checks. */
async function stageBlockers(db, firmId, matterId, toStage) {
  const { stages } = await matterStages(db, matterId);
  const reasons = [
    ...(await cddBlockers(db, firmId, matterId, toStage, stages.length)),
    ...(await exchangeBlockers(db, firmId, matterId, toStage)),
    ...(await otherSideBlockers(db, firmId, matterId, toStage)),
  ];
  return { reasons, stageName: stages[toStage] };
}

function blockedResponse(res, blocked) {
  return res.status(400).json({
    error: `This matter can't move to ${blocked.stageName} yet:\n• ${blocked.reasons.join("\n• ")}`,
    exchangeBlockers: blocked.reasons,
  });
}

/** Whether the firm requires sign-off for fee earners' stage moves. */
async function firmRequiresSignoff(firmId) {
  const result = await query(`SELECT require_stage_signoff FROM firms WHERE id = $1`, [firmId]);
  return result.rows[0]?.require_stage_signoff ?? true;
}

/**
 * Who can move a matter's stage directly, and sign off others' requests:
 * the matter's own fee earner, or a supervisor who supervises the matter or
 * its fee earner. Secretaries, assistants and admins can't — admin is a
 * system role, not part of the file's chain of responsibility.
 */
const SIGNOFF_CLAUSE = (userParam) => `(
  m.fee_earner_id = $${userParam + 1}
  OR ($${userParam}::text = 'supervisor' AND (m.supervisor_id = $${userParam + 1} OR fe.supervisor_id = $${userParam + 1}))
)`;

/** Who can change a matter's fee earner or supervisor: an admin, or a supervisor responsible for the matter. */
async function canReassign(user, matterId) {
  if (user.role === "admin") return true;
  return user.role === "supervisor" && (await canSignOff(user, matterId));
}

/** Sends 403 unless the user is the matter's fee earner or a supervisor responsible for it. */
async function assertCanSignOff(req, res, matterId, what) {
  if (await canSignOff(req.user, matterId)) return true;
  res.status(403).json({ error: `Only the matter's fee earner or their supervisor can ${what}.` });
  return false;
}

async function canSignOff(user, matterId) {
  const result = await query(
    `SELECT 1 FROM matters m LEFT JOIN users fe ON fe.id = m.fee_earner_id
     WHERE m.id = $1 AND m.firm_id = $2 AND ${SIGNOFF_CLAUSE(3)}`,
    [matterId, user.firmId, user.role, user.id]
  );
  return result.rows.length > 0;
}

/**
 * Checks a member of staff can be given a task on this matter: active, in
 * the firm, and able to see the matter under their own role's visibility.
 * Returns { user } or { error }.
 */
async function checkAssignee(db, firmId, matterId, assigneeId) {
  const user = await loadUserAccess(db, assigneeId, firmId);
  if (!user) return { error: "That person isn't a member of staff." };
  if (!user.active) return { error: `${user.name}'s account is deactivated.` };
  const visibility = matterVisibilityClause(user, 3);
  const visible = await db.query(
    `SELECT 1 FROM matters m WHERE m.id = $1 AND m.firm_id = $2 ${visibility.clause}`,
    [matterId, firmId, ...visibility.params]
  );
  if (!visible.rows.length) return { error: `${user.name} can't see this matter, so can't be given tasks on it.` };
  return { user };
}

/**
 * A matter's fee earner or supervisor must be active staff in the firm who
 * work in the matter's department (otherwise they couldn't see the matter).
 * Returns an error message or null; blank means "nobody".
 */
async function checkTeamMember(db, firmId, userId, department, label) {
  if (!userId) return null;
  const user = await loadUserAccess(db, userId, firmId);
  if (!user) return `That ${label} isn't a member of staff.`;
  if (!user.active) return `${user.name}'s account is deactivated, so they can't be the ${label}.`;
  if (!canUseDepartment(user, department)) return `${user.name} doesn't work in ${AREA_BY_KEY[department]?.name || department}, so can't be the ${label}.`;
  return null;
}

/** Confirms the requesting user is allowed to see this matter before any nested-resource write proceeds. */
async function assertMatterVisible(req, res, matterId) {
  const params = [matterId, req.user.firmId];
  const visibility = matterVisibilityClause(req.user, 3);
  params.push(...visibility.params);

  const result = await query(
    `SELECT id FROM matters m WHERE m.id = $1 AND m.firm_id = $2 ${visibility.clause}`,
    params
  );
  if (!result.rows.length) {
    res.status(404).json({ error: "Matter not found." });
    return false;
  }
  return true;
}

// -----------------------------------------------------------------------
// POST /matters/import — bulk import from a spreadsheet (admin only)
//
// Body: { rows: [{ <header>: <value> }...], dryRun: boolean }. Every row is
// validated first; with dryRun (or if any row has a problem) nothing is
// written and the per-row problems come back. Otherwise all rows are
// inserted in one transaction — all or nothing.
// -----------------------------------------------------------------------
const MAX_IMPORT_ROWS = 1000;

// -----------------------------------------------------------------------
// Client bank details (where sale proceeds / surplus are sent)
//   POST /matters/:id/bank-details            — record new details (unverified)
//   POST /matters/:id/bank-details/:bid/verify — confirm them (fee earner / supervisor)
// New details always start unverified and replace the previous set, so a
// change of account (the classic email-interception fraud) can't slip
// through on an earlier verification.
// -----------------------------------------------------------------------
const VERIFY_METHODS = ["Phone call to number on file", "In person with ID", "Video call", "Other"];

// -----------------------------------------------------------------------
// PATCH /matters/:id — update core fields (address, parties, dates, notes, team, stage)
// -----------------------------------------------------------------------
const PATCHABLE_FIELDS = {
  address: "address", client: "client", type: "type", price: "price",
  feeEarnerId: "fee_earner_id", supervisorId: "supervisor_id",
  otherSideSolicitor: "other_side_solicitor", otherSideSolicitorEmail: "other_side_solicitor_email",
  estateAgent: "estate_agent", lender: "lender",
  targetExchange: "target_exchange", targetCompletion: "target_completion",
  actualExchange: "actual_exchange", actualCompletion: "actual_completion",
  mortgageOfferExpiry: "mortgage_offer_expiry", notes: "notes",
  preExchangeChecklist: "pre_exchange_checklist",
  clientAddress: "client_address", clientEmail: "client_email", clientPhone: "client_phone",
  clientSalutation: "client_salutation",
  tenure: "tenure", titleNumber: "title_number", registeredProprietor: "registered_proprietor",
  leaseTerm: "lease_term", groundRent: "ground_rent", serviceCharge: "service_charge",
  deposit: "deposit", sdlt: "sdlt", mortgageConditions: "mortgage_conditions",
  sdltBuyerType: "sdlt_buyer_type", sdltNonResident: "sdlt_non_resident",
  depositReceivedDate: "deposit_received_date", os1PriorityExpiry: "os1_priority_expiry",
  leaseYearsRemaining: "lease_years_remaining",
  mortgageAdvance: "mortgage_advance", redemptionAmount: "redemption_amount", agentFee: "agent_fee",
  fundsReceived: "funds_received", costs: "costs", funding: "funding", feeEstimate: "fee_estimate",
};

// Fields that can also be supplied when a matter is first opened (POST /matters).
const EXTRA_CREATE_FIELDS = [
  "clientAddress", "clientEmail", "clientPhone", "clientSalutation",
  "tenure", "titleNumber", "registeredProprietor", "leaseTerm", "groundRent", "serviceCharge",
  "deposit", "sdlt", "mortgageConditions",
];

const TENURES = ["Freehold", "Leasehold", "Share of freehold", "Commonhold"];

// Empty strings from cleared optional form fields are stored as NULL (date and
// numeric columns reject ""). address/client/type/notes are NOT NULL text.
const KEEP_BLANK = new Set(["address", "client", "type", "notes"]);

const blankToNull = (key, v) => (v === "" && !KEEP_BLANK.has(key) ? null : v);

// JSONB columns need their JS value serialized before going to Postgres —
// everything else in PATCHABLE_FIELDS is a plain scalar and passes through as-is.
const JSON_FIELDS = new Set(["preExchangeChecklist", "costs"]);

// -----------------------------------------------------------------------
// Document files — the actual file behind a document record, stored in
// Postgres (document_files). One file per document; uploading again
// replaces it.
// -----------------------------------------------------------------------
const MAX_FILE_BYTES = 10 * 1024 * 1024;

// Extension → MIME type we serve it back as. Anything not listed is
// refused, which also keeps out HTML/SVG/scripts that a browser might run.
const ALLOWED_FILE_TYPES = {
  ".pdf": "application/pdf",
  ".doc": "application/msword",
  ".docx": "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  ".xls": "application/vnd.ms-excel",
  ".xlsx": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  ".rtf": "application/rtf",
  ".txt": "text/plain",
  ".csv": "text/csv",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".png": "image/png",
  ".gif": "image/gif",
  ".heic": "image/heic",
  ".tif": "image/tiff",
  ".tiff": "image/tiff",
  ".msg": "application/vnd.ms-outlook",
  ".eml": "message/rfc822",
};

const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: MAX_FILE_BYTES, files: 1 } });

function receiveFile(req, res, next) {
  upload.single("file")(req, res, (err) => {
    if (err?.code === "LIMIT_FILE_SIZE") {
      return res.status(413).json({ error: `Files must be ${MAX_FILE_BYTES / 1024 / 1024} MB or smaller.` });
    }
    if (err) return res.status(400).json({ error: "Couldn't read the uploaded file." });
    next();
  });
}

// -----------------------------------------------------------------------
// Emails — includes the same auto-match-to-enquiries logic as the frontend
// prototype, now running once, server-side, instead of per-browser.
// -----------------------------------------------------------------------

/** Mirrors the frontend's parseEnquiryReplies heuristic: pulls numbered replies out of an email body. */
function parseEnquiryReplies(body) {
  if (!body) return {};
  const lines = body.split(/\n+/);
  const found = {};
  let currentNum = null;
  let buffer = [];
  const flush = () => {
    if (currentNum !== null && buffer.length) found[currentNum] = buffer.join(" ").trim();
  };
  for (const line of lines) {
    const m = line.match(/^\s*(\d{1,2})[.)\:]\s+(.*)$/);
    if (m) {
      flush();
      currentNum = parseInt(m[1], 10);
      buffer = [m[2]];
    } else if (currentNum !== null && line.trim()) {
      buffer.push(line.trim());
    }
  }
  flush();
  return found;
}

async function matchEmailToEnquiries(client_, matterId, email, userId) {
  const replies = parseEnquiryReplies(email.body);
  if (!Object.keys(replies).length) return 0;

  // Outstanding enquiries that don't already have a reply logged from this email
  // (so re-running the match on the same email doesn't log it twice).
  const outstanding = await client_.query(
    `SELECT e.id, e.number FROM enquiries e
     WHERE e.matter_id = $1 AND e.status = 'Outstanding'
       AND NOT EXISTS (SELECT 1 FROM enquiry_replies r WHERE r.enquiry_id = e.id AND r.source_email_id = $2)`,
    [matterId, email.id]
  );

  let matched = 0;
  for (const enquiry of outstanding.rows) {
    if (replies[enquiry.number]) {
      await client_.query(
        `UPDATE enquiries SET status = 'Pending Review', answer = $1, date_answered = $2,
           auto_filled = true, source_email_id = $3, follow_up_notes = ''
         WHERE id = $4`,
        [replies[enquiry.number], email.email_date, email.id, enquiry.id]
      );
      await client_.query(
        `INSERT INTO enquiry_replies (enquiry_id, reply, date_received, source_email_id, created_by) VALUES ($1,$2,$3,$4,$5)`,
        [enquiry.id, replies[enquiry.number], email.email_date, email.id, userId]
      );
      matched++;
    }
  }
  return matched;
}

// Status labels as staff see them (the stored values predate the wording).
// Null prototype, so names like "constructor" aren't mistaken for statuses.
const ENQUIRY_STATUS_LABELS = Object.assign(Object.create(null), { Outstanding: "Raised", "Pending Review": "Response received", Answered: "Satisfactory" });

/** Loads an enquiry, checking it belongs to the matter. */
async function findEnquiry(db, matterId, enquiryId) {
  const result = await db.query(`SELECT * FROM enquiries WHERE id = $1 AND matter_id = $2`, [enquiryId, matterId]);
  return result.rows[0] || null;
}

// -----------------------------------------------------------------------
// Tasks / reminders
// -----------------------------------------------------------------------

/** A task's stage: null if not given, the index if it's one of the matter's stages, false if not. */
async function taskStage(matterId, value) {
  if (value === undefined || value === null || value === "") return null;
  const { stages } = await matterStages({ query }, matterId);
  return Number.isInteger(value) && value >= 0 && value < stages.length ? value : false;
}

// -----------------------------------------------------------------------
// Corrections: edit / delete items added by mistake. Every change is
// written to the matter's activity log, so the history shows what was
// removed or changed, when and by whom.
// -----------------------------------------------------------------------

/** Deletes one row belonging to the matter and logs it. `describe` builds the log text from the row. */
function deleteRoute(path, table, idParam, label, describe, before, guard) {
  router.delete(
    path,
    asyncHandler(async (req, res) => {
      if (!(await assertMatterVisible(req, res, req.params.id))) return;
      if (guard) {
        const row = (await query(`SELECT * FROM ${table} WHERE id = $1 AND matter_id = $2`, [req.params[idParam], req.params.id])).rows[0];
        if (row) {
          const problem = await guard(req, row);
          if (problem) return res.status(403).json({ error: problem });
        }
      }
      const client_ = await pool.connect();
      try {
        await client_.query("BEGIN");
        const row = (await client_.query(`SELECT * FROM ${table} WHERE id = $1 AND matter_id = $2`, [req.params[idParam], req.params.id])).rows[0];
        if (!row) {
          await client_.query("ROLLBACK");
          return res.status(404).json({ error: `${label} not found.` });
        }
        if (before) await before(client_, row);
        await client_.query(`DELETE FROM ${table} WHERE id = $1`, [row.id]);
        await logActivity(client_, req.params.id, req.user.id, "edit", `Deleted ${describe(row)}`);
        await client_.query("COMMIT");
        res.status(204).send();
      } catch (err) {
        await client_.query("ROLLBACK");
        throw err;
      } finally {
        client_.release();
      }
    })
  );
}

// -----------------------------------------------------------------------
// Diary: hearings, limitation dates and other deadlines on the matter
// -----------------------------------------------------------------------
const DEADLINE_KINDS = ["hearing", "limitation", "court_deadline", "filing", "other"];



const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;

function checkDeadline(b, partial) {
  if ((!partial || b.title !== undefined) && !String(b.title || "").trim()) return "Give the deadline a title.";
  if ((!partial || b.dueDate !== undefined) && !DATE_RE.test(String(b.dueDate || ""))) return "Enter the due date.";
  if (b.dueTime && !TIME_RE.test(b.dueTime)) return "The time should look like 10:30.";
  if (b.kind !== undefined && !DEADLINE_KINDS.includes(b.kind)) return `kind must be one of: ${DEADLINE_KINDS.join(", ")}.`;
  if (b.status !== undefined && !["open", "done"].includes(b.status)) return "status must be open or done.";
  return null;
}

const SELECT_DEADLINE = `*, to_char(due_date, 'YYYY-MM-DD') AS due_date, to_char(due_time, 'HH24:MI') AS due_time`;

/** Guards for corrections. Undertakings are the fee earner's / supervisor's; documents and diary entries
 *  can be removed by whoever added them, the fee earner, their supervisor or an admin. */
const undertakingGuard = async (req, row) =>
  (await canSignOff(req.user, row.matter_id)) ? null : "Only the matter's fee earner or their supervisor can change or delete an undertaking.";

const addedByOrResponsible = (what) => async (req, row) =>
  row.created_by === req.user.id || req.user.role === "admin" || (await canSignOff(req.user, row.matter_id))
    ? null
    : `Only whoever added this ${what}, the matter's fee earner, their supervisor or an admin can delete it.`;

/** Generic field edit for one row on the matter; `fields` maps body keys to columns (+ optional validator). */
function editRoute(path, table, idParam, label, fields, describe, guard) {
  router.patch(
    path,
    asyncHandler(async (req, res) => {
      if (!(await assertMatterVisible(req, res, req.params.id))) return;
      const row = (await query(`SELECT * FROM ${table} WHERE id = $1 AND matter_id = $2`, [req.params[idParam], req.params.id])).rows[0];
      if (!row) return res.status(404).json({ error: `${label} not found.` });
      if (guard) {
        const problem = await guard(req, row);
        if (problem) return res.status(403).json({ error: problem });
      }
      const setClauses = [];
      const params = [];
      for (const [key, { column, required, oneOf }] of Object.entries(fields)) {
        if (!(key in req.body)) continue;
        let value = req.body[key];
        if (typeof value === "string") value = value.trim();
        if (value === "") value = null;
        if (required && value === null) return res.status(400).json({ error: `${key} can't be blank.` });
        if (oneOf && value !== null && !oneOf.includes(value)) return res.status(400).json({ error: `${key} must be one of: ${oneOf.join(", ")}.` });
        params.push(value);
        setClauses.push(`${column} = $${params.length}`);
      }
      if (!setClauses.length) return res.status(400).json({ error: "No recognised fields to update." });
      params.push(row.id);
      const result = await query(`UPDATE ${table} SET ${setClauses.join(", ")} WHERE id = $${params.length} RETURNING *`, params);
      await query(`INSERT INTO activity_log (matter_id, user_id, type, text) VALUES ($1,$2,'edit',$3)`,
        [req.params.id, req.user.id, `Edited ${describe(result.rows[0])}`]);
      res.json(result.rows[0]);
    })
  );
}

module.exports = { router, logActivity, loadMatterDetail, nextReferenceNumber, formatReference, matterStages, badStage, EXCHANGE_INDEX, exchangeBlockers, stageBlockers, blockedResponse, firmRequiresSignoff, SIGNOFF_CLAUSE, canReassign, assertCanSignOff, canSignOff, checkAssignee, checkTeamMember, assertMatterVisible, MAX_IMPORT_ROWS, VERIFY_METHODS, PATCHABLE_FIELDS, EXTRA_CREATE_FIELDS, TENURES, KEEP_BLANK, blankToNull, JSON_FIELDS, MAX_FILE_BYTES, ALLOWED_FILE_TYPES, upload, receiveFile, parseEnquiryReplies, matchEmailToEnquiries, ENQUIRY_STATUS_LABELS, findEnquiry, taskStage, deleteRoute, DEADLINE_KINDS, DATE_RE, TIME_RE, checkDeadline, SELECT_DEADLINE, undertakingGuard, addedByOrResponsible, editRoute };
