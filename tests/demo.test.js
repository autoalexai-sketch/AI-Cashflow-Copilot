// The public demo must tell the same story as the product page: a payout is
// an advance on the partner's own share, so paying A never changes B.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const { computeTotals } = require('../calc.js');

const html = fs.readFileSync(path.join(__dirname, '..', 'demo.html'), 'utf8');
const mode = (html.match(/drawMode:'(\w+)'/) || [])[1];
const start = html.slice(html.indexOf('ДЕМО-РЕЖИМ'));
const txs = eval(start.match(/state\.txs = (\[[\s\S]*?\n    \]);/)[1]);
const opts = { taxRate: 10, shareA: 50, shareB: 50, drawMode: mode };

test('demo: sample payouts leave each partner their own remainder', () => {
  const t = computeTotals(txs, opts);
  assert.strictEqual(t.partnerA.total, 857.5);
  assert.strictEqual(t.partnerB.total, 1757.5);
});

test('demo: paying partner A lowers only A', () => {
  const draw = { type: 'draw', status: 'verified', amount: 600, account: 'Bank', partnerSlot: 'owner' };
  const t = computeTotals(txs.concat(draw), opts);
  assert.strictEqual(t.partnerA.total, 257.5);
  assert.strictEqual(t.partnerB.total, 1757.5);
});

test('demo: every computeTotals/computeProjectSplit call passes the draw mode', () => {
  const calls = html.match(/SBCalc\.compute(?:Totals|ProjectSplit)\([\s\S]*?\}/g);
  assert.ok(calls.length >= 2);
  for (const c of calls) assert.match(c, /drawMode: state\.drawMode/);
});

test('demo: banner is translated in all three languages', () => {
  for (const key of ['demoBannerText', 'demoBannerWhat', 'demoBannerCta', 'demoTitle', 'projSplitPaid', 'partnerToPayLabel']) {
    assert.strictEqual((html.match(new RegExp(key + ":'", 'g')) || []).length, 3, key);
  }
});
