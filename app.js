// Me App: a private personal app. The page itself is public (GitHub Pages);
// the data is not. Firestore rules (meapp/**, in the ProfilePilot repo) only
// let the owner's verified Google account read or write, so anyone else who
// signs in sees nothing and is signed straight back out.
import { initializeApp } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-app.js";
import { getAuth, onAuthStateChanged, signInWithPopup, GoogleAuthProvider, signOut, setPersistence, browserLocalPersistence } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js";
import { getFirestore, doc, getDoc, setDoc, collection, onSnapshot, addDoc, updateDoc, deleteDoc, serverTimestamp, query, orderBy } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";
import { startClipping } from "./clipping.js";
import { startTrends } from "./trends.js";
import { startMetaAds } from "./metaads.js";
import { startSettlements } from "./settlements.js";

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
// The owner's PC answers: it picks the question up and writes the answer back.
async function askVault(question) {
  const ref = await addDoc(collection(db, "meapp", "main", "asks"), { question, status: "new", createdAt: serverTimestamp() });
  return new Promise((resolve, reject) => {
    let stop = () => {};
    const end = (fn, value) => { clearTimeout(timer); stop(); deleteDoc(ref).catch(() => {}); fn(value); };
    const timer = setTimeout(() => end(reject, new Error("No answer yet. The PC that answers may be off.")), 170000);
    stop = onSnapshot(ref, (d) => { const x = d.data(); if (x?.status !== "done") return; x.error ? end(reject, new Error(x.error)) : end(resolve, x); }, () => end(reject, new Error("Couldn't get an answer. Try again.")));
  });
}
setPersistence(auth, browserLocalPersistence);

const $ = (id) => document.getElementById(id);
const els = { login: $("login"), app: $("app"), msg: $("login-msg"), grid: $("skills"), empty: $("skills-empty"), count: $("skill-count"), search: $("search"), dialog: $("skill-dialog"), form: $("skill-form") };
let skills = [], items = [], customTabs = [], unsubs = [], editingId = null, tab = localStorage.getItem("meapp-tab") || "digital", typeFilter = null;
const openIds = new Set();
const BASE_TABS = [["skills", "Claude Skills"], ["mm-clipping", "Clipping"], ["mm-settlements", "Settlements"], ["mm-build", "To Build"], ["work-from-home", "Work From Home"], ["marketing", "Marketing"], ["eco", "Eco"], ["wellness", "Wellness"], ["golf", "Golf"], ["tv-movies", "TV & Movies"], ["downloading", "Downloading"], ["osint", "OSINT"], ["ai-coding", "AI Coding"], ["web-design", "Web Design"], ["ai-video", "AI Video"], ["ai-video-editing", "Video Editing"], ["ai-money", "AI Money"], ["trends", "Trends"], ["digital", "Digital products"]];
const allTabs = () => [...BASE_TABS, ...customTabs.map((t) => [t.id, t.name])];
// The AI tabs sit together under one top-level "AI" link.
const AI_TABS = ["skills", "ai-coding", "web-design", "ai-video", "ai-video-editing", "ai-money"];
// The money ideas sit under "Money": the Cash Machines (each its own tab) plus Work From Home.
const CASH_TABS = ["digital", "mm-settlements", "mm-clipping", "mm-build"];
// Money ideas not built yet: one "To Build" tab lists them, each with its saved notes.
const BUILD = [
  ["mm-leads", "Contractor Leads", "Weekly lead lists for contractors, built from public building permits and sold by trade and city."],
  ["mm-etsy", "Etsy Products", "Products to make and sell on Etsy."],
  ["mm-hail", "Hail Roofs", "Roofs in areas hit by recent hail storms, as leads for roofers."],
  ["mm-opening", "Opening Soon", "Businesses about to open, to reach before they launch."],
  ["mm-truckers", "New Truckers", "Newly registered trucking companies, to reach while they are starting out."],
  ["mm-complaints", "Complaint Miner", "Complaints people keep making about a brand, to spot room for a better competitor."]
];
const BUILD_IDS = BUILD.map(([id]) => id);
if (BUILD_IDS.includes(tab)) tab = "mm-build";
const MONEY_TABS = [...CASH_TABS, "work-from-home"];
// Interest topics sit under "Topics".
const TOPIC_TABS = ["golf", "osint", "wellness", "eco", "tv-movies", "downloading"];
let lastAi = "skills", lastMoney = CASH_TABS[0], lastCash = CASH_TABS[0], lastTopic = TOPIC_TABS[0];
// Rebuilding the tab rows resets their sideways scroll on a phone, so remember it and put it back.
const scrollAt = { tabs: 0, subtabs: 0, subtabs2: 0 };
for (const id of ["tabs", "subtabs", "subtabs2"]) $(id).addEventListener("scroll", (e) => { scrollAt[id] = e.target.scrollLeft; }, { passive: true });
const keepScroll = () => { const put = () => { for (const id of ["tabs", "subtabs", "subtabs2"]) $(id).scrollLeft = scrollAt[id]; }; put(); requestAnimationFrame(put); };
const isSkills = () => tab === "skills";
const here = () => (isSkills() ? skills : tab === "mm-build" ? items.filter((i) => BUILD_IDS.includes(i.tab)) : items.filter((i) => i.tab === tab));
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
  if (stopClipping) { stopClipping(); stopClipping = null; }
  if (stopTrends) { stopTrends(); stopTrends = null; }
  if (stopMeta) { stopMeta(); stopMeta = null; }
  if (stopCa) { stopCa(); stopCa = null; }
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
  const all = allTabs(), inAi = AI_TABS.includes(tab), inMoney = MONEY_TABS.includes(tab), inCash = CASH_TABS.includes(tab), inTopic = TOPIC_TABS.includes(tab);
  if (inAi) lastAi = tab;
  if (inMoney) lastMoney = tab;
  if (inCash) lastCash = tab;
  if (inTopic) lastTopic = tab;
  const name = (id) => all.find((t) => t[0] === id)[1];
  const btn = (id, label, on, cls = "tab") => `<button class="${cls}${on ? " active" : ""}" role="tab" aria-selected="${on}" data-tab="${esc(id)}">${esc(label)}</button>`;
  const grouped = [...AI_TABS, ...MONEY_TABS, ...TOPIC_TABS, "trends"];
  const rest = all.filter(([id]) => !grouped.includes(id));
  $("tabs").innerHTML = btn(lastMoney, "Money", inMoney) + btn("trends", name("trends"), tab === "trends") + btn(lastAi, "AI", inAi) + btn(lastTopic, "Topics", inTopic) + rest.map(([id, n]) => btn(id, n, id === tab)).join("") + '<button class="tab tab-add" type="button" data-add>+ Tab</button>';
  let row = "";
  if (inAi) row = AI_TABS.map((id) => btn(id, name(id), id === tab, "tab sub")).join("");
  else if (inMoney) row = btn(lastCash, "Cash Machines", inCash, "tab sub") + btn("work-from-home", name("work-from-home"), tab === "work-from-home", "tab sub");
  else if (inTopic) row = TOPIC_TABS.map((id) => btn(id, name(id), id === tab, "tab sub")).join("");
  $("subnav").hidden = !row;
  $("subtabs").hidden = !row;
  $("subtabs").setAttribute("aria-label", inMoney ? "Money" : inTopic ? "Topics" : "AI");
  $("subtabs").innerHTML = row;
  $("subtabs2").hidden = !inCash;
  $("subtabs2").innerHTML = inCash ? CASH_TABS.map((id) => btn(id, name(id), id === tab, "tab sub")).join("") : "";
  keepScroll();
}

const typeOf = (s) => (s.type || "").trim() || "No type yet";
const byType = (a, b) => (a === "No type yet") - (b === "No type yet") || a.localeCompare(b);

// An example GIF per skill, fetched only when its card is opened.
const examples = new Map();
function example(id) {
  const x = examples.get(id);
  return x?.gif ? `<figure class="example"><img src="${esc(x.gif)}" alt="${esc(x.caption || "Example")}"><figcaption>${esc(x.caption || "")}</figcaption></figure>` : "";
}
async function loadExample(id) {
  if (!isSkills() || examples.has(id)) return;
  examples.set(id, null);
  try { const d = await getDoc(doc(db, "meapp", "main", "examples", id)); examples.set(id, d.exists() ? d.data() : null); render(); }
  catch { examples.delete(id); }
}

// Tapping a title copies a line Claude can act on when pasted.
const VAULT = { "ai-coding": "AI Coding", "ai-video": "AI Video", "ai-video-editing": "AI Video Editing", "ai-money": "AI Money Making", "web-design": "Web Design", marketing: "Marketing", "work-from-home": "Work From Home", eco: "Eco", wellness: "Wellness", golf: "Golf", "tv-movies": "TV & Movies", downloading: "Downloading", osint: "OSINT" };
function reference(s) {
  if (isSkills()) return `Claude skill "${s.name}"${s.location ? ` (${s.location})` : ""}`;
  if (/^\d{15,}$/.test(s.id) && VAULT[s.tab]) return `Obsidian note "${s.name}" (G:\\My Drive\\AI-Vault\\${VAULT[s.tab]}\\${s.id} *.md)`;
  return `From my Me app: "${s.name}"${s.location ? ` ${s.location}` : ""}`;
}
async function copyFrom(e) {
  const a = e.target.closest(".copy");
  if (!a) return;
  e.preventDefault(); // copy only; the rest of the row still opens the card
  const s = here().find((x) => x.id === a.closest(".skill").dataset.id);
  try { await navigator.clipboard.writeText(reference(s)); toast("Copied. Paste it into Claude."); }
  catch { toast("Couldn't copy."); }
}

// TikTok notes (2026-12-13): the real sources to build from, and what the top comments add.
function sourcesHtml(s) {
  const links = (s.links || []).filter((l) => /^https?:\/\//i.test(l.url || ""));
  let h = "";
  if (links.length) h += `<p class="notes"><b>Sources</b></p><ul class="sources">${links.map((l) => `<li><a href="${esc(l.url)}" target="_blank" rel="noopener noreferrer">${esc(l.title || l.url)}</a>${l.why ? ` – ${esc(l.why)}` : ""}</li>`).join("")}</ul>`;
  if ((s.comments || []).length) h += `<p class="notes"><b>From the comments</b></p><ul class="sources">${s.comments.map((c) => `<li>${esc(c)}</li>`).join("")}</ul>`;
  return h;
}

function card(s) {
  const link = /^https?:\/\//i.test(s.location || "");
  return `<details class="skill" data-id="${esc(s.id)}"${openIds.has(s.id) ? " open" : ""}>
      <summary><a href="#" class="copy" title="Copy for Claude">${esc(s.name)} <span aria-hidden="true">⧉</span></a></summary>
      <div class="body">
        ${isSkills() ? example(s.id) : ""}
        ${s.summary ? `<p>${esc(s.summary)}</p>` : ""}
        ${s.notes ? `<p class="notes">${esc(s.notes)}</p>` : ""}
        ${(s.tags || []).length ? `<div class="tags">${s.tags.map((t) => `<span>${esc(t)}</span>`).join("")}</div>` : ""}
        ${sourcesHtml(s)}
        ${!link && s.location ? `<code>${esc(s.location)}</code>` : ""}
        <div class="row">${link ? `<a class="open" href="${esc(s.location)}" target="_blank" rel="noopener noreferrer">Open link ↗</a>` : ""}<button type="button" class="edit">Edit</button></div>
      </div>
    </details>`;
}

// To Build: one collapsed card per idea, with its description and saved notes inside.
function renderBuild() {
  const all = here(), q = els.search.value.trim().toLowerCase();
  const notesOf = (id) => all.filter((s) => s.tab === id);
  const text = (s) => [s.name, s.summary, s.type, s.location, s.notes, (s.tags || []).join(" ")].join(" ");
  const ideas = BUILD.filter(([id, name, desc]) => !q || [name, desc, ...notesOf(id).map(text)].join(" ").toLowerCase().includes(q));
  $("panel-title").textContent = "To Build";
  els.count.textContent = `${BUILD.length} ideas${ideas.length < BUILD.length ? `, ${ideas.length} shown` : ""}`;
  els.empty.hidden = true;
  $("types").innerHTML = "";
  els.grid.innerHTML = ideas.map(([id, name, desc]) => {
    const notes = notesOf(id), key = "idea-" + id;
    return `<details class="skill idea" data-id="${esc(key)}"${openIds.has(key) ? " open" : ""}>
      <summary>${esc(name)} <span class="muted">${notes.length} note${notes.length === 1 ? "" : "s"}</span></summary>
      <div class="body"><p>${esc(desc)}</p>${notes.length ? `<div class="skill-grid">${notes.map(card).join("")}</div>` : ""}</div>
    </details>`;
  }).join("") || `<p class="muted">Nothing matches.</p>`;
}

// The Clipping tab has its own view in place of the list.
let stopClipping = null, stopTrends = null, stopMeta = null, stopCa = null;
function render() {
  // The settlement tracker is its own view too.
  const settlements = tab === "mm-settlements" && !els.app.hidden;
  $("settlements").hidden = !settlements;
  if (settlements) {
    $("settlements").prepend($("subnav")); keepScroll();
    for (const el of [document.querySelector(".panel"), $("digital"), $("trends"), $("clipping")]) el.hidden = true;
    stopCa ||= startSettlements(db, toast);
    return;
  }
  const digital = tab === "digital" && !els.app.hidden;
  $("digital").hidden = !digital;
  if (digital) { $("digital").prepend($("subnav")); keepScroll(); document.querySelector(".panel").hidden = true; $("clipping").hidden = true; $("trends").hidden = true; return; }
  const trends = tab === "trends" && !els.app.hidden;
  $("trends").hidden = !trends;
  if (trends) { $("trends").prepend($("subnav")); keepScroll(); document.querySelector(".panel").hidden = true; $("clipping").hidden = true; stopTrends ||= startTrends(db); return; }
  const clipping = tab === "mm-clipping" && !els.app.hidden;
  document.querySelector(".panel").hidden = clipping;
  $("clipping").hidden = !clipping;
  if (clipping) {
    $("clipping").prepend($("subnav")); keepScroll();
    stopClipping ||= startClipping(db, toast);
    return;
  }
  document.querySelector(".panel").prepend($("subnav")); keepScroll();
  // Marketing also shows the winning Meta ads finder above its notes.
  $("meta-ads").hidden = tab !== "marketing";
  if (tab === "marketing") stopMeta ||= startMetaAds(db, toast);
  $("add-skill").hidden = tab === "mm-build";
  if (tab === "mm-build") return renderBuild();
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
    const data = await askVault(question);
    const link = (s) => (/^https?:\/\//i.test(s.url) ? `<a href="${esc(s.url)}" target="_blank" rel="noopener noreferrer">${esc(s.name)}</a>` : esc(s.name));
    showAnswer(`<p>${esc(data.answer)}</p>${data.sources.length ? `<ul>${data.sources.map((s) => `<li>[${s.n}] ${link(s)}</li>`).join("")}</ul>` : ""}`);
  } catch (err) {
    showAnswer(`<p>${esc(err.message)}</p>`);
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
  localStorage.setItem("meapp-tab", tab);
  typeFilter = null; els.search.value = ""; renderTabs(); render();
}
$("tabs").addEventListener("click", pickTab);
$("subtabs").addEventListener("click", pickTab);
$("subtabs2").addEventListener("click", pickTab);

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
els.grid.addEventListener("click", copyFrom);
// Remember what is expanded, so a live update does not snap it shut.
els.grid.addEventListener("toggle", (e) => { const d = e.target; if (d.open) { openIds.add(d.dataset.id); loadExample(d.dataset.id); } else openIds.delete(d.dataset.id); }, true);
$("cancel-skill").addEventListener("click", () => els.dialog.close());

const pathFor = () => ["meapp", "main", isSkills() ? "skills" : "items"];
els.form.addEventListener("submit", async (e) => {
  e.preventDefault();
  const f = els.form.elements;
  const data = { name: f.name.value.trim(), type: f.type.value.trim(), summary: f.summary.value.trim(), location: f.location.value.trim(), notes: f.notes.value, tags: f.tags.value.split(",").map((t) => t.trim()).filter(Boolean), updatedAt: serverTimestamp() };
  if (!isSkills() && !editingId) data.tab = tab;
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
  const refresh = () => { if (stale && !document.querySelector("dialog[open]")) { stale = false; location.reload(); } };
  sw.addEventListener("controllerchange", () => { if (had) { stale = true; refresh(); } had = true; });
  document.querySelectorAll("dialog").forEach((d) => d.addEventListener("close", refresh));
  // Look for one at start and every time the app comes back to the front.
  sw.register("sw.js", { updateViaCache: "none" }).then((reg) => {
    const check = () => reg.update().catch(() => {});
    check();
    document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible") check(); });
  }).catch(() => {});
}
