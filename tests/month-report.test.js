// Monthly close report: one month of the books plus the running balance.
const test = require('node:test');
const assert = require('node:assert/strict');
const { monthReport, computeTotals } = require('../calc.js');

const tx = (type, amount, date, extra = {}) => ({ type, amount, date, status: 'verified', account: 'Bank', partnerSlot: 'owner', ...extra });
const OPTS = { taxRate: 10, shareA: 50, shareB: 50, drawMode: 'advance' };
const books = [
  tx('income', 1000, '2026-10-31'), tx('expense', 200, '2026-10-01'),
  tx('income', 500, '2026-11-01'), tx('draw', 300, '2026-11-15'), tx('expense', 100, '2026-11-30'),
  tx('income', 9999, '2026-12-01')
];

test('the month counts only its own entries', () => {
  const { month } = monthReport(books, OPTS, '2026-11');
  assert.deepEqual(month, {
    income: 500, expenses: 100, reserve: 40, distributable: 360,
    partnerA: { labor: 300, share: 180, total: -120 },
    partnerB: { labor: 0, share: 180, total: 180 }
  });
});

test('the running balance stops at the end of the month', () => {
  const { cumulative } = monthReport(books, OPTS, '2026-11');
  assert.equal(cumulative.income, 1500);
  assert.equal(cumulative.partnerA.total, 540 - 300);
  assert.equal(cumulative.partnerB.total, 540);
});

test('pending and rejected entries do not count', () => {
  const extra = [tx('income', 70, '2026-11-05', { status: 'pending' }), tx('expense', 70, '2026-11-05', { status: 'rejected' })];
  assert.deepEqual(monthReport(books.concat(extra), OPTS, '2026-11'), monthReport(books, OPTS, '2026-11'));
});

test('a month without entries is zero and keeps the balance', () => {
  const only = books.slice(0, 2);
  const r = monthReport(only, OPTS, '2026-11');
  assert.equal(r.month.income, 0);
  assert.equal(r.month.partnerB.total, 0);
  assert.equal(r.cumulative.partnerB.total, 360);
});

test('a loss-making month lowers the reserve set aside earlier', () => {
  const { month } = monthReport([tx('income', 1000, '2026-10-10'), tx('expense', 400, '2026-11-10')], OPTS, '2026-11');
  assert.equal(month.reserve, -40);
  assert.equal(month.distributable, -360);
});

test('months always add up to the running totals (losses, rounding, both modes, share and tax changes)', () => {
  const months = ['2026-08', '2026-09', '2026-10', '2026-11', '2026-12'];
  let seed = 7;
  const rnd = n => (seed = (seed * 16807) % 2147483647) % n;
  for (let run = 0; run < 200; run++) {
    const txs = Array.from({ length: 25 }, () => tx(['income', 'expense', 'expense', 'draw'][rnd(4)], (rnd(200000) + 1) / 100,
      `${months[rnd(5)]}-${String(rnd(28) + 1).padStart(2, '0')}`, { partnerSlot: rnd(2) ? 'owner' : 'member' }));
    const opts = { taxRate: 10, shareA: 33, shareB: 67, drawMode: run % 2 ? 'labor' : 'advance',
      sharePeriods: run % 3 ? null : [{ from: '1900-01-01', shareA: 33 }, { from: '2026-10-12', shareA: 61 }],
      taxPeriods: run % 5 ? null : [{ from: '1900-01-01', taxRate: 10 }, { from: '2026-11-01', taxRate: 19 }] };
    const all = computeTotals(txs, opts);
    const parts = months.map(m => monthReport(txs, opts, m).month);
    const sum = pick => parts.reduce((s, m) => s + Math.round(pick(m) * 100), 0);
    for (const pick of [m => m.income, m => m.expenses, m => m.reserve, m => m.distributable, m => m.partnerA.share, m => m.partnerA.total, m => m.partnerB.share, m => m.partnerB.total]) {
      assert.equal(sum(pick), Math.round(pick(all) * 100));
    }
  }
});
