/**
 * InfoTrack connector — ready to finish once InfoTrack provides its API
 * documentation and test (sandbox) logins.
 *
 * Done already:
 *   - the details sent with an order, taken from the matter (buildOrderRequest)
 *   - the settings it needs, read from environment variables on the server
 *     (never stored in the code or the database):
 *       INFOTRACK_API_URL         base address of InfoTrack's API (sandbox first, then live)
 *       INFOTRACK_CLIENT_ID       login / client id InfoTrack issues
 *       INFOTRACK_CLIENT_SECRET   password / secret InfoTrack issues
 *       INFOTRACK_WEBHOOK_SECRET  shared secret for checking result notifications, if InfoTrack uses one
 *   - logging of every call to and from InfoTrack (integration_events)
 *   - everything after the provider: filing results, marking searches
 *     received, adding fees (src/services/searchOrders.js)
 *
 * To finish from InfoTrack's documentation (each marked "TO COMPLETE"):
 *   1. how to log in (authHeaders)
 *   2. the order endpoint and field names (toInfoTrackOrder, placeOrder)
 *   3. checking an order's status and fetching result documents (getOrder)
 *   4. result notifications, if offered (handleWebhook)
 *   5. InfoTrack's product codes for each of our searches (INFOTRACK_PRODUCTS)
 * then set CONNECTION_FINISHED to true. Until then this provider shows as
 * "not connected yet" and nothing can be ordered through it.
 */
const crypto = require("crypto");
const { PRODUCTS } = require("./catalogue");

const CONNECTION_FINISHED = false;

const SETTINGS = ["INFOTRACK_API_URL", "INFOTRACK_CLIENT_ID", "INFOTRACK_CLIENT_SECRET"];

/** TO COMPLETE (5): InfoTrack's product code for each of our searches, e.g. LA: "<code from InfoTrack>". */
const INFOTRACK_PRODUCTS = Object.fromEntries(PRODUCTS.map((p) => [p.code, null]));

function notConnected(step) {
  const err = new Error(`The InfoTrack connection isn't finished yet (${step}). It needs InfoTrack's API documentation and logins.`);
  err.status = 503;
  throw err;
}

/**
 * Everything we hold that a search provider usually needs, in plain terms.
 * The field names InfoTrack expects are mapped from this in toInfoTrackOrder.
 */
function buildOrderRequest({ matter, clients = [], items, reference }) {
  const postcode = (String(matter.address || "").match(/\b([A-Z]{1,2}\d[A-Z\d]?)\s*(\d[A-Z]{2})\b/i) || []).slice(1).join(" ").toUpperCase() || null;
  return {
    reference: reference || matter.reference,
    matterType: matter.type,
    property: {
      address: matter.address,
      postcode,
      titleNumber: matter.title_number || null,
      tenure: matter.tenure || null,
    },
    clients: clients.map((c) => ({ name: c.name, type: c.client_type, email: c.email || null })),
    feeEarner: matter.fee_earner_name || null,
    searches: items,
  };
}

/** TO COMPLETE (2): turn our request into InfoTrack's order format. */
function toInfoTrackOrder(request) {
  const missingCodes = request.searches.filter((code) => !INFOTRACK_PRODUCTS[code]);
  if (missingCodes.length) notConnected(`product codes not mapped: ${missingCodes.join(", ")}`);
  return notConnected("order format");
}

/** TO COMPLETE (1): the headers InfoTrack needs on each request (API key, OAuth token…). */
async function authHeaders() {
  return notConnected("logging in");
}

/** Calls InfoTrack's API. Uses the authHeaders above once completed. */
async function call(method, path, body) {
  const headers = { "Content-Type": "application/json", ...(await authHeaders()) };
  const res = await fetch(`${process.env.INFOTRACK_API_URL.replace(/\/$/, "")}${path}`, { method, headers, body: body ? JSON.stringify(body) : undefined });
  const text = await res.text();
  if (!res.ok) {
    const err = new Error(`InfoTrack replied ${res.status}: ${text.slice(0, 300)}`);
    err.status = 502;
    throw err;
  }
  return text ? JSON.parse(text) : null;
}

module.exports = {
  key: "infotrack",
  name: "InfoTrack",
  description: "Order searches through the firm's InfoTrack account; results are filed on the matter automatically.",
  isConfigured: () => CONNECTION_FINISHED && SETTINGS.every((k) => process.env[k]),
  missingSettings: () => [
    ...SETTINGS.filter((k) => !process.env[k]),
    ...(CONNECTION_FINISHED ? [] : ["connection to finish from InfoTrack's API documentation"]),
  ],
  products: () => PRODUCTS.filter((p) => INFOTRACK_PRODUCTS[p.code]).map((p) => ({ ...p, price: null, vat: true })),
  buildOrderRequest,

  async placeOrder(args) {
    const request = buildOrderRequest(args);
    const body = toInfoTrackOrder(request);
    // TO COMPLETE (2): the order endpoint, and reading InfoTrack's order id, item refs, dates and prices from its reply.
    const reply = await call("POST", "/TO-COMPLETE/orders", body);
    return notConnected("reading the order reply") || { providerOrderId: null, items: [], raw: reply };
  },

  async getOrder(order) {
    // TO COMPLETE (3): fetch the order's status and each search's result; download result documents
    // and return them as { fileName, mime, data: Buffer }.
    const reply = await call("GET", `/TO-COMPLETE/orders/${encodeURIComponent(order.provider_order_id)}`);
    return notConnected("reading the order status") || { status: "in_progress", items: [], raw: reply };
  },

  /**
   * TO COMPLETE (4): result notifications. The signature check below assumes an
   * HMAC-SHA256 of the raw body with INFOTRACK_WEBHOOK_SECRET in an
   * "X-Signature" header — replace it with whatever InfoTrack specifies.
   */
  async handleWebhook(req) {
    if (!CONNECTION_FINISHED) notConnected("result notifications");
    const secret = process.env.INFOTRACK_WEBHOOK_SECRET;
    const given = String(req.get("X-Signature") || "");
    const expected = secret ? crypto.createHmac("sha256", secret).update(req.rawBody || "").digest("hex") : "";
    if (!secret || given.length !== expected.length || !crypto.timingSafeEqual(Buffer.from(given), Buffer.from(expected))) {
      const err = new Error("Notification signature didn't match.");
      err.status = 401;
      throw err;
    }
    return { providerOrderId: req.body?.TO_COMPLETE_orderId };
  },
};
