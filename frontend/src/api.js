const API_URL = import.meta.env.VITE_API_URL || "http://localhost:4000";

let authToken = null;
let onUnauthorized = null;

export function setAuthToken(token) {
  authToken = token;
  if (token) sessionStorage.setItem("vjc_token", token);
  else sessionStorage.removeItem("vjc_token");
}

export function getStoredToken() {
  return sessionStorage.getItem("vjc_token");
}

/** Registered once by App on mount so a 401 anywhere can bounce back to the login screen. */
export function setUnauthorizedHandler(fn) {
  onUnauthorized = fn;
}

async function request(path, { method = "GET", body, formData, skipAuth = false, blob = false } = {}) {
  // FormData sets its own multipart Content-Type (with boundary), so only
  // JSON bodies get an explicit one.
  const headers = formData ? {} : { "Content-Type": "application/json" };
  if (!skipAuth && authToken) headers.Authorization = `Bearer ${authToken}`;

  const res = await fetch(`${API_URL}${path}`, {
    method,
    headers,
    body: formData || (body !== undefined ? JSON.stringify(body) : undefined),
  });

  if (res.status === 401 && !skipAuth) {
    onUnauthorized?.();
    throw new Error("Session expired — please log in again.");
  }

  if (res.status === 204) return null;
  if (blob && res.ok) {
    const b = await res.blob();
    // Drafted letters: the precedent is overdue for its review against current law.
    b.reviewOverdue = res.headers.get("X-Precedent-Review-Overdue") === "1";
    return b;
  }

  let data;
  try {
    data = await res.json();
  } catch (e) {
    data = null;
  }

  if (!res.ok) {
    const err = new Error(data?.error || `Request failed (${res.status})`);
    err.status = res.status;
    err.data = data;
    throw err;
  }
  return data;
}

export const api = {
  reportClientError: (body) => request("/client-errors", { method: "POST", body }),
  // ---- Auth ----
  login: (email, password) => request("/auth/login", { method: "POST", body: { email, password }, skipAuth: true }),
  register: (payload) => request("/auth/register", { method: "POST", body: payload, skipAuth: true }),
  me: () => request("/auth/me"),
  changePassword: (currentPassword, newPassword) =>
    request("/auth/change-password", { method: "POST", body: { currentPassword, newPassword } }),

  // ---- Matters ----
  getMatters: (params = {}) => {
    const qs = new URLSearchParams(
      Object.fromEntries(Object.entries(params).filter(([, v]) => v !== undefined && v !== null && v !== ""))
    ).toString();
    return request(`/matters${qs ? `?${qs}` : ""}`);
  },
  getMatter: (id) => request(`/matters/${id}`),
  getReportOnTitle: (id) => request(`/matters/${id}/report-on-title`, { blob: true }),
  getDocumentTemplates: () => request("/matters/document-templates"),
  confirmPreExchangeReview: (id) => request(`/matters/${id}/pre-exchange-review/confirm`, { method: "POST" }),
  resetPreExchangeReview: (id) => request(`/matters/${id}/pre-exchange-review/reset`, { method: "POST" }),
  generateDocument: (id, template) => request(`/matters/${id}/generate/${template}`, { blob: true }),
  // Precedents & legal figures (keeping standard documents in line with the law)
  getCompliance: () => request("/compliance"),
  getReviewsDue: (mine = true) => request(`/compliance/reviews-due${mine ? "?mine=true" : ""}`),
  getPrecedent: (key) => request(`/compliance/precedents/${key}`),
  savePrecedent: (key, data) => request(`/compliance/precedents/${key}`, { method: "PUT", body: data }),
  precedentToStandard: (key, changeNote) => request(`/compliance/precedents/${key}/standard`, { method: "POST", body: { changeNote } }),
  addFigure: (data) => request("/compliance/figures", { method: "POST", body: data }),
  saveFigure: (key, data) => request(`/compliance/figures/${key}`, { method: "POST", body: data }),
  markReviewed: (kind, key, note) => request(`/compliance/review/${kind}/${key}`, { method: "POST", body: { note } }),
  updateComplianceItem: (kind, key, data) => request(`/compliance/items/${kind}/${key}`, { method: "PATCH", body: data }),
  addBankDetails: (id, details) => request(`/matters/${id}/bank-details`, { method: "POST", body: details }),
  verifyBankDetails: (id, bankId, method, note) => request(`/matters/${id}/bank-details/${bankId}/verify`, { method: "POST", body: { method, note } }),
  createMatter: (payload) => request("/matters", { method: "POST", body: payload }),
  importMatters: (rows, dryRun) => request("/matters/import", { method: "POST", body: { rows, dryRun } }),
  updateMatter: (id, patch) => request(`/matters/${id}`, { method: "PATCH", body: patch }),
  setStage: (id, stageIndex) => request(`/matters/${id}/stage`, { method: "POST", body: { stageIndex } }),
  requestStage: (id, stageIndex, note) => request(`/matters/${id}/stage-requests`, { method: "POST", body: { stageIndex, note } }),
  decideStageRequest: (id, requestId, approve, note) =>
    request(`/matters/${id}/stage-requests/${requestId}/decision`, { method: "POST", body: { approve, note } }),
  withdrawStageRequest: (id, requestId) => request(`/matters/${id}/stage-requests/${requestId}`, { method: "DELETE" }),
  getPendingSignoffs: () => request("/matters/sign-offs/pending"),
  addNote: (id, text) => request(`/matters/${id}/notes`, { method: "POST", body: { text } }),

  addDocument: (id, doc) => request(`/matters/${id}/documents`, { method: "POST", body: doc }),
  uploadDocumentFile: (id, documentId, file) => {
    const formData = new FormData();
    formData.append("file", file);
    return request(`/matters/${id}/documents/${documentId}/file`, { method: "PUT", formData });
  },
  getDocumentFile: (id, documentId) => request(`/matters/${id}/documents/${documentId}/file`, { blob: true }),
  // Wills, Trusts & Probate
  updateDetails: (id, details) => request(`/matters/${id}/details`, { method: "PATCH", body: details }),
  // Ordering searches through the firm's search provider
  getSearchProvider: () => request("/search-orders/provider"),
  orderSearches: (id, codes) => request(`/matters/${id}/search-orders`, { method: "POST", body: { codes } }),
  refreshSearchOrder: (id, orderId) => request(`/matters/${id}/search-orders/${orderId}/refresh`, { method: "POST" }),
  simulateSearchOrder: (id, orderId) => request(`/matters/${id}/search-orders/${orderId}/simulate`, { method: "POST" }),
  // Lists kept on a matter (offers, schedule of loss, charges…)
  addListItem: (id, list, item) => request(`/matters/${id}/lists/${list}`, { method: "POST", body: item }),
  updateListItem: (id, list, itemId, patch) => request(`/matters/${id}/lists/${list}/${itemId}`, { method: "PATCH", body: patch }),
  deleteListItem: (id, list, itemId) => request(`/matters/${id}/lists/${list}/${itemId}`, { method: "DELETE" }),
  getListDocument: (id, list) => request(`/matters/${id}/lists/${list}/document`, { blob: true }),
  // Family
  addFamilyAsset: (id, item) => request(`/matters/${id}/family-assets`, { method: "POST", body: item }),
  updateFamilyAsset: (id, itemId, patch) => request(`/matters/${id}/family-assets/${itemId}`, { method: "PATCH", body: patch }),
  deleteFamilyAsset: (id, itemId) => request(`/matters/${id}/family-assets/${itemId}`, { method: "DELETE" }),
  getAssetSchedule: (id) => request(`/matters/${id}/asset-schedule`, { blob: true }),
  addChild: (id, child) => request(`/matters/${id}/children`, { method: "POST", body: child }),
  updateChild: (id, childId, patch) => request(`/matters/${id}/children/${childId}`, { method: "PATCH", body: patch }),
  deleteChild: (id, childId) => request(`/matters/${id}/children/${childId}`, { method: "DELETE" }),
  addEstateItem: (id, item) => request(`/matters/${id}/estate-items`, { method: "POST", body: item }),
  updateEstateItem: (id, itemId, patch) => request(`/matters/${id}/estate-items/${itemId}`, { method: "PATCH", body: patch }),
  deleteEstateItem: (id, itemId) => request(`/matters/${id}/estate-items/${itemId}`, { method: "DELETE" }),
  addBeneficiary: (id, b) => request(`/matters/${id}/beneficiaries`, { method: "POST", body: b }),
  updateBeneficiary: (id, bId, patch) => request(`/matters/${id}/beneficiaries/${bId}`, { method: "PATCH", body: patch }),
  deleteBeneficiary: (id, bId) => request(`/matters/${id}/beneficiaries/${bId}`, { method: "DELETE" }),
  getEstateAccount: (id) => request(`/matters/${id}/estate-account`, { blob: true }),
  getDeathLetter: (id, itemId) => request(`/matters/${id}/estate-items/${itemId}/letter`, { blob: true }),
  getPaymentLetter: (id, bId) => request(`/matters/${id}/beneficiaries/${bId}/letter`, { blob: true }),
  getSafeCustody: (search, withdrawn) => request(`/safe-custody?search=${encodeURIComponent(search || "")}${withdrawn ? "&withdrawn=true" : ""}`),
  addSafeCustody: (entry) => request("/safe-custody", { method: "POST", body: entry }),
  withdrawSafeCustody: (entryId, body) => request(`/safe-custody/${entryId}/withdraw`, { method: "POST", body }),
  moveDocument: (id, documentId, folderId) => request(`/matters/${id}/documents/${documentId}/folder`, { method: "PUT", body: { folderId } }),
  addFolder: (id, name) => request(`/matters/${id}/folders`, { method: "POST", body: { name } }),
  updateFolder: (id, folderId, patch) => request(`/matters/${id}/folders/${folderId}`, { method: "PATCH", body: patch }),
  deleteFolder: (id, folderId) => request(`/matters/${id}/folders/${folderId}`, { method: "DELETE" }),
  addStandardFolders: (id) => request(`/matters/${id}/folders/standard`, { method: "POST" }),

  addEmail: (id, email) => request(`/matters/${id}/emails`, { method: "POST", body: email }),
  matchEmail: (id, emailId) => request(`/matters/${id}/emails/${emailId}/match`, { method: "POST" }),

  addEnquiry: (id, question) => request(`/matters/${id}/enquiries`, { method: "POST", body: { question } }),
  addStandardEnquiries: (id, questions) => request(`/matters/${id}/enquiries/bulk`, { method: "POST", body: { questions } }),
  setEnquiryStatus: (id, enquiryId, status) =>
    request(`/matters/${id}/enquiries/${enquiryId}/status`, { method: "PATCH", body: { status } }),
  addEnquiryReply: (id, enquiryId, payload) =>
    request(`/matters/${id}/enquiries/${enquiryId}/replies`, { method: "POST", body: payload }),
  addEnquiryComment: (id, enquiryId, comment) =>
    request(`/matters/${id}/enquiries/${enquiryId}/comments`, { method: "POST", body: { comment } }),

  addSearch: (id, search) => request(`/matters/${id}/searches`, { method: "POST", body: search }),
  updateSearch: (id, searchId, patch) => request(`/matters/${id}/searches/${searchId}`, { method: "PATCH", body: patch }),

  addUndertaking: (id, undertaking) => request(`/matters/${id}/undertakings`, { method: "POST", body: undertaking }),
  dischargeUndertaking: (id, undertakingId, dateDischarged) =>
    request(`/matters/${id}/undertakings/${undertakingId}/discharge`, { method: "PATCH", body: { dateDischarged } }),

  addTask: (id, task) => request(`/matters/${id}/tasks`, { method: "POST", body: task }),
  addTasks: (id, tasks) => request(`/matters/${id}/tasks/bulk`, { method: "POST", body: { tasks } }),
  updateTask: (id, taskId, patch) => request(`/matters/${id}/tasks/${taskId}`, { method: "PATCH", body: patch }),
  getTasks: (mine) => request(`/tasks${mine ? "?mine=true" : ""}`),
  getUpcoming: (days = 7) => request(`/matters/upcoming?days=${days}`),
  getUndertakings: (status) => request(`/undertakings${status ? `?status=${status}` : ""}`),
  getDepartmentReport: ({ department, period }) => request(`/reports/department?period=${encodeURIComponent(period)}${department ? `&department=${encodeURIComponent(department)}` : ""}`),
  // Quality scheme (CQS) records
  getQualityOverview: () => request(`/quality/overview`),
  updateQualitySettings: (payload) => request(`/quality/settings`, { method: "PATCH", body: payload }),
  recordOtherSideCheck: (matterId, payload) => request(`/quality/matters/${matterId}/other-side-check`, { method: "POST", body: payload }),
  recordFileReview: (matterId, payload) => request(`/quality/matters/${matterId}/file-reviews`, { method: "POST", body: payload }),
  completeReviewActions: (matterId, reviewId, payload) => request(`/quality/matters/${matterId}/file-reviews/${reviewId}/actions-done`, { method: "POST", body: payload }),
  getFileReviews: () => request(`/quality/file-reviews`),
  getTraining: () => request(`/quality/training`),
  addTraining: (payload) => request(`/quality/training`, { method: "POST", body: payload }),
  deleteTraining: (id) => request(`/quality/training/${id}`, { method: "DELETE" }),
  setTrainingRequired: (userId, cqsTrainingRequired) => request(`/quality/training/staff/${userId}`, { method: "PATCH", body: { cqsTrainingRequired } }),
  getComplaints: () => request(`/quality/complaints`),
  addComplaint: (payload) => request(`/quality/complaints`, { method: "POST", body: payload }),
  updateComplaint: (id, payload) => request(`/quality/complaints/${id}`, { method: "PATCH", body: payload }),
  getPolicies: () => request(`/quality/policies`),
  addPolicy: (payload) => request(`/quality/policies`, { method: "POST", body: payload }),
  updatePolicy: (id, payload) => request(`/quality/policies/${id}`, { method: "PATCH", body: payload }),
  reviewPolicy: (id, payload) => request(`/quality/policies/${id}/review`, { method: "POST", body: payload }),
  getBilling: (id) => request(`/matters/${id}/billing`),
  addTime: (id, payload) => request(`/matters/${id}/time`, { method: "POST", body: payload }),
  updateTime: (id, entryId, patch) => request(`/matters/${id}/time/${entryId}`, { method: "PATCH", body: patch }),
  createBill: (id, payload) => request(`/matters/${id}/bills`, { method: "POST", body: payload }),
  issueBill: (id, billId) => request(`/matters/${id}/bills/${billId}/issue`, { method: "POST" }),
  cancelBill: (id, billId, reason) => request(`/matters/${id}/bills/${billId}/cancel`, { method: "POST", body: { reason } }),
  getBillDocument: (id, billId) => request(`/matters/${id}/bills/${billId}/document`, { blob: true }),
  getTimesheet: (from, to) => request(`/time?from=${from}&to=${to}`),
  addDeadline: (id, payload) => request(`/matters/${id}/deadlines`, { method: "POST", body: payload }),
  updateDeadline: (id, deadlineId, patch) => request(`/matters/${id}/deadlines/${deadlineId}`, { method: "PATCH", body: patch }),
  getDiary: (days, mine) => request(`/deadlines?days=${days}${mine ? "&mine=true" : ""}`),
  conflictCheck: (names, { excludeClientIds = [], matterId } = {}) =>
    request("/clients/conflict-check", { method: "POST", body: { names, excludeClientIds, matterId } }),
  getClients: (search) => request(`/clients${search ? `?search=${encodeURIComponent(search)}` : ""}`),
  getClient: (id) => request(`/clients/${id}`),
  createClient: (payload) => request("/clients", { method: "POST", body: payload }),
  updateClient: (id, patch) => request(`/clients/${id}`, { method: "PATCH", body: patch }),
  recordIdCheck: (id, payload) => request(`/clients/${id}/id-check`, { method: "POST", body: payload }),
  getClientCdd: (id) => request(`/clients/${id}/cdd`),
  requestIdCheck: (id, payload) => request(`/clients/${id}/cdd/request`, { method: "POST", body: payload }),
  recordIdDocs: (id, payload) => request(`/clients/${id}/cdd/record`, { method: "POST", body: payload }),
  refreshIdCheck: (id, checkId) => request(`/clients/${id}/cdd/${checkId}/refresh`, { method: "POST", body: {} }),
  simulateIdCheck: (id, checkId) => request(`/clients/${id}/cdd/${checkId}/simulate`, { method: "POST", body: {} }),
  signOffIdCheck: (id, checkId, payload) => request(`/clients/${id}/cdd/${checkId}/sign-off`, { method: "POST", body: payload }),
  cancelIdCheck: (id, checkId) => request(`/clients/${id}/cdd/${checkId}/cancel`, { method: "POST", body: {} }),
  addMatterClient: (id, payload) => request(`/matters/${id}/clients`, { method: "POST", body: payload }),
  removeMatterClient: (id, clientId) => request(`/matters/${id}/clients/${clientId}`, { method: "DELETE" }),
  addParty: (id, payload) => request(`/matters/${id}/parties`, { method: "POST", body: payload }),
  deleteItem: (id, kind, itemId) => request(`/matters/${id}/${kind}/${itemId}`, { method: "DELETE" }),
  editItem: (id, kind, itemId, patch) => request(`/matters/${id}/${kind}/${itemId}`, { method: "PATCH", body: patch }),
  completeTask: (id, taskId) => request(`/matters/${id}/tasks/${taskId}/complete`, { method: "PATCH" }),
  reopenTask: (id, taskId) => request(`/matters/${id}/tasks/${taskId}/reopen`, { method: "PATCH" }),

  linkMatter: (id, linkedId) => request(`/matters/${id}/links/${linkedId}`, { method: "PUT" }),
  unlinkMatter: (id, linkedId) => request(`/matters/${id}/links/${linkedId}`, { method: "DELETE" }),

  // ---- Users & firm settings ----
  getUsers: () => request("/users"),
  createUser: (payload) => request("/users", { method: "POST", body: payload }),
  updateUser: (id, patch) => request(`/users/${id}`, { method: "PATCH", body: patch }),
  resetUserPassword: (id, password) => request(`/users/${id}/reset-password`, { method: "POST", body: { password } }),
  getStaffAudit: () => request("/users/audit"),

  getFirmSettings: () => request("/settings"),
  updateFirmSettings: (patch) => request("/settings", { method: "PATCH", body: patch }),
};
