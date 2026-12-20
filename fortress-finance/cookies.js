/* Fortress Finance website cookie choice.
 *
 * Shows a small banner until the visitor picks Accept or Decline, then remembers the answer for a
 * year in one cookie, "wt_consent" (accepted | declined).
 * Visitor statistics (Cloudflare Web Analytics, no cookies) load only after Accept, through
 * WTConsent.onAccept(), so they never run for visitors who declined or haven't chosen.
 * Paste the site token from Cloudflare (Web Analytics → your site → Manage site) into CF_TOKEN.
 * Any element with data-cookie-settings reopens the banner (e.g. the footer's "Cookie settings").
 */
(function () {
  'use strict';
  var NAME = 'wt_consent', YEAR = 365 * 24 * 3600, waiting = [];
  var CF_TOKEN = 'a26f86bc9f0b40d4af9d7f5b9232917f'; // Cloudflare Web Analytics site token; empty = no statistics
  function read() {
    try { var m = document.cookie.match(/(?:^|;\s*)wt_consent=(accepted|declined)/); return m ? m[1] : null; } catch (e) { return null; } // cookies blocked
  }
  function write(v) {
    try { document.cookie = NAME + '=' + v + '; Max-Age=' + YEAR + '; Path=/; SameSite=Lax' + (location.protocol === 'https:' ? '; Secure' : ''); } catch (e) { /* cookies blocked: the banner shows again next visit */ }
  }
  var api = window.WTConsent = {
    get: read,
    onAccept: function (fn) { if (read() === 'accepted') fn(); else waiting.push(fn); },
  };

  var css = '.wt-cookie{position:fixed;left:16px;right:16px;bottom:16px;z-index:50;max-width:560px;margin:0 auto;background:var(--paper,#fdfdfb);color:var(--ink,#1b2230);border:1.5px solid var(--ink,#1b2230);border-radius:4px;box-shadow:0 2px 0 rgba(27,34,48,.12);padding:16px 18px;font:15px/1.5 var(--sans,"Plex Sans",system-ui,-apple-system,"Segoe UI",Roboto,sans-serif)}' +
    '.wt-cookie p{margin:0 0 12px}.wt-cookie a{color:var(--link,#1d5c3a);text-underline-offset:2px}' +
    '.wt-cookie .row{display:flex;gap:10px;flex-wrap:wrap}' +
    '.wt-cookie button{min-height:44px;padding:0 18px;border-radius:4px;font-family:inherit;font-size:15px;font-weight:600;cursor:pointer;border:1.5px solid var(--ink,#1b2230);background:transparent;color:inherit}' +
    '.wt-cookie button.yes{background:var(--accent,#1d5c3a);border-color:var(--accent,#1d5c3a);color:var(--on-accent,#fff)}' +
    '.wt-cookie button:hover{text-decoration:underline}' +
    '.wt-cookie button:focus-visible{outline:2px solid var(--ink,#1b2230);outline-offset:2px}';

  function banner() {
    if (document.querySelector('.wt-cookie')) return;
    if (!document.getElementById('wt-cookie-css')) { var s = document.createElement('style'); s.id = 'wt-cookie-css'; s.textContent = css; document.head.appendChild(s); }
    var base = (document.currentScript && document.currentScript.dataset.base) || window.WT_COOKIE_BASE || '';
    var el = document.createElement('div');
    el.className = 'wt-cookie'; el.setAttribute('role', 'region'); el.setAttribute('aria-label', 'Cookie choice');
    el.innerHTML = '<p>We\'d like to count visits with Cloudflare Web Analytics, which uses no cookies and doesn\'t follow you to other sites. It only runs if you accept. One cookie remembers your choice. <a href="' + base + 'privacy/#cookies">Learn more</a></p>' +
      '<div class="row"><button type="button" class="yes">Accept</button><button type="button" class="no">Decline</button></div>';
    el.querySelector('.yes').onclick = function () { choose('accepted', el); };
    el.querySelector('.no').onclick = function () { choose('declined', el); };
    document.body.appendChild(el);
  }
  function choose(v, el) {
    write(v); el.remove();
    if (v === 'accepted') { var fns = waiting; waiting = []; fns.forEach(function (f) { try { f(); } catch (e) { /* keep the page working */ } }); }
  }
  window.WT_COOKIE_BASE = (document.currentScript && document.currentScript.dataset.base) || '';
  function stats() {
    if (!CF_TOKEN || document.getElementById('wt-stats')) return;
    var s = document.createElement('script');
    s.id = 'wt-stats'; s.defer = true; s.src = 'https://static.cloudflareinsights.com/beacon.min.js';
    s.setAttribute('data-cf-beacon', JSON.stringify({ token: CF_TOKEN }));
    document.head.appendChild(s);
  }
  function start() {
    api.onAccept(stats);
    if (!read()) banner();
    document.addEventListener('click', function (e) {
      var t = e.target.closest && e.target.closest('[data-cookie-settings]');
      if (t) { e.preventDefault(); banner(); }
    });
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start); else start();
})();
