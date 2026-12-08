/**
 * The logged-in user's role, for screens that hide actions the server would
 * refuse (the server enforces every rule; this only avoids offering them).
 */
let role = null;
export const setCurrentRole = (r) => { role = r || null; };
/** Secretaries and assistants prepare work; fee earners and supervisors sign it off. */
export const isSupportStaff = () => role === "secretary" || role === "assistant";
