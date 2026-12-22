const os = require("os");
const { Worker } = require("worker_threads");
const bcrypt = require("bcryptjs");

/**
 * bcrypt work factor. 10 is the widely used standard; 12 made each login
 * take 1–3 seconds on a small hosting plan. Older, stronger hashes still
 * work and are re-hashed at the new cost on the next successful login.
 */
const BCRYPT_COST = 10;

/*
 * Checking a password is deliberately slow (about a tenth of a second of solid
 * work). Done on the server's main thread, a burst of logins — the whole firm
 * arriving at 9am — holds up every other request behind it. So the work runs on
 * a few background threads instead, using the server's other processor cores,
 * and the main thread stays free to answer everyone else.
 */
const WORKER_CODE = `
  const { parentPort } = require("worker_threads");
  const bcrypt = require(${JSON.stringify(require.resolve("bcryptjs"))});
  parentPort.on("message", ({ id, op, password, hash, cost }) => {
    try {
      const result = op === "compare" ? bcrypt.compareSync(password, hash) : bcrypt.hashSync(password, cost);
      parentPort.postMessage({ id, result });
    } catch (err) {
      parentPort.postMessage({ id, error: err.message });
    }
  });
`;
const POOL_SIZE = Math.max(2, Math.min(4, (os.availableParallelism ? os.availableParallelism() : os.cpus().length)));
const workers = [];
const idle = [];
const queue = [];
const pending = new Map();
let nextId = 1;

function startWorker() {
  const w = new Worker(WORKER_CODE, { eval: true });
  w.on("message", ({ id, result, error }) => {
    const job = pending.get(id);
    pending.delete(id);
    w.busyWith = null;
    w.unref();
    if (job) (error ? job.reject(new Error(error)) : job.resolve(result));
    release(w);
  });
  w.on("error", (err) => {
    // A crashed thread: fail its job, replace the thread.
    const job = w.busyWith && pending.get(w.busyWith);
    if (job) { pending.delete(w.busyWith); job.reject(err); }
    workers.splice(workers.indexOf(w), 1);
    const i = idle.indexOf(w);
    if (i >= 0) idle.splice(i, 1);
    release(startWorker());
  });
  // Only keeps the process alive while it is working on a password, so idle
  // threads never stop a script or test run from finishing.
  w.unref();
  workers.push(w);
  return w;
}

function release(w) {
  const next = queue.shift();
  if (next) dispatch(w, next.msg); else idle.push(w);
}

function dispatch(w, msg) {
  w.busyWith = msg.id;
  w.ref();
  w.postMessage(msg);
}

function run(msg) {
  return new Promise((resolve, reject) => {
    msg.id = nextId++;
    pending.set(msg.id, { resolve, reject });
    if (!workers.length) for (let i = 0; i < POOL_SIZE; i++) idle.push(startWorker());
    const w = idle.pop();
    if (w) dispatch(w, msg); else queue.push({ msg });
  });
}

const hashPassword = (password) => run({ op: "hash", password: String(password), cost: BCRYPT_COST });

/** True if the password matches the stored hash. */
const verifyPassword = (password, hash) => run({ op: "compare", password: String(password ?? ""), hash: String(hash ?? "") });

/** True if a stored hash used a different cost and should be re-hashed. */
const needsRehash = (hash) => {
  try { return bcrypt.getRounds(hash) !== BCRYPT_COST; } catch { return false; }
};

module.exports = { hashPassword, verifyPassword, needsRehash, BCRYPT_COST };
