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
  await browser.close();
  console.log(`\n${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
})().catch(e => { console.error(e); console.log(`\n${pass} passed, ${fail} failed (aborted)`); process.exit(1); });
