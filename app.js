(function () {
  "use strict";
  const $ = id => document.getElementById(id);
  const cfg = window.KB_CONFIG || {};
  const PIN_KEY = "kb_pin_hash", LOCK_AFTER_MS = 60 * 1000;

  const state = {
    sb: null, user: null, tx: [], prices: null, unlocked: false,
    asset: "gold", kind: "buy", usdType: "cash", editId: null, signup: false, hiddenAt: 0
  };

  // ---------- helpers ----------
  const fmt = (n, d = 2) => (n === null || n === undefined || !isFinite(n)) ? "—" :
    Number(n).toLocaleString("en-US", { maximumFractionDigits: d, minimumFractionDigits: 0 });
  const lyd = n => fmt(n) + " د.ل";
  const signed = n => (n > 0 ? "+" : "") + fmt(n) + " د.ل";
  const cls = n => n > 0.004 ? "pos" : n < -0.004 ? "neg" : "";
  const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const today = () => { const d = new Date(); d.setMinutes(d.getMinutes() - d.getTimezoneOffset()); return d.toISOString().slice(0, 10); };
  const numVal = id => { const v = $(id).value.trim(); return v === "" ? null : Number(v); };
  function toast(t) { const el = $("toast"); el.textContent = t; el.classList.remove("hidden"); clearTimeout(toast._t); toast._t = setTimeout(() => el.classList.add("hidden"), 2200); }
  async function sha(s) {
    const b = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s));
    return [...new Uint8Array(b)].map(x => x.toString(16).padStart(2, "0")).join("");
  }

  const VIEWS = ["vSetup", "vLogin", "vPin", "vHome", "vAdd", "vPrices", "vLog", "vMenu"];
  function show(v) {
    VIEWS.forEach(x => $(x).classList.toggle("hidden", x !== v));
    const inApp = ["vHome", "vAdd", "vPrices", "vLog", "vMenu"].includes(v);
    $("tabs").classList.toggle("hidden", !inApp);
    $("btnMenu").classList.toggle("hidden", !inApp);
    document.querySelectorAll("#tabs button").forEach(b => b.classList.toggle("on", b.dataset.go === v));
    window.scrollTo(0, 0);
  }

  // ---------- auth ----------
  async function init() {
    if ("serviceWorker" in navigator) navigator.serviceWorker.register("sw.js").catch(() => {});
    if (!cfg.SUPABASE_URL || !cfg.SUPABASE_KEY || !window.supabase) { show("vSetup"); return; }
    state.sb = window.supabase.createClient(cfg.SUPABASE_URL, cfg.SUPABASE_KEY, {
      auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true }
    });
    const { data } = await state.sb.auth.getSession();
    state.user = data.session?.user || null;
    state.sb.auth.onAuthStateChange((_e, session) => { state.user = session?.user || null; });
    route();
  }

  function route() {
    if (!state.user) { show("vLogin"); return; }
    if (!state.unlocked) { startPin(); return; }
    loadAll().then(() => { renderHome(); show("vHome"); });
  }

  $("btnToggleSignup").onclick = () => {
    state.signup = !state.signup;
    $("loginTitle").textContent = state.signup ? "حساب جديد" : "دخول";
    $("btnLogin").textContent = state.signup ? "سجل" : "دخول";
    $("btnToggleSignup").textContent = state.signup ? "عندك حساب؟ ادخل" : "أول مرة؟ سجل حساب";
    $("loginPass").autocomplete = state.signup ? "new-password" : "current-password";
    $("loginMsg").textContent = "";
  };

  $("btnLogin").onclick = async () => {
    const email = $("loginEmail").value.trim(), password = $("loginPass").value;
    const msg = $("loginMsg"); msg.className = "msg";
    if (!email || password.length < 8) { msg.textContent = "حط الإيميل وكلمة سر 8 حروف أو أكثر."; return; }
    $("btnLogin").disabled = true;
    try {
      if (state.signup) {
        const { data, error } = await state.sb.auth.signUp({ email, password, options: { emailRedirectTo: location.href.split("#")[0] } });
        if (error) throw error;
        if (!data.session) {
          msg.className = "msg ok";
          msg.textContent = "بعتنالك إيميل تأكيد. افتحه واضغط الرابط، وبعدها ارجع هنا وادخل.";
          state.signup = true; $("btnToggleSignup").click();
          return;
        }
        state.user = data.session.user;
      } else {
        const { data, error } = await state.sb.auth.signInWithPassword({ email, password });
        if (error) throw error;
        state.user = data.user;
      }
      $("loginPass").value = "";
      route();
    } catch (e) {
      msg.textContent = /Invalid login/i.test(e.message) ? "الإيميل أو كلمة السر غلط." :
        /not confirmed/i.test(e.message) ? "لازم تأكد الإيميل الأول من الرسالة اللي جاتك." : "صار خطأ: " + e.message;
    } finally { $("btnLogin").disabled = false; }
  };

  // ---------- PIN ----------
  let pinBuf = "", pinStage = "enter", pinFirst = "";
  function startPin(forceSet) {
    pinBuf = ""; pinFirst = "";
    pinStage = (forceSet || !localStorage.getItem(PIN_KEY)) ? "set1" : "enter";
    $("pinTitle").textContent = pinStage === "enter" ? "اكتب الرقم السري" : "اختار رقم سري من 4 أرقام";
    $("pinMsg").textContent = ""; drawDots(); show("vPin");
  }
  function drawDots() { [...$("pinDots").children].forEach((d, i) => d.classList.toggle("f", i < pinBuf.length)); }
  (function buildPad() {
    const keys = ["1", "2", "3", "4", "5", "6", "7", "8", "9", "", "0", "⌫"];
    keys.forEach(k => {
      const b = document.createElement("button");
      b.textContent = k; if (!k) b.style.visibility = "hidden";
      b.onclick = () => pinKey(k);
      $("pinPad").appendChild(b);
    });
  })();
  async function pinKey(k) {
    if (k === "⌫") { pinBuf = pinBuf.slice(0, -1); drawDots(); return; }
    if (!/\d/.test(k) || pinBuf.length >= 4) return;
    pinBuf += k; drawDots();
    if (pinBuf.length < 4) return;
    const h = await sha("kb:" + (state.user?.id || "") + ":" + pinBuf);
    if (pinStage === "enter") {
      if (h === localStorage.getItem(PIN_KEY)) { state.unlocked = true; route(); }
      else { $("pinMsg").textContent = "الرقم غلط، عاود."; pinBuf = ""; setTimeout(drawDots, 150); }
    } else if (pinStage === "set1") {
      pinFirst = h; pinBuf = ""; pinStage = "set2";
      $("pinTitle").textContent = "عاود اكتبه للتأكيد"; setTimeout(drawDots, 150);
    } else {
      if (h === pinFirst) { localStorage.setItem(PIN_KEY, h); state.unlocked = true; toast("تم حفظ الرقم السري"); route(); }
      else { $("pinMsg").textContent = "الرقمين مش زي بعض، ابدا من جديد."; startPin(true); }
    }
  }
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) state.hiddenAt = Date.now();
    else if (state.unlocked && state.hiddenAt && Date.now() - state.hiddenAt > LOCK_AFTER_MS) { state.unlocked = false; startPin(); }
  });

  // ---------- data ----------
  async function loadAll() {
    const [t, p] = await Promise.all([
      state.sb.from("tx").select("*").order("tx_date", { ascending: false }).order("created_at", { ascending: false }),
      state.sb.from("prices").select("*").order("created_at", { ascending: false }).limit(1)
    ]);
    if (t.error || p.error) { toast("ما قدرتش نجيب البيانات، شوف الإنترنت"); return; }
    state.tx = t.data || []; state.prices = (p.data || [])[0] || null;
  }

  // ---------- home ----------
  function renderHome() {
    const r = KBCalc.compute(state.tx, state.prices || {});
    $("hTotal").textContent = lyd(r.total);
    $("hPL").textContent = (r.pl >= 0 ? "ربح " : "خسارة ") + fmt(Math.abs(r.pl)) + " د.ل";
    $("hPL").className = "pl " + cls(r.pl);
    const p = state.prices;
    $("hPriceAge").textContent = !p ? "ما دخلتش أسعار لتوا. ادخل «الأسعار» وحط سعر اليوم." :
      "الأسعار المحطوطة من " + new Date(p.created_at).toLocaleString("ar-LY", { dateStyle: "medium", timeStyle: "short" }) +
      (r.missingPrice ? " · فيه حاجة بدون سعر محسوبة بتكلفتها" : "");

    $("gRows").innerHTML = [18, 21, 24].map(k => {
      const g = r.gold[k];
      if (g.q <= 0) return `<tr class="empty"><td>${k}</td><td colspan="4">ما عندكش</td></tr>`;
      return `<tr><td>${k}</td><td>${fmt(g.q, 3)} جم</td><td>${fmt(g.avg)}</td><td>${fmt(g.value)}</td>` +
        `<td class="${cls(g.pl)}">${g.pl === null ? "—" : signed(g.pl)}</td></tr>`;
    }).join("");
    $("gValue").textContent = lyd(r.goldValue);
    $("gRealized").textContent = "ربح محقق من البيع: " + signed(r.realized.gold);

    $("uRows").innerHTML = [["cash", "كاش"], ["card", "بطاقة"]].map(([k, name]) => {
      const u = r.usd[k];
      if (u.q <= 0) return `<tr class="empty"><td>${name}</td><td colspan="4">ما عندكش</td></tr>`;
      return `<tr><td>${name}</td><td>$${fmt(u.q)}</td><td>${fmt(u.avg, 3)}</td><td>${fmt(u.value)}</td>` +
        `<td class="${cls(u.pl)}">${u.pl === null ? "—" : signed(u.pl)}</td></tr>`;
    }).join("");
    $("uValue").textContent = lyd(r.usdValue);
    $("uRealized").textContent = "ربح محقق من البيع: " + signed(r.realized.usd);

    $("lValue").textContent = lyd(r.lyd);
    $("lValue").className = "strong " + (r.lyd < 0 ? "neg" : "");
  }

  // ---------- add / edit ----------
  const KINDS = { gold: [["buy", "شراء"], ["sell", "بيع"]], usd: [["buy", "شراء"], ["sell", "بيع"]], lyd: [["in", "إضافة"], ["out", "سحب"]] };
  function setAsset(a, kind) {
    state.asset = a;
    document.querySelectorAll("#segAsset button").forEach(b => b.classList.toggle("on", b.dataset.v === a));
    $("fGold").classList.toggle("hidden", a !== "gold");
    $("fUsd").classList.toggle("hidden", a !== "usd");
    $("fLyd").classList.toggle("hidden", a !== "lyd");
    $("totalBox").classList.toggle("hidden", a === "lyd");
    $("segKind").innerHTML = KINDS[a].map(([v, t]) => `<button data-v="${v}">${t}</button>`).join("");
    setKind(kind || KINDS[a][0][0]);
  }
  function setKind(k) {
    state.kind = k;
    document.querySelectorAll("#segKind button").forEach(b => b.classList.toggle("on", b.dataset.v === k));
    $("iGPrice").previousSibling.textContent = k === "sell" ? "سعر بيع الجرام (دينار)" : "سعر الجرام (دينار)";
  }
  function setUsdType(t) {
    state.usdType = t;
    document.querySelectorAll("#segUsdType button").forEach(b => b.classList.toggle("on", b.dataset.v === t));
  }
  $("segAsset").onclick = e => { const v = e.target.dataset?.v; if (v) { setAsset(v); calcTotal(); } };
  $("segKind").onclick = e => { const v = e.target.dataset?.v; if (v) setKind(v); };
  $("segUsdType").onclick = e => { const v = e.target.dataset?.v; if (v) setUsdType(v); };

  function calcTotal() {
    let t = 0;
    if (state.asset === "gold") t = (numVal("iGrams") || 0) * (numVal("iGPrice") || 0);
    else if (state.asset === "usd") t = (numVal("iUsd") || 0) * (numVal("iRate") || 0);
    $("iTotal").textContent = fmt(t);
    return Math.round(t * 1000) / 1000;
  }
  ["iGrams", "iGPrice", "iUsd", "iRate"].forEach(id => $(id).addEventListener("input", calcTotal));

  function resetForm() {
    state.editId = null;
    ["iGrams", "iGPrice", "iUsd", "iRate", "iLyd", "iNote"].forEach(id => $(id).value = "");
    $("iDate").value = today(); $("addMsg").textContent = "";
    $("addTitle").textContent = "عملية جديدة"; $("btnCancelEdit").classList.add("hidden");
    // suggest today's price as a starting point
    const p = state.prices || {};
    if (p.usd_cash) $("iRate").placeholder = "سعر اليوم: " + fmt(p.usd_cash, 3);
    calcTotal();
  }
  function openAdd(asset, kind) { resetForm(); setAsset(asset || state.asset, kind); show("vAdd"); }

  function openEdit(t) {
    resetForm(); state.editId = t.id;
    $("addTitle").textContent = "تعديل عملية"; $("btnCancelEdit").classList.remove("hidden");
    setAsset(t.asset, t.kind);
    if (t.asset === "gold") { $("iKarat").value = String(t.karat); $("iCond").value = t.condition; $("iGrams").value = t.qty; $("iGPrice").value = t.unit_price; }
    if (t.asset === "usd") { setUsdType(t.usd_type); $("iUsd").value = t.qty; $("iRate").value = t.unit_price; }
    if (t.asset === "lyd") $("iLyd").value = t.total_lyd;
    $("iDate").value = t.tx_date; $("iNote").value = t.note || "";
    calcTotal(); show("vAdd");
  }
  $("btnCancelEdit").onclick = () => { resetForm(); show("vLog"); renderLog(); };

  $("btnSave").onclick = async () => {
    const m = $("addMsg"); m.className = "msg"; m.textContent = "";
    const a = state.asset, row = { asset: a, kind: state.kind, tx_date: $("iDate").value || today(), note: $("iNote").value.trim() || null,
      karat: null, condition: null, usd_type: null, unit_price: null };
    if (a === "gold") {
      const g = numVal("iGrams"), pr = numVal("iGPrice");
      if (!(g > 0) || !(pr >= 0) || pr === null) { m.textContent = "حط الوزن وسعر الجرام."; return; }
      Object.assign(row, { karat: Number($("iKarat").value), condition: $("iCond").value, qty: g, unit_price: pr, total_lyd: calcTotal() });
    } else if (a === "usd") {
      const q = numVal("iUsd"), r = numVal("iRate");
      if (!(q > 0) || r === null || !(r >= 0)) { m.textContent = "حط كم دولار وسعره."; return; }
      Object.assign(row, { usd_type: state.usdType, qty: q, unit_price: r, total_lyd: calcTotal() });
    } else {
      const v = numVal("iLyd");
      if (!(v > 0)) { m.textContent = "حط المبلغ."; return; }
      Object.assign(row, { qty: v, total_lyd: v });
    }
    // warn before selling more than is held
    if (row.kind === "sell") {
      const others = state.tx.filter(t => t.id !== state.editId);
      const r = KBCalc.compute(others, {});
      const held = a === "gold" ? r.gold[row.karat].q : r.usd[row.usd_type].q;
      if (row.qty > held + 1e-9 && !confirm(`عندك ${fmt(held, 3)} بس، وتبي تبيع ${fmt(row.qty, 3)}. نكملوا؟`)) return;
    }
    $("btnSave").disabled = true;
    const q = state.editId ? state.sb.from("tx").update(row).eq("id", state.editId) : state.sb.from("tx").insert(row);
    const { error } = await q;
    $("btnSave").disabled = false;
    if (error) { m.textContent = "ما تحفظتش: " + error.message; return; }
    toast(state.editId ? "تم التعديل" : "تم الحفظ");
    const wasEdit = !!state.editId;
    await loadAll(); resetForm();
    if (wasEdit) { renderLog(); show("vLog"); } else { renderHome(); show("vHome"); }
  };

  // ---------- prices ----------
  function fillPrices() {
    const p = state.prices || {};
    [["p18", "gold18"], ["p21", "gold21"], ["p24", "gold24"], ["pCash", "usd_cash"], ["pCard", "usd_card"]].forEach(([id, k]) => {
      $(id).value = ""; $(id).placeholder = p[k] != null ? "آخر سعر: " + fmt(p[k], 3) : "";
    });
    $("pLast").textContent = p.created_at ? "آخر تحديث: " + new Date(p.created_at).toLocaleString("ar-LY", { dateStyle: "medium", timeStyle: "short" }) : "";
    $("priceMsg").textContent = "";
  }
  $("btnSavePrices").onclick = async () => {
    const old = state.prices || {};
    const pick = (id, k) => { const v = numVal(id); return v === null ? (old[k] ?? null) : v; };
    const row = { gold18: pick("p18", "gold18"), gold21: pick("p21", "gold21"), gold24: pick("p24", "gold24"),
      usd_cash: pick("pCash", "usd_cash"), usd_card: pick("pCard", "usd_card") };
    if (Object.values(row).every(v => v === null)) { $("priceMsg").textContent = "حط سعر واحد على الأقل."; return; }
    $("btnSavePrices").disabled = true;
    const { error } = await state.sb.from("prices").insert(row);
    $("btnSavePrices").disabled = false;
    if (error) { $("priceMsg").textContent = "ما تحفظتش: " + error.message; return; }
    toast("تم حفظ الأسعار"); await loadAll(); renderHome(); show("vHome");
  };

  // ---------- log ----------
  const COND = { new: "جديد", used: "مستعمل", scrap: "كسر" };
  function describe(t) {
    if (t.asset === "gold") return `${t.kind === "buy" ? "شراء" : "بيع"} ذهب عيار ${t.karat} (${COND[t.condition]})، ${fmt(t.qty, 3)} جم × ${fmt(t.unit_price)}`;
    if (t.asset === "usd") return `${t.kind === "buy" ? "شراء" : "بيع"} $${fmt(t.qty)} ${t.usd_type === "cash" ? "كاش" : "بطاقة"} × ${fmt(t.unit_price, 3)}`;
    return t.kind === "in" ? "إضافة دينار" : "سحب دينار";
  }
  function renderLog() {
    if (!state.tx.length) { $("logList").innerHTML = `<p class="muted">ما فيش عمليات لتوا.</p>`; return; }
    $("logList").innerHTML = state.tx.map(t => {
      const sign = (t.kind === "buy" || t.kind === "out") ? "−" : "+";
      return `<div class="log-item"><div class="l1"><span>${esc(describe(t))}</span><span>${sign}${fmt(t.total_lyd)}</span></div>` +
        `<div class="l2">${esc(t.tx_date)}${t.note ? " · " + esc(t.note) : ""}</div>` +
        `<div class="acts"><button data-edit="${esc(t.id)}">تعديل</button><button class="del" data-del="${esc(t.id)}">مسح</button></div></div>`;
    }).join("");
  }
  $("logList").onclick = async e => {
    const ed = e.target.dataset?.edit, del = e.target.dataset?.del;
    if (ed) { const t = state.tx.find(x => x.id === ed); if (t) openEdit(t); }
    if (del) {
      if (!confirm("متأكد تبي تمسح العملية هذي؟")) return;
      const { error } = await state.sb.from("tx").delete().eq("id", del);
      if (error) { toast("ما تمسحتش"); return; }
      toast("تمسحت"); await loadAll(); renderLog();
    }
  };

  // ---------- menu ----------
  $("btnMenu").onclick = () => { $("whoami").textContent = state.user?.email || ""; show("vMenu"); };
  $("btnExport").onclick = async () => {
    const [t, p] = await Promise.all([state.sb.from("tx").select("*"), state.sb.from("prices").select("*")]);
    if (t.error || p.error) { toast("ما قدرتش نجيب البيانات"); return; }
    const blob = new Blob([JSON.stringify({ app: "khazina-baha", exported_at: new Date().toISOString(), tx: t.data, prices: p.data }, null, 2)], { type: "application/json" });
    const a = document.createElement("a"); a.href = URL.createObjectURL(blob);
    a.download = "khazina-baha-" + today() + ".json"; a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  };
  $("btnChangePin").onclick = () => startPin(true);
  $("btnLock").onclick = () => { state.unlocked = false; startPin(); };
  $("btnLogout").onclick = async () => {
    if (!confirm("تبي تطلع من الحساب؟")) return;
    await state.sb.auth.signOut(); localStorage.removeItem(PIN_KEY);
    state.user = null; state.unlocked = false; state.tx = []; route();
  };

  // ---------- navigation ----------
  $("tabs").onclick = e => {
    const b = e.target.closest("button"); if (!b) return;
    const v = b.dataset.go;
    if (v === "vAdd") { openAdd(); return; }
    if (v === "vPrices") fillPrices();
    if (v === "vLog") renderLog();
    if (v === "vHome") renderHome();
    show(v);
  };
  document.querySelectorAll("[data-quick]").forEach(b => b.onclick = () => openAdd("lyd", b.dataset.quick === "lyd-in" ? "in" : "out"));

  init();
})();
