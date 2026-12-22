/**
 * Shared rules and small pieces used across the screens: conveyancing stages and checklists, standard enquiries and searches, what needs attention on a file, who can be assigned work, and the stage/type/department labels.
 */
import React from "react";
import { Home as HomeIcon, KeyRound, Landmark, Scale, Stamp } from "lucide-react";
import { CONVEYANCING_STAGES, areaName, closedIndexOf, isClosed, isConveyancing, stagesOf } from "./areas";
import { daysUntil, urgency } from "./Diary";
import { familyAttention } from "./familyCalc";
import { cddAttention } from "./IdChecks";
import { qualityAttention } from "./Quality";
import { formatDay, pounds, todayISO } from "./format";

/* ---------------------------------------------------------------------- */
/* Domain constants                                                       */
/* ---------------------------------------------------------------------- */

// Conveyancing stages; other departments' come from areas.js (stagesOf).
export const STAGES = CONVEYANCING_STAGES;

export const EXCHANGE_INDEX = STAGES.findIndex((s) => s.name === "Exchange");

export const COMPLETION_INDEX = STAGES.findIndex((s) => s.name === "Completion");

export const PRE_EXCHANGE_REVIEW_INDEX = STAGES.findIndex((s) => s.name === "Pre-Exchange Review");

export const CLOSED_INDEX = STAGES.length - 1;

export function stagePhase(idx, matter) {
  if (!isConveyancing(matter)) {
    const last = closedIndexOf(matter);
    if (idx >= last) return "closed";
    if (idx <= 1) return "setup";
    return idx >= last - 2 ? "critical" : "progress";
  }
  if (idx === 0 || idx === 1) return "setup";
  if (idx >= 2 && idx <= 6) return "progress";
  if (idx >= 7 && idx <= COMPLETION_INDEX) return "critical";
  if (idx === COMPLETION_INDEX + 1) return "wrapup";
  return "closed";
}

export const PRE_COMPLETION_CHECKLIST = [
  "Client has given informed authority to exchange — the deposit, proposed completion date, and binding nature of exchange have been explained",
  "Deposit funds cleared and held, or mortgage deposit contribution confirmed",
  "Report on Title sent to and approved by the client",
  "All searches satisfactory — no unresolved issues",
  "All essential enquiries answered — any outstanding accepted as low-risk by the client",
  "Mortgage offer reviewed, conditions understood, and offer valid past the proposed completion date",
  "Buildings insurance arranged to commence from exchange",
  "Proposed completion date agreed with the other side, and the chain if applicable",
  "Contract signed by the client and held, ready to exchange",
];

// A seller's checklist before exchange: no searches, mortgage offer or Report
// on Title, but signed documents, redemption figures and vacant possession.
export const SALE_PRE_EXCHANGE_CHECKLIST = [
  "Client has given informed authority to exchange — the completion date and the binding nature of exchange have been explained",
  "Contract and transfer (TR1) signed by the client and held, ready to exchange",
  "All the buyer's enquiries answered, with the replies approved by the client",
  "Redemption figures obtained for every mortgage and charge — the sale price covers them (no shortfall)",
  "Fittings and contents, and any agreed allowances or retentions, reflected in the contract",
  "Completion date agreed with the buyer's solicitors and through the chain",
  "Client understands vacant possession must be given and keys left with the agent on completion",
  "Client's bank details for the sale proceeds verified by phone",
  "Leasehold: management pack, landlord's consents and apportionments in hand (or not applicable)",
];

/** The pre-exchange checklist for this matter (a sale has its own). */
export const preExchangeChecklist = (matter) => (matter.type === "Sale" ? SALE_PRE_EXCHANGE_CHECKLIST : PRE_COMPLETION_CHECKLIST);


/** YYYY-MM-DD in the user's own (UK) time — toISOString() would give the UTC date. */
export function localISO(d) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

export const TENURES = ["Freehold", "Leasehold", "Share of freehold", "Commonhold"];

// Stored enquiry statuses and the wording staff see.
export const ENQUIRY_STATUSES = [
  { value: "Outstanding", label: "Raised", pill: "critical" },
  { value: "Pending Review", label: "Response received", pill: "progress" },
  { value: "Answered", label: "Satisfactory", pill: "closed" },
];

export const enquiryStatus = (value) => ENQUIRY_STATUSES.find((s) => s.value === value) || ENQUIRY_STATUSES[0];

export const isLeasehold = (tenure) => tenure === "Leasehold" || tenure === "Share of freehold";

export const DOC_CATEGORIES = [
  "Contract", "Title", "Search", "ID / AML", "Mortgage", "Correspondence", "SDLT / LR", "Other"
];

// Must match ALLOWED_FILE_TYPES / MAX_FILE_BYTES in src/routes/matters.js.
export const DOC_FILE_EXTENSIONS = [".pdf", ".doc", ".docx", ".xls", ".xlsx", ".rtf", ".txt", ".csv", ".jpg", ".jpeg", ".png", ".gif", ".heic", ".tif", ".tiff", ".msg", ".eml"];

export const DOC_MAX_FILE_MB = 10;

// Types a browser can safely show in a tab; everything else downloads.
export const DOC_VIEWABLE_TYPES = ["application/pdf", "image/jpeg", "image/png", "image/gif", "text/plain"];

export function checkDocFile(file) {
  const ext = (file.name.match(/\.[^.]+$/) || [""])[0].toLowerCase();
  if (!DOC_FILE_EXTENSIONS.includes(ext)) return "That type of file isn't allowed. Use PDF, Word, Excel, images, text, or Outlook emails.";
  if (file.size > DOC_MAX_FILE_MB * 1024 * 1024) return `Files must be ${DOC_MAX_FILE_MB} MB or smaller.`;
  return "";
}


export const SEARCH_TYPES = [
  "Local Authority Search", "Water & Drainage Search", "Environmental Search",
  "Chancel Repair Search", "Flood Risk Search", "Mining Search", "Other"
];

export const STANDARD_ENQUIRIES = [
  {
    category: "Boundaries & neighbours",
    items: [
      "Please confirm responsibility for maintaining each boundary (fences, walls, hedges) and provide any boundary agreements.",
      "Please confirm whether there have been any disputes, complaints or proceedings involving neighbouring owners or occupiers in the last 3 years.",
      "Please confirm whether any notices have been served or received that are relevant to the property (e.g. planning, highways, party wall).",
    ],
  },
  {
    category: "Alterations & building works",
    items: [
      "Please confirm details of any alterations, extensions or structural works carried out and provide copies of planning permission and Building Regulations completion certificates.",
      "Please confirm whether any works required Party Wall Act notices or agreements, and provide copies.",
      "Please confirm whether any guarantees or warranties are held for the property (e.g. NHBC, damp proofing, timber treatment, cavity wall insulation) and provide copies.",
    ],
  },
  {
    category: "Services & installations",
    items: [
      "Please confirm which mains services are connected (water, gas, electricity, drainage) and the location of the relevant meters and stopcocks.",
      "Please confirm whether drainage is to mains foul/surface water sewers or a private system (septic tank/treatment plant), and provide any relevant certification.",
      "Please confirm details of the current utility suppliers.",
      "Please confirm whether any installations (e.g. boiler, alarm system, solar panels) are leased or rented rather than owned outright, and provide copies of any agreements.",
      "Please confirm the most recent boiler/heating system service date and provide any service history.",
    ],
  },
  {
    category: "Rights, covenants & planning",
    items: [
      "Please confirm details of any rights of way, easements or other rights benefiting or burdening the property.",
      "Please confirm compliance with any restrictive covenants affecting the property.",
      "Please confirm whether the property is subject to any planning conditions, Article 4 directions, listed building status, or conservation area restrictions.",
    ],
  },
  {
    category: "Insurance & environmental",
    items: [
      "Please confirm the buildings insurance claims history for the property, including any claims for subsidence or flooding.",
      "Please confirm whether the property has flooded, or is known to be at risk of flooding, at any time.",
      "Please confirm whether Japanese knotweed is or has been present on, or within influencing distance of, the property.",
      "Please confirm whether the property has been affected by contamination, mining activity or other environmental issues.",
    ],
  },
  {
    category: "Occupation & fixtures",
    items: [
      "Please confirm the names of all occupiers aged 17 or over and confirm their consent to the sale.",
      "Please confirm what fixtures, fittings and contents are included in the sale, supported by a completed fixtures and fittings (TA10) list.",
      "Please confirm the parking arrangements for the property and whether these are demised, allocated or shared.",
    ],
  },
  {
    category: "Leasehold only",
    items: [
      "Please confirm the remaining lease term, current ground rent and service charge, and provide the last 3 years of service charge accounts.",
      "Please confirm the managing agent's or management company's details and confirm there are no outstanding disputes or Section 20 major works notices.",
      "Please confirm whether any consents (e.g. licence to assign) are required from the landlord or management company for this sale.",
    ],
  },
];

export const STANDARD_SEARCHES = [
  {
    category: "Core searches (standard on almost every purchase)",
    items: ["Local Authority Search", "Water & Drainage Search", "Environmental Search"],
  },
  {
    category: "Regional mining & ground stability",
    items: ["Coal Mining Search", "Tin Mining Search (Cornwall & parts of Devon)", "Brine Search (Cheshire)", "Limestone Mining Search"],
  },
  {
    category: "Other common searches",
    items: ["Chancel Repair Search", "Flood Risk Search", "Highways Search", "Commons Registration Search"],
  },
];

export const formatDate = formatDay;

export function greeting() {
  const h = Number(new Date().toLocaleString("en-GB", { hour: "numeric", hour12: false, timeZone: "Europe/London" }));
  return h < 12 ? "Good morning" : h < 18 ? "Good afternoon" : "Good evening";
}

export const formatMoney = (n) => pounds(n, { blank: "—" });

export function searchStatus(s) {
  if (s.dateReceived) return s.issue ? "issue" : "received";
  if (s.expectedReturn && new Date(s.expectedReturn) < new Date()) return "overdue";
  return "ordered";
}

export const SEARCH_STATUS_LABEL = { ordered: "Ordered", overdue: "Overdue", received: "Received", issue: "Issue flagged" };

/**
 * Conveyancing doesn't progress on a single queue — searches, enquiries and the
 * mortgage offer typically run in parallel. This derives a readiness status for
 * each workstream from the actual data, independent of the fee-earner's manual
 * stage marker, so the two can be compared rather than forcing one file queue.
 */
export function workstreamStatus(matter) {
  const searchesReady = matter.searches.length > 0 && matter.searches.every((s) => s.dateReceived && !s.issue);
  const searchesBlocked = matter.searches.some((s) => s.issue);
  const enquiriesReady = matter.enquiries.length > 0 && matter.enquiries.every((q) => q.status === "Answered");
  const mortgageNeeded = matter.type === "Purchase" || matter.type === "Remortgage";
  const mortgageDoc = matter.documents.some((d) => d.category === "Mortgage");
  const mortgageExpiry = matter.keyDates.mortgageOfferExpiry;
  const completionRef = matter.keyDates.actualCompletion || matter.keyDates.targetCompletion;
  const mortgageConflict = mortgageNeeded && mortgageExpiry && completionRef && new Date(mortgageExpiry) < new Date(completionRef);

  const searches = matter.searches.length === 0 ? "pending" : searchesBlocked ? "blocked" : searchesReady ? "ready" : "progress";
  const enquiries = matter.enquiries.length === 0 ? "pending" : enquiriesReady ? "ready" : "progress";
  const mortgage = !mortgageNeeded ? "n/a" : mortgageConflict ? "blocked" : mortgageDoc ? "ready" : "pending";

  if (matter.type === "Sale") {
    // A seller doesn't order searches or need an offer: it's the buyer's enquiries and clearing the mortgage.
    const redemption = !matter.parties.lender ? "n/a" : matter.money.redemptionAmount !== "" ? "ready" : "pending";
    const readyToExchange = enquiries === "ready" && redemption !== "pending";
    return { sale: true, enquiries, redemption, readyToExchange };
  }
  const readyToExchange = searches === "ready" && enquiries === "ready" && (mortgage === "ready" || mortgage === "n/a");
  return { searches, enquiries, mortgage, readyToExchange, mortgageConflict, mortgageExpiry };
}

export function mortgageExpiryInfo(matter) {
  const mortgageNeeded = matter.type === "Purchase" || matter.type === "Remortgage";
  const expiry = matter.keyDates.mortgageOfferExpiry;
  if (!mortgageNeeded || !expiry) return null;
  const completionRef = matter.keyDates.actualCompletion || matter.keyDates.targetCompletion;
  const today = new Date();
  const conflict = completionRef && new Date(expiry) < new Date(completionRef);
  const expired = !matter.keyDates.actualCompletion && new Date(expiry) < today;
  const daysLeft = Math.ceil((new Date(expiry) - today) / 86400000);
  const expiringSoon = !conflict && !expired && !matter.keyDates.actualCompletion && daysLeft <= 14;
  return { expiry, conflict, expired, expiringSoon, daysLeft };
}

export function daysSince(dateStr) {
  if (!dateStr) return null;
  return Math.floor((new Date() - new Date(dateStr)) / 86400000);
}

export function lastActivityDate(matter) {
  // List rows carry the latest activity date; the full matter carries the log itself.
  return matter.activity.length ? matter.activity[0].date : matter.lastActivityAt || matter.keyDates.instructed;
}

/** Due before today (UK) — a task due today isn't overdue yet. */
export const isOverdue = (date) => !!date && String(date).slice(0, 10) < todayISO();

/**
 * Staff who can be given tasks on a matter — mirrors the server's visibility
 * rules: admins, the fee earner, their secretary/assistant, and supervisors
 * over the matter or its fee earner.
 */
/** Whether a member of staff (raw /users row) works in a department. */
export function worksIn(u, department) {
  return u.role === "admin" || u.all_departments || (u.departments || ["conveyancing"]).includes(department || "conveyancing");
}

export function eligibleAssignees(matter, users) {
  const fe = users.find((u) => u.id === matter.feeEarnerId);
  return users.filter((u) => u.active !== false && worksIn(u, matter.department) && (
    u.role === "admin" ||
    u.id === matter.feeEarnerId ||
    ((u.role === "secretary" || u.role === "assistant") && matter.feeEarnerId && u.supervisor_id === matter.feeEarnerId) ||
    (u.role === "supervisor" && (u.id === matter.supervisorId || (fe && fe.supervisor_id === u.id)))
  ));
}

/** Who a standard task for a given role should go to on this matter, falling back up the chain. */
export function suggestAssignee(role, matter, users) {
  const team = eligibleAssignees(matter, users);
  const byRole = (r) => team.find((u) => u.role === r && u.supervisor_id === matter.feeEarnerId);
  const feeEarner = team.find((u) => u.id === matter.feeEarnerId);
  const pick = role === "secretary" ? byRole("secretary") || byRole("assistant")
    : role === "assistant" ? byRole("assistant") || byRole("secretary")
    : null;
  return (pick || feeEarner || null)?.id || "";
}

export function AssigneeSelect({ matter, users, value, onChange, compact }) {
  const options = eligibleAssignees(matter, users);
  const current = value && !options.some((u) => u.id === value) ? users.find((u) => u.id === value) : null;
  return (
    <select value={value || ""} onChange={(e) => onChange(e.target.value)} className={compact ? "ac-tablebtn" : undefined} title="Assigned to">
      <option value="">Unassigned</option>
      {current && <option value={current.id}>{current.name}</option>}
      {options.map((u) => <option key={u.id} value={u.id}>{u.name}{u.role !== "fee_earner" ? ` (${ROLE_LABELS[u.role] || u.role})` : ""}</option>)}
    </select>
  );
}

export function staleFiles(matters, staleDays) {
  return matters
    .filter((m) => !isClosed(m))
    .map((m) => ({ matter: m, idle: daysSince(lastActivityDate(m)) }))
    .filter((x) => x.idle !== null && x.idle >= staleDays)
    .sort((a, b) => b.idle - a.idle);
}

export function needsAttention(matter, staleDays = 14) {
  const reasons = [];
  const open = !isClosed(matter);
  const today = new Date();
  const outstandingUndertakings = matter.undertakings.filter((u) => u.status === "Outstanding");
  if (outstandingUndertakings.length && matter.keyDates.actualCompletion) {
    reasons.push(`${outstandingUndertakings.length} undertaking${outstandingUndertakings.length === 1 ? "" : "s"} still outstanding after completion on ${formatDate(matter.keyDates.actualCompletion)}`);
  } else if (outstandingUndertakings.length) {
    reasons.push("Undertaking not yet discharged");
  }
  for (const d of (matter.deadlines || []).filter((x) => x.status === "open")) {
    const left = daysUntil(d.dueDate);
    if (left < 0) reasons.push(d.critical
      ? `Deadline missed: ${d.title} (${formatDate(d.dueDate)})`
      : `Diary date passed: ${d.title} (${formatDate(d.dueDate)}) — mark it done or move it`);
    else if (urgency(d) === "soon") reasons.push(`${d.critical ? "Critical deadline" : "Deadline"} ${left === 0 ? "today" : `in ${left} day${left === 1 ? "" : "s"}`}: ${d.title} (${formatDate(d.dueDate)})`);
  }
  const b = matter.billing;
  if (open && b) {
    if (b.funding === "hourly" && b.estimate === null) reasons.push("No costs estimate recorded — the client must be given one");
    else if (b.percentOfEstimate !== null && b.percentOfEstimate >= 100) reasons.push(`Costs estimate exceeded: ${formatMoney(b.costsToDate)} against ${formatMoney(b.estimate)} — update the client`);
    else if (b.percentOfEstimate !== null && b.percentOfEstimate >= 75 && b.funding === "hourly") reasons.push(`Costs have reached ${b.percentOfEstimate}% of the estimate — consider updating the client`);
  }
  if (open && matter.department !== "crime") reasons.push(...(matter.clients || []).map(cddAttention).filter(Boolean));
  if (open) reasons.push(...qualityAttention(matter, matter.currentStageIndex < EXCHANGE_INDEX));
  if (isConveyancing(matter)) reasons.push(...conveyancingAttention(matter, today));
  if (matter.department === "family" && open) reasons.push(...familyAttention(matter, todayISO()));
  if (open && matter.serverAttention) reasons.push(...matter.serverAttention);
  const overdueTasks = (matter.tasks || []).filter((t) => t.status === "Open" && isOverdue(t.dueDate));
  if (overdueTasks.length) reasons.push(`${overdueTasks.length} task${overdueTasks.length === 1 ? "" : "s"} overdue`);
  if (open) {
    const idle = daysSince(lastActivityDate(matter));
    if (idle !== null && idle >= staleDays) reasons.push(`No activity logged for ${idle} days — check the file is moving`);
  }
  return reasons;
}

/** Conveyancing-only warnings: searches, enquiries, money, dates, title. */
export function conveyancingAttention(matter, today) {
  const reasons = [];
  if (matter.searches.some((s) => s.issue)) reasons.push("Search issue flagged");
  if (matter.searches.some((s) => searchStatus(s) === "overdue")) reasons.push("A search is overdue");
  if (matter.enquiries.some((q) => q.status === "Outstanding")) reasons.push(matter.type === "Sale" ? "Buyer's enquiries not yet answered" : "Enquiries raised and not yet answered");
  if (matter.enquiries.some((q) => q.status === "Pending Review")) reasons.push("Enquiry responses received — check whether they're satisfactory");
  const bank = (matter.bankDetails || []).find((b) => b.status !== "superseded");
  if (bank && bank.status === "unverified") {
    const changed = (matter.bankDetails || []).some((b) => b.status === "superseded");
    reasons.push(`Client bank details ${changed ? "CHANGED and " : ""}not verified — don't send any money until they've been checked by phone on a number already held`);
  }
  if (!bank && matter.type !== "Purchase" && matter.currentStageIndex >= EXCHANGE_INDEX && matter.currentStageIndex < CLOSED_INDEX) {
    reasons.push("No client bank details recorded for the completion monies");
  }
  const daysUntil = (d) => Math.ceil((new Date(d) - new Date(todayISO())) / 86400000);

  // Land Registry OS1 priority: completion and the registration application must be in before it ends.
  if (matter.keyDates.os1PriorityExpiry && matter.currentStageIndex < CLOSED_INDEX) {
    const left = daysUntil(matter.keyDates.os1PriorityExpiry);
    if (left < 0) reasons.push(`OS1 priority period ended ${formatDate(matter.keyDates.os1PriorityExpiry)} — check the registration application went in, or carry out a fresh search`);
    else if (left <= 7) reasons.push(`OS1 priority period ends in ${left} day${left === 1 ? "" : "s"} (${formatDate(matter.keyDates.os1PriorityExpiry)}) — complete and apply to register before then`);
  }
  // Search results usually treated as stale after about six months.
  if (matter.currentStageIndex < EXCHANGE_INDEX && !matter.keyDates.actualExchange) {
    const sixMonthsAgo = new Date(); sixMonthsAgo.setMonth(sixMonthsAgo.getMonth() - 6);
    const stale = matter.searches.filter((x) => x.dateReceived && new Date(x.dateReceived) < sixMonthsAgo);
    if (stale.length) reasons.push(`Search results over 6 months old (${stale.map((x) => x.type).join(", ")}) — consider updating them or indemnity cover before exchange`);
  }
  // Short leases: mortgage and value risk.
  const lease = matter.property?.leaseYearsRemaining;
  if (isLeasehold(matter.property?.tenure) && lease !== "" && lease !== null && lease !== undefined && Number(lease) < 85) {
    reasons.push(`Lease has only ${lease} years left — check the lender's minimum term; an extension may be needed${Number(lease) < 80 ? " (under 80 years: extension costs rise sharply)" : ""}`);
  }
  if (matter.keyDates.targetExchange && !matter.keyDates.actualExchange && new Date(matter.keyDates.targetExchange) < today && matter.currentStageIndex < EXCHANGE_INDEX) {
    reasons.push("Target exchange date has passed");
  }
  if (matter.keyDates.targetCompletion && !matter.keyDates.actualCompletion && new Date(matter.keyDates.targetCompletion) < today && matter.currentStageIndex < COMPLETION_INDEX) {
    reasons.push("Target completion date has passed");
  }
  const mtg = mortgageExpiryInfo(matter);
  if (mtg) {
    if (mtg.conflict) reasons.push(`Mortgage offer expires ${formatDate(mtg.expiry)} — before completion. Risk of losing the offer.`);
    else if (mtg.expired) reasons.push(`Mortgage offer expired ${formatDate(mtg.expiry)}`);
    else if (mtg.expiringSoon) reasons.push(`Mortgage offer expires in ${mtg.daysLeft} day${mtg.daysLeft === 1 ? "" : "s"} (${formatDate(mtg.expiry)})`);
  }
  if (matter.currentStageIndex >= PRE_EXCHANGE_REVIEW_INDEX && matter.currentStageIndex < CLOSED_INDEX && !matter.preCompletionReview.confirmedBy) {
    reasons.push("Pre-exchange review not yet confirmed");
  }
  return reasons;
}

export function sdltInfo(matter) {
  if (!isConveyancing(matter) || !matter.keyDates.actualCompletion) return null;
  if (!(matter.type === "Purchase" || matter.type === "Remortgage")) return null;
  const deadline = new Date(matter.keyDates.actualCompletion);
  deadline.setDate(deadline.getDate() + 14);
  const filed = matter.documents.some((d) => d.category === "SDLT / LR");
  const daysLeft = Math.ceil((deadline - new Date()) / 86400000);
  return { deadline: localISO(deadline), filed, daysLeft, overdue: !filed && daysLeft < 0, dueSoon: !filed && daysLeft >= 0 && daysLeft <= 3 };
}

/* ---------------------------------------------------------------------- */
/* Small UI atoms                                                         */
/* ---------------------------------------------------------------------- */

export function StagePill({ idx, matter }) {
  const phase = stagePhase(idx, matter);
  return (
    <span className={`ac-pill ac-pill--${phase}`}>
      {phase === "closed" ? <Stamp size={11} /> : null}
      {stagesOf(matter)[idx]?.name || "—"}
    </span>
  );
}

export function TypeTag({ type, department }) {
  const conv = (department || "conveyancing") === "conveyancing";
  const icon = !conv ? <Scale size={11} /> : type === "Sale" ? <HomeIcon size={11} /> : type === "Purchase" ? <KeyRound size={11} /> : <Landmark size={11} />;
  return <span className="ac-typetag">{icon}{type}</span>;
}

/** Department label, shown when someone works across more than one. */
export function DeptTag({ department }) {
  return <span className="ac-depttag">{areaName(department)}</span>;
}

export const ROLE_LABELS = { secretary: "Secretary", assistant: "Assistant", fee_earner: "Fee earner", supervisor: "Supervisor", admin: "Admin" };

export const isSupportRole = (role) => role === "secretary" || role === "assistant";

export const isFeeEarnerRole = (role) => role === "fee_earner" || role === "supervisor";
