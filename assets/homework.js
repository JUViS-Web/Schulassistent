const HOMEWORK_URL = "https://euiiazuknzxbtpsvjwwj.supabase.co/functions/v1/schulassistent-homework";
const HOMEWORK_TOKEN_KEY = "schulassistent_device_token";
const homework$ = selector => document.querySelector(selector);
let homeworkLoaded = false;
let homeworkBusy = false;
let homeworkItems = [];

function homeworkTodayKey() {
  const now = new Date();
  return now.getFullYear() * 10000 + (now.getMonth() + 1) * 100 + now.getDate();
}
function homeworkDateKey(value) {
  const raw = String(value ?? "");
  if (/^\\d{8}$/.test(raw)) return Number(raw);
  const match = raw.match(/^(\\d{4})-(\\d{2})-(\\d{2})/);
  return match ? Number(match[1] + match[2] + match[3]) : null;
}
function homeworkDate(value) {
  const raw = String(value ?? "");
  if (!/^\d{8}$/.test(raw)) return "Ohne Datum";
  return new Date(Number(raw.slice(0,4)), Number(raw.slice(4,6))-1, Number(raw.slice(6,8)))
    .toLocaleDateString("de-DE", { weekday:"short", day:"2-digit", month:"2-digit", year:"numeric" });
}
function homeworkTime(value) {
  const raw = String(value ?? "").padStart(4, "0");
  return /^\d{4}$/.test(raw) ? raw.slice(0,2) + ":" + raw.slice(2) : "";
}
function homeworkStatus(message, isError = false) {
  const node = homework$("#homeworkStatus");
  if (!node) return;
  node.textContent = message;
  node.classList.toggle("error", isError);
}
function homeworkCell(parent, tag, className, value) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  node.textContent = value == null ? "" : String(value);
  parent.append(node);
  return node;
}
function renderHomeworks() {
  const list = homework$("#homeworkList");
  const count = homework$("#homeworkCount");
  if (!list || !count) return;
  list.replaceChildren();
  count.textContent = homeworkItems.length + (homeworkItems.length === 1 ? " Aufgabe" : " Aufgaben");
  if (!homeworkItems.length) {
    homeworkCell(list, "p", "homework-empty", "Für den abgerufenen Zeitraum wurden keine Hausaufgaben zurückgegeben.");
    return;
  }
  const sorted = [...homeworkItems].sort((a,b) => {
    const da = Number(a.dueDate || a.date || 99999999);
    const db = Number(b.dueDate || b.date || 99999999);
    return da - db;
  });
  for (const item of sorted) {
    const card = document.createElement("article");
    card.className = "homework-card" + (item.completed ? " is-completed" : "");
    const head = document.createElement("div");
    head.className = "homework-card-head";
    const subject = item.subject || (item.lesson?.subjects || []).join(", ") || item.lesson?.lessonText || "Fach nicht übermittelt";
    homeworkCell(head, "h3", "homework-subject", subject);
    homeworkCell(head, "span", "homework-due", item.dueDate ? "Fällig: " + homeworkDate(item.dueDate) : "Kein Abgabetermin");
    card.append(head);
    homeworkCell(card, "p", "homework-text", item.text || "Keine Aufgabenbeschreibung hinterlegt.");
    if (item.remark) homeworkCell(card, "p", "homework-remark", "Hinweis: " + item.remark);
    const meta = [];
    if (item.date) meta.push("Aufgegeben: " + homeworkDate(item.date));
    const lessonDate = item.lesson?.date || item.date;
    const start = homeworkTime(item.lesson?.startTime), end = homeworkTime(item.lesson?.endTime);
    if (lessonDate) meta.push("Unterricht: " + homeworkDate(lessonDate));
    if (start && end) meta.push(start + "–" + end + " Uhr");
    if (item.lesson?.teachers?.length) meta.push(item.lesson.teachers.join(", "));
    if (item.lesson?.rooms?.length) meta.push("Raum " + item.lesson.rooms.join(", "));
    if (item.attachments?.length) meta.push(item.attachments.length + " Anhang/Anhänge");
    if (meta.length) homeworkCell(card, "p", "homework-meta", meta.join(" · "));
    if (item.completed) homeworkCell(card, "span", "homework-completed", "In WebUntis als erledigt markiert");
    list.append(card);
  }
}
async function loadHomeworks(force = false, automatic = false) {
  if (homeworkBusy || (!force && homeworkLoaded)) return;
  const token = localStorage.getItem(HOMEWORK_TOKEN_KEY) || "";
  if (!token) {
    homeworkStatus("Keine aktive WebUntis-Verbindung gefunden. Bitte erneut anmelden.", true);
    return;
  }
  homeworkBusy = true;
  const button = homework$("#homeworkRefreshButton");
  button.disabled = true;
  button.textContent = "Wird abgerufen …";
  homeworkStatus("Hausaufgaben werden direkt bei WebUntis angefragt …");
  try {
    const response = await fetch(HOMEWORK_URL, {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-device-token": token },
      body: JSON.stringify({}),
      cache: "no-store"
    });
    const result = await response.json().catch(() => ({}));
    if (!response.ok || result.ok !== true) {
      const error = new Error(result.message || result.error || "Hausaufgabenabruf fehlgeschlagen.");
      error.code = result.error || "";
      error.detail = result.detail || "";
      throw error;
    }
    const today = homeworkTodayKey();
    homeworkItems = (Array.isArray(result.homeworks) ? result.homeworks : []).filter(item => {
      const dueDate = homeworkDateKey(item.dueDate);
      return dueDate === null || dueDate >= today;
    });
    homeworkLoaded = true;
    renderHomeworks();
    homeworkStatus(
      (automatic ? "Automatisch aktualisiert: " : "Erfolgreich geprüft: ") + result.homeworkCount + " WebUntis-Datensätze, " +
      homeworkItems.length + " Aufgaben mit Inhalt. Abruf: " +
      new Date(result.testedAt).toLocaleString("de-DE") + "."
    );
  } catch (error) {
    homeworkStatus("Hausaufgaben konnten nicht geladen werden: " + error.message +
      (error.detail ? " · " + error.detail : ""), true);
    if (error.code === "invalid_device_token") homeworkStatus("Die Geräteverbindung ist abgelaufen. Bitte WebUntis erneut verbinden.", true);
  } finally {
    homeworkBusy = false;
    button.disabled = false;
    button.textContent = "Hausaufgaben aktualisieren";
  }
}
document.querySelectorAll("[data-app-view]").forEach(button => {
  button.addEventListener("click", () => {
    if (button.dataset.appView === "homework") {
      homework$("#timetableSection").hidden = true;
      homework$("#directoriesSection").hidden = true;
      homework$("#otherTimetablesSection").hidden = true;
      homework$("#homeworkSection").hidden = false;
      loadHomeworks();
    } else {
      const section = homework$("#homeworkSection");
      if (section) section.hidden = true;
    }
  });
});
homework$("#homeworkRefreshButton")?.addEventListener("click", () => loadHomeworks(true));

// Aktualisiert die Anzeige zusätzlich im geöffneten Schulassistenten alle zehn Minuten.
// Der serverseitige Zeitplan prüft unabhängig davon auch bei geschlossener App.
window.setInterval(() => {
  const appCard = homework$("#appCard");
  if (document.visibilityState === "visible" && appCard && !appCard.hidden) {
    loadHomeworks(true, true);
  }
}, 10 * 60 * 1000);

document.addEventListener("visibilitychange", () => {
  const appCard = homework$("#appCard");
  if (document.visibilityState === "visible" && appCard && !appCard.hidden) {
    loadHomeworks(true, true);
  }
});
