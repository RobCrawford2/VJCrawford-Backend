/**
 * Where a task gets done in the system: "Verify client identity" → the ID
 * check, "Order searches" → the Searches tab, "Record the exchange" → the
 * key dates. Worked out from the task's wording, so it covers the standard
 * tasks, tasks already on files and tasks people type themselves.
 *
 * taskAction(description, matter) → { label, tab | edit | scroll | letter } or null.
 *   tab     open that tab ("money", "list:offers"…)
 *   edit    open that section's edit form ("dates", "property"…)
 *   scroll  scroll the overview to that card (by element id)
 *   letter  draft that Word letter (conveyancing templates)
 * Rules are tried in order; the first whose destination this matter has wins.
 */

const has = (re) => (text) => re.test(text);

const RULES = [
  // Letters the system drafts.
  [has(/client care letter/), { letter: "client-care", label: "Draft client care letter" }],
  [has(/redemption (statement|figure)s?\b.*(request|obtain|get)|^(obtain|get|request).*redemption (statement|figure)/), { letter: "redemption-request", label: "Draft redemption request" }],
  [has(/report on title/), { letter: "report-on-title", label: "Draft Report on Title" }],
  [has(/confirm exchange to (the )?client/), { letter: "exchange-confirmation", label: "Draft exchange letter" }],
  [has(/confirm completion to (the )?client/), { letter: "completion-confirmation", label: "Draft completion letter" }],

  // Client records, ID and conflicts.
  [has(/bank details/), { tab: "money", label: "Bank details" }],
  [has(/identity|\bid\b.*check|\baml\b|source of (funds|wealth)|conflict check|registered (owner|proprietor) .*client|client is the registered owner/), { scroll: "client-records", label: "Client records" }],

  // Estate administration, wills, safe custody.
  [has(/estate register|asset holders|notify banks|date-of-death values|assets and liabilities|record all assets|debts|funeral|sell or transfer|secure and insure/), { tab: "estate", label: "Estate register" }],
  [has(/legac|residue|beneficiar|estate accounts?|receipts/), { tab: "estate", label: "Beneficiaries" }],
  [has(/\biht\b|inheritance tax|nil-rate band|excepted estate/), { tab: "estate", label: "IHT estimate" }],
  [has(/safe custody|will register|storage certificate|original .*custody/), { scroll: "safe-custody", label: "Safe custody" }],

  // Family.
  [has(/asset schedule|forms? e\b|cetv/), { tab: "assets", label: "Asset schedule" }],
  [has(/\bchild(ren)?\b.*(arrangements|maintenance)|child maintenance/), { scroll: "children", label: "Children" }],

  // Lists kept on the matter.
  [has(/schedule of loss|special damages/), { list: ["schedule", "specials"], label: "Schedule" }],
  [has(/part 36|settlement offer|\boffers?\b|cot3|without prejudice/), { list: ["offers"], label: "Offers" }],
  [has(/chronology/), { list: ["chronology"], label: "Chronology" }],
  [has(/witness|expert/), { list: ["witnesses"], label: "Witnesses & experts" }],
  [has(/due diligence|data room/), { list: ["dd"], label: "Due diligence" }],
  [has(/checklist|completion agenda|board minutes|stock transfer form|resignations|completion deliverable/), { list: ["checklist"], label: "Checklist" }],
  [has(/\bcharges?\b(?! register)|\bplea\b|offence/), { list: ["charges"], label: "Charges" }],

  // Conveyancing tabs and forms.
  [has(/pre-exchange review/), { scroll: "stage-focus", label: "Pre-exchange review" }],
  [has(/enquir/), { tab: "enquiries", label: "Enquiries" }],
  [has(/searches?\b(?!.*(os1|bankruptcy|certainty))/), { tab: "searches", label: "Searches" }],
  [has(/completion statement|mortgage advance|deposit|sdlt|stamp duty land tax|completion monies|completion money|proceeds|agent'?s (invoice|fee)|surplus|balance of funds|payment on account/), { tab: "money", label: "Money" }],
  [has(/redeem|redemption/), { tab: "money", label: "Money" }],
  [has(/exchange contracts|record .*exchange|completion date|os1|priority|mortgage offer/), { edit: "dates", label: "Key dates" }],
  [has(/official copies|title register|title number|tenure|lease\b|management pack/), { edit: "property", label: "Property & title" }],
  [has(/undertaking/), { tab: "undertakings", label: "Undertakings" }],

  // Anything with a date to keep.
  [has(/\bdiary\b|hearing|time limit|limitation|deadline|first appointment|\bfdr\b|fhdra|\bptph\b|return date|answer (police )?bail/), { tab: "diary", label: "Diary" }],

  // Costs and billing.
  [has(/costs estimate|final bill|\bbill\b|\binvoice\b|close the client ledger|legal aid claim|fee claim/), { tab: "time", label: "Time & billing" }],

  // The type's own details (deceased, grant, ACAS, claim dates, PACE…).
  [has(/death certificate|grant|probate application|lpa|attorney|certificate provider|opg|\bacas\b|\bet1\b|\bet3\b|claim form|particulars|the defence\b|defence (filed|due)|letter (of|before) claim|\bcnf\b|liability|medical|\bcru\b|\bcfa\b|custody record|relevant time|interview|representation order|maat|defence statement|initial disclosure|sent to the crown court|trust registration|\btrs\b|incorporat|companies house|confirmation statement|nsi\b|longstop|conditional order|final order|form a\b|c100|fl401|injunction|non-molestation|marriage certificate|application (issued|online)|issue the (application|claim)/), { scroll: "matter-details", label: "Details" }],
];

const CONV_TABS = ["money", "enquiries", "searches"];

/** Whether this matter has the place a rule points at; returns the resolved action or null. */
function resolve(action, matter) {
  const conv = (matter.department || "conveyancing") === "conveyancing";
  if (action.letter) return conv ? action : null;
  if (action.list) {
    const key = action.list.find((k) => (matter.lists || []).some((l) => l.key === k));
    return key ? { tab: `list:${key}`, label: action.label } : null;
  }
  if (action.tab) {
    if (CONV_TABS.includes(action.tab) && !conv) return null;
    if (action.tab === "searches" && matter.type === "Sale" && !matter.searches?.length) return null;
    if (action.tab === "estate" && !matter.estateItems) return null;
    if (action.tab === "assets" && !matter.familyAssets) return null;
    return action;
  }
  if (action.edit) return conv || action.edit === "client" || action.edit === "team" ? action : null;
  if (action.scroll === "matter-details") return (matter.detailFields || []).length ? action : null;
  if (action.scroll === "safe-custody") return matter.department === "private_client" ? action : null;
  if (action.scroll === "children") return matter.department === "family" ? action : null;
  if (action.scroll === "stage-focus") return conv ? action : null;
  return action;
}

export function taskAction(description, matter) {
  const text = String(description || "").toLowerCase();
  for (const [test, action] of RULES) {
    if (!test(text)) continue;
    const resolved = resolve(action, matter);
    if (resolved) return resolved;
  }
  return null;
}
