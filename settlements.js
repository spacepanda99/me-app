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
  let D = null, S = { p: {}, a: {}, mark: {} }, ready = false, timer;
  const listRef = doc(db, "meapp", "main", "classactions", "list");
  const meRef = doc(db, "meapp", "main", "classactions", "me");

  root.innerHTML = `
    <div class="panel-head"><div><h2>Class actions</h2><p class="muted" id="ca-upd">Loading settlements…</p></div></div>
    <div class="clip-stats" id="ca-stats"></div>
    <div id="ca-lists"></div>
    <h3 class="ca-h">About you</h3><p class="muted">Private to your account. Used to sort settlements and to build the autofill bookmark.</p>
    <div class="ca-about clip-campaign">
      <form class="ca-form" id="ca-form">${FIELDS.map(([id, label, ac]) => `<label>${label}${id === "state"
        ? `<select name="state"><option value=""></option>${Object.entries(ST).map(([a, n]) => `<option value="${a}">${a} · ${n}</option>`).join("")}</select>`
        : `<input name="${id}" autocomplete="${ac}" maxlength="200">`}</label>`).join("")}</form>
      <div><h4>Have you…</h4><div id="ca-qs"></div></div>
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

  function status(s) {
    if (s.kind === "paid") return "done";
    const m = S.mark[s.id];
    if (m === "filed") return "done";
    if (m === "no") return "no";
    if (s.deadline && days(s.deadline) < 0) return "gone";
    // With no state filled in yet, a state-only settlement stays in "check", not "not for me".
    if (s.states?.length && myStates().length && !s.states.some((x) => myStates().includes(x))) return "no";
    const ans = (s.needs || []).map((t) => S.a[t]);
    if (ans.includes("y")) return s.kind === "auto" ? "auto" : "ready";
    if (ans.length && ans.every((a) => a === "n")) return "no";
    return s.kind === "auto" ? "auto" : "maybe";
  }

  function card(s, st) {
    const n = s.deadline ? days(s.deadline) : null;
    const btn = (label, attrs) => `<button type="button" class="btn btn-ghost" ${attrs}>${label}</button>`;
    let acts = "";
    if (st === "ready" || st === "maybe") {
      acts = (s.url && /^https?:/.test(s.url) ? `<a class="btn btn-primary" href="${esc(s.url)}" target="_blank" rel="noopener noreferrer">Open claim form</a>` : "")
        + btn("Copy my info", "data-copy") + btn("Filed ✓", `data-mark="filed" data-id="${esc(s.id)}"`) + btn("Not me", `data-mark="no" data-id="${esc(s.id)}"`);
    } else if (S.mark[s.id]) acts = btn("Undo", `data-mark="" data-id="${esc(s.id)}"`);
    return `<article class="clip-campaign"><h4>${esc(s.name)}</h4>
      <p><strong>${esc(s.payout)}</strong>${s.fund ? ` <span class="muted">of ${esc(s.fund)}</span>` : ""}</p>
      ${n === null ? "" : `<p><span class="ca-dl${n <= 21 ? " soon" : ""}">${n === 0 ? "Due today" : n === 1 ? "1 day left" : n + " days left"} · ${esc(fmt(s.deadline))}</span></p>`}
      <p class="muted"><b>Who:</b> ${esc(s.who)}</p>
      ${s.proof ? `<p class="muted"><b>Proof:</b> ${esc(s.proof)}</p>` : ""}
      ${s.note ? `<p class="muted"><b>Note:</b> ${esc(s.note)}</p>` : ""}
      ${acts ? `<div class="panel-actions">${acts}</div>` : ""}</article>`;
  }

  function render() {
    $("ca-bm").href = bmCode(S.p);
    if (!D) return;
    const g = { ready: [], maybe: [], auto: [], done: [], no: [] };
    for (const s of D.settlements) g[status(s)]?.push(s);
    const by = (a, b) => (a.deadline || "9999").localeCompare(b.deadline || "9999");
    const list = (st, empty) => `<div class="ca-list">${g[st].length ? g[st].sort(by).map((s) => card(s, st)).join("") : `<p class="muted">${empty}</p>`}</div>`;
    const sec = (title, sub, st, empty) => `<h3 class="ca-h">${title}</h3>${sub ? `<p class="muted">${sub}</p>` : ""}${list(st, empty)}`;
    const wasOpen = $("ca-no")?.open;
    const inbox = D.inbox || [];
    $("ca-lists").innerHTML = sec("Ready to file", "Matches your checklist. Open the form, tap your autofill bookmark, check the boxes yourself, submit.", "ready", "Nothing matched yet. Answer the checklist below.")
      + sec("Check if these fit you", "Answer the questions under “About you” to sort these.", "maybe", "All sorted.")
      + sec("Coming automatically", "Nothing to file. Money goes to the payment app tied to your email.", "auto", "None right now.")
      + sec("Filed and paid", "", "done", "Nothing yet.")
      + `<details id="ca-no" class="ca-no"${wasOpen ? " open" : ""}><summary>Not for me (${g.no.length})</summary>${list("no", "None.")}</details>`
      + (inbox.length ? `<h3 class="ca-h">Notices found in your Gmail</h3><div class="ca-list">${inbox.map((m) => `<article class="clip-campaign"><h4>${esc(m.subject)}</h4><p class="muted">${esc(m.from)} · ${esc(m.date)}</p>${m.claimId ? `<p class="muted"><b>Claim/notice ID:</b> ${esc(m.claimId)}</p>` : ""}${m.note ? `<p class="muted">${esc(m.note)}</p>` : ""}</article>`).join("")}</div>` : "");
    const rec = D.settlements.filter((s) => s.kind === "paid").reduce((t, s) => t + (+s.amount || 0), 0);
    const next = [...g.ready, ...g.maybe].filter((s) => s.deadline).sort(by)[0];
    $("ca-stats").innerHTML = `<div><strong>$${rec.toFixed(2)}</strong><span>received so far</span></div><div><strong>${g.ready.length}</strong><span>ready to file</span></div><div><strong>${next ? days(next.deadline) + "d" : "—"}</strong><span>${next ? "until " + esc(next.name.split(" (")[0]) : "no open deadlines"}</span></div>`;
    $("ca-upd").textContent = `${D.settlements.length} settlements tracked · list updated ${fmt(D.updated)}`;
    $("ca-qs").innerHTML = (D.questions || []).map((q) => `<div class="ca-q"><span>${esc(q.q)}</span><span class="ca-yn">${[["y", "Yes"], ["n", "No"]].map(([v, l]) => `<button type="button" class="chip${S.a[q.tag] === v ? " active" : ""}" aria-pressed="${S.a[q.tag] === v}" data-q="${esc(q.tag)}" data-v="${v}">${l}</button>`).join("")}</span></div>`).join("");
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
    if (b.dataset.q) { if (S.a[b.dataset.q] === b.dataset.v) delete S.a[b.dataset.q]; else S.a[b.dataset.q] = b.dataset.v; save(); render(); }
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
    stopList(); stopMe();
    root.removeEventListener("click", onClick);
    root.innerHTML = "";
  };
}
