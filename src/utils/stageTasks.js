/**
 * Adds a stage's standard tasks to a matter when it reaches that stage, so
 * the progress bar is made of real tasks (see src/config/standardTasks.js).
 *
 * Each stage is filled once per matter (matters.task_stages_added): a task
 * someone deletes doesn't come back, and moving back and forth doesn't
 * duplicate anything. Tasks already on the file with the same wording are
 * skipped. Each task goes to the person who usually does it — the fee
 * earner, or their assistant / secretary — or the fee earner if there's
 * nobody in that role. A file with no fee earner gives them to whoever
 * opened it or moved it on, so they're never left in nobody's list.
 */
const { STANDARD_TASKS } = require("../config/standardTasks");
const { stagesFor } = require("../config/areas");

/** The standard tasks for a matter type, by stage: { [stageIndex]: [[description, role]] }. */
function standardTasksFor(type) {
  return (Object.hasOwn(STANDARD_TASKS, type) && STANDARD_TASKS[type]) || {};
}

/**
 * Whoever usually does a role on this matter: the fee earner's assistant /
 * secretary, else the fee earner; with no fee earner, the person who
 * brought the matter to this stage (`fallbackUserId`).
 */
async function assigneeFor(db, matter, role, fallbackUserId) {
  if (!matter.fee_earner_id) return fallbackUserId || null;
  if (role === "assistant" || role === "secretary") {
    const order = role === "secretary" ? ["secretary", "assistant"] : ["assistant", "secretary"];
    const r = await db.query(
      `SELECT u.id, u.role FROM users u
       WHERE u.firm_id = $1 AND u.active AND u.supervisor_id = $2 AND u.role = ANY($3::text[])
         AND (u.all_departments OR EXISTS (SELECT 1 FROM user_departments d WHERE d.user_id = u.id AND d.department = $4))
       ORDER BY array_position($3::text[], u.role), u.created_at LIMIT 1`,
      [matter.firm_id, matter.fee_earner_id, order, matter.department]
    );
    if (r.rows.length) return r.rows[0].id;
  }
  return matter.fee_earner_id;
}

/**
 * Adds the standard tasks for `stageIndex` (default: the matter's current
 * stage) unless that stage has had them already. Returns the tasks added.
 */
async function addStageTasks(db, matterId, userId, stageIndex = null, row = null) {
  const m = row || (await db.query(
    `SELECT id, firm_id, department, type, fee_earner_id, current_stage_index, task_stages_added FROM matters WHERE id = $1`,
    [matterId]
  )).rows[0];
  if (!m) return [];
  const stage = stageIndex === null ? m.current_stage_index : stageIndex;
  if ((m.task_stages_added || []).includes(stage)) return [];
  // Claim the stage first, so two requests at once can't both add the tasks.
  const claimed = await db.query(
    `UPDATE matters SET task_stages_added = array_append(task_stages_added, $2::int)
     WHERE id = $1 AND NOT ($2::int = ANY(task_stages_added)) RETURNING id`,
    [matterId, stage]
  );
  if (!claimed.rows.length) return [];

  const list = standardTasksFor(m.type)[stage] || [];
  if (!list.length) return [];
  const existing = new Set((await db.query(`SELECT lower(description) AS d FROM tasks WHERE matter_id = $1`, [matterId])).rows.map((r) => r.d));
  const added = [];
  for (const [description, role] of list) {
    if (existing.has(description.toLowerCase())) continue;
    const assignee = await assigneeFor(db, m, role, userId);
    const r = await db.query(
      `INSERT INTO tasks (matter_id, description, status, created_by, assigned_to, stage_index)
       VALUES ($1,$2,'Open',$3,$4,$5) RETURNING *`,
      [matterId, description, userId || null, assignee, stage]
    );
    added.push(r.rows[0]);
  }
  if (added.length) {
    const stageName = stagesFor(m.department, m.type)[stage] || `stage ${stage + 1}`;
    await db.query(`INSERT INTO activity_log (matter_id, user_id, type, text) VALUES ($1,$2,'task',$3)`,
      [matterId, userId || null, `${added.length} task${added.length === 1 ? "" : "s"} added for ${stageName}`]);
  }
  return added;
}

module.exports = { addStageTasks, standardTasksFor };
