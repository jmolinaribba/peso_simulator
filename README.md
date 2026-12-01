# pichichi — peso-protection simulator
Seeded simulator comparing ARS-protection strategies by **real purchasing power** (pesos of month 0).

- `engine.js` — pure engine (FX official/parallel + mean-reverting gap, CPI, shocks, instrument registry, ledger, Monte Carlo, stress). No DOM.
- `index.html` — UI (params, charts, Monte Carlo table, stress test, ledger/reconciliation, CSV export).
- `test/engine.test.js` — `node test/engine.test.js`: closed forms, determinism, ledger reconciliation.
- `expenses_legacy.html` — the previous expenses dashboard.

Instruments: USD cash, stablecoin, CER bond, investments (CEDEAR), plus ARS cash baseline and plazo fijo.
Add one by adding an entry to `INSTR` in `engine.js` (`mid`, `fee`, optional `acc`, `mat`).
