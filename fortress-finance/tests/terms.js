// First-run Terms of Service / Privacy Policy acceptance: node fortress-finance/tests/terms.js
const { chromium } = require('playwright');
const path = require('path');
const fs = require('fs'), http = require('http');
const HTML = path.join(__dirname, '../dist/FortressFinance.html');
// served over http (file:// localStorage can drop a write on an immediate reload)
const server = http.createServer((q, r) => { r.writeHead(200, { 'Content-Type': 'text/html' }); r.end(fs.readFileSync(HTML)); });
let pass = 0, fail = 0;
const ok = (c, m) => { console.log((c ? 'PASS ' : 'FAIL ') + m); c ? pass++ : fail++; };
(async () => {
  await new Promise(r => server.listen(0, '127.0.0.1', r)); const FILE = `http://127.0.0.1:${server.address().port}/`;
  const b = await chromium.launch();
  const ctx = await b.newContext({ viewport: { width: 360, height: 740 } });
  await ctx.addInitScript(() => { try { localStorage.setItem('wt.demoDone', '1'); localStorage.setItem('wt.setupWizard', '0'); localStorage.setItem('wt.tour', '0'); } catch (e) { } });
  const page = await ctx.newPage(); const errors = []; page.on('pageerror', e => errors.push(e.message));
  await page.goto(FILE);
  await page.waitForSelector('.auth [data-auth=accept]');
  ok(await page.isVisible('text=Welcome to Fortress Finance'), 'terms screen shows on first start');
  ok(await page.$$eval('.auth a', a => a.some(x => /\/terms\/$/.test(x.href)) && a.some(x => /\/privacy\/$/.test(x.href))), 'links to the Terms of Service and Privacy Policy');
  // the links open the full documents inside the app (no browser, works offline)
  await page.click('.auth a[data-legal=terms]');
  ok(await page.isVisible('.legal-view >> text=Fortress Finance Terms of Service') && page.url().startsWith(FILE), 'Terms of Service opens inside the app');
  await page.click('.legal-view a[data-legal=privacy]');
  ok(await page.isVisible('.legal-view h1 >> text=Privacy Policy') && await page.$$eval('.legal-view', v => v.length) === 1, 'its Privacy Policy link switches to the policy in the app');
  ok(await page.evaluate(() => document.querySelector('.legal-body').scrollWidth <= document.querySelector('.legal-body').clientWidth + 1), 'policy fits a 360px screen');
  ok(await page.evaluate(() => window.onAndroidBack && window.onAndroidBack()) === true && !(await page.$('.legal-view')), 'Android back closes it');
  await page.click('.auth a[data-legal=privacy]'); await page.keyboard.press('Escape');
  ok(!(await page.$('.legal-view')) && await page.isVisible('[data-auth=accept]'), 'Escape closes it and the accept screen is still there');
  await page.click('.auth a[data-legal=privacy]'); await page.click('[data-legal-close]');
  ok(!(await page.$('.legal-view')), 'Close button closes it');
  ok(await page.isDisabled('[data-auth=accept]'), 'Agree is disabled until the box is ticked');
  ok(await page.isHidden('.auth .pin-dots'), 'PIN setup waits for acceptance');
  const box = await page.$('.auth-accept'); const bb = await box.boundingBox();
  ok(bb.height >= 44 && bb.width <= 360, 'checkbox row is a 44px target and fits a 360px screen');
  await page.check('[data-terms-ok]');
  ok(await page.isEnabled('[data-auth=accept]'), 'ticking the box enables Agree');
  await page.click('[data-auth=accept]');
  await page.waitForSelector('.auth .pin-dots');
  ok(await page.evaluate(() => localStorage.getItem('wt.termsAccepted')) === '2026-12-19', 'acceptance is saved with the terms version');
  ok(!!(await page.evaluate(() => localStorage.getItem('wt.termsAcceptedAt'))), 'acceptance time is saved');
  await page.waitForTimeout(800); await page.reload(); await page.waitForSelector('.auth .pin-dots');
  ok(!(await page.$('.auth [data-auth=accept]')), 'not asked again after accepting');
  await page.evaluate(() => localStorage.setItem('wt.termsAccepted', '2020-01-01')); await page.reload();
  await page.waitForSelector('.auth [data-auth=accept]');
  ok(await page.isVisible("text=We've updated our terms"), 'asked again when the terms version changes');
  ok(errors.length === 0, 'no page errors' + (errors.length ? ': ' + errors[0] : ''));
  await b.close(); server.close();
  console.log(`\n${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);
})().catch(e => { console.error(e); console.log(`\n${pass} passed, ${fail} failed (aborted)`); server.close(); process.exit(1); });
