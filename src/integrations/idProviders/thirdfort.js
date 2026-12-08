/**
 * Thirdfort connector — ready to finish once the firm has a Thirdfort account,
 * its API documentation and test (sandbox) logins. Other e-ID providers
 * (Credas, InfoTrack ID and so on) can be added the same way.
 *
 * Done already:
 *   - the details sent with a request, taken from the client and matter (buildRequest)
 *   - the settings it needs, read from environment variables on the server
 *     (never stored in the code or the database):
 *       THIRDFORT_API_URL         base address of the API (sandbox first, then live)
 *       THIRDFORT_API_KEY         key / token issued by the provider
 *       THIRDFORT_WEBHOOK_SECRET  shared secret for checking result notifications
 *   - everything after the provider: filing the report on the file, recording
 *     the result, the fee earner's sign-off and re-check dates (src/services/cdd.js)
 *
 * To finish from the provider's documentation (each marked "TO COMPLETE"):
 *   1. how to log in (authHeaders)
 *   2. creating a check and sending the client the link (requestCheck)
 *   3. reading the result and downloading the report (getCheck)
 *   4. result notifications (handleWebhook)
 * then set CONNECTION_FINISHED to true. Until then it shows as "not connected yet".
 */
const CONNECTION_FINISHED = false;
const SETTINGS = ["THIRDFORT_API_URL", "THIRDFORT_API_KEY"];

function notConnected(step) {
  const err = new Error(`The Thirdfort connection isn't finished yet (${step}). It needs Thirdfort's API documentation and logins.`);
  err.status = 503;
  throw err;
}

/** What we send: who to check, how to reach them, and which file it's for. */
function buildRequest({ client, matter, firm, user }) {
  return {
    reference: matter ? matter.reference : null,
    client: {
      name: client.name,
      type: client.client_type,
      dateOfBirth: client.date_of_birth || null,
      email: client.email || null,
      phone: client.phone || null,
      address: client.address || null,
      companyNumber: client.company_number || null,
    },
    transaction: matter ? { type: matter.type, property: matter.address || null } : null,
    requestedBy: { name: user.name, firm: firm.name },
    // Checks wanted: identity with liveness, address, sanctions & PEP, source of funds questionnaire.
    checks: ["identity", "address", "screening", ...(matter && matter.type === "Purchase" ? ["source_of_funds"] : [])],
  };
}

module.exports = {
  key: "thirdfort",
  name: "Thirdfort",
  description: "Client verifies on the Thirdfort app; results and report come back to the file",
  buildRequest,
  isConfigured: () => CONNECTION_FINISHED && SETTINGS.every((s) => process.env[s]),
  missingSettings: () => [
    ...(CONNECTION_FINISHED ? [] : ["the connection to be finished from Thirdfort's API documentation"]),
    ...SETTINGS.filter((s) => !process.env[s]).map((s) => `${s} on the server`),
  ],
  async requestCheck() { return notConnected("sending a check"); },  // TO COMPLETE (1, 2)
  async getCheck() { return notConnected("reading a result"); },     // TO COMPLETE (3)
  async handleWebhook() { return notConnected("notifications"); },   // TO COMPLETE (4)
};
