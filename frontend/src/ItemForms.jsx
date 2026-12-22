/**
 * Forms for adding and changing things on a file: documents, emails, notes, enquiries, searches, undertakings, tasks and the standard lists.
 */
import React from "react";
import { useState } from "react";
import { Check, FileSearch, Gavel, ListChecks, Paperclip, Pencil, Send, ShieldCheck, StickyNote, Trash2, X } from "lucide-react";
import { DictTextarea } from "./Dictation";
import { stagesOf } from "./areas";
import { todayISO } from "./format";
import { AssigneeSelect, DOC_CATEGORIES, DOC_FILE_EXTENSIONS, DOC_MAX_FILE_MB, SEARCH_TYPES, STANDARD_ENQUIRIES, STANDARD_SEARCHES, checkDocFile, eligibleAssignees, preExchangeChecklist, suggestAssignee } from "./matterHelpers";

/* ---------------------------------------------------------------------- */
/* Add document form                                                      */
/* ---------------------------------------------------------------------- */

export function AddDocForm({ folders = [], folderId = null, onClose, onAdd }) {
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

export function AddEmailForm({ onClose, onAdd }) {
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
/* Log update / case note                                                 */
/* ---------------------------------------------------------------------- */

export function AddNoteForm({ onClose, onAdd }) {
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

export function AddEnquiryForm({ onClose, onAdd }) {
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

export function StandardEnquiriesModal({ onClose, onAdd }) {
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

export function StandardTasksForm({ matter, users, onClose, onAdd }) {
  const groups = Object.entries(matter.standardTasks || {})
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
      await onAdd(groups.flatMap((g) => g.items.map((i) => ({ ...i, stageIndex: g.idx }))).filter((i) => selected.has(i.text))
        .map((i) => ({ description: i.text, assignedTo: assignees[i.text] || null, stageIndex: i.stageIndex })));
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

export function StandardSearchesModal({ onClose, onAdd }) {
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

export function EmailEnquiriesModal({ matter, onClose, onSend }) {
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

export function AddSearchForm({ onClose, onAdd }) {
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

export function UpdateSearchForm({ search, onClose, onSave }) {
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

export function AddUndertakingForm({ onClose, onAdd }) {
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

export function DischargeUndertakingForm({ undertaking, onClose, onSave }) {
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

export function ConfirmReviewForm({ matter, name, onClose, onConfirm }) {
  function submit(e) {
    e.preventDefault();
    onConfirm();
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
        <p style={{ fontSize: 12.5, marginTop: 0 }}>It will be recorded as confirmed by <strong>{name}</strong> today.</p>
        <button className="ac-submit" type="submit" onClick={submit}><Check size={14} /> Confirm review</button>
      </form>
    </div>
  );
}

export function AddTaskForm({ matter, users, currentUserId, onClose, onAdd }) {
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
export const EDIT_FIELDS = {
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

export function EditItemForm({ kind, item, onClose, onSave }) {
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
export function RowActions({ onEdit, onDelete }) {
  return (
    <span className="ac-rowactions">
      {onEdit && <button type="button" onClick={onEdit} title="Edit" aria-label="Edit"><Pencil size={13} /></button>}
      {onDelete && <button type="button" onClick={onDelete} title="Delete" aria-label="Delete"><Trash2 size={13} /></button>}
    </span>
  );
}
