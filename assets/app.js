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
const weekLabel = document.querySelector("#weekLabel");
const weekBack = document.querySelector("#weekBack");
const weekForward = document.querySelector("#weekForward");
const weekToday = document.querySelector("#weekToday");
let selectedWeekStart = getMonday(new Date());
let mode = "login";

function getMonday(date) {
  const d=new Date(date.getFullYear(),date.getMonth(),date.getDate());
  d.setDate(d.getDate()-((d.getDay()+6)%7)); return d;
}
function addDays(date,n) { const d=new Date(date); d.setDate(d.getDate()+n); return d; }
function toUntisDate(date) { return Number(String(date.getFullYear())+String(date.getMonth()+1).padStart(2,"0")+String(date.getDate()).padStart(2,"0")); }
function updateWeekLabel() {
  weekLabel.textContent=selectedWeekStart.toLocaleDateString("de-DE",{day:"2-digit",month:"2-digit"})+" – "+addDays(selectedWeekStart,4).toLocaleDateString("de-DE",{day:"2-digit",month:"2-digit",year:"numeric"});
}

function formatUntisDate(value) {
  const raw = String(value);
  if (!/^\d{8}$/.test(raw)) return raw;
  return new Date(Number(raw.slice(0,4)), Number(raw.slice(4,6))-1, Number(raw.slice(6,8))).toLocaleDateString("de-DE", { weekday: "long", day: "2-digit", month: "2-digit", year: "numeric" });
}
function formatUntisTime(value) {
  const raw = String(value).padStart(4, "0");
  return /^\d{4}$/.test(raw) ? raw.slice(0,2) + ":" + raw.slice(2) : raw;
}
function renderTimetable(lessons) {
  timetableView.replaceChildren();
  const days=Array.from({length:5},(_,i)=>addDays(selectedWeekStart,i));
  const keys=days.map(toUntisDate);
  const slots=[...new Map((lessons||[]).map(x=>{const key=String(x.startTime)+"-"+String(x.endTime);return [key,{key,startTime:x.startTime,endTime:x.endTime}]})).values()].sort((a,b)=>a.startTime-b.startTime);
  if(!slots.length){const empty=document.createElement("p");empty.className="timetable-empty";empty.textContent="Für diese Woche sind keine Unterrichtsdaten gespeichert. Gib deine WebUntis-Zugangsdaten ein und lade diese Woche.";timetableView.append(empty);timetableView.hidden=false;return;}
  const shell=document.createElement("div");shell.className="timetable-scroll";
  const grid=document.createElement("div");grid.className="timetable-grid";grid.style.setProperty("--day-count","5");
  const corner=document.createElement("div");corner.className="timetable-corner";corner.textContent="Zeit";grid.append(corner);
  for(const day of days){const h=document.createElement("div");h.className="timetable-header";h.textContent=day.toLocaleDateString("de-DE",{weekday:"short",day:"2-digit",month:"2-digit"});grid.append(h);}
  for(const slot of slots){
    const t=document.createElement("div");t.className="timetable-time";t.textContent=formatUntisTime(slot.startTime)+"–"+formatUntisTime(slot.endTime);grid.append(t);
    for(const key of keys){
      const cell=document.createElement("div");cell.className="timetable-cell";
      const entries=(lessons||[]).filter(x=>Number(x.date)===key&&String(x.startTime)+"-"+String(x.endTime)===slot.key);
      for(const lesson of entries){
        const cancelled=String(lesson.code||"").toLowerCase().includes("cancel");
        const card=document.createElement("article");card.className="timetable-lesson"+(cancelled?" is-cancelled":(lesson.substText?" has-change":""));
        const subject=document.createElement("strong");subject.textContent=(lesson.subjects||[]).length?lesson.subjects.map(id=>"Fach "+id).join(" / "):(lesson.lessonText||lesson.activityType||"Unterricht");card.append(subject);
        const bits=[];if(lesson.teachers?.length)bits.push("LK "+lesson.teachers.join(", "));if(lesson.rooms?.length)bits.push("Raum "+lesson.rooms.join(", "));
        if(bits.length){const meta=document.createElement("span");meta.textContent=bits.join(" · ");card.append(meta);}
        if(lesson.substText||lesson.code){const status=document.createElement("small");status.textContent=cancelled?"Entfällt":[lesson.substText,lesson.code].filter(Boolean).join(" · ");card.append(status);}
        cell.append(card);
      }
      grid.append(cell);
    }
  }
  shell.append(grid);timetableView.append(shell);timetableView.hidden=false;
}

async function loadLinkedWebUntisAccount() {
  const {data:{user}}=await supabase.auth.getUser();
  if(!user)return;
  const {data,error}=await supabase.from("webuntis_accounts").select("username").eq("user_id",user.id).maybeSingle();
  if(error){console.warn("WebUntis-Kontoverknüpfung konnte nicht geladen werden.");return;}
  if(data?.username)document.querySelector("#webuntisUsername").value=data.username;
}
async function saveLinkedWebUntisAccount(username) {
  const {data:{user}}=await supabase.auth.getUser();
  if(!user)throw new Error("Keine aktive Anmeldung gefunden.");
  const {error}=await supabase.from("webuntis_accounts").upsert({user_id:user.id,username,updated_at:new Date().toISOString()},{onConflict:"user_id"});
  if(error)throw error;
}
async function loadSavedTimetable() {
  updateWeekLabel();
  const {data:{user}}=await supabase.auth.getUser();if(!user)return;
  const start=toUntisDate(selectedWeekStart);
  const {data,error}=await supabase.from("personal_timetables").select("date_start,date_end,lessons,updated_at").eq("user_id",user.id).eq("date_start",start).maybeSingle();
  if(error){testResult.hidden=false;testResult.textContent="Gespeicherte Woche konnte nicht geladen werden: "+error.message;return;}
  if(data?.lessons){renderTimetable(data.lessons);testResult.hidden=false;testResult.textContent="Gespeicherte Schulwoche\nZuletzt aktualisiert: "+new Date(data.updated_at).toLocaleString("de-DE");}
  else{renderTimetable([]);testResult.hidden=false;testResult.textContent="Für diese Woche wurde noch kein Stundenplan gespeichert.";}
}

async function saveTimetable(lessons,dateStart,dateEnd) {
  const {data:{user}}=await supabase.auth.getUser(); if(!user) throw new Error('Keine aktive Anmeldung gefunden.');
  const {error}=await supabase.from('personal_timetables').upsert({user_id:user.id,date_start:Number(dateStart),date_end:Number(dateEnd),lessons,updated_at:new Date().toISOString()},{onConflict:'user_id,date_start'});
  if(error) throw error;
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
  loadSavedTimetable();
  loadLinkedWebUntisAccount();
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
    const { data, error } = await supabase.functions.invoke("webuntis-data-test", { body: { username, password, startDate: toUntisDate(selectedWeekStart), endDate: toUntisDate(addDays(selectedWeekStart,55)) } });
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
      const groupedWeeks = new Map();
      for (let offset=0; offset<56; offset+=7) {
        const monday=addDays(selectedWeekStart,offset);
        const mondayKey=toUntisDate(monday);
        const fridayKey=toUntisDate(addDays(monday,4));
        const weekLessons=(data.lessons||[]).filter(item=>Number(item.date)>=mondayKey && Number(item.date)<=fridayKey);
        groupedWeeks.set(mondayKey,{lessons:weekLessons,end:fridayKey});
      }
      for (const [weekStart,week] of groupedWeeks) await saveTimetable(week.lessons,weekStart,week.end);
      await saveLinkedWebUntisAccount(username);
      testResult.textContent = `${data.message}\n\nZeitraum: ${formatDate(start)} bis ${formatDate(end)}\nUnterrichtseinträge: ${data.lessonCount ?? (data.lessons || []).length}\n\nAcht Schulwochen wurden deinem Konto zugeordnet und gespeichert.`;
      renderTimetable(groupedWeeks.get(toUntisDate(selectedWeekStart))?.lessons||[]);
    } else {
      testResult.textContent = data?.message || "Der Stundenplanabruf war nicht erfolgreich.";
    }
  } catch (error) {
    let detail = error.message || "Unbekannter Fehler";
    if (error.context && typeof error.context.json === "function") {
      try {
        const responseBody = await error.context.json();
        if (responseBody?.message) detail = responseBody.message;
        else if (responseBody?.error) detail = responseBody.error;
      } catch {}
    }
    testResult.textContent = `Stundenplanabruf fehlgeschlagen: ${detail}`;
  } finally {
    passwordInput.value = "";
    usernameInput.value = "";
    testButton.disabled = false;
    testButton.textContent = "8 Wochen laden";
  }
});

weekBack.addEventListener("click",()=>{selectedWeekStart=addDays(selectedWeekStart,-7);loadSavedTimetable();});
weekForward.addEventListener("click",()=>{selectedWeekStart=addDays(selectedWeekStart,7);loadSavedTimetable();});
weekToday.addEventListener("click",()=>{selectedWeekStart=getMonday(new Date());loadSavedTimetable();});
testButton.textContent="8 Wochen laden";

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
