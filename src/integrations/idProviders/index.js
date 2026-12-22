/**
 * Electronic ID (e-ID) providers: the client is sent a link, verifies their
 * identity on their phone, and the result comes back to the file. Each
 * provider module has the same shape:
 *
 *   key, name, description
 *   isConfigured()                    → whether it can be used yet
 *   missingSettings()                 → what's still needed (shown in Settings)
 *   requestCheck({ client, matter, firm, user })
 *       → { providerRef, link?, state? }      sends the client the request
 *   getCheck(row)                     → { status: "pending" | "complete" | "failed",
 *                                         result?: { identityVerified, addressVerified, screening ("clear" | "match_reviewed"),
 *                                                    pep, sourceOfFunds, sourceOfWealth, method, verifiedOn, summary },
 *                                         report?: { fileName, mime, data (Buffer) }, error? }
 *   handleWebhook(req)                → { providerRef } for the check to refresh (or throws with .status)
 */
const demo = require("./demo");
const thirdfort = require("./thirdfort");

const PROVIDERS = { demo, thirdfort };

const providerFor = (key) => (key && Object.hasOwn(PROVIDERS, key) ? PROVIDERS[key] : null);

function providerList() {
  return Object.values(PROVIDERS).map((p) => ({
    key: p.key, name: p.name, description: p.description, configured: p.isConfigured(), missing: p.missingSettings(),
  }));
}

module.exports = { PROVIDERS, providerFor, providerList };
