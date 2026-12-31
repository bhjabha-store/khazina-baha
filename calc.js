// خزينة بهاء: pure accounting. Weighted average cost per position, realized on sale, optional valuation.
(function (root) {
  const COND = ["new", "used", "scrap"];
  const KARATS = [18, 21, 24, null];
  const num = x => { const n = Number(x); return isFinite(n) ? n : 0; };
  const order = (a, b) => a.tx_date !== b.tx_date ? (a.tx_date < b.tx_date ? -1 : 1)
    : ((a.created_at || "") < (b.created_at || "") ? -1 : (a.created_at || "") > (b.created_at || "") ? 1 : 0);
  const touchesBalance = t => t.from_balance !== false;

  function blank(extra) { return Object.assign({ q: 0, cost: 0, boughtQ: 0, boughtLyd: 0, soldQ: 0, soldLyd: 0, realized: 0, n: 0 }, extra); }

  function compute(txs, prices) {
    const p = prices || {};
    let lyd = 0;
    const gold = {}; // key "cond|karat"
    const usd = { cash: blank({ type: "cash" }), card: blank({ type: "card" }) };
    const oversold = [];
    for (const t of (txs || []).slice().sort(order)) {
      const qty = num(t.qty), total = num(t.total_lyd);
      if (t.asset === "lyd") { lyd += t.kind === "in" ? total : -total; continue; }
      let pos;
      if (t.asset === "gold") {
        const key = t.condition + "|" + (t.karat || "x");
        pos = gold[key] || (gold[key] = blank({ cond: t.condition, karat: t.karat || null }));
      } else pos = usd[t.usd_type];
      if (!pos) continue;
      pos.n++;
      if (t.kind === "buy") {
        pos.q += qty; pos.cost += total; pos.boughtQ += qty; pos.boughtLyd += total;
        if (touchesBalance(t)) lyd -= total;
      } else {
        const held = pos.q, avg = held > 0 ? pos.cost / held : 0, covered = Math.min(qty, held);
        if (qty > held + 1e-9) oversold.push(t.id);
        const costOut = avg * covered;
        pos.realized += total - costOut;
        pos.q = Math.max(0, held - qty);
        pos.cost = pos.q > 1e-9 ? Math.max(0, pos.cost - costOut) : 0;
        pos.soldQ += qty; pos.soldLyd += total;
        if (touchesBalance(t)) lyd += total;
      }
    }
    const priceFor = pos => pos.type ? p["usd_" + pos.type] : (pos.karat ? p["gold" + pos.karat] : null);
    const finish = pos => {
      const pr = priceFor(pos), has = pr !== null && pr !== undefined && pr !== "" && isFinite(Number(pr)) && Number(pr) > 0;
      pos.avg = pos.q > 1e-9 ? pos.cost / pos.q : 0;
      pos.value = has ? pos.q * Number(pr) : null;
      pos.unrealized = has ? pos.value - pos.cost : null;
      return pos;
    };
    const goldList = Object.values(gold).map(finish)
      .sort((a, b) => COND.indexOf(a.cond) - COND.indexOf(b.cond) || KARATS.indexOf(a.karat) - KARATS.indexOf(b.karat));
    Object.values(usd).forEach(finish);

    const sum = (arr, f) => arr.reduce((s, x) => s + f(x), 0);
    const byCond = {};
    COND.forEach(c => {
      const g = goldList.filter(x => x.cond === c);
      byCond[c] = { grams: sum(g, x => x.q), cost: sum(g, x => x.cost), bought: sum(g, x => x.boughtQ), sold: sum(g, x => x.soldQ), realized: sum(g, x => x.realized), rows: g };
    });
    const usdArr = Object.values(usd);
    const goldCost = sum(goldList, x => x.cost), usdCost = sum(usdArr, x => x.cost);
    const goldValue = sum(goldList, x => x.value === null ? x.cost : x.value);
    const usdValue = sum(usdArr, x => x.value === null ? x.cost : x.value);
    const goldUnreal = sum(goldList, x => x.unrealized || 0), usdUnreal = sum(usdArr, x => x.unrealized || 0);
    return {
      lyd,
      gold: {
        list: goldList, byCond,
        grams: sum(goldList, x => x.q), cost: goldCost, value: goldValue,
        realized: sum(goldList, x => x.realized), unrealized: goldUnreal,
        valued: goldList.some(x => x.q > 0 && x.value !== null),
        unvaluedGrams: sum(goldList.filter(x => x.q > 0 && x.value === null), x => x.q)
      },
      usd: {
        cash: usd.cash, card: usd.card, amount: usd.cash.q + usd.card.q,
        cost: usdCost, value: usdValue, avg: (usd.cash.q + usd.card.q) > 0 ? usdCost / (usd.cash.q + usd.card.q) : 0,
        realized: usd.cash.realized + usd.card.realized, unrealized: usdUnreal,
        valued: usdArr.some(x => x.q > 0 && x.value !== null)
      },
      capital: lyd + goldCost + usdCost,
      worth: lyd + goldValue + usdValue,
      profit: sum(goldList, x => x.realized) + usd.cash.realized + usd.card.realized + goldUnreal + usdUnreal,
      oversold
    };
  }

  const api = { compute, COND, KARATS };
  if (typeof module !== "undefined" && module.exports) module.exports = api; else root.KBCalc = api;
})(this);
