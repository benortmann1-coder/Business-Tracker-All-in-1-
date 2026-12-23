// Settings → About → "Check for updates" (android/.../AppUpdater.java), tested against a stand-in
// for the Android bridge, since Drive and Android's installer only run on a real phone.
// Run: NODE_PATH=$(npm root -g) node fortress-finance/tests/updater.js
const { chromium } = require('playwright');
const path = require('path');
const FILE = 'file://' + path.join(__dirname, '../dist/FortressFinance.html');
let pass = 0, fail = 0;
const ok = (c, m) => { console.log((c ? 'PASS ' : 'FAIL ') + m); c ? pass++ : fail++; };
const skipOnb = () => { try { localStorage.setItem('wt.skipOnboarding', '1'); localStorage.setItem('wt.demoDone', '1'); } catch (e) { } };

// kind: 'drive' = sideloaded Drive APK (has the updater), 'play' = Google Play build (no updater)
const fakeBridge = kind => {
  const send = d => setTimeout(() => window.dispatchEvent(new CustomEvent('appupdate', { detail: d })), 30);
  window.__upd = { checks: 0, installs: 0, mode: 'newer' };
  const b = {
    googleDriveSupported: () => true, appVersion: () => '1.9.13 (58)', proEnforced: () => kind === 'play',
    saveFile: () => 'ok:Downloads/x', shareFile: () => 'ok', setReminders() { }, requestNotificationPermission() { }, notificationsEnabled: () => true,
  };
  if (kind === 'drive') Object.assign(b, {
    updaterSupported: () => true,
    updateCheck() {
      window.__upd.checks++;
      const m = window.__upd.mode;
      if (m === 'newer') send({ op: 'check', ok: true, available: true, known: true, version: '1.9.14', current: '1.9.13', sizeMb: 6.4 });
      else if (m === 'same') send({ op: 'check', ok: true, available: false, known: true, version: '1.9.13', current: '1.9.13' });
      else if (m === 'missing') send({ op: 'check', ok: false, notFound: true, error: 'Couldn\'t find the app\'s install file in your Google Drive from inside the app.' });
    },
    updateCheckQuiet() {
      window.__upd.quiet = (window.__upd.quiet || 0) + 1;
      const m = window.__quiet;
      if (m === 'newer') send({ op: 'check', quiet: true, ok: true, available: true, known: true, version: '1.9.14', current: '1.9.13', sizeMb: 6.4 });
      else if (m === 'missing') send({ op: 'check', quiet: true, ok: false, notFound: true, error: 'nope' });
    },
    updateInstall() {
      window.__upd.installs++;
      if (window.__upd.mode === 'permission') { window.__upd.mode = 'newer'; return send({ op: 'install', ok: false, needsPermission: true }); }
      send({ op: 'progress', pct: 50 });
      setTimeout(() => send({ op: 'install', ok: true }), 60);
    },
  });
  window.AndroidBridge = b;
};

(async () => {
  const browser = await chromium.launch();
  const open = async kind => {
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
    await ctx.addInitScript(skipOnb);
    if (kind) await ctx.addInitScript(fakeBridge, kind);
    const page = await ctx.newPage(); const errors = []; page.on('pageerror', e => errors.push(e.message));
    await page.goto(FILE); await page.waitForFunction(() => window.__wtReady);
    await page.evaluate(() => { location.hash = '#/settings/about'; }); await page.waitForTimeout(200);
    return { page, errors };
  };
  const row = page => page.locator('.set-row', { hasText: 'App updates' });

  // 1) Browser version: no update row
  {
    const { page, errors } = await open(null);
    ok(await row(page).count() === 0, 'browser version has no "App updates" row');
    ok(errors.length === 0, 'no page errors (browser)');
  }
  // 2) Google Play build: Play handles updates, no button
  {
    const { page, errors } = await open('play');
    ok(/Google Play keeps Fortress Finance up to date/.test(await row(page).textContent()), 'Play build says Google Play keeps it up to date');
    ok(await row(page).locator('button').count() === 0, 'Play build has no update button');
    ok(errors.length === 0, 'no page errors (Play)');
  }
  // 3) Drive APK: check, newer version found, install
  {
    const { page, errors } = await open('drive');
    ok(await row(page).locator('[data-act=updCheck]').count() === 1, 'Drive APK shows "Check for updates"');
    await row(page).locator('[data-act=updCheck]').click(); await page.waitForTimeout(250);
    ok(/Version 1\.9\.14 is ready \(6\.4 MB\)/.test(await row(page).textContent()), 'shows the newer version and its size');
    await row(page).locator('[data-act=updInstall]').click(); await page.waitForTimeout(300);
    ok(await page.evaluate(() => window.__upd.installs) === 1, 'Download and install calls the app once');
    ok(/Tap Update on the next screen/.test(await page.locator('body').textContent()), 'tells the user to confirm on Android\'s screen');
    await page.evaluate(() => { location.hash = '#/settings'; }); await page.waitForTimeout(150);
    ok(/update ready/.test(await page.locator('.set-item[data-sec=about]').textContent()), 'Settings menu shows "update ready" under About');

    // up to date
    await page.evaluate(() => { location.hash = '#/settings/about'; window.dispatchEvent(new CustomEvent('appupdate', { detail: { op: 'check', ok: true, available: false } })); }); await page.waitForTimeout(200);
    ok(/You have the newest version/.test(await row(page).textContent()), 'up to date: says you have the newest version');

    // Android asks for "Allow from this source" first
    await page.evaluate(() => { window.__upd.mode = 'permission'; window.dispatchEvent(new CustomEvent('appupdate', { detail: { op: 'check', ok: true, available: true, known: true, version: '1.9.14' } })); }); await page.waitForTimeout(150);
    await row(page).locator('[data-act=updInstall]').click(); await page.waitForTimeout(200);
    ok(/Allow from this source/.test(await row(page).textContent()), 'explains the one-time "Allow from this source" step');

    // the APK not visible from the app
    await page.evaluate(() => { window.__upd.mode = 'missing'; window.dispatchEvent(new CustomEvent('appupdate', { detail: { op: 'check', ok: false, notFound: true, error: 'Couldn\'t find the app\'s install file in your Google Drive from inside the app.' } })); }); await page.waitForTimeout(150);
    ok(/open the APK from the Google Drive app/.test(await row(page).textContent()), 'not found: points to opening the file from the Drive app');
    ok(errors.length === 0, 'no page errors (Drive APK)' + (errors.length ? ': ' + errors.join(' | ') : ''));
  }
  // served over http: desktop Chromium can drop localStorage when a file:// page reloads, and the Android app isn't on file://
  const server = require('http').createServer((q, r) => { r.setHeader('content-type', 'text/html'); r.end(require('fs').readFileSync(path.join(__dirname, '../dist/FortressFinance.html'))); });
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  const URL_HTTP = 'http://127.0.0.1:' + server.address().port + '/';
  // 4) The app checks by itself when it opens and shows a bar on every page
  const bar = page => page.locator('.upd-bar');
  const openHome = async (kind, quiet) => {
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
    await ctx.addInitScript(skipOnb); await ctx.addInitScript(q => { window.__quiet = q; }, quiet);
    await ctx.addInitScript(fakeBridge, kind);
    const page = await ctx.newPage(); const errors = []; page.on('pageerror', e => errors.push(e.message));
    await page.goto(URL_HTTP); await page.waitForFunction(() => window.__wtReady); await page.waitForTimeout(400);
    return { page, errors };
  };
  {
    const { page, errors } = await openHome('drive', 'newer');
    ok(/A new version is available/.test(await bar(page).textContent()) && /1\.9\.14/.test(await bar(page).textContent()), 'opening the app shows "A new version is available" by itself');
    ok(await page.evaluate(() => window.__upd.checks) === 0, 'the automatic check never uses the one that can open Google sign-in');
    if (process.env.SHOT) await page.screenshot({ path: process.env.SHOT });
    await page.evaluate(() => { location.hash = '#/bills'; }); await page.waitForTimeout(200);
    ok(await bar(page).count() === 1, 'the bar is on other pages too');
    await page.evaluate(() => { location.hash = '#/settings/about'; }); await page.waitForTimeout(200);
    ok(await bar(page).count() === 0 && /Version 1\.9\.14 is ready/.test(await row(page).textContent()), 'About shows its own row instead of the bar');
    await page.evaluate(() => { location.hash = '#/bills'; }); await page.waitForTimeout(200);
    await bar(page).locator('[data-act=updLater]').click();
    ok(await bar(page).count() === 0, 'Later hides the bar');
    await page.reload(); await page.waitForFunction(() => window.__wtReady); await page.waitForTimeout(400);
    ok(await bar(page).count() === 0, 'Later still holds after reopening the same day');
    const send = d => page.evaluate(x => window.dispatchEvent(new CustomEvent('appupdate', { detail: x })), d);
    await send({ op: 'check', quiet: true, ok: true, available: true, known: true, version: '1.9.15' });
    ok(/1\.9\.15/.test(await bar(page).textContent()), 'an even newer version shows again');
    await page.evaluate(() => { window.__upd.mode = 'permission'; });
    await bar(page).locator('[data-act=updInstall]').click(); await page.waitForTimeout(100);
    ok(/Allow from this source/.test(await bar(page).textContent()), 'Upgrade explains Android\'s one-time permission in the bar');
    await send({ op: 'progress', pct: 50 });
    ok(/50%/.test(await bar(page).textContent()), 'the bar shows progress when the download resumes');
    await send({ op: 'check', quiet: true, ok: true, available: false });
    ok(/50%/.test(await bar(page).textContent()), 'an automatic check doesn\'t interrupt a download');
    await send({ op: 'install', ok: false, error: 'No internet connection.' });
    ok(/didn't install/.test(await bar(page).textContent()) && await bar(page).locator('[data-act=updInstall]').count() === 1, 'a failed download offers Try again');
    ok(errors.length === 0, 'no page errors (notice)' + (errors.length ? ': ' + errors.join(' | ') : ''));
  }
  for (const [kind, quiet, m] of [['drive', 'missing', 'a problem with the automatic check stays silent'], ['play', 'newer', 'Play build never shows the bar']]) {
    const { page } = await openHome(kind, quiet);
    ok(await bar(page).count() === 0 && await page.locator('.toast').count() === 0, m);
  }
  server.close();
  await browser.close();
  console.log(`\n${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
})().catch(e => { console.error(e); console.log(`\n${pass} passed, ${fail} failed (aborted)`); process.exit(1); });
