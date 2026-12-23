// "Road to payday" (WTRoadUI): the Ahead home screen, the 7-week forecast with its what-ifs, late-bill cards,
// the road to debt-free and the Add sheet. Renders through window.WTUI helpers (app.js); the money math comes
// from core.js. Rendering only reads. The Add sheet and "Move it" write through the same core.js calls as the full forms.
(function () {
  'use strict';
  const U = () => window.WTUI;
  const W = () => window.WTUI.W;
  const fmt = c => U().fmt(c), esc = s => U().esc(s), ic = (n, c) => U().ic(n, c);
  const today = () => U().today();
  const DAYS = 49; // seven weeks: far enough to see the next three paydays on most schedules
  const $ = (s, r) => (r || document).querySelector(s), $$ = (s, r) => Array.from((r || document).querySelectorAll(s));
  const date = d => W().shortDate(d); // with the year
  const long = d => W().dateLabel(d, true);
  const nb = s => esc(s).replace(/ /g, '&nbsp;');
  const plural = (n, w) => n + ' ' + w + (n === 1 ? '' : 's');
  const neg = c => (c < 0 ? '−' + fmt(-c) : fmt(c));

  // ------------------------------------------------------------ the numbers
  // events: [{date, amountCents, kind, ...}] from WT.projection, in any order. Late bills come first, then money in,
  // then what's set aside from it, then money out, so "leaves" on each stop is the balance after that stop.
  const rank = e => (e.late ? 0 : e.amountCents > 0 ? 1 : e.kind === 'setaside' ? 2 : 3);
  function run(start, events, from, end) {
    const ev = events.slice().sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : rank(a) - rank(b)));
    let bal = start, k = 0, low = { date: from, balance: start }, short = start < 0 ? from : null;
    const series = [], stops = [];
    for (let d = from; d <= end; d = W().addDays(d, 1)) {
      while (k < ev.length && ev[k].date <= d) { bal += ev[k].amountCents; stops.push(Object.assign({}, ev[k], { after: bal })); k++; }
      series.push({ date: d, balance: bal });
      if (d === from || bal < low.balance) low = { date: d, balance: bal };
      if (bal < 0 && !short) short = d;
    }
    return { start, end, series, stops, low, short };
  }
  function outlook() {
    const t = today(), pr = W().projection(DAYS), end = W().addDays(t, DAYS);
    const accs = W().accounts().filter(a => a.inAvailable), missing = accs.filter(a => a.needsBalance);
    const r = run(pr.start, pr.events, t, end);
    r.accounts = accs; r.missing = missing; r.events = pr.events;
    r.hasIncome = W().list('incomes').some(x => !x.deleted); r.hasBills = W().list('templates').some(x => !x.deleted);
    r.payday = r.stops.find(s => s.kind === 'income' && s.date > t) || null;
    r.paydays = Array.from(new Set(r.stops.filter(s => s.kind === 'income' && s.date > t).map(s => s.date)));
    return r;
  }

  // ------------------------------------------------------------ the chart: balance day by day, as steps
  const chartWidth = () => { const vw = window.innerWidth || 390; return Math.round(vw <= 900 ? Math.max(288, vw - 32) : Math.min(1080, vw - 340)); };
  function chart(r, o) {
    o = o || {};
    const w = chartWidth(), h = o.h || 128, top = 24, bot = 24, n = r.series.length, floor = h - bot;
    const vals = r.series.map(p => p.balance).concat(o.ghost ? o.ghost.series.map(p => p.balance) : []);
    const max = Math.max(1, ...vals), min = Math.min(0, ...vals);
    const X = i => 2 + (w - 4) * i / (n - 1), Y = v => top + (floor - top) * (max - v) / (max - min || 1);
    const path = s => s.map((p, i) => (i ? `H${X(i).toFixed(1)}V` : `M${X(0)},`) + Y(p.balance).toFixed(1)).join('');
    const at = d => r.series.findIndex(p => p.date === d);
    let g = '';
    const zero = Y(0);
    g += `<path class="ar" d="${path(r.series)}V${zero.toFixed(1)}H${X(0)}Z"/>`;
    if (min < 0) g += `<line class="zero" x1="0" x2="${w}" y1="${zero}" y2="${zero}"/>`;
    let lastX = 42; // where "Today" ends
    let labels = `<text x="${X(0) - 2}" y="${h - 4}">Today</text>`;
    r.paydays.forEach(d => {
      const x = X(at(d)); g += `<line class="py" x1="${x}" x2="${x}" y1="${top}" y2="${floor}"/>`;
      if (x - 20 < lastX || x > w - 26) return; lastX = x + 26;
      labels += `<text x="${x}" y="${h - 4}" text-anchor="middle">${esc(W().axisDate(d))}</text>`;
    });
    if (o.ghost) g += `<path class="gh" d="${path(o.ghost.series)}"/>`;
    g += `<path class="ln" d="${path(r.series)}"/>`;
    const li = at(r.low.date), lx = X(li), ly = Y(r.low.balance), right = lx > w / 2;
    g += `<g class="lowmark"><line class="ld" x1="${lx}" x2="${lx}" y1="4" y2="${ly}"/><circle cx="${lx}" cy="${ly}" r="6"/><text class="lo" x="${lx + (right ? -8 : 8)}" y="14" text-anchor="${right ? 'end' : 'start'}">Lowest ${esc(neg(r.low.balance))}</text></g>`;
    if (o.pick != null) { const i = Math.min(n - 1, Math.max(0, o.pick)); g += `<g class="pick"><line x1="${X(i)}" x2="${X(i)}" y1="${top}" y2="${floor}"/><circle cx="${X(i)}" cy="${Y(r.series[i].balance)}" r="6"/></g>`; }
    return `<svg class="rd-ch" viewBox="0 0 ${w} ${h}" role="img" aria-label="Balance from today through ${esc(long(r.end))}. Lowest ${esc(neg(r.low.balance))} on ${esc(long(r.low.date))}.">${g}${labels}</svg>`;
  }

  // ------------------------------------------------------------ the road
  const row = (o) => `<div class="stop ${o.cls || ''}"${o.inst ? ` data-inst="${esc(o.inst)}"` : ''}>
      <div class="s-d">${o.when ? `<b>${esc(o.when)}</b>` : ''}${o.year ? `<small>${esc(o.year)}</small>` : ''}</div>
      ${o.dot || '<span class="s-dot"><i></i></span>'}
      ${o.act ? `<button type="button" class="s-b" ${o.act}>` : '<div class="s-b">'}<b>${esc(o.name)}</b>${o.sub ? `<small>${o.sub}</small>` : ''}${o.act ? '</button>' : '</div>'}
      <span class="s-a num">${o.amt}</span></div>`;
  function billStop(s) {
    const i = W().get('instances', s.id), t = today(), late = !!s.late, d = late ? W().diffDays(i.dueDate, t) : W().diffDays(t, i.dueDate);
    const auto = W().isAutopay(i);
    const dot = auto ? `<span class="s-dot" title="Auto-pay"><i></i></span>`
      : `<button type="button" class="s-dot" data-act="markPaid" data-id="${esc(i.id)}" aria-label="Mark ${esc(i.name)} paid" title="Mark paid"><i></i></button>`;
    const when = late ? plural(d, 'day') + ' late' : d === 0 ? (auto ? 'Auto-pays today' : 'Due today') : auto ? 'Auto-pays' : '';
    return row({ cls: late ? 'late' : '', inst: i.id, when: W().axisDate(i.dueDate), year: i.dueDate.slice(0, 4), dot, name: i.name, act: `data-act="billMenu" data-id="${esc(i.id)}" aria-label="${esc(i.name)}, ${esc(fmt(-s.amountCents))}, options"`,
      sub: [when, late || s.after == null ? '' : 'leaves ' + neg(s.after)].filter(Boolean).join(' · ').replace(/^l/, 'L'), amt: '−' + fmt(-s.amountCents) });
  }
  function payStop(s, aside) {
    return row({ cls: 'pay', when: W().axisDate(s.date), year: s.date.slice(0, 4), name: 'Payday', act: `data-act="roadPay" data-key="${esc(s.key)}"`,
      sub: esc(s.name) + (aside ? ' · ' + esc(fmt(aside)) + ' set aside' : '') + ' · leaves ' + neg(s.after - aside), amt: '+' + fmt(s.amountCents) });
  }
  // stops to show, set-asides folded into their payday
  function roadRows(r, list, known) {
    return list.map(s => {
      if (s.kind === 'setaside') return '';
      if (!known) s = Object.assign({}, s, { after: null });
      if (s.kind === 'bill') return billStop(s);
      const aside = r.stops.filter(x => x.kind === 'setaside' && x.key === s.key).reduce((a, x) => a - x.amountCents, 0);
      return known ? payStop(s, aside) : payStop(Object.assign(s, { after: 0 }), aside).replace(/ · leaves [^<]*/, '');
    }).join('');
  }
  function nowStop(r) {
    const a = r.accounts, one = a.length === 1 ? a[0] : null, main = one || a.find(x => x.id === 'acc_checking') || a[0];
    if (!main) return row({ cls: 'now', when: 'Now', name: 'No spending account yet', act: 'data-nav-go="settings/accounts"', sub: 'Add your checking account to start', amt: '' });
    const set = a.map(x => x.openingDate).filter(Boolean).sort().pop();
    const sub = r.missing.length ? 'Tap to enter what\'s there' : one ? (set ? (set === today() ? 'Entered today' : 'Entered ' + date(set)) + ' · update' : 'Tap to update')
      : a.map(x => [x.name, W().accountBalance(x.id)]).filter(x => x[1]).map(x => esc(x[0]) + ' ' + esc(neg(x[1]))).join(' · ') || 'Tap to update';
    return row({ cls: 'now', when: 'Now', name: one ? 'In ' + one.name.toLowerCase() : 'Ready to spend', sub, act: `data-act="setBalance" data-id="${esc((r.missing[0] || main).id)}"`, amt: r.missing.length ? '—' : neg(r.start) });
  }
  // a payday that has passed without being marked received isn't in the balance, so ask about it
  function waitingPay(r) {
    const t = today(), since = r.accounts.map(a => a.openingDate).filter(Boolean).sort().pop() || '';
    return W().paychecksBetween(W().addDays(t, -14), W().addDays(t, -1)).filter(p => !p.received && p.date > since).map(p => row({ cls: 'ask', when: W().axisDate(p.date), year: p.date.slice(0, 4), name: 'Did this paycheck arrive?', act: `data-act="receiveCheck" data-key="${esc(p.key)}"`,
      sub: esc(p.income.name) + ' · not counted yet. Tap if it did', amt: fmt(p.amountCents) })).join('');
  }

  // ------------------------------------------------------------ Ahead (home)
  function headline(r) {
    if (!r.hasIncome && !r.hasBills) return { h: 'See the road to your next payday', p: 'Add a paycheck and your bills, and this page shows whether you\'re covered.', plain: true, btn: `<button type="button" class="btn" data-act="addIncome">Add a paycheck</button><button type="button" class="btn" data-act="addBill">Add a bill</button>` };
    if (r.missing.length) return { h: 'How much is in ' + esc(r.missing[0].name.toLowerCase()) + ' right now?', p: 'Your bills and paydays are in. This is the last number it needs.', plain: true, btn: `<button type="button" class="btn" data-act="setBalance" data-id="${esc(r.missing[0].id)}">Enter balance</button>` };
    const low = `Lowest point is <b>${esc(neg(r.low.balance))}</b> on ${nb(date(r.low.date))}.`;
    if (r.short) return { h: r.start < 0 ? 'You\'re short right now' : `You run short on ${nb(date(r.short))}`, p: low, bad: true };
    return { h: `You're covered through ${nb(date(r.end))}`, p: low };
  }
  function renderHome(more) {
    const r = outlook(), u = U(), hd = headline(r), known = !r.missing.length, t = today();
    // everything up to payday, payday itself, and the next few stops after it
    const late = r.stops.filter(s => s.late), ahead = r.stops.filter(s => !s.late);
    const pi = r.payday ? ahead.findIndex(s => s.kind === 'income' && s.date === r.payday.date) : -1;
    let end = pi < 0 ? 10 : pi + 1; let extra = pi < 0 ? 0 : 3;
    while (extra && end < ahead.length) { if (ahead[end].kind === 'bill') extra--; end++; }
    const shown = ahead.slice(0, end), rest = ahead.slice(end).filter(s => s.kind !== 'setaside').length;
    const lateSum = late.reduce((a, s) => a - s.amountCents, 0);
    const lateRows = late.length > 3 ? row({ cls: 'late', when: 'Late', name: plural(late.length, 'late bill'), sub: 'See them and mark them paid', act: 'data-act="roadLate"', amt: '−' + fmt(lateSum) }) : roadRows(r, late, known);
    const cardLate = W().overdue(t).filter(x => String(x.i.accountId || '').startsWith('debt:'));
    const cardNote = cardLate.length ? `<p class="rd-note">${plural(cardLate.length, 'late bill')} charged to a card ${cardLate.length === 1 ? 'isn\'t' : 'aren\'t'} on this road. <button type="button" class="link" data-act="roadLate">See late bills</button></p>` : '';
    const noIncome = r.hasBills && !r.hasIncome ? `<p class="rd-note">No paycheck is entered, so this only counts money going out. <button type="button" class="link" data-act="addIncome">Add a paycheck</button></p>` : '';
    return `<header class="hd${hd.bad ? ' bad' : ''}">
        <div class="topbar"><div class="hd-top"><span>${esc(long(t))}</span><span class="greet">${esc(u.greeting())}${u.firstName() ? ', ' + esc(u.firstName()) : ''}</span></div></div>
        <h1>${hd.h}</h1><p class="lead">${hd.p}</p>
        ${hd.plain ? `<div class="hd-btn">${hd.btn}</div>` : `<a class="hd-ch" href="#/forecast" aria-label="Open the 7-week forecast">${chart(r, { h: window.innerWidth > 900 ? 190 : 136 })}</a>`}
      </header>
      ${more.banner || ''}
      ${r.hasIncome || r.hasBills ? `<section class="road" aria-label="Road to payday">${nowStop(r)}${waitingPay(r)}${lateRows}${roadRows(r, shown, known)}</section>
      ${noIncome}${cardNote}
      <div class="rd-foot"><a class="btn" href="#/forecast">${rest ? `See all 7 weeks (${rest} more)` : 'Try a what-if'}</a></div>` : ''}
      <details class="rd-more" data-remember="homeMore"${u.ui.homeMore ? ' open' : ''}><summary>This month, net worth and more</summary>${more.html}</details>`;
  }

  // ------------------------------------------------------------ Budget > Forecast, with what-ifs
  const WI = { kind: 'spend', amount: 20000, debt: '', extra: 10000, bill: '', to: '', pick: null };
  const cards = () => W().debts().filter(d => !d.closed && W().debtBalance(d.id) > 0);
  const movable = r => r.stops.filter(s => s.kind === 'bill' && !s.late && !W().isAutopay(W().get('instances', s.id)));
  function whatIf(r) {
    const t = today(); let ev = r.events, title = '', apply = '';
    if (WI.kind === 'spend') { ev = ev.concat({ date: t, amountCents: -WI.amount, kind: 'whatif' }); title = `Spend ${fmt(WI.amount)} today`; }
    if (WI.kind === 'extra') {
      const d = cards().find(x => x.id === WI.debt) || cards()[0]; if (!d) return null; WI.debt = d.id;
      const bal = W().debtBalance(d.id), amt = Math.min(WI.extra, bal); ev = ev.concat({ date: t, amountCents: -amt, kind: 'whatif' });
      title = `Pay ${fmt(amt)} extra on ${d.name}`; apply = `<p>${esc(d.name)} goes from ${fmt(bal)} to ${fmt(bal - amt)}.</p><button type="button" class="btn sm" data-act="debtPay" data-id="${esc(d.id)}">Record a payment</button>`;
    }
    if (WI.kind === 'move') {
      const list = movable(r), s = list.find(x => x.id === WI.bill) || list[0]; if (!s) return null;
      if (WI.bill !== s.id || !WI.to) { WI.bill = s.id; const after = r.paydays.find(d => d > s.date); WI.to = after || W().addDays(s.date, 7); }
      const i = W().get('instances', s.id);
      ev = ev.filter(e => e.id !== s.id); if (WI.to <= r.end) ev = ev.concat(Object.assign({}, r.events.find(e => e.id === s.id), { date: WI.to < t ? t : WI.to }));
      title = `Pay ${i.name} on ${date(WI.to)}`;
      apply = WI.to === i.dueDate ? '<p>That\'s the day it\'s due now.</p>' : `<p>Check with the company first: this changes the date in the app, not with them.</p><button type="button" class="btn sm" data-act="fcMove">Move it to ${esc(date(WI.to))}</button>`;
    }
    const x = run(r.start, ev, t, r.end); x.paydays = r.paydays; x.title = title; x.apply = apply; return x;
  }
  function live() {
    const r = outlook(), x = whatIf(r), n = r.series.length, i = WI.pick == null ? null : Math.min(n - 1, WI.pick), v = x || r;
    const diff = x ? x.low.balance !== r.low.balance || x.low.date !== r.low.date : false;
    const verdict = !x ? '' : `<div class="wi-out${x.short ? ' bad' : ''}" role="status"><div><b>${esc(x.title)}</b><b>${x.short ? (r.short ? 'Still short' : 'Runs short') : r.short ? 'Fixes it' : 'Still OK'}</b></div>
      <p>${x.short ? `You'd run short on ${esc(date(x.short))}. Your lowest point would be ${esc(neg(x.low.balance))} on ${esc(date(x.low.date))}.` : diff ? `Your lowest point ${x.low.balance < r.low.balance ? 'drops' : x.low.balance > r.low.balance ? 'rises' : 'stays'} ${x.low.balance === r.low.balance ? 'at' : 'to'} ${esc(neg(x.low.balance))} on ${esc(date(x.low.date))}.` : `Your lowest point stays at ${esc(neg(r.low.balance))} on ${esc(date(r.low.date))}.`}</p>${x.apply}</div>`;
    const p = i == null ? null : v.series[i];
    return { chart: `${chart(v, { h: window.innerWidth > 900 ? 260 : 190, ghost: x && r, pick: i })}
      <input type="range" min="0" max="${n - 1}" value="${i == null ? v.series.findIndex(s => s.date === v.low.date) : i}" data-act-input="fcPick" aria-label="Pick a day" aria-valuetext="${p ? esc(long(p.date) + ', ' + neg(p.balance)) : ''}">`,
      read: p ? `<b class="num">${esc(neg(p.balance))}</b> on ${esc(long(p.date))}` : 'Drag across the chart to see any day.', out: verdict };
  }
  function redraw(keepRange) {
    const L = live(), c = $('#fcChart'); if (!c) return;
    if (keepRange) { const o = document.createElement('div'); o.innerHTML = L.chart; $('svg', c).replaceWith($('svg', o)); $('input', c).setAttribute('aria-valuetext', $('input', o).getAttribute('aria-valuetext')); } else c.innerHTML = L.chart;
    $('#fcRead').innerHTML = L.read; $('#fcOut').innerHTML = L.out;
  }
  function bar(name, used, of, note) {
    const pct = of > 0 ? Math.min(100, Math.round(used * 100 / of)) : 0, left = of - used;
    return `<div class="rd-bar${left < 0 ? ' over' : ''}"><div><b>${esc(name)}</b><b class="num">${left < 0 ? fmt(-left) + ' over' : fmt(left) + ' left'}</b></div><div class="tr"><i style="width:${pct}%"></i></div><small>${fmt(used)} of ${fmt(of)}${note ? ' · ' + note : ''}</small></div>`;
  }
  function wiInputs(r) {
    const u = U(), money = (k, v) => `<input class="input money-in" inputmode="decimal" autocomplete="off" value="${esc(W().centsToStr(v))}" data-act-input="fcSet" data-k="${k}" aria-label="Amount">`;
    if (WI.kind === 'spend') return `<label class="field"><span>Amount</span>${money('amount', WI.amount)}</label>`;
    if (WI.kind === 'extra') return cards().length ? `<label class="field"><span>Amount</span>${money('extra', WI.extra)}</label><label class="field"><span>Pay toward</span><select class="input" data-act-change="fcSet" data-k="debt">${cards().map(d => u.opt(d.id, d.name + ' · ' + fmt(W().debtBalance(d.id)), WI.debt)).join('')}</select></label>` : '<p class="muted small">No open debts to pay extra on.</p>';
    const list = movable(r);
    return list.length ? `<label class="field"><span>Bill</span><select class="input" data-act-change="fcSet" data-k="bill">${list.map(s => u.opt(s.id, s.name + ' · ' + date(s.date), WI.bill)).join('')}</select></label><label class="field"><span>Pay it on</span><input class="input" type="date" min="${today()}" value="${esc(WI.to)}" data-act-change="fcSet" data-k="to"></label>` : '<p class="muted small">No unpaid bills in these weeks to move.</p>';
  }
  function renderForecast() {
    const r = outlook(), t = today(), u = U();
    const top = `<div class="topbar"><div><h1>Next 7 weeks</h1><div class="sub">Your balance through ${esc(date(r.end))}. Try a change before you make it.</div></div></div>`;
    if (r.missing.length) return top + `<div class="empty"><b>Enter your ${esc(r.missing[0].name.toLowerCase())} balance first</b>The forecast starts from what you have today.<div style="margin-top:14px"><button class="btn primary" data-act="setBalance" data-id="${esc(r.missing[0].id)}">Enter balance</button></div></div>`;
    whatIf(r); // settles the default bill and card before the inputs are drawn
    const L = live();
    const kinds = [['spend', 'Spend money'], ['extra', 'Pay extra on a debt'], ['move', 'Move a bill']];
    // until payday: bills on the paycheck in use, and purchases since that payday against what was set aside
    const cur = W().currentPaycheck(t), next = r.payday; let bars = '';
    if (cur && cur.date <= t) {
      const plan = W().paycheckPlan(cur.key);
      if (plan.billTotal) bars += bar('Bills on the ' + date(cur.date) + ' paycheck', plan.paid, plan.billTotal, 'paid');
      const spent = W().list('expenses').filter(e => e.date >= cur.date && e.date <= t).reduce((a, e) => a + e.amountCents, 0);
      if (plan.setAsideTotal) bars += bar(plan.setAsides.length === 1 ? plan.setAsides[0].name : 'Set aside', spent, plan.setAsideTotal, 'all purchases since ' + date(cur.date));
    }
    const budgets = W().budgetStatus(W().monthOf(t));
    return top + `
      <div class="fc" id="fcChart">${L.chart}</div><p class="fc-read" id="fcRead">${L.read}</p>
      <section class="wi"><h2>What if I…</h2>
        <div class="chips">${kinds.map(([k, l]) => `<button type="button" class="chip${WI.kind === k ? ' on' : ''}" data-act="fcKind" data-k="${k}" aria-pressed="${WI.kind === k}">${l}</button>`).join('')}</div>
        <div class="wi-in">${wiInputs(r)}</div><div id="fcOut">${L.out}</div></section>
      ${bars ? `<section class="rd-bars"><h2>${next ? 'Until ' + esc(date(next.date)) : 'This paycheck'}</h2>${bars}</section>` : ''}
      ${budgets.length ? `<section class="rd-bars"><h2>${esc(W().monthLabel(W().monthOf(t)))} budgets</h2>${budgets.map(b => bar(W().catName(b.category), b.spent, b.budget)).join('')}</section>` : ''}
      <section><h2 class="rd-h">Every stop through ${esc(date(r.end))}</h2><div class="road">${nowStop(r)}${roadRows(r, r.stops, true)}</div>
      <p class="rd-note">Counts unpaid bills on their due dates, expected paychecks${r.stops.some(s => s.kind === 'setaside') ? ', and money you set aside each payday' : ''}. Bills charged to a credit card are left out. Everyday spending isn't guessed.</p></section>`;
  }

  // ------------------------------------------------------------ Bills: late bills as cards
  function lateCards(items) {
    const t = today();
    return items.map(({ i, s }) => {
      const d = W().diffDays(i.dueDate, t), auto = W().isAutopay(i);
      return `<article class="late-card" data-inst="${esc(i.id)}" aria-label="${esc(i.name)}, late"><small>${plural(d, 'day')} late · ${esc(date(i.dueDate))}${s.paid ? ' · ' + fmt(s.paid) + ' paid' : ''}</small>
        <div class="lc-t"><b>${esc(i.name)}</b><b class="num">${fmt(s.remaining)}</b></div>
        <div class="lc-b">${auto ? '' : `<button type="button" class="btn primary" data-act="markPaid" data-id="${esc(i.id)}">Mark paid</button><button type="button" class="btn" data-act="payPart" data-id="${esc(i.id)}">Pay part</button>`}<button type="button" class="btn" data-act="moveDue" data-id="${esc(i.id)}">Move</button><button type="button" class="btn icon ghost" data-act="billMenu" data-id="${esc(i.id)}" aria-label="More options for ${esc(i.name)}">${ic('dots')}</button></div></article>`;
    }).join('');
  }

  // ------------------------------------------------------------ Worth > Debt: the road to debt-free
  function renderDebtRoad(pro) {
    const w = W(), open = w.debts().filter(d => !d.closed && w.debtBalance(d.id) > 0);
    if (!open.length) return '';
    const total = w.totalDebt(), cur = w.monthOf(today());
    let rows, last, how, bad = false, about = true;
    const saved = (w.settings().smartBudget || {}).debt, P = window.WTPlan;
    if (pro && saved && P && P.debtPlans) {
      const r = P.debtPlans(), m = r.selected; bad = m.neverPaysOff;
      rows = m.order.map(x => ({ id: x.id, name: x.name, bal: x.balance, apr: x.apr, m: x.payoffMonth })); last = m.months;
      const rule = r.method === 'snowball' ? 'the smallest balance first' : r.method === 'custom' ? 'the order you picked' : 'the highest rate first';
      how = r.extra > 0 ? `${fmt(r.extra)} extra a month goes to ${rule}.` : `Following your saved plan: ${rule}.`;
    } else {
      const s = w.simulatePayoff(w.debtInputs(), 0, 'minimum'); bad = s.stuck; last = s.months;
      rows = s.debts.map(x => ({ id: x.id, name: x.name, bal: w.debtBalance(x.id), apr: x.apr, m: x.paidOffMonth })); how = 'This is paying the minimums only.';
    }
    rows.sort((a, b) => (a.m == null ? 9e9 : a.m) - (b.m == null ? 9e9 : b.m) || a.bal - b.bal);
    const mk = m => w.addMonthKey(cur, m), lbl = m => w.monthLabel(mk(m), true);
    const h = bad || last == null ? 'At this pace, some debt never gets paid off' : `Debt-free around ${nb(lbl(last))}`;
    return `<section class="debt-road"><h2>${h}</h2><p>${fmt(total)} owed today. ${how}</p><div class="road tall">${rows.map((x, k) => { const L = x.m == null ? ['Not', 'yet'] : lbl(x.m).split(' '); const d = w.get('debts', x.id);
      return row({ cls: (k === 0 ? 'now ' : '') + (k === rows.length - 1 && x.m != null ? 'pay end' : '') + (x.m == null ? ' late' : ''), when: L[0], year: L[1], name: x.name, sub: `${esc(w.pctStr(x.apr || 0))} APR${d && d.minCents ? ' · ' + fmt(d.minCents) + '/mo' : ''}`, act: `data-act="roadDebt" data-id="${esc(x.id)}"`, amt: fmt(x.bal) }); }).join('')}</div></section>`;
  }

  // ------------------------------------------------------------ the Add sheet
  const KINDS = [['purchase', 'Purchase'], ['bill', 'Bill'], ['income', 'Income'], ['transfer', 'Transfer']];
  function topCategories() {
    const w = W(), since = w.addDays(today(), -120), n = {};
    w.list('expenses').forEach(e => { if (e.date >= since) n[e.category] = (n[e.category] || 0) + 1; });
    const have = new Set(w.categories().map(c => c.id)), out = Object.keys(n).filter(c => have.has(c)).sort((a, b) => n[b] - n[a]);
    ['cat_groceries', 'cat_gas', 'cat_restaurants', 'cat_dining', 'cat_shopping', 'cat_household', 'cat_health', 'cat_medical', 'cat_entertainment'].forEach(c => { if (have.has(c) && !out.includes(c)) out.push(c); });
    return out.slice(0, 5);
  }
  function addSheet(kind) {
    const u = U(), w = W(), st = { kind: KINDS.some(k => k[0] === kind) ? kind : 'purchase' };
    const base = outlook(), unpaid = w.instancesBetween(w.addDays(today(), -45), w.addDays(today(), 30)).filter(i => !i.skipped && !w.isAutopay(i) && w.instStatus(i).remaining > 0);
    const accs = w.accounts(), accOpts = sel => accs.map(a => u.opt(a.id, a.name, sel)).join('');
    const dt = (l, v) => u.field(l || 'Date', `<input class="input" type="date" name="date" value="${v || today()}">`);
    const pane = {
      purchase: () => { const top = topCategories(), first = top[0] || 'cat_groceries';
        return `<div class="chips add-cats" role="group" aria-label="Category">${top.map(c => `<button type="button" class="chip${c === first ? ' on' : ''}" data-cat="${esc(c)}" aria-pressed="${c === first}">${esc(w.catName(c))}</button>`).join('')}</div>
        <div class="form-grid">${u.field('Category', `<select class="input" name="category">${u.catOptions(first)}</select>`)}${dt()}${u.field('Paid with', `<select class="input" name="source">${u.sourceOptions(w.defaultAccountId())}</select>`)}${u.field('Where', '<input class="input" name="note" placeholder="Walmart, Shell…" maxlength="120">')}</div>`; },
      bill: () => `<div class="form-grid">${u.field('Bill name', '<input class="input" name="name" placeholder="Electric" maxlength="80">')}${dt('First due date')}${u.field('How often', `<select class="input" name="frequency">${Object.entries(w.FREQS).filter(([k]) => k !== 'custom').map(([k, l]) => u.opt(k, l, 'monthly')).join('')}</select>`)}${u.field('Category', `<select class="input" name="category">${u.catOptions('cat_utilities')}</select>`)}</div>`,
      income: () => `<div class="form-grid">${u.field('Kind', `<select class="input" name="type">${['bonus', 'overtime', 'side job', 'refund', 'gift', 'other'].map(x => u.opt(x, x[0].toUpperCase() + x.slice(1))).join('')}</select>`)}${dt()}${u.field('Into', `<select class="input" name="source">${accOpts(w.defaultAccountId())}</select>`)}${u.field('Note', '<input class="input" name="note" maxlength="120">')}</div><p class="tiny muted">For one-time money. A regular job goes in as a paycheck: <button type="button" class="link" data-add="job">add a job</button>.</p>`,
      transfer: () => accs.length < 2 ? '<p class="muted">You need two accounts to move money between them. Add one in Settings, under Accounts.</p>' : `<div class="form-grid">${u.field('From', `<select class="input" name="from">${accOpts(w.defaultAccountId())}</select>`)}${u.field('To', `<select class="input" name="to">${accOpts((accs.find(a => a.type === 'savings') || accs.find(a => a.id !== w.defaultAccountId())).id)}</select>`)}${dt()}${u.field('Note', '<input class="input" name="note" maxlength="120">')}</div>`,
    };
    const keys = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '.', '0', 'del'];
    const body = `<div class="seg add-kinds" role="group" aria-label="What to add">${KINDS.map(([k, l]) => `<button type="button" data-kind="${k}" class="${st.kind === k ? 'on' : ''}" aria-pressed="${st.kind === k}">${l}</button>`).join('')}</div>
      <label class="add-amt"><span aria-hidden="true">${esc(w.settings().currencySymbol || '$')}</span><input name="amount" inputmode="none" autocomplete="off" placeholder="0.00" aria-label="Amount" maxlength="12"></label>
      <div class="add-pane"></div><p class="add-res" role="status"></p>
      <div class="keys" role="group" aria-label="Number pad">${keys.map(k => `<button type="button" tabindex="-1" data-key="${k}"${k === 'del' ? ' aria-label="Delete last digit"' : k === '.' ? ' aria-label="Decimal point"' : ''}>${k === 'del' ? ic('back') : k}</button>`).join('')}</div>`;
    const m = u.modal({
      title: 'Add', cls: 'add-sheet', body, footer: `<button type="button" class="btn ghost" data-add="more">More options</button><button class="btn primary" type="submit">Save purchase</button>`,
      onMount: f => {
        const amt = f.elements.amount, paneEl = $('.add-pane', f), res = $('.add-res', f), save = $('[type=submit]', f);
        const size = () => { amt.style.width = Math.max(4, (amt.value || '0.00').length) + 0.4 + 'ch'; };
        const result = () => {
          size(); const c = w.parseMoney(amt.value) || 0; res.className = 'add-res'; res.innerHTML = '';
          if (st.kind === 'purchase' && c > 0) {
            const same = unpaid.find(i => w.instStatus(i).remaining === c);
            if (same) { res.innerHTML = `<span><b>${esc(same.name)}</b> is ${fmt(c)} too, due ${esc(date(same.dueDate))}. Is this that bill?</span><button type="button" class="btn sm" data-add="paybill" data-id="${esc(same.id)}">Mark it paid</button>`; return; }
          }
          if (base.missing.length || !base.accounts.length) return;
          const src = f.elements.source, acc = src && src.value, day = f.elements.date && f.elements.date.value;
          let ch = 0, on = day && day > today() ? day : today();
          const avail = id => base.accounts.some(a => a.id === id);
          if (st.kind === 'purchase') { if (String(acc).startsWith('debt:')) { res.innerHTML = '<span>Goes on the card, so your cash doesn\'t change.</span>'; return; } ch = avail(acc) ? -c : 0; }
          if (st.kind === 'bill') { ch = -c; on = day || today(); }
          if (st.kind === 'income') ch = avail(acc) ? c : 0;
          if (st.kind === 'transfer' && f.elements.from) ch = (avail(f.elements.to.value) ? c : 0) - (avail(f.elements.from.value) ? c : 0);
          if (on > base.end) return;
          const r = ch ? run(base.start, base.events.concat({ date: on < today() ? today() : on, amountCents: ch, kind: 'new' }), today(), base.end) : base;
          res.classList.toggle('bad', r.low.balance < 0);
          res.innerHTML = `<span>Lowest point ${r.low.balance === base.low.balance ? 'stays at' : r.low.balance < base.low.balance ? 'drops to' : 'rises to'}</span><b class="num">${esc(neg(r.low.balance))}</b><small>on ${esc(date(r.low.date))}</small>`;
        };
        const show = k => {
          st.kind = k; $$('[data-kind]', f).forEach(b => { const on = b.dataset.kind === k; b.classList.toggle('on', on); b.setAttribute('aria-pressed', on); });
          paneEl.innerHTML = pane[k](); save.textContent = 'Save ' + k; save.disabled = k === 'transfer' && accs.length < 2;
          $('[data-add=more]', f).hidden = k === 'income' || k === 'transfer'; result();
        };
        f.addEventListener('input', result); f.addEventListener('change', e => { if (e.target.name === 'category') $$('[data-cat]', f).forEach(b => { const on = b.dataset.cat === e.target.value; b.classList.toggle('on', on); b.setAttribute('aria-pressed', on); }); result(); });
        f.addEventListener('click', e => {
          const k = e.target.closest('[data-key]'), kd = e.target.closest('[data-kind]'), c = e.target.closest('[data-cat]'), a = e.target.closest('[data-add]');
          if (kd) show(kd.dataset.kind);
          if (c) { f.elements.category.value = c.dataset.cat; f.elements.category.dispatchEvent(new Event('change', { bubbles: true })); }
          if (k) {
            let v = amt.value.replace(/[^\d.]/g, ''); const key = k.dataset.key;
            if (key === 'del') v = v.slice(0, -1); else if (key === '.') v = v.includes('.') ? v : (v || '0') + '.'; else if (!/\.\d\d$/.test(v) && v.length < 10) v = v === '0' ? key : v + key;
            amt.value = v; result();
          }
          if (a) {
            const cents = w.parseMoney(amt.value) || null, el = f.elements;
            if (a.dataset.add === 'paybill') { m.close(); u.pay(a.dataset.id); }
            if (a.dataset.add === 'job') { m.close(); u.act('addIncome', {}); }
            if (a.dataset.add === 'more') { const p = { amountCents: cents, date: el.date && el.date.value, category: el.category && el.category.value }; const kindNow = st.kind; if (kindNow === 'purchase') { p.source = el.source.value; p.description = el.note.value; } else { p.name = el.name.value; p.frequency = el.frequency.value; } m.close(); if (kindNow === 'purchase') u.expenseModal(p); else u.addBill(p); }
          }
        });
        show(st.kind); setTimeout(() => amt.focus({ preventScroll: true }), 60);
      },
      onSubmit: (f, form, close) => {
        const c = u.needMoney(f.amount), day = f.date;
        if (!/^\d{4}-\d{2}-\d{2}$/.test(day || '')) throw new u.UserError('Pick a date');
        if (st.kind === 'purchase') return u.saveExpense({ amountCents: c, date: day, category: f.category, sourceId: f.source, description: (f.note || '').trim(), notes: '', receiptId: null }, close);
        if (st.kind === 'bill') {
          if (!f.name || !f.name.trim()) throw new u.UserError('Enter a bill name');
          w.addTemplate({ name: f.name, amountCents: c, anchor: day, frequency: f.frequency, category: f.category }); u.toast(f.name.trim() + ' added');
        }
        if (st.kind === 'income') { w.addExtraIncome({ type: f.type, amountCents: c, date: day, accountId: f.source, incomeId: null, note: f.note }); u.toast('Income added'); }
        if (st.kind === 'transfer') { if (f.from === f.to) throw new u.UserError('Pick two different accounts'); w.addTransfer({ fromId: f.from, toId: f.to, amountCents: c, date: day, note: f.note }); u.toast('Transfer saved'); }
        u.refresh();
      },
    });
    return m;
  }

  // ------------------------------------------------------------ actions
  const act = {
    roadLate() { const u = U(); u.ui.billsTab = 'upcoming'; u.ui.upRange = 'month'; u.ui.month = u.curMonth(); u.ui.billFilter = 'overdue'; if (u.ui.route === 'bills') u.refresh(); else u.go('bills'); },
    roadPay(d) { const u = U(); u.ui.pcKey = d.key; u.ui.pcPickedOn = today(); u.ui.pcView = 'now'; u.go('paychecks'); },
    roadDebt(d) { const n = $(`.debt-row[data-debt="${CSS.escape(d.id)}"]`); if (n) { n.scrollIntoView({ block: 'center' }); n.classList.add('flash'); } },
    fcKind(d) { if (!['spend', 'extra', 'move'].includes(d.k)) return; WI.kind = d.k; WI.pick = null; U().refresh(); },
    fcPick(d, el) { WI.pick = +el.value; redraw(true); },
    fcSet(d, el) {
      if (d.k === 'amount' || d.k === 'extra') { const c = W().parseMoney(el.value); if (c == null || c < 0) return; WI[d.k] = c; }
      if (d.k === 'debt') WI.debt = el.value;
      if (d.k === 'to' && /^\d{4}-\d{2}-\d{2}$/.test(el.value)) WI.to = el.value;
      if (d.k === 'bill') { WI.bill = el.value; WI.to = ''; U().refresh(); return; }
      redraw();
    },
    fcMove() { const i = W().get('instances', WI.bill), to = WI.to, was = i && i.dueDate; if (!i || !to) return; W().moveInstanceDue(i.id, to); WI.bill = ''; WI.to = ''; U().toast(i.name + ' moved to ' + date(to), { undo: () => { W().moveInstanceDue(i.id, was); U().refresh(); } }); U().refresh(); },
  };
  window.WTExt = window.WTExt || {};
  window.WTExt.road = { act };
  window.WTRoadUI = { ready: true, renderHome, renderForecast, renderDebtRoad, lateCards, addSheet, outlook, _run: run };
})();
