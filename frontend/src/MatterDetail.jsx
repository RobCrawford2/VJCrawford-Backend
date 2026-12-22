/**
 * The file page: overview cards, stage focus and timeline, money, enquiries, bank details, report on title and the pre-exchange review.
 */
import React, { useEffect, useRef, useState } from "react";
import { AlertTriangle, ArrowLeft, Building2, Calendar, Check, CheckCircle2, ChevronRight, Clock, Copy, Download, Eye, EyeOff, FileSearch, FileSignature, FileText, Gavel, Landmark, Link2, ListChecks, Mail, Pencil, Plug, Plus, PoundSterling, Scale, Send, ShieldCheck, StickyNote, Users, X } from "lucide-react";
import { DictTextarea } from "./Dictation";
import { confirmAction, notify } from "./notify";
import { vatRate } from "./figures";
import { isConveyancing, isPrivateClient, isProbate, stagesOf } from "./areas";
import { MatterClientsCard, PartiesCard } from "./Clients";
import { DiaryTab, urgency } from "./Diary";
import { DocumentsTab } from "./Documents";
import { PropertyViewCard } from "./PropertyView";
import { EstateSummaryCard, EstateTab, SafeCustodyCard } from "./PrivateClient";
import { ConfidentialBanner, DetailsCard } from "./Details";
import { AssetScheduleTab, ChildrenCard, DivorceDatesCard } from "./Family";
import { InsightCards, ListTab, listIcon } from "./Practice";
import { taskAction } from "./taskActions";
import { SearchOrdering } from "./SearchOrders";
import { FileReviewCard, OtherSideCheckCard } from "./Quality";
import { TimeTab } from "./Billing";
import { todayISO } from "./format";
import { AssigneeSelect, CLOSED_INDEX, DOC_FILE_EXTENSIONS, DeptTag, ENQUIRY_STATUSES, PRE_EXCHANGE_REVIEW_INDEX, SEARCH_STATUS_LABEL, StagePill, TypeTag, enquiryStatus, formatDate, formatMoney, isLeasehold, isOverdue, mortgageExpiryInfo, needsAttention, preExchangeChecklist, sdltInfo, searchStatus, workstreamStatus } from "./matterHelpers";
import { RowActions } from "./ItemForms";
import { SdltCalculator } from "./MatterForms";

/* ---------------------------------------------------------------------- */
/* Matter detail                                                          */
/* ---------------------------------------------------------------------- */

/** Stamp duty calculator on the Overview, saving straight to the matter. */
export function SdltCard({ matter, onSave }) {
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
export const DOCUMENT_TEMPLATES = [
  { key: "client-care", title: "Client care letter", types: ["Purchase", "Sale", "Remortgage"], when: [0, 1] },
  { key: "agent-initial", title: "Initial letter to estate agent", types: ["Purchase", "Sale"], when: [0, 2] },
  { key: "other-side-initial", title: "Initial letter to other side's solicitors", types: ["Purchase", "Sale"], when: [0, 2] },
  { key: "redemption-request", title: "Redemption statement request to lender", types: ["Sale", "Remortgage"], when: [2, 8] },
  { key: "report-on-title", title: "Report on Title", types: ["Purchase", "Remortgage"], when: [6, 7] },
  { key: "exchange-confirmation", title: "Exchange confirmation to client", types: ["Purchase", "Sale"], when: [8, 8] },
  { key: "completion-statement", title: "Completion statement", types: ["Purchase", "Sale", "Remortgage"], when: [7, 9] },
  { key: "completion-confirmation", title: "Completion confirmation to client", types: ["Purchase", "Sale", "Remortgage"], when: [9, 10] },
];

export function completionStatementGaps(matter) {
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

export function DocumentsCard({ matter, onGenerate, onReportOnTitle }) {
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

export const VERIFY_METHODS = ["Phone call to number on file", "In person with ID", "Video call", "Other"];

export const maskAccount = (n) => `••••${String(n).slice(-4)}`;

export const formatSortCode = (s) => String(s).replace(/(\d{2})(\d{2})(\d{2})/, "$1-$2-$3");

/**
 * The client's bank account for sale proceeds / surplus. New or changed
 * details always start unverified and must be checked by phone, on a number
 * already on file, before any money goes — the main defence against
 * email-interception fraud.
 */
export function BankDetailsCard({ matter, onAdd, onVerify }) {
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

export function ReportOnTitleCard({ matter, onGenerate }) {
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

export function StageRequestForm({ stageIndex, stageName, onClose, onSubmit }) {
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

export function StageRequestBanner({ matter, currentUserId, onDecide, onWithdraw }) {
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
export function stageReachedDates(matter) {
  const dates = {};
  for (const a of matter.activity || []) {
    if (a.type !== "stage") continue;
    const idx = a.text === "Matter opened at Instructed" ? 0 : stagesOf(matter).findIndex((s) => a.text === `Moved to ${s.name}`);
    if (idx >= 0 && (!dates[idx] || new Date(a.date) > new Date(dates[idx]))) dates[idx] = a.date;
  }
  if (!dates[0] && matter.keyDates?.instructed) dates[0] = matter.keyDates.instructed;
  return dates;
}

export function StageTimeline({ matter, onSetStage, onCompleteTask, onReopenTask, onShowTasks, onGo }) {
  const currentIdx = matter.currentStageIndex;
  const stageTasks = (idx) => matter.tasks.filter((t) => t.stageIndex === idx);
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
              {(() => {
                const list = stageTasks(idx);
                if (!list.length) return null;
                const done = list.filter((t) => t.status === "Done").length;
                return (
                  <span className={`ac-tl-tasks ${done === list.length ? "complete" : idx < currentIdx ? "behind" : ""}`} title={`${done} of ${list.length} tasks done`}>
                    {done}/{list.length} tasks
                  </span>
                );
              })()}
              {requested && <span className="ac-tl-date" style={{ color: "var(--brass)", fontWeight: 600 }}>awaiting sign-off</span>}
              {date && <span className="ac-tl-date" title={formatDate(date)}>{new Date(date).toLocaleDateString("en-GB", { day: "numeric", month: "short" })}</span>}
            </button>
          );
        })}
      </div>
      <StageTaskList matter={matter} stages={stages} tasks={stageTasks(currentIdx)} onSetStage={onSetStage}
        onCompleteTask={onCompleteTask} onReopenTask={onReopenTask} onShowTasks={onShowTasks} onGo={onGo}
        earlierOpen={matter.tasks.filter((t) => t.status === "Open" && t.stageIndex !== null && t.stageIndex < currentIdx).length} />
    </div>
  );
}

/** The current stage's tasks, ticked off right under the progress bar. */
export function StageTaskList({ matter, stages, tasks, onSetStage, onCompleteTask, onReopenTask, onShowTasks, onGo, earlierOpen }) {
  const idx = matter.currentStageIndex;
  const next = stages[idx + 1];
  const open = tasks.filter((t) => t.status === "Open");
  const [busy, setBusy] = useState(null);
  async function toggle(t) {
    setBusy(t.id);
    try { await (t.status === "Open" ? onCompleteTask(t.id) : onReopenTask(t.id)); } finally { setBusy(null); }
  }
  if (idx >= stages.length - 1) return null;
  return (
    <div className="ac-stage-tasks">
      <div className="ac-stage-tasks-head">
        <span>Tasks for <strong>{stages[idx].name}</strong>{tasks.length ? ` — ${tasks.length - open.length} of ${tasks.length} done` : ""}</span>
        <button type="button" className="ac-linkbtn small" onClick={onShowTasks}>All tasks →</button>
      </div>
      {tasks.length === 0 && <p className="ac-muted small" style={{ margin: "4px 0 0" }}>No tasks for this stage. Add one on the Tasks tab if anything needs doing.</p>}
      {tasks.map((t) => {
        const overdue = t.status === "Open" && isOverdue(t.dueDate);
        const action = t.status === "Open" ? taskAction(t.description, matter) : null;
        return (
          <div key={t.id} className={`ac-stage-task ${t.status === "Done" ? "done" : ""}`}>
            <input type="checkbox" checked={t.status === "Done"} disabled={busy === t.id} onChange={() => toggle(t)} aria-label={`Done: ${t.description}`} />
            <span className="desc">
              {t.description}
              {action && <button type="button" className="ac-task-go" onClick={() => onGo(action)} title="Go to where this is done">{action.label} →</button>}
            </span>
            <span className="who" style={overdue ? { color: "#8a3b1f", fontWeight: 600 } : {}}>
              {t.assignedToName || "Unassigned"}{t.dueDate ? ` · ${overdue ? "overdue " : "due "}${formatDate(t.dueDate)}` : ""}
            </span>
          </div>
        );
      })}
      {earlierOpen > 0 && (
        <p className="ac-muted small" style={{ margin: "8px 0 0", color: "#8a3b1f" }}>
          {earlierOpen} task{earlierOpen === 1 ? "" : "s"} from earlier stages still open — <button type="button" className="ac-linkbtn small" onClick={onShowTasks}>see them</button>
        </p>
      )}
      {tasks.length > 0 && open.length === 0 && next && (
        <button type="button" className="ac-addbtn" style={{ marginTop: 10 }} onClick={() => onSetStage(idx + 1)}>
          <Check size={13} /> All done — move to {next.name}
        </button>
      )}
    </div>
  );
}

export function EnquiryCard({ enquiry: q, incomingEmails, onSetStatus, onLogReply, onAddComment, onEdit, onDelete }) {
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
export function CardEdit({ onClick }) {
  return <button type="button" className="ac-card-edit" onClick={onClick}><Pencil size={11} /> Edit</button>;
}

/** Where to go to deal with a "Needs attention" item. */
export function attentionAction(reason, matter) {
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
export function computeStatement(matter) {
  const m = matter.money;
  const n = (v) => (v === "" || v === null || v === undefined ? 0 : Number(v));
  const costs = m.costs || [];
  const net = costs.reduce((t, c) => t + n(c.amount), 0);
  const vat = Math.round(costs.filter((c) => c.vat).reduce((t, c) => t + n(c.amount), 0) * vatRate() * 100) / 100;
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

export function MoneyTab({ matter, onEdit, onSaveField, onGenerateDocument, onAddBankDetails, onVerifyBankDetails }) {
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
export function FocusItem({ ok, children, action, onAction }) {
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
export function StageFocus({ matter, setActiveTab, onEdit, onAddNote, onGenerateDocument, onReportOnTitle, onAddBankDetails, onVerifyBankDetails, reviewProps }) {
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
export function GeneralStageFocus({ matter, stage, setActiveTab, onEdit }) {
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
export function Workstreams({ matter }) {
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
export function PreExchangeReview({ matter, onToggleChecklistItem, onConfirmReview, onResetReview, onSaveField }) {
  return (
    <>
              {matter.preCompletionReview.confirmedBy ? (
                <div>
                  <div style={{ background: "var(--success-bg)", color: "var(--success)", borderRadius: 3, padding: "9px 10px", fontSize: 12.5, fontWeight: 600, display: "flex", alignItems: "center", gap: 6, marginBottom: 10 }}>
                    <Check size={13} /> Reviewed by {matter.preCompletionReview.confirmedBy} on {formatDate(matter.preCompletionReview.confirmedDate)}
                  </div>
                  {matter.canSignOffStages && <button className="ac-tablebtn" onClick={onResetReview}>Something changed — reset review</button>}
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
                  {matter.canSignOffStages ? (
                    <button
                      className="ac-submit"
                      style={{ marginTop: 0 }}
                      disabled={!preExchangeChecklist(matter).every((i) => matter.preCompletionReview.checkedItems.includes(i))}
                      onClick={onConfirmReview}
                    >
                      <Check size={14} /> Confirm reviewed &amp; ready to exchange
                    </button>
                  ) : (
                    <p className="ac-muted small" style={{ margin: 0 }}>The fee earner or their supervisor confirms this review once the checklist is complete.</p>
                  )}
                </>
              )}
    </>
  );
}

export function MatterDetail({ matter, allMatters, settings, onImportOutlook, onOpenSettings, onBack, onSetStage, onDecideStageRequest, onWithdrawStageRequest, currentUserId, onLoadStandardTasks, users, onUpdateTask, onEditItem, onDeleteItem, activeTab, setActiveTab, onAddDoc, onAttachFile, onOpenFile, onReportOnTitle, onGenerateDocument, onAddBankDetails, onVerifyBankDetails, onAddEmail, onAddNote, onEdit, onAddEnquiry, onLoadStandardEnquiries, onSetEnquiryStatus, onLogEnquiryReply, onAddEnquiryComment, onMatchEmail, onEmailEnquiries, onAddSearch, onLoadStandardSearches, onUpdateSearch, onAddUndertaking, onDischargeUndertaking, onAddTask, onCompleteTask, onReopenTask, onToggleChecklistItem, onConfirmReview, onResetReview, staleDays, onOpenLinked, onSaveField, saveState, onMatterChanged, onOpenClient, pendingTask, onPendingTaskDone }) {
  /** Go where a task or warning is dealt with: a tab, an edit form, a card on the overview, or a letter. */
  const runAction = (action) => {
    if (!action) return;
    if (action.tab) { setActiveTab(action.tab); return; }
    if (action.edit) { onEdit(action.edit); return; }
    if (action.note) { onAddNote(); return; }
    if (action.letter === "report-on-title") { onReportOnTitle(); return; }
    if (action.letter) { const tpl = DOCUMENT_TEMPLATES.find((t) => t.key === action.letter); if (tpl) onGenerateDocument(tpl); return; }
    if (action.scroll) {
      setActiveTab("overview");
      setTimeout(() => document.getElementById(action.scroll)?.scrollIntoView({ behavior: "smooth", block: "start" }), 50);
    }
  };
  // Opened from the firm-wide task list with "Go to it": go straight to where that task is done.
  useEffect(() => {
    if (pendingTask && pendingTask.matterId === matter.id) {
      onPendingTaskDone();
      const action = taskAction(pendingTask.description, matter);
      if (action) runAction(action);
      else setActiveTab("tasks");
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pendingTask, matter.id]);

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
          <StageTimeline matter={matter} onSetStage={onSetStage} onCompleteTask={onCompleteTask} onReopenTask={onReopenTask} onShowTasks={() => setActiveTab("tasks")} onGo={runAction} />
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
                    const go = () => runAction(action);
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

            <FileReviewCard matter={matter} users={users} onChanged={onMatterChanged} />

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

            <OtherSideCheckCard matter={matter} onChanged={onMatterChanged} />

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
            <SearchOrdering matter={matter} onChanged={onMatterChanged} />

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
                        {matter.canSignOffStages && (<>
                          {u.status === "Outstanding" && <button className="ac-tablebtn" onClick={() => onDischargeUndertaking(u)}>Discharge</button>}
                          <RowActions onEdit={() => onEditItem("undertakings", u)} onDelete={() => onDeleteItem("undertakings", u, `the undertaking “${u.description}”`)} />
                        </>)}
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
                {Object.keys(matter.standardTasks || {}).length > 0 && <button className="ac-addbtn" onClick={onLoadStandardTasks}><ListChecks size={13} /> Use standard tasks</button>}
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
                        <div className="ac-doc-name">
                          {t.description}
                          {(() => { const a = taskAction(t.description, matter); return a ? <button type="button" className="ac-task-go" onClick={() => runAction(a)} title="Go to where this is done">{a.label} →</button> : null; })()}
                        </div>
                        <div className="ac-doc-meta" style={overdue ? { color: "#8a3b1f", fontWeight: 600 } : {}}>
                          {t.dueDate ? `${overdue ? "Overdue — was due" : "Due"} ${formatDate(t.dueDate)}` : "No due date"}
                          {t.stageIndex !== null && stagesOf(matter)[t.stageIndex] ? ` · ${stagesOf(matter)[t.stageIndex].name}` : ""}
                        </div>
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

export function MailboxAddress({ reference, domain }) {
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
