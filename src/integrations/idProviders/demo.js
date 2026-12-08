/**
 * Demo e-ID provider: behaves like a real one so the firm can try the whole
 * process. "Send ID check" gives a pretend link; "Simulate the client
 * completing it" makes the result come back with a PDF report.
 */
const crypto = require("crypto");
const { simplePdf } = require("../../utils/simplePdf");
const { ukToday } = require("../../utils/dates");

module.exports = {
  key: "demo",
  name: "Demo ID provider",
  description: "For trying it out: no real checks, results are made up",
  isConfigured: () => true,
  missingSettings: () => [],

  async requestCheck({ client }) {
    const providerRef = `DEMO-ID-${crypto.randomBytes(4).toString("hex").toUpperCase()}`;
    return { providerRef, link: `https://example.invalid/verify/${providerRef}`, state: { sentTo: client.email || client.phone || null } };
  },

  async getCheck(row) {
    if (!row.provider_state?.completed) return { status: "pending" };
    const verifiedOn = row.provider_state.completedOn || ukToday();
    const result = {
      identityVerified: true,
      addressVerified: true,
      screening: "clear",
      pep: false,
      sourceOfFunds: "Savings and mortgage (bank statements reviewed by the demo provider)",
      sourceOfWealth: "Employment income",
      method: "Electronic ID check",
      verifiedOn,
      summary: "Passport verified with liveness check; address matched; no sanctions or PEP matches.",
    };
    const report = {
      fileName: `ID report ${row.provider_ref}.pdf`,
      mime: "application/pdf",
      data: simplePdf([
        "Demo ID provider - identity report (NOT A REAL CHECK)",
        `Reference: ${row.provider_ref}`,
        `Client: ${row.client_name || ""}`,
        `Completed: ${verifiedOn}`,
        "Identity: passport verified, liveness check passed",
        "Address: matched to credit reference data",
        "Sanctions & PEP screening: no matches",
        `Source of funds: ${result.sourceOfFunds}`,
      ]),
    };
    return { status: "complete", result, report };
  },

  /** Demo only: pretend the client has completed the check. */
  simulate(row) {
    return { ...row.provider_state, completed: true, completedOn: ukToday() };
  },

  async handleWebhook() {
    const err = new Error("The demo provider doesn't send notifications.");
    err.status = 404;
    throw err;
  },
};
