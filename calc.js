// Pure calculation: replay transactions in date order with weighted average cost.
(function (root) {
  function num(x) { const n = Number(x); return isFinite(n) ? n : 0; }

  function order(a, b) {
    if (a.tx_date !== b.tx_date) return a.tx_date < b.tx_date ? -1 : 1;
    return (a.created_at || "") < (b.created_at || "") ? -1 : (a.created_at || "") > (b.created_at || "") ? 1 : 0;
  }

  function compute(txs, prices) {
    const p = prices || {};
    const s = {
      lyd: 0,
      gold: { 18: { q: 0, cost: 0 }, 21: { q: 0, cost: 0 }, 24: { q: 0, cost: 0 } },
      usd: { cash: { q: 0, cost: 0 }, card: { q: 0, cost: 0 } },
      realized: { gold: 0, usd: 0 },
      warnings: []
    };
    const list = (txs || []).slice().sort(order);
    for (const t of list) {
      const qty = num(t.qty), total = num(t.total_lyd);
      if (t.asset === "lyd") {
        s.lyd += t.kind === "in" ? total : -total;
        continue;
      }
      const pos = t.asset === "gold" ? s.gold[t.karat] : s.usd[t.usd_type];
      if (!pos) continue;
      if (t.kind === "buy") {
        pos.q += qty; pos.cost += total; s.lyd -= total;
      } else if (t.kind === "sell") {
        const held = pos.q;
        const avg = held > 0 ? pos.cost / held : 0;
        const covered = Math.min(qty, held);
        if (qty > held + 1e-9) s.warnings.push(t.id);
        const costOut = avg * covered;
        s.realized[t.asset] += total - costOut;
        pos.q = Math.max(0, held - qty);
        pos.cost = pos.q > 0 ? Math.max(0, pos.cost - costOut) : 0;
        s.lyd += total;
      }
    }

    function value(pos, price) {
      const has = price !== null && price !== undefined && price !== "" && isFinite(Number(price));
      const v = has ? pos.q * Number(price) : null;
      return {
        q: pos.q, cost: pos.cost,
        avg: pos.q > 0 ? pos.cost / pos.q : 0,
        value: v,
        pl: v === null ? null : v - pos.cost
      };
    }

    const gold = {
      18: value(s.gold[18], p.gold18), 21: value(s.gold[21], p.gold21), 24: value(s.gold[24], p.gold24)
    };
    const usd = { cash: value(s.usd.cash, p.usd_cash), card: value(s.usd.card, p.usd_card) };

    // a holding with no price yet is counted at its cost so the total is never inflated
    const sumVal = obj => Object.values(obj).reduce((a, x) => a + (x.value === null ? x.cost : x.value), 0);
    const sumPL = obj => Object.values(obj).reduce((a, x) => a + (x.pl === null ? 0 : x.pl), 0);
    const missing = obj => Object.values(obj).some(x => x.q > 0 && x.value === null);

    const goldValue = sumVal(gold), usdValue = sumVal(usd);
    return {
      lyd: s.lyd,
      gold, usd,
      goldValue, usdValue,
      total: s.lyd + goldValue + usdValue,
      unrealized: { gold: sumPL(gold), usd: sumPL(usd) },
      realized: s.realized,
      pl: s.realized.gold + s.realized.usd + sumPL(gold) + sumPL(usd),
      missingPrice: missing(gold) || missing(usd),
      oversold: s.warnings
    };
  }

  const api = { compute };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.KBCalc = api;
})(this);
