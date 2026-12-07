/**
 * Ordering searches through the firm's search provider (Settings → Search provider).
 *
 *   GET  /search-orders/provider                     the firm's provider, whether it's connected, what it offers
 *   POST /matters/:id/search-orders                  order { codes: ["LA", "DW", …] }
 *   POST /matters/:id/search-orders/:orderId/refresh ask the provider for results now
 *   POST /matters/:id/search-orders/:orderId/simulate   demo provider only: make the results "arrive"
 *   POST /integrations/:provider/webhook             the provider tells us results are ready (no login;
 *                                                    the provider module checks the request is genuine)
 *
 * The matter detail carries its orders (searchOrders) for the Searches tab.
 */
const express = require("express");
const { query } = require("../db");
const asyncHandler = require("../utils/asyncHandler");
const { requireAuth } = require("../middleware/auth");
const { matterVisibilityClause } = require("../utils/permissions");
const { providerFor, providerList } = require("../integrations/searchProviders");
const { PACKS } = require("../integrations/searchProviders/catalogue");
const { placeOrder, refreshOrder } = require("../services/searchOrders");

async function firmProvider(firmId) {
  const key = (await query(`SELECT search_provider FROM firms WHERE id = $1`, [firmId])).rows[0]?.search_provider || null;
  return key ? providerFor(key) : null;
}

const firmRouter = express.Router();
firmRouter.use(requireAuth);
firmRouter.get(
  "/provider",
  asyncHandler(async (req, res) => {
    const p = await firmProvider(req.user.firmId);
    if (!p) return res.json({ provider: null });
    const configured = p.isConfigured();
    res.json({
      provider: { key: p.key, name: p.name, configured, missing: configured ? [] : p.missingSettings() },
      products: configured ? p.products() : [],
      packs: PACKS,
    });
  })
);

const matterRouter = express.Router();
matterRouter.use(requireAuth);

async function visibleConveyancingMatter(req, res) {
  const v = matterVisibilityClause(req.user, 3);
  const m = (await query(
    `SELECT m.*, fe.name AS fee_earner_name FROM matters m LEFT JOIN users fe ON fe.id = m.fee_earner_id
     WHERE m.id = $1 AND m.firm_id = $2 ${v.clause}`,
    [req.params.id, req.user.firmId, ...v.params]
  )).rows[0];
  if (!m) {
    res.status(404).json({ error: "Matter not found." });
    return null;
  }
  if (m.department !== "conveyancing") {
    res.status(400).json({ error: "Searches are ordered on conveyancing matters." });
    return null;
  }
  return m;
}

async function orderOnMatter(req, res) {
  const o = (await query(`SELECT * FROM search_orders WHERE id = $1 AND matter_id = $2`, [req.params.orderId, req.params.id])).rows[0];
  if (!o) res.status(404).json({ error: "Order not found." });
  return o || null;
}

const sendError = (res, err) => res.status(err.status && err.status < 600 ? err.status : 500).json({ error: err.message });

matterRouter.post(
  "/:id/search-orders",
  asyncHandler(async (req, res) => {
    const m = await visibleConveyancingMatter(req, res);
    if (!m) return;
    const p = await firmProvider(req.user.firmId);
    if (!p) return res.status(400).json({ error: "No search provider is set up — an admin chooses one in Settings." });
    const codes = Array.isArray(req.body.codes) ? req.body.codes.filter((c) => typeof c === "string") : [];
    try {
      res.status(201).json(await placeOrder({ user: req.user, matter: m, providerKey: p.key, codes }));
    } catch (err) {
      if (err.status) return sendError(res, err);
      throw err;
    }
  })
);

matterRouter.post(
  "/:id/search-orders/:orderId/refresh",
  asyncHandler(async (req, res) => {
    if (!(await visibleConveyancingMatter(req, res))) return;
    const o = await orderOnMatter(req, res);
    if (!o) return;
    try {
      res.json(await refreshOrder(o.id, req.user.id));
    } catch (err) {
      if (err.status) return sendError(res, err);
      throw err;
    }
  })
);

matterRouter.post(
  "/:id/search-orders/:orderId/simulate",
  asyncHandler(async (req, res) => {
    if (!(await visibleConveyancingMatter(req, res))) return;
    const o = await orderOnMatter(req, res);
    if (!o) return;
    const p = providerFor(o.provider);
    if (!p || !p.simulateResults) return res.status(400).json({ error: "Only demo orders can be simulated." });
    await query(`UPDATE search_orders SET provider_state = $2::jsonb WHERE id = $1`, [o.id, JSON.stringify(p.simulateResults(o))]);
    res.json(await refreshOrder(o.id, req.user.id));
  })
);

/** Notifications from a provider: no login, the provider module checks it's genuine. */
const webhookRouter = express.Router();
webhookRouter.post(
  "/:provider/webhook",
  asyncHandler(async (req, res) => {
    const p = providerFor(req.params.provider);
    if (!p) return res.status(404).json({ error: "Unknown provider." });
    let ref;
    try {
      ({ providerOrderId: ref } = await p.handleWebhook(req));
    } catch (err) {
      return sendError(res, err);
    }
    const o = ref && (await query(`SELECT id FROM search_orders WHERE provider = $1 AND provider_order_id = $2`, [p.key, String(ref)])).rows[0];
    if (!o) return res.status(404).json({ error: "No matching order." });
    try {
      await refreshOrder(o.id, null);
    } catch (err) {
      if (err.status) return sendError(res, err);
      throw err;
    }
    res.json({ ok: true });
  })
);

/** A matter's orders, newest first (for the matter detail). */
async function searchOrdersFor(matterId) {
  return (await query(
    `SELECT o.id, o.provider, o.provider_order_id, o.status, o.items, o.total_cost, o.last_error, o.ordered_at, o.updated_at, u.name AS ordered_by_name
     FROM search_orders o LEFT JOIN users u ON u.id = o.ordered_by WHERE o.matter_id = $1 ORDER BY o.ordered_at DESC`,
    [matterId]
  )).rows.map((o) => ({ ...o, provider_name: providerFor(o.provider)?.name || o.provider }));
}

module.exports = { firmRouter, matterRouter, webhookRouter, searchOrdersFor, providerList };
