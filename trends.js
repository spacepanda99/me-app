// The Trends tab: today's brief written by Claude (ProfilePilot repo,
// scripts/meapp-trends-worker.cjs). Two charts, three ways to make money from
// today's trends, and trending physical products. Nothing here changes data.
import { collection, onSnapshot, query, orderBy, limit } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const KINDS = { digital: "Digital product", apparel: "Shirts and sweatshirts", physical: "Physical product", mixed: "Mixed" };
const COLORS = { digital: "var(--brand)", apparel: "#c9822b", physical: "#4a78b5" };

const WHERE = { tiktok: "TikTok", etsy: "Etsy", both: "TikTok + Etsy" };
const ST = { rising: ["Rising", "#2e9d5b"], sustaining: ["Sustaining", "var(--brand)"], building: ["Building", "#4a78b5"], new: ["New today", "#c9822b"], cooling: ["Cooling", "#8a8a8a"], fading: ["Fading", "#b5524a"] };
function spark(line) {
  const max = Math.max(...line, 1);
  return '<span class="spark">' + line.map((v) => '<i style="height:' + Math.max(v ? 12 : 4, Math.round((v / max) * 100)) + '%"></i>').join("") + "</span>";
}
function trackSection(b) {
  const tr = b.tracked || [];
  if (!tr.length) return "";
  const young = Math.max(...tr.map((x) => x.daysSeen)) < 3;
  return `<h3>Which memes are lasting?</h3>
    ${young ? '<p class="muted">Tracking started recently. Labels get sharper after a few days of history.</p>' : ""}
    <div class="tracked">${tr.map((x) => { const [label, color] = ST[x.status] || ["", "#888"]; return `<div class="trk"><span class="trk-name">${esc(x.name)}</span><span class="trk-tag" style="background:${color}">${label}</span>${spark(x.line)}<span class="muted">${x.daysSeen} day${x.daysSeen === 1 ? "" : "s"}${x.ups ? " · " + Number(x.ups).toLocaleString("en-US") + " ups today" : ""}</span></div>`; }).join("")}</div>`;
}
function memeSection(b) {
  const feed = b.memeFeed || [], takes = b.memes || [], kym = b.kym || [];
  if (!feed.length && !takes.length) return "";
  return `<h3>Trending memes: jump on these</h3>
    ${takes.length ? `<div class="picks">${takes.map((m) => `<article class="pick"><div class="pick-top"><span class="pick-kind">${esc(WHERE[m.where] || "")}</span></div><h4>${esc(m.format)}</h4><p>${esc(m.angle)}</p></article>`).join("")}</div>` : ""}
    ${feed.length ? `<div class="memes">${feed.map((m) => `<a class="meme" href="${esc(m.link)}" target="_blank" rel="noopener"><img src="${esc(m.img)}" alt="${esc(m.title)}" loading="lazy" referrerpolicy="no-referrer"><span>${esc(m.title)}</span><b>${Number(m.ups).toLocaleString("en-US")} ups · r/${esc(m.sub)}</b></a>`).join("")}</div>` : ""}
    ${kym.length ? `<p class="muted kym">New on Know Your Meme: ${kym.map((k) => `<a href="${esc(k.link)}" target="_blank" rel="noopener">${esc(k.title)}</a>`).join(" · ")}</p>` : ""}`;
}

export function startTrends(db) {
  return onSnapshot(query(collection(db, "meapp", "main", "briefs"), orderBy("day", "desc"), limit(1)), (qs) => {
    const b = qs.docs[0]?.data();
    if (!b) { $("trends-body").innerHTML = '<p class="muted">No brief yet. The first one is written at 7 each morning.</p>'; return; }
    const topics = b.topics || [];
    const mix = Object.keys(COLORS).map((k) => [k, topics.filter((t) => t.format === k).reduce((n, t) => n + t.score, 0)]).filter(([, n]) => n > 0);
    const total = mix.reduce((n, [, v]) => n + v, 0) || 1;
    $("trends-day").textContent = new Date(b.day + "T12:00:00").toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric" }) + ` · from ${b.sources || 0} topics`;
    $("trends-body").innerHTML = `
      <p class="trend-headline">${esc(b.headline)}</p>
      ${memeSection(b)}
      ${trackSection(b)}
      <h3>Top 3 ways to make money today</h3>
      <div class="picks">${(b.picks || []).map((p, i) => `<article class="pick">
        <div class="pick-top"><span class="pick-n">${i + 1}</span><span class="pick-kind">${esc(KINDS[p.kind] || p.kind)}${p.effort ? ` · ${esc(p.effort)} effort` : ""}</span></div>
        <h4>${esc(p.title)}</h4><p>${esc(p.idea)}</p>
        <p class="muted"><b>Start:</b> ${esc(p.how)}</p><p class="muted"><b>Stay safe:</b> ${esc(p.safe)}</p></article>`).join("")}</div>
      <div class="charts">
        <section class="chart"><h3>Sales potential by theme</h3>${topics.map((t) => `<div class="bar" title="${esc(t.why)}"><span class="bar-name">${esc(t.name)}</span><span class="bar-track"><span class="bar-fill" style="width:${t.score}%;background:${COLORS[t.format] || COLORS.digital}"></span></span><b>${t.score}</b></div>`).join("")}
          <div class="legend">${Object.entries(COLORS).map(([k, c]) => `<span><i style="background:${c}"></i>${esc(KINDS[k])}</span>`).join("")}</div></section>
        <section class="chart"><h3>Where today's opportunity is</h3>
          <div class="split">${mix.map(([k, v]) => `<span style="flex:${v};background:${COLORS[k]}" title="${esc(KINDS[k])}"></span>`).join("")}</div>
          ${mix.map(([k, v]) => `<div class="bar-row"><i style="background:${COLORS[k]}"></i>${esc(KINDS[k])}<b>${Math.round((v / total) * 100)}%</b></div>`).join("")}</section>
      </div>
      ${(b.physical || []).length ? `<h3>Physical products to watch</h3><ul class="phys">${b.physical.map((p) => `<li><b>${esc(p.name)}</b> <span class="muted">${esc(p.why)} · ${esc(p.source)}</span></li>`).join("")}</ul>` : ""}`;
  }, () => { $("trends-body").innerHTML = '<p class="muted">Couldn\'t load. Check your connection.</p>'; });
}
