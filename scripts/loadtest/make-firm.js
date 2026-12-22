/**
 * Builds the load-test firm (see big-firm.sql) in an EMPTY database:
 *
 *   createdb vjload
 *   DATABASE_URL=postgres://.../vjload node scripts/loadtest/make-firm.js
 *
 * Runs the migrations, loads the demo firm, then adds 300 staff and ~50,000
 * files. Refuses to run on any database that already has a firm in it, so it
 * can't be pointed at a live system by mistake.
 */
require("dotenv").config();
const fs = require("fs");
const path = require("path");
const { Client } = require("pg");
const { AREAS, stagesFor } = require("../../src/config/areas");

(async () => {
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error("Set DATABASE_URL to an empty database made for load testing.");
  const db = new Client({ connectionString: url });
  await db.connect();
  // Only ever an empty database made for this: if it already has any firm in it
  // (even just the demo firm, as a newly deployed system does), stop.
  const hasFirms = (await db.query(`SELECT to_regclass('public.firms') IS NOT NULL AS has`)).rows[0].has
    && (await db.query(`SELECT count(*)::int AS n FROM firms`)).rows[0].n > 0;
  if (hasFirms) throw new Error("This database already has a firm in it. The load-test firm only goes into a new, empty database (createdb vjload).");

  const { pool } = require("../../src/db");
  await require("../migrate").runMigrations(pool);
  await require("../seed").runSeed(pool, { password: "password123" });
  await pool.end();

  const q = (s) => `'${String(s).replace(/'/g, "''")}'`;
  const types = AREAS.flatMap((a) => a.types.map((t) => `(${q(a.key)},${q(t)},${stagesFor(a.key, t).length})`)).join(",\n");
  const sql = fs.readFileSync(path.join(__dirname, "big-firm.sql"), "utf8").replace("{{TYPES}}", types);
  console.log("Adding 300 staff and ~50,000 files (about a minute)…");
  const t = Date.now();
  const results = await db.query(sql);
  for (const r of [].concat(results).slice(-2)) for (const row of r.rows || []) console.log(Object.values(row).join(": "));
  console.log(`Done in ${Math.round((Date.now() - t) / 1000)}s.`);
  await db.end();
})().catch((err) => { console.error(err.message); process.exit(1); });
