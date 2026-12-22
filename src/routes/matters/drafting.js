/** Matters: the report on title, drafted letters and the client's bank details. */
const { PRECEDENTS, TEMPLATE_LIST, buildDocument } = require("../../reports/letters");
const asyncHandler = require("../../utils/asyncHandler");
const { buildReportOnTitle } = require("../../reports/reportOnTitle");
const { pool, query } = require("../../db");
const { precedentReviewWarning, precedentWording, vatPercent } = require("../../services/compliance");
const { uncheckedClients } = require("../../services/cdd");
const { VERIFY_METHODS, assertMatterVisible, canSignOff, logActivity, router } = require("./shared");

// -----------------------------------------------------------------------
// GET /matters/:id/report-on-title — draft Report on Title (.docx)
// -----------------------------------------------------------------------
router.get(
  "/:id/report-on-title",
  asyncHandler(async (req, res) => {
    if (!(await assertMatterVisible(req, res, req.params.id))) return;
    const [matter, searches, enquiries, firm] = await Promise.all([
      query(`SELECT m.*, fe.name AS fee_earner_name FROM matters m LEFT JOIN users fe ON fe.id = m.fee_earner_id WHERE m.id = $1`, [req.params.id]),
      query(`SELECT * FROM searches WHERE matter_id = $1 ORDER BY date_ordered ASC NULLS LAST, created_at ASC`, [req.params.id]),
      query(`SELECT * FROM enquiries WHERE matter_id = $1 ORDER BY number ASC`, [req.params.id]),
      query(`SELECT name FROM firms WHERE id = $1`, [req.user.firmId]),
    ]);
    const m = matter.rows[0];
    if (!["Purchase", "Remortgage"].includes(m.type)) {
      return res.status(400).json({ error: "A Report on Title is only produced for purchases and remortgages." });
    }

    const buffer = await buildReportOnTitle({
      matter: m,
      searches: searches.rows,
      enquiries: enquiries.rows,
      firm: firm.rows[0],
      feeEarner: m.fee_earner_name ? { name: m.fee_earner_name } : null,
    });
    await query(`INSERT INTO activity_log (matter_id, user_id, type, text) VALUES ($1,$2,'doc','Report on Title draft generated')`,
      [req.params.id, req.user.id]);

    const fileName = `Report on Title - ${m.reference}.docx`;
    res.set({
      "Content-Type": "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
      "Content-Disposition": `attachment; filename*=UTF-8''${encodeURIComponent(fileName)}`,
      "Cache-Control": "private, no-store",
    });
    res.send(buffer);
  })
);

// -----------------------------------------------------------------------
// GET /matters/:id/generate/:template — draft one of them (.docx)
// -----------------------------------------------------------------------

router.get(
  "/:id/generate/:template",
  asyncHandler(async (req, res) => {
    if (!TEMPLATE_LIST.some((t) => t.key === req.params.template)) return res.status(404).json({ error: "Unknown document template." });
    if (!(await assertMatterVisible(req, res, req.params.id))) return;
    const [matter, firm] = await Promise.all([
      query(
        `SELECT m.*, fe.name AS fee_earner_name, COALESCE(sv.name, fs.name) AS supervisor_name
         FROM matters m LEFT JOIN users fe ON fe.id = m.fee_earner_id
         LEFT JOIN users sv ON sv.id = m.supervisor_id LEFT JOIN users fs ON fs.id = fe.supervisor_id
         WHERE m.id = $1`,
        [req.params.id]
      ),
      query(`SELECT name FROM firms WHERE id = $1`, [req.user.firmId]),
    ]);
    const m = matter.rows[0];
    const isPrecedent = !!PRECEDENTS[req.params.template];
    const [vat, wording, reviewWarning] = await Promise.all([
      vatPercent(req.user.firmId),
      isPrecedent ? precedentWording(req.user.firmId, req.params.template) : null,
      isPrecedent ? precedentReviewWarning(req.user.firmId, req.params.template) : null,
    ]);
    const doc = await buildDocument(req.params.template, {
      matter: m,
      firm: firm.rows[0],
      feeEarner: m.fee_earner_name || null,
      supervisor: m.supervisor_name || null,
      vatPercent: vat,
      wording: wording && !wording.isStandard ? wording : null,
      reviewWarning,
    });
    // Record which wording was used, so a file shows what was sent even after the precedent changes.
    const which = wording ? (wording.isStandard ? " (standard wording)" : ` (firm wording, version ${wording.version})`) : "";
    await logActivity({ query }, req.params.id, req.user.id, "doc", `${doc.title} draft generated${which}`);

    const fileName = `${doc.title} - ${m.reference}.docx`;
    res.set({
      "Content-Type": "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
      "Content-Disposition": `attachment; filename*=UTF-8''${encodeURIComponent(fileName)}`,
      "Cache-Control": "private, no-store",
    });
    if (reviewWarning) res.set("X-Precedent-Review-Overdue", "1");
    res.send(doc.buffer);
  })
);

router.post(
  "/:id/bank-details",
  asyncHandler(async (req, res) => {
    if (!(await assertMatterVisible(req, res, req.params.id))) return;
    const accountName = String(req.body.accountName || "").trim();
    const sortCode = String(req.body.sortCode || "").replace(/[\s-]/g, "");
    const accountNumber = String(req.body.accountNumber || "").replace(/\s/g, "");
    const bankName = String(req.body.bankName || "").trim() || null;
    if (!accountName) return res.status(400).json({ error: "Enter the name on the account." });
    if (!/^\d{6}$/.test(sortCode)) return res.status(400).json({ error: "The sort code must be 6 digits." });
    if (!/^\d{8}$/.test(accountNumber)) return res.status(400).json({ error: "The account number must be 8 digits." });

    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      const previous = await client.query(
        `UPDATE client_bank_details SET status = 'superseded' WHERE matter_id = $1 AND status <> 'superseded' RETURNING id`,
        [req.params.id]
      );
      const inserted = await client.query(
        `INSERT INTO client_bank_details (matter_id, account_name, sort_code, account_number, bank_name, entered_by)
         VALUES ($1, $2, $3, $4, $5, $6) RETURNING *`,
        [req.params.id, accountName, sortCode, accountNumber, bankName, req.user.id]
      );
      await logActivity(client, req.params.id, req.user.id, "note",
        `${previous.rows.length ? "Client bank details CHANGED" : "Client bank details recorded"} (account ending ${accountNumber.slice(-4)}) — not yet verified`);
      await client.query("COMMIT");
      res.status(201).json(inserted.rows[0]);
    } catch (err) {
      await client.query("ROLLBACK");
      throw err;
    } finally {
      client.release();
    }
  })
);

router.post(
  "/:id/bank-details/:bid/verify",
  asyncHandler(async (req, res) => {
    if (!(await assertMatterVisible(req, res, req.params.id))) return;
    if (!(await canSignOff(req.user, req.params.id))) {
      return res.status(403).json({ error: "Only the matter's fee earner or their supervisor can verify bank details." });
    }
    // Money is only paid out to clients whose ID has been checked.
    const unchecked = await uncheckedClients({ query }, req.user.firmId, req.params.id);
    if (unchecked.length) {
      return res.status(400).json({ error: `Bank details can't be verified for payment until the ID check is signed off for: ${unchecked.join(", ")}.` });
    }
    const method = String(req.body.method || "");
    const note = String(req.body.note || "").trim() || null;
    if (!VERIFY_METHODS.includes(method)) return res.status(400).json({ error: "Choose how the details were verified." });
    if (method === "Other" && !note) return res.status(400).json({ error: "Add a note saying how the details were verified." });

    const updated = await query(
      `UPDATE client_bank_details SET status = 'verified', verified_by = $3, verified_at = now(),
         verification_method = $4, verification_note = $5
       WHERE id = $1 AND matter_id = $2 AND status = 'unverified' RETURNING *`,
      [req.params.bid, req.params.id, req.user.id, method, note]
    );
    if (!updated.rows.length) return res.status(404).json({ error: "Those bank details aren't awaiting verification." });
    await logActivity({ query }, req.params.id, req.user.id, "note",
      `Client bank details verified (account ending ${updated.rows[0].account_number.slice(-4)}) — ${method}${note ? `: ${note}` : ""}`);
    res.json(updated.rows[0]);
  })
);
