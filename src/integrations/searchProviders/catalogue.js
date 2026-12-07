/**
 * The searches that can be ordered online, in our own terms. `type` is the
 * name used on the Searches tab (it matches the standard search list), and
 * `days` the usual turnaround, used for the expected return date until the
 * provider gives its own.
 *
 * Each provider maps these to its own product codes (see infotrack.js,
 * INFOTRACK_PRODUCTS). `packs` are the usual bundles offered in one click.
 */
const PRODUCTS = [
  { code: "LA", type: "Local Authority Search", days: 10 },
  { code: "DW", type: "Water & Drainage Search", days: 7 },
  { code: "ENV", type: "Environmental Search", days: 3 },
  { code: "COAL", type: "Coal Mining Search", days: 5 },
  { code: "CHANCEL", type: "Chancel Repair Search", days: 2 },
  { code: "FLOOD", type: "Flood Risk Search", days: 3 },
  { code: "HIGHWAYS", type: "Highways Search", days: 10 },
  { code: "COMMONS", type: "Commons Registration Search", days: 10 },
  { code: "TIN", type: "Tin Mining Search (Cornwall & parts of Devon)", days: 5 },
  { code: "BRINE", type: "Brine Search (Cheshire)", days: 5 },
  { code: "LIMESTONE", type: "Limestone Mining Search", days: 5 },
];

const PACKS = [
  { key: "core", label: "Standard residential pack (local authority, water & drainage, environmental)", codes: ["LA", "DW", "ENV"] },
];

const PRODUCT_BY_CODE = Object.fromEntries(PRODUCTS.map((p) => [p.code, p]));

module.exports = { PRODUCTS, PACKS, PRODUCT_BY_CODE };
