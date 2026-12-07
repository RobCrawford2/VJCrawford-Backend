/**
 * Ordering searches through a search provider, and filing the results.
 *
 * placeOrder: sends the order, then records each search on the Searches tab
 * (ordered today, with the expected return date) and adds the fees to the
 * matter's costs, so they reach the completion statement and the bill.
 *
 * applyResults (after a status check or a notification from the provider):
 * each finished search's result document is saved to the matter's Documents
 * (in the Searches folder), the search is marked received, anything the
 * provider flagged is marked as an issue for the fee earner to review, and
 * it's all in the activity log. Safe to run again: finished searches are
 * only filed once.
 */
const { pool, query } = require("../db");
const { providerFor } = require("../integrations/searchProviders");
const { PRODUCT_BY_CODE } = require("../integrations/searchProviders/catalogue");
const { ukToday } = require("../utils/workingDays");

const round2 = (v) => Math.round(Number(v) * 100) / 100;

function logEvent(db, provider, direction, orderId, summary, payload) {
  return db.query(
    `INSERT INTO integration_events (provider, direction, order_id, summary, payload) VALUES ($1,$2,$3,$4,$5::jsonb)`,
    [provider, direction, orderId, summary, JSON.stringify(payload ?? null)]
  );
}

function providerError(message, status = 400) {
  const err = new Error(message);
  err.status = status;
  return err;
}

async function placeOrder({ user, matter, providerKey, codes }) {
  const provider = providerFor(providerKey);
  if (!provider) throw providerError("Unknown search provider.");
  if (!provider.isConfigured()) throw providerError(`${provider.name} isn't connected yet.`, 503);
  const offered = new Set(provider.products().map((p) => p.code));
  const wanted = [...new Set(codes)];
  if (!wanted.length) throw providerError("Choose at least one search.");
  const unknown = wanted.filter((c) => !offered.has(c));
  if (unknown.length) throw providerError(`${provider.name} doesn't offer: ${unknown.join(", ")}.`);

  const clients = (await query(
    `SELECT c.name, c.client_type, c.email FROM matter_clients mc JOIN clients c ON c.id = mc.client_id WHERE mc.matter_id = $1`,
    [matter.id]
  )).rows;
  const args = { matter, clients, items: wanted, reference: matter.reference };
  const request = provider.buildOrderRequest ? provider.buildOrderRequest(args) : {
    reference: matter.reference, property: { address: matter.address, titleNumber: matter.title_number || null }, searches: wanted,
  };

  let reply;
  try {
    reply = await provider.placeOrder(args);
  } catch (err) {
    await logEvent({ query }, provider.key, "out", null, `Order failed for ${matter.reference}: ${err.message}`, { request });
    throw err;
  }

  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const today = ukToday();
    const items = reply.items.map((it) => ({
      code: it.code, type: PRODUCT_BY_CODE[it.code]?.type || it.code, providerItemRef: it.providerItemRef,
      status: "ordered", cost: it.cost ?? null, vat: it.vat ?? true, expectedReturn: it.expectedReturn || null,
    }));
    const total = round2(items.reduce((t, i) => t + (Number(i.cost) || 0), 0));
    const order = (await client.query(
      `INSERT INTO search_orders (matter_id, provider, provider_order_id, status, items, request, total_cost, ordered_by)
       VALUES ($1,$2,$3,'submitted',$4::jsonb,$5::jsonb,$6,$7) RETURNING *`,
      [matter.id, provider.key, reply.providerOrderId, JSON.stringify(items), JSON.stringify(request), total, user.id]
    )).rows[0];
    for (const it of items) {
      const s = await client.query(
        `INSERT INTO searches (matter_id, type, date_ordered, expected_return, order_id, provider_ref) VALUES ($1,$2,$3,$4,$5,$6) RETURNING id`,
        [matter.id, it.type, today, it.expectedReturn, order.id, it.providerItemRef]
      );
      it.searchId = s.rows[0].id;
    }
    await client.query(`UPDATE search_orders SET items = $2::jsonb WHERE id = $1`, [order.id, JSON.stringify(items)]);
    // Fees go on the matter's costs (completion statement and bill), once each.
    const fees = items.filter((i) => i.cost !== null && i.cost !== undefined)
      .map((i) => ({ description: `Search fee: ${i.type} (${provider.name}, ${i.providerItemRef})`, amount: round2(i.cost), vat: !!i.vat }));
    if (fees.length) {
      await client.query(`UPDATE matters SET costs = COALESCE(costs, '[]'::jsonb) || $2::jsonb WHERE id = $1`, [matter.id, JSON.stringify(fees)]);
    }
    await client.query(
      `INSERT INTO activity_log (matter_id, user_id, type, text) VALUES ($1,$2,'search',$3)`,
      [matter.id, user.id, `Searches ordered through ${provider.name} (${reply.providerOrderId}): ${items.map((i) => i.type).join(", ")}${total ? ` — £${total.toFixed(2)} + VAT` : ""}`]
    );
    await logEvent(client, provider.key, "out", order.id, `Order placed: ${reply.providerOrderId}`, { request, reply: reply.raw ?? null });
    await client.query("COMMIT");
    return { ...order, items };
  } catch (err) {
    await client.query("ROLLBACK");
    throw err;
  } finally {
    client.release();
  }
}

/** Asks the provider how an order is getting on and files anything that has finished. */
async function refreshOrder(orderId, userId = null) {
  const order = (await query(`SELECT * FROM search_orders WHERE id = $1`, [orderId])).rows[0];
  if (!order) throw providerError("Order not found.", 404);
  const provider = providerFor(order.provider);
  if (!provider || !provider.isConfigured()) throw providerError(`${provider ? provider.name : order.provider} isn't connected.`, 503);

  let reply;
  try {
    reply = await provider.getOrder(order);
  } catch (err) {
    await query(`UPDATE search_orders SET last_error = $2, updated_at = now() WHERE id = $1`, [order.id, err.message]);
    await logEvent({ query }, provider.key, "in", order.id, `Status check failed: ${err.message}`, null);
    throw err;
  }

  const client = await pool.connect();
  const filed = [];
  try {
    await client.query("BEGIN");
    const locked = (await client.query(`SELECT * FROM search_orders WHERE id = $1 FOR UPDATE`, [order.id])).rows[0];
    const items = locked.items;
    const folder = (await client.query(
      `SELECT id FROM document_folders WHERE matter_id = $1 AND lower(name) = 'searches' LIMIT 1`, [order.matter_id]
    )).rows[0];
    for (const update of reply.items || []) {
      const it = items.find((i) => i.providerItemRef === update.providerItemRef);
      if (!it) continue;
      if (update.status !== "complete") {
        if (it.status !== "complete") it.status = update.status || it.status;
        continue;
      }
      if (it.status === "complete") continue; // already filed
      const received = update.completedOn || ukToday();
      let documentId = null;
      if (update.document?.data) {
        const doc = (await client.query(
          `INSERT INTO documents (matter_id, name, category, doc_date, notes, created_by, folder_id, file_name, file_mime, file_size)
           VALUES ($1,$2,'Search',$3,$4,$5,$6,$7,$8,$9) RETURNING id`,
          [order.matter_id, `${it.type} — result`, received, update.summary || null, userId, folder ? folder.id : null,
            update.document.fileName, update.document.mime, update.document.data.length]
        )).rows[0];
        await client.query(`INSERT INTO document_files (document_id, data, uploaded_by) VALUES ($1,$2,$3)`, [doc.id, update.document.data, userId]);
        documentId = doc.id;
      }
      await client.query(
        `UPDATE searches SET date_received = $2,
           issue = issue OR $3, issue_notes = CASE WHEN $3 AND (issue_notes IS NULL OR issue_notes = '') THEN $4 ELSE issue_notes END
         WHERE id = $1`,
        [it.searchId, received, !!update.issue, update.issueNotes || null]
      );
      it.status = "complete";
      it.documentId = documentId;
      it.completedOn = received;
      filed.push(it.type + (update.issue ? " (issue flagged)" : ""));
    }
    const done = items.filter((i) => i.status === "complete").length;
    const status = done === items.length ? "complete" : done ? "partly_complete" : reply.status === "failed" ? "failed" : "in_progress";
    await client.query(
      `UPDATE search_orders SET items = $2::jsonb, status = $3, last_error = NULL, updated_at = now() WHERE id = $1`,
      [order.id, JSON.stringify(items), status]
    );
    if (filed.length) {
      await client.query(
        `INSERT INTO activity_log (matter_id, user_id, type, text) VALUES ($1,$2,'search',$3)`,
        [order.matter_id, userId, `Search results received from ${provider.name} and filed: ${filed.join(", ")}`]
      );
    }
    await logEvent(client, provider.key, "in", order.id, filed.length ? `Results filed: ${filed.join(", ")}` : `Status: ${status}`, reply.raw ?? null);
    await client.query("COMMIT");
    return { status, filed };
  } catch (err) {
    await client.query("ROLLBACK");
    throw err;
  } finally {
    client.release();
  }
}

module.exports = { placeOrder, refreshOrder };
