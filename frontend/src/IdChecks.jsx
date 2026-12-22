import React, { useEffect, useState } from "react";
import { ShieldCheck, AlertTriangle, Clock, Send, FileCheck2, X, Plug } from "lucide-react";
import { api } from "./api";
import { notify, confirmAction } from "./notify";

/**
 * Client due diligence (ID & AML checks).
 *   Anyone on the file sends an electronic ID check or records the documents seen;
 *   the fee earner (or their supervisor) reviews it, sets the risk level and signs it off;
 *   the client is then due a re-check after the firm's period.
 */

const fmtDate = (d) => (d ? new Date(`${String(d).slice(0, 10)}T12:00:00`).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" }) : "—");
const todayISO = () => new Date().toLocaleDateString("en-CA", { timeZone: "Europe/London" });
const inAMonth = () => { const d = new Date(); d.setMonth(d.getMonth() + 1); return d.toLocaleDateString("en-CA", { timeZone: "Europe/London" }); };

export const RISK_LABELS = { low: "Low risk", medium: "Medium risk", high: "High risk" };
const SCREENING_LABELS = { not_done: "Not done yet", clear: "Clear — no matches", match_reviewed: "Possible match — reviewed" };

/** Where a client stands, from the summary on the client record (no extra request). */
export function cddState(client) {
  if (client.cddOpenStatus === "requested") return "requested";
  if (client.cddOpenStatus === "collected") return "awaiting_signoff";
  if (!client.idVerifiedOn) return "none";
  if (client.idReviewDue && client.idReviewDue < todayISO()) return "overdue";
  if (client.idReviewDue && client.idReviewDue <= inAMonth()) return "due_soon";
  return "current";
}

/** A short line for the needs-attention list, or null if nothing to do. */
export function cddAttention(client) {
  switch (cddState(client)) {
    case "none": return `${client.name}: ID not checked`;
    case "requested": return `${client.name}: waiting for the client to complete their ID check`;
    case "awaiting_signoff": return `${client.name}: ID check waiting for the fee earner's sign-off`;
    case "overdue": return `${client.name}: ID re-check overdue (was due ${fmtDate(client.idReviewDue)})`;
    case "due_soon": return `${client.name}: ID re-check due ${fmtDate(client.idReviewDue)}`;
    default: return null;
  }
}

export function CddStatus({ client }) {
  const state = cddState(client);
  const risk = client.riskLevel ? ` · ${RISK_LABELS[client.riskLevel]}` : "";
  switch (state) {
    case "requested": return <span className="ac-idstatus no"><Clock size={12} /> ID check sent — waiting for the client</span>;
    case "awaiting_signoff": return <span className="ac-idstatus no"><Clock size={12} /> ID collected — awaiting fee earner sign-off</span>;
    case "overdue": return <span className="ac-idstatus no"><AlertTriangle size={12} /> ID re-check overdue (due {fmtDate(client.idReviewDue)})</span>;
    case "due_soon": return <span className="ac-idstatus no"><Clock size={12} /> ID checked {fmtDate(client.idVerifiedOn)}{risk} · re-check due {fmtDate(client.idReviewDue)}</span>;
    case "current": return <span className="ac-idstatus ok"><ShieldCheck size={12} /> ID checked {fmtDate(client.idVerifiedOn)}{risk}{client.idReviewDue ? ` · re-check ${fmtDate(client.idReviewDue)}` : ""}</span>;
    default: return <span className="ac-idstatus no"><AlertTriangle size={12} /> ID not checked</span>;
  }
}

/* ---------------------------------------------------------------------- */

function Tick({ on, children }) {
  return <div style={{ fontSize: 12.5, margin: "2px 0" }}>{on ? "✓" : "✗"} {children}</div>;
}

function CheckSummary({ k }) {
  return (
    <div style={{ fontSize: 12.5 }}>
      <div><strong>{k.method || "—"}</strong>{k.verified_on ? ` · ${fmtDate(k.verified_on)}` : ""}{k.created_by_name ? ` · started by ${k.created_by_name}` : ""}</div>
      <Tick on={k.identity_verified}>Identity verified</Tick>
      <Tick on={k.address_verified}>Address verified</Tick>
      <div style={{ margin: "2px 0" }}>Sanctions &amp; PEP screening: {SCREENING_LABELS[k.screening] || "—"}{k.pep ? " · client is a PEP" : ""}</div>
      {k.source_of_funds && <div style={{ margin: "2px 0" }}>Source of funds: {k.source_of_funds}</div>}
      {k.source_of_wealth && <div style={{ margin: "2px 0" }}>Source of wealth: {k.source_of_wealth}</div>}
      {k.notes && <div style={{ margin: "2px 0", color: "var(--slate)" }}>{k.notes}</div>}
      {k.document_name && <div style={{ margin: "2px 0" }}><FileCheck2 size={12} style={{ verticalAlign: -2 }} /> Filed: {k.document_name}</div>}
    </div>
  );
}

function RecordForm({ client, matterId, methods, open, onDone, onCancel }) {
  const [f, setF] = useState({
    method: open?.method || methods[0], verifiedOn: open?.verified_on || todayISO(),
    identityVerified: open?.identity_verified ?? true, addressVerified: open?.address_verified ?? false,
    screening: open?.screening || "not_done", pep: open?.pep ?? false,
    sourceOfFunds: open?.source_of_funds || "", sourceOfWealth: open?.source_of_wealth || "", notes: open?.notes || "",
  });
  const [busy, setBusy] = useState(false);
  const set = (k) => (e) => setF({ ...f, [k]: e.target.type === "checkbox" ? e.target.checked : e.target.value });
  async function save(e) {
    e.preventDefault();
    setBusy(true);
    try { await api.recordIdDocs(client.id, { ...f, matterId }); notify("ID details saved — the fee earner can now sign it off.", "success"); await onDone(); }
    catch (err) { notify(err.message || "Couldn't save."); }
    finally { setBusy(false); }
  }
  return (
    <form onSubmit={save} style={{ borderTop: "1px solid var(--line, #e5e5e5)", paddingTop: 10, marginTop: 10 }}>
      <h4 style={{ margin: "0 0 8px" }}>Record the ID seen</h4>
      <div className="ac-row2">
        <div className="ac-field"><label>How was ID checked?</label>
          <select value={f.method} onChange={set("method")}>{methods.map((m) => <option key={m}>{m}</option>)}</select>
        </div>
        <div className="ac-field"><label>Date checked</label><input type="date" value={f.verifiedOn} onChange={set("verifiedOn")} /></div>
      </div>
      <label className="ac-check"><input type="checkbox" checked={f.identityVerified} onChange={set("identityVerified")} /> Identity verified (photo ID seen, matches the client)</label>
      <label className="ac-check"><input type="checkbox" checked={f.addressVerified} onChange={set("addressVerified")} /> Address verified (e.g. utility bill, bank statement)</label>
      <div className="ac-row2">
        <div className="ac-field"><label>Sanctions &amp; PEP screening</label>
          <select value={f.screening} onChange={set("screening")}>{Object.entries(SCREENING_LABELS).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>
        </div>
        <div className="ac-field" style={{ display: "flex", alignItems: "flex-end" }}>
          <label className="ac-check"><input type="checkbox" checked={f.pep} onChange={set("pep")} /> Client is a PEP</label>
        </div>
      </div>
      <div className="ac-field"><label>Source of funds (where the money for this matter comes from)</label><input value={f.sourceOfFunds} onChange={set("sourceOfFunds")} placeholder="e.g. savings, mortgage with Nationwide, sale of 4 Elm Road" /></div>
      <div className="ac-field"><label>Source of wealth (how the client built up their money) — if relevant</label><input value={f.sourceOfWealth} onChange={set("sourceOfWealth")} /></div>
      <div className="ac-field"><label>Notes</label><textarea rows={2} value={f.notes} onChange={set("notes")} /></div>
      <div style={{ display: "flex", gap: 8, justifyContent: "flex-end" }}>
        <button type="button" className="ac-tablebtn" onClick={onCancel}>Cancel</button>
        <button type="submit" className="ac-tablebtn primary" disabled={busy}>Save</button>
      </div>
    </form>
  );
}

function SignOffForm({ client, check, onDone }) {
  const [riskLevel, setRiskLevel] = useState("");
  const [riskNotes, setRiskNotes] = useState("");
  const [busy, setBusy] = useState(false);
  const needsNotes = riskLevel === "high" || check.pep || check.screening === "match_reviewed";
  async function save(e) {
    e.preventDefault();
    setBusy(true);
    try { await api.signOffIdCheck(client.id, check.id, { riskLevel, riskNotes }); notify(`ID check signed off for ${client.name}.`, "success"); await onDone(); }
    catch (err) { notify(err.message || "Couldn't sign off."); }
    finally { setBusy(false); }
  }
  return (
    <form onSubmit={save} style={{ borderTop: "1px solid var(--line, #e5e5e5)", paddingTop: 10, marginTop: 10 }}>
      <h4 style={{ margin: "0 0 8px" }}>Fee earner sign-off</h4>
      <div className="ac-field"><label>AML risk level</label>
        <select value={riskLevel} onChange={(e) => setRiskLevel(e.target.value)} required>
          <option value="">Choose…</option>
          {Object.entries(RISK_LABELS).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
        </select>
      </div>
      <div className="ac-field"><label>Risk assessment notes{needsNotes ? " (required — explain any enhanced due diligence)" : ""}</label>
        <textarea rows={2} value={riskNotes} onChange={(e) => setRiskNotes(e.target.value)} required={needsNotes} />
      </div>
      <div style={{ display: "flex", justifyContent: "flex-end" }}>
        <button type="submit" className="ac-tablebtn primary" disabled={busy || !riskLevel}><ShieldCheck size={12} /> Sign off ID check</button>
      </div>
    </form>
  );
}

/** The client's ID & AML check: send / record / sign off, and the history. */
export function IdCheckModal({ client, matterId, onClose, onChanged }) {
  const [cdd, setCdd] = useState(null);
  const [recording, setRecording] = useState(false);
  const [busy, setBusy] = useState(false);
  const load = () => api.getClientCdd(client.id).then(setCdd).catch((err) => notify(err.message));
  useEffect(() => { load(); }, [client.id]);
  async function after() { setRecording(false); await load(); await onChanged?.(); }
  async function run(fn, done) {
    setBusy(true);
    try { await fn(); if (done) notify(done, "success"); await after(); }
    catch (err) { notify(err.message || "Something went wrong."); }
    finally { setBusy(false); }
  }

  const open = cdd?.open;
  const provider = cdd?.provider;
  return (
    <div className="ac-overlay center" onClick={onClose}>
      <div className="ac-modal" onClick={(e) => e.stopPropagation()} style={{ width: 560, maxWidth: "calc(100vw - 32px)", maxHeight: "90vh", overflowY: "auto" }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: 8 }}>
          <h3 style={{ marginTop: 0 }}><ShieldCheck size={14} /> ID &amp; AML check — {client.name}</h3>
          <button type="button" className="ac-iconbtn" onClick={onClose} aria-label="Close"><X size={14} /></button>
        </div>
        {!cdd ? <p style={{ fontSize: 13 }}>Loading…</p> : (
          <>
            {cdd.current && !open && (
              <div className="ac-card" style={{ margin: "0 0 10px" }}>
                <div style={{ fontSize: 12.5, marginBottom: 6 }}>
                  <strong>Current check</strong> — signed off by {cdd.current.signed_off_by_name || "—"}{cdd.current.signed_off_at ? ` on ${fmtDate(cdd.current.signed_off_at)}` : ""}
                  {" · "}{RISK_LABELS[cdd.current.risk_level] || ""}{cdd.current.review_due ? ` · re-check due ${fmtDate(cdd.current.review_due)}` : ""}
                </div>
                <CheckSummary k={cdd.current} />
                {cdd.current.risk_notes && <div style={{ fontSize: 12.5, marginTop: 4 }}>Risk notes: {cdd.current.risk_notes}</div>}
              </div>
            )}
            {cdd.state === "overdue" && <p style={{ fontSize: 12.5, color: "var(--danger)" }}>This client's ID check is out of date — start a re-check.</p>}
            {cdd.state === "due_soon" && <p style={{ fontSize: 12.5, color: "#8a3b1f" }}>A re-check is due soon.</p>}

            {open ? (
              <div className="ac-card" style={{ margin: "0 0 10px" }}>
                <div style={{ fontSize: 12.5, marginBottom: 6 }}>
                  <strong>{open.status === "requested" ? "Check sent — waiting for the client" : "ID collected — waiting for the fee earner to sign off"}</strong>
                  {open.provider && <span style={{ color: "var(--slate)" }}> · {provider?.name || open.provider} ref {open.provider_ref}</span>}
                </div>
                {open.status === "requested" && open.provider_state?.link && (
                  <div style={{ fontSize: 12, color: "var(--slate)", marginBottom: 6 }}>The client has been sent a link to complete the check on their phone.</div>
                )}
                {open.status === "collected" && <CheckSummary k={open} />}
                <div style={{ display: "flex", gap: 6, flexWrap: "wrap", marginTop: 8 }}>
                  {open.status === "requested" && open.provider && (
                    <button type="button" className="ac-tablebtn" disabled={busy} onClick={() => run(() => api.refreshIdCheck(client.id, open.id))}>Check for result</button>
                  )}
                  {open.status === "requested" && open.provider === "demo" && (
                    <button type="button" className="ac-tablebtn" disabled={busy} onClick={() => run(() => api.simulateIdCheck(client.id, open.id), "Demo: the client has completed the check.")}>Demo: client completes check</button>
                  )}
                  {!recording && <button type="button" className="ac-tablebtn" disabled={busy} onClick={() => setRecording(true)}>{open.status === "collected" ? "Edit details" : "Record documents instead"}</button>}
                  <button type="button" className="ac-tablebtn" disabled={busy} onClick={async () => {
                    if (await confirmAction("Cancel this ID check?", { confirmLabel: "Cancel check" })) run(() => api.cancelIdCheck(client.id, open.id), "ID check cancelled.");
                  }}>Cancel check</button>
                </div>
                {open.status === "collected" && !recording && (cdd.canSignOff
                  ? <SignOffForm client={client} check={open} onDone={after} />
                  : <p style={{ fontSize: 12, color: "var(--slate)", marginBottom: 0 }}>The fee earner on the file (or their supervisor) reviews this and signs it off.</p>)}
              </div>
            ) : !recording && (
              <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginBottom: 10 }}>
                {provider && (
                  <button type="button" className="ac-tablebtn primary" disabled={busy || !provider.configured}
                    title={provider.configured ? "" : `${provider.name} isn't connected yet`}
                    onClick={() => run(() => api.requestIdCheck(client.id, { matterId }), `ID check sent to ${client.name}.`)}>
                    <Send size={12} /> Send electronic ID check ({provider.name})
                  </button>
                )}
                <button type="button" className={provider ? "ac-tablebtn" : "ac-tablebtn primary"} onClick={() => setRecording(true)}>
                  <FileCheck2 size={12} /> Record ID documents seen
                </button>
              </div>
            )}
            {!provider && !open && !recording && (
              <p style={{ fontSize: 12, color: "var(--slate)", marginTop: 0 }}>Tip: choose an electronic ID provider in Settings to send the client a link to check their ID on their phone.</p>
            )}
            {provider && !provider.configured && !open && (
              <p style={{ fontSize: 12, color: "#8a3b1f", marginTop: 0 }}>{provider.name} isn't connected yet — still needed: {provider.missing.join("; ")}</p>
            )}

            {recording && <RecordForm client={client} matterId={matterId} methods={cdd.methods} open={open?.status === "collected" ? open : null} onDone={after} onCancel={() => setRecording(false)} />}

            {cdd.history.length > (cdd.current ? 1 : 0) + (open ? 1 : 0) && (
              <details style={{ marginTop: 12 }}>
                <summary style={{ fontSize: 12.5, cursor: "pointer" }}>Earlier checks</summary>
                {cdd.history.filter((k) => k.id !== cdd.current?.id && k.id !== open?.id).map((k) => (
                  <div key={k.id} style={{ fontSize: 12, padding: "6px 0", borderBottom: "1px solid var(--line, #eee)" }}>
                    {fmtDate(k.created_at)} · {k.status === "signed_off" ? `signed off by ${k.signed_off_by_name || "—"} (${RISK_LABELS[k.risk_level] || ""})` : k.status}
                    {k.method ? ` · ${k.method}` : ""}{k.matter_reference ? ` · ${k.matter_reference}` : ""}
                  </div>
                ))}
              </details>
            )}
          </>
        )}
      </div>
    </div>
  );
}

/* ---------------------------------------------------------------------- */
/* Settings                                                                */
/* ---------------------------------------------------------------------- */

export function IdCheckSettings({ isAdmin, settings, onSaved }) {
  const [busy, setBusy] = useState(false);
  const [high, setHigh] = useState(settings.cddRecheckMonthsHigh ?? 12);
  const [standard, setStandard] = useState(settings.cddRecheckMonthsStandard ?? 36);
  useEffect(() => { setHigh(settings.cddRecheckMonthsHigh ?? 12); setStandard(settings.cddRecheckMonthsStandard ?? 36); }, [settings.cddRecheckMonthsHigh, settings.cddRecheckMonthsStandard]);
  async function save(patch, message) {
    setBusy(true);
    try {
      const s = await api.updateFirmSettings(patch);
      onSaved({
        requireCdd: s.require_cdd ?? true, cddRecheckMonthsHigh: s.cdd_recheck_months_high, cddRecheckMonthsStandard: s.cdd_recheck_months_standard,
        idProvider: s.id_provider || null,
      });
      if (message) notify(message, "success");
    } catch (err) { notify(err.message || "Couldn't save that."); }
    finally { setBusy(false); }
  }
  const options = [{ key: null, name: "None — ID documents are recorded by hand", configured: true, missing: [] }, ...(settings.idProviders || [])];
  return (
    <div className="ac-card">
      <h3><ShieldCheck size={12} /> Client ID &amp; AML checks</h3>
      <p style={{ fontSize: 12.5, color: "var(--ink-soft)", marginTop: 0 }}>
        Any member of staff can send a client an ID check or record the documents seen; the fee earner (or their supervisor) reviews it, sets the risk level and signs it off.
      </p>
      <label className="ac-check" style={{ margin: "6px 0" }}>
        <input type="checkbox" checked={settings.requireCdd !== false} disabled={!isAdmin || busy}
          onChange={(e) => save({ requireCdd: e.target.checked })} />
        <span>Hold files at “ID &amp; AML checks” until every client's ID is signed off and in date (criminal files are exempt; closing a file is never held). Bank details can't be verified for payment until then either.</span>
      </label>
      <div className="ac-row2" style={{ marginTop: 8 }}>
        <div className="ac-field"><label>Re-check high-risk clients / PEPs every (months)</label>
          <input type="number" min={1} max={60} value={high} disabled={!isAdmin || busy} onChange={(e) => setHigh(e.target.value)}
            onBlur={() => Number(high) !== settings.cddRecheckMonthsHigh && save({ cddRecheckMonthsHigh: Number(high) }, "Re-check period saved.")} />
        </div>
        <div className="ac-field"><label>Re-check other clients every (months)</label>
          <input type="number" min={1} max={60} value={standard} disabled={!isAdmin || busy} onChange={(e) => setStandard(e.target.value)}
            onBlur={() => Number(standard) !== settings.cddRecheckMonthsStandard && save({ cddRecheckMonthsStandard: Number(standard) }, "Re-check period saved.")} />
        </div>
      </div>
      <div style={{ fontSize: 12.5, fontWeight: 600, margin: "8px 0 2px" }}><Plug size={12} style={{ verticalAlign: -2 }} /> Electronic ID provider</div>
      {options.map((p) => (
        <label key={p.key || "none"} className="ac-check" style={{ alignItems: "flex-start", margin: "6px 0" }}>
          <input type="radio" name="id-provider" checked={(settings.idProvider || null) === p.key} disabled={!isAdmin || busy}
            onChange={() => save({ idProvider: p.key }, p.key ? "ID provider saved." : "Electronic ID checks switched off.")} />
          <span>
            <strong style={{ fontWeight: 600 }}>{p.name}</strong>
            {p.description && <span className="ac-muted small"> — {p.description}</span>}
            {p.key && !p.configured && <span className="ac-muted small" style={{ display: "block", color: "#8a3b1f" }}>Not connected yet — still needed: {p.missing.join("; ")}</span>}
          </span>
        </label>
      ))}
      {!isAdmin && <p style={{ fontSize: 11.5, color: "var(--slate)", marginBottom: 0 }}>Only an admin can change these.</p>}
    </div>
  );
}
