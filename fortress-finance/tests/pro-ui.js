// Fortress Finance Pro gates in a real browser, against a stand-in for the Android bridge
// (Play Billing itself only runs on a phone installed from Google Play).
// Run: NODE_PATH=$(npm root -g) node fortress-finance/tests/pro-ui.js
const { chromium } = require('playwright');
const path = require('path');
const FILE = 'file://' + path.join(__dirname, '../dist/FortressFinance.html');
const SAMPLE = path.join(__dirname, 'fixtures/sample-data.js'); // made-up test data
let pass = 0, fail = 0;
const ok = (c, m) => { console.log((c ? 'PASS ' : 'FAIL ') + m); c ? pass++ : fail++; };
const skipOnb = () => { try { localStorage.setItem('wt.skipOnboarding', '1'); localStorage.setItem('wt.demoDone', '1'); } catch (e) { } };

// enforced: the Google Play build. owned: what Play says.
// trial: free trial on the monthly plan's offer (ISO period); yTrial: on the yearly plan's
const fakeBridge = ({ enforced, owned, trial, yTrial }) => {
  const send = d => setTimeout(() => window.dispatchEvent(new CustomEvent('wtpro', { detail: d })), 30);
  window.__pro = { enforced, owned, renewing: true, buys: 0, plans: [], restores: 0, backups: 0 };
  window.AndroidBridge = {
    proEnforced: () => window.__pro.enforced, proOwned: () => window.__pro.owned, proPending: () => false,
    proAvailable: () => true, proPrice: () => '$3.99',
    proOffer: () => JSON.stringify({
      monthly: { price: '$3.99', priceMicros: 3990000, currency: 'USD', period: 'P1M', trialPeriod: trial || '', trialCycles: trial ? 1 : 0 },
      yearly: { price: '$29.99', priceMicros: 29990000, currency: 'USD', period: 'P1Y', trialPeriod: yTrial || '', trialCycles: yTrial ? 1 : 0 },
    }),
    proManageUrl: () => window.__pro.owned ? 'https://play.google.com/store/account/subscriptions?sku=fortressfinance_pro_sub&package=com.wealthtrack.app' : '',
    proAutoRenewing: () => window.__pro.owned && window.__pro.renewing,
    proPurchase(plan) { window.__pro.buys++; window.__pro.plans.push(plan); window.__pro.owned = true; send({ op: 'purchase', ok: true, owned: true, pending: false }); },
    proRestore() { window.__pro.restores++; send({ op: 'restore', ok: true, owned: window.__pro.owned, pending: false }); },
    googleDriveSupported: () => true, googleSignIn() { }, googleBackup() { window.__pro.backups++; }, googleRestore() { }, googleRestoreData: () => null,
    saveFile: () => 'ok:Downloads/x', shareFile: () => 'ok', setReminders() { }, requestNotificationPermission() { }, notificationsEnabled: () => true, appVersion: () => '1.6.0 (34)',
  };
};

async function open(browser, bridge) {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
  await ctx.addInitScript(skipOnb); await ctx.addInitScript({ path: SAMPLE });
  if (bridge) await ctx.addInitScript(fakeBridge, bridge);
  const page = await ctx.newPage(); const errors = []; page.on('pageerror', e => errors.push(e.message));
  await page.goto(FILE); await page.waitForFunction(() => window.__wtReady);
  const go = async h => { await page.evaluate(h => { location.hash = h; }, h); await page.waitForTimeout(150); };
  return { page, go, errors, ctx };
}

(async () => {
  const browser = await chromium.launch();

  // 1) browser version: everything unlocked
  {
    const { page, go, errors } = await open(browser, null);
    await go('#/reports'); ok(await page.locator('.pro-page').count() === 0 && /Reports/.test(await page.locator('#main h1').textContent()), 'browser: Reports opens');
    await go('#/smart'); ok(await page.locator('.pro-page').count() === 0, 'browser: Smart Budget opens');
    await go('#/debts'); ok(await page.locator('#pxtra').count() === 1, 'browser: debt payoff planner shows');
    ok(await page.locator('#spDebt').count() === 1 && await page.locator('#main .pro-lock').count() === 0, 'browser: the debt payoff plan (from Smart Budget) shows on the Debt page');
    await go('#/paychecks'); ok(await page.locator('#spPaychecks').count() === 1 && await page.locator('#main .pro-lock').count() === 0, 'browser: the paycheck-by-paycheck plan shows on the Paychecks page');
    await go('#/settings/pro'); ok(/unlocked/i.test(await page.locator('#main').textContent()), 'browser: Pro settings say everything is unlocked');
    ok(errors.length === 0, 'browser: no page errors ' + errors.join(' | '));
  }

  // 2) sideloaded APK (bridge present, not enforced): unlocked
  {
    const { page, go } = await open(browser, { enforced: false, owned: false });
    await go('#/reports'); ok(await page.locator('.pro-page').count() === 0, 'sideloaded APK: Reports opens without buying');
    await go('#/debts'); ok(await page.locator('#pxtra').count() === 1, 'sideloaded APK: payoff planner shows');
  }

  // 3) Google Play build, not bought
  {
    const { page, go, errors } = await open(browser, { enforced: true, owned: false });
    await go('#/reports'); ok(await page.locator('.pro-page').count() === 1 && await page.locator('#main .tbl').count() === 0, 'Play, free: Reports shows the Pro page, not the report');
    await go('#/smart'); ok(await page.locator('.pro-page').count() === 1, 'Play, free: Smart Budget shows the Pro page');
    await go('#/debts');
    ok(await page.locator('#pxtra').count() === 0 && await page.locator('.pro-lock [data-act=proUpgrade]').count() === 1, 'Play, free: payoff planner locked, debt accounts still listed');
    ok(await page.locator('.debt-row:not(.debt-head)').count() > 0, 'Play, free: debts themselves are still shown');
    // the plans that moved out of Smart Budget stay Pro on their new pages
    ok(await page.locator('#spDebt').count() === 0 && await page.locator('#debtWhatIf').count() === 0, 'Play, free: the debt payoff plan and the what-if calculator are both locked');
    await go('#/paychecks');
    ok(await page.locator('#spPaychecks').count() === 0 && await page.locator('#main .sp-card').count() === 0 && await page.locator('#pcPlan .pro-lock [data-act=proUpgrade]').count() === 1, 'Play, free: the paycheck-by-paycheck plan is locked on the Paychecks page');
    ok(await page.locator('.pc-statement').count() === 1 && await page.locator('.pc-bills, .pc-lists').count() >= 1, 'Play, free: the paycheck planner itself is still free');
    await go('#/smart/spPaychecks'); ok(await page.evaluate(() => WTApp.ui.route) === 'paychecks' && await page.locator('#spPaychecks').count() === 0 && await page.locator('#pcPlan .pro-lock').count() === 1, 'Play, free: an old link to the paycheck plan opens Paychecks with the plan locked');
    await go('#/smart/spDebt'); ok(await page.evaluate(() => WTApp.ui.route) === 'debts' && await page.locator('#spDebt').count() === 0 && await page.locator('.pro-lock [data-act=proUpgrade]').count() === 1, 'Play, free: an old link to the debt plan opens Debt with the plan locked');
    await go('#/bills'); ok(await page.locator('.pro-page').count() === 0, 'Play, free: Bills is free');
    await go('#/history'); ok(await page.locator('.pro-page').count() === 0, 'Play, free: History list is free');
    // export -> upgrade dialog instead of a file
    await go('#/settings/data');
    await page.locator('[data-act=exportXlsx]').click(); await page.waitForTimeout(100);
    ok(await page.locator('.modal h2', { hasText: 'Fortress Finance Pro' }).count() === 1, 'Play, free: Excel export opens the Pro dialog');
    ok(/\$3\.99/.test(await page.locator('.modal').textContent()) && await page.locator('.modal [data-act=proRestore]').count() === 1, 'Pro dialog shows the Play price and Restore subscription');
    {
      const t = await page.locator('.modal').textContent();
      ok(/\$3\.99 per month/.test(await page.locator('.modal [data-pro-terms]').textContent()) && /Renews automatically every month until you cancel/.test(t) && /Payments & subscriptions → Subscriptions/.test(t), 'Pro dialog: price per month, auto-renewal and how to cancel');
      ok(!/one purchase|yours for good|one-time|lifetime|no subscription/i.test(t), 'Pro dialog: no one-time purchase wording');
      ok(/Subscribe · \$3\.99\/month/.test(await page.locator('.modal button[type=submit]').textContent()), 'Pro dialog: Subscribe button shows the monthly price');
      // plan picker: Monthly (default) and Yearly, with Play's prices
      const radios = page.locator('.modal .pro-plans input[type=radio][name=plan]');
      ok(await radios.count() === 2 && await page.locator('.modal input[name=plan][value=monthly]').isChecked(), 'Pro dialog: Monthly / Yearly picker, Monthly chosen by default');
      ok(/\$29\.99 per year/.test(await page.locator('.modal .pro-plans').textContent()), 'Pro dialog: Yearly shows its price per year');
      ok((await page.locator('.modal [data-pro-save]').textContent()).trim() === 'Save 37%', 'Pro dialog: Save badge computed from both Play prices (37%)');
      const plans = await page.$$eval('.modal .pro-plan', els => els.map(e => { const r = e.getBoundingClientRect(); return [r.width, r.height]; }));
      ok(plans.every(([w, h]) => h >= 44 && w >= 44), 'Pro dialog: plan choices are at least 44px tall ' + JSON.stringify(plans));
      await page.locator('.modal .pro-plan', { hasText: 'Yearly' }).click(); await page.waitForTimeout(60);
      const ty = await page.locator('.modal [data-pro-terms]').textContent();
      ok(await page.locator('.modal input[name=plan][value=yearly]').isChecked() && /Yearly subscription: \$29\.99 per year/.test(ty) && /Renews automatically every year until you cancel/.test(ty) && /end of the year you've paid for/.test(ty) && /Payments & subscriptions → Subscriptions/.test(ty), 'Pro dialog, Yearly: price per year, renews every year, how to cancel');
      ok(/Subscribe · \$29\.99\/year/.test(await page.locator('.modal button[type=submit]').textContent()), 'Pro dialog, Yearly: Subscribe button shows the yearly price');
      await page.locator('.modal .pro-plan', { hasText: 'Monthly' }).click(); await page.waitForTimeout(60);
      ok(/Monthly subscription: \$3\.99 per month/.test(await page.locator('.modal [data-pro-terms]').textContent()) && /\/month/.test(await page.locator('.modal button[type=submit]').textContent()), 'Pro dialog: switching back to Monthly restores the monthly terms');
    }
    await page.locator('.modal [data-close]').last().click(); await page.waitForTimeout(80);
    // JSON backup stays free
    ok(await page.locator('[data-act=backup]').count() === 1, 'Play, free: file backup button is there');
    await page.locator('[data-act=backup]').click(); await page.waitForTimeout(150);
    ok(await page.locator('.modal h2', { hasText: 'Fortress Finance Pro' }).count() === 0, 'Play, free: file backup does not ask for Pro');
    await page.evaluate(() => { document.querySelectorAll('.overlay').forEach(o => o.remove()); });
    // Drive backup: signed in but not Pro -> no automatic backups, restore still offered
    await page.evaluate(() => { localStorage.removeItem('wt.restoreAfterReset'); WT.saveSettings({ gdrive: { on: true, email: 'alex@example.com' }, account: { email: 'alex@example.com' } }); WTApp.refresh(); });
    await go('#/settings/data');
    const row = page.locator('.set-row', { hasText: 'Google Drive backup' });
    ok(await row.locator('[data-act=gdRestore]').count() === 1 && await row.locator('[data-act=proUpgrade]').count() === 1, 'Play, free: Drive row offers Restore and Get Pro');
    await page.evaluate(() => { WT.markPaid(Object.values(WT.D.instances).find(i => i.status !== 'paid').id); });
    await page.waitForTimeout(400);
    const hide = () => page.evaluate(() => { Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'hidden' }); document.dispatchEvent(new Event('visibilitychange')); Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'visible' }); });
    await hide(); await page.waitForTimeout(150); // leaving the app backs up right away when Drive backup runs
    ok(await page.evaluate(() => window.__pro.backups) === 0, 'Play, free: no automatic Drive backup');
    // buy
    await page.locator('[data-act=proUpgrade]').first().click(); await page.waitForTimeout(100);
    await page.locator('.modal .pro-plan', { hasText: 'Yearly' }).click(); await page.waitForTimeout(60);
    await page.locator('.modal button[type=submit]').click(); await page.waitForTimeout(300);
    ok(await page.evaluate(() => window.__pro.buys) === 1, 'Subscribe starts the Play purchase');
    ok(JSON.stringify(await page.evaluate(() => window.__pro.plans)) === '["yearly"]', 'Subscribe passes the chosen plan id (yearly) to Play');
    ok(await page.locator('.modal h2', { hasText: 'Fortress Finance Pro' }).count() === 0, 'dialog closes once Play confirms');
    await page.evaluate(() => { WT.markPaid(Object.values(WT.D.instances).find(i => i.status !== 'paid').id); }); await page.waitForTimeout(400);
    await hide(); await page.waitForTimeout(150);
    ok(await page.evaluate(() => window.__pro.backups) >= 1, 'after buying: Drive backup runs');
    await go('#/reports'); ok(await page.locator('.pro-page').count() === 0, 'after buying: Reports opens');
    await go('#/debts'); ok(await page.locator('#pxtra').count() === 1 && await page.locator('#spDebt').count() === 1, 'after buying: payoff planner shows');
    await go('#/paychecks'); ok(await page.locator('#spPaychecks').count() === 1 && await page.locator('#pcPlan .pro-lock').count() === 0, 'after buying: paycheck-by-paycheck plan shows');
    await go('#/settings/pro'); ok(/Pro is on/.test(await page.locator('#main').textContent()), 'after buying: Settings says Pro is on');
    {
      const a = page.locator('#main a[data-pro-manage]');
      ok(await a.count() === 1 && await a.getAttribute('href') === 'https://play.google.com/store/account/subscriptions?sku=fortressfinance_pro_sub&package=com.wealthtrack.app' && await a.getAttribute('target') === '_blank', 'subscriber: Settings has Manage subscription (Google Play subscriptions page, opens outside the app)');
      ok(/renews through Google Play/.test(await page.locator('#main').textContent()) && !/renews (monthly|yearly)/.test(await page.locator('#main').textContent()), 'subscriber: Settings says it renews through Google Play (the plan isn\'t reliably known on the phone)');
      // cancelled but not expired: still Pro, says it won't renew
      await page.evaluate(() => { window.__pro.renewing = false; WTApp.refresh(); }); await page.waitForTimeout(100);
      ok(/won't renew/.test(await page.locator('#main').textContent()) && await page.locator('#main a[data-pro-manage]').count() === 1, 'cancelled subscription: still Pro until the paid period ends, says it won\'t renew');
      // expired: Play no longer returns it, so Pro turns off
      await page.evaluate(() => { window.__pro.owned = false; window.dispatchEvent(new CustomEvent('wtpro', { detail: { op: 'status', ok: true, owned: false, pending: false } })); }); await page.waitForTimeout(150);
      ok(await page.locator('#main a[data-pro-manage]').count() === 0 && /Monthly or yearly subscription/.test(await page.locator('#main').textContent()), 'expired subscription: Pro is off, Manage subscription gone');
      await go('#/reports'); ok(await page.locator('.pro-page').count() === 1, 'expired subscription: Reports is locked again');
    }
    ok(errors.length === 0, 'Play: no page errors ' + errors.join(' | '));
  }

  // 4) Google Play build, already subscribed on another phone: Restore subscription
  {
    const { page, go } = await open(browser, { enforced: true, owned: false });
    await go('#/settings/pro');
    ok(await page.locator('#main [data-act=proRestore]').count() === 1, 'Play: Settings has Restore subscription');
    ok(/Monthly or yearly subscription: \$3\.99 per month or \$29\.99 per year \(yearly saves 37%\)\. Renews automatically until you cancel/.test(await page.locator('#main').textContent()) && !/one purchase|yours for good/i.test(await page.locator('#main').textContent()), 'Play, free: Settings shows both plans\' prices and auto-renewal');
    ok(await page.locator('#main a[data-pro-manage]').count() === 0, 'Play, free: no Manage subscription button');
    await page.evaluate(() => { window.__pro.owned = true; });
    await page.locator('#main [data-act=proRestore]').click(); await page.waitForTimeout(300);
    ok(await page.evaluate(() => window.__pro.restores) === 1 && /Pro is on/.test(await page.locator('#main').textContent()), 'Restore subscription turns Pro on');
  }

  // 5) free trial offer from Play: length and the price after
  {
    const { page, go } = await open(browser, { enforced: true, owned: false, trial: 'P7D' });
    await go('#/settings/data');
    await page.locator('[data-act=exportXlsx]').click(); await page.waitForTimeout(100);
    const t = await page.locator('.modal').textContent();
    ok(/7-day free trial, then \$3\.99 per month/.test(t) && /Cancel before the trial ends/.test(t) && /Start free trial/.test(await page.locator('.modal button[type=submit]').textContent()), 'trial: dialog shows the trial length and the price after');
  }

  // 5b) trial only on the yearly plan: shown when Yearly is picked, with the yearly price after
  {
    const { page, go } = await open(browser, { enforced: true, owned: false, yTrial: 'P1W' });
    await go('#/settings/data');
    await page.locator('[data-act=exportXlsx]').click(); await page.waitForTimeout(100);
    ok(!/free trial/.test(await page.locator('.modal [data-pro-terms]').textContent()) && /Subscribe · \$3\.99\/month/.test(await page.locator('.modal button[type=submit]').textContent()), 'yearly-only trial: Monthly terms have no trial');
    await page.locator('.modal .pro-plan', { hasText: 'Yearly' }).click(); await page.waitForTimeout(60);
    const t = await page.locator('.modal [data-pro-terms]').textContent();
    ok(/1-week free trial, then \$29\.99 per year/.test(t) && /Renews automatically every year/.test(t) && /Start free trial/.test(await page.locator('.modal button[type=submit]').textContent()), 'yearly-only trial: Yearly terms show the trial and the yearly price after');
  }

  // 5c) only one plan's price loaded: no Save badge, the other plan says neutral wording
  {
    const { page, go } = await open(browser, { enforced: true, owned: false });
    await page.evaluate(() => { window.AndroidBridge.proOffer = () => JSON.stringify({ monthly: { price: '$3.99', priceMicros: 3990000, currency: 'USD', period: 'P1M', trialPeriod: '', trialCycles: 0 } }); });
    await go('#/settings/data');
    await page.locator('[data-act=exportXlsx]').click(); await page.waitForTimeout(100);
    ok(await page.locator('.modal [data-pro-save]').count() === 0 && /Price shown in Google Play/.test(await page.locator('.modal .pro-plan', { hasText: 'Yearly' }).textContent()), 'one price loaded: no Save badge, Yearly has neutral wording');
    await page.locator('.modal .pro-plan', { hasText: 'Yearly' }).click(); await page.waitForTimeout(60);
    ok(/yearly price Google Play shows/.test(await page.locator('.modal [data-pro-terms]').textContent()) && /^\s*Subscribe\s*$/.test(await page.locator('.modal button[type=submit]').textContent()), 'one price loaded: Yearly terms use neutral wording, no made-up price');
  }

  // 5d) 360px wide phone: the plan picker fits
  {
    const { page, go, ctx } = await open(browser, { enforced: true, owned: false });
    await page.setViewportSize({ width: 360, height: 740 });
    await go('#/settings/data');
    await page.locator('[data-act=exportXlsx]').click(); await page.waitForTimeout(100);
    const fit = await page.evaluate(() => { const m = document.querySelector('.modal'); const ps = [...document.querySelectorAll('.modal .pro-plan')]; return { sw: m.scrollWidth, cw: m.clientWidth, ok: ps.every(p => { const r = p.getBoundingClientRect(); return r.left >= 0 && r.right <= 360 && r.height >= 44; }) }; });
    ok(fit.ok && fit.sw <= fit.cw + 1, '360px: plan choices fit with no sideways scroll ' + JSON.stringify(fit));
    await ctx.close();
  }

  // 6) price not loaded yet: neutral wording, no made-up price
  {
    const { page, go } = await open(browser, { enforced: true, owned: false });
    await page.evaluate(() => { window.AndroidBridge.proPrice = () => ''; window.AndroidBridge.proOffer = () => ''; });
    await go('#/settings/data');
    await page.locator('[data-act=exportXlsx]').click(); await page.waitForTimeout(100);
    const t = await page.locator('.modal').textContent();
    ok(/monthly price Google Play shows/.test(t) && !/\$/.test(t) && /^\s*Subscribe\s*$/.test(await page.locator('.modal button[type=submit]').textContent()) && await page.locator('.modal [data-pro-save]').count() === 0, 'no price yet: neutral wording, no price or Save badge shown');
  }

  await browser.close();
  console.log(`\n${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
