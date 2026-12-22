/**
 * Spotting when two people edit the same record at once.
 *
 * With a save, the screen sends `expected`: the values of the fields being
 * changed as they were when the person opened the record. If someone else has
 * since changed one of those fields (to something other than what this person
 * is now saving), the save is refused with 409 and says who changed what, so
 * nobody's work is silently overwritten. Fields the person isn't changing are
 * never compared, so edits to different parts of a file don't clash.
 */

/** Values as compared: blanks (and an unticked box) are equal, numbers by value, objects by content. */
function normalise(v) {
  if (v === null || v === undefined || v === "" || v === false) return "";
  if (v instanceof Date) return v.toISOString();
  if (typeof v === "object") return JSON.stringify(sortKeys(v));
  const s = String(v).trim();
  if (/^-?\d+(\.\d+)?$/.test(s)) return String(Number(s));
  return s;
}
function sortKeys(v) {
  if (Array.isArray(v)) return v.map(sortKeys);
  if (v && typeof v === "object") return Object.fromEntries(Object.keys(v).sort().map((k) => [k, sortKeys(v[k])]));
  return v;
}

const label = (key) => key.replace(/([A-Z])/g, " $1").toLowerCase().replace(/^./, (c) => c);

/**
 * Returns null when it's safe to save, or the 409 body when it isn't.
 *   current   the record as it is now (DB column names), with last_edited_by_name / last_edited_at
 *   body      what is being saved (API names); expected: the values when the person started
 *   fields    { apiName: column }
 */
function findConflict(current, body, fields) {
  const expected = body.expected;
  if (!expected || typeof expected !== "object") return null;
  const clashes = [];
  for (const [key, column] of Object.entries(fields)) {
    if (!(key in body) || !(key in expected)) continue;
    const now = normalise(current[column]);
    if (now !== normalise(expected[key]) && now !== normalise(body[key])) clashes.push(key);
  }
  if (!clashes.length) return null;
  const who = current.last_edited_by_name || "Someone else";
  const at = current.last_edited_at ? new Date(current.last_edited_at) : null;
  const when = at
    ? `${at.toLocaleTimeString("en-GB", { timeZone: "Europe/London", hour: "2-digit", minute: "2-digit" })} on ${at.toLocaleDateString("en-GB", { timeZone: "Europe/London", day: "numeric", month: "short" })}`
    : null;
  return {
    error: `${who} changed the ${clashes.map(label).join(", ")} ${when ? `at ${when} ` : ""}after you opened this. Your changes haven't been saved — reload to see theirs, then make yours again.`,
    conflict: true,
    fields: clashes,
    changedBy: current.last_edited_by_name || null,
    changedAt: current.last_edited_at || null,
  };
}

module.exports = { findConflict, normalise };
