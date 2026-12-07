/**
 * The wording of the firm's standard letters, written in a simple format that
 * fee earners can edit on the Precedents page:
 *
 *   One line = one paragraph. Blank lines are ignored.
 *   ## Heading               a bold heading
 *   - text                   a bullet point
 *   {{client}}               a merge field, filled from the matter (left as a
 *                            yellow [placeholder] if the file doesn't have it)
 *   [[text]]                 a yellow highlighted note for the fee earner to complete
 *   {{#if purchase}} … {{else}} … {{/if}}   wording for some files only
 *                            ({{#if not sale}} for the opposite); can span lines
 *   {{costs}}                on a line of its own: the costs list and total
 *
 * render() turns wording + a matter into blocks: { kind: "para"|"heading"|"bullet", parts }
 * where parts are strings or { ph: "placeholder" }. letters.js turns those into Word.
 */

const formatDate = (d) =>
  d ? new Date(d).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "Europe/London" }) : null;
const money = (n) =>
  n === null || n === undefined || n === "" ? null : `£${Number(n).toLocaleString("en-GB", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

/** Merge fields: key → [label (also the placeholder text when empty), value(ctx)]. */
const FIELDS = {
  client: ["client's name", (c) => c.matter.client],
  client_salutation: ["client salutation", (c) => c.matter.client_salutation],
  address: ["property address", (c) => c.matter.address],
  reference: ["our reference", (c) => c.matter.reference],
  matter_type: ["purchase / sale / remortgage", (c) => ({ Sale: "sale", Purchase: "purchase" }[c.matter.type] || "remortgage")],
  our_side: ["buyer / seller", (c) => (c.matter.type === "Purchase" ? "buyer" : "seller")],
  other_side: ["seller / buyer", (c) => (c.matter.type === "Purchase" ? "seller" : "buyer")],
  price: ["price", (c) => money(c.matter.price)],
  firm: ["firm name", (c) => c.firm.name],
  fee_earner: ["fee earner", (c) => c.feeEarner],
  supervisor: ["supervisor", (c) => c.supervisor],
  estate_agent: ["estate agent", (c) => c.matter.estate_agent],
  other_side_solicitor: ["other side's solicitors", (c) => c.matter.other_side_solicitor],
  lender: ["lender", (c) => c.matter.lender],
  target_exchange: ["target exchange date", (c) => formatDate(c.matter.target_exchange)],
  target_completion: ["completion date", (c) => formatDate(c.matter.target_completion)],
  actual_exchange: ["date of exchange", (c) => formatDate(c.matter.actual_exchange)],
  actual_completion: ["completion date", (c) => formatDate(c.matter.actual_completion)],
  costs_total: ["total costs including VAT", (c) => (c.costs && c.costs.costs.length ? money(c.costs.total) : null)],
  vat_rate: ["VAT rate", (c) => `${c.vatPercent}%`],
  today: ["today's date", () => formatDate(new Date())],
};
/** Words usable only in {{#if …}}. */
const CONDITIONS = {
  purchase: (c) => c.matter.type === "Purchase",
  sale: (c) => c.matter.type === "Sale",
  remortgage: (c) => c.matter.type === "Remortgage",
  costs: (c) => !!(c.costs && c.costs.costs.length),
};

const FIELD_HELP = [
  ...Object.entries(FIELDS).map(([key, [label]]) => ({ key, label, kind: "field" })),
  { key: "costs", label: "the costs list and total (on a line of its own)", kind: "block" },
];

const TOKEN = /\{\{\s*(#if\s+(?:not\s+)?[a-z_]+|else|\/if|[a-z_]+)\s*\}\}/g;

/** Parses the {{#if}} structure. Returns { tree } or { error }. */
function parse(text) {
  const root = { children: [] };
  const stack = [root];
  let last = 0;
  let m;
  TOKEN.lastIndex = 0;
  while ((m = TOKEN.exec(text))) {
    const top = stack[stack.length - 1];
    const into = top.inElse ? top.elseChildren : top.children;
    if (m.index > last) into.push(text.slice(last, m.index));
    last = TOKEN.lastIndex;
    const tok = m[1];
    if (tok.startsWith("#if")) {
      const [, not, name] = tok.match(/^#if\s+(not\s+)?([a-z_]+)$/);
      if (!FIELDS[name] && !CONDITIONS[name]) return { error: `{{#if ${name}}} — "${name}" isn't something the system knows.` };
      const node = { cond: name, negate: !!not, children: [], elseChildren: [], inElse: false };
      into.push(node);
      stack.push(node);
    } else if (tok === "else") {
      if (stack.length === 1 || top.inElse) return { error: "There's an {{else}} without a matching {{#if …}}." };
      top.inElse = true;
    } else if (tok === "/if") {
      if (stack.length === 1) return { error: "There's an {{/if}} without a matching {{#if …}}." };
      stack.pop();
    } else {
      if (!FIELDS[tok] && tok !== "costs") return { error: `{{${tok}}} isn't a merge field the system knows.` };
      into.push({ field: tok });
    }
  }
  const top = stack[stack.length - 1];
  (top.inElse ? top.elseChildren : top.children).push(text.slice(last));
  if (stack.length > 1) return { error: `{{#if ${stack[stack.length - 1].cond}}} is missing its {{/if}}.` };
  return { tree: root.children };
}

/** Evaluates the conditionals: a flat list of strings and { field } tokens. */
function flatten(nodes, ctx, out = []) {
  for (const n of nodes) {
    if (typeof n === "string") out.push(n);
    else if (n.field) out.push(n);
    else {
      const test = CONDITIONS[n.cond] ? CONDITIONS[n.cond](ctx) : !!FIELDS[n.cond][1](ctx);
      flatten(test !== n.negate ? n.children : n.elseChildren, ctx, out);
    }
  }
  return out;
}

/** Splits text into strings and { ph } for [[…]] notes. */
function notes(text) {
  const parts = [];
  let last = 0;
  for (const m of text.matchAll(/\[\[([^\]]*)\]\]/g)) {
    if (m.index > last) parts.push(text.slice(last, m.index));
    parts.push({ ph: m[1].trim() || "complete" });
    last = m.index + m[0].length;
  }
  if (last < text.length) parts.push(text.slice(last));
  return parts;
}

/** Checks wording before it is saved. Returns null if fine, or a message. */
function validate(text, { allowCosts = true } = {}) {
  if (String(text).length > 20000) return "Keep the wording under 20,000 characters.";
  const r = parse(String(text));
  if (r.error) return r.error;
  for (const line of String(text).split(/\r?\n/)) {
    if (/\{\{\s*costs\s*\}\}/.test(line)) {
      if (!allowCosts) return "{{costs}} can only be used in the body of the letter.";
      if (line.trim() !== "{{costs}}") return "{{costs}} must be on a line of its own.";
    }
  }
  return null;
}

/**
 * Renders wording for a matter. ctx: { matter, firm, feeEarner, supervisor,
 * costs: costLines(), vatPercent }. Returns blocks.
 */
function render(text, ctx) {
  const r = parse(String(text));
  if (r.error) return [{ kind: "para", parts: [{ ph: `This precedent has an error: ${r.error}` }] }];
  // Re-join into lines, keeping merge fields as tokens.
  const lines = [[]];
  for (const piece of flatten(r.tree, ctx)) {
    if (typeof piece !== "string") { lines[lines.length - 1].push(piece); continue; }
    const split = piece.split(/\r?\n/);
    split.forEach((s, i) => { if (i > 0) lines.push([]); if (s) lines[lines.length - 1].push(s); });
  }
  const blocks = [];
  for (const line of lines) {
    if (!line.length) continue;
    if (line.length === 1 && line[0].field === "costs") { blocks.push(...costsBlocks(ctx)); continue; }
    if (line.every((p) => typeof p === "string" && !p.trim())) continue;
    let kind = "para";
    const first = line[0];
    if (typeof first === "string") {
      const t = first.replace(/^\s+/, "");
      if (t.startsWith("## ")) { kind = "heading"; line[0] = t.slice(3); }
      else if (t.startsWith("- ")) { kind = "bullet"; line[0] = t.slice(2); }
    }
    const parts = [];
    for (const p of line) {
      if (typeof p === "string") parts.push(...notes(p));
      else if (p.field === "costs") parts.push({ ph: "{{costs}} must be on a line of its own" });
      else {
        const [label, get] = FIELDS[p.field];
        const v = get(ctx);
        parts.push(v === null || v === undefined || v === "" ? { ph: label } : String(v));
      }
    }
    blocks.push({ kind, parts });
  }
  return blocks;
}

/** Plain text (for subject and salutation lines). */
function renderInline(text, ctx) {
  return render(String(text).replace(/\r?\n/g, " "), ctx).flatMap((b) => b.parts);
}

function costsBlocks(ctx) {
  const c = ctx.costs;
  if (!c || !c.costs.length) return [{ kind: "para", parts: [{ ph: "Set out the fee, VAT and expected disbursements (or refer to the enclosed estimate)" }] }];
  return [
    ...c.costs.map((x) => ({ kind: "bullet", parts: [`${x.description}: ${money(x.amount)}${x.vat ? " plus VAT" : ""}`] })),
    { kind: "para", parts: [`Total, including VAT of ${money(c.vat)}: ${money(c.total)}.`] },
  ];
}

module.exports = { render, renderInline, validate, FIELD_HELP, CONDITIONS };
