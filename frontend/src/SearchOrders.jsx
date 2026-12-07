import React, { useEffect, useState } from "react";
import { X, Send, RefreshCw, CheckCircle2, AlertTriangle, Plug, Sparkles } from "lucide-react";
import { api } from "./api";
import { notify } from "./notify";

/**
 * Ordering searches online through the firm's search provider (InfoTrack,
 * or the demo provider for trying it out):
 *   SearchOrdering         the Searches tab's "Order searches online" button, form and orders
 *   SearchProviderSetting  Settings: which provider the firm uses, and whether it's connected
 */

const money = (v) => `£${Number(v).toLocaleString("en-GB", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const fmtDate = (d) => (d ? new Date(`${String(d).slice(0, 10)}T12:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" }) : "—");
const ORDER_STATUS = {
  submitted: ["Ordered", "setup"], in_progress: ["In progress", "progress"], partly_complete: ["Some results back", "progress"],
  complete: ["All results back", "closed"], failed: ["Failed", "issue"], cancelled: ["Cancelled", "setup"],
};

export function SearchOrdering({ matter, onChanged }) {
  const [offer, setOffer] = useState(null); // { provider, products, packs }
  const [ordering, setOrdering] = useState(false);
  const [busy, setBusy] = useState(null);
  useEffect(() => {
    let cancelled = false;
    api.getSearchProvider().then((o) => { if (!cancelled) setOffer(o); }).catch(() => {});
    return () => { cancelled = true; };
  }, []);
  const orders = matter.searchOrders || [];
  const provider = offer?.provider;

  async function act(order, fn, okMessage) {
    setBusy(order.id);
    try {
      const r = await fn();
      await onChanged();
      notify(r.filed?.length ? `Results filed: ${r.filed.join(", ")}` : okMessage, r.filed?.length ? "success" : "info");
    } catch (err) {
      notify(err.message || "Couldn't reach the search provider.");
    } finally {
      setBusy(null);
    }
  }

  if (!provider && !orders.length) return null;
  return (
    <div className="ac-search-orders">
      {provider && (
        <div className="ac-search-orders-head">
          <span><Plug size={12} /> Online ordering: <strong>{provider.name}</strong>{!provider.configured && " — not connected yet"}</span>
          <button className="ac-addbtn" disabled={!provider.configured} onClick={() => setOrdering(true)}
            title={provider.configured ? "Order searches through the provider" : `Still needed: ${provider.missing.join("; ")}`}>
            <Send size={13} /> Order searches online
          </button>
        </div>
      )}
      {orders.map((o) => {
        const [label, cls] = ORDER_STATUS[o.status] || [o.status, "setup"];
        return (
          <div key={o.id} className="ac-search-order">
            <div className="ac-search-order-top">
              <div>
                <strong>{o.provider_name}</strong> order {o.provider_order_id}
                <div className="ac-muted small">Ordered {fmtDate(o.ordered_at)}{o.ordered_by_name ? ` by ${o.ordered_by_name}` : ""}{Number(o.total_cost) ? ` · ${money(o.total_cost)} + VAT` : ""}</div>
              </div>
              <span className={`ac-pill ac-pill--${cls}`}>{label}</span>
            </div>
            <div className="ac-search-order-items">
              {o.items.map((it) => (
                <span key={it.providerItemRef} className={`ac-search-order-item ${it.status === "complete" ? "done" : ""}`}>
                  {it.status === "complete" ? <CheckCircle2 size={12} /> : null} {it.type}
                </span>
              ))}
            </div>
            {o.last_error && <div className="ac-muted small" style={{ color: "#8a3b1f" }}><AlertTriangle size={11} /> {o.last_error}</div>}
            {o.status !== "complete" && (
              <div style={{ display: "flex", gap: 8, marginTop: 8, flexWrap: "wrap" }}>
                <button className="ac-tablebtn" disabled={busy === o.id} onClick={() => act(o, () => api.refreshSearchOrder(matter.id, o.id), "No new results yet.")}>
                  <RefreshCw size={11} /> {busy === o.id ? "Checking…" : "Check for results"}
                </button>
                {o.provider === "demo" && (
                  <button className="ac-tablebtn" disabled={busy === o.id} onClick={() => act(o, () => api.simulateSearchOrder(matter.id, o.id), "Done.")}
                    title="Demo only: pretend the results have come back">
                    <Sparkles size={11} /> Simulate results arriving
                  </button>
                )}
              </div>
            )}
          </div>
        );
      })}
      {ordering && provider?.configured && (
        <OrderSearchesForm matter={matter} offer={offer} onClose={() => setOrdering(false)}
          onOrdered={async () => { setOrdering(false); await onChanged(); }} />
      )}
    </div>
  );
}

function OrderSearchesForm({ matter, offer, onClose, onOrdered }) {
  const already = new Set(matter.searches.map((s) => s.type));
  const pack = offer.packs[0];
  const [chosen, setChosen] = useState(() => new Set((pack?.codes || []).filter((c) => !already.has(offer.products.find((p) => p.code === c)?.type))));
  const [busy, setBusy] = useState(false);
  const toggle = (code) => setChosen((prev) => { const next = new Set(prev); next.has(code) ? next.delete(code) : next.add(code); return next; });
  const total = offer.products.filter((p) => chosen.has(p.code)).reduce((t, p) => t + (Number(p.price) || 0), 0);
  const missing = [!matter.property?.titleNumber && "title number", !matter.property?.tenure && "tenure"].filter(Boolean);

  async function submit(e) {
    e.preventDefault();
    setBusy(true);
    try {
      const order = await api.orderSearches(matter.id, [...chosen]);
      notify(`Ordered through ${offer.provider.name} (${order.provider_order_id}). The searches are on the list as ordered.`, "success");
      await onOrdered();
    } catch (err) {
      notify(err.message || "Couldn't place the order.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="ac-overlay center" onClick={onClose}>
      <form className="ac-modal wide" onClick={(e) => e.stopPropagation()} onSubmit={submit}>
        <div className="ac-modal-head">
          <h2>Order searches — {offer.provider.name}</h2>
          <button type="button" className="ac-iconbtn" onClick={onClose}><X size={18} /></button>
        </div>
        <div className="ac-card" style={{ marginBottom: 12 }}>
          <div className="ac-kv"><span className="k">Property</span><span className="v" style={{ textAlign: "right" }}>{matter.address}</span></div>
          <div className="ac-kv"><span className="k">Title number</span><span className="v">{matter.property?.titleNumber || "—"}</span></div>
          <div className="ac-kv"><span className="k">Tenure</span><span className="v">{matter.property?.tenure || "—"}</span></div>
          <div className="ac-kv"><span className="k">Our reference</span><span className="v mono">{matter.reference}</span></div>
          {missing.length > 0 && <p className="ac-muted small" style={{ marginBottom: 0 }}>Not on the file yet: {missing.join(", ")} — add them under Property &amp; title if the provider needs them.</p>}
        </div>
        {pack && (
          <button type="button" className="ac-tablebtn" style={{ marginBottom: 10 }} onClick={() => setChosen(new Set(pack.codes))}>{pack.label}</button>
        )}
        <div className="ac-order-list">
          {offer.products.map((p) => (
            <label key={p.code} className="ac-check" style={{ margin: "6px 0" }}>
              <input type="checkbox" checked={chosen.has(p.code)} onChange={() => toggle(p.code)} />
              <span style={{ flex: 1 }}>{p.type}{already.has(p.type) && <span className="ac-muted small"> — already on the file</span>}</span>
              <span className="ac-muted small">{p.price !== null && p.price !== undefined ? `${money(p.price)}${p.vat ? " + VAT" : ""}` : ""} · ~{p.days} days</span>
            </label>
          ))}
        </div>
        <div className="ac-kv" style={{ marginTop: 10 }}><span className="k">Total</span><span className="v" style={{ fontWeight: 700 }}>{money(total)} + VAT</span></div>
        <p className="ac-muted small">The fees are added to the matter's costs (completion statement and bill). Results are filed in Documents → Searches as they come back.</p>
        <button className="ac-submit" type="submit" disabled={busy || !chosen.size}><Send size={14} /> {busy ? "Ordering…" : `Order ${chosen.size} search${chosen.size === 1 ? "" : "es"}`}</button>
      </form>
    </div>
  );
}

/** Settings card: which provider the firm orders searches through. */
export function SearchProviderSetting({ isAdmin, current, providers, onSaved }) {
  const [busy, setBusy] = useState(false);
  async function choose(key) {
    setBusy(true);
    try {
      const saved = await api.updateFirmSettings({ searchProvider: key });
      onSaved(saved.search_provider || null);
      notify(key ? "Search provider saved." : "Online ordering switched off.", "success");
    } catch (err) {
      notify(err.message || "Couldn't save that.");
    } finally {
      setBusy(false);
    }
  }
  const options = [{ key: null, name: "None — searches are ordered outside the system", configured: true, missing: [] }, ...(providers || [])];
  return (
    <div className="ac-card">
      <h3><Plug size={12} /> Search provider</h3>
      <p style={{ fontSize: 12.5, color: "var(--ink-soft)", marginTop: 0 }}>
        Order searches from a conveyancing file's Searches tab; results are filed on the matter automatically.
      </p>
      {options.map((p) => (
        <label key={p.key || "none"} className="ac-check" style={{ alignItems: "flex-start", margin: "8px 0" }}>
          <input type="radio" name="search-provider" checked={(current || null) === p.key} disabled={!isAdmin || busy} onChange={() => choose(p.key)} />
          <span>
            <strong style={{ fontWeight: 600 }}>{p.name}</strong>
            {p.description && <span className="ac-muted small"> — {p.description}</span>}
            {p.key && !p.configured && (
              <span className="ac-muted small" style={{ display: "block", color: "#8a3b1f" }}>Not connected yet — still needed: {p.missing.join("; ")}</span>
            )}
          </span>
        </label>
      ))}
      {!isAdmin && <p style={{ fontSize: 11.5, color: "var(--slate)", marginBottom: 0 }}>Only an admin can change this.</p>}
    </div>
  );
}

