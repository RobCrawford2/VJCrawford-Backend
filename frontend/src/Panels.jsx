/**
 * Side panels from the top bar: tasks and reminders, undertakings, this week, and changing your password.
 */
import React from "react";
import { useCallback, useEffect, useState } from "react";
import { AlertTriangle, Calendar, Check, Gavel, ListChecks, X } from "lucide-react";
import { ReviewsDueList } from "./PrecedentReviews";
import { stagesOf } from "./areas";
import { todayISO } from "./format";
import { api } from "./api";
import { adaptTaskRow } from "./adapters";
import { COMPLETION_INDEX, EXCHANGE_INDEX, formatDate, isOverdue, localISO, staleFiles } from "./matterHelpers";

export function ChangePasswordForm({ onClose }) {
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

export function ThisWeekCard({ onOpenMatter, refreshKey }) {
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

export function UndertakingsPanel({ onClose, onOpenMatter }) {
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

export function GlobalTasksPanel({ matters, settings, onClose, onOpenMatter, onGoToTask, onCompleteTask, reviewsDue = [], onOpenReview }) {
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
              <button className="ac-tablebtn" onClick={() => onGoToTask(t)} title="Open the file where this task is done">Go to it</button>
              <button className="ac-tablebtn" onClick={async () => { await onCompleteTask(t.matterId, t.id); load(); }}>Done</button>
            </div>
          );
        })}

        <h3 style={{ fontSize: 11, textTransform: "uppercase", letterSpacing: "0.05em", color: "var(--slate)", margin: "24px 0 10px" }}>Precedents &amp; legal figures to review ({reviewsDue.length})</h3>
        <p style={{ fontSize: 11.5, color: "var(--slate-light)", marginTop: -4, marginBottom: 12 }}>Check these against current law — yours, or with no owner if you're an admin.</p>
        <ReviewsDueList items={reviewsDue} onOpen={onOpenReview} />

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
