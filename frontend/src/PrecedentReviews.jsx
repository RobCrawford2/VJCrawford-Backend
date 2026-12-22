import React from "react";
import { FileText, Percent } from "lucide-react";

const fmtDate = (d) => (d ? new Date(`${String(d).slice(0, 10)}T12:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" }) : "—");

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

