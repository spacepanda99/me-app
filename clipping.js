// The Clipping tab: campaigns the owner adds, clips the PC cuts from their
// footage (ProfilePilot repo, scripts/meapp-clip-worker.cjs), and the approve,
// post and submit steps. Posting and submitting are done by hand.
import { doc, collection, onSnapshot, addDoc, updateDoc, setDoc, deleteDoc, serverTimestamp, query, orderBy, limit } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const money = (n) => "$" + (Number(n) || 0).toLocaleString("en-US", { minimumFractionDigits: Number.isInteger(Number(n) || 0) ? 0 : 2, maximumFractionDigits: 2 });
const count = (n) => (Number(n) || 0).toLocaleString("en-US", { notation: "compact", maximumFractionDigits: 1 });
const safeUrl = (u) => (/^https:\/\//i.test(u || "") ? u : "");
const when = (t) => t?.toMillis?.() ?? Date.now(); // a write not yet confirmed is "now"
const DAY = 86400000, SUBMIT_MS = 30 * 60000;

export function startClipping(db, toast) {
  const campaigns = collection(db, "meapp", "main", "clipCampaigns"), clips = collection(db, "meapp", "main", "clips");
  const home = doc(db, "meapp", "main");
  let list = [], cuts = [], paused = false, seen = 0, editing = null, loaded = false;
  const dialog = $("campaign-dialog"), form = $("campaign-form");
  const save = async (ref, data, ok) => { try { await updateDoc(ref, data); if (ok) toast(ok); } catch { toast("Couldn't save. Try again."); } };

  // Only a card whose content changed is rebuilt, so a playing video or a
  // half-typed number survives live updates.
  function fill(box, entries, empty) {
    const old = new Map([...box.children].map((el) => [el.dataset.id, el]));
    const nodes = entries.map(([id, html]) => {
      const el = old.get(id);
      if (el && el.html === html) return el;
      const t = document.createElement("template");
      t.innerHTML = html.trim();
      const next = t.content.firstElementChild;
      next.dataset.id = id; next.html = html;
      return next;
    });
    if (!nodes.length) { box.innerHTML = `<p class="muted">${empty}</p>`; return; }
    [...box.children].forEach((el) => { if (!nodes.includes(el)) el.remove(); });
    nodes.forEach((n, i) => { if (box.children[i] !== n) box.insertBefore(n, box.children[i] || null); });
  }

  function campaignCard(c) {
    const busy = c.status === "queued" || c.status === "working";
    const facts = [c.rate && `${money(c.rate)} per 1,000 views`, c.budgetLeft != null && `${money(c.budgetLeft)} budget left`, c.minPayout && `pays from ${money(c.minPayout)}`, (c.minSec || c.maxSec) && `${c.minSec || "?"}–${c.maxSec || "?"} s`, c.tags].filter(Boolean);
    const state = { queued: "Waiting for the PC", working: c.note || "Working", done: c.note, error: c.note, stopped: c.note, read: "Reading the campaign page" }[c.status] || "";
    return `<article class="clip-campaign">
      <div class="clip-line"><h4>${esc(c.name)}</h4>${safeUrl(c.page) ? `<a class="open" href="${esc(c.page)}" target="_blank" rel="noopener noreferrer">Campaign page</a>` : ""}</div>
      <div class="tags">${facts.map((f) => `<span>${esc(f)}</span>`).join("")}</div>
      ${state ? `<p class="${c.status === "error" ? "clip-bad" : "muted"}">${esc(state)}</p>` : ""}
      <div class="row">
        <button type="button" class="btn btn-primary" data-act="make"${busy ? " disabled" : ""}>Make clips</button>
        <button type="button" class="edit" data-act="edit">Edit</button>
      </div>
    </article>`;
  }

  function clipCard(k) {
    const video = safeUrl(k.url) ? `<video src="${esc(k.url)}" controls playsinline preload="metadata"></video>` : "";
    const head = `<div class="clip-line"><h4>${esc(k.hook || "Clip")}</h4><span class="muted">${esc(k.campaign)} · ${esc(k.seconds)} s</span></div><p>${esc(k.title)}</p>`;
    if (k.status === "ready") return `<article class="clip">${video}<div class="clip-body">${head}
      ${k.why ? `<p class="muted">${esc(k.why)}</p>` : ""}${k.check ? `<p class="clip-check">Check: ${esc(k.check)}</p>` : ""}
      <div class="row"><button type="button" class="btn btn-primary" data-act="approve">Post it</button><button type="button" class="btn btn-ghost" data-act="skip">Skip</button></div></div></article>`;
    if (k.status === "approved") return `<article class="clip">${video}<div class="clip-body">${head}
      <div class="row">${safeUrl(k.url) ? `<a class="btn btn-ghost" href="${esc(k.url)}">Download</a>` : ""}<button type="button" class="btn btn-ghost" data-act="caption">Copy caption</button></div>
      <p class="muted">Post it on your account, then paste the post's link here.</p>
      <div class="clip-form"><input type="url" name="postUrl" placeholder="https://…" aria-label="Link to your post"><button type="button" class="btn btn-primary" data-act="posted">I posted it</button></div>
      <button type="button" class="edit" data-act="skip">Skip it</button></div></article>`;
    const left = Math.ceil((when(k.postedAt) + SUBMIT_MS - Date.now()) / 60000);
    return `<article class="clip">${video}<div class="clip-body">${head}
      <p class="clip-check">${left > 0 ? `Submit on Content Rewards within ${left} min` : "The 30-minute submit window has passed"}</p>
      <div class="row"><button type="button" class="btn btn-ghost" data-act="link">Copy post link</button><button type="button" class="btn btn-primary" data-act="submitted">I submitted it</button></div></div></article>`;
  }

  function postedRow(k) {
    return `<article class="clip-posted">
      <div class="clip-line"><h4>${esc(k.hook || "Clip")}</h4><span class="muted">${esc(k.campaign)} · ${new Date(when(k.postedAt)).toLocaleDateString()}</span></div>
      ${safeUrl(k.postUrl) ? `<a class="open" href="${esc(k.postUrl)}" target="_blank" rel="noopener noreferrer">Open post</a>` : ""}
      <label>Views<input type="number" min="0" name="views" value="${esc(k.views ?? "")}"></label>
      <label>Earned $<input type="number" min="0" step="0.01" name="earned" value="${esc(k.earned ?? "")}"></label>
    </article>`;
  }

  function render() {
    if (!loaded) return;
    const waiting = cuts.filter((k) => ["ready", "approved", "posted"].includes(k.status));
    const posted = cuts.filter((k) => k.status === "submitted").sort((a, b) => when(b.postedAt) - when(a.postedAt));
    const live = Date.now() - seen < 11 * 60000;
    $("clip-state").textContent = paused ? "Paused" : live ? "Running on your PC" : "Your PC's clip worker isn't running";
    $("clip-state").className = paused || !live ? "clip-state off" : "clip-state";
    $("clip-pause").textContent = paused ? "Resume" : "Pause all";
    $("stat-views").textContent = count(posted.filter((k) => Date.now() - when(k.postedAt) < 7 * DAY).reduce((n, k) => n + (k.views || 0), 0));
    $("stat-earned").textContent = money(posted.reduce((n, k) => n + (k.earned || 0), 0));
    $("stat-hold").textContent = posted.filter((k) => !k.earned).length;
    // Keep what's being typed: leave a list alone while one of its boxes has focus.
    const typing = (id) => $(id).contains(document.activeElement) && document.activeElement.tagName === "INPUT";
    if (!typing("clip-waiting")) fill($("clip-waiting"), waiting.map((k) => [k.id, clipCard(k)]), "Nothing waiting. Press Make clips on a campaign.");
    fill($("clip-campaigns"), [...list].sort((a, b) => (b.rate || 0) - (a.rate || 0)).map((c) => [c.id, campaignCard(c)]), "No campaigns yet. Add one with its footage.");
    if (!typing("clip-posted")) fill($("clip-posted"), posted.map((k) => [k.id, postedRow(k)]), "Nothing posted yet.");
  }

  const fail = () => toast("Couldn't load. Check your connection.");
  const stops = [
    onSnapshot(query(campaigns, orderBy("createdAt", "desc"), limit(30)), (s) => { list = s.docs.map((d) => ({ id: d.id, ...d.data() })); loaded = true; render(); }, fail),
    onSnapshot(query(clips, orderBy("createdAt", "desc"), limit(60)), (s) => { cuts = s.docs.map((d) => ({ id: d.id, ...d.data() })); render(); }, fail),
    onSnapshot(home, (d) => { paused = d.data()?.clipPaused === true; seen = d.data()?.clipSeen?.toMillis?.() || 0; render(); }, fail)
  ];
  const timer = setInterval(render, 60000); // the submit countdown

  const view = $("clipping");
  async function onClick(e) {
    const act = e.target.closest("[data-act]")?.dataset.act;
    if (!act) return;
    if (act === "pause") { try { await setDoc(home, { clipPaused: !paused }, { merge: true }); } catch { toast("Couldn't save."); } return; }
    if (act === "add") return open(null);
    const id = e.target.closest("[data-id]")?.dataset.id;
    const c = list.find((x) => x.id === id), k = cuts.find((x) => x.id === id);
    if (c && act === "edit") return open(c);
    if (c && act === "make") return save(doc(campaigns, id), { status: "queued", note: "" });
    if (!k) return;
    const ref = doc(clips, id);
    if (act === "approve") return save(ref, { status: "approved" });
    if (act === "skip") return save(ref, { status: "skipped" });
    if (act === "caption" || act === "link") { try { await navigator.clipboard.writeText(act === "caption" ? k.title : k.postUrl); toast("Copied"); } catch { toast("Couldn't copy."); } return; }
    if (act === "posted") {
      const url = e.target.closest(".clip-form").querySelector("input").value.trim();
      if (!safeUrl(url)) return toast("Paste the post's https link first.");
      document.activeElement.blur();
      return save(ref, { status: "posted", postUrl: url, postedAt: serverTimestamp() });
    }
    if (act === "submitted") return save(ref, { status: "submitted", submittedAt: serverTimestamp() });
  }
  function onChange(e) {
    const el = e.target;
    if (el.name !== "views" && el.name !== "earned") return;
    const id = el.closest("[data-id]").dataset.id;
    save(doc(clips, id), { [el.name]: el.value === "" ? null : Math.max(0, Number(el.value)) }, "Saved");
  }

  const NUMBERS = ["rate", "budgetLeft", "minPayout", "minSec", "maxSec"];
  function open(c) {
    editing = c?.id || null;
    form.reset();
    $("campaign-title").textContent = c ? "Edit campaign" : "Add campaign";
    $("delete-campaign").hidden = !c;
    const f = form.elements;
    for (const k of ["name", "page", "footage", "rules", "tags", ...NUMBERS]) f[k].value = c?.[k] ?? "";
    f.framing.value = c?.framing || "center"; f.clips.value = c?.clips || 3;
    dialog.showModal(); f.name.focus();
  }
  async function onSubmit(e) {
    e.preventDefault();
    const f = form.elements;
    const data = { framing: f.framing.value, clips: Number(f.clips.value) || 3 };
    for (const k of ["name", "page", "footage", "rules", "tags"]) data[k] = f[k].value.trim();
    for (const k of NUMBERS) data[k] = f[k].value === "" ? null : Number(f[k].value);
    if (!data.name || !data.footage) return;
    // A pasted page and no numbers yet: the PC reads them off the page.
    if (data.rules && data.rate == null) data.status = "read";
    try {
      if (editing) await updateDoc(doc(campaigns, editing), data);
      else await addDoc(campaigns, { status: "", note: "", ...data, createdAt: serverTimestamp() });
      dialog.close(); toast("Saved");
    } catch { toast("Couldn't save. Try again."); }
  }
  async function onDelete() {
    if (!editing || !confirm("Delete this campaign? Its clips stay.")) return;
    try { await deleteDoc(doc(campaigns, editing)); dialog.close(); toast("Deleted"); } catch { toast("Couldn't delete."); }
  }
  const cancel = () => dialog.close();

  view.addEventListener("click", onClick);
  view.addEventListener("change", onChange);
  form.addEventListener("submit", onSubmit);
  $("delete-campaign").addEventListener("click", onDelete);
  $("cancel-campaign").addEventListener("click", cancel);

  return () => {
    stops.forEach((s) => s()); clearInterval(timer);
    view.removeEventListener("click", onClick); view.removeEventListener("change", onChange);
    form.removeEventListener("submit", onSubmit);
    $("delete-campaign").removeEventListener("click", onDelete); $("cancel-campaign").removeEventListener("click", cancel);
    ["clip-waiting", "clip-campaigns", "clip-posted"].forEach((id) => ($(id).innerHTML = ""));
  };
}
