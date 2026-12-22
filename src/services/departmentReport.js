/**
 * The department head's summary: caseload and fees per fee earner, the
 * pipeline of open work, what came in and went out over a period, and the
 * files needing attention.
 *
 * Built from the matters the user can see (an admin sees the whole firm, a
 * supervisor their team), filtered to one department or all of them.
 *
 * Fees:
 *   expected fee   the fixed fee / costs estimate on the file, or (conveyancing)
 *                  the "legal fee" lines on the completion statement; files
 *                  with neither are counted as "no fee recorded"
 *   billed         profit costs on issued bills (ex VAT)
 *   WIP            chargeable time recorded and not yet on an issued bill
 *   still to bill  expected fee less billed, or the WIP if there's no expected fee
 */
const { query } = require("../db");
const { ukToday } = require("../utils/dates");
const { addMonths } = require("./compliance");
const { stagesFor, AREA_BY_KEY, CLOSED_INDEX_SQL } = require("../config/areas");

const PERIODS = { month: "This month", quarter: "Last 3 months", year: "Last 12 months" };
const num = (v) => (v === null || v === undefined ? 0 : Number(v));
const round = (v) => Math.round(v * 100) / 100;
const daysBetween = (a, b) => Math.round((new Date(`${b}T12:00:00Z`) - new Date(`${a}T12:00:00Z`)) / 86400000);
const isoOf = (d) => (d ? (d instanceof Date ? d.toISOString().slice(0, 10) : String(d).slice(0, 10)) : null);

function periodStart(period, today) {
  if (period === "month") return `${today.slice(0, 7)}-01`;
  return addMonths(today, period === "quarter" ? -3 : -12);
}

/** The expected fee on a file (ex VAT), or null if none is recorded. */
function expectedFee(m) {
  if (m.fee_estimate !== null && m.fee_estimate !== undefined) return num(m.fee_estimate);
  const legal = (Array.isArray(m.costs) ? m.costs : []).filter((c) => /legal fee|our fee|professional fee/i.test(c.description || ""));
  return legal.length ? legal.reduce((s, c) => s + num(c.amount), 0) : null;
}

async function departmentReport(user, visibility, { department, period }) {
  const today = ukToday();
  const from = periodStart(period, today);
  const trendFrom = `${addMonths(today, -11).slice(0, 7)}-01`;
  // Nothing in the summary looks back more than 12 months, so files closed before
  // then (most of a firm's files, over time) are left out rather than added up.
  const cutoff = addMonths(today, -12);
  const params = [user.firmId, ...visibility.params];
  let deptClause = "";
  if (department) { params.push(department); deptClause = `AND m.department = $${params.length}`; }
  const scope = `m.firm_id = $1 ${visibility.clause} ${deptClause}`;
  const n = params.length;

  const firm = (await query(`SELECT stale_days, file_review_months FROM firms WHERE id = $1`, [user.firmId])).rows[0];
  // Counts across the firm are gathered once and joined on, rather than worked
  // out file by file (which, for overdue tasks, made the database search every
  // open task in the firm for each file).
  const matters = (await query(
    `SELECT m.id, m.reference, m.address, m.client, m.department, m.type, m.current_stage_index, m.fee_earner_id, m.funding,
            m.fee_estimate, m.costs, m.price, m.created_at,
            to_char(m.date_instructed, 'YYYY-MM-DD') AS date_instructed,
            to_char(m.actual_exchange, 'YYYY-MM-DD') AS actual_exchange,
            to_char(m.actual_completion, 'YYYY-MM-DD') AS actual_completion,
            to_char(m.target_completion, 'YYYY-MM-DD') AS target_completion,
            fe.name AS fee_earner_name,
            COALESCE(b.billed, 0) AS billed, COALESCE(b.billed_in_period, 0) AS billed_in_period,
            COALESCE(t.wip, 0) AS wip,
            a.last_activity, a.last_stage_move,
            COALESCE(k.overdue_tasks, 0) AS overdue_tasks,
            COALESCE(d.missed_deadlines, 0) AS missed_deadlines,
            COALESCE(c.open_complaints, 0) AS open_complaints,
            fr.last_review
     FROM matters m
     LEFT JOIN users fe ON fe.id = m.fee_earner_id
     LEFT JOIN LATERAL (
       SELECT sum(profit_costs) AS billed,
              sum(profit_costs) FILTER (WHERE bill_date >= $${n + 1}::date) AS billed_in_period
       FROM bills WHERE matter_id = m.id AND status = 'issued'
     ) b ON true
     LEFT JOIN LATERAL (
       SELECT sum(te.amount) AS wip FROM time_entries te LEFT JOIN bills tb ON tb.id = te.bill_id
       WHERE te.matter_id = m.id AND te.billable AND (te.bill_id IS NULL OR tb.status <> 'issued')
     ) t ON true
     LEFT JOIN LATERAL (
       SELECT max(occurred_at) AS last_activity, max(occurred_at) FILTER (WHERE type = 'stage') AS last_stage_move
       FROM activity_log WHERE matter_id = m.id
     ) a ON true
     LEFT JOIN (SELECT matter_id, count(*) AS overdue_tasks FROM tasks WHERE status = 'Open' AND due_date < $${n + 2}::date GROUP BY matter_id) k ON k.matter_id = m.id
     LEFT JOIN (SELECT matter_id, count(*) AS missed_deadlines FROM deadlines WHERE status = 'open' AND due_date < $${n + 2}::date GROUP BY matter_id) d ON d.matter_id = m.id
     LEFT JOIN (SELECT matter_id, count(*) AS open_complaints FROM complaints WHERE status = 'open' AND matter_id IS NOT NULL GROUP BY matter_id) c ON c.matter_id = m.id
     LEFT JOIN LATERAL (SELECT to_char(max(reviewed_on), 'YYYY-MM-DD') AS last_review FROM file_reviews WHERE matter_id = m.id) fr ON true
     WHERE ${scope}
       AND (m.current_stage_index < ${CLOSED_INDEX_SQL}
            OR m.updated_at >= $${n + 3}::date OR m.created_at >= $${n + 3}::date OR m.date_instructed >= $${n + 3}::date
            OR m.actual_completion >= $${n + 3}::date OR m.actual_exchange >= $${n + 3}::date
            OR EXISTS (SELECT 1 FROM bills rb WHERE rb.matter_id = m.id AND rb.status = 'issued' AND rb.bill_date >= $${n + 3}::date))`,
    [...params, from, today, cutoff]
  )).rows;

  // Time recorded in the period, by the person who recorded it, on any file in scope.
  const time = (await query(
    `SELECT te.user_id, sum(te.units) AS units, sum(te.amount) FILTER (WHERE te.billable) AS value,
            sum(te.units) FILTER (WHERE te.billable) AS chargeable_units
     FROM time_entries te JOIN matters m ON m.id = te.matter_id
     WHERE ${scope} AND te.work_date >= $${n + 1}::date GROUP BY te.user_id`,
    [...params, from]
  )).rows;
  const billsByMonth = (await query(
    `SELECT to_char(b.bill_date, 'YYYY-MM') AS month, sum(b.profit_costs) AS billed
     FROM bills b JOIN matters m ON m.id = b.matter_id
     WHERE ${scope} AND b.status = 'issued' AND b.bill_date >= $${n + 1}::date GROUP BY 1`,
    [...params, trendFrom]
  )).rows;

  const staleBefore = new Date(Date.now() - firm.stale_days * 86400000);
  const reviewDueBy = addMonths(today, -firm.file_review_months);
  const rows = matters.map((m) => {
    const stages = stagesFor(m.department, m.type);
    const closed = m.current_stage_index >= stages.length - 1;
    const opened = m.date_instructed || isoOf(m.created_at);
    const fee = expectedFee(m);
    const billed = num(m.billed);
    const wip = num(m.wip);
    const reasons = [];
    if (!closed) {
      if (m.last_activity && new Date(m.last_activity) < staleBefore) reasons.push(`no activity for ${daysBetween(isoOf(m.last_activity), today)} days`);
      if (num(m.overdue_tasks)) reasons.push(`${m.overdue_tasks} overdue task${num(m.overdue_tasks) === 1 ? "" : "s"}`);
      if (num(m.missed_deadlines)) reasons.push(`${m.missed_deadlines} missed deadline${num(m.missed_deadlines) === 1 ? "" : "s"}`);
      if (num(m.open_complaints)) reasons.push("open complaint");
      if (fee !== null && billed + wip > fee * 1.1 && m.funding === "fixed_fee") reasons.push("time over the fixed fee");
    }
    return {
      id: m.id, reference: m.reference, address: m.address, client: m.client, department: m.department, type: m.type,
      feeEarnerId: m.fee_earner_id, feeEarnerName: m.fee_earner_name || "Unassigned", funding: m.funding,
      stage: stages[m.current_stage_index] || "—", stageIndex: m.current_stage_index, closed,
      opened, closedOn: closed ? isoOf(m.actual_completion || m.last_stage_move) : null,
      ageDays: daysBetween(opened, today),
      expectedFee: fee, billed, billedInPeriod: num(m.billed_in_period), wip,
      stillToBill: closed ? 0 : fee !== null ? Math.max(fee - billed, 0) : wip,
      actualExchange: m.actual_exchange, actualCompletion: m.actual_completion, targetCompletion: m.target_completion,
      reasons,
      reviewOverdue: !closed && (m.last_review || opened) < reviewDueBy,
    };
  });

  const open = rows.filter((r) => !r.closed);
  const newInPeriod = rows.filter((r) => r.opened >= from);
  const closedInPeriod = rows.filter((r) => r.closed && r.closedOn && r.closedOn >= from);
  const sum = (list, k) => round(list.reduce((s, r) => s + num(r[k]), 0));

  // Per fee earner.
  const byEarner = new Map();
  const earner = (id, name) => {
    const key = id || "none";
    if (!byEarner.has(key)) {
      byEarner.set(key, { id, name, open: 0, newInPeriod: 0, closedInPeriod: 0, expectedFees: 0, stillToBill: 0, wip: 0, billedInPeriod: 0, noFee: 0, attention: 0, hours: 0, chargeableHours: 0, timeValue: 0, ages: [] });
    }
    return byEarner.get(key);
  };
  for (const r of rows) {
    const e = earner(r.feeEarnerId, r.feeEarnerName);
    if (!r.closed) {
      e.open += 1; e.expectedFees += r.expectedFee || 0; e.stillToBill += r.stillToBill; e.wip += r.wip; e.ages.push(r.ageDays);
      if (r.expectedFee === null) e.noFee += 1;
      if (r.reasons.length) e.attention += 1;
    }
    if (r.opened >= from) e.newInPeriod += 1;
    if (r.closed && r.closedOn && r.closedOn >= from) e.closedInPeriod += 1;
    e.billedInPeriod += r.billedInPeriod;
  }
  const names = Object.fromEntries((await query(`SELECT id, name FROM users WHERE firm_id = $1`, [user.firmId])).rows.map((u) => [u.id, u.name]));
  for (const t of time) {
    const e = byEarner.get(t.user_id) || earner(t.user_id, names[t.user_id] || "Former staff");
    e.hours += num(t.units) / 10; e.chargeableHours += num(t.chargeable_units) / 10; e.timeValue += num(t.value);
  }
  const feeEarners = [...byEarner.values()].map(({ ages, ...e }) => ({
    ...e,
    expectedFees: round(e.expectedFees), stillToBill: round(e.stillToBill), wip: round(e.wip), billedInPeriod: round(e.billedInPeriod),
    hours: round(e.hours), chargeableHours: round(e.chargeableHours), timeValue: round(e.timeValue),
    averageAgeDays: ages.length ? Math.round(ages.reduce((s, a) => s + a, 0) / ages.length) : null,
  })).sort((a, b) => b.open - a.open || a.name.localeCompare(b.name));

  // Open files by stage (in stage order; only meaningful within one department).
  const stageCounts = new Map();
  for (const r of [...open].sort((a, b) => a.stageIndex - b.stageIndex)) {
    const key = department ? r.stage : AREA_BY_KEY[r.department]?.name || r.department;
    stageCounts.set(key, (stageCounts.get(key) || 0) + 1);
  }

  // Twelve-month trend.
  const months = Array.from({ length: 12 }, (_, i) => addMonths(trendFrom, i).slice(0, 7));
  const trend = months.map((month) => ({
    month,
    opened: rows.filter((r) => r.opened.slice(0, 7) === month).length,
    closed: rows.filter((r) => r.closedOn && r.closedOn.slice(0, 7) === month).length,
    billed: round(num(billsByMonth.find((b) => b.month === month)?.billed)),
  }));

  // Conveyancing: exchanges and completions.
  let conveyancing = null;
  if (department === "conveyancing") {
    const in30 = addMonths(today, 1);
    const completedYear = rows.filter((r) => r.actualCompletion && r.actualCompletion >= addMonths(today, -12));
    const upcoming = open.filter((r) => r.targetCompletion && r.targetCompletion >= today && r.targetCompletion <= in30);
    conveyancing = {
      exchangesInPeriod: rows.filter((r) => r.actualExchange && r.actualExchange >= from).length,
      completionsInPeriod: rows.filter((r) => r.actualCompletion && r.actualCompletion >= from).length,
      completingNext30: upcoming.length,
      feesCompletingNext30: round(upcoming.reduce((s, r) => s + r.stillToBill, 0)),
      averageWeeksToComplete: completedYear.length
        ? Math.round(completedYear.reduce((s, r) => s + daysBetween(r.opened, r.actualCompletion), 0) / completedYear.length / 7)
        : null,
    };
  }

  return {
    period, periodLabel: PERIODS[period], from, today, department: department || null,
    totals: {
      openFiles: open.length,
      newInPeriod: newInPeriod.length,
      closedInPeriod: closedInPeriod.length,
      expectedFees: sum(open, "expectedFee"),
      stillToBill: sum(open, "stillToBill"),
      wip: sum(open, "wip"),
      billedInPeriod: sum(rows, "billedInPeriod"),
      noFeeRecorded: open.filter((r) => r.expectedFee === null).length,
      needingAttention: open.filter((r) => r.reasons.length).length,
      fileReviewsOverdue: open.filter((r) => r.reviewOverdue).length,
      averageAgeDays: open.length ? Math.round(open.reduce((s, r) => s + r.ageDays, 0) / open.length) : null,
      hoursInPeriod: round(feeEarners.reduce((s, e) => s + e.hours, 0)),
    },
    feeEarners,
    stages: [...stageCounts.entries()].map(([name, count]) => ({ name, count })),
    trend,
    conveyancing,
    attention: open.filter((r) => r.reasons.length)
      .sort((a, b) => b.reasons.length - a.reasons.length || b.ageDays - a.ageDays)
      .slice(0, 25)
      .map((r) => ({ id: r.id, reference: r.reference, address: r.address, client: r.client, feeEarnerName: r.feeEarnerName, stage: r.stage, reasons: r.reasons })),
    largestUnbilled: [...open].sort((a, b) => b.stillToBill - a.stillToBill).slice(0, 10)
      .filter((r) => r.stillToBill > 0)
      .map((r) => ({ id: r.id, reference: r.reference, address: r.address, client: r.client, feeEarnerName: r.feeEarnerName, stage: r.stage, stillToBill: r.stillToBill, wip: r.wip })),
  };
}

module.exports = { departmentReport, expectedFee, PERIODS };
