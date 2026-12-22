/**
 * The records the Conveyancing Quality Scheme (CQS) expects a firm to keep,
 * and the rules around them:
 *
 *   - other side checks   before exchange, the other side's solicitors must
 *                         have been checked as a genuine, regulated firm
 *   - file reviews        each open file is reviewed by someone other than its
 *                         fee earner every N months (firm setting); any actions
 *                         are marked done by the fee earner
 *   - training            CQS mandatory training every N months for the staff
 *                         who need it
 *   - complaints          the register, with the 8-week final response date
 *   - policies & risks    each with an owner and a review date
 */
const { query } = require("../db");
const { ukToday } = require("../utils/dates");
const { addMonths } = require("./compliance");
const { stagesFor, CONVEYANCING_STAGES } = require("../config/areas");

const EXCHANGE_INDEX = CONVEYANCING_STAGES.indexOf("Exchange");
const MANAGERS = ["admin", "supervisor"];
const isManager = (user) => MANAGERS.includes(user.role);
const httpError = (status, message) => Object.assign(new Error(message), { status });
const clean = (v, max = 2000) => String(v ?? "").trim().slice(0, max);
const isDate = (v) => /^\d{4}-\d{2}-\d{2}$/.test(String(v || ""));
const fmt = (d) => new Date(`${String(d).slice(0, 10)}T12:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
const sameFirm = (a, b) => clean(a).toLowerCase().replace(/\s+/g, " ") === clean(b).toLowerCase().replace(/\s+/g, " ");

const OTHER_SIDE_METHODS = [
  "SRA register / Law Society Find a Solicitor",
  "Lawyer Checker",
  "Both the SRA register and Lawyer Checker",
  "CLC register (licensed conveyancers)",
];

const FILE_REVIEW_CHECKLIST = [
  ["client_care", "Client care letter and costs information sent, and terms signed"],
  ["id_aml", "Client ID and AML checks complete, with source of funds where needed"],
  ["conflict", "Conflict check recorded"],
  ["other_side", "Other side's solicitors checked as genuine"],
  ["file_notes", "File notes and correspondence up to date; nothing left unanswered"],
  ["dates", "Key dates, deadlines and undertakings recorded and on track"],
  ["costs", "Costs within the estimate, or the client updated"],
  ["fraud", "No fraud warning signs (changes of bank details, unusual funding, pressure to rush)"],
  ["lender", "Lender's instructions followed (UK Finance Mortgage Lenders' Handbook / BSA)"],
];
const CHECK_ANSWERS = ["yes", "no", "na"];

const COMPLAINT_CATEGORIES = ["service", "delay", "communication", "costs", "outcome", "discrimination", "data protection", "other"];
const FINAL_RESPONSE_WEEKS = 8; // the Legal Ombudsman's limit for the firm to resolve a complaint

/** A starting list; each firm edits it to match its own CQS manual. */
const DEFAULT_POLICIES = [
  ["Client care and complaints handling", "How clients are told about costs, who is handling their matter, and how complaints are dealt with."],
  ["Anti-money laundering and client due diligence", "The firm-wide risk assessment, CDD and enhanced due diligence, source of funds, and reporting to the MLRO."],
  ["Mortgage fraud", "Warning signs of mortgage fraud and when to report to the lender."],
  ["Cybercrime and payment of money", "Confirming bank details by phone, never accepting changes by email, and the client warning in the client care letter."],
  ["Information security and data protection", "Passwords, device security, email, retention and handling data breaches."],
  ["Conflicts of interest", "Checking for conflicts when a matter is opened and acting for both sides."],
  ["Supervision and file review", "Who supervises whom and how often files are reviewed."],
  ["Training and competence", "CQS mandatory training and keeping staff skills up to date."],
  ["Undertakings", "Who may give undertakings and how they're recorded and discharged."],
  ["Business continuity", "What happens if the office, systems or key people are unavailable."],
];
const DEFAULT_RISKS = [
  ["Payment diversion (email interception)", "Criminals changing bank details in emails so money is sent to them.", "high", "high", "Bank details confirmed by phone on a known number; payment held until verified in the system; client warnings."],
  ["Identity fraud / seller impersonation", "Someone posing as the owner to sell or mortgage a property.", "medium", "high", "ID & AML checks signed off by the fee earner; electronic ID; checking the other side's solicitors."],
  ["Money laundering", "Clients using a purchase to launder criminal money.", "medium", "high", "Source of funds checks; risk levels; enhanced due diligence for high-risk clients and PEPs."],
  ["Mortgage fraud", "Misrepresenting price, incentives or the buyer to a lender.", "medium", "high", "Lender handbook checks; reporting changes to the lender; file reviews."],
  ["Missed deadlines", "Missing the OS1 priority period, SDLT return or registration deadline.", "medium", "high", "Key dates and diary reminders; needs-attention list."],
  ["Data breach", "Client data sent to the wrong person or lost.", "medium", "medium", "Information security policy; training."],
  ["Undertakings not met", "Failing to discharge an undertaking on time.", "low", "high", "Undertakings register; supervisor sign-off for undertakings given."],
  ["Key person absence", "A fee earner unavailable with live files.", "medium", "medium", "Supervisors see their team's files; business continuity plan."],
];

/* ---------------------------------------------------------------------- */
/* Matter level                                                            */
/* ---------------------------------------------------------------------- */

async function firmQualitySettings(firmId, db = { query }) {
  return (await db.query(
    `SELECT file_review_months, cqs_training_months, require_other_side_check FROM firms WHERE id = $1`,
    [firmId]
  )).rows[0];
}

const isClosed = (m) => m.current_stage_index >= stagesFor(m.department, m.type).length - 1;

/** When a file's next review is due: N months after the last review, or after it was opened. */
function fileReviewDue(m, lastReviewedOn, months) {
  const from = lastReviewedOn || (m.date_instructed ? String(m.date_instructed).slice(0, 10) : null) || new Date(m.created_at).toISOString().slice(0, 10);
  return addMonths(from, months);
}

/** Everything about the matter for the overview cards and the needs-attention list. */
async function matterQuality(user, m, firmSettings = null) {
  const firm = firmSettings || await firmQualitySettings(user.firmId);
  const [checks, reviews, complaints] = await Promise.all([
    query(
      `SELECT k.*, to_char(k.checked_on, 'YYYY-MM-DD') AS checked_on, u.name AS checked_by_name
       FROM other_side_checks k LEFT JOIN users u ON u.id = k.checked_by WHERE k.matter_id = $1 ORDER BY k.created_at DESC`,
      [m.id]
    ),
    query(
      `SELECT r.*, to_char(r.reviewed_on, 'YYYY-MM-DD') AS reviewed_on, u.name AS reviewer_name, d.name AS actions_done_by_name
       FROM file_reviews r LEFT JOIN users u ON u.id = r.reviewer_id LEFT JOIN users d ON d.id = r.actions_done_by
       WHERE r.matter_id = $1 ORDER BY r.reviewed_on DESC, r.created_at DESC`,
      [m.id]
    ),
    query(
      `SELECT to_char(received_on, 'YYYY-MM-DD') AS received_on FROM complaints WHERE matter_id = $1 AND status = 'open' ORDER BY received_on`,
      [m.id]
    ),
  ]);
  const latestForFirm = checks.rows.find((k) => sameFirm(k.firm_name, m.other_side_solicitor)) || null;
  const closed = isClosed(m);
  const lastReview = reviews.rows[0] || null;
  return {
    otherSide: {
      required: m.department === "conveyancing" && firm.require_other_side_check,
      firmName: m.other_side_solicitor || "",
      current: latestForFirm,
      history: checks.rows,
      methods: OTHER_SIDE_METHODS,
    },
    fileReview: {
      months: firm.file_review_months,
      due: closed ? null : fileReviewDue(m, lastReview?.reviewed_on, firm.file_review_months),
      canReview: canReviewFile(user, m),
      canCompleteActions: user.id === m.fee_earner_id || user.role === "supervisor",
      reviews: reviews.rows,
      checklist: FILE_REVIEW_CHECKLIST.map(([key, label]) => ({ key, label })),
    },
    openComplaints: complaints.rows.map((c) => ({ receivedOn: c.received_on, finalResponseDue: addDays(c.received_on, FINAL_RESPONSE_WEEKS * 7) })),
  };
}

const addDays = (iso, days) => {
  const d = new Date(`${iso}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
};

/** A file is reviewed by a fee earner or supervisor who isn't its own fee earner (admins don't sign things off). */
function canReviewFile(user, m) {
  return ["fee_earner", "supervisor"].includes(user.role) && user.id !== m.fee_earner_id;
}

/** Why a conveyancing file can't exchange yet because of the other side's solicitors — empty means OK. */
async function otherSideBlockers(db, firmId, matterId, toStage) {
  if (toStage < EXCHANGE_INDEX) return [];
  const firm = await firmQualitySettings(firmId, db);
  if (!firm || !firm.require_other_side_check) return [];
  const m = (await db.query(`SELECT department, type, current_stage_index, other_side_solicitor FROM matters WHERE id = $1`, [matterId])).rows[0];
  if (!m || m.department !== "conveyancing" || m.current_stage_index >= EXCHANGE_INDEX) return [];
  if (toStage >= stagesFor(m.department, m.type).length - 1) return []; // closing is never held
  if (!clean(m.other_side_solicitor)) return ["The other side's solicitors aren't recorded on the file, so they haven't been checked as genuine."];
  const checks = (await db.query(`SELECT firm_name, result FROM other_side_checks WHERE matter_id = $1 ORDER BY created_at DESC`, [matterId])).rows;
  const latest = checks.find((k) => sameFirm(k.firm_name, m.other_side_solicitor));
  if (!latest) return [`${m.other_side_solicitor} hasn't been checked as a genuine, regulated firm (SRA register / Lawyer Checker).`];
  if (latest.result === "concerns") return [`Concerns were recorded about ${m.other_side_solicitor} — resolve them and record a new check before exchange.`];
  return [];
}

async function recordOtherSideCheck(user, m, body) {
  const firmName = clean(body.firmName, 200) || clean(m.other_side_solicitor, 200);
  if (!firmName) throw httpError(400, "Enter the other side's firm name.");
  if (!OTHER_SIDE_METHODS.includes(body.method)) throw httpError(400, "Choose how the firm was checked.");
  if (!["verified", "concerns"].includes(body.result)) throw httpError(400, "Say whether the firm checked out.");
  const checkedOn = isDate(body.checkedOn) ? body.checkedOn : ukToday();
  if (checkedOn > ukToday()) throw httpError(400, "The check date can't be in the future.");
  const notes = clean(body.notes);
  if (body.result === "concerns" && !notes) throw httpError(400, "Describe the concerns.");
  if (body.result === "verified" && !body.contactConfirmed) {
    throw httpError(400, "Confirm the firm's phone number or email was taken from the register (not from their letters or emails).");
  }
  const row = (await query(
    `INSERT INTO other_side_checks (firm_id, matter_id, firm_name, sra_number, office_address, method, result, contact_confirmed, notes, checked_on, checked_by)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) RETURNING *`,
    [user.firmId, m.id, firmName, clean(body.sraNumber, 40), clean(body.officeAddress, 500), body.method, body.result, !!body.contactConfirmed, notes, checkedOn, user.id]
  )).rows[0];
  if (!clean(m.other_side_solicitor)) await query(`UPDATE matters SET other_side_solicitor = $2 WHERE id = $1`, [m.id, firmName]);
  await query(`INSERT INTO activity_log (matter_id, user_id, type, text) VALUES ($1,$2,'note',$3)`, [
    m.id, user.id, body.result === "verified" ? `Other side's solicitors checked: ${firmName} verified (${body.method})` : `Concerns recorded about the other side's solicitors, ${firmName}`,
  ]);
  return row;
}

async function recordFileReview(user, m, body) {
  if (!canReviewFile(user, m)) {
    throw httpError(403, user.id === m.fee_earner_id
      ? "A file is reviewed by someone other than its own fee earner — usually their supervisor."
      : "File reviews are carried out by a fee earner or supervisor.");
  }
  const checklist = {};
  for (const [key] of FILE_REVIEW_CHECKLIST) {
    const v = body.checklist?.[key];
    if (!CHECK_ANSWERS.includes(v)) throw httpError(400, "Answer every point on the checklist (yes, no or not applicable).");
    checklist[key] = v;
  }
  const actions = clean(body.actions);
  const anyNo = Object.values(checklist).includes("no");
  const outcome = anyNo || actions ? "actions_required" : "satisfactory";
  if (outcome === "actions_required" && !actions) throw httpError(400, "Say what needs to be done about the points answered “no”.");
  const reviewedOn = isDate(body.reviewedOn) ? body.reviewedOn : ukToday();
  if (reviewedOn > ukToday()) throw httpError(400, "The review date can't be in the future.");
  const row = (await query(
    `INSERT INTO file_reviews (firm_id, matter_id, reviewer_id, reviewed_on, checklist, outcome, actions, notes)
     VALUES ($1,$2,$3,$4,$5::jsonb,$6,$7,$8) RETURNING *`,
    [user.firmId, m.id, user.id, reviewedOn, JSON.stringify(checklist), outcome, actions, clean(body.notes)]
  )).rows[0];
  await query(`INSERT INTO activity_log (matter_id, user_id, type, text) VALUES ($1,$2,'note',$3)`, [
    m.id, user.id, outcome === "satisfactory" ? "File review: satisfactory" : `File review: actions required — ${actions}`,
  ]);
  return row;
}

async function completeReviewActions(user, m, reviewId, body) {
  if (user.id !== m.fee_earner_id && user.role !== "supervisor") throw httpError(403, "The file's fee earner (or a supervisor) marks the review actions as done.");
  const row = (await query(
    `UPDATE file_reviews SET actions_done_at = now(), actions_done_by = $3, actions_done_note = $4
     WHERE id = $1 AND matter_id = $2 AND outcome = 'actions_required' AND actions_done_at IS NULL RETURNING *`,
    [reviewId, m.id, user.id, clean(body.note)]
  )).rows[0];
  if (!row) throw httpError(404, "There are no outstanding actions on that review.");
  await query(`INSERT INTO activity_log (matter_id, user_id, type, text) VALUES ($1,$2,'note','File review actions completed')`, [m.id, user.id]);
  return row;
}

/* ---------------------------------------------------------------------- */
/* Firm level                                                              */
/* ---------------------------------------------------------------------- */

/** Open files the user can see, with when each is due a review. */
async function fileReviewList(user, visibility) {
  const firm = await firmQualitySettings(user.firmId);
  const rows = (await query(
    `SELECT m.id, m.reference, m.address, m.client, m.department, m.type, m.current_stage_index, m.fee_earner_id,
            to_char(m.date_instructed, 'YYYY-MM-DD') AS date_instructed, m.created_at, fe.name AS fee_earner_name,
            fe.supervisor_id AS fee_earner_supervisor_id, m.supervisor_id,
            lr.reviewed_on AS last_reviewed_on, lr.reviewer_name, lr.outcome AS last_outcome, lr.actions_open
     FROM matters m LEFT JOIN users fe ON fe.id = m.fee_earner_id
     LEFT JOIN LATERAL (
       SELECT to_char(r.reviewed_on, 'YYYY-MM-DD') AS reviewed_on, u.name AS reviewer_name, r.outcome,
              (r.outcome = 'actions_required' AND r.actions_done_at IS NULL) AS actions_open
       FROM file_reviews r LEFT JOIN users u ON u.id = r.reviewer_id WHERE r.matter_id = m.id
       ORDER BY r.reviewed_on DESC, r.created_at DESC LIMIT 1
     ) lr ON true
     WHERE m.firm_id = $1 ${visibility.clause}`,
    [user.firmId, ...visibility.params]
  )).rows;
  const today = ukToday();
  return rows
    .filter((m) => !isClosed(m))
    .map((m) => {
      const due = fileReviewDue(m, m.last_reviewed_on, firm.file_review_months);
      return {
        matterId: m.id, reference: m.reference, address: m.address, client: m.client, department: m.department,
        feeEarnerId: m.fee_earner_id, feeEarnerName: m.fee_earner_name,
        supervisedByMe: m.supervisor_id === user.id || m.fee_earner_supervisor_id === user.id,
        lastReviewedOn: m.last_reviewed_on, lastReviewer: m.reviewer_name, lastOutcome: m.last_outcome, actionsOpen: !!m.actions_open,
        due, overdue: due < today, dueSoon: due >= today && due <= addMonths(today, 1),
        canReview: canReviewFile(user, m),
      };
    })
    .sort((a, b) => (a.due < b.due ? -1 : a.due > b.due ? 1 : 0));
}

/** Staff training: who needs CQS training and when it's next due. Managers see everyone; others themselves. */
async function trainingOverview(user) {
  const firm = await firmQualitySettings(user.firmId);
  const staff = (await query(
    `SELECT id, name, role, cqs_training_required FROM users WHERE firm_id = $1 AND active ${isManager(user) ? "" : "AND id = $2"} ORDER BY name`,
    isManager(user) ? [user.firmId] : [user.firmId, user.id]
  )).rows;
  const records = (await query(
    `SELECT t.*, to_char(t.completed_on, 'YYYY-MM-DD') AS completed_on, c.name AS created_by_name
     FROM training_records t LEFT JOIN users c ON c.id = t.created_by
     WHERE t.firm_id = $1 AND t.user_id = ANY($2::uuid[]) ORDER BY t.completed_on DESC`,
    [user.firmId, staff.map((s) => s.id)]
  )).rows;
  const today = ukToday();
  return {
    months: firm.cqs_training_months,
    canManage: isManager(user),
    staff: staff.map((s) => {
      const mine = records.filter((r) => r.user_id === s.id);
      const lastCqs = mine.find((r) => r.cqs_mandatory) || null;
      const due = s.cqs_training_required ? (lastCqs ? addMonths(lastCqs.completed_on, firm.cqs_training_months) : today) : null;
      return {
        id: s.id, name: s.name, role: s.role, cqsTrainingRequired: s.cqs_training_required,
        lastCqsTraining: lastCqs?.completed_on || null, cqsDue: due,
        overdue: !!due && (due < today || !lastCqs), dueSoon: !!due && !!lastCqs && due >= today && due <= addMonths(today, 1),
        records: mine,
      };
    }),
  };
}

async function addTraining(user, body) {
  const userId = body.userId || user.id;
  if (userId !== user.id && !isManager(user)) throw httpError(403, "You can add your own training; a supervisor or admin adds it for other people.");
  const target = (await query(`SELECT id FROM users WHERE id = $1 AND firm_id = $2`, [userId, user.firmId])).rows[0];
  if (!target) throw httpError(404, "That person isn't a member of staff.");
  const course = clean(body.course, 200);
  if (!course) throw httpError(400, "Enter the course or training name.");
  if (!isDate(body.completedOn) || body.completedOn > ukToday()) throw httpError(400, "Enter the date the training was completed.");
  const hours = body.hours === "" || body.hours === undefined || body.hours === null ? null : Number(body.hours);
  if (hours !== null && !(hours >= 0 && hours <= 500)) throw httpError(400, "Hours must be a number.");
  return (await query(
    `INSERT INTO training_records (firm_id, user_id, course, provider, completed_on, hours, cqs_mandatory, notes, created_by)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING *`,
    [user.firmId, userId, course, clean(body.provider, 200), body.completedOn, hours, !!body.cqsMandatory, clean(body.notes), user.id]
  )).rows[0];
}

/* Complaints ------------------------------------------------------------ */

function complaintVisibility(user, startIndex) {
  if (isManager(user)) return { clause: "", params: [] };
  return { clause: `AND (c.logged_by = $${startIndex} OR c.handler_id = $${startIndex} OR m.fee_earner_id = $${startIndex})`, params: [user.id] };
}

const withDeadlines = (c) => ({ ...c, final_response_due: addDays(c.received_on, FINAL_RESPONSE_WEEKS * 7) });

async function listComplaints(user) {
  const v = complaintVisibility(user, 2);
  const rows = (await query(
    `SELECT c.*, to_char(c.received_on, 'YYYY-MM-DD') AS received_on, to_char(c.acknowledged_on, 'YYYY-MM-DD') AS acknowledged_on,
            to_char(c.final_response_on, 'YYYY-MM-DD') AS final_response_on,
            m.reference, m.address, h.name AS handler_name, l.name AS logged_by_name
     FROM complaints c LEFT JOIN matters m ON m.id = c.matter_id
     LEFT JOIN users h ON h.id = c.handler_id LEFT JOIN users l ON l.id = c.logged_by
     WHERE c.firm_id = $1 ${v.clause}
     ORDER BY (c.status = 'open') DESC, c.received_on DESC LIMIT 500`,
    [user.firmId, ...v.params]
  )).rows;
  return rows.map(withDeadlines);
}

async function addComplaint(user, body, matter) {
  const complainant = clean(body.complainant, 200);
  const summary = clean(body.summary);
  if (!complainant) throw httpError(400, "Enter who made the complaint.");
  if (!summary) throw httpError(400, "Summarise the complaint.");
  const receivedOn = isDate(body.receivedOn) ? body.receivedOn : ukToday();
  if (receivedOn > ukToday()) throw httpError(400, "The date received can't be in the future.");
  const category = COMPLAINT_CATEGORIES.includes(body.category) ? body.category : "service";
  let handlerId = null;
  if (body.handlerId) {
    const h = (await query(`SELECT id FROM users WHERE id = $1 AND firm_id = $2 AND active AND role IN ('supervisor', 'admin', 'fee_earner')`, [body.handlerId, user.firmId])).rows[0];
    if (!h) throw httpError(400, "Choose a fee earner, supervisor or admin to handle the complaint.");
    handlerId = h.id;
  }
  const row = (await query(
    `INSERT INTO complaints (firm_id, matter_id, complainant, received_on, received_how, summary, category, handler_id, logged_by)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING *, to_char(received_on, 'YYYY-MM-DD') AS received_on`,
    [user.firmId, matter?.id || null, complainant, receivedOn, clean(body.receivedHow, 100), summary, category, handlerId, user.id]
  )).rows[0];
  if (matter) await query(`INSERT INTO activity_log (matter_id, user_id, type, text) VALUES ($1,$2,'note','Complaint received and logged on the complaints register')`, [matter.id, user.id]);
  return withDeadlines(row);
}

async function updateComplaint(user, id, body) {
  const c = (await query(`SELECT c.*, m.fee_earner_id FROM complaints c LEFT JOIN matters m ON m.id = c.matter_id WHERE c.id = $1 AND c.firm_id = $2`, [id, user.firmId])).rows[0];
  if (!c) throw httpError(404, "Complaint not found.");
  if (!isManager(user) && c.handler_id !== user.id) throw httpError(403, "Only the complaint's handler, a supervisor or an admin can update it.");
  const sets = [];
  const params = [id];
  const set = (col, val) => { params.push(val); sets.push(`${col} = $${params.length}`); };
  for (const [key, col] of [["acknowledgedOn", "acknowledged_on"], ["finalResponseOn", "final_response_on"]]) {
    if (body[key] === undefined) continue;
    if (body[key] !== null && body[key] !== "" && (!isDate(body[key]) || body[key] > ukToday())) throw httpError(400, "Dates can't be in the future.");
    set(col, body[key] || null);
  }
  for (const key of ["outcome", "redress", "rootCause", "summary"]) {
    if (body[key] !== undefined) set(key === "rootCause" ? "root_cause" : key, clean(body[key]));
  }
  if (body.handlerId !== undefined) {
    if (!isManager(user)) throw httpError(403, "A supervisor or admin assigns the handler.");
    if (body.handlerId) {
      const h = (await query(`SELECT id FROM users WHERE id = $1 AND firm_id = $2 AND active AND role IN ('supervisor', 'admin', 'fee_earner')`, [body.handlerId, user.firmId])).rows[0];
      if (!h) throw httpError(400, "Choose a fee earner, supervisor or admin to handle the complaint.");
    }
    set("handler_id", body.handlerId || null);
  }
  if (body.status !== undefined) {
    if (!["open", "resolved", "ombudsman", "closed"].includes(body.status)) throw httpError(400, "Unknown status.");
    if (body.status !== "open") {
      const outcome = body.outcome !== undefined ? clean(body.outcome) : c.outcome;
      const finalOn = body.finalResponseOn !== undefined ? body.finalResponseOn : c.final_response_on;
      if (!outcome) throw httpError(400, "Record the outcome before closing the complaint.");
      if (body.status !== "ombudsman" && !finalOn) throw httpError(400, "Record the date of the final response letter.");
    }
    set("status", body.status);
  }
  if (!sets.length) throw httpError(400, "Nothing to update.");
  sets.push("updated_at = now()");
  await query(`UPDATE complaints SET ${sets.join(", ")} WHERE id = $1`, params);
  return (await listComplaints({ ...user, role: "admin" })).find((r) => r.id === id);
}

/* Policies & risk register -------------------------------------------------- */

async function ensureDefaultPolicies(firmId) {
  const has = (await query(`SELECT 1 FROM firm_policies WHERE firm_id = $1 LIMIT 1`, [firmId])).rows[0];
  if (has) return;
  const due = addMonths(ukToday(), 1); // a month to give each one an owner and a first review
  for (const [title, description] of DEFAULT_POLICIES) {
    await query(`INSERT INTO firm_policies (firm_id, kind, title, description, next_review_due) VALUES ($1,'policy',$2,$3,$4)`, [firmId, title, description, due]);
  }
  for (const [title, description, likelihood, impact, controls] of DEFAULT_RISKS) {
    await query(
      `INSERT INTO firm_policies (firm_id, kind, title, description, likelihood, impact, controls, next_review_due) VALUES ($1,'risk',$2,$3,$4,$5,$6,$7)`,
      [firmId, title, description, likelihood, impact, controls, due]
    );
  }
}

async function listPolicies(user) {
  await ensureDefaultPolicies(user.firmId);
  const today = ukToday();
  const rows = (await query(
    `SELECT p.*, to_char(p.last_reviewed_on, 'YYYY-MM-DD') AS last_reviewed_on, to_char(p.next_review_due, 'YYYY-MM-DD') AS next_review_due,
            o.name AS owner_name, lr.reviewer_name, lr.note AS last_review_note
     FROM firm_policies p LEFT JOIN users o ON o.id = p.owner_id
     LEFT JOIN LATERAL (
       SELECT u.name AS reviewer_name, r.note FROM firm_policy_reviews r LEFT JOIN users u ON u.id = r.reviewed_by
       WHERE r.policy_id = p.id ORDER BY r.reviewed_on DESC LIMIT 1
     ) lr ON true
     WHERE p.firm_id = $1 AND NOT p.archived ORDER BY p.kind, p.title`,
    [user.firmId]
  )).rows;
  return rows.map((p) => ({
    ...p,
    overdue: p.next_review_due < today,
    dueSoon: p.next_review_due >= today && p.next_review_due <= addMonths(today, 1),
    canReview: isManager(user) || p.owner_id === user.id,
  }));
}

const LEVELS = ["low", "medium", "high"];

async function savePolicy(user, id, body) {
  if (!isManager(user)) throw httpError(403, "A supervisor or admin maintains the policies and risk register.");
  const fields = {};
  if (body.title !== undefined) { fields.title = clean(body.title, 200); if (!fields.title) throw httpError(400, "Enter a title."); }
  for (const k of ["description", "controls", "link"]) if (body[k] !== undefined) fields[k] = clean(body[k], k === "link" ? 500 : 4000);
  if (fields.link && !/^https?:\/\//i.test(fields.link)) throw httpError(400, "The link must start with https://");
  for (const k of ["likelihood", "impact"]) if (body[k] !== undefined) {
    if (body[k] !== null && body[k] !== "" && !LEVELS.includes(body[k])) throw httpError(400, "Use low, medium or high.");
    fields[k] = body[k] || null;
  }
  if (body.reviewEveryMonths !== undefined) {
    if (!Number.isInteger(body.reviewEveryMonths) || body.reviewEveryMonths < 1 || body.reviewEveryMonths > 36) throw httpError(400, "Review every 1 to 36 months.");
    fields.review_every_months = body.reviewEveryMonths;
  }
  if (body.ownerId !== undefined) {
    if (body.ownerId) {
      const o = (await query(`SELECT id FROM users WHERE id = $1 AND firm_id = $2 AND active`, [body.ownerId, user.firmId])).rows[0];
      if (!o) throw httpError(400, "Choose a member of staff as the owner.");
    }
    fields.owner_id = body.ownerId || null;
  }
  if (body.archived !== undefined) fields.archived = !!body.archived;
  if (!id) {
    if (!["policy", "risk"].includes(body.kind)) throw httpError(400, "Choose a policy or a risk.");
    if (!fields.title) throw httpError(400, "Enter a title.");
    const cols = ["firm_id", "kind", "next_review_due", ...Object.keys(fields)];
    const vals = [user.firmId, body.kind, addMonths(ukToday(), fields.review_every_months || 12), ...Object.values(fields)];
    return (await query(`INSERT INTO firm_policies (${cols.join(", ")}) VALUES (${cols.map((_, i) => `$${i + 1}`).join(", ")}) RETURNING *`, vals)).rows[0];
  }
  if (!Object.keys(fields).length) throw httpError(400, "Nothing to update.");
  const params = [id, user.firmId, ...Object.values(fields)];
  const row = (await query(
    `UPDATE firm_policies SET ${Object.keys(fields).map((k, i) => `${k} = $${i + 3}`).join(", ")}, updated_at = now() WHERE id = $1 AND firm_id = $2 RETURNING *`,
    params
  )).rows[0];
  if (!row) throw httpError(404, "Not found.");
  return row;
}

async function reviewPolicy(user, id, body) {
  const p = (await query(`SELECT * FROM firm_policies WHERE id = $1 AND firm_id = $2 AND NOT archived`, [id, user.firmId])).rows[0];
  if (!p) throw httpError(404, "Not found.");
  if (!isManager(user) && p.owner_id !== user.id) throw httpError(403, "The owner, a supervisor or an admin records the review.");
  const today = ukToday();
  const note = clean(body.note);
  if (body.changed && !note) throw httpError(400, "Say what changed.");
  await query(`INSERT INTO firm_policy_reviews (policy_id, changed, note, reviewed_by, reviewed_on) VALUES ($1,$2,$3,$4,$5)`, [id, !!body.changed, note, user.id, today]);
  return (await query(
    `UPDATE firm_policies SET last_reviewed_on = $2, next_review_due = $3, updated_at = now() WHERE id = $1 RETURNING *`,
    [id, today, addMonths(today, p.review_every_months)]
  )).rows[0];
}

/* What's waiting on me ------------------------------------------------------ */

async function myToDos(user, visibility) {
  const today = ukToday();
  const [files, training, complaints, policies] = await Promise.all([
    fileReviewList(user, visibility),
    trainingOverview({ ...user, role: "fee_earner" }), // just me
    listComplaints(user),
    listPolicies(user),
  ]);
  const items = [];
  for (const f of files) {
    if (f.canReview && f.overdue && (f.supervisedByMe || user.role === "supervisor")) items.push({ kind: "file_review", text: `File review overdue: ${f.reference} (${f.feeEarnerName || "no fee earner"}) — was due ${fmt(f.due)}`, matterId: f.matterId });
    if (f.actionsOpen && f.feeEarnerId === user.id) items.push({ kind: "review_actions", text: `File review actions to complete: ${f.reference}`, matterId: f.matterId });
  }
  for (const s of training.staff) if (s.cqsTrainingRequired && (s.overdue || s.dueSoon)) items.push({ kind: "training", text: s.lastCqsTraining ? `Your CQS training is due ${fmt(s.cqsDue)}` : "Record your CQS mandatory training" });
  for (const c of complaints) {
    if (c.status === "open" && (c.handler_id === user.id || (!c.handler_id && isManager(user)))) {
      items.push({ kind: "complaint", text: `${c.final_response_due < today ? "Complaint past the 8-week deadline" : "Open complaint"}: ${c.complainant} — final response due ${fmt(c.final_response_due)}` });
    }
  }
  for (const p of policies) {
    if ((p.overdue || p.dueSoon) && p.owner_id === user.id) items.push({ kind: "policy", text: `${p.kind === "risk" ? "Risk" : "Policy"} review ${p.overdue ? "overdue" : "due"}: ${p.title}` });
  }
  // Items nobody owns fall to the admin — as one reminder, not one per item.
  const unowned = policies.filter((p) => !p.owner_id && (p.overdue || p.dueSoon));
  if (unowned.length && user.role === "admin") {
    items.push({ kind: "policy", text: `${unowned.length} ${unowned.length === 1 ? "policy or risk needs" : "policies and risks need"} an owner and a review — see Policies & risks` });
  }
  return items;
}

async function updateQualitySettings(user, body) {
  if (user.role !== "admin") throw httpError(403, "Only an admin can change these settings.");
  const sets = [];
  const params = [user.firmId];
  for (const [key, col, max] of [["fileReviewMonths", "file_review_months", 24], ["cqsTrainingMonths", "cqs_training_months", 36]]) {
    if (body[key] === undefined) continue;
    if (!Number.isInteger(body[key]) || body[key] < 1 || body[key] > max) throw httpError(400, `Choose 1 to ${max} months.`);
    params.push(body[key]); sets.push(`${col} = $${params.length}`);
  }
  if (body.requireOtherSideCheck !== undefined) {
    if (typeof body.requireOtherSideCheck !== "boolean") throw httpError(400, "requireOtherSideCheck must be true or false.");
    params.push(body.requireOtherSideCheck); sets.push(`require_other_side_check = $${params.length}`);
  }
  if (!sets.length) throw httpError(400, "Nothing to update.");
  await query(`UPDATE firms SET ${sets.join(", ")} WHERE id = $1`, params);
  return firmQualitySettings(user.firmId);
}

module.exports = {
  OTHER_SIDE_METHODS, FILE_REVIEW_CHECKLIST, COMPLAINT_CATEGORIES, FINAL_RESPONSE_WEEKS, isManager,
  firmQualitySettings, matterQuality, otherSideBlockers, recordOtherSideCheck, recordFileReview, completeReviewActions,
  fileReviewList, trainingOverview, addTraining, listComplaints, addComplaint, updateComplaint,
  listPolicies, savePolicy, reviewPolicy, myToDos, updateQualitySettings, canReviewFile,
};
