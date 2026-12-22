/** Matters: tasks and diary deadlines. */
const asyncHandler = require("../../utils/asyncHandler");
const { pool, query } = require("../../db");
const { SELECT_DEADLINE, assertMatterVisible, checkAssignee, checkDeadline, logActivity, router, taskStage } = require("./shared");

router.post(
  "/:id/tasks",
  asyncHandler(async (req, res) => {
    if (!(await assertMatterVisible(req, res, req.params.id))) return;
    const { description, dueDate, assignedTo } = req.body;
    if (typeof description !== "string" || !description.trim()) return res.status(400).json({ error: "description is required." });
    const stageIndex = await taskStage(req.params.id, req.body.stageIndex);
    if (stageIndex === false) return res.status(400).json({ error: "stageIndex isn't one of this matter's stages." });
    let assignee = null;
    if (assignedTo) {
      const check = await checkAssignee({ query }, req.user.firmId, req.params.id, assignedTo);
      if (check.error) return res.status(400).json({ error: check.error });
      assignee = check.user;
    }

    const client_ = await pool.connect();
    try {
      await client_.query("BEGIN");
      const result = await client_.query(
        `INSERT INTO tasks (matter_id, description, due_date, status, created_by, assigned_to, stage_index)
         VALUES ($1,$2,$3,'Open',$4,$5,$6) RETURNING *`,
        [req.params.id, description.trim(), dueDate || null, req.user.id, assignee ? assignee.id : null, stageIndex]
      );
      await logActivity(client_, req.params.id, req.user.id, "task",
        `Task added: ${description.trim()}${assignee ? ` — assigned to ${assignee.name}` : ""}`);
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

/** Bulk-add tasks (e.g. from the standard task list). All or nothing. */
router.post(
  "/:id/tasks/bulk",
  asyncHandler(async (req, res) => {
    if (!(await assertMatterVisible(req, res, req.params.id))) return;
    const { tasks } = req.body;
    if (!Array.isArray(tasks) || !tasks.length || tasks.length > 200) {
      return res.status(400).json({ error: "tasks must be a list of 1–200 tasks." });
    }
    if (!tasks.every((t) => t && typeof t.description === "string" && t.description.trim())) {
      return res.status(400).json({ error: "Every task needs a description." });
    }
    const stagesOk = [];
    for (const t of tasks) {
      const s = await taskStage(req.params.id, t.stageIndex);
      if (s === false) return res.status(400).json({ error: "stageIndex isn't one of this matter's stages." });
      stagesOk.push(s);
    }
    const assigneeIds = [...new Set(tasks.map((t) => t.assignedTo).filter(Boolean))];
    for (const id of assigneeIds) {
      const check = await checkAssignee({ query }, req.user.firmId, req.params.id, id);
      if (check.error) return res.status(400).json({ error: check.error });
    }
    const client_ = await pool.connect();
    try {
      await client_.query("BEGIN");
      const inserted = [];
      for (const [i, t] of tasks.entries()) {
        const result = await client_.query(
          `INSERT INTO tasks (matter_id, description, due_date, status, created_by, assigned_to, stage_index) VALUES ($1,$2,$3,'Open',$4,$5,$6) RETURNING *`,
          [req.params.id, t.description.trim(), t.dueDate || null, req.user.id, t.assignedTo || null, stagesOk[i]]
        );
        inserted.push(result.rows[0]);
      }
      await logActivity(client_, req.params.id, req.user.id, "task", `${inserted.length} standard task${inserted.length === 1 ? "" : "s"} added`);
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

/** Edit a task: description, due date, and/or who it's assigned to (null to unassign). */
router.patch(
  "/:id/tasks/:taskId",
  asyncHandler(async (req, res) => {
    if (!(await assertMatterVisible(req, res, req.params.id))) return;
    const { description, dueDate, assignedTo } = req.body;
    const current = (await query(
      `SELECT t.*, to_char(t.due_date, 'YYYY-MM-DD') AS due_str, u.name AS assigned_to_name
       FROM tasks t LEFT JOIN users u ON u.id = t.assigned_to
       WHERE t.id = $1 AND t.matter_id = $2`,
      [req.params.taskId, req.params.id]
    )).rows[0];
    if (!current) return res.status(404).json({ error: "Task not found." });

    const setClauses = [];
    const params = [];
    const set = (col, val) => { params.push(val); setClauses.push(`${col} = $${params.length}`); };
    const changes = [];

    if (description !== undefined) {
      if (!String(description).trim()) return res.status(400).json({ error: "The task needs a description." });
      if (description.trim() !== current.description) { set("description", description.trim()); changes.push("description changed"); }
    }
    if (dueDate !== undefined && (dueDate || null) !== current.due_str) {
      set("due_date", dueDate || null);
      changes.push(dueDate ? `due ${dueDate}` : "due date removed");
    }
    let assigneeName = null;
    if (assignedTo !== undefined && (assignedTo || null) !== current.assigned_to) {
      if (assignedTo) {
        const check = await checkAssignee({ query }, req.user.firmId, req.params.id, assignedTo);
        if (check.error) return res.status(400).json({ error: check.error });
        assigneeName = check.user.name;
      }
      set("assigned_to", assignedTo || null);
      changes.push(assignedTo ? `assigned to ${assigneeName}` : "unassigned");
    }
    delete current.due_str;
    if (!setClauses.length) return res.json(current);

    params.push(current.id);
    const result = await query(`UPDATE tasks SET ${setClauses.join(", ")} WHERE id = $${params.length} RETURNING *`, params);
    await query(`INSERT INTO activity_log (matter_id, user_id, type, text) VALUES ($1,$2,'task',$3)`,
      [req.params.id, req.user.id, `Task "${current.description}" ${changes.join(", ")}`]);
    res.json(result.rows[0]);
  })
);

router.patch(
  "/:id/tasks/:taskId/complete",
  asyncHandler(async (req, res) => {
    if (!(await assertMatterVisible(req, res, req.params.id))) return;
    const result = await query(
      `UPDATE tasks SET status = 'Done', date_completed = CURRENT_DATE WHERE id = $1 AND matter_id = $2 RETURNING *`,
      [req.params.taskId, req.params.id]
    );
    if (!result.rows.length) return res.status(404).json({ error: "Task not found." });

    await query(`INSERT INTO activity_log (matter_id, user_id, type, text) VALUES ($1,$2,'task',$3)`,
      [req.params.id, req.user.id, `Task completed: ${result.rows[0].description}`]);
    res.json(result.rows[0]);
  })
);

router.patch(
  "/:id/tasks/:taskId/reopen",
  asyncHandler(async (req, res) => {
    if (!(await assertMatterVisible(req, res, req.params.id))) return;
    const result = await query(
      `UPDATE tasks SET status = 'Open', date_completed = NULL WHERE id = $1 AND matter_id = $2 RETURNING *`,
      [req.params.taskId, req.params.id]
    );
    if (!result.rows.length) return res.status(404).json({ error: "Task not found." });
    res.json(result.rows[0]);
  })
);

router.post(
  "/:id/deadlines",
  asyncHandler(async (req, res) => {
    if (!(await assertMatterVisible(req, res, req.params.id))) return;
    const b = req.body;
    const problem = checkDeadline(b, false);
    if (problem) return res.status(400).json({ error: problem });
    const result = await query(
      `INSERT INTO deadlines (matter_id, kind, title, due_date, due_time, location, notes, critical, created_by)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING ${SELECT_DEADLINE}`,
      [req.params.id, b.kind || "other", String(b.title).trim(), b.dueDate, b.dueTime || null, b.location || null, b.notes || null, !!b.critical, req.user.id]
    );
    await logActivity({ query }, req.params.id, req.user.id, "note", `Diary: ${String(b.title).trim()} — ${b.dueDate}${b.critical ? " (critical)" : ""}`);
    res.status(201).json(result.rows[0]);
  })
);

router.patch(
  "/:id/deadlines/:deadlineId",
  asyncHandler(async (req, res) => {
    if (!(await assertMatterVisible(req, res, req.params.id))) return;
    const b = req.body;
    const problem = checkDeadline(b, true);
    if (problem) return res.status(400).json({ error: problem });
    const current = (await query(`SELECT *, to_char(due_date, 'YYYY-MM-DD') AS due_str FROM deadlines WHERE id = $1 AND matter_id = $2`, [req.params.deadlineId, req.params.id])).rows[0];
    if (!current) return res.status(404).json({ error: "Deadline not found." });
    const map = { kind: "kind", title: "title", dueDate: "due_date", dueTime: "due_time", location: "location", notes: "notes", critical: "critical" };
    const sets = [];
    const params = [];
    for (const [k, col] of Object.entries(map)) {
      if (b[k] === undefined) continue;
      params.push(k === "critical" ? !!b[k] : b[k] === "" ? null : typeof b[k] === "string" ? b[k].trim() : b[k]);
      sets.push(`${col} = $${params.length}`);
    }
    if (b.status !== undefined) {
      params.push(b.status); sets.push(`status = $${params.length}`);
      sets.push(b.status === "done" ? `done_at = now(), done_by = $${params.push(req.user.id)}` : "done_at = NULL, done_by = NULL");
    }
    if (!sets.length) return res.status(400).json({ error: "No recognised fields to update." });
    params.push(current.id);
    const result = await query(`UPDATE deadlines SET ${sets.join(", ")} WHERE id = $${params.length} RETURNING ${SELECT_DEADLINE}`, params);
    const row = result.rows[0];
    const what = b.status === "done" && current.status !== "done" ? "done"
      : b.status === "open" && current.status === "done" ? "reopened"
      : b.dueDate && b.dueDate !== current.due_str ? `moved from ${current.due_str} to ${b.dueDate}` : "edited";
    await logActivity({ query }, req.params.id, req.user.id, "note", `Diary: ${row.title} — ${what}`);
    res.json(row);
  })
);
