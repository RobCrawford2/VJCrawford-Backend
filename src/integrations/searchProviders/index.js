/**
 * Search providers the firm can order searches through.
 *
 * Every provider is a module with the same shape, so the rest of the system
 * (src/services/searchOrders.js and the Searches tab) doesn't care which is
 * in use:
 *
 *   key, name                     identifiers
 *   isConfigured()                → true once its credentials are set (env vars)
 *   missingSettings()             → names of the settings still needed
 *   products()                    → [{ code, type, days, price?, vat? }] that can be ordered
 *   placeOrder({ matter, clients, items, reference })
 *                                 → { providerOrderId, items: [{ code, providerItemRef, expectedReturn?, cost?, vat? }], raw }
 *   getOrder(orderRow)            → { status, items: [{ providerItemRef, status, completedOn?, summary?, issue?, issueNotes?,
 *                                      document?: { fileName, mime, data: Buffer } }], raw }
 *   handleWebhook(req)            → { providerOrderId } (after checking the request really came from the provider)
 *
 * Statuses: an order is submitted / in_progress / partly_complete / complete /
 * failed / cancelled; an item is ordered / in_progress / complete / failed.
 */
const PROVIDERS = {
  demo: require("./demo"),
  infotrack: require("./infotrack"),
};

const providerFor = (key) => (Object.hasOwn(PROVIDERS, key) ? PROVIDERS[key] : null);

/** What the Settings screen shows: each provider and whether it's ready to use. */
function providerList() {
  return Object.values(PROVIDERS).map((p) => ({
    key: p.key, name: p.name, description: p.description, configured: p.isConfigured(), missing: p.missingSettings(),
  }));
}

module.exports = { providerFor, providerList, PROVIDERS };
