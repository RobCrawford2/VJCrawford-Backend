// Load test: simulated staff using Crawford Case Management at the same time.
//
//   node loadtest.js <users> <seconds> <think-seconds> [label] [loginRampSeconds]
//
// Each simulated person logs in (same calls the real screens make), then repeats
// realistic actions with a random pause averaging <think-seconds> between them.
// Timings are per action as the person would feel it (all the calls the screen
// makes for it), plus per server call.
const BASE = process.env.BASE || "http://127.0.0.1:4100";
const [USERS = 300, SECONDS = 120, THINK = 15, LABEL = "run", RAMP = 60] = process.argv.slice(2).map((v, i) => (i === 3 ? v : Number(v)));
const PASSWORD = "password123";

// The firm: 20 supervisors, 150 fee earners, 129 support staff (+ the 10 demo staff).
const staff = [
  ...Array.from({ length: 150 }, (_, i) => ({ email: `fe${i + 1}@vjcrawfordlaw.co.uk`, role: "fee_earner" })),
  ...Array.from({ length: 129 }, (_, i) => ({ email: `sp${i + 1}@vjcrawfordlaw.co.uk`, role: "support" })),
  ...Array.from({ length: 20 }, (_, i) => ({ email: `sup${i + 1}@vjcrawfordlaw.co.uk`, role: "supervisor" })),
  { email: "david@vjcrawfordlaw.co.uk", role: "admin" },
];

const stats = new Map(); // name -> { ms: [], errors: 0, codes: {} }
const record = (name, ms, ok, code) => {
  let s = stats.get(name);
  if (!s) stats.set(name, (s = { ms: [], errors: 0, codes: {} }));
  s.ms.push(ms);
  if (!ok) { s.errors++; s.codes[code] = (s.codes[code] || 0) + 1; }
};
let stopping = false;

async function call(token, method, path, body, label) {
  const t = performance.now();
  let status = 0;
  try {
    const res = await fetch(BASE + path, {
      method,
      headers: { "Content-Type": "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {}) },
      body: body ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(30000),
    });
    status = res.status;
    const data = res.status === 204 ? null : await res.json().catch(() => null);
    record("call " + (label || method + " " + path.split("?")[0].replace(/[0-9a-f-]{36}/g, ":id")), performance.now() - t, res.ok, status);
    if (!res.ok) throw Object.assign(new Error(`${status} ${path}`), { status, data });
    return data;
  } catch (err) {
    if (!err.status) record("call " + (label || method + " " + path.split("?")[0].replace(/[0-9a-f-]{36}/g, ":id")), performance.now() - t, false, err.name === "TimeoutError" ? "timeout" : "network");
    throw err;
  }
}

/** An action as the person feels it: all its calls, timed together. */
async function action(name, fn) {
  const t = performance.now();
  try { await fn(); record(name, performance.now() - t, true); }
  catch (err) { record(name, performance.now() - t, false, err.status || "err"); }
}

const pick = (a) => a[Math.floor(Math.random() * a.length)];
const think = () => new Promise((r) => setTimeout(r, -Math.log(1 - Math.random()) * THINK * 1000));
const today = new Date().toISOString().slice(0, 10);

async function homeScreen(u) {
  await Promise.all([
    call(u.token, "GET", "/matters?showClosed=false&limit=20&offset=0").then((d) => { if (d?.matters?.length) u.matters = d.matters.map((m) => m.id); }),
    call(u.token, "GET", "/tasks?mine=true"),
    call(u.token, "GET", "/deadlines?days=14"),
    call(u.token, "GET", "/matters/upcoming?days=7"),
  ]);
}
async function afterSave(u, id) {
  await Promise.all([call(u.token, "GET", `/matters/${id}`), call(u.token, "GET", "/matters?showClosed=false&limit=20&offset=0")]);
  call(u.token, "GET", "/tasks?mine=true").catch(() => {});
}

async function person(p, startDelay) {
  await new Promise((r) => setTimeout(r, startDelay));
  const u = { ...p, matters: [] };
  await action("1. log in (whole start screen)", async () => {
    const login = await call(null, "POST", "/auth/login", { email: p.email, password: PASSWORD });
    u.token = login.token;
    await Promise.all([
      call(u.token, "GET", "/auth/me"), call(u.token, "GET", "/settings"), call(u.token, "GET", "/users"),
      call(u.token, "GET", "/matters/sign-offs/pending"), call(u.token, "GET", "/compliance/reviews-due?mine=true"),
      homeScreen(u),
    ]);
  });
  if (!u.token) return;
  while (!stopping) {
    await think();
    if (stopping) break;
    const id = u.matters.length ? pick(u.matters) : null;
    const r = Math.random();
    if (!id || r < 0.08) {
      await action("2. home screen refresh", () => homeScreen(u));
    } else if (r < 0.40) {
      await action("3. open a file", async () => {
        await call(u.token, "GET", `/matters/${id}`);
        if (Math.random() < 0.3) await call(u.token, "GET", `/matters/${id}/billing`);
      });
    } else if (r < 0.52) {
      await action("4. search / page through files", async () => {
        if (Math.random() < 0.5) await call(u.token, "GET", `/matters?showClosed=false&limit=20&offset=0&q=${pick(["Smith", "Leeds", "Patel", "Mill Road", "Khan", "CV-2026"])}`, null, "GET /matters (search)");
        else await call(u.token, "GET", `/matters?showClosed=${Math.random() < 0.3}&limit=20&offset=${20 * Math.floor(Math.random() * 3)}`, null, "GET /matters (page)");
      });
    } else if (r < 0.64) {
      await action("5. add a file note", async () => { await call(u.token, "POST", `/matters/${id}/notes`, { text: "Spoke to client, all in hand." }); await afterSave(u, id); });
    } else if (r < 0.78) {
      await action("6. record time", async () => {
        await call(u.token, "POST", `/matters/${id}/time`, { workDate: today, minutes: 6 * (1 + Math.floor(Math.random() * 10)), activity: "Drafting", description: "Load test" });
        await afterSave(u, id);
      });
    } else if (r < 0.85) {
      await action("7. add a task", async () => { await call(u.token, "POST", `/matters/${id}/tasks`, { description: "Chase reply" }); await afterSave(u, id); });
    } else if (r < 0.91) {
      await action("8. complete a task", async () => {
        const d = await call(u.token, "GET", `/matters/${id}`);
        const t = (d.tasks || []).find((x) => x.status === "Open");
        if (t) { await call(u.token, "PATCH", `/matters/${id}/tasks/${t.id}/complete`); await afterSave(u, id); }
      });
    } else if (r < 0.96) {
      await action("9. edit file details", async () => {
        const d = await call(u.token, "GET", `/matters/${id}`);
        const notes = `Updated ${Date.now()}`;
        try { await call(u.token, "PATCH", `/matters/${id}`, { notes, expected: { notes: d.notes } }); }
        catch (e) { if (e.status !== 409) throw e; } // someone else got there first: the clash warning, not a failure
        await afterSave(u, id);
      });
    } else if (u.role === "supervisor" || u.role === "admin") {
      await action("10. department summary", () => call(u.token, "GET", `/reports/department?period=${pick(["month", "quarter", "year"])}`));
    } else {
      await action("11. my timesheet", () => call(u.token, "GET", `/time?from=${today.slice(0, 8)}01&to=${today}`));
    }
  }
}

const pct = (a, p) => a[Math.min(a.length - 1, Math.floor((p / 100) * a.length))];
(async () => {
  const people = Array.from({ length: USERS }, (_, i) => staff[i % staff.length]);
  const health = [];
  const poll = setInterval(() => fetch(BASE + "/health").then((r) => r.json()).then((h) => health.push(h.connections)).catch(() => {}), 1000);
  const t0 = Date.now();
  const runs = people.map((p, i) => person(p, (RAMP * 1000 * i) / people.length));
  await new Promise((r) => setTimeout(r, SECONDS * 1000));
  stopping = true;
  await Promise.race([Promise.all(runs), new Promise((r) => setTimeout(r, 35000))]);
  clearInterval(poll);
  const secs = (Date.now() - t0) / 1000;
  const calls = [...stats].filter(([k]) => k.startsWith("call ")).reduce((n, [, s]) => n + s.ms.length, 0);
  const out = { label: LABEL, users: USERS, seconds: SECONDS, think: THINK, callsPerSecond: +(calls / secs).toFixed(1), rows: [] };
  console.log(`\n=== ${LABEL}: ${USERS} people, ${SECONDS}s, a pause of ~${THINK}s between actions -> ${out.callsPerSecond} server calls a second`);
  console.log("what".padEnd(44), "count".padStart(6), "median".padStart(8), "95%".padStart(8), "99%".padStart(8), "worst".padStart(8), "errors".padStart(7));
  for (const [name, s] of [...stats].sort(([a], [b]) => (a.startsWith("call") - b.startsWith("call")) || a.localeCompare(b, undefined, { numeric: true }))) {
    const a = s.ms.sort((x, y) => x - y);
    const row = { name, count: a.length, p50: Math.round(pct(a, 50)), p95: Math.round(pct(a, 95)), p99: Math.round(pct(a, 99)), max: Math.round(a[a.length - 1]), errors: s.errors, codes: s.codes };
    out.rows.push(row);
    console.log(name.slice(0, 44).padEnd(44), String(row.count).padStart(6), `${row.p50}ms`.padStart(8), `${row.p95}ms`.padStart(8), `${row.p99}ms`.padStart(8), `${row.max}ms`.padStart(8), String(row.errors).padStart(7), s.errors ? JSON.stringify(s.codes) : "");
  }
  const waiting = health.map((h) => h?.waiting || 0);
  out.maxWaiting = Math.max(0, ...waiting);
  out.avgWaiting = +(waiting.reduce((a, b) => a + b, 0) / (waiting.length || 1)).toFixed(1);
  console.log(`database connections: up to ${Math.max(0, ...health.map((h) => h?.total || 0))} in use; requests queuing for one: average ${out.avgWaiting}, worst ${out.maxWaiting}`);
  require("fs").writeFileSync(`./loadtest-result-${LABEL}.json`, JSON.stringify(out, null, 1));
  process.exit(0);
})();
