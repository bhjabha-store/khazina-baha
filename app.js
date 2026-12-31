(function () {
  "use strict";
  const cfg = window.KB_CONFIG || {};
  const DEMO = new URLSearchParams(location.search).has("demo");
  const PIN_KEY = "kb_pin_hash", LOCK_MS = 60 * 1000;
  const $ = s => document.querySelector(s);
  const root = $("#root");

  const S = { sb: null, user: null, tx: [], prices: null, unlocked: false, tab: "home", goldFilter: "all", hiddenAt: 0, signup: false };

  // ---------- format ----------
  const nf = (n, d = 2) => (n === null || n === undefined || !isFinite(n)) ? "—" :
    Number(n).toLocaleString("en-US", { maximumFractionDigits: d, minimumFractionDigits: 0 });
  const N = (n, d) => `<span class="num">${nf(n, d)}</span>`;
  const L = (n, d) => `${N(n, d)} <small>د.ل</small>`;
  const SG = n => `<span class="num">${n > 0 ? "+" : n < 0 ? "−" : ""}${nf(Math.abs(n))}</span>`;
  const cls = n => n > 0.004 ? "pos" : n < -0.004 ? "neg" : "";
  const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const today = () => { const d = new Date(); d.setMinutes(d.getMinutes() - d.getTimezoneOffset()); return d.toISOString().slice(0, 10); };
  const dmy = s => s ? s.split("-").reverse().join("/") : "";
  const COND_AR = { new: "جديد", used: "مستعمل", scrap: "كسر" };
  const karatAr = k => k ? "عيار " + k : "عيار مش محدد";
  function toast(t) { const el = $("#toast"); el.textContent = t; el.classList.remove("hidden"); clearTimeout(toast.t); toast.t = setTimeout(() => el.classList.add("hidden"), 2200); }
  async function sha(s) { const b = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s)); return [...new Uint8Array(b)].map(x => x.toString(16).padStart(2, "0")).join(""); }

  // ---------- data layer ----------
  const sampleTx = () => [
    { asset: "lyd", kind: "in", qty: 12000, total_lyd: 12000, tx_date: "2026-11-01", note: "مدخرات" },
    { asset: "gold", kind: "buy", condition: "used", karat: 21, item: "سلسلة", qty: 8.4, unit_price: 1040, total_lyd: 8700, funding: "رصيد الدينار", from_balance: true, tx_date: "2026-11-05" },
    { asset: "gold", kind: "buy", condition: "scrap", karat: 18, item: "كسر", qty: 5.2, unit_price: 905, total_lyd: 4700, funding: "فلوس من برا", from_balance: false, tx_date: "2026-11-12" },
    { asset: "gold", kind: "buy", condition: "new", karat: 21, item: "خاتم", qty: 3.1, unit_price: 1250, total_lyd: 3875, funding: "فلوس من برا", from_balance: false, tx_date: "2026-11-20" },
    { asset: "usd", kind: "buy", usd_type: "cash", qty: 250, unit_price: 10.9, total_lyd: 2725, funding: "رصيد الدينار", from_balance: true, tx_date: "2026-12-02" },
    { asset: "usd", kind: "sell", usd_type: "cash", qty: 50, unit_price: 11.1, total_lyd: 555, funding: "رصيد الدينار", from_balance: true, tx_date: "2026-12-20" },
    { asset: "gold", kind: "sell", condition: "used", karat: 21, item: "جزء من السلسلة", qty: 2, unit_price: 1075, total_lyd: 2150, funding: "رصيد الدينار", from_balance: true, tx_date: "2026-12-22" }
  ].map((t, i) => Object.assign({ id: "d" + i, created_at: "2026-12-0" + (i % 9) + "T10:00:00Z", note: null, item: null, karat: null, condition: null, usd_type: null, unit_price: null, funding: null, from_balance: true }, t));

  const demoStore = {
    load() { try { return JSON.parse(localStorage.getItem("kb_demo")) || null; } catch { return null; } },
    save(d) { localStorage.setItem("kb_demo", JSON.stringify(d)); },
    data() { let d = this.load(); if (!d) { d = { tx: sampleTx(), prices: [{ id: "p0", created_at: new Date().toISOString(), gold18: 930, gold21: 1085, gold24: 1240, usd_cash: 11.08, usd_card: 9.6 }] }; this.save(d); } return d; },
    async listTx() { return this.data().tx; },
    async latestPrices() { const p = this.data().prices; return p[p.length - 1] || null; },
    async insertTx(r) { const d = this.data(); d.tx.push(Object.assign({ id: "d" + Date.now(), created_at: new Date().toISOString() }, r)); this.save(d); },
    async updateTx(id, r) { const d = this.data(); const t = d.tx.find(x => x.id === id); Object.assign(t, r); this.save(d); },
    async deleteTx(id) { const d = this.data(); d.tx = d.tx.filter(x => x.id !== id); this.save(d); },
    async insertPrices(r) { const d = this.data(); d.prices.push(Object.assign({ id: "p" + Date.now(), created_at: new Date().toISOString() }, r)); this.save(d); },
    async exportAll() { return this.data(); }
  };
  const sbStore = {
    chk(r) { if (r.error) throw r.error; return r.data; },
    async listTx() { return this.chk(await S.sb.from("tx").select("*").order("tx_date", { ascending: false }).order("created_at", { ascending: false })); },
    async latestPrices() { return (this.chk(await S.sb.from("prices").select("*").order("created_at", { ascending: false }).limit(1)) || [])[0] || null; },
    async insertTx(r) { this.chk(await S.sb.from("tx").insert(r)); },
    async updateTx(id, r) { this.chk(await S.sb.from("tx").update(r).eq("id", id)); },
    async deleteTx(id) { this.chk(await S.sb.from("tx").delete().eq("id", id)); },
    async insertPrices(r) { this.chk(await S.sb.from("prices").insert(r)); },
    async exportAll() { return { tx: this.chk(await S.sb.from("tx").select("*")), prices: this.chk(await S.sb.from("prices").select("*")) }; }
  };
  const store = DEMO ? demoStore : sbStore;

  async function loadAll() {
    try {
      const [tx, p] = await Promise.all([store.listTx(), store.latestPrices()]);
      S.tx = (tx || []).slice().sort((a, b) => a.tx_date !== b.tx_date ? (a.tx_date < b.tx_date ? 1 : -1) : ((a.created_at || "") < (b.created_at || "") ? 1 : -1));
      S.prices = p;
    } catch (e) { toast("ما قدرتش نجيب البيانات، شوف الإنترنت"); }
  }
  const calc = () => KBCalc.compute(S.tx, S.prices || {});

  // ---------- shell ----------
  const ICON = '<img src="icons/icon-192.png" alt="">';
  const gearBtn = `<button class="icon-btn" data-act="settings" aria-label="الإعدادات"><svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/></svg></button>`;
  const demoBar = DEMO ? `<div class="demo-bar">نسخة تجربة ببيانات وهمية، مش بياناتك</div>` : "";
  function header(theme, title, heroHtml) {
    return `${demoBar}<header class="top ${theme}"><div class="top-row">${ICON}<h1>${title}</h1>${gearBtn}</div><div class="hero">${heroHtml}</div></header>`;
  }
  function setNav(show) {
    $("#nav").classList.toggle("hidden", !show);
    document.querySelectorAll("#nav button").forEach(b => b.classList.toggle("on", b.dataset.tab === S.tab));
  }
  function go(tab) { S.tab = tab; render(); window.scrollTo(0, 0); }

  function render() {
    const r = calc();
    const v = { home: vHome, gold: vGold, usd: vUsd, lyd: vLyd }[S.tab] || vHome;
    root.innerHTML = v(r);
    setNav(true);
  }

  // ---------- movement list ----------
  function mvTitle(t) {
    if (t.asset === "gold") return `${t.kind === "buy" ? "شراء" : "بيع"} ذهب ${COND_AR[t.condition] || ""}${t.item ? " · " + esc(t.item) : ""}`;
    if (t.asset === "usd") return `${t.kind === "buy" ? "شراء" : "بيع"} دولار ${t.usd_type === "card" ? "بطاقة" : "كاش"}`;
    return t.kind === "in" ? "إضافة دينار" + (t.note ? " · " + esc(t.note) : "") : "سحب دينار" + (t.note ? " · " + esc(t.note) : "");
  }
  function mvSub(t) {
    if (t.asset === "gold") return `${dmy(t.tx_date)} · ${nf(t.qty, 3)} جم × ${nf(t.unit_price)} · ${t.karat ? "عيار " + t.karat : "عيار —"}`;
    if (t.asset === "usd") return `${dmy(t.tx_date)} · $${nf(t.qty)} × ${nf(t.unit_price, 3)}`;
    return dmy(t.tx_date);
  }
  function mvList(list, limit) {
    const rows = (limit ? list.slice(0, limit) : list);
    if (!rows.length) return `<div class="empty">ما فيش حركات لتوا</div>`;
    return rows.map(t => {
      const out = t.kind === "buy" || t.kind === "out";
      const em = t.asset === "gold" ? "🪙" : t.asset === "usd" ? "💵" : "💳";
      return `<button class="mv" data-mv="${esc(t.id)}"><div class="ic ${t.asset}">${em}</div><div class="mid"><div class="t">${mvTitle(t)}</div><div class="s">${mvSub(t)}</div></div>` +
        `<div class="amt ${out ? "" : "pos"}">${out ? "−" : "+"}${N(t.total_lyd)}</div></button>`;
    }).join("");
  }

  // ---------- home ----------
  function vHome(r) {
    const g = r.gold.byCond;
    const hero = `<div class="label">رأس مالك في الخزينة</div><div class="big">${L(r.capital)}</div>` +
      `<div class="sub">${(r.gold.valued || r.usd.valued) ? `<span class="pill">بسعر اليوم ${N(r.worth)} د.ل</span>` : ""}` +
      `<span class="pill ${cls(r.profit)}">${r.profit >= 0 ? "ربح" : "خسارة"} ${N(Math.abs(r.profit))} د.ل</span></div>`;
    return header("", "خزينة بهاء", hero) + `<main>
      <button class="tile gold" data-tab-go="gold"><div class="t1"><span>🪙 الذهب</span><span class="go">‹</span></div>
        <div class="t2">${N(r.gold.grams, 3)} <small>جرام</small></div>
        <div class="chips"><span class="chip">جديد ${N(g.new.grams, 3)}</span><span class="chip">مستعمل ${N(g.used.grams, 3)}</span><span class="chip">كسر ${N(g.scrap.grams, 3)}</span></div>
        <div class="tile-foot"><span>متوسطك ${N(r.gold.grams > 0 ? r.gold.cost / r.gold.grams : 0)} د.ل/جم</span><span>ربح البيع ${SG(r.gold.realized)}</span></div></button>
      <button class="tile usd" data-tab-go="usd"><div class="t1"><span>💵 الدولار</span><span class="go">‹</span></div>
        <div class="t2"><span class="num">$${nf(r.usd.amount)}</span></div>
        <div class="chips"><span class="chip">كاش $${nf(r.usd.cash.q)}</span><span class="chip">بطاقة $${nf(r.usd.card.q)}</span></div>
        <div class="tile-foot"><span>تعادلك ${N(r.usd.avg, 3)}</span><span>ربح البيع ${SG(r.usd.realized)}</span></div></button>
      <button class="tile lyd" data-tab-go="lyd"><div class="t1"><span>🇱🇾 الدينار الليبي</span><span class="go">‹</span></div>
        <div class="t2">${L(r.lyd)}</div><div class="chips"><span class="chip">الرصيد اللي عندك</span></div></button>
      <div class="card"><h3>آخر الحركات</h3>${mvList(S.tx, 6)}</div>
    </main>`;
  }

  // ---------- gold ----------
  function vGold(r) {
    const G = r.gold, f = S.goldFilter;
    const avgAll = G.grams > 0 ? G.cost / G.grams : 0;
    const hero = `<div class="label">الذهب اللي عندك</div><div class="big">${N(G.grams, 3)} <small>جرام</small></div>` +
      `<div class="kpis"><div class="kpi"><div class="l">متوسطك للجرام</div><div class="v">${N(avgAll)}</div></div>` +
      `<div class="kpi"><div class="l">ربحك من البيع</div><div class="v ${cls(G.realized)}">${SG(G.realized)}</div></div>` +
      `<div class="kpi"><div class="l">دفعت فيه</div><div class="v">${N(G.cost)}</div></div></div>` +
      (G.valued ? `<div class="sub"><span class="pill ${cls(G.unrealized)}">لو بعت بسعر اليوم ${SG(G.unrealized)} د.ل</span></div>` : "");
    const conds = f === "all" ? KBCalc.COND : [f];
    const holdings = conds.map(c => {
      const bc = G.byCond[c];
      if (!bc.rows.length) return f === "all" ? "" : `<div class="empty">ما عندكش ذهب ${COND_AR[c]}</div>`;
      return `<div class="cond"><div class="cond-h"><b><span class="badge ${c}">${COND_AR[c]}</span></b><span>${N(bc.grams, 3)} جم</span></div>` +
        bc.rows.map(p => `<div class="krow"><span class="k">${karatAr(p.karat)}</span><span>${N(p.q, 3)} جم</span></div>` +
          (p.q > 0 ? `<div class="be"><span>نقطة التعادل</span><b>${N(p.avg)} د.ل/جم</b></div><div class="be-hint">تبيع فوقها رابح، تحتها خاسر</div>` : "") +
          `<div class="kmeta">شريت ${nf(p.boughtQ, 3)} جم بـ ${nf(p.boughtLyd)} · بعت ${nf(p.soldQ, 3)} جم بـ ${nf(p.soldLyd)}` +
          (Math.abs(p.realized) > 0.004 ? ` · <span class="${cls(p.realized)}">ربح البيع ${SG(p.realized)}</span>` : "") +
          (p.unrealized !== null && p.q > 0 ? ` · <span class="${cls(p.unrealized)}">بسعر اليوم ${SG(p.unrealized)}</span>` : "") + `</div>`).join("") + `</div>`;
    }).join("") || `<div class="empty">ما عندكش ذهب لتوا. اضغط «شراء ذهب».</div>`;
    const pr = S.prices || {};
    const priceCard = `<div class="card"><h3>سعر الكسر اليوم <button class="link" data-act="prices-gold">${pr.gold21 || pr.gold18 || pr.gold24 ? "تعديل" : "حط السعر"}</button></h3>
      <div class="muted small">اختياري: لو حطيته نحسبولك قيمة ذهبك وربحك لو بعت توا.</div>
      ${[18, 21, 24].map(k => `<div class="price-row"><span>عيار ${k}</span><span>${pr["gold" + k] ? N(pr["gold" + k]) + " د.ل" : "—"}</span></div>`).join("")}
      ${G.unvaluedGrams > 0 && G.valued ? `<div class="muted small">${nf(G.unvaluedGrams, 3)} جم عيارها مش محدد، محسوبة بسعر شرائها.</div>` : ""}</div>`;
    const list = S.tx.filter(t => t.asset === "gold" && (f === "all" || t.condition === f));
    return header("gold", "الذهب", hero) + `<main>
      <div class="actions"><button class="act buy" data-act="add" data-asset="gold" data-kind="buy"><span class="ic">↓</span>شراء ذهب</button>
        <button class="act sell" data-act="add" data-asset="gold" data-kind="sell"><span class="ic">↑</span>بيع ذهب</button></div>
      <div class="card"><div class="seg" id="goldSeg">${[["all", "الكل"], ["new", "جديد"], ["used", "مستعمل"], ["scrap", "كسر"]].map(([v, t]) => `<button data-gf="${v}" class="${f === v ? "on" : ""}">${t}</button>`).join("")}</div>${holdings}</div>
      ${priceCard}
      <div class="card"><h3>حركات الذهب</h3>${mvList(list)}</div></main>`;
  }

  // ---------- usd ----------
  function vUsd(r) {
    const U = r.usd, pr = S.prices || {};
    const hero = `<div class="label">الدولار اللي عندك</div><div class="big"><span class="num">$${nf(U.amount)}</span></div>` +
      `<div class="kpis"><div class="kpi"><div class="l">نقطة التعادل</div><div class="v">${N(U.avg, 3)}</div></div>` +
      `<div class="kpi"><div class="l">ربحك من البيع</div><div class="v ${cls(U.realized)}">${SG(U.realized)}</div></div>` +
      `<div class="kpi"><div class="l">دفعت فيه</div><div class="v">${N(U.cost)}</div></div></div>` +
      (U.valued ? `<div class="sub"><span class="pill ${cls(U.unrealized)}">لو بعت بسعر اليوم ${SG(U.unrealized)} د.ل</span></div>` : "");
    const box = (p, name) => `<div class="stat"><div class="l">${name}</div><div class="v"><span class="num">$${nf(p.q)}</span></div>` +
      `<div class="small muted">${p.q > 0 ? "تعادلك " + nf(p.avg, 3) : "ما عندكش"}${Math.abs(p.realized) > 0.004 ? ` · <span class="${cls(p.realized)}">ربح ${SG(p.realized)}</span>` : ""}${p.unrealized !== null && p.q > 0 ? ` · <span class="${cls(p.unrealized)}">${SG(p.unrealized)}</span>` : ""}</div></div>`;
    return header("usd", "الدولار", hero) + `<main>
      <div class="actions"><button class="act buy" data-act="add" data-asset="usd" data-kind="buy"><span class="ic">↓</span>شراء دولار</button>
        <button class="act sell" data-act="add" data-asset="usd" data-kind="sell"><span class="ic">↑</span>بيع دولار</button></div>
      <div class="card"><div class="stats">${box(U.cash, "كاش")}${box(U.card, "بطاقة")}</div></div>
      <div class="card"><h3>سعر الدولار اليوم <button class="link" data-act="prices-usd">${pr.usd_cash || pr.usd_card ? "تعديل" : "حط السعر"}</button></h3>
        <div class="price-row"><span>كاش</span><span>${pr.usd_cash ? N(pr.usd_cash, 3) + " د.ل" : "—"}</span></div>
        <div class="price-row"><span>بطاقة</span><span>${pr.usd_card ? N(pr.usd_card, 3) + " د.ل" : "—"}</span></div></div>
      <div class="card"><h3>حركات الدولار</h3>${mvList(S.tx.filter(t => t.asset === "usd"))}</div></main>`;
  }

  // ---------- lyd ----------
  function vLyd(r) {
    const hero = `<div class="label">رصيد الدينار</div><div class="big">${L(r.lyd)}</div>` +
      `<div class="sub"><span class="pill">يتحرك مع الشراء والبيع اللي من رصيدك</span></div>`;
    const list = S.tx.filter(t => t.asset === "lyd" || t.from_balance !== false);
    return header("lyd", "الدينار الليبي", hero) + `<main>
      <div class="actions"><button class="act buy" data-act="add" data-asset="lyd" data-kind="in"><span class="ic">+</span>إضافة دينار</button>
        <button class="act sell" data-act="add" data-asset="lyd" data-kind="out"><span class="ic">−</span>سحب دينار</button></div>
      <div class="card"><h3>حركات الرصيد</h3>${mvList(list)}</div></main>`;
  }

  // ---------- sheets ----------
  function openSheet(html) { $("#sheet").innerHTML = `<div class="grab"></div>` + html; $("#sheetWrap").classList.remove("hidden"); }
  function closeSheet() { $("#sheetWrap").classList.add("hidden"); $("#sheet").innerHTML = ""; }
  const opts = (name, list, cur) => `<div class="opts" data-opt="${name}">${list.map(([v, t]) => `<button type="button" class="opt ${String(cur) === String(v) ? "on" : ""}" data-v="${v}">${t}</button>`).join("")}</div>`;
  const optVal = name => { const b = document.querySelector(`[data-opt="${name}"] .opt.on`); return b ? b.dataset.v : null; };
  const val = id => { const el = document.getElementById(id); if (!el) return null; const v = el.value.trim(); return v === "" ? null : v; };
  // Accepts 3.16, 3,16, 3٫16, ٣٫١٦ and thousands separators like 1,250.5 or 1٬250
  function toNum(raw) {
    if (raw === null || raw === undefined) return null;
    let s = String(raw).trim()
      .replace(/[\u0660-\u0669]/g, d => d.charCodeAt(0) - 0x0660)
      .replace(/[\u06F0-\u06F9]/g, d => d.charCodeAt(0) - 0x06F0)
      .replace(/[\u066C\s\u00A0']/g, "")
      .replace(/\u066B/g, ".");
    if (s === "") return null;
    if (s.includes(".") && s.includes(",")) s = s.replace(/,/g, "");
    else if ((s.match(/,/g) || []).length === 1) s = s.replace(",", ".");
    else s = s.replace(/,/g, "");
    if (!/^-?\d*\.?\d+$|^-?\d+\.$/.test(s)) return NaN;
    return Number(s);
  }
  const numv = id => { const v = val(id); return v === null ? null : toNum(v); };

  const FUNDS = [["balance", "رصيد الدينار"], ["bhjabha", "فلوس بحجابها"], ["other", "مكان آخر"]];
  function fundingField(t, kind) {
    let cur = "balance", other = "";
    if (t) {
      if (t.from_balance !== false) cur = "balance";
      else if (t.funding === "فلوس بحجابها") cur = "bhjabha";
      else { cur = "other"; other = t.funding || ""; }
    }
    return `<div class="field"><label>${kind === "sell" ? "الفلوس تمشي لـ" : "الفلوس من"}</label>${opts("fund", FUNDS, cur)}
      <input id="fFundOther" class="${cur === "other" ? "" : "hidden"}" style="margin-top:8px" placeholder="مثلًا: فلوس بهاء وسارة" value="${esc(other)}"></div>`;
  }

  function addSheet(asset, kind, t) {
    const edit = !!t; t = t || {};
    const kinds = asset === "lyd" ? [["in", "إضافة"], ["out", "سحب"]] : [["buy", "شراء"], ["sell", "بيع"]];
    const title = { gold: "الذهب", usd: "الدولار", lyd: "الدينار" }[asset];
    let body = `<h2>${edit ? "تعديل حركة" : "حركة جديدة"} · ${title}</h2><div class="field">${opts("kind", kinds, t.kind || kind)}</div>`;
    if (asset === "gold") {
      body += `<div class="field"><label>حالة الذهب</label>${opts("cond", [["new", "جديد"], ["used", "مستعمل"], ["scrap", "كسر"]], t.condition || "used")}</div>
        <div class="field"><label>العيار</label>${opts("karat", [["18", "18"], ["21", "21"], ["24", "24"], ["", "مش محدد"]], t.karat == null ? (edit ? "" : "21") : t.karat)}</div>
        <div class="field"><label>نوع القطعة</label><input id="fItem" placeholder="خاتم، سلسلة، خراص..." value="${esc(t.item || "")}"></div>
        <div class="row2"><div class="field"><label>الوزن (جرام)</label><input id="fQty" type="text" inputmode="decimal" autocomplete="off" class="numin" value="${t.qty ?? ""}"></div>
        <div class="field"><label id="fTotalL">المبلغ اللي دفعته</label><input id="fTotal" type="text" inputmode="decimal" autocomplete="off" class="numin" value="${t.total_lyd ?? ""}"></div></div>
        <div class="sum"><span class="muted">سعر الجرام</span><b id="fPer">—</b></div>`;
    } else if (asset === "usd") {
      body += `<div class="field">${opts("utype", [["cash", "كاش"], ["card", "بطاقة"]], t.usd_type || "cash")}</div>
        <div class="row2"><div class="field"><label>كم دولار</label><input id="fQty" type="text" inputmode="decimal" autocomplete="off" class="numin" value="${t.qty ?? ""}"></div>
        <div class="field"><label>سعر الدولار</label><input id="fPrice" type="text" inputmode="decimal" autocomplete="off" class="numin" value="${t.unit_price ?? ""}" placeholder="${S.prices?.usd_cash ? nf(S.prices.usd_cash, 3) : ""}"></div></div>
        <div class="sum"><span class="muted">المجموع</span><b id="fGross">0</b></div>`;
    } else {
      body += `<div class="field"><label>المبلغ (دينار)</label><input id="fQty" type="text" inputmode="decimal" autocomplete="off" class="numin" value="${t.total_lyd ?? ""}"></div>
        <div class="field"><label>من وين / لوين (اختياري)</label><input id="fNote" placeholder="مثلًا: راتب، مصاريف" value="${esc(t.note || "")}"></div>`;
    }
    if (asset !== "lyd") body += fundingField(edit ? t : null, t.kind || kind) +
      `<div class="field"><label>ملاحظة (اختياري)</label><input id="fNote" value="${esc(t.note || "")}"></div>`;
    body += `<div class="field"><label>التاريخ</label><input id="fDate" type="date" value="${t.tx_date || today()}"></div>
      <div class="msg" id="fMsg"></div><button class="btn ${asset}" id="fSave">${edit ? "حفظ التعديل" : "حفظ"}</button>
      <button class="btn ghost" data-close>إلغاء</button>`;
    openSheet(body);
    const sheet = $("#sheet");
    sheet.dataset.asset = asset; sheet.dataset.edit = edit ? t.id : "";
    const recalc = () => {
      const q = numv("fQty") || 0, p = numv("fPrice") || 0, tot = numv("fTotal") || 0;
      const g = $("#fGross"); if (g) g.innerHTML = N(q * p) + " د.ل";
      const per = $("#fPer"); if (per) per.innerHTML = q > 0 && tot > 0 ? N(tot / q) + " د.ل" : "—";
      const tl = $("#fTotalL"); if (tl) tl.textContent = optVal("kind") === "sell" ? "المبلغ اللي قبضته" : "المبلغ اللي دفعته";
    };
    sheet.oninput = recalc; recalc();
    $("#fSave").onclick = () => saveTx(asset, edit ? t.id : null);
  }

  async function saveTx(asset, id) {
    const m = $("#fMsg"); m.textContent = "";
    const kind = optVal("kind"), date = val("fDate") || today();
    const row = { asset, kind, tx_date: date, note: val("fNote"), item: null, karat: null, condition: null, usd_type: null, unit_price: null, funding: null, from_balance: true };
    const q = numv("fQty"), p = numv("fPrice");
    if (asset === "gold" || asset === "usd") {
      if (!(q > 0)) { m.textContent = asset === "gold" ? "حط الوزن." : "حط كم دولار."; return; }
      const tot = numv("fTotal");
      if (asset === "gold" && !(tot > 0)) { m.textContent = "حط المبلغ."; return; }
      if (asset === "usd" && (p === null || !(p >= 0))) { m.textContent = "حط السعر."; return; }
      const gross = asset === "gold" ? tot : Math.round(q * p * 1000) / 1000;
      const fund = optVal("fund") || "balance";
      Object.assign(row, { qty: q, unit_price: asset === "gold" ? Math.round(tot / q * 10000) / 10000 : p,
        from_balance: fund === "balance",
        funding: fund === "balance" ? "رصيد الدينار" : fund === "bhjabha" ? "فلوس بحجابها" : (val("fFundOther") || "مكان آخر") });
      if (asset === "gold") {
        Object.assign(row, { condition: optVal("cond"), karat: optVal("karat") ? Number(optVal("karat")) : null, item: val("fItem"), total_lyd: gross });
      } else Object.assign(row, { usd_type: optVal("utype"), total_lyd: gross });
      if (kind === "sell") {
        const r = KBCalc.compute(S.tx.filter(t => t.id !== id), {});
        const held = asset === "gold"
          ? ((r.gold.list.find(x => x.cond === row.condition && (x.karat || null) === (row.karat || null)) || { q: 0 }).q)
          : r.usd[row.usd_type].q;
        if (q > held + 1e-9 && !confirm(`عندك ${nf(held, 3)} بس من النوع هذا، وتبي تبيع ${nf(q, 3)}. نكملوا؟`)) return;
      }
    } else {
      if (!(q > 0)) { m.textContent = "حط المبلغ."; return; }
      Object.assign(row, { qty: q, total_lyd: q, funding: row.note });
    }
    const btn = $("#fSave"); btn.disabled = true;
    try { id ? await store.updateTx(id, row) : await store.insertTx(row); }
    catch (e) { m.textContent = "ما تحفظتش: " + (e.message || e); btn.disabled = false; return; }
    closeSheet(); toast(id ? "تم التعديل" : "تم الحفظ"); await loadAll(); render();
  }

  function detailSheet(t) {
    const rows = [["التاريخ", dmy(t.tx_date)]];
    if (t.asset === "gold") rows.push(["الحالة", COND_AR[t.condition]], ["العيار", t.karat || "مش محدد"], ["القطعة", esc(t.item || "—")], ["الوزن", nf(t.qty, 3) + " جم"], [t.kind === "sell" ? "اللي قبضته" : "اللي دفعته", nf(t.total_lyd) + " د.ل"], ["سعر الجرام", nf(t.unit_price) + " د.ل"]);
    if (t.asset === "usd") rows.push(["النوع", t.usd_type === "card" ? "بطاقة" : "كاش"], ["المبلغ", "$" + nf(t.qty)], ["السعر", nf(t.unit_price, 3)], ["المجموع", nf(t.total_lyd) + " د.ل"]);
    if (t.asset === "lyd") rows.push(["المبلغ", nf(t.total_lyd) + " د.ل"]);
    if (t.asset !== "lyd") rows.push([t.kind === "sell" ? "الفلوس مشت لـ" : "الفلوس من", esc(t.funding || (t.from_balance !== false ? "رصيد الدينار" : "—"))]);
    if (t.note) rows.push(["ملاحظة", esc(t.note)]);
    openSheet(`<h2>${mvTitle(t)}</h2>${rows.map(([a, b]) => `<div class="detail"><span>${a}</span><span>${b}</span></div>`).join("")}
      <div style="height:14px"></div><button class="btn ${t.asset}" data-act="edit" data-id="${esc(t.id)}">تعديل</button>
      <button class="btn danger" data-act="del" data-id="${esc(t.id)}">مسح الحركة</button>`);
  }

  function pricesSheet(which) {
    const p = S.prices || {};
    const fields = which === "gold" ? [["gold18", "عيار 18"], ["gold21", "عيار 21"], ["gold24", "عيار 24"]] : [["usd_cash", "دولار كاش"], ["usd_card", "دولار بطاقة"]];
    openSheet(`<h2>${which === "gold" ? "سعر جرام الكسر اليوم" : "سعر الدولار اليوم"}</h2>
      <div class="muted small" style="margin-bottom:12px">اللي تقبضه لو بعت توا. خليه فاضي لو ما تبيش.</div>
      ${fields.map(([k, l]) => `<div class="field"><label>${l}</label><input id="p_${k}" type="text" inputmode="decimal" autocomplete="off" class="numin" value="${p[k] ?? ""}"></div>`).join("")}
      <div class="msg" id="pMsg"></div><button class="btn ${which}" id="pSave">حفظ</button><button class="btn ghost" data-close>إلغاء</button>`);
    $("#pSave").onclick = async () => {
      const row = { gold18: p.gold18 ?? null, gold21: p.gold21 ?? null, gold24: p.gold24 ?? null, usd_cash: p.usd_cash ?? null, usd_card: p.usd_card ?? null };
      for (const [k] of fields) { const v = numv("p_" + k); if (v !== null && !(v >= 0)) { $("#pMsg").textContent = "في رقم مش مظبوط."; return; } row[k] = v; }
      try { await store.insertPrices(row); } catch (e) { $("#pMsg").textContent = "ما تحفظتش: " + (e.message || e); return; }
      closeSheet(); toast("تم حفظ السعر"); await loadAll(); render();
    };
  }

  function settingsSheet() {
    openSheet(`<h2>الإعدادات</h2><div class="muted small" style="margin-bottom:12px">${DEMO ? "نسخة تجربة" : esc(S.user?.email || "")}</div>
      <button class="btn ghost" data-act="export">تنزيل نسخة احتياطية</button>
      ${DEMO ? `<button class="btn ghost" data-act="demo-reset">رجّع بيانات التجربة</button>` : `<button class="btn ghost" data-act="pin-change">تغيير الرقم السري</button>
      <button class="btn ghost" data-act="lock">قفل المنظومة</button><button class="btn danger" data-act="logout">خروج من الحساب</button>`}
      <button class="btn ghost" data-close>سكّر</button>`);
  }

  // ---------- events ----------
  document.addEventListener("click", async e => {
    const el = e.target.closest("[data-close],[data-tab],[data-tab-go],[data-act],[data-mv],[data-gf],.opt");
    if (!el) return;
    if (el.classList.contains("opt")) {
      el.parentElement.querySelectorAll(".opt").forEach(b => b.classList.toggle("on", b === el));
      const name = el.parentElement.dataset.opt;
      if (name === "fund") $("#fFundOther")?.classList.toggle("hidden", el.dataset.v !== "other");
      if (name === "kind") $("#sheet").dispatchEvent(new Event("input"));
      return;
    }
    if (el.hasAttribute("data-close")) return closeSheet();
    if (el.dataset.tab) return go(el.dataset.tab);
    if (el.dataset.tabGo) return go(el.dataset.tabGo);
    if (el.dataset.gf) { S.goldFilter = el.dataset.gf; return render(); }
    if (el.dataset.mv) { const t = S.tx.find(x => x.id === el.dataset.mv); if (t) detailSheet(t); return; }
    const a = el.dataset.act;
    if (a === "add") return addSheet(el.dataset.asset, el.dataset.kind);
    if (a === "settings") return settingsSheet();
    if (a === "prices-gold") return pricesSheet("gold");
    if (a === "prices-usd") return pricesSheet("usd");
    if (a === "edit") { const t = S.tx.find(x => x.id === el.dataset.id); if (t) addSheet(t.asset, t.kind, t); return; }
    if (a === "del") {
      if (!confirm("متأكد تبي تمسح الحركة هذي؟")) return;
      try { await store.deleteTx(el.dataset.id); } catch { toast("ما تمسحتش"); return; }
      closeSheet(); toast("تمسحت"); await loadAll(); render(); return;
    }
    if (a === "export") {
      try {
        const d = await store.exportAll();
        const blob = new Blob([JSON.stringify(Object.assign({ app: "khazina-baha", exported_at: new Date().toISOString() }, d), null, 2)], { type: "application/json" });
        const link = document.createElement("a"); link.href = URL.createObjectURL(blob); link.download = "khazina-baha-" + today() + ".json"; link.click();
        setTimeout(() => URL.revokeObjectURL(link.href), 5000);
      } catch { toast("ما قدرتش نجيب البيانات"); }
      return;
    }
    if (a === "demo-reset") { localStorage.removeItem("kb_demo"); closeSheet(); await loadAll(); render(); return; }
    if (a === "pin-change") { closeSheet(); return pinScreen(true); }
    if (a === "lock") { closeSheet(); S.unlocked = false; return pinScreen(); }
    if (a === "logout") {
      if (!confirm("تبي تطلع من الحساب؟")) return;
      closeSheet(); await S.sb.auth.signOut(); localStorage.removeItem(PIN_KEY); S.user = null; S.unlocked = false; S.tx = []; return route();
    }
  });

  // ---------- auth ----------
  function loginScreen() {
    setNav(false);
    root.innerHTML = `<div class="auth"><img class="logo" src="icons/icon-192.png" alt=""><h1>خزينة بهاء</h1><p class="c">ذهبك ودولارك ودينارك في مكان واحد</p>
      <div class="card"><h3 id="aTitle">${S.signup ? "حساب جديد" : "دخول"}</h3>
      <div class="field"><label>الإيميل</label><input id="aEmail" type="email" autocomplete="email" inputmode="email"></div>
      <div class="field"><label>كلمة السر</label><input id="aPass" type="password" autocomplete="${S.signup ? "new-password" : "current-password"}"></div>
      <div class="msg" id="aMsg"></div><button class="btn" id="aGo">${S.signup ? "سجل" : "دخول"}</button>
      <button class="btn ghost" id="aToggle">${S.signup ? "عندك حساب؟ ادخل" : "أول مرة؟ سجل حساب"}</button></div></div>`;
    $("#aToggle").onclick = () => { S.signup = !S.signup; loginScreen(); };
    $("#aGo").onclick = async () => {
      const email = val("aEmail"), password = $("#aPass").value, m = $("#aMsg"); m.className = "msg";
      if (!email || password.length < 8) { m.textContent = "حط الإيميل وكلمة سر 8 حروف أو أكثر."; return; }
      $("#aGo").disabled = true;
      try {
        if (S.signup) {
          const { data, error } = await S.sb.auth.signUp({ email, password, options: { emailRedirectTo: location.origin + location.pathname } });
          if (error) throw error;
          if (!data.session) { S.signup = false; loginScreen(); const mm = $("#aMsg"); mm.className = "msg ok"; mm.textContent = "بعتنالك إيميل تأكيد. افتحه واضغط الرابط، وبعدها ادخل هنا."; return; }
          S.user = data.session.user;
        } else {
          const { data, error } = await S.sb.auth.signInWithPassword({ email, password });
          if (error) throw error; S.user = data.user;
        }
        route();
      } catch (err) {
        m.textContent = /Invalid login/i.test(err.message) ? "الإيميل أو كلمة السر غلط." : /not confirmed/i.test(err.message) ? "لازم تأكد الإيميل الأول." : "صار خطأ: " + err.message;
        $("#aGo").disabled = false;
      }
    };
  }

  let pin = "", stage = "enter", first = "";
  function pinScreen(forceSet) {
    setNav(false); pin = ""; first = "";
    stage = (forceSet || !localStorage.getItem(PIN_KEY)) ? "set1" : "enter";
    root.innerHTML = `<div class="auth"><img class="logo" src="icons/icon-192.png" alt=""><h1>خزينة بهاء</h1>
      <p class="c" id="pTitle">${stage === "enter" ? "اكتب الرقم السري" : "اختار رقم سري من 4 أرقام"}</p>
      <div class="dots" id="dots"><i></i><i></i><i></i><i></i></div>
      <div class="pad">${["1", "2", "3", "4", "5", "6", "7", "8", "9", "", "0", "⌫"].map(k => `<button data-k="${k}" ${k ? "" : 'style="visibility:hidden"'}>${k}</button>`).join("")}</div>
      <div class="pin-msg" id="pMsg"></div></div>`;
    root.querySelector(".pad").onclick = e => { const k = e.target.closest("button")?.dataset.k; if (k !== undefined) pinKey(k); };
  }
  const dots = () => $("#dots") && [...$("#dots").children].forEach((d, i) => d.classList.toggle("f", i < pin.length));
  async function pinKey(k) {
    if (k === "⌫") { pin = pin.slice(0, -1); return dots(); }
    if (!/^\d$/.test(k) || pin.length >= 4) return;
    pin += k; dots(); if (pin.length < 4) return;
    const h = await sha("kb:" + (S.user?.id || "") + ":" + pin);
    if (stage === "enter") {
      if (h === localStorage.getItem(PIN_KEY)) { S.unlocked = true; route(); }
      else { $("#pMsg").textContent = "الرقم غلط، عاود."; pin = ""; setTimeout(dots, 150); }
    } else if (stage === "set1") { first = h; pin = ""; stage = "set2"; $("#pTitle").textContent = "عاود اكتبه للتأكيد"; setTimeout(dots, 150); }
    else if (h === first) { localStorage.setItem(PIN_KEY, h); S.unlocked = true; toast("تم حفظ الرقم السري"); route(); }
    else { pinScreen(true); $("#pMsg").textContent = "الرقمين مش زي بعض، ابدا من جديد."; }
  }
  document.addEventListener("visibilitychange", () => {
    if (DEMO) return;
    if (document.hidden) S.hiddenAt = Date.now();
    else if (S.unlocked && S.hiddenAt && Date.now() - S.hiddenAt > LOCK_MS) { S.unlocked = false; closeSheet(); pinScreen(); }
  });

  async function route() {
    if (DEMO) { await loadAll(); return render(); }
    if (!S.user) return loginScreen();
    if (!S.unlocked) return pinScreen();
    await loadAll(); render();
  }

  async function init() {
    if (!DEMO && navigator.serviceWorker) navigator.serviceWorker.register("sw.js").catch(() => {});
    if (DEMO) return route();
    if (!cfg.SUPABASE_URL || !window.supabase) { root.innerHTML = `<div class="auth"><h1>خزينة بهاء</h1><p class="c">ما قدرتش نتصل، شوف الإنترنت.</p></div>`; return; }
    S.sb = window.supabase.createClient(cfg.SUPABASE_URL, cfg.SUPABASE_KEY, { auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true } });
    const { data } = await S.sb.auth.getSession();
    S.user = data.session?.user || null;
    S.sb.auth.onAuthStateChange((_e, s) => { S.user = s?.user || null; });
    route();
  }
  init();
})();
