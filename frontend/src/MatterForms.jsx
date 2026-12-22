/**
 * Opening and editing a file: the new matter form, the edit form and their sections (client, property, completion figures, chain, SDLT).
 */
import React from "react";
import { useEffect, useState } from "react";
import { Check, FileSignature, Plus, Search, Trash2, X } from "lucide-react";
import { DictTextarea } from "./Dictation";
import { BUYER_TYPES, calculateSdlt, ratesAsOf } from "./sdlt";
import { vatRate } from "./figures";
import { areaName, areaOf, describeLabel, isConveyancing, partyRoles } from "./areas";
import { ClientSearch, ConflictCheckStep, conflictStepProblem } from "./Clients";
import { FUNDING_LABELS } from "./Billing";
import { todayISO } from "./format";
import { api } from "./api";
import { TENURES, formatMoney, isFeeEarnerRole, isLeasehold, worksIn } from "./matterHelpers";

/* ---------------------------------------------------------------------- */
/* New matter form                                                        */
/* ---------------------------------------------------------------------- */

export function NewMatterForm({ onClose, onCreate, users, departments }) {
  const [f, setF] = useState({
    department: departments[0] || "conveyancing",
    address: "", client: "", type: areaOf(departments[0]).types[0], price: "",
    otherSideSolicitor: "", otherSideSolicitorEmail: "", estateAgent: "", lender: "",
    targetExchange: "", targetCompletion: "", feeEarnerId: "", supervisorId: "", mortgageOfferExpiry: "",
    clientDetails: { address: "", email: "", phone: "", salutation: "" },
    property: { tenure: "", titleNumber: "", registeredProprietor: "", leaseTerm: "", groundRent: "", serviceCharge: "" },
  });
  const [error, setError] = useState("");
  const [chosenClient, setChosenClient] = useState(null); // an existing client record, or null for a new client
  const [otherParties, setOtherParties] = useState([]);
  const [conflict, setConflict] = useState(null);
  const checkNames = [f.client.trim(), ...otherParties.map((p) => p.name.trim()).filter(Boolean)];
  const excludeIds = chosenClient ? [chosenClient.id] : [];

  function pickClient(c) {
    setChosenClient(c);
    setF((prev) => ({ ...prev, client: c.name, clientDetails: { address: c.address, email: c.email, phone: c.phone, salutation: c.salutation } }));
  }
  const setParty = (i, patch) => setOtherParties((prev) => prev.map((p, j) => (j === i ? { ...p, ...patch } : p)));
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });
  const setIn = (group, k) => (e) => setF((prev) => ({ ...prev, [group]: { ...prev[group], [k]: e.target.value } }));
  const conv = f.department === "conveyancing";
  const staff = users.filter((u) => worksIn(u, f.department));
  const [busy, setBusy] = useState(false);
  // Switching department clears what doesn't apply there (conveyancing fields, the other parties' roles).
  const chooseDepartment = (e) => {
    const department = e.target.value;
    setF({
      ...f, department, type: areaOf(department).types[0], feeEarnerId: "", supervisorId: "",
      ...(department !== "conveyancing" && {
        price: "", estateAgent: "", lender: "", targetExchange: "", targetCompletion: "", mortgageOfferExpiry: "",
        property: { tenure: "", titleNumber: "", registeredProprietor: "", leaseTerm: "", groundRent: "", serviceCharge: "" },
      }),
    });
    setOtherParties((prev) => prev.map((p) => ({ ...p, role: partyRoles(department)[0] })));
  };

  async function submit(e) {
    e.preventDefault();
    if (busy) return; // a double-click mustn't open the matter twice
    if (!f.address.trim() || !f.client.trim()) {
      setError(`${describeLabel(f.department)} and client name are both required.`);
      return;
    }
    const conflictProblem = conflictStepProblem(conflict, checkNames, excludeIds);
    if (conflictProblem) return setError(conflictProblem);
    setError("");
    setBusy(true);
    await onCreate({
      department: f.department,
      clientIds: chosenClient ? [chosenClient.id] : [],
      newClients: chosenClient ? [] : [{ name: f.client.trim(), ...f.clientDetails }],
      otherParties: otherParties.filter((p) => p.name.trim()),
      conflictReview: { note: conflict.note || "" },
      address: f.address.trim(),
      client: f.client.trim(),
      type: f.type,
      price: f.price ? Number(f.price) : "",
      feeEarnerId: f.feeEarnerId,
      supervisorId: f.supervisorId,
      parties: {
        otherSideSolicitor: f.otherSideSolicitor,
        otherSideSolicitorEmail: f.otherSideSolicitorEmail,
        estateAgent: f.estateAgent,
        lender: f.lender,
      },
      keyDates: {
        instructed: todayISO(),
        targetExchange: f.targetExchange,
        targetCompletion: f.targetCompletion,
        actualExchange: "",
        actualCompletion: "",
        mortgageOfferExpiry: f.mortgageOfferExpiry,
      },
      clientDetails: f.clientDetails,
      property: f.property,
    });
    setBusy(false);
  }

  return (
    <div className="ac-overlay" onClick={onClose}>
      <form className="ac-panel" onClick={(e) => e.stopPropagation()} onSubmit={submit}>
        <div className="ac-panel-head">
          <h2>Open new matter</h2>
          <button type="button" className="ac-iconbtn" onClick={onClose}><X size={18} /></button>
        </div>

        {departments.length > 1 && (
          <div className="ac-field">
            <label>Department</label>
            <select value={f.department} onChange={chooseDepartment}>
              {departments.map((d) => <option key={d} value={d}>{areaName(d)}</option>)}
            </select>
          </div>
        )}
        <div className="ac-field">
          <label>{describeLabel(f.department)}</label>
          <input value={f.address} onChange={set("address")} placeholder={conv ? "14 Mill Race Lane, Winchcombe, GL54 5LX" : "e.g. Divorce and financial settlement / Estate of John Smith"} />
        </div>
        <div className="ac-row2">
          <div className="ac-field">
            <label>Client name</label>
            <input value={f.client} onChange={set("client")} placeholder="R & J Faulkner" />
          </div>
          <div className="ac-field">
            <label>Matter type</label>
            <select value={f.type} onChange={set("type")}>
              {areaOf(f.department).types.map((t) => <option key={t} value={t}>{t}</option>)}
            </select>
          </div>
        </div>
        {conv && <div className="ac-field">
          <label>Price</label>
          <input type="number" value={f.price} onChange={set("price")} placeholder="465000" />
        </div>}

        <div className="ac-fieldset-title">Client</div>
        {chosenClient ? (
          <div className="ac-chosen-client">
            Existing client: <strong>{chosenClient.name}</strong>
            <button type="button" className="ac-linkbtn small" onClick={() => setChosenClient(null)}>Use a new client instead</button>
          </div>
        ) : (
          <div className="ac-field"><ClientSearch onPick={pickClient} /></div>
        )}
        <div className="ac-fieldset-title">Client contact</div>
        <ClientDetailsFields value={f.clientDetails} onChange={setIn} />

        {conv && <>
          <div className="ac-fieldset-title">Property &amp; title</div>
          <PropertyFields value={f.property} onChange={setIn} />
        </>}

        <div className="ac-fieldset-title">Our team</div>
        <div className="ac-row2">
          <div className="ac-field">
            <label>Fee earner</label>
            <select value={f.feeEarnerId} onChange={set("feeEarnerId")}>
              <option value="">— Select —</option>
              {staff.filter((u) => (u.active !== false && isFeeEarnerRole(u.role)) || u.id === f.feeEarnerId).map((u) => <option key={u.id} value={u.id}>{u.name}{u.active === false ? " (deactivated)" : ""}</option>)}
            </select>
          </div>
          <div className="ac-field">
            <label>Supervisor</label>
            <select value={f.supervisorId} onChange={set("supervisorId")}>
              <option value="">— Select —</option>
              {staff.filter((u) => (u.active !== false && isFeeEarnerRole(u.role)) || u.id === f.supervisorId).map((u) => <option key={u.id} value={u.id}>{u.name}{u.active === false ? " (deactivated)" : ""}</option>)}
            </select>
          </div>
        </div>

        <div className="ac-fieldset-title">Other side</div>
        <div className="ac-row2">
          <div className="ac-field">
            <label>Their solicitor</label>
            <input value={f.otherSideSolicitor} onChange={set("otherSideSolicitor")} placeholder="Hedley & Bourne LLP" />
          </div>
          <div className="ac-field">
            <label>Their email</label>
            <input value={f.otherSideSolicitorEmail} onChange={set("otherSideSolicitorEmail")} placeholder="conveyancing@…" />
          </div>
        </div>
        {conv && <>
        <div className="ac-row2">
          <div className="ac-field">
            <label>Estate agent</label>
            <input value={f.estateAgent} onChange={set("estateAgent")} />
          </div>
          <div className="ac-field">
            <label>Lender</label>
            <input value={f.lender} onChange={set("lender")} />
          </div>
        </div>

        </>}

        <div className="ac-fieldset-title">Other parties</div>
        <p style={{ fontSize: 12, color: "var(--slate)", margin: "0 0 8px" }}>Everyone else involved (the other side, opponents, the deceased…) — they're included in the conflict check.</p>
        {otherParties.map((p, i) => (
          <div key={i} className="ac-cost-row" style={{ gridTemplateColumns: "1fr 190px auto" }}>
            <input value={p.name} onChange={(e) => setParty(i, { name: e.target.value })} placeholder="Name" aria-label="Party name" />
            <select value={p.role} onChange={(e) => setParty(i, { role: e.target.value })} aria-label="Party role">
              {partyRoles(f.department).map((r) => <option key={r}>{r}</option>)}
            </select>
            <button type="button" className="ac-iconbtn" onClick={() => setOtherParties((prev) => prev.filter((_, j) => j !== i))} aria-label="Remove party"><Trash2 size={14} /></button>
          </div>
        ))}
        <button type="button" className="ac-tablebtn" onClick={() => setOtherParties((prev) => [...prev, { name: "", role: partyRoles(f.department)[0] }])}><Plus size={12} /> Add a party</button>

        {conv && <>
        <div className="ac-fieldset-title">Target dates (optional)</div>
        <div className="ac-row2">
          <div className="ac-field">
            <label>Target exchange</label>
            <input type="date" value={f.targetExchange} onChange={set("targetExchange")} />
          </div>
          <div className="ac-field">
            <label>Target completion</label>
            <input type="date" value={f.targetCompletion} onChange={set("targetCompletion")} />
          </div>
        </div>
        <div className="ac-field">
          <label>Mortgage offer expiry (if known)</label>
          <input type="date" value={f.mortgageOfferExpiry} onChange={set("mortgageOfferExpiry")} />
        </div>
        </>}

        <div className="ac-fieldset-title">Conflict check</div>
        <ConflictCheckStep names={checkNames} excludeClientIds={excludeIds} value={conflict} onChange={setConflict} />

        {error && <div style={{ color: "var(--danger)", fontSize: 12.5, margin: "10px 0" }}>{error}</div>}
        <button className="ac-submit" type="submit" onClick={submit} disabled={busy}><FileSignature size={14} /> {busy ? "Opening…" : "Open matter"}</button>
      </form>
    </div>
  );
}

/* ---------------------------------------------------------------------- */
/* Edit matter details                                                    */
/* ---------------------------------------------------------------------- */

export function SdltCalculator({ price, buyerType, nonResident, sdlt, onChange }) {
  const result = calculateSdlt(price, { buyerType: buyerType || "standard", nonResident });
  const fmt = (n) => `£${Math.round(n).toLocaleString("en-GB")}`;
  return (
    <div className="ac-sdlt">
      <div className="ac-row2">
        <div className="ac-field">
          <label>SDLT — buyer type</label>
          <select value={buyerType || ""} onChange={(e) => onChange({ sdltBuyerType: e.target.value })}>
            <option value="">— Select —</option>
            {BUYER_TYPES.map((b) => <option key={b.value} value={b.value}>{b.label}</option>)}
          </select>
        </div>
        <div className="ac-field">
          <label>SDLT payable (£)</label>
          <input type="number" min="0" step="0.01" value={sdlt} onChange={(e) => onChange({ sdlt: e.target.value })} placeholder="0 if none due" />
        </div>
      </div>
      <label style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 12.5, textTransform: "none", fontWeight: 500, color: "var(--ink)", marginBottom: 8 }}>
        <input type="checkbox" checked={!!nonResident} onChange={(e) => onChange({ sdltNonResident: e.target.checked })} style={{ width: "auto" }} />
        A buyer is not UK resident (2% surcharge)
      </label>
      {Number(price) > 0 && buyerType && (
        <div className="ac-sdlt-result">
          <div className="ac-sdlt-total">
            <span>Calculated SDLT: <strong>{fmt(result.total)}</strong></span>
            {String(Math.round(Number(sdlt))) !== String(result.total) && (
              <button type="button" className="ac-tablebtn primary" onClick={() => onChange({ sdlt: String(result.total) })}>Use {fmt(result.total)}</button>
            )}
          </div>
          {result.bands.filter((b) => b.taxable > 0).map((b) => (
            <div key={b.from} className="ac-sdlt-band">
              {fmt(b.from)}–{fmt(b.to)} at {b.rate}% <span>{fmt(b.tax)}</span>
            </div>
          ))}
          {result.notes.map((n) => <div key={n} className="ac-sdlt-note">{n}</div>)}
          <div className="ac-sdlt-note">England &amp; Northern Ireland rates from {ratesAsOf()}. Check the HMRC calculator for unusual cases (mixed use, linked or multiple dwellings, companies). Not for Scotland or Wales.</div>
        </div>
      )}
    </div>
  );
}

export function ClientDetailsFields({ value, onChange }) {
  return (
    <>
      <div className="ac-field">
        <label>Correspondence address</label>
        <textarea value={value.address} onChange={onChange("clientDetails", "address")} placeholder="If different from the property" style={{ minHeight: 60 }} />
      </div>
      <div className="ac-row2">
        <div className="ac-field">
          <label>Email</label>
          <input type="email" value={value.email} onChange={onChange("clientDetails", "email")} />
        </div>
        <div className="ac-field">
          <label>Phone</label>
          <input value={value.phone} onChange={onChange("clientDetails", "phone")} />
        </div>
      </div>
      <div className="ac-field">
        <label>Letters start "Dear …"</label>
        <input value={value.salutation} onChange={onChange("clientDetails", "salutation")} placeholder="e.g. Mr and Mrs Faulkner" />
      </div>
    </>
  );
}

export function PropertyFields({ value, onChange }) {
  return (
    <>
      <div className="ac-row2">
        <div className="ac-field">
          <label>Tenure</label>
          <select value={value.tenure} onChange={onChange("property", "tenure")}>
            <option value="">— Select —</option>
            {TENURES.map((t) => <option key={t} value={t}>{t}</option>)}
          </select>
        </div>
        <div className="ac-field">
          <label>Title number</label>
          <input value={value.titleNumber} onChange={onChange("property", "titleNumber")} placeholder="e.g. GR123456" />
        </div>
      </div>
      <div className="ac-field">
        <label>Registered owner</label>
        <input value={value.registeredProprietor} onChange={onChange("property", "registeredProprietor")} />
      </div>
      {isLeasehold(value.tenure) && (
        <>
          <div className="ac-row2">
            <div className="ac-field">
              <label>Lease term</label>
              <input value={value.leaseTerm} onChange={onChange("property", "leaseTerm")} placeholder="e.g. 125 years from 1 January 2005" />
            </div>
            <div className="ac-field">
              <label>Years remaining</label>
              <input type="number" min="0" value={value.leaseYearsRemaining ?? ""} onChange={onChange("property", "leaseYearsRemaining")} placeholder="e.g. 104" />
            </div>
          </div>
          <div className="ac-row2">
            <div className="ac-field">
              <label>Ground rent</label>
              <input value={value.groundRent} onChange={onChange("property", "groundRent")} placeholder="e.g. £250 a year, doubling every 25 years" />
            </div>
            <div className="ac-field">
              <label>Service charge</label>
              <input value={value.serviceCharge} onChange={onChange("property", "serviceCharge")} placeholder="e.g. £1,200 a year" />
            </div>
          </div>
        </>
      )}
    </>
  );
}

/**
 * Linked-matter picker for the Edit form. Lists the matters already linked
 * plus the loaded list, and searches the whole firm (server-side) so any
 * matter can be linked, not just the current page of the list.
 */
export function ChainPicker({ matter, allMatters, selectedIds, onToggle }) {
  const [term, setTerm] = useState("");
  const [results, setResults] = useState(null);

  useEffect(() => {
    if (!term.trim()) { setResults(null); return; }
    const handle = setTimeout(() => {
      api.getMatters({ search: term.trim(), limit: 20, department: "conveyancing" })
        .then((r) => setResults(r.matters.map((m) => ({ id: m.id, reference: m.reference, address: m.address, client: m.client }))))
        .catch(() => setResults([]));
    }, 300);
    return () => clearTimeout(handle);
  }, [term]);

  // Already-linked first (always shown, so they can be unticked), then search results or the loaded list.
  const known = new Map();
  for (const l of matter.linkedMatters) known.set(l.id, l);
  for (const m of results ?? allMatters.filter(isConveyancing)) if (!known.has(m.id)) known.set(m.id, m);
  const options = [...known.values()].filter((m) => m.id !== matter.id);

  return (
    <div className="ac-field">
      <label>Linked matters (same chain, or the same client's sale and purchase)</label>
      <div className="ac-search" style={{ marginTop: 4 }}>
        <Search size={14} color="var(--slate-light)" />
        <input placeholder="Search any matter by address, client or reference…" value={term} onChange={(e) => setTerm(e.target.value)} />
      </div>
      {results && results.length === 0 && <p style={{ fontSize: 12, color: "var(--slate)" }}>No matters match that search.</p>}
      <div style={{ display: "flex", flexDirection: "column", gap: 7, marginTop: 4 }}>
        {options.map((m) => (
          <label key={m.id} style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 12.5, fontWeight: 500, textTransform: "none", color: "var(--ink)" }}>
            <input type="checkbox" checked={selectedIds.includes(m.id)} onChange={() => onToggle(m.id)} style={{ width: "auto" }} />
            {m.reference} — {m.address} ({m.client})
          </label>
        ))}
      </div>
    </div>
  );
}

/** Fees, disbursements and the other figures the completion statement needs. */
export const STANDARD_COSTS = [
  { description: "Our legal fee", amount: "", vat: true },
  { description: "Land Registry fee", amount: "", vat: false },
  { description: "Search fees", amount: "", vat: false },
  { description: "Electronic money transfer fee", amount: "", vat: true },
  { description: "ID and anti-money-laundering checks", amount: "", vat: true },
];

export function CompletionFigures({ type, money, onChange }) {
  const costs = money.costs || [];
  const setCost = (i, patch) => onChange({ costs: costs.map((c, j) => (j === i ? { ...c, ...patch } : c)) });
  const net = costs.reduce((t, c) => t + (Number(c.amount) || 0), 0);
  const vat = costs.filter((c) => c.vat).reduce((t, c) => t + (Number(c.amount) || 0), 0) * vatRate();
  const field = (key, label) => (
    <div className="ac-field">
      <label>{label}</label>
      <input type="number" min="0" step="0.01" value={money[key] ?? ""} onChange={(e) => onChange({ [key]: e.target.value })} />
    </div>
  );
  return (
    <>
      <div className="ac-row2">
        {type !== "Sale" && field("mortgageAdvance", type === "Remortgage" ? "New mortgage advance (£)" : "Mortgage advance (£)")}
        {type !== "Purchase" && field("redemptionAmount", "Mortgage redemption figure (£)")}
        {type === "Sale" && field("agentFee", "Estate agent's fee inc. VAT (£)")}
        {field("fundsReceived", "Money received from client so far (£)")}
      </div>
      <div className="ac-field">
        <label>Our fees and disbursements (amounts before VAT)</label>
        {costs.map((c, i) => (
          <div key={i} className="ac-cost-row">
            <input value={c.description} placeholder="Description" onChange={(e) => setCost(i, { description: e.target.value })} aria-label="Cost description" />
            <input type="number" min="0" step="0.01" value={c.amount} placeholder="£" onChange={(e) => setCost(i, { amount: e.target.value })} aria-label="Cost amount" />
            <label className="ac-cost-vat"><input type="checkbox" checked={!!c.vat} onChange={(e) => setCost(i, { vat: e.target.checked })} /> VAT</label>
            <button type="button" className="ac-iconbtn" onClick={() => onChange({ costs: costs.filter((_, j) => j !== i) })} aria-label="Remove cost"><Trash2 size={14} /></button>
          </div>
        ))}
        <div style={{ display: "flex", gap: 8, marginTop: 6, flexWrap: "wrap" }}>
          <button type="button" className="ac-tablebtn" onClick={() => onChange({ costs: [...costs, { description: "", amount: "", vat: true }] })}><Plus size={12} /> Add a line</button>
          {!costs.length && <button type="button" className="ac-tablebtn" onClick={() => onChange({ costs: STANDARD_COSTS.map((c) => ({ ...c })) })}>Use the standard list</button>}
        </div>
        {costs.length > 0 && (
          <div style={{ fontSize: 12, color: "var(--slate)", marginTop: 6 }}>
            {formatMoney(net)} + VAT {formatMoney(Math.round(vat * 100) / 100)} = <strong>{formatMoney(Math.round((net + vat) * 100) / 100)}</strong>
          </div>
        )}
      </div>
    </>
  );
}

export const EDIT_SECTIONS = {
  basics: "Matter summary",
  billing: "Funding & estimate",
  client: "Client",
  property: "Property & title",
  money: "Money",
  team: "Parties & team",
  dates: "Key dates",
  chain: "Chain",
};

/** Edit form for the whole matter, or (with `section`) just one part of it. */
export function EditMatterForm({ matter, allMatters, users, onClose, onSave, section = null }) {
  const conv = isConveyancing(matter);
  // Property, money, dates and chain are conveyancing sections.
  const show = (...names) => (!section || names.includes(section)) && (conv || names.some((n) => ["basics", "client", "team", "billing"].includes(n)));
  const [f, setF] = useState({
    address: matter.address,
    client: matter.client,
    type: matter.type,
    price: matter.price,
    feeEarnerId: matter.feeEarnerId || "",
    supervisorId: matter.supervisorId || "",
    otherSideSolicitor: matter.parties.otherSideSolicitor,
    otherSideSolicitorEmail: matter.parties.otherSideSolicitorEmail,
    estateAgent: matter.parties.estateAgent,
    lender: matter.parties.lender,
    targetExchange: matter.keyDates.targetExchange,
    targetCompletion: matter.keyDates.targetCompletion,
    actualExchange: matter.keyDates.actualExchange,
    actualCompletion: matter.keyDates.actualCompletion,
    mortgageOfferExpiry: matter.keyDates.mortgageOfferExpiry,
    os1PriorityExpiry: matter.keyDates.os1PriorityExpiry,
    linkedMatterIds: matter.linkedMatterIds,
    clientDetails: { ...matter.clientDetails },
    property: { ...matter.property },
    money: { ...matter.money },
    funding: matter.funding,
    feeEstimate: matter.feeEstimate,
  });
  const setIn = (group, k) => (e) => setF((prev) => ({ ...prev, [group]: { ...prev[group], [k]: e.target.value } }));
  const [error, setError] = useState("");
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });

  function toggleLink(id) {
    setF((prev) => ({
      ...prev,
      linkedMatterIds: prev.linkedMatterIds.includes(id) ? prev.linkedMatterIds.filter((x) => x !== id) : [...prev.linkedMatterIds, id],
    }));
  }

  function submit(e) {
    e.preventDefault();
    if (!f.address.trim() || !f.client.trim()) {
      setError(`${describeLabel(matter.department)} and client name are both required.`);
      return;
    }
    const costs = (f.money.costs || []).filter((c) => String(c.description).trim() || c.amount !== "");
    if (costs.some((c) => !String(c.description).trim() || c.amount === "" || !(Number(c.amount) >= 0))) {
      setError("Each fee or disbursement needs a description and an amount.");
      return;
    }
    const num = (v) => (v === "" || v === null || v === undefined ? "" : Number(v));
    onSave({
      address: f.address.trim(),
      client: f.client.trim(),
      type: f.type,
      price: f.price === "" ? "" : Number(f.price),
      funding: f.funding,
      feeEstimate: f.feeEstimate === "" ? "" : Number(f.feeEstimate),
      feeEarnerId: f.feeEarnerId,
      supervisorId: f.supervisorId,
      linkedMatterIds: f.linkedMatterIds,
      parties: {
        otherSideSolicitor: f.otherSideSolicitor,
        otherSideSolicitorEmail: f.otherSideSolicitorEmail,
        estateAgent: f.estateAgent,
        lender: f.lender,
      },
      keyDates: {
        ...matter.keyDates,
        targetExchange: f.targetExchange,
        targetCompletion: f.targetCompletion,
        actualExchange: f.actualExchange,
        actualCompletion: f.actualCompletion,
        mortgageOfferExpiry: f.mortgageOfferExpiry,
        os1PriorityExpiry: f.os1PriorityExpiry,
      },
      clientDetails: f.clientDetails,
      property: f.property,
      money: {
        ...f.money,
        deposit: f.money.deposit === "" ? "" : Number(f.money.deposit),
        sdlt: f.money.sdlt === "" ? "" : Number(f.money.sdlt),
        mortgageAdvance: num(f.money.mortgageAdvance),
        redemptionAmount: num(f.money.redemptionAmount),
        agentFee: num(f.money.agentFee),
        fundsReceived: num(f.money.fundsReceived),
        costs: costs.map((c) => ({ description: String(c.description).trim(), amount: Number(c.amount), vat: !!c.vat })),
      },
    });
  }

  return (
    <div className="ac-overlay" onClick={onClose}>
      <form className="ac-panel" onClick={(e) => e.stopPropagation()} onSubmit={submit}>
        <div className="ac-panel-head">
          <h2>{section ? `Edit ${EDIT_SECTIONS[section].toLowerCase()}` : "Edit all matter details"}</h2>
          <button type="button" className="ac-iconbtn" onClick={onClose}><X size={18} /></button>
        </div>

        {show("basics") && (<>
        <div className="ac-field">
          <label>{describeLabel(matter.department)}</label>
          <input value={f.address} onChange={set("address")} />
        </div>
        <div className="ac-row2">
          <div className="ac-field">
            <label>Client name</label>
            <input value={f.client} onChange={set("client")} />
          </div>
          <div className="ac-field">
            <label>Matter type</label>
            <select value={f.type} onChange={set("type")}>
              {areaOf(matter.department).types.map((t) => <option key={t} value={t}>{t}</option>)}
            </select>
          </div>
        </div>
        </>)}
        {conv && show("basics", "money") && (<>
        <div className="ac-field">
          <label>Price</label>
          <input type="number" value={f.price} onChange={set("price")} />
        </div>

        </>)}
        {show("client") && (<>
        <div className="ac-fieldset-title">Client contact</div>
        {section === "client" && (
          <div className="ac-field">
            <label>Client name</label>
            <input value={f.client} onChange={set("client")} />
          </div>
        )}
        <ClientDetailsFields value={f.clientDetails} onChange={setIn} />

        </>)}
        {show("property") && (<>
        <div className="ac-fieldset-title">Property &amp; title</div>
        <PropertyFields value={f.property} onChange={setIn} />

        </>)}
        {show("money") && (<>
        <div className="ac-fieldset-title">Money</div>
        <div className="ac-row2">
          <div className="ac-field">
            <label>Deposit (£)</label>
            <input type="number" min="0" step="0.01" value={f.money.deposit} onChange={setIn("money", "deposit")} />
          </div>
          <div className="ac-field">
            <label>Deposit received (cleared)</label>
            <input type="date" value={f.money.depositReceivedDate || ""} onChange={setIn("money", "depositReceivedDate")} />
          </div>
        </div>
        {f.type !== "Sale" && (
          <SdltCalculator
            price={f.price}
            buyerType={f.money.sdltBuyerType}
            nonResident={f.money.sdltNonResident}
            sdlt={f.money.sdlt}
            onChange={(patch) => setF((prev) => ({ ...prev, money: { ...prev.money, ...patch } }))}
          />
        )}
        {section === "money" && (
          <div className="ac-row2">
            <div className="ac-field">
              <label>Lender</label>
              <input value={f.lender} onChange={set("lender")} />
            </div>
            <div className="ac-field">
              <label>Mortgage offer expiry</label>
              <input type="date" value={f.mortgageOfferExpiry || ""} onChange={set("mortgageOfferExpiry")} />
            </div>
          </div>
        )}
        <div className="ac-field">
          <label>Mortgage offer special conditions</label>
          <DictTextarea value={f.money.mortgageConditions} onChange={setIn("money", "mortgageConditions")} placeholder="Leave blank if none / not applicable" />
        </div>

        <div className="ac-fieldset-title">Completion statement figures</div>
        <CompletionFigures
          type={f.type}
          money={f.money}
          onChange={(patch) => setF((prev) => ({ ...prev, money: { ...prev.money, ...patch } }))}
        />

        </>)}
        {show("billing") && (<>
        <div className="ac-fieldset-title">Funding &amp; estimate</div>
        <div className="ac-row2">
          <div className="ac-field">
            <label>How is it funded?</label>
            <select value={f.funding} onChange={set("funding")}>
              {Object.entries(FUNDING_LABELS).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
            </select>
          </div>
          <div className="ac-field">
            <label>{f.funding === "fixed_fee" ? "Fixed fee, before VAT (£)" : "Costs estimate given to the client, before VAT (£)"}</label>
            <input type="number" min="0" step="0.01" value={f.feeEstimate} onChange={set("feeEstimate")} />
          </div>
        </div>
        </>)}

        {show("team") && (<>
        <div className="ac-fieldset-title">Our team</div>
        <div className="ac-row2">
          <div className="ac-field">
            <label>Fee earner</label>
            <select value={f.feeEarnerId} onChange={set("feeEarnerId")} disabled={!matter.canReassign} title={matter.canReassign ? "" : "Only an admin or the matter's supervisor can reassign the file"}>
              <option value="">— Select —</option>
              {users.filter((u) => (u.active !== false && isFeeEarnerRole(u.role) && worksIn(u, matter.department)) || u.id === f.feeEarnerId).map((u) => <option key={u.id} value={u.id}>{u.name}{u.active === false ? " (deactivated)" : ""}</option>)}
            </select>
          </div>
          <div className="ac-field">
            <label>Supervisor</label>
            <select value={f.supervisorId} onChange={set("supervisorId")} disabled={!matter.canReassign} title={matter.canReassign ? "" : "Only an admin or the matter's supervisor can reassign the file"}>
              <option value="">— Select —</option>
              {users.filter((u) => (u.active !== false && isFeeEarnerRole(u.role) && worksIn(u, matter.department)) || u.id === f.supervisorId).map((u) => <option key={u.id} value={u.id}>{u.name}{u.active === false ? " (deactivated)" : ""}</option>)}
            </select>
          </div>
        </div>

        <div className="ac-fieldset-title">Other side</div>
        <div className="ac-row2">
          <div className="ac-field">
            <label>Their solicitor</label>
            <input value={f.otherSideSolicitor} onChange={set("otherSideSolicitor")} />
          </div>
          <div className="ac-field">
            <label>Their email</label>
            <input value={f.otherSideSolicitorEmail} onChange={set("otherSideSolicitorEmail")} />
          </div>
        </div>
        {conv && <div className="ac-row2">
          <div className="ac-field">
            <label>Estate agent</label>
            <input value={f.estateAgent} onChange={set("estateAgent")} />
          </div>
          <div className="ac-field">
            <label>Lender</label>
            <input value={f.lender} onChange={set("lender")} />
          </div>
        </div>}

        </>)}
        {show("dates") && (<>
        <div className="ac-fieldset-title">Key dates</div>
        <div className="ac-row2">
          <div className="ac-field">
            <label>Target exchange</label>
            <input type="date" value={f.targetExchange} onChange={set("targetExchange")} />
          </div>
          <div className="ac-field">
            <label>Target completion</label>
            <input type="date" value={f.targetCompletion} onChange={set("targetCompletion")} />
          </div>
        </div>
        <div className="ac-row2">
          <div className="ac-field">
            <label>Actual exchange</label>
            <input type="date" value={f.actualExchange} onChange={set("actualExchange")} />
          </div>
          <div className="ac-field">
            <label>Actual completion</label>
            <input type="date" value={f.actualCompletion} onChange={set("actualCompletion")} />
          </div>
        </div>
        <div className="ac-row2">
          <div className="ac-field">
            <label>Mortgage offer expiry</label>
            <input type="date" value={f.mortgageOfferExpiry} onChange={set("mortgageOfferExpiry")} />
          </div>
          <div className="ac-field">
            <label>OS1 priority expires</label>
            <input type="date" value={f.os1PriorityExpiry || ""} onChange={set("os1PriorityExpiry")} title="From the Land Registry OS1 search result" />
          </div>
        </div>

        </>)}
        {show("chain") && (<>
        <div className="ac-fieldset-title">Chain</div>
        <ChainPicker
          matter={matter}
          allMatters={allMatters}
          selectedIds={f.linkedMatterIds}
          onToggle={toggleLink}
        />

        </>)}
        {error && <div style={{ color: "var(--danger)", fontSize: 12.5, marginBottom: 10 }}>{error}</div>}
        <button className="ac-submit" type="submit" onClick={submit}><Check size={14} /> Save changes</button>
      </form>
    </div>
  );
}
