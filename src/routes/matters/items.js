/** Matters: editing and deleting items on a file (documents, enquiries, tasks…), with who may do it. */
const { addedByOrResponsible, deleteRoute, editRoute, undertakingGuard } = require("./shared");

deleteRoute("/:id/deadlines/:deadlineId", "deadlines", "deadlineId", "Deadline", (d) => `diary entry "${d.title}"`, null, addedByOrResponsible("diary entry"));

deleteRoute("/:id/parties/:partyId", "matter_parties", "partyId", "Party", (p) => `${p.role.toLowerCase()} "${p.name}"`);

deleteRoute("/:id/documents/:documentId", "documents", "documentId", "Document", (d) => `document "${d.name}"${d.file_name ? " and its file" : ""}`, null, addedByOrResponsible("document"));

deleteRoute("/:id/emails/:emailId", "emails", "emailId", "Email", (e) => `email log "${e.subject}"`,
  (db, e) => db.query(`UPDATE enquiries SET source_email_id = NULL WHERE source_email_id = $1`, [e.id]));

deleteRoute("/:id/enquiries/:enquiryId", "enquiries", "enquiryId", "Enquiry", (q) => `enquiry ${q.number}: "${q.question}"`);

deleteRoute("/:id/searches/:searchId", "searches", "searchId", "Search", (x) => `search "${x.type}"`);

deleteRoute("/:id/undertakings/:undertakingId", "undertakings", "undertakingId", "Undertaking", (u) => `undertaking "${u.description}"`, null, undertakingGuard);

deleteRoute("/:id/tasks/:taskId", "tasks", "taskId", "Task", (t) => `task "${t.description}"`);

editRoute("/:id/documents/:documentId", "documents", "documentId", "Document", {
  name: { column: "name", required: true }, category: { column: "category", required: true },
  date: { column: "doc_date" }, notes: { column: "notes" },
}, (d) => `document "${d.name}"`);

editRoute("/:id/enquiries/:enquiryId", "enquiries", "enquiryId", "Enquiry", {
  question: { column: "question", required: true },
}, (q) => `enquiry ${q.number}`);

editRoute("/:id/undertakings/:undertakingId", "undertakings", "undertakingId", "Undertaking", {
  direction: { column: "direction", required: true, oneOf: ["given", "received"] },
  description: { column: "description", required: true }, party: { column: "party" }, dateGiven: { column: "date_given" },
}, (u) => `undertaking "${u.description}"`, undertakingGuard);

editRoute("/:id/emails/:emailId", "emails", "emailId", "Email", {
  subject: { column: "subject", required: true }, body: { column: "body" },
}, (e) => `email log "${e.subject}"`);
