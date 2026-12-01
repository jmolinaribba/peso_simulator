// Peso-protection engine: pure, seeded, no DOM. Works in browser (window.PS) and Node (module.exports).
(function (root) {
  function rng(seed) { let a = seed >>> 0; return () => { a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }
  function normal(r) { const u = r() || 1e-12, v = r(); return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v); }

  const DEFAULTS = { months: 24, capital: 1e6, contrib: 0, o0: 1000, gap0: 0.4, gapT: 0.3, kGap: 0.1, sGap: 0.03,
    crawl: 0.02, pi: 0.04, sPi: 0.01, spread: 0.02, stFee: 0.005, stApy: 0.04, bondY: 0.06, bondM: 24, bondFee: 0.002,
    eqMu: 0.10, eqSigma: 0.20, eqFee: 0.006, tna: 0.30, seed: 42, shocks: [] };

  // Shock kinds: deval (official jump), gap (parallel-gap jump), inflation (extra monthly pi), bondyield (real yield +),
  // default (bond haircut), depeg (stablecoin loses `size`, half-life 1 month), crash (equity drop)
  function genPath(P, seed) {
    const r = rng(seed), N = P.months, A = k => new Array(N + 1).fill(k);
    const O = A(P.o0), G = A(P.gap0), C = A(1), Y = A(P.bondY), F = A(1), D = A(0), S = A(1), Pm = A(0);
    const sh = (t, k) => P.shocks.filter(s => s.t === t && s.k === k).reduce((a, s) => a + s.size, 0);
    Pm[0] = O[0] * (1 + G[0]);
    for (let t = 1; t <= N; t++) {
      const z1 = normal(r), z2 = normal(r), z3 = normal(r); // always 3 draws: shocks never shift the random stream
      C[t] = C[t - 1] * (1 + Math.max(-0.5, P.pi + P.sPi * z1 + sh(t, 'inflation')));
      O[t] = O[t - 1] * (1 + P.crawl) * (1 + sh(t, 'deval'));
      G[t] = Math.max(-0.5, G[t - 1] + P.kGap * (P.gapT - G[t - 1]) + P.sGap * z2 + sh(t, 'gap'));
      Y[t] = Y[t - 1] + sh(t, 'bondyield');
      F[t] = F[t - 1] * (1 - sh(t, 'default'));
      D[t] = D[t - 1] * 0.5 + sh(t, 'depeg');
      S[t] = S[t - 1] * Math.exp((P.eqMu - P.eqSigma ** 2 / 2) / 12 + P.eqSigma * Math.sqrt(1 / 12) * z3) * (1 - sh(t, 'crash'));
      Pm[t] = O[t] * (1 + G[t]);
    }
    return { P, O, G, C, Y, F, D, S, Pm };
  }

  // Instrument registry: add one entry to add an instrument. mid = ARS mark per unit; fee = one-way cost;
  // acc = per-month unit yield; mat = maturity month (settled at mid, no fee).
  const INSTR = {
    ars:    { n: 'Pesos (base)',  mid: () => 1, fee: () => 0 },
    usd:    { n: 'USD efectivo',  mid: (p, t) => p.Pm[t], fee: P => P.spread / 2 },
    stable: { n: 'Stablecoin',    mid: (p, t) => p.Pm[t] * (1 - p.D[t]), fee: P => P.stFee, acc: P => (1 + P.stApy) ** (1 / 12) - 1 },
    bond:   { n: 'Bono CER',      mid: (p, t) => p.C[t] * p.F[t] / (1 + p.Y[t]) ** ((p.P.bondM - t) / 12), fee: P => P.bondFee, mat: P => P.bondM },
    eq:     { n: 'Inversiones (CEDEAR)', mid: (p, t) => p.S[t] * p.Pm[t], fee: P => P.eqFee },
    plazo:  { n: 'Plazo fijo',    mid: () => 1, fee: () => 0, acc: P => P.tna / 12 },
  };

  function strat(p, id) {
    const P = p.P, ins = INSTR[id], L = [], mat = ins.mat ? ins.mat(P) : Infinity;
    const e = (t, kind, u, ars, px) => L.push({ t, kind, id, u, ars, px });
    let cash = 0, u = 0, inv = 0; const nav = [], real = [];
    for (let t = 0; t <= P.months; t++) {
      if (t > 0 && ins.acc) { const y = u * ins.acc(P); if (y) { e(t, 'YIELD', y, 0, 0); u += y; } }
      if (t === mat && u) { const px = ins.mid(p, t); e(t, 'SELL', -u, u * px, px); cash += u * px; u = 0; }
      const c = t === 0 ? P.capital : (P.contrib || 0);
      if (c) {
        e(t, 'CONTRIB', 0, c, 0); cash += c; inv += c * p.C[0] / p.C[t];
        if (t < mat) { const ask = ins.mid(p, t) * (1 + ins.fee(P)); e(t, 'BUY', c / ask, -c, ask); u += c / ask; cash -= c; }
      }
      nav[t] = cash + u * ins.mid(p, t) * (1 - ins.fee(P)); real[t] = nav[t] * p.C[0] / p.C[t];
    }
    const fin = real[P.months]; let peak = 0, mdd = 0;
    real.forEach(v => { peak = Math.max(peak, v); mdd = Math.min(mdd, v / peak - 1); });
    const s = { id, name: ins.n, L, nav, real, inv, finalReal: fin, ret: fin / inv - 1, mdd };
    s.rec = reconcile(p, s); return s;
  }

  // Independent replay of the ledger: cash + units*bid must equal the engine's NAV, and external flows must add up.
  function reconcile(p, s) {
    const P = p.P, ins = INSTR[s.id]; let cash = 0, u = 0, ext = 0, ok = true;
    for (const x of s.L) {
      cash += x.ars; u += x.u; if (x.kind === 'CONTRIB') ext += x.ars;
      if (x.kind === 'BUY' && Math.abs(x.ars + x.u * x.px) > 1e-9 * Math.abs(x.ars)) ok = false;
    }
    const v = cash + u * ins.mid(p, P.months) * (1 - ins.fee(P));
    const diff = v - s.nav[P.months], extDiff = ext - (P.capital + (P.contrib || 0) * P.months);
    return { ok: ok && Math.abs(diff) < 1e-6 * Math.max(1, Math.abs(v)) && Math.abs(extDiff) < 1e-6, diff, extDiff };
  }

  function simulate(P, seed) {
    P = { ...DEFAULTS, ...P }; const p = genPath(P, seed == null ? P.seed : seed), S = {};
    for (const id in INSTR) S[id] = strat(p, id);
    return { p, S };
  }

  function mc(P, n) {
    P = { ...DEFAULTS, ...P }; const acc = {}; for (const id in INSTR) acc[id] = [];
    for (let i = 0; i < n; i++) { const r = simulate(P, P.seed + i * 7919); for (const id in INSTR) acc[id].push(r.S[id].ret); }
    const out = {};
    for (const id in acc) {
      const a = acc[id].slice().sort((x, y) => x - y), q = f => a[Math.min(n - 1, Math.floor(f * n))];
      out[id] = { name: INSTR[id].n, p5: q(.05), p50: q(.5), p95: q(.95), probLoss: a.filter(v => v < 0).length / n };
    }
    return out;
  }

  function stress(P, shock) {
    P = { ...DEFAULTS, ...P }; const b = simulate(P), a = simulate({ ...P, shocks: [...P.shocks, shock] }), out = {};
    for (const id in INSTR) out[id] = { name: INSTR[id].n, base: b.S[id].finalReal, shocked: a.S[id].finalReal, delta: a.S[id].finalReal / b.S[id].finalReal - 1 };
    return out;
  }

  const PS = { DEFAULTS, rng, normal, genPath, simulate, mc, stress, reconcile, INSTR };
  if (typeof module !== 'undefined') module.exports = PS; else root.PS = PS;
})(typeof window !== 'undefined' ? window : globalThis);
