/**
 * Legal figures the system uses in its calculations. Each has a built-in value
 * (correct when this was written) that applies until the firm enters its own
 * on the Precedents & legal figures page. Firms can also track other figures
 * (custom-…), which the system records and reminds about but doesn't calculate with.
 *
 * SDLT bands are [upper limit, rate %]; an upper limit of null means "and above".
 */
const BUILT_IN_FIGURES = {
  vat_rate: {
    label: "VAT standard rate",
    type: "percent",
    usedFor: "Completion statements, bills and the costs in client care letters",
    value: 20,
    effectiveFrom: "2011-01-04",
    source: "HMRC — VAT rates (gov.uk/vat-rates)",
  },
  sdlt_residential: {
    label: "Stamp Duty Land Tax — residential (England & Northern Ireland)",
    type: "sdlt",
    usedFor: "The SDLT calculator on purchase files",
    value: {
      standard: [[125000, 0], [250000, 2], [925000, 5], [1500000, 10], [null, 12]],
      firstTime: [[300000, 0], [500000, 5]],
      firstTimeMaxPrice: 500000,
      additionalSurcharge: 5,
      additionalMinPrice: 40000,
      nonResidentSurcharge: 2,
    },
    effectiveFrom: "2025-04-01",
    source: "HMRC — SDLT residential property rates (gov.uk/stamp-duty-land-tax)",
  },
};

const isCustomKey = (key) => /^custom-[a-z0-9-]{1,60}$/.test(key);

/** Checks a value for a figure type. Returns { value } (cleaned) or { error }. */
function cleanFigureValue(type, raw) {
  if (type === "percent") {
    const n = Number(raw);
    if (raw === "" || raw === null || !Number.isFinite(n) || n < 0 || n > 100) return { error: "Give a percentage between 0 and 100." };
    return { value: n };
  }
  if (type === "sdlt") {
    const v = raw || {};
    const bands = (list, name) => {
      if (!Array.isArray(list) || !list.length) return { error: `Give at least one ${name} band.` };
      const out = [];
      let prev = 0;
      for (let i = 0; i < list.length; i++) {
        const [upperRaw, rateRaw] = Array.isArray(list[i]) ? list[i] : [];
        const last = i === list.length - 1;
        const upper = upperRaw === null || upperRaw === "" || upperRaw === undefined ? null : Number(upperRaw);
        const rate = Number(rateRaw);
        if (!Number.isFinite(rate) || rate < 0 || rate > 100) return { error: `Each ${name} band needs a rate between 0 and 100%.` };
        if (upper === null && !last) return { error: `Only the last ${name} band can have no upper limit.` };
        if (upper !== null && (!Number.isFinite(upper) || upper <= prev)) return { error: `${name[0].toUpperCase()}${name.slice(1)} band limits must go up in order.` };
        out.push([upper, rate]);
        if (upper !== null) prev = upper;
      }
      return { bands: out };
    };
    const std = bands(v.standard, "standard");
    if (std.error) return std;
    if (std.bands[std.bands.length - 1][0] !== null) return { error: "The last standard band must have no upper limit." };
    const ftb = bands(v.firstTime, "first-time buyer");
    if (ftb.error) return ftb;
    const out = { standard: std.bands, firstTime: ftb.bands };
    for (const [k, label, max] of [["firstTimeMaxPrice", "First-time buyer price limit", 1e9], ["additionalSurcharge", "Additional property surcharge", 100],
      ["additionalMinPrice", "Additional property threshold", 1e9], ["nonResidentSurcharge", "Non-resident surcharge", 100]]) {
      const n = Number(v[k]);
      if (v[k] === "" || v[k] === null || v[k] === undefined || !Number.isFinite(n) || n < 0 || n > max) return { error: `${label}: give a valid number.` };
      out[k] = n;
    }
    return { value: out };
  }
  // text (a figure the firm tracks)
  const s = String(raw ?? "").trim();
  if (!s) return { error: "Give the figure." };
  if (s.length > 2000) return { error: "Keep the figure under 2,000 characters." };
  return { value: s };
}

module.exports = { BUILT_IN_FIGURES, isCustomKey, cleanFigureValue };
