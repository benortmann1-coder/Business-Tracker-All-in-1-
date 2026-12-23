// Road to payday: the Ahead page, the forecast what-ifs, late-bill cards and the Add sheet.
// Run: node fortress-finance/tests/road.js   (needs playwright; uses dist/, so run build.js first)
const { chromium } = (() => { try { return require('playwright'); } catch (e) { return require('/opt/node-tools/node_modules/playwright'); } })();
const path = require('path');
const FILE = 'file://' + path.join(__dirname, '../dist/FortressFinance.html'), SAMPLE = path.join(__dirname, 'fixtures/sample-data.js');
let pass = 0, fail = 0;
const ok = (c, m) => { console.log((c ? 'PASS ' : 'FAIL ') + m); c ? pass++ : fail++; };

(async () => {
  const browser = await chromium.launch(), errors = [];
  const mk = async sample => {
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, reducedMotion: 'reduce' });
    await ctx.addInitScript(() => { try { localStorage.setItem('wt.skipOnboarding', '1'); localStorage.setItem('wt.demoDone', '1'); } catch (e) { } });
    if (sample) await ctx.addInitScript({ path: SAMPLE });
    const page = await ctx.newPage(); page.on('pageerror', e => errors.push(e.message));
    await page.clock.setFixedTime(new Date('2026-12-23T10:00:00'));
    await page.goto(FILE); await page.waitForFunction(() => window.__wtReady);
    return page;
  };
  const go = async (page, r) => { await page.evaluate(r => { location.hash = '#/' + r; }, r); await page.waitForTimeout(200); };
  // checking holds exactly this much today
  const balance = (page, cents) => page.evaluate(c => { const a = WT.D.accounts.acc_checking; a.needsBalance = false; a.openingDate = '2026-12-22'; a.openingCents = 0; WT.save('accounts', a); a.openingCents = c - WT.availableBalance(); WT.save('accounts', a); WTApp.refresh(); }, cents);
  const low = page => page.evaluate(() => WTRoadUI.outlook().low);
  const page = await mk(true);

  // ---------------- the running balance
  const r = await page.evaluate(() => WTRoadUI._run(10000, [
    { date: '2027-01-02', amountCents: -5000, kind: 'bill', n: 'rent' }, { date: '2027-01-02', amountCents: -2000, kind: 'setaside', n: 'gas' },
    { date: '2027-01-02', amountCents: 9000, kind: 'income', n: 'pay' }, { date: '2027-01-01', amountCents: -10500, kind: 'bill', n: 'car' }], '2026-12-31', '2027-01-03'));
  ok(r.stops.map(s => s.n + s.after).join() === 'car-500,pay8500,gas6500,rent1500', 'same day: money in, then set-asides, then bills');
  ok(r.low.date === '2027-01-01' && r.low.balance === -500 && r.short === '2027-01-01', 'lowest day and first short day');
  ok(r.series.map(s => s.balance).join() === '10000,-500,1500,1500', 'one balance per day, across New Year');

  // ---------------- Ahead: covered, short, no balance
  await page.evaluate(() => { for (const i of Object.values(WT.D.instances)) if (i.dueDate < '2026-12-20') { const s = WT.instStatus(i); if (s.remaining > 0) WT.recordPayment(i.id, { amountCents: s.remaining, date: i.dueDate }); } });
  await balance(page, 500000); await go(page, 'dashboard');
  ok(/^You're covered/.test((await page.locator('.hd h1').textContent()).trim()), 'enough money: "covered"');
  ok(await page.evaluate(() => { const o = WTRoadUI.outlook(), p = WT.projection(49); return o.series[o.series.length - 1].balance === p.start + p.events.reduce((a, e) => a + e.amountCents, 0); }), 'the last day equals today plus everything in between');
  ok((await page.locator('.hd').textContent()).includes(await page.evaluate(() => WT.fmt ? WT.fmt(WTRoadUI.outlook().low.balance) : WTUI.fmt(WTRoadUI.outlook().low.balance))), 'the lowest point is written out');
  const safe = await low(page);
  await balance(page, 500000 - safe.balance - 100);
  ok(/run short/i.test(await page.locator('.hd h1').textContent()) && await page.locator('.hd.short, .hd.bad').count() === 1, '$1.00 too little: "run short", red header');
  await balance(page, 500000 - safe.balance);
  ok(/covered/.test(await page.locator('.hd h1').textContent()), 'exactly $0.00 at the lowest is still covered');
  await page.evaluate(() => { const a = WT.D.accounts.acc_checking; a.needsBalance = true; WT.save('accounts', a); WTApp.refresh(); });
  ok(/How much is in/.test(await page.locator('.hd h1').textContent()) && !/covered|Leaves/.test(await page.locator('#main').textContent()), 'no balance yet: asks for it and promises nothing');
  await go(page, 'forecast'); ok(/balance first/.test(await page.locator('#main').textContent()), 'forecast asks for the balance too');

  // ---------------- what-ifs change nothing
  await balance(page, 500000); await go(page, 'forecast');
  const snap = () => page.evaluate(() => JSON.stringify([WT.D.instances, WT.D.expenses, WT.D.payments, WT.D.accounts]));
  const before = await snap(), lowNow = (await low(page)).balance;
  const input = page.locator('.wi-in input').first(); await input.fill('300'); await input.dispatchEvent('change'); await page.waitForTimeout(150);
  const want = await page.evaluate(c => WTUI.fmt(c), lowNow - 30000);
  ok((await page.locator('#fcOut').textContent()).includes(want), 'spending $300 lowers the lowest point by $300 (' + want + ')');
  for (const k of ['extra', 'move']) { await page.click(`[data-act=fcKind][data-k=${k}]`); await page.waitForTimeout(150); ok(await page.locator('#fcOut .wi-out').count() === 1, 'what-if "' + k + '" gives an answer'); }
  ok(await snap() === before, 'trying what-ifs changes no records');

  // ---------------- late cards
  await page.evaluate(() => { const i = Object.values(WT.D.instances).find(i => i.dueDate < '2026-12-20' && i.dueDate >= '2026-12-01'); WT.paymentsFor(i.id).forEach(p => WT.voidPayment(p.id)); WTApp.ui.month = '2026-12'; });
  await go(page, 'bills');
  const card = page.locator('.late-card').first(); const id = await card.getAttribute('data-inst');
  ok(/\d+ days? late · .*2026/.test(await card.textContent()), 'late card says how late, with the year');
  ok(await page.locator('.paid-group').count() === 1 && await page.evaluate(() => !document.querySelector('.paid-group').open), 'paid bills are together in one closed line');
  await card.locator('[data-act=markPaid]').click(); await page.waitForTimeout(200);
  ok(await page.evaluate(id => WT.instStatus(WT.D.instances[id]).status, id) === 'paid' && await page.locator(`.late-card[data-inst="${id}"]`).count() === 0, 'Mark paid on the card pays it');

  // ---------------- Add sheet
  const open = async k => { await page.click('.fab'); await page.click(`.add-sheet [data-kind=${k}]`); };
  const key = async s => { await page.tap('.add-amt'); await page.keyboard.type(s); }; // tap the amount, then type as the phone's keyboard does
  const save = async () => { await page.click('.add-sheet [type=submit]'); await page.waitForTimeout(250); };
  await open('purchase'); await key('12.34');
  ok(await page.inputValue('.add-sheet [name=amount]') === '12.34', 'tapping the amount and typing fills it in');
  ok(await page.evaluate(() => [...document.querySelectorAll('.add-sheet input')].every(i => i.inputMode !== 'none')), "the phone's keyboard opens in every field");
  // with the keyboard open the page is about half as tall: the amount and Save both stay on screen
  await page.setViewportSize({ width: 390, height: 420 }); await page.waitForTimeout(150); await page.locator('.add-amt').scrollIntoViewIfNeeded();
  ok(await page.evaluate(() => { const a = document.querySelector('.add-amt').getBoundingClientRect(), s = document.querySelector('.add-sheet [type=submit]').getBoundingClientRect(), h = document.querySelector('.add-sheet .modal-h').getBoundingClientRect(); return a.top >= h.bottom - 1 && a.bottom <= s.top && s.bottom <= innerHeight; }), 'keyboard open: amount and Save are visible');
  await page.setViewportSize({ width: 390, height: 844 });
  await page.fill('.add-sheet [name=note]', 'Sheet test'); await save();
  ok(await page.evaluate(() => Object.values(WT.D.expenses).filter(e => e.description === 'Sheet test' && e.amountCents === 1234 && e.date === '2026-12-23').length) === 1, 'purchase saved');
  await open('bill'); await key('80'); await save();
  ok(await page.locator('.add-sheet').count() === 1, 'a bill without a name is not saved');
  await page.fill('.add-sheet [name=name]', 'Sheet bill'); await page.fill('.add-sheet [name=date]', '2027-01-20'); await save();
  ok(await page.evaluate(() => { const t = Object.values(WT.D.templates).find(t => t.name === 'Sheet bill'); return !!t && Object.values(WT.D.instances).some(i => i.templateId === t.id && i.dueDate === '2027-01-20' && i.amountCents === 8000); }), 'bill saved with its first due date');
  const b0 = await page.evaluate(() => WT.availableBalance());
  await open('income'); await key('55'); await save();
  ok(await page.evaluate(() => WT.availableBalance()) === b0 + 5500, 'income raises the balance');
  const savings = () => page.evaluate(() => { const a = WT.accounts().find(a => a.type === 'savings'); return WT.accountBalance(a.id); });
  const s0 = await savings(); await open('transfer'); await key('20'); await save();
  ok(await savings() === s0 + 2000, 'transfer reaches savings');

  // ---------------- a debt whose payment is in no bill
  const debts = () => page.evaluate(() => { const o = WTRoadUI.outlook(); return o.series[o.series.length - 1].balance; });
  const did = await page.evaluate(() => { const d = WT.addDebt({ name: 'Discover', type: 'credit_card', aprCenti: 2624, minCents: 18500, dueDay: 1, startBalanceCents: 787033, startDate: WT.todayStr(), autoInterest: false }); WTApp.refresh(); return d.id; });
  await go(page, 'bills'); ok(/\$185\.00 monthly payment for Discover isn't in your bills/.test(await page.locator('.debt-note').textContent()), 'Bills says a debt payment is missing');
  await go(page, 'dashboard'); ok(await page.locator('.debt-note').count() === 1, 'Ahead says it too');
  const end0 = await debts(); await go(page, 'debts');
  await page.locator(`.debt-row[data-debt="${did}"] [data-act=debtBill]`).tap(); await page.waitForTimeout(150);
  ok(await page.inputValue('.modal [name=date]') === '2027-01-01' && await page.inputValue('.modal [name=amount]') === '185.00', 'offers the minimum on its next due day');
  await page.click('.modal [type=submit]'); await page.waitForTimeout(250);
  ok(await page.evaluate(id => Object.values(WT.D.instances).some(i => i.debtId === id && i.dueDate === '2027-01-01' && i.amountCents === 18500), did) && await debts() === end0 - 2 * 18500, 'now in Bills and in the forecast (Jan and Feb)');
  ok(await page.locator(`[data-debt="${did}"] [data-act=debtBill]`).count() === 0, 'the button goes away');
  // a bill that is there but not connected: connecting never makes a second one
  const two = await page.evaluate(() => { const t = WT.addTemplate({ name: 'Chase card payment', amountCents: 4000, frequency: 'monthly', anchor: '2027-01-09', category: 'cat_credit_cards' }); const d = WT.addDebt({ name: 'Chase', type: 'credit_card', aprCenti: 0, minCents: 4000, dueDay: 9, startBalanceCents: 50000, startDate: WT.todayStr(), autoInterest: false }); WTApp.refresh(); return { t: t.id, d: d.id, n: Object.keys(WT.D.templates).length, i: Object.keys(WT.D.instances).length }; });
  await page.locator(`.debt-row[data-debt="${two.d}"] [data-act=debtBill]`).tap(); await page.waitForTimeout(150);
  ok(await page.inputValue('.modal [name=bill]') === two.t, 'suggests the bill with the same name');
  await page.click('.modal [type=submit]'); await page.waitForTimeout(250);
  ok(await page.evaluate(x => WT.D.templates[x.t].debtId === x.d && Object.keys(WT.D.templates).length === x.n && Object.keys(WT.D.instances).length === x.i && Object.values(WT.D.instances).filter(i => i.templateId === x.t).every(i => i.debtId === x.d), two), 'connects it without adding a bill');

  // ---------------- white header text is readable in every color theme
  const contrast = await page.evaluate(async () => {
    const lum = c => { const v = c.map(x => (x /= 255) <= 0.03928 ? x / 12.92 : Math.pow((x + 0.055) / 1.055, 2.4)); return 0.2126 * v[0] + 0.7152 * v[1] + 0.0722 * v[2]; };
    const cv = document.createElement('canvas').getContext('2d', { willReadFrequently: true }), out = [], root = document.documentElement;
    location.hash = '#/dashboard'; await new Promise(r => setTimeout(r, 200));
    for (const p of [null].concat(Object.keys(WTThemes.PALETTES))) for (const t of ['light', 'dark']) {
      if (p && p !== 'default') root.setAttribute('data-palette', p); else root.removeAttribute('data-palette');
      root.setAttribute('data-theme', t); await new Promise(r => setTimeout(r, 30));
      const s = getComputedStyle(document.querySelector('.hd')); cv.clearRect(0, 0, 1, 1); cv.fillStyle = s.backgroundColor; cv.fillRect(0, 0, 1, 1);
      out.push([p || 'default', t, 1.05 / (lum([...cv.getImageData(0, 0, 1, 1).data].slice(0, 3)) + 0.05)]);
    }
    return out;
  });
  const bad = contrast.filter(c => c[2] < 4.5);
  ok(contrast.length >= 12 && !bad.length, 'header contrast at least 4.5:1 in ' + contrast.length + ' themes' + (bad.length ? ': ' + bad.map(b => b.join(' ')).join(' | ') : ''));

  // ---------------- a new, empty app
  const blank = await mk(false);
  for (const rt of ['dashboard', 'forecast', 'bills', 'debts']) { await go(blank, rt); ok((await blank.locator('#main').textContent()).trim().length > 30 && !/NaN|undefined|covered through/.test(await blank.locator('#main').textContent()), 'empty app: ' + rt); }

  ok(!errors.length, 'no page errors' + (errors.length ? ': ' + errors.slice(0, 2).join(' | ') : ''));
  await browser.close(); console.log(`\n${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
