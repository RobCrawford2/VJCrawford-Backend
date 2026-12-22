/**
 * Telling someone when the system goes wrong, instead of errors sitting
 * unread in the host's logs.
 *
 * Set ALERT_WEBHOOK_URL on the server (Render → Environment) to an "incoming
 * webhook" link from Microsoft Teams, Slack, Google Chat or Discord, and
 * unexpected errors are posted to that channel. Without it, nothing is sent and
 * errors are only logged, as before. No client data is included: just what
 * went wrong, where, the error reference the user saw and the user's id.
 *
 * The same kind of error is posted at most once every 10 minutes (with a count
 * of repeats), and no more than 20 alerts an hour in all, so a bad day can't
 * flood the channel.
 */
const REPEAT_WINDOW_MS = 10 * 60 * 1000;
const HOURLY_CAP = 20;
const seen = new Map(); // key -> { at, repeats }
let hour = { start: Date.now(), sent: 0 };

function shouldSend(key, now = Date.now()) {
  if (now - hour.start > 60 * 60 * 1000) hour = { start: now, sent: 0 };
  const last = seen.get(key);
  if (last && now - last.at < REPEAT_WINDOW_MS) { last.repeats++; return null; }
  if (hour.sent >= HOURLY_CAP) return null;
  const repeats = last ? last.repeats : 0;
  seen.set(key, { at: now, repeats: 0 });
  if (seen.size > 500) seen.delete(seen.keys().next().value);
  hour.sent++;
  return { repeats };
}

/** Body that each chat service understands (Teams, Slack and Google Chat read `text`, Discord `content`). */
function payloadFor(url, text) {
  return /discord(app)?\.com/.test(url) ? { content: text.slice(0, 1900) } : { text };
}

/**
 * alert({ title, detail, key }) — fire and forget; never throws.
 * key groups repeats of the same problem (defaults to the title).
 */
async function alert({ title, detail = "", key }) {
  const url = process.env.ALERT_WEBHOOK_URL;
  if (!url) return false;
  const ok = shouldSend(key || title);
  if (!ok) return false;
  const where = process.env.RENDER_SERVICE_NAME || process.env.NODE_ENV || "server";
  const text = `⚠️ Crawford Case Management (${where}): ${title}`
    + (ok.repeats ? ` — and ${ok.repeats} more like it in the last 10 minutes` : "")
    + (detail ? `\n${String(detail).slice(0, 1500)}` : "");
  try {
    const res = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payloadFor(url, text)),
      signal: AbortSignal.timeout(5000),
    });
    if (!res.ok) console.error(`[alert] webhook answered ${res.status}`);
    return res.ok;
  } catch (err) {
    console.error("[alert] couldn't post the alert:", err.message);
    return false;
  }
}

/** For tests. */
function resetAlerts() { seen.clear(); hour = { start: Date.now(), sent: 0 }; }

module.exports = { alert, resetAlerts, shouldSend };
