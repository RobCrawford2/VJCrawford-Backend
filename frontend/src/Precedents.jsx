import React, { useCallback, useEffect, useRef, useState } from "react";
import { X, FileText, Percent, CheckCircle2, AlertTriangle, History, Pencil, Plus, RotateCcw, BookOpen } from "lucide-react";
import { api } from "./api";
import { notify, confirmAction } from "./notify";

/**
 * Precedents & legal figures: keeping the firm's standard letters and the
 * figures the system calculates with in line with current law.
 *   PrecedentsPanel  the page (precedents, legal figures, review log)
 *   ReviewsDueList   reviews due, for the Tasks & reminders panel
 */

const fmtDate = (d) => (d ? new Date(`${String(d).slice(0, 10)}T12:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" }) : "—");
const fmtWhen = (d) => (d ? new Date(d).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" }) : "");
const money = (n) => `£${Number(n).toLocaleString("en-GB")}`;
const todayIso = () => new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/London" }).format(new Date());

function figureSummary(f, value = f.value) {
  if (value === null || value === undefined) return "—";
  if (f.type === "percent") return `${value}%`;
  if (f.type === "sdlt") {
    const bands = value.standard.map(([u, r], i) => {
      const from = i === 0 ? 0 : value.standard[i - 1][0];
      return u === null ? `${r}% over ${money(from)}` : `${r}% to ${money(u)}`;
    });
    return `${bands.join(" · ")}. First-time buyers: ${value.firstTime.map(([u, r]) => `${r}% to ${money(u)}`).join(", ")} (up to ${money(value.firstTimeMaxPrice)}). Surcharges: additional property +${value.additionalSurcharge}% (from ${money(value.additionalMinPrice)}), non-resident +${value.nonResidentSurcharge}%.`;
  }
  return String(value);
}

function ReviewState({ item }) {
  if (item.overdue) return <span className="ac-pill ac-pill--issue"><AlertTriangle size={10} /> Review overdue — was due {fmtDate(item.nextReviewDue)}</span>;
  if (item.dueSoon) return <span className="ac-pill ac-pill--progress">Review due {fmtDate(item.nextReviewDue)}</span>;
  return <span className="ac-muted small">Next review {fmtDate(item.nextReviewDue)}</span>;
}

/** Reviews due (for the Tasks & reminders panel). */
export function ReviewsDueList({ items, onOpen }) {
  if (!items.length) return <p style={{ color: "var(--slate)", fontSize: 13 }}>No precedents or legal figures are due a review.</p>;
  return items.map((it) => (
    <div key={`${it.kind}:${it.key}`} className="ac-doc-row" style={{ background: it.overdue ? "#fdf1ea" : "var(--card)", marginBottom: 10 }}>
      <div className="ac-doc-icon" style={it.overdue ? { background: "#f6ddd0", color: "#8a3b1f" } : {}}>{it.kind === "precedent" ? <FileText size={16} /> : <Percent size={16} />}</div>
      <div style={{ flex: 1, minWidth: 0 }}>
        <div className="ac-doc-name">Review {it.kind === "precedent" ? "precedent" : "legal figure"}: {it.title}</div>
        <div className="ac-doc-meta" style={it.overdue ? { color: "#8a3b1f", fontWeight: 600 } : {}}>
          {it.overdue ? "Overdue — was due" : "Due"} {fmtDate(it.nextReviewDue)}{it.ownerName ? ` · ${it.ownerName}` : " · no owner yet"}
        </div>
      </div>
      <button className="ac-tablebtn" onClick={() => onOpen(it)}>Review</button>
    </div>
  ));
}

export function PrecedentsPanel({ focus, onClose, onChanged }) {
  const [data, setData] = useState(null);
  const [error, setError] = useState("");
  const [tab, setTab] = useState(focus?.kind === "figure" ? "figures" : "precedents");
  const [editing, setEditing] = useState(focus?.kind === "precedent" ? focus.key : null); // precedent key
  const [figure, setFigure] = useState(null); // figure being changed
  const [reviewing, setReviewing] = useState(null); // { kind, key, title }
  const [addingFigure, setAddingFigure] = useState(false);

  const load = useCallback(() => api.getCompliance().then(setData).catch((e) => setError(e.message || "Couldn't load this page.")), []);
  useEffect(() => { load(); }, [load]);
  useEffect(() => {
    if (data && focus?.kind === "figure" && !figure) {
      const f = data.figures.find((x) => x.key === focus.key);
      if (f) setFigure(f);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data]);
  const changed = async () => { await load(); onChanged?.(); };

  if (!data) {
    return (
      <div className="ac-overlay" onClick={onClose}>
        <div className="ac-panel" style={{ width: 860 }} onClick={(e) => e.stopPropagation()}>
          <div className="ac-panel-head"><h2>Precedents &amp; legal figures</h2><button className="ac-iconbtn" onClick={onClose}><X size={18} /></button></div>
          <p className="ac-muted">{error || "Loading…"}</p>
        </div>
      </div>
    );
  }
  const canChange = (it) => data.canEditAll || it.ownerId === data.me;
  const all = [...data.precedents, ...data.figures];
  const overdue = all.filter((x) => x.overdue).length;
  const soon = all.filter((x) => x.dueSoon).length;

  const ownerControls = (it) => data.canManage ? (
    <span className="ac-prec-owner">
      <select value={it.ownerId || ""} onChange={async (e) => {
        try { await api.updateComplianceItem(it.kind, it.key, { ownerId: e.target.value || null }); await changed(); } catch (err) { notify(err.message); }
      }} title="Who keeps this up to date">
        <option value="">No owner (admins)</option>
        {data.staff.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
      </select>
      <select value={it.reviewEveryMonths} onChange={async (e) => {
        try { await api.updateComplianceItem(it.kind, it.key, { reviewEveryMonths: Number(e.target.value) }); await changed(); } catch (err) { notify(err.message); }
      }} title="How often it is checked against the law">
        {[1, 3, 6, 12].map((n) => <option key={n} value={n}>Every {n === 1 ? "month" : `${n} months`}</option>)}
      </select>
    </span>
  ) : (
    <span className="ac-muted small">{it.ownerName || "No owner (admins)"} · every {it.reviewEveryMonths} months</span>
  );

  return (
    <div className="ac-overlay" onClick={onClose}>
      <div className="ac-panel" style={{ width: 860 }} onClick={(e) => e.stopPropagation()}>
        <div className="ac-panel-head">
          <h2>Precedents &amp; legal figures</h2>
          <button className="ac-iconbtn" onClick={onClose}><X size={18} /></button>
        </div>
        <p style={{ fontSize: 13, color: "var(--ink-soft)", marginTop: -6 }}>
          The wording of the firm's standard letters and the legal figures the system calculates with. Each has an owner who checks it against
          current law on a schedule. When the law changes, the owner updates it here and every new draft uses the change straight away.
        </p>
        <div className="ac-prec-summary">
          {overdue ? <span className="ac-pill ac-pill--issue"><AlertTriangle size={10} /> {overdue} overdue for review</span> : <span className="ac-pill ac-pill--closed"><CheckCircle2 size={10} /> Nothing overdue</span>}
          {soon > 0 && <span className="ac-pill ac-pill--progress">{soon} due within a month</span>}
        </div>
        <div className="ac-tabs" style={{ marginBottom: 14 }}>
          {[["precedents", `Precedents (${data.precedents.length})`], ["figures", `Legal figures (${data.figures.length})`], ["log", "Review log"]].map(([k, l]) => (
            <button key={k} className={`ac-tab ${tab === k ? "active" : ""}`} onClick={() => setTab(k)}>{l}</button>
          ))}
        </div>

        {tab === "precedents" && data.precedents.map((p) => (
          <div key={p.key} className={`ac-prec-row ${p.overdue ? "overdue" : ""}`}>
            <div className="ac-prec-main">
              <div className="ac-prec-title"><FileText size={13} /> {p.title}
                <span className="ac-muted small"> — {p.isStandard ? (p.version ? `standard wording (version ${p.version})` : "standard wording") : `firm wording, version ${p.version}`}</span>
              </div>
              <div className="ac-prec-meta"><ReviewState item={p} />{p.lastReviewedAt && <span className="ac-muted small">Last checked {fmtDate(p.lastReviewedAt)}{p.lastReviewedBy ? ` by ${p.lastReviewedBy}` : ""}</span>}</div>
              <div className="ac-prec-meta">{ownerControls(p)}</div>
            </div>
            <div className="ac-prec-actions">
              <button className="ac-tablebtn" onClick={() => setEditing(p.key)}><Pencil size={11} /> {canChange(p) ? "Edit wording" : "View wording"}</button>
              {canChange(p) && <button className="ac-tablebtn" onClick={() => setReviewing({ kind: "precedent", key: p.key, title: p.title })}><CheckCircle2 size={11} /> Mark reviewed</button>}
            </div>
          </div>
        ))}

        {tab === "figures" && (
          <>
            {data.figures.map((f) => (
              <div key={f.key} className={`ac-prec-row ${f.overdue ? "overdue" : ""}`}>
                <div className="ac-prec-main">
                  <div className="ac-prec-title"><Percent size={13} /> {f.label}</div>
                  <div className="ac-prec-value">{figureSummary(f)}</div>
                  <div className="ac-muted small">
                    In force from {fmtDate(f.effectiveFrom)}{f.source ? ` · Source: ${f.source}` : ""} · {f.usedFor}
                  </div>
                  {f.upcoming && (
                    <div className="ac-prec-upcoming">From {fmtDate(f.upcoming.effectiveFrom)}: {figureSummary(f, f.upcoming.value)}</div>
                  )}
                  <div className="ac-prec-meta"><ReviewState item={f} />{f.lastReviewedAt && <span className="ac-muted small">Last checked {fmtDate(f.lastReviewedAt)}{f.lastReviewedBy ? ` by ${f.lastReviewedBy}` : ""}</span>}</div>
                  <div className="ac-prec-meta">{ownerControls(f)}</div>
                </div>
                <div className="ac-prec-actions">
                  <button className="ac-tablebtn" onClick={() => setFigure(f)}><Pencil size={11} /> {canChange(f) ? "Change" : "History"}</button>
                  {canChange(f) && <button className="ac-tablebtn" onClick={() => setReviewing({ kind: "figure", key: f.key, title: f.label })}><CheckCircle2 size={11} /> Mark reviewed</button>}
                </div>
              </div>
            ))}
            {data.canEditAll && (
              <button className="ac-addbtn" style={{ marginTop: 6 }} onClick={() => setAddingFigure(true)}><Plus size={13} /> Track another figure</button>
            )}
            <p className="ac-muted small" style={{ marginTop: 10 }}>
              Figures you add (court fees, Land Registry fees, thresholds) are kept here with their review dates. The system doesn't calculate with them.
            </p>
          </>
        )}

        {tab === "log" && (
          data.log.length === 0 ? <p className="ac-muted">Nothing reviewed or changed yet.</p> : (
            <table className="ac-prec-log">
              <thead><tr><th>Date</th><th>Item</th><th>Outcome</th><th>Note</th><th>By</th></tr></thead>
              <tbody>
                {data.log.map((l, i) => (
                  <tr key={i}>
                    <td>{fmtWhen(l.reviewed_at)}</td>
                    <td>{l.title}</td>
                    <td>{l.outcome === "updated" ? "Updated" : "Checked — no change"}</td>
                    <td>{l.note}</td>
                    <td>{l.reviewed_by_name || "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )
        )}

        {editing && (
          <PrecedentEditor precedentKey={editing} fields={data.fields} conditions={data.conditions}
            canEdit={canChange(data.precedents.find((p) => p.key === editing))}
            onClose={() => setEditing(null)} onSaved={async () => { setEditing(null); await changed(); }} />
        )}
        {figure && (
          <FigureEditor figure={figure} canEdit={canChange(figure)} onClose={() => setFigure(null)}
            onSaved={async () => { setFigure(null); await changed(); }} />
        )}
        {reviewing && <MarkReviewed item={reviewing} onClose={() => setReviewing(null)} onSaved={async () => { setReviewing(null); await changed(); }} />}
        {addingFigure && <AddFigure onClose={() => setAddingFigure(false)} onSaved={async () => { setAddingFigure(false); await changed(); }} />}
      </div>
    </div>
  );
}

function MarkReviewed({ item, onClose, onSaved }) {
  const [note, setNote] = useState("Checked against current law — no change needed");
  const [busy, setBusy] = useState(false);
  async function submit(e) {
    e.preventDefault();
    setBusy(true);
    try {
      await api.markReviewed(item.kind, item.key, note);
      notify(`${item.title}: review recorded.`, "success");
      await onSaved();
    } catch (err) {
      notify(err.message || "Couldn't record the review.");
      setBusy(false);
    }
  }
  return (
    <div className="ac-overlay center" onClick={onClose}>
      <form className="ac-modal" onClick={(e) => e.stopPropagation()} onSubmit={submit}>
        <div className="ac-modal-head"><h2>Mark reviewed</h2><button type="button" className="ac-iconbtn" onClick={onClose}><X size={18} /></button></div>
        <p style={{ fontSize: 13, marginTop: 0 }}><strong>{item.title}</strong> has been checked against current law and needs no change. This goes in the review log and sets the next review date.</p>
        <div className="ac-field"><label>Note</label><input value={note} onChange={(e) => setNote(e.target.value)} maxLength={500} placeholder="e.g. Checked after the Budget — no change" /></div>
        <button className="ac-submit" type="submit" disabled={busy}><CheckCircle2 size={14} /> {busy ? "Saving…" : "Record review"}</button>
      </form>
    </div>
  );
}

function PrecedentEditor({ precedentKey, fields, conditions, canEdit, onClose, onSaved }) {
  const [p, setP] = useState(null);
  const [form, setForm] = useState({ salutation: "", subject: "", body: "", changeNote: "" });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const bodyRef = useRef(null);
  useEffect(() => {
    api.getPrecedent(precedentKey).then((x) => {
      setP(x);
      setForm({ salutation: x.current.salutation, subject: x.current.subject, body: x.current.body, changeNote: "" });
    }).catch((e) => setError(e.message));
  }, [precedentKey]);
  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }));

  function insert(text) {
    const el = bodyRef.current;
    if (!el) return;
    const start = el.selectionStart ?? form.body.length;
    const end = el.selectionEnd ?? start;
    const next = form.body.slice(0, start) + text + form.body.slice(end);
    setForm((f) => ({ ...f, body: next }));
    requestAnimationFrame(() => { el.focus(); el.selectionStart = el.selectionEnd = start + text.length; });
  }

  async function save(e) {
    e.preventDefault();
    setError("");
    setBusy(true);
    try {
      const r = await api.savePrecedent(precedentKey, form);
      notify(`Saved as version ${r.version}. New drafts use it from now on.`, "success");
      await onSaved();
    } catch (err) {
      setError(err.message || "Couldn't save.");
      setBusy(false);
    }
  }
  async function toStandard() {
    if (!(await confirmAction("Go back to the system's standard wording? Your firm's wording stays in the version history."))) return;
    try {
      const r = await api.precedentToStandard(precedentKey, form.changeNote || "Went back to the standard wording");
      notify(`Back to the standard wording (version ${r.version}).`, "success");
      await onSaved();
    } catch (err) {
      setError(err.message || "Couldn't change it.");
    }
  }

  return (
    <div className="ac-overlay center" onClick={onClose}>
      <form className="ac-modal ac-prec-editor" onClick={(e) => e.stopPropagation()} onSubmit={save}>
        <div className="ac-modal-head">
          <h2>{p ? p.title : "Precedent"}</h2>
          <button type="button" className="ac-iconbtn" onClick={onClose}><X size={18} /></button>
        </div>
        {!p ? <p className="ac-muted">{error || "Loading…"}</p> : (
          <div className="ac-prec-editor-grid">
            <div>
              {!canEdit && <p className="ac-muted small" style={{ marginTop: 0 }}>Only this precedent's owner, a supervisor or an admin can change it.</p>}
              <div className="ac-field"><label>Dear …</label><input value={form.salutation} onChange={set("salutation")} disabled={!canEdit} /></div>
              <div className="ac-field"><label>Heading</label><input value={form.subject} onChange={set("subject")} disabled={!canEdit} /></div>
              <div className="ac-field">
                <label>Wording</label>
                <textarea ref={bodyRef} className="ac-prec-body" rows={18} value={form.body} onChange={set("body")} disabled={!canEdit} spellCheck />
              </div>
              {canEdit && (
                <>
                  <div className="ac-field">
                    <label>What changed and why</label>
                    <input value={form.changeNote} onChange={set("changeNote")} maxLength={500} placeholder="e.g. Updated for the new SRA transparency rules (Law Society practice note, March)" />
                  </div>
                  {error && <div style={{ color: "var(--danger)", fontSize: 12.5, marginBottom: 10 }}>{error}</div>}
                  <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
                    <button className="ac-submit" type="submit" disabled={busy} style={{ flex: 1 }}>{busy ? "Saving…" : "Save as a new version"}</button>
                    {!p.current.isStandard && <button type="button" className="ac-tablebtn" onClick={toStandard}><RotateCcw size={11} /> Go back to standard wording</button>}
                  </div>
                </>
              )}
            </div>
            <aside className="ac-prec-help">
              <h4><BookOpen size={12} /> How the wording works</h4>
              <ul>
                <li>Each line is a paragraph.</li>
                <li><code>## Heading</code> for a bold heading; <code>- text</code> for a bullet.</li>
                <li><code>[[note]]</code> is highlighted yellow for the fee earner to complete.</li>
                <li><code>{"{{#if purchase}}"}</code>…<code>{"{{else}}"}</code>…<code>{"{{/if}}"}</code> for wording on some files only. Also: {conditions.filter((c) => c !== "purchase").join(", ")}, any field below, or <code>{"{{#if not sale}}"}</code>.</li>
              </ul>
              <h4>Merge fields {canEdit && <span className="ac-muted small">(click to insert)</span>}</h4>
              <div className="ac-prec-fields">
                {fields.map((f) => (
                  <button type="button" key={f.key} disabled={!canEdit} onClick={() => insert(f.kind === "block" ? `\n{{${f.key}}}\n` : `{{${f.key}}}`)} title={f.label}>
                    <code>{`{{${f.key}}}`}</code> <span>{f.label}</span>
                  </button>
                ))}
              </div>
              <h4><History size={12} /> Versions</h4>
              {p.versions.length === 0 && <p className="ac-muted small">The standard wording has not been changed.</p>}
              {p.versions.map((v) => (
                <div key={v.version} className="ac-prec-version">
                  <strong>Version {v.version}</strong>{v.is_standard ? " (standard wording)" : ""} · {fmtWhen(v.created_at)}{v.created_by_name ? ` · ${v.created_by_name}` : ""}
                  <div className="ac-muted small">{v.change_note}</div>
                  {canEdit && (
                    <button type="button" className="ac-linkbtn" onClick={() => setForm((f) => ({ ...f, salutation: v.salutation, subject: v.subject, body: v.body, changeNote: `Restored version ${v.version}` }))}>
                      Load this version into the editor
                    </button>
                  )}
                </div>
              ))}
              {canEdit && (
                <button type="button" className="ac-linkbtn" onClick={() => setForm((f) => ({ ...f, ...p.standard }))}>Load the standard wording into the editor</button>
              )}
            </aside>
          </div>
        )}
      </form>
    </div>
  );
}

function BandsEditor({ label, bands, onChange, lastOpen }) {
  const setBand = (i, j, v) => onChange(bands.map((b, k) => (k === i ? (j === 0 ? [v, b[1]] : [b[0], v]) : b)));
  return (
    <div className="ac-field">
      <label>{label}</label>
      <table className="ac-prec-bands">
        <thead><tr><th>Up to (£)</th><th>Rate (%)</th><th /></tr></thead>
        <tbody>
          {bands.map(([u, r], i) => (
            <tr key={i}>
              <td>
                {lastOpen && i === bands.length - 1
                  ? <span className="ac-muted small">and above</span>
                  : <input type="number" min="0" value={u ?? ""} onChange={(e) => setBand(i, 0, e.target.value === "" ? null : Number(e.target.value))} />}
              </td>
              <td><input type="number" min="0" max="100" step="0.01" value={r} onChange={(e) => setBand(i, 1, e.target.value === "" ? "" : Number(e.target.value))} /></td>
              <td>{bands.length > 1 && <button type="button" className="ac-iconbtn" onClick={() => onChange(bands.filter((_, k) => k !== i))} title="Remove band"><X size={12} /></button>}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <button type="button" className="ac-linkbtn" onClick={() => {
        const next = [...bands];
        const lastBand = next[next.length - 1];
        if (lastOpen) next.splice(next.length - 1, 0, [null, lastBand[1]]); else next.push([null, 0]);
        onChange(next);
      }}>+ Add a band</button>
    </div>
  );
}

function FigureEditor({ figure, canEdit, onClose, onSaved }) {
  const [value, setValue] = useState(() => (figure.type === "sdlt" ? JSON.parse(JSON.stringify(figure.value)) : figure.value ?? ""));
  const [effectiveFrom, setEffectiveFrom] = useState(todayIso());
  const [source, setSource] = useState(figure.source || "");
  const [changeNote, setChangeNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function submit(e) {
    e.preventDefault();
    setError("");
    setBusy(true);
    try {
      await api.saveFigure(figure.key, { value, effectiveFrom, source, changeNote });
      notify(effectiveFrom > todayIso() ? `Saved — the new value takes effect on ${fmtDate(effectiveFrom)}.` : "Saved — the system uses the new value from now on.", "success");
      await onSaved();
    } catch (err) {
      setError(err.message || "Couldn't save.");
      setBusy(false);
    }
  }
  const num = (k) => (
    <div className="ac-field" style={{ flex: 1, minWidth: 160 }}>
      <label>{{ firstTimeMaxPrice: "First-time buyer price limit (£)", additionalSurcharge: "Additional property surcharge (%)", additionalMinPrice: "Surcharge applies from (£)", nonResidentSurcharge: "Non-resident surcharge (%)" }[k]}</label>
      <input type="number" min="0" value={value[k]} onChange={(e) => setValue({ ...value, [k]: e.target.value === "" ? "" : Number(e.target.value) })} disabled={!canEdit} />
    </div>
  );

  return (
    <div className="ac-overlay center" onClick={onClose}>
      <form className="ac-modal wide" onClick={(e) => e.stopPropagation()} onSubmit={submit}>
        <div className="ac-modal-head"><h2>{figure.label}</h2><button type="button" className="ac-iconbtn" onClick={onClose}><X size={18} /></button></div>
        <p className="ac-muted small" style={{ marginTop: -8 }}>Used for: {figure.usedFor}. Now: {figureSummary(figure)} (from {fmtDate(figure.effectiveFrom)}).</p>
        {canEdit && (
          <>
            {figure.type === "percent" && (
              <div className="ac-field"><label>New rate (%)</label><input type="number" min="0" max="100" step="0.01" value={value} onChange={(e) => setValue(e.target.value === "" ? "" : Number(e.target.value))} /></div>
            )}
            {figure.type === "sdlt" && (
              <>
                <BandsEditor label="Standard rates" bands={value.standard} lastOpen onChange={(b) => setValue({ ...value, standard: b })} />
                <BandsEditor label="First-time buyer rates" bands={value.firstTime} onChange={(b) => setValue({ ...value, firstTime: b })} />
                <div style={{ display: "flex", gap: 12, flexWrap: "wrap" }}>{["firstTimeMaxPrice", "additionalSurcharge", "additionalMinPrice", "nonResidentSurcharge"].map(num)}</div>
              </>
            )}
            {figure.type === "text" && (
              <div className="ac-field"><label>Figure</label><textarea rows={3} value={value} onChange={(e) => setValue(e.target.value)} /></div>
            )}
            <div style={{ display: "flex", gap: 12, flexWrap: "wrap" }}>
              <div className="ac-field" style={{ flex: 1, minWidth: 160 }}>
                <label>Takes effect on</label>
                <input type="date" value={effectiveFrom} onChange={(e) => setEffectiveFrom(e.target.value)} />
              </div>
              <div className="ac-field" style={{ flex: 2, minWidth: 220 }}>
                <label>Source</label>
                <input value={source} onChange={(e) => setSource(e.target.value)} placeholder="e.g. HMRC guidance, Finance Act, Budget statement" maxLength={500} />
              </div>
            </div>
            <p className="ac-muted small" style={{ marginTop: -6 }}>A change announced in advance can be entered now with its future date — the system switches over on that day.</p>
            <div className="ac-field"><label>What changed and why</label><input value={changeNote} onChange={(e) => setChangeNote(e.target.value)} maxLength={500} placeholder="e.g. Rates changed in the Autumn Budget" /></div>
            {error && <div style={{ color: "var(--danger)", fontSize: 12.5, marginBottom: 10 }}>{error}</div>}
            <button className="ac-submit" type="submit" disabled={busy}>{busy ? "Saving…" : "Save the new value"}</button>
          </>
        )}
        <h4 style={{ fontSize: 11, textTransform: "uppercase", letterSpacing: "0.05em", color: "var(--slate)", margin: "20px 0 8px" }}><History size={11} /> History</h4>
        {figure.history.length === 0 ? <p className="ac-muted small">The built-in value ({figureSummary(figure)}) has not been changed.</p> : figure.history.map((h, i) => (
          <div key={i} className="ac-prec-version">
            <strong>From {fmtDate(h.effectiveFrom)}:</strong> {figureSummary(figure, h.value)}
            <div className="ac-muted small">{h.changeNote}{h.source ? ` · ${h.source}` : ""} · entered {fmtWhen(h.at)}{h.by ? ` by ${h.by}` : ""}</div>
          </div>
        ))}
      </form>
    </div>
  );
}

function AddFigure({ onClose, onSaved }) {
  const [f, setF] = useState({ label: "", value: "", source: "", effectiveFrom: todayIso() });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const set = (k) => (e) => setF((x) => ({ ...x, [k]: e.target.value }));
  async function submit(e) {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      await api.addFigure(f);
      notify(`${f.label} added. It will come up for review every 3 months.`, "success");
      await onSaved();
    } catch (err) {
      setError(err.message || "Couldn't add it.");
      setBusy(false);
    }
  }
  return (
    <div className="ac-overlay center" onClick={onClose}>
      <form className="ac-modal" onClick={(e) => e.stopPropagation()} onSubmit={submit}>
        <div className="ac-modal-head"><h2>Track a legal figure</h2><button type="button" className="ac-iconbtn" onClick={onClose}><X size={18} /></button></div>
        <div className="ac-field"><label>Name</label><input value={f.label} onChange={set("label")} placeholder="e.g. Land Registry fees (Scale 1)" maxLength={120} /></div>
        <div className="ac-field"><label>Figure</label><textarea rows={3} value={f.value} onChange={set("value")} placeholder="e.g. £20 to £1,105 depending on value" /></div>
        <div className="ac-field"><label>Source</label><input value={f.source} onChange={set("source")} placeholder="e.g. HM Land Registry fee order" maxLength={500} /></div>
        <div className="ac-field"><label>In force from</label><input type="date" value={f.effectiveFrom} onChange={set("effectiveFrom")} /></div>
        {error && <div style={{ color: "var(--danger)", fontSize: 12.5, marginBottom: 10 }}>{error}</div>}
        <button className="ac-submit" type="submit" disabled={busy}><Plus size={14} /> {busy ? "Adding…" : "Add figure"}</button>
      </form>
    </div>
  );
}
