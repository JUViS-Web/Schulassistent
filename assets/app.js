import { createClient } from "https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.120.0/+esm";

const SUPABASE_URL = "https://euiiazuknzxbtpsvjwwj.supabase.co";
const SUPABASE_PUBLISHABLE_KEY = "sb_publishable_xMukb5U4FA1dqBb9TmcrJA_JaNJ2kLU";

const supabase = createClient(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY, {
  auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true }
});

const authCard = document.querySelector("#authCard");
const sessionCard = document.querySelector("#sessionCard");
const authForm = document.querySelector("#authForm");
const authTitle = document.querySelector("#authTitle");
const authSubtitle = document.querySelector("#authSubtitle");
const submitButton = document.querySelector("#submitButton");
const switchModeButton = document.querySelector("#switchMode");
const switchCopy = document.querySelector("#switchCopy");
const statusMessage = document.querySelector("#statusMessage");
const signedInEmail = document.querySelector("#signedInEmail");
const testButton = document.querySelector("#testButton");
const testResult = document.querySelector("#testResult");
const signOutButton = document.querySelector("#signOutButton");
const timetableView = document.querySelector("#timetableView");
let mode = "login";

function formatUntisDate(value) {
  const raw = String(value);
  if (!/^\\d{8}$/.test(raw)) return raw;
  return new Date(Number(raw.slice(0,4)), Number(raw.slice(4,6))-1, Number(raw.slice(6,8))).toLocaleDateString("de-DE", { weekday: "long", day: "2-digit", month: "2-digit", year: "numeric" });
}
function formatUntisTime(value) {
  const raw = String(value).padStart(4, "0");
  return /^\\d{4}$/.test(raw) ? raw.slice(0,2) + ":" + raw.slice(2) : raw;
}
function renderTimetable(lessons) {
  timetableView.replaceChildren();
  if (!Array.isArray(lessons) || lessons.length === 0) {
    timetableView.hidden = false;
    timetableView.textContent = "Für den ausgewählten Zeitraum liegen keine Unterrichtseinträge vor.";
    return;
  }
  const byDate = new Map();
  [...lessons].sort((a,b) => (a.date-b.date) || (a.startTime-b.startTime)).forEach((lesson) => {
    const key = String(lesson.date);
    if (!byDate.has(key)) byDate.set(key, []);
    byDate.get(key).push(lesson);
  });
  for (const [date, entries] of byDate) {
    const day = document.createElement("section");
    day.className = "timetable-day";
    const heading = document.createElement("h3");
    heading.textContent = formatUntisDate(date);
    day.append(heading);
    for (const lesson of entries) {
      const card = document.createElement("article");
      card.className = "lesson-card";
      const time = document.createElement("div");
      time.className = "lesson-time";
      time.textContent = formatUntisTime(lesson.startTime) + "–" + formatUntisTime(lesson.endTime);
      const details = document.createElement("div");
      details.className = "lesson-details";
      const title = document.createElement("strong");
      const subjectIds = (lesson.subjects || []).map((id) => "Fach-ID " + id).join(", ");
      title.textContent = subjectIds || lesson.lessonText || (lesson.activityType || "Unterricht");
      details.append(title);
      const metadata = [];
      if (lesson.teachers?.length) metadata.push("Lehrkraft-ID " + lesson.teachers.join(", "));
      if (lesson.rooms?.length) metadata.push("Raum-ID " + lesson.rooms.join(", "));
      if (lesson.lessonNumber) metadata.push("Stunde " + lesson.lessonNumber);
      if (metadata.length) {
        const line = document.createElement("span");
        line.textContent = metadata.join(" · ");
        details.append(line);
      }
      if (lesson.lessonText && lesson.lessonText !== title.textContent) {
        const line = document.createElement("span");
        line.textContent = lesson.lessonText;
        details.append(line);
      }
      if (lesson.substText || lesson.code) {
        const change = document.createElement("p");
        change.className = "lesson-change";
        change.textContent = [lesson.substText, lesson.code].filter(Boolean).join(" · ");
        details.append(change);
      }
      card.append(time, details);
      day.append(card);
    }
    timetableView.append(day);
  }
  timetableView.hidden = false;
}

function setMessage(message = "", isError = false) {
  statusMessage.textContent = message;
  statusMessage.classList.toggle("error", isError);
}
function setMode(nextMode) {
  mode = nextMode;
  const isSignup = mode === "signup";
  authTitle.textContent = isSignup ? "Konto erstellen" : "Anmelden";
  authSubtitle.textContent = isSignup ? "Erstelle deinen persönlichen Zugang." : "Melde dich mit deinem Konto an.";
  submitButton.textContent = isSignup ? "Konto erstellen" : "Anmelden";
  switchCopy.innerHTML = isSignup
    ? 'Du hast bereits ein Konto? <button class="text-button" id="switchMode" type="button">Zur Anmeldung</button>'
    : 'Noch kein Konto? <button class="text-button" id="switchMode" type="button">Konto erstellen</button>';
  document.querySelector("#switchMode").addEventListener("click", () => setMode(mode === "login" ? "signup" : "login"));
  document.querySelector("#password").autocomplete = isSignup ? "new-password" : "current-password";
  setMessage("");
}
function showSession(user) {
  authCard.hidden = true;
  sessionCard.hidden = false;
  signedInEmail.textContent = user?.email || "Angemeldetes Konto";
}
function showAuth() {
  sessionCard.hidden = true;
  authCard.hidden = false;
  testResult.hidden = true;
  timetableView.hidden = true;
  timetableView.replaceChildren();
  setMessage("");
}
switchModeButton.addEventListener("click", () => setMode(mode === "login" ? "signup" : "login"));

authForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  const email = document.querySelector("#email").value.trim();
  const password = document.querySelector("#password").value;
  submitButton.disabled = true;
  setMessage(mode === "signup" ? "Konto wird erstellt …" : "Anmeldung wird geprüft …");
  try {
    if (mode === "signup") {
      const { data, error } = await supabase.auth.signUp({ email, password, options: { emailRedirectTo: window.location.href.split("#")[0] } });
      if (error) throw error;
      if (data.session) showSession(data.user);
      else setMessage("Konto angelegt. Bitte öffne den Bestätigungslink in deiner E-Mail und melde dich danach hier an.");
    } else {
      const { data, error } = await supabase.auth.signInWithPassword({ email, password });
      if (error) throw error;
      showSession(data.user);
    }
  } catch (error) {
    setMessage(error.message || "Die Anmeldung ist fehlgeschlagen.", true);
  } finally {
    submitButton.disabled = false;
  }
});

testButton.addEventListener("click", async () => {
  const usernameInput = document.querySelector("#webuntisUsername");
  const passwordInput = document.querySelector("#webuntisPassword");
  const username = usernameInput.value.trim();
  const password = passwordInput.value;
  if (!username || !password) {
    testResult.hidden = false;
    testResult.textContent = "Bitte gib deinen WebUntis-Benutzernamen und dein Passwort ein.";
    return;
  }
  testButton.disabled = true;
  testButton.textContent = "Stundenplan wird abgerufen …";
  testResult.hidden = false;
  testResult.textContent = "WebUntis-Anmeldung und persönlicher Stundenplan werden geprüft …";
  try {
    const { data, error } = await supabase.functions.invoke("webuntis-data-test", { body: { username, password } });
    if (error) throw error;
    if (data?.dataRetrieved) {
      const start = String(data.dateRange.start);
      const end = String(data.dateRange.end);
      const formatDate = (value) => `${value.slice(6, 8)}.${value.slice(4, 6)}.${value.slice(0, 4)}`;
      const schemaText = (data.schema || []).map((record) => {
        const fields = (record.fields || []).map((field) =>
          `• ${field.name}: ${field.type}${field.nestedFields?.length ? ` (Unterfelder: ${field.nestedFields.join(", ")})` : ""}${field.arrayItemFields?.length ? ` [Array-Element: ${field.arrayItemFields.map((item) => `${item.name}:${item.type}${item.nestedFields?.length ? `{${item.nestedFields.join(",")}}` : ""}`).join("; ")}]` : ""}`
        ).join("\n");
        return `Datensatz ${record.record}:\n${fields}`;
      }).join("\n\n");
      testResult.textContent = `${data.message}\n\nZeitraum: ${formatDate(start)} bis ${formatDate(end)}\nUnterrichtseinträge: ${data.lessonCount}\nEinträge mit Vertretungs-/Änderungskennzeichnung: ${data.substitutionCount}\n\n${data.privacyNote || "Keine Stundenplandetails wurden dauerhaft gespeichert."}`;
      renderTimetable(data.lessons);
    } else {
      testResult.textContent = data?.message || "Der Stundenplanabruf war nicht erfolgreich.";
    }
  } catch (error) {
    testResult.textContent = `Test fehlgeschlagen: ${error.message || "Unbekannter Fehler"}`;
  } finally {
    passwordInput.value = "";
    usernameInput.value = "";
    testButton.disabled = false;
    testButton.textContent = "Stundenplan laden";
  }
});

signOutButton.addEventListener("click", async () => {
  signOutButton.disabled = true;
  const { error } = await supabase.auth.signOut();
  signOutButton.disabled = false;
  if (error) { window.alert(error.message); return; }
  showAuth();
});
supabase.auth.onAuthStateChange((_event, session) => {
  if (session?.user) showSession(session.user);
  else showAuth();
});
const { data: { session } } = await supabase.auth.getSession();
if (session?.user) showSession(session.user);
