import React, { useState, useEffect, useRef, useCallback, useMemo } from "react";
import {
  Search, Plus, FileText, Mail, Calendar, Users, ChevronRight, ChevronLeft,
  X, Check, Building2, Clock, ArrowLeft, PoundSterling, Home as HomeIcon,
  Scale, Landmark, KeyRound, Send, Paperclip, StickyNote, RotateCcw,
  ShieldCheck, FileSearch, FileSignature, Stamp, AlertTriangle, Link2, Gavel,
  Settings as SettingsIcon, Copy, CheckCircle2, Download, Plug, Bell, ListChecks, LogOut, Lock, Upload, Mic, Pencil, Trash2, Eye, EyeOff, Folder, Archive
} from "lucide-react";
import Papa from "papaparse";
import Login from "./Login";
import { APP_NAME, APP_TAGLINE } from "./brand";
import { DictTextarea, DictationContext, dictationSupported } from "./Dictation";
import { notify, confirmAction, Notifications } from "./notify";
import { calculateSdlt, BUYER_TYPES, RATES_AS_OF } from "./sdlt";
import { CONVEYANCING_STAGES, registerAreas, areaOf, areaName, allAreas, isConveyancing, isPrivateClient, isProbate, stagesOf, closedIndexOf, isClosed, describeLabel, partyRoles } from "./areas";
import { ClientsPanel, MatterClientsCard, PartiesCard, ClientSearch, ConflictCheckStep, conflictStepProblem } from "./Clients";
import { DiaryTab, DiaryCard, DiaryPanel, urgency, daysUntil } from "./Diary";
import { DocumentsTab, FolderTemplatesCard } from "./Documents";
import { PropertyViewCard } from "./PropertyView";
import { EstateSummaryCard, EstateTab, SafeCustodyCard, SafeCustodyPanel } from "./PrivateClient";
import { DetailsCard, ConfidentialBanner } from "./Details";
import { AssetScheduleTab, ChildrenCard, DivorceDatesCard } from "./Family";
import { familyAttention } from "./familyCalc";
import { InsightCards, ListTab, listIcon } from "./Practice";
import { TimeTab, TimesheetPanel, TimerChip, RecordTimerModal, FUNDING_LABELS } from "./Billing";
import { api, setAuthToken, getStoredToken, setUnauthorizedHandler } from "./api";
import { adaptMatter, adaptTaskRow, userName, toApiNewMatter, toApiMatterPatch } from "./adapters";

/* ---------------------------------------------------------------------- */
/* Domain constants                                                       */
/* ---------------------------------------------------------------------- */

// Conveyancing stages; other departments' come from areas.js (stagesOf).
const STAGES = CONVEYANCING_STAGES;

const EXCHANGE_INDEX = STAGES.findIndex((s) => s.name === "Exchange");
const COMPLETION_INDEX = STAGES.findIndex((s) => s.name === "Completion");
const PRE_EXCHANGE_REVIEW_INDEX = STAGES.findIndex((s) => s.name === "Pre-Exchange Review");
const CLOSED_INDEX = STAGES.length - 1;

function stagePhase(idx, matter) {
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

const PRE_COMPLETION_CHECKLIST = [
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
const SALE_PRE_EXCHANGE_CHECKLIST = [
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
const preExchangeChecklist = (matter) => (matter.type === "Sale" ? SALE_PRE_EXCHANGE_CHECKLIST : PRE_COMPLETION_CHECKLIST);

const TYPES = ["Sale", "Purchase", "Remortgage"];

/** YYYY-MM-DD in the user's own (UK) time — toISOString() would give the UTC date. */
function localISO(d) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}
const todayISO = () => localISO(new Date());
const TENURES = ["Freehold", "Leasehold", "Share of freehold", "Commonhold"];
// Stored enquiry statuses and the wording staff see.
const ENQUIRY_STATUSES = [
  { value: "Outstanding", label: "Raised", pill: "critical" },
  { value: "Pending Review", label: "Response received", pill: "progress" },
  { value: "Answered", label: "Satisfactory", pill: "closed" },
];
const enquiryStatus = (value) => ENQUIRY_STATUSES.find((s) => s.value === value) || ENQUIRY_STATUSES[0];
const isLeasehold = (tenure) => tenure === "Leasehold" || tenure === "Share of freehold";

const DOC_CATEGORIES = [
  "Contract", "Title", "Search", "ID / AML", "Mortgage", "Correspondence", "SDLT / LR", "Other"
];

// Must match ALLOWED_FILE_TYPES / MAX_FILE_BYTES in src/routes/matters.js.
const DOC_FILE_EXTENSIONS = [".pdf", ".doc", ".docx", ".xls", ".xlsx", ".rtf", ".txt", ".csv", ".jpg", ".jpeg", ".png", ".gif", ".heic", ".tif", ".tiff", ".msg", ".eml"];
const DOC_MAX_FILE_MB = 10;
// Types a browser can safely show in a tab; everything else downloads.
const DOC_VIEWABLE_TYPES = ["application/pdf", "image/jpeg", "image/png", "image/gif", "text/plain"];

function checkDocFile(file) {
  const ext = (file.name.match(/\.[^.]+$/) || [""])[0].toLowerCase();
  if (!DOC_FILE_EXTENSIONS.includes(ext)) return "That type of file isn't allowed. Use PDF, Word, Excel, images, text, or Outlook emails.";
  if (file.size > DOC_MAX_FILE_MB * 1024 * 1024) return `Files must be ${DOC_MAX_FILE_MB} MB or smaller.`;
  return "";
}

function formatFileSize(bytes) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

const SEARCH_TYPES = [
  "Local Authority Search", "Water & Drainage Search", "Environmental Search",
  "Chancel Repair Search", "Flood Risk Search", "Mining Search", "Other"
];

const STANDARD_ENQUIRIES = [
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

// Standard conveyancing tasks, by matter type and stage index (see STAGES),
// each with the role it's usually done by — used to suggest who to assign.
// A starting point to be reviewed against the firm's own procedures.
const STANDARD_TASKS = {
  Purchase: {
    0: [["Send client care letter, terms of business and costs estimate", "secretary"], ["Receive signed terms of business and payment on account", "secretary"], ["Record source of instruction / referral arrangements", "secretary"]],
    1: [["Verify client identity (photo ID and proof of address)", "assistant"], ["Complete AML risk assessment", "fee_earner"], ["Obtain evidence of source of funds and source of wealth", "assistant"], ["Verify client's bank details by phone (cyber-fraud check)", "assistant"]],
    2: [["Request contract pack from seller's solicitors", "assistant"], ["Review draft contract, title register and title plan", "fee_earner"], ["Review Property Information Form (TA6) and Fittings & Contents Form (TA10)", "fee_earner"], ["Leasehold: review lease and Leasehold Information Form (TA7)", "fee_earner"]],
    3: [["Order local authority, water & drainage and environmental searches", "assistant"], ["Consider additional searches (coal mining, flood, chancel, highways)", "fee_earner"], ["Review search results and note issues for the report", "fee_earner"]],
    4: [["Raise pre-contract enquiries with seller's solicitors", "fee_earner"], ["Chase outstanding enquiry replies", "assistant"], ["Review enquiry replies and decide whether satisfactory", "fee_earner"]],
    5: [["Receive and review mortgage offer and special conditions", "fee_earner"], ["Check mortgage offer expiry against the proposed completion date", "fee_earner"], ["Report any issues to the lender (UK Finance Mortgage Lenders' Handbook)", "fee_earner"]],
    6: [["Send Report on Title to client", "fee_earner"], ["Obtain signed contract, transfer (TR1) and mortgage deed", "assistant"], ["Calculate SDLT and prepare completion statement", "fee_earner"]],
    7: [["Complete the pre-exchange review checklist", "fee_earner"], ["Receive deposit funds (cleared) into client account", "fee_earner"], ["Confirm buildings insurance will be in place from exchange", "fee_earner"], ["Agree completion date with all parties in the chain", "fee_earner"]],
    8: [["Exchange contracts and record time, method and formula used", "fee_earner"], ["Confirm exchange to client, estate agent and lender", "secretary"], ["Send certificate of title and request mortgage advance", "fee_earner"], ["Carry out pre-completion searches (OS1 / bankruptcy)", "assistant"]],
    9: [["Receive mortgage advance and balance of funds from client", "fee_earner"], ["Send completion monies to seller's solicitors", "fee_earner"], ["Confirm completion to client and agent; arrange release of keys", "secretary"]],
    10: [["Submit SDLT return and pay SDLT (within 14 days of completion)", "assistant"], ["Discharge any undertakings given", "fee_earner"], ["Apply to register at HM Land Registry (AP1)", "assistant"], ["Send title information document to client and lender", "secretary"]],
    11: [["Send final bill and close client ledger", "secretary"], ["Archive the file", "secretary"]],
  },
  // A sale, keyed by the sale's own stages (see the server's areas config).
  Sale: {
    0: [["Send client care letter, terms of business and costs estimate", "secretary"], ["Receive signed terms of business and payment on account", "secretary"], ["Get the memorandum of sale from the estate agent (buyer, price, buyer's solicitors)", "secretary"], ["Record any referral arrangement with the agent", "secretary"]],
    1: [["Verify client identity (photo ID and proof of address)", "assistant"], ["Complete AML risk assessment", "fee_earner"], ["Check the client is the registered owner (and the right number of owners)", "fee_earner"], ["Ask if anyone else lives at the property (occupiers to sign the contract)", "fee_earner"]],
    2: [["Obtain official copies of the title register and plan", "assistant"], ["Send TA6, TA10 (and TA7 if leasehold) for the client to complete", "secretary"], ["Ask for building regulations, planning, guarantees and FENSA certificates", "assistant"], ["Leasehold: request the management pack from the managing agent / landlord", "assistant"], ["Check the title for restrictions, charges and anything that needs consent", "fee_earner"]],
    3: [["Draft the contract (Standard Conditions / SCPC as appropriate)", "fee_earner"], ["Send the contract pack to the buyer's solicitors", "secretary"], ["Confirm to the estate agent that the pack has gone out", "secretary"]],
    4: [["Log the buyer's enquiries as they arrive", "assistant"], ["Take the client's instructions and answer the enquiries", "fee_earner"], ["Chase any information still needed from the client or agent", "assistant"]],
    5: [["Get redemption statements for every mortgage and secured loan", "assistant"], ["Check the sale price clears all charges and costs (no shortfall)", "fee_earner"], ["Help to Buy / shared ownership: get the redemption or staircasing figures", "fee_earner"]],
    6: [["Send the contract and transfer (TR1) to the client to sign", "secretary"], ["Check the signed documents and hold them for exchange", "fee_earner"], ["Verify the client's bank details for the proceeds by phone (cyber-fraud check)", "assistant"]],
    7: [["Complete the pre-exchange review checklist", "fee_earner"], ["Agree the completion date with the buyer's solicitors and the chain", "fee_earner"], ["Confirm the client can give vacant possession on the completion date", "fee_earner"]],
    8: [["Exchange contracts and record the time, method and formula used", "fee_earner"], ["Confirm exchange to the client and estate agent", "secretary"], ["Get the final redemption figure for completion day", "assistant"], ["Prepare the completion statement and send it to the client", "fee_earner"], ["Answer the buyer's requisitions on title (TA13)", "fee_earner"]],
    9: [["Receive the completion money from the buyer's solicitors", "fee_earner"], ["Redeem the mortgage(s) on completion day", "fee_earner"], ["Authorise release of the keys and confirm completion to the client", "fee_earner"]],
    10: [["Send the discharge (DS1 / ED) or undertaking evidence to the buyer's solicitors", "assistant"], ["Pay the estate agent's invoice", "secretary"], ["Send the net sale proceeds to the client's verified account", "fee_earner"], ["Discharge any undertakings given", "fee_earner"]],
    11: [["Send final bill and close the client ledger", "secretary"], ["Archive the file", "secretary"]],
  },
  Remortgage: {
    0: [["Send client care letter, terms of business and costs estimate", "secretary"], ["Receive signed terms of business", "secretary"]],
    1: [["Verify client identity (photo ID and proof of address)", "assistant"], ["Complete AML risk assessment", "fee_earner"], ["Verify client's bank details by phone (cyber-fraud check)", "assistant"]],
    2: [["Obtain official copies of the title register and plan", "assistant"], ["Check title for restrictions and other charges", "fee_earner"]],
    3: [["Order searches, or search indemnity insurance where the lender allows", "assistant"]],
    5: [["Receive and review mortgage offer and special conditions", "fee_earner"], ["Obtain redemption statement from the existing lender", "assistant"]],
    6: [["Report to the lender / send certificate of title", "fee_earner"], ["Obtain signed mortgage deed", "assistant"]],
    9: [["Draw down the new mortgage advance", "fee_earner"], ["Redeem the existing mortgage", "fee_earner"], ["Account to client for any surplus funds", "fee_earner"]],
    10: [["Apply to register the new charge at HM Land Registry (AP1 with DS1)", "assistant"], ["Send title information document to client and lender", "secretary"]],
    11: [["Send final bill and close client ledger", "secretary"], ["Archive the file", "secretary"]],
  },
};

// Wills, Trusts & Probate — by type, keyed by the type's own stage index.
Object.assign(STANDARD_TASKS, {
  Will: {
    0: [["Send client care letter, terms of business and fee", "secretary"]],
    1: [["Verify client identity (photo ID and proof of address)", "assistant"], ["Complete AML risk assessment", "fee_earner"]],
    2: [["Take instructions: family, assets, executors, guardians, gifts and residue", "fee_earner"], ["Consider capacity and undue influence; see the client alone", "fee_earner"], ["Record any foreign assets, business or agricultural property, and existing wills", "fee_earner"], ["Advise on IHT, nil-rate bands and lifetime gifts", "fee_earner"]],
    3: [["Draft the will", "fee_earner"], ["Send draft will with explanatory letter", "secretary"]],
    4: [["Agree amendments and finalise the will", "fee_earner"], ["Book signing appointment with two independent witnesses", "secretary"]],
    5: [["Supervise signing; check attestation clause, dates and witness details", "fee_earner"], ["Check no witness or witness's spouse is a beneficiary", "fee_earner"]],
    6: [["Record the original in the will register and place in safe custody", "assistant"], ["Send client a copy and storage certificate", "secretary"], ["Register the will with Certainty (National Will Register) if instructed", "assistant"]],
    7: [["Send final bill and close the file", "secretary"]],
  },
  "Lasting power of attorney": {
    0: [["Send client care letter, terms of business and fee", "secretary"]],
    1: [["Verify donor's identity", "assistant"], ["Complete AML risk assessment", "fee_earner"]],
    2: [["Take instructions: LPA types, attorneys, replacements, joint / several, preferences and instructions", "fee_earner"], ["Confirm donor has capacity; consider a medical opinion if in doubt", "fee_earner"], ["Agree certificate provider and people to notify", "fee_earner"]],
    3: [["Prepare LPA forms (LP1F / LP1H)", "assistant"], ["Send drafts to the donor to approve", "secretary"]],
    4: [["Donor signs, then certificate provider, then attorneys (each witnessed)", "fee_earner"], ["Check every page and signing order before submission", "fee_earner"]],
    5: [["Send application and fee (or exemption / remission form) to the OPG", "assistant"], ["Diary to chase the OPG if no registration within 20 weeks", "assistant"]],
    6: [["Receive registered LPA; make certified copies", "assistant"], ["Send registered LPA and copies to donor / attorneys; keep original in safe custody if instructed", "secretary"]],
    7: [["Send final bill and close the file", "secretary"]],
  },
  "Probate / estate administration": {
    0: [["Send client care letter, terms of business and costs estimate to the executors", "secretary"], ["Obtain death certificate and original will (and any codicils)", "assistant"]],
    1: [["Verify executors' identity", "assistant"], ["Complete AML risk assessment", "fee_earner"]],
    2: [["Notify banks, building societies, pension and insurers of the death; request date-of-death values", "assistant"], ["Tell Us Once / DWP; cancel passport, licence and benefits", "secretary"], ["Secure and insure the property; arrange valuation", "fee_earner"], ["Search for other wills; Certainty search if appropriate", "assistant"], ["Record all assets and liabilities in the estate register", "assistant"]],
    3: [["Value the estate and decide excepted estate or IHT400", "fee_earner"], ["Check lifetime gifts in the 7 years before death", "fee_earner"], ["Claim transferable nil-rate band / residence nil-rate band where available", "fee_earner"], ["Pay IHT (before the end of the 6th month after death to avoid interest)", "fee_earner"]],
    4: [["Prepare probate application and statement of truth for the executors", "fee_earner"], ["Submit probate application to HMCTS with the original will", "assistant"]],
    5: [["Receive grant; order sealed copies", "assistant"], ["Diary the 6-month Inheritance Act claim period", "assistant"]],
    6: [["Send grant to asset holders and close accounts", "assistant"], ["Sell or transfer the property and investments", "fee_earner"], ["Place section 27 Trustee Act notices (Gazette and local paper)", "assistant"], ["Pay debts, funeral account and expenses", "fee_earner"], ["Deal with income tax / CGT for the administration period", "fee_earner"]],
    7: [["Prepare estate accounts and send to executors for approval", "fee_earner"], ["Pay legacies and obtain receipts", "fee_earner"], ["Distribute residue to residuary beneficiaries", "fee_earner"], ["Obtain IHT clearance (IHT30) where IHT was payable", "fee_earner"]],
    8: [["Send final bill and close the file", "secretary"]],
  },
  Trust: {
    0: [["Send client care letter, terms of business and costs estimate", "secretary"]],
    1: [["Verify settlor and trustees' identity", "assistant"], ["Complete AML risk assessment", "fee_earner"]],
    2: [["Advise on type of trust and tax (IHT relevant property, CGT, income tax)", "fee_earner"]],
    3: [["Draft trust deed and letter of wishes", "fee_earner"], ["Send drafts for approval", "secretary"]],
    4: [["Execute the deed", "fee_earner"], ["Transfer assets to the trustees; open trust bank account", "fee_earner"]],
    5: [["Register the trust on HMRC's Trust Registration Service (within 90 days)", "assistant"]],
    6: [["Diary annual TRS update, tax return and 10-year anniversary charge", "assistant"], ["Prepare trust accounts", "fee_earner"]],
    7: [["Send final bill and close the file", "secretary"]],
  },
});

// Family — by type, keyed by the type's own stage index.
Object.assign(STANDARD_TASKS, {
  Divorce: {
    0: [["Send client care letter, terms of business and costs estimate", "secretary"], ["Check for domestic abuse / safety concerns; confidential address (C8) if needed", "fee_earner"]],
    1: [["Verify client identity (photo ID and proof of address)", "assistant"], ["Complete AML risk assessment", "fee_earner"]],
    2: [["Obtain the original or certified marriage certificate (translated if needed)", "assistant"], ["Confirm jurisdiction and that the marriage has lasted over a year", "fee_earner"], ["Agree sole or joint application; prepare the application", "fee_earner"]],
    3: [["Issue the application online and pay the court fee (or help with fees)", "assistant"], ["Diary 20 weeks from issue for the conditional order", "assistant"]],
    4: [["Check service on the respondent; diary 14 days for acknowledgment", "assistant"], ["If no acknowledgment: consider deemed service, bailiff or alternative service", "fee_earner"]],
    5: [["Advise on finances and pensions; start financial disclosure", "fee_earner"], ["Advise on arrangements for the children", "fee_earner"]],
    6: [["Apply for the conditional order with the statement in support", "fee_earner"], ["Note the date of pronouncement; diary 6 weeks and 1 day", "assistant"]],
    7: [["Check finances / pensions are settled (or advised on) before the final order", "fee_earner"], ["Apply for the final order", "fee_earner"], ["Send final order to client; advise on updating will and nominations", "secretary"]],
    8: [["Send final bill and close the file", "secretary"]],
  },
  "Financial settlement": {
    0: [["Send client care letter, terms of business and costs estimate", "secretary"], ["Explain costs and the court's approach (s.25 factors); consider legal aid / LSPO", "fee_earner"]],
    1: [["Verify client identity (photo ID and proof of address)", "assistant"], ["Complete AML risk assessment", "fee_earner"]],
    2: [["Gather documents: bank statements, payslips, P60s, pensions (CETVs), mortgage", "assistant"], ["Request CETVs from every pension provider", "assistant"], ["Arrange valuation of the family home", "assistant"], ["Consider mediation / arbitration / collaborative route", "fee_earner"]],
    3: [["Attend MIAM or record the exemption", "fee_earner"], ["Issue Form A (if proceedings are needed)", "fee_earner"]],
    4: [["Prepare client's Form E with documents", "fee_earner"], ["Exchange Forms E by the court's date", "fee_earner"], ["Prepare questionnaire, chronology and statement of issues", "fee_earner"], ["Build the asset schedule from both Forms E", "assistant"]],
    5: [["Attend the first appointment; note directions", "fee_earner"], ["Instruct valuers / pension on divorce expert (PODE) if directed", "fee_earner"]],
    6: [["Prepare FDR bundle and position statement; make open / without prejudice proposals", "fee_earner"], ["Attend FDR", "fee_earner"]],
    7: [["Draft the consent order and D81 statement of information", "fee_earner"], ["Lodge the consent order (or prepare for the final hearing)", "fee_earner"]],
    8: [["Serve the pension sharing annex on the provider", "assistant"], ["Transfer property (TR1) / pay lump sums as ordered", "fee_earner"], ["Advise client on updating will and nominations", "fee_earner"]],
    9: [["Send final bill and close the file", "secretary"]],
  },
  Children: {
    0: [["Send client care letter, terms of business and costs estimate", "secretary"], ["Check for safeguarding / domestic abuse concerns; confidential address (C8)", "fee_earner"]],
    1: [["Verify client identity (photo ID and proof of address)", "assistant"], ["Complete AML risk assessment", "fee_earner"]],
    2: [["Advise on the welfare checklist and the court's approach", "fee_earner"], ["Attend MIAM or record the exemption", "fee_earner"], ["Try to agree arrangements (letter / mediation / parenting plan)", "fee_earner"]],
    3: [["Prepare and issue the C100 (and C1A if there are harm allegations)", "fee_earner"], ["Diary the FHDRA and Cafcass safeguarding letter", "assistant"]],
    4: [["Receive and review the Cafcass safeguarding letter", "fee_earner"], ["Attend the FHDRA; note directions", "fee_earner"]],
    5: [["Prepare statements as directed", "fee_earner"], ["Diary the section 7 report; review it when received", "assistant"], ["Consider a fact-finding hearing if harm is disputed", "fee_earner"]],
    6: [["Prepare position statement and attend the DRA", "fee_earner"]],
    7: [["Prepare the bundle for the final hearing", "assistant"], ["Send the sealed order to the client and explain it", "fee_earner"]],
    8: [["Send final bill and close the file", "secretary"]],
  },
  "Injunction / domestic abuse": {
    0: [["Take urgent instructions and complete a risk assessment (DASH)", "fee_earner"], ["Signpost to an IDVA / refuge and the police", "fee_earner"], ["Keep the client's address confidential (C8)", "fee_earner"]],
    1: [["Verify client identity", "assistant"], ["Apply for legal aid (emergency certificate if urgent)", "fee_earner"]],
    2: [["Draft the witness statement and FL401", "fee_earner"], ["Draft the proposed order", "fee_earner"]],
    3: [["Issue and attend the without-notice / on-notice hearing", "fee_earner"]],
    4: [["Arrange personal service of the order and papers on the respondent", "assistant"], ["Send a copy of the order to the police", "assistant"], ["Diary the order's expiry date", "assistant"]],
    5: [["Prepare for and attend the return hearing", "fee_earner"]],
    6: [["Send the final order to the client and police; explain breach reporting", "fee_earner"], ["Diary a review before the order expires", "assistant"]],
    7: [["Send final bill (or legal aid claim) and close the file", "secretary"]],
  },
});

// Employment — by type, keyed by the type's own stage index.
Object.assign(STANDARD_TASKS, {
  "Tribunal claim — for employee": {
    0: [["Send client care letter, terms and costs estimate (consider insurance / union funding)", "secretary"], ["Diary the tribunal time limit and the ACAS deadline", "assistant"]],
    1: [["Verify client identity", "assistant"], ["Complete AML risk assessment", "fee_earner"]],
    2: [["Get the contract, policies, payslips, dismissal and grievance letters", "assistant"], ["Identify each claim and its time limit; advise on merits and remedy", "fee_earner"], ["Prepare a first schedule of loss", "fee_earner"], ["Advise the client to look for work and keep a record (mitigation)", "fee_earner"]],
    3: [["Start ACAS early conciliation (Day A) before the primary time limit", "fee_earner"], ["Record the ACAS certificate (Day B) and recalculate the time limit", "assistant"]],
    4: [["Draft and present the ET1 with the ACAS certificate number", "fee_earner"], ["Diary the ET3 response date", "assistant"]],
    5: [["Review the ET3 and advise on prospects", "fee_earner"], ["Prepare the agenda for the preliminary hearing; note directions", "fee_earner"]],
    6: [["Disclose documents and review the employer's", "fee_earner"], ["Serve an updated schedule of loss with mitigation evidence", "fee_earner"]],
    7: [["Draft and exchange witness statements", "fee_earner"], ["Agree the hearing bundle", "assistant"], ["Consider instructing counsel", "fee_earner"]],
    8: [["Prepare for the hearing or settle (COT3 / settlement agreement)", "fee_earner"]],
    9: [["Report the judgment / remedy to the client; consider appeal (42 days) or reconsideration (14 days)", "fee_earner"], ["Chase payment of the award", "assistant"]],
    10: [["Send final bill and close the file", "secretary"]],
  },
  "Tribunal claim — for employer": {
    0: [["Send client care letter, terms and costs estimate (check employment practices insurance)", "secretary"], ["Diary the ET3 deadline (28 days from the claim being sent)", "assistant"]],
    1: [["Verify client identity", "assistant"], ["Complete AML risk assessment", "fee_earner"]],
    2: [["Get the personnel file, policies, investigation and dismissal documents", "assistant"], ["Identify witnesses and take initial statements", "fee_earner"], ["Advise on prospects and settlement value", "fee_earner"]],
    3: [["Speak to ACAS about conciliation", "fee_earner"]],
    4: [["Draft and file the ET3 response and grounds of resistance", "fee_earner"]],
    5: [["Prepare for the preliminary hearing; consider strike-out or a deposit order", "fee_earner"]],
    6: [["Collate and disclose documents", "assistant"]],
    7: [["Draft and exchange witness statements", "fee_earner"], ["Prepare the hearing bundle", "assistant"]],
    8: [["Prepare for the hearing or settle (COT3 / settlement agreement)", "fee_earner"]],
    9: [["Report the outcome; consider a costs application or appeal", "fee_earner"]],
    10: [["Send final bill and close the file", "secretary"]],
  },
  "Settlement agreement": {
    0: [["Confirm the employer's contribution to fees and who we invoice", "secretary"]],
    1: [["Verify client identity", "assistant"]],
    2: [["Check payments, tax treatment (£30,000 exemption, PENP), restrictive covenants, reference and confidentiality", "fee_earner"]],
    3: [["Advise the client on the terms and the claims being given up", "fee_earner"]],
    4: [["Negotiate improvements if instructed", "fee_earner"]],
    5: [["Client signs; complete and sign the adviser's certificate", "fee_earner"], ["Return the signed agreement to the employer", "secretary"]],
    6: [["Confirm the settlement payment has been received", "assistant"]],
    7: [["Invoice the employer for the agreed contribution and close the file", "secretary"]],
  },
});

// Litigation — the same checklist for each kind of dispute (the department's stages), and debt recovery.
const LITIGATION_TASKS = {
  0: [["Send client care letter, terms and costs estimate (consider ATE / funding)", "secretary"], ["Diary the limitation date", "assistant"], ["Tell the client to keep all documents (disclosure duty)", "fee_earner"]],
  1: [["Verify client identity", "assistant"], ["Complete AML risk assessment", "fee_earner"]],
  2: [["Review documents and advise on merits, value and costs risk", "fee_earner"], ["Send the letter before claim under the right pre-action protocol", "fee_earner"], ["Consider ADR / mediation and make a settlement offer (Part 36?)", "fee_earner"]],
  3: [["Draft particulars of claim and statement of truth", "fee_earner"], ["Issue the claim and pay the court fee", "assistant"], ["Serve the claim form within 4 months; diary deemed service", "assistant"]],
  4: [["Diary acknowledgment and defence dates; consider default judgment", "assistant"], ["Review the defence; consider reply / Part 18 / summary judgment", "fee_earner"], ["Complete the directions questionnaire and costs budget", "fee_earner"]],
  5: [["Disclosure: search, list (N265) and inspection", "fee_earner"], ["Review the other side's disclosure", "fee_earner"]],
  6: [["Take and serve witness statements", "fee_earner"], ["Instruct experts / serve reports and questions", "fee_earner"]],
  7: [["Pre-trial checklist; bundle; brief counsel", "fee_earner"], ["Consider settlement / Part 36 position before trial", "fee_earner"]],
  8: [["Draw up the order; assess or agree costs", "fee_earner"], ["Enforce the judgment if unpaid", "fee_earner"]],
  9: [["Send final bill and close the file", "secretary"]],
};
Object.assign(STANDARD_TASKS, {
  "Contract / debt dispute": LITIGATION_TASKS,
  "Property dispute": LITIGATION_TASKS,
  "Professional negligence": { ...LITIGATION_TASKS, 2: [["Send the letter of claim under the Professional Negligence Pre-Action Protocol", "fee_earner"], ["Diary 21 days for acknowledgment and 3 months for the response", "assistant"], ["Consider expert evidence on breach of duty", "fee_earner"]] },
  "Other dispute": LITIGATION_TASKS,
  "Debt recovery": {
    0: [["Get the contract / terms, invoices and statement of account", "assistant"], ["Check the debtor's details (Companies House / insolvency register)", "assistant"]],
    1: [["Verify client identity", "assistant"]],
    2: [["Send the letter before claim (with the Debt PAP pack for individuals / sole traders)", "fee_earner"], ["Diary the response date (30 days under the Debt PAP)", "assistant"]],
    3: [["Issue the claim with interest and fixed costs", "assistant"]],
    4: [["Request default judgment if no response in time", "assistant"], ["Consider an admission / instalment offer, or a defence", "fee_earner"]],
    5: [["Send the judgment to the debtor; diary payment", "assistant"]],
    6: [["Order to obtain information if assets unclear", "fee_earner"], ["Choose enforcement: writ / warrant of control, attachment of earnings, charging order, third party debt order", "fee_earner"]],
    7: [["Account to the client and close the file", "secretary"]],
  },
});

// Personal injury — the department's stages; clinical negligence has its own.
const PI_TASKS = {
  0: [["Send client care letter, CFA and ATE information", "secretary"], ["Diary the limitation date", "assistant"], ["Check for before-the-event insurance", "assistant"]],
  1: [["Verify client identity", "assistant"], ["Complete AML risk assessment", "fee_earner"]],
  2: [["Submit the claim notification (OIC / portal CNF) or send the letter of claim", "fee_earner"], ["Get photos, witness details, accident report / police report", "assistant"]],
  3: [["Chase the liability decision; diary the protocol deadline", "assistant"], ["If liability is denied, review evidence and advise", "fee_earner"]],
  4: [["Instruct the medical expert (MedCo for RTA soft tissue)", "assistant"], ["Review the medical report; agree factual corrections", "fee_earner"], ["Request the CRU certificate", "assistant"]],
  5: [["Prepare the schedule of special damages with evidence", "fee_earner"], ["Value general damages (JC Guidelines / tariff) and advise the client", "fee_earner"], ["Make or respond to offers (Part 36)", "fee_earner"]],
  6: [["Draft and issue proceedings (Stage 3 / Part 7)", "fee_earner"]],
  7: [["Settle and get the client's signed authority; court approval if a child", "fee_earner"], ["Account to the client for damages less agreed deductions", "fee_earner"]],
  8: [["Recover costs; send final bill and close the file", "secretary"]],
};
Object.assign(STANDARD_TASKS, {
  "Road traffic accident": PI_TASKS,
  "Accident at work": PI_TASKS,
  "Public liability": PI_TASKS,
  "Other injury": PI_TASKS,
  "Clinical negligence": {
    0: [["Send client care letter, CFA and ATE information", "secretary"], ["Diary the limitation date (date of knowledge?)", "fee_earner"]],
    1: [["Verify client identity", "assistant"]],
    2: [["Request all medical records (GP and hospitals)", "assistant"], ["Paginate and screen the records; prepare a chronology", "fee_earner"]],
    3: [["Instruct experts on breach of duty and causation", "fee_earner"], ["Conference with experts / counsel on merits", "fee_earner"]],
    4: [["Send the letter of claim under the clinical negligence protocol", "fee_earner"], ["Notify NHS Resolution / the indemnifier", "assistant"]],
    5: [["Diary 4 months for the letter of response; chase", "assistant"], ["Review the response and advise", "fee_earner"]],
    6: [["Quantum evidence and schedule of loss; offers", "fee_earner"], ["Issue proceedings if not settled", "fee_earner"]],
    7: [["Settle (court approval if a child / protected party); account to the client", "fee_earner"]],
    8: [["Recover costs; send final bill and close the file", "secretary"]],
  },
});

// Corporate & commercial — by type, keyed by the type's own stage index.
const SHARE_DEAL_TASKS = {
  0: [["Send client care letter, terms and costs estimate", "secretary"], ["Conflict check on buyer, seller and target", "assistant"]],
  1: [["Verify client identity and beneficial owners", "assistant"], ["Complete AML risk assessment", "fee_earner"]],
  2: [["Review / draft heads of terms", "fee_earner"], ["Put an NDA and exclusivity agreement in place", "fee_earner"], ["Check whether NSI Act notification is mandatory", "fee_earner"]],
  3: [["Send the due diligence questionnaire", "fee_earner"], ["Review the data room; log issues (red / amber / green)", "fee_earner"], ["Prepare the due diligence report", "fee_earner"]],
  4: [["Draft / review the SPA, disclosure letter and tax covenant", "fee_earner"], ["Prepare board minutes, stock transfer forms and resignations", "assistant"]],
  5: [["Negotiate the SPA; agree warranties, limitations and price mechanism", "fee_earner"], ["Satisfy conditions; obtain consents and clearances", "fee_earner"], ["Agree the completion agenda / checklist", "fee_earner"]],
  6: [["Hold the completion meeting / virtual signing", "fee_earner"], ["Transfer consideration; release signed documents", "fee_earner"]],
  7: [["Stamp the stock transfer form (30 days)", "assistant"], ["File Companies House changes (officers, PSC) within 14 days", "assistant"], ["Update the statutory registers; issue share certificates", "assistant"], ["Diary warranty and tax covenant claim deadlines", "assistant"]],
  8: [["Send completion bible and final bill; close the file", "secretary"]],
};
Object.assign(STANDARD_TASKS, {
  "Share sale": SHARE_DEAL_TASKS,
  "Share purchase": SHARE_DEAL_TASKS,
  "Company formation": {
    0: [["Send client care letter and terms", "secretary"]],
    1: [["Verify directors, shareholders and PSCs", "assistant"]],
    2: [["Check the name is available; agree share structure and officers", "fee_earner"], ["Decide model or bespoke articles", "fee_earner"]],
    3: [["Prepare the IN01 / online incorporation and articles", "assistant"]],
    4: [["File the incorporation; send the certificate to the client", "assistant"]],
    5: [["Write up the statutory registers and PSC register", "assistant"], ["Issue share certificates", "assistant"], ["Advise on corporation tax, VAT and PAYE registration", "fee_earner"]],
    6: [["Send final bill and close the file", "secretary"]],
  },
  "Commercial contract": {
    0: [["Send client care letter and terms", "secretary"]],
    1: [["Verify client identity", "assistant"]],
    2: [["Understand the commercial deal, risks and must-haves", "fee_earner"]],
    3: [["Draft the contract, or review the other side's draft", "fee_earner"], ["Check liability caps, indemnities, IP, data protection and termination", "fee_earner"]],
    4: [["Send mark-ups and agree points with the other side", "fee_earner"]],
    5: [["Arrange signing; send the signed copy", "secretary"], ["Diary renewal and notice dates", "assistant"]],
    6: [["Send final bill and close the file", "secretary"]],
  },
  "Shareholders' agreement": {
    0: [["Send client care letter and terms", "secretary"]],
    1: [["Verify client identity", "assistant"]],
    2: [["Take instructions on reserved matters, transfers, leavers, deadlock and dividends", "fee_earner"]],
    3: [["Draft the agreement and any new articles", "fee_earner"]],
    4: [["Agree comments from all shareholders", "fee_earner"]],
    5: [["Arrange signing; pass the special resolution and file the articles", "assistant"]],
    6: [["Send final bill and close the file", "secretary"]],
  },
});

// Crime — by type, keyed by the type's own stage index.
Object.assign(STANDARD_TASKS, {
  "Police station": {
    0: [["Log the call (DSCC reference) and arrange attendance within 45 minutes where possible", "fee_earner"]],
    1: [["Conflict check on co-suspects", "assistant"]],
    2: [["Review the custody record; note the relevant time and reviews", "fee_earner"], ["Obtain disclosure from the officer; private consultation", "fee_earner"], ["Check fitness for interview and need for an appropriate adult / interpreter", "fee_earner"]],
    3: [["Advise on interview (answer / prepared statement / no comment); attend", "fee_earner"], ["Record the advice and reasons on file", "fee_earner"]],
    4: [["Note the outcome; make representations on bail / charge", "fee_earner"], ["Diary any bail return date; open a court file if charged", "assistant"]],
    5: [["Submit the police station claim and close the file", "secretary"]],
  },
  "Magistrates' court": {
    0: [["Take instructions; check custody / bail position", "fee_earner"]],
    1: [["Verify identity; conflict check", "assistant"]],
    2: [["Apply for a representation order (interests of justice and means)", "assistant"]],
    3: [["Review the IDPC; advise on plea and credit", "fee_earner"], ["Represent at the first hearing; make bail application if needed", "fee_earner"], ["Complete the preparation for effective trial form", "fee_earner"]],
    4: [["Review initial disclosure; consider a defence statement and section 8 application", "fee_earner"]],
    5: [["Warn defence witnesses; obtain evidence and character references", "assistant"], ["Prepare cross-examination and submissions", "fee_earner"]],
    6: [["Attend trial / sentence; mitigation and pre-sentence report", "fee_earner"], ["Advise on appeal (15 business days)", "fee_earner"]],
    7: [["Submit the legal aid claim and close the file", "secretary"]],
  },
  "Crown Court": {
    0: [["Take instructions; check custody / bail position", "fee_earner"]],
    1: [["Verify identity; conflict check", "assistant"]],
    2: [["Representation order (and any contribution order)", "assistant"]],
    3: [["Note the sending date; diary the PTPH and custody time limit", "assistant"]],
    4: [["Prepare for the PTPH: plea, issues, witness requirements; brief counsel", "fee_earner"]],
    5: [["Review the served case and initial disclosure", "fee_earner"], ["Serve the defence statement within 28 days; defence witness notice", "fee_earner"], ["Consider a section 8 disclosure application", "fee_earner"]],
    6: [["Instruct experts; take defence witness statements; prepare bundles", "fee_earner"], ["Conference with counsel and the client", "fee_earner"]],
    7: [["Attend trial / sentence; mitigation and character references", "fee_earner"]],
    8: [["Advise on appeal within 28 days (and in writing)", "fee_earner"]],
    9: [["Submit the litigator's fee claim and close the file", "secretary"]],
  },
  Appeal: {
    0: [["Check the time limit for appeal immediately", "fee_earner"]],
    1: [["Verify identity; conflict check", "assistant"]],
    2: [["Obtain transcripts / papers; advise on merits", "fee_earner"]],
    3: [["Lodge the notice and grounds of appeal", "fee_earner"]],
    4: [["Prepare for the leave / appeal hearing", "fee_earner"]],
    5: [["Report the outcome to the client", "fee_earner"]],
    6: [["Submit the claim and close the file", "secretary"]],
  },
});

const STANDARD_SEARCHES = [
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

function formatDate(d) {
  if (!d) return "—";
  const dt = new Date(d);
  if (isNaN(dt)) return d;
  return dt.toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });
}

function greeting() {
  const h = Number(new Date().toLocaleString("en-GB", { hour: "numeric", hour12: false, timeZone: "Europe/London" }));
  return h < 12 ? "Good morning" : h < 18 ? "Good afternoon" : "Good evening";
}

function formatMoney(n) {
  if (n === "" || n === null || n === undefined || isNaN(n)) return "—";
  return "£" + Number(n).toLocaleString("en-GB");
}

function searchStatus(s) {
  if (s.dateReceived) return s.issue ? "issue" : "received";
  if (s.expectedReturn && new Date(s.expectedReturn) < new Date()) return "overdue";
  return "ordered";
}

const SEARCH_STATUS_LABEL = { ordered: "Ordered", overdue: "Overdue", received: "Received", issue: "Issue flagged" };

/**
 * Conveyancing doesn't progress on a single queue — searches, enquiries and the
 * mortgage offer typically run in parallel. This derives a readiness status for
 * each workstream from the actual data, independent of the fee-earner's manual
 * stage marker, so the two can be compared rather than forcing one file queue.
 */
function workstreamStatus(matter) {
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

function mortgageExpiryInfo(matter) {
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

function daysSince(dateStr) {
  if (!dateStr) return null;
  return Math.floor((new Date() - new Date(dateStr)) / 86400000);
}

function lastActivityDate(matter) {
  // List rows carry the latest activity date; the full matter carries the log itself.
  return matter.activity.length ? matter.activity[0].date : matter.lastActivityAt || matter.keyDates.instructed;
}

/** Due before today (UK) — a task due today isn't overdue yet. */
const isOverdue = (date) => !!date && String(date).slice(0, 10) < todayISO();

/**
 * Staff who can be given tasks on a matter — mirrors the server's visibility
 * rules: admins, the fee earner, their secretary/assistant, and supervisors
 * over the matter or its fee earner.
 */
/** Whether a member of staff (raw /users row) works in a department. */
function worksIn(u, department) {
  return u.role === "admin" || u.all_departments || (u.departments || ["conveyancing"]).includes(department || "conveyancing");
}

function eligibleAssignees(matter, users) {
  const fe = users.find((u) => u.id === matter.feeEarnerId);
  return users.filter((u) => u.active !== false && worksIn(u, matter.department) && (
    u.role === "admin" ||
    u.id === matter.feeEarnerId ||
    ((u.role === "secretary" || u.role === "assistant") && matter.feeEarnerId && u.supervisor_id === matter.feeEarnerId) ||
    (u.role === "supervisor" && (u.id === matter.supervisorId || (fe && fe.supervisor_id === u.id)))
  ));
}

/** Who a standard task for a given role should go to on this matter, falling back up the chain. */
function suggestAssignee(role, matter, users) {
  const team = eligibleAssignees(matter, users);
  const byRole = (r) => team.find((u) => u.role === r && u.supervisor_id === matter.feeEarnerId);
  const feeEarner = team.find((u) => u.id === matter.feeEarnerId);
  const pick = role === "secretary" ? byRole("secretary") || byRole("assistant")
    : role === "assistant" ? byRole("assistant") || byRole("secretary")
    : null;
  return (pick || feeEarner || null)?.id || "";
}

function AssigneeSelect({ matter, users, value, onChange, compact }) {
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

function staleFiles(matters, staleDays) {
  return matters
    .filter((m) => !isClosed(m))
    .map((m) => ({ matter: m, idle: daysSince(lastActivityDate(m)) }))
    .filter((x) => x.idle !== null && x.idle >= staleDays)
    .sort((a, b) => b.idle - a.idle);
}

function needsAttention(matter, staleDays = 14) {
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
  const noId = (matter.clients || []).filter((c) => !c.idVerifiedOn);
  if (open && noId.length && matter.currentStageIndex >= 2) reasons.push(`Client ID not checked: ${noId.map((c) => c.name).join(", ")}`);
  if (isConveyancing(matter)) reasons.push(...conveyancingAttention(matter, today));
  if (matter.department === "family" && open) reasons.push(...familyAttention(matter, todayISO()));
  if (open && matter.serverAttention) reasons.push(...matter.serverAttention);
  const overdueTasks = (matter.tasks || []).filter((t) => t.status === "Open" && isOverdue(t.dueDate));
  if (overdueTasks.length) reasons.push(`${overdueTasks.length} task${overdueTasks.length === 1 ? "" : "s"} overdue`);
  if (open) {
    const idle = daysSince(lastActivityDate(matter));
    if (idle !== null && idle >= staleDays) reasons.push(`No activity logged for ${idle} days — file review due`);
  }
  return reasons;
}

/** Conveyancing-only warnings: searches, enquiries, money, dates, title. */
function conveyancingAttention(matter, today) {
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

function sdltInfo(matter) {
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

function StagePill({ idx, matter }) {
  const phase = stagePhase(idx, matter);
  return (
    <span className={`ac-pill ac-pill--${phase}`}>
      {phase === "closed" ? <Stamp size={11} /> : null}
      {stagesOf(matter)[idx]?.name || "—"}
    </span>
  );
}

function TypeTag({ type, department }) {
  const conv = (department || "conveyancing") === "conveyancing";
  const icon = !conv ? <Scale size={11} /> : type === "Sale" ? <HomeIcon size={11} /> : type === "Purchase" ? <KeyRound size={11} /> : <Landmark size={11} />;
  return <span className="ac-typetag">{icon}{type}</span>;
}

/** Department label, shown when someone works across more than one. */
function DeptTag({ department }) {
  return <span className="ac-depttag">{areaName(department)}</span>;
}

/* ---------------------------------------------------------------------- */
/* Main App                                                                */
/* ---------------------------------------------------------------------- */

export default function App() {
  // ---- Auth ----
  const [authUser, setAuthUser] = useState(null);
  const [authChecked, setAuthChecked] = useState(false);

  useEffect(() => {
    setUnauthorizedHandler(() => {
      setAuthToken(null);
      setAuthUser(null);
    });
    const token = getStoredToken();
    if (!token) {
      setAuthChecked(true);
      return;
    }
    setAuthToken(token);
    api
      .me()
      .then((u) => setAuthUser(u))
      .catch(() => setAuthToken(null))
      .finally(() => setAuthChecked(true));
  }, []);

  function handleLoggedIn(user) {
    setAuthUser(user);
    // The login response doesn't carry departments; /auth/me does.
    api.me().then(setAuthUser).catch(() => {});
  }

  function logOut() {
    setAuthToken(null);
    setAuthUser(null);
    setSelectedId(null);
  }

  // ---- Matters list (server-filtered, server-paginated) ----
  // The list as the server sent it; fee earner names are filled in from the
  // staff list here, so the list needn't be fetched again when that arrives.
  const [matterRows, setMatterRows] = useState([]);
  const [matterTotal, setMatterTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [listError, setListError] = useState("");
  const [users, setUsers] = useState([]);
  const [settings, setSettings] = useState({ outlookConnected: false, autoFile: true, domain: "", staleDays: 14, currentUser: "" });
  const [showSettings, setShowSettings] = useState(false);
  // Departments this person works in (and the firm runs), in catalogue order.
  const firmDepartments = settings.departments || ["conveyancing"];
  const myDepartments = !authUser ? [] : authUser.allDepartments || authUser.role === "admin"
    ? firmDepartments
    : firmDepartments.filter((d) => (authUser.departments || ["conveyancing"]).includes(d));
  const conveyancingUser = myDepartments.includes("conveyancing");
  const [showChangePassword, setShowChangePassword] = useState(false);
  const [showOutlookConsent, setShowOutlookConsent] = useState(false);
  const [selectedId, setSelectedId] = useState(null);
  const [selectedDetail, setSelectedDetail] = useState(null);
  const [search, setSearch] = useState("");
  const [typeFilter, setTypeFilter] = useState("All");
  const [deptFilter, setDeptFilter] = useState("All");
  // The department the list is showing, when it's just one (for its type filters).
  const listDepartment = deptFilter !== "All" ? deptFilter : myDepartments.length === 1 ? myDepartments[0] : null;
  const [showClosed, setShowClosed] = useState(false); // working list: open files unless asked
  const [myMattersOnly, setMyMattersOnly] = useState(false);
  const [visibleCount, setVisibleCount] = useState(20);
  const [showNewMatter, setShowNewMatter] = useState(false);
  const [showImport, setShowImport] = useState(false);
  const [showStaff, setShowStaff] = useState(false);
  const [showUndertakings, setShowUndertakings] = useState(false);
  const [showSafeCustody, setShowSafeCustody] = useState(false);
  const [clientsPanel, setClientsPanel] = useState(null); // null | { clientId }
  const [showDiary, setShowDiary] = useState(false);
  const [showTimesheet, setShowTimesheet] = useState(false);
  const [stoppingTimer, setStoppingTimer] = useState(null);
  const [homeRefresh, setHomeRefresh] = useState(0);
  const [editingItem, setEditingItem] = useState(null); // { kind, item }
  const [stageRequestDraft, setStageRequestDraft] = useState(null);
  const [showStandardTasks, setShowStandardTasks] = useState(false);
  const [pendingSignoffs, setPendingSignoffs] = useState([]);
  const [myTasks, setMyTasks] = useState([]);
  const refreshMyTasks = useCallback(() => {
    if (!authUser) return;
    api.getTasks(true).then((rows) => setMyTasks(rows.map(adaptTaskRow))).catch(() => {});
  }, [authUser]);
  useEffect(() => { refreshMyTasks(); }, [refreshMyTasks]);
  const refreshSignoffs = useCallback(() => {
    if (!authUser || isSupportRole(authUser.role)) return setPendingSignoffs([]);
    api.getPendingSignoffs().then(setPendingSignoffs).catch(() => {});
  }, [authUser]);
  useEffect(() => { refreshSignoffs(); }, [refreshSignoffs]);
  // The case list folds away when a matter is opened, so the matter gets the full width.
  const [listOpen, setListOpen] = useState(true);
  const [showEditMatter, setShowEditMatter] = useState(false);
  const [showAddNote, setShowAddNote] = useState(false);
  const [activeTab, setActiveTab] = useState("overview");
  const [showAddDoc, setShowAddDoc] = useState(false);
  const [showAddEmail, setShowAddEmail] = useState(false);
  const [showAddEnquiry, setShowAddEnquiry] = useState(false);
  const [showStandardEnquiries, setShowStandardEnquiries] = useState(false);
  const [showEmailEnquiries, setShowEmailEnquiries] = useState(false);
  const [showAddSearch, setShowAddSearch] = useState(false);
  const [showStandardSearches, setShowStandardSearches] = useState(false);
  const [updatingSearch, setUpdatingSearch] = useState(null);
  const [showAddUndertaking, setShowAddUndertaking] = useState(false);
  const [dischargingUndertaking, setDischargingUndertaking] = useState(null);
  const [showAddTask, setShowAddTask] = useState(false);
  const [showTasksPanel, setShowTasksPanel] = useState(false);
  const [showConfirmReview, setShowConfirmReview] = useState(false);
  const [saveState, setSaveState] = useState("idle");

  // Logging out (or being logged out) clears everything the last person was
  // looking at, so the next person on this computer starts afresh.
  useEffect(() => {
    if (authUser) return;
    setSelectedId(null); setSelectedDetail(null); setMatterRows([]);
    setSearch(""); setTypeFilter("All"); setDeptFilter("All"); setShowClosed(false); setMyMattersOnly(false);
    setActiveTab("overview"); setClientsPanel(null); setShowDiary(false); setShowTimesheet(false); setStoppingTimer(null);
    setMyTasks([]); setPendingSignoffs([]); setUsers([]); setDetailError("");
  }, [authUser]);

  // ---- Load users + firm settings once logged in ----
  useEffect(() => {
    if (!authUser) return;
    api.getUsers().then(setUsers).catch(() => {});
    api
      .getFirmSettings()
      .then((s) => {
        registerAreas(s.areas);
        setSettings((prev) => ({
          ...prev,
          departments: s.departments || ["conveyancing"],
          folderTemplates: s.folderTemplates || [],
          domain: s.domain || prev.domain,
          staleDays: s.stale_days ?? prev.staleDays,
          requireStageSignoff: s.require_stage_signoff ?? true,
          dictationEnabled: s.dictation_enabled ?? true,
          requireExchangeChecks: s.require_exchange_checks ?? true,
          currentUser: authUser.name,
        }));
      })
      .catch(() => setSettings((prev) => ({ ...prev, currentUser: authUser.name })));
  }, [authUser]);

  function saveSettings(patch) {
    setSettings((prev) => ({ ...prev, ...patch }));
    // Only domain / staleDays are real, persisted firm settings on the backend —
    // outlookConnected / autoFile remain local UI-only state (see the Settings
    // panel note: real Outlook integration is a Phase 2 backend feature).
    const firmPatch = {};
    if ("domain" in patch) firmPatch.domain = patch.domain;
    if ("staleDays" in patch) firmPatch.staleDays = patch.staleDays;
    if ("requireStageSignoff" in patch) firmPatch.requireStageSignoff = patch.requireStageSignoff;
    if ("dictationEnabled" in patch) firmPatch.dictationEnabled = patch.dictationEnabled;
    if ("requireExchangeChecks" in patch) firmPatch.requireExchangeChecks = patch.requireExchangeChecks;
    if (Object.keys(firmPatch).length) {
      const before = settings;
      api.updateFirmSettings(firmPatch).catch((err) => {
        setSettings(before); // put the screen back as it really is
        notify(err.message || "Couldn't save that setting.");
      });
    }
  }

  async function saveDepartments(departments) {
    try {
      const saved = await api.updateFirmSettings({ departments });
      setSettings((prev) => ({ ...prev, departments: saved.departments, folderTemplates: saved.folderTemplates || prev.folderTemplates }));
    } catch (err) {
      notify(err.message || "Couldn't change the departments.");
    }
  }

  // ---- Matters list ----
  // Search waits until typing pauses, rather than asking the server on every key.
  const [listSearch, setListSearch] = useState("");
  useEffect(() => {
    const t = setTimeout(() => setListSearch(search.trim()), 300);
    return () => clearTimeout(t);
  }, [search]);

  const listRequest = useRef(0);
  const refreshList = useCallback(async ({ background = false } = {}) => {
    if (!authUser) return;
    const request = ++listRequest.current; // only the latest request's answer is shown
    if (!background) setLoading(true);
    try {
      const filters = {
        type: typeFilter === "All" ? undefined : typeFilter,
        department: deptFilter === "All" ? undefined : deptFilter,
        showClosed: showClosed ? undefined : "false",
        search: listSearch || undefined,
        feeEarnerId: myMattersOnly ? authUser.id : undefined,
      };
      // The server sends at most 100 at a time, so fetch in pages up to what's wanted.
      let rows = [];
      let total = 0;
      for (let offset = 0; offset < visibleCount; offset += 100) {
        const page = await api.getMatters({ ...filters, limit: Math.min(100, visibleCount - offset), offset });
        rows = rows.concat(page.matters);
        total = page.pagination.total;
        if (rows.length >= total || page.matters.length === 0) break;
      }
      if (request !== listRequest.current) return;
      setMatterRows(rows);
      setMatterTotal(total);
      setListError("");
    } catch (err) {
      if (request === listRequest.current) setListError(err.message || "Couldn't load matters.");
    } finally {
      if (request === listRequest.current) setLoading(false);
    }
  }, [authUser, visibleCount, typeFilter, deptFilter, showClosed, listSearch, myMattersOnly]);
  const matters = useMemo(() => matterRows.map((m) => adaptMatter(m, users)), [matterRows, users]);

  useEffect(() => {
    refreshList({ background: visibleCount > 20 });
  }, [refreshList]);

  useEffect(() => {
    setVisibleCount(20);
  }, [listSearch, typeFilter, deptFilter, showClosed, myMattersOnly]);

  // ---- Selected matter detail ----
  // The matter currently wanted on screen: a slow response for a matter the
  // user has already moved away from is ignored rather than shown.
  const wantedMatter = useRef(null);
  const [detailError, setDetailError] = useState("");
  const refreshSelected = useCallback(
    async (id) => {
      wantedMatter.current = id;
      if (!id) {
        setSelectedDetail(null);
        return;
      }
      try {
        const detail = await api.getMatter(id);
        if (wantedMatter.current !== id) return;
        setSelectedDetail(adaptMatter(detail, users));
        setDetailError("");
      } catch (err) {
        if (wantedMatter.current !== id) return;
        setSelectedDetail(null);
        setDetailError(err.message || "Couldn't open this matter.");
      }
    },
    [users]
  );

  useEffect(() => {
    // Opening a different matter: don't show the previous one while it loads.
    setSelectedDetail((current) => (current && current.id === selectedId ? current : null));
    setDetailError("");
    refreshSelected(selectedId);
  }, [selectedId, refreshSelected]);

  /** Called after every mutation: re-pulls the open matter's full detail, and
   *  refreshes the list too since stage/dates/attention shown in the sidebar
   *  can change as a result of almost any edit. */
  async function afterMutation() {
    setSaveState("saving");
    await Promise.all([refreshSelected(selectedId), refreshList({ background: true })]);
    setSaveState("saved");
    refreshMyTasks();
    setHomeRefresh((n) => n + 1);
  }

  // ---- New matter ----
  async function addMatter(data) {
    try {
      const created = await api.createMatter(toApiNewMatter(data));
      await refreshList({ background: true });
      setSelectedId(created.id);
      setShowNewMatter(false);
      setActiveTab("overview");
    } catch (err) {
      notify(err.message || "Couldn't create the matter.");
    }
  }

  // ---- Stage ----
  async function setStage(id, idx) {
    const matter = id === selectedId ? selectedDetail : matters.find((m) => m.id === id);
    // With the firm's exchange checks on, the server refuses (and explains) — only ask when they're off.
    if (matter && isConveyancing(matter) && settings.requireExchangeChecks === false && idx >= EXCHANGE_INDEX && idx > matter.currentStageIndex && !matter.preCompletionReview.confirmedBy) {
      const proceed = await confirmAction(
        `The pre-exchange review hasn't been confirmed on this file yet. Move to ${stagesOf(matter)[idx]?.name} anyway?`,
        { confirmLabel: "Move anyway", danger: true }
      );
      if (!proceed) return;
    }
    if (matter && matter.stageMovesNeedSignoff) {
      if (idx === matter.currentStageIndex) return;
      setStageRequestDraft({ matterId: id, stageIndex: idx });
      return;
    }
    try {
      await api.setStage(id, idx);
      await afterMutation();
    } catch (err) {
      notify(err.message || "Couldn't update the stage.");
    }
  }

  async function requestStage(id, idx, note) {
    await api.requestStage(id, idx, note);
    setStageRequestDraft(null);
    await afterMutation();
    refreshSignoffs();
  }

  async function decideStageRequest(id, requestId, approve, note) {
    await api.decideStageRequest(id, requestId, approve, note);
    await afterMutation();
    refreshSignoffs();
  }

  async function withdrawStageRequest(id, requestId) {
    try {
      await api.withdrawStageRequest(id, requestId);
      await afterMutation();
    } catch (err) {
      notify(err.message || "Couldn't withdraw the request.");
    }
  }

  // ---- Pre-exchange review ----
  async function toggleChecklistItem(id, item) {
    const matter = selectedDetail;
    if (!matter) return;
    const has = matter.preCompletionReview.checkedItems.includes(item);
    const checkedItems = has
      ? matter.preCompletionReview.checkedItems.filter((i) => i !== item)
      : [...matter.preCompletionReview.checkedItems, item];
    // Optimistic local update so the checkbox feels instant, reconciled by afterMutation().
    setSelectedDetail((prev) => (prev ? { ...prev, preCompletionReview: { ...prev.preCompletionReview, checkedItems } } : prev));
    try {
      await api.updateMatter(id, { preExchangeChecklist: checkedItems });
    } catch (err) {
      await refreshSelected(id);
    }
  }

  async function confirmPreCompletionReview(id, confirmedBy) {
    try {
      await api.updateMatter(id, { preExchangeConfirmedBy: confirmedBy, preExchangeConfirmedDate: todayISO() });
      await api.addNote(id, `Pre-exchange review confirmed by ${confirmedBy}`);
      await afterMutation();
    } catch (err) {
      notify(err.message || "Couldn't confirm the review.");
    }
  }

  async function resetPreCompletionReview(id) {
    try {
      await api.updateMatter(id, { preExchangeConfirmedBy: "", preExchangeConfirmedDate: null });
      await api.addNote(id, "Pre-exchange review reset — re-confirmation required");
      await afterMutation();
    } catch (err) {
      notify(err.message || "Couldn't reset the review.");
    }
  }

  // ---- Documents ----
  async function addDocument(id, doc, file) {
    let created;
    try {
      created = await api.addDocument(id, doc);
    } catch (err) {
      notify(err.message || "Couldn't add the document.");
      return;
    }
    if (file) {
      try {
        await api.uploadDocumentFile(id, created.id, file);
      } catch (err) {
        notify(`The document was recorded, but the file didn't upload: ${err.message} You can attach it again from the Documents tab.`);
      }
    }
    await afterMutation();
    setShowAddDoc(false);
  }

  async function attachDocumentFile(id, documentId, file) {
    const problem = checkDocFile(file);
    if (problem) return notify(problem);
    try {
      await api.uploadDocumentFile(id, documentId, file);
      await afterMutation();
    } catch (err) {
      notify(err.message || "Couldn't upload the file.");
    }
  }

  async function downloadReportOnTitle(matter) {
    try {
      const blob = await api.getReportOnTitle(matter.id);
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `Report on Title - ${matter.reference}.docx`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 60_000);
      await refreshSelected(matter.id); // picks up the "generated" activity entry
    } catch (err) {
      notify(err.message || "Couldn't generate the report.");
    }
  }

  async function downloadGeneratedDocument(matter, template) {
    try {
      const blob = await api.generateDocument(matter.id, template.key);
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `${template.title} - ${matter.reference}.docx`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 60_000);
      await refreshSelected(matter.id);
    } catch (err) {
      notify(err.message || "Couldn't generate the document.");
    }
  }

  async function addBankDetails(id, details) {
    await api.addBankDetails(id, details); // errors shown by the form
    await refreshSelected(id);
    notify("Bank details saved. They must be verified by phone before any money is sent.", "info");
  }

  async function verifyBankDetails(id, bankId, method, note) {
    await api.verifyBankDetails(id, bankId, method, note);
    await refreshSelected(id);
    notify("Bank details marked as verified.", "success");
  }

  async function openDocumentFile(id, doc, download) {
    // Open the tab now, while we still have the click — browsers block
    // window.open calls made after an await.
    const viewer = download ? null : window.open("", "_blank");
    try {
      const blob = await api.getDocumentFile(id, doc.id);
      const url = URL.createObjectURL(blob);
      if (viewer && DOC_VIEWABLE_TYPES.includes(blob.type)) {
        viewer.location.href = url;
      } else {
        viewer?.close();
        const a = document.createElement("a");
        a.href = url;
        a.download = doc.fileName || doc.name;
        a.click();
      }
      setTimeout(() => URL.revokeObjectURL(url), 60_000);
    } catch (err) {
      viewer?.close();
      notify(err.message || "Couldn't open the file.");
    }
  }

  // ---- Emails ----
  async function addEmail(id, email) {
    try {
      await api.addEmail(id, email);
      await afterMutation();
      setShowAddEmail(false);
    } catch (err) {
      notify(err.message || "Couldn't log the email.");
    }
  }

  function importFromOutlook() {
    // Real Outlook integration is a Phase 2 backend feature (see the Settings
    // panel note) — there is no backend endpoint for this yet, so it's a
    // local-only placeholder rather than silently doing nothing.
    notify("Outlook import isn't wired to a real mailbox yet — this is a placeholder for the Phase 2 Microsoft Graph integration.");
  }

  async function matchEmailManually(id, emailId) {
    try {
      await api.matchEmail(id, emailId);
      await afterMutation();
    } catch (err) {
      notify(err.message || "Couldn't check that email for enquiry replies.");
    }
  }

  // ---- Enquiries ----
  async function addEnquiry(id, question) {
    try {
      await api.addEnquiry(id, question);
      await afterMutation();
      setShowAddEnquiry(false);
    } catch (err) {
      notify(err.message || "Couldn't add the enquiry.");
    }
  }

  async function addStandardEnquiries(id, questions) {
    try {
      await api.addStandardEnquiries(id, questions);
      await afterMutation();
      setShowStandardEnquiries(false);
    } catch (err) {
      notify(err.message || "Couldn't add the standard enquiries.");
    }
  }

  async function setEnquiryStatus(id, enquiryId, status) {
    try {
      await api.setEnquiryStatus(id, enquiryId, status);
      await afterMutation();
    } catch (err) {
      notify(err.message || "Couldn't change the status.");
    }
  }

  // Throws on failure so the inline form can show the error and keep what was typed.
  async function logEnquiryReply(id, enquiryId, payload) {
    await api.addEnquiryReply(id, enquiryId, payload);
    await afterMutation();
  }

  async function addEnquiryComment(id, enquiryId, comment) {
    await api.addEnquiryComment(id, enquiryId, comment);
    await afterMutation();
  }

  async function emailEnquiries(id, { to, subject, body, count }) {
    try {
      // The mailto: handoff already happened in the modal before this is called;
      // this just logs the copy on the file, same as before.
      await api.addEmail(id, { direction: "out", from: "us", to, subject, date: todayISO(), body });
      await api.addNote(id, `${count} enquir${count === 1 ? "y" : "ies"} emailed to other side's solicitor`);
      await afterMutation();
      setShowEmailEnquiries(false);
    } catch (err) {
      notify(err.message || "Couldn't log that email.");
    }
  }

  // ---- Searches ----
  async function addSearch(id, search) {
    try {
      await api.addSearch(id, search);
      await afterMutation();
      setShowAddSearch(false);
    } catch (err) {
      notify(err.message || "Couldn't add the search.");
    }
  }

  async function addStandardSearches(id, types) {
    const today = todayISO();
    const expected = new Date();
    expected.setDate(expected.getDate() + 14);
    const expectedReturn = localISO(expected);
    try {
      // The backend doesn't have a bulk-searches endpoint (only bulk enquiries) —
      // ordering several searches from a template is just several individual
      // POSTs run one after another.
      for (const type of types) {
        await api.addSearch(id, { type, dateOrdered: today, expectedReturn });
      }
      await afterMutation();
      setShowStandardSearches(false);
    } catch (err) {
      notify(err.message || "Couldn't add the standard searches.");
    }
  }

  async function updateSearch(id, searchId, patch) {
    try {
      await api.updateSearch(id, searchId, patch);
      await afterMutation();
      setUpdatingSearch(null);
    } catch (err) {
      notify(err.message || "Couldn't update the search.");
    }
  }

  // ---- Undertakings ----
  async function addUndertaking(id, undertaking) {
    try {
      await api.addUndertaking(id, undertaking);
      await afterMutation();
      setShowAddUndertaking(false);
    } catch (err) {
      notify(err.message || "Couldn't add the undertaking.");
    }
  }

  async function dischargeUndertaking(id, undertakingId, date) {
    try {
      await api.dischargeUndertaking(id, undertakingId, date);
      await afterMutation();
      setDischargingUndertaking(null);
    } catch (err) {
      notify(err.message || "Couldn't discharge the undertaking.");
    }
  }

  // ---- Tasks ----
  async function addTask(id, task) {
    try {
      await api.addTask(id, task);
      await afterMutation();
      setShowAddTask(false);
    } catch (err) {
      notify(err.message || "Couldn't add the task.");
    }
  }

  async function updateTask(id, taskId, patch) {
    try {
      await api.updateTask(id, taskId, patch);
      await afterMutation();
    } catch (err) {
      notify(err.message || "Couldn't update the task.");
    }
  }

  async function completeTask(id, taskId) {
    try {
      await api.completeTask(id, taskId);
      await afterMutation();
    } catch (err) {
      notify(err.message || "Couldn't complete the task.");
    }
  }

  async function reopenTask(id, taskId) {
    try {
      await api.reopenTask(id, taskId);
      await afterMutation();
    } catch (err) {
      notify(err.message || "Couldn't reopen the task.");
    }
  }

  // ---- Notes / activity ----
  async function addNote(id, text) {
    try {
      await api.addNote(id, text);
      await afterMutation();
      setShowAddNote(false);
    } catch (err) {
      notify(err.message || "Couldn't log that update.");
    }
  }

  // ---- Corrections: edit / delete items added by mistake ----
  async function deleteItem(matterId, kind, item, label) {
    const ok = await confirmAction(`Delete ${label}? This can't be undone, but the deletion is recorded in the matter's history.`, { confirmLabel: "Delete", danger: true });
    if (!ok) return;
    try {
      await api.deleteItem(matterId, kind, item.id);
      await afterMutation();
      notify(`Deleted ${label}.`, "success");
    } catch (err) {
      notify(err.message || "Couldn't delete that.");
    }
  }

  async function saveEditedItem(matterId, kind, itemId, patch) {
    await api.editItem(matterId, kind, itemId, patch);
    await afterMutation();
    setEditingItem(null);
    notify("Changes saved.", "success");
  }

  // Save a few matter fields directly (API field names) — e.g. file notes on blur.
  async function saveMatterFields(id, patch) {
    try {
      await api.updateMatter(id, patch);
      await afterMutation();
      return true;
    } catch (err) {
      notify(err.message || "Couldn't save that change.");
      return false;
    }
  }

  // ---- Edit matter (incl. reciprocal chain linking) ----
  async function editMatterDetails(id, patch) {
    try {
      if (patch.linkedMatterIds) {
        const current = selectedDetail && selectedDetail.id === id ? selectedDetail : matters.find((m) => m.id === id);
        const before = new Set(current ? current.linkedMatterIds : []);
        const after = new Set(patch.linkedMatterIds);
        const added = [...after].filter((x) => !before.has(x));
        const removed = [...before].filter((x) => !after.has(x));
        await Promise.all([...added.map((linkedId) => api.linkMatter(id, linkedId)), ...removed.map((linkedId) => api.unlinkMatter(id, linkedId))]);
      }
      await api.updateMatter(id, toApiMatterPatch(patch));
      await afterMutation();
      setShowEditMatter(false);
    } catch (err) {
      notify(err.message || "Couldn't save those changes.");
    }
  }

  // ---- Derived view state ----
  // Filtering/pagination now happens server-side (see refreshList above), so
  // `matters` already is the current page of results — no client-side
  // re-filtering needed here, unlike the artifact-only prototype.
  const filtered = matters;
  const visibleMatters = matters;
  const selected = selectedDetail;
  useEffect(() => {
    setListOpen(!selectedId);
  }, [selectedId]);


  const feeEarners = [...new Set(matters.map((m) => m.feeEarner).filter(Boolean))];
  const workload = feeEarners
    .map((name) => ({ name, count: matters.filter((m) => m.feeEarner === name && !isClosed(m)).length }))
    .sort((a, b) => b.count - a.count);
  const maxWorkload = Math.max(1, ...workload.map((w) => w.count));

  if (!authChecked) {
    return <div style={{ minHeight: "100vh", display: "flex", alignItems: "center", justifyContent: "center", color: "#5c6672", fontFamily: "sans-serif" }}>Loading…</div>;
  }
  if (!authUser) {
    return <Login onLoggedIn={handleLoggedIn} />;
  }


  return (
    <DictationContext.Provider value={settings.dictationEnabled !== false}>
    <div className="ac-root">
      <Notifications />
      <style>{`
        .ac-root {
          --ink: #16212f;
          --ink-soft: #303d4e;
          --slate: #5c6672;
          --slate-light: #96a0aa;
          --paper: #ede9e0;
          --paper-deep: #e0dccf;
          --card: #fbfaf7;
          --line: #d4cfc0;
          --brass: #7d6127;
          --brass-light: #ab8a44;
          --brass-bg: #ede3c8;
          --success: #3a5f45;
          --success-bg: #dfe6dc;
          --danger: #7c3232;
          --font-display: Georgia, 'Iowan Old Style', 'Palatino Linotype', 'Book Antiqua', serif;
          --font-body: -apple-system, BlinkMacSystemFont, 'Segoe UI', Inter, Roboto, sans-serif;
          --font-mono: ui-monospace, 'SF Mono', 'Cascadia Code', Consolas, 'Courier New', monospace;

          font-family: var(--font-body);
          color: var(--ink);
          background: var(--paper);
          /* Fixed to the window so the matter list and main panel scroll on their own. */
          height: 100vh;
          height: 100dvh;
          overflow: hidden;
          display: flex;
          flex-direction: column;
          font-size: 14px;
          line-height: 1.5;
        }
        body { margin: 0; }
        .ac-root * { box-sizing: border-box; }
        .ac-root button { font-family: inherit; cursor: pointer; }
        .ac-root input, .ac-root select, .ac-root textarea { font-family: inherit; }

        /* ---- top bar ---- */
        .ac-topbar {
          display: flex; align-items: center; justify-content: space-between;
          padding: 14px 28px 12px; border-bottom: 2.5px double var(--ink);
          background: var(--card); box-shadow: 0 1px 0 var(--line);
        }
        .ac-brand { display: flex; align-items: baseline; gap: 12px; }
        .ac-brand-mark {
          width: 32px; height: 32px; border-radius: 2px; background: var(--ink);
          display: flex; align-items: center; justify-content: center; color: var(--brass-light);
          flex-shrink: 0; border: 1px solid var(--ink);
        }
        .ac-brand h1 {
          font-family: var(--font-display); font-weight: 600; font-size: 20px; margin: 0;
          letter-spacing: 0.015em;
        }
        .ac-brand span.tag {
          color: var(--slate); font-size: 11px; font-weight: 500; margin-left: 6px;
          text-transform: uppercase; letter-spacing: 0.07em; font-style: normal;
        }
        .ac-topstats { display: flex; gap: 26px; }
        .ac-topstat { text-align: right; }
        .ac-topstat .n { font-family: var(--font-mono); font-size: 18px; font-weight: 500; color: var(--ink); display: block; }
        .ac-topstat .l { font-size: 11px; color: var(--slate); text-transform: uppercase; letter-spacing: 0.04em; }

        /* ---- layout ---- */
        .ac-body { display: flex; flex: 1; min-height: 0; }
        .ac-sidebar {
          width: 340px; flex-shrink: 0; border-right: 1px solid var(--line);
          display: flex; flex-direction: column; background: var(--paper);
        }
        .ac-sidebar-head { padding: 16px 16px 12px; border-bottom: 1px solid var(--line); }
        .ac-rail {
          width: 34px; flex-shrink: 0; border: none; border-right: 1px solid var(--line); background: var(--paper);
          display: flex; flex-direction: column; align-items: center; gap: 10px; padding: 16px 0; color: var(--slate);
        }
        .ac-rail:hover { background: var(--card); color: var(--ink); }
        .ac-rail span { writing-mode: vertical-rl; transform: rotate(180deg); font-size: 11px; font-weight: 600; letter-spacing: 0.08em; text-transform: uppercase; }
        .ac-hidelist {
          display: inline-flex; align-items: center; gap: 4px; background: none; border: none; padding: 0;
          font-size: 11.5px; color: var(--slate); margin-bottom: 10px;
        }
        .ac-hidelist:hover { color: var(--ink); }
        .ac-task-controls { display: flex; gap: 6px; align-items: center; flex-wrap: wrap; }
        .ac-task-controls select, .ac-task-controls input { max-width: 190px; }
        .ac-toasts { position: fixed; right: 16px; bottom: 16px; z-index: 100; display: flex; flex-direction: column; gap: 8px; max-width: min(440px, calc(100vw - 32px)); }
        .ac-toast {
          display: flex; gap: 10px; align-items: flex-start; padding: 11px 12px; border-radius: 4px; font-size: 13px;
          background: var(--card); border: 1px solid var(--line); border-left: 4px solid var(--slate); box-shadow: 0 6px 20px rgba(22, 33, 47, 0.18);
        }
        .ac-toast.error { border-left-color: var(--danger); }
        .ac-toast.error > svg { color: var(--danger); }
        .ac-toast.success { border-left-color: var(--success); }
        .ac-toast.success > svg { color: var(--success); }
        .ac-toast .msg { flex: 1; white-space: pre-line; color: var(--ink); }
        .ac-toast button { background: none; border: none; padding: 0; color: var(--slate); }
        .ac-tablebtn.danger { background: var(--danger); color: #fff; border-color: var(--danger); }
        .ac-rowactions { display: inline-flex; gap: 2px; margin-left: 4px; vertical-align: middle; }
        .ac-rowactions button { background: none; border: none; padding: 4px; color: var(--slate-light); border-radius: 3px; display: inline-flex; }
        .ac-rowactions button:hover { color: var(--ink); background: var(--paper); }
        .ac-rowactions button[title="Delete"]:hover { color: var(--danger); }
        .ac-week-row { display: flex; gap: 14px; padding: 10px 0; border-bottom: 1px dashed var(--line); align-items: flex-start; }
        .ac-week-date { width: 96px; flex-shrink: 0; font-size: 12.5px; font-weight: 600; color: var(--ink); }
        .ac-week-date .k { font-size: 10.5px; text-transform: uppercase; letter-spacing: 0.05em; color: var(--slate); font-weight: 600; }
        .ac-week-date .small { font-size: 10.5px; font-weight: 400; color: #8a3b1f; }
        .ac-week-date.overdue, .ac-week-date.overdue .k { color: #8a3b1f; }
        .ac-week-date.today { color: var(--brass); }
        .ac-linkbtn { background: none; border: none; padding: 0; cursor: pointer; font-size: 13px; font-weight: 600; color: var(--ink); text-align: left; }
        .ac-linkbtn:hover { color: var(--brass); }
        .ac-ready-row { display: flex; gap: 6px; flex-wrap: wrap; margin-top: 5px; }
        .ac-ready { font-size: 11px; padding: 2px 7px; border-radius: 10px; white-space: nowrap; }
        .ac-ready.ok { background: var(--success-bg); color: var(--success); }
        .ac-ready.no { background: #f6ddd0; color: #8a3b1f; }
        .ac-ready.neutral { background: var(--paper); color: var(--slate); border: 1px solid var(--line); }
        .ac-cost-row { display: grid; grid-template-columns: 1fr 110px auto auto; gap: 6px; align-items: center; margin-bottom: 6px; }
        .ac-cost-vat { display: flex; align-items: center; gap: 4px; font-size: 12px; white-space: nowrap; text-transform: none; letter-spacing: 0; margin: 0; }
        .ac-cost-vat input[type=checkbox] { width: auto; margin: 0; }
        .ac-gen-row .ac-tablebtn { white-space: nowrap; flex-shrink: 0; display: inline-flex; align-items: center; gap: 4px; }
        .ac-gen-row { display: flex; justify-content: space-between; align-items: center; gap: 8px; padding: 7px 0; border-bottom: 1px dashed var(--line); font-size: 13px; }
        .ac-gen-row:last-child { border-bottom: none; }
        .ac-doc-gaps { display: block; font-size: 11px; color: #8a3b1f; margin-top: 2px; }
        .ac-bank-status { display: flex; gap: 6px; align-items: flex-start; font-size: 12px; padding: 7px 9px; border-radius: 3px; margin-bottom: 8px; }
        .ac-bank-status.verified { background: #e7f0e6; color: #2f5a2c; }
        .ac-bank-status.unverified { background: #f8e3dc; color: #8a3b1f; font-weight: 600; }
        .ac-sdlt { border: 1px solid var(--line); border-radius: 3px; padding: 10px 12px 2px; margin-bottom: 12px; background: var(--card); }
        .ac-card { position: relative; }
        .ac-dept-ticks { display: flex; flex-wrap: wrap; gap: 6px 16px; }
        .ac-dept-tick, .ac-field .ac-dept-tick { display: flex; align-items: center; gap: 6px; font-size: 13px; font-weight: 500; text-transform: none; letter-spacing: 0; color: var(--ink); margin: 0; }
        .ac-dept-tick input, .ac-field .ac-dept-tick input { width: auto; margin: 0; }
        .ac-dept-tick.all, .ac-field .ac-dept-tick.all { flex-basis: 100%; font-weight: 600; }
        .ac-dept-tick.all span { font-weight: 400; color: var(--slate); }
        .ac-conflict-step { border: 1px solid var(--line); border-radius: 3px; padding: 10px 12px; background: var(--card); }
        .ac-conflicts { margin-top: 10px; display: flex; flex-direction: column; gap: 8px; }
        .ac-conflict { border-radius: 3px; padding: 8px 10px; font-size: 12.5px; }
        .ac-conflict.clear { background: var(--success-bg); color: var(--success); }
        .ac-conflict.hit { background: #fdf1ea; color: #8a3b1f; border: 1px solid #e2a06a; }
        .ac-conflict .head { display: flex; align-items: center; gap: 6px; }
        .ac-conflict-match { margin: 6px 0 0 19px; color: var(--ink); }
        .ac-conflict-matter { font-size: 12px; color: var(--ink-soft); margin-top: 2px; }
        .ac-conflict-matter.hidden { color: #8a3b1f; font-style: italic; }
        .ac-conflict-matter .dept { color: var(--slate); }
        .ac-conflict-done { font-size: 11.5px; color: var(--slate); margin-top: 8px; }
        .ac-client-search { position: relative; }
        .ac-client-results { border: 1px solid var(--line); border-radius: 3px; background: var(--card); margin-top: 4px; max-height: 220px; overflow-y: auto; }
        .ac-client-results button { display: block; width: 100%; text-align: left; background: none; border: none; border-bottom: 1px dashed var(--line); padding: 7px 10px; font-size: 13px; color: var(--ink); }
        .ac-client-results button:hover { background: var(--paper); }
        .ac-client-results button span { display: block; font-size: 11.5px; color: var(--slate); }
        .ac-client-none { font-size: 11.5px; color: var(--slate); margin-top: 4px; }
        .ac-chosen-client { display: flex; gap: 10px; align-items: baseline; font-size: 13px; padding: 8px 10px; background: var(--success-bg); border-radius: 3px; margin-bottom: 12px; }
        .ac-client-row { display: flex; justify-content: space-between; align-items: center; gap: 10px; padding: 8px 0; border-bottom: 1px dashed var(--line); }
        .ac-idstatus { display: inline-flex; align-items: center; gap: 4px; font-size: 11.5px; font-weight: 600; }
        .ac-idstatus.ok { color: var(--success); }
        .ac-idstatus.no { color: #8a3b1f; }
        .ac-client-listrow { display: flex; justify-content: space-between; align-items: center; gap: 10px; width: 100%; text-align: left; background: var(--card); border: 1px solid var(--line); border-radius: 3px; padding: 9px 12px; margin-bottom: 6px; font-size: 13px; color: var(--ink); }
        .ac-client-listrow:hover { border-color: var(--brass); }
        .ac-client-listrow .meta { font-size: 11.5px; color: var(--slate); margin-top: 2px; }
        .ac-deadline { display: flex; gap: 14px; align-items: center; background: var(--card); border: 1px solid var(--line); border-left: 4px solid var(--line); border-radius: 3px; padding: 10px 12px; margin-bottom: 8px; }
        .ac-deadline.compact { background: none; border-width: 0 0 1px 4px; border-bottom-style: dashed; border-radius: 0; padding: 8px 10px; margin-bottom: 0; }
        .ac-deadline .when { width: 150px; flex-shrink: 0; }
        .ac-deadline .date { font-size: 12.5px; font-weight: 600; color: var(--ink); }
        .ac-deadline .left { font-size: 11.5px; color: var(--slate); }
        .ac-deadline .title { font-size: 13px; font-weight: 600; color: var(--ink); display: flex; align-items: center; gap: 5px; }
        .ac-deadline .meta { font-size: 11.5px; color: var(--slate); margin-top: 2px; }
        .ac-deadline .actions { display: flex; gap: 6px; align-items: center; flex-shrink: 0; }
        .ac-deadline.critical { border-left-color: var(--brass); }
        .ac-deadline.soon { border-left-color: #c97a2e; }
        .ac-deadline.soon .left { color: #8a3b1f; font-weight: 600; }
        .ac-deadline.overdue { border-left-color: var(--danger); background: #fdf1ea; }
        .ac-deadline.overdue .left, .ac-deadline.overdue .title svg { color: var(--danger); font-weight: 700; }
        .ac-deadline.critical .title svg { color: #8a3b1f; }
        .ac-deadline.done { opacity: 0.65; }
        @media (max-width: 700px) { .ac-deadline { flex-wrap: wrap; } .ac-deadline .when { width: auto; } }
        .ac-timerchip { display: inline-flex; align-items: center; gap: 6px; background: #fdf1ea; border: 1px solid #e2a06a; color: #8a3b1f; border-radius: 14px; padding: 4px 10px; font-size: 12px; font-weight: 700; font-family: var(--font-mono); white-space: nowrap; }
        .ac-timerchip .dot { width: 7px; height: 7px; border-radius: 50%; background: var(--danger); animation: ac-blink 1s infinite; }
        @keyframes ac-blink { 50% { opacity: 0.3; } }
        .ac-timer-note { font-size: 12px; color: #8a3b1f; font-weight: 600; align-self: center; }
        .ac-time-grid { display: grid; grid-template-columns: 1.2fr 0.6fr 0.6fr 2fr; gap: 10px; }
        @media (max-width: 700px) { .ac-time-grid { grid-template-columns: 1fr 1fr; } }
        .ac-billing-summary { display: flex; flex-wrap: wrap; gap: 10px 28px; }
        .ac-billing-summary > div:not(.ac-estimate-bar) { display: flex; flex-direction: column; }
        .ac-billing-summary .k { font-size: 10.5px; text-transform: uppercase; letter-spacing: 0.06em; color: var(--slate); font-weight: 700; }
        .ac-billing-summary .v { font-size: 15px; font-weight: 600; color: var(--ink); font-family: var(--font-mono); }
        .ac-billing-summary .v small { font-size: 11px; color: var(--slate); }
        .ac-estimate-bar { flex-basis: 100%; position: relative; height: 22px; background: var(--paper); border-radius: 3px; overflow: hidden; }
        .ac-estimate-bar > div { height: 100%; background: var(--success); }
        .ac-estimate-bar > div.near { background: #c97a2e; }
        .ac-estimate-bar > div.over { background: var(--danger); }
        .ac-estimate-bar span { position: absolute; inset: 0; display: flex; align-items: center; padding-left: 10px; font-size: 11.5px; font-weight: 600; color: var(--ink); }
        .ac-time-row { display: grid; grid-template-columns: 100px 1fr 64px 86px 52px; gap: 10px; align-items: baseline; padding: 7px 0; border-bottom: 1px dashed var(--line); font-size: 12.5px; }
        .ac-time-row .w .meta { display: block; font-size: 11px; color: var(--slate); }
        .ac-time-row .t, .ac-time-row .a { text-align: right; font-family: var(--font-mono); }
        .ac-time-row.nb { color: var(--slate); }
        .ac-time-row .x { display: flex; gap: 2px; justify-content: flex-end; }
        .ac-bill-entry { display: grid; grid-template-columns: auto 90px 1fr 60px 80px; gap: 8px; align-items: baseline; font-size: 12.5px; font-weight: 400; text-transform: none; letter-spacing: 0; color: var(--ink); padding: 4px 0; margin: 0; }
        .ac-bill-entry input { width: auto; }
        .ac-bill-entry .t, .ac-bill-entry .a { text-align: right; font-family: var(--font-mono); }
        .ac-bill-entry em { color: var(--slate); font-style: normal; }
        .ac-bill-totals { display: flex; gap: 18px; flex-wrap: wrap; font-size: 13px; padding: 8px 10px; background: var(--paper); border-radius: 3px; }
        .ac-bill-totals strong { margin-left: auto; }
        .ac-bill-row { display: flex; flex-wrap: wrap; gap: 10px; align-items: center; padding: 9px 0; border-bottom: 1px dashed var(--line); font-size: 13px; }
        .ac-bill-row .meta { font-size: 11.5px; color: var(--slate); margin-top: 2px; }
        .ac-bill-row.cancelled { opacity: 0.6; }
        .ac-bill-cancel { flex-basis: 100%; display: flex; gap: 6px; }
        .ac-bill-cancel input { flex: 1; }
        .ac-deptselect { width: 100%; margin-top: 10px; padding: 7px 9px; border: 1px solid var(--line); border-radius: 3px; background: var(--card); font-size: 13px; font-weight: 600; color: var(--ink); }
        .ac-depttag { font-size: 10.5px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.04em; color: var(--brass); background: var(--brass-bg); border-radius: 8px; padding: 1px 7px; white-space: nowrap; }
        .ac-detail-body.ac-money { grid-template-columns: 1fr 1fr; }
        .ac-topbtn { display: inline-flex; align-items: center; gap: 6px; position: relative; font-size: 12.5px; font-weight: 600; color: var(--ink-soft); padding: 5px 8px; }
        .ac-topbtn .ac-badge { position: static; margin-left: 1px; }
        @media (max-width: 1560px) { .ac-topstats, .ac-brand span.tag { display: none; } }
        .ac-brand h1, .ac-account-name, .ac-account-btn, .ac-topbtn { white-space: nowrap; }
        .ac-brand { margin-right: 16px; }
        @media (max-width: 1560px) { .ac-account-btn span { display: none; } }
        /* Below this width the top buttons show icons only (names in their tooltips). */
        @media (max-width: 1320px) { .ac-topbtn .lbl { display: none; } }
        .ac-card-edit {
          position: absolute; top: 12px; right: 14px; display: inline-flex; align-items: center; gap: 4px;
          background: none; border: 1px solid transparent; border-radius: 3px; padding: 2px 7px; font-size: 11.5px; color: var(--slate);
        }
        .ac-card-edit:hover { border-color: var(--line); color: var(--ink); background: var(--paper); }
        .ac-focus { border-color: var(--brass); box-shadow: inset 3px 0 0 var(--brass); }
        .ac-focus h3 { color: var(--brass); }
        .ac-focus-hint { font-size: 12px; color: var(--slate); margin: -4px 0 10px; }
        .ac-focus-item { display: flex; gap: 8px; align-items: baseline; font-size: 12.5px; padding: 5px 0; border-bottom: 1px dashed var(--line); }
        .ac-focus-item .mark { width: 14px; flex-shrink: 0; font-weight: 700; }
        .ac-focus-item.ok .mark { color: var(--success); }
        .ac-focus-item.ok .txt { color: var(--slate); }
        .ac-focus-item.todo .mark { color: #8a3b1f; }
        .ac-focus-item .txt { flex: 1; }
        .ac-focus-actions { display: flex; gap: 8px; flex-wrap: wrap; margin-top: 10px; }
        .ac-focus-actions .ac-tablebtn { display: inline-flex; align-items: center; gap: 4px; }
        .ac-linkbtn.small { font-size: 12px; font-weight: 600; color: var(--brass); white-space: nowrap; }
        .ac-linkbtn.small:hover { color: var(--ink); text-decoration: underline; }
        .ac-attn-row { display: flex; gap: 10px; justify-content: space-between; align-items: baseline; font-size: 12.5px; color: #8a3b1f; padding: 5px 0; }
        .ac-due-tag { display: inline-block; margin-left: 6px; font-size: 10px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.05em; color: var(--brass); background: var(--brass-bg); border-radius: 8px; padding: 1px 6px; vertical-align: 1px; }
        .ac-gen-row.due { font-weight: 600; }
        .ac-kv-total { font-weight: 700; border-top: 1px solid var(--line); }
        .ac-kv-total .k { color: var(--ink); }
        .ac-sdlt-card .ac-sdlt { border: none; padding: 0; background: none; }
        .ac-sdlt-card .ac-row2 { grid-template-columns: 1fr; }
        .ac-sdlt-result { font-size: 12.5px; margin-bottom: 10px; }
        .ac-sdlt-total { display: flex; justify-content: space-between; align-items: center; gap: 8px; margin-bottom: 6px; }
        .ac-sdlt-band { display: flex; justify-content: space-between; color: var(--ink-soft); font-family: var(--font-mono); font-size: 11.5px; padding: 1px 0; }
        .ac-sdlt-note { font-size: 11.5px; color: var(--slate); margin-top: 4px; }
        .ac-dict { position: relative; }
        .ac-dict > textarea { width: 100%; }
        .ac-dict-btn {
          position: absolute; right: 7px; top: 7px; width: 28px; height: 28px; border-radius: 50%;
          display: flex; align-items: center; justify-content: center; border: 1px solid var(--line);
          background: var(--card); color: var(--slate);
        }
        .ac-dict-btn:hover { color: var(--ink); border-color: var(--ink); }
        .ac-dict-btn.on { background: #b3261e; border-color: #b3261e; color: #fff; animation: ac-pulse 1.4s ease-in-out infinite; }
        @keyframes ac-pulse { 0%, 100% { box-shadow: 0 0 0 0 rgba(179, 38, 30, 0.45); } 50% { box-shadow: 0 0 0 6px rgba(179, 38, 30, 0); } }
        .ac-dict-hint { font-size: 11.5px; color: var(--slate); margin-top: 4px; display: flex; align-items: center; gap: 6px; }
        .ac-dict-hint .dot { width: 7px; height: 7px; border-radius: 50%; background: #b3261e; flex-shrink: 0; }
        .ac-dict-hint.error { color: var(--danger); }
        .ac-enq-summary { display: flex; gap: 16px; flex-wrap: wrap; font-size: 12.5px; color: var(--slate); margin-bottom: 12px; align-items: center; }
        .ac-enq { background: var(--card); border: 1px solid var(--line); border-radius: 3px; padding: 12px 14px; margin-bottom: 10px; }
        .ac-enq-head { display: flex; gap: 12px; align-items: flex-start; }
        .ac-enq-num { font-family: var(--font-mono); font-size: 13px; color: var(--slate); min-width: 22px; padding-top: 1px; }
        .ac-enq-q { font-size: 13.5px; font-weight: 600; color: var(--ink); }
        .ac-enq-meta { font-size: 11.5px; color: var(--slate); margin-top: 3px; }
        .ac-enq-status {
          border: none; border-radius: 10px; padding: 4px 10px; font-size: 11.5px; font-weight: 600; cursor: pointer; flex-shrink: 0;
        }
        .ac-enq-log { margin: 10px 0 0 34px; border-left: 2px solid var(--line); padding-left: 12px; display: flex; flex-direction: column; gap: 8px; }
        .ac-enq-entry-meta { font-size: 11px; color: var(--slate); }
        .ac-enq-entry-text { font-size: 13px; color: var(--ink-soft); white-space: pre-wrap; margin-top: 2px; }
        .ac-enq-entry.comment .ac-enq-entry-text { font-style: italic; }
        .ac-enq-actions { display: flex; gap: 6px; margin: 10px 0 0 34px; }
        .ac-enq-actions .ac-tablebtn { display: inline-flex; align-items: center; gap: 4px; }
        .ac-tablebtn.primary { background: var(--ink); color: #fff; border-color: var(--ink); }
        .ac-enq-form { margin: 10px 0 0 34px; padding: 10px 12px; background: var(--paper); border: 1px solid var(--line); border-radius: 3px; }
        .ac-enq-form .ac-enq-actions { margin-left: 0; }
        @media (max-width: 700px) { .ac-enq-log, .ac-enq-actions, .ac-enq-form { margin-left: 0; } }
        .ac-linked-bar { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; margin-top: 10px; font-size: 12px; color: var(--slate); }
        .ac-linked-chip {
          display: inline-flex; align-items: center; gap: 6px; background: var(--card); border: 1px solid var(--line);
          border-radius: 3px; padding: 4px 9px; font-size: 12px; color: var(--ink); max-width: 100%;
        }
        .ac-linked-chip:hover { border-color: var(--ink); }
        .ac-linked-chip .addr { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; max-width: 260px; font-weight: 600; }
        .ac-search {
          display: flex; align-items: center; gap: 8px; background: var(--card);
          border: 1px solid var(--line); border-radius: 3px; padding: 8px 10px; margin-bottom: 10px;
        }
        .ac-search input { border: none; outline: none; background: transparent; width: 100%; font-size: 13px; color: var(--ink); }
        .ac-search input::placeholder { color: var(--slate-light); }
        .ac-filters { display: flex; gap: 6px; flex-wrap: wrap; }
        .ac-chip {
          border: 1px solid var(--line); background: var(--card); color: var(--slate);
          border-radius: 100px; padding: 4px 10px; font-size: 11.5px; font-weight: 500;
        }
        .ac-chip.active { background: var(--ink); color: var(--paper); border-color: var(--ink); }
        .ac-newbtn {
          width: 100%; margin-top: 10px; background: var(--brass); color: #fff; border: 1px solid var(--brass);
          border-radius: 2px; padding: 9px; font-size: 11.5px; font-weight: 600;
          text-transform: uppercase; letter-spacing: 0.06em;
          display: flex; align-items: center; justify-content: center; gap: 6px;
        }
        .ac-newbtn:hover { background: #5f4a1e; border-color: #5f4a1e; }
        .ac-importbtn {
          width: 100%; margin-top: 6px; background: none; border: 1px dashed var(--line); border-radius: 2px;
          padding: 7px; font-size: 11.5px; color: var(--slate); display: flex; align-items: center; justify-content: center; gap: 6px;
        }
        .ac-importbtn:hover { color: var(--ink); border-color: var(--ink); }
        .ac-modal.wide { width: 720px; }
        .ac-panel.wide { width: 620px; }
        .ac-staff-row { border: 1px solid var(--line); background: var(--card); border-radius: 3px; padding: 10px 12px; margin-bottom: 8px; }
        .ac-staff-row.inactive { opacity: 0.6; }
        .ac-staff-top { display: flex; justify-content: space-between; align-items: flex-start; gap: 10px; }
        .ac-staff-name { font-weight: 600; font-size: 13.5px; }
        .ac-staff-meta { font-size: 12px; color: var(--slate); margin-top: 2px; overflow-wrap: anywhere; }
        .ac-staff-actions { display: flex; flex-wrap: wrap; gap: 6px; margin-top: 8px; }
        .ac-role-guide { font-size: 12px; color: var(--slate); background: var(--card); border: 1px solid var(--line); border-radius: 3px; padding: 8px 12px; margin-bottom: 14px; line-height: 1.55; }
        .ac-audit-row { font-size: 12px; padding: 6px 0; border-bottom: 1px dashed var(--line); }
        .ac-import-errors { width: 100%; border-collapse: collapse; font-size: 12.5px; margin-top: 8px; }
        .ac-import-errors td { padding: 6px 8px; border-top: 1px solid var(--line); vertical-align: top; }
        .ac-import-errors td:first-child { font-family: var(--font-mono); white-space: nowrap; color: var(--slate); }

        .ac-list { flex: 1; overflow-y: auto; }
        .ac-item {
          padding: 13px 16px; border-bottom: 1px solid var(--line); cursor: pointer;
          border-left: 3px solid transparent;
        }
        .ac-item:hover { background: var(--card); }
        .ac-item.selected { background: var(--card); border-left-color: var(--brass); }
        .ac-item-top { display: flex; justify-content: space-between; align-items: baseline; gap: 8px; }
        .ac-item-ref { font-family: var(--font-mono); font-size: 10.5px; color: var(--slate); }
        .ac-item-addr { font-family: var(--font-display); font-weight: 600; font-size: 14px; margin: 3px 0 4px; color: var(--ink); }
        .ac-item-client { font-size: 12px; color: var(--slate); margin-bottom: 7px; }
        .ac-item-bottom { display: flex; justify-content: space-between; align-items: center; }
        .ac-empty-list { padding: 30px 16px; color: var(--slate); font-size: 13px; text-align: center; }

        /* pills / tags */
        .ac-pill {
          font-size: 10.5px; font-weight: 600; padding: 3px 8px; border-radius: 100px;
          display: inline-flex; align-items: center; gap: 4px; text-transform: uppercase; letter-spacing: 0.03em;
        }
        .ac-pill--setup { background: #e4e6e1; color: var(--slate); }
        .ac-pill--progress { background: var(--brass-bg); color: var(--brass); }
        .ac-pill--critical { background: #f3e2d2; color: #9a5a1f; }
        .ac-pill--wrapup { background: #dde6f0; color: #2f4f73; }
        .ac-pill--closed { background: var(--success-bg); color: var(--success); }
        .ac-typetag {
          font-size: 10.5px; font-weight: 600; color: var(--ink-soft); background: #e2e4dc;
          padding: 3px 7px; border-radius: 4px; display: inline-flex; align-items: center; gap: 4px;
        }

        /* ---- main / empty state ---- */
        .ac-main { flex: 1; overflow-y: auto; min-width: 0; }
        .ac-home { padding: 26px 30px 40px; }
        .ac-home-intro { display: flex; align-items: center; gap: 16px; margin-bottom: 26px; }
        .ac-home-intro .mark { color: var(--brass-light); flex-shrink: 0; }
        .ac-home-intro h2 { font-family: var(--font-display); color: var(--ink); font-size: 19px; margin: 0 0 3px; }
        .ac-home-intro p { font-size: 12.5px; color: var(--slate); margin: 0; }
        .ac-home-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 18px; margin-bottom: 20px; }
        @media (max-width: 700px) { .ac-home-grid { grid-template-columns: 1fr; } .ac-home-intro { flex-wrap: wrap; } }

        /* ---- matter detail ---- */
        .ac-detail-head {
          padding: 22px 30px 0; border-bottom: 1px solid var(--line); background: var(--card);
        }
        .ac-backlink {
          display: none; align-items: center; gap: 6px; background: none; border: none; color: var(--slate);
          font-size: 12.5px; font-weight: 600; padding: 6px 0 12px; margin: 0;
        }
        .ac-backlink:hover { color: var(--ink); }
        .ac-detail-top { display: flex; justify-content: space-between; align-items: flex-start; gap: 20px; }
        .ac-detail-ref { font-family: var(--font-mono); font-size: 11.5px; color: var(--slate); margin-bottom: 4px; }
        .ac-detail-addr { font-family: var(--font-display); font-size: 24px; font-weight: 600; margin: 0 0 6px; }
        .ac-detail-meta { display: flex; gap: 10px; align-items: center; margin-bottom: 16px; flex-wrap: wrap; }
        .ac-detail-price { font-family: var(--font-mono); font-size: 13px; color: var(--ink-soft); }
        .ac-tabs { display: flex; gap: 4px; margin-top: 6px; overflow-x: auto; }
        .ac-tab {
          background: none; border: none; padding: 9px 4px; font-size: 13px; font-weight: 600; color: var(--slate);
          border-bottom: 2px solid transparent; margin-right: 18px;
        }
        .ac-tab.active { color: var(--ink); border-bottom-color: var(--brass); }

        .ac-detail-body { padding: 24px 30px 50px; display: grid; grid-template-columns: 1fr 300px; gap: 28px; }
        .ac-col-main { min-width: 0; }
        .ac-col-side { min-width: 0; }

        /* stage tracker (signature element) */
        .ac-tracker { background: var(--card); border: 1px solid var(--line); border-radius: 3px; padding: 6px 0; }
        .ac-tracker-title {
          font-size: 11px; text-transform: uppercase; letter-spacing: 0.05em; color: var(--slate);
          padding: 10px 16px 6px; font-weight: 600;
        }
        .ac-stage-row {
          display: flex; align-items: flex-start; gap: 12px; padding: 8px 16px; position: relative; cursor: pointer;
        }
        .ac-stage-row:hover { background: var(--paper); }
        .ac-stage-line {
          position: absolute; left: 27px; top: 0; bottom: 0; width: 1px; background: var(--line); z-index: 0;
        }
        .ac-stage-row:first-child .ac-stage-line { top: 50%; }
        .ac-stage-row:last-child .ac-stage-line { bottom: 50%; }
        .ac-stamp {
          width: 22px; height: 22px; border-radius: 50%; display: flex; align-items: center; justify-content: center;
          flex-shrink: 0; z-index: 1; font-size: 11px; margin-top: 1px; border: 1.5px solid var(--line); background: var(--card);
        }
        .ac-stamp.done { background: var(--success); border-color: var(--success); color: #fff; transform: rotate(-8deg); }
        .ac-stamp.current { background: var(--brass); border-color: var(--brass); color: #fff; }
        .ac-stage-label { font-size: 13px; font-weight: 600; color: var(--slate-light); }
        .ac-stage-row.done .ac-stage-label { color: var(--ink-soft); }
        .ac-stage-row.current .ac-stage-label { color: var(--ink); }
        .ac-stage-hint { font-size: 11.5px; color: var(--slate-light); margin-top: 1px; }
        .ac-stage-row.current .ac-stage-hint { color: var(--slate); }

        /* horizontal stage timeline (top of overview) */
        .ac-timeline {
          grid-column: 1 / -1; min-width: 0; background: var(--card); border: 1px solid var(--line); border-radius: 3px;
          padding: 14px 16px 10px; box-shadow: 0 1px 2px rgba(22, 33, 47, 0.04);
        }
        .ac-timeline-head { display: flex; align-items: baseline; justify-content: space-between; gap: 12px; flex-wrap: wrap; margin-bottom: 12px; }
        .ac-timeline-now { font-size: 12.5px; color: var(--slate); }
        .ac-timeline-now strong { color: var(--ink); }
        .ac-timeline-track { display: flex; overflow-x: auto; padding-bottom: 4px; position: relative; }
        .ac-tl-step {
          flex: 1 0 74px; display: flex; flex-direction: column; align-items: center; gap: 5px; position: relative;
          background: none; border: none; padding: 2px 3px 4px; text-align: center; border-radius: 3px;
        }
        .ac-tl-step:hover { background: var(--paper); }
        .ac-tl-step::before {
          content: ""; position: absolute; top: 13px; left: 0; right: 0; height: 2px; background: var(--line); z-index: 0;
        }
        .ac-tl-step:first-child::before { left: 50%; }
        .ac-tl-step:last-child::before { right: 50%; }
        .ac-tl-step.done::before { background: var(--success); }
        .ac-tl-step.current::before { background: linear-gradient(to right, var(--success) 50%, var(--line) 50%); }
        .ac-tl-step:first-child.current::before { background: var(--line); }
        .ac-tl-label { font-size: 11px; font-weight: 600; line-height: 1.25; color: var(--slate-light); }
        .ac-tl-step.done .ac-tl-label { color: var(--ink-soft); }
        .ac-tl-step.current .ac-tl-label { color: var(--ink); }
        .ac-tl-date { font-size: 10px; font-family: var(--font-mono); color: var(--slate); }
        .ac-tl-step.requested .ac-stamp { border: 2px dashed var(--brass); }
        .ac-signoff-banner {
          grid-column: 1 / -1; min-width: 0; background: var(--brass-bg); border: 1px solid var(--brass); border-radius: 3px;
          padding: 12px 16px; display: flex; flex-wrap: wrap; gap: 10px 16px; align-items: center; justify-content: space-between;
        }
        .ac-signoff-banner .txt { font-size: 13px; color: var(--ink); }
        .ac-signoff-banner .note { font-size: 12px; color: var(--ink-soft); font-style: italic; margin-top: 2px; }

        /* cards */
        .ac-card { background: var(--card); border: 1px solid var(--line); border-radius: 3px; padding: 16px 18px; margin-bottom: 18px; box-shadow: 0 1px 2px rgba(22, 33, 47, 0.04); }
        .ac-card h3 {
          font-size: 10.5px; text-transform: uppercase; letter-spacing: 0.08em; color: var(--slate);
          margin: 0 0 12px; padding-bottom: 9px; font-weight: 700; display: flex; align-items: center; gap: 6px;
          border-bottom: 1px solid var(--line);
        }
        .ac-kv { display: flex; justify-content: space-between; padding: 6px 0; border-bottom: 1px dashed var(--line); font-size: 13px; }
        .ac-kv:last-child { border-bottom: none; }
        .ac-kv .k { color: var(--slate); }
        .ac-kv .v { color: var(--ink); font-weight: 500; text-align: right; }
        .ac-kv .v.mono { font-family: var(--font-mono); font-size: 12px; }

        .ac-notes-box { font-size: 13px; color: var(--ink-soft); white-space: pre-wrap; line-height: 1.6; }

        /* activity feed */
        .ac-activity-item { display: flex; gap: 10px; padding: 9px 0; border-bottom: 1px solid var(--line); }
        .ac-activity-item:last-child { border-bottom: none; }
        .ac-activity-dot { width: 6px; height: 6px; border-radius: 50%; background: var(--brass-light); margin-top: 6px; flex-shrink: 0; }
        .ac-activity-text { font-size: 12.5px; color: var(--ink-soft); }
        .ac-activity-date { font-size: 10.5px; color: var(--slate-light); font-family: var(--font-mono); margin-top: 1px; }

        /* documents / emails */
        .ac-section-head { display: flex; justify-content: space-between; align-items: center; margin-bottom: 14px; padding-bottom: 10px; border-bottom: 1px solid var(--line); }
        .ac-section-head h2 { font-family: var(--font-display); font-size: 17px; margin: 0; font-weight: 600; }
        .ac-addbtn {
          background: var(--ink); color: var(--paper); border: 1px solid var(--ink); border-radius: 2px; padding: 7px 12px;
          font-size: 11px; font-weight: 600; text-transform: uppercase; letter-spacing: 0.05em; display: flex; align-items: center; gap: 5px;
        }
        .ac-addbtn:hover { background: var(--ink-soft); border-color: var(--ink-soft); }
        .ac-addbtn:disabled { background: var(--slate-light); border-color: var(--slate-light); cursor: not-allowed; opacity: 0.6; }
        .ac-addbtn:disabled:hover { background: var(--slate-light); }

        .ac-table { width: 100%; border-collapse: collapse; background: var(--card); border: 1px solid var(--line); border-radius: 3px; overflow: hidden; }
        .ac-table th {
          text-align: left; font-size: 10.5px; text-transform: uppercase; letter-spacing: 0.04em; color: var(--slate);
          font-weight: 600; padding: 9px 12px; border-bottom: 1px solid var(--line); background: var(--paper);
        }
        .ac-table td { padding: 11px 12px; border-bottom: 1px solid var(--line); font-size: 12.5px; color: var(--ink-soft); vertical-align: top; }
        .ac-table tr:last-child td { border-bottom: none; }
        .ac-table td.mono { font-family: var(--font-mono); font-size: 11.5px; color: var(--slate); }
        .ac-row-issue td { background: #fdf1ea; }
        .ac-tablebtn {
          background: none; border: 1px solid var(--line); border-radius: 2px; padding: 4px 9px; font-size: 11px;
          font-weight: 600; color: var(--ink-soft);
        }
        .ac-tablebtn:hover { border-color: var(--brass); color: var(--brass); }
        .ac-pill--issue { background: #f6ddd0; color: #8a3b1f; }
        .ac-doc-row, .ac-email-row {
          background: var(--card); border: 1px solid var(--line); border-radius: 3px; padding: 12px 14px; margin-bottom: 10px;
          display: flex; gap: 12px; align-items: flex-start;
        }
        .ac-doc-icon {
          width: 34px; height: 34px; border-radius: 3px; background: var(--brass-bg); color: var(--brass);
          display: flex; align-items: center; justify-content: center; flex-shrink: 0;
        }
        .ac-doc-name { font-weight: 600; font-size: 13.5px; }
        .ac-doc-meta { font-size: 11.5px; color: var(--slate); margin-top: 2px; }
        .ac-doc-file { font-size: 12px; color: var(--ink-soft); margin-top: 4px; display: flex; align-items: center; gap: 4px; overflow-wrap: anywhere; }
        .ac-doc-actions { display: flex; gap: 6px; align-items: flex-start; flex-shrink: 0; }
        .ac-doc-actions .ac-tablebtn { display: inline-flex; align-items: center; gap: 4px; }
        .ac-doc-notes { font-size: 12.5px; color: var(--ink-soft); margin-top: 5px; }
        .ac-doc-row[draggable="true"] { cursor: grab; }
        .ac-muted { color: var(--slate); font-size: 13px; }
        .ac-confidential {
          display: flex; gap: 10px; align-items: flex-start; background: #7c3232; color: #fff; border-radius: 3px;
          padding: 10px 14px; margin: 4px 0 12px; font-size: 13px; line-height: 1.45;
        }
        .ac-confidential svg { flex-shrink: 0; margin-top: 2px; }
        .ac-calc { border-top: 1px dashed var(--line); padding-top: 12px; }
        .ac-calc-steps { margin: 8px 0; padding-left: 18px; font-size: 12px; color: var(--ink-soft); }
        .ac-calc-steps li { margin-bottom: 3px; }
        .ac-muted.small, .ac-linkbtn.small { font-size: 11.5px; }
        .ac-linkbtn.small { color: var(--brass); }
        .ac-check { display: flex; gap: 8px; align-items: center; font-size: 12.5px; color: var(--ink-soft); margin: 4px 0 12px; text-transform: none; font-weight: 500; }
        .ac-check input { width: auto; }
        .ac-row3 { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 12px; }
        .ac-inline-form { margin-bottom: 14px; }
        .ac-table-wrap { overflow-x: auto; margin-bottom: 22px; }
        .ac-estate-table td.num, .ac-estate-table th.num { text-align: right; white-space: nowrap; font-variant-numeric: tabular-nums; }
        .ac-estate-table td.actions { white-space: nowrap; text-align: right; }
        .ac-estate-table td.actions > * { vertical-align: middle; margin-left: 4px; }
        .ac-estate-table td.actions .ac-tablebtn { display: inline-flex; align-items: center; gap: 4px; }
        .ac-estate-warn { background: #fdf1ea; border: 1px solid #f0cdb9; color: #8a3b1f; font-size: 12.5px; padding: 8px 12px; border-radius: 3px; }
        .ac-custody-row { padding: 9px 0; border-bottom: 1px dashed var(--line); }
        .ac-custody-row:last-of-type { border-bottom: none; }
        .ac-pc-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 0 12px; }
        .ac-pc-grid .wide { grid-column: 1 / -1; }
        @media (max-width: 700px) { .ac-row3, .ac-pc-grid { grid-template-columns: 1fr; } }
        .ac-propview-tabs { display: flex; gap: 4px; margin-bottom: 8px; }
        .ac-propview-tabs button {
          background: none; border: 1px solid var(--line); border-radius: 2px; padding: 3px 10px; font-size: 11.5px;
          font-weight: 600; color: var(--slate); cursor: pointer;
        }
        .ac-propview-tabs button.on { background: var(--brass-bg); border-color: var(--brass-light); color: var(--ink); }
        .ac-propview-frame { aspect-ratio: 16 / 9; max-height: 320px; width: 100%; border-radius: 3px; overflow: hidden; background: var(--paper); border: 1px solid var(--line); }
        .ac-propview-frame iframe, .ac-propview-frame img { width: 100%; height: 100%; border: 0; display: block; object-fit: cover; }
        .ac-propview-empty { height: 100%; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 10px; padding: 12px; text-align: center; }
        .ac-propview-empty p { font-size: 12px; color: var(--slate); margin: 0; }
        .ac-propview-empty .ac-addbtn { text-decoration: none; }
        .ac-propview-foot { display: flex; justify-content: space-between; gap: 8px; flex-wrap: wrap; margin-top: 6px; font-size: 11px; color: var(--slate-light); }
        .ac-propview-foot a { color: var(--brass); text-decoration: none; display: inline-flex; align-items: center; gap: 3px; font-weight: 600; }
        .ac-doc-move { font-size: 11px; padding: 3px 4px; border: 1px solid var(--line); border-radius: 2px; background: var(--card); color: var(--ink-soft); max-width: 150px; }
        .ac-docs { display: grid; grid-template-columns: 230px minmax(0, 1fr); gap: 22px; align-items: start; }
        .ac-folders { position: sticky; top: 0; display: flex; flex-direction: column; gap: 2px; }
        .ac-folders-label { font-size: 10.5px; text-transform: uppercase; letter-spacing: 0.04em; color: var(--slate); font-weight: 600; margin: 12px 8px 4px; }
        .ac-folder {
          display: flex; align-items: center; gap: 8px; width: 100%; text-align: left; background: none; border: 1px solid transparent;
          border-radius: 3px; padding: 6px 8px; font-size: 12.5px; color: var(--ink-soft); cursor: pointer;
        }
        .ac-folder .name { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
        .ac-folder .n { font-size: 11px; color: var(--slate-light); font-variant-numeric: tabular-nums; }
        .ac-folder:hover { background: var(--paper); }
        .ac-folder.on { background: var(--brass-bg); color: var(--ink); font-weight: 600; }
        .ac-folder.on .n { color: var(--brass); }
        .ac-folder.drop { border-color: var(--brass); border-style: dashed; background: var(--brass-bg); }
        .ac-folder.add { color: var(--slate); font-size: 12px; }
        .ac-folder.add:hover { color: var(--brass); }
        .ac-folder-form input { width: 100%; font-size: 12.5px; padding: 5px 8px; }
        .ac-folders-hint { font-size: 11px; color: var(--slate-light); margin: 8px 8px 0; }
        @media (max-width: 800px) {
          .ac-docs { grid-template-columns: 1fr; }
          .ac-folders { position: static; flex-direction: row; flex-wrap: wrap; }
          .ac-folders .ac-folder { width: auto; }
          .ac-folders-label, .ac-folders-hint { display: none; }
          .ac-docs .ac-doc-row { flex-wrap: wrap; }
          .ac-docs .ac-doc-actions { width: 100%; flex-wrap: wrap; padding-left: 46px; }
        }
        .ac-email-dir {
          font-size: 10px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.04em;
          padding: 2px 6px; border-radius: 4px; flex-shrink: 0; margin-top: 2px;
        }
        .ac-email-dir.in { background: #dde6f0; color: #2f4f73; }
        .ac-email-dir.out { background: var(--brass-bg); color: var(--brass); }
        .ac-email-subject { font-weight: 600; font-size: 13.5px; }
        .ac-email-meta { font-size: 11.5px; color: var(--slate); margin: 2px 0 6px; }
        .ac-email-body { font-size: 12.5px; color: var(--ink-soft); line-height: 1.5; }

        /* forms / modals */
        .ac-overlay {
          position: fixed; inset: 0; background: rgba(30, 42, 58, 0.4); display: flex; justify-content: flex-end;
          z-index: 50;
        }
        .ac-overlay.center { justify-content: center; align-items: center; }
        .ac-panel {
          width: 460px; max-width: 92vw; background: var(--paper); height: 100%; overflow-y: auto;
          padding: 24px 26px 40px; border-left: 1px solid var(--line);
        }
        .ac-modal {
          width: 480px; max-width: 92vw; background: var(--paper); border-radius: 4px; overflow-y: auto;
          max-height: 88vh; padding: 24px 26px 28px; border: 1px solid var(--line);
        }
        .ac-panel-head, .ac-modal-head { display: flex; justify-content: space-between; align-items: center; margin-bottom: 18px; }
        .ac-panel-head h2, .ac-modal-head h2 { font-family: var(--font-display); font-size: 19px; margin: 0; }
        .ac-iconbtn { background: none; border: none; color: var(--slate); padding: 4px; border-radius: 2px; }
        .ac-iconbtn:hover { background: var(--card); color: var(--ink); }
        .ac-badge {
          position: absolute; top: -4px; right: -4px; background: #9a5a1f; color: #fff; font-size: 10px; font-weight: 700;
          min-width: 16px; height: 16px; border-radius: 4px; display: flex; align-items: center; justify-content: center; padding: 0 3px;
        }
        .ac-field { margin-bottom: 14px; }
        .ac-field label { display: block; font-size: 11.5px; font-weight: 600; color: var(--slate); margin-bottom: 5px; text-transform: uppercase; letter-spacing: 0.03em; }
        .ac-field input, .ac-field select, .ac-field textarea {
          width: 100%; border: 1px solid var(--line); border-radius: 3px; padding: 9px 10px; font-size: 13.5px;
          background: var(--card); color: var(--ink); outline: none;
        }
        .ac-field input:focus, .ac-field select:focus, .ac-field textarea:focus { border-color: var(--brass); }
        .ac-field textarea { resize: vertical; min-height: 70px; font-family: inherit; }
        .ac-row2 { display: grid; grid-template-columns: 1fr 1fr; gap: 12px; }
        .ac-submit {
          width: 100%; background: var(--brass); color: #fff; border: 1px solid var(--brass); border-radius: 2px; padding: 11px;
          font-size: 12px; font-weight: 600; text-transform: uppercase; letter-spacing: 0.06em;
          margin-top: 6px; display: flex; align-items: center; justify-content: center; gap: 6px;
        }
        .ac-submit:hover { background: #5f4a1e; border-color: #5f4a1e; }
        .ac-submit:disabled { background: var(--slate-light); border-color: var(--slate-light); cursor: not-allowed; opacity: 0.7; }
        .ac-submit:disabled:hover { background: var(--slate-light); }
        .ac-fieldset-title { font-size: 11px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.06em; color: var(--slate); margin: 18px 0 8px; padding-top: 10px; border-top: 1px solid var(--line); }

        .ac-savebadge { font-size: 10.5px; color: var(--slate-light); display: flex; align-items: center; gap: 5px; }
        .ac-account { display: flex; align-items: center; gap: 6px; padding-left: 14px; border-left: 1px solid var(--line); }
        .ac-account-name { font-size: 12.5px; font-weight: 600; color: var(--ink-soft); margin-right: 4px; }
        .ac-account-btn {
          display: inline-flex; align-items: center; gap: 5px; font-size: 12px; color: var(--slate);
          background: none; border: 1px solid var(--line); border-radius: 3px; padding: 5px 9px;
        }
        .ac-account-btn:hover { color: var(--ink); border-color: var(--ink); }
        .ac-resetlink { font-size: 11px; color: var(--slate-light); background: none; border: none; display: flex; align-items: center; gap: 4px; margin-top: 8px; }
        .ac-resetlink:hover { color: var(--danger); }

        @media (max-width: 860px) {
          .ac-detail-body, .ac-detail-body.ac-money { grid-template-columns: 1fr; }
          .ac-sidebar { width: 100%; position: absolute; inset: 0; z-index: 5; }
          .ac-sidebar--hidden-mobile { display: none; }
          .ac-body { position: relative; }
          .ac-topstats { display: none; }
          .ac-account-name, .ac-account-btn span { display: none; }
          .ac-topbar { padding: 12px 14px 10px; gap: 8px; }
          .ac-brand h1 { font-size: 16px; }
          .ac-brand span.tag { display: none; }
          .ac-account { padding-left: 8px; gap: 4px; }
          .ac-backlink { display: inline-flex !important; }
        }
      `}</style>

      <div className="ac-topbar">
        <div className="ac-brand">
          <div className="ac-brand-mark"><Scale size={16} /></div>
          <h1>{APP_NAME}{APP_TAGLINE && <span className="tag">{APP_TAGLINE}</span>}</h1>
        </div>
        <div style={{ display: "flex", alignItems: "center", gap: 18 }}>
          <button className="ac-iconbtn ac-topbtn" onClick={() => setShowTasksPanel(true)} title="Tasks & reminders">
            <Bell size={17} /><span className="lbl">Tasks</span>
            {(() => {
              const today = new Date();
              const overdueTaskCount = myTasks.filter((t) => isOverdue(t.dueDate)).length;
              const staleCount = matters.filter((m) => !isClosed(m) && daysSince(lastActivityDate(m)) >= settings.staleDays).length;
              const total = overdueTaskCount + staleCount;
              return total > 0 ? <span className="ac-badge">{total}</span> : null;
            })()}
          </button>
          <TimerChip userId={authUser.id} onStop={setStoppingTimer} />
          <button className="ac-iconbtn ac-topbtn" onClick={() => setShowTimesheet(true)} title="My time recorded">
            <Clock size={17} /><span className="lbl">Time</span>
          </button>
          <button className="ac-iconbtn ac-topbtn" onClick={() => setShowDiary(true)} title="Hearings and deadlines diary">
            <Calendar size={17} /><span className="lbl">Diary</span>
          </button>
          <button className="ac-iconbtn ac-topbtn" onClick={() => setClientsPanel({ clientId: null })} title="Client register and conflict checks">
            <Users size={17} /><span className="lbl">Clients</span>
          </button>
          {myDepartments.includes("private_client") && (
            <button className="ac-iconbtn ac-topbtn" onClick={() => setShowSafeCustody(true)} title="Safe custody register (wills, LPAs, deeds)">
              <Archive size={17} /><span className="lbl">Safe custody</span>
            </button>
          )}
          <button className="ac-iconbtn ac-topbtn" onClick={() => setShowUndertakings(true)} title="Undertakings register">
            <Gavel size={17} /><span className="lbl">Undertakings</span>
          </button>
          {authUser.role === "admin" && (
            <button className="ac-iconbtn ac-topbtn" onClick={() => setShowStaff(true)} title="Staff">
              <Users size={17} /><span className="lbl">Staff</span>
            </button>
          )}
          <button className="ac-iconbtn ac-topbtn" onClick={() => setShowSettings(true)} title="Settings & integrations">
            <SettingsIcon size={17} /><span className="lbl">Settings</span>
          </button>
          <div className="ac-account">
            <span className="ac-account-name">{authUser.name}</span>
            <button className="ac-account-btn" onClick={() => setShowChangePassword(true)} title="Change your password">
              <Lock size={13} /> <span>Change password</span>
            </button>
            <button className="ac-account-btn" onClick={logOut} title="Log out">
              <LogOut size={13} /> <span>Log out</span>
            </button>
          </div>
        </div>
      </div>

      <div className="ac-body">
        {/* ---------------- Sidebar ---------------- */}
        {selected && !listOpen && (
          <button className="ac-rail ac-sidebar--hidden-mobile" onClick={() => setListOpen(true)} title="Show matter list">
            <ChevronRight size={16} />
            <span>Matters</span>
          </button>
        )}
        <div className={`ac-sidebar ${selected ? "ac-sidebar--hidden-mobile" : ""}`} style={selected && !listOpen ? { display: "none" } : undefined}>
          <div className="ac-sidebar-head">
            {selected && (
              <button className="ac-hidelist" onClick={() => setListOpen(false)} title="Hide the list so the matter fills the screen">
                <ChevronLeft size={13} /> Hide list
              </button>
            )}
            <div className="ac-search">
              <Search size={14} color="var(--slate-light)" />
              <input placeholder="Search address, client, reference…" value={search} onChange={(e) => setSearch(e.target.value)} />
            </div>
            {myDepartments.length > 1 && (
              <select className="ac-deptselect" value={deptFilter} onChange={(e) => { setDeptFilter(e.target.value); setTypeFilter("All"); }} aria-label="Department">
                <option value="All">All my departments</option>
                {myDepartments.map((d) => <option key={d} value={d}>{areaName(d)}</option>)}
              </select>
            )}
            <div className="ac-filters">
              {listDepartment && ["All", ...areaOf(listDepartment).types].map((t) => (
                <button key={t} className={`ac-chip ${typeFilter === t ? "active" : ""}`} onClick={() => setTypeFilter(t)}>{t}</button>
              ))}
              <button className={`ac-chip ${showClosed ? "active" : ""}`} onClick={() => setShowClosed((s) => !s)}>
                Show closed files
              </button>
              {settings.currentUser && ["supervisor", "admin"].includes(authUser.role) && (
                <button className={`ac-chip ${myMattersOnly ? "active" : ""}`} onClick={() => setMyMattersOnly((s) => !s)}>
                  My matters
                </button>
              )}
            </div>
            {!settings.currentUser && (
              <button onClick={() => setShowSettings(true)} style={{ background: "none", border: "none", padding: 0, cursor: "pointer", fontSize: 11, color: "var(--slate-light)", marginTop: 8 }}>
                Set your name in Settings to filter to "My matters"
              </button>
            )}
            <button className="ac-newbtn" onClick={() => setShowNewMatter(true)}><Plus size={15} /> Open new matter</button>
            {authUser.role === "admin" && conveyancingUser && (
              <button className="ac-importbtn" onClick={() => setShowImport(true)}><Upload size={13} /> Import conveyancing matters from a spreadsheet</button>
            )}
          </div>
          <div className="ac-list">
            {loading && <div className="ac-empty-list">Loading matters…</div>}
            {!loading && listError && <div className="ac-empty-list" style={{ color: "var(--danger)" }}>{listError}</div>}
            {!loading && !listError && filtered.length === 0 && <div className="ac-empty-list">No matters match this search.</div>}
            {visibleMatters.map((m) => (
              <div key={m.id} className={`ac-item ${selectedId === m.id ? "selected" : ""}`} onClick={() => { setSelectedId(m.id); setActiveTab("overview"); }}>
                <div className="ac-item-top">
                  <span className="ac-item-ref">{m.reference}</span>
                  <div style={{ display: "flex", gap: 6, alignItems: "center" }}>
                    {(() => {
                      const reasons = needsAttention(m, settings.staleDays);
                      return reasons.length > 0 && <span title={reasons.join(" · ")} style={{ color: "#9a5a1f" }}><AlertTriangle size={13} /></span>;
                    })()}
                    {myDepartments.length > 1 && <DeptTag department={m.department} />}
                    <TypeTag type={m.type} department={m.department} />
                  </div>
                </div>
                <div className="ac-item-addr">{m.address}</div>
                <div className="ac-item-client">{m.client}</div>
                <div className="ac-item-bottom">
                  <StagePill idx={m.currentStageIndex} matter={m} />
                  {isConveyancing(m) && <span style={{ fontSize: 11, color: "var(--slate-light)", fontFamily: "var(--font-mono)" }}>{formatMoney(m.price)}</span>}
                </div>
              </div>
            ))}
            {!loading && filtered.length > 0 && (
              <div style={{ padding: "12px 16px", textAlign: "center" }}>
                <div style={{ fontSize: 11, color: "var(--slate-light)", marginBottom: matterTotal > visibleCount ? 8 : 0 }}>
                  Showing {visibleMatters.length} of {matterTotal}
                </div>
                {matterTotal > visibleCount && (
                  <button className="ac-chip" onClick={() => setVisibleCount((c) => c + 20)}>Load 20 more</button>
                )}
              </div>
            )}
          </div>
        </div>

        {/* ---------------- Main ---------------- */}
        <div className="ac-main">
          {selectedId && !selected && (
            <div style={{ padding: 60, textAlign: "center", color: "var(--slate)", fontSize: 13 }}>
              {detailError ? (
                <>
                  <p style={{ color: "var(--danger)" }}>{detailError === "Matter not found." ? "This matter isn't available to you — it may have been closed off to your department or deleted." : detailError}</p>
                  <button type="button" className="ac-tablebtn" onClick={() => setSelectedId(null)}>Back to matters</button>
                  {" "}<button type="button" className="ac-tablebtn" onClick={() => refreshSelected(selectedId)}>Try again</button>
                </>
              ) : "Loading matter…"}
            </div>
          )}

          {!selectedId && !selected && (
            <div className="ac-home">
              <div className="ac-home-intro">
                <div className="mark"><Scale size={30} /></div>
                <div>
                  <h2>{greeting()}, {authUser.name.split(" ")[0]}</h2>
                  <p>Here's what needs doing. Pick a file from the list on the left, or open a new matter.</p>
                </div>
                <button className="ac-newbtn" style={{ width: "auto", padding: "9px 16px", marginLeft: "auto" }} onClick={() => setShowNewMatter(true)}>
                  <Plus size={15} /> Open new matter
                </button>
              </div>

              {pendingSignoffs.length > 0 && (
                <div className="ac-card" style={{ borderColor: "var(--brass)", background: "var(--brass-bg)" }}>
                  <h3><ShieldCheck size={12} /> Awaiting your sign-off ({pendingSignoffs.length})</h3>
                  {pendingSignoffs.map((r) => (
                    <div key={r.id} style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 12, padding: "8px 0", borderBottom: "1px dashed var(--line)" }}>
                      <div style={{ minWidth: 0 }}>
                        <div style={{ fontSize: 13, fontWeight: 600 }}>{r.reference} — {r.address}</div>
                        <div style={{ fontSize: 12, color: "var(--slate)" }}>
                          {r.requested_by_name} asks to move from {r.from_stage_name} to <strong>{r.to_stage_name}</strong>
                          {r.note && <> · “{r.note}”</>}
                        </div>
                      </div>
                      <button className="ac-tablebtn" onClick={() => { setSelectedId(r.matter_id); setActiveTab("overview"); }}>Open</button>
                    </div>
                  ))}
                </div>
              )}

              <DiaryCard refreshKey={homeRefresh} showDepartment={myDepartments.length > 1} onOpenMatter={(id) => { setSelectedId(id); setActiveTab("diary"); }} />
              {conveyancingUser && <ThisWeekCard refreshKey={homeRefresh} onOpenMatter={(id) => { setSelectedId(id); setActiveTab("overview"); }} />}

              {(() => {
                const openTasks = myTasks;
                const stale = staleFiles(matters, settings.staleDays);
                const today = new Date();
                return (
                  <div className="ac-home-grid">
                    <div className="ac-card">
                      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 12 }}>
                        <h3 style={{ margin: 0 }}><ListChecks size={12} /> My tasks ({openTasks.length})</h3>
                        {openTasks.length > 0 && <button className="ac-tablebtn" onClick={() => setShowTasksPanel(true)}>View all</button>}
                      </div>
                      {openTasks.length === 0 && <p style={{ color: "var(--slate)", fontSize: 13 }}>No open tasks assigned to you.</p>}
                      {openTasks.slice(0, 6).map((t) => {
                        const overdue = isOverdue(t.dueDate);
                        return (
                          <div key={t.id} style={{ padding: "9px 0", borderBottom: "1px dashed var(--line)" }}>
                            <div style={{ fontSize: 13, fontWeight: 500, color: "var(--ink-soft)" }}>{t.description}</div>
                            <div style={{ display: "flex", justifyContent: "space-between", marginTop: 3 }}>
                              <button onClick={() => { setSelectedId(t.matterId); setActiveTab("tasks"); }} style={{ background: "none", border: "none", padding: 0, cursor: "pointer", fontSize: 11.5, color: "var(--brass)", fontWeight: 600 }}>
                                {t.matterRef} — {t.matterAddr}
                              </button>
                              <span style={{ fontSize: 11.5, color: overdue ? "#8a3b1f" : "var(--slate)", fontWeight: overdue ? 700 : 400 }}>
                                {t.dueDate ? `${overdue ? "Overdue — was due " : "Due "}${formatDate(t.dueDate)}` : "No due date"}
                              </span>
                            </div>
                          </div>
                        );
                      })}
                      {openTasks.length > 6 && <div style={{ fontSize: 11.5, color: "var(--slate-light)", marginTop: 8 }}>+{openTasks.length - 6} more</div>}
                    </div>

                    <div className="ac-card">
                      <h3 style={{ marginBottom: 12 }}><AlertTriangle size={12} /> Files needing review ({stale.length})</h3>
                      {stale.length === 0 && <p style={{ color: "var(--slate)", fontSize: 13 }}>Every open file has been touched recently.</p>}
                      {stale.slice(0, 6).map(({ matter, idle }) => (
                        <div key={matter.id} style={{ padding: "9px 0", borderBottom: "1px dashed var(--line)" }}>
                          <button onClick={() => { setSelectedId(matter.id); setActiveTab("overview"); }} style={{ background: "none", border: "none", padding: 0, cursor: "pointer", fontSize: 13, fontWeight: 600, color: "var(--ink)", textAlign: "left" }}>
                            {matter.reference} — {matter.address}
                          </button>
                          <div style={{ fontSize: 11.5, color: "#8a3b1f", fontWeight: 600, marginTop: 2 }}>No activity for {idle} days</div>
                        </div>
                      ))}
                    </div>

                    {workload.length > 1 && (
                      <div className="ac-card" style={{ gridColumn: "1 / -1" }}>
                        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 12 }}>
                          <h3 style={{ margin: 0 }}><Users size={12} /> Team workload</h3>
                          {settings.currentUser && <button className="ac-tablebtn" onClick={() => setMyMattersOnly(true)}>My matters</button>}
                        </div>
                        {workload.map((w) => (
                          <div key={w.name} style={{ padding: "7px 0" }}>
                            <div style={{ display: "flex", justifyContent: "space-between", fontSize: 12.5, marginBottom: 4 }}>
                              <span style={{ fontWeight: w.name === settings.currentUser ? 700 : 500, color: "var(--ink-soft)" }}>{w.name}{w.name === settings.currentUser ? " (you)" : ""}</span>
                              <span style={{ fontFamily: "var(--font-mono)", color: "var(--slate)" }}>{w.count} open</span>
                            </div>
                            <div style={{ height: 6, background: "var(--paper)", borderRadius: 3, overflow: "hidden" }}>
                              <div style={{ height: "100%", width: `${(w.count / maxWorkload) * 100}%`, background: w.name === settings.currentUser ? "var(--brass)" : "var(--line)", borderRadius: 3 }} />
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                );
              })()}

            </div>
          )}

          {selected && (
            <MatterDetail
              key={selected.id}
              matter={selected}
              allMatters={matters}
              settings={settings}
              onImportOutlook={() => importFromOutlook(selected.id)}
              onOpenSettings={() => setShowSettings(true)}
              onBack={() => setSelectedId(null)}
              onSetStage={(idx) => setStage(selected.id, idx)}
              onDecideStageRequest={(requestId, approve, note) => decideStageRequest(selected.id, requestId, approve, note)}
              onWithdrawStageRequest={(requestId) => withdrawStageRequest(selected.id, requestId)}
              currentUserId={authUser.id}
              onLoadStandardTasks={() => setShowStandardTasks(true)}
              users={users}
              onUpdateTask={(taskId, patch) => updateTask(selected.id, taskId, patch)}
              activeTab={activeTab}
              setActiveTab={setActiveTab}
              onAddDoc={(folderId) => setShowAddDoc({ folderId: folderId || null })}
              onAttachFile={(documentId, file) => attachDocumentFile(selected.id, documentId, file)}
              onOpenFile={(doc, download) => openDocumentFile(selected.id, doc, download)}
              onReportOnTitle={() => downloadReportOnTitle(selected)}
              onGenerateDocument={(template) => downloadGeneratedDocument(selected, template)}
              onAddBankDetails={(details) => addBankDetails(selected.id, details)}
              onVerifyBankDetails={(bankId, method, note) => verifyBankDetails(selected.id, bankId, method, note)}
              onAddEmail={() => setShowAddEmail(true)}
              onAddNote={() => setShowAddNote(true)}
              onEdit={(section) => setShowEditMatter(typeof section === "string" ? section : true)}
              onAddEnquiry={() => setShowAddEnquiry(true)}
              onLoadStandardEnquiries={() => setShowStandardEnquiries(true)}
              onSetEnquiryStatus={(enquiryId, status) => setEnquiryStatus(selected.id, enquiryId, status)}
              onLogEnquiryReply={(enquiryId, payload) => logEnquiryReply(selected.id, enquiryId, payload)}
              onAddEnquiryComment={(enquiryId, comment) => addEnquiryComment(selected.id, enquiryId, comment)}
              onMatchEmail={(emailId) => matchEmailManually(selected.id, emailId)}
              onEmailEnquiries={() => setShowEmailEnquiries(true)}
              onAddSearch={() => setShowAddSearch(true)}
              onLoadStandardSearches={() => setShowStandardSearches(true)}
              onUpdateSearch={(s) => setUpdatingSearch(s)}
              onAddUndertaking={() => setShowAddUndertaking(true)}
              onDischargeUndertaking={(u) => setDischargingUndertaking(u)}
              onAddTask={() => setShowAddTask(true)}
              onCompleteTask={(taskId) => completeTask(selected.id, taskId)}
              onReopenTask={(taskId) => reopenTask(selected.id, taskId)}
              onToggleChecklistItem={(item) => toggleChecklistItem(selected.id, item)}
              onConfirmReview={() => setShowConfirmReview(true)}
              onResetReview={() => resetPreCompletionReview(selected.id)}
              staleDays={settings.staleDays}
              onOpenLinked={(id) => { setSelectedId(id); setActiveTab("overview"); }}
              onSaveField={(patch) => saveMatterFields(selected.id, patch)}
              onEditItem={(kind, item) => setEditingItem({ kind, item })}
              onDeleteItem={(kind, item, label) => deleteItem(selected.id, kind, item, label)}
              onMatterChanged={afterMutation}
              onOpenClient={(clientId) => setClientsPanel({ clientId })}
              saveState={saveState}
            />
          )}
        </div>
      </div>

      {showNewMatter && <NewMatterForm onClose={() => setShowNewMatter(false)} onCreate={addMatter} users={users} departments={myDepartments} />}
      {showEditMatter && selected && <EditMatterForm matter={selected} allMatters={matters} users={users} section={showEditMatter === true ? null : showEditMatter} onClose={() => setShowEditMatter(false)} onSave={(patch) => editMatterDetails(selected.id, patch)} />}
      {showAddDoc && selected && <AddDocForm folders={selected.folders} folderId={showAddDoc.folderId} onClose={() => setShowAddDoc(false)} onAdd={(d, file) => addDocument(selected.id, d, file)} />}
      {showAddEmail && selected && <AddEmailForm onClose={() => setShowAddEmail(false)} onAdd={(e) => addEmail(selected.id, e)} />}
      {showAddNote && selected && <AddNoteForm onClose={() => setShowAddNote(false)} onAdd={(text) => addNote(selected.id, text)} />}
      {showAddEnquiry && selected && <AddEnquiryForm onClose={() => setShowAddEnquiry(false)} onAdd={(q) => addEnquiry(selected.id, q)} />}
      {showStandardEnquiries && selected && <StandardEnquiriesModal onClose={() => setShowStandardEnquiries(false)} onAdd={(qs) => addStandardEnquiries(selected.id, qs)} />}
      {showEmailEnquiries && selected && <EmailEnquiriesModal matter={selected} onClose={() => setShowEmailEnquiries(false)} onSend={(payload) => emailEnquiries(selected.id, payload)} />}
      {showAddSearch && selected && <AddSearchForm onClose={() => setShowAddSearch(false)} onAdd={(s) => addSearch(selected.id, s)} />}
      {showStandardSearches && selected && <StandardSearchesModal onClose={() => setShowStandardSearches(false)} onAdd={(types) => addStandardSearches(selected.id, types)} />}
      {updatingSearch && selected && <UpdateSearchForm search={updatingSearch} onClose={() => setUpdatingSearch(null)} onSave={(patch) => updateSearch(selected.id, updatingSearch.id, patch)} />}
      {showAddUndertaking && selected && <AddUndertakingForm onClose={() => setShowAddUndertaking(false)} onAdd={(u) => addUndertaking(selected.id, u)} />}
      {dischargingUndertaking && selected && <DischargeUndertakingForm undertaking={dischargingUndertaking} onClose={() => setDischargingUndertaking(null)} onSave={(date) => dischargeUndertaking(selected.id, dischargingUndertaking.id, date)} />}
      {showAddTask && selected && <AddTaskForm matter={selected} users={users} currentUserId={authUser.id} onClose={() => setShowAddTask(false)} onAdd={(t) => addTask(selected.id, t)} />}
      {showConfirmReview && selected && (
        <ConfirmReviewForm
          matter={selected}
          defaultName={settings.currentUser}
          onClose={() => setShowConfirmReview(false)}
          onConfirm={(name) => { confirmPreCompletionReview(selected.id, name); setShowConfirmReview(false); }}
        />
      )}
      {showTasksPanel && (
        <GlobalTasksPanel
          matters={matters}
          settings={settings}
          onClose={() => setShowTasksPanel(false)}
          onOpenMatter={(id) => { setSelectedId(id); setActiveTab("tasks"); setShowTasksPanel(false); }}
          onCompleteTask={(matterId, taskId) => completeTask(matterId, taskId)}
        />
      )}
      {showSettings && (
        <SettingsPanel
          isAdmin={authUser.role === "admin"}
          settings={settings}
          matters={matters}
          onClose={() => setShowSettings(false)}
          onSave={saveSettings}
          onSaveDepartments={saveDepartments}
          onConnectOutlook={() => setShowOutlookConsent(true)}
          onDisconnectOutlook={() => saveSettings({ outlookConnected: false })}
        />
      )}
      {showChangePassword && <ChangePasswordForm onClose={() => setShowChangePassword(false)} />}
      {editingItem && selected && (
        <EditItemForm
          kind={editingItem.kind}
          item={editingItem.item}
          onClose={() => setEditingItem(null)}
          onSave={(patch) => saveEditedItem(selected.id, editingItem.kind, editingItem.item.id, patch)}
        />
      )}
      {stageRequestDraft && (
        <StageRequestForm
          stageIndex={stageRequestDraft.stageIndex}
          stageName={stagesOf(stageRequestDraft.matterId === selectedId ? selectedDetail : matters.find((m) => m.id === stageRequestDraft.matterId))[stageRequestDraft.stageIndex]?.name}
          onClose={() => setStageRequestDraft(null)}
          onSubmit={(note) => requestStage(stageRequestDraft.matterId, stageRequestDraft.stageIndex, note)}
        />
      )}
      {showStandardTasks && selected && (
        <StandardTasksForm
          matter={selected}
          users={users}
          onClose={() => setShowStandardTasks(false)}
          onAdd={async (tasks) => { await api.addTasks(selected.id, tasks); await afterMutation(); setShowStandardTasks(false); }}
        />
      )}
      {showTimesheet && (
        <TimesheetPanel onClose={() => setShowTimesheet(false)} hourlyRate={authUser.hourlyRate}
          onOpenMatter={(id) => { setSelectedId(id); setActiveTab("time"); }} />
      )}
      {stoppingTimer && (
        <RecordTimerModal timer={stoppingTimer} onClose={() => setStoppingTimer(null)}
          onSaved={(matterId) => { if (matterId === selectedId) afterMutation(); }} />
      )}
      {showDiary && (
        <DiaryPanel
          onClose={() => setShowDiary(false)}
          onOpenMatter={(id) => { setSelectedId(id); setActiveTab("diary"); }}
          showDepartment={myDepartments.length > 1}
        />
      )}
      {clientsPanel && (
        <ClientsPanel
          initialClientId={clientsPanel.clientId}
          onChanged={() => selectedId && refreshSelected(selectedId)}
          onClose={() => setClientsPanel(null)}
          onOpenMatter={(id) => { setSelectedId(id); setActiveTab("overview"); }}
        />
      )}
      {showSafeCustody && <SafeCustodyPanel onClose={() => setShowSafeCustody(false)} onOpenMatter={(id) => { setSelectedId(id); setActiveTab("overview"); }} />}
      {showUndertakings && (
        <UndertakingsPanel
          onClose={() => setShowUndertakings(false)}
          onOpenMatter={(id) => { setSelectedId(id); setActiveTab("undertakings"); setShowUndertakings(false); }}
        />
      )}
      {showStaff && (
        <StaffPanel
          users={users}
          firmDepartments={firmDepartments}
          currentUserId={authUser.id}
          onClose={() => setShowStaff(false)}
          onChanged={() => api.getUsers().then(setUsers).catch(() => {})}
        />
      )}
      {showImport && <ImportMattersForm onClose={() => setShowImport(false)} onImported={refreshList} />}
      {showOutlookConsent && (
        <OutlookConsentModal
          onCancel={() => setShowOutlookConsent(false)}
          onApprove={() => { saveSettings({ outlookConnected: true }); setShowOutlookConsent(false); }}
        />
      )}
    </div>
    </DictationContext.Provider>
  );
}

/* ---------------------------------------------------------------------- */
/* Matter detail                                                          */
/* ---------------------------------------------------------------------- */

/** Stamp duty calculator on the Overview, saving straight to the matter. */
function SdltCard({ matter, onSave }) {
  const saved = { sdltBuyerType: matter.money.sdltBuyerType || "", sdltNonResident: !!matter.money.sdltNonResident, sdlt: matter.money.sdlt === "" ? "" : String(matter.money.sdlt) };
  const [v, setV] = useState(saved);
  const [busy, setBusy] = useState(false);
  const dirty = JSON.stringify(v) !== JSON.stringify(saved);

  async function save() {
    setBusy(true);
    try {
      if (await onSave({ sdltBuyerType: v.sdltBuyerType || null, sdltNonResident: v.sdltNonResident, sdlt: v.sdlt === "" ? "" : Number(v.sdlt) })) {
        notify("Stamp duty saved.", "success");
      }
    } finally { setBusy(false); }
  }

  return (
    <div className="ac-card ac-sdlt-card" style={{ marginBottom: 18 }}>
      <h3 style={{ marginBottom: 10 }}><PoundSterling size={12} /> Stamp duty (SDLT)</h3>
      {!(Number(matter.price) > 0) && <div style={{ fontSize: 12, color: "var(--slate)", marginBottom: 8 }}>Add the price in Edit details to calculate.</div>}
      <SdltCalculator price={matter.price} buyerType={v.sdltBuyerType} nonResident={v.sdltNonResident} sdlt={v.sdlt}
        onChange={(patch) => setV((prev) => ({ ...prev, ...patch }))} />
      {dirty && (
        <div style={{ display: "flex", gap: 8 }}>
          <button type="button" className="ac-tablebtn" onClick={() => setV(saved)}>Cancel</button>
          <button type="button" className="ac-tablebtn primary" disabled={busy} onClick={save}>{busy ? "Saving…" : "Save"}</button>
        </div>
      )}
    </div>
  );
}

/**
 * Letters and statements drafted from the matter (Word, with yellow gaps to
 * fill), in the order they're usually sent. `when` is the range of stages at
 * which each one is normally due, so it can be flagged "Due now".
 */
const DOCUMENT_TEMPLATES = [
  { key: "client-care", title: "Client care letter", types: ["Purchase", "Sale", "Remortgage"], when: [0, 1] },
  { key: "agent-initial", title: "Initial letter to estate agent", types: ["Purchase", "Sale"], when: [0, 2] },
  { key: "other-side-initial", title: "Initial letter to other side's solicitors", types: ["Purchase", "Sale"], when: [0, 2] },
  { key: "redemption-request", title: "Redemption statement request to lender", types: ["Sale", "Remortgage"], when: [2, 8] },
  { key: "report-on-title", title: "Report on Title", types: ["Purchase", "Remortgage"], when: [6, 7] },
  { key: "exchange-confirmation", title: "Exchange confirmation to client", types: ["Purchase", "Sale"], when: [8, 8] },
  { key: "completion-statement", title: "Completion statement", types: ["Purchase", "Sale", "Remortgage"], when: [7, 9] },
  { key: "completion-confirmation", title: "Completion confirmation to client", types: ["Purchase", "Sale", "Remortgage"], when: [9, 10] },
];

function completionStatementGaps(matter) {
  const m = matter.money;
  return [
    !matter.price && "price",
    matter.type === "Purchase" && m.sdlt === "" && "SDLT",
    matter.type !== "Sale" && matter.parties.lender && m.mortgageAdvance === "" && "mortgage advance",
    matter.type !== "Purchase" && m.redemptionAmount === "" && "redemption figure",
    matter.type === "Sale" && m.agentFee === "" && "agent's fee",
    !(m.costs || []).length && "our fees",
    !matter.keyDates.targetCompletion && "completion date",
  ].filter(Boolean);
}

function DocumentsCard({ matter, onGenerate, onReportOnTitle }) {
  const [busy, setBusy] = useState(null);
  const templates = DOCUMENT_TEMPLATES.filter((t) => t.types.includes(matter.type));
  const gaps = completionStatementGaps(matter);
  const idx = matter.currentStageIndex;

  async function generate(t) {
    setBusy(t.key);
    try { await (t.key === "report-on-title" ? onReportOnTitle() : onGenerate(t)); } finally { setBusy(null); }
  }

  return (
    <div className="ac-card" style={{ marginBottom: 18 }}>
      <h3 style={{ marginBottom: 10 }}><FileText size={12} /> Letters &amp; documents</h3>
      <div style={{ fontSize: 12, color: "var(--slate)", marginBottom: 8 }}>
        Word drafts filled in from this matter, in the order they're usually sent. Anything we don't hold is highlighted in yellow to complete before sending.
      </div>
      {templates.map((t) => {
        const due = idx >= t.when[0] && idx <= t.when[1];
        return (
          <div key={t.key} className={`ac-gen-row ${due ? "due" : ""}`}>
            <span>
              {t.title}
              {due && <span className="ac-due-tag">Due now</span>}
              {t.key === "completion-statement" && gaps.length > 0 && (
                <span className="ac-doc-gaps">Missing: {gaps.join(", ")} — add them on the Money tab</span>
              )}
            </span>
            <button type="button" className="ac-tablebtn" disabled={!!busy} onClick={() => generate(t)}>
              <Download size={12} /> {busy === t.key ? "Preparing…" : "Download"}
            </button>
          </div>
        );
      })}
    </div>
  );
}

const VERIFY_METHODS = ["Phone call to number on file", "In person with ID", "Video call", "Other"];
const maskAccount = (n) => `••••${String(n).slice(-4)}`;
const formatSortCode = (s) => String(s).replace(/(\d{2})(\d{2})(\d{2})/, "$1-$2-$3");

/**
 * The client's bank account for sale proceeds / surplus. New or changed
 * details always start unverified and must be checked by phone, on a number
 * already on file, before any money goes — the main defence against
 * email-interception fraud.
 */
function BankDetailsCard({ matter, onAdd, onVerify }) {
  const current = matter.bankDetails.find((b) => b.status !== "superseded") || null;
  const history = matter.bankDetails.filter((b) => b.status === "superseded");
  const changed = history.length > 0;
  const [reveal, setReveal] = useState(false);
  const [adding, setAdding] = useState(false);
  const [verifying, setVerifying] = useState(false);
  const [form, setForm] = useState({ accountName: "", bankName: "", sortCode: "", accountNumber: "" });
  const [check, setCheck] = useState({ method: VERIFY_METHODS[0], note: "" });
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function run(fn, done) {
    setBusy(true); setError("");
    try { await fn(); done(); } catch (err) { setError(err.message || "Something went wrong."); } finally { setBusy(false); }
  }

  async function startAdding() {
    if (current && !(await confirmAction(
      "Replacing the client's bank details?\n\nIf the request came by email, treat it as suspicious — call the client on a number you already hold before changing anything. The new details will need verifying again.",
      { confirmLabel: "Enter new details", danger: true }
    ))) return;
    setForm({ accountName: matter.client, bankName: "", sortCode: "", accountNumber: "" });
    setAdding(true);
  }

  return (
    <div className="ac-card" style={{ marginBottom: 18 }}>
      <h3 style={{ marginBottom: 10 }}><Landmark size={12} /> Client bank details</h3>
      {!current && !adding && (
        <div style={{ fontSize: 12.5, color: "var(--slate)", marginBottom: 8 }}>
          None recorded. Needed before sending {matter.type === "Purchase" ? "any refund" : "the sale proceeds or surplus"} to the client.
        </div>
      )}
      {current && !adding && (
        <>
          <div className={`ac-bank-status ${current.status}`}>
            {current.status === "verified"
              ? <><ShieldCheck size={13} /> Verified by {current.verifiedByName || "—"} on {formatDate(current.verifiedAt)} · {current.verificationMethod}</>
              : <><AlertTriangle size={13} /> {changed ? "CHANGED and not verified" : "Not verified"} — don't send money until they've been checked by phone</>}
          </div>
          <div className="ac-kv"><span className="k">Account name</span><span className="v">{current.accountName}</span></div>
          {current.bankName && <div className="ac-kv"><span className="k">Bank</span><span className="v">{current.bankName}</span></div>}
          <div className="ac-kv"><span className="k">Sort code</span><span className="v mono">{reveal ? formatSortCode(current.sortCode) : "••-••-" + current.sortCode.slice(-2)}</span></div>
          <div className="ac-kv">
            <span className="k">Account number</span>
            <span className="v mono">{reveal ? current.accountNumber : maskAccount(current.accountNumber)}
              <button type="button" className="ac-iconbtn" style={{ marginLeft: 6 }} onClick={() => setReveal(!reveal)} aria-label={reveal ? "Hide bank details" : "Show bank details"}>
                {reveal ? <EyeOff size={13} /> : <Eye size={13} />}
              </button>
            </span>
          </div>
          <div style={{ fontSize: 11.5, color: "var(--slate)", margin: "4px 0 8px" }}>Entered by {current.enteredByName || "—"} on {formatDate(current.enteredAt)}{current.verificationNote ? ` · ${current.verificationNote}` : ""}</div>
          {current.status === "unverified" && !verifying && (
            matter.canSignOffStages
              ? <button type="button" className="ac-tablebtn primary" onClick={() => { setCheck({ method: VERIFY_METHODS[0], note: "" }); setVerifying(true); }}><ShieldCheck size={12} /> Record verification</button>
              : <div style={{ fontSize: 12, color: "var(--slate)" }}>The fee earner or their supervisor must verify these.</div>
          )}
        </>
      )}
      {verifying && current && (
        <div style={{ marginTop: 8 }}>
          <div className="ac-field">
            <label>How were they checked?</label>
            <select value={check.method} onChange={(e) => setCheck({ ...check, method: e.target.value })}>
              {VERIFY_METHODS.map((m) => <option key={m}>{m}</option>)}
            </select>
          </div>
          <div className="ac-field">
            <label>Note {check.method === "Other" ? "(required)" : "(optional)"}</label>
            <input value={check.note} onChange={(e) => setCheck({ ...check, note: e.target.value })} placeholder="e.g. Called client on 07… from the ID file; read back sort code and account number" />
          </div>
          <div style={{ fontSize: 11.5, color: "var(--slate)", marginBottom: 8 }}>Only use a number you already held — never one given in the same email as the bank details.</div>
          {error && <p style={{ color: "var(--danger)", fontSize: 12 }}>{error}</p>}
          <div style={{ display: "flex", gap: 8 }}>
            <button type="button" className="ac-tablebtn" onClick={() => { setVerifying(false); setError(""); }}>Cancel</button>
            <button type="button" className="ac-tablebtn primary" disabled={busy} onClick={() => run(() => onVerify(current.id, check.method, check.note), () => setVerifying(false))}>Confirm verified</button>
          </div>
        </div>
      )}
      {adding && (
        <div>
          <div className="ac-field"><label>Name on the account</label><input value={form.accountName} onChange={(e) => setForm({ ...form, accountName: e.target.value })} /></div>
          <div className="ac-field"><label>Bank (optional)</label><input value={form.bankName} onChange={(e) => setForm({ ...form, bankName: e.target.value })} /></div>
          <div className="ac-row2">
            <div className="ac-field"><label>Sort code</label><input inputMode="numeric" placeholder="12-34-56" value={form.sortCode} onChange={(e) => setForm({ ...form, sortCode: e.target.value })} /></div>
            <div className="ac-field"><label>Account number</label><input inputMode="numeric" placeholder="8 digits" value={form.accountNumber} onChange={(e) => setForm({ ...form, accountNumber: e.target.value })} /></div>
          </div>
          {error && <p style={{ color: "var(--danger)", fontSize: 12 }}>{error}</p>}
          <div style={{ display: "flex", gap: 8 }}>
            <button type="button" className="ac-tablebtn" onClick={() => { setAdding(false); setError(""); }}>Cancel</button>
            <button type="button" className="ac-tablebtn primary" disabled={busy} onClick={() => run(() => onAdd(form), () => { setAdding(false); setReveal(false); })}>Save (unverified)</button>
          </div>
        </div>
      )}
      {!adding && !verifying && (
        <button type="button" className="ac-tablebtn" style={{ marginTop: 8 }} onClick={startAdding}>
          <Plus size={12} /> {current ? "Replace details" : "Add bank details"}
        </button>
      )}
      {history.length > 0 && !adding && (
        <div style={{ fontSize: 11.5, color: "var(--slate)", marginTop: 10 }}>
          Previous: {history.map((b) => `${maskAccount(b.accountNumber)} (entered ${formatDate(b.enteredAt)})`).join("; ")}
        </div>
      )}
    </div>
  );
}

function ReportOnTitleCard({ matter, onGenerate }) {
  const [busy, setBusy] = useState(false);
  const searches = matter.searches;
  const received = searches.filter((s) => s.dateReceived).length;
  const issues = searches.filter((s) => s.issue).length;
  const answered = matter.enquiries.filter((q) => q.status === "Answered").length;
  const pendingReview = matter.enquiries.filter((q) => q.status === "Pending Review").length;
  const ready = searches.length > 0 && received === searches.length && answered === matter.enquiries.length;
  const missing = [
    !matter.clientDetails.address && "client address",
    !matter.clientDetails.salutation && "\u201cDear \u2026\u201d",
    !matter.property.tenure && "tenure",
    !matter.property.titleNumber && "title number",
    !matter.property.registeredProprietor && "registered owner",
    isLeasehold(matter.property.tenure) && !matter.property.leaseTerm && "lease term",
    matter.type === "Purchase" && matter.money.deposit === "" && "deposit",
    matter.type === "Purchase" && matter.money.sdlt === "" && "SDLT",
  ].filter(Boolean);

  async function generate() {
    setBusy(true);
    try { await onGenerate(); } finally { setBusy(false); }
  }

  return (
    <div className="ac-card" style={{ marginBottom: 18 }}>
      <h3 style={{ marginBottom: 10 }}><FileSignature size={12} /> Report on Title</h3>
      <div className="ac-kv"><span className="k">Searches back</span><span>{received} of {searches.length}{issues ? ` · ${issues} issue${issues === 1 ? "" : "s"}` : ""}</span></div>
      <div className="ac-kv"><span className="k">Enquiries satisfactory</span><span>{answered} of {matter.enquiries.length}{pendingReview ? ` · ${pendingReview} to check` : ""}</span></div>
      <p style={{ fontSize: 12, color: ready ? "var(--success)" : "var(--slate)", margin: "8px 0 10px" }}>
        {ready
          ? "All searches and enquiries are in — ready to report."
          : searches.length === 0
            ? "No searches recorded yet. You can still produce a draft; gaps are highlighted in it."
            : "Not everything is in yet. You can still produce a draft; anything outstanding is highlighted in it."}
      </p>
      {missing.length > 0 && (
        <p style={{ fontSize: 12, color: "var(--slate)", margin: "0 0 10px" }}>
          Details not filled in yet (they'll be highlighted in the report): {missing.join(", ")}. Add them with <em>Edit details</em>.
        </p>
      )}
      <button className="ac-submit" type="button" onClick={generate} disabled={busy} style={{ width: "100%" }}>
        <Download size={14} /> {busy ? "Preparing…" : "Download draft (Word)"}
      </button>
      <p style={{ fontSize: 11, color: "var(--slate-light)", margin: "8px 0 0" }}>
        Pulls in the client, property, searches and enquiry replies. Highlighted parts need completing before it's sent.
      </p>
    </div>
  );
}

function StageRequestForm({ stageIndex, stageName, onClose, onSubmit }) {
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function submit(e) {
    e.preventDefault();
    setBusy(true); setError("");
    try { await onSubmit(note); } catch (err) { setError(err.message || "Couldn't send the request."); setBusy(false); }
  }
  return (
    <div className="ac-overlay center" onClick={onClose}>
      <form className="ac-modal" onClick={(e) => e.stopPropagation()} onSubmit={submit}>
        <div className="ac-modal-head">
          <h2>Request sign-off</h2>
          <button type="button" className="ac-iconbtn" onClick={onClose}><X size={18} /></button>
        </div>
        <p style={{ fontSize: 13.5, marginTop: 0 }}>
          Ask the fee earner to sign off moving this matter to <strong>{stageName}</strong>. It moves once they approve.
        </p>
        <div className="ac-field">
          <label>Note for the fee earner (optional)</label>
          <DictTextarea value={note} onChange={(e) => setNote(e.target.value)} placeholder="e.g. All searches back and clear; report sent to client" style={{ minHeight: 70 }} autoFocus />
        </div>
        {error && <p style={{ color: "var(--danger)", fontSize: 12.5, whiteSpace: "pre-line" }}>{error}</p>}
        <button className="ac-submit" type="submit" disabled={busy}><Send size={14} /> {busy ? "Sending…" : "Send for sign-off"}</button>
      </form>
    </div>
  );
}

function StageRequestBanner({ matter, currentUserId, onDecide, onWithdraw }) {
  const r = matter.pendingStageRequest;
  const [declining, setDeclining] = useState(false);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const mine = r.requestedBy === currentUserId;
  const canDecide = matter.canSignOffStages && !mine;

  async function decide(approve) {
    setBusy(true);
    try { await onDecide(r.id, approve, note); setDeclining(false); setNote(""); }
    catch (err) { notify(err.message || "Couldn't record the decision."); }
    finally { setBusy(false); }
  }

  return (
    <div className="ac-signoff-banner">
      <div style={{ minWidth: 0 }}>
        <div className="txt">
          <ShieldCheck size={13} style={{ verticalAlign: -2 }} /> <strong>Sign-off requested</strong>
          {" "}by {mine ? "you" : r.requestedByName} to move from <strong>{stagesOf(matter)[r.fromStage]?.name}</strong> to <strong>{stagesOf(matter)[r.toStage]?.name}</strong>
          {" "}· {new Date(r.requestedAt).toLocaleString("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })}
        </div>
        {r.note && <div className="note">“{r.note}”</div>}
        {!canDecide && !mine && <div className="note" style={{ fontStyle: "normal" }}>Waiting for the matter's fee earner to sign off.</div>}
      </div>
      <div style={{ display: "flex", gap: 6, flexWrap: "wrap", alignItems: "center" }}>
        {canDecide && !declining && (
          <>
            <button className="ac-tablebtn primary" disabled={busy} onClick={() => decide(true)}><Check size={12} /> Approve &amp; move</button>
            <button className="ac-tablebtn" disabled={busy} onClick={() => setDeclining(true)}>Decline…</button>
          </>
        )}
        {canDecide && declining && (
          <>
            <input value={note} onChange={(e) => setNote(e.target.value)} placeholder="Reason (required)" style={{ minWidth: 220 }} autoFocus />
            <button className="ac-tablebtn" disabled={busy || !note.trim()} onClick={() => decide(false)}>Decline</button>
            <button className="ac-tablebtn" onClick={() => { setDeclining(false); setNote(""); }}>Cancel</button>
          </>
        )}
        {mine && <button className="ac-tablebtn" onClick={() => onWithdraw(r.id)}>Withdraw request</button>}
      </div>
    </div>
  );
}

/** Date each stage was last reached, from the "Moved to …" entries in the activity log. */
function stageReachedDates(matter) {
  const dates = {};
  for (const a of matter.activity || []) {
    if (a.type !== "stage") continue;
    const idx = a.text === "Matter opened at Instructed" ? 0 : stagesOf(matter).findIndex((s) => a.text === `Moved to ${s.name}`);
    if (idx >= 0 && (!dates[idx] || new Date(a.date) > new Date(dates[idx]))) dates[idx] = a.date;
  }
  if (!dates[0] && matter.keyDates?.instructed) dates[0] = matter.keyDates.instructed;
  return dates;
}

function StageTimeline({ matter, onSetStage }) {
  const currentIdx = matter.currentStageIndex;
  const reached = stageReachedDates(matter);
  const stages = stagesOf(matter);
  const current = stages[currentIdx] || stages[0];
  const trackRef = useRef(null);

  // On narrow screens the track scrolls sideways — keep the current stage in view.
  useEffect(() => {
    const track = trackRef.current;
    const step = track?.children[currentIdx];
    if (track && step && track.scrollWidth > track.clientWidth) {
      track.scrollLeft = step.offsetLeft - track.clientWidth / 2 + step.clientWidth / 2;
    }
  }, [matter.id, currentIdx]);
  return (
    <div className="ac-timeline">
      <div className="ac-timeline-head">
        <span className="ac-tracker-title" style={{ padding: 0 }}>Matter progress</span>
        <span className="ac-timeline-now">
          Stage {currentIdx + 1} of {stages.length}: <strong>{current.name}</strong>{current.hint ? ` — ${current.hint}` : ""}
        </span>
      </div>
      <div className="ac-timeline-track" ref={trackRef}>
        {stages.map((s, idx) => {
          const state = idx < currentIdx ? "done" : idx === currentIdx ? "current" : "todo";
          const requested = matter.pendingStageRequest?.toStage === idx;
          const date = idx <= currentIdx ? reached[idx] : null;
          return (
            <button key={s.name} type="button" className={`ac-tl-step ${state} ${requested ? "requested" : ""}`} onClick={() => onSetStage(idx)}
              title={requested ? `${s.name} — awaiting sign-off` : matter.stageMovesNeedSignoff && idx !== currentIdx ? `${s.name} — click to request sign-off to move here` : s.hint ? `${s.name} — ${s.hint}` : s.name}>
              <span className={`ac-stamp ${state === "todo" ? "" : state}`}>
                {state === "done" ? <Check size={12} /> : state === "current" ? <span style={{ width: 6, height: 6, borderRadius: "50%", background: "#fff" }} /> : null}
              </span>
              <span className="ac-tl-label">{s.name}</span>
              {requested && <span className="ac-tl-date" style={{ color: "var(--brass)", fontWeight: 600 }}>awaiting sign-off</span>}
              {date && <span className="ac-tl-date" title={formatDate(date)}>{new Date(date).toLocaleDateString("en-GB", { day: "numeric", month: "short" })}</span>}
            </button>
          );
        })}
      </div>
    </div>
  );
}

function EnquiryCard({ enquiry: q, incomingEmails, onSetStatus, onLogReply, onAddComment, onEdit, onDelete }) {
  const [mode, setMode] = useState(null); // "reply" | "comment" | null
  const [reply, setReply] = useState({ text: "", date: todayISO(), emailId: "", status: "Pending Review" });
  const [comment, setComment] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const st = enquiryStatus(q.status);

  function close() {
    setMode(null); setError("");
    setReply({ text: "", date: todayISO(), emailId: "", status: "Pending Review" });
    setComment("");
  }

  async function run(fn) {
    setBusy(true); setError("");
    try { await fn(); close(); } catch (err) { setError(err.message || "Couldn't save."); } finally { setBusy(false); }
  }

  const chosenEmail = incomingEmails.find((e) => e.id === reply.emailId);

  return (
    <div className="ac-enq">
      <div className="ac-enq-head">
        <span className="ac-enq-num">{q.number}</span>
        <div style={{ flex: 1, minWidth: 0 }}>
          <div className="ac-enq-q">{q.question}</div>
          <div className="ac-enq-meta">
            Raised {formatDate(q.dateRaised)}
            {q.replies.length > 0 && ` · ${q.replies.length} repl${q.replies.length === 1 ? "y" : "ies"}`}
            {q.comments.length > 0 && ` · ${q.comments.length} comment${q.comments.length === 1 ? "" : "s"}`}
          </div>
        </div>
        <RowActions onEdit={onEdit} onDelete={onDelete} />
        <select className={`ac-enq-status ac-pill--${st.pill}`} value={q.status} onChange={(e) => onSetStatus(e.target.value)} title="Change status">
          {ENQUIRY_STATUSES.map((s) => <option key={s.value} value={s.value}>{s.label}</option>)}
        </select>
      </div>

      {(q.replies.length > 0 || q.comments.length > 0) && (
        <div className="ac-enq-log">
          {[
            // Chronological: replies by the day they were received, comments by the day written;
            // within a day, the order they were logged.
            ...q.replies.map((r) => ({ kind: "reply", sort: `${String(r.date).slice(0, 10)}|${new Date(r.createdAt).toISOString()}`, ...r })),
            ...q.comments.map((c) => ({ kind: "comment", sort: `${new Date(c.at).toISOString().slice(0, 10)}|${new Date(c.at).toISOString()}`, ...c })),
          ]
            .sort((a, b) => a.sort.localeCompare(b.sort))
            .map((item) => (
              <div key={`${item.kind}-${item.id}`} className={`ac-enq-entry ${item.kind}`}>
                <div className="ac-enq-entry-meta">
                  {item.kind === "reply" ? (
                    <>
                      <strong>Reply</strong> · received {formatDate(item.date)}
                      {item.emailSubject && <> · from email “{item.emailSubject}”</>}
                      {item.by && <> · logged by {item.by}</>}
                    </>
                  ) : (
                    <>
                      <strong>Comment</strong> · {item.by || "—"} · {new Date(item.at).toLocaleString("en-GB", { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" })}
                    </>
                  )}
                </div>
                <div className="ac-enq-entry-text">{item.text}</div>
              </div>
            ))}
        </div>
      )}

      {mode === null && (
        <div className="ac-enq-actions">
          <button className="ac-tablebtn" onClick={() => setMode("reply")}><Mail size={12} /> Log reply</button>
          <button className="ac-tablebtn" onClick={() => setMode("comment")}><StickyNote size={12} /> Add comment</button>
        </div>
      )}

      {mode === "reply" && (
        <form className="ac-enq-form" onSubmit={(e) => { e.preventDefault(); run(() => onLogReply({ reply: reply.text, dateReceived: reply.date, emailId: reply.emailId || undefined, status: reply.status })); }}>
          <div className="ac-field">
            <label>Link an email on this matter (optional)</label>
            <select value={reply.emailId} onChange={(e) => {
              const em = incomingEmails.find((x) => x.id === e.target.value);
              setReply({ ...reply, emailId: e.target.value, date: em ? String(em.date).slice(0, 10) : reply.date });
            }}>
              <option value="">— None: type or paste the reply below —</option>
              {incomingEmails.map((em) => <option key={em.id} value={em.id}>{formatDate(em.date)} — {em.subject}</option>)}
            </select>
          </div>
          <div className="ac-field">
            <label>Reply</label>
            <DictTextarea value={reply.text} onChange={(e) => setReply({ ...reply, text: e.target.value })}
              placeholder={chosenEmail ? "Leave blank to use the email's text, or paste just the relevant part" : "Paste or type the other side's reply"} style={{ minHeight: 70 }} autoFocus />
          </div>
          <div className="ac-row2">
            <div className="ac-field">
              <label>Received</label>
              <input type="date" value={reply.date} onChange={(e) => setReply({ ...reply, date: e.target.value })} />
            </div>
            <div className="ac-field">
              <label>Status after this reply</label>
              <select value={reply.status} onChange={(e) => setReply({ ...reply, status: e.target.value })}>
                {ENQUIRY_STATUSES.map((s) => <option key={s.value} value={s.value}>{s.label}</option>)}
              </select>
            </div>
          </div>
          {error && <p style={{ color: "var(--danger)", fontSize: 12.5 }}>{error}</p>}
          <div className="ac-enq-actions">
            <button className="ac-tablebtn primary" type="submit" disabled={busy || (!reply.text.trim() && !reply.emailId)}><Check size={12} /> {busy ? "Saving…" : "Save reply"}</button>
            <button className="ac-tablebtn" type="button" onClick={close}>Cancel</button>
          </div>
        </form>
      )}

      {mode === "comment" && (
        <form className="ac-enq-form" onSubmit={(e) => { e.preventDefault(); run(() => onAddComment(comment)); }}>
          <div className="ac-field">
            <label>Comment</label>
            <DictTextarea value={comment} onChange={(e) => setComment(e.target.value)} placeholder="e.g. Reply doesn't cover the extension — chase for building regs sign-off" style={{ minHeight: 60 }} autoFocus />
          </div>
          {error && <p style={{ color: "var(--danger)", fontSize: 12.5 }}>{error}</p>}
          <div className="ac-enq-actions">
            <button className="ac-tablebtn primary" type="submit" disabled={busy || !comment.trim()}><Check size={12} /> {busy ? "Saving…" : "Save comment"}</button>
            <button className="ac-tablebtn" type="button" onClick={close}>Cancel</button>
          </div>
        </form>
      )}
    </div>
  );
}

/** Small "Edit" link in the top-right corner of a card. */
function CardEdit({ onClick }) {
  return <button type="button" className="ac-card-edit" onClick={onClick}><Pencil size={11} /> Edit</button>;
}

/** Where to go to deal with a "Needs attention" item. */
function attentionAction(reason, matter) {
  const r = reason.toLowerCase();
  if (r.startsWith("deadline") || r.startsWith("critical deadline") || r.startsWith("diary date")) return { label: "Diary", tab: "diary" };
  if (r.includes("client id not checked")) return { label: "ID check", scroll: "client-records" };
  if (r.includes("costs estimate") || r.includes("of the estimate")) return { label: "Time & billing", tab: "time" };
  if (r.includes("bank details")) return { label: "Bank details", tab: "money" };
  if (r.includes("undertaking")) return { label: "Undertakings", tab: "undertakings" };
  if (r.includes("search")) return { label: "Searches", tab: "searches" };
  if (r.includes("enquir")) return { label: "Enquiries", tab: "enquiries" };
  if (r.includes("task")) return { label: "Tasks", tab: "tasks" };
  if (r.includes("pre-exchange review")) return { label: "Review", scroll: "stage-focus" };
  if (r.includes("lease")) return { label: "Property", edit: "property" };
  if (r.includes("mortgage offer") || r.includes("os1") || r.includes("target exchange") || r.includes("target completion")) return { label: "Dates", edit: "dates" };
  if (r.includes("no activity")) return { label: "Log update", note: true };
  if (r.includes("injunction order") || r.includes("conditional order") || r.includes("final order")) return { label: "Details", scroll: "matter-details" };
  if (r.includes("part 36") || r.includes("offer")) return { label: "Offers", tab: "list:offers" };
  if (r.startsWith("checklist:")) return { label: "Checklist", tab: "list:checklist" };
  if (r.includes("due diligence")) return { label: "Due diligence", tab: "list:dd" };
  if (r.startsWith("statement / report from")) return { label: "Witnesses", tab: "list:witnesses" };
  if ((matter.lists || []).length || (matter.insights || []).length) return { label: "Details", scroll: "matter-details" };
  return {};
}

/** Everything to do with money on one tab, in the order it's dealt with. */
function computeStatement(matter) {
  const m = matter.money;
  const n = (v) => (v === "" || v === null || v === undefined ? 0 : Number(v));
  const costs = m.costs || [];
  const net = costs.reduce((t, c) => t + n(c.amount), 0);
  const vat = Math.round(costs.filter((c) => c.vat).reduce((t, c) => t + n(c.amount), 0) * 0.2 * 100) / 100;
  const fees = net + vat;
  if (matter.type === "Purchase") {
    const total = n(matter.price) + n(m.sdlt) + fees;
    return { lines: [["Purchase price", n(matter.price)], ["Stamp duty", n(m.sdlt)], ["Our fees and disbursements (inc. VAT)", fees], ["Total required", total, "total"], ["Less mortgage advance", -n(m.mortgageAdvance)], ["Less money received from client", -n(m.fundsReceived)]], balance: total - n(m.mortgageAdvance) - n(m.fundsReceived), payer: "client" };
  }
  if (matter.type === "Sale") {
    return { lines: [["Sale price", n(matter.price)], ["Less mortgage redemption", -n(m.redemptionAmount)], ["Less estate agent's fee", -n(m.agentFee)], ["Less our fees and disbursements (inc. VAT)", -fees], ["Add money received from client", n(m.fundsReceived)]], balance: n(matter.price) - n(m.redemptionAmount) - n(m.agentFee) - fees + n(m.fundsReceived), payer: "us" };
  }
  return { lines: [["New mortgage advance", n(m.mortgageAdvance)], ["Less existing mortgage redemption", -n(m.redemptionAmount)], ["Less our fees and disbursements (inc. VAT)", -fees], ["Add money received from client", n(m.fundsReceived)]], balance: n(m.mortgageAdvance) - n(m.redemptionAmount) - fees + n(m.fundsReceived), payer: "us" };
}

function MoneyTab({ matter, onEdit, onSaveField, onGenerateDocument, onAddBankDetails, onVerifyBankDetails }) {
  const m = matter.money;
  const money2 = (v) => (v === "" || v === null || v === undefined ? "—" : `£${Number(v).toLocaleString("en-GB", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`);
  const st = computeStatement(matter);
  const gaps = completionStatementGaps(matter);
  const mtg = mortgageExpiryInfo(matter);
  const mtgWarn = mtg && (mtg.conflict || mtg.expired || mtg.expiringSoon);
  const owedByClient = st.payer === "client" ? st.balance > 0 : st.balance < 0;
  const [busy, setBusy] = useState(false);

  async function downloadStatement() {
    setBusy(true);
    try { await onGenerateDocument(DOCUMENT_TEMPLATES.find((t) => t.key === "completion-statement")); } finally { setBusy(false); }
  }

  return (
    <div className="ac-detail-body ac-money">
      <div className="ac-col-main">
        <div className="ac-card">
          <h3><PoundSterling size={12} /> Price{matter.type === "Purchase" ? " & deposit" : ""}</h3>
          <CardEdit onClick={() => onEdit("money")} />
          <div className="ac-kv"><span className="k">{matter.type === "Remortgage" ? "Property value" : matter.type === "Sale" ? "Sale price" : "Purchase price"}</span><span className="v mono">{money2(matter.price)}</span></div>
          {matter.type === "Purchase" && (
            <>
              <div className="ac-kv"><span className="k">Deposit</span><span className="v mono">{money2(m.deposit)}</span></div>
              <div className="ac-kv">
                <span className="k">Deposit received (cleared)</span>
                {m.depositReceivedDate
                  ? <span className="v mono">{formatDate(m.depositReceivedDate)}</span>
                  : <button className="ac-tablebtn" onClick={() => onSaveField({ depositReceivedDate: todayISO() })}>Mark received today</button>}
              </div>
            </>
          )}
        </div>

        {(matter.type !== "Sale" || matter.parties.lender) && (
          <div className="ac-card">
            <h3><Landmark size={12} /> Mortgage</h3>
            <CardEdit onClick={() => onEdit("money")} />
            <div className="ac-kv"><span className="k">Lender</span><span className="v">{matter.parties.lender || "—"}</span></div>
            {matter.type !== "Sale" && <div className="ac-kv"><span className="k">Advance</span><span className="v mono">{money2(m.mortgageAdvance)}</span></div>}
            <div className="ac-kv">
              <span className="k" style={mtgWarn ? { color: "#8a3b1f", fontWeight: 600 } : {}}>{mtgWarn && <AlertTriangle size={11} />} Offer expires</span>
              <span className="v mono" style={mtgWarn ? { color: "#8a3b1f", fontWeight: 700 } : {}}>{formatDate(matter.keyDates.mortgageOfferExpiry)}</span>
            </div>
            <div className="ac-kv"><span className="k">Special conditions</span><span className="v" style={{ textAlign: "right" }}>{m.mortgageConditions || "—"}</span></div>
            {matter.type !== "Purchase" && <div className="ac-kv"><span className="k">Existing mortgage — redemption figure</span><span className="v mono">{money2(m.redemptionAmount)}</span></div>}
          </div>
        )}

        {matter.type !== "Sale" && <SdltCard key={matter.id} matter={matter} onSave={onSaveField} />}
      </div>

      <div className="ac-col-side">
        <div className="ac-card">
          <h3><FileText size={12} /> Completion statement</h3>
          <CardEdit onClick={() => onEdit("money")} />
          {st.lines.map(([label, amount, kind]) => (
            <div key={label} className={`ac-kv ${kind === "total" ? "ac-kv-total" : ""}`}>
              <span className="k">{label}</span>
              <span className="v mono">{!amount ? "—" : amount < 0 ? `(${money2(-amount)})` : money2(amount)}</span>
            </div>
          ))}
          {(m.costs || []).length > 0 && (
            <div style={{ fontSize: 11.5, color: "var(--slate)", margin: "2px 0 6px" }}>
              Fees: {m.costs.map((c) => `${c.description} ${money2(c.amount)}${c.vat ? " + VAT" : ""}`).join(" · ")}
            </div>
          )}
          <div className="ac-kv ac-kv-total">
            <span className="k">{owedByClient ? "Balance required from client" : "Balance due to client"}</span>
            <span className="v mono">{money2(Math.abs(st.balance))}</span>
          </div>
          {gaps.length > 0 && <div className="ac-doc-gaps" style={{ margin: "8px 0" }}>Still to add: {gaps.join(", ")}</div>}
          <div className="ac-focus-actions">
            <button type="button" className="ac-tablebtn" onClick={() => onEdit("money")}><Pencil size={12} /> Edit figures and fees</button>
            <button type="button" className="ac-tablebtn primary" disabled={busy} onClick={downloadStatement}><Download size={12} /> {busy ? "Preparing…" : "Download statement"}</button>
          </div>
        </div>
        <BankDetailsCard matter={matter} onAdd={onAddBankDetails} onVerify={onVerifyBankDetails} />
      </div>
    </div>
  );
}

/** One line in the stage box: ✓ done / ✗ still to do, with an optional button to go and do it. */
function FocusItem({ ok, children, action, onAction }) {
  return (
    <div className={`ac-focus-item ${ok ? "ok" : "todo"}`}>
      <span className="mark">{ok ? "✓" : "✗"}</span>
      <span className="txt">{children}</span>
      {!ok && action && <button type="button" className="ac-linkbtn small" onClick={onAction}>{action} →</button>}
    </div>
  );
}

/**
 * "Now: <stage>" — what this file needs at its current stage, with the
 * tools for it, so nobody has to hunt down the page for them.
 */
function StageFocus({ matter, setActiveTab, onEdit, onAddNote, onGenerateDocument, onReportOnTitle, onAddBankDetails, onVerifyBankDetails, reviewProps }) {
  const idx = matter.currentStageIndex;
  const stage = stagesOf(matter)[idx] || stagesOf(matter)[0];
  if (!isConveyancing(matter)) return <GeneralStageFocus matter={matter} stage={stage} setActiveTab={setActiveTab} onEdit={onEdit} />;
  const isPurchase = matter.type === "Purchase";
  const hasLender = !!matter.parties.lender || matter.type === "Remortgage";
  const tpl = (key) => DOCUMENT_TEMPLATES.find((t) => t.key === key);
  const letter = (key, label) => (
    <button type="button" className="ac-tablebtn" onClick={() => onGenerateDocument(tpl(key))}><Download size={12} /> {label}</button>
  );
  const bank = matter.bankDetails.find((b) => b.status !== "superseded");
  const openSearches = matter.searches.filter((x) => !x.dateReceived).length;
  const openEnquiries = matter.enquiries.filter((q) => q.status !== "Answered").length;
  const openUndertakings = matter.undertakings.filter((u) => u.status === "Outstanding").length;
  const openTasks = matter.tasks.filter((t) => t.status === "Open").length;

  let body = null;
  let tool = null;
  if (idx <= 1) {
    body = (
      <>
        <FocusItem ok={!!matter.clientDetails.address && !!matter.clientDetails.salutation} action="Add" onAction={() => onEdit("client")}>Client's address and how letters start</FocusItem>
        <FocusItem ok={!!matter.clientDetails.email || !!matter.clientDetails.phone} action="Add" onAction={() => onEdit("client")}>Client's email or phone</FocusItem>
        <FocusItem ok={!!matter.feeEarnerId} action="Assign" onAction={() => onEdit("team")}>Fee earner assigned</FocusItem>
        <FocusItem ok={!!matter.parties.otherSideSolicitor} action="Add" onAction={() => onEdit("team")}>Other side's solicitor</FocusItem>
        {idx === 1 && <FocusItem ok={openTasks === 0} action="Tasks" onAction={() => setActiveTab("tasks")}>ID, AML and source-of-funds tasks done ({openTasks} open)</FocusItem>}
        <div className="ac-focus-actions">{letter("client-care", "Client care letter")}</div>
      </>
    );
  } else if (matter.type === "Sale" && idx <= 6) {
    const formsOnFile = matter.documents.some((d) => /TA ?6|TA ?10|TA ?7|property information|fittings|leasehold information|management pack/i.test(d.name));
    const packSent = matter.documents.some((d) => d.category === "Contract");
    body = (
      <>
        <FocusItem ok={!!matter.property.titleNumber} action="Add" onAction={() => onEdit("property")}>Official copies obtained (title number recorded)</FocusItem>
        <FocusItem ok={!!matter.property.registeredProprietor} action="Add" onAction={() => onEdit("property")}>Registered owner checked against the client</FocusItem>
        <FocusItem ok={formsOnFile} action="Documents" onAction={() => setActiveTab("documents")}>Property forms back from the client (TA6, TA10{matter.property.tenure === "Leasehold" ? ", TA7 and management pack" : ""})</FocusItem>
        {idx >= 3 && <FocusItem ok={packSent} action="Documents" onAction={() => setActiveTab("documents")}>Contract pack sent to the buyer's solicitors</FocusItem>}
        {idx >= 4 && (
          <FocusItem ok={matter.enquiries.length > 0 && openEnquiries === 0} action="Enquiries" onAction={() => setActiveTab("enquiries")}>
            {matter.enquiries.length ? `Buyer's enquiries answered (${matter.enquiries.length - openEnquiries} of ${matter.enquiries.length})` : "Buyer's enquiries received"}
          </FocusItem>
        )}
        {idx >= 5 && hasLender && <FocusItem ok={matter.money.redemptionAmount !== ""} action="Money" onAction={() => setActiveTab("money")}>Redemption figure for {matter.parties.lender} recorded</FocusItem>}
        {idx >= 6 && <FocusItem ok={bank?.status === "verified"} action="Money" onAction={() => setActiveTab("money")}>Client's bank details for the proceeds verified</FocusItem>}
        {idx >= 5 && hasLender && <div className="ac-focus-actions">{letter("redemption-request", "Redemption request to lender")}</div>}
        <div style={{ marginTop: 10 }}><Workstreams matter={matter} /></div>
      </>
    );
    if (idx === 6) tool = <BankDetailsCard matter={matter} onAdd={onAddBankDetails} onVerify={onVerifyBankDetails} />;
  } else if (idx <= 5 || (idx === 6 && !(isPurchase || matter.type === "Remortgage"))) {
    body = (
      <>
        <FocusItem ok={matter.searches.length > 0 && openSearches === 0} action="Searches" onAction={() => setActiveTab("searches")}>
          {matter.searches.length ? `Searches back (${matter.searches.length - openSearches} of ${matter.searches.length})` : "Searches ordered"}
        </FocusItem>
        <FocusItem ok={matter.enquiries.length > 0 && openEnquiries === 0} action="Enquiries" onAction={() => setActiveTab("enquiries")}>
          {matter.enquiries.length ? `Enquiries answered (${matter.enquiries.length - openEnquiries} of ${matter.enquiries.length})` : "Enquiries raised"}
        </FocusItem>
        {hasLender && <FocusItem ok={!!matter.keyDates.mortgageOfferExpiry} action="Add" onAction={() => onEdit("dates")}>Mortgage offer received (expiry date recorded)</FocusItem>}
        <div style={{ marginTop: 10 }}><Workstreams matter={matter} /></div>
      </>
    );
  } else if (idx === 6) {
    body = <div style={{ fontSize: 12.5, color: "var(--ink-soft)" }}>Send the Report on Title and get the client's approval.</div>;
    tool = <ReportOnTitleCard matter={matter} onGenerate={onReportOnTitle} />;
  } else if (idx === 7) {
    body = <PreExchangeReview matter={matter} {...reviewProps} />;
  } else if (idx === 8) {
    body = (
      <>
        <FocusItem ok={!!matter.keyDates.actualExchange} action="Add" onAction={() => onEdit("dates")}>Exchange date recorded</FocusItem>
        {isPurchase && <FocusItem ok={!!matter.money.depositReceivedDate} action="Money" onAction={() => setActiveTab("money")}>Deposit received</FocusItem>}
        <FocusItem ok={!!matter.keyDates.targetCompletion} action="Add" onAction={() => onEdit("dates")}>Completion date agreed</FocusItem>
        <FocusItem ok={completionStatementGaps(matter).length === 0} action="Money" onAction={() => setActiveTab("money")}>Completion statement figures complete</FocusItem>
        {!isPurchase && <FocusItem ok={bank?.status === "verified"} action="Money" onAction={() => setActiveTab("money")}>Client bank details verified</FocusItem>}
        <div className="ac-focus-actions">
          {letter("exchange-confirmation", "Exchange letter to client")}
          {letter("completion-statement", "Completion statement")}
        </div>
      </>
    );
  } else if (idx === 9) {
    body = (
      <>
        <FocusItem ok={completionStatementGaps(matter).length === 0} action="Money" onAction={() => setActiveTab("money")}>Completion statement figures complete</FocusItem>
        {matter.type !== "Purchase" && <FocusItem ok={matter.money.redemptionAmount !== ""} action="Money" onAction={() => setActiveTab("money")}>Redemption figure recorded</FocusItem>}
        <FocusItem ok={!!matter.keyDates.actualCompletion} action="Add" onAction={() => onEdit("dates")}>Completion date recorded</FocusItem>
        <div className="ac-focus-actions">
          {letter("completion-statement", "Completion statement")}
          {letter("completion-confirmation", "Completion letter to client")}
        </div>
      </>
    );
    tool = <BankDetailsCard matter={matter} onAdd={onAddBankDetails} onVerify={onVerifyBankDetails} />;
  } else if (idx === 10) {
    const sd = sdltInfo(matter);
    body = (
      <>
        {sd && <FocusItem ok={sd.filed} action="Documents" onAction={() => setActiveTab("documents")}>SDLT return filed (due {formatDate(sd.deadline)})</FocusItem>}
        <FocusItem ok={openUndertakings === 0} action="Undertakings" onAction={() => setActiveTab("undertakings")}>Undertakings discharged ({openUndertakings} outstanding)</FocusItem>
        <FocusItem ok={openTasks === 0} action="Tasks" onAction={() => setActiveTab("tasks")}>Tasks finished ({openTasks} open)</FocusItem>
        <div className="ac-focus-actions">{letter("completion-confirmation", "Completion letter to client")}</div>
      </>
    );
  } else {
    body = <div style={{ fontSize: 12.5, color: "var(--slate)" }}>This file is closed.</div>;
  }

  return (
    <>
      <div className="ac-card ac-focus" id="stage-focus">
        <h3><ChevronRight size={12} /> Now: {stage.name}</h3>
        <div className="ac-focus-hint">{stage.hint}</div>
        {body}
      </div>
      {tool}
      {idx > PRE_EXCHANGE_REVIEW_INDEX && idx < CLOSED_INDEX && !matter.preCompletionReview.confirmedBy && (
        <div className="ac-card" style={{ marginBottom: 18 }}>
          <h3>Pre-exchange review — not confirmed</h3>
          <PreExchangeReview matter={matter} {...reviewProps} />
        </div>
      )}
    </>
  );
}

/**
 * The "Now" box for departments without their own stage checklist yet:
 * the basics every file needs, and what's open on it.
 */
function GeneralStageFocus({ matter, stage, setActiveTab, onEdit }) {
  const stages = stagesOf(matter);
  const idx = matter.currentStageIndex;
  const next = stages[idx + 1];
  const openTasks = matter.tasks.filter((t) => t.status === "Open").length;
  const overdue = matter.tasks.filter((t) => t.status === "Open" && isOverdue(t.dueDate)).length;
  const openUndertakings = matter.undertakings.filter((u) => u.status === "Outstanding").length;
  return (
    <div className="ac-card ac-focus" id="stage-focus">
      <h3><ChevronRight size={12} /> Now: {stage.name}</h3>
      {idx <= 1 && (
        <>
          <FocusItem ok={!!matter.clientDetails.address && !!matter.clientDetails.salutation} action="Add" onAction={() => onEdit("client")}>Client's address and how letters start</FocusItem>
          <FocusItem ok={!!matter.clientDetails.email || !!matter.clientDetails.phone} action="Add" onAction={() => onEdit("client")}>Client's email or phone</FocusItem>
          <FocusItem ok={!!matter.feeEarnerId} action="Assign" onAction={() => onEdit("team")}>Fee earner assigned</FocusItem>
        </>
      )}
      <FocusItem ok={overdue === 0} action="Tasks" onAction={() => setActiveTab("tasks")}>
        {openTasks ? `${openTasks} open task${openTasks === 1 ? "" : "s"}${overdue ? `, ${overdue} overdue` : ""}` : "No open tasks"}
      </FocusItem>
      {openUndertakings > 0 && <FocusItem ok={false} action="Undertakings" onAction={() => setActiveTab("undertakings")}>{openUndertakings} undertaking{openUndertakings === 1 ? "" : "s"} outstanding</FocusItem>}
      {(() => {
        const next = matter.deadlines.filter((d) => d.status === "open").sort((a, b) => a.dueDate.localeCompare(b.dueDate))[0];
        return next
          ? <FocusItem ok={urgency(next) === "upcoming"} action="Diary" onAction={() => setActiveTab("diary")}>Next in diary: {next.title} — {formatDate(next.dueDate)}</FocusItem>
          : <FocusItem ok={false} action="Diary" onAction={() => setActiveTab("diary")}>No hearings or deadlines in the diary</FocusItem>;
      })()}
      {next && <div className="ac-focus-hint" style={{ marginTop: 10, marginBottom: 0 }}>Next stage: {next.name}</div>}
    </div>
  );
}

/** Searches / enquiries / mortgage progress and whether the file is ready to exchange. */
function Workstreams({ matter }) {
  return (
    <>
              {(() => {
                const w = workstreamStatus(matter);
                const rows = w.sale
                  ? [["Buyer's enquiries", w.enquiries], ["Mortgage redemption", w.redemption]]
                  : [["Searches", w.searches], ["Enquiries", w.enquiries], ["Mortgage", w.mortgage]];
                const label = { ready: "Ready", progress: "In progress", pending: "Not started", blocked: "Blocked", "n/a": "Not required" };
                const cls = { ready: "closed", progress: "progress", pending: "setup", blocked: "issue", "n/a": "setup" };
                return (
                  <>
                    {rows.map(([name, status]) => {
                      const isMortgageConflict = name === "Mortgage" && status === "blocked";
                      return (
                        <div key={name}>
                          <div className="ac-kv">
                            <span className="k">{name}</span>
                            <span className={`ac-pill ac-pill--${cls[status]}`}>{isMortgageConflict ? "Expires too soon" : label[status]}</span>
                          </div>
                          {name === "Mortgage" && w.mortgageExpiry && (
                            <div style={{ fontSize: 11, color: isMortgageConflict ? "#8a3b1f" : "var(--slate-light)", textAlign: "right", marginTop: -6, marginBottom: 6 }}>
                              Offer expires {formatDate(w.mortgageExpiry)}
                            </div>
                          )}
                        </div>
                      );
                    })}
                    <div style={{
                      marginTop: 10, padding: "8px 10px", borderRadius: 3, fontSize: 12.5, fontWeight: 600, textAlign: "center",
                      background: w.readyToExchange ? "var(--success-bg)" : "var(--paper)", color: w.readyToExchange ? "var(--success)" : "var(--slate)",
                    }}>
                      {w.readyToExchange ? "✓ Ready to exchange" : "Not yet ready to exchange"}
                    </div>
                  </>
                );
              })()}
    </>
  );
}

/** The pre-exchange checklist and sign-off. */
function PreExchangeReview({ matter, onToggleChecklistItem, onConfirmReview, onResetReview, onSaveField }) {
  return (
    <>
              {matter.preCompletionReview.confirmedBy ? (
                <div>
                  <div style={{ background: "var(--success-bg)", color: "var(--success)", borderRadius: 3, padding: "9px 10px", fontSize: 12.5, fontWeight: 600, display: "flex", alignItems: "center", gap: 6, marginBottom: 10 }}>
                    <Check size={13} /> Reviewed by {matter.preCompletionReview.confirmedBy} on {formatDate(matter.preCompletionReview.confirmedDate)}
                  </div>
                  <button className="ac-tablebtn" onClick={onResetReview}>Something changed — reset review</button>
                </div>
              ) : (
                <>
                  <p style={{ fontSize: 11.5, color: "var(--slate)", marginTop: 0, marginBottom: 10 }}>
                    Check the file over before exchange — this is the point contracts become legally binding. Confirming this signs off that it's ready to proceed.
                  </p>
                  {preExchangeChecklist(matter).map((item) => (
                    <label key={item} style={{ display: "flex", alignItems: "flex-start", gap: 8, fontSize: 12.5, fontWeight: 400, color: "var(--ink-soft)", padding: "5px 0", lineHeight: 1.4, cursor: "pointer" }}>
                      <input
                        type="checkbox"
                        checked={matter.preCompletionReview.checkedItems.includes(item)}
                        onChange={() => onToggleChecklistItem(item)}
                        style={{ width: "auto", marginTop: 2, flexShrink: 0 }}
                      />
                      {item}
                    </label>
                  ))}
                  <div style={{ fontSize: 11, color: "var(--slate-light)", margin: "8px 0 10px" }}>
                    {preExchangeChecklist(matter).filter((i) => matter.preCompletionReview.checkedItems.includes(i)).length} of {preExchangeChecklist(matter).length} checked
                  </div>
                  {matter.type === "Purchase" && (
                    <div className="ac-kv" style={{ marginBottom: 10 }}>
                      <span className="k">Deposit received</span>
                      {matter.money.depositReceivedDate
                        ? <span className="v mono">{formatDate(matter.money.depositReceivedDate)}</span>
                        : <button className="ac-tablebtn" onClick={() => onSaveField({ depositReceivedDate: todayISO() })}>Mark received today</button>}
                    </div>
                  )}
                  <button
                    className="ac-submit"
                    style={{ marginTop: 0 }}
                    disabled={!preExchangeChecklist(matter).every((i) => matter.preCompletionReview.checkedItems.includes(i))}
                    onClick={onConfirmReview}
                  >
                    <Check size={14} /> Confirm reviewed &amp; ready to exchange
                  </button>
                </>
              )}
    </>
  );
}

function MatterDetail({ matter, allMatters, settings, onImportOutlook, onOpenSettings, onBack, onSetStage, onDecideStageRequest, onWithdrawStageRequest, currentUserId, onLoadStandardTasks, users, onUpdateTask, onEditItem, onDeleteItem, activeTab, setActiveTab, onAddDoc, onAttachFile, onOpenFile, onReportOnTitle, onGenerateDocument, onAddBankDetails, onVerifyBankDetails, onAddEmail, onAddNote, onEdit, onAddEnquiry, onLoadStandardEnquiries, onSetEnquiryStatus, onLogEnquiryReply, onAddEnquiryComment, onMatchEmail, onEmailEnquiries, onAddSearch, onLoadStandardSearches, onUpdateSearch, onAddUndertaking, onDischargeUndertaking, onAddTask, onCompleteTask, onReopenTask, onToggleChecklistItem, onConfirmReview, onResetReview, staleDays, onOpenLinked, onSaveField, saveState, onMatterChanged, onOpenClient }) {
  const [notesDraft, setNotesDraft] = useState(matter.notes || "");
  const [tasksMineOnly, setTasksMineOnly] = useState(false);
  const conv = isConveyancing(matter);
  // Conveyancing-only tabs don't exist on other departments' matters.
  useEffect(() => {
    if (!conv && ["money", "enquiries", "searches"].includes(activeTab)) setActiveTab("overview");
  }, [conv, activeTab]);
  useEffect(() => setNotesDraft(matter.notes || ""), [matter.id]);

  return (
    <div>
      <div className="ac-detail-head">
        <button className="ac-backlink" onClick={onBack}><ArrowLeft size={14} /> Back to matters</button>
        <div className="ac-detail-top">
          <div>
            <div className="ac-detail-ref">N° {matter.reference}</div>
            <h2 className="ac-detail-addr">{matter.address}</h2>
            <div className="ac-detail-meta">
              {!isConveyancing(matter) && <DeptTag department={matter.department} />}
              <TypeTag type={matter.type} department={matter.department} />
              <StagePill idx={matter.currentStageIndex} matter={matter} />
              {conv && <span className="ac-detail-price"><PoundSterling size={11} style={{ verticalAlign: -1 }} /> {formatMoney(matter.price)}</span>}
              <span style={{ fontSize: 12.5, color: "var(--slate)" }}>Client: <strong style={{ color: "var(--ink)" }}>{matter.client}</strong></span>
            </div>
            {matter.linkedMatters.length > 0 && (
              <div className="ac-linked-bar">
                <span><Link2 size={12} style={{ verticalAlign: -2 }} /> Linked:</span>
                {matter.linkedMatters.map((l) => (
                  <button key={l.id} type="button" className="ac-linked-chip" onClick={() => onOpenLinked(l.id)} title={`Open ${l.reference} — ${l.address}`}>
                    <TypeTag type={l.type} />
                    <span className="addr">{l.address}</span>
                    <ChevronRight size={12} />
                  </button>
                ))}
              </div>
            )}
          </div>
          <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
            <div className="ac-savebadge">{saveState === "saving" ? "Saving…" : saveState === "saved" ? <><Check size={12} /> Saved</> : ""}</div>
            <button className="ac-addbtn" onClick={() => onEdit()}><FileSignature size={13} /> Edit all details</button>
          </div>
        </div>
        <ConfidentialBanner matter={matter} />
        <div className="ac-tabs">
          {[
            ["overview", <><Clock size={13} /> Overview</>],
            ["diary", <><Calendar size={13} /> Diary ({matter.deadlines.filter((d) => d.status === "open").length})</>],
            ["time", <><Clock size={13} /> Time &amp; billing</>],
            ...(conv ? [
              ["money", <><PoundSterling size={13} /> Money</>],
              ["enquiries", <><FileSearch size={13} /> {matter.type === "Sale" ? "Buyer's enquiries" : "Enquiries"} ({matter.enquiries.length})</>],
              // The buyer orders searches, so a sale only shows the tab if searches have been logged on it.
              ...(matter.type !== "Sale" || matter.searches.length ? [["searches", <><ShieldCheck size={13} /> Searches ({matter.searches.length})</>]] : []),
            ] : []),
            ...(isProbate(matter) ? [["estate", <><Landmark size={13} /> Estate</>]] : []),
            ...(matter.department === "family" && matter.type === "Financial settlement" ? [["assets", <><Scale size={13} /> Assets ({(matter.familyAssets || []).length})</>]] : []),
            ...(matter.lists || []).map((l) => [`list:${l.key}`, <>{listIcon(l.icon)} {l.title} ({l.items.length})</>]),
            ["undertakings", <><Gavel size={13} /> Undertakings ({matter.undertakings.length})</>],
            ["tasks", <><ListChecks size={13} /> Tasks ({matter.tasks.filter((t) => t.status === "Open").length})</>],
            ["documents", <><FileText size={13} /> Documents ({matter.documents.length})</>],
            ["emails", <><Mail size={13} /> Emails ({matter.emails.length})</>],
          ].map(([k, label]) => (
            <button key={k} className={`ac-tab ${activeTab === k ? "active" : ""}`} onClick={() => setActiveTab(k)} style={{ display: "flex", alignItems: "center", gap: 5, whiteSpace: "nowrap" }}>{label}</button>
          ))}
        </div>
      </div>

      {activeTab === "overview" && (
        <div className="ac-detail-body">
          {matter.pendingStageRequest && (
            <StageRequestBanner
              matter={matter}
              currentUserId={currentUserId}
              onDecide={onDecideStageRequest}
              onWithdraw={onWithdrawStageRequest}
            />
          )}
          <StageTimeline matter={matter} onSetStage={onSetStage} />
          <div className="ac-col-main">
            {(() => {
              const attention = needsAttention(matter, staleDays);
              const sdlt = sdltInfo(matter);
              if (attention.length === 0 && !sdlt) return null;
              return (
                <div className="ac-card" style={{ borderColor: attention.length ? "#e2a06a" : "var(--line)", background: attention.length ? "#fdf1ea" : "var(--card)" }}>
                  <h3><AlertTriangle size={12} /> Needs attention</h3>
                  {attention.map((r, i) => {
                    const action = attentionAction(r, matter);
                    const go = () => {
                      if (action.tab) setActiveTab(action.tab);
                      else if (action.edit) onEdit(action.edit);
                      else if (action.note) onAddNote();
                      else if (action.scroll) document.getElementById(action.scroll)?.scrollIntoView({ behavior: "smooth", block: "start" });
                    };
                    return (
                      <div key={i} className="ac-attn-row" style={{ borderBottom: i < attention.length - 1 || sdlt ? "1px dashed var(--line)" : "none" }}>
                        <span>⚠ {r}</span>
                        {action.label && <button type="button" className="ac-linkbtn small" onClick={go}>{action.label} →</button>}
                      </div>
                    );
                  })}
                  {sdlt && (
                    <div style={{ fontSize: 12.5, color: sdlt.overdue ? "#8a3b1f" : sdlt.dueSoon ? "#8a3b1f" : "var(--ink-soft)", padding: "5px 0" }}>
                      {sdlt.filed ? `SDLT return filed (deadline was ${formatDate(sdlt.deadline)})` : sdlt.overdue ? `⚠ SDLT return is overdue — was due ${formatDate(sdlt.deadline)}` : sdlt.dueSoon ? `⚠ SDLT return due ${formatDate(sdlt.deadline)} — ${sdlt.daysLeft} day${sdlt.daysLeft === 1 ? "" : "s"} left` : `SDLT return due ${formatDate(sdlt.deadline)}`}
                    </div>
                  )}
                </div>
              );
            })()}

            {matter.linkedMatters.length > 0 && (
              <div className="ac-card">
                <h3><Link2 size={12} /> Chain</h3>
                <CardEdit onClick={() => onEdit("chain")} />
                {matter.linkedMatters.map((linked) => {
                  const lid = linked.id;
                  const dateMismatch = matter.keyDates.targetCompletion && linked.targetCompletion && matter.keyDates.targetCompletion !== linked.targetCompletion;
                  return (
                    <div key={lid} style={{ padding: "9px 0", borderBottom: "1px dashed var(--line)" }}>
                      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline" }}>
                        <button onClick={() => onOpenLinked(lid)} style={{ background: "none", border: "none", padding: 0, fontWeight: 600, fontSize: 13, color: "var(--ink)", cursor: "pointer", textAlign: "left" }}>{linked.address}</button>
                        <StagePill idx={linked.currentStageIndex} matter={matter} />
                      </div>
                      <div style={{ fontSize: 11.5, color: "var(--slate)", marginTop: 2 }}>{linked.reference} · {linked.client} · target completion {formatDate(linked.targetCompletion)}</div>
                      {dateMismatch && <div style={{ fontSize: 11.5, color: "#8a3b1f", marginTop: 3 }}>⚠ Target completion dates don't match across the chain — align before exchange.</div>}
                    </div>
                  );
                })}
              </div>
            )}

            {isProbate(matter) && <EstateSummaryCard matter={matter} onOpenEstate={() => setActiveTab("estate")} />}
            {matter.type === "Divorce" && matter.department === "family" && <DivorceDatesCard matter={matter} />}
            <InsightCards matter={matter} />
            <DetailsCard matter={matter} onChanged={onMatterChanged} />
            {matter.department === "family" && <ChildrenCard matter={matter} onChanged={onMatterChanged} />}

            <div className="ac-card">
              <h3><Users size={12} /> Client</h3>
              <CardEdit onClick={() => onEdit("client")} />
              <div className="ac-kv"><span className="k">Name</span><span className="v">{matter.client}</span></div>
              <div className="ac-kv"><span className="k">Correspondence address</span><span className="v" style={{ whiteSpace: "pre-line", textAlign: "right" }}>{matter.clientDetails.address || "—"}</span></div>
              <div className="ac-kv"><span className="k">Email</span><span className="v mono">{matter.clientDetails.email || "—"}</span></div>
              <div className="ac-kv"><span className="k">Phone</span><span className="v mono">{matter.clientDetails.phone || "—"}</span></div>
              <div className="ac-kv"><span className="k">Letters start</span><span className="v">{matter.clientDetails.salutation ? `Dear ${matter.clientDetails.salutation}` : "—"}</span></div>
            </div>

            <MatterClientsCard matter={matter} users={users} onChanged={onMatterChanged} onOpenClient={onOpenClient} />

            {isPrivateClient(matter) && <SafeCustodyCard matter={matter} onChanged={onMatterChanged} />}

            {conv && <PropertyViewCard key={matter.id} address={matter.address} />}

            {conv && <div className="ac-card">
              <h3><Building2 size={12} /> Property &amp; title</h3>
              <CardEdit onClick={() => onEdit("property")} />
              <div className="ac-kv"><span className="k">Tenure</span><span className="v">{matter.property.tenure || "—"}</span></div>
              <div className="ac-kv"><span className="k">Title number</span><span className="v mono">{matter.property.titleNumber || "—"}</span></div>
              <div className="ac-kv"><span className="k">Registered owner</span><span className="v">{matter.property.registeredProprietor || "—"}</span></div>
              {isLeasehold(matter.property.tenure) && (
                <>
                  <div className="ac-kv"><span className="k">Lease term</span><span className="v">{matter.property.leaseTerm || "—"}{matter.property.leaseYearsRemaining !== "" ? ` (${matter.property.leaseYearsRemaining} years left)` : ""}</span></div>
                  <div className="ac-kv"><span className="k">Ground rent</span><span className="v">{matter.property.groundRent || "—"}</span></div>
                  <div className="ac-kv"><span className="k">Service charge</span><span className="v">{matter.property.serviceCharge || "—"}</span></div>
                </>
              )}
            </div>}

            <div className="ac-card">
              <h3><Users size={12} /> Parties &amp; team</h3>
              <CardEdit onClick={() => onEdit("team")} />
              <div className="ac-kv"><span className="k">Fee earner</span><span className="v">{matter.feeEarner || "—"}</span></div>
              <div className="ac-kv"><span className="k">Supervisor</span><span className="v">{matter.supervisor || "—"}</span></div>
              <div className="ac-kv"><span className="k">Other side's solicitor</span><span className="v">{matter.parties.otherSideSolicitor || "—"}</span></div>
              <div className="ac-kv"><span className="k">Their email</span><span className="v mono">{matter.parties.otherSideSolicitorEmail || "—"}</span></div>
              {conv && <div className="ac-kv"><span className="k">Estate agent</span><span className="v">{matter.parties.estateAgent || "—"}</span></div>}
              {conv && <div className="ac-kv"><span className="k">Lender</span><span className="v">{matter.parties.lender || "—"}</span></div>}
            </div>

            <PartiesCard matter={matter} onChanged={onMatterChanged} onDelete={(p) => onDeleteItem("parties", p, `${p.role.toLowerCase()} “${p.name}”`)} />

            <div className="ac-card">
              <h3><Calendar size={12} /> Key dates</h3>
              {conv && <CardEdit onClick={() => onEdit("dates")} />}
              <div className="ac-kv"><span className="k">Instructed</span><span className="v mono">{formatDate(matter.keyDates.instructed)}</span></div>
              {conv && <>
              <div className="ac-kv"><span className="k">Target exchange</span><span className="v mono">{formatDate(matter.keyDates.targetExchange)}</span></div>
              <div className="ac-kv"><span className="k">Actual exchange</span><span className="v mono">{formatDate(matter.keyDates.actualExchange)}</span></div>
              <div className="ac-kv"><span className="k">Target completion</span><span className="v mono">{formatDate(matter.keyDates.targetCompletion)}</span></div>
              <div className="ac-kv"><span className="k">Actual completion</span><span className="v mono">{formatDate(matter.keyDates.actualCompletion)}</span></div>
              {matter.keyDates.os1PriorityExpiry && (
                <div className="ac-kv"><span className="k">OS1 priority expires</span><span className="v mono">{formatDate(matter.keyDates.os1PriorityExpiry)}</span></div>
              )}
              {(matter.type === "Purchase" || matter.type === "Remortgage") && (() => {
                const mtg = mortgageExpiryInfo(matter);
                const warn = mtg && (mtg.conflict || mtg.expired || mtg.expiringSoon);
                return (
                  <div className="ac-kv" style={warn ? { background: "#fdf1ea", margin: "0 -18px", padding: "6px 18px" } : {}}>
                    <span className="k" style={warn ? { color: "#8a3b1f", fontWeight: 600, display: "flex", alignItems: "center", gap: 4 } : {}}>
                      {warn && <AlertTriangle size={11} />} Mortgage offer expiry
                    </span>
                    <span className="v mono" style={warn ? { color: "#8a3b1f", fontWeight: 700 } : {}}>{formatDate(matter.keyDates.mortgageOfferExpiry)}</span>
                  </div>
                );
              })()}
              </>}
            </div>

            <div className="ac-card">
              <h3><StickyNote size={12} /> File notes</h3>
              <DictTextarea
                className="ac-notes-box"
                style={{ width: "100%", border: "1px solid var(--line)", borderRadius: 6, padding: 10, background: "var(--card)", minHeight: 90, outline: "none" }}
                value={notesDraft}
                onChange={(e) => setNotesDraft(e.target.value)}
                onBlur={() => { if (notesDraft !== (matter.notes || "")) onSaveField({ notes: notesDraft }); }}
                placeholder="Attendance notes, chain details, anything the next fee-earner should know…"
              />
            </div>

            <div className="ac-card">
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 12 }}>
                <h3 style={{ margin: 0 }}><Clock size={12} /> Activity</h3>
                <button className="ac-addbtn" onClick={onAddNote}><Plus size={12} /> Log update</button>
              </div>
              {matter.activity.slice(0, 10).map((a) => (
                <div key={a.id} className="ac-activity-item">
                  <div className="ac-activity-dot" style={a.type === "note" ? { background: "var(--success)" } : a.type === "edit" ? { background: "var(--slate-light)" } : {}} />
                  <div>
                    <div className="ac-activity-text">{a.text}</div>
                    <div className="ac-activity-date">{formatDate(a.date)}</div>
                  </div>
                </div>
              ))}
            </div>
          </div>

          <div className="ac-col-side">
            <StageFocus
              matter={matter}
              setActiveTab={setActiveTab}
              onEdit={onEdit}
              onAddNote={onAddNote}
              onGenerateDocument={onGenerateDocument}
              onReportOnTitle={onReportOnTitle}
              onAddBankDetails={onAddBankDetails}
              onVerifyBankDetails={onVerifyBankDetails}
              reviewProps={{ onToggleChecklistItem, onConfirmReview, onResetReview, onSaveField }}
            />
            {conv && <DocumentsCard matter={matter} onGenerate={onGenerateDocument} onReportOnTitle={onReportOnTitle} />}
          </div>
        </div>
      )}

      {activeTab === "time" && (
        <TimeTab matter={matter} currentUserId={currentUserId} onChanged={onMatterChanged} onEditBilling={() => onEdit("billing")} />
      )}

      {activeTab === "diary" && (
        <DiaryTab matter={matter} onChanged={onMatterChanged} onDelete={(d) => onDeleteItem("deadlines", d, `diary entry “${d.title}”`)} />
      )}

      {activeTab === "money" && (
        <MoneyTab
          matter={matter}
          onEdit={onEdit}
          onSaveField={onSaveField}
          onGenerateDocument={onGenerateDocument}
          onAddBankDetails={onAddBankDetails}
          onVerifyBankDetails={onVerifyBankDetails}
        />
      )}

      {activeTab === "enquiries" && (
        <div className="ac-detail-body" style={{ gridTemplateColumns: "1fr" }}>
          <div className="ac-col-main">
            <div className="ac-section-head">
              <h2>{matter.type === "Sale" ? "Buyer's enquiries" : "Pre-contract enquiries"}</h2>
              <div style={{ display: "flex", gap: 8 }}>
                {/* The standard template is for raising enquiries as the buyer's solicitor; on a sale they arrive from the buyer. */}
                {matter.type !== "Sale" && <button className="ac-addbtn" onClick={onLoadStandardEnquiries}><FileSearch size={13} /> Use standard template</button>}
                <button className="ac-addbtn" onClick={onAddEnquiry}><Plus size={13} /> {matter.type === "Sale" ? "Log an enquiry received" : "Add enquiry"}</button>
                <button
                  className="ac-addbtn"
                  style={{ background: "var(--brass)" }}
                  onClick={onEmailEnquiries}
                  disabled={!matter.enquiries.some((q) => q.status === "Outstanding")}
                >
                  <Send size={13} /> {matter.type === "Sale" ? "Email replies to the buyer's solicitors" : "Email raised enquiries to other side"}
                </button>
              </div>
            </div>

            {matter.enquiries.length === 0 && <p style={{ color: "var(--slate)", fontSize: 13 }}>No enquiries raised yet.</p>}

            {matter.enquiries.length > 0 && (
              <div className="ac-enq-summary">
                {ENQUIRY_STATUSES.map((st) => (
                  <span key={st.value}><span className={`ac-pill ac-pill--${st.pill}`}>{st.label}</span> {matter.enquiries.filter((q) => q.status === st.value).length}</span>
                ))}
              </div>
            )}
            {matter.enquiries.map((q) => (
              <EnquiryCard
                key={q.id}
                enquiry={q}
                incomingEmails={matter.emails.filter((e) => e.direction === "in")}
                onSetStatus={(status) => onSetEnquiryStatus(q.id, status)}
                onLogReply={(payload) => onLogEnquiryReply(q.id, payload)}
                onAddComment={(comment) => onAddEnquiryComment(q.id, comment)}
                onEdit={() => onEditItem("enquiries", q)}
                onDelete={() => onDeleteItem("enquiries", q, `enquiry ${q.number} with its replies and comments`)}
              />
            ))}
            {!matter.parties.otherSideSolicitorEmail && matter.enquiries.length > 0 && (
              <p style={{ fontSize: 11.5, color: "var(--slate)", marginTop: 10 }}>
                No email address is on file for the other side's solicitor — add one via "Edit details" before emailing enquiries.
              </p>
            )}
          </div>
        </div>
      )}

      {activeTab === "searches" && (
        <div className="ac-detail-body" style={{ gridTemplateColumns: "1fr" }}>
          <div className="ac-col-main">
            <div className="ac-section-head">
              <h2>Searches</h2>
              <div style={{ display: "flex", gap: 8 }}>
                <button className="ac-addbtn" onClick={onLoadStandardSearches}><ShieldCheck size={13} /> Use standard template</button>
                <button className="ac-addbtn" onClick={onAddSearch}><Plus size={13} /> Add search</button>
              </div>
            </div>

            {matter.searches.length > 0 && (
              <div style={{ display: "flex", gap: 8, marginBottom: 14, flexWrap: "wrap" }}>
                {["ordered", "overdue", "received", "issue"].map((phase) => {
                  const n = matter.searches.filter((s) => searchStatus(s) === phase).length;
                  if (!n) return null;
                  return <span key={phase} className={`ac-pill ac-pill--${phase === "ordered" ? "setup" : phase === "overdue" ? "critical" : phase === "received" ? "closed" : "issue"}`}>{n} {SEARCH_STATUS_LABEL[phase].toLowerCase()}</span>;
                })}
              </div>
            )}

            {matter.searches.length === 0 && <p style={{ color: "var(--slate)", fontSize: 13 }}>No searches ordered yet.</p>}

            {matter.searches.length > 0 && (
              <table className="ac-table">
                <thead>
                  <tr>
                    <th>Search</th>
                    <th style={{ width: 100 }}>Ordered</th>
                    <th style={{ width: 100 }}>Expected</th>
                    <th style={{ width: 100 }}>Received</th>
                    <th style={{ width: 120 }}>Status</th>
                    <th style={{ width: 130 }}></th>
                  </tr>
                </thead>
                <tbody>
                  {matter.searches.map((s) => {
                    const st = searchStatus(s);
                    return (
                      <React.Fragment key={s.id}>
                        <tr className={st === "issue" ? "ac-row-issue" : ""}>
                          <td>{s.type}</td>
                          <td className="mono">{formatDate(s.dateOrdered)}</td>
                          <td className="mono">{formatDate(s.expectedReturn)}</td>
                          <td className="mono">{formatDate(s.dateReceived)}</td>
                          <td><span className={`ac-pill ac-pill--${st === "ordered" ? "setup" : st === "overdue" ? "critical" : st === "received" ? "closed" : "issue"}`}>{SEARCH_STATUS_LABEL[st]}</span></td>
                          <td style={{ whiteSpace: "nowrap" }}>
                            <button className="ac-tablebtn" onClick={() => onUpdateSearch(s)}>Update</button>
                            <RowActions onDelete={() => onDeleteItem("searches", s, `the ${s.type}`)} />
                          </td>
                        </tr>
                        {s.issue && s.issueNotes && (
                          <tr className="ac-row-issue">
                            <td colSpan={6} style={{ fontSize: 12, color: "#8a3b1f", paddingTop: 0 }}>⚠ {s.issueNotes}</td>
                          </tr>
                        )}
                      </React.Fragment>
                    );
                  })}
                </tbody>
              </table>
            )}
          </div>
        </div>
      )}

      {activeTab === "undertakings" && (
        <div className="ac-detail-body" style={{ gridTemplateColumns: "1fr" }}>
          <div className="ac-col-main">
            <div className="ac-section-head">
              <h2>Undertakings</h2>
              <button className="ac-addbtn" onClick={onAddUndertaking}><Plus size={13} /> Add undertaking</button>
            </div>
            <p style={{ fontSize: 11.5, color: "var(--slate)", marginTop: -8, marginBottom: 14 }}>
              A breach of an undertaking is a professional conduct matter — keep this list current and don't close the file with anything still outstanding here.
            </p>

            {matter.undertakings.length === 0 && <p style={{ color: "var(--slate)", fontSize: 13 }}>No undertakings on this file.</p>}

            {matter.undertakings.length > 0 && (
              <table className="ac-table">
                <thead>
                  <tr>
                    <th style={{ width: 90 }}>Direction</th>
                    <th>Description</th>
                    <th style={{ width: 140 }}>Party</th>
                    <th style={{ width: 100 }}>Given</th>
                    <th style={{ width: 120 }}>Status</th>
                    <th style={{ width: 80 }}></th>
                  </tr>
                </thead>
                <tbody>
                  {matter.undertakings.map((u) => (
                    <tr key={u.id} className={u.status === "Outstanding" ? "ac-row-issue" : ""}>
                      <td><span className="ac-typetag">{u.direction === "given" ? "Given" : "Received"}</span></td>
                      <td>{u.description}</td>
                      <td>{u.party}</td>
                      <td className="mono">{formatDate(u.dateGiven)}</td>
                      <td><span className={`ac-pill ac-pill--${u.status === "Discharged" ? "closed" : "issue"}`}>{u.status}</span></td>
                      <td style={{ whiteSpace: "nowrap" }}>
                        {u.status === "Outstanding" && <button className="ac-tablebtn" onClick={() => onDischargeUndertaking(u)}>Discharge</button>}
                        <RowActions onEdit={() => onEditItem("undertakings", u)} onDelete={() => onDeleteItem("undertakings", u, `the undertaking “${u.description}”`)} />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        </div>
      )}

      {activeTab === "tasks" && (
        <div className="ac-detail-body" style={{ gridTemplateColumns: "1fr" }}>
          <div className="ac-col-main">
            <div className="ac-section-head">
              <h2>Tasks &amp; reminders</h2>
              <div style={{ display: "flex", gap: 8 }}>
                {(conv || STANDARD_TASKS[matter.type]) && <button className="ac-addbtn" onClick={onLoadStandardTasks}><ListChecks size={13} /> Use standard tasks</button>}
                <button className="ac-addbtn" onClick={onAddTask}><Plus size={13} /> Add task</button>
              </div>
            </div>

            {matter.tasks.filter((t) => t.status === "Open").length === 0 && matter.tasks.filter((t) => t.status === "Done").length === 0 && (
              <p style={{ color: "var(--slate)", fontSize: 13 }}>No tasks on this file.</p>
            )}

            {matter.tasks.some((t) => t.status === "Open") && (
              <div className="ac-filters" style={{ marginBottom: 10 }}>
                <button className={`ac-chip ${!tasksMineOnly ? "active" : ""}`} onClick={() => setTasksMineOnly(false)}>Everyone's</button>
                <button className={`ac-chip ${tasksMineOnly ? "active" : ""}`} onClick={() => setTasksMineOnly(true)}>
                  Mine ({matter.tasks.filter((t) => t.status === "Open" && t.assignedTo === currentUserId).length})
                </button>
              </div>
            )}
            {matter.tasks.filter((t) => t.status === "Open").length > 0 && (
              <>
                {matter.tasks
                  .filter((t) => t.status === "Open" && (!tasksMineOnly || t.assignedTo === currentUserId))
                  .sort((a, b) => (a.dueDate || "9999").localeCompare(b.dueDate || "9999"))
                  .map((t) => {
                  const overdue = isOverdue(t.dueDate);
                  return (
                    <div key={t.id} className={`ac-doc-row ${overdue ? "ac-row-issue" : ""}`} style={{ background: overdue ? "#fdf1ea" : "var(--card)", flexWrap: "wrap" }}>
                      <div className="ac-doc-icon" style={overdue ? { background: "#f6ddd0", color: "#8a3b1f" } : {}}><ListChecks size={16} /></div>
                      <div style={{ flex: 1, minWidth: 200 }}>
                        <div className="ac-doc-name">{t.description}</div>
                        <div className="ac-doc-meta" style={overdue ? { color: "#8a3b1f", fontWeight: 600 } : {}}>{t.dueDate ? `${overdue ? "Overdue — was due" : "Due"} ${formatDate(t.dueDate)}` : "No due date"}</div>
                      </div>
                      <div className="ac-task-controls">
                        <AssigneeSelect compact matter={matter} users={users} value={t.assignedTo} onChange={(v) => onUpdateTask(t.id, { assignedTo: v || null })} />
                        <input type="date" className="ac-tablebtn" value={t.dueDate ? String(t.dueDate).slice(0, 10) : ""} title="Due date"
                          onChange={(e) => onUpdateTask(t.id, { dueDate: e.target.value || null })} />
                        <button className="ac-tablebtn" onClick={() => onCompleteTask(t.id)}>Mark done</button>
                        <RowActions onDelete={() => onDeleteItem("tasks", t, `the task “${t.description}”`)} />
                      </div>
                    </div>
                  );
                })}
                {tasksMineOnly && !matter.tasks.some((t) => t.status === "Open" && t.assignedTo === currentUserId) && (
                  <p style={{ color: "var(--slate)", fontSize: 13 }}>No open tasks on this file are assigned to you.</p>
                )}
              </>
            )}

            {matter.tasks.filter((t) => t.status === "Done").length > 0 && (
              <>
                <h3 style={{ fontSize: 11, textTransform: "uppercase", letterSpacing: "0.05em", color: "var(--slate)", margin: "20px 0 10px" }}>Completed</h3>
                {matter.tasks.filter((t) => t.status === "Done").map((t) => (
                  <div key={t.id} className="ac-doc-row" style={{ opacity: 0.7 }}>
                    <div className="ac-doc-icon" style={{ background: "var(--success-bg)", color: "var(--success)" }}><Check size={16} /></div>
                    <div style={{ flex: 1 }}>
                      <div className="ac-doc-name" style={{ textDecoration: "line-through" }}>{t.description}</div>
                      <div className="ac-doc-meta">Completed {formatDate(t.dateCompleted)}{t.assignedToName ? ` · ${t.assignedToName}` : ""}</div>
                    </div>
                    <button className="ac-tablebtn" onClick={() => onReopenTask(t.id)}>Reopen</button>
                    <RowActions onDelete={() => onDeleteItem("tasks", t, `the task “${t.description}”`)} />
                  </div>
                ))}
              </>
            )}
          </div>
        </div>
      )}

      {activeTab === "estate" && isProbate(matter) && <EstateTab matter={matter} onChanged={onMatterChanged} />}
      {activeTab === "assets" && matter.familyAssets && <AssetScheduleTab matter={matter} onChanged={onMatterChanged} />}
      {(matter.lists || []).filter((l) => activeTab === `list:${l.key}`).map((l) => <ListTab key={l.key} matter={matter} list={l} onChanged={onMatterChanged} />)}

      {activeTab === "documents" && (
        <DocumentsTab
          matter={matter}
          onChanged={onMatterChanged}
          onAddDoc={onAddDoc}
          onAttachFile={onAttachFile}
          onOpenFile={onOpenFile}
          onEdit={(d) => onEditItem("documents", d)}
          onDelete={(d) => onDeleteItem("documents", d, `document “${d.name}”${d.fileName ? " and its file" : ""}`)}
          RowActions={RowActions}
          fileAccept={DOC_FILE_EXTENSIONS.join(",")}
        />
      )}

      {activeTab === "emails" && (
        <div className="ac-detail-body" style={{ gridTemplateColumns: "1fr" }}>
          <div className="ac-col-main">
            <div className="ac-card" style={{ marginBottom: 18 }}>
              <h3><Plug size={12} /> Matter mailbox</h3>
              {settings.outlookConnected ? (
                <>
                  <div className="ac-kv"><span className="k">Outlook</span><span className="v" style={{ color: "var(--success)", display: "flex", alignItems: "center", gap: 5, justifyContent: "flex-end" }}><CheckCircle2 size={13} /> Connected</span></div>
                  <div className="ac-kv"><span className="k">Auto-filing</span><span className="v">{settings.autoFile ? "On" : "Off"}</span></div>
                  <MailboxAddress reference={matter.reference} domain={settings.domain} />
                  <button className="ac-addbtn" style={{ marginTop: 10, width: "100%", justifyContent: "center" }} onClick={onImportOutlook}>
                    <Download size={13} /> Import from Outlook
                  </button>
                  <p style={{ fontSize: 11, color: "var(--slate-light)", marginTop: 8, marginBottom: 0 }}>
                    Not connected yet — linking Microsoft 365 so matter emails are filed here automatically is a later step.
                  </p>
                </>
              ) : (
                <>
                  <p style={{ fontSize: 12.5, color: "var(--slate)", marginTop: 0 }}>
                    Connect Outlook to file emails to this matter automatically, either by CC'ing its dedicated address or with a "Save to matter" button inside Outlook itself.
                  </p>
                  <MailboxAddress reference={matter.reference} domain={settings.domain} />
                  <button className="ac-addbtn" style={{ marginTop: 10, width: "100%", justifyContent: "center" }} onClick={onOpenSettings}>
                    <Plug size={13} /> Connect Outlook in Settings
                  </button>
                </>
              )}
            </div>

            <div className="ac-section-head">
              <h2>Emails</h2>
              <button className="ac-addbtn" onClick={onAddEmail}><Plus size={13} /> Log email</button>
            </div>
            {matter.emails.length === 0 && <p style={{ color: "var(--slate)", fontSize: 13 }}>No emails logged yet.</p>}
            {matter.emails.map((e) => (
              <div key={e.id} className="ac-email-row">
                <div className={`ac-email-dir ${e.direction}`}>{e.direction === "in" ? "In" : "Out"}</div>
                <div style={{ flex: 1 }}>
                  <div className="ac-email-subject" style={{ display: "flex", justifyContent: "space-between", gap: 8 }}>
                    <span>{e.subject}</span>
                    <RowActions onEdit={() => onEditItem("emails", e)} onDelete={() => onDeleteItem("emails", e, `the email log “${e.subject}”`)} />
                  </div>
                  <div className="ac-email-meta">{e.direction === "in" ? `From ${e.from}` : `To ${e.to}`} · {formatDate(e.date)}</div>
                  <div className="ac-email-body">{e.body}</div>
                  {e.direction === "in" && matter.enquiries.length > 0 && (
                    <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginTop: 8, alignItems: "center" }}>
                      {matter.enquiries.some((q) => q.status === "Outstanding") && (
                        <button className="ac-tablebtn" onClick={() => onMatchEmail(e.id)}>
                          <FileSearch size={11} style={{ marginRight: 4, verticalAlign: -2 }} />Check for numbered replies
                        </button>
                      )}
                      <select
                        className="ac-tablebtn"
                        value=""
                        onChange={(ev) => {
                          if (!ev.target.value) return;
                          onLogEnquiryReply(ev.target.value, { emailId: e.id }).catch((err) => notify(err.message || "Couldn't log the reply."));
                        }}
                        title="Log this whole email as the reply to one enquiry"
                      >
                        <option value="">Log as reply to enquiry…</option>
                        {matter.enquiries.map((q) => (
                          <option key={q.id} value={q.id}>
                            {q.number}. {q.question.length > 60 ? `${q.question.slice(0, 60)}…` : q.question}{q.replies.some((r) => r.emailId === e.id) ? " (already logged)" : ""}
                          </option>
                        ))}
                      </select>
                    </div>
                  )}
                  {e.direction === "in" && (() => {
                    const linked = matter.enquiries.filter((q) => q.replies.some((r) => r.emailId === e.id));
                    return linked.length > 0 && (
                      <div style={{ fontSize: 11.5, color: "var(--success)", marginTop: 6 }}>
                        <Check size={11} style={{ verticalAlign: -2 }} /> Logged as reply to enquir{linked.length === 1 ? "y" : "ies"} {linked.map((q) => q.number).join(", ")}
                      </div>
                    );
                  })()}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

function MailboxAddress({ reference, domain }) {
  const [copied, setCopied] = useState(false);
  const address = `matters+${reference.toLowerCase()}@${domain}`;

  function copy() {
    try {
      navigator.clipboard.writeText(address);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch (e) {
      /* clipboard unavailable — address is still visible to copy by hand */
    }
  }

  return (
    <div style={{ display: "flex", alignItems: "center", gap: 8, marginTop: 8, background: "var(--paper)", border: "1px solid var(--line)", borderRadius: 6, padding: "7px 10px" }}>
      <span style={{ fontFamily: "var(--font-mono)", fontSize: 11.5, color: "var(--ink-soft)", flex: 1, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{address}</span>
      <button type="button" className="ac-tablebtn" onClick={copy} style={{ flexShrink: 0 }}>{copied ? "Copied" : <Copy size={11} />}</button>
    </div>
  );
}

/* ---------------------------------------------------------------------- */
/* New matter form                                                        */
/* ---------------------------------------------------------------------- */

function NewMatterForm({ onClose, onCreate, users, departments }) {
  const [f, setF] = useState({
    department: departments[0] || "conveyancing",
    address: "", client: "", type: areaOf(departments[0]).types[0], price: "",
    otherSideSolicitor: "", otherSideSolicitorEmail: "", estateAgent: "", lender: "",
    targetExchange: "", targetCompletion: "", feeEarnerId: "", supervisorId: "", mortgageOfferExpiry: "",
    clientDetails: { address: "", email: "", phone: "", salutation: "" },
    property: { tenure: "", titleNumber: "", registeredProprietor: "", leaseTerm: "", groundRent: "", serviceCharge: "" },
  });
  const [error, setError] = useState("");
  const [chosenClient, setChosenClient] = useState(null); // an existing client record, or null for a new client
  const [otherParties, setOtherParties] = useState([]);
  const [conflict, setConflict] = useState(null);
  const checkNames = [f.client.trim(), ...otherParties.map((p) => p.name.trim()).filter(Boolean)];
  const excludeIds = chosenClient ? [chosenClient.id] : [];

  function pickClient(c) {
    setChosenClient(c);
    setF((prev) => ({ ...prev, client: c.name, clientDetails: { address: c.address, email: c.email, phone: c.phone, salutation: c.salutation } }));
  }
  const setParty = (i, patch) => setOtherParties((prev) => prev.map((p, j) => (j === i ? { ...p, ...patch } : p)));
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });
  const setIn = (group, k) => (e) => setF((prev) => ({ ...prev, [group]: { ...prev[group], [k]: e.target.value } }));
  const conv = f.department === "conveyancing";
  const staff = users.filter((u) => worksIn(u, f.department));
  const [busy, setBusy] = useState(false);
  // Switching department clears what doesn't apply there (conveyancing fields, the other parties' roles).
  const chooseDepartment = (e) => {
    const department = e.target.value;
    setF({
      ...f, department, type: areaOf(department).types[0], feeEarnerId: "", supervisorId: "",
      ...(department !== "conveyancing" && {
        price: "", estateAgent: "", lender: "", targetExchange: "", targetCompletion: "", mortgageOfferExpiry: "",
        property: { tenure: "", titleNumber: "", registeredProprietor: "", leaseTerm: "", groundRent: "", serviceCharge: "" },
      }),
    });
    setOtherParties((prev) => prev.map((p) => ({ ...p, role: partyRoles(department)[0] })));
  };

  async function submit(e) {
    e.preventDefault();
    if (busy) return; // a double-click mustn't open the matter twice
    if (!f.address.trim() || !f.client.trim()) {
      setError(`${describeLabel(f.department)} and client name are both required.`);
      return;
    }
    const conflictProblem = conflictStepProblem(conflict, checkNames, excludeIds);
    if (conflictProblem) return setError(conflictProblem);
    setError("");
    setBusy(true);
    await onCreate({
      department: f.department,
      clientIds: chosenClient ? [chosenClient.id] : [],
      newClients: chosenClient ? [] : [{ name: f.client.trim(), ...f.clientDetails }],
      otherParties: otherParties.filter((p) => p.name.trim()),
      conflictReview: { note: conflict.note || "" },
      address: f.address.trim(),
      client: f.client.trim(),
      type: f.type,
      price: f.price ? Number(f.price) : "",
      feeEarnerId: f.feeEarnerId,
      supervisorId: f.supervisorId,
      parties: {
        otherSideSolicitor: f.otherSideSolicitor,
        otherSideSolicitorEmail: f.otherSideSolicitorEmail,
        estateAgent: f.estateAgent,
        lender: f.lender,
      },
      keyDates: {
        instructed: todayISO(),
        targetExchange: f.targetExchange,
        targetCompletion: f.targetCompletion,
        actualExchange: "",
        actualCompletion: "",
        mortgageOfferExpiry: f.mortgageOfferExpiry,
      },
      clientDetails: f.clientDetails,
      property: f.property,
    });
    setBusy(false);
  }

  return (
    <div className="ac-overlay" onClick={onClose}>
      <form className="ac-panel" onClick={(e) => e.stopPropagation()} onSubmit={submit}>
        <div className="ac-panel-head">
          <h2>Open new matter</h2>
          <button type="button" className="ac-iconbtn" onClick={onClose}><X size={18} /></button>
        </div>

        {departments.length > 1 && (
          <div className="ac-field">
            <label>Department</label>
            <select value={f.department} onChange={chooseDepartment}>
              {departments.map((d) => <option key={d} value={d}>{areaName(d)}</option>)}
            </select>
          </div>
        )}
        <div className="ac-field">
          <label>{describeLabel(f.department)}</label>
          <input value={f.address} onChange={set("address")} placeholder={conv ? "14 Mill Race Lane, Winchcombe, GL54 5LX" : "e.g. Divorce and financial settlement / Estate of John Smith"} />
        </div>
        <div className="ac-row2">
          <div className="ac-field">
            <label>Client name</label>
            <input value={f.client} onChange={set("client")} placeholder="R & J Faulkner" />
          </div>
          <div className="ac-field">
            <label>Matter type</label>
            <select value={f.type} onChange={set("type")}>
              {areaOf(f.department).types.map((t) => <option key={t} value={t}>{t}</option>)}
            </select>
          </div>
        </div>
        {conv && <div className="ac-field">
          <label>Price</label>
          <input type="number" value={f.price} onChange={set("price")} placeholder="465000" />
        </div>}

        <div className="ac-fieldset-title">Client</div>
        {chosenClient ? (
          <div className="ac-chosen-client">
            Existing client: <strong>{chosenClient.name}</strong>
            <button type="button" className="ac-linkbtn small" onClick={() => setChosenClient(null)}>Use a new client instead</button>
          </div>
        ) : (
          <div className="ac-field"><ClientSearch onPick={pickClient} /></div>
        )}
        <div className="ac-fieldset-title">Client contact</div>
        <ClientDetailsFields value={f.clientDetails} onChange={setIn} />

        {conv && <>
          <div className="ac-fieldset-title">Property &amp; title</div>
          <PropertyFields value={f.property} onChange={setIn} />
        </>}

        <div className="ac-fieldset-title">Our team</div>
        <div className="ac-row2">
          <div className="ac-field">
            <label>Fee earner</label>
            <select value={f.feeEarnerId} onChange={set("feeEarnerId")}>
              <option value="">— Select —</option>
              {staff.filter((u) => (u.active !== false && isFeeEarnerRole(u.role)) || u.id === f.feeEarnerId).map((u) => <option key={u.id} value={u.id}>{u.name}{u.active === false ? " (deactivated)" : ""}</option>)}
            </select>
          </div>
          <div className="ac-field">
            <label>Supervisor</label>
            <select value={f.supervisorId} onChange={set("supervisorId")}>
              <option value="">— Select —</option>
              {staff.filter((u) => (u.active !== false && isFeeEarnerRole(u.role)) || u.id === f.supervisorId).map((u) => <option key={u.id} value={u.id}>{u.name}{u.active === false ? " (deactivated)" : ""}</option>)}
            </select>
          </div>
        </div>

        <div className="ac-fieldset-title">Other side</div>
        <div className="ac-row2">
          <div className="ac-field">
            <label>Their solicitor</label>
            <input value={f.otherSideSolicitor} onChange={set("otherSideSolicitor")} placeholder="Hedley & Bourne LLP" />
          </div>
          <div className="ac-field">
            <label>Their email</label>
            <input value={f.otherSideSolicitorEmail} onChange={set("otherSideSolicitorEmail")} placeholder="conveyancing@…" />
          </div>
        </div>
        {conv && <>
        <div className="ac-row2">
          <div className="ac-field">
            <label>Estate agent</label>
            <input value={f.estateAgent} onChange={set("estateAgent")} />
          </div>
          <div className="ac-field">
            <label>Lender</label>
            <input value={f.lender} onChange={set("lender")} />
          </div>
        </div>

        </>}

        <div className="ac-fieldset-title">Other parties</div>
        <p style={{ fontSize: 12, color: "var(--slate)", margin: "0 0 8px" }}>Everyone else involved (the other side, opponents, the deceased…) — they're included in the conflict check.</p>
        {otherParties.map((p, i) => (
          <div key={i} className="ac-cost-row" style={{ gridTemplateColumns: "1fr 190px auto" }}>
            <input value={p.name} onChange={(e) => setParty(i, { name: e.target.value })} placeholder="Name" aria-label="Party name" />
            <select value={p.role} onChange={(e) => setParty(i, { role: e.target.value })} aria-label="Party role">
              {partyRoles(f.department).map((r) => <option key={r}>{r}</option>)}
            </select>
            <button type="button" className="ac-iconbtn" onClick={() => setOtherParties((prev) => prev.filter((_, j) => j !== i))} aria-label="Remove party"><Trash2 size={14} /></button>
          </div>
        ))}
        <button type="button" className="ac-tablebtn" onClick={() => setOtherParties((prev) => [...prev, { name: "", role: partyRoles(f.department)[0] }])}><Plus size={12} /> Add a party</button>

        {conv && <>
        <div className="ac-fieldset-title">Target dates (optional)</div>
        <div className="ac-row2">
          <div className="ac-field">
            <label>Target exchange</label>
            <input type="date" value={f.targetExchange} onChange={set("targetExchange")} />
          </div>
          <div className="ac-field">
            <label>Target completion</label>
            <input type="date" value={f.targetCompletion} onChange={set("targetCompletion")} />
          </div>
        </div>
        <div className="ac-field">
          <label>Mortgage offer expiry (if known)</label>
          <input type="date" value={f.mortgageOfferExpiry} onChange={set("mortgageOfferExpiry")} />
        </div>
        </>}

        <div className="ac-fieldset-title">Conflict check</div>
        <ConflictCheckStep names={checkNames} excludeClientIds={excludeIds} value={conflict} onChange={setConflict} />

        {error && <div style={{ color: "var(--danger)", fontSize: 12.5, margin: "10px 0" }}>{error}</div>}
        <button className="ac-submit" type="submit" onClick={submit} disabled={busy}><FileSignature size={14} /> {busy ? "Opening…" : "Open matter"}</button>
      </form>
    </div>
  );
}

/* ---------------------------------------------------------------------- */
/* Settings & Outlook integration                                         */
/* ---------------------------------------------------------------------- */

/** Admin: which departments the firm runs. Switching one off is refused while it has matters. */
function DepartmentsSetting({ isAdmin, departments, onSave }) {
  const [busy, setBusy] = useState(false);
  async function toggle(key) {
    const next = departments.includes(key) ? departments.filter((d) => d !== key) : [...departments, key];
    setBusy(true);
    try { await onSave(allAreas().map((a) => a.key).filter((k) => next.includes(k))); } finally { setBusy(false); }
  }
  return (
    <div className="ac-card">
      <h3><Building2 size={12} /> Departments</h3>
      <p style={{ fontSize: 12.5, color: "var(--ink-soft)", marginTop: 0 }}>
        The areas of law the firm runs. Each has its own matter types and stages. Staff only see the departments
        you give them in Staff (admins see everything).
      </p>
      <div className="ac-dept-ticks">
        {allAreas().map((a) => (
          <label key={a.key} className="ac-dept-tick">
            <input type="checkbox" checked={departments.includes(a.key)} disabled={!isAdmin || busy} onChange={() => toggle(a.key)} /> {a.name}
          </label>
        ))}
      </div>
      {!isAdmin && <p style={{ fontSize: 11.5, color: "var(--slate)", marginBottom: 0 }}>Only an admin can change this.</p>}
    </div>
  );
}

function SettingsPanel({ isAdmin, settings, matters, onClose, onSave, onSaveDepartments, onConnectOutlook, onDisconnectOutlook }) {
  const [domain, setDomain] = useState(settings.domain);
  const [staleDays, setStaleDays] = useState(settings.staleDays);
  const [currentUser, setCurrentUser] = useState(settings.currentUser);
  const feeEarners = [...new Set(matters.map((m) => m.feeEarner).filter(Boolean))];

  return (
    <div className="ac-overlay" onClick={onClose}>
      <div className="ac-panel" onClick={(e) => e.stopPropagation()}>
        <div className="ac-panel-head">
          <h2>Settings &amp; integrations</h2>
          <button type="button" className="ac-iconbtn" onClick={onClose}><X size={18} /></button>
        </div>

        <div className="ac-card">
          <h3><Users size={12} /> Your identity</h3>
          <p style={{ fontSize: 12.5, color: "var(--ink-soft)", marginTop: 0 }}>
            The name used when you confirm reviews and sign-offs. It starts as your login name.
          </p>
          <div className="ac-field" style={{ marginBottom: 0 }}>
            <label>Your name</label>
            <input
              list="fee-earner-suggestions"
              value={currentUser}
              onChange={(e) => setCurrentUser(e.target.value)}
              onBlur={() => onSave({ currentUser })}
              placeholder="e.g. Sarah Ncube"
            />
            <datalist id="fee-earner-suggestions">
              {feeEarners.map((n) => <option key={n} value={n} />)}
            </datalist>
          </div>
        </div>

        <div className="ac-card">
          <h3><Plug size={12} /> Outlook / Microsoft 365</h3>
          <div className="ac-kv">
            <span className="k">Status</span>
            <span className="v" style={{ display: "flex", alignItems: "center", gap: 5, justifyContent: "flex-end", color: settings.outlookConnected ? "var(--success)" : "var(--slate)" }}>
              {settings.outlookConnected ? <><CheckCircle2 size={13} /> Connected</> : "Not connected"}
            </span>
          </div>

          {settings.outlookConnected ? (
            <>
              <p style={{ fontSize: 12.5, color: "var(--ink-soft)", marginTop: 10 }}>
                Firm mailbox access is authorised via Microsoft Graph. Emails sent to a matter's dedicated address, or filed with the Outlook add-in, will save to the matching matter automatically.
              </p>
              <label style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 12.5, fontWeight: 500, textTransform: "none", color: "var(--ink)", margin: "12px 0" }}>
                <input type="checkbox" checked={settings.autoFile} onChange={(e) => onSave({ autoFile: e.target.checked })} style={{ width: "auto" }} />
                Automatically file emails sent to matter addresses
              </label>
              <button type="button" className="ac-tablebtn" onClick={onDisconnectOutlook} style={{ color: "var(--danger)", borderColor: "var(--danger)" }}>Disconnect Outlook</button>
            </>
          ) : (
            <>
              <p style={{ fontSize: 12.5, color: "var(--ink-soft)", marginTop: 10, marginBottom: 12 }}>
                Connecting requires your firm's Microsoft 365 admin to approve access via Azure AD — once approved, this covers the whole firm, not just one user.
              </p>
              <button type="button" className="ac-submit" onClick={onConnectOutlook}><Plug size={14} /> Connect Outlook</button>
            </>
          )}
        </div>

        <div className="ac-card">
          <h3>Matter mailbox addressing</h3>
          <p style={{ fontSize: 12.5, color: "var(--ink-soft)", marginTop: 0 }}>Each matter gets a dedicated filing address built from its reference and this domain.</p>
          <div className="ac-field" style={{ marginBottom: 8 }}>
            <label>Firm domain</label>
            <input value={domain} onChange={(e) => setDomain(e.target.value)} placeholder="yourfirm.co.uk" onBlur={() => onSave({ domain })} disabled={!isAdmin} />
          </div>
          <div style={{ fontSize: 11.5, fontFamily: "var(--font-mono)", color: "var(--slate)" }}>e.g. matters+cv-2026-0041@{domain || "yourfirm.co.uk"}</div>
        </div>

        <div className="ac-card">
          <h3><Bell size={12} /> Review reminders</h3>
          <p style={{ fontSize: 12.5, color: "var(--ink-soft)", marginTop: 0 }}>If a matter has no logged activity for this many days, it's flagged as needing a review — shown on the file, in the sidebar, and in Tasks &amp; reminders.</p>
          <div className="ac-field" style={{ marginBottom: 0 }}>
            <label>Flag files inactive for more than (days)</label>
            <input type="number" min="1" value={staleDays} onChange={(e) => setStaleDays(e.target.value)} onBlur={() => onSave({ staleDays: Number(staleDays) || 14 })} style={{ width: 100 }} disabled={!isAdmin} />
          </div>
        </div>

        <div className="ac-card">
          <h3><ShieldCheck size={12} /> Stage sign-off</h3>
          <p style={{ fontSize: 12.5, color: "var(--ink-soft)", marginTop: 0 }}>
            When on, only the matter's fee earner (or their supervisor) can move it to another stage. Secretaries, assistants and admins send a sign-off request instead, which the fee earner approves or declines.
          </p>
          <label style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 13, textTransform: "none", fontWeight: 500, color: "var(--ink)" }}>
            <input type="checkbox" checked={settings.requireStageSignoff !== false} disabled={!isAdmin}
              onChange={(e) => onSave({ requireStageSignoff: e.target.checked })} style={{ width: "auto" }} />
            Stage moves need the fee earner's sign-off
          </label>
          {!isAdmin && <p style={{ fontSize: 11.5, color: "var(--slate)", marginBottom: 0 }}>Only an admin can change this.</p>}
        </div>

        <DepartmentsSetting isAdmin={isAdmin} departments={settings.departments || ["conveyancing"]} onSave={onSaveDepartments} />

        {(settings.folderTemplates || []).length > 0 && (
          <div className="ac-card">
            <h3><Folder size={12} /> Standard document folders</h3>
            <FolderTemplatesCard key={(settings.folderTemplates || []).map((t) => t.department).join()} templates={settings.folderTemplates}
              areaName={areaName} isAdmin={isAdmin} onSaved={(folderTemplates) => onSave({ folderTemplates })} />
            {!isAdmin && <p style={{ fontSize: 11.5, color: "var(--slate)", marginBottom: 0 }}>Only an admin can change these.</p>}
          </div>
        )}

        {(settings.departments || ["conveyancing"]).includes("conveyancing") && <div className="ac-card">
          <h3><Gavel size={12} /> Checks before exchange</h3>
          <p style={{ fontSize: 12.5, color: "var(--ink-soft)", marginTop: 0 }}>
            When on, a matter can't move to Exchange until the pre-exchange review is confirmed, the mortgage offer
            (if there's a lender) runs past the target completion date, and — on purchases — the deposit is marked as received.
          </p>
          <label style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 13, textTransform: "none", fontWeight: 500, color: "var(--ink)" }}>
            <input type="checkbox" checked={settings.requireExchangeChecks !== false} disabled={!isAdmin}
              onChange={(e) => onSave({ requireExchangeChecks: e.target.checked })} style={{ width: "auto" }} />
            Require these checks before exchange
          </label>
        </div>}

        <div className="ac-card">
          <h3><Mic size={12} /> Dictation</h3>
          <p style={{ fontSize: 12.5, color: "var(--ink-soft)", marginTop: 0 }}>
            Shows a microphone button on notes, emails, enquiry replies and tasks so staff can speak instead of type.
            It uses the browser's own speech recognition, which sends the audio to the browser maker to convert —
            <strong> Microsoft for Edge</strong>, Google for Chrome. Edge is recommended for client work. Turn it off if your
            data-protection policy doesn't allow this.
          </p>
          <label style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 13, textTransform: "none", fontWeight: 500, color: "var(--ink)" }}>
            <input type="checkbox" checked={settings.dictationEnabled !== false} disabled={!isAdmin}
              onChange={(e) => onSave({ dictationEnabled: e.target.checked })} style={{ width: "auto" }} />
            Allow dictation
          </label>
          {!dictationSupported && <p style={{ fontSize: 11.5, color: "var(--slate)", marginBottom: 0 }}>This browser doesn't support dictation — use Microsoft Edge or Google Chrome.</p>}
        </div>

        <p style={{ fontSize: 11, color: "var(--slate-light)" }}>
          This prototype simulates the connection flow so the interface and data model are ready — a production build would perform real OAuth against Microsoft Graph and a backend service to receive and file live messages.
        </p>
      </div>
    </div>
  );
}

function OutlookConsentModal({ onCancel, onApprove }) {
  return (
    <div className="ac-overlay center" onClick={onCancel}>
      <div className="ac-modal" onClick={(e) => e.stopPropagation()}>
        <div className="ac-modal-head">
          <h2>Connect to Outlook</h2>
          <button type="button" className="ac-iconbtn" onClick={onCancel}><X size={18} /></button>
        </div>
        <p style={{ fontSize: 12.5, color: "var(--slate)", marginTop: -6 }}>
          In production, this would redirect to your Microsoft 365 sign-in and consent screen. This demo simulates that step so you can see the intended flow.
        </p>
        <div style={{ background: "var(--paper)", border: "1px solid var(--line)", borderRadius: 8, padding: 14, margin: "14px 0" }}>
          <div style={{ fontSize: 12.5, fontWeight: 600, marginBottom: 8 }}>{APP_NAME} is requesting permission to:</div>
          {[
            "Read mail in mailboxes this app is given access to",
            "Send mail as the signed-in firm mailbox",
            "Read basic mailbox settings",
          ].map((perm) => (
            <div key={perm} style={{ display: "flex", gap: 8, alignItems: "flex-start", fontSize: 12.5, color: "var(--ink-soft)", padding: "5px 0" }}>
              <Check size={13} style={{ marginTop: 2, flexShrink: 0, color: "var(--success)" }} /> {perm}
            </div>
          ))}
        </div>
        <p style={{ fontSize: 11, color: "var(--slate-light)", marginBottom: 16 }}>Your firm's Microsoft 365 administrator would need to approve this for the whole organisation before it can be used.</p>
        <div style={{ display: "flex", gap: 10 }}>
          <button type="button" className="ac-tablebtn" style={{ flex: 1, padding: "10px 0" }} onClick={onCancel}>Cancel</button>
          <button type="button" className="ac-submit" style={{ flex: 2, marginTop: 0 }} onClick={onApprove}>Approve (demo)</button>
        </div>
      </div>
    </div>
  );
}

/* ---------------------------------------------------------------------- */
/* Add document form                                                      */
/* ---------------------------------------------------------------------- */

function AddDocForm({ folders = [], folderId = null, onClose, onAdd }) {
  const [f, setF] = useState({ name: "", category: DOC_CATEGORIES[0], date: todayISO(), notes: "", folderId: folderId || "" });
  const [file, setFile] = useState(null);
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });

  function pickFile(e) {
    const picked = e.target.files[0] || null;
    if (picked) {
      const problem = checkDocFile(picked);
      if (problem) {
        setError(problem);
        e.target.value = "";
        setFile(null);
        return;
      }
      if (!f.name.trim()) setF({ ...f, name: picked.name.replace(/\.[^.]+$/, "") });
    }
    setError("");
    setFile(picked);
  }

  async function submit(e) {
    e.preventDefault();
    if (saving) return;
    if (!f.name.trim()) {
      setError("Document name is required.");
      return;
    }
    setError("");
    setSaving(true);
    try {
      await onAdd(f, file);
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="ac-overlay center" onClick={onClose}>
      <form className="ac-modal" onClick={(e) => e.stopPropagation()} onSubmit={submit}>
        <div className="ac-modal-head">
          <h2>Add document</h2>
          <button type="button" className="ac-iconbtn" onClick={onClose}><X size={18} /></button>
        </div>
        <div className="ac-field">
          <label>File (optional, up to {DOC_MAX_FILE_MB} MB)</label>
          <input type="file" accept={DOC_FILE_EXTENSIONS.join(",")} onChange={pickFile} />
        </div>
        <div className="ac-field">
          <label>Document name</label>
          <input value={f.name} onChange={set("name")} placeholder="Local Authority Search" autoFocus />
        </div>
        <div className="ac-row2">
          <div className="ac-field">
            <label>Category</label>
            <select value={f.category} onChange={set("category")}>
              {DOC_CATEGORIES.map((c) => <option key={c} value={c}>{c}</option>)}
            </select>
          </div>
          <div className="ac-field">
            <label>Date</label>
            <input type="date" value={f.date} onChange={set("date")} />
          </div>
        </div>
        {folders.length > 0 && (
          <div className="ac-field">
            <label>Folder</label>
            <select value={f.folderId} onChange={set("folderId")}>
              <option value="">Unfiled</option>
              {folders.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
            </select>
          </div>
        )}
        <div className="ac-field">
          <label>Notes</label>
          <DictTextarea value={f.notes} onChange={set("notes")} placeholder="Anything worth flagging about this document…" />
        </div>
        {error && <div style={{ color: "var(--danger)", fontSize: 12.5, marginBottom: 10 }}>{error}</div>}
        <button className="ac-submit" type="submit" disabled={saving}><Paperclip size={14} /> {saving ? (file ? "Uploading…" : "Saving…") : "Add to file"}</button>
      </form>
    </div>
  );
}

/* ---------------------------------------------------------------------- */
/* Add email form                                                         */
/* ---------------------------------------------------------------------- */

function AddEmailForm({ onClose, onAdd }) {
  const [f, setF] = useState({ direction: "in", from: "", to: "", subject: "", date: todayISO(), body: "" });
  const [error, setError] = useState("");
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });

  function submit(e) {
    e.preventDefault();
    if (!f.subject.trim()) {
      setError("Subject is required.");
      return;
    }
    setError("");
    onAdd(f);
  }

  return (
    <div className="ac-overlay center" onClick={onClose}>
      <form className="ac-modal" onClick={(e) => e.stopPropagation()} onSubmit={submit}>
        <div className="ac-modal-head">
          <h2>Log email</h2>
          <button type="button" className="ac-iconbtn" onClick={onClose}><X size={18} /></button>
        </div>
        <div className="ac-row2">
          <div className="ac-field">
            <label>Direction</label>
            <select value={f.direction} onChange={set("direction")}>
              <option value="in">Received</option>
              <option value="out">Sent</option>
            </select>
          </div>
          <div className="ac-field">
            <label>Date</label>
            <input type="date" value={f.date} onChange={set("date")} />
          </div>
        </div>
        <div className="ac-field">
          <label>{f.direction === "in" ? "From" : "To"}</label>
          <input value={f.direction === "in" ? f.from : f.to} onChange={f.direction === "in" ? set("from") : set("to")} placeholder="conveyancing@theirfirm.co.uk" />
        </div>
        <div className="ac-field">
          <label>Subject</label>
          <input value={f.subject} onChange={set("subject")} placeholder="Re: Pre-contract enquiries" autoFocus />
        </div>
        <div className="ac-field">
          <label>Summary</label>
          <DictTextarea value={f.body} onChange={set("body")} placeholder="Brief summary of the email content…" />
        </div>
        {error && <div style={{ color: "var(--danger)", fontSize: 12.5, marginBottom: 10 }}>{error}</div>}
        <button className="ac-submit" type="submit" onClick={submit}><Send size={14} /> Log email</button>
      </form>
    </div>
  );
}

/* ---------------------------------------------------------------------- */
/* Edit matter details                                                    */
/* ---------------------------------------------------------------------- */

function SdltCalculator({ price, buyerType, nonResident, sdlt, onChange }) {
  const result = calculateSdlt(price, { buyerType: buyerType || "standard", nonResident });
  const fmt = (n) => `£${Math.round(n).toLocaleString("en-GB")}`;
  return (
    <div className="ac-sdlt">
      <div className="ac-row2">
        <div className="ac-field">
          <label>SDLT — buyer type</label>
          <select value={buyerType || ""} onChange={(e) => onChange({ sdltBuyerType: e.target.value })}>
            <option value="">— Select —</option>
            {BUYER_TYPES.map((b) => <option key={b.value} value={b.value}>{b.label}</option>)}
          </select>
        </div>
        <div className="ac-field">
          <label>SDLT payable (£)</label>
          <input type="number" min="0" step="0.01" value={sdlt} onChange={(e) => onChange({ sdlt: e.target.value })} placeholder="0 if none due" />
        </div>
      </div>
      <label style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 12.5, textTransform: "none", fontWeight: 500, color: "var(--ink)", marginBottom: 8 }}>
        <input type="checkbox" checked={!!nonResident} onChange={(e) => onChange({ sdltNonResident: e.target.checked })} style={{ width: "auto" }} />
        A buyer is not UK resident (2% surcharge)
      </label>
      {Number(price) > 0 && buyerType && (
        <div className="ac-sdlt-result">
          <div className="ac-sdlt-total">
            <span>Calculated SDLT: <strong>{fmt(result.total)}</strong></span>
            {String(Math.round(Number(sdlt))) !== String(result.total) && (
              <button type="button" className="ac-tablebtn primary" onClick={() => onChange({ sdlt: String(result.total) })}>Use {fmt(result.total)}</button>
            )}
          </div>
          {result.bands.filter((b) => b.taxable > 0).map((b) => (
            <div key={b.from} className="ac-sdlt-band">
              {fmt(b.from)}–{fmt(b.to)} at {b.rate}% <span>{fmt(b.tax)}</span>
            </div>
          ))}
          {result.notes.map((n) => <div key={n} className="ac-sdlt-note">{n}</div>)}
          <div className="ac-sdlt-note">England &amp; Northern Ireland rates from {RATES_AS_OF}. Check the HMRC calculator for unusual cases (mixed use, linked or multiple dwellings, companies). Not for Scotland or Wales.</div>
        </div>
      )}
    </div>
  );
}

function ClientDetailsFields({ value, onChange }) {
  return (
    <>
      <div className="ac-field">
        <label>Correspondence address</label>
        <textarea value={value.address} onChange={onChange("clientDetails", "address")} placeholder="If different from the property" style={{ minHeight: 60 }} />
      </div>
      <div className="ac-row2">
        <div className="ac-field">
          <label>Email</label>
          <input type="email" value={value.email} onChange={onChange("clientDetails", "email")} />
        </div>
        <div className="ac-field">
          <label>Phone</label>
          <input value={value.phone} onChange={onChange("clientDetails", "phone")} />
        </div>
      </div>
      <div className="ac-field">
        <label>Letters start "Dear …"</label>
        <input value={value.salutation} onChange={onChange("clientDetails", "salutation")} placeholder="e.g. Mr and Mrs Faulkner" />
      </div>
    </>
  );
}

function PropertyFields({ value, onChange }) {
  return (
    <>
      <div className="ac-row2">
        <div className="ac-field">
          <label>Tenure</label>
          <select value={value.tenure} onChange={onChange("property", "tenure")}>
            <option value="">— Select —</option>
            {TENURES.map((t) => <option key={t} value={t}>{t}</option>)}
          </select>
        </div>
        <div className="ac-field">
          <label>Title number</label>
          <input value={value.titleNumber} onChange={onChange("property", "titleNumber")} placeholder="e.g. GR123456" />
        </div>
      </div>
      <div className="ac-field">
        <label>Registered owner</label>
        <input value={value.registeredProprietor} onChange={onChange("property", "registeredProprietor")} />
      </div>
      {isLeasehold(value.tenure) && (
        <>
          <div className="ac-row2">
            <div className="ac-field">
              <label>Lease term</label>
              <input value={value.leaseTerm} onChange={onChange("property", "leaseTerm")} placeholder="e.g. 125 years from 1 January 2005" />
            </div>
            <div className="ac-field">
              <label>Years remaining</label>
              <input type="number" min="0" value={value.leaseYearsRemaining ?? ""} onChange={onChange("property", "leaseYearsRemaining")} placeholder="e.g. 104" />
            </div>
          </div>
          <div className="ac-row2">
            <div className="ac-field">
              <label>Ground rent</label>
              <input value={value.groundRent} onChange={onChange("property", "groundRent")} placeholder="e.g. £250 a year, doubling every 25 years" />
            </div>
            <div className="ac-field">
              <label>Service charge</label>
              <input value={value.serviceCharge} onChange={onChange("property", "serviceCharge")} placeholder="e.g. £1,200 a year" />
            </div>
          </div>
        </>
      )}
    </>
  );
}

/**
 * Linked-matter picker for the Edit form. Lists the matters already linked
 * plus the loaded list, and searches the whole firm (server-side) so any
 * matter can be linked, not just the current page of the list.
 */
function ChainPicker({ matter, allMatters, selectedIds, onToggle }) {
  const [term, setTerm] = useState("");
  const [results, setResults] = useState(null);

  useEffect(() => {
    if (!term.trim()) { setResults(null); return; }
    const handle = setTimeout(() => {
      api.getMatters({ search: term.trim(), limit: 20, department: "conveyancing" })
        .then((r) => setResults(r.matters.map((m) => ({ id: m.id, reference: m.reference, address: m.address, client: m.client }))))
        .catch(() => setResults([]));
    }, 300);
    return () => clearTimeout(handle);
  }, [term]);

  // Already-linked first (always shown, so they can be unticked), then search results or the loaded list.
  const known = new Map();
  for (const l of matter.linkedMatters) known.set(l.id, l);
  for (const m of results ?? allMatters.filter(isConveyancing)) if (!known.has(m.id)) known.set(m.id, m);
  const options = [...known.values()].filter((m) => m.id !== matter.id);

  return (
    <div className="ac-field">
      <label>Linked matters (same chain, or the same client's sale and purchase)</label>
      <div className="ac-search" style={{ marginTop: 4 }}>
        <Search size={14} color="var(--slate-light)" />
        <input placeholder="Search any matter by address, client or reference…" value={term} onChange={(e) => setTerm(e.target.value)} />
      </div>
      {results && results.length === 0 && <p style={{ fontSize: 12, color: "var(--slate)" }}>No matters match that search.</p>}
      <div style={{ display: "flex", flexDirection: "column", gap: 7, marginTop: 4 }}>
        {options.map((m) => (
          <label key={m.id} style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 12.5, fontWeight: 500, textTransform: "none", color: "var(--ink)" }}>
            <input type="checkbox" checked={selectedIds.includes(m.id)} onChange={() => onToggle(m.id)} style={{ width: "auto" }} />
            {m.reference} — {m.address} ({m.client})
          </label>
        ))}
      </div>
    </div>
  );
}

/** Fees, disbursements and the other figures the completion statement needs. */
const STANDARD_COSTS = [
  { description: "Our legal fee", amount: "", vat: true },
  { description: "Land Registry fee", amount: "", vat: false },
  { description: "Search fees", amount: "", vat: false },
  { description: "Electronic money transfer fee", amount: "", vat: true },
  { description: "ID and anti-money-laundering checks", amount: "", vat: true },
];

function CompletionFigures({ type, money, onChange }) {
  const costs = money.costs || [];
  const setCost = (i, patch) => onChange({ costs: costs.map((c, j) => (j === i ? { ...c, ...patch } : c)) });
  const net = costs.reduce((t, c) => t + (Number(c.amount) || 0), 0);
  const vat = costs.filter((c) => c.vat).reduce((t, c) => t + (Number(c.amount) || 0), 0) * 0.2;
  const field = (key, label) => (
    <div className="ac-field">
      <label>{label}</label>
      <input type="number" min="0" step="0.01" value={money[key] ?? ""} onChange={(e) => onChange({ [key]: e.target.value })} />
    </div>
  );
  return (
    <>
      <div className="ac-row2">
        {type !== "Sale" && field("mortgageAdvance", type === "Remortgage" ? "New mortgage advance (£)" : "Mortgage advance (£)")}
        {type !== "Purchase" && field("redemptionAmount", "Mortgage redemption figure (£)")}
        {type === "Sale" && field("agentFee", "Estate agent's fee inc. VAT (£)")}
        {field("fundsReceived", "Money received from client so far (£)")}
      </div>
      <div className="ac-field">
        <label>Our fees and disbursements (amounts before VAT)</label>
        {costs.map((c, i) => (
          <div key={i} className="ac-cost-row">
            <input value={c.description} placeholder="Description" onChange={(e) => setCost(i, { description: e.target.value })} aria-label="Cost description" />
            <input type="number" min="0" step="0.01" value={c.amount} placeholder="£" onChange={(e) => setCost(i, { amount: e.target.value })} aria-label="Cost amount" />
            <label className="ac-cost-vat"><input type="checkbox" checked={!!c.vat} onChange={(e) => setCost(i, { vat: e.target.checked })} /> VAT</label>
            <button type="button" className="ac-iconbtn" onClick={() => onChange({ costs: costs.filter((_, j) => j !== i) })} aria-label="Remove cost"><Trash2 size={14} /></button>
          </div>
        ))}
        <div style={{ display: "flex", gap: 8, marginTop: 6, flexWrap: "wrap" }}>
          <button type="button" className="ac-tablebtn" onClick={() => onChange({ costs: [...costs, { description: "", amount: "", vat: true }] })}><Plus size={12} /> Add a line</button>
          {!costs.length && <button type="button" className="ac-tablebtn" onClick={() => onChange({ costs: STANDARD_COSTS.map((c) => ({ ...c })) })}>Use the standard list</button>}
        </div>
        {costs.length > 0 && (
          <div style={{ fontSize: 12, color: "var(--slate)", marginTop: 6 }}>
            {formatMoney(net)} + VAT {formatMoney(Math.round(vat * 100) / 100)} = <strong>{formatMoney(Math.round((net + vat) * 100) / 100)}</strong>
          </div>
        )}
      </div>
    </>
  );
}

const EDIT_SECTIONS = {
  basics: "Matter summary",
  billing: "Funding & estimate",
  client: "Client",
  property: "Property & title",
  money: "Money",
  team: "Parties & team",
  dates: "Key dates",
  chain: "Chain",
};

/** Edit form for the whole matter, or (with `section`) just one part of it. */
function EditMatterForm({ matter, allMatters, users, onClose, onSave, section = null }) {
  const conv = isConveyancing(matter);
  // Property, money, dates and chain are conveyancing sections.
  const show = (...names) => (!section || names.includes(section)) && (conv || names.some((n) => ["basics", "client", "team", "billing"].includes(n)));
  const [f, setF] = useState({
    address: matter.address,
    client: matter.client,
    type: matter.type,
    price: matter.price,
    feeEarnerId: matter.feeEarnerId || "",
    supervisorId: matter.supervisorId || "",
    otherSideSolicitor: matter.parties.otherSideSolicitor,
    otherSideSolicitorEmail: matter.parties.otherSideSolicitorEmail,
    estateAgent: matter.parties.estateAgent,
    lender: matter.parties.lender,
    targetExchange: matter.keyDates.targetExchange,
    targetCompletion: matter.keyDates.targetCompletion,
    actualExchange: matter.keyDates.actualExchange,
    actualCompletion: matter.keyDates.actualCompletion,
    mortgageOfferExpiry: matter.keyDates.mortgageOfferExpiry,
    os1PriorityExpiry: matter.keyDates.os1PriorityExpiry,
    linkedMatterIds: matter.linkedMatterIds,
    clientDetails: { ...matter.clientDetails },
    property: { ...matter.property },
    money: { ...matter.money },
    funding: matter.funding,
    feeEstimate: matter.feeEstimate,
  });
  const setIn = (group, k) => (e) => setF((prev) => ({ ...prev, [group]: { ...prev[group], [k]: e.target.value } }));
  const [error, setError] = useState("");
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });

  function toggleLink(id) {
    setF((prev) => ({
      ...prev,
      linkedMatterIds: prev.linkedMatterIds.includes(id) ? prev.linkedMatterIds.filter((x) => x !== id) : [...prev.linkedMatterIds, id],
    }));
  }

  function submit(e) {
    e.preventDefault();
    if (!f.address.trim() || !f.client.trim()) {
      setError(`${describeLabel(matter.department)} and client name are both required.`);
      return;
    }
    const costs = (f.money.costs || []).filter((c) => String(c.description).trim() || c.amount !== "");
    if (costs.some((c) => !String(c.description).trim() || c.amount === "" || !(Number(c.amount) >= 0))) {
      setError("Each fee or disbursement needs a description and an amount.");
      return;
    }
    const num = (v) => (v === "" || v === null || v === undefined ? "" : Number(v));
    onSave({
      address: f.address.trim(),
      client: f.client.trim(),
      type: f.type,
      price: f.price === "" ? "" : Number(f.price),
      funding: f.funding,
      feeEstimate: f.feeEstimate === "" ? "" : Number(f.feeEstimate),
      feeEarnerId: f.feeEarnerId,
      supervisorId: f.supervisorId,
      linkedMatterIds: f.linkedMatterIds,
      parties: {
        otherSideSolicitor: f.otherSideSolicitor,
        otherSideSolicitorEmail: f.otherSideSolicitorEmail,
        estateAgent: f.estateAgent,
        lender: f.lender,
      },
      keyDates: {
        ...matter.keyDates,
        targetExchange: f.targetExchange,
        targetCompletion: f.targetCompletion,
        actualExchange: f.actualExchange,
        actualCompletion: f.actualCompletion,
        mortgageOfferExpiry: f.mortgageOfferExpiry,
        os1PriorityExpiry: f.os1PriorityExpiry,
      },
      clientDetails: f.clientDetails,
      property: f.property,
      money: {
        ...f.money,
        deposit: f.money.deposit === "" ? "" : Number(f.money.deposit),
        sdlt: f.money.sdlt === "" ? "" : Number(f.money.sdlt),
        mortgageAdvance: num(f.money.mortgageAdvance),
        redemptionAmount: num(f.money.redemptionAmount),
        agentFee: num(f.money.agentFee),
        fundsReceived: num(f.money.fundsReceived),
        costs: costs.map((c) => ({ description: String(c.description).trim(), amount: Number(c.amount), vat: !!c.vat })),
      },
    });
  }

  return (
    <div className="ac-overlay" onClick={onClose}>
      <form className="ac-panel" onClick={(e) => e.stopPropagation()} onSubmit={submit}>
        <div className="ac-panel-head">
          <h2>{section ? `Edit ${EDIT_SECTIONS[section].toLowerCase()}` : "Edit all matter details"}</h2>
          <button type="button" className="ac-iconbtn" onClick={onClose}><X size={18} /></button>
        </div>

        {show("basics") && (<>
        <div className="ac-field">
          <label>{describeLabel(matter.department)}</label>
          <input value={f.address} onChange={set("address")} />
        </div>
        <div className="ac-row2">
          <div className="ac-field">
            <label>Client name</label>
            <input value={f.client} onChange={set("client")} />
          </div>
          <div className="ac-field">
            <label>Matter type</label>
            <select value={f.type} onChange={set("type")}>
              {areaOf(matter.department).types.map((t) => <option key={t} value={t}>{t}</option>)}
            </select>
          </div>
        </div>
        </>)}
        {conv && show("basics", "money") && (<>
        <div className="ac-field">
          <label>Price</label>
          <input type="number" value={f.price} onChange={set("price")} />
        </div>

        </>)}
        {show("client") && (<>
        <div className="ac-fieldset-title">Client contact</div>
        {section === "client" && (
          <div className="ac-field">
            <label>Client name</label>
            <input value={f.client} onChange={set("client")} />
          </div>
        )}
        <ClientDetailsFields value={f.clientDetails} onChange={setIn} />

        </>)}
        {show("property") && (<>
        <div className="ac-fieldset-title">Property &amp; title</div>
        <PropertyFields value={f.property} onChange={setIn} />

        </>)}
        {show("money") && (<>
        <div className="ac-fieldset-title">Money</div>
        <div className="ac-row2">
          <div className="ac-field">
            <label>Deposit (£)</label>
            <input type="number" min="0" step="0.01" value={f.money.deposit} onChange={setIn("money", "deposit")} />
          </div>
          <div className="ac-field">
            <label>Deposit received (cleared)</label>
            <input type="date" value={f.money.depositReceivedDate || ""} onChange={setIn("money", "depositReceivedDate")} />
          </div>
        </div>
        {f.type !== "Sale" && (
          <SdltCalculator
            price={f.price}
            buyerType={f.money.sdltBuyerType}
            nonResident={f.money.sdltNonResident}
            sdlt={f.money.sdlt}
            onChange={(patch) => setF((prev) => ({ ...prev, money: { ...prev.money, ...patch } }))}
          />
        )}
        {section === "money" && (
          <div className="ac-row2">
            <div className="ac-field">
              <label>Lender</label>
              <input value={f.lender} onChange={set("lender")} />
            </div>
            <div className="ac-field">
              <label>Mortgage offer expiry</label>
              <input type="date" value={f.mortgageOfferExpiry || ""} onChange={set("mortgageOfferExpiry")} />
            </div>
          </div>
        )}
        <div className="ac-field">
          <label>Mortgage offer special conditions</label>
          <DictTextarea value={f.money.mortgageConditions} onChange={setIn("money", "mortgageConditions")} placeholder="Leave blank if none / not applicable" />
        </div>

        <div className="ac-fieldset-title">Completion statement figures</div>
        <CompletionFigures
          type={f.type}
          money={f.money}
          onChange={(patch) => setF((prev) => ({ ...prev, money: { ...prev.money, ...patch } }))}
        />

        </>)}
        {show("billing") && (<>
        <div className="ac-fieldset-title">Funding &amp; estimate</div>
        <div className="ac-row2">
          <div className="ac-field">
            <label>How is it funded?</label>
            <select value={f.funding} onChange={set("funding")}>
              {Object.entries(FUNDING_LABELS).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
            </select>
          </div>
          <div className="ac-field">
            <label>{f.funding === "fixed_fee" ? "Fixed fee, before VAT (£)" : "Costs estimate given to the client, before VAT (£)"}</label>
            <input type="number" min="0" step="0.01" value={f.feeEstimate} onChange={set("feeEstimate")} />
          </div>
        </div>
        </>)}

        {show("team") && (<>
        <div className="ac-fieldset-title">Our team</div>
        <div className="ac-row2">
          <div className="ac-field">
            <label>Fee earner</label>
            <select value={f.feeEarnerId} onChange={set("feeEarnerId")}>
              <option value="">— Select —</option>
              {users.filter((u) => (u.active !== false && isFeeEarnerRole(u.role) && worksIn(u, matter.department)) || u.id === f.feeEarnerId).map((u) => <option key={u.id} value={u.id}>{u.name}{u.active === false ? " (deactivated)" : ""}</option>)}
            </select>
          </div>
          <div className="ac-field">
            <label>Supervisor</label>
            <select value={f.supervisorId} onChange={set("supervisorId")}>
              <option value="">— Select —</option>
              {users.filter((u) => (u.active !== false && isFeeEarnerRole(u.role) && worksIn(u, matter.department)) || u.id === f.supervisorId).map((u) => <option key={u.id} value={u.id}>{u.name}{u.active === false ? " (deactivated)" : ""}</option>)}
            </select>
          </div>
        </div>

        <div className="ac-fieldset-title">Other side</div>
        <div className="ac-row2">
          <div className="ac-field">
            <label>Their solicitor</label>
            <input value={f.otherSideSolicitor} onChange={set("otherSideSolicitor")} />
          </div>
          <div className="ac-field">
            <label>Their email</label>
            <input value={f.otherSideSolicitorEmail} onChange={set("otherSideSolicitorEmail")} />
          </div>
        </div>
        {conv && <div className="ac-row2">
          <div className="ac-field">
            <label>Estate agent</label>
            <input value={f.estateAgent} onChange={set("estateAgent")} />
          </div>
          <div className="ac-field">
            <label>Lender</label>
            <input value={f.lender} onChange={set("lender")} />
          </div>
        </div>}

        </>)}
        {show("dates") && (<>
        <div className="ac-fieldset-title">Key dates</div>
        <div className="ac-row2">
          <div className="ac-field">
            <label>Target exchange</label>
            <input type="date" value={f.targetExchange} onChange={set("targetExchange")} />
          </div>
          <div className="ac-field">
            <label>Target completion</label>
            <input type="date" value={f.targetCompletion} onChange={set("targetCompletion")} />
          </div>
        </div>
        <div className="ac-row2">
          <div className="ac-field">
            <label>Actual exchange</label>
            <input type="date" value={f.actualExchange} onChange={set("actualExchange")} />
          </div>
          <div className="ac-field">
            <label>Actual completion</label>
            <input type="date" value={f.actualCompletion} onChange={set("actualCompletion")} />
          </div>
        </div>
        <div className="ac-row2">
          <div className="ac-field">
            <label>Mortgage offer expiry</label>
            <input type="date" value={f.mortgageOfferExpiry} onChange={set("mortgageOfferExpiry")} />
          </div>
          <div className="ac-field">
            <label>OS1 priority expires</label>
            <input type="date" value={f.os1PriorityExpiry || ""} onChange={set("os1PriorityExpiry")} title="From the Land Registry OS1 search result" />
          </div>
        </div>

        </>)}
        {show("chain") && (<>
        <div className="ac-fieldset-title">Chain</div>
        <ChainPicker
          matter={matter}
          allMatters={allMatters}
          selectedIds={f.linkedMatterIds}
          onToggle={toggleLink}
        />

        </>)}
        {error && <div style={{ color: "var(--danger)", fontSize: 12.5, marginBottom: 10 }}>{error}</div>}
        <button className="ac-submit" type="submit" onClick={submit}><Check size={14} /> Save changes</button>
      </form>
    </div>
  );
}

/* ---------------------------------------------------------------------- */
/* Log update / case note                                                 */
/* ---------------------------------------------------------------------- */

function AddNoteForm({ onClose, onAdd }) {
  const [text, setText] = useState("");
  const [error, setError] = useState("");

  function submit(e) {
    e.preventDefault();
    if (!text.trim()) {
      setError("Enter a note before logging it.");
      return;
    }
    onAdd(text.trim());
  }

  return (
    <div className="ac-overlay center" onClick={onClose}>
      <form className="ac-modal" onClick={(e) => e.stopPropagation()} onSubmit={submit}>
        <div className="ac-modal-head">
          <h2>Log an update</h2>
          <button type="button" className="ac-iconbtn" onClick={onClose}><X size={18} /></button>
        </div>
        <div className="ac-field">
          <label>Note</label>
          <DictTextarea
            value={text}
            onChange={(e) => setText(e.target.value)}
            placeholder="e.g. Called client re: mortgage offer, they confirmed acceptance. Chasing seller's solicitor for search results tomorrow."
            style={{ minHeight: 110 }}
            autoFocus
          />
        </div>
        <p style={{ fontSize: 11.5, color: "var(--slate)", margin: "0 0 14px" }}>
          This is added to the matter's activity timeline with today's date — a running case diary alongside documents and emails.
        </p>
        {error && <div style={{ color: "var(--danger)", fontSize: 12.5, marginBottom: 10 }}>{error}</div>}
        <button className="ac-submit" type="submit" onClick={submit}><StickyNote size={14} /> Add to timeline</button>
      </form>
    </div>
  );
}

/* ---------------------------------------------------------------------- */
/* Enquiries                                                               */
/* ---------------------------------------------------------------------- */

function AddEnquiryForm({ onClose, onAdd }) {
  const [question, setQuestion] = useState("");
  const [error, setError] = useState("");

  function submit(e) {
    e.preventDefault();
    if (!question.trim()) {
      setError("Enter the enquiry text before adding it.");
      return;
    }
    onAdd(question.trim());
  }

  return (
    <div className="ac-overlay center" onClick={onClose}>
      <form className="ac-modal" onClick={(e) => e.stopPropagation()} onSubmit={submit}>
        <div className="ac-modal-head">
          <h2>Add enquiry</h2>
          <button type="button" className="ac-iconbtn" onClick={onClose}><X size={18} /></button>
        </div>
        <div className="ac-field">
          <label>Enquiry</label>
          <DictTextarea
            value={question}
            onChange={(e) => setQuestion(e.target.value)}
            placeholder="e.g. Please confirm whether any disputes have arisen with neighbouring owners in the last 3 years."
            style={{ minHeight: 90 }}
            autoFocus
          />
        </div>
        {error && <div style={{ color: "var(--danger)", fontSize: 12.5, marginBottom: 10 }}>{error}</div>}
        <button className="ac-submit" type="submit" onClick={submit}><FileSearch size={14} /> Add enquiry</button>
      </form>
    </div>
  );
}


function StandardEnquiriesModal({ onClose, onAdd }) {
  const allQuestions = STANDARD_ENQUIRIES.flatMap((g) => g.items);
  const defaultSelected = new Set(
    STANDARD_ENQUIRIES.filter((g) => g.category !== "Leasehold only").flatMap((g) => g.items)
  );
  const [selected, setSelected] = useState(defaultSelected);

  function toggle(q) {
    setSelected((prev) => {
      const next = new Set(prev);
      next.has(q) ? next.delete(q) : next.add(q);
      return next;
    });
  }

  function toggleCategory(items, allOn) {
    setSelected((prev) => {
      const next = new Set(prev);
      items.forEach((q) => (allOn ? next.delete(q) : next.add(q)));
      return next;
    });
  }

  function submit(e) {
    e.preventDefault();
    if (selected.size === 0) return;
    onAdd(allQuestions.filter((q) => selected.has(q)));
  }

  return (
    <div className="ac-overlay center" onClick={onClose}>
      <form className="ac-modal" onClick={(e) => e.stopPropagation()} onSubmit={submit} style={{ width: 600 }}>
        <div className="ac-modal-head">
          <h2>Standard pre-contract enquiries</h2>
          <button type="button" className="ac-iconbtn" onClick={onClose}><X size={18} /></button>
        </div>
        <p style={{ fontSize: 11.5, color: "var(--slate)", marginTop: -6, marginBottom: 14 }}>
          A general-purpose set of common residential enquiries. Review and tailor to the specific property before sending — this is a starting point, not a substitute for judgement on the file. Leasehold questions are unticked by default.
        </p>
        <div style={{ maxHeight: 380, overflowY: "auto", border: "1px solid var(--line)", borderRadius: 8, padding: "4px 14px" }}>
          {STANDARD_ENQUIRIES.map((g) => {
            const allOn = g.items.every((q) => selected.has(q));
            return (
              <div key={g.category} style={{ padding: "10px 0", borderBottom: "1px solid var(--line)" }}>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 6 }}>
                  <span style={{ fontSize: 11.5, fontWeight: 700, textTransform: "uppercase", letterSpacing: "0.04em", color: "var(--slate)" }}>{g.category}</span>
                  <button type="button" className="ac-tablebtn" onClick={() => toggleCategory(g.items, allOn)}>{allOn ? "Deselect all" : "Select all"}</button>
                </div>
                {g.items.map((q) => (
                  <label key={q} style={{ display: "flex", alignItems: "flex-start", gap: 8, fontSize: 12.5, fontWeight: 400, textTransform: "none", color: "var(--ink-soft)", padding: "5px 0", lineHeight: 1.4 }}>
                    <input type="checkbox" checked={selected.has(q)} onChange={() => toggle(q)} style={{ width: "auto", marginTop: 2, flexShrink: 0 }} />
                    {q}
                  </label>
                ))}
              </div>
            );
          })}
        </div>
        <button className="ac-submit" type="submit" onClick={submit}><FileSearch size={14} /> Add {selected.size} enquir{selected.size === 1 ? "y" : "ies"}</button>
      </form>
    </div>
  );
}

function StandardTasksForm({ matter, users, onClose, onAdd }) {
  const groups = Object.entries(STANDARD_TASKS[matter.type] || {})
    .map(([idx, items]) => ({ idx: Number(idx), stage: stagesOf(matter)[Number(idx)]?.name || "", items: items.map(([text, role]) => ({ text, role })) }))
    .sort((a, b) => a.idx - b.idx);
  const existing = new Set(matter.tasks.map((t) => t.description.trim().toLowerCase()));
  const isExisting = (t) => existing.has(t.toLowerCase());
  // Pre-tick everything from the current stage onwards that isn't already on the file.
  const [selected, setSelected] = useState(
    () => new Set(groups.filter((g) => g.idx >= matter.currentStageIndex).flatMap((g) => g.items.map((i) => i.text)).filter((t) => !isExisting(t)))
  );
  // Suggested assignee per task, by role: secretary/assistant working for the fee earner, else the fee earner.
  const [assignees, setAssignees] = useState(
    () => Object.fromEntries(groups.flatMap((g) => g.items).map((i) => [i.text, suggestAssignee(i.role, matter, users)]))
  );
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  function toggle(t) {
    setSelected((prev) => { const next = new Set(prev); next.has(t) ? next.delete(t) : next.add(t); return next; });
  }
  function toggleGroup(items, allOn) {
    setSelected((prev) => {
      const next = new Set(prev);
      items.map((i) => i.text).filter((t) => !isExisting(t)).forEach((t) => (allOn ? next.delete(t) : next.add(t)));
      return next;
    });
  }

  async function submit(e) {
    e.preventDefault();
    if (!selected.size) return;
    setBusy(true); setError("");
    try {
      await onAdd(groups.flatMap((g) => g.items).filter((i) => selected.has(i.text))
        .map((i) => ({ description: i.text, assignedTo: assignees[i.text] || null })));
    } catch (err) {
      setError(err.message || "Couldn't add the tasks.");
      setBusy(false);
    }
  }

  return (
    <div className="ac-overlay center" onClick={onClose}>
      <form className="ac-modal" onClick={(e) => e.stopPropagation()} onSubmit={submit} style={{ width: 760 }}>
        <div className="ac-modal-head">
          <h2>Standard tasks — {matter.type.toLowerCase()}</h2>
          <button type="button" className="ac-iconbtn" onClick={onClose}><X size={18} /></button>
        </div>
        <p style={{ fontSize: 11.5, color: "var(--slate)", marginTop: -6, marginBottom: 14 }}>
          Tasks for the current stage ({stagesOf(matter)[matter.currentStageIndex]?.name}) onwards are pre-selected, and each is assigned to the usual person for that kind of work — the fee earner, or their secretary/assistant. Change any you like. Tasks already on this file are greyed out.
        </p>
        <div style={{ maxHeight: 440, overflowY: "auto", border: "1px solid var(--line)", borderRadius: 4, padding: "4px 14px" }}>
          {groups.map((g) => {
            const available = g.items.filter((i) => !isExisting(i.text));
            const allOn = available.length > 0 && available.every((i) => selected.has(i.text));
            return (
              <div key={g.idx} style={{ padding: "10px 0", borderBottom: "1px solid var(--line)" }}>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 6 }}>
                  <span style={{ fontSize: 11.5, fontWeight: 700, textTransform: "uppercase", letterSpacing: "0.04em", color: g.idx === matter.currentStageIndex ? "var(--brass)" : "var(--slate)" }}>
                    {g.idx + 1}. {g.stage}{g.idx === matter.currentStageIndex ? " (current)" : ""}
                  </span>
                  {available.length > 0 && <button type="button" className="ac-tablebtn" onClick={() => toggleGroup(g.items, allOn)}>{allOn ? "Deselect all" : "Select all"}</button>}
                </div>
                {g.items.map(({ text: t }) => (
                  <div key={t} style={{ display: "flex", alignItems: "flex-start", gap: 10, padding: "4px 0" }}>
                    <label style={{ flex: 1, display: "flex", alignItems: "flex-start", gap: 8, fontSize: 12.5, fontWeight: 400, textTransform: "none", color: isExisting(t) ? "var(--slate-light)" : "var(--ink-soft)", lineHeight: 1.4, margin: 0 }}>
                      <input type="checkbox" disabled={isExisting(t)} checked={!isExisting(t) && selected.has(t)} onChange={() => toggle(t)} style={{ width: "auto", marginTop: 2, flexShrink: 0 }} />
                      {t}{isExisting(t) ? " (already on file)" : ""}
                    </label>
                    {!isExisting(t) && selected.has(t) && (
                      <AssigneeSelect compact matter={matter} users={users} value={assignees[t]} onChange={(v) => setAssignees((prev) => ({ ...prev, [t]: v }))} />
                    )}
                  </div>
                ))}
              </div>
            );
          })}
        </div>
        {error && <p style={{ color: "var(--danger)", fontSize: 12.5 }}>{error}</p>}
        <button className="ac-submit" type="submit" disabled={busy || !selected.size}><ListChecks size={14} /> {busy ? "Adding…" : `Add ${selected.size} task${selected.size === 1 ? "" : "s"}`}</button>
      </form>
    </div>
  );
}

function StandardSearchesModal({ onClose, onAdd }) {
  const allTypes = STANDARD_SEARCHES.flatMap((g) => g.items);
  const defaultSelected = new Set(
    STANDARD_SEARCHES.filter((g) => g.category.startsWith("Core")).flatMap((g) => g.items)
  );
  const [selected, setSelected] = useState(defaultSelected);

  function toggle(t) {
    setSelected((prev) => {
      const next = new Set(prev);
      next.has(t) ? next.delete(t) : next.add(t);
      return next;
    });
  }

  function toggleCategory(items, allOn) {
    setSelected((prev) => {
      const next = new Set(prev);
      items.forEach((t) => (allOn ? next.delete(t) : next.add(t)));
      return next;
    });
  }

  function submit(e) {
    e.preventDefault();
    if (selected.size === 0) return;
    onAdd(allTypes.filter((t) => selected.has(t)));
  }

  return (
    <div className="ac-overlay center" onClick={onClose}>
      <form className="ac-modal" onClick={(e) => e.stopPropagation()} onSubmit={submit} style={{ width: 600 }}>
        <div className="ac-modal-head">
          <h2>Standard searches</h2>
          <button type="button" className="ac-iconbtn" onClick={onClose}><X size={18} /></button>
        </div>
        <p style={{ fontSize: 11.5, color: "var(--slate)", marginTop: -6, marginBottom: 14 }}>
          The three core searches are pre-selected — regional searches depend on the property's location, so review those against the title and local knowledge before ordering. All are added with today's order date and a 14-day expected return, editable afterward.
        </p>
        <div style={{ maxHeight: 380, overflowY: "auto", border: "1px solid var(--line)", borderRadius: 4, padding: "4px 14px" }}>
          {STANDARD_SEARCHES.map((g) => {
            const allOn = g.items.every((t) => selected.has(t));
            return (
              <div key={g.category} style={{ padding: "10px 0", borderBottom: "1px solid var(--line)" }}>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 6 }}>
                  <span style={{ fontSize: 11.5, fontWeight: 700, textTransform: "uppercase", letterSpacing: "0.04em", color: "var(--slate)" }}>{g.category}</span>
                  <button type="button" className="ac-tablebtn" onClick={() => toggleCategory(g.items, allOn)}>{allOn ? "Deselect all" : "Select all"}</button>
                </div>
                {g.items.map((t) => (
                  <label key={t} style={{ display: "flex", alignItems: "flex-start", gap: 8, fontSize: 12.5, fontWeight: 400, textTransform: "none", color: "var(--ink-soft)", padding: "5px 0", lineHeight: 1.4 }}>
                    <input type="checkbox" checked={selected.has(t)} onChange={() => toggle(t)} style={{ width: "auto", marginTop: 2, flexShrink: 0 }} />
                    {t}
                  </label>
                ))}
              </div>
            );
          })}
        </div>
        <button className="ac-submit" type="submit" onClick={submit}><ShieldCheck size={14} /> Order {selected.size} search{selected.size === 1 ? "" : "es"}</button>
      </form>
    </div>
  );
}

function EmailEnquiriesModal({ matter, onClose, onSend }) {
  const outstanding = matter.enquiries.filter((q) => q.status === "Outstanding");
  const [to, setTo] = useState(matter.parties.otherSideSolicitorEmail || "");
  const defaultBody =
    `Dear Sirs,\n\nWe act for our client in connection with the above matter and raise the following pre-contract enquiries:\n\n` +
    outstanding.map((q) => `${q.number}. ${q.question}`).join("\n\n") +
    `\n\nWe should be grateful for your replies at your earliest convenience.\n\nKind regards`;
  const [subject, setSubject] = useState(`Pre-contract enquiries – ${matter.reference} – ${matter.address}`);
  const [body, setBody] = useState(defaultBody);
  const [error, setError] = useState("");

  function openInEmailClient() {
    const mailto = `mailto:${encodeURIComponent(to)}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
    window.open(mailto, "_blank");
  }

  function submit(e) {
    e.preventDefault();
    if (!to.trim()) {
      setError("Enter the recipient's email address.");
      return;
    }
    openInEmailClient();
    onSend({ to: to.trim(), subject, body, count: outstanding.length });
  }

  return (
    <div className="ac-overlay center" onClick={onClose}>
      <form className="ac-modal" onClick={(e) => e.stopPropagation()} onSubmit={submit} style={{ width: 560 }}>
        <div className="ac-modal-head">
          <h2>Email enquiries to other side</h2>
          <button type="button" className="ac-iconbtn" onClick={onClose}><X size={18} /></button>
        </div>
        <p style={{ fontSize: 11.5, color: "var(--slate)", marginTop: -6, marginBottom: 14 }}>
          This opens your email client with the {outstanding.length} outstanding enquir{outstanding.length === 1 ? "y" : "ies"} pre-filled, and logs a copy on this file. You'll still need to hit send from your own mailbox.
        </p>
        <div className="ac-field">
          <label>To</label>
          <input value={to} onChange={(e) => setTo(e.target.value)} placeholder="conveyancing@theirfirm.co.uk" />
        </div>
        <div className="ac-field">
          <label>Subject</label>
          <input value={subject} onChange={(e) => setSubject(e.target.value)} />
        </div>
        <div className="ac-field">
          <label>Message</label>
          <DictTextarea value={body} onChange={(e) => setBody(e.target.value)} style={{ minHeight: 220, fontFamily: "var(--font-mono)", fontSize: 12 }} />
        </div>
        {error && <div style={{ color: "var(--danger)", fontSize: 12.5, marginBottom: 10 }}>{error}</div>}
        <button className="ac-submit" type="submit" onClick={submit}><Send size={14} /> Open in email client & log</button>
      </form>
    </div>
  );
}

/* ---------------------------------------------------------------------- */
/* Searches                                                                */
/* ---------------------------------------------------------------------- */

function AddSearchForm({ onClose, onAdd }) {
  const [f, setF] = useState({ type: SEARCH_TYPES[0], customType: "", dateOrdered: todayISO(), expectedReturn: "" });
  const [error, setError] = useState("");
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });

  function submit(e) {
    e.preventDefault();
    const type = f.type === "Other" ? f.customType.trim() : f.type;
    if (!type) {
      setError("Enter a search name.");
      return;
    }
    onAdd({ type, dateOrdered: f.dateOrdered, expectedReturn: f.expectedReturn });
  }

  return (
    <div className="ac-overlay center" onClick={onClose}>
      <form className="ac-modal" onClick={(e) => e.stopPropagation()} onSubmit={submit}>
        <div className="ac-modal-head">
          <h2>Add search</h2>
          <button type="button" className="ac-iconbtn" onClick={onClose}><X size={18} /></button>
        </div>
        <div className="ac-field">
          <label>Search type</label>
          <select value={f.type} onChange={set("type")}>
            {SEARCH_TYPES.map((t) => <option key={t} value={t}>{t}</option>)}
          </select>
        </div>
        {f.type === "Other" && (
          <div className="ac-field">
            <label>Search name</label>
            <input value={f.customType} onChange={set("customType")} placeholder="e.g. Coal Authority Search" autoFocus />
          </div>
        )}
        <div className="ac-row2">
          <div className="ac-field">
            <label>Date ordered</label>
            <input type="date" value={f.dateOrdered} onChange={set("dateOrdered")} />
          </div>
          <div className="ac-field">
            <label>Expected return</label>
            <input type="date" value={f.expectedReturn} onChange={set("expectedReturn")} />
          </div>
        </div>
        {error && <div style={{ color: "var(--danger)", fontSize: 12.5, marginBottom: 10 }}>{error}</div>}
        <button className="ac-submit" type="submit" onClick={submit}><ShieldCheck size={14} /> Add search</button>
      </form>
    </div>
  );
}

const IMPORT_TEMPLATE_HEADERS = [
  "Reference", "Address", "Client", "Type", "Price", "Stage", "Fee Earner", "Supervisor",
  "Other Side Solicitor", "Other Side Solicitor Email", "Estate Agent", "Lender",
  "Date Instructed", "Target Exchange", "Target Completion", "Actual Exchange", "Actual Completion",
  "Mortgage Offer Expiry", "Notes",
  "Client Address", "Client Email", "Client Phone", "Salutation", "Tenure", "Title Number",
  "Registered Proprietor", "Lease Term", "Ground Rent", "Service Charge", "Deposit", "SDLT", "Mortgage Conditions",
];
const IMPORT_TEMPLATE_EXAMPLE = [
  "", "14 Example Road, Bath, BA1 1AA", "J & K Example", "Purchase", "£350,000", "Searches", "", "",
  "Smith & Co LLP", "conveyancing@smithco.example", "Example Estates", "Nationwide",
  "01/09/2026", "20/11/2026", "04/12/2026", "", "", "31/01/2027", "Imported from the old system",
  "22 Current Street, Bath, BA2 2BB", "j.example@example.com", "07700 900123", "Mr and Mrs Example", "Freehold", "AV123456",
  "Alan Seller", "", "", "", "£35,000", "£7,500", "",
];
const MAX_IMPORT_ROWS = 1000;

function downloadImportTemplate() {
  const csv = Papa.unparse([IMPORT_TEMPLATE_HEADERS, IMPORT_TEMPLATE_EXAMPLE]);
  const url = URL.createObjectURL(new Blob(["\ufeff" + csv], { type: "text/csv;charset=utf-8" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = "matters-import-template.csv";
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

function ImportMattersForm({ onClose, onImported }) {
  const [fileName, setFileName] = useState("");
  const [rows, setRows] = useState(null);
  const [check, setCheck] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [imported, setImported] = useState(null);

  function pickFile(e) {
    const file = e.target.files[0];
    e.target.value = "";
    if (!file) return;
    setError(""); setCheck(null); setRows(null); setFileName(file.name);
    if (!/\.csv$/i.test(file.name)) {
      setError("Please choose a .csv file. In Excel: File → Save As → \"CSV UTF-8 (Comma delimited)\".");
      return;
    }
    Papa.parse(file, {
      header: true,
      skipEmptyLines: "greedy",
      transformHeader: (h) => h.replace(/^\ufeff/, "").trim(),
      complete: async (result) => {
        const data = result.data;
        if (!data.length) return setError("That file has no rows under the header line.");
        if (data.length > MAX_IMPORT_ROWS) return setError(`That file has ${data.length} rows — import at most ${MAX_IMPORT_ROWS} at a time. Split it into smaller files.`);
        setRows(data);
        setBusy(true);
        try {
          setCheck(await api.importMatters(data, true));
        } catch (err) {
          setError(err.message || "Couldn't check the file.");
        } finally {
          setBusy(false);
        }
      },
      error: () => setError("Couldn't read that file."),
    });
  }

  async function runImport() {
    setBusy(true);
    setError("");
    try {
      const result = await api.importMatters(rows, false);
      setImported(result.imported);
      onImported();
    } catch (err) {
      setError(err.message || "The import failed — nothing was imported.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="ac-overlay center" onClick={busy ? undefined : onClose}>
      <div className="ac-modal wide" onClick={(e) => e.stopPropagation()}>
        <div className="ac-modal-head">
          <h2>Import matters</h2>
          <button type="button" className="ac-iconbtn" onClick={onClose} disabled={busy}><X size={18} /></button>
        </div>

        {imported !== null ? (
          <>
            <p style={{ fontSize: 14 }}><CheckCircle2 size={15} style={{ verticalAlign: -3, color: "var(--success)" }} /> {imported} matter{imported === 1 ? "" : "s"} imported.</p>
            <button className="ac-submit" type="button" onClick={onClose}><Check size={14} /> Done</button>
          </>
        ) : (
          <>
            <ol style={{ fontSize: 13, lineHeight: 1.55, paddingLeft: 18, margin: "0 0 14px" }}>
              <li>
                <button type="button" className="ac-tablebtn" onClick={downloadImportTemplate} style={{ display: "inline-flex", alignItems: "center", gap: 4 }}>
                  <Download size={12} /> Download the template
                </button>{" "}
                and fill in one row per matter (or use your own spreadsheet with similar column names).
              </li>
              <li><strong>Address</strong>, <strong>Client</strong> and <strong>Type</strong> (Sale, Purchase or Remortgage) are required. Dates as DD/MM/YYYY. Stage as a name (e.g. <em>Searches</em>) or number 1–12. Fee earner and supervisor by name or email. Leave Reference blank to get a new CV- number.</li>
              <li>In Excel, save it with <em>File → Save As → CSV UTF-8</em>, then choose it below. You'll see a check before anything is saved.</li>
            </ol>

            <div className="ac-field">
              <label>Spreadsheet (.csv, up to {MAX_IMPORT_ROWS} rows)</label>
              <input type="file" accept=".csv,text/csv" onChange={pickFile} disabled={busy} />
            </div>

            {busy && !check && <p style={{ fontSize: 13, color: "var(--slate)" }}>Checking {fileName}…</p>}
            {error && <p style={{ fontSize: 13, color: "var(--danger)" }}>{error}</p>}

            {check && (
              <div style={{ fontSize: 13 }}>
                <p style={{ margin: "6px 0" }}>
                  <strong>{check.valid}</strong> matter{check.valid === 1 ? "" : "s"} ready to import
                  {check.errors.length > 0 && <> · <strong style={{ color: "var(--danger)" }}>{check.errors.length}</strong> row{check.errors.length === 1 ? "" : "s"} with problems</>}
                </p>
                {check.ignoredHeaders.length > 0 && (
                  <p style={{ margin: "6px 0", color: "var(--slate)" }}>Columns not recognised (will be ignored): {check.ignoredHeaders.join(", ")}</p>
                )}
                {check.errors.length > 0 && (
                  <>
                    <p style={{ margin: "10px 0 0" }}>Fix these rows in your spreadsheet, save it again, and re-choose the file. Nothing is imported until every row is OK.</p>
                    <table className="ac-import-errors">
                      <tbody>
                        {check.errors.slice(0, 200).map((e) => (
                          <tr key={e.row}><td>Row {e.row}</td><td>{e.messages.map((m, i) => <div key={i}>{m}</div>)}</td></tr>
                        ))}
                      </tbody>
                    </table>
                    {check.errors.length > 200 && <p style={{ color: "var(--slate)" }}>…and {check.errors.length - 200} more rows.</p>}
                  </>
                )}
                {check.errors.length === 0 && check.valid > 0 && (
                  <button className="ac-submit" type="button" onClick={runImport} disabled={busy} style={{ marginTop: 12 }}>
                    <Upload size={14} /> {busy ? "Importing…" : `Import ${check.valid} matter${check.valid === 1 ? "" : "s"}`}
                  </button>
                )}
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
}

const ROLE_LABELS = { secretary: "Secretary", assistant: "Assistant", fee_earner: "Fee earner", supervisor: "Supervisor", admin: "Admin" };
const isSupportRole = (role) => role === "secretary" || role === "assistant";
const isFeeEarnerRole = (role) => role === "fee_earner" || role === "supervisor";
const AUDIT_VERBS = { "password reset": "reset the password for" };

/** Readable temporary password (no 0/O/1/l look-alikes), 12 characters. */
function makeTempPassword() {
  const chars = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789";
  const bytes = new Uint32Array(12);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => chars[b % chars.length]).join("");
}

function StaffForm({ initial, users, selfId, onCancel, onSave, isNew, firmDepartments }) {
  const [f, setF] = useState({
    name: "", email: "", role: "fee_earner", supervisorId: "", password: isNew ? makeTempPassword() : "",
    departments: firmDepartments.length === 1 ? [...firmDepartments] : [], allDepartments: false, ...initial,
  });
  const toggleDept = (d) => setF((prev) => ({ ...prev, departments: prev.departments.includes(d) ? prev.departments.filter((x) => x !== d) : [...prev.departments, d] }));
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });

  async function submit(e) {
    e.preventDefault();
    if (!f.name.trim() || !f.email.trim()) return setError("Name and email are required.");
    if (isNew && f.password.length < 10) return setError("The temporary password must be at least 10 characters.");
    if (f.role !== "admin" && !f.allDepartments && !f.departments.length) return setError("Tick the department(s) they work in, or All departments.");
    setSaving(true);
    setError("");
    try {
      await onSave(f);
    } catch (err) {
      setError(err.message || "Couldn't save.");
      setSaving(false);
    }
  }

  return (
    <form onSubmit={submit} style={{ marginTop: 10 }}>
      <div className="ac-row2">
        <div className="ac-field"><label>Name</label><input value={f.name} onChange={set("name")} autoFocus /></div>
        <div className="ac-field"><label>Email (their login)</label><input type="email" value={f.email} onChange={set("email")} /></div>
      </div>
      <div className="ac-row2">
        <div className="ac-field">
          <label>Role</label>
          <select value={f.role} onChange={set("role")}>
            {Object.entries(ROLE_LABELS).map(([k, label]) => <option key={k} value={k}>{label}</option>)}
          </select>
        </div>
        <div className="ac-field">
          <label>{isSupportRole(f.role) ? "Works for (fee earner)" : "Supervisor"}</label>
          <select value={f.supervisorId || ""} onChange={set("supervisorId")}>
            <option value="">— None —</option>
            {users
              .filter((u) => u.active && u.id !== selfId && (!isSupportRole(f.role) || isFeeEarnerRole(u.role)))
              .map((u) => <option key={u.id} value={u.id}>{u.name} ({ROLE_LABELS[u.role]})</option>)}
          </select>
        </div>
      </div>
      {f.role !== "secretary" && (
        <div className="ac-field" style={{ maxWidth: 220 }}>
          <label>Hourly rate (£, before VAT)</label>
          <input type="number" min="0" step="1" value={f.hourlyRate ?? ""} onChange={set("hourlyRate")} placeholder="e.g. 200" />
        </div>
      )}
      <div className="ac-field">
        <label>Departments they can see</label>
        {f.role === "admin" ? (
          <div style={{ fontSize: 12.5, color: "var(--slate)" }}>Admins see every department.</div>
        ) : (
          <div className="ac-dept-ticks">
            <label className="ac-dept-tick all">
              <input type="checkbox" checked={f.allDepartments} onChange={(e) => setF({ ...f, allDepartments: e.target.checked })} />
              All departments <span>(e.g. partners, compliance)</span>
            </label>
            {!f.allDepartments && firmDepartments.map((d) => (
              <label key={d} className="ac-dept-tick">
                <input type="checkbox" checked={f.departments.includes(d)} onChange={() => toggleDept(d)} /> {areaName(d)}
              </label>
            ))}
          </div>
        )}
      </div>
      {isNew && (
        <div className="ac-field">
          <label>Temporary password — give this to them; they can change it after logging in</label>
          <div style={{ display: "flex", gap: 6 }}>
            <input value={f.password} onChange={set("password")} style={{ fontFamily: "var(--font-mono)" }} />
            <button type="button" className="ac-tablebtn" onClick={() => setF({ ...f, password: makeTempPassword() })}>New</button>
          </div>
        </div>
      )}
      {error && <p style={{ color: "var(--danger)", fontSize: 12.5 }}>{error}</p>}
      <div style={{ display: "flex", gap: 8 }}>
        <button className="ac-submit" type="submit" disabled={saving} style={{ flex: 1 }}><Check size={14} /> {saving ? "Saving…" : isNew ? "Add staff member" : "Save"}</button>
        <button className="ac-tablebtn" type="button" onClick={onCancel}>Cancel</button>
      </div>
    </form>
  );
}

function StaffPanel({ users, currentUserId, onClose, onChanged, firmDepartments }) {
  const [adding, setAdding] = useState(false);
  const [editingId, setEditingId] = useState(null);
  const [notice, setNotice] = useState(null);
  const [audit, setAudit] = useState([]);
  const nameOf = (id) => users.find((u) => u.id === id)?.name;

  const loadAudit = useCallback(() => api.getStaffAudit().then(setAudit).catch(() => {}), []);
  useEffect(() => { loadAudit(); }, [loadAudit]);

  async function afterChange(message) {
    await onChanged();
    await loadAudit();
    setNotice(message);
  }

  async function add(f) {
    await api.createUser({ name: f.name, email: f.email, role: f.role, supervisorId: f.supervisorId || null, password: f.password, departments: f.departments, allDepartments: f.allDepartments, hourlyRate: f.hourlyRate ?? null });
    setAdding(false);
    await afterChange({ text: `${f.name} added. Their login is ${f.email.trim().toLowerCase()} with temporary password:`, secret: f.password });
  }

  async function save(id, f) {
    await api.updateUser(id, {
      name: f.name, email: f.email, role: f.role, supervisorId: f.supervisorId || null,
      // Only departments the firm still runs (one may have been switched off since).
      departments: f.departments.filter((d) => firmDepartments.includes(d)), allDepartments: f.allDepartments,
      hourlyRate: f.hourlyRate === "" || f.hourlyRate === undefined ? null : f.hourlyRate,
    });
    setEditingId(null);
    await afterChange({ text: `${f.name} updated.` });
  }

  async function setActive(u, active) {
    if (!active && !(await confirmAction(`Deactivate ${u.name}? They'll be logged out straight away and won't be able to log in. Their matters stay as they are.`, { confirmLabel: "Deactivate", danger: true }))) return;
    try {
      await api.updateUser(u.id, { active });
      await afterChange({ text: `${u.name} ${active ? "reactivated" : "deactivated"}.` });
    } catch (err) {
      notify(err.message);
    }
  }

  async function resetPassword(u) {
    const password = makeTempPassword();
    if (!(await confirmAction(`Set a new temporary password for ${u.name}? Their current password will stop working.`, { confirmLabel: "Reset password" }))) return;
    try {
      await api.resetUserPassword(u.id, password);
      await afterChange({ text: `New temporary password for ${u.name}:`, secret: password });
    } catch (err) {
      notify(err.message);
    }
  }

  return (
    <div className="ac-overlay" onClick={onClose}>
      <div className="ac-panel wide" onClick={(e) => e.stopPropagation()}>
        <div className="ac-panel-head">
          <h2>Staff</h2>
          <button type="button" className="ac-iconbtn" onClick={onClose}><X size={18} /></button>
        </div>

        <div className="ac-role-guide">
          <strong>Secretary / Assistant</strong> — works for a fee earner and sees their matters. Stage moves go to the fee earner for sign-off. <br />
          <strong>Fee earner</strong> — runs their own matters, moves stages and signs off their team's requests. <br />
          <strong>Supervisor</strong> — a fee earner who also oversees others; can sign off on their matters too. <br />
          <strong>Admin</strong> — system role: sees every matter, manages staff, imports and settings. Doesn't sign off stage moves.
        </div>

        {notice && (
          <div className="ac-card" style={{ background: "var(--success-bg)", borderColor: "var(--success)", padding: "10px 14px" }}>
            <div style={{ fontSize: 13 }}>{notice.text}</div>
            {notice.secret && (
              <>
                <div style={{ fontFamily: "var(--font-mono)", fontSize: 16, margin: "6px 0", userSelect: "all" }}>{notice.secret}</div>
                <div style={{ fontSize: 11.5, color: "var(--slate)" }}>Copy it now and give it to them securely — it won't be shown again.</div>
              </>
            )}
            <button className="ac-tablebtn" style={{ marginTop: 6 }} onClick={() => setNotice(null)}>Dismiss</button>
          </div>
        )}

        {adding ? (
          <div className="ac-staff-row">
            <div className="ac-staff-name">New staff member</div>
            <StaffForm isNew users={users} firmDepartments={firmDepartments} onCancel={() => setAdding(false)} onSave={add} />
          </div>
        ) : (
          <button className="ac-newbtn" style={{ marginBottom: 14 }} onClick={() => { setAdding(true); setNotice(null); }}><Plus size={15} /> Add staff member</button>
        )}

        {users.map((u) => (
          <div key={u.id} className={`ac-staff-row ${u.active ? "" : "inactive"}`}>
            <div className="ac-staff-top">
              <div style={{ minWidth: 0 }}>
                <div className="ac-staff-name">{u.name}{u.id === currentUserId ? " (you)" : ""}</div>
                <div className="ac-staff-meta">{u.email}</div>
                <div className="ac-staff-meta">
                  {ROLE_LABELS[u.role]}{u.supervisor_id ? ` · ${isSupportRole(u.role) ? "works for" : "supervised by"} ${nameOf(u.supervisor_id) || "—"}` : ""}
                </div>
                <div className="ac-staff-meta">
                  {u.role === "admin" || u.all_departments ? "All departments" : (u.departments || []).map(areaName).join(", ") || "No departments"}
                  {u.hourly_rate ? ` · £${Number(u.hourly_rate)}/hour` : ""}
                </div>
              </div>
              <span className={`ac-pill ${u.active ? "ac-pill--closed" : "ac-pill--setup"}`}>{u.active ? "Active" : "Deactivated"}</span>
            </div>
            {editingId === u.id ? (
              <StaffForm
                users={users}
                selfId={u.id}
                firmDepartments={firmDepartments}
                initial={{ name: u.name, email: u.email, role: u.role, supervisorId: u.supervisor_id || "", departments: u.departments || [], allDepartments: !!u.all_departments, hourlyRate: u.hourly_rate === null || u.hourly_rate === undefined ? "" : Number(u.hourly_rate) }}
                onCancel={() => setEditingId(null)}
                onSave={(f) => save(u.id, f)}
              />
            ) : (
              <div className="ac-staff-actions">
                <button className="ac-tablebtn" onClick={() => { setEditingId(u.id); setNotice(null); }}>Edit</button>
                {u.active && <button className="ac-tablebtn" onClick={() => resetPassword(u)}>Reset password</button>}
                {u.id !== currentUserId && (
                  u.active
                    ? <button className="ac-tablebtn" onClick={() => setActive(u, false)}>Deactivate</button>
                    : <button className="ac-tablebtn" onClick={() => setActive(u, true)}>Reactivate</button>
                )}
              </div>
            )}
          </div>
        ))}

        <div className="ac-fieldset-title" style={{ marginTop: 20 }}>Recent changes</div>
        {audit.length === 0 && <p style={{ fontSize: 12.5, color: "var(--slate)" }}>No staff changes recorded yet.</p>}
        {audit.slice(0, 30).map((a) => (
          <div key={a.id} className="ac-audit-row">
            <span style={{ fontFamily: "var(--font-mono)", color: "var(--slate)" }}>{new Date(a.occurred_at).toLocaleString("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })}</span>
            {" · "}<strong>{a.actor_name || "Someone"}</strong> {AUDIT_VERBS[a.action] || a.action} <strong>{a.target_name || "a former user"}</strong>
            {a.details && a.details !== a.action && a.action !== "password reset" && <span style={{ color: "var(--slate)" }}> — {a.details}</span>}
          </div>
        ))}
      </div>
    </div>
  );
}

function ChangePasswordForm({ onClose }) {
  const [f, setF] = useState({ current: "", next: "", confirm: "" });
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const [done, setDone] = useState(false);

  async function submit(e) {
    e.preventDefault();
    setError("");
    if (f.next.length < 10) return setError("New password must be at least 10 characters.");
    if (f.next !== f.confirm) return setError("The new passwords don't match.");
    setSaving(true);
    try {
      await api.changePassword(f.current, f.next);
      setDone(true);
    } catch (err) {
      setError(err.message || "Couldn't change your password.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="ac-overlay center" onClick={onClose}>
      <form className="ac-modal" onClick={(e) => e.stopPropagation()} onSubmit={submit}>
        <div className="ac-modal-head">
          <h2>Change password</h2>
          <button type="button" className="ac-iconbtn" onClick={onClose}><X size={18} /></button>
        </div>
        {done ? (
          <>
            <p style={{ fontSize: 13.5 }}>Your password has been changed. Use the new one next time you log in.</p>
            <button className="ac-submit" type="button" onClick={onClose}><Check size={14} /> Done</button>
          </>
        ) : (
          <>
            <div className="ac-field">
              <label>Current password</label>
              <input type="password" autoComplete="current-password" value={f.current} onChange={(e) => setF({ ...f, current: e.target.value })} required />
            </div>
            <div className="ac-field">
              <label>New password (at least 10 characters)</label>
              <input type="password" autoComplete="new-password" value={f.next} onChange={(e) => setF({ ...f, next: e.target.value })} required />
            </div>
            <div className="ac-field">
              <label>Confirm new password</label>
              <input type="password" autoComplete="new-password" value={f.confirm} onChange={(e) => setF({ ...f, confirm: e.target.value })} required />
            </div>
            {error && <p style={{ color: "var(--danger)", fontSize: 13 }}>{error}</p>}
            <button className="ac-submit" type="submit" disabled={saving}><Check size={14} /> {saving ? "Saving…" : "Change password"}</button>
          </>
        )}
      </form>
    </div>
  );
}

function UpdateSearchForm({ search, onClose, onSave }) {
  const [f, setF] = useState({
    expectedReturn: search.expectedReturn || "",
    dateReceived: search.dateReceived || "",
    issue: search.issue || false,
    issueNotes: search.issueNotes || "",
  });

  function submit(e) {
    e.preventDefault();
    onSave(f);
  }

  return (
    <div className="ac-overlay center" onClick={onClose}>
      <form className="ac-modal" onClick={(e) => e.stopPropagation()} onSubmit={submit}>
        <div className="ac-modal-head">
          <h2>{search.type}</h2>
          <button type="button" className="ac-iconbtn" onClick={onClose}><X size={18} /></button>
        </div>
        <div className="ac-row2">
          <div className="ac-field">
            <label>Expected return</label>
            <input type="date" value={f.expectedReturn} onChange={(e) => setF({ ...f, expectedReturn: e.target.value })} />
          </div>
          <div className="ac-field">
            <label>Date received</label>
            <input type="date" value={f.dateReceived} onChange={(e) => setF({ ...f, dateReceived: e.target.value })} />
          </div>
        </div>
        <div className="ac-field" style={{ display: "flex", alignItems: "center", gap: 8, flexDirection: "row" }}>
          <input type="checkbox" id="issue-flag" checked={f.issue} onChange={(e) => setF({ ...f, issue: e.target.checked })} style={{ width: "auto" }} />
          <label htmlFor="issue-flag" style={{ margin: 0, textTransform: "none", fontSize: 13, fontWeight: 500, color: "var(--ink)" }}>Flag an issue with this search</label>
        </div>
        {f.issue && (
          <div className="ac-field">
            <label>Issue notes</label>
            <DictTextarea value={f.issueNotes} onChange={(e) => setF({ ...f, issueNotes: e.target.value })} placeholder="What's the issue and what needs to happen next?" style={{ minHeight: 80 }} />
          </div>
        )}
        <button className="ac-submit" type="submit" onClick={submit}><Check size={14} /> Save</button>
      </form>
    </div>
  );
}

/* ---------------------------------------------------------------------- */
/* Undertakings                                                            */
/* ---------------------------------------------------------------------- */

function AddUndertakingForm({ onClose, onAdd }) {
  const [f, setF] = useState({ direction: "given", description: "", party: "", dateGiven: todayISO() });
  const [error, setError] = useState("");
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });

  function submit(e) {
    e.preventDefault();
    if (!f.description.trim() || !f.party.trim()) {
      setError("Enter both a description and the other party.");
      return;
    }
    onAdd(f);
  }

  return (
    <div className="ac-overlay center" onClick={onClose}>
      <form className="ac-modal" onClick={(e) => e.stopPropagation()} onSubmit={submit}>
        <div className="ac-modal-head">
          <h2>Add undertaking</h2>
          <button type="button" className="ac-iconbtn" onClick={onClose}><X size={18} /></button>
        </div>
        <div className="ac-field">
          <label>Direction</label>
          <select value={f.direction} onChange={set("direction")}>
            <option value="given">Given by us</option>
            <option value="received">Received from the other side</option>
          </select>
        </div>
        <div className="ac-field">
          <label>Description</label>
          <DictTextarea value={f.description} onChange={set("description")} placeholder="e.g. To redeem the existing mortgage from completion monies and forward confirmation of discharge." style={{ minHeight: 80 }} autoFocus />
        </div>
        <div className="ac-row2">
          <div className="ac-field">
            <label>{f.direction === "given" ? "Given to" : "Received from"}</label>
            <input value={f.party} onChange={set("party")} placeholder="Their firm name" />
          </div>
          <div className="ac-field">
            <label>Date</label>
            <input type="date" value={f.dateGiven} onChange={set("dateGiven")} />
          </div>
        </div>
        {error && <div style={{ color: "var(--danger)", fontSize: 12.5, marginBottom: 10 }}>{error}</div>}
        <button className="ac-submit" type="submit" onClick={submit}><Gavel size={14} /> Add undertaking</button>
      </form>
    </div>
  );
}

function DischargeUndertakingForm({ undertaking, onClose, onSave }) {
  const [date, setDate] = useState(todayISO());

  function submit(e) {
    e.preventDefault();
    onSave(date);
  }

  return (
    <div className="ac-overlay center" onClick={onClose}>
      <form className="ac-modal" onClick={(e) => e.stopPropagation()} onSubmit={submit}>
        <div className="ac-modal-head">
          <h2>Discharge undertaking</h2>
          <button type="button" className="ac-iconbtn" onClick={onClose}><X size={18} /></button>
        </div>
        <p style={{ fontSize: 13, color: "var(--ink-soft)", background: "var(--paper)", border: "1px solid var(--line)", borderRadius: 6, padding: 10, marginBottom: 14 }}>{undertaking.description}</p>
        <div className="ac-field">
          <label>Date discharged</label>
          <input type="date" value={date} onChange={(e) => setDate(e.target.value)} autoFocus />
        </div>
        <button className="ac-submit" type="submit" onClick={submit}><Check size={14} /> Mark discharged</button>
      </form>
    </div>
  );
}

/* ---------------------------------------------------------------------- */
/* Tasks & reminders                                                      */
/* ---------------------------------------------------------------------- */

function ConfirmReviewForm({ matter, defaultName, onClose, onConfirm }) {
  const [name, setName] = useState(defaultName || "");
  const [error, setError] = useState("");

  function submit(e) {
    e.preventDefault();
    if (!name.trim()) {
      setError("Enter your name to confirm.");
      return;
    }
    onConfirm(name.trim());
  }

  return (
    <div className="ac-overlay center" onClick={onClose}>
      <form className="ac-modal" onClick={(e) => e.stopPropagation()} onSubmit={submit}>
        <div className="ac-modal-head">
          <h2>Confirm pre-exchange review</h2>
          <button type="button" className="ac-iconbtn" onClick={onClose}><X size={18} /></button>
        </div>
        <p style={{ fontSize: 12.5, color: "var(--ink-soft)", marginTop: 0 }}>
          This confirms all {preExchangeChecklist(matter).length} checklist items have been reviewed on {matter.reference} — {matter.address} — and the file is ready to exchange contracts.
        </p>
        <div className="ac-field">
          <label>Reviewed by</label>
          <input value={name} onChange={(e) => setName(e.target.value)} placeholder="Your name" autoFocus />
        </div>
        {error && <div style={{ color: "var(--danger)", fontSize: 12.5, marginBottom: 10 }}>{error}</div>}
        <button className="ac-submit" type="submit" onClick={submit}><Check size={14} /> Confirm review</button>
      </form>
    </div>
  );
}

function AddTaskForm({ matter, users, currentUserId, onClose, onAdd }) {
  // Default to whoever is adding it, if they can be assigned on this matter; otherwise the fee earner.
  const canBeMe = eligibleAssignees(matter, users).some((u) => u.id === currentUserId);
  const [f, setF] = useState({ description: "", dueDate: "", assignedTo: canBeMe ? currentUserId : matter.feeEarnerId || "" });
  const [error, setError] = useState("");
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });

  function submit(e) {
    e.preventDefault();
    if (!f.description.trim()) {
      setError("Enter what needs to be done.");
      return;
    }
    onAdd({ ...f, assignedTo: f.assignedTo || null });
  }

  return (
    <div className="ac-overlay center" onClick={onClose}>
      <form className="ac-modal" onClick={(e) => e.stopPropagation()} onSubmit={submit}>
        <div className="ac-modal-head">
          <h2>Add task</h2>
          <button type="button" className="ac-iconbtn" onClick={onClose}><X size={18} /></button>
        </div>
        <div className="ac-field">
          <label>What needs to be done</label>
          <DictTextarea value={f.description} onChange={set("description")} placeholder="e.g. Chase mortgage offer, confirm buildings insurance is in place" style={{ minHeight: 70 }} autoFocus />
        </div>
        <div className="ac-row2">
          <div className="ac-field">
            <label>Assign to</label>
            <AssigneeSelect matter={matter} users={users} value={f.assignedTo} onChange={(v) => setF({ ...f, assignedTo: v })} />
          </div>
          <div className="ac-field">
            <label>Due date</label>
            <input type="date" value={f.dueDate} onChange={set("dueDate")} />
          </div>
        </div>
        {error && <div style={{ color: "var(--danger)", fontSize: 12.5, marginBottom: 10 }}>{error}</div>}
        <button className="ac-submit" type="submit"><ListChecks size={14} /> Add task</button>
      </form>
    </div>
  );
}

// Fields editable after the fact, per kind of item (API names → form fields).
const EDIT_FIELDS = {
  documents: (d) => ({ title: "Edit document", fields: [
    { key: "name", label: "Document name", value: d.name, required: true },
    { key: "category", label: "Category", value: d.category, type: "select", options: DOC_CATEGORIES },
    { key: "date", label: "Date", value: d.date ? String(d.date).slice(0, 10) : "", type: "date" },
    { key: "notes", label: "Notes", value: d.notes, type: "textarea" },
  ] }),
  emails: (e) => ({ title: "Edit email log", fields: [
    { key: "subject", label: "Subject", value: e.subject, required: true },
    { key: "body", label: "Summary", value: e.body, type: "textarea" },
  ] }),
  enquiries: (q) => ({ title: `Edit enquiry ${q.number}`, fields: [
    { key: "question", label: "Enquiry", value: q.question, type: "textarea", required: true },
  ] }),
  undertakings: (u) => ({ title: "Edit undertaking", fields: [
    { key: "direction", label: "Direction", value: u.direction, type: "select", options: ["given", "received"], labels: { given: "Given by us", received: "Received by us" } },
    { key: "description", label: "Undertaking", value: u.description, type: "textarea", required: true },
    { key: "party", label: "Given to / received from", value: u.party },
    { key: "dateGiven", label: "Date", value: u.dateGiven ? String(u.dateGiven).slice(0, 10) : "", type: "date" },
  ] }),
};

function EditItemForm({ kind, item, onClose, onSave }) {
  const config = EDIT_FIELDS[kind](item);
  const [values, setValues] = useState(Object.fromEntries(config.fields.map((f) => [f.key, f.value ?? ""])));
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function submit(e) {
    e.preventDefault();
    const missing = config.fields.find((f) => f.required && !String(values[f.key]).trim());
    if (missing) return setError(`${missing.label} can't be blank.`);
    setBusy(true); setError("");
    try { await onSave(values); } catch (err) { setError(err.message || "Couldn't save."); setBusy(false); }
  }

  return (
    <div className="ac-overlay center" onClick={onClose}>
      <form className="ac-modal" onClick={(e) => e.stopPropagation()} onSubmit={submit}>
        <div className="ac-modal-head">
          <h2>{config.title}</h2>
          <button type="button" className="ac-iconbtn" onClick={onClose}><X size={18} /></button>
        </div>
        {config.fields.map((f) => (
          <div className="ac-field" key={f.key}>
            <label>{f.label}</label>
            {f.type === "textarea" ? (
              <DictTextarea value={values[f.key]} onChange={(e) => setValues({ ...values, [f.key]: e.target.value })} style={{ minHeight: 80 }} />
            ) : f.type === "select" ? (
              <select value={values[f.key]} onChange={(e) => setValues({ ...values, [f.key]: e.target.value })}>
                {f.options.map((o) => <option key={o} value={o}>{f.labels?.[o] || o}</option>)}
              </select>
            ) : (
              <input type={f.type || "text"} value={values[f.key]} onChange={(e) => setValues({ ...values, [f.key]: e.target.value })} />
            )}
          </div>
        ))}
        {error && <p style={{ color: "var(--danger)", fontSize: 12.5 }}>{error}</p>}
        <button className="ac-submit" type="submit" disabled={busy}><Check size={14} /> {busy ? "Saving…" : "Save changes"}</button>
      </form>
    </div>
  );
}

/** Small edit / delete icon buttons for a row. */
function RowActions({ onEdit, onDelete }) {
  return (
    <span className="ac-rowactions">
      {onEdit && <button type="button" onClick={onEdit} title="Edit" aria-label="Edit"><Pencil size={13} /></button>}
      {onDelete && <button type="button" onClick={onDelete} title="Delete" aria-label="Delete"><Trash2 size={13} /></button>}
    </span>
  );
}

function ThisWeekCard({ onOpenMatter, refreshKey }) {
  const [days, setDays] = useState(7);
  const [data, setData] = useState(null);
  useEffect(() => {
    api.getUpcoming(days).then(setData).catch(() => setData({ today: todayISO(), matters: [] }));
  }, [days, refreshKey]);
  if (!data) return null;
  const today = data.today;
  const weekday = (d) => new Date(d).toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short" });

  const events = data.matters.flatMap((m) => {
    const out = [];
    if (m.target_exchange && !m.actual_exchange && m.current_stage_index < EXCHANGE_INDEX) out.push({ kind: "Exchange", date: m.target_exchange, m });
    if (m.target_completion && m.current_stage_index < COMPLETION_INDEX + 1) out.push({ kind: "Completion", date: m.target_completion, m });
    return out;
  }).filter((e) => e.date <= localISO(new Date(new Date(today).getTime() + days * 86400000)))
    .sort((a, b) => a.date.localeCompare(b.date));

  const chip = (ok, label, title) => <span className={`ac-ready ${ok ? "ok" : "no"}`} title={title}>{ok ? "✓" : "✗"} {label}</span>;

  return (
    <div className="ac-card" style={{ marginBottom: 18 }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 10, gap: 10, flexWrap: "wrap" }}>
        <h3 style={{ margin: 0 }}><Calendar size={12} /> Exchanges &amp; completions — next {days} days ({events.length})</h3>
        <div className="ac-filters">
          {[7, 14].map((d) => <button key={d} className={`ac-chip ${days === d ? "active" : ""}`} onClick={() => setDays(d)}>{d} days</button>)}
        </div>
      </div>
      {events.length === 0 && <p style={{ color: "var(--slate)", fontSize: 13, margin: 0 }}>Nothing due — and nothing overdue.</p>}
      {events.map((e) => {
        const overdue = e.date < today;
        const isToday = e.date === today;
        const m = e.m;
        const mortgageOk = !m.lender || (m.mortgage_offer_expiry && m.mortgage_offer_expiry >= (m.target_completion || today));
        return (
          <div key={`${m.id}-${e.kind}`} className="ac-week-row">
            <div className={`ac-week-date ${overdue ? "overdue" : isToday ? "today" : ""}`}>
              <div className="k">{e.kind}</div>
              <div>{overdue ? "Overdue" : isToday ? "Today" : weekday(e.date)}</div>
              {overdue && <div className="small">was {weekday(e.date)}</div>}
            </div>
            <div style={{ flex: 1, minWidth: 0 }}>
              <button className="ac-linkbtn" onClick={() => onOpenMatter(m.id)}>{m.reference} — {m.address}</button>
              <div style={{ fontSize: 11.5, color: "var(--slate)" }}>{m.type} · {m.client}{m.fee_earner_name ? ` · ${m.fee_earner_name}` : ""} · {stagesOf({ department: m.department, type: m.type })[m.current_stage_index]?.name}</div>
              <div className="ac-ready-row">
                {e.kind === "Exchange" && chip(m.pre_exchange_confirmed, "Pre-exchange review")}
                {m.type === "Purchase" && e.kind === "Exchange" && chip(m.deposit_received, "Deposit")}
                {m.lender && chip(mortgageOk, "Mortgage offer", m.mortgage_offer_expiry ? `Expires ${formatDate(m.mortgage_offer_expiry)}` : "No expiry date recorded")}
                {m.searches_awaited > 0 && chip(false, `${m.searches_awaited} search${m.searches_awaited === 1 ? "" : "es"} awaited`)}
                {m.open_enquiries > 0 && chip(false, `${m.open_enquiries} enquir${m.open_enquiries === 1 ? "y" : "ies"} open`)}
                {e.kind === "Completion" && m.type !== "Purchase" && chip(m.bank_details_status === "verified", "Client bank details", m.bank_details_status === "unverified" ? "Not verified — don't send funds" : m.bank_details_status ? "" : "None recorded")}
                {m.open_tasks > 0 && <span className="ac-ready neutral">{m.open_tasks} open task{m.open_tasks === 1 ? "" : "s"}</span>}
              </div>
            </div>
          </div>
        );
      })}
    </div>
  );
}

function UndertakingsPanel({ onClose, onOpenMatter }) {
  const [status, setStatus] = useState("Outstanding");
  const [rows, setRows] = useState(null);
  useEffect(() => {
    setRows(null);
    api.getUndertakings(status === "All" ? undefined : status).then(setRows).catch(() => setRows([]));
  }, [status]);
  const today = new Date(todayISO());
  const age = (d) => (d ? Math.floor((today - new Date(d)) / 86400000) : null);

  return (
    <div className="ac-overlay" onClick={onClose}>
      <div className="ac-panel wide" onClick={(e) => e.stopPropagation()}>
        <div className="ac-panel-head">
          <h2>Undertakings register</h2>
          <button type="button" className="ac-iconbtn" onClick={onClose}><X size={18} /></button>
        </div>
        <p style={{ fontSize: 12.5, color: "var(--slate)", marginTop: -8 }}>Every undertaking on the matters you can see. Outstanding ones come first, oldest first; anything still outstanding after completion is highlighted.</p>
        <div className="ac-filters" style={{ marginBottom: 12 }}>
          {["Outstanding", "Discharged", "All"].map((st) => <button key={st} className={`ac-chip ${status === st ? "active" : ""}`} onClick={() => setStatus(st)}>{st}</button>)}
        </div>
        {rows === null && <p style={{ fontSize: 13, color: "var(--slate)" }}>Loading…</p>}
        {rows && rows.length === 0 && <p style={{ fontSize: 13, color: "var(--slate)" }}>No {status === "All" ? "" : status.toLowerCase()} undertakings.</p>}
        {rows && rows.map((u) => {
          const afterCompletion = u.status === "Outstanding" && u.actual_completion;
          const days = age(u.date_given);
          return (
            <div key={u.id} className="ac-doc-row" style={{ background: afterCompletion ? "#fdf1ea" : "var(--card)", marginBottom: 8 }}>
              <div className="ac-doc-icon" style={afterCompletion ? { background: "#f6ddd0", color: "#8a3b1f" } : {}}><Gavel size={16} /></div>
              <div style={{ flex: 1, minWidth: 0 }}>
                <div className="ac-doc-name">{u.description}</div>
                <div className="ac-doc-meta">
                  {u.direction === "given" ? "Given to" : "Received from"} {u.party || "—"}
                  {u.date_given ? ` · ${formatDate(u.date_given)}${u.status === "Outstanding" && days !== null ? ` (${days} days ago)` : ""}` : ""}
                  {u.status === "Discharged" && u.date_discharged ? ` · discharged ${formatDate(u.date_discharged)}` : ""}
                </div>
                {afterCompletion && <div className="ac-doc-meta" style={{ color: "#8a3b1f", fontWeight: 600 }}>Still outstanding — matter completed {formatDate(u.actual_completion)}</div>}
                <button className="ac-linkbtn" onClick={() => onOpenMatter(u.matter_id)}>{u.reference} — {u.address}{u.fee_earner_name ? ` · ${u.fee_earner_name}` : ""}</button>
              </div>
              <span className={`ac-pill ${u.status === "Outstanding" ? "ac-pill--critical" : "ac-pill--closed"}`}>{u.status}</span>
            </div>
          );
        })}
      </div>
    </div>
  );
}

function GlobalTasksPanel({ matters, settings, onClose, onOpenMatter, onCompleteTask }) {
  const today = new Date();
  const [mine, setMine] = useState(true);
  const [openTasks, setOpenTasks] = useState([]);
  const load = useCallback(() => api.getTasks(mine).then((rows) => setOpenTasks(rows.map(adaptTaskRow))).catch(() => {}), [mine]);
  useEffect(() => { load(); }, [load]);
  const stale = staleFiles(matters, settings.staleDays);

  return (
    <div className="ac-overlay" onClick={onClose}>
      <div className="ac-panel" onClick={(e) => e.stopPropagation()} style={{ width: 520 }}>
        <div className="ac-panel-head">
          <h2>Tasks &amp; reminders</h2>
          <button type="button" className="ac-iconbtn" onClick={onClose}><X size={18} /></button>
        </div>

        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", margin: "0 0 10px" }}>
          <h3 style={{ fontSize: 11, textTransform: "uppercase", letterSpacing: "0.05em", color: "var(--slate)", margin: 0 }}>Open tasks ({openTasks.length})</h3>
          <div className="ac-filters">
            <button className={`ac-chip ${mine ? "active" : ""}`} onClick={() => setMine(true)}>Mine</button>
            <button className={`ac-chip ${!mine ? "active" : ""}`} onClick={() => setMine(false)}>Everyone's</button>
          </div>
        </div>
        {openTasks.length === 0 && <p style={{ color: "var(--slate)", fontSize: 13, marginBottom: 20 }}>Nothing outstanding — everything's up to date.</p>}
        {openTasks.map((t) => {
          const overdue = isOverdue(t.dueDate);
          return (
            <div key={t.id} className="ac-doc-row" style={{ background: overdue ? "#fdf1ea" : "var(--card)", marginBottom: 10 }}>
              <div className="ac-doc-icon" style={overdue ? { background: "#f6ddd0", color: "#8a3b1f" } : {}}><ListChecks size={16} /></div>
              <div style={{ flex: 1, minWidth: 0 }}>
                <div className="ac-doc-name">{t.description}</div>
                <button onClick={() => onOpenMatter(t.matterId)} style={{ background: "none", border: "none", padding: 0, cursor: "pointer", fontSize: 11.5, color: "var(--brass)", fontWeight: 600 }}>
                  {t.matterRef} — {t.matterAddr}
                </button>
                <div className="ac-doc-meta" style={overdue ? { color: "#8a3b1f", fontWeight: 600 } : {}}>
                  {t.dueDate ? `${overdue ? "Overdue — was due" : "Due"} ${formatDate(t.dueDate)}` : "No due date"}
                  {!mine && ` · ${t.assignedToName || "Unassigned"}`}
                </div>
              </div>
              <button className="ac-tablebtn" onClick={async () => { await onCompleteTask(t.matterId, t.id); load(); }}>Done</button>
            </div>
          );
        })}

        <h3 style={{ fontSize: 11, textTransform: "uppercase", letterSpacing: "0.05em", color: "var(--slate)", margin: "24px 0 10px" }}>Files needing review ({stale.length})</h3>
        <p style={{ fontSize: 11.5, color: "var(--slate-light)", marginTop: -4, marginBottom: 12 }}>Matters with no logged activity for {settings.staleDays}+ days.</p>
        {stale.length === 0 && <p style={{ color: "var(--slate)", fontSize: 13 }}>Every open file has been touched recently.</p>}
        {stale.map(({ matter, idle }) => (
          <div key={matter.id} className="ac-doc-row" style={{ background: "#fdf1ea", marginBottom: 10 }}>
            <div className="ac-doc-icon" style={{ background: "#f6ddd0", color: "#8a3b1f" }}><AlertTriangle size={16} /></div>
            <div style={{ flex: 1, minWidth: 0 }}>
              <button onClick={() => onOpenMatter(matter.id)} style={{ background: "none", border: "none", padding: 0, cursor: "pointer", fontSize: 13, fontWeight: 600, color: "var(--ink)", textAlign: "left" }}>
                {matter.reference} — {matter.address}
              </button>
              <div className="ac-doc-meta" style={{ color: "#8a3b1f", fontWeight: 600 }}>No activity for {idle} days</div>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
