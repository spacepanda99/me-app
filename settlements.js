// Class action settlement tracker (Cash Machines > Settlements). The list and
// the owner's answers live in Firestore (meapp/main/classactions), never in
// this public code.
import { doc, onSnapshot, setDoc } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";

const ST={AL:'Alabama',AK:'Alaska',AZ:'Arizona',AR:'Arkansas',CA:'California',CO:'Colorado',CT:'Connecticut',DE:'Delaware',DC:'District of Columbia',FL:'Florida',GA:'Georgia',HI:'Hawaii',ID:'Idaho',IL:'Illinois',IN:'Indiana',IA:'Iowa',KS:'Kansas',KY:'Kentucky',LA:'Louisiana',ME:'Maine',MD:'Maryland',MA:'Massachusetts',MI:'Michigan',MN:'Minnesota',MS:'Mississippi',MO:'Missouri',MT:'Montana',NE:'Nebraska',NV:'Nevada',NH:'New Hampshire',NJ:'New Jersey',NM:'New Mexico',NY:'New York',NC:'North Carolina',ND:'North Dakota',OH:'Ohio',OK:'Oklahoma',OR:'Oregon',PA:'Pennsylvania',RI:'Rhode Island',SC:'South Carolina',SD:'South Dakota',TN:'Tennessee',TX:'Texas',UT:'Utah',VT:'Vermont',VA:'Virginia',WA:'Washington',WV:'West Virginia',WI:'Wisconsin',WY:'Wyoming'};
const FIELDS = [["first", "First name", "given-name"], ["last", "Last name", "family-name"], ["email", "Email", "email"], ["phone", "Phone", "tel"], ["pay", "PayPal / Venmo email", "off"], ["addr1", "Street address", "address-line1"], ["addr2", "Apt / unit", "address-line2"], ["city", "City", "address-level2"], ["state", "State", ""], ["zip", "ZIP", "postal-code"], ["past", "Other states lived in since 2016", "off"]];
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const today = () => { const d = new Date(); return new Date(d.getFullYear(), d.getMonth(), d.getDate()); };
const date = (iso) => { const [y, m, d] = iso.split("-").map(Number); return new Date(y, m - 1, d); };
const days = (iso) => Math.round((date(iso) - today()) / 864e5);
const fmt = (iso) => date(iso).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });

function bmCode(p){
  const P={...p,full:`${p.first||''} ${p.last||''}`.trim(),stateName:ST[p.state]||''};
  const f=function(P){
    const R=[[/signature|initials|captcha|notice.?id|claim.?id|\bpin\b|confirmation|passcode|unique.?id|serial|card.?number|account.?number|routing|ssn|social/i,null],[/paypal|venmo|payment.?e-?mail/i,'pay'],[/e-?mail/i,'email'],[/first.?name|fname|given/i,'first'],[/last.?name|lname|surname|family.?name/i,'last'],[/full.?name|^\s*name\s*$|your.?name|claimant.?name/i,'full'],[/phone|mobile|\btel/i,'phone'],[/address.?(line)?.?2|\bapt|suite|\bunit/i,'addr2'],[/address|street|addr/i,'addr1'],[/city|town/i,'city'],[/zip|postal/i,'zip'],[/\bstate\b|province/i,'state']];
    let n=0;
    for(const el of document.querySelectorAll('input,select,textarea')){
      const t=(el.type||'').toLowerCase();
      if(['checkbox','radio','hidden','submit','button','file','password','date','number','reset','image'].includes(t)||el.disabled||el.readOnly)continue;
      const lab=(el.labels&&el.labels[0]?el.labels[0].textContent:'')||(el.closest('label')?el.closest('label').textContent:'');
      const key=[el.name,el.id,el.getAttribute('autocomplete'),el.placeholder,el.getAttribute('aria-label'),lab].filter(Boolean).join(' ');
      let k;for(const [re,v] of R){if(re.test(key)){k=v;break}}
      if(!k)continue;let v=P[k];if(k==='pay'&&!v)v=P.email;if(!v)continue;
      if(el.tagName==='SELECT'){if(k!=='state')continue;const o=[...el.options].find(o=>[P.state,P.stateName].some(x=>x&&(o.value.trim().toUpperCase()===x.toUpperCase()||o.text.trim().toUpperCase()===x.toUpperCase())));if(!o||el.value===o.value)continue;el.value=o.value}
      else{if(el.value)continue;if(k==='state'&&el.maxLength>0&&el.maxLength<=2)v=P.state;const proto=el.tagName==='TEXTAREA'?HTMLTextAreaElement.prototype:HTMLInputElement.prototype;Object.getOwnPropertyDescriptor(proto,'value').set.call(el,v)}
      el.dispatchEvent(new Event('input',{bubbles:true}));el.dispatchEvent(new Event('change',{bubbles:true}));
      el.style.background='#fff59d';el.style.color='#000';n++;
    }
    const d=document.createElement('div');d.textContent='Filled '+n+' field'+(n===1?'':'s')+'. Check them, tick the certify boxes yourself, then submit.';
    d.style.cssText='position:fixed;z-index:2147483647;left:12px;right:12px;bottom:12px;padding:14px;background:#06222e;color:#fff;font:16px sans-serif;border-radius:10px;border:2px solid #ff2e7e';
    document.body.appendChild(d);setTimeout(()=>d.remove(),7000);
  };
  return 'javascript:('+f.toString()+')('+JSON.stringify(P)+');void 0';
}

export function startSettlements(db, toast) {
  const root = document.getElementById("ca");
  const $ = (id) => root.querySelector("#" + id);
  let D = null, C = {}, S = { p: {}, a: {}, mark: {} }, ready = false, timer;
  const listRef = doc(db, "meapp", "main", "classactions", "list");
  const meRef = doc(db, "meapp", "main", "classactions", "me");
  const checksRef = doc(db, "meapp", "main", "classactions", "checks");

  root.innerHTML = `
    <div class="panel-head"><div><h2>Class actions</h2><p class="muted" id="ca-upd">Loading settlements…</p></div></div>
    <div class="clip-stats" id="ca-stats"></div>
    <div id="ca-lists"></div>
    <h3 class="ca-h">About you</h3><p class="muted">Private to your account. Used to rule out state-only settlements and to build the autofill bookmark.</p>
    <div class="ca-about clip-campaign">
      <form class="ca-form" id="ca-form">${FIELDS.map(([id, label, ac]) => `<label>${label}${id === "state"
        ? `<select name="state"><option value=""></option>${Object.entries(ST).map(([a, n]) => `<option value="${a}">${a} · ${n}</option>`).join("")}</select>`
        : `<input name="${id}" autocomplete="${ac}" maxlength="200">`}</label>`).join("")}</form>
      <div><h4>Your answers</h4><div id="ca-qs"></div></div>
    </div>
    <h3 class="ca-h">One-tap autofill</h3>
    <div class="clip-campaign">
      <p class="muted">A bookmark that fills your name, email, phone, address and payment email on a claim form. It never ticks the “I certify” boxes: those are sworn statements, so you check them.</p>
      <div class="row"><a class="btn btn-primary" id="ca-bm" href="#">⇢ Fill claim form</a><button type="button" class="btn btn-ghost" id="ca-bmcopy">Copy bookmark code</button></div>
      <p class="muted">Computer: drag the button to your bookmarks bar. Android Chrome: bookmark any page, name it “fill”, paste the code as its URL, then type “fill” in the address bar on a claim form. Copy it again after changing your info.</p>
    </div>`;
  const form = $("ca-form");

  const save = () => setDoc(meRef, S).catch(() => toast("Couldn't save. Check your connection."));
  const myStates = () => [S.p.state, ...String(S.p.past || "").toUpperCase().split(/[^A-Z]+/)].filter(Boolean);

  // A settlement's questions, asked in order. The same tag is shared between
  // settlements, so one answer is remembered everywhere it applies.
  const checks = (s) => C[s.id] || (s.needs || []).map((tag) => ({ tag, q: (D.questions || []).find((x) => x.tag === tag)?.q || tag, pass: "y" }));
  const WORD = { y: "Yes", n: "No", u: "Not sure" };

  // st: ready (every answer passes), unsure, auto, done, or no (with why).
  function judge(s) {
    if (s.kind === "paid") return { st: "done" };
    const m = S.mark[s.id];
    if (m === "filed") return { st: "done" };
    if (m === "no") return { st: "no", why: "You marked it not for you.", marked: true };
    if (s.deadline && days(s.deadline) < 0) return { st: "gone" };
    if (s.states?.length && myStates().length && !s.states.some((x) => myStates().includes(x))) return { st: "no", why: `Only for ${s.states.join(", ")}, and your states are ${myStates().join(", ")}.` };
    const qs = checks(s);
    const bad = qs.find((q) => ["y", "n"].includes(S.a[q.tag]) && S.a[q.tag] !== q.pass);
    if (bad) return { st: "no", why: `You answered "${WORD[S.a[bad.tag]]}" to: ${bad.q}`, tag: bad.tag };
    const next = qs.find((q) => !S.a[q.tag]);
    const unsure = qs.filter((q) => S.a[q.tag] === "u");
    const stateOpen = s.states?.length && !myStates().length;
    if (next || unsure.length || stateOpen) return { st: "unsure", next, unsure, stateOpen, at: qs.indexOf(next) + 1, of: qs.length };
    return { st: s.kind === "auto" ? "auto" : "ready" };
  }

  const answers = (tag) => `<span class="ca-yn">${Object.entries(WORD).map(([v, l]) => `<button type="button" class="chip${S.a[tag] === v ? " active" : ""}" aria-pressed="${S.a[tag] === v}" data-q="${esc(tag)}" data-v="${v}">${l}</button>`).join("")}</span>`;

  function card(s, j) {
    const n = s.deadline ? days(s.deadline) : null;
    const btn = (label, attrs) => `<button type="button" class="btn btn-ghost" ${attrs}>${label}</button>`;
    const link = s.url && /^https?:/.test(s.url) ? s.url : "";
    const open = (cls) => (link ? `<a class="btn ${cls}" href="${esc(link)}" target="_blank" rel="noopener noreferrer">Open claim form</a>` : "");
    const id = `data-id="${esc(s.id)}"`;
    let acts = "", ask = "";
    if (j.st === "ready") acts = open("btn-primary") + btn("Copy my info", "data-copy") + btn("Filed ✓", `data-mark="filed" ${id}`) + btn("Not me", `data-mark="no" ${id}`);
    else if (j.st === "unsure") {
      if (j.next) ask = `<div class="ca-ask"><span class="muted">Question ${j.at} of ${j.of}</span><strong>${esc(j.next.q)}</strong>${answers(j.next.tag)}</div>`;
      else if (j.unsure.length) ask = `<div class="ca-ask">${j.unsure.map((q) => `<span class="muted">Still not sure:</span><strong>${esc(q.q)}</strong>${answers(q.tag)}`).join("")}</div>`;
      if (j.stateOpen) ask += `<p class="muted">Pick your state under “About you”.</p>`;
      acts = open("btn-ghost") + btn("Not me", `data-mark="no" ${id}`);
    } else if (j.marked || (j.st === "done" && S.mark[s.id])) acts = btn("Undo", `data-mark="" ${id}`);
    else if (j.tag) acts = btn("Change my answer", `data-clear="${esc(j.tag)}"`);
    if (j.st === "no") return `<article class="clip-campaign"><h4>${esc(s.name)}</h4><p class="muted">${esc(j.why)}</p>${acts ? `<div class="panel-actions">${acts}</div>` : ""}</article>`;
    return `<article class="clip-campaign"><h4>${esc(s.name)}</h4>
      <p><strong>${esc(s.payout)}</strong>${s.fund ? ` <span class="muted">of ${esc(s.fund)}</span>` : ""}</p>
      ${n === null ? "" : `<p><span class="ca-dl${n <= 21 ? " soon" : ""}">${n === 0 ? "Due today" : n === 1 ? "1 day left" : n + " days left"} · ${esc(fmt(s.deadline))}</span></p>`}
      <p class="muted"><b>Who:</b> ${esc(s.who)}</p>
      ${s.proof ? `<p class="muted"><b>Proof:</b> ${esc(s.proof)}</p>` : ""}
      ${s.note ? `<p class="muted"><b>Note:</b> ${esc(s.note)}</p>` : ""}
      ${ask}${acts ? `<div class="panel-actions">${acts}</div>` : ""}</article>`;
  }

  function render() {
    $("ca-bm").href = bmCode(S.p);
    if (!D) return;
    const g = { ready: [], unsure: [], auto: [], done: [], no: [] };
    const judged = new Map(D.settlements.map((s) => [s, judge(s)]));
    for (const [s, j] of judged) g[j.st]?.push(s);
    const by = (a, b) => (a.deadline || "9999").localeCompare(b.deadline || "9999");
    const list = (st, empty) => `<div class="ca-list">${g[st].length ? g[st].sort(by).map((s) => card(s, judged.get(s))).join("") : `<p class="muted">${empty}</p>`}</div>`;
    const sec = (title, sub, st, empty) => `<h3 class="ca-h">${title}</h3>${sub ? `<p class="muted">${sub}</p>` : ""}${list(st, empty)}`;
    const wasOpen = $("ca-no")?.open;
    const inbox = D.inbox || [];
    $("ca-lists").innerHTML = sec("You qualify", "Open the form, tap your autofill bookmark, check the boxes yourself, submit.", "ready", "None yet. Answer the questions below.")
      + sec("Not sure yet", "Answer one question at a time. A wrong answer moves it to “Not eligible”.", "unsure", "All sorted.")
      + sec("Coming automatically", "Nothing to file. Money goes to the payment app tied to your email.", "auto", "None right now.")
      + sec("Filed and paid", "", "done", "Nothing yet.")
      + `<details id="ca-no" class="ca-no"${wasOpen ? " open" : ""}><summary>Not eligible (${g.no.length})</summary>${list("no", "None.")}</details>`
      + (inbox.length ? `<h3 class="ca-h">Notices found in your Gmail</h3><div class="ca-list">${inbox.map((m) => `<article class="clip-campaign"><h4>${esc(m.subject)}</h4><p class="muted">${esc(m.from)} · ${esc(m.date)}</p>${m.claimId ? `<p class="muted"><b>Claim/notice ID:</b> ${esc(m.claimId)}</p>` : ""}${m.note ? `<p class="muted">${esc(m.note)}</p>` : ""}</article>`).join("")}</div>` : "");
    const rec = D.settlements.filter((s) => s.kind === "paid").reduce((t, s) => t + (+s.amount || 0), 0);
    const next = [...g.ready, ...g.unsure].filter((s) => s.deadline).sort(by)[0];
    $("ca-stats").innerHTML = `<div><strong>$${rec.toFixed(2)}</strong><span>received so far</span></div><div><strong>${g.ready.length}</strong><span>you qualify for</span></div><div><strong>${next ? days(next.deadline) + "d" : "—"}</strong><span>${next ? "until " + esc(next.name.split(" (")[0]) : "no open deadlines"}</span></div>`;
    $("ca-upd").textContent = `${D.settlements.length} settlements tracked · list updated ${fmt(D.updated)}`;
    const asked = new Map(D.settlements.flatMap(checks).map((q) => [q.tag, q.q]));
    const done = [...asked].filter(([tag]) => S.a[tag]);
    $("ca-qs").innerHTML = done.length ? done.map(([tag, q]) => `<div class="ca-q"><span>${esc(q)}</span>${answers(tag)}</div>`).join("") : `<p class="muted">Nothing answered yet.</p>`;
  }

  async function copy(text, ok) { try { await navigator.clipboard.writeText(text); toast(ok); } catch { toast("Copy blocked by the browser."); } }
  const info = () => { const p = S.p; return [`${p.first || ""} ${p.last || ""}`.trim(), p.addr1, p.addr2, `${p.city || ""}, ${p.state || ""} ${p.zip || ""}`.trim(), p.email, p.phone, p.pay ? "PayPal: " + p.pay : ""].filter((x) => x && x !== ",").join("\n"); };

  const onClick = (e) => {
    if (e.target.closest("#ca-bm")) { e.preventDefault(); toast("Drag this to your bookmarks bar instead of tapping it."); return; }
    const b = e.target.closest("button");
    if (!b) return;
    if (b.id === "ca-bmcopy") return copy(bmCode(S.p), "Bookmark code copied");
    if (b.hasAttribute("data-copy")) return copy(info(), "Your info copied");
    // Saving before your stored answers have loaded would overwrite them.
    if (!ready) return toast("Still loading your answers.");
    if (b.dataset.clear) { delete S.a[b.dataset.clear]; save(); render(); }
    else if (b.dataset.q) { if (S.a[b.dataset.q] === b.dataset.v) delete S.a[b.dataset.q]; else S.a[b.dataset.q] = b.dataset.v; save(); render(); }
    else if (b.dataset.id) { if (b.dataset.mark) S.mark[b.dataset.id] = b.dataset.mark; else delete S.mark[b.dataset.id]; save(); render(); }
  };
  const onInput = (e) => {
    if (!ready || !e.target.name) return;
    S.p[e.target.name] = e.target.value.trim();
    clearTimeout(timer);
    timer = setTimeout(() => { timer = null; save(); render(); }, 700);
  };
  root.addEventListener("click", onClick);
  form.addEventListener("input", onInput);
  form.addEventListener("submit", (e) => e.preventDefault());

  const fail = () => { $("ca-upd").textContent = "Couldn't load. Reload to try again."; };
  const stopList = onSnapshot(listRef, (d) => { if (!d.exists()) return fail(); D = d.data(); render(); }, fail);
  const stopChecks = onSnapshot(checksRef, (d) => { C = d.data()?.items || {}; render(); }, fail);
  const stopMe = onSnapshot(meRef, (d) => {
    const x = d.data() || {};
    S = { p: x.p || {}, a: x.a || {}, mark: x.mark || {} };
    // Don't trust an offline-cache "nothing saved yet" answer.
    if (d.exists() || !d.metadata.fromCache) ready = true;
    for (const [id] of FIELDS) if (form.elements[id] !== document.activeElement) form.elements[id].value = S.p[id] || "";
    render();
  }, fail);

  return () => {
    if (timer) { clearTimeout(timer); save(); }
    stopList(); stopChecks(); stopMe();
    root.removeEventListener("click", onClick);
    root.innerHTML = "";
  };
}
