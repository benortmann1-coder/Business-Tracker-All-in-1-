/* Fortress Finance Pro: who gets the paid features.
 *
 * Pro is an auto-renewing Google Play subscription (product ID "fortressfinance_pro_sub") with two base
 * plans, "monthly" and "yearly". Prices are set in Play Console: the page only shows what Google Play
 * returns. An active subscription on either plan is Pro; switching plans happens on Google Play's page.
 * Early test builds sold a one-time product ("fortressfinance_pro"); ProBilling.java keeps its owners Pro.
 * The Android app is the only source of truth: its Play Billing code (ProBilling.java)
 * checks Google Play and keeps the result, and the page asks it through AndroidBridge.
 * Nothing about Pro is stored in Fortress Finance's own data, so a backup file can't unlock it.
 *
 * Pro is only enforced in the Google Play build (BuildConfig.PRO_ENFORCED). The browser
 * version and sideloaded APKs have every feature unlocked, because Play Billing only works
 * for apps installed from Google Play.
 */
(function (root) {
  'use strict';
  const PRODUCT_ID = 'fortressfinance_pro_sub';
  const PLAN_MONTHLY = 'monthly', PLAN_YEARLY = 'yearly';
  const PLANS = [PLAN_MONTHLY, PLAN_YEARLY];
  const BASE_PLAN_ID = PLAN_MONTHLY; // the default plan
  const LEGACY_PRODUCT_ID = 'fortressfinance_pro';
  const MANAGE_URL = 'https://play.google.com/store/account/subscriptions';

  // ISO 8601 period from Play ("P7D", "P1W", "P1M", "P1Y") x cycles -> "7-day", "2-week", "1-month", or ''
  function periodLabel(iso, cycles) {
    const m = /^P(\d{1,3})([DWMY])$/.exec(typeof iso === 'string' ? iso : '');
    if (!m) return '';
    const n = +m[1] * Math.max(1, Math.min(+cycles || 1, 99));
    return n + '-' + { D: 'day', W: 'week', M: 'month', Y: 'year' }[m[2]];
  }

  // What Pro unlocks. Keys are used by the gates in app.js.
  const FEATURES = [
    ['drive', 'Automatic Google Drive backup', 'Your data is copied to your own Google Drive as you go, so a lost phone never costs you your records.'],
    ['reports', 'Reports and trends', 'Month-to-month comparison, 12-month trends, debt trend and the yearly table.'],
    ['export', 'Excel and CSV export', 'Every bill, payment, purchase and paycheck in a spreadsheet.'],
    ['payoff', 'Debt payoff planner', 'Snowball vs. avalanche, your debt-free date and the interest you save.'],
    ['smart', 'Smart Budget', 'A paycheck-by-paycheck plan for needs, debt, savings and fun money.'],
    ['reminders', 'Custom bill reminders', 'Pick how many days ahead and what time, per bill, plus daily nudges while a bill is overdue.'],
    ['widgets', 'Home-screen widgets', 'What\'s left after bills and your next bills, right on your home screen.'],
    ['themes', 'Color themes', 'Ocean, Plum, Slate, Espresso and High contrast, in light and dark.'],
  ];
  const ROUTES = ['reports', 'smart']; // whole pages that need Pro
  const FREE_ALWAYS = ['backup', 'restore', 'driveRestore']; // getting your data out is never locked

  const normPlan = p => p === PLAN_YEARLY ? PLAN_YEARLY : PLAN_MONTHLY;

  // one plan from the bridge's offer JSON -> {price, micros, currency, period, trial} or null
  function planInfo(o) {
    if (!o || typeof o !== 'object') return null;
    const price = typeof o.price === 'string' && o.price.length <= 32 ? o.price : '';
    const micros = Number.isSafeInteger(o.priceMicros) && o.priceMicros > 0 ? o.priceMicros : 0;
    const currency = typeof o.currency === 'string' && /^[A-Z]{3}$/.test(o.currency) ? o.currency : '';
    return { price, micros, currency, period: typeof o.period === 'string' ? o.period : '', trial: periodLabel(o.trialPeriod, o.trialCycles) };
  }
  // proOffer() is {monthly: {...}, yearly: {...}}; an older app sent one flat monthly offer {price, period, ...}
  function parseOffer(raw) {
    const out = { monthly: null, yearly: null };
    if (typeof raw !== 'string' || !raw || raw.length > 1000) return out;
    let o; try { o = JSON.parse(raw); } catch (e) { return out; }
    if (!o || typeof o !== 'object' || Array.isArray(o)) return out;
    if (o.monthly || o.yearly) { out.monthly = planInfo(o.monthly); out.yearly = planInfo(o.yearly); }
    else out.monthly = planInfo(o);
    return out;
  }
  // whole percent the yearly plan saves against 12 monthly payments, from Play's own prices; 0 if unknown
  function savePercent(m, y) {
    if (!m || !y || !m.micros || !y.micros) return 0;
    if (m.currency && y.currency && m.currency !== y.currency) return 0;
    const pct = Math.floor((1 - y.micros / (m.micros * 12)) * 100);
    return pct >= 1 && pct <= 90 ? pct : 0;
  }

  function call(bridge, name) {
    try { return bridge && typeof bridge[name] === 'function' ? bridge[name]() : undefined; } catch (e) { return undefined; }
  }

  /** bridge: window.AndroidBridge (or a stand-in in tests), or null in a browser. */
  // the preview switch lives in localStorage, per account (accounts.js), never in the data or backups
  const prefs = {
    k: () => (root.WTAccounts ? root.WTAccounts.key('wt.previewFree') : 'wt.previewFree'),
    get() { try { return root.localStorage ? root.localStorage.getItem(prefs.k()) : null; } catch (e) { return null; } },
    set(v) { try { if (!root.localStorage) return; if (v == null) root.localStorage.removeItem(prefs.k()); else root.localStorage.setItem(prefs.k(), v); } catch (e) { /* storage blocked */ } },
  };
  function create(bridge) {
    const api = {
      PRODUCT_ID, BASE_PLAN_ID, PLANS, LEGACY_PRODUCT_ID, FEATURES, ROUTES, FREE_ALWAYS,
      /** True only in the Google Play build. */
      enforced: () => call(bridge, 'proEnforced') === true,
      /** True when Google Play says this account has an active Pro subscription (or the old one-time Pro). */
      owned: () => call(bridge, 'proOwned') === true,
      /** Testing only, outside the Play build: show this account what a free user sees. */
      previewFree: () => !api.enforced() && prefs.get() === '1',
      setPreviewFree: on => prefs.set(on ? '1' : null),
      /** The single answer every gate uses. */
      isPro: () => api.enforced() ? api.owned() : !api.previewFree(),
      /** Can this install buy Pro right now? (Play build, billing connected) */
      canBuy: () => api.enforced() && call(bridge, 'proAvailable') === true,
      /** Both plans as Play returns them: {monthly, yearly}, each {price, micros, currency, period, trial} or null. */
      plans: () => parseOffer(call(bridge, 'proOffer')),
      /** Play's localized price of a plan ('monthly' default), e.g. "$3.99", or '' until it's loaded. Never hard-coded. */
      price: plan => {
        const x = api.plans()[normPlan(plan)];
        if (x && x.price) return x.price;
        if (normPlan(plan) !== PLAN_MONTHLY) return '';
        const p = call(bridge, 'proPrice'); return typeof p === 'string' && p.length <= 32 ? p : '';
      },
      /** The free trial on a plan's offer ('monthly' default), e.g. "7-day", or '' when there's none (or it isn't loaded). */
      trial: plan => { const x = api.plans()[normPlan(plan)]; return x ? x.trial : ''; },
      /** Whole percent the yearly plan saves against 12 months of the monthly plan, or 0 unless both prices are loaded. */
      savePercent: () => { const p = api.plans(); return savePercent(p.monthly, p.yearly); },
      /** Google Play's page to manage or cancel the subscription (Play build, subscribers only), or ''. */
      manageUrl: () => {
        if (!api.enforced()) return '';
        const u = call(bridge, 'proManageUrl');
        return typeof u === 'string' && u.length <= 300 && u.indexOf(MANAGE_URL + '?') === 0 && !/[\s"'<>]/.test(u) ? u : '';
      },
      /** False once a subscriber has cancelled (Pro stays on until the paid period ends). */
      renewing: () => call(bridge, 'proAutoRenewing') !== false,
      /** 'owned' | 'pending' | 'none' | 'unlocked' (not enforced) | 'preview' (not enforced, previewing free) */
      status: () => {
        if (!api.enforced()) return api.previewFree() ? 'preview' : 'unlocked';
        if (api.owned()) return 'owned';
        return call(bridge, 'proPending') === true ? 'pending' : 'none';
      },
      allows: feature => FREE_ALWAYS.includes(feature) || api.isPro(),
      routeLocked: route => ROUTES.includes(route) && !api.isPro(),
      /** Subscribe to 'monthly' (default) or 'yearly'. */
      buy: plan => { if (bridge && typeof bridge.proPurchase === 'function') bridge.proPurchase(normPlan(plan)); },
      restore: () => { if (bridge && typeof bridge.proRestore === 'function') bridge.proRestore(); },
    };
    return api;
  }

  const WTPro = { create, periodLabel, parseOffer, PRODUCT_ID, BASE_PLAN_ID, PLAN_MONTHLY, PLAN_YEARLY, PLANS, LEGACY_PRODUCT_ID, MANAGE_URL, FEATURES, ROUTES, FREE_ALWAYS };
  if (typeof module !== 'undefined' && module.exports) module.exports = WTPro;
  else root.WTPro = WTPro;
})(typeof window !== 'undefined' ? window : this);
