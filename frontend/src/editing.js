/**
 * Saving edits safely when several people work on the same record.
 *
 * changedOnly(next, before)  keeps just the fields the person actually changed,
 *   and returns them with `expected`: their values when the record was opened.
 *   The server refuses the save (409) if someone else changed one of those
 *   fields in the meantime, rather than silently overwriting their work.
 * isConflict(err)            whether a save failed for that reason.
 */
import { confirmAction } from "./notify";

const norm = (v) => {
  if (v === null || v === undefined || v === "" || v === false) return "";
  if (typeof v === "object") return JSON.stringify(v);
  const s = String(v).trim();
  return /^-?\d+(\.\d+)?$/.test(s) ? String(Number(s)) : s;
};

export function changedOnly(next, before) {
  const patch = {};
  const expected = {};
  for (const [k, v] of Object.entries(next)) {
    if (norm(v) === norm(before[k])) continue;
    patch[k] = v;
    expected[k] = before[k] === undefined ? null : before[k];
  }
  return Object.keys(patch).length ? { ...patch, expected } : null;
}

export const isConflict = (err) => err?.status === 409 && err?.data?.conflict;

/** Shows the clash and offers to reload; resolves true if the person reloaded. */
export async function offerReload(err, reload) {
  const go = await confirmAction(err.message, { confirmLabel: "Reload now", cancelLabel: "Not yet" });
  if (go) await reload();
  return go;
}
