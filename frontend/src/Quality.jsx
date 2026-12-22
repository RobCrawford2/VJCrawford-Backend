import React, { useEffect, useState } from "react";
import { ShieldCheck, AlertTriangle, ClipboardCheck, Building2, MessageSquareWarning, GraduationCap, BookOpen, X, Plus, ExternalLink, Trash2 } from "lucide-react";
import { api } from "./api";
import { notify, confirmAction } from "./notify";

/**
 * Records the Conveyancing Quality Scheme (CQS) expects:
 *   OtherSideCheckCard   on a file: the other side's solicitors checked as genuine
 *   FileReviewCard       on a file: supervisory file reviews, and complaints on it
 *   (QualityPanel.jsx: the firm's registers, loaded only when opened)
 *   qualityAttention     lines for the needs-attention list
 */

export const todayISO = () => new Date().toLocaleDateString("en-CA", { timeZone: "Europe/London" });
export const fmtDate = (d) => (d ? new Date(`${String(d).slice(0, 10)}T12:00:00`).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" }) : "—");
export const LEVELS = { low: "Low", medium: "Medium", high: "High" };
export const STATUS_LABELS = { open: "Open", resolved: "Resolved", ombudsman: "Referred to the Legal Ombudsman", closed: "Closed" };
export const muted = { fontSize: 12, color: "var(--slate)" };
export const warn = { fontSize: 12.5, color: "#8a3b1f" };
export const bad = { fontSize: 12.5, color: "var(--danger)" };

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

export function ComplaintForm({ matter, users, categories, onClose, onSaved }) {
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

