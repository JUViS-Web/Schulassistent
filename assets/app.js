const API_URL = "https://euiiazuknzxbtpsvjwwj.supabase.co/functions/v1/schulassistent-api";
const DEVICE_TOKEN_KEY = "schulassistent_device_token";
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

async function registerDevice(username, password) {
  return api("register", { username, password }, "");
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
  const subjects = item => { const ids = Array.isArray(item.subjects) ? item.subjects : []; const original = Array.isArray(item.originalSubjects) ? item.originalSubjects.map(x => x.id) : []; return (ids.length ? ids : original).map(Number); };
  const merged = base.map(item => {
    const candidates = changes.map((change, i) => ({ change, i }))
      .filter(x => !used.has(x.i) && slot(x.change) === slot(item));
    const sameSubject = candidates.filter(x =>
      subjects(x.change).some(id => subjects(item).includes(id))
    );
    let match = sameSubject.length === 1 ? sameSubject[0] : null;
    if (!match) {
      const exact = candidates.filter(x =>
        String(x.change.lessonNumber ?? "") === String(item.lessonNumber ?? "") &&
        String(x.change.studentGroup ?? "") === String(item.studentGroup ?? "")
      );
      if (exact.length === 1) match = exact[0];
    }
    // Keine Slot-only-Zuordnung: Ein einzelner Ausfall darf kein paralleles Fach überschreiben.
    if (!match) return item;
    used.add(match.i);
    return { ...item, ...match.change, hasServerChange: true };
  });
  changes.forEach((change, i) => {
    if (!used.has(i)) merged.push({ ...change, hasServerChange: true });
  });
  return merged;
}
function renderTimetable(baseLessons) {
  const view = $("#timetableView");
  view.replaceChildren();
  const days = Array.from({ length: 5 }, (_, i) => addDays(selectedWeekStart, i));
  const dayKeys = days.map(toUntisDate);
  const substitutions = appData.substitutions || [];
  const lessons = mergeLessons(baseLessons, substitutions).filter(item => dayKeys.includes(Number(item.date)));
  const slots = [...new Map(lessons.map(item => {
    const key = String(item.startTime) + "-" + String(item.endTime);
    return [key, { key, startTime: item.startTime, endTime: item.endTime }];
  })).values()].sort((a, b) => a.startTime - b.startTime);

  if (!slots.length) {
    const empty = document.createElement("p");
    empty.className = "timetable-empty";
    empty.textContent = "Für diese Woche sind noch keine Unterrichtsdaten gespeichert. Der Stundenplan wird beim Öffnen der App aktualisiert.";
    view.append(empty);
    view.hidden = false;
    return;
  }

  const shell = document.createElement("div");
  shell.className = "timetable-scroll";
  const grid = document.createElement("div");
  grid.className = "timetable-grid";
  grid.style.setProperty("--day-count", "5");
  const corner = document.createElement("div");
  corner.className = "timetable-corner";
  corner.textContent = "Zeit";
  grid.append(corner);

  for (const day of days) {
    const heading = document.createElement("div");
    heading.className = "timetable-header";
    heading.textContent = day.toLocaleDateString("de-DE", { weekday: "short", day: "2-digit", month: "2-digit" });
    grid.append(heading);
  }

  for (const slot of slots) {
    const time = document.createElement("div");
    time.className = "timetable-time";
    time.textContent = formatUntisTime(slot.startTime) + "–" + formatUntisTime(slot.endTime);
    grid.append(time);
    for (const dayKey of dayKeys) {
      const cell = document.createElement("div");
      cell.className = "timetable-cell";
      const entries = lessons.filter(item =>
        Number(item.date) === dayKey &&
        String(item.startTime) + "-" + String(item.endTime) === slot.key
      );
      for (const lesson of entries) {
        const code = String(lesson.code || "").toLowerCase();
        const cancellationText = String(lesson.substText || "").toLowerCase();
        const cancelled = code.includes("cancel") ||
          (lesson.changeTypes || []).includes("entfall") ||
          /entfällt|entfaellt|unterrichtsausfall/.test(cancellationText);
        const changed = Boolean(lesson.hasServerChange) || Boolean(lesson.substText) || code === "irregular" || (lesson.changeTypes || []).length > 0;
        const card = document.createElement("article");
        card.className = "timetable-lesson" + (cancelled ? " is-cancelled" : changed ? " has-change" : "");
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
        if (cancelled || lesson.substText || lesson.code || lesson.hasServerChange) {
          const status = document.createElement("small");
          const labels = { raum: "Raumänderung", lehrkraft: "Lehrkraftvertretung", fach: "Fachänderung", entfall: "Entfällt", zusatz: "Zusätzlicher Unterricht", sonstiges: "Vertretungsänderung" };
          const changeLabels = (lesson.changeTypes || []).map(type => labels[type] || type);
          status.textContent = cancelled ? "Entfällt" : [...changeLabels, lesson.substText, lesson.code && !changeLabels.length ? lesson.code : ""].filter(Boolean).join(" · ");
          card.append(status);
        }
        cell.append(card);
      }
      grid.append(cell);
    }
  }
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
$("#refreshSubstitutionsButton").addEventListener("click", refreshCachedData);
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
