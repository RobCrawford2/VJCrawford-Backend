/**
 * Admin screens, loaded only when opened: firm settings, departments, the mailbox, staff and importing matters.
 */
import React from "react";
import { useCallback, useEffect, useState } from "react";
import { Bell, BookOpen, Building2, Check, CheckCircle2, Download, Folder, Gavel, Mic, Plug, Plus, ShieldCheck, Upload, Users, X } from "lucide-react";
import { APP_NAME } from "./brand";
import { dictationSupported } from "./Dictation";
import { confirmAction, notify } from "./notify";
import { allAreas, areaName } from "./areas";
import { FolderTemplatesCard } from "./Documents";
import { SearchProviderSetting } from "./SearchOrders";
import { IdCheckSettings } from "./IdChecks";
import { api } from "./api";
import { ROLE_LABELS, isFeeEarnerRole, isSupportRole } from "./matterHelpers";

export const loadCsv = () => import("papaparse").then((m) => m.default);

/* ---------------------------------------------------------------------- */
/* Settings & Outlook integration                                         */
/* ---------------------------------------------------------------------- */

/** Admin: which departments the firm runs. Switching one off is refused while it has matters. */
export function DepartmentsSetting({ isAdmin, departments, onSave }) {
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

export function SettingsPanel({ isAdmin, settings, matters, onClose, onSave, onSaveDepartments, onConnectOutlook, onDisconnectOutlook, onOpenPrecedents }) {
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

        <div className="ac-card">
          <h3><BookOpen size={12} /> Precedents &amp; legal figures</h3>
          <p style={{ fontSize: 12.5, color: "var(--ink-soft)", marginTop: 0 }}>
            Keep the standard letters and the figures the system calculates with (VAT, stamp duty) in line with current law: edit the wording, enter new rates, and see who reviews what and when.
          </p>
          <button className="ac-addbtn" onClick={onOpenPrecedents}><BookOpen size={13} /> Open precedents &amp; legal figures</button>
        </div>

        <IdCheckSettings isAdmin={isAdmin} settings={settings} onSaved={(patch) => onSave(patch)} />

        <DepartmentsSetting isAdmin={isAdmin} departments={settings.departments || ["conveyancing"]} onSave={onSaveDepartments} />

        {(settings.departments || ["conveyancing"]).includes("conveyancing") && (
          <SearchProviderSetting isAdmin={isAdmin} current={settings.searchProvider} providers={settings.searchProviders}
            onSaved={(key) => onSave({ searchProvider: key })} />
        )}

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

export function OutlookConsentModal({ onCancel, onApprove }) {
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

export const IMPORT_TEMPLATE_HEADERS = [
  "Reference", "Address", "Client", "Type", "Price", "Stage", "Fee Earner", "Supervisor",
  "Other Side Solicitor", "Other Side Solicitor Email", "Estate Agent", "Lender",
  "Date Instructed", "Target Exchange", "Target Completion", "Actual Exchange", "Actual Completion",
  "Mortgage Offer Expiry", "Notes",
  "Client Address", "Client Email", "Client Phone", "Salutation", "Tenure", "Title Number",
  "Registered Proprietor", "Lease Term", "Ground Rent", "Service Charge", "Deposit", "SDLT", "Mortgage Conditions",
];

export const IMPORT_TEMPLATE_EXAMPLE = [
  "", "14 Example Road, Bath, BA1 1AA", "J & K Example", "Purchase", "£350,000", "Searches", "", "",
  "Smith & Co LLP", "conveyancing@smithco.example", "Example Estates", "Nationwide",
  "01/09/2026", "20/11/2026", "04/12/2026", "", "", "31/01/2027", "Imported from the old system",
  "22 Current Street, Bath, BA2 2BB", "j.example@example.com", "07700 900123", "Mr and Mrs Example", "Freehold", "AV123456",
  "Alan Seller", "", "", "", "£35,000", "£7,500", "",
];

export const MAX_IMPORT_ROWS = 1000;

export async function downloadImportTemplate() {
  const Papa = await loadCsv();
  const csv = Papa.unparse([IMPORT_TEMPLATE_HEADERS, IMPORT_TEMPLATE_EXAMPLE]);
  const url = URL.createObjectURL(new Blob(["\ufeff" + csv], { type: "text/csv;charset=utf-8" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = "matters-import-template.csv";
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

export function ImportMattersForm({ onClose, onImported }) {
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
    loadCsv().then((Papa) => Papa.parse(file, {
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
    })).catch(() => setError("Couldn't open the CSV reader — check your connection and try again."));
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

export const AUDIT_VERBS = { "password reset": "reset the password for" };

/** Readable temporary password (no 0/O/1/l look-alikes), 12 characters. */
export function makeTempPassword() {
  const chars = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789";
  const bytes = new Uint32Array(12);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => chars[b % chars.length]).join("");
}

export function StaffForm({ initial, users, selfId, onCancel, onSave, isNew, firmDepartments }) {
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

export function StaffPanel({ users, currentUserId, onClose, onChanged, firmDepartments }) {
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
