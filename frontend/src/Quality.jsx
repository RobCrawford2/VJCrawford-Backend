import React, { useEffect, useState } from "react";
import { ShieldCheck, AlertTriangle, ClipboardCheck, Building2, MessageSquareWarning, GraduationCap, BookOpen, X, Plus, ExternalLink, Trash2 } from "lucide-react";
import { api } from "./api";
import { notify, confirmAction } from "./notify";

/**
 * Records the Conveyancing Quality Scheme (CQS) expects:
 *   OtherSideCheckCard   on a file: the other side's solicitors checked as genuine
 *   FileReviewCard       on a file: supervisory file reviews, and complaints on it
 *   QualityPanel         the firm's registers: to-do, file reviews, complaints,
 *                        training, policies & risk register
 *   qualityAttention     lines for the needs-attention list
 */

const todayISO = () => new Date().toLocaleDateString("en-CA", { timeZone: "Europe/London" });
const fmtDate = (d) => (d ? new Date(`${String(d).slice(0, 10)}T12:00:00`).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" }) : "—");
const LEVELS = { low: "Low", medium: "Medium", high: "High" };
const STATUS_LABELS = { open: "Open", resolved: "Resolved", ombudsman: "Referred to the Legal Ombudsman", closed: "Closed" };
const muted = { fontSize: 12, color: "var(--slate)" };
const warn = { fontSize: 12.5, color: "#8a3b1f" };
const bad = { fontSize: 12.5, color: "var(--danger)" };

const REGISTERS = [
  ["SRA register", "https://www.sra.org.uk/consumers/register/"],
  ["Law Society Find a Solicitor", "https://solicitors.lawsociety.org.uk/"],
  ["CLC register", "https://www.clc-uk.org/lawyer-register/"],
];

/** Lines for the needs-attention list (from the matter detail). */
export function qualityAttention(matter, beforeExchange) {
  const q = matter.quality;
  if (!q) return [];
  const out = [];
  const today = todayISO();
  if (q.otherSide.required && beforeExchange) {
    if (q.otherSide.current?.result === "concerns") out.push(`Concerns recorded about the other side's solicitors (${q.otherSide.firmName}) — resolve before exchange`);
    else if (!q.otherSide.current) out.push(`Other side's solicitors not yet checked as genuine${q.otherSide.firmName ? ` (${q.otherSide.firmName})` : ""} — needed before exchange`);
  }
  if (q.fileReview.due && q.fileReview.due < today) out.push(`File review overdue (was due ${fmtDate(q.fileReview.due)})`);
  const open = q.fileReview.reviews.find((r) => r.outcome === "actions_required" && !r.actions_done_at);
  if (open) out.push(`File review actions outstanding: ${open.actions}`);
  for (const c of q.openComplaints) {
    out.push(c.finalResponseDue < today ? `Complaint open past the 8-week deadline (${fmtDate(c.finalResponseDue)})` : `Complaint open — final response due ${fmtDate(c.finalResponseDue)}`);
  }
  return out;
}

/* ---------------------------------------------------------------------- */
/* On the file                                                             */
/* ---------------------------------------------------------------------- */

export function OtherSideCheckCard({ matter, onChanged }) {
  const q = matter.quality?.otherSide;
  const [open, setOpen] = useState(false);
  if (!q || (!q.required && !q.firmName && !q.history.length)) return null;
  const cur = q.current;
  return (
    <div className="ac-card">
      <h3><Building2 size={12} /> Other side's solicitors check</h3>
      {cur?.result === "verified" && (
        <div style={{ fontSize: 12.5 }}>
          <span className="ac-idstatus ok"><ShieldCheck size={12} /> {cur.firm_name} checked as genuine</span>
          <div style={muted}>{fmtDate(cur.checked_on)} by {cur.checked_by_name || "—"} · {cur.method}{cur.sra_number ? ` · SRA/CLC no. ${cur.sra_number}` : ""}</div>
        </div>
      )}
      {cur?.result === "concerns" && (
        <div style={bad}><AlertTriangle size={12} style={{ verticalAlign: -2 }} /> Concerns recorded about {cur.firm_name}: {cur.notes}</div>
      )}
      {!cur && (
        <div style={warn}><AlertTriangle size={12} style={{ verticalAlign: -2 }} /> {q.firmName ? `${q.firmName} hasn't been checked yet.` : "The other side's solicitors aren't recorded yet."}</div>
      )}
      {q.required && (!cur || cur.result !== "verified") && <div style={muted}>Needed before exchange.</div>}
      {!open && <button type="button" className="ac-tablebtn" style={{ marginTop: 8 }} onClick={() => setOpen(true)}>{cur ? "Record a new check" : "Check the firm"}</button>}
      {open && <OtherSideForm matter={matter} q={q} onClose={() => setOpen(false)} onSaved={onChanged} />}
      {q.history.length > 1 && (
        <details style={{ marginTop: 8 }}>
          <summary style={{ fontSize: 12, cursor: "pointer" }}>Earlier checks</summary>
          {q.history.filter((k) => k.id !== cur?.id).map((k) => (
            <div key={k.id} style={{ ...muted, padding: "4px 0" }}>{fmtDate(k.checked_on)} · {k.firm_name} · {k.result === "verified" ? "verified" : "concerns"} · {k.checked_by_name || "—"}</div>
          ))}
        </details>
      )}
    </div>
  );
}

function OtherSideForm({ matter, q, onClose, onSaved }) {
  const [f, setF] = useState({ firmName: q.firmName, sraNumber: "", officeAddress: "", method: q.methods[0], result: "verified", contactConfirmed: false, notes: "", checkedOn: todayISO() });
  const [busy, setBusy] = useState(false);
  const set = (k) => (e) => setF({ ...f, [k]: e.target.type === "checkbox" ? e.target.checked : e.target.value });
  async function save(e) {
    e.preventDefault();
    setBusy(true);
    try { await api.recordOtherSideCheck(matter.id, f); notify("Check recorded.", "success"); onClose(); await onSaved(); }
    catch (err) { notify(err.message || "Couldn't save."); }
    finally { setBusy(false); }
  }
  return (
    <form onSubmit={save} style={{ borderTop: "1px solid var(--line, #e5e5e5)", marginTop: 10, paddingTop: 10 }}>
      <p style={{ ...muted, marginTop: 0 }}>
        Look the firm up on {REGISTERS.map(([n, u], i) => <React.Fragment key={u}>{i ? ", " : ""}<a href={u} target="_blank" rel="noreferrer">{n} <ExternalLink size={10} /></a></React.Fragment>)} or Lawyer Checker. Check the name, address and contact details match what they've sent you, and call them on the number from the register.
      </p>
      <div className="ac-row2">
        <div className="ac-field"><label>Firm name</label><input value={f.firmName} onChange={set("firmName")} required /></div>
        <div className="ac-field"><label>SRA / CLC number</label><input value={f.sraNumber} onChange={set("sraNumber")} /></div>
      </div>
      <div className="ac-row2">
        <div className="ac-field"><label>How checked</label><select value={f.method} onChange={set("method")}>{q.methods.map((m) => <option key={m}>{m}</option>)}</select></div>
        <div className="ac-field"><label>Date</label><input type="date" value={f.checkedOn} max={todayISO()} onChange={set("checkedOn")} /></div>
      </div>
      <div className="ac-field"><label>Office address on the register</label><input value={f.officeAddress} onChange={set("officeAddress")} /></div>
      <div style={{ display: "flex", gap: 16, margin: "6px 0" }}>
        <label className="ac-check"><input type="radio" name="osr" checked={f.result === "verified"} onChange={() => setF({ ...f, result: "verified" })} /> The firm checks out</label>
        <label className="ac-check"><input type="radio" name="osr" checked={f.result === "concerns"} onChange={() => setF({ ...f, result: "concerns" })} /> I have concerns</label>
      </div>
      {f.result === "verified" && (
        <label className="ac-check" style={{ alignItems: "flex-start" }}><input type="checkbox" checked={f.contactConfirmed} onChange={set("contactConfirmed")} />
          <span>I took their phone number / email from the register (not from their letters or emails) and confirmed they're acting on this matter</span></label>
      )}
      <div className="ac-field"><label>Notes{f.result === "concerns" ? " (required)" : ""}</label><textarea rows={2} value={f.notes} onChange={set("notes")} required={f.result === "concerns"} /></div>
      <div style={{ display: "flex", gap: 8, justifyContent: "flex-end" }}>
        <button type="button" className="ac-tablebtn" onClick={onClose}>Cancel</button>
        <button type="submit" className="ac-tablebtn primary" disabled={busy}>Save check</button>
      </div>
    </form>
  );
}

export function FileReviewCard({ matter, users, onChanged }) {
  const q = matter.quality?.fileReview;
  const [reviewing, setReviewing] = useState(false);
  const [complaint, setComplaint] = useState(false);
  if (!q) return null;
  const last = q.reviews[0];
  const openActions = q.reviews.find((r) => r.outcome === "actions_required" && !r.actions_done_at);
  const overdue = q.due && q.due < todayISO();
  async function actionsDone(r) {
    try { await api.completeReviewActions(matter.id, r.id, {}); notify("Review actions marked as done.", "success"); await onChanged(); }
    catch (err) { notify(err.message || "Couldn't save."); }
  }
  return (
    <div className="ac-card">
      <h3><ClipboardCheck size={12} /> File review &amp; complaints</h3>
      <div style={{ fontSize: 12.5 }}>
        {last ? <>Last reviewed {fmtDate(last.reviewed_on)} by {last.reviewer_name || "—"} — {last.outcome === "satisfactory" ? "satisfactory" : "actions required"}</> : "Not reviewed yet."}
      </div>
      {q.due && <div style={overdue ? bad : muted}>{overdue ? "Review overdue — was due" : "Next review due"} {fmtDate(q.due)} (every {q.months} months)</div>}
      {openActions && (
        <div style={{ ...warn, marginTop: 6 }}>
          Actions: {openActions.actions}
          {q.canCompleteActions && <div><button type="button" className="ac-tablebtn" style={{ marginTop: 4 }} onClick={() => actionsDone(openActions)}>Mark actions done</button></div>}
        </div>
      )}
      {matter.quality.openComplaints.map((c, i) => (
        <div key={i} style={{ ...(c.finalResponseDue < todayISO() ? bad : warn), marginTop: 6 }}>
          <MessageSquareWarning size={12} style={{ verticalAlign: -2 }} /> Complaint received {fmtDate(c.receivedOn)} — final response due {fmtDate(c.finalResponseDue)}
        </div>
      ))}
      <div style={{ display: "flex", gap: 6, flexWrap: "wrap", marginTop: 8 }}>
        {q.canReview && !reviewing && <button type="button" className="ac-tablebtn primary" onClick={() => setReviewing(true)}><ClipboardCheck size={12} /> Review this file</button>}
        <button type="button" className="ac-tablebtn" onClick={() => setComplaint(true)}><MessageSquareWarning size={12} /> Log a complaint</button>
      </div>
      {!q.canReview && <div style={{ ...muted, marginTop: 6 }}>Files are reviewed by the supervisor, not the file's own fee earner.</div>}
      {reviewing && <FileReviewForm matter={matter} q={q} onClose={() => setReviewing(false)} onSaved={onChanged} />}
      {q.reviews.length > 1 && (
        <details style={{ marginTop: 8 }}>
          <summary style={{ fontSize: 12, cursor: "pointer" }}>Earlier reviews</summary>
          {q.reviews.slice(1).map((r) => (
            <div key={r.id} style={{ ...muted, padding: "4px 0" }}>{fmtDate(r.reviewed_on)} · {r.reviewer_name || "—"} · {r.outcome === "satisfactory" ? "satisfactory" : `actions: ${r.actions}${r.actions_done_at ? " (done)" : ""}`}</div>
          ))}
        </details>
      )}
      {complaint && <ComplaintForm matter={matter} users={users} onClose={() => setComplaint(false)} onSaved={onChanged} />}
    </div>
  );
}

function FileReviewForm({ matter, q, onClose, onSaved }) {
  const [answers, setAnswers] = useState({});
  const [actions, setActions] = useState("");
  const [notes, setNotes] = useState("");
  const [busy, setBusy] = useState(false);
  const anyNo = Object.values(answers).includes("no");
  async function save(e) {
    e.preventDefault();
    setBusy(true);
    try { await api.recordFileReview(matter.id, { checklist: answers, actions, notes }); notify("File review recorded.", "success"); onClose(); await onSaved(); }
    catch (err) { notify(err.message || "Couldn't save."); }
    finally { setBusy(false); }
  }
  return (
    <form onSubmit={save} style={{ borderTop: "1px solid var(--line, #e5e5e5)", marginTop: 10, paddingTop: 10 }}>
      {q.checklist.map((c) => (
        <div key={c.key} style={{ display: "flex", justifyContent: "space-between", gap: 10, fontSize: 12.5, padding: "4px 0", borderBottom: "1px solid var(--line, #eee)" }}>
          <span>{c.label}</span>
          <span style={{ display: "flex", gap: 8, flexShrink: 0 }}>
            {[["yes", "Yes"], ["no", "No"], ["na", "N/A"]].map(([v, l]) => (
              <label key={v} className="ac-check" style={{ margin: 0 }}><input type="radio" name={`fr-${c.key}`} checked={answers[c.key] === v} onChange={() => setAnswers({ ...answers, [c.key]: v })} /> {l}</label>
            ))}
          </span>
        </div>
      ))}
      <div className="ac-field" style={{ marginTop: 8 }}><label>Actions for the fee earner{anyNo ? " (required)" : ""}</label><textarea rows={2} value={actions} onChange={(e) => setActions(e.target.value)} required={anyNo} /></div>
      <div className="ac-field"><label>Notes</label><textarea rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} /></div>
      <div style={{ display: "flex", gap: 8, justifyContent: "flex-end" }}>
        <button type="button" className="ac-tablebtn" onClick={onClose}>Cancel</button>
        <button type="submit" className="ac-tablebtn primary" disabled={busy || Object.keys(answers).length < q.checklist.length}>Save review</button>
      </div>
    </form>
  );
}

function ComplaintForm({ matter, users, categories, onClose, onSaved }) {
  const [f, setF] = useState({ complainant: matter?.client || "", receivedOn: todayISO(), receivedHow: "Email", summary: "", category: "service", handlerId: "" });
  const [busy, setBusy] = useState(false);
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });
  const handlers = (users || []).filter((u) => u.active !== false && ["fee_earner", "supervisor", "admin"].includes(u.role));
  async function save(e) {
    e.preventDefault();
    setBusy(true);
    try { await api.addComplaint({ ...f, matterId: matter?.id, handlerId: f.handlerId || null }); notify("Complaint logged on the register.", "success"); onClose(); await onSaved?.(); }
    catch (err) { notify(err.message || "Couldn't save."); }
    finally { setBusy(false); }
  }
  return (
    <div className="ac-overlay center" onClick={onClose}>
      <form className="ac-modal" onClick={(e) => e.stopPropagation()} onSubmit={save} style={{ width: 480, maxWidth: "calc(100vw - 32px)" }}>
        <h3 style={{ marginTop: 0 }}><MessageSquareWarning size={14} /> Log a complaint{matter ? ` — ${matter.reference}` : ""}</h3>
        <div className="ac-row2">
          <div className="ac-field"><label>Who complained</label><input value={f.complainant} onChange={set("complainant")} required /></div>
          <div className="ac-field"><label>Received</label><input type="date" value={f.receivedOn} max={todayISO()} onChange={set("receivedOn")} /></div>
        </div>
        <div className="ac-row2">
          <div className="ac-field"><label>How</label><select value={f.receivedHow} onChange={set("receivedHow")}>{["Email", "Letter", "Phone", "In person"].map((x) => <option key={x}>{x}</option>)}</select></div>
          <div className="ac-field"><label>Type</label><select value={f.category} onChange={set("category")}>{(categories || ["service", "delay", "communication", "costs", "outcome", "discrimination", "data protection", "other"]).map((x) => <option key={x}>{x}</option>)}</select></div>
        </div>
        <div className="ac-field"><label>What the complaint is about</label><textarea rows={3} value={f.summary} onChange={set("summary")} required /></div>
        <div className="ac-field"><label>Handled by</label>
          <select value={f.handlerId} onChange={set("handlerId")}><option value="">Not decided — the complaints partner will assign it</option>{handlers.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}</select>
        </div>
        <p style={muted}>The firm has 8 weeks from the date received to send a final response before the client can go to the Legal Ombudsman.</p>
        <div style={{ display: "flex", gap: 8, justifyContent: "flex-end" }}>
          <button type="button" className="ac-tablebtn" onClick={onClose}>Cancel</button>
          <button type="submit" className="ac-tablebtn primary" disabled={busy}>Log complaint</button>
        </div>
      </form>
    </div>
  );
}

/* ---------------------------------------------------------------------- */
/* The firm's registers                                                    */
/* ---------------------------------------------------------------------- */

const TABS = [
  ["todo", "My to-do", ShieldCheck],
  ["files", "File reviews", ClipboardCheck],
  ["complaints", "Complaints", MessageSquareWarning],
  ["training", "Training", GraduationCap],
  ["policies", "Policies & risks", BookOpen],
];

export function QualityPanel({ users, onClose, onOpenMatter }) {
  const [tab, setTab] = useState("todo");
  const [overview, setOverview] = useState(null);
  const loadOverview = () => api.getQualityOverview().then(setOverview).catch((err) => notify(err.message));
  useEffect(() => { loadOverview(); }, []);
  return (
    <div className="ac-overlay" onClick={onClose}>
      <div className="ac-panel wide" onClick={(e) => e.stopPropagation()}>
        <div className="ac-panel-head">
          <h2>Compliance (CQS)</h2>
          <button type="button" className="ac-iconbtn" onClick={onClose}><X size={18} /></button>
        </div>
        <p style={{ ...muted, fontSize: 12.5, marginTop: -8 }}>The records the Conveyancing Quality Scheme expects the firm to keep, in one place.</p>
        <div className="ac-filters" style={{ marginBottom: 12, flexWrap: "wrap" }}>
          {TABS.map(([k, l, Icon]) => <button key={k} className={`ac-chip ${tab === k ? "active" : ""}`} onClick={() => setTab(k)}><Icon size={12} style={{ verticalAlign: -2 }} /> {l}{k === "todo" && overview?.todo.length ? ` (${overview.todo.length})` : ""}</button>)}
        </div>
        {tab === "todo" && <ToDoTab overview={overview} onOpenMatter={onOpenMatter} onSettings={loadOverview} />}
        {tab === "files" && <FileReviewsTab onOpenMatter={onOpenMatter} />}
        {tab === "complaints" && <ComplaintsTab users={users} overview={overview} onOpenMatter={onOpenMatter} onChanged={loadOverview} />}
        {tab === "training" && <TrainingTab onChanged={loadOverview} />}
        {tab === "policies" && <PoliciesTab users={users} overview={overview} onChanged={loadOverview} />}
      </div>
    </div>
  );
}

function Row({ highlight, icon, title, meta, children }) {
  return (
    <div className="ac-doc-row" style={{ background: highlight ? "#fdf1ea" : "var(--card)", marginBottom: 8, alignItems: "flex-start" }}>
      <div className="ac-doc-icon" style={highlight ? { background: "#f6ddd0", color: "#8a3b1f" } : {}}>{icon}</div>
      <div style={{ flex: 1, minWidth: 0 }}>
        <div className="ac-doc-name">{title}</div>
        {meta && <div className="ac-doc-meta">{meta}</div>}
      </div>
      {children && <div style={{ display: "flex", gap: 6, flexShrink: 0, flexWrap: "wrap", justifyContent: "flex-end" }}>{children}</div>}
    </div>
  );
}

function ToDoTab({ overview, onOpenMatter, onSettings }) {
  if (!overview) return <p style={muted}>Loading…</p>;
  return (
    <>
      {overview.todo.length === 0 && <p style={{ fontSize: 13, color: "var(--slate)" }}>Nothing waiting on you.</p>}
      {overview.todo.map((t, i) => (
        <Row key={i} highlight={/overdue|past/i.test(t.text)} icon={<AlertTriangle size={16} />} title={t.text}>
          {t.matterId && <button className="ac-tablebtn" onClick={() => onOpenMatter(t.matterId)}>Open file</button>}
        </Row>
      ))}
      {overview.isAdmin && <QualitySettings settings={overview.settings} onSaved={onSettings} />}
    </>
  );
}

function QualitySettings({ settings, onSaved }) {
  const [f, setF] = useState(settings);
  async function save(patch) {
    try { await api.updateQualitySettings(patch); notify("Saved.", "success"); await onSaved(); }
    catch (err) { notify(err.message || "Couldn't save."); }
  }
  return (
    <div className="ac-card" style={{ marginTop: 16 }}>
      <h3>Settings</h3>
      <label className="ac-check"><input type="checkbox" checked={f.requireOtherSideCheck} onChange={(e) => { setF({ ...f, requireOtherSideCheck: e.target.checked }); save({ requireOtherSideCheck: e.target.checked }); }} />
        Hold conveyancing files before exchange until the other side's solicitors have been checked as genuine</label>
      <div className="ac-row2" style={{ marginTop: 8 }}>
        <div className="ac-field"><label>Review each open file every (months)</label>
          <input type="number" min={1} max={24} value={f.fileReviewMonths} onChange={(e) => setF({ ...f, fileReviewMonths: e.target.value })} onBlur={() => Number(f.fileReviewMonths) !== settings.fileReviewMonths && save({ fileReviewMonths: Number(f.fileReviewMonths) })} /></div>
        <div className="ac-field"><label>CQS mandatory training every (months)</label>
          <input type="number" min={1} max={36} value={f.cqsTrainingMonths} onChange={(e) => setF({ ...f, cqsTrainingMonths: e.target.value })} onBlur={() => Number(f.cqsTrainingMonths) !== settings.cqsTrainingMonths && save({ cqsTrainingMonths: Number(f.cqsTrainingMonths) })} /></div>
      </div>
    </div>
  );
}

function FileReviewsTab({ onOpenMatter }) {
  const [rows, setRows] = useState(null);
  const [filter, setFilter] = useState("due");
  useEffect(() => { api.getFileReviews().then(setRows).catch((err) => { notify(err.message); setRows([]); }); }, []);
  if (!rows) return <p style={muted}>Loading…</p>;
  const shown = filter === "due" ? rows.filter((r) => r.overdue || r.dueSoon || r.actionsOpen) : rows;
  return (
    <>
      <div className="ac-filters" style={{ marginBottom: 10 }}>
        {[["due", "Due, overdue or with actions"], ["all", "All open files"]].map(([k, l]) => <button key={k} className={`ac-chip ${filter === k ? "active" : ""}`} onClick={() => setFilter(k)}>{l}</button>)}
      </div>
      {shown.length === 0 && <p style={{ fontSize: 13, color: "var(--slate)" }}>No files due a review.</p>}
      {shown.map((r) => (
        <Row key={r.matterId} highlight={r.overdue} icon={<ClipboardCheck size={16} />} title={`${r.reference} — ${r.address || r.client}`}
          meta={<>{r.feeEarnerName || "No fee earner"} · {r.lastReviewedOn ? `last reviewed ${fmtDate(r.lastReviewedOn)} by ${r.lastReviewer}` : "never reviewed"} · {r.overdue ? <strong>overdue (due {fmtDate(r.due)})</strong> : `due ${fmtDate(r.due)}`}{r.actionsOpen ? " · actions outstanding" : ""}</>}>
          <button className="ac-tablebtn" onClick={() => onOpenMatter(r.matterId)}>{r.canReview ? "Review" : "Open file"}</button>
        </Row>
      ))}
    </>
  );
}

function ComplaintsTab({ users, overview, onOpenMatter, onChanged }) {
  const [rows, setRows] = useState(null);
  const [adding, setAdding] = useState(false);
  const [editing, setEditing] = useState(null);
  const load = () => api.getComplaints().then(setRows).catch((err) => { notify(err.message); setRows([]); });
  useEffect(() => { load(); }, []);
  const today = todayISO();
  return (
    <>
      <button className="ac-addbtn" style={{ marginBottom: 10 }} onClick={() => setAdding(true)}><Plus size={13} /> Log a complaint</button>
      {!overview?.canManage && <p style={muted}>You see complaints you logged, are handling, or that are on your files.</p>}
      {rows === null && <p style={muted}>Loading…</p>}
      {rows?.length === 0 && <p style={{ fontSize: 13, color: "var(--slate)" }}>No complaints recorded.</p>}
      {rows?.map((c) => {
        const late = c.status === "open" && c.final_response_due < today;
        return (
          <div key={c.id}>
            <Row highlight={late} icon={<MessageSquareWarning size={16} />} title={`${c.complainant} — ${c.summary}`}
              meta={<>{STATUS_LABELS[c.status]} · {c.category} · received {fmtDate(c.received_on)}{c.reference ? ` · ${c.reference}` : ""} · handler {c.handler_name || "not assigned"}
                {c.status === "open" ? <> · {late ? <strong>past the 8-week deadline ({fmtDate(c.final_response_due)})</strong> : `final response due ${fmtDate(c.final_response_due)}`}</> : c.outcome ? ` · ${c.outcome}` : ""}</>}>
              {c.matter_id && <button className="ac-tablebtn" onClick={() => onOpenMatter(c.matter_id)}>Open file</button>}
              <button className="ac-tablebtn" onClick={() => setEditing(editing === c.id ? null : c.id)}>{editing === c.id ? "Close" : "Update"}</button>
            </Row>
            {editing === c.id && <ComplaintEdit c={c} users={users} canManage={overview?.canManage} onSaved={async () => { setEditing(null); await load(); await onChanged(); }} />}
          </div>
        );
      })}
      {adding && <ComplaintForm users={users} categories={overview?.complaintCategories} onClose={() => setAdding(false)} onSaved={async () => { await load(); await onChanged(); }} />}
    </>
  );
}

function ComplaintEdit({ c, users, canManage, onSaved }) {
  const [f, setF] = useState({ acknowledgedOn: c.acknowledged_on || "", finalResponseOn: c.final_response_on || "", outcome: c.outcome, redress: c.redress, rootCause: c.root_cause, status: c.status, handlerId: c.handler_id || "" });
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });
  async function save(e) {
    e.preventDefault();
    const patch = { acknowledgedOn: f.acknowledgedOn || null, finalResponseOn: f.finalResponseOn || null, outcome: f.outcome, redress: f.redress, rootCause: f.rootCause, status: f.status };
    if (canManage && (f.handlerId || null) !== (c.handler_id || null)) patch.handlerId = f.handlerId || null;
    try { await api.updateComplaint(c.id, patch); notify("Complaint updated.", "success"); await onSaved(); }
    catch (err) { notify(err.message || "Couldn't save."); }
  }
  const handlers = (users || []).filter((u) => u.active !== false && ["fee_earner", "supervisor", "admin"].includes(u.role));
  return (
    <form className="ac-card" onSubmit={save} style={{ margin: "-4px 0 12px" }}>
      <div className="ac-row2">
        <div className="ac-field"><label>Acknowledged on</label><input type="date" max={todayISO()} value={f.acknowledgedOn} onChange={set("acknowledgedOn")} /></div>
        <div className="ac-field"><label>Final response sent on</label><input type="date" max={todayISO()} value={f.finalResponseOn} onChange={set("finalResponseOn")} /></div>
      </div>
      {canManage && <div className="ac-field"><label>Handled by</label><select value={f.handlerId} onChange={set("handlerId")}><option value="">Not assigned</option>{handlers.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}</select></div>}
      <div className="ac-field"><label>Outcome</label><textarea rows={2} value={f.outcome} onChange={set("outcome")} /></div>
      <div className="ac-row2">
        <div className="ac-field"><label>Redress offered</label><input value={f.redress} onChange={set("redress")} placeholder="e.g. apology, fee reduction" /></div>
        <div className="ac-field"><label>Root cause / lesson learned</label><input value={f.rootCause} onChange={set("rootCause")} /></div>
      </div>
      <div className="ac-field"><label>Status</label><select value={f.status} onChange={set("status")}>{Object.entries(STATUS_LABELS).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></div>
      <div style={{ display: "flex", justifyContent: "flex-end" }}><button type="submit" className="ac-tablebtn primary">Save</button></div>
    </form>
  );
}

function TrainingTab({ onChanged }) {
  const [data, setData] = useState(null);
  const [adding, setAdding] = useState(false);
  const load = () => api.getTraining().then(setData).catch((err) => notify(err.message));
  useEffect(() => { load(); }, []);
  if (!data) return <p style={muted}>Loading…</p>;
  async function toggle(s) {
    try { await api.setTrainingRequired(s.id, !s.cqsTrainingRequired); await load(); await onChanged(); }
    catch (err) { notify(err.message || "Couldn't save."); }
  }
  async function remove(r) {
    if (!(await confirmAction(`Delete the training record “${r.course}”?`, { confirmLabel: "Delete" }))) return;
    try { await api.deleteTraining(r.id); await load(); await onChanged(); }
    catch (err) { notify(err.message || "Couldn't delete."); }
  }
  return (
    <>
      <button className="ac-addbtn" style={{ marginBottom: 10 }} onClick={() => setAdding(true)}><Plus size={13} /> Add training</button>
      <p style={muted}>CQS mandatory training is due every {data.months} months for the people marked as needing it.</p>
      {data.staff.map((s) => (
        <div key={s.id} className="ac-card" style={{ marginBottom: 8 }}>
          <div style={{ display: "flex", justifyContent: "space-between", gap: 8, flexWrap: "wrap" }}>
            <strong style={{ fontSize: 13 }}>{s.name}</strong>
            <span style={s.overdue ? bad : s.dueSoon ? warn : muted}>
              {!s.cqsTrainingRequired ? "CQS training not required" : !s.lastCqsTraining ? "No CQS training recorded" : s.overdue ? `CQS training overdue (due ${fmtDate(s.cqsDue)})` : `CQS training done ${fmtDate(s.lastCqsTraining)} · next due ${fmtDate(s.cqsDue)}`}
            </span>
          </div>
          {data.canManage && <label className="ac-check" style={{ fontSize: 12 }}><input type="checkbox" checked={s.cqsTrainingRequired} onChange={() => toggle(s)} /> Needs CQS mandatory training</label>}
          {s.records.map((r) => (
            <div key={r.id} style={{ display: "flex", justifyContent: "space-between", alignItems: "center", fontSize: 12, padding: "3px 0", borderTop: "1px solid var(--line, #eee)" }}>
              <span>{fmtDate(r.completed_on)} · {r.course}{r.provider ? ` (${r.provider})` : ""}{r.hours ? ` · ${Number(r.hours)} h` : ""}{r.cqs_mandatory ? " · CQS mandatory" : ""}</span>
              <button className="ac-iconbtn" onClick={() => remove(r)} aria-label="Delete"><Trash2 size={12} /></button>
            </div>
          ))}
        </div>
      ))}
      {adding && <TrainingForm staff={data.staff} canManage={data.canManage} onClose={() => setAdding(false)} onSaved={async () => { await load(); await onChanged(); }} />}
    </>
  );
}

function TrainingForm({ staff, canManage, onClose, onSaved }) {
  const [f, setF] = useState({ userId: staff[0]?.id, course: "", provider: "", completedOn: todayISO(), hours: "", cqsMandatory: false, notes: "" });
  const set = (k) => (e) => setF({ ...f, [k]: e.target.type === "checkbox" ? e.target.checked : e.target.value });
  async function save(e) {
    e.preventDefault();
    try { await api.addTraining(f); notify("Training recorded.", "success"); onClose(); await onSaved(); }
    catch (err) { notify(err.message || "Couldn't save."); }
  }
  return (
    <div className="ac-overlay center" onClick={onClose}>
      <form className="ac-modal" onClick={(e) => e.stopPropagation()} onSubmit={save} style={{ width: 460, maxWidth: "calc(100vw - 32px)" }}>
        <h3 style={{ marginTop: 0 }}><GraduationCap size={14} /> Add training</h3>
        {canManage && <div className="ac-field"><label>Who</label><select value={f.userId} onChange={set("userId")}>{staff.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select></div>}
        <div className="ac-field"><label>Course</label><input value={f.course} onChange={set("course")} required placeholder="e.g. CQS Residential Conveyancing — annual module" /></div>
        <div className="ac-row2">
          <div className="ac-field"><label>Provider</label><input value={f.provider} onChange={set("provider")} /></div>
          <div className="ac-field"><label>Completed on</label><input type="date" max={todayISO()} value={f.completedOn} onChange={set("completedOn")} /></div>
        </div>
        <div className="ac-row2">
          <div className="ac-field"><label>Hours</label><input type="number" min={0} step="0.25" value={f.hours} onChange={set("hours")} /></div>
          <div className="ac-field" style={{ display: "flex", alignItems: "flex-end" }}><label className="ac-check"><input type="checkbox" checked={f.cqsMandatory} onChange={set("cqsMandatory")} /> CQS mandatory training</label></div>
        </div>
        <div style={{ display: "flex", gap: 8, justifyContent: "flex-end" }}>
          <button type="button" className="ac-tablebtn" onClick={onClose}>Cancel</button>
          <button type="submit" className="ac-tablebtn primary">Save</button>
        </div>
      </form>
    </div>
  );
}

function PoliciesTab({ users, overview, onChanged }) {
  const [rows, setRows] = useState(null);
  const [editing, setEditing] = useState(null); // a row, or { kind } for a new one
  const [reviewing, setReviewing] = useState(null);
  const load = () => api.getPolicies().then(setRows).catch((err) => { notify(err.message); setRows([]); });
  useEffect(() => { load(); }, []);
  if (!rows) return <p style={muted}>Loading…</p>;
  const canManage = overview?.canManage;
  const section = (kind, title) => (
    <>
      <h3 style={{ fontSize: 13, margin: "14px 0 8px" }}>{title}</h3>
      {rows.filter((p) => p.kind === kind).map((p) => (
        <div key={p.id}>
          <Row highlight={p.overdue} icon={kind === "risk" ? <AlertTriangle size={16} /> : <BookOpen size={16} />} title={p.title}
            meta={<>
              {kind === "risk" && p.likelihood && <>Likelihood {LEVELS[p.likelihood]} · impact {LEVELS[p.impact] || "—"} · </>}
              Owner {p.owner_name || "not set"} · {p.last_reviewed_on ? `reviewed ${fmtDate(p.last_reviewed_on)}` : "not reviewed yet"} · {p.overdue ? <strong>review overdue ({fmtDate(p.next_review_due)})</strong> : `next review ${fmtDate(p.next_review_due)}`}
              {p.link && <> · <a href={p.link} target="_blank" rel="noreferrer">document <ExternalLink size={10} /></a></>}
              {p.description && <div style={{ marginTop: 2 }}>{p.description}</div>}
              {kind === "risk" && p.controls && <div style={{ marginTop: 2 }}>Controls: {p.controls}</div>}
            </>}>
            {p.canReview && <button className="ac-tablebtn" onClick={() => setReviewing(reviewing === p.id ? null : p.id)}>Mark reviewed</button>}
            {canManage && <button className="ac-tablebtn" onClick={() => setEditing(p)}>Edit</button>}
          </Row>
          {reviewing === p.id && <PolicyReview p={p} onSaved={async () => { setReviewing(null); await load(); await onChanged(); }} />}
        </div>
      ))}
      {canManage && <button className="ac-tablebtn" onClick={() => setEditing({ kind })}><Plus size={12} /> Add {kind === "risk" ? "a risk" : "a policy"}</button>}
    </>
  );
  return (
    <>
      <p style={muted}>A starting list is filled in for you — edit the titles and owners to match your own CQS manual. Each owner gets a reminder when their review is due.</p>
      {section("policy", "Policies")}
      {section("risk", "Risk register")}
      {editing && <PolicyForm p={editing} users={users} onClose={() => setEditing(null)} onSaved={async () => { setEditing(null); await load(); await onChanged(); }} />}
    </>
  );
}

function PolicyReview({ p, onSaved }) {
  const [changed, setChanged] = useState(false);
  const [note, setNote] = useState("");
  async function save(e) {
    e.preventDefault();
    try { await api.reviewPolicy(p.id, { changed, note }); notify("Review recorded.", "success"); await onSaved(); }
    catch (err) { notify(err.message || "Couldn't save."); }
  }
  return (
    <form className="ac-card" onSubmit={save} style={{ margin: "-4px 0 12px" }}>
      <label className="ac-check"><input type="checkbox" checked={changed} onChange={(e) => setChanged(e.target.checked)} /> I changed it</label>
      <div className="ac-field"><label>Note{changed ? " (what changed)" : ""}</label><input value={note} onChange={(e) => setNote(e.target.value)} required={changed} /></div>
      <div style={{ display: "flex", justifyContent: "flex-end" }}><button type="submit" className="ac-tablebtn primary">Record review</button></div>
    </form>
  );
}

function PolicyForm({ p, users, onClose, onSaved }) {
  const isNew = !p.id;
  const [f, setF] = useState({ title: p.title || "", description: p.description || "", controls: p.controls || "", link: p.link || "", likelihood: p.likelihood || "", impact: p.impact || "", ownerId: p.owner_id || "", reviewEveryMonths: p.review_every_months || 12 });
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });
  async function save(e) {
    e.preventDefault();
    const payload = { ...f, ownerId: f.ownerId || null, reviewEveryMonths: Number(f.reviewEveryMonths) };
    if (p.kind !== "risk") { delete payload.likelihood; delete payload.impact; delete payload.controls; }
    try { isNew ? await api.addPolicy({ ...payload, kind: p.kind }) : await api.updatePolicy(p.id, payload); notify("Saved.", "success"); await onSaved(); }
    catch (err) { notify(err.message || "Couldn't save."); }
  }
  async function archive() {
    if (!(await confirmAction(`Remove “${p.title}” from the list?`, { confirmLabel: "Remove" }))) return;
    try { await api.updatePolicy(p.id, { archived: true }); await onSaved(); }
    catch (err) { notify(err.message || "Couldn't remove."); }
  }
  const staff = (users || []).filter((u) => u.active !== false);
  return (
    <div className="ac-overlay center" onClick={onClose}>
      <form className="ac-modal" onClick={(e) => e.stopPropagation()} onSubmit={save} style={{ width: 500, maxWidth: "calc(100vw - 32px)" }}>
        <h3 style={{ marginTop: 0 }}>{isNew ? `Add ${p.kind === "risk" ? "a risk" : "a policy"}` : `Edit ${p.kind === "risk" ? "risk" : "policy"}`}</h3>
        <div className="ac-field"><label>Title</label><input value={f.title} onChange={set("title")} required /></div>
        <div className="ac-field"><label>Description</label><textarea rows={2} value={f.description} onChange={set("description")} /></div>
        {p.kind === "risk" && <>
          <div className="ac-row2">
            <div className="ac-field"><label>Likelihood</label><select value={f.likelihood} onChange={set("likelihood")}><option value="">—</option>{Object.entries(LEVELS).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></div>
            <div className="ac-field"><label>Impact</label><select value={f.impact} onChange={set("impact")}><option value="">—</option>{Object.entries(LEVELS).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></div>
          </div>
          <div className="ac-field"><label>Controls (what the firm does about it)</label><textarea rows={2} value={f.controls} onChange={set("controls")} /></div>
        </>}
        <div className="ac-row2">
          <div className="ac-field"><label>Owner</label><select value={f.ownerId} onChange={set("ownerId")}><option value="">Not set</option>{staff.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}</select></div>
          <div className="ac-field"><label>Review every (months)</label><input type="number" min={1} max={36} value={f.reviewEveryMonths} onChange={set("reviewEveryMonths")} /></div>
        </div>
        <div className="ac-field"><label>Link to the document (optional)</label><input value={f.link} onChange={set("link")} placeholder="https://…" /></div>
        <div style={{ display: "flex", gap: 8, justifyContent: "space-between" }}>
          <span>{!isNew && <button type="button" className="ac-tablebtn" onClick={archive}>Remove</button>}</span>
          <span style={{ display: "flex", gap: 8 }}>
            <button type="button" className="ac-tablebtn" onClick={onClose}>Cancel</button>
            <button type="submit" className="ac-tablebtn primary">Save</button>
          </span>
        </div>
      </form>
    </div>
  );
}
