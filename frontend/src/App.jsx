import { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AlertTriangle, Archive, BarChart3, Bell, Calendar, ChevronLeft, ChevronRight, Clock, Gavel, ListChecks, Lock, LogOut, Plus, Scale, Search, Settings as SettingsIcon, ShieldCheck, Upload, Users } from "lucide-react";
import Login from "./Login";
import { APP_NAME, APP_TAGLINE } from "./brand";
import { DictationContext } from "./Dictation";
import { Notifications, confirmAction, notify } from "./notify";
import { setFigures } from "./figures";
import { setCurrentRole } from "./session";
import { areaName, areaOf, isClosed, isConveyancing, registerAreas, stagesOf } from "./areas";
import { ClientsPanel } from "./Clients";
import { DiaryCard, DiaryPanel } from "./Diary";
import { SafeCustodyPanel } from "./PrivateClient";
import { changedOnly, isConflict, offerReload } from "./editing";
import { RecordTimerModal, TimerChip, TimesheetPanel } from "./Billing";
import "./App.css";
import { todayISO } from "./format";
import { api, getStoredToken, setAuthToken, setUnauthorizedHandler } from "./api";
import { adaptMatter, adaptTaskRow, toApiMatterPatch, toApiNewMatter } from "./adapters";
import { AddDocForm, AddEmailForm, AddEnquiryForm, AddNoteForm, AddSearchForm, AddTaskForm, AddUndertakingForm, ConfirmReviewForm, DischargeUndertakingForm, EditItemForm, EmailEnquiriesModal, StandardEnquiriesModal, StandardSearchesModal, StandardTasksForm, UpdateSearchForm } from "./ItemForms";
import { ChangePasswordForm, GlobalTasksPanel, ThisWeekCard, UndertakingsPanel } from "./Panels";
import { DOC_VIEWABLE_TYPES, DeptTag, EXCHANGE_INDEX, StagePill, TypeTag, checkDocFile, daysSince, formatDate, formatMoney, greeting, isOverdue, isSupportRole, lastActivityDate, localISO, needsAttention, staleFiles } from "./matterHelpers";
import { EditMatterForm, NewMatterForm } from "./MatterForms";
import { MatterDetail, StageRequestForm } from "./MatterDetail";

// Whole-screen pages most people open now and then: downloaded only when first
// opened, so the system starts faster.
const fromAdmin = (name) => lazy(() => import("./Admin").then((m) => ({ default: m[name] })));
const SettingsPanel = fromAdmin("SettingsPanel");
const StaffPanel = fromAdmin("StaffPanel");
const ImportMattersForm = fromAdmin("ImportMattersForm");
const OutlookConsentModal = fromAdmin("OutlookConsentModal");
const PrecedentsPanel = lazy(() => import("./Precedents").then((m) => ({ default: m.PrecedentsPanel })));

const QualityPanel = lazy(() => import("./QualityPanel").then((m) => ({ default: m.QualityPanel })));

const DepartmentReportPanel = lazy(() => import("./DepartmentReport").then((m) => ({ default: m.DepartmentReportPanel })));

/** Shown for the moment a page is downloading. */
const PanelLoading = () => (
  <div className="ac-overlay center"><div className="ac-modal" style={{ textAlign: "center", color: "var(--slate)" }}>Loading…</div></div>
);

/* ---------------------------------------------------------------------- */
/* Main App                                                                */
/* ---------------------------------------------------------------------- */

export default function App() {
  // ---- Auth ----
  const [authUser, setAuthUser] = useState(null);
  const [authChecked, setAuthChecked] = useState(false);

  useEffect(() => {
    setUnauthorizedHandler(() => {
      setAuthToken(null);
      setAuthUser(null);
    });
    const token = getStoredToken();
    if (!token) {
      setAuthChecked(true);
      return;
    }
    setAuthToken(token);
    api
      .me()
      .then((u) => setAuthUser(u))
      .catch(() => setAuthToken(null))
      .finally(() => setAuthChecked(true));
  }, []);

  function handleLoggedIn(user) {
    setAuthUser(user);
    // The login response doesn't carry departments; /auth/me does.
    api.me().then(setAuthUser).catch(() => {});
  }

  function logOut() {
    setAuthToken(null);
    setAuthUser(null);
    setSelectedId(null);
  }

  // ---- Matters list (server-filtered, server-paginated) ----
  // The list as the server sent it; fee earner names are filled in from the
  // staff list here, so the list needn't be fetched again when that arrives.
  const [matterRows, setMatterRows] = useState([]);
  const [matterTotal, setMatterTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [listError, setListError] = useState("");
  const [users, setUsers] = useState([]);
  const [settings, setSettings] = useState({ outlookConnected: false, autoFile: true, domain: "", staleDays: 14, currentUser: "" });
  const [showSettings, setShowSettings] = useState(false);
  // Departments this person works in (and the firm runs), in catalogue order.
  const firmDepartments = settings.departments || ["conveyancing"];
  const myDepartments = !authUser ? [] : authUser.allDepartments || authUser.role === "admin"
    ? firmDepartments
    : firmDepartments.filter((d) => (authUser.departments || ["conveyancing"]).includes(d));
  const conveyancingUser = myDepartments.includes("conveyancing");
  const [showChangePassword, setShowChangePassword] = useState(false);
  const [showOutlookConsent, setShowOutlookConsent] = useState(false);
  const [selectedId, setSelectedId] = useState(null);
  const [selectedDetail, setSelectedDetail] = useState(null);
  const [search, setSearch] = useState("");
  const [typeFilter, setTypeFilter] = useState("All");
  const [deptFilter, setDeptFilter] = useState("All");
  // The department the list is showing, when it's just one (for its type filters).
  const listDepartment = deptFilter !== "All" ? deptFilter : myDepartments.length === 1 ? myDepartments[0] : null;
  const [showClosed, setShowClosed] = useState(false); // working list: open files unless asked
  const [myMattersOnly, setMyMattersOnly] = useState(false);
  const [visibleCount, setVisibleCount] = useState(20);
  const [showNewMatter, setShowNewMatter] = useState(false);
  const [showImport, setShowImport] = useState(false);
  const [showStaff, setShowStaff] = useState(false);
  const [showUndertakings, setShowUndertakings] = useState(false);
  const [showQuality, setShowQuality] = useState(false);
  const [showDeptReport, setShowDeptReport] = useState(false);
  const [showSafeCustody, setShowSafeCustody] = useState(false);
  // A task picked in the firm-wide task list: the matter opens where it's done (see MatterDetail).
  const [pendingTask, setPendingTask] = useState(null);
  const [clientsPanel, setClientsPanel] = useState(null); // null | { clientId }
  const [showDiary, setShowDiary] = useState(false);
  const [showTimesheet, setShowTimesheet] = useState(false);
  const [stoppingTimer, setStoppingTimer] = useState(null);
  const [homeRefresh, setHomeRefresh] = useState(0);
  const [editingItem, setEditingItem] = useState(null); // { kind, item }
  const [stageRequestDraft, setStageRequestDraft] = useState(null);
  const [showStandardTasks, setShowStandardTasks] = useState(false);
  const [pendingSignoffs, setPendingSignoffs] = useState([]);
  const [myTasks, setMyTasks] = useState([]);
  setCurrentRole(authUser?.role);
  const [reviewsDue, setReviewsDue] = useState([]); // precedents / legal figures due a review, mine
  const [showPrecedents, setShowPrecedents] = useState(null); // null | { focus }
  const refreshMyTasks = useCallback(() => {
    if (!authUser) return;
    api.getTasks(true).then((rows) => setMyTasks(rows.map(adaptTaskRow))).catch(() => {});
    api.getReviewsDue(true).then(setReviewsDue).catch(() => {});
  }, [authUser]);
  useEffect(() => { refreshMyTasks(); }, [refreshMyTasks]);
  const refreshSignoffs = useCallback(() => {
    if (!authUser || isSupportRole(authUser.role)) return setPendingSignoffs([]);
    api.getPendingSignoffs().then(setPendingSignoffs).catch(() => {});
  }, [authUser]);
  useEffect(() => { refreshSignoffs(); }, [refreshSignoffs]);
  // The case list folds away when a matter is opened, so the matter gets the full width.
  const [listOpen, setListOpen] = useState(true);
  const [showEditMatter, setShowEditMatter] = useState(false);
  const [showAddNote, setShowAddNote] = useState(false);
  const [activeTab, setActiveTab] = useState("overview");
  const [showAddDoc, setShowAddDoc] = useState(false);
  const [showAddEmail, setShowAddEmail] = useState(false);
  const [showAddEnquiry, setShowAddEnquiry] = useState(false);
  const [showStandardEnquiries, setShowStandardEnquiries] = useState(false);
  const [showEmailEnquiries, setShowEmailEnquiries] = useState(false);
  const [showAddSearch, setShowAddSearch] = useState(false);
  const [showStandardSearches, setShowStandardSearches] = useState(false);
  const [updatingSearch, setUpdatingSearch] = useState(null);
  const [showAddUndertaking, setShowAddUndertaking] = useState(false);
  const [dischargingUndertaking, setDischargingUndertaking] = useState(null);
  const [showAddTask, setShowAddTask] = useState(false);
  const [showTasksPanel, setShowTasksPanel] = useState(false);
  const [showConfirmReview, setShowConfirmReview] = useState(false);
  const [saveState, setSaveState] = useState("idle");

  // Logging out (or being logged out) clears everything the last person was
  // looking at, so the next person on this computer starts afresh.
  useEffect(() => {
    if (authUser) return;
    setSelectedId(null); setSelectedDetail(null); setMatterRows([]);
    setSearch(""); setTypeFilter("All"); setDeptFilter("All"); setShowClosed(false); setMyMattersOnly(false);
    setActiveTab("overview"); setClientsPanel(null); setShowDiary(false); setShowTimesheet(false); setStoppingTimer(null);
    setMyTasks([]); setReviewsDue([]); setShowPrecedents(null); setPendingSignoffs([]); setUsers([]); setDetailError("");
  }, [authUser]);

  // ---- Load users + firm settings once logged in ----
  useEffect(() => {
    if (!authUser) return;
    api.getUsers().then(setUsers).catch(() => {});
    api
      .getFirmSettings()
      .then((s) => {
        registerAreas(s.areas);
        setFigures(s.figures);
        setSettings((prev) => ({
          ...prev,
          departments: s.departments || ["conveyancing"],
          folderTemplates: s.folderTemplates || [],
          domain: s.domain || prev.domain,
          staleDays: s.stale_days ?? prev.staleDays,
          requireStageSignoff: s.require_stage_signoff ?? true,
          dictationEnabled: s.dictation_enabled ?? true,
          requireExchangeChecks: s.require_exchange_checks ?? true,
          searchProvider: s.search_provider || null,
          searchProviders: s.searchProviders || [],
          requireCdd: s.require_cdd ?? true,
          cddRecheckMonthsHigh: s.cdd_recheck_months_high ?? 12,
          cddRecheckMonthsStandard: s.cdd_recheck_months_standard ?? 36,
          idProvider: s.id_provider || null,
          idProviders: s.idProviders || [],
          currentUser: authUser.name,
        }));
      })
      .catch(() => setSettings((prev) => ({ ...prev, currentUser: authUser.name })));
  }, [authUser]);

  function saveSettings(patch) {
    setSettings((prev) => ({ ...prev, ...patch }));
    // Only domain / staleDays are real, persisted firm settings on the backend —
    // outlookConnected / autoFile remain local UI-only state (see the Settings
    // panel note: real Outlook integration is a Phase 2 backend feature).
    const firmPatch = {};
    if ("domain" in patch) firmPatch.domain = patch.domain;
    if ("staleDays" in patch) firmPatch.staleDays = patch.staleDays;
    if ("requireStageSignoff" in patch) firmPatch.requireStageSignoff = patch.requireStageSignoff;
    if ("dictationEnabled" in patch) firmPatch.dictationEnabled = patch.dictationEnabled;
    if ("requireExchangeChecks" in patch) firmPatch.requireExchangeChecks = patch.requireExchangeChecks;
    if (Object.keys(firmPatch).length) {
      const before = settings;
      api.updateFirmSettings(firmPatch).catch((err) => {
        setSettings(before); // put the screen back as it really is
        notify(err.message || "Couldn't save that setting.");
      });
    }
  }

  async function saveDepartments(departments) {
    try {
      const saved = await api.updateFirmSettings({ departments });
      setSettings((prev) => ({ ...prev, departments: saved.departments, folderTemplates: saved.folderTemplates || prev.folderTemplates }));
    } catch (err) {
      notify(err.message || "Couldn't change the departments.");
    }
  }

  // ---- Matters list ----
  // Search waits until typing pauses, rather than asking the server on every key.
  const [listSearch, setListSearch] = useState("");
  useEffect(() => {
    const t = setTimeout(() => setListSearch(search.trim()), 300);
    return () => clearTimeout(t);
  }, [search]);

  const listRequest = useRef(0);
  const refreshList = useCallback(async ({ background = false } = {}) => {
    if (!authUser) return;
    const request = ++listRequest.current; // only the latest request's answer is shown
    if (!background) setLoading(true);
    try {
      const filters = {
        type: typeFilter === "All" ? undefined : typeFilter,
        department: deptFilter === "All" ? undefined : deptFilter,
        showClosed: showClosed ? undefined : "false",
        search: listSearch || undefined,
        feeEarnerId: myMattersOnly ? authUser.id : undefined,
      };
      // The server sends at most 100 at a time, so fetch in pages up to what's wanted.
      let rows = [];
      let total = 0;
      for (let offset = 0; offset < visibleCount; offset += 100) {
        const page = await api.getMatters({ ...filters, limit: Math.min(100, visibleCount - offset), offset });
        rows = rows.concat(page.matters);
        total = page.pagination.total;
        if (rows.length >= total || page.matters.length === 0) break;
      }
      if (request !== listRequest.current) return;
      setMatterRows(rows);
      setMatterTotal(total);
      setListError("");
    } catch (err) {
      if (request === listRequest.current) setListError(err.message || "Couldn't load matters.");
    } finally {
      if (request === listRequest.current) setLoading(false);
    }
  }, [authUser, visibleCount, typeFilter, deptFilter, showClosed, listSearch, myMattersOnly]);
  const matters = useMemo(() => matterRows.map((m) => adaptMatter(m, users)), [matterRows, users]);

  useEffect(() => {
    refreshList({ background: visibleCount > 20 });
  }, [refreshList]);

  useEffect(() => {
    setVisibleCount(20);
  }, [listSearch, typeFilter, deptFilter, showClosed, myMattersOnly]);

  // ---- Selected matter detail ----
  // The matter currently wanted on screen: a slow response for a matter the
  // user has already moved away from is ignored rather than shown.
  const wantedMatter = useRef(null);
  const [detailError, setDetailError] = useState("");
  const refreshSelected = useCallback(
    async (id) => {
      wantedMatter.current = id;
      if (!id) {
        setSelectedDetail(null);
        return;
      }
      try {
        const detail = await api.getMatter(id);
        if (wantedMatter.current !== id) return;
        setSelectedDetail(adaptMatter(detail, users));
        setDetailError("");
      } catch (err) {
        if (wantedMatter.current !== id) return;
        setSelectedDetail(null);
        setDetailError(err.message || "Couldn't open this matter.");
      }
    },
    [users]
  );

  useEffect(() => {
    // Opening a different matter: don't show the previous one while it loads.
    setSelectedDetail((current) => (current && current.id === selectedId ? current : null));
    setDetailError("");
    refreshSelected(selectedId);
  }, [selectedId, refreshSelected]);

  /** Called after every mutation: re-pulls the open matter's full detail, and
   *  refreshes the list too since stage/dates/attention shown in the sidebar
   *  can change as a result of almost any edit. */
  async function afterMutation() {
    setSaveState("saving");
    await Promise.all([refreshSelected(selectedId), refreshList({ background: true })]);
    setSaveState("saved");
    refreshMyTasks();
    setHomeRefresh((n) => n + 1);
  }

  // ---- New matter ----
  async function addMatter(data) {
    try {
      const created = await api.createMatter(toApiNewMatter(data));
      await refreshList({ background: true });
      setSelectedId(created.id);
      setShowNewMatter(false);
      setActiveTab("overview");
    } catch (err) {
      notify(err.message || "Couldn't create the matter.");
    }
  }

  // ---- Stage ----
  async function setStage(id, idx) {
    const matter = id === selectedId ? selectedDetail : matters.find((m) => m.id === id);
    // Moving on with this stage's tasks still open is allowed, but say which first.
    if (matter?.tasks && idx > matter.currentStageIndex) {
      const open = matter.tasks.filter((t) => t.status === "Open" && t.stageIndex !== null && t.stageIndex <= matter.currentStageIndex);
      if (open.length) {
        const list = open.slice(0, 5).map((t) => `• ${t.description}`).join("\n");
        const proceed = await confirmAction(
          `${open.length} task${open.length === 1 ? " is" : "s are"} still open at this stage or earlier:\n${list}${open.length > 5 ? `\n…and ${open.length - 5} more` : ""}\n\nMove to ${stagesOf(matter)[idx]?.name} anyway? The open tasks stay on the file.`,
          { confirmLabel: "Move anyway" }
        );
        if (!proceed) return;
      }
    }
    // With the firm's exchange checks on, the server refuses (and explains) — only ask when they're off.
    if (matter && isConveyancing(matter) && settings.requireExchangeChecks === false && idx >= EXCHANGE_INDEX && idx > matter.currentStageIndex && !matter.preCompletionReview.confirmedBy) {
      const proceed = await confirmAction(
        `The pre-exchange review hasn't been confirmed on this file yet. Move to ${stagesOf(matter)[idx]?.name} anyway?`,
        { confirmLabel: "Move anyway", danger: true }
      );
      if (!proceed) return;
    }
    if (matter && matter.stageMovesNeedSignoff) {
      if (idx === matter.currentStageIndex) return;
      setStageRequestDraft({ matterId: id, stageIndex: idx });
      return;
    }
    try {
      await api.setStage(id, idx);
      await afterMutation();
    } catch (err) {
      notify(err.message || "Couldn't update the stage.");
    }
  }

  async function requestStage(id, idx, note) {
    await api.requestStage(id, idx, note);
    setStageRequestDraft(null);
    await afterMutation();
    refreshSignoffs();
  }

  async function decideStageRequest(id, requestId, approve, note) {
    await api.decideStageRequest(id, requestId, approve, note);
    await afterMutation();
    refreshSignoffs();
  }

  async function withdrawStageRequest(id, requestId) {
    try {
      await api.withdrawStageRequest(id, requestId);
      await afterMutation();
    } catch (err) {
      notify(err.message || "Couldn't withdraw the request.");
    }
  }

  // ---- Pre-exchange review ----
  async function toggleChecklistItem(id, item) {
    const matter = selectedDetail;
    if (!matter) return;
    const has = matter.preCompletionReview.checkedItems.includes(item);
    const checkedItems = has
      ? matter.preCompletionReview.checkedItems.filter((i) => i !== item)
      : [...matter.preCompletionReview.checkedItems, item];
    // Optimistic local update so the checkbox feels instant, reconciled by afterMutation().
    setSelectedDetail((prev) => (prev ? { ...prev, preCompletionReview: { ...prev.preCompletionReview, checkedItems } } : prev));
    try {
      await api.updateMatter(id, { preExchangeChecklist: checkedItems });
    } catch (err) {
      await refreshSelected(id);
    }
  }

  async function confirmPreCompletionReview(id) {
    try {
      await api.confirmPreExchangeReview(id); // recorded in the signed-in user's own name
      await afterMutation();
    } catch (err) {
      notify(err.message || "Couldn't confirm the review.");
    }
  }

  async function resetPreCompletionReview(id) {
    try {
      await api.resetPreExchangeReview(id);
      await afterMutation();
    } catch (err) {
      notify(err.message || "Couldn't reset the review.");
    }
  }

  // ---- Documents ----
  async function addDocument(id, doc, file) {
    let created;
    try {
      created = await api.addDocument(id, doc);
    } catch (err) {
      notify(err.message || "Couldn't add the document.");
      return;
    }
    if (file) {
      try {
        await api.uploadDocumentFile(id, created.id, file);
      } catch (err) {
        notify(`The document was recorded, but the file didn't upload: ${err.message} You can attach it again from the Documents tab.`);
      }
    }
    await afterMutation();
    setShowAddDoc(false);
  }

  async function attachDocumentFile(id, documentId, file) {
    const problem = checkDocFile(file);
    if (problem) return notify(problem);
    try {
      await api.uploadDocumentFile(id, documentId, file);
      await afterMutation();
    } catch (err) {
      notify(err.message || "Couldn't upload the file.");
    }
  }

  async function downloadReportOnTitle(matter) {
    try {
      const blob = await api.getReportOnTitle(matter.id);
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `Report on Title - ${matter.reference}.docx`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 60_000);
      await refreshSelected(matter.id); // picks up the "generated" activity entry
    } catch (err) {
      notify(err.message || "Couldn't generate the report.");
    }
  }

  async function downloadGeneratedDocument(matter, template) {
    try {
      const blob = await api.generateDocument(matter.id, template.key);
      if (blob.reviewOverdue) notify(`The ${template.title.toLowerCase()} precedent is overdue for its review against current law — check the wording carefully before sending.`, "info");
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `${template.title} - ${matter.reference}.docx`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 60_000);
      await refreshSelected(matter.id);
    } catch (err) {
      notify(err.message || "Couldn't generate the document.");
    }
  }

  async function addBankDetails(id, details) {
    await api.addBankDetails(id, details); // errors shown by the form
    await refreshSelected(id);
    notify("Bank details saved. They must be verified by phone before any money is sent.", "info");
  }

  async function verifyBankDetails(id, bankId, method, note) {
    await api.verifyBankDetails(id, bankId, method, note);
    await refreshSelected(id);
    notify("Bank details marked as verified.", "success");
  }

  async function openDocumentFile(id, doc, download) {
    // Open the tab now, while we still have the click — browsers block
    // window.open calls made after an await.
    const viewer = download ? null : window.open("", "_blank");
    try {
      const blob = await api.getDocumentFile(id, doc.id);
      const url = URL.createObjectURL(blob);
      if (viewer && DOC_VIEWABLE_TYPES.includes(blob.type)) {
        viewer.location.href = url;
      } else {
        viewer?.close();
        const a = document.createElement("a");
        a.href = url;
        a.download = doc.fileName || doc.name;
        a.click();
      }
      setTimeout(() => URL.revokeObjectURL(url), 60_000);
    } catch (err) {
      viewer?.close();
      notify(err.message || "Couldn't open the file.");
    }
  }

  // ---- Emails ----
  async function addEmail(id, email) {
    try {
      await api.addEmail(id, email);
      await afterMutation();
      setShowAddEmail(false);
    } catch (err) {
      notify(err.message || "Couldn't log the email.");
    }
  }

  function importFromOutlook() {
    // Real Outlook integration is a Phase 2 backend feature (see the Settings
    // panel note) — there is no backend endpoint for this yet, so it's a
    // local-only placeholder rather than silently doing nothing.
    notify("Outlook import isn't wired to a real mailbox yet — this is a placeholder for the Phase 2 Microsoft Graph integration.");
  }

  async function matchEmailManually(id, emailId) {
    try {
      await api.matchEmail(id, emailId);
      await afterMutation();
    } catch (err) {
      notify(err.message || "Couldn't check that email for enquiry replies.");
    }
  }

  // ---- Enquiries ----
  async function addEnquiry(id, question) {
    try {
      await api.addEnquiry(id, question);
      await afterMutation();
      setShowAddEnquiry(false);
    } catch (err) {
      notify(err.message || "Couldn't add the enquiry.");
    }
  }

  async function addStandardEnquiries(id, questions) {
    try {
      await api.addStandardEnquiries(id, questions);
      await afterMutation();
      setShowStandardEnquiries(false);
    } catch (err) {
      notify(err.message || "Couldn't add the standard enquiries.");
    }
  }

  async function setEnquiryStatus(id, enquiryId, status) {
    try {
      await api.setEnquiryStatus(id, enquiryId, status);
      await afterMutation();
    } catch (err) {
      notify(err.message || "Couldn't change the status.");
    }
  }

  // Throws on failure so the inline form can show the error and keep what was typed.
  async function logEnquiryReply(id, enquiryId, payload) {
    await api.addEnquiryReply(id, enquiryId, payload);
    await afterMutation();
  }

  async function addEnquiryComment(id, enquiryId, comment) {
    await api.addEnquiryComment(id, enquiryId, comment);
    await afterMutation();
  }

  async function emailEnquiries(id, { to, subject, body, count }) {
    try {
      // The mailto: handoff already happened in the modal before this is called;
      // this just logs the copy on the file, same as before.
      await api.addEmail(id, { direction: "out", from: "us", to, subject, date: todayISO(), body });
      await api.addNote(id, `${count} enquir${count === 1 ? "y" : "ies"} emailed to other side's solicitor`);
      await afterMutation();
      setShowEmailEnquiries(false);
    } catch (err) {
      notify(err.message || "Couldn't log that email.");
    }
  }

  // ---- Searches ----
  async function addSearch(id, search) {
    try {
      await api.addSearch(id, search);
      await afterMutation();
      setShowAddSearch(false);
    } catch (err) {
      notify(err.message || "Couldn't add the search.");
    }
  }

  async function addStandardSearches(id, types) {
    const today = todayISO();
    const expected = new Date();
    expected.setDate(expected.getDate() + 14);
    const expectedReturn = localISO(expected);
    try {
      // The backend doesn't have a bulk-searches endpoint (only bulk enquiries) —
      // ordering several searches from a template is just several individual
      // POSTs run one after another.
      for (const type of types) {
        await api.addSearch(id, { type, dateOrdered: today, expectedReturn });
      }
      await afterMutation();
      setShowStandardSearches(false);
    } catch (err) {
      notify(err.message || "Couldn't add the standard searches.");
    }
  }

  async function updateSearch(id, searchId, patch) {
    try {
      await api.updateSearch(id, searchId, patch);
      await afterMutation();
      setUpdatingSearch(null);
    } catch (err) {
      notify(err.message || "Couldn't update the search.");
    }
  }

  // ---- Undertakings ----
  async function addUndertaking(id, undertaking) {
    try {
      await api.addUndertaking(id, undertaking);
      await afterMutation();
      setShowAddUndertaking(false);
    } catch (err) {
      notify(err.message || "Couldn't add the undertaking.");
    }
  }

  async function dischargeUndertaking(id, undertakingId, date) {
    try {
      await api.dischargeUndertaking(id, undertakingId, date);
      await afterMutation();
      setDischargingUndertaking(null);
    } catch (err) {
      notify(err.message || "Couldn't discharge the undertaking.");
    }
  }

  // ---- Tasks ----
  async function addTask(id, task) {
    try {
      await api.addTask(id, task);
      await afterMutation();
      setShowAddTask(false);
    } catch (err) {
      notify(err.message || "Couldn't add the task.");
    }
  }

  async function updateTask(id, taskId, patch) {
    try {
      await api.updateTask(id, taskId, patch);
      await afterMutation();
    } catch (err) {
      notify(err.message || "Couldn't update the task.");
    }
  }

  async function completeTask(id, taskId) {
    try {
      await api.completeTask(id, taskId);
      await afterMutation();
    } catch (err) {
      notify(err.message || "Couldn't complete the task.");
    }
  }

  async function reopenTask(id, taskId) {
    try {
      await api.reopenTask(id, taskId);
      await afterMutation();
    } catch (err) {
      notify(err.message || "Couldn't reopen the task.");
    }
  }

  // ---- Notes / activity ----
  async function addNote(id, text) {
    try {
      await api.addNote(id, text);
      await afterMutation();
      setShowAddNote(false);
    } catch (err) {
      notify(err.message || "Couldn't log that update.");
    }
  }

  // ---- Corrections: edit / delete items added by mistake ----
  async function deleteItem(matterId, kind, item, label) {
    const ok = await confirmAction(`Delete ${label}? This can't be undone, but the deletion is recorded in the matter's history.`, { confirmLabel: "Delete", danger: true });
    if (!ok) return;
    try {
      await api.deleteItem(matterId, kind, item.id);
      await afterMutation();
      notify(`Deleted ${label}.`, "success");
    } catch (err) {
      notify(err.message || "Couldn't delete that.");
    }
  }

  async function saveEditedItem(matterId, kind, itemId, patch) {
    await api.editItem(matterId, kind, itemId, patch);
    await afterMutation();
    setEditingItem(null);
    notify("Changes saved.", "success");
  }

  // Save a few matter fields directly (API field names) — e.g. file notes on blur.
  async function saveMatterFields(id, patch) {
    try {
      // File notes: warn rather than overwrite if someone else changed them meanwhile.
      const current = selectedDetail && selectedDetail.id === id ? selectedDetail : null;
      const body = current && "notes" in patch ? { ...patch, expected: { notes: current.notes } } : patch;
      await api.updateMatter(id, body);
      await afterMutation();
      return true;
    } catch (err) {
      if (isConflict(err)) await offerReload(err, afterMutation);
      else notify(err.message || "Couldn't save that change.");
      return false;
    }
  }

  // ---- Edit matter (incl. reciprocal chain linking) ----
  async function editMatterDetails(id, patch) {
    try {
      if (patch.linkedMatterIds) {
        const current = selectedDetail && selectedDetail.id === id ? selectedDetail : matters.find((m) => m.id === id);
        const before = new Set(current ? current.linkedMatterIds : []);
        const after = new Set(patch.linkedMatterIds);
        const added = [...after].filter((x) => !before.has(x));
        const removed = [...before].filter((x) => !after.has(x));
        await Promise.all([...added.map((linkedId) => api.linkMatter(id, linkedId)), ...removed.map((linkedId) => api.unlinkMatter(id, linkedId))]);
      }
      const { linkedMatterIds, ...fields } = patch;
      const current = selectedDetail && selectedDetail.id === id ? selectedDetail : matters.find((m) => m.id === id);
      // Only what this person changed is saved, checked against the file as they opened it.
      const before = current ? toApiMatterPatch(Object.fromEntries(Object.keys(fields).map((k) => [k, current[k]]))) : {};
      const body = current ? changedOnly(toApiMatterPatch(fields), before) : toApiMatterPatch(fields);
      if (body) await api.updateMatter(id, body);
      await afterMutation();
      setShowEditMatter(false);
    } catch (err) {
      if (isConflict(err)) { if (await offerReload(err, afterMutation)) setShowEditMatter(false); }
      else notify(err.message || "Couldn't save those changes.");
    }
  }

  // ---- Derived view state ----
  // Filtering/pagination now happens server-side (see refreshList above), so
  // `matters` already is the current page of results — no client-side
  // re-filtering needed here, unlike the artifact-only prototype.
  const filtered = matters;
  const visibleMatters = matters;
  const selected = selectedDetail;
  useEffect(() => {
    setListOpen(!selectedId);
  }, [selectedId]);


  const feeEarners = [...new Set(matters.map((m) => m.feeEarner).filter(Boolean))];
  const workload = feeEarners
    .map((name) => ({ name, count: matters.filter((m) => m.feeEarner === name && !isClosed(m)).length }))
    .sort((a, b) => b.count - a.count);
  const maxWorkload = Math.max(1, ...workload.map((w) => w.count));

  if (!authChecked) {
    return <div style={{ minHeight: "100vh", display: "flex", alignItems: "center", justifyContent: "center", color: "#5c6672", fontFamily: "sans-serif" }}>Loading…</div>;
  }
  if (!authUser) {
    return <Login onLoggedIn={handleLoggedIn} />;
  }


  return (
    <DictationContext.Provider value={settings.dictationEnabled !== false}>
    <div className="ac-root">
      <Notifications />

      <div className="ac-topbar">
        <div className="ac-brand">
          <div className="ac-brand-mark"><Scale size={16} /></div>
          <h1>{APP_NAME}{APP_TAGLINE && <span className="tag">{APP_TAGLINE}</span>}</h1>
        </div>
        <div style={{ display: "flex", alignItems: "center", gap: 18 }}>
          <button className="ac-iconbtn ac-topbtn" onClick={() => setShowTasksPanel(true)} title="Tasks & reminders">
            <Bell size={17} /><span className="lbl">Tasks</span>
            {(() => {
              const overdueTaskCount = myTasks.filter((t) => isOverdue(t.dueDate)).length;
              const staleCount = matters.filter((m) => !isClosed(m) && daysSince(lastActivityDate(m)) >= settings.staleDays).length;
              const total = overdueTaskCount + staleCount + reviewsDue.filter((r) => r.overdue).length;
              return total > 0 ? <span className="ac-badge">{total}</span> : null;
            })()}
          </button>
          <TimerChip userId={authUser.id} onStop={setStoppingTimer} />
          <button className="ac-iconbtn ac-topbtn" onClick={() => setShowTimesheet(true)} title="My time recorded">
            <Clock size={17} /><span className="lbl">Time</span>
          </button>
          <button className="ac-iconbtn ac-topbtn" onClick={() => setShowDiary(true)} title="Hearings and deadlines diary">
            <Calendar size={17} /><span className="lbl">Diary</span>
          </button>
          <button className="ac-iconbtn ac-topbtn" onClick={() => setClientsPanel({ clientId: null })} title="Client register and conflict checks">
            <Users size={17} /><span className="lbl">Clients</span>
          </button>
          {myDepartments.includes("private_client") && (
            <button className="ac-iconbtn ac-topbtn" onClick={() => setShowSafeCustody(true)} title="Safe custody register (wills, LPAs, deeds)">
              <Archive size={17} /><span className="lbl">Safe custody</span>
            </button>
          )}
          <button className="ac-iconbtn ac-topbtn" onClick={() => setShowUndertakings(true)} title="Undertakings register">
            <Gavel size={17} /><span className="lbl">Undertakings</span>
          </button>
          {(authUser.role === "admin" || authUser.role === "supervisor") && (
            <button className="ac-iconbtn ac-topbtn" onClick={() => setShowDeptReport(true)} title="Department summary: caseloads, fees and performance">
              <BarChart3 size={17} /><span className="lbl">Department</span>
            </button>
          )}
          <button className="ac-iconbtn ac-topbtn" onClick={() => setShowQuality(true)} title="Compliance: file reviews, complaints, training, policies and risks (CQS)">
            <ShieldCheck size={17} /><span className="lbl">Compliance</span>
          </button>
          {authUser.role === "admin" && (
            <button className="ac-iconbtn ac-topbtn" onClick={() => setShowStaff(true)} title="Staff">
              <Users size={17} /><span className="lbl">Staff</span>
            </button>
          )}
          <button className="ac-iconbtn ac-topbtn" onClick={() => setShowSettings(true)} title="Settings & integrations">
            <SettingsIcon size={17} /><span className="lbl">Settings</span>
          </button>
          <div className="ac-account">
            <span className="ac-account-name">{authUser.name}</span>
            <button className="ac-account-btn" onClick={() => setShowChangePassword(true)} title="Change your password">
              <Lock size={13} /> <span>Change password</span>
            </button>
            <button className="ac-account-btn" onClick={logOut} title="Log out">
              <LogOut size={13} /> <span>Log out</span>
            </button>
          </div>
        </div>
      </div>

      <div className="ac-body">
        {/* ---------------- Sidebar ---------------- */}
        {selected && !listOpen && (
          <button className="ac-rail ac-sidebar--hidden-mobile" onClick={() => setListOpen(true)} title="Show matter list">
            <ChevronRight size={16} />
            <span>Matters</span>
          </button>
        )}
        <div className={`ac-sidebar ${selected ? "ac-sidebar--hidden-mobile" : ""}`} style={selected && !listOpen ? { display: "none" } : undefined}>
          <div className="ac-sidebar-head">
            {selected && (
              <button className="ac-hidelist" onClick={() => setListOpen(false)} title="Hide the list so the matter fills the screen">
                <ChevronLeft size={13} /> Hide list
              </button>
            )}
            <div className="ac-search">
              <Search size={14} color="var(--slate-light)" />
              <input placeholder="Search address, client, reference…" value={search} onChange={(e) => setSearch(e.target.value)} />
            </div>
            {myDepartments.length > 1 && (
              <select className="ac-deptselect" value={deptFilter} onChange={(e) => { setDeptFilter(e.target.value); setTypeFilter("All"); }} aria-label="Department">
                <option value="All">All my departments</option>
                {myDepartments.map((d) => <option key={d} value={d}>{areaName(d)}</option>)}
              </select>
            )}
            <div className="ac-filters">
              {listDepartment && ["All", ...areaOf(listDepartment).types].map((t) => (
                <button key={t} className={`ac-chip ${typeFilter === t ? "active" : ""}`} onClick={() => setTypeFilter(t)}>{t}</button>
              ))}
              <button className={`ac-chip ${showClosed ? "active" : ""}`} onClick={() => setShowClosed((s) => !s)}>
                Show closed files
              </button>
              {settings.currentUser && ["supervisor", "admin"].includes(authUser.role) && (
                <button className={`ac-chip ${myMattersOnly ? "active" : ""}`} onClick={() => setMyMattersOnly((s) => !s)}>
                  My matters
                </button>
              )}
            </div>
            {!settings.currentUser && (
              <button onClick={() => setShowSettings(true)} style={{ background: "none", border: "none", padding: 0, cursor: "pointer", fontSize: 11, color: "var(--slate-light)", marginTop: 8 }}>
                Set your name in Settings to filter to "My matters"
              </button>
            )}
            <button className="ac-newbtn" onClick={() => setShowNewMatter(true)}><Plus size={15} /> Open new matter</button>
            {authUser.role === "admin" && conveyancingUser && (
              <button className="ac-importbtn" onClick={() => setShowImport(true)}><Upload size={13} /> Import conveyancing matters from a spreadsheet</button>
            )}
          </div>
          <div className="ac-list">
            {loading && <div className="ac-empty-list">Loading matters…</div>}
            {!loading && listError && <div className="ac-empty-list" style={{ color: "var(--danger)" }}>{listError}</div>}
            {!loading && !listError && filtered.length === 0 && <div className="ac-empty-list">No matters match this search.</div>}
            {visibleMatters.map((m) => (
              <div key={m.id} className={`ac-item ${selectedId === m.id ? "selected" : ""}`} onClick={() => { setSelectedId(m.id); setActiveTab("overview"); }}>
                <div className="ac-item-top">
                  <span className="ac-item-ref">{m.reference}</span>
                  <div style={{ display: "flex", gap: 6, alignItems: "center" }}>
                    {(() => {
                      const reasons = needsAttention(m, settings.staleDays);
                      return reasons.length > 0 && <span title={reasons.join(" · ")} style={{ color: "#9a5a1f" }}><AlertTriangle size={13} /></span>;
                    })()}
                    {myDepartments.length > 1 && <DeptTag department={m.department} />}
                    <TypeTag type={m.type} department={m.department} />
                  </div>
                </div>
                <div className="ac-item-addr">{m.address}</div>
                <div className="ac-item-client">{m.client}</div>
                <div className="ac-item-bottom">
                  <StagePill idx={m.currentStageIndex} matter={m} />
                  {isConveyancing(m) && <span style={{ fontSize: 11, color: "var(--slate-light)", fontFamily: "var(--font-mono)" }}>{formatMoney(m.price)}</span>}
                </div>
              </div>
            ))}
            {!loading && filtered.length > 0 && (
              <div style={{ padding: "12px 16px", textAlign: "center" }}>
                <div style={{ fontSize: 11, color: "var(--slate-light)", marginBottom: matterTotal > visibleCount ? 8 : 0 }}>
                  Showing {visibleMatters.length} of {matterTotal}
                </div>
                {matterTotal > visibleCount && (
                  <button className="ac-chip" onClick={() => setVisibleCount((c) => c + 20)}>Load 20 more</button>
                )}
              </div>
            )}
          </div>
        </div>

        {/* ---------------- Main ---------------- */}
        <div className="ac-main">
          {selectedId && !selected && (
            <div style={{ padding: 60, textAlign: "center", color: "var(--slate)", fontSize: 13 }}>
              {detailError ? (
                <>
                  <p style={{ color: "var(--danger)" }}>{detailError === "Matter not found." ? "This matter isn't available to you — it may have been closed off to your department or deleted." : detailError}</p>
                  <button type="button" className="ac-tablebtn" onClick={() => setSelectedId(null)}>Back to matters</button>
                  {" "}<button type="button" className="ac-tablebtn" onClick={() => refreshSelected(selectedId)}>Try again</button>
                </>
              ) : "Loading matter…"}
            </div>
          )}

          {!selectedId && !selected && (
            <div className="ac-home">
              <div className="ac-home-intro">
                <div className="mark"><Scale size={30} /></div>
                <div>
                  <h2>{greeting()}, {authUser.name.split(" ")[0]}</h2>
                  <p>Here's what needs doing. Pick a file from the list on the left, or open a new matter.</p>
                </div>
                <button className="ac-newbtn" style={{ width: "auto", padding: "9px 16px", marginLeft: "auto" }} onClick={() => setShowNewMatter(true)}>
                  <Plus size={15} /> Open new matter
                </button>
              </div>

              {pendingSignoffs.length > 0 && (
                <div className="ac-card" style={{ borderColor: "var(--brass)", background: "var(--brass-bg)" }}>
                  <h3><ShieldCheck size={12} /> Awaiting your sign-off ({pendingSignoffs.length})</h3>
                  {pendingSignoffs.map((r) => (
                    <div key={r.id} style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 12, padding: "8px 0", borderBottom: "1px dashed var(--line)" }}>
                      <div style={{ minWidth: 0 }}>
                        <div style={{ fontSize: 13, fontWeight: 600 }}>{r.reference} — {r.address}</div>
                        <div style={{ fontSize: 12, color: "var(--slate)" }}>
                          {r.requested_by_name} asks to move from {r.from_stage_name} to <strong>{r.to_stage_name}</strong>
                          {r.note && <> · “{r.note}”</>}
                        </div>
                      </div>
                      <button className="ac-tablebtn" onClick={() => { setSelectedId(r.matter_id); setActiveTab("overview"); }}>Open</button>
                    </div>
                  ))}
                </div>
              )}

              <DiaryCard refreshKey={homeRefresh} showDepartment={myDepartments.length > 1} onOpenMatter={(id) => { setSelectedId(id); setActiveTab("diary"); }} />
              {conveyancingUser && <ThisWeekCard refreshKey={homeRefresh} onOpenMatter={(id) => { setSelectedId(id); setActiveTab("overview"); }} />}

              {(() => {
                const openTasks = myTasks;
                const stale = staleFiles(matters, settings.staleDays);
                return (
                  <div className="ac-home-grid">
                    <div className="ac-card">
                      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 12 }}>
                        <h3 style={{ margin: 0 }}><ListChecks size={12} /> My tasks ({openTasks.length})</h3>
                        {openTasks.length > 0 && <button className="ac-tablebtn" onClick={() => setShowTasksPanel(true)}>View all</button>}
                      </div>
                      {openTasks.length === 0 && <p style={{ color: "var(--slate)", fontSize: 13 }}>No open tasks assigned to you.</p>}
                      {openTasks.slice(0, 6).map((t) => {
                        const overdue = isOverdue(t.dueDate);
                        return (
                          <div key={t.id} style={{ padding: "9px 0", borderBottom: "1px dashed var(--line)" }}>
                            <div style={{ fontSize: 13, fontWeight: 500, color: "var(--ink-soft)" }}>{t.description}</div>
                            <div style={{ display: "flex", justifyContent: "space-between", marginTop: 3 }}>
                              <button onClick={() => { setSelectedId(t.matterId); setActiveTab("tasks"); }} style={{ background: "none", border: "none", padding: 0, cursor: "pointer", fontSize: 11.5, color: "var(--brass)", fontWeight: 600 }}>
                                {t.matterRef} — {t.matterAddr}
                              </button>
                              <span style={{ fontSize: 11.5, color: overdue ? "#8a3b1f" : "var(--slate)", fontWeight: overdue ? 700 : 400 }}>
                                {t.dueDate ? `${overdue ? "Overdue — was due " : "Due "}${formatDate(t.dueDate)}` : "No due date"}
                              </span>
                            </div>
                          </div>
                        );
                      })}
                      {openTasks.length > 6 && <div style={{ fontSize: 11.5, color: "var(--slate-light)", marginTop: 8 }}>+{openTasks.length - 6} more</div>}
                    </div>

                    <div className="ac-card">
                      <h3 style={{ marginBottom: 12 }}><AlertTriangle size={12} /> Files needing review ({stale.length})</h3>
                      {stale.length === 0 && <p style={{ color: "var(--slate)", fontSize: 13 }}>Every open file has been touched recently.</p>}
                      {stale.slice(0, 6).map(({ matter, idle }) => (
                        <div key={matter.id} style={{ padding: "9px 0", borderBottom: "1px dashed var(--line)" }}>
                          <button onClick={() => { setSelectedId(matter.id); setActiveTab("overview"); }} style={{ background: "none", border: "none", padding: 0, cursor: "pointer", fontSize: 13, fontWeight: 600, color: "var(--ink)", textAlign: "left" }}>
                            {matter.reference} — {matter.address}
                          </button>
                          <div style={{ fontSize: 11.5, color: "#8a3b1f", fontWeight: 600, marginTop: 2 }}>No activity for {idle} days</div>
                        </div>
                      ))}
                    </div>

                    {workload.length > 1 && (
                      <div className="ac-card" style={{ gridColumn: "1 / -1" }}>
                        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 12 }}>
                          <h3 style={{ margin: 0 }}><Users size={12} /> Team workload</h3>
                          {settings.currentUser && <button className="ac-tablebtn" onClick={() => setMyMattersOnly(true)}>My matters</button>}
                        </div>
                        {workload.map((w) => (
                          <div key={w.name} style={{ padding: "7px 0" }}>
                            <div style={{ display: "flex", justifyContent: "space-between", fontSize: 12.5, marginBottom: 4 }}>
                              <span style={{ fontWeight: w.name === settings.currentUser ? 700 : 500, color: "var(--ink-soft)" }}>{w.name}{w.name === settings.currentUser ? " (you)" : ""}</span>
                              <span style={{ fontFamily: "var(--font-mono)", color: "var(--slate)" }}>{w.count} open</span>
                            </div>
                            <div style={{ height: 6, background: "var(--paper)", borderRadius: 3, overflow: "hidden" }}>
                              <div style={{ height: "100%", width: `${(w.count / maxWorkload) * 100}%`, background: w.name === settings.currentUser ? "var(--brass)" : "var(--line)", borderRadius: 3 }} />
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                );
              })()}

            </div>
          )}

          {selected && (
            <MatterDetail
              key={selected.id}
              matter={selected}
              allMatters={matters}
              settings={settings}
              onImportOutlook={() => importFromOutlook(selected.id)}
              onOpenSettings={() => setShowSettings(true)}
              onBack={() => setSelectedId(null)}
              onSetStage={(idx) => setStage(selected.id, idx)}
              onDecideStageRequest={(requestId, approve, note) => decideStageRequest(selected.id, requestId, approve, note)}
              onWithdrawStageRequest={(requestId) => withdrawStageRequest(selected.id, requestId)}
              currentUserId={authUser.id}
              onLoadStandardTasks={() => setShowStandardTasks(true)}
              users={users}
              onUpdateTask={(taskId, patch) => updateTask(selected.id, taskId, patch)}
              activeTab={activeTab}
              setActiveTab={setActiveTab}
              onAddDoc={(folderId) => setShowAddDoc({ folderId: folderId || null })}
              onAttachFile={(documentId, file) => attachDocumentFile(selected.id, documentId, file)}
              onOpenFile={(doc, download) => openDocumentFile(selected.id, doc, download)}
              onReportOnTitle={() => downloadReportOnTitle(selected)}
              onGenerateDocument={(template) => downloadGeneratedDocument(selected, template)}
              onAddBankDetails={(details) => addBankDetails(selected.id, details)}
              onVerifyBankDetails={(bankId, method, note) => verifyBankDetails(selected.id, bankId, method, note)}
              onAddEmail={() => setShowAddEmail(true)}
              onAddNote={() => setShowAddNote(true)}
              onEdit={(section) => setShowEditMatter(typeof section === "string" ? section : true)}
              onAddEnquiry={() => setShowAddEnquiry(true)}
              onLoadStandardEnquiries={() => setShowStandardEnquiries(true)}
              onSetEnquiryStatus={(enquiryId, status) => setEnquiryStatus(selected.id, enquiryId, status)}
              onLogEnquiryReply={(enquiryId, payload) => logEnquiryReply(selected.id, enquiryId, payload)}
              onAddEnquiryComment={(enquiryId, comment) => addEnquiryComment(selected.id, enquiryId, comment)}
              onMatchEmail={(emailId) => matchEmailManually(selected.id, emailId)}
              onEmailEnquiries={() => setShowEmailEnquiries(true)}
              onAddSearch={() => setShowAddSearch(true)}
              onLoadStandardSearches={() => setShowStandardSearches(true)}
              onUpdateSearch={(s) => setUpdatingSearch(s)}
              onAddUndertaking={() => setShowAddUndertaking(true)}
              onDischargeUndertaking={(u) => setDischargingUndertaking(u)}
              onAddTask={() => setShowAddTask(true)}
              onCompleteTask={(taskId) => completeTask(selected.id, taskId)}
              onReopenTask={(taskId) => reopenTask(selected.id, taskId)}
              onToggleChecklistItem={(item) => toggleChecklistItem(selected.id, item)}
              onConfirmReview={() => setShowConfirmReview(true)}
              onResetReview={() => resetPreCompletionReview(selected.id)}
              staleDays={settings.staleDays}
              onOpenLinked={(id) => { setSelectedId(id); setActiveTab("overview"); }}
              onSaveField={(patch) => saveMatterFields(selected.id, patch)}
              onEditItem={(kind, item) => setEditingItem({ kind, item })}
              onDeleteItem={(kind, item, label) => deleteItem(selected.id, kind, item, label)}
              onMatterChanged={afterMutation}
              pendingTask={pendingTask}
              onPendingTaskDone={() => setPendingTask(null)}
              onOpenClient={(clientId) => setClientsPanel({ clientId })}
              saveState={saveState}
            />
          )}
        </div>
      </div>

      {showNewMatter && <NewMatterForm onClose={() => setShowNewMatter(false)} onCreate={addMatter} users={users} departments={myDepartments} />}
      {showEditMatter && selected && <EditMatterForm matter={selected} allMatters={matters} users={users} section={showEditMatter === true ? null : showEditMatter} onClose={() => setShowEditMatter(false)} onSave={(patch) => editMatterDetails(selected.id, patch)} />}
      {showAddDoc && selected && <AddDocForm folders={selected.folders} folderId={showAddDoc.folderId} onClose={() => setShowAddDoc(false)} onAdd={(d, file) => addDocument(selected.id, d, file)} />}
      {showAddEmail && selected && <AddEmailForm onClose={() => setShowAddEmail(false)} onAdd={(e) => addEmail(selected.id, e)} />}
      {showAddNote && selected && <AddNoteForm onClose={() => setShowAddNote(false)} onAdd={(text) => addNote(selected.id, text)} />}
      {showAddEnquiry && selected && <AddEnquiryForm onClose={() => setShowAddEnquiry(false)} onAdd={(q) => addEnquiry(selected.id, q)} />}
      {showStandardEnquiries && selected && <StandardEnquiriesModal onClose={() => setShowStandardEnquiries(false)} onAdd={(qs) => addStandardEnquiries(selected.id, qs)} />}
      {showEmailEnquiries && selected && <EmailEnquiriesModal matter={selected} onClose={() => setShowEmailEnquiries(false)} onSend={(payload) => emailEnquiries(selected.id, payload)} />}
      {showAddSearch && selected && <AddSearchForm onClose={() => setShowAddSearch(false)} onAdd={(s) => addSearch(selected.id, s)} />}
      {showStandardSearches && selected && <StandardSearchesModal onClose={() => setShowStandardSearches(false)} onAdd={(types) => addStandardSearches(selected.id, types)} />}
      {updatingSearch && selected && <UpdateSearchForm search={updatingSearch} onClose={() => setUpdatingSearch(null)} onSave={(patch) => updateSearch(selected.id, updatingSearch.id, patch)} />}
      {showAddUndertaking && selected && <AddUndertakingForm onClose={() => setShowAddUndertaking(false)} onAdd={(u) => addUndertaking(selected.id, u)} />}
      {dischargingUndertaking && selected && <DischargeUndertakingForm undertaking={dischargingUndertaking} onClose={() => setDischargingUndertaking(null)} onSave={(date) => dischargeUndertaking(selected.id, dischargingUndertaking.id, date)} />}
      {showAddTask && selected && <AddTaskForm matter={selected} users={users} currentUserId={authUser.id} onClose={() => setShowAddTask(false)} onAdd={(t) => addTask(selected.id, t)} />}
      {showConfirmReview && selected && (
        <ConfirmReviewForm
          matter={selected}
          name={settings.currentUser}
          onClose={() => setShowConfirmReview(false)}
          onConfirm={() => { confirmPreCompletionReview(selected.id); setShowConfirmReview(false); }}
        />
      )}
      {showTasksPanel && (
        <GlobalTasksPanel
          matters={matters}
          settings={settings}
          onClose={() => setShowTasksPanel(false)}
          onOpenMatter={(id) => { setSelectedId(id); setActiveTab("tasks"); setShowTasksPanel(false); }}
          onGoToTask={(t) => { setPendingTask({ matterId: t.matterId, description: t.description }); setSelectedId(t.matterId); setActiveTab("overview"); setShowTasksPanel(false); }}
          onCompleteTask={(matterId, taskId) => completeTask(matterId, taskId)}
          reviewsDue={reviewsDue}
          onOpenReview={(it) => { setShowTasksPanel(false); setShowPrecedents({ focus: { kind: it.kind, key: it.key } }); }}
        />
      )}
      {showPrecedents && (
        <Suspense fallback={<PanelLoading />}><PrecedentsPanel
          focus={showPrecedents.focus}
          onClose={() => setShowPrecedents(null)}
          onChanged={() => {
            refreshMyTasks();
            // Pick up new legal figures (VAT, SDLT) for the screens' calculations.
            api.getFirmSettings().then((s) => setFigures(s.figures)).catch(() => {});
          }}
        /></Suspense>
      )}
      {showSettings && (
        <Suspense fallback={<PanelLoading />}><SettingsPanel
          isAdmin={authUser.role === "admin"}
          settings={settings}
          matters={matters}
          onClose={() => setShowSettings(false)}
          onSave={saveSettings}
          onSaveDepartments={saveDepartments}
          onConnectOutlook={() => setShowOutlookConsent(true)}
          onDisconnectOutlook={() => saveSettings({ outlookConnected: false })}
          onOpenPrecedents={() => { setShowSettings(false); setShowPrecedents({ focus: null }); }}
        /></Suspense>
      )}
      {showChangePassword && <ChangePasswordForm onClose={() => setShowChangePassword(false)} />}
      {editingItem && selected && (
        <EditItemForm
          kind={editingItem.kind}
          item={editingItem.item}
          onClose={() => setEditingItem(null)}
          onSave={(patch) => saveEditedItem(selected.id, editingItem.kind, editingItem.item.id, patch)}
        />
      )}
      {stageRequestDraft && (
        <StageRequestForm
          stageIndex={stageRequestDraft.stageIndex}
          stageName={stagesOf(stageRequestDraft.matterId === selectedId ? selectedDetail : matters.find((m) => m.id === stageRequestDraft.matterId))[stageRequestDraft.stageIndex]?.name}
          onClose={() => setStageRequestDraft(null)}
          onSubmit={(note) => requestStage(stageRequestDraft.matterId, stageRequestDraft.stageIndex, note)}
        />
      )}
      {showStandardTasks && selected && (
        <StandardTasksForm
          matter={selected}
          users={users}
          onClose={() => setShowStandardTasks(false)}
          onAdd={async (tasks) => { await api.addTasks(selected.id, tasks); await afterMutation(); setShowStandardTasks(false); }}
        />
      )}
      {showTimesheet && (
        <TimesheetPanel onClose={() => setShowTimesheet(false)} hourlyRate={authUser.hourlyRate}
          onOpenMatter={(id) => { setSelectedId(id); setActiveTab("time"); }} />
      )}
      {stoppingTimer && (
        <RecordTimerModal timer={stoppingTimer} onClose={() => setStoppingTimer(null)}
          onSaved={(matterId) => { if (matterId === selectedId) afterMutation(); }} />
      )}
      {showDiary && (
        <DiaryPanel
          onClose={() => setShowDiary(false)}
          onOpenMatter={(id) => { setSelectedId(id); setActiveTab("diary"); }}
          showDepartment={myDepartments.length > 1}
        />
      )}
      {clientsPanel && (
        <ClientsPanel
          initialClientId={clientsPanel.clientId}
          onChanged={() => selectedId && refreshSelected(selectedId)}
          onClose={() => setClientsPanel(null)}
          onOpenMatter={(id) => { setSelectedId(id); setActiveTab("overview"); }}
        />
      )}
      {showSafeCustody && <SafeCustodyPanel onClose={() => setShowSafeCustody(false)} onOpenMatter={(id) => { setSelectedId(id); setActiveTab("overview"); }} />}
      {showDeptReport && (
        <Suspense fallback={<PanelLoading />}><DepartmentReportPanel onClose={() => setShowDeptReport(false)}
          onOpenMatter={(id) => { setSelectedId(id); setActiveTab("overview"); setShowDeptReport(false); }} /></Suspense>
      )}
      {showQuality && (
        <Suspense fallback={<PanelLoading />}><QualityPanel users={users} onClose={() => setShowQuality(false)}
          onOpenMatter={(id) => { setSelectedId(id); setActiveTab("overview"); setShowQuality(false); }} /></Suspense>
      )}
      {showUndertakings && (
        <UndertakingsPanel
          onClose={() => setShowUndertakings(false)}
          onOpenMatter={(id) => { setSelectedId(id); setActiveTab("undertakings"); setShowUndertakings(false); }}
        />
      )}
      {showStaff && (
        <Suspense fallback={<PanelLoading />}><StaffPanel
          users={users}
          firmDepartments={firmDepartments}
          currentUserId={authUser.id}
          onClose={() => setShowStaff(false)}
          onChanged={() => api.getUsers().then(setUsers).catch(() => {})}
        /></Suspense>
      )}
      {showImport && <Suspense fallback={<PanelLoading />}><ImportMattersForm onClose={() => setShowImport(false)} onImported={refreshList} /></Suspense>}
      {showOutlookConsent && (
        <Suspense fallback={<PanelLoading />}><OutlookConsentModal
          onCancel={() => setShowOutlookConsent(false)}
          onApprove={() => { saveSettings({ outlookConnected: true }); setShowOutlookConsent(false); }}
        /></Suspense>
      )}
    </div>
    </DictationContext.Provider>
  );
}
