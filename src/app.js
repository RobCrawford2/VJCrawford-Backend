const express = require("express");
const cors = require("cors");

const authRoutes = require("./routes/auth");
const matterRoutes = require("./routes/matters");
const userRoutes = require("./routes/users");
const settingsRoutes = require("./routes/settings");
const taskRoutes = require("./routes/tasks");
const undertakingRoutes = require("./routes/undertakings");

const app = express();

// Render (and most hosts) put the app behind one proxy. Trusting that hop
// lets req.ip be the real client address, which the login rate limits
// depend on — otherwise every request looks like it came from the proxy.
app.set("trust proxy", 1);

// Keep the raw body too: search providers' notifications are checked against it.
app.use(express.json({ limit: "2mb", verify: (req, res, buf) => { req.rawBody = buf; } }));
// ?a=1&a=2 arrives as an array, and ?a[b]=1 as an object; routes expect
// plain text, so keep the first value and drop anything nested.
app.use((req, _res, next) => {
  for (const [key, value] of Object.entries(req.query)) {
    if (Array.isArray(value)) req.query[key] = typeof value[0] === "string" ? value[0] : undefined;
    else if (value && typeof value === "object") delete req.query[key];
  }
  next();
});
app.use(
  cors({
    origin: (process.env.CORS_ORIGIN || "").split(",").map((s) => s.trim()).filter(Boolean),
    credentials: true,
    // Lets the screens warn when a drafted letter's precedent is overdue for review.
    exposedHeaders: ["X-Precedent-Review-Overdue"],
  })
);

// Basic request logging — swap for a real logger (pino/winston) before production.
app.use((req, res, next) => {
  const start = Date.now();
  res.on("finish", () => {
    console.log(`${req.method} ${req.originalUrl} ${res.statusCode} ${Date.now() - start}ms`);
  });
  next();
});

// Boot-time setup status (see server.js), shown on /health so a failed
// database migration is visible without digging through host logs.
app.locals.setup = { migrations: "pending" };

app.get("/health", (req, res) => {
  const { migrations, error } = app.locals.setup;
  res.json({
    status: migrations === "failed" ? "degraded" : "ok",
    migrations,
    ...(error ? { error } : {}),
    // Render sets RENDER_GIT_COMMIT — shows which version is actually running.
    version: (process.env.RENDER_GIT_COMMIT || "").slice(0, 7) || undefined,
  });
});

app.use("/auth", authRoutes);
app.use("/matters", matterRoutes);
app.use("/users", userRoutes);
app.use("/settings", settingsRoutes);
app.use("/tasks", taskRoutes);
app.use("/undertakings", undertakingRoutes);
app.use("/clients", require("./routes/clients"));
app.use("/deadlines", require("./routes/deadlines"));
app.use("/matters", require("./routes/billing").matterRouter);
app.use("/matters", require("./routes/folders").router);
app.use("/matters", require("./routes/privateClient").matterRouter);
app.use("/matters", require("./routes/details").router);
app.use("/matters", require("./routes/family").router);
app.use("/matters", require("./routes/lists").router);
app.use("/matters", require("./routes/searchOrders").matterRouter);
app.use("/search-orders", require("./routes/searchOrders").firmRouter);
app.use("/integrations/id", require("./routes/clients").idWebhookRouter);
app.use("/integrations", require("./routes/searchOrders").webhookRouter);
app.use("/safe-custody", require("./routes/privateClient").custodyRouter);
app.use("/time", require("./routes/billing").timeRouter);
app.use("/compliance", require("./routes/compliance"));
app.use("/quality", require("./routes/quality"));
app.use("/reports", require("./routes/reports"));

app.use((req, res) => {
  res.status(404).json({ error: "Not found." });
});

// Centralised error handler — every asyncHandler-wrapped route funnels here
// on failure, so error responses are consistent and stack traces never leak
// to the client.
app.use((err, req, res, next) => {
  // A short reference ties the message the user sees to this log entry.
  const ref = `ERR-${Date.now().toString(36).slice(-4)}${Math.random().toString(36).slice(2, 5)}`.toUpperCase();
  console.error(`[error] ${ref} ${req.method} ${req.originalUrl} user=${req.user?.id || "-"}`, err);

  if (err.code === "23505") {
    // Postgres unique_violation
    return res.status(409).json({ error: "That record already exists." });
  }
  if (err.code === "22P02") {
    // Postgres invalid_text_representation — e.g. a malformed id in the URL
    return res.status(400).json({ error: "That doesn't look like a valid id or value." });
  }
  if (err.code === "22007" || err.code === "22008") {
    // Postgres invalid / out-of-range date (e.g. 30 February)
    return res.status(400).json({ error: "One of the dates isn't a real date." });
  }
  if (err.code === "23502" || err.code === "23514" || err.code === "22001" || err.code === "22003") {
    // missing required value, failed check, text too long, number out of range
    return res.status(400).json({ error: "Some of the information isn't valid — check the form and try again." });
  }
  if (err.type === "entity.parse.failed") {
    return res.status(400).json({ error: "The request wasn't valid." });
  }
  if (err.code === "23503") {
    // Postgres foreign_key_violation
    return res.status(400).json({ error: "That references something that doesn't exist." });
  }

  res.status(500).json({ error: `Something went wrong on our end (reference ${ref}).`, ref });
});

module.exports = app;
