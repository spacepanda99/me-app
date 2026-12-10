// Me App: a private personal app. The page itself is public (GitHub Pages);
// the data is not. Firestore rules (meapp/**, in the ProfilePilot repo) only
// let the owner's verified Google account read or write, so anyone else who
// signs in sees nothing and is signed straight back out.
import { initializeApp } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-app.js";
import { getAuth, onAuthStateChanged, signInWithPopup, GoogleAuthProvider, signOut, setPersistence, browserLocalPersistence } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js";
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
setPersistence(auth, browserLocalPersistence);

const $ = (id) => document.getElementById(id);
const els = { login: $("login"), app: $("app"), msg: $("login-msg"), grid: $("skills"), empty: $("skills-empty"), count: $("skill-count"), search: $("search"), dialog: $("skill-dialog"), form: $("skill-form") };
let skills = [], unsub = null, editingId = null;

function toast(text) { const t = $("toast"); t.textContent = text; t.hidden = false; clearTimeout(toast.t); toast.t = setTimeout(() => (t.hidden = true), 2600); }
function show(which) { els.login.hidden = which !== "login"; els.app.hidden = which !== "app"; }

$("signin").addEventListener("click", async () => {
  els.msg.textContent = "";
  try { await signInWithPopup(auth, new GoogleAuthProvider()); }
  catch (e) { if (e.code !== "auth/popup-closed-by-user" && e.code !== "auth/cancelled-popup-request") els.msg.textContent = "Sign-in failed. Try again."; }
});
$("signout").addEventListener("click", () => signOut(auth));

onAuthStateChanged(auth, async (user) => {
  if (unsub) { unsub(); unsub = null; }
  if (!user) { skills = []; show("login"); return; }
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
  unsub = onSnapshot(query(collection(db, "meapp", "main", "skills"), orderBy("name")), (qs) => {
    skills = qs.docs.map((d) => ({ id: d.id, ...d.data() }));
    render();
  }, () => toast("Couldn't load skills."));
});

// ---- Claude Skills tab ----
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

function render() {
  const q = els.search.value.trim().toLowerCase();
  const list = q ? skills.filter((s) => [s.name, s.summary, s.location, s.notes, (s.tags || []).join(" ")].join(" ").toLowerCase().includes(q)) : skills;
  els.count.textContent = skills.length ? `${skills.length} skill${skills.length === 1 ? "" : "s"}${q ? `, ${list.length} shown` : ""}` : "";
  els.empty.hidden = skills.length > 0;
  els.grid.innerHTML = list.map((s) => `
    <article class="skill" data-id="${esc(s.id)}" tabindex="0">
      <h4>${esc(s.name)}</h4>
      ${s.summary ? `<p>${esc(s.summary)}</p>` : ""}
      ${s.location ? `<code>${esc(s.location)}</code>` : ""}
      ${(s.tags || []).length ? `<div class="tags">${s.tags.map((t) => `<span>${esc(t)}</span>`).join("")}</div>` : ""}
    </article>`).join("") || (skills.length ? `<p class="muted">No skills match "${esc(q)}".</p>` : "");
}
els.search.addEventListener("input", render);

function openDialog(skill) {
  editingId = skill ? skill.id : null;
  $("dialog-title").textContent = skill ? "Edit skill" : "Add skill";
  $("delete-skill").hidden = !skill;
  const f = els.form.elements;
  f.name.value = skill?.name || ""; f.summary.value = skill?.summary || ""; f.location.value = skill?.location || "";
  f.tags.value = (skill?.tags || []).join(", "); f.notes.value = skill?.notes || "";
  els.dialog.showModal(); f.name.focus();
}
$("add-skill").addEventListener("click", () => openDialog(null));
els.grid.addEventListener("click", (e) => { const c = e.target.closest(".skill"); if (c) openDialog(skills.find((s) => s.id === c.dataset.id)); });
els.grid.addEventListener("keydown", (e) => { if (e.key === "Enter") { const c = e.target.closest(".skill"); if (c) openDialog(skills.find((s) => s.id === c.dataset.id)); } });
$("cancel-skill").addEventListener("click", () => els.dialog.close());

els.form.addEventListener("submit", async (e) => {
  e.preventDefault();
  const f = els.form.elements;
  const data = { name: f.name.value.trim(), summary: f.summary.value.trim(), location: f.location.value.trim(), notes: f.notes.value, tags: f.tags.value.split(",").map((t) => t.trim()).filter(Boolean), updatedAt: serverTimestamp() };
  if (!data.name) return;
  try {
    if (editingId) await updateDoc(doc(db, "meapp", "main", "skills", editingId), data);
    else await addDoc(collection(db, "meapp", "main", "skills"), { ...data, createdAt: serverTimestamp() });
    els.dialog.close(); toast("Saved");
  } catch { toast("Couldn't save. Try again."); }
});

$("delete-skill").addEventListener("click", async () => {
  if (!editingId || !confirm("Delete this skill? This can't be undone.")) return;
  try { await deleteDoc(doc(db, "meapp", "main", "skills", editingId)); els.dialog.close(); toast("Deleted"); }
  catch { toast("Couldn't delete."); }
});

// Installable app: register the service worker.
if ("serviceWorker" in navigator) navigator.serviceWorker.register("sw.js").catch(() => {});
