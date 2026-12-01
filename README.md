# pichichi — peso-protection simulator
Seeded simulator comparing ARS-protection strategies by **real purchasing power** (pesos of month 0).

- `index.html` — UI (params, charts, Monte Carlo table, stress test, ledger/reconciliation, CSV export).
Still missing the engine with the following instruments: 
Instruments: USD cash, stablecoin, CER bond, investments (CEDEAR), plus ARS cash baseline and plazo fijo.
Add one by adding an entry to `INSTR` in `engine.js` (`mid`, `fee`, optional `acc`, `mat`).
