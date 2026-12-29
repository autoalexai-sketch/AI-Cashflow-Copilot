// Until 2026-12-29 the site used a PostHog key with one wrong letter. PostHog
// drops such events without an error, so months of analytics were lost.
// EXPECTED is the public project key of project 222455 (EU), copied from its
// settings and accepted by PostHog:
//   https://eu-assets.i.posthog.com/array/<key>/config -> 200 (404 = unknown key)
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const EXPECTED = 'phc_mraT3w4Zk57A9qqLysCweuZ6GzNugbHgoK5QDyDKsJTn';

for (const page of ['index.html', 'app.html', 'demo.html']) {
  test(`${page} sends analytics to the right PostHog project`, () => {
    const html = fs.readFileSync(path.join(__dirname, '..', page), 'utf8');
    assert.deepEqual(html.match(/phc_[A-Za-z0-9]+/g), [EXPECTED]);
  });
}

for (const page of ['index.html', 'app.html', 'demo.html']) {
  test(`${page}: no screen recording and no element text in analytics`, () => {
    const html = fs.readFileSync(path.join(__dirname, '..', page), 'utf8');
    const init = html.match(/posthog\.init\('phc_[\s\S]*?\}\);/)[0];
    assert.match(init, /disable_session_recording: true/);
    assert.match(init, /mask_all_text: true/);
  });
}
