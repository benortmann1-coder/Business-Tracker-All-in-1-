/* Fortress Finance accounts: several separate sets of data on one device.
 *
 * Each account has its own IndexedDB database, PIN, settings, backups and Google Drive backup file.
 * The first account ("main") keeps the original database name ("wealthtrack"), so installs from
 * before accounts existed carry on unchanged. Drive backups are named FortressFinance-backup*.json; the
 * Android side still finds a backup saved under an older name (Moneyfort-backup*.json or WealthTrack-backup*.json) and
 * renames it on the next backup.
 *
 * The list of accounts (id + name only, no money data) and which one is open live in localStorage.
 * Signing out just marks the device as signed out; the next start shows the account picker.
 * Loaded before store.js, which asks dbName() which database to open.
 */
(function (root) {
  'use strict';
  const REG = 'wt.accounts', ACTIVE = 'wt.activeAccount', OUT = 'wt.signedOut';
  const MAIN = 'main';
  const ID_RE = /^[a-z0-9]{1,24}$/;
  // per-account switches kept in localStorage (everything else is in the account's own database)
  const PER_ACCOUNT = ['wt.demoDone', 'wt.restoreAfterReset', 'wt.gd', 'wt.rem', 'wt.previewFree', 'wt.tourDone', 'wt.pinFails', 'wt.wiped'];

  const ls = {
    get(k) { try { return root.localStorage.getItem(k); } catch (e) { return null; } },
    set(k, v) { try { root.localStorage.setItem(k, v); } catch (e) { /* storage blocked */ } },
    del(k) { try { root.localStorage.removeItem(k); } catch (e) { /* storage blocked */ } },
  };
  const cleanName = n => String(n == null ? '' : n).replace(/[\u0000-\u001f<>]/g, '').replace(/\s+/g, ' ').trim().slice(0, 30);

  function list() {
    let a = null;
    try { a = JSON.parse(ls.get(REG) || 'null'); } catch (e) { a = null; }
    if (!Array.isArray(a)) a = [];
    const seen = new Set(); const out = [];
    for (const x of a) {
      if (!x || typeof x.id !== 'string' || !ID_RE.test(x.id) || seen.has(x.id)) continue;
      seen.add(x.id); out.push({ id: x.id, name: cleanName(x.name) || 'Account', created: typeof x.created === 'string' ? x.created.slice(0, 10) : '' });
    }
    if (!seen.has(MAIN)) out.unshift({ id: MAIN, name: 'My account', created: '' });
    return out;
  }
  const save = a => ls.set(REG, JSON.stringify(a));
  const get = id => list().find(x => x.id === id) || null;

  function active() { const id = ls.get(ACTIVE); return id && get(id) ? id : MAIN; }
  const isMain = (id = active()) => id === MAIN;
  const dbName = (id = active()) => isMain(id) ? 'wealthtrack' : 'wealthtrack-' + id;
  const driveFile = (id = active()) => isMain(id) ? 'FortressFinance-backup.json' : 'FortressFinance-backup-' + id + '.json';
  /** localStorage key for this account: the main account keeps the original key. */
  function key(k, id = active()) {
    if (isMain(id) || !PER_ACCOUNT.includes(k)) return k;
    return 'wt.a.' + id + '.' + k.slice(3);
  }

  function create(name) {
    const n = cleanName(name);
    if (!n) throw new Error('Give the account a name');
    const a = list();
    if (a.length >= 10) throw new Error('You can have up to 10 accounts on one device');
    if (a.some(x => x.name.toLowerCase() === n.toLowerCase())) throw new Error('There is already an account called ' + n);
    let id;
    do { id = Math.random().toString(36).slice(2, 10).replace(/[^a-z0-9]/g, '') || 'a' + Date.now().toString(36); } while (a.some(x => x.id === id) || id === MAIN);
    a.push({ id, name: n, created: new Date().toISOString().slice(0, 10) });
    save(a);
    return id;
  }
  function rename(id, name) {
    const n = cleanName(name); if (!n) throw new Error('Give the account a name');
    const a = list(); const x = a.find(y => y.id === id); if (!x) throw new Error('That account no longer exists');
    if (a.some(y => y.id !== id && y.name.toLowerCase() === n.toLowerCase())) throw new Error('There is already an account called ' + n);
    x.name = n; save(a);
  }
  function switchTo(id) { if (!get(id)) throw new Error('That account no longer exists'); ls.set(ACTIVE, id); ls.del(OUT); }
  function signOut() { ls.set(OUT, '1'); }
  const signedOut = () => ls.get(OUT) === '1';

  /** Deletes another account and all of its data on this device (never the main or the open one). */
  function remove(id) {
    if (isMain(id)) throw new Error('The first account can\'t be deleted. Use Erase everything instead.');
    if (id === active()) throw new Error('Switch to another account first');
    if (!get(id)) return Promise.resolve();
    save(list().filter(x => x.id !== id));
    for (const k of PER_ACCOUNT) ls.del(key(k, id));
    return new Promise(res => {
      try {
        const r = root.indexedDB.deleteDatabase(dbName(id));
        r.onsuccess = r.onerror = r.onblocked = () => res();
      } catch (e) { res(); }
    });
  }

  /* Wrong-PIN lockout. The count and the wait are kept in localStorage per account, so closing and
   * reopening the app does not reset them (before 1.9.7 the count lived in memory only, so killing the
   * app gave unlimited guesses). The first 4 wrong PINs are free; from the 5th on, each one locks PIN
   * entry for 30 s, then 1, 2, 4, 8... minutes, doubling every time with no upper limit (Ben's call).
   * A correct PIN or a new PIN clears it; Forgot PIN (erase / restore from Drive) always stays available. */
  const PIN_FREE = 4, PIN_BASE = 30;
  const PIN_WIPE = 10; // the 10th wrong PIN in a row erases this account's data on this device (Ben's call)
  const SAFE_MS = Number.MAX_SAFE_INTEGER; // only keeps the stored time a real number after ~50 doublings
  function pinState(id = active()) {
    let st = null; try { st = JSON.parse(ls.get(key('wt.pinFails', id)) || 'null'); } catch (e) { st = null; }
    const fails = st && Number.isFinite(st.fails) && st.fails > 0 ? Math.min(Math.floor(st.fails), 1000) : 0;
    const until = st && Number.isFinite(st.until) && st.until > 0 ? st.until : 0;
    return { fails, until };
  }
  const pinDelay = fails => fails <= PIN_FREE ? 0 : PIN_BASE * Math.pow(2, Math.min(fails - PIN_FREE - 1, 60));
  /** Seconds until another PIN may be tried (0 = now). A clock moved back or an edited value can't stretch it
   *  past the wait that the number of wrong tries earned. */
  function pinWait(now = Date.now(), id = active()) {
    const { fails, until } = pinState(id);
    if (!until || until <= now) return 0;
    return Math.ceil(Math.min(until - now, pinDelay(fails) * 1000) / 1000);
  }
  /** Record a wrong PIN; returns the seconds to wait before the next try. */
  function pinFailed(now = Date.now(), id = active()) {
    const fails = pinState(id).fails + 1;
    const wait = pinDelay(fails);
    ls.set(key('wt.pinFails', id), JSON.stringify({ fails, until: wait ? Math.min(now + wait * 1000, SAFE_MS) : 0 }));
    return wait;
  }
  function pinOk(id = active()) { ls.del(key('wt.pinFails', id)); }
  const pinFails = (id = active()) => pinState(id).fails;

  const WTAccounts = { MAIN, PER_ACCOUNT, list, get, active, isMain, dbName, driveFile, key, create, rename, switchTo, signOut, signedOut, remove, cleanName,
    pinWait, pinFailed, pinOk, pinFails, pinDelay, PIN_FREE, PIN_WIPE };
  if (typeof module !== 'undefined' && module.exports) module.exports = WTAccounts;
  else root.WTAccounts = WTAccounts;
})(typeof window !== 'undefined' ? window : globalThis);
