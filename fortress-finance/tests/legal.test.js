// web/legal.js must match the website's Privacy Policy and Terms pages: node --test fortress-finance/tests/legal.test.js
const test = require('node:test'), assert = require('node:assert');
const fs = require('fs');
const sync = require('../legal-sync.js');

test('web/legal.js is up to date with privacy/ and terms/ (run node fortress-finance/legal-sync.js)', () => {
  assert.equal(fs.readFileSync(sync.OUT, 'utf8'), sync.generate());
});
test('both documents are there, with their titles and no website-only parts', () => {
  const g = {}; new Function('window', fs.readFileSync(sync.OUT, 'utf8'))(g);
  for (const k of ['privacy', 'terms']) {
    const d = g.WTLegal[k];
    assert.ok(d.title.length > 5 && d.html.length > 2000, k + ' has text');
    assert.ok(!/<script|data-cookie-settings/i.test(d.html), k + ' has no scripts or cookie links');
  }
  assert.match(g.WTLegal.terms.html, /data-legal="privacy"/, 'the terms link to the policy inside the app');
});
