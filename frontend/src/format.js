/**
 * Dates and money as staff see them, in one place (UK style, UK time).
 *
 *   formatDay("2026-12-22")            "22 Dec 2026"
 *   formatDay(timestamp)                the UK date of that moment
 *   formatDay(null)                     "—"  (or { blank: "" })
 *   formatDay(d, { weekday: true })     "Tue, 22 Dec 2026"
 *   formatMoney(1500)                   "£1,500.00"; negative "−£5.00"
 *   pounds(250000)                      "£250,000" (pence only when there are some)
 *   poundsRounded(1499.6)               "£1,500"
 *   todayISO()                          today's date in the UK, "2026-12-22"
 */
const DAY_ONLY = /^\d{4}-\d{2}-\d{2}$/;
const isBlank = (v) => v === null || v === undefined || v === "" || (typeof v === "number" && Number.isNaN(v));

export function formatDay(d, { blank = "—", weekday = false } = {}) {
  if (isBlank(d)) return blank;
  const s = String(d);
  // A plain date is a day, not a moment: midday UTC keeps it on that day anywhere.
  const day = DAY_ONLY.test(s);
  const dt = day ? new Date(`${s}T12:00:00Z`) : new Date(d);
  if (Number.isNaN(dt.getTime())) return s;
  return dt.toLocaleDateString("en-GB", {
    ...(weekday ? { weekday: "short" } : {}),
    day: "numeric", month: "short", year: "numeric",
    timeZone: day ? "UTC" : "Europe/London",
  });
}

function signed(v, options) {
  const n = Number(v) || 0;
  return `${n < 0 ? "−" : ""}£${Math.abs(n).toLocaleString("en-GB", options)}`;
}

/** Money to the penny. With { blank } a missing figure shows as that instead of £0.00. */
export const formatMoney = (v, { blank } = {}) =>
  blank !== undefined && isBlank(v) ? blank : signed(v, { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/** Whole pounds where it's a round figure (prices, thresholds), otherwise to the penny. */
export const pounds = (v, { blank } = {}) =>
  blank !== undefined && isBlank(v) ? blank
    : signed(v, Number.isInteger(Number(v)) ? { maximumFractionDigits: 0 } : { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/** Rounded to the nearest pound (summary figures). */
export const poundsRounded = (v) => signed(Math.round(Number(v) || 0), { maximumFractionDigits: 0 });

export const todayISO = () => new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/London" }).format(new Date());
