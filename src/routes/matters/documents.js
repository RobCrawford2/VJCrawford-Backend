/** Matters: file notes, documents (and their files) and filed emails. */
const asyncHandler = require("../../utils/asyncHandler");
const path = require("path");
const { pool, query } = require("../../db");
const { ALLOWED_FILE_TYPES, assertMatterVisible, logActivity, matchEmailToEnquiries, receiveFile, router } = require("./shared");

// -----------------------------------------------------------------------
// Activity / "log update" notes
// -----------------------------------------------------------------------
router.post(
  "/:id/notes",
  asyncHandler(async (req, res) => {
    if (!(await assertMatterVisible(req, res, req.params.id))) return;
    const { text } = req.body;
    if (typeof text !== "string" || !text.trim()) return res.status(400).json({ error: "text is required." });

    const result = await query(
      `INSERT INTO activity_log (matter_id, user_id, type, text) VALUES ($1,$2,'note',$3) RETURNING *`,
      [req.params.id, req.user.id, text.trim()]
    );
    res.status(201).json(result.rows[0]);
  })
);

// -----------------------------------------------------------------------
// Documents
// -----------------------------------------------------------------------
router.post(
  "/:id/documents",
  asyncHandler(async (req, res) => {
    if (!(await assertMatterVisible(req, res, req.params.id))) return;
    const { name, category, date, notes, folderId } = req.body;
    if (!name || !category) return res.status(400).json({ error: "name and category are required." });
    if (folderId) {
      const f = await query(`SELECT 1 FROM document_folders WHERE id = $1 AND matter_id = $2`, [folderId, req.params.id]);
      if (!f.rows.length) return res.status(400).json({ error: "That folder isn't on this matter." });
    }

    const client_ = await pool.connect();
    try {
      await client_.query("BEGIN");
      const result = await client_.query(
        `INSERT INTO documents (matter_id, name, category, doc_date, notes, created_by, folder_id)
         VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING *`,
        [req.params.id, name, category, date || null, notes || null, req.user.id, folderId || null]
      );
      await logActivity(client_, req.params.id, req.user.id, "doc", `Document added: ${name}`);
      await client_.query("COMMIT");
      res.status(201).json(result.rows[0]);
    } catch (err) {
      await client_.query("ROLLBACK");
      throw err;
    } finally {
      client_.release();
    }
  })
);

router.put(
  "/:id/documents/:documentId/file",
  // Check access before reading the upload into memory.
  asyncHandler(async (req, res, next) => {
    if (await assertMatterVisible(req, res, req.params.id)) next();
  }),
  receiveFile,
  asyncHandler(async (req, res) => {
    if (!req.file) return res.status(400).json({ error: "No file was attached." });
    const ext = path.extname(req.file.originalname || "").toLowerCase();
    const mime = ALLOWED_FILE_TYPES[ext];
    if (!mime) {
      return res.status(400).json({ error: "That type of file isn't allowed. Use PDF, Word, Excel, images, text, or Outlook emails." });
    }

    const client_ = await pool.connect();
    try {
      await client_.query("BEGIN");
      const doc = await client_.query(
        `UPDATE documents SET file_name = $1, file_mime = $2, file_size = $3
         WHERE id = $4 AND matter_id = $5 RETURNING *`,
        [req.file.originalname, mime, req.file.size, req.params.documentId, req.params.id]
      );
      if (!doc.rows.length) {
        await client_.query("ROLLBACK");
        return res.status(404).json({ error: "Document not found." });
      }
      await client_.query(
        `INSERT INTO document_files (document_id, data, uploaded_by) VALUES ($1, $2, $3)
         ON CONFLICT (document_id) DO UPDATE SET data = EXCLUDED.data, uploaded_by = EXCLUDED.uploaded_by, uploaded_at = now()`,
        [req.params.documentId, req.file.buffer, req.user.id]
      );
      await logActivity(client_, req.params.id, req.user.id, "doc", `File attached to ${doc.rows[0].name}: ${req.file.originalname}`);
      await client_.query("COMMIT");
      res.json(doc.rows[0]);
    } catch (err) {
      await client_.query("ROLLBACK");
      throw err;
    } finally {
      client_.release();
    }
  })
);

router.get(
  "/:id/documents/:documentId/file",
  asyncHandler(async (req, res) => {
    if (!(await assertMatterVisible(req, res, req.params.id))) return;
    const result = await query(
      `SELECT d.file_name, d.file_mime, f.data
       FROM documents d JOIN document_files f ON f.document_id = d.id
       WHERE d.id = $1 AND d.matter_id = $2`,
      [req.params.documentId, req.params.id]
    );
    if (!result.rows.length) return res.status(404).json({ error: "No file attached to this document." });

    const { file_name, file_mime, data } = result.rows[0];
    res.set({
      "Content-Type": file_mime || "application/octet-stream",
      "Content-Length": data.length,
      "Content-Disposition": `attachment; filename*=UTF-8''${encodeURIComponent(file_name)}`,
      "X-Content-Type-Options": "nosniff",
      "Cache-Control": "private, no-store",
    });
    res.send(data);
  })
);

router.post(
  "/:id/emails",
  asyncHandler(async (req, res) => {
    if (!(await assertMatterVisible(req, res, req.params.id))) return;
    const { direction, from, to, subject, body, date } = req.body;
    if (!direction || !subject || !date) return res.status(400).json({ error: "direction, subject and date are required." });

    const client_ = await pool.connect();
    try {
      await client_.query("BEGIN");
      const emailResult = await client_.query(
        `INSERT INTO emails (matter_id, direction, from_address, to_address, subject, body, email_date)
         VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING *`,
        [req.params.id, direction, from || null, to || null, subject, body || null, date]
      );
      const email = emailResult.rows[0];
      await logActivity(client_, req.params.id, req.user.id, "email", `Email logged: ${subject}`);

      let matched = 0;
      if (direction === "in") {
        matched = await matchEmailToEnquiries(client_, req.params.id, email, req.user.id);
        if (matched > 0) {
          await logActivity(client_, req.params.id, req.user.id, "enquiry", `${matched} enquiry repl${matched === 1 ? "y" : "ies"} auto-filled from this email — pending review`);
        }
      }

      await client_.query("COMMIT");
      res.status(201).json({ email, enquiriesMatched: matched });
    } catch (err) {
      await client_.query("ROLLBACK");
      throw err;
    } finally {
      client_.release();
    }
  })
);

/** Manual re-check — lets a user re-run matching against a specific email on demand. */
router.post(
  "/:id/emails/:emailId/match",
  asyncHandler(async (req, res) => {
    if (!(await assertMatterVisible(req, res, req.params.id))) return;
    const client_ = await pool.connect();
    try {
      await client_.query("BEGIN");
      const emailResult = await client_.query(`SELECT * FROM emails WHERE id = $1 AND matter_id = $2`, [req.params.emailId, req.params.id]);
      if (!emailResult.rows.length) {
        await client_.query("ROLLBACK");
        return res.status(404).json({ error: "Email not found." });
      }
      const matched = await matchEmailToEnquiries(client_, req.params.id, emailResult.rows[0], req.user.id);
      if (matched > 0) {
        await logActivity(client_, req.params.id, req.user.id, "enquiry", `${matched} enquiry repl${matched === 1 ? "y" : "ies"} matched from "${emailResult.rows[0].subject}" — pending review`);
      }
      await client_.query("COMMIT");
      res.json({ enquiriesMatched: matched });
    } catch (err) {
      await client_.query("ROLLBACK");
      throw err;
    } finally {
      client_.release();
    }
  })
);
