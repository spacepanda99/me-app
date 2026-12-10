// Me App: a private personal app. The page itself is public (GitHub Pages);
// the data is not. Firestore rules (meapp/**, in the ProfilePilot repo) only
// let the owner's verified Google account read or write, so anyone else who
// signs in sees nothing and is signed straight back out.
import { initializeApp } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-app.js";
import { getAuth, onAuthStateChanged, signInWithPopup, GoogleAuthProvider, signOut, setPersistence, browserLocalPersistence } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js";
import { getFunctions, httpsCallable } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-functions.js";
import { getFirestore, doc, getDoc, setDoc, collection, onSnapshot, addDoc, updateDoc, deleteDoc, serverTimestamp, query, orderBy } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";

// Public web config (not a secret: access is enforced by the rules).
const app = initializeApp({
  apiKey: "AIzaSyBR6Y178cCWBqsF3mpLIbH_SWpDlU_VThU",
  authDomain: "skillsprouts-f2787.firebaseapp.com",
  projectId: "skillsprouts-f2787",
  storageBucket: "skillsprouts-f2787.firebasestorage.app",
  messagingSenderId: "672662248930",
  appId: "1:672662248930:web:acabdf8ad026f80d0cadbb"
});
const auth = getAuth(app);
const db = getFirestore(app);
const askVault = httpsCallable(getFunctions(app, "us-central1"), "askVault", { timeout: 120000 });
setPersistence(auth, browserLocalPersistence);

const $ = (id) => document.getElementById(id);
const els = { login: $("login"), app: $("app"), msg: $("login-msg"), grid: $("skills"), empty: $("skills-empty"), count: $("skill-count"), search: $("search"), dialog: $("skill-dialog"), form: $("skill-form") };
let skills = [], items = [], customTabs = [], unsubs = [], editingId = null, tab = "skills", typeFilter = null;
const openIds = new Set();
const BASE_TABS = [["skills", "Claude Skills"], ["work-from-home", "Work From Home"], ["marketing", "Marketing"], ["eco", "Eco"], ["wellness", "Wellness"], ["golf", "Golf"], ["tv-movies", "TV & Movies"], ["downloading", "Downloading"], ["osint", "OSINT"], ["ai-coding", "AI Coding"], ["web-design", "Web Design"], ["ai-video", "AI Video"], ["ai-video-editing", "Video Editing"], ["ai-money", "AI Money"]];
const allTabs = () => [...BASE_TABS, ...customTabs.map((t) => [t.id, t.name])];
// The AI tabs sit together under one top-level "AI" link.
const AI_TABS = ["skills", "ai-coding", "web-design", "ai-video", "ai-video-editing", "ai-money"];
let lastAi = "skills";
const isSkills = () => tab === "skills";
const here = () => (isSkills() ? skills : items.filter((i) => i.tab === tab));
const noun = () => (isSkills() ? "skill" : "item");

function toast(text) { const t = $("toast"); t.textContent = text; t.hidden = false; clearTimeout(toast.t); toast.t = setTimeout(() => (t.hidden = true), 2600); }
function show(which) { els.login.hidden = which !== "login"; els.app.hidden = which !== "app"; }

$("signin").addEventListener("click", async () => {
  els.msg.textContent = "";
  try { await signInWithPopup(auth, new GoogleAuthProvider()); }
  catch (e) { if (e.code !== "auth/popup-closed-by-user" && e.code !== "auth/cancelled-popup-request") els.msg.textContent = "Sign-in failed. Try again."; }
});
$("signout").addEventListener("click", () => signOut(auth));

onAuthStateChanged(auth, async (user) => {
  unsubs.forEach((u) => u()); unsubs = [];
  if (!user) { showAnswer(""); els.search.value = ""; skills = []; items = []; customTabs = []; show("login"); return; }
  // The rules are the gate: a read that is refused means this is not the owner.
  try {
    const home = doc(db, "meapp", "main");
    const snap = await getDoc(home);
    if (!snap.exists()) await setDoc(home, { createdAt: serverTimestamp() });
  } catch (e) {
    await signOut(auth);
    els.msg.textContent = e.code === "permission-denied" ? "This app is private. That account can't open it." : "Couldn't connect. Try again.";
    return;
  }
  show("app");
  const fail = () => toast("Couldn't load. Check your connection.");
  unsubs = [
    onSnapshot(query(collection(db, "meapp", "main", "skills"), orderBy("name")), (qs) => { skills = qs.docs.map((d) => ({ id: d.id, ...d.data() })); render(); }, fail),
    onSnapshot(query(collection(db, "meapp", "main", "items"), orderBy("name")), (qs) => { items = qs.docs.map((d) => ({ id: d.id, ...d.data() })); render(); }, fail),
    onSnapshot(doc(db, "meapp", "main"), (d) => { customTabs = d.data()?.tabs || []; renderTabs(); render(); }, fail)
  ];
});

const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

function renderTabs() {
  const all = allTabs(), inAi = AI_TABS.includes(tab);
  if (inAi) lastAi = tab;
  const btn = (id, name, on, cls = "tab") => `<button class="${cls}${on ? " active" : ""}" role="tab" aria-selected="${on}" data-tab="${esc(id)}">${esc(name)}</button>`;
  $("tabs").innerHTML = btn(lastAi, "AI", inAi) + all.filter(([id]) => !AI_TABS.includes(id)).map(([id, name]) => btn(id, name, id === tab)).join("") + '<button class="tab tab-add" type="button" data-add>+ Tab</button>';
  $("subtabs").hidden = !inAi;
  $("subtabs").innerHTML = inAi ? AI_TABS.map((id) => btn(id, all.find((t) => t[0] === id)[1], id === tab, "tab sub")).join("") : "";
}

const typeOf = (s) => (s.type || "").trim() || "No type yet";
const byType = (a, b) => (a === "No type yet") - (b === "No type yet") || a.localeCompare(b);

function card(s) {
  const link = /^https?:\/\//i.test(s.location || "");
  return `<details class="skill" data-id="${esc(s.id)}"${openIds.has(s.id) ? " open" : ""}>
      <summary>${esc(s.name)}</summary>
      <div class="body">
        ${s.summary ? `<p>${esc(s.summary)}</p>` : ""}
        ${s.notes ? `<p class="notes">${esc(s.notes)}</p>` : ""}
        ${(s.tags || []).length ? `<div class="tags">${s.tags.map((t) => `<span>${esc(t)}</span>`).join("")}</div>` : ""}
        ${!link && s.location ? `<code>${esc(s.location)}</code>` : ""}
        <div class="row">${link ? `<a class="open" href="${esc(s.location)}" target="_blank" rel="noopener noreferrer">Open link ↗</a>` : ""}<button type="button" class="edit">Edit</button></div>
      </div>
    </details>`;
}

function render() {
  // A question that has been asked stops filtering the list under its answer.
  const all = here(), typed = els.search.value.trim(), q = typed === asked ? "" : typed.toLowerCase();
  const types = [...new Set(all.map(typeOf))].sort(byType);
  if (typeFilter && !types.includes(typeFilter)) typeFilter = null;
  const list = all.filter((s) => (!typeFilter || typeOf(s) === typeFilter) && (!q || [s.name, s.summary, s.type, s.location, s.notes, (s.tags || []).join(" ")].join(" ").toLowerCase().includes(q)));
  $("panel-title").textContent = (allTabs().find(([id]) => id === tab) || ["", ""])[1];
  els.count.textContent = all.length ? `${all.length} ${noun()}${all.length === 1 ? "" : "s"}${list.length < all.length ? `, ${list.length} shown` : ""}` : "";
  els.empty.hidden = all.length > 0;
  $("empty-title").textContent = `No ${noun()}s yet.`;
  $("add-skill").textContent = `+ Add ${noun()}`;
  $("types").innerHTML = types.length > 1 ? [null, ...types].map((t) => `<button type="button" class="chip${t === typeFilter ? " active" : ""}" data-type="${esc(t ?? "")}">${t ? `${esc(t)} <b>${all.filter((s) => typeOf(s) === t).length}</b>` : "All"}</button>`).join("") : "";
  $("type-list").innerHTML = types.filter((t) => t !== "No type yet").map((t) => `<option value="${esc(t)}">`).join("");
  const grouped = types.length > 1 || (types[0] && types[0] !== "No type yet");
  els.grid.innerHTML = types.map((t) => {
    const g = list.filter((s) => typeOf(s) === t);
    return g.length ? `<div class="group">${grouped ? `<h3>${esc(t)}</h3>` : ""}<div class="skill-grid">${g.map(card).join("")}</div></div>` : "";
  }).join("") || (all.length ? `<p class="muted">Nothing matches.</p>` : "");
}
els.search.addEventListener("input", render);

// Typing filters this tab; Ask sends the question to Sonnet over every note (paid, so only on submit).
let asked = "";
const answer = $("answer");
function showAnswer(html) { answer.hidden = !html; answer.innerHTML = html && `${html}<button type="button" class="btn btn-ghost" data-close>Close</button>`; }
$("ask-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  const question = els.search.value.trim();
  if (!question || $("ask").disabled) return;
  asked = question; render();
  $("ask").disabled = true;
  showAnswer('<p class="muted">Reading your notes…</p>');
  try {
    const { data } = await askVault({ question });
    const link = (s) => (/^https?:\/\//i.test(s.url) ? `<a href="${esc(s.url)}" target="_blank" rel="noopener noreferrer">${esc(s.name)}</a>` : esc(s.name));
    showAnswer(`<p>${esc(data.answer)}</p>${data.sources.length ? `<ul>${data.sources.map((s) => `<li>[${s.n}] ${link(s)}</li>`).join("")}</ul>` : ""}`);
  } catch (err) {
    const known = ["functions/resource-exhausted", "functions/permission-denied"].includes(err.code);
    showAnswer(`<p>${esc(known ? err.message : "Couldn't get an answer. Asking may not be switched on yet.")}</p>`);
  }
  $("ask").disabled = false;
});
answer.addEventListener("click", (e) => { if (e.target.closest("[data-close]")) showAnswer(""); });
$("types").addEventListener("click", (e) => { const c = e.target.closest(".chip"); if (c) { typeFilter = c.dataset.type || null; render(); } });
async function pickTab(e) {
  const b = e.target.closest(".tab");
  if (!b) return;
  if (b.hasAttribute("data-add")) {
    const name = (prompt("Name of the new tab") || "").trim().slice(0, 40);
    if (!name) return;
    const id = "tab-" + Date.now().toString(36);
    try { await updateDoc(doc(db, "meapp", "main"), { tabs: [...customTabs, { id, name }] }); tab = id; } catch { return toast("Couldn't add the tab."); }
  } else tab = b.dataset.tab;
  typeFilter = null; els.search.value = ""; renderTabs(); render();
}
$("tabs").addEventListener("click", pickTab);
$("subtabs").addEventListener("click", pickTab);

function openDialog(entry) {
  editingId = entry ? entry.id : null;
  $("dialog-title").textContent = `${entry ? "Edit" : "Add"} ${noun()}`;
  $("delete-skill").hidden = !entry;
  $("location-label").textContent = isSkills() ? "Where it lives" : "Link";
  const f = els.form.elements;
  f.name.value = entry?.name || ""; f.type.value = entry?.type || typeFilter?.replace("No type yet", "") || ""; f.summary.value = entry?.summary || ""; f.location.value = entry?.location || "";
  f.tags.value = (entry?.tags || []).join(", "); f.notes.value = entry?.notes || "";
  els.dialog.showModal(); f.name.focus();
}
const openFrom = (e) => { const c = e.target.closest(".edit")?.closest(".skill"); if (c) openDialog(here().find((s) => s.id === c.dataset.id)); };
$("add-skill").addEventListener("click", () => openDialog(null));
els.grid.addEventListener("click", openFrom);
// Remember what is expanded, so a live update does not snap it shut.
els.grid.addEventListener("toggle", (e) => { const d = e.target; if (d.open) openIds.add(d.dataset.id); else openIds.delete(d.dataset.id); }, true);
$("cancel-skill").addEventListener("click", () => els.dialog.close());

const pathFor = () => ["meapp", "main", isSkills() ? "skills" : "items"];
els.form.addEventListener("submit", async (e) => {
  e.preventDefault();
  const f = els.form.elements;
  const data = { name: f.name.value.trim(), type: f.type.value.trim(), summary: f.summary.value.trim(), location: f.location.value.trim(), notes: f.notes.value, tags: f.tags.value.split(",").map((t) => t.trim()).filter(Boolean), updatedAt: serverTimestamp() };
  if (!isSkills()) data.tab = tab;
  if (!data.name) return;
  try {
    if (editingId) await updateDoc(doc(db, ...pathFor(), editingId), data);
    else await addDoc(collection(db, ...pathFor()), { ...data, createdAt: serverTimestamp() });
    els.dialog.close(); toast("Saved");
  } catch { toast("Couldn't save. Try again."); }
});

$("delete-skill").addEventListener("click", async () => {
  if (!editingId || !confirm(`Delete this ${noun()}? This can't be undone.`)) return;
  try { await deleteDoc(doc(db, ...pathFor(), editingId)); els.dialog.close(); toast("Deleted"); }
  catch { toast("Couldn't delete."); }
});

renderTabs();

// Installable app: register the service worker.
if ("serviceWorker" in navigator) {
  const sw = navigator.serviceWorker;
  // A new version takes over: reload once to show it (never while a form is open).
  let had = !!sw.controller, stale = false;
  const refresh = () => { if (stale && !els.dialog.open) { stale = false; location.reload(); } };
  sw.addEventListener("controllerchange", () => { if (had) { stale = true; refresh(); } had = true; });
  els.dialog.addEventListener("close", refresh);
  // Look for one at start and every time the app comes back to the front.
  sw.register("sw.js", { updateViaCache: "none" }).then((reg) => {
    const check = () => reg.update().catch(() => {});
    check();
    document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible") check(); });
  }).catch(() => {});
}
