// The Clipping tab: campaigns the owner adds, clips the PC cuts from their
// footage (ProfilePilot repo, scripts/meapp-clip-worker.cjs), and the approve,
// post and submit steps. "Post it" hands the finished video to the phone's
// share sheet in one tap; submitting the link is done by hand.
import { doc, collection, onSnapshot, addDoc, updateDoc, setDoc, deleteDoc, serverTimestamp, query, orderBy, limit } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const money = (n) => "$" + (Number(n) || 0).toLocaleString("en-US", { minimumFractionDigits: Number.isInteger(Number(n) || 0) ? 0 : 2, maximumFractionDigits: 2 });
const count = (n) => (Number(n) || 0).toLocaleString("en-US", { notation: "compact", maximumFractionDigits: 1 });
const safeUrl = (u) => (/^https:\/\//i.test(u || "") ? u : "");
const when = (t) => t?.toMillis?.() ?? Date.now(); // a write not yet confirmed is "now"
const DAY = 86400000;
// What each platform asks for once a clip is posted. "minutes" is a hard submit window.
const PLATFORMS = {
  contentrewards: { name: "Content Rewards", host: "contentrewards.com", home: "https://contentrewards.com/", minutes: 30 },
  ssemble: { name: "Ssemble", host: "ssemble.com", home: "https://www.ssemble.com/clip-rewards", tip: "It needs 1,000 views to earn." },
  vyro: { name: "Vyro", host: "vyro.com", home: "https://vyro.com/", tip: "Submit right away. Most campaigns need 5,000 views." },
  clipster: { name: "Clipster", host: "clipster.com", home: "https://www.clipster.com/", tip: "Keep the post up for 30 days." },
  clippingnet: { name: "CLIPPING.net", host: "clipping.net", home: "https://clipping.net/" }
};
const platformOf = (c) => {
  if (c?.platform) return PLATFORMS[c.platform];
  let h = "";
  try { h = new URL(c?.page).hostname; } catch { return undefined; }
  return Object.values(PLATFORMS).find((p) => h === p.host || h.endsWith("." + p.host));
};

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
    const facts = [platformOf(c)?.name, c.rate && `${money(c.rate)} per 1,000 views`, c.budgetLeft != null && `${money(c.budgetLeft)} budget left`, c.minPayout && `pays from ${money(c.minPayout)}`, (c.minSec || c.maxSec) && `${c.minSec || "?"}–${c.maxSec || "?"} s`, c.tags].filter(Boolean);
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
      <div class="row"><button type="button" class="btn btn-primary" data-act="post">Post it</button><button type="button" class="btn btn-ghost" data-act="skip">Skip</button></div></div></article>`;
    if (k.status === "approved") return `<article class="clip">${video}<div class="clip-body">${head}
      <div class="row">${safeUrl(k.url) && navigator.canShare ? `<button type="button" class="btn btn-primary" data-act="share">Share to an app</button>` : ""}${safeUrl(k.url) ? `<a class="btn btn-ghost" href="${esc(k.url)}">Download</a>` : ""}<button type="button" class="btn btn-ghost" data-act="caption">Copy caption</button></div>
      <p class="muted">Post it on your account, then paste the post's link here.</p>
      <div class="clip-form"><input type="url" name="postUrl" placeholder="https://…" aria-label="Link to your post"><button type="button" class="btn btn-primary" data-act="posted">I posted it</button></div>
      <button type="button" class="edit" data-act="skip">Skip it</button></div></article>`;
    const c = list.find((x) => x.id === k.campaignId), p = platformOf(c);
    const where = p?.name || "the campaign's platform", page = safeUrl(c?.page) || p?.home || "";
    const left = p?.minutes ? Math.ceil((when(k.postedAt) + p.minutes * 60000 - Date.now()) / 60000) : 0;
    const due = !p?.minutes ? `Submit on ${where}. ${p?.tip || ""}` : left > 0 ? `Submit on ${where} within ${left} min` : `The ${p.minutes}-minute submit window has passed`;
    return `<article class="clip">${video}<div class="clip-body">${head}
      <p class="clip-check">${esc(due)}</p>
      <div class="row">${page ? `<a class="btn btn-primary" href="${esc(page)}" target="_blank" rel="noopener noreferrer" data-act="link">Copy link and open ${esc(p?.name || "campaign")}</a>` : `<button type="button" class="btn btn-ghost" data-act="link">Copy post link</button>`}<button type="button" class="btn btn-ghost" data-act="submitted">I submitted it</button></div></div></article>`;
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
    waiting.filter((k) => k.status !== "posted").slice(0, 6).forEach(load);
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
    // Share first: the phone only allows it straight from the tap.
    if (act === "post") { if (navigator.canShare) await share(k); return save(ref, { status: "approved" }); }
    if (act === "skip") return save(ref, { status: "skipped" });
    if (act === "caption" || act === "link") { try { await navigator.clipboard.writeText(act === "caption" ? k.title : k.postUrl); toast("Copied"); } catch { toast("Couldn't copy."); } return; }
    if (act === "share") return share(k);
    if (act === "posted") {
      const url = e.target.closest(".clip-form").querySelector("input").value.trim();
      if (!safeUrl(url)) return toast("Paste the post's https link first.");
      document.activeElement.blur();
      return save(ref, { status: "posted", postUrl: url, postedAt: serverTimestamp() });
    }
    if (act === "submitted") return save(ref, { status: "submitted", submittedAt: serverTimestamp() });
  }
  // Hands the video straight to TikTok, Instagram or YouTube, caption on the clipboard.
  // Videos are fetched as their cards appear, so one tap can share them.
  const files = new Map(), loading = new Map();
  function load(k) {
    if (!navigator.canShare || !safeUrl(k.url) || files.has(k.id)) return Promise.resolve();
    if (!loading.has(k.id)) {
      loading.set(k.id, fetch(k.url)
        .then((r) => { if (!r.ok) throw new Error(r.status); return r.blob(); })
        .then((blob) => files.set(k.id, new File([blob], "clip.mp4", { type: "video/mp4" })))
        .finally(() => loading.delete(k.id)));
      loading.get(k.id).catch(() => {});
    }
    return loading.get(k.id);
  }
  async function share(k) {
    try {
      navigator.clipboard.writeText(k.title).catch(() => {});
      if (!files.has(k.id)) { toast("Getting the video"); await load(k); }
      const file = files.get(k.id);
      if (!file || !navigator.canShare({ files: [file] })) return toast("This device can't share files. Use Download.");
      await navigator.share({ files: [file], text: k.title });
    } catch (e) {
      if (e.name === "NotAllowedError") toast("Ready. Tap Share again.");
      else if (e.name !== "AbortError") toast("Couldn't share. Use Download.");
    }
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
    for (const k of ["name", "platform", "page", "footage", "rules", "tags", ...NUMBERS]) f[k].value = c?.[k] ?? "";
    f.framing.value = c?.framing && c.framing !== "center" ? c.framing : "auto"; f.clips.value = c?.clips || 3;
    dialog.showModal(); f.name.focus();
  }
  async function onSubmit(e) {
    e.preventDefault();
    const f = form.elements;
    const data = { framing: f.framing.value, clips: Number(f.clips.value) || 3 };
    for (const k of ["name", "platform", "page", "footage", "rules", "tags"]) data[k] = f[k].value.trim();
    for (const k of NUMBERS) data[k] = f[k].value === "" ? null : Number(f[k].value);
    if (!data.name || !data.footage) return;
    // A pasted page and no numbers yet: the PC reads them off the page.
    if (data.rules && data.rate == null) data.status = "read";
    try {
      if (editing) await updateDoc(doc(campaigns, editing), data);
      // A new campaign is cut without another press: now, or once the page is read.
      else await addDoc(campaigns, { status: "queued", autoMake: !!data.status, note: "", ...data, createdAt: serverTimestamp() });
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
