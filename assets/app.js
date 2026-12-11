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


async function runWebUntisDiagnostic() {
  if (!deviceToken || busy) return;
  const button = $("#runWebUntisDiagnosticButton");
  const output = $("#webUntisDiagnosticResult");
  button.disabled = true;
  button.textContent = "Datenbereiche werden geprüft …";
  output.hidden = false;
  output.replaceChildren();
  const loading = document.createElement("p");
  loading.textContent = "WebUntis wird einmalig auf verfügbare Datenbereiche geprüft. Das kann bis zu einer Minute dauern.";
  output.append(loading);
  try {
    const response = await fetch("https://euiiazuknzxbtpsvjwwj.supabase.co/functions/v1/webuntis-data-test", {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-device-token": deviceToken },
      body: JSON.stringify({}),
      cache: "no-store"
    });
    const report = await response.json().catch(() => ({}));
    if (!response.ok || !report.ok) throw new Error(report.message || report.error || "Der Diagnosetest ist fehlgeschlagen.");
    output.replaceChildren();
    const summary = document.createElement("p");
    summary.className = "diagnostic-summary";
    summary.textContent = "Test abgeschlossen: " + report.tested + " Prüfungen · " +
      report.summary.available + " verfügbar · " + report.summary.empty + " leer · " +
      report.summary.failed + " nicht erfolgreich";
    output.append(summary);
    const groups = new Map();
    for (const item of report.results || []) {
      if (!groups.has(item.category)) groups.set(item.category, []);
      groups.get(item.category).push(item);
    }
    for (const [category, items] of groups) {
      const section = document.createElement("section");
      section.className = "diagnostic-group";
      const heading = document.createElement("h4");
      heading.textContent = category;
      section.append(heading);
      for (const item of items) {
        const row = document.createElement("div");
        row.className = "diagnostic-row";
        const title = document.createElement("strong");
        title.textContent = item.label;
        const status = document.createElement("span");
        status.className = "diagnostic-status " + item.status;
        status.textContent = item.status === "available" ? "Verfügbar · " + item.records + " Datensätze" :
          item.status === "empty" ? "Abruf erfolgreich · keine Einträge" : "Nicht erfolgreich";
        row.append(title, status);
        if (item.fields?.length) {
          const fields = document.createElement("small");
          fields.textContent = "Felder: " + item.fields.join(", ");
          row.append(fields);
        }
        if (item.error) {
          const error = document.createElement("small");
          error.textContent = "Rückmeldung: " + item.error;
          row.append(error);
        }
        section.append(row);
        if (Array.isArray(item.preview) && item.preview.length) {
          const previewHeading = document.createElement("p");
          previewHeading.className = "diagnostic-preview-heading";
          previewHeading.textContent = "Vorschau · " + item.preview.length + " von " + item.records + " Datensätzen";
          section.append(previewHeading);
          const scroll = document.createElement("div");
          scroll.className = "diagnostic-preview-scroll";
          const table = document.createElement("table");
          table.className = "diagnostic-preview-table";
          const columns = [...new Set(item.preview.flatMap(record => Object.keys(record)))];
          const thead = document.createElement("thead");
          const headRow = document.createElement("tr");
          for (const column of columns) {
            const th = document.createElement("th");
            th.textContent = column;
            headRow.append(th);
          }
          thead.append(headRow);
          table.append(thead);
          const tbody = document.createElement("tbody");
          for (const record of item.preview) {
            const tr = document.createElement("tr");
            for (const column of columns) {
              const td = document.createElement("td");
              const value = record[column];
              td.textContent = value === null || value === undefined ? "—" : String(value);
              tr.append(td);
            }
            tbody.append(tr);
          }
          table.append(tbody);
          scroll.append(table);
          section.append(scroll);
        }
      }
      output.append(section);
    }
    const note = document.createElement("p");
    note.className = "diagnostic-note";
    note.textContent = report.note || "";
    output.append(note);
    const timestamp = document.createElement("small");
    timestamp.textContent = "Durchgeführt: " + new Date(report.completedAt).toLocaleString("de-DE");
    output.append(timestamp);
  } catch (error) {
    output.replaceChildren();
    const message = document.createElement("p");
    message.className = "diagnostic-error";
    message.textContent = "Test fehlgeschlagen: " + error.message;
    output.append(message);
  } finally {
    button.disabled = false;
    button.textContent = "WebUntis-Datentest starten";
  }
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
  const ids = (item, field, detailsField, originalField) => {
    const direct = Array.isArray(item[field]) ? item[field] : [];
    const detail = Array.isArray(item[detailsField]) ? item[detailsField].map(x => x.id) : [];
    const original = Array.isArray(item[originalField]) ? item[originalField].map(x => x.id) : [];
    return [...new Set((direct.length ? direct : detail.length ? detail : original).map(Number).filter(Number.isFinite))].sort((a,b)=>a-b);
  };
  const overlaps = (a,b) => a.length > 0 && b.length > 0 && a.some(id => b.includes(id));
  const unique = items => items.length === 1 ? items[0] : null;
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
    const match = unique(identified) || unique(sameSubject) || unique(sameTeacherRoom) ||
      unique(sameTeacher) || unique(sameRoom) || unique(candidates);
    if (!match) return item;
    used.add(match.i);
    return { ...item, ...match.change, hasServerChange: true };
  });
  changes.forEach((change, i) => {
    if (used.has(i)) return;
    const sameTimeLessons = base.filter(item => slot(item) === slot(change));
    const code = String(change.code || "").toLowerCase();
    const text = String(change.substText || "").toLowerCase();
    const cancellation = /cancel|entfall/.test(code) ||
      /entfällt|entfaellt|unterrichtsausfall/.test(text) ||
      (change.changeTypes || []).includes("entfall");
    // Eine unklare Streichung innerhalb eines belegten Zeit-Slots nicht als zweiten Kurs anzeigen.
    if (cancellation && sameTimeLessons.length) return;
    merged.push({ ...change, hasServerChange: true });
  });
  return merged;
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
    const sameSubject = sameArray(aSubjects,bSubjects);
    const sameActivity = aActivity === bActivity;
    return (sameSubject || (!aSubjects.length && !bSubjects.length && sameActivity)) &&
      sameArray(aTeachers,bTeachers) && sameArray(aRooms,bRooms) &&
      (aSubjects.length > 0 || aActivity.length > 0);
  };

  // Alle Anfangs- und Endzeiten bilden die Zeitachse. Dadurch können
  // Veranstaltungen mehrere Unterrichtszeilen belegen, auch wenn sie
  // nicht exakt mit einer einzelnen Unterrichtsstunde übereinstimmen.
  const boundaries = [...new Set(lessons.flatMap(item => [
    Number(item.startTime), Number(item.endTime)
  ]))].sort((a,b)=>a-b);
  const slots = boundaries.slice(0,-1).map((startTime,index) => ({
    startTime,
    endTime: boundaries[index + 1]
  })).filter(slot => slot.endTime > slot.startTime);

  const entriesStartingAt = (dayKey, slot) => lessons.filter(item =>
    Number(item.date) === dayKey && Number(item.startTime) === slot.startTime
  );
  const lessonEndRow = (lesson, slotIndex) => {
    const endIndex = boundaries.indexOf(Number(lesson.endTime));
    return endIndex > slotIndex ? endIndex : slotIndex + 1;
  };
  const mergePairsAt = (dayKey, slotIndex) => {
    if (slotIndex >= slots.length - 1 ||
        slots[slotIndex].endTime !== slots[slotIndex + 1].startTime) return [];
    const first = entriesStartingAt(dayKey, slots[slotIndex]);
    const second = entriesStartingAt(dayKey, slots[slotIndex + 1]);
    if (!first.length || first.length !== second.length) return [];
    const used = new Set();
    const pairs = [];
    for (const lesson of first) {
      const matches = second.map((candidate,index)=>({candidate,index}))
        .filter(x=>!used.has(x.index) && canJoin(lesson,x.candidate));
      if (matches.length !== 1) return [];
      used.add(matches[0].index);
      pairs.push({ first: lesson, second: matches[0].candidate });
    }
    return used.size === second.length ? pairs : [];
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

  days.forEach((day, dayIndex) => {
    const heading = document.createElement("div");
    heading.className = "timetable-header";
    heading.textContent = day.toLocaleDateString("de-DE", { weekday: "short", day: "2-digit", month: "2-digit" });
    heading.style.gridRow = "1";
    heading.style.gridColumn = String(dayIndex + 2);
    grid.append(heading);
  });

  const consumed = days.map(() => new Set());
  slots.forEach((slot, slotIndex) => {
    const row = slotIndex + 2;
    const time = document.createElement("div");
    time.className = "timetable-time";
    time.textContent = formatUntisTime(slot.startTime) + "–" + formatUntisTime(slot.endTime);
    time.style.gridRow = String(row);
    time.style.gridColumn = "1";
    grid.append(time);

    days.forEach((day, dayIndex) => {
      if (consumed[dayIndex].has(slotIndex)) return;
      const dayKey = dayKeys[dayIndex];
      const entries = entriesStartingAt(dayKey, slot);
      const pairs = mergePairsAt(dayKey, slotIndex);
      const pairedFirst = new Map(pairs.map(pair => [pair.first, pair.second]));
      const pairedSecond = new Set(pairs.map(pair => pair.second));
      const visibleEntries = entries.filter(lesson => !pairedSecond.has(lesson));
      const spans = visibleEntries.map(lesson => {
        const second = pairedFirst.get(lesson);
        const endTime = second ? Number(second.endTime) : Number(lesson.endTime);
        return Math.max(1, boundaries.indexOf(endTime) - slotIndex);
      });
      const rowSpan = Math.max(1, ...spans);
      const cell = document.createElement("div");
      cell.className = "timetable-cell";
      cell.style.gridRow = row + " / span " + rowSpan;
      cell.style.gridColumn = String(dayIndex + 2);

      for (const lesson of visibleEntries) {
        const second = pairedFirst.get(lesson);
        const cancelled = isCancelled(lesson);
        const changed = isChanged(lesson) || Boolean(second && isChanged(second));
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
        if (second) {
          const doubleLabel = document.createElement("small");
          doubleLabel.className = "double-period-label";
          doubleLabel.textContent = "Doppelstunde";
          card.append(doubleLabel);
          consumed[dayIndex].add(slotIndex + 1);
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
      }
      if (visibleEntries.length) grid.append(cell);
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
$("#runWebUntisDiagnosticButton").addEventListener("click", runWebUntisDiagnostic);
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
