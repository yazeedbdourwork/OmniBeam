// Problem reports for the site owner's stats page (/stats > Problems): when a transfer fails, a direct connection
// doesn't work, a shared link breaks or a script error happens, the page sends a short note to the server.
// Notes hold what went wrong and which route was used, never file names, contents or messages (the server
// also strips anything that looks like a name, address or code). The browser and system come from the
// User-Agent the server sees anyway. At most a few notes per page load, and each problem only once.
// Crashes: the page notes in this tab's sessionStorage whether it is on screen, and that it closed normally. If the
// tab comes back (the browser reloads a crashed tab, or the page is opened again in it) and the last note says it
// was on screen and never closed, the browser crashed or killed it: that is reported once (kind crash). Not counted:
// a note last refreshed more than CRASH_GAP ago (a crashed tab is reloaded at once; an old 'visible' note is iOS Safari
// restoring its tabs after it was swiped away or killed in the background, which saves sessionStorage without the
// last 'hidden'), a tab the browser discarded on purpose, and a copy of the note in a new or duplicated tab while the
// page that wrote it is still open (it answers on a BroadcastChannel). Phones: a page that lost focus (the Camera app,
// Control Center, the app switcher, another app) is noted 'away', not 'visible': iOS often closes the tab to free
// memory there, without the 'hidden' note, and that is not a crash of ours (2026-11-23: the phone Pair window says to
// scan a computer's code with the Camera app). Not counted either: a page that never finished loading. Safari sends
// no 'pagehide' when a page goes to another address before its 'load' event (2026-11-28: the first visit from Italy
// went from / to /it/ as soon as the country was known, and the Italian page reported the English one as crashed).
// The OmniBeam app for Windows and Linux (apps/windows, Electron) keeps its page running in the tray and tells it that
// it is always on screen (backgroundThrottling off also turns off the 'hidden' state), and Windows ends the app
// without 'pagehide' when it shuts down, restarts or the app installs an update. The next start then found the last
// page "on screen, never closed" and reported it from the new window (2026-12-10: "found in a new tab, open 398 min,
// memory 3 MB · Chrome 130 on Windows", Chrome 130 being the app's Electron 33). In that app only the same window
// counts: when the page's process really crashes, the app loads the page again in that window.
// Stuck
// transfers are reported by app.js (kind stuck). Both also reach the owner on Telegram (see server.js).
'use strict';
(function () {
  if (/bot|crawl|spider|slurp|lighthouse|inspectiontool|headless/i.test(navigator.userAgent) && !/[?&]reports=on/.test(location.search)) return;
  let left = 8;
  const seen = new Set();
  const script = document.querySelector('script[src*="/app.js"], script[src*="/get.js"]');
  const version = ((script && script.src.match(/[?&]v=([\w.-]+)/)) || [])[1] || '';
  // kind: transfer, direct, js, socket, link, storage, shrink, crash or stuck. extra: d (detail), r (route), role, same, size, src, line
  function report(kind, message, extra) {
    const m = String(message == null ? '' : message).slice(0, 300);
    const key = kind + '|' + m;
    if (left <= 0 || seen.has(key)) return;
    seen.add(key);
    left--;
    const body = JSON.stringify(Object.assign({ k: kind, m, v: version }, extra || {}));
    try {
      if (navigator.sendBeacon && navigator.sendBeacon('/api/report', new Blob([body], { type: 'application/json' }))) return;
    } catch {}
    try { fetch('/api/report', { method: 'POST', body, keepalive: true, headers: { 'Content-Type': 'application/json' } }).catch(() => {}); } catch {}
  }
  window.omniReport = report;

  // One of our scripts didn't load (a dropped connection, a hiccup between Cloudflare and the server): the scripts
  // after it then fail with "Can't find variable: $" and the page does nothing. Load the page again, once a minute at
  // most, and report the file that didn't load instead of those errors (2026-11-25: iPhone, drop.js:1, app.js missing).
  let missing = '';
  addEventListener('error', (e) => {
    const el = e.target;
    if (!el || el.tagName !== 'SCRIPT' || !el.src || !el.src.startsWith(location.origin)) return;
    // Scripts app.js loads when needed (qrcode.js, chat.js…) are tried again there and reported only if that fails
    // too; they also mustn't hide later script errors in this tab (2026-11-30)
    if (el.dataset && el.dataset.later) return;
    const file = el.src.slice(location.origin.length).split('?')[0];
    if (missing) return;
    const core = /^\/(app|get|i18n)\.js$/.test(file);
    // The others (drop.js, request.js, share.js…) get one more try after 2 s: they only need app.js, which has run by
    // then, so the page loses nothing to one dropped request (2026-12-11: "Script did not load: /drop.js" in the
    // Windows app, and Share by link stayed missing until the app was opened again). Reported only if that fails too.
    if (!core && !(el.dataset && el.dataset.retry)) {
      setTimeout(() => {
        const again = document.createElement('script');
        again.src = el.src;
        again.dataset.retry = '1';
        document.head.appendChild(again);
      }, 2000);
      return;
    }
    missing = file;
    report('js', 'Script did not load: ' + file + (core ? '' : ' (tried twice)'), { src: file });
    if (!core) return; // the page works without the others
    let last = 0;
    try { last = Number(sessionStorage.getItem('omnibeam-reloaded')) || 0; } catch {}
    if (Date.now() - last < 60e3) return;
    try { sessionStorage.setItem('omnibeam-reloaded', String(Date.now())); } catch { return; }
    setTimeout(() => location.reload(), 300);
  }, true);

  // Script errors in our own files (not in browser extensions or other sites' scripts). Not ours either: code that an
  // app's built-in browser runs in the page (2026-12-06: "Can't find variable: zaloJSV2" at /:1 from Zalo on an
  // iPhone). The app puts it in the page itself, so it shows as line 1 of the page's address; line 1 of our pages is
  // <!doctype html>, never a script. Errors that name a known app bridge are skipped wherever they show. server.js
  // skips the same for older copies of this file.
  const INJECTED = /\b(zaloJS\w*|ZaloJavaScriptInterface|WeixinJSBridge|wx\.miniProgram|__gCrWeb|_AutofillCallbackHandler|__firefox__|instantSearchSDKJSBridge\w*|TTJSBridge|ToutiaoJSBridge|ttJSCore|BytedanceWebview|AlipayJSBridge|LineJSBridge|KakaoTalk\w*|NaverJSBridge|ucapi|UCShellJava|mttLongPressVar|getReadModeExtract|getReadModeConfig|vivoNewsDetailPage|MiuiJsBridge|HeytapJsApi|webkit\.messageHandlers|FBJSBridge|IGJSBridge|SnapchatJSBridge)\b/;
  const injected = (msg, file, line) => INJECTED.test(String(msg || ''))
    || (!!file && !/\.js$/i.test(file.split(/[?#]/)[0]) && Number(line) <= 1);
  addEventListener('error', (e) => {
    if (!e.filename || !e.filename.startsWith(location.origin)) return;
    if (injected(e.message, e.filename, e.lineno)) return;
    if (missing) return; // follows from the script that didn't load
    const src = e.filename.slice(location.origin.length);
    report('js', e.message, { src, line: e.lineno });
    // app.js, get.js or i18n.js stopped before it finished running (a SyntaxError: an add-on that made a global
    // `sleep` first, a browser too old for the file; or a throw while the file itself runs): nothing it declares
    // exists, so every later script then fails with "$ is not defined". That is the same problem, reported once
    // (2026-12-23: one visit gave both "Identifier 'sleep' has already been declared" and "$ is not defined").
    const file = src.split(/[?#]/)[0];
    const cur = document.currentScript;
    if (/^\/(app|get|i18n)\.js$/.test(file)
      && (/SyntaxError/.test(String(e.message)) || (cur && cur.src && cur.src.split(/[?#]/)[0] === e.filename.split(/[?#]/)[0]))) missing = file;
  });
  addEventListener('unhandledrejection', (e) => {
    const r = e.reason;
    if (r && /AbortError|NotAllowedError/.test(r.name)) return; // a closed share sheet, a refused permission
    if (INJECTED.test(String((r && r.message) || r))) return; // an app's built-in browser, see above
    // Where the error was made. A rejection carries no file, so the alert couldn't say whose code it was
    // (2026-12-30: "Unhandled: Error: Ma…" on Chrome for iOS, nothing else). An Error whose stack names script
    // frames but none from this site came from code the browser, an app or an add-on put in the page: not ours.
    // An empty stack (the browser's own errors, a plain value) can't tell, so that is still reported.
    const stack = String((r && r.stack) || '');
    const frames = stack.split('\n').filter((l) => /:\d+:\d+\)?\s*$|@|\bat\s/.test(l));
    const own = frames.find((l) => l.includes(location.origin));
    if (frames.length && !own) return;
    // d: what kind of value it was and how its stack starts, so a report with no file still says something
    // (2027-01-01: the same "Error: Ma" came again with no file: an old tab's reporter, or an empty stack?)
    let type = typeof r;
    try { type = (r && r.constructor && r.constructor.name) || type; } catch {}
    const extra = { d: 'r17 · ' + type + ' · ' + (stack ? 'stack: ' + stack.split('\n')[0].slice(0, 120) : 'no stack') };
    const at = own && own.match(/(https?:\/\/[^\s()@]+?):(\d+):\d+\)?\s*$/);
    if (at && at[1].startsWith(location.origin)) Object.assign(extra, { src: at[1].slice(location.origin.length), line: Number(at[2]) });
    report('js', 'Unhandled: ' + ((r && (r.name ? r.name + ': ' : '') + (r.message || '')) || String(r)), extra);
  });

  // ---------- Crash check ----------
  const CK = 'omnibeam-alive';
  const started = Date.now();
  const page = document.documentElement.classList.contains('tv') ? 'tv' : /^\/d\//.test(location.pathname) ? 'link'
    : /^\/r\//.test(location.pathname) ? 'request' : 'app';
  const CRASH_GAP = 2 * 60e3; // "seen" is refreshed every 15 s while on screen
  const CRASH_GAP_TAB = 15 * 60e3; // a crashed tab whose page is opened again in a new tab
  const id = Math.random().toString(36).slice(2, 10);
  const desktopApp = /OmniBeamApp\//.test(navigator.userAgent) && !/Android/.test(navigator.userAgent);
  let loaded = document.readyState === 'complete';
  const read = () => { try { return JSON.parse(sessionStorage.getItem(CK) || 'null'); } catch { return null; } };
  // What the page was doing, so a crash report says more than "no transfer running": the file or photo picker
  // was open (iPhones often close a tab to free memory while the camera or photo picker is up) and which window
  let picking = 0;
  const doing = () => {
    const parts = [];
    if (picking && Date.now() - picking < 5 * 60e3) parts.push('choosing files');
    try {
      const open = [...document.querySelectorAll('dialog[open]')].map((d) => d.id).filter(Boolean);
      if (open.length) parts.push('window: ' + open.slice(-2).join(', '));
    } catch {}
    // The last buttons tapped (their code names, never what is typed) and how much memory the page used
    if (taps.length) parts.push('last taps: ' + taps.join(' > '));
    try {
      const used = performance.memory && performance.memory.usedJSHeapSize;
      if (used) parts.push('memory ' + Math.round(used / 1048576) + ' MB' + (navigator.deviceMemory ? ' of ' + navigator.deviceMemory + ' GB' : ''));
      else if (navigator.deviceMemory) parts.push('device ' + navigator.deviceMemory + ' GB');
    } catch {}
    return parts.join(', ').slice(0, 190);
  };
  const taps = [];
  const tapName = (el) => {
    const b = el && el.closest && el.closest('[data-act], [data-rc], [data-pr], [data-sb], [data-a], button[id], a[id]');
    if (!b) return '';
    const n = b.dataset.act || b.dataset.rc || b.dataset.pr || b.dataset.sb || b.dataset.a || b.id;
    return /^[\w-]{1,24}$/.test(n || '') ? n : '';
  };
  // Phones and tablets only: on a computer the window often has no focus while the page is in plain view
  const touch = (() => { try { return matchMedia('(pointer: coarse)').matches && !matchMedia('(any-pointer: fine)').matches; } catch { return false; } })();
  const shown = () => !document.hidden && (!touch || document.hasFocus());
  const note = (state) => {
    let busy = false;
    try { busy = !!(window.omniBusy && window.omniBusy()); } catch {}
    const n = { state, at: started, seen: Date.now(), busy, page, v: version, id, d: doing(), ld: loaded };
    try { sessionStorage.setItem(CK, JSON.stringify(n)); } catch {}
    // A copy for the other tabs of this site: a crashed tab that is never reopened is found by the next OmniBeam
    // page opened in a new tab (sessionStorage dies with its tab)
    // (not in the desktop app, see the top of this file)
    tabs((all) => { if (state === 'closed' || desktopApp) delete all[id]; else all[id] = n; });
  };
  const TK = 'omnibeam-alive-tabs';
  function tabs(change) {
    let all = {};
    try { all = JSON.parse(localStorage.getItem(TK) || '{}') || {}; } catch {}
    if (typeof all !== 'object' || Array.isArray(all)) all = {};
    for (const k of Object.keys(all)) if (!all[k] || Date.now() - (all[k].seen || 0) > 864e5) delete all[k];
    const out = change ? change(all) : all;
    try { if (Object.keys(all).length) localStorage.setItem(TK, JSON.stringify(all)); else localStorage.removeItem(TK); } catch {}
    return out;
  }
  addEventListener('click', (e) => {
    const t = e.target;
    if (t && t.tagName === 'INPUT' && t.type === 'file') picking = Date.now();
    const n = tapName(t);
    if (n && taps[taps.length - 1] !== n) { taps.push(n); if (taps.length > 4) taps.shift(); }
    // After the tap has opened or closed a window
    setTimeout(() => { if (shown()) note('visible'); }, 0);
  }, true);
  for (const ev of ['change', 'cancel']) {
    addEventListener(ev, (e) => {
      const t = e.target;
      if (t && t.tagName === 'INPUT' && t.type === 'file' && picking) { picking = 0; note(now()); }
    }, true);
  }
  // Answers "is the page that wrote this note still open?" (closed while the page sits in the back/forward cache)
  let bc = null;
  const listen = () => {
    try { bc = new BroadcastChannel(CK); } catch { return; }
    bc.onmessage = (e) => { if (e.data && e.data.ask === id) bc.postMessage({ alive: id }); };
  };
  listen();
  const prev = read();
  // Only a page that was on screen (a page in the background can be closed by the system without notice), seen
  // just before this load, and not thrown away by the browser on purpose
  const crashed = (n, how) => report('crash', 'The page stopped without closing (browser crash or out of memory)', {
    busy: !!n.busy, up: Math.round(((n.seen || n.at) - n.at) / 60000), page: n.page, v: n.v || version,
    d: [how, n.d].filter(Boolean).join(', ').slice(0, 200),
  });
  // Is the page that wrote this note still running? (it answers on the BroadcastChannel)
  function stillOpen(nid, then) {
    let ask = null;
    try { ask = nid && new BroadcastChannel(CK); } catch {}
    if (!ask) return then(false);
    let alive = false;
    ask.onmessage = (e) => { if (e.data && e.data.alive === nid) alive = true; };
    ask.postMessage({ ask: nid });
    setTimeout(() => { ask.close(); then(alive); }, 1500);
  }
  // (ld false: it went elsewhere before it finished loading, which Safari does without 'pagehide')
  const counts = (n) => n.state === 'visible' && n.ld !== false;
  if (prev && counts(prev) && Date.now() - (prev.seen || 0) < CRASH_GAP && !document.wasDiscarded) {
    // A new or duplicated tab gets a copy of this tab's sessionStorage: if the page that wrote the note answers,
    // it is still running
    stillOpen(prev.id, (alive) => { if (!alive) crashed(prev, ''); });
  }
  if (prev && prev.id) tabs((all) => { delete all[prev.id]; });
  // Other tabs that were on screen a short while ago and stopped without closing: reported from this new tab
  // ("found in a new tab"). This tab's own earlier note is checked above, from sessionStorage.
  // (the desktop app: never, and notes left there by an older copy of this file are taken out)
  const others = desktopApp ? tabs((all) => { for (const k of Object.keys(all)) delete all[k]; return []; }) : tabs((all) => Object.keys(all).filter((k) => k !== id && counts(all[k]) && Date.now() - (all[k].seen || 0) < CRASH_GAP_TAB).map((k) => all[k]));
  for (const o of others) {
    stillOpen(o.id, (alive) => {
      if (alive) return;
      let mine = false;
      tabs((all) => { if (all[o.id]) { delete all[o.id]; mine = true; } });
      if (mine) crashed(o, 'found in a new tab');
    });
  }
  const now = () => (document.hidden ? 'hidden' : shown() ? 'visible' : 'away');
  note(now());
  if (!loaded) addEventListener('load', () => { loaded = true; note(now()); });
  addEventListener('visibilitychange', () => note(now()));
  if (touch) {
    addEventListener('blur', () => { if (!document.hidden) note('away'); });
    addEventListener('focus', () => note(now()));
  }
  addEventListener('pagehide', () => { note('closed'); if (bc) { bc.close(); bc = null; } });
  // The page reloads itself on purpose (the site was updated while it was open): not a crash. iOS Safari doesn't
  // always send 'pagehide' for it (2026-11-29: a tab still on v120 reloaded itself to the new version after the ⋯
  // menu was tapped, and the new page reported the old one as crashed)
  window.omniLeaving = () => note('closed');
  addEventListener('pageshow', (e) => { if (e.persisted) { note(now()); if (!bc) listen(); } });
  // Keep "seen" and "a transfer is running" fresh
  setInterval(() => { if (shown()) note('visible'); }, 15000);
})();
