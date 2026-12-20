// Run: node --test fortress-finance/tests/security.test.js
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const fs = require('fs');
const os = require('os');
const { execFileSync } = require('child_process');
const X = require(path.join(__dirname, '../web/xlsx.js'));
const WT = require(path.join(__dirname, '../web/core.js'));
const S = require(path.join(__dirname, '../web/store.js'));

test('CSV neutralizes formula injection in text cells', () => {
  const csv = X.buildCsv({ columns: [{ header: 'Name' }, { header: 'Amt', type: 'money' }], rows: [
    ['=HYPERLINK("http://evil","x")', 1234], ['+cmd|calc', -500], ['-2+3', 0], ['@SUM(A1)', 1], ['\tx', 2], ['\rx', 3], ['normal, text "q"', 4],
  ] });
  const lines = csv.replace(/^﻿/, '').split('\r\n');
  assert.equal(lines[1], `"'=HYPERLINK(""http://evil"",""x"")",12.34`);
  assert.equal(lines[2], "'+cmd|calc,-5.00"); // negative money stays a number
  assert.ok(lines[3].startsWith("'-2+3"));
  assert.ok(lines[4].startsWith("'@SUM"));
  assert.ok(lines[5].startsWith("'\tx"));
  assert.ok(lines[6].startsWith(`"'\rx"`));
  assert.equal(lines[7], '"normal, text ""q""",0.04');
});

test('CSV/XLSX skip non-finite numbers', () => {
  const csv = X.buildCsv({ columns: [{ header: 'A', type: 'money' }, { header: 'B', type: 'number' }], rows: [[NaN, Infinity]] });
  assert.equal(csv.split('\r\n')[1], ',');
  const x = X.buildXlsx([{ name: 'S', columns: [{ header: 'A', type: 'money' }, { header: 'D', type: 'date' }], rows: [[NaN, '2026-13-45x']] }]);
  assert.ok(!Buffer.from(x).toString('latin1').includes('NaN'));
});

test('XLSX is valid, escapes XML and control characters (opened with openpyxl)', (t) => {
  const evil = '<x>&"\u0001\u0008 =1+1 \uD800 tail';
  const bytes = X.buildXlsx([{ name: 'Bills/<1>', columns: [{ header: 'Text' }, { header: 'Money', type: 'money' }, { header: 'Date', type: 'date' }], rows: [[evil, 12345, '2026-11-06'], ['=CMD()', -1, '']] }]);
  const f = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'wtx-')), 't.xlsx');
  fs.writeFileSync(f, bytes);
  let out;
  try {
    out = execFileSync('python3', ['-I', '-c', `
import openpyxl,sys,json
wb=openpyxl.load_workbook(sys.argv[1]); ws=wb.worksheets[0]
print(json.dumps({'title':ws.title,'a2':ws['A2'].value,'b2':str(ws['B2'].value),'c2':str(ws['C2'].value),'a3':ws['A3'].value,'t3':ws['A3'].data_type}))`, f]).toString();
  } catch (e) { t.skip('openpyxl not available: ' + e.message); return; }
  const r = JSON.parse(out);
  assert.equal(r.title, 'Bills <1>');
  assert.ok(r.a2.startsWith('<x>&"'));
  assert.ok(!/[\u0001\u0008]/.test(r.a2));
  assert.equal(r.b2, '123.45');
  assert.ok(r.c2.startsWith('2026-11-06'));
  assert.equal(r.a3, '=CMD()'); // stored as text (inline string), never a formula
  assert.equal(r.t3, 's');
});

test('backup sanitizer: prototype pollution, bad ids, bad types, bad colors, bad images', () => {
  const raw = JSON.parse(`{
    "templates": {
      "bill_ok": {"id":"bill_ok","name":"Rent","category":"cat_housing","versions":[{"from":"2026-11-01","anchor":"2026-11-01","amountCents":"70000","frequency":"monthly"}]},
      "bill_bad": {"id":"bill_bad","name":"Bad","versions":[{"from":"x","anchor":"2026-11-01","amountCents":1,"frequency":"monthly"}]},
      "__proto__": {"id":"__proto__","polluted":true,"name":"p","versions":[]}
    },
    "instances": {
      "i_bill_ok_2026-11-01": {"id":"i_bill_ok_2026-11-01","templateId":"bill_ok","periodKey":"2026-11-01","dueDate":"2026-11-01","amountCents":70000.4,"name":"Rent","custom":"zzz"},
      "x\\" onmouseover=\\"alert(1)": {"id":"x\\" onmouseover=\\"alert(1)","templateId":"bill_ok","periodKey":"2026-12-01","dueDate":"2026-12-01","amountCents":1,"name":"x"},
      "i_ghost_2026-11-02": {"id":"i_ghost_2026-11-02","templateId":"ghost","periodKey":"2026-11-02","dueDate":"2026-11-02","amountCents":500,"name":"Ghost"}
    },
    "payments": {
      "p1": {"id":"p1","instanceId":"i_bill_ok_2026-11-01","amountCents":70000,"date":"2026-11-02"},
      "p2": {"id":"p2","instanceId":"nope","amountCents":1,"date":"2026-11-02"},
      "p3": {"id":"p3","instanceId":"i_bill_ok_2026-11-01","amountCents":"abc","date":"2026-11-02"}
    },
    "categories": {"cat_x": {"id":"cat_x","name":"<img src=x onerror=alert(1)>","color":"red;}</style><script>alert(1)</script>"}},
    "receipts": {"r1": {"id":"r1","dataUrl":"javascript:alert(1)"}, "r2": {"id":"r2","dataUrl":"data:image/png;base64,iVBORw0KGgo="}},
    "expenses": {"e1": {"id":"e1","amountCents":100,"date":"2026-11-03","category":"cat_x","receiptId":"r1"}},
    "accounts": {"acc_checking": {"id":"acc_checking","name":"Checking","type":"<b>x</b>","openingCents":"1000"}},
    "meta": {"settings": {"id":"settings","theme":"<script>","dashboard":{"order":["summary","<img>"],"hidden":[]},"evil":"x","__proto__":{"polluted":true}}},
    "debts": {"d1": {"id":"d1","name":"Card","type":"credit_card","startBalanceCents":1e20,"startDate":"2026-11-01"}}
  }`);
  const { data, report } = S.sanitizeData(raw, WT.COLLS);
  assert.equal({}.polluted, undefined);
  assert.equal(Object.getPrototypeOf(data.templates), Object.prototype);
  assert.ok(data.templates.bill_ok);
  assert.equal(data.templates.bill_ok.versions[0].amountCents, 70000);
  assert.equal(data.templates.bill_bad, undefined);
  assert.equal(data.instances['i_bill_ok_2026-11-01'].amountCents, 70000);
  assert.deepEqual(data.instances['i_bill_ok_2026-11-01'].custom, {});
  assert.equal(Object.keys(data.instances).some(k => k.includes('"')), false);
  assert.ok(data.templates.ghost && data.templates.ghost.deleted, 'orphan instance keeps its history via a recreated deleted bill');
  assert.ok(data.payments.p1);
  assert.equal(data.payments.p2, undefined);
  assert.equal(data.payments.p3, undefined);
  assert.equal(data.categories.cat_x.color, '#94a3b8');
  assert.equal(data.receipts.r1, undefined);
  assert.ok(data.receipts.r2);
  assert.equal(data.expenses.e1.receiptId, null);
  assert.equal(data.accounts.acc_checking.type, 'other');
  assert.equal(data.accounts.acc_checking.openingCents, 1000);
  assert.equal(data.meta.settings.theme, undefined);
  assert.equal(data.meta.settings.evil, undefined);
  assert.deepEqual(data.meta.settings.dashboard.order, ['summary']);
  assert.equal(data.debts.d1, undefined);
  assert.ok(report.dropped >= 6);
  // the cleaned data loads and runs through core logic without throwing
  WT.setToday('2026-11-06');
  WT.init(data, { put() { }, del() { } });
  WT.runMaintenance('2026-11-06');
  assert.deepEqual(WT.integrity(), []);
  assert.throws(() => S.sanitizeData(null, WT.COLLS));
  assert.throws(() => S.sanitizeData([], WT.COLLS));
});

test('backup restore keeps milestones, milestone notifications and favorite tips, and cleans them', () => {
  const raw = { meta: { settings: { id: 'settings',
    achievementsNotify: true,
    achievements: { debt_25: '2026-10-01', nw_1k: '2026-11-05', bad_date: 'yesterday', '<img>': '2026-11-01', __proto__: '2026-11-01' },
    tips: { favorites: ['budgeting-03', 'budgeting-03', 'debt-01', '<script>', 42], other: 'x' } } } };
  const { data } = S.sanitizeData(raw, WT.COLLS);
  const s = data.meta.settings;
  assert.equal(s.achievementsNotify, true);
  assert.deepEqual(s.achievements, { debt_25: '2026-10-01', nw_1k: '2026-11-05' }, 'only real ids with real dates');
  assert.deepEqual(s.tips, { favorites: ['budgeting-03', 'debt-01'] }, 'favorites de-duplicated, bad ids dropped');
  const none = S.sanitizeData({ meta: { settings: { id: 'settings', achievementsNotify: 'yes', achievements: ['x'], tips: 'x' } } }, WT.COLLS).data.meta.settings;
  assert.equal(none.achievementsNotify, undefined); assert.equal(none.achievements, undefined); assert.equal(none.tips, undefined);
  assert.equal({}.polluted, undefined);
});

// ---- 1.9.7: fixes from the "vibe coding security" review (rate limits, PIN guessing) ----

function fakeLocalStorage() {
  const m = new Map();
  return { getItem: k => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: k => m.delete(k), _m: m };
}
function freshAccounts() {
  const p = require.resolve(path.join(__dirname, '../web/accounts.js'));
  delete require.cache[p];
  globalThis.localStorage = fakeLocalStorage();
  return require(p);
}

test('wrong PINs: 4 free tries, then a lockout that keeps doubling with no cap', () => {
  const A = freshAccounts();
  const t0 = 1_800_000_000_000;
  for (let i = 1; i <= 4; i++) { assert.equal(A.pinFailed(t0), 0); assert.equal(A.pinWait(t0), 0); }
  assert.equal(A.pinFailed(t0), 30);
  assert.equal(A.pinWait(t0), 30);
  assert.equal(A.pinWait(t0 + 29_000), 1);
  assert.equal(A.pinWait(t0 + 30_000), 0);
  assert.equal(A.pinFailed(t0 + 30_000), 60);
  assert.equal(A.pinFailed(t0 + 100_000), 120);
  let w = 0; for (let i = 0; i < 7; i++) w = A.pinFailed(t0 + 200_000);
  assert.equal(w, 120 * Math.pow(2, 7)); // 14th wrong PIN: 256 minutes, past the old 15-minute cap
  assert.equal(A.pinWait(t0 + 200_000), w);
  for (let i = 0; i < 200; i++) w = A.pinFailed(t0);
  assert.ok(Number.isFinite(w) && w > 1e15, 'still a real, enormous number after hundreds of tries');
  assert.ok(A.pinWait(t0) > 1e9);
  A.pinOk();
  assert.equal(A.pinWait(t0 + 200_000), 0);
  assert.equal(A.pinFails(), 0);
});

test('wrong-PIN lockout survives a restart (it is stored, not kept in memory)', () => {
  const A = freshAccounts();
  const ls = globalThis.localStorage;
  const t0 = 1_800_000_000_000;
  for (let i = 0; i < 5; i++) A.pinFailed(t0);
  // "restart": load the module again over the same storage
  const p = require.resolve(path.join(__dirname, '../web/accounts.js'));
  delete require.cache[p];
  globalThis.localStorage = ls;
  const B = require(p);
  assert.equal(B.pinFails(), 5);
  assert.equal(B.pinWait(t0 + 1000), 29);
});

test('wrong-PIN lockout: tampered or clock-skewed values cannot lock forever or crash', () => {
  const A = freshAccounts();
  const t0 = 1_800_000_000_000;
  globalThis.localStorage.setItem('wt.pinFails', JSON.stringify({ fails: 6, until: t0 + 10 * 365 * 86400000 }));
  assert.equal(A.pinWait(t0), 60); // never more than the wait 6 wrong tries earned
  globalThis.localStorage.setItem('wt.pinFails', '{not json');
  assert.equal(A.pinWait(t0), 0);
  assert.equal(A.pinFails(), 0);
  globalThis.localStorage.setItem('wt.pinFails', JSON.stringify({ fails: 'x', until: 'y' }));
  assert.equal(A.pinFailed(t0), 0);
});

test('wrong-PIN counts are per account', () => {
  const A = freshAccounts();
  const t0 = 1_800_000_000_000;
  const id = A.create('Second');
  for (let i = 0; i < 6; i++) A.pinFailed(t0, id);
  assert.ok(A.pinWait(t0, id) > 0);
  assert.equal(A.pinWait(t0, A.MAIN), 0);
});

test('every PIN check in the app goes through the stored lockout', () => {
  const src = fs.readFileSync(path.join(__dirname, '../web/app.js'), 'utf8');
  const direct = src.split('\n').filter(l => /S\.unlock\(/.test(l) && !/biometricTakePin/.test(l) && !/async function guardedUnlock|if \(await S\.unlock\(p\)\) \{ ACC\.pinOk\(\); return true; \}/.test(l));
  assert.deepEqual(direct, [], 'PIN checks must use guardedUnlock');
  assert.ok(!/let tries = 0/.test(src), 'no in-memory try counter');
});

test('native rate limits: address search and Drive backup', () => {
  const dir = path.join(__dirname, '../android/app/src/main/java/com/wealthtrack/app');
  const addr = fs.readFileSync(path.join(dir, 'AddressLookup.java'), 'utf8');
  assert.match(addr, /MIN_GAP_MS = 1000/);
  assert.match(addr, /PER_MINUTE = 30/);
  assert.match(addr, /PER_DAY = 300/);
  assert.match(addr, /takeSlot\(/);
  const drive = fs.readFileSync(path.join(dir, 'GoogleDriveBackup.java'), 'utf8');
  assert.match(drive, /BACKUP_MIN_GAP_MS = 15_000/);
  assert.match(drive, /BACKUPS_PER_DAY = 200/);
  assert.match(drive, /backupsToday >= BACKUPS_PER_DAY/);
});
