/**
 * Legal figures the screens calculate with (VAT rate, SDLT rates). The firm
 * keeps them up to date on the Precedents & legal figures page; they arrive
 * with the firm settings. Until then the built-in values below are used.
 */
let current = {
  vatPercent: 20,
  sdlt: {
    standard: [[125000, 0], [250000, 2], [925000, 5], [1500000, 10], [null, 12]],
    firstTime: [[300000, 0], [500000, 5]],
    firstTimeMaxPrice: 500000,
    additionalSurcharge: 5,
    additionalMinPrice: 40000,
    nonResidentSurcharge: 2,
    asOf: "2025-04-01",
  },
};

export function setFigures(f) {
  if (!f) return;
  current = { vatPercent: Number(f.vatPercent ?? current.vatPercent), sdlt: f.sdlt || current.sdlt };
}

/** VAT as a fraction (0.2 for 20%). */
export const vatRate = () => current.vatPercent / 100;
export const vatPercent = () => current.vatPercent;

/** SDLT rates, with "no upper limit" (null) as Infinity for the calculator. */
export function sdltRates() {
  const fix = (bands) => bands.map(([upper, rate]) => [upper === null ? Infinity : Number(upper), Number(rate)]);
  return { ...current.sdlt, standard: fix(current.sdlt.standard), firstTime: fix(current.sdlt.firstTime) };
}

export function sdltAsOf() {
  const d = current.sdlt.asOf;
  return d ? new Date(`${d}T12:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric" }) : "";
}
