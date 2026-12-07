/**
 * The demo search provider: behaves like an online search provider so the
 * whole flow — ordering from the Searches tab, results coming back, result
 * documents filed, fees added — can be tried without a real account.
 * Nothing is ordered from anyone. Results "arrive" when someone presses
 * "Simulate results" on the order (or a test calls simulateResults).
 */
const { PRODUCTS, PRODUCT_BY_CODE } = require("./catalogue");
const { simplePdf } = require("../../utils/simplePdf");
const { addDays, ukToday } = require("../../utils/workingDays");

// Made-up prices for the demo only (ex VAT).
const DEMO_PRICES = { LA: 180, DW: 75, ENV: 45, COAL: 40, CHANCEL: 20, FLOOD: 30, HIGHWAYS: 60, COMMONS: 25, TIN: 40, BRINE: 35, LIMESTONE: 35 };

// What the demo results say: the environmental search comes back with something to look at.
const FINDINGS = {
  ENV: { summary: "Moderate flood risk (surface water); no contaminated land designation.", issue: true, issueNotes: "Demo result: moderate surface water flood risk — check insurance and the lender's requirements." },
};

module.exports = {
  key: "demo",
  name: "Demo search provider",
  description: "For trying out online ordering — nothing is really ordered and results are made up.",
  isConfigured: () => true,
  missingSettings: () => [],
  products: () => PRODUCTS.map((p) => ({ ...p, price: DEMO_PRICES[p.code] ?? 50, vat: true })),

  async placeOrder({ matter, items }) {
    const providerOrderId = `DEMO-${Date.now().toString(36).toUpperCase()}`;
    return {
      providerOrderId,
      items: items.map((code, i) => ({
        code,
        providerItemRef: `${providerOrderId}-${i + 1}`,
        expectedReturn: addDays(ukToday(), PRODUCT_BY_CODE[code]?.days ?? 7),
        cost: DEMO_PRICES[code] ?? 50,
        vat: true,
      })),
      raw: { demo: true, matter: matter.reference },
    };
  },

  async getOrder(order) {
    const ready = !!order.provider_state?.resultsReady;
    const items = order.items.map((it) => {
      if (!ready) return { providerItemRef: it.providerItemRef, status: "in_progress" };
      const finding = FINDINGS[it.code] || { summary: "No adverse entries revealed." };
      return {
        providerItemRef: it.providerItemRef,
        status: "complete",
        completedOn: ukToday(),
        summary: finding.summary,
        issue: !!finding.issue,
        issueNotes: finding.issueNotes || null,
        document: {
          fileName: `${it.type} - ${order.provider_order_id}.pdf`,
          mime: "application/pdf",
          data: simplePdf([
            { text: "DEMO SEARCH RESULT — NOT A REAL SEARCH", size: 9 },
            { text: it.type, size: 18, bold: true },
            `Order ${order.provider_order_id}, item ${it.providerItemRef}`,
            `Property: ${order.request?.property?.address || ""}`,
            `Our reference: ${order.request?.reference || ""}`,
            `Result date: ${ukToday()}`,
            "",
            { text: "Summary", bold: true },
            finding.summary,
          ]),
        },
      };
    });
    return { status: ready ? "complete" : "in_progress", items, raw: { demo: true, ready } };
  },

  /** Demo only: make the results "arrive" on the next check. */
  simulateResults: (order) => ({ ...order.provider_state, resultsReady: true }),

  async handleWebhook() {
    const err = new Error("The demo provider doesn't send notifications.");
    err.status = 404;
    throw err;
  },
};
