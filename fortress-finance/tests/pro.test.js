// Fortress Finance Pro entitlement (web/pro.js). Run: node --test fortress-finance/tests/pro.test.js
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const WTPro = require(path.join(__dirname, '../web/pro.js'));

// a stand-in for window.AndroidBridge
function bridge(o) {
  const calls = [];
  return Object.assign({
    calls,
    proEnforced: () => !!o.enforced,
    proOwned: () => !!o.owned,
    proPending: () => !!o.pending,
    proAvailable: () => o.available !== false,
    proPrice: () => o.price == null ? '$4.99' : o.price,
    proPurchase: plan => calls.push('buy:' + plan),
    proRestore: () => calls.push('restore'),
  }, o.extra || {});
}

test('browser (no bridge): everything unlocked', () => {
  const p = WTPro.create(null);
  assert.equal(p.enforced(), false);
  assert.equal(p.isPro(), true);
  assert.equal(p.status(), 'unlocked');
  assert.equal(p.routeLocked('reports'), false);
  assert.equal(p.canBuy(), false);
  p.buy(); p.restore(); // no bridge: must not throw
});

test('older Android app without Pro methods: unlocked', () => {
  const p = WTPro.create({ appVersion: () => '1.5.6 (33)' });
  assert.equal(p.isPro(), true);
  assert.equal(p.status(), 'unlocked');
});

test('sideloaded / Drive APK (not enforced): unlocked even without a purchase', () => {
  const p = WTPro.create(bridge({ enforced: false, owned: false }));
  assert.equal(p.isPro(), true);
  assert.equal(p.allows('drive'), true);
  assert.equal(p.routeLocked('smart'), false);
});

test('Play build, not bought: Pro features locked, data-out stays free', () => {
  const b = bridge({ enforced: true, owned: false });
  const p = WTPro.create(b);
  assert.equal(p.isPro(), false);
  assert.equal(p.status(), 'none');
  for (const f of ['drive', 'reports', 'export', 'payoff', 'smart']) assert.equal(p.allows(f), false, f);
  for (const f of ['backup', 'restore', 'driveRestore']) assert.equal(p.allows(f), true, f);
  assert.equal(p.routeLocked('reports'), true);
  assert.equal(p.routeLocked('smart'), true);
  for (const r of ['dashboard', 'bills', 'paychecks', 'calendar', 'expenses', 'debts', 'goals', 'progress', 'history', 'settings']) assert.equal(p.routeLocked(r), false, r);
  assert.equal(p.canBuy(), true);
  assert.equal(p.price(), '$4.99');
  p.buy(); p.restore(); p.buy('yearly'); p.buy('monthly'); p.buy('lifetime');
  assert.deepEqual(b.calls, ['buy:monthly', 'restore', 'buy:yearly', 'buy:monthly', 'buy:monthly']); // default and junk = monthly
});

test('Play build, bought: unlocked', () => {
  const p = WTPro.create(bridge({ enforced: true, owned: true }));
  assert.equal(p.isPro(), true);
  assert.equal(p.status(), 'owned');
  assert.equal(p.routeLocked('reports'), false);
});

test('Play build, payment pending: still locked until Play confirms', () => {
  const p = WTPro.create(bridge({ enforced: true, owned: false, pending: true }));
  assert.equal(p.isPro(), false);
  assert.equal(p.status(), 'pending');
});

test('entitlement is read live from the bridge (an expired subscription or refund turns Pro off)', () => {
  const state = { enforced: true, owned: true };
  const p = WTPro.create({ proEnforced: () => state.enforced, proOwned: () => state.owned });
  assert.equal(p.isPro(), true);
  state.owned = false;
  assert.equal(p.isPro(), false);
});

test('a bridge that throws or returns junk never unlocks the Play build', () => {
  const p = WTPro.create({ proEnforced: () => true, proOwned: () => { throw new Error('boom'); }, proPrice: () => 'x'.repeat(500) });
  assert.equal(p.isPro(), false);
  assert.equal(p.price(), '');
  const q = WTPro.create({ proEnforced: () => true, proOwned: () => 'true' }); // must be a real boolean
  assert.equal(q.isPro(), false);
});

test('a bridge whose proEnforced throws falls back to unlocked (not the Play build)', () => {
  const p = WTPro.create({ proEnforced: () => { throw new Error('x'); } });
  assert.equal(p.isPro(), true);
});

test('subscription: trial label from Play\'s offer, never invented', () => {
  const mk = offer => WTPro.create(bridge({ enforced: true, extra: { proOffer: () => offer } }));
  assert.equal(mk(JSON.stringify({ price: '$2.99', period: 'P1M', trialPeriod: 'P7D', trialCycles: 1 })).trial(), '7-day');
  assert.equal(mk(JSON.stringify({ price: '$2.99', period: 'P1M', trialPeriod: 'P1W', trialCycles: 2 })).trial(), '2-week');
  assert.equal(mk(JSON.stringify({ price: '$2.99', period: 'P1M', trialPeriod: '', trialCycles: 0 })).trial(), '');
  assert.equal(mk('not json').trial(), '');
  assert.equal(mk(JSON.stringify({ trialPeriod: 'P7D<script>' })).trial(), '');
  assert.equal(WTPro.create(bridge({ enforced: true })).trial(), ''); // older app without proOffer
  assert.equal(WTPro.periodLabel('P1M', 1), '1-month');
});

test('subscription: manage URL only from the Play build, only Play\'s subscriptions page', () => {
  const url = 'https://play.google.com/store/account/subscriptions?sku=fortressfinance_pro_sub&package=com.wealthtrack.app';
  assert.equal(WTPro.create(bridge({ enforced: true, owned: true, extra: { proManageUrl: () => url } })).manageUrl(), url);
  assert.equal(WTPro.create(bridge({ enforced: false, owned: true, extra: { proManageUrl: () => url } })).manageUrl(), '');
  assert.equal(WTPro.create(bridge({ enforced: true, owned: true, extra: { proManageUrl: () => 'https://evil.example/?x' } })).manageUrl(), '');
  assert.equal(WTPro.create(bridge({ enforced: true, owned: true, extra: { proManageUrl: () => url + '" onclick="x' } })).manageUrl(), '');
  assert.equal(WTPro.create(bridge({ enforced: true, owned: true })).manageUrl(), '');
  assert.equal(WTPro.create(bridge({ enforced: true, owned: true, extra: { proAutoRenewing: () => false } })).renewing(), false);
  assert.equal(WTPro.create(bridge({ enforced: true, owned: true, extra: { proAutoRenewing: () => true } })).renewing(), true);
});

test('product ID and feature list', () => {
  assert.equal(WTPro.PRODUCT_ID, 'fortressfinance_pro_sub');
  assert.equal(WTPro.BASE_PLAN_ID, 'monthly');
  assert.deepEqual(WTPro.PLANS, ['monthly', 'yearly']);
  assert.equal(WTPro.LEGACY_PRODUCT_ID, 'fortressfinance_pro');
  assert.deepEqual(WTPro.FEATURES.map(f => f[0]), ['drive', 'reports', 'export', 'payoff', 'smart', 'reminders', 'widgets', 'themes']);
});

// what ProBilling.offerJson() sends: both base plans, each with Play's price in micros
const TWO = { monthly: { price: '$3.99', priceMicros: 3990000, currency: 'USD', period: 'P1M', trialPeriod: '', trialCycles: 0 },
  yearly: { price: '$29.99', priceMicros: 29990000, currency: 'USD', period: 'P1Y', trialPeriod: 'P7D', trialCycles: 1 } };
const withOffer = (offer, extra) => WTPro.create(bridge({ enforced: true, price: '', extra: Object.assign({ proOffer: () => typeof offer === 'string' ? offer : JSON.stringify(offer) }, extra) }));

test('two plans: price and trial per plan, from Play', () => {
  const p = withOffer(TWO);
  assert.equal(p.price(), '$3.99');
  assert.equal(p.price('monthly'), '$3.99');
  assert.equal(p.price('yearly'), '$29.99');
  assert.equal(p.trial('monthly'), '');
  assert.equal(p.trial('yearly'), '7-day');
  assert.equal(p.plans().yearly.micros, 29990000);
});

test('two plans: save percent only when both prices (micros) are loaded', () => {
  assert.equal(withOffer(TWO).savePercent(), 37); // 29.99 vs 12 x 3.99 = 47.88
  assert.equal(withOffer({ monthly: TWO.monthly }).savePercent(), 0);
  assert.equal(withOffer({ yearly: TWO.yearly }).savePercent(), 0);
  assert.equal(withOffer({ monthly: Object.assign({}, TWO.monthly, { priceMicros: 0 }), yearly: TWO.yearly }).savePercent(), 0);
  assert.equal(withOffer({ monthly: TWO.monthly, yearly: Object.assign({}, TWO.yearly, { priceMicros: '29990000' }) }).savePercent(), 0); // must be a number
  assert.equal(withOffer({ monthly: TWO.monthly, yearly: Object.assign({}, TWO.yearly, { currency: 'EUR' }) }).savePercent(), 0); // different currencies
  assert.equal(withOffer({ monthly: TWO.monthly, yearly: Object.assign({}, TWO.yearly, { priceMicros: 60000000 }) }).savePercent(), 0); // yearly costs more: no badge
  assert.equal(withOffer('').savePercent(), 0);
  assert.equal(WTPro.create(bridge({ enforced: true })).savePercent(), 0); // older app without proOffer
  // Play's prices in another country
  assert.equal(withOffer({ monthly: { price: '€4,49', priceMicros: 4490000, currency: 'EUR', period: 'P1M' }, yearly: { price: '€32,99', priceMicros: 32990000, currency: 'EUR', period: 'P1Y' } }).savePercent(), 38);
});

test('two plans: a plan that is not loaded has no price; the yearly price never falls back to proPrice', () => {
  const p = WTPro.create(bridge({ enforced: true, price: '$3.99', extra: { proOffer: () => JSON.stringify({ monthly: TWO.monthly }) } }));
  assert.equal(p.price('yearly'), '');
  assert.equal(p.trial('yearly'), '');
  assert.equal(WTPro.create(bridge({ enforced: true, price: '$3.99' })).price('monthly'), '$3.99'); // older app: proPrice
  assert.equal(WTPro.create(bridge({ enforced: true, price: '$3.99' })).price('yearly'), '');
  assert.equal(withOffer({ monthly: { price: 'x'.repeat(40) }, yearly: TWO.yearly }).price('monthly'), '');
  assert.equal(withOffer('[1,2]').price('yearly'), '');
  assert.equal(withOffer('{"monthly":' + '"x"'.padEnd(1200, ' ') + '}').price(), '');
});
