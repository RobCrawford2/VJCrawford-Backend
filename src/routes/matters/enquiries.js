/** Matters: enquiries (with replies and comments), searches and undertakings. */
const asyncHandler = require("../../utils/asyncHandler");
const { pool, query } = require("../../db");
const { ukToday } = require("../../utils/dates");
const { ENQUIRY_STATUS_LABELS, assertCanSignOff, assertMatterVisible, findEnquiry, logActivity, router } = require("./shared");

// -----------------------------------------------------------------------
// Enquiries
// -----------------------------------------------------------------------
router.post(
  "/:id/enquiries",
  asyncHandler(async (req, res) => {
    if (!(await assertMatterVisible(req, res, req.params.id))) return;
    const { question } = req.body;
    if (typeof question !== "string" || !question.trim()) return res.status(400).json({ error: "question is required." });

    const client_ = await pool.connect();
    try {
      await client_.query("BEGIN");
      const maxResult = await client_.query(`SELECT coalesce(max(number), 0) AS max FROM enquiries WHERE matter_id = $1`, [req.params.id]);
      const nextNumber = maxResult.rows[0].max + 1;
      const result = await client_.query(
        `INSERT INTO enquiries (matter_id, number, question, date_raised, status)
         VALUES ($1,$2,$3, CURRENT_DATE, 'Outstanding') RETURNING *`,
        [req.params.id, nextNumber, question.trim()]
      );
      await logActivity(client_, req.params.id, req.user.id, "enquiry", `Enquiry ${nextNumber} added`);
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

/** Bulk-add from the standard enquiries template. */
router.post(
  "/:id/enquiries/bulk",
  asyncHandler(async (req, res) => {
    if (!(await assertMatterVisible(req, res, req.params.id))) return;
    const { questions } = req.body;
    if (!Array.isArray(questions) || !questions.length) return res.status(400).json({ error: "questions must be a non-empty array." });

    const client_ = await pool.connect();
    try {
      await client_.query("BEGIN");
      const maxResult = await client_.query(`SELECT coalesce(max(number), 0) AS max FROM enquiries WHERE matter_id = $1`, [req.params.id]);
      let next = maxResult.rows[0].max;
      const inserted = [];
      for (const q of questions) {
        next++;
        const result = await client_.query(
          `INSERT INTO enquiries (matter_id, number, question, date_raised, status)
           VALUES ($1,$2,$3, CURRENT_DATE, 'Outstanding') RETURNING *`,
          [req.params.id, next, q]
        );
        inserted.push(result.rows[0]);
      }
      await logActivity(client_, req.params.id, req.user.id, "enquiry", `${inserted.length} standard enquiries added from template`);
      await client_.query("COMMIT");
      res.status(201).json(inserted);
    } catch (err) {
      await client_.query("ROLLBACK");
      throw err;
    } finally {
      client_.release();
    }
  })
);

/** Manually answer an Outstanding enquiry (not via the auto-match path). */
router.patch(
  "/:id/enquiries/:enquiryId/answer",
  asyncHandler(async (req, res) => {
    if (!(await assertMatterVisible(req, res, req.params.id))) return;
    const { answer, dateAnswered } = req.body;
    if (typeof answer !== "string" || !answer.trim()) return res.status(400).json({ error: "answer is required." });

    const result = await query(
      `UPDATE enquiries SET status = 'Answered', answer = $1, date_answered = $2
       WHERE id = $3 AND matter_id = $4 RETURNING *`,
      [answer.trim(), dateAnswered || ukToday(), req.params.enquiryId, req.params.id]
    );
    if (!result.rows.length) return res.status(404).json({ error: "Enquiry not found." });

    await query(
      `INSERT INTO enquiry_replies (enquiry_id, reply, date_received, created_by) VALUES ($1,$2,$3,$4)`,
      [req.params.enquiryId, answer.trim(), result.rows[0].date_answered, req.user.id]
    );
    await query(`INSERT INTO activity_log (matter_id, user_id, type, text) VALUES ($1,$2,'enquiry',$3)`,
      [req.params.id, req.user.id, `Enquiry ${result.rows[0].number} answered`]);
    res.json(result.rows[0]);
  })
);

/** Review a Pending Review (auto-filled) enquiry: confirm it, or flag a follow-up. */
router.patch(
  "/:id/enquiries/:enquiryId/review",
  asyncHandler(async (req, res) => {
    if (!(await assertMatterVisible(req, res, req.params.id))) return;
    const { outcome, finalAnswer, followUpNote } = req.body; // outcome: 'confirm' | 'follow_up'

    if (outcome === "confirm") {
      if (typeof finalAnswer !== "string" || !finalAnswer.trim()) return res.status(400).json({ error: "finalAnswer is required to confirm." });
      const result = await query(
        `UPDATE enquiries SET status = 'Answered', answer = $1 WHERE id = $2 AND matter_id = $3 RETURNING *`,
        [finalAnswer.trim(), req.params.enquiryId, req.params.id]
      );
      if (!result.rows.length) return res.status(404).json({ error: "Enquiry not found." });
      await query(`INSERT INTO activity_log (matter_id, user_id, type, text) VALUES ($1,$2,'enquiry',$3)`,
        [req.params.id, req.user.id, `Enquiry ${result.rows[0].number} reply confirmed`]);
      return res.json(result.rows[0]);
    }

    if (outcome === "follow_up") {
      if (typeof followUpNote !== "string" || !followUpNote.trim()) return res.status(400).json({ error: "followUpNote is required to flag a follow-up." });
      const result = await query(
        `UPDATE enquiries SET status = 'Outstanding', follow_up_notes = $1, auto_filled = false
         WHERE id = $2 AND matter_id = $3 RETURNING *`,
        [followUpNote.trim(), req.params.enquiryId, req.params.id]
      );
      if (!result.rows.length) return res.status(404).json({ error: "Enquiry not found." });
      await query(`INSERT INTO enquiry_comments (enquiry_id, comment, created_by) VALUES ($1,$2,$3)`,
        [req.params.enquiryId, `Follow-up needed: ${followUpNote.trim()}`, req.user.id]);
      await query(`INSERT INTO activity_log (matter_id, user_id, type, text) VALUES ($1,$2,'enquiry',$3)`,
        [req.params.id, req.user.id, `Follow-up needed on enquiry ${result.rows[0].number}: ${followUpNote.trim()}`]);
      return res.json(result.rows[0]);
    }

    res.status(400).json({ error: "outcome must be 'confirm' or 'follow_up'." });
  })
);

/** Set an enquiry's status by hand: Raised / Response received / Satisfactory. */
router.patch(
  "/:id/enquiries/:enquiryId/status",
  asyncHandler(async (req, res) => {
    if (!(await assertMatterVisible(req, res, req.params.id))) return;
    const { status } = req.body;
    if (!ENQUIRY_STATUS_LABELS[status]) {
      return res.status(400).json({ error: "status must be Outstanding, Pending Review or Answered." });
    }
    const enquiry = await findEnquiry({ query }, req.params.id, req.params.enquiryId);
    if (!enquiry) return res.status(404).json({ error: "Enquiry not found." });
    if (enquiry.status === status) return res.json(enquiry);

    const result = await query(`UPDATE enquiries SET status = $1 WHERE id = $2 RETURNING *`, [status, enquiry.id]);
    await query(`INSERT INTO activity_log (matter_id, user_id, type, text) VALUES ($1,$2,'enquiry',$3)`,
      [req.params.id, req.user.id, `Enquiry ${enquiry.number} marked ${ENQUIRY_STATUS_LABELS[status]}`]);
    res.json(result.rows[0]);
  })
);

/**
 * Log a reply against an enquiry — typed/pasted, or linked to an email
 * already on the matter (emailId). Becomes the enquiry's latest answer and
 * moves it to "Response received" unless a status is given.
 */
router.post(
  "/:id/enquiries/:enquiryId/replies",
  asyncHandler(async (req, res) => {
    if (!(await assertMatterVisible(req, res, req.params.id))) return;
    const { reply, dateReceived, emailId, status = "Pending Review" } = req.body;
    if (!ENQUIRY_STATUS_LABELS[status]) return res.status(400).json({ error: "Unknown status." });

    const client_ = await pool.connect();
    try {
      await client_.query("BEGIN");
      const enquiry = await findEnquiry(client_, req.params.id, req.params.enquiryId);
      if (!enquiry) {
        await client_.query("ROLLBACK");
        return res.status(404).json({ error: "Enquiry not found." });
      }
      let email = null;
      if (emailId) {
        email = (await client_.query(`SELECT * FROM emails WHERE id = $1 AND matter_id = $2`, [emailId, req.params.id])).rows[0];
        if (!email) {
          await client_.query("ROLLBACK");
          return res.status(404).json({ error: "That email isn't on this matter." });
        }
      }
      const text = (typeof reply === "string" && reply.trim()) || (email && (email.body || "").trim());
      if (!text) {
        await client_.query("ROLLBACK");
        return res.status(400).json({ error: "The reply is empty." });
      }
      const date = dateReceived || (email && email.email_date) || ukToday();

      const inserted = await client_.query(
        `INSERT INTO enquiry_replies (enquiry_id, reply, date_received, source_email_id, created_by)
         VALUES ($1,$2,$3,$4,$5) RETURNING *`,
        [enquiry.id, text, date, email ? email.id : null, req.user.id]
      );
      await client_.query(
        `UPDATE enquiries SET answer = $1, date_answered = $2, status = $3, source_email_id = coalesce($4, source_email_id)
         WHERE id = $5`,
        [text, date, status, email ? email.id : null, enquiry.id]
      );
      await logActivity(client_, req.params.id, req.user.id, "enquiry",
        `Reply logged on enquiry ${enquiry.number}${email ? ` from email "${email.subject}"` : ""}`);
      await client_.query("COMMIT");
      res.status(201).json(inserted.rows[0]);
    } catch (err) {
      await client_.query("ROLLBACK");
      throw err;
    } finally {
      client_.release();
    }
  })
);

/** Add an internal comment to an enquiry. */
router.post(
  "/:id/enquiries/:enquiryId/comments",
  asyncHandler(async (req, res) => {
    if (!(await assertMatterVisible(req, res, req.params.id))) return;
    const { comment } = req.body;
    if (typeof comment !== "string" || !comment.trim()) return res.status(400).json({ error: "The comment is empty." });
    const enquiry = await findEnquiry({ query }, req.params.id, req.params.enquiryId);
    if (!enquiry) return res.status(404).json({ error: "Enquiry not found." });
    const result = await query(
      `INSERT INTO enquiry_comments (enquiry_id, comment, created_by) VALUES ($1,$2,$3) RETURNING *`,
      [enquiry.id, comment.trim(), req.user.id]
    );
    res.status(201).json(result.rows[0]);
  })
);

// -----------------------------------------------------------------------
// Searches
// -----------------------------------------------------------------------
router.post(
  "/:id/searches",
  asyncHandler(async (req, res) => {
    if (!(await assertMatterVisible(req, res, req.params.id))) return;
    const { type, dateOrdered, expectedReturn } = req.body;
    if (!type) return res.status(400).json({ error: "type is required." });

    const client_ = await pool.connect();
    try {
      await client_.query("BEGIN");
      const result = await client_.query(
        `INSERT INTO searches (matter_id, type, date_ordered, expected_return) VALUES ($1,$2,$3,$4) RETURNING *`,
        [req.params.id, type, dateOrdered || null, expectedReturn || null]
      );
      await logActivity(client_, req.params.id, req.user.id, "search", `${type} ordered`);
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

router.patch(
  "/:id/searches/:searchId",
  asyncHandler(async (req, res) => {
    if (!(await assertMatterVisible(req, res, req.params.id))) return;
    const { expectedReturn, dateReceived, issue, issueNotes } = req.body;

    const result = await query(
      `UPDATE searches SET
         expected_return = coalesce($1, expected_return),
         date_received = $2,
         issue = coalesce($3, issue),
         issue_notes = $4
       WHERE id = $5 AND matter_id = $6 RETURNING *`,
      [expectedReturn || null, dateReceived || null, issue, issueNotes || null, req.params.searchId, req.params.id]
    );
    if (!result.rows.length) return res.status(404).json({ error: "Search not found." });

    await query(`INSERT INTO activity_log (matter_id, user_id, type, text) VALUES ($1,$2,'search',$3)`,
      [req.params.id, req.user.id, issue ? `Issue flagged on ${result.rows[0].type}` : `${result.rows[0].type} updated`]);
    res.json(result.rows[0]);
  })
);

// -----------------------------------------------------------------------
// Undertakings
// -----------------------------------------------------------------------
router.post(
  "/:id/undertakings",
  asyncHandler(async (req, res) => {
    if (!(await assertMatterVisible(req, res, req.params.id))) return;
    const { direction, description, party, dateGiven } = req.body;
    if (!direction || typeof description !== "string" || !description.trim()) return res.status(400).json({ error: "direction and description are required." });
    // Undertakings given bind the firm: only the fee earner or their supervisor gives them.
    if (direction === "given" && !(await assertCanSignOff(req, res, req.params.id, "give an undertaking"))) return;

    const client_ = await pool.connect();
    try {
      await client_.query("BEGIN");
      const result = await client_.query(
        `INSERT INTO undertakings (matter_id, direction, description, party, date_given, status)
         VALUES ($1,$2,$3,$4,$5,'Outstanding') RETURNING *`,
        [req.params.id, direction, description.trim(), party || null, dateGiven || null]
      );
      await logActivity(client_, req.params.id, req.user.id, "undertaking", `Undertaking ${direction === "given" ? "given to" : "received from"} ${party || "the other side"}`);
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

router.patch(
  "/:id/undertakings/:undertakingId/discharge",
  asyncHandler(async (req, res) => {
    if (!(await assertMatterVisible(req, res, req.params.id))) return;
    if (!(await assertCanSignOff(req, res, req.params.id, "mark an undertaking as discharged"))) return;
    const { dateDischarged } = req.body;

    const result = await query(
      `UPDATE undertakings SET status = 'Discharged', date_discharged = $1 WHERE id = $2 AND matter_id = $3 RETURNING *`,
      [dateDischarged || ukToday(), req.params.undertakingId, req.params.id]
    );
    if (!result.rows.length) return res.status(404).json({ error: "Undertaking not found." });

    await query(`INSERT INTO activity_log (matter_id, user_id, type, text) VALUES ($1,$2,'undertaking','Undertaking marked as discharged')`,
      [req.params.id, req.user.id]);
    res.json(result.rows[0]);
  })
);
