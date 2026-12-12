// Marketing tab: find winning Meta ads. The search opens the free Meta Ad
// Library already filtered to active ads that started months ago (long-running
// ads are the ones making money). Winners you save live in meapp/main/metaAds,
// longest running first. Free: no API key, nothing runs on the PC.
import { collection, onSnapshot, addDoc, updateDoc, deleteDoc, doc, serverTimestamp } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const day = (d) => d.toISOString().slice(0, 10);
const RECENT = "meapp-meta-recent";

export function libraryUrl({ q, country, months, media }) {
  const before = new Date(); before.setMonth(before.getMonth() - Number(months || 3));
  const from = new Date(before); from.setFullYear(from.getFullYear() - 5);
  const p = new URLSearchParams({ active_status: "active", ad_type: "all", country: country || "US", is_targeted_country: "false", media_type: media || "all", q, search_type: "keyword_unordered" });
  p.set("start_date[min]", day(from));
  p.set("start_date[max]", day(before));
  p.set("sort_data[mode]", "total_impressions");
  p.set("sort_data[direction]", "desc");
  return "https://www.facebook.com/ads/library/?" + p.toString();
}

const daysRunning = (a) => (a.started ? Math.max(0, Math.round((Date.now() - new Date(a.started + "T12:00:00")) / 864e5)) : 0);

export function startMetaAds(db, toast) {
  let ads = [], editing = null;
  const openIds = new Set();
  const form = $("meta-form"), dialog = $("meta-dialog"), f = $("meta-ad-form").elements;
  const col = collection(db, "meapp", "main", "metaAds");

  const recent = () => { try { return JSON.parse(localStorage.getItem(RECENT)) || []; } catch { return []; } };
  function showRecent() {
    $("meta-recent").innerHTML = recent().map((r, i) => `<button type="button" class="chip" data-i="${i}">${esc(r.q)} <b>${esc(r.country)} · ${esc(r.months)}mo+</b></button>`).join("");
  }
  function search(r) {
    window.open(libraryUrl(r), "_blank", "noopener");
    localStorage.setItem(RECENT, JSON.stringify([r, ...recent().filter((x) => x.q.toLowerCase() !== r.q.toLowerCase())].slice(0, 8)));
    showRecent();
  }
  const onSubmit = (e) => {
    e.preventDefault();
    const x = form.elements, q = x.q.value.trim();
    if (q) search({ q, country: x.country.value, months: x.months.value, media: x.media.value });
  };
  const onRecent = (e) => {
    const c = e.target.closest(".chip"); if (!c) return;
    const r = recent()[c.dataset.i]; if (!r) return;
    Object.entries(r).forEach(([k, v]) => { if (form.elements[k]) form.elements[k].value = v; });
    search(r);
  };

  function render() {
    const list = [...ads].sort((a, b) => !!a.stopped - !!b.stopped || daysRunning(b) - daysRunning(a));
    $("meta-list").innerHTML = list.map((a) => {
      const d = daysRunning(a), link = /^https?:\/\//i.test(a.link || "");
      return `<details class="skill" data-id="${esc(a.id)}"${openIds.has(a.id) ? " open" : ""}>
        <summary><span>${esc(a.brand)}</span><span class="meta-days${a.stopped ? " off" : d >= 90 ? " hot" : ""}">${a.stopped ? "Stopped" : `${d} day${d === 1 ? "" : "s"}`}</span></summary>
        <div class="body">
          ${a.hook ? `<p><b>Hook:</b> ${esc(a.hook)}</p>` : ""}
          ${a.notes ? `<p class="notes">${esc(a.notes)}</p>` : ""}
          <p class="muted">Started ${esc(a.started || "?")}${a.keyword ? ` · found with "${esc(a.keyword)}"` : ""}</p>
          <div class="row">${link ? `<a class="open" href="${esc(a.link)}" target="_blank" rel="noopener noreferrer">Open ad ↗</a>` : ""}<button type="button" class="edit">Edit</button></div>
        </div></details>`;
    }).join("") || '<p class="muted">None yet. When an ad has been running for months, tap "+ Save a winner".</p>';
  }

  function openDialog(a) {
    editing = a?.id || null;
    $("meta-title").textContent = a ? "Edit winner" : "Save a winner";
    $("meta-delete").hidden = !a;
    f.brand.value = a?.brand || ""; f.link.value = a?.link || ""; f.started.value = a?.started || "";
    f.stopped.value = a?.stopped ? "yes" : ""; f.hook.value = a?.hook || ""; f.notes.value = a?.notes || "";
    f.keyword.value = a ? a.keyword || "" : recent()[0]?.q || "";
    dialog.showModal(); f.brand.focus();
  }
  const onAdd = () => openDialog(null);
  const onList = (e) => { const c = e.target.closest(".edit")?.closest(".skill"); if (c) openDialog(ads.find((a) => a.id === c.dataset.id)); };
  const onToggle = (e) => { const d = e.target; if (d.open) openIds.add(d.dataset.id); else openIds.delete(d.dataset.id); };
  const onSave = async (e) => {
    e.preventDefault();
    const data = { brand: f.brand.value.trim(), link: f.link.value.trim(), started: f.started.value, stopped: f.stopped.value === "yes", hook: f.hook.value.trim(), notes: f.notes.value.trim(), keyword: f.keyword.value.trim(), updatedAt: serverTimestamp() };
    if (!data.brand || !data.started) return;
    try {
      if (editing) await updateDoc(doc(col, editing), data);
      else await addDoc(col, { ...data, createdAt: serverTimestamp() });
      dialog.close(); toast("Saved");
    } catch { toast("Couldn't save. Try again."); }
  };
  const onDelete = async () => {
    if (!editing || !confirm("Delete this winner? This can't be undone.")) return;
    try { await deleteDoc(doc(col, editing)); dialog.close(); toast("Deleted"); } catch { toast("Couldn't delete."); }
  };
  const onCancel = () => dialog.close();

  const on = [[form, "submit", onSubmit], [$("meta-recent"), "click", onRecent], [$("meta-add"), "click", onAdd], [$("meta-list"), "click", onList], [$("meta-ad-form"), "submit", onSave], [$("meta-delete"), "click", onDelete], [$("meta-cancel"), "click", onCancel]];
  on.forEach(([el, ev, fn]) => el.addEventListener(ev, fn));
  $("meta-list").addEventListener("toggle", onToggle, true);
  showRecent();
  const unsub = onSnapshot(col, (qs) => { ads = qs.docs.map((d) => ({ id: d.id, ...d.data() })); render(); }, () => { $("meta-list").innerHTML = '<p class="muted">Couldn\'t load. Check your connection.</p>'; });

  return () => {
    unsub();
    on.forEach(([el, ev, fn]) => el.removeEventListener(ev, fn));
    $("meta-list").removeEventListener("toggle", onToggle, true);
    $("meta-list").innerHTML = "";
  };
}
