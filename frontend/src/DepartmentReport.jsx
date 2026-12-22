import React, { useEffect, useState } from "react";
import { X, Download, AlertTriangle } from "lucide-react";
import { api } from "./api";
import { notify } from "./notify";

/**
 * The department head's summary: caseload and fees per fee earner, the
 * pipeline, what came in and went out, and files needing attention.
 * Admins see the whole firm; supervisors their team's files.
 */

const money = (n) => `£${Math.round(Number(n) || 0).toLocaleString("en-GB")}`;
const monthLabel = (ym) => new Date(`${ym}-15T12:00:00Z`).toLocaleDateString("en-GB", { month: "short" });
const monthLong = (ym) => new Date(`${ym}-15T12:00:00Z`).toLocaleDateString("en-GB", { month: "long", year: "numeric" });
const fmtDate = (d) => new Date(`${d}T12:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });
const BAR = "var(--brass, #8a6d2b)";

function Tile({ label, value, note, tone }) {
  return (
    <div className="ac-card" style={{ margin: 0, padding: "12px 14px" }}>
      <div style={{ fontSize: 11, textTransform: "uppercase", letterSpacing: ".04em", color: "var(--slate)" }}>{label}</div>
      <div style={{ fontSize: 22, fontWeight: 600, margin: "2px 0", color: tone === "warn" ? "#8a3b1f" : "var(--ink)", fontVariantNumeric: "tabular-nums" }}>{value}</div>
      {note && <div style={{ fontSize: 11.5, color: "var(--slate)" }}>{note}</div>}
    </div>
  );
}

const tiles = { display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(150px, 1fr))", gap: 10, marginBottom: 16 };
const h = { fontSize: 13, margin: "18px 0 8px" };

/** Horizontal bars, one measure, labelled with names and values (no legend needed). */
function HBars({ rows, format = String }) {
  const max = Math.max(1, ...rows.map((r) => r.value));
  return rows.map((r) => (
    <div key={r.label} title={`${r.label}: ${format(r.value)}`} style={{ display: "grid", gridTemplateColumns: "minmax(110px, 180px) 1fr 70px", alignItems: "center", gap: 8, fontSize: 12.5, padding: "3px 0" }}>
      <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{r.label}</span>
      <span style={{ background: "var(--line, #e6e2d8)", borderRadius: 4, height: 10 }}>
        <span style={{ display: "block", width: `${(r.value / max) * 100}%`, minWidth: r.value ? 4 : 0, height: 10, background: BAR, borderRadius: 4 }} />
      </span>
      <span style={{ textAlign: "right", fontVariantNumeric: "tabular-nums" }}>{format(r.value)}</span>
    </div>
  ));
}

/** Twelve monthly columns for one measure, with a hover readout. */
function MonthColumns({ title, trend, field, format = String }) {
  const [hover, setHover] = useState(null);
  const max = Math.max(1, ...trend.map((t) => t[field]));
  const total = trend.reduce((s, t) => s + t[field], 0);
  const shown = hover !== null ? trend[hover] : null;
  return (
    <div className="ac-card" style={{ margin: 0 }}>
      <div style={{ display: "flex", justifyContent: "space-between", fontSize: 12.5, marginBottom: 6 }}>
        <strong style={{ fontWeight: 600 }}>{title}</strong>
        <span style={{ color: "var(--slate)", fontVariantNumeric: "tabular-nums" }}>{shown ? `${monthLong(shown.month)}: ${format(shown[field])}` : `12 months: ${format(total)}`}</span>
      </div>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(12, 1fr)", gap: 2, alignItems: "end", height: 90, borderBottom: "1px solid var(--line, #ddd)" }} onMouseLeave={() => setHover(null)}>
        {trend.map((t, i) => (
          <div key={t.month} onMouseEnter={() => setHover(i)} style={{ height: "100%", display: "flex", alignItems: "flex-end", cursor: "default" }} aria-label={`${monthLong(t.month)}: ${format(t[field])}`}>
            <div style={{ width: "100%", height: `${(t[field] / max) * 100}%`, minHeight: t[field] ? 3 : 0, background: BAR, opacity: hover === null || hover === i ? 1 : 0.45, borderRadius: "4px 4px 0 0" }} />
          </div>
        ))}
      </div>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(12, 1fr)", gap: 2, fontSize: 10, color: "var(--slate)", textAlign: "center", marginTop: 3 }}>
        {trend.map((t) => <span key={t.month}>{monthLabel(t.month).slice(0, 1)}</span>)}
      </div>
    </div>
  );
}

function csvFor(report) {
  const head = ["Fee earner", "Open files", "New", "Closed", "Expected fees", "Still to bill", "Unbilled time (WIP)", "Billed", "Hours", "Chargeable hours", "Avg age (days)", "No fee recorded", "Needing attention"];
  const rows = report.feeEarners.map((e) => [e.name, e.open, e.newInPeriod, e.closedInPeriod, e.expectedFees, e.stillToBill, e.wip, e.billedInPeriod, e.hours, e.chargeableHours, e.averageAgeDays ?? "", e.noFee, e.attention]);
  return [head, ...rows].map((r) => r.map((v) => (/[",\n]/.test(String(v)) ? `"${String(v).replace(/"/g, '""')}"` : v)).join(",")).join("\n");
}

export function DepartmentReportPanel({ onClose, onOpenMatter, defaultDepartment }) {
  const [department, setDepartment] = useState(defaultDepartment || "");
  const [period, setPeriod] = useState("month");
  const [report, setReport] = useState(null);
  useEffect(() => {
    setReport(null);
    api.getDepartmentReport({ department, period }).then(setReport).catch((err) => { notify(err.message || "Couldn't load the report."); setReport(false); });
  }, [department, period]);

  function download() {
    const blob = new Blob([csvFor(report)], { type: "text/csv" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `Department summary - ${report.departments.find((d) => d.key === department)?.name || "All departments"} - ${report.periodLabel}.csv`;
    a.click();
    URL.revokeObjectURL(a.href);
  }

  const t = report?.totals;
  const p = report ? report.periodLabel.toLowerCase() : "";
  return (
    <div className="ac-overlay" onClick={onClose}>
      <div className="ac-panel wide" onClick={(e) => e.stopPropagation()} style={{ width: "min(1100px, 100vw)" }}>
        <div className="ac-panel-head">
          <h2>Department summary</h2>
          <button type="button" className="ac-iconbtn" onClick={onClose}><X size={18} /></button>
        </div>
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center", marginBottom: 12 }}>
          <select value={department} onChange={(e) => setDepartment(e.target.value)} style={{ width: "auto" }}>
            <option value="">All departments</option>
            {(report?.departments || []).map((d) => <option key={d.key} value={d.key}>{d.name}</option>)}
          </select>
          <div className="ac-filters">
            {(report?.periods || [{ key: "month", label: "This month" }, { key: "quarter", label: "Last 3 months" }, { key: "year", label: "Last 12 months" }]).map((x) => (
              <button key={x.key} className={`ac-chip ${period === x.key ? "active" : ""}`} onClick={() => setPeriod(x.key)}>{x.label}</button>
            ))}
          </div>
          {report && <button className="ac-tablebtn" style={{ marginLeft: "auto" }} onClick={download}><Download size={12} /> Download (CSV)</button>}
        </div>
        {report === null && <p style={{ fontSize: 13, color: "var(--slate)" }}>Loading…</p>}
        {report && (
          <>
            <p style={{ fontSize: 12, color: "var(--slate)", marginTop: -4 }}>
              {report.scope === "firm" ? "All files" : "Files for you and the people you supervise"} · {report.periodLabel.toLowerCase()} ({fmtDate(report.from)} to {fmtDate(report.today)}). Fees are ex VAT.
            </p>

            <div style={tiles}>
              <Tile label="Open files" value={t.openFiles} note={t.averageAgeDays !== null ? `average ${t.averageAgeDays} days old` : null} />
              <Tile label="New instructions" value={t.newInPeriod} note={p} />
              <Tile label="Files closed" value={t.closedInPeriod} note={p} />
              <Tile label="Expected fees" value={money(t.expectedFees)} note="on open files" />
              <Tile label="Still to bill" value={money(t.stillToBill)} note="expected fees not yet billed" />
              <Tile label="Unbilled time (WIP)" value={money(t.wip)} note="chargeable time not billed" />
              <Tile label="Billed" value={money(t.billedInPeriod)} note={p} />
              <Tile label="Hours recorded" value={t.hoursInPeriod.toLocaleString("en-GB")} note={p} />
              <Tile label="Need attention" value={t.needingAttention} tone={t.needingAttention ? "warn" : null} note="see the list below" />
              <Tile label="File reviews overdue" value={t.fileReviewsOverdue} tone={t.fileReviewsOverdue ? "warn" : null} />
              <Tile label="No fee recorded" value={t.noFeeRecorded} tone={t.noFeeRecorded ? "warn" : null} note="open files without an estimate or fixed fee" />
            </div>

            {report.conveyancing && (
              <>
                <h3 style={h}>Conveyancing</h3>
                <div style={tiles}>
                  <Tile label="Exchanges" value={report.conveyancing.exchangesInPeriod} note={p} />
                  <Tile label="Completions" value={report.conveyancing.completionsInPeriod} note={p} />
                  <Tile label="Completing in next 30 days" value={report.conveyancing.completingNext30} note={`${money(report.conveyancing.feesCompletingNext30)} to bill`} />
                  <Tile label="Instruction to completion" value={report.conveyancing.averageWeeksToComplete !== null ? `${report.conveyancing.averageWeeksToComplete} wks` : "—"} note="average, last 12 months" />
                </div>
              </>
            )}

            <h3 style={h}>By fee earner</h3>
            <div style={{ overflowX: "auto" }}>
              <table className="ac-table" style={{ width: "100%", fontSize: 12.5, borderCollapse: "collapse" }}>
                <thead>
                  <tr style={{ textAlign: "right", color: "var(--slate)" }}>
                    <th style={{ textAlign: "left", padding: "6px 4px" }}>Fee earner</th>
                    <th>Open</th><th>New</th><th>Closed</th><th>Expected fees</th><th>Still to bill</th><th>WIP</th><th>Billed</th><th>Hours</th><th>Avg age</th><th>No fee</th><th>Attention</th>
                  </tr>
                </thead>
                <tbody>
                  {report.feeEarners.map((e) => (
                    <tr key={e.id || "none"} style={{ textAlign: "right", borderTop: "1px solid var(--line, #eee)", fontVariantNumeric: "tabular-nums" }}>
                      <td style={{ textAlign: "left", padding: "6px 4px" }}>{e.name}</td>
                      <td>{e.open}</td><td>{e.newInPeriod}</td><td>{e.closedInPeriod}</td>
                      <td>{money(e.expectedFees)}</td><td>{money(e.stillToBill)}</td><td>{money(e.wip)}</td><td>{money(e.billedInPeriod)}</td>
                      <td title={`${e.chargeableHours} chargeable`}>{e.hours}</td>
                      <td>{e.averageAgeDays !== null ? `${e.averageAgeDays}d` : "—"}</td>
                      <td style={e.noFee ? { color: "#8a3b1f" } : {}}>{e.noFee}</td>
                      <td style={e.attention ? { color: "#8a3b1f" } : {}}>{e.attention}</td>
                    </tr>
                  ))}
                  {!report.feeEarners.length && <tr><td colSpan={12} style={{ padding: 8, color: "var(--slate)" }}>No files.</td></tr>}
                </tbody>
              </table>
            </div>

            <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(320px, 1fr))", gap: 16 }}>
              <div>
                <h3 style={h}>Open files {report.department ? "by stage" : "by department"}</h3>
                {report.stages.length ? <HBars rows={report.stages.map((s) => ({ label: s.name, value: s.count }))} /> : <p style={{ fontSize: 12.5, color: "var(--slate)" }}>No open files.</p>}
                <h3 style={h}>Open files by fee earner</h3>
                <HBars rows={report.feeEarners.filter((e) => e.open).map((e) => ({ label: e.name, value: e.open }))} />
              </div>
              <div>
                <h3 style={h}>Last 12 months</h3>
                <div style={{ display: "grid", gap: 10 }}>
                  <MonthColumns title="New instructions" trend={report.trend} field="opened" />
                  <MonthColumns title="Files closed" trend={report.trend} field="closed" />
                  <MonthColumns title="Billed (profit costs)" trend={report.trend} field="billed" format={money} />
                </div>
              </div>
            </div>

            {report.largestUnbilled.length > 0 && (
              <>
                <h3 style={h}>Largest amounts still to bill</h3>
                {report.largestUnbilled.map((m) => (
                  <div key={m.id} className="ac-doc-row" style={{ marginBottom: 6 }}>
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <div className="ac-doc-name">{m.reference} — {m.address || m.client}</div>
                      <div className="ac-doc-meta">{m.feeEarnerName} · {m.stage}{m.wip ? ` · ${money(m.wip)} unbilled time` : ""}</div>
                    </div>
                    <strong style={{ fontVariantNumeric: "tabular-nums", fontSize: 13 }}>{money(m.stillToBill)}</strong>
                    <button className="ac-tablebtn" onClick={() => onOpenMatter(m.id)}>Open</button>
                  </div>
                ))}
              </>
            )}

            <h3 style={h}>Files needing attention</h3>
            {report.attention.length === 0 && <p style={{ fontSize: 12.5, color: "var(--slate)" }}>Nothing flagged.</p>}
            {report.attention.map((m) => (
              <div key={m.id} className="ac-doc-row" style={{ marginBottom: 6, background: "#fdf1ea" }}>
                <div className="ac-doc-icon" style={{ background: "#f6ddd0", color: "#8a3b1f" }}><AlertTriangle size={15} /></div>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div className="ac-doc-name">{m.reference} — {m.address || m.client}</div>
                  <div className="ac-doc-meta">{m.feeEarnerName} · {m.stage} · {m.reasons.join(", ")}</div>
                </div>
                <button className="ac-tablebtn" onClick={() => onOpenMatter(m.id)}>Open</button>
              </div>
            ))}
            <p style={{ fontSize: 11.5, color: "var(--slate)", marginTop: 16 }}>
              Expected fees come from each file's fixed fee or costs estimate (for conveyancing, the "legal fee" lines on the completion statement if no estimate is set).
              Billed is profit costs on issued bills. Payments received aren't recorded in the system yet, so this doesn't show money collected or debtors.
            </p>
          </>
        )}
      </div>
    </div>
  );
}
