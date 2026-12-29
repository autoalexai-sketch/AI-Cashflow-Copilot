// Sign-up events and utm_* forwarding: both are easy to lose in an unrelated
// edit, and nothing on the page looks broken when they are gone.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const read = f => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');

test('app.html reports a requested and a completed sign-up', () => {
  const app = read('app.html');
  assert.equal(app.match(/ph\('capture', 'signup_requested'\)/g).length, 1);
  assert.deepEqual(app.match(/'signup_completed', \{ via: '\w+' \}/g).sort(),
    ["'signup_completed', { via: 'invite' }", "'signup_completed', { via: 'new' }"]);
});

for (const page of ['index.html', 'demo.html']) {
  test(`${page} carries utm tags to product links`, () => {
    const code = read(page).match(/<script>\s*\/\/ Carry utm_\*([\s\S]*?)<\/script>/)[1].replace(/^[^\n]*\n/, '');
    const click = (href, search) => {
      let handler;
      const a = { href, getAttribute() { return this.href; }, setAttribute(_, v) { this.href = v; } };
      new Function('document', 'location', code)({ addEventListener: (_, h) => { handler = h; } }, { search });
      handler({ target: { closest: () => a } });
      return a.href;
    };
    assert.equal(click('/app', '?utm_source=ig&x=1&utm_campaign=c'), '/app?utm_source=ig&utm_campaign=c');
    assert.equal(click('/demo?tour=1', '?utm_source=ig'), '/demo?tour=1&utm_source=ig');
    assert.equal(click('/app?utm_source=own', '?utm_source=ig'), '/app?utm_source=own');
    assert.equal(click('/app', ''), '/app');
  });
}
