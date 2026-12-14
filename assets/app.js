const API_URL = "https://euiiazuknzxbtpsvjwwj.supabase.co/functions/v1/schulassistent-api";
const DIRECTORIES_URL = "https://euiiazuknzxbtpsvjwwj.supabase.co/functions/v1/schulassistent-directories";
const DEVICE_TOKEN_KEY = "schulassistent_device_token";
const VAPID_PUBLIC_KEY = "BO9kUFlpGrP_IUWztSvNjnCMqrK0xaX2Qm8uqUVC3X1Er1HHlQ6Tp-311GtwYXj2qZnh-gH6XG6McqUdtltCCc8";
const $ = (selector) => document.querySelector(selector);

let deviceToken = localStorage.getItem(DEVICE_TOKEN_KEY) || "";
let selectedWeekStart = getMonday(new Date());
let appData = { timetable: [], substitutions: [], last_refresh_at: null, last_error: null };
let refreshTimer = null;
let busy = false;

function getMonday(date) {
  const d = new Date(date.getFullYear(), date.getMonth(), date.getDate());
  d.setDate(d.getDate() - ((d.getDay() + 6) % 7));
  return d;
}
function addDays(date, amount) {
  const d = new Date(date);
  d.setDate(d.getDate() + amount);
  return d;
}
function toUntisDate(date) {
  return Number(String(date.getFullYear()) + String(date.getMonth() + 1).padStart(2, "0") + String(date.getDate()).padStart(2, "0"));
}
function formatUntisDate(value, options = {}) {
  const raw = String(value);
  if (!/^\d{8}$/.test(raw)) return raw;
  return new Date(Number(raw.slice(0, 4)), Number(raw.slice(4, 6)) - 1, Number(raw.slice(6, 8)))
    .toLocaleDateString("de-DE", options);
}
function formatUntisTime(value) {
  const raw = String(value).padStart(4, "0");
  return /^\d{4}$/.test(raw) ? raw.slice(0, 2) + ":" + raw.slice(2) : raw;
}
function updateWeekLabel() {
  $("#weekLabel").textContent =
    selectedWeekStart.toLocaleDateString("de-DE", { day: "2-digit", month: "2-digit" }) +
    " – " + addDays(selectedWeekStart, 4).toLocaleDateString("de-DE", { day: "2-digit", month: "2-digit", year: "numeric" });
}
function setMessage(message = "", isError = false) {
  const node = $("#appMessage");
  node.hidden = !message;
  node.textContent = message;
  node.classList.toggle("error", isError);
}
function setSetupMessage(message = "", isError = false) {
  const node = $("#setupMessage");
  node.textContent = message;
  node.classList.toggle("error", isError);
}
async function api(action, body = {}, token = deviceToken) {
  const headers = { "Content-Type": "application/json" };
  if (token) headers["x-device-token"] = token;
  const response = await fetch(API_URL, {
    method: "POST",
    headers,
    body: JSON.stringify({ action, ...body }),
    cache: "no-store"
  });
  const result = await response.json().catch(() => ({}));
  if (!response.ok || result.ok === false) {
    const error = new Error(result.message || result.error || "Die Anfrage ist fehlgeschlagen.");
    error.code = result.error || "";
    error.detail = result.detail || "";
    throw error;
  }
  return result;
}

function base64UrlToUint8Array(value) {
  const padding = "=".repeat((4 - value.length % 4) % 4);
  const base64 = (value + padding).replace(/-/g, "+").replace(/_/g, "/");
  const raw = atob(base64);
  return Uint8Array.from(raw, character => character.charCodeAt(0));
}
async function updatePushStatus() {
  const button = $("#pushToggleButton");
  const status = $("#pushStatus");
  if (!button || !status) return;
  if (!("serviceWorker" in navigator) || !("PushManager" in window) || !("Notification" in window)) {
    button.disabled = true;
    status.textContent = "Push wird von diesem Browser nicht unterstützt.";
    return;
  }
  try {
    const registration = await navigator.serviceWorker.register("./sw.js?v=20261214-01");
    const subscription = await registration.pushManager.getSubscription();
    button.disabled = false;
    button.textContent = subscription ? "Push deaktivieren" : "Push aktivieren";
    status.textContent = subscription
      ? "Push-Benachrichtigungen sind für dieses Gerät aktiviert."
      : "Noch nicht aktiviert. Die Freigabe erfolgt erst nach einem Klick auf „Push aktivieren“.";
  } catch (error) {
    button.disabled = true;
    status.textContent = "Push konnte nicht vorbereitet werden: " + error.message;
  }
}
async function togglePushNotifications() {
  const button = $("#pushToggleButton");
  const status = $("#pushStatus");
  if (!button || !status || !deviceToken) return;
  button.disabled = true;
  status.classList.remove("error");
  try {
    if (!("serviceWorker" in navigator) || !("PushManager" in window) || !("Notification" in window)) {
      throw new Error("Dieser Browser unterstützt keine Web-Push-Benachrichtigungen.");
    }
    const isAppleMobile = /iPhone|iPad|iPod/.test(navigator.userAgent) ||
      (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
    const isStandalone = window.matchMedia("(display-mode: standalone)").matches ||
      navigator.standalone === true;
    if (isAppleMobile && !isStandalone) {
      throw new Error("Auf iPhone und iPad muss Untis Life zuerst über „Zum Home-Bildschirm“ installiert werden. Öffne anschließend die App und aktiviere Push dort.");
    }
    // iOS verlangt die Berechtigungsabfrage unmittelbar aus der Nutzeraktion.
    const permissionPromise = Notification.permission === "default"
      ? Notification.requestPermission()
      : Promise.resolve(Notification.permission);
    const registration = await navigator.serviceWorker.register("./sw.js?v=20261214-01");
    const existing = await registration.pushManager.getSubscription();
    if (existing) {
      await api("delete_push_subscription");
      await existing.unsubscribe();
      status.textContent = "Push-Benachrichtigungen wurden deaktiviert.";
    } else {
      const permission = await permissionPromise;
      if (permission !== "granted") {
        throw new Error(permission === "denied"
          ? "Mitteilungen wurden im Browser blockiert. Ändere die Freigabe in den Geräteeinstellungen."
          : "Die Freigabe für Mitteilungen wurde nicht erteilt.");
      }
      const subscription = await registration.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: base64UrlToUint8Array(VAPID_PUBLIC_KEY)
      });
      await api("save_push_subscription", { subscription: subscription.toJSON() });
      status.textContent = "Push-Benachrichtigungen wurden aktiviert.";
    }
  } catch (error) {
    status.textContent = error.message || "Push konnte nicht eingerichtet werden.";
    status.classList.add("error");
  } finally {
    button.disabled = false;
    await updatePushStatus();
  }
}
function showSetup() {
  document.body.classList.remove("app-active");
  stopRefreshTimer();
  $("#appCard").hidden = true;
  $("#setupCard").hidden = false;
  setSetupMessage("");
}
function showApp() {
  document.body.classList.add("app-active");
  $("#setupCard").hidden = true;
  $("#appCard").hidden = false;
  switchAppView("dashboard");
}
function startRefreshTimer() {
  stopRefreshTimer();
  refreshTimer = window.setInterval(() => {
    if (document.visibilityState === "visible" && !busy) refreshCachedData();
  }, 5 * 60 * 1000);
}
function stopRefreshTimer() {
  if (refreshTimer) window.clearInterval(refreshTimer);
  refreshTimer = null;
}
function setBusy(value) {
  busy = value;
  $("#refreshTimetableButton").disabled = value;
  $("#refreshSubstitutionsButton").disabled = value;
}
function updateLastRefresh() {
  const node = $("#lastRefresh");
  if (appData.last_refresh_at) {
    node.textContent = "Letzte serverseitige Aktualisierung: " +
      new Date(appData.last_refresh_at).toLocaleString("de-DE");
  } else {
    node.textContent = "Letzte serverseitige Aktualisierung: noch keine Daten";
  }
  if (appData.last_error) node.textContent += " · Letzter Fehler: " + appData.last_error;
}




let directoryData = null;
let directoryLoading = false;

function directoryStatus(message, isError = false) {
  const node = $("#directoryStatus");
  node.textContent = message;
  node.classList.toggle("error", isError);
}
function directoryActiveLabel(value) {
  return value === false ? "Inaktiv" : value === true ? "Aktiv" : "–";
}
function appendDirectoryCell(row, value) {
  const cell = document.createElement("td");
  cell.textContent = value == null || value === "" ? "–" : String(value);
  row.append(cell);
}
function directoryPersonName(item) {
  const explicit = String(item.longName || item.longname || "").trim();
  const first = String(item.foreName || item.forename || item.firstName || item.firstname || "").trim();
  const last = String(item.lastName || item.name || item.lastname || "").trim();
  if (explicit && (!first || explicit.toLocaleLowerCase("de-DE").includes(first.toLocaleLowerCase("de-DE")))) return explicit;
  if (first && last) {
    const a = first.toLocaleLowerCase("de-DE"), b = last.toLocaleLowerCase("de-DE");
    if (b.endsWith(a) && last.length > first.length) return first + " " + last.slice(0, -first.length).trim();
    return first + " " + last;
  }
  return explicit || first || last || (item.id ? "Datensatz " + item.id : "–");
}
function renderDirectoryRows(type) {
  if (!directoryData) return;
  const items = directoryData[type] || [];
  const bodyIds = { teachers: "directoryTeachersBody", classes: "directoryClassesBody" };
  const countIds = { teachers: "directoryTeachersCount", classes: "directoryClassesCount" };
  const body = $("#" + bodyIds[type]);
  const countNode = $("#" + countIds[type]);
  const search = $("[data-directory-search='" + type + "']");
  if (!body || !countNode || !search) return;
  const teachersById = new Map((directoryData.teachers || []).map(item => [Number(item.id), item]));
  const classesById = new Map((directoryData.classes || []).map(item => [Number(item.id), item]));
  const rows = items.map(item => {
    if (type === "rooms") return { values: [item.longName || item.name || "Raum " + item.id, item.alternateName, directoryActiveLabel(item.active)] };
    if (type === "teachers") return { values: [directoryPersonName(item) || "Lehrkraft " + item.id, item.shortName || item.name, directoryActiveLabel(item.active)] };
    if (type === "classes") {
      const teacherNames = [item.teacher1, item.teacher2].filter(value => value != null)
        .map(id => teachersById.get(Number(id))?.longName || teachersById.get(Number(id))?.name || "ID " + id);
      return { values: [item.longName || item.name || "Klasse " + item.id, teacherNames.join(", "), directoryActiveLabel(item.active)] };
    }
    const classId = item.classId ?? item.klasseId ?? item.classID ?? item.klasseID;
    const classItem = classId == null ? null : classesById.get(Number(classId));
    const firstName = String(item.foreName || item.forename || item.firstName || item.firstname || "").trim();
    let lastName = String(item.lastName || item.name || item.lastname || "").trim();
    // Manche WebUntis-Datensätze liefern den Nachnamen versehentlich mit
    // angehängtem Vornamen. Diesen doppelten Teil entfernen.
    if (firstName && lastName.toLocaleLowerCase("de-DE").endsWith(firstName.toLocaleLowerCase("de-DE")) &&
        lastName.length > firstName.length) {
      lastName = lastName.slice(0, -firstName.length).trim();
    }
    const studentName = directoryPersonName(item) || "Schüler/in " + item.id;
    return { values: [studentName,
      item.className || classItem?.longName || classItem?.name || (classId == null ? "–" : "ID " + classId),
      item.gender || "–", directoryActiveLabel(item.active)] };
  });
  const term = search.value.trim().toLocaleLowerCase("de-DE");
  const filtered = rows.filter(row => row.values.join(" ").toLocaleLowerCase("de-DE").includes(term));
  countNode.textContent = filtered.length === rows.length ? rows.length + " Einträge" : filtered.length + " von " + rows.length + " Einträgen";
  body.replaceChildren();
  if (!filtered.length) {
    const tr = document.createElement("tr"), td = document.createElement("td");
    td.colSpan = type === "students" ? 4 : 3;
    td.textContent = rows.length ? "Keine passenden Einträge gefunden." : "Keine Datensätze verfügbar.";
    tr.append(td); body.append(tr); return;
  }
  const limit = 100;
  filtered.slice(0, limit).forEach(entry => {
    const tr = document.createElement("tr");
    entry.values.forEach(value => appendDirectoryCell(tr, value));
    body.append(tr);
  });
  if (filtered.length > limit) {
    const tr = document.createElement("tr"), td = document.createElement("td");
    td.colSpan = type === "students" ? 4 : 3; td.className = "directory-more";
    td.textContent = "Anzeige auf 100 Einträge begrenzt. Suche eingrenzen, um weitere Treffer zu finden.";
    tr.append(td); body.append(tr);
  }
}
function renderDirectories(result) {
  directoryData = result.directories || {};
  const labels = { teachers: "Lehrkräfte", classes: "Klassen" };
  const bodyIds = { teachers: "directoryTeachersBody", classes: "directoryClassesBody" };
  const countIds = { teachers: "directoryTeachersCount", classes: "directoryClassesCount" };
  const errors = result.errors || {};
  for (const type of Object.keys(labels)) {
    const card = $("[data-directory-card='" + type + "']");
    if (errors[type] && !(directoryData[type] || []).length) {
      card.classList.add("directory-unavailable");
      const body = $("#" + bodyIds[type]);
      const tr = document.createElement("tr"), td = document.createElement("td");
      td.colSpan = type === "students" ? 4 : 3; td.textContent = "Nicht verfügbar: " + errors[type];
      tr.append(td); body.replaceChildren(tr);
      $("#" + countIds[type]).textContent = "Keine Leseberechtigung oder Abruffehler";
    } else {
      card.classList.remove("directory-unavailable");
      renderDirectoryRows(type);
    }
  }
  const total = ["teachers", "classes"].reduce((sum, type) => sum + Number((result.counts || {})[type] || (directoryData[type] || []).length || 0), 0);
  const failed = Object.keys(errors).filter(type => labels[type]).length;
  directoryStatus("Aktualisiert " + new Date(result.fetchedAt || Date.now()).toLocaleString("de-DE") +
    " · " + total + " Einträge insgesamt" + (failed ? " · " + failed + " Verzeichnis(se) nicht verfügbar" : ""), failed > 0 && total === 0);
}
async function loadDirectories(force = false) {
  if (!deviceToken || directoryLoading || (directoryData && !force)) return;
  directoryLoading = true;
  const button = $("#directoryRefreshButton");
  button.disabled = true;
  button.textContent = "Wird geladen …";
  directoryStatus("WebUntis-Verzeichnisse werden abgerufen …");
  try {
    const response = await fetch(DIRECTORIES_URL, {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-device-token": deviceToken },
      body: JSON.stringify({}), cache: "no-store"
    });
    const result = await response.json().catch(() => ({}));
    if (!response.ok || result.ok !== true) {
      const error = new Error(result.message || result.error || "Die Verzeichnisse konnten nicht geladen werden.");
      error.code = result.error || "";
      throw error;
    }
    renderDirectories(result);
  } catch (error) {
    directoryStatus("Verzeichnisse konnten nicht geladen werden: " + error.message, true);
    if (error.code === "invalid_device_token") {
      localStorage.removeItem(DEVICE_TOKEN_KEY);
      deviceToken = "";
      showSetup();
    }
  } finally {
    directoryLoading = false;
    button.disabled = false;
    button.textContent = "Verzeichnisse aktualisieren";
  }
}
function switchAppView(viewName) {
  const sections = {
    dashboard: "dashboardSection",
    timetable: "timetableSection",
    homework: "homeworkSection",
    exams: "examsSection",
    more: "moreSection",
    directories: "directoriesSection",
    otherTimetables: "otherTimetablesSection"
  };
  Object.entries(sections).forEach(([name, id]) => {
    const node = $("#" + id);
    if (node) node.hidden = name !== viewName;
  });
  document.querySelectorAll(".app-navigation [data-app-view]").forEach(button => {
    const active = button.dataset.appView === viewName ||
      (viewName === "directories" || viewName === "otherTimetables" || viewName === "exams") && button.dataset.appView === "more";
    button.classList.toggle("is-active", active);
    button.setAttribute("aria-current", active ? "page" : "false");
  });
  if (viewName === "directories") loadDirectories();
}

async function registerDevice(username, password) {
  return api("register", { username, password }, "");
}
function renderTimetableDiagnostic(results) {
  const body = $("#timetableDiagnosticBody");
  body.replaceChildren();
  for (const result of results) {
    const tr = document.createElement("tr");
    const cells = [result.className, result.status, result.detail || "–"];
    cells.forEach(value => appendDirectoryCell(tr, value));
    tr.classList.toggle("directory-unavailable", result.status !== "Freigegeben");
    body.append(tr);
  }
  $("#timetableDiagnosticSummary").textContent =
    results.filter(x => x.status === "Freigegeben").length + " freigegeben · " +
    results.filter(x => x.status === "Keine Berechtigung").length + " nicht freigegeben · " +
    results.filter(x => x.status === "Fehler").length + " technische Fehler";
}
async function runTimetableDiagnostic() {
  const button = $("#runTimetableDiagnosticButton");
  const status = $("#timetableDiagnosticStatus");
  if (busy || !deviceToken) return;
  if (!directoryData) await loadDirectories();
  const classes = (directoryData?.classes || [])
    .map(item => String(item.longName || item.name || "").trim())
    .filter(Boolean);
  const uniqueClasses = [...new Set(classes)].sort((a,b) => a.localeCompare(b,"de"));
  if (!uniqueClasses.length) {
    status.textContent = "Keine Klassen im WebUntis-Klassenverzeichnis gefunden. Bitte zuerst die Verzeichnisse aktualisieren.";
    return;
  }
  button.disabled = true;
  const results = [];
  const start = getMonday(new Date());
  const end = addDays(start, 4);
  status.textContent = "Diagnose läuft: " + uniqueClasses.length + " Klassen werden nacheinander geprüft. Bitte die App geöffnet lassen.";
  $("#timetableDiagnosticSummary").textContent = "Prüfung läuft …";
  $("#timetableDiagnosticBody").replaceChildren();
  try {
    for (let index = 0; index < uniqueClasses.length; index++) {
      const className = uniqueClasses[index];
      status.textContent = "Prüfe " + className + " (" + (index + 1) + " von " + uniqueClasses.length + ") …";
      try {
        const result = await api("refresh_class_timetable", {
          className,
          startDate: toUntisDate(start),
          endDate: toUntisDate(end)
        });
        const lessons = result.lessons || result.timetable || [];
        results.push({ className, status: "Freigegeben", detail: lessons.length + " Einträge im Testzeitraum" });
      } catch (error) {
        let detail = error.message || "Abruf fehlgeschlagen";
        if (error.detail) {
          try {
            const parsed = typeof error.detail === "string" ? JSON.parse(error.detail) : error.detail;
            detail = [parsed.code != null ? "Code " + parsed.code : "", parsed.message || detail].filter(Boolean).join(" · ");
          } catch { detail += " · " + String(error.detail); }
        }
        const denied = /-8509|no right for timetable|keine berechtigung/i.test(detail + " " + error.code);
        results.push({ className, status: denied ? "Keine Berechtigung" : "Fehler", detail });
        if (error.code === "invalid_device_token") throw error;
      }
      renderTimetableDiagnostic(results);
    }
    status.textContent = "Diagnose abgeschlossen. Geprüft wurden " + results.length + " Klassen.";
  } catch (error) {
    status.textContent = "Diagnose abgebrochen: " + error.message;
  } finally {
    button.disabled = false;
  }
}

async function refreshClassTimetable() {
  const button = $("#refreshClassTimetableButton");
  const status = $("#classTimetableStatus");
  const body = $("#classTimetableBody");
  if (busy) return;
  button.disabled = true;
  button.textContent = "Wird abgerufen …";
  status.textContent = "Klassenstundenplan 5b wird bei WebUntis angefragt …";
  const start = selectedWeekStart;
  const end = addDays(start, 55);
  try {
    const result = await api("refresh_class_timetable", {
      className: "5b",
      startDate: toUntisDate(start),
      endDate: toUntisDate(end)
    });
    const lessons = result.lessons || result.timetable || [];
    body.replaceChildren();
    if (!lessons.length) {
      const tr = document.createElement("tr"), td = document.createElement("td");
      td.colSpan = 5;
      td.textContent = result.message || "Für die Klasse 5b wurden keine Unterrichtseinträge zurückgegeben.";
      tr.append(td); body.append(tr);
    } else {
      lessons.forEach(item => {
        const tr = document.createElement("tr");
        const date = String(item.date || "");
        const dateText = /^\d{8}$/.test(date) ? date.slice(6,8)+"."+date.slice(4,6)+"."+date.slice(0,4) : date || "–";
        const timeText = item.startTime && item.endTime ? String(item.startTime)+"–"+String(item.endTime) : "–";
        const teacher = item.teacherName || item.teacher || (Array.isArray(item.teachers) ? item.teachers.join(", ") : "–");
        const room = item.roomName || item.room || (Array.isArray(item.rooms) ? item.rooms.join(", ") : "–");
        [dateText,timeText,item.subjectName || item.subject || item.name || "–",teacher,room].forEach(value => appendDirectoryCell(tr,value));
        body.append(tr);
      });
    }
    status.textContent = lessons.length + " Unterrichtseinträge · " + new Date().toLocaleTimeString("de-DE",{hour:"2-digit",minute:"2-digit"});
  } catch (error) {
    const tr = document.createElement("tr"), td = document.createElement("td");
    td.colSpan = 5;
    let detailText = ""; if (error.detail) { try { const detail = typeof error.detail === "string" ? JSON.parse(error.detail) : error.detail; detailText = [detail.code != null ? "Code " + detail.code : "", detail.message || ""].filter(Boolean).join(" · "); } catch { detailText = String(error.detail); } } td.textContent = "Abruf nicht möglich: " + error.message + (detailText ? " (WebUntis: " + detailText + ")" : "");
    tr.append(td); body.replaceChildren(tr);
    status.textContent = error.code ? "WebUntis meldet: " + error.code : "Klassenstundenplan konnte nicht geladen werden.";
    if (error.code === "invalid_device_token") {
      localStorage.removeItem(DEVICE_TOKEN_KEY);
      deviceToken = "";
      showSetup();
    }
  } finally {
    button.disabled = false;
    button.textContent = "5b abrufen";
  }
}
async function refreshTimetableFromUntis() {
  if (busy) return;
  setBusy(true);
  $("#syncStatus").textContent = "Persönlicher Stundenplan wird bei WebUntis abgerufen …";
  try {
    const start = selectedWeekStart;
    const end = addDays(start, 55);
    const result = await api("refresh_timetable", {
      startDate: toUntisDate(start),
      endDate: toUntisDate(end)
    });
    const lessons = result.lessons || [];
    for (let offset = 0; offset < 56; offset += 7) {
      const weekStart = addDays(start, offset);
      const weekEnd = addDays(weekStart, 4);
      const weekStartKey = toUntisDate(weekStart);
      const weekEndKey = toUntisDate(weekEnd);
      const weekLessons = lessons.filter(item => Number(item.date) >= weekStartKey && Number(item.date) <= weekEndKey);
      await api("save_timetable", {
        date_start: weekStartKey,
        date_end: weekEndKey,
        lessons: weekLessons
      });
    }
    $("#syncStatus").textContent = "Stundenplan aktualisiert · " + new Date().toLocaleTimeString("de-DE", { hour: "2-digit", minute: "2-digit" });
    setMessage(result.message + "\nUnterrichtseinträge: " + (result.lessonCount ?? lessons.length) + "\nGespeicherte Schulwochen: 8");
  } catch (error) {
    $("#syncStatus").textContent = "Stundenplan konnte nicht aktualisiert werden.";
    setMessage("Stundenplanabruf fehlgeschlagen: " + error.message + (error.detail ? "\nTechnische Rückmeldung: " + error.detail : ""), true);
    if (error.code === "invalid_device_token") {
      localStorage.removeItem(DEVICE_TOKEN_KEY);
      deviceToken = "";
      showSetup();
    }
  } finally {
    setBusy(false);
    await refreshCachedData();
  }
}
async function refreshCachedData() {
  if (!deviceToken || busy) return;
  try {
    const result = await api("data");
    appData = result.data || appData;
    updateLastRefresh();
    renderSelectedWeek();
    $("#syncStatus").textContent = "Mit Supabase verbunden";
  } catch (error) {
    $("#syncStatus").textContent = "Verbindung konnte nicht aktualisiert werden.";
    setMessage("Gespeicherte Daten konnten nicht geladen werden: " + error.message, true);
    if (error.code === "invalid_device_token") {
      localStorage.removeItem(DEVICE_TOKEN_KEY);
      deviceToken = "";
      showSetup();
    }
  }
}
function mergeLessons(baseLessons, substitutions) {
  const base = baseLessons || [];
  const changes = substitutions || [];
  const used = new Set();
  const slot = item => [item.date, item.startTime, item.endTime].join("-");
  const ids = (item, field, detailsField, originalField) => {
    const direct = Array.isArray(item[field]) ? item[field] : [];
    const detail = Array.isArray(item[detailsField]) ? item[detailsField].map(x => x.id) : [];
    const original = Array.isArray(item[originalField]) ? item[originalField].map(x => x.id) : [];
    return [...new Set((direct.length ? direct : detail.length ? detail : original).map(Number).filter(Number.isFinite))].sort((a,b)=>a-b);
  };
  const overlaps = (a,b) => a.length > 0 && b.length > 0 && a.some(id => b.includes(id));
  const unique = items => items.length === 1 ? items[0] : null;
  const isCancellation = item => {
    const code = String(item.code || "").toLowerCase();
    const text = String(item.substText || "").toLowerCase();
    return /cancel|entfall/.test(code) ||
      /entfällt|entfaellt|unterrichtsausfall/.test(text) ||
      (item.changeTypes || []).includes("entfall");
  };
  const merged = base.map(item => {
    const candidates = changes.map((change, i) => ({ change, i }))
      .filter(x => !used.has(x.i) && slot(x.change) === slot(item));
    const itemSubjects = ids(item, "subjects", "subjectDetails", "originalSubjects");
    const itemTeachers = ids(item, "teachers", "teacherDetails", "originalTeachers");
    const itemRooms = ids(item, "rooms", "roomDetails", "originalRooms");
    const identified = candidates.filter(x => {
      const hasNumber = item.lessonNumber != null && x.change.lessonNumber != null;
      const hasGroup = Boolean(item.studentGroup) && Boolean(x.change.studentGroup);
      return (hasNumber || hasGroup) &&
        (!hasNumber || String(item.lessonNumber) === String(x.change.lessonNumber)) &&
        (!hasGroup || String(item.studentGroup) === String(x.change.studentGroup));
    });
    const sameSubject = candidates.filter(x => overlaps(
      itemSubjects, ids(x.change, "subjects", "subjectDetails", "originalSubjects")
    ));
    const sameTeacherRoom = candidates.filter(x =>
      overlaps(itemTeachers, ids(x.change, "teachers", "teacherDetails", "originalTeachers")) &&
      ((!itemRooms.length && !ids(x.change, "rooms", "roomDetails", "originalRooms").length) ||
        overlaps(itemRooms, ids(x.change, "rooms", "roomDetails", "originalRooms")))
    );
    const sameTeacher = candidates.filter(x => overlaps(
      itemTeachers, ids(x.change, "teachers", "teacherDetails", "originalTeachers")
    ));
    const sameRoom = candidates.filter(x => overlaps(
      itemRooms, ids(x.change, "rooms", "roomDetails", "originalRooms")
    ));
    // Streichungen dürfen niemals allein anhand des Zeitfensters einem
    // beliebigen parallelen Fach zugeordnet werden.
    const cancellation = candidates.some(x => isCancellation(x.change));
    const match = unique(identified) || unique(sameSubject) ||
      (!cancellation ? unique(sameTeacherRoom) || unique(sameTeacher) || unique(sameRoom) || unique(candidates) : null);
    if (!match) return item;
    used.add(match.i);
    return { ...item, ...match.change, hasServerChange: true };
  });
  changes.forEach((change, i) => {
    if (used.has(i)) return;
    if (isCancellation(change)) {
      const start = Number(change.startTime);
      const end = Number(change.endTime);
      const overlapsBase = base.some(item =>
        Number(item.date) === Number(change.date) &&
        Number(item.startTime) < end && Number(item.endTime) > start
      );
      // Nicht zuordenbare Streichungen dürfen nicht als zusätzliche Karte neben
      // dem ursprünglichen Unterricht erscheinen – auch nicht bei Teilzeit-Entfällen.
      if (overlapsBase) return;
    }
    merged.push({ ...change, hasServerChange: true });
  });

  // Doppelte WebUntis-Änderungsdatensätze nicht zweimal rendern.
  const seen = new Set();
  return merged.filter(item => {
    const signature = JSON.stringify([
      item.date, item.startTime, item.endTime, item.lessonNumber ?? "",
      item.studentGroup ?? "", ids(item,"subjects","subjectDetails","originalSubjects"),
      ids(item,"teachers","teacherDetails","originalTeachers"),
      ids(item,"rooms","roomDetails","originalRooms"),
      String(item.code || "").toLowerCase(),
      String(item.substText || "").trim().toLowerCase(),
      [...(item.changeTypes || [])].map(String).sort()
    ]);
    if (seen.has(signature)) return false;
    seen.add(signature);
    return true;
  });
}
function renderTimetable(baseLessons) {
  const view = $("#timetableView");
  view.replaceChildren();
  const days = Array.from({ length: 5 }, (_, i) => addDays(selectedWeekStart, i));
  const dayKeys = days.map(toUntisDate);
  const substitutions = appData.substitutions || [];
  const lessons = mergeLessons(baseLessons, substitutions).filter(item =>
    dayKeys.includes(Number(item.date)) &&
    Number.isFinite(Number(item.startTime)) &&
    Number.isFinite(Number(item.endTime)) &&
    Number(item.endTime) > Number(item.startTime)
  );

  if (!lessons.length) {
    const empty = document.createElement("p");
    empty.className = "timetable-empty";
    empty.textContent = "Für diese Woche sind noch keine Unterrichtsdaten gespeichert. Der Stundenplan wird beim Öffnen der App aktualisiert.";
    view.append(empty);
    view.hidden = false;
    return;
  }

  const isCancelled = lesson => {
    const code = String(lesson.code || "").toLowerCase();
    const text = String(lesson.substText || "").toLowerCase();
    return code.includes("cancel") || code.includes("entfall") ||
      (lesson.changeTypes || []).includes("entfall") ||
      /entfällt|entfaellt|unterrichtsausfall/.test(text);
  };
  const isChanged = lesson => Boolean(lesson.hasServerChange) || Boolean(lesson.substText) ||
    String(lesson.code || "").toLowerCase() === "irregular" || (lesson.changeTypes || []).length > 0;
  const valueIds = (lesson, field, detailsField) => {
    const direct = Array.isArray(lesson[field]) ? lesson[field] : [];
    const details = Array.isArray(lesson[detailsField]) ? lesson[detailsField].map(x => x.id) : [];
    return (direct.length ? direct : details).map(Number).filter(Number.isFinite).sort((a,b)=>a-b);
  };
  const sameArray = (a,b) => a.length === b.length && a.every((value,index)=>value===b[index]);
  const statusKey = lesson => JSON.stringify({
    cancelled: isCancelled(lesson),
    types: [...(lesson.changeTypes || [])].map(String).sort(),
    code: String(lesson.code || "").toLowerCase(),
    text: String(lesson.substText || "").trim().toLowerCase()
  });
  const canJoin = (first, second) => {
    if (!first || !second ||
        Number(first.date) !== Number(second.date) ||
        Number(first.endTime) !== Number(second.startTime) ||
        String(first.studentGroup || "") !== String(second.studentGroup || "") ||
        statusKey(first) !== statusKey(second)) return false;
    const aSubjects = valueIds(first, "subjects", "subjectDetails");
    const bSubjects = valueIds(second, "subjects", "subjectDetails");
    const aTeachers = valueIds(first, "teachers", "teacherDetails");
    const bTeachers = valueIds(second, "teachers", "teacherDetails");
    const aRooms = valueIds(first, "rooms", "roomDetails");
    const bRooms = valueIds(second, "rooms", "roomDetails");
    const aActivity = String(first.activityType || first.lessonText || "").trim().toLowerCase();
    const bActivity = String(second.activityType || second.lessonText || "").trim().toLowerCase();
    const sameLesson = sameArray(aSubjects,bSubjects) ||
      (!aSubjects.length && !bSubjects.length && aActivity && aActivity === bActivity);
    // Lehrkraft-/Raumdaten können bei WebUntis zwischen zwei Teilstunden
    // unvollständig sein. Nur widersprüchliche, beidseitig vorhandene Angaben
    // verhindern die Zusammenführung; die Eindeutigkeit wird unten zusätzlich
    // über genau einen passenden Nachfolger und Vorgänger abgesichert.
    const compatibleMetadata = (a,b) => !a.length || !b.length || sameArray(a,b);
    return sameLesson &&
      compatibleMetadata(aTeachers,bTeachers) &&
      compatibleMetadata(aRooms,bRooms) &&
      (aSubjects.length > 0 || aActivity.length > 0);
  };

  const boundaries = [...new Set(lessons.flatMap(item => [
    Number(item.startTime), Number(item.endTime)
  ]))].sort((a,b)=>a-b);
  const slots = boundaries.slice(0,-1).map((startTime,index) => ({
    startTime, endTime: boundaries[index + 1]
  })).filter(slot => slot.endTime > slot.startTime);

  const entriesStartingAt = (dayKey, slot) => lessons.filter(item =>
    Number(item.date) === dayKey && Number(item.startTime) === slot.startTime
  );
  // Paarungen einmal pro Tag berechnen. So bleibt die zweite Teilstunde
  // auch in ihrer eigenen Zeitzeile ausgeblendet und erscheint nicht doppelt.
  const mergePairsAt = (dayKey) => {
    const first = lessons.filter(item => Number(item.date) === dayKey);
    if (!first.length) return [];
    const pairs = [];
    const usedSecond = new Set();
    for (const lesson of first) {
      // Nicht die nächste globale Zeitzeile verwenden: Zeitgrenzen anderer
      // Wochentage dürfen eine echte Doppelstunde nicht auftrennen.
      const nextStart = Number(lesson.endTime);
      const candidates = lessons.filter(candidate =>
        Number(candidate.date) === dayKey &&
        Number(candidate.startTime) === nextStart &&
        canJoin(lesson, candidate)
      );
      if (candidates.length !== 1 || usedSecond.has(candidates[0])) continue;
      const candidate = candidates[0];
      const competingFirst = lessons.filter(other =>
        Number(other.date) === dayKey &&
        Number(other.startTime) < nextStart &&
        Number(other.endTime) === nextStart &&
        canJoin(other, candidate)
      );
      if (competingFirst.length !== 1) continue;
      usedSecond.add(candidate);
      pairs.push({ first: lesson, second: candidate });
    }
    return pairs;
  };

  const shell = document.createElement("div");
  shell.className = "timetable-scroll";
  const grid = document.createElement("div");
  grid.className = "timetable-grid";
  grid.style.setProperty("--day-count", "5");
  const corner = document.createElement("div");
  corner.className = "timetable-corner";
  corner.textContent = "Zeit";
  corner.style.gridRow = "1";
  corner.style.gridColumn = "1";
  grid.append(corner);

  const dayPairings = new Map(dayKeys.map(dayKey => {
    const pairs = mergePairsAt(dayKey);
    return [dayKey, {
      firstToSecond: new Map(pairs.map(pair => [pair.first, pair.second])),
      pairedSecond: new Set(pairs.map(pair => pair.second))
    }];
  }));

  days.forEach((day, dayIndex) => {
    const heading = document.createElement("div");
    heading.className = "timetable-header";
    heading.textContent = day.toLocaleDateString("de-DE", { weekday: "short", day: "2-digit", month: "2-digit" });
    heading.style.gridRow = "1";
    heading.style.gridColumn = String(dayIndex + 2);
    grid.append(heading);
  });

  slots.forEach((slot, slotIndex) => {
    const row = slotIndex + 2;
    const time = document.createElement("div");
    time.className = "timetable-time";
    time.textContent = formatUntisTime(slot.startTime) + "–" + formatUntisTime(slot.endTime);
    time.style.gridRow = String(row);
    time.style.gridColumn = "1";
    grid.append(time);

    days.forEach((day, dayIndex) => {
      const dayKey = dayKeys[dayIndex];
      const entries = entriesStartingAt(dayKey, slot);
      if (!entries.length) return;

      const pairing = dayPairings.get(dayKey);
      const pairedFirst = pairing.firstToSecond;
      const pairedSecond = pairing.pairedSecond;
      const visibleEntries = entries.filter(lesson => !pairedSecond.has(lesson));
      const cardSpans = visibleEntries.map(lesson => {
        const second = pairedFirst.get(lesson);
        const endTime = second ? Number(second.endTime) : Number(lesson.endTime);
        return Math.max(1, boundaries.indexOf(endTime) - slotIndex);
      });
      const cellSpan = Math.max(1, ...cardSpans);
      const cell = document.createElement("div");
      cell.className = "timetable-cell";
      cell.style.gridRow = row + " / span " + cellSpan;
      cell.style.gridColumn = String(dayIndex + 2);
      cell.style.setProperty("--cell-span", String(cellSpan));
      cell.style.setProperty("--card-count", String(visibleEntries.length));

      visibleEntries.forEach((lesson, lessonIndex) => {
        const second = pairedFirst.get(lesson);
        const span = cardSpans[lessonIndex];
        const cancelled = isCancelled(lesson);
        const changed = isChanged(lesson) || Boolean(second && isChanged(second));
        const card = document.createElement("article");
        card.className = "timetable-lesson" + (cancelled ? " is-cancelled" : changed ? " has-change" : "");
        // Die Karte selbst – nicht die komplette Tageszelle – erhält die Dauer.
        card.style.gridRow = "span " + span;
        card.style.gridColumn = String(lessonIndex + 1);

        const subjectColor = String(lesson.subjectDetails?.[0]?.color || "").trim();
        if (/^#?(?:[0-9a-f]{3}|[0-9a-f]{6})$/i.test(subjectColor)) {
          const hex = subjectColor.startsWith("#") ? subjectColor : "#" + subjectColor;
          card.style.setProperty("--subject-color", hex);
          card.classList.add("has-subject-color");
        }
        const subjectDetails = lesson.subjectDetails || [];
        const subjectNames = subjectDetails.map(item => item.name || "Fach " + item.id).filter(Boolean);
        const displaySubjects = subjectNames.length
          ? subjectNames
          : (lesson.subjects || []).length
            ? lesson.subjects.map(id => "Fach " + id)
            : [lesson.lessonText || lesson.activityType || "Unterricht"];
        const subjectList = document.createElement("div");
        subjectList.className = "timetable-subjects";
        for (const name of displaySubjects) {
          const subject = document.createElement("strong");
          subject.textContent = name;
          subjectList.append(subject);
        }
        card.append(subjectList);
        const bits = [];
        const teacherDetails = lesson.teacherDetails || [];
        const teacherNames = teacherDetails.map(item => item.name || "LK " + item.id).filter(Boolean);
        const roomDetails = lesson.roomDetails || [];
        const roomNames = roomDetails.map(item => item.name || "Raum " + item.id).filter(Boolean);
        if (teacherNames.length) bits.push(teacherNames.join(", "));
        else if (lesson.teachers?.length) bits.push("LK " + lesson.teachers.join(", "));
        if (roomNames.length) bits.push("Raum " + roomNames.join(", "));
        else if (lesson.rooms?.length) bits.push("Raum " + lesson.rooms.join(", "));
        if (bits.length) {
          const meta = document.createElement("span");
          meta.textContent = bits.join(" · ");
          card.append(meta);
        }
        if (second) {
          const doubleLabel = document.createElement("small");
          doubleLabel.className = "double-period-label";
          doubleLabel.textContent = "Doppelstunde";
          card.append(doubleLabel);
        }
        if (cancelled || lesson.substText || lesson.code || lesson.hasServerChange ||
            (lesson.changeTypes || []).length) {
          const status = document.createElement("small");
          const labels = { raum: "Raumänderung", lehrkraft: "Lehrkraftvertretung", fach: "Fachänderung", entfall: "Entfällt", zusatz: "Zusätzlicher Unterricht", sonstiges: "Vertretungsänderung" };
          const changeLabels = (lesson.changeTypes || []).map(type => labels[type] || type);
          status.textContent = cancelled ? "Entfällt" : [...changeLabels, lesson.substText, lesson.code && !changeLabels.length ? lesson.code : ""].filter(Boolean).join(" · ");
          card.append(status);
        }
        cell.append(card);
      });
      grid.append(cell);
    });
  });
  shell.append(grid);
  view.append(shell);
  view.hidden = false;
}
function renderSelectedWeek() {
  updateWeekLabel();
  const key = toUntisDate(selectedWeekStart);
  const week = (appData.timetable || []).find(item => Number(item.date_start) === key);
  renderTimetable(week?.lessons || []);
}
async function openApp(refreshTimetable = true) {
  showApp();
  await updatePushStatus();
  selectedWeekStart = getMonday(new Date());
  updateWeekLabel();
  await refreshCachedData();
  if (refreshTimetable) await refreshTimetableFromUntis();
  startRefreshTimer();
}

$("#setupForm").addEventListener("submit", async event => {
  event.preventDefault();
  const username = $("#webuntisUsername").value.trim();
  const passwordInput = $("#webuntisPassword");
  const password = passwordInput.value;
  if (!username || !password) return;
  $("#setupButton").disabled = true;
  setSetupMessage("WebUntis-Konto wird verbunden …");
  try {
    const result = await registerDevice(username, password);
    if (!result.device_token) throw new Error("Es wurde kein Geräteschlüssel zurückgegeben.");
    deviceToken = result.device_token;
    localStorage.setItem(DEVICE_TOKEN_KEY, deviceToken);
    passwordInput.value = "";
    $("#webuntisUsername").value = "";
    await openApp(true);
  } catch (error) {
    setSetupMessage("Verbindung fehlgeschlagen: " + error.message, true);
  } finally {
    $("#setupButton").disabled = false;
  }
});

$("#refreshTimetableButton").addEventListener("click", refreshTimetableFromUntis);
$("#refreshClassTimetableButton").addEventListener("click", refreshClassTimetable);
$("#runTimetableDiagnosticButton").addEventListener("click", runTimetableDiagnostic);
$("#directoryRefreshButton").addEventListener("click", () => loadDirectories(true));
document.querySelectorAll("[data-app-view]").forEach(button => {
  button.addEventListener("click", () => switchAppView(button.dataset.appView));
});
document.querySelectorAll("[data-directory-search]").forEach(input => {
  input.addEventListener("input", () => renderDirectoryRows(input.dataset.directorySearch));
});
$("#refreshSubstitutionsButton").addEventListener("click", refreshCachedData);
$("#pushToggleButton").addEventListener("click", togglePushNotifications);
$("#weekBack").addEventListener("click", () => {
  selectedWeekStart = addDays(selectedWeekStart, -7);
  renderSelectedWeek();
});
$("#weekForward").addEventListener("click", () => {
  selectedWeekStart = addDays(selectedWeekStart, 7);
  renderSelectedWeek();
});
$("#weekToday").addEventListener("click", () => {
  selectedWeekStart = getMonday(new Date());
  renderSelectedWeek();
});
document.addEventListener("visibilitychange", () => {
  if (document.visibilityState === "visible" && deviceToken) refreshCachedData();
  if (document.visibilityState === "hidden") stopRefreshTimer();
  else if (deviceToken) startRefreshTimer();
});

if (deviceToken) {
  openApp(true);
} else {
  showSetup();
}
