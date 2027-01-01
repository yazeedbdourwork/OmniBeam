// OmniBeam: a paired Android phone's music, sound, calls and screen, used from a computer (2026-12-11, second list:
// what people ask KDE Connect and Phone Link for). Loaded by app.js when first used.
//   - On the computer: More… on a paired phone's card → "Use this phone from here": what is playing on the phone
//     (play/pause, next, previous), Do Not Disturb, ring / vibrate / silent, the phone's volume, its calls shown here
//     (and the computer's music paused while it rings), and "Show its screen" (tap and swipe on it, Back, Home).
//   - On the phone: only the OmniBeam app for Android can do these (a web page can't): window.OmniBeamApp.phone →
//     Bridge.java → PhoneCtl.java (music and Do Not Disturb through Notification access, ScreenCast.java for the
//     screen, OmniTouch.java, an Accessibility service, for taps). The person on the phone allows each computer once;
//     Android also asks before every screen share.
// Messages (inside the encrypted connection): computer -> {t:'ph', a: hi | state | media | dnd | ring | vol | access |
// touch | screen | screen-stop | tap | swipe | key | calls, …}; phone -> {t:'ph-ok', st} (the state), {t:'ph-no',
// why: 'app' | 'paired' | 'denied'}, {t:'pcall', who, state: ring | talk | end} (a call on the phone).
// 2026-12-12: "Call a number": typed here, or a phone number link clicked on this computer (app.js) -> {t:'ph', a:
// 'dial', n} -> the phone calls it (Android asks once to allow phone calls) -> {t:'ph-ok', st, why: 'dialed' | 'dial-perm'}.
// 2027-01-02: "Recent calls" (KDE Connect users ask for it): {t:'ph', a: 'log'} -> the phone reads its last 30 calls
// (Android asks once to allow the call log) -> {t:'ph-log', calls: [{ n, name, type, at, s }]}, each with Call back.
// It uses app.js's helpers ($, t, toast, notify, peers, isPhone, IS_TV, IN_APP, loadPaired…) directly.
'use strict';
(function () {
  const ALLOW_KEY = 'omnibeam-ph-allow'; // the paired computers (first 16 of the pairing) allowed to use this phone
  const CALLS_KEY = 'omnibeam-pcalls'; // the phone: the paired computer its calls are shown on
  const PAUSE_KEY = 'omnibeam-call-pause'; // the computer: pause its music while the phone rings ('0' = no)
  const STYLE = `
.ph-dialog { width: min(480px, 100vw); max-width: 100vw; }
.ph-sec { margin: 12px 0; padding: 10px 12px; border-radius: 14px; background: rgba(127, 127, 127, .10); }
.ph-sec h4 { margin: 0 0 6px; font-size: 14px; }
.ph-row { display: flex; gap: 8px; flex-wrap: wrap; align-items: center; }
.ph-num { flex: 2 1 160px; min-width: 0; padding: 8px 10px; border-radius: 10px; border: 1px solid rgba(127, 127, 127, .4); background: transparent; color: inherit; font: inherit; }
.ph-row .btn { flex: 1 1 80px; }
.ph-row .btn[aria-pressed=true] { background: var(--accent, #6c63ff); color: #fff; }
.ph-song { font-weight: 700; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.ph-note { font-size: 13px; margin: 6px 0; }
.ph-vol { min-width: 3.5em; text-align: center; font-weight: 700; }
.ph-check { display: flex; gap: 8px; align-items: center; margin: 6px 0; font-size: 14px; }
.ph-log { list-style: none; margin: 8px 0 0; padding: 0; max-height: 300px; overflow: auto; }
.ph-log li { padding: 6px 0; border-top: 1px solid var(--line, rgba(127,127,127,.2)); flex-wrap: nowrap; }
.ph-log .ph-who { flex: 1 1 auto; min-width: 0; overflow-wrap: anywhere; }
.ph-log .btn { flex: 0 0 auto; }
.ph-keys { display: flex; gap: 8px; justify-content: center; margin-top: 6px; }
.screen-dialog.ph-screen video { cursor: pointer; touch-action: none; }
`;
  let styled = false;
  let cur = null; // the computer: { peer, st, timer }
  const asking = new Map(); // the phone: peer id -> Promise of the answer
  let screenPeer = null; // the phone: the computer its screen goes to
  let canvas = null;
  let ctx2d = null;
  const expecting = new Map(); // the computer: peer id -> until when its screen may open without asking
  let control = null; // the computer: { dlg, video, from, off() } while a phone's screen shows here
  const esc = (v) => String(v).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
  const keyOf = (peer) => (peer?.pairSecret ? peer.pairSecret.slice(0, 16) : '');
  const live = (peer) => peer && peers.get(peer.info.id) === peer;
  const list = (k) => { try { return JSON.parse(localStorage.getItem(k)) || []; } catch { return []; } };
  const allowed = () => list(ALLOW_KEY);
  const setAllowed = (l) => { try { localStorage.setItem(ALLOW_KEY, JSON.stringify(l.slice(-20))); } catch {} };
  const app = () => (IN_APP && window.OmniBeamApp?.phone ? window.OmniBeamApp : null);
  function addStyle() {
    if (styled) return;
    styled = true;
    const s = document.createElement('style');
    s.textContent = STYLE;
    document.head.appendChild(s);
  }

  // ---------- The computer ----------
  const send = (o) => { if (cur && live(cur.peer)) cur.peer.sendJson({ t: 'ph', ...o }); };
  function open(peer, opts = {}) {
    if (!peer.pairSecret) return toast(t('Pair with {name} first', { name: peer.info.name }));
    cur = { peer, st: null, timer: 0 };
    const dlg = dialog();
    $('.ph-num', dlg).value = opts.dial ? String(opts.dial).slice(0, 40) : '';
    $('.ph-title', dlg).textContent = t('{name} from here', { name: Nicknames.of(peer.pairSecret, peer.info.name) });
    note(t('Connecting…'));
    paint();
    if (!dlg.open) dlg.showModal();
    peer.connect().then(() => send({ a: 'hi' })).catch(() => note(t('Could not connect to {name}', { name: peer.info.name })));
    clearInterval(cur.timer);
    cur.timer = setInterval(() => { if (cur?.st && dlg.open) send({ a: 'state' }); }, 4000);
    wsSend({ type: 'stat', kind: 'phone' });
  }
  function note(text) {
    const el = $('.ph-state', dialog());
    el.textContent = text || '';
    el.hidden = !text;
  }
  function dialog() {
    let dlg = document.getElementById('dlg-phone');
    if (dlg) return dlg;
    addStyle();
    dlg = document.createElement('dialog');
    dlg.id = 'dlg-phone';
    dlg.className = 'ph-dialog';
    dlg.innerHTML = `<h3 class="ph-title"></h3><p class="muted ph-state" role="status" aria-live="polite"></p>
      <div class="ph-body" hidden>
        <p class="muted ph-note ph-access" hidden></p>
        <div class="ph-row ph-access" hidden><button type="button" class="btn small" data-a="access">${esc(t('Turn on Notification access on the phone'))}</button></div>
        <section class="ph-sec ph-music"><h4>${esc(t('Playing on the phone'))}</h4><p class="ph-song"></p>
          <div class="ph-row"><button type="button" class="btn ghost" data-m="prev" aria-label="${esc(t('Previous'))}">⏮</button><button type="button" class="btn" data-m="toggle" aria-label="${esc(t('Play or pause'))}">⏯</button><button type="button" class="btn ghost" data-m="next" aria-label="${esc(t('Next'))}">⏭</button></div></section>
        <section class="ph-sec ph-sound"><h4>${esc(t('Sound'))}</h4>
          <div class="ph-row"><button type="button" class="btn ghost" data-ring="normal">🔔 ${esc(t('Ring'))}</button><button type="button" class="btn ghost" data-ring="vibrate">📳 ${esc(t('Vibrate'))}</button><button type="button" class="btn ghost" data-ring="silent">🔕 ${esc(t('Silent'))}</button></div>
          <div class="ph-row"><button type="button" class="btn ghost" data-a="dnd">🌙 ${esc(t('Do Not Disturb'))}</button></div>
          <div class="ph-row"><span>${esc(t('Volume'))}</span><button type="button" class="btn ghost small" data-vol="-1" aria-label="${esc(t('Quieter'))}">−</button><span class="ph-vol"></span><button type="button" class="btn ghost small" data-vol="1" aria-label="${esc(t('Louder'))}">+</button></div></section>
        <section class="ph-sec ph-dial"><h4>${esc(t('Call a number'))}</h4>
          <div class="ph-row"><input type="tel" class="ph-num" inputmode="tel" autocomplete="tel" maxlength="40" aria-label="${esc(t('Phone number'))}" placeholder="${esc(t('Phone number'))}"><button type="button" class="btn" data-a="dial">📞 ${esc(t('Call'))}</button></div></section>
        <section class="ph-sec ph-recent"><h4>${esc(t('Recent calls'))}</h4>
          <div class="ph-row"><button type="button" class="btn ghost" data-a="log">🕘 ${esc(t('Show recent calls'))}</button></div>
          <ul class="ph-log" hidden></ul></section>
        <section class="ph-sec ph-calls"><h4>${esc(t('Calls'))}</h4>
          <label class="ph-check"><input type="checkbox" data-c="show"> <span>${esc(t('Show its calls on this computer'))}</span></label>
          <label class="ph-check"><input type="checkbox" data-c="pause"> <span>${esc(t('Pause my music while it rings'))}</span></label></section>
        <section class="ph-sec ph-screen"><h4>${esc(t('Screen'))}</h4>
          <p class="muted ph-note">${esc(t('See the phone\'s screen here. Tap and swipe on it to use the phone.'))}</p>
          <p class="muted ph-note ph-touch" hidden>${esc(t('Taps need "OmniBeam control" turned on in the phone\'s Accessibility settings.'))}</p>
          <div class="ph-row"><button type="button" class="btn" data-a="screen">${esc(t('Show its screen'))}</button><button type="button" class="btn ghost small ph-touch" data-a="touch" hidden>${esc(t('Turn on taps on the phone'))}</button></div></section>
      </div>
      <div class="row"><button type="button" class="btn ghost" data-a="close">${esc(t('Close'))}</button></div>`;
    document.body.appendChild(dlg);
    $('[data-c=pause]', dlg).checked = pauseOn();
    dlg.onclick = (e) => {
      const b = e.target.closest('button');
      if (!b) return;
      if (b.dataset.a === 'close') return dlg.close();
      if (!cur?.st) return;
      if (b.dataset.back) {
        cur.hold = Date.now() + 10000;
        send({ a: 'dial', n: b.dataset.back });
        wsSend({ type: 'stat', kind: 'dial' });
        return note(t('Calling {num} on {name}…', { num: b.dataset.back, name: cur.peer.info.name }));
      }
      if (b.dataset.a === 'log') {
        cur.hold = Date.now() + 8000;
        note(t('Connecting…'));
        return send({ a: 'log' });
      }
      if (b.dataset.m) send({ a: 'media', k: b.dataset.m });
      else if (b.dataset.ring) send({ a: 'ring', k: b.dataset.ring });
      else if (b.dataset.vol) send({ a: 'vol', d: Number(b.dataset.vol) });
      else if (b.dataset.a === 'dnd') send({ a: 'dnd', on: !cur.st.dnd });
      else if (b.dataset.a === 'dial') {
        const n = $('.ph-num', dlg).value.replace(/[^0-9+*#,;]/g, '');
        if (!n) return toast(t('Type a phone number first'));
        cur.hold = Date.now() + 10000;
        send({ a: 'dial', n });
        wsSend({ type: 'stat', kind: 'dial' });
        note(t('Calling {num} on {name}…', { num: n, name: cur.peer.info.name }));
      }
      else if (b.dataset.a === 'access') { cur.hold = Date.now() + 20000; send({ a: 'access' }); note(t('Look at the phone: turn on OmniBeam there, then come back.')); }
      else if (b.dataset.a === 'touch') { cur.hold = Date.now() + 20000; send({ a: 'touch' }); note(t('Look at the phone: turn on OmniBeam control there, then come back.')); }
      else if (b.dataset.a === 'screen') {
        expecting.set(cur.peer.info.id, Date.now() + 120000);
        cur.hold = Date.now() + 30000;
        send({ a: 'screen' });
        note(t('Look at the phone: tap Start now there to show its screen.'));
      }
    };
    dlg.onchange = (e) => {
      if (e.target.dataset.c === 'pause') { try { localStorage.setItem(PAUSE_KEY, e.target.checked ? '1' : '0'); } catch {} }
      if (e.target.dataset.c === 'show' && cur?.st) send({ a: 'calls', on: e.target.checked });
    };
    dlg.addEventListener('close', () => { clearInterval(cur?.timer); });
    return dlg;
  }
  function paint() {
    const dlg = dialog();
    const st = cur?.st;
    $('.ph-body', dlg).hidden = !st;
    if (!st) return;
    const access = !!st.access;
    for (const el of dlg.querySelectorAll('.ph-access')) el.hidden = access;
    $('p.ph-access', dlg).textContent = t('Music, Do Not Disturb and calls need Notification access for OmniBeam on the phone.');
    const m = st.music;
    $('.ph-song', dlg).textContent = !access ? '—' : m && (m.title || m.artist) ? `${m.playing ? '▶ ' : '⏸ '}${m.title || ''}${m.artist ? ' · ' + m.artist : ''}${m.app ? ' (' + m.app + ')' : ''}` : t('Nothing is playing');
    for (const b of dlg.querySelectorAll('[data-m]')) b.disabled = !access || !m;
    for (const b of dlg.querySelectorAll('[data-ring]')) b.setAttribute('aria-pressed', String(st.ring === b.dataset.ring));
    const dnd = $('[data-a=dnd]', dlg);
    dnd.setAttribute('aria-pressed', String(!!st.dnd));
    dnd.disabled = !access;
    $('.ph-vol', dlg).textContent = Number.isFinite(st.vol) ? `${st.vol}%` : '—';
    $('[data-c=show]', dlg).checked = !!st.calls;
    $('[data-c=show]', dlg).disabled = !access;
    for (const el of dlg.querySelectorAll('.ph-touch')) el.hidden = !!st.touch;
    $('[data-a=screen]', dlg).disabled = !st.screen;
  }
  // What the phone answered
  function onAnswer(peer, msg) {
    if (msg.t === 'pcall') return onCall(peer, msg);
    if (!cur || cur.peer !== peer) return;
    if (msg.t === 'ph-log') return showLog(msg.calls);
    if (msg.t === 'ph-no') {
      cur.st = null;
      paint();
      const name = peer.info.name;
      return note(msg.why === 'app' ? t('{name} needs the OmniBeam app for Android to be used from here. Install it on the phone from Settings, Apps.', { name })
        : msg.why === 'paired' ? t('Pair with {name} first', { name })
        : msg.why === 'denied' ? t('{name} said no', { name })
        : t('Waiting for {name} to allow it…', { name }));
    }
    if (msg.t === 'ph-ok' && msg.st && typeof msg.st === 'object') {
      const s = msg.st;
      const music = s.music && typeof s.music === 'object' ? { title: String(s.music.title || '').slice(0, 120), artist: String(s.music.artist || '').slice(0, 120), app: String(s.music.app || '').slice(0, 60), playing: !!s.music.playing } : null;
      cur.st = { access: !!s.access, touch: !!s.touch, screen: !!s.screen, dnd: !!s.dnd, ring: ['normal', 'vibrate', 'silent'].includes(s.ring) ? s.ring : '', vol: Number.isFinite(s.vol) ? Math.max(0, Math.min(100, Math.round(s.vol))) : NaN, calls: !!s.calls, music };
      if (Date.now() > (cur.hold || 0)) note('');
      if (msg.why === 'ring') { cur.hold = Date.now() + 15000; note(t('Silent needs Do Not Disturb access for OmniBeam on the phone. Look at the phone.')); }
      if (msg.why === 'screen') { cur.hold = 0; note(t('{name} didn\'t share its screen', { name: peer.info.name })); }
      if (msg.why === 'dial-perm') { cur.hold = Date.now() + 15000; note(t('Look at the phone: allow OmniBeam to make phone calls, then press Call again.')); }
      if (msg.why === 'log-perm') { cur.hold = Date.now() + 15000; note(t('Look at the phone: allow OmniBeam to see your call history, then press Show recent calls again.')); }
      if (msg.why === 'log-fail') { cur.hold = Date.now() + 8000; note(t('{name} could not show its calls', { name: peer.info.name })); }
      if (msg.why === 'dial-fail') { cur.hold = Date.now() + 8000; note(t('{name} could not make the call', { name: peer.info.name })); }
      paint();
    }
  }
  // The phone's recent calls, newest first, each with Call back
  function showLog(calls) {
    const ul = $('.ph-log', dialog());
    const list = (Array.isArray(calls) ? calls : []).slice(0, 30).map((c) => ({
      n: String(c?.n || '').replace(/[^0-9+*#,; ()-]/g, '').slice(0, 40), name: String(c?.name || '').slice(0, 80),
      type: ['in', 'out', 'missed', 'no'].includes(c?.type) ? c.type : 'in', at: Number(c?.at) || 0, s: Math.max(0, Number(c?.s) || 0),
    }));
    cur.hold = 0;
    note(list.length ? '' : t('No calls yet'));
    ul.hidden = !list.length;
    const icon = { in: '↙️', out: '↗️', missed: '❌', no: '🚫' };
    const kind = { in: t('Incoming'), out: t('Outgoing'), missed: t('Missed'), no: t('Declined') };
    const when = (ms) => { try { return new Date(ms).toLocaleString(document.documentElement.lang || undefined, { dateStyle: 'medium', timeStyle: 'short' }); } catch { return new Date(ms).toLocaleString(); } };
    const long = (s) => (s >= 3600 ? `${Math.floor(s / 3600)}:${String(Math.floor(s / 60) % 60).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}` : `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`);
    ul.innerHTML = list.map((c) => `<li class="ph-row"><span title="${esc(kind[c.type])}" aria-label="${esc(kind[c.type])}">${icon[c.type]}</span>`
      + `<span class="ph-who"><b>${esc(c.name || c.n || t('Someone'))}</b>${c.name && c.n ? ` <span class="muted small">${esc(c.n)}</span>` : ''}<br><span class="muted small">${esc(when(c.at))}${c.s ? ' · ' + long(c.s) : ''}</span></span>`
      + (c.n ? `<button type="button" class="btn small ghost" data-back="${esc(c.n.replace(/[^0-9+*#]/g, ''))}">📞 ${esc(t('Call back'))}</button>` : '') + '</li>').join('');
    wsSend({ type: 'stat', kind: 'calllog' });
  }
  // A call on the phone: shown here; the computer's music pauses while it rings, and plays again when it ends
  let pausedByCall = null;
  function pauseOn() { try { return localStorage.getItem(PAUSE_KEY) !== '0'; } catch { return true; } }
  function onCall(peer, msg) {
    if (!peer.pairSecret || IS_TV) return;
    const who = String(msg.who || '').slice(0, 80) || t('Someone');
    const name = Nicknames.of(peer.pairSecret, peer.info.name);
    if (msg.state === 'ring') {
      notify(t('📞 {who} is calling {name}', { who, name }), t('Answer on the phone.'));
      toast(t('📞 {who} is calling {name}', { who, name }), 8000);
      if (pauseOn() && !pausedByCall) pausedByCall = pauseMusic();
    } else if (msg.state === 'end' && pausedByCall) {
      const p = pausedByCall;
      pausedByCall = null;
      p.then((resume) => resume());
    }
  }
  // Pauses what plays on this page, and with the Windows/Linux app also other apps' music. Returns how to resume.
  async function pauseMusic() {
    const els = [...document.querySelectorAll('video, audio')].filter((el) => !el.paused && !el.muted && !el.srcObject);
    els.forEach((el) => el.pause());
    const pc = window.OmniBeamApp?.pc;
    let other = false;
    if (pc) other = !!(await pc({ a: 'media', k: 'pause' }).catch(() => null))?.ok;
    return () => {
      els.forEach((el) => el.play().catch(() => {}));
      if (other) pc({ a: 'media', k: 'resume' }).catch(() => {});
    };
  }

  // A phone's screen shown here (media.js viewer): taps and swipes on the picture go to the phone, plus Back, Home,
  // and the recent apps. dlg null: it ended (or it is another screen).
  function viewer(dlg, video, from) {
    if (control) { control.off(); control = null; }
    if (!dlg) return;
    const peer = peers.get(from);
    if (!peer) return;
    expecting.delete(from);
    addStyle();
    dlg.classList.add('ph-screen');
    const keys = document.createElement('div');
    keys.className = 'ph-keys';
    keys.innerHTML = `<button type="button" class="btn ghost small" data-k="back">◀ ${esc(t('Back'))}</button><button type="button" class="btn ghost small" data-k="home">⬤ ${esc(t('Home'))}</button><button type="button" class="btn ghost small" data-k="recents">▢ ${esc(t('Recent apps'))}</button>`;
    $('.screen-bar', dlg).before(keys);
    const tell = (o) => { if (live(peer)) peer.sendJson({ t: 'ph', ...o }); };
    keys.onclick = (e) => { const k = e.target.closest('[data-k]')?.dataset.k; if (k) tell({ a: 'key', k }); };
    // Where on the phone's screen: the picture is letterboxed inside the video element (and maybe zoomed)
    const at = (e) => {
      const r = video.getBoundingClientRect();
      const vw = video.videoWidth || r.width;
      const vh = video.videoHeight || r.height;
      const k = Math.min(r.width / vw, r.height / vh);
      const w = vw * k, h = vh * k;
      const x = (e.clientX - r.left - (r.width - w) / 2) / w;
      const y = (e.clientY - r.top - (r.height - h) / 2) / h;
      return x < 0 || x > 1 || y < 0 || y > 1 ? null : { x: Math.round(x * 1000) / 1000, y: Math.round(y * 1000) / 1000 };
    };
    let down = null;
    const onDown = (e) => { down = at(e); if (down) { down.t = performance.now(); e.preventDefault(); } };
    const onUp = (e) => {
      const start = down;
      down = null;
      const end = at(e);
      if (!start || !end) return;
      const ms = Math.round(performance.now() - start.t);
      if (Math.hypot(end.x - start.x, end.y - start.y) < 0.02) tell(ms > 600 ? { a: 'tap', x: start.x, y: start.y, long: true } : { a: 'tap', x: start.x, y: start.y });
      else tell({ a: 'swipe', x1: start.x, y1: start.y, x2: end.x, y2: end.y, ms: Math.max(80, Math.min(2000, ms)) });
    };
    video.addEventListener('pointerdown', onDown);
    video.addEventListener('pointerup', onUp);
    control = {
      dlg, video, from,
      off() {
        video.removeEventListener('pointerdown', onDown);
        video.removeEventListener('pointerup', onUp);
        keys.remove();
        dlg.classList.remove('ph-screen');
      },
    };
  }
  const expects = (from) => (expecting.get(from) || 0) > Date.now();

  // ---------- The phone ----------
  const answer = (peer, o) => { if (live(peer)) peer.sendJson(o); };
  async function state(peer, extra = {}) {
    const a = app();
    const st = (await a.phone({ a: 'state' }).catch(() => null)) || {};
    let to = '';
    try { to = localStorage.getItem(CALLS_KEY) || ''; } catch {}
    answer(peer, { t: 'ph-ok', st: { ...st, calls: to === keyOf(peer) }, ...extra });
  }
  function ask(peer) {
    if (asking.has(peer.info.id)) return asking.get(peer.info.id);
    addStyle();
    const p = new Promise((resolve) => {
      let dlg = document.getElementById('dlg-ph-ask');
      if (!dlg) {
        dlg = document.createElement('dialog');
        dlg.id = 'dlg-ph-ask';
        dlg.innerHTML = '<h3></h3><p class="muted"></p><div class="row"><button type="button" class="btn ghost" data-act="no"></button><button type="button" class="btn" data-act="yes"></button></div>';
        document.body.appendChild(dlg);
      }
      const name = Nicknames.of(peer.pairSecret, peer.info.name);
      $('h3', dlg).textContent = t('Let {name} use this phone?', { name });
      $('p', dlg).textContent = t('It can see what is playing and control it, change the sound and Do Not Disturb, show your calls, and see this screen when you allow it. You can stop it in Settings, Apps.');
      $('[data-act=no]', dlg).textContent = t('No');
      $('[data-act=yes]', dlg).textContent = t('Allow');
      const timer = setTimeout(() => finish(false), 60000);
      function finish(ok) {
        clearTimeout(timer);
        dlg.onclick = dlg.onclose = null;
        if (dlg.open) dlg.close();
        resolve(ok);
      }
      dlg.onclick = (e) => { const act = e.target.closest('[data-act]')?.dataset.act; if (act) finish(act === 'yes'); };
      dlg.onclose = () => finish(false);
      dlg.showModal();
      notify(t('Let {name} use this phone?', { name }), t('Open OmniBeam to answer.'));
    }).finally(() => asking.delete(peer.info.id));
    asking.set(peer.info.id, p);
    return p;
  }
  async function onCmd(peer, msg) {
    if (msg.t !== 'ph') return onAnswer(peer, msg);
    const a = app();
    if (!a) return answer(peer, { t: 'ph-no', why: 'app' });
    if (!peer.pairSecret) return answer(peer, { t: 'ph-no', why: 'paired' });
    const key = keyOf(peer);
    if (!allowed().includes(key)) {
      if (msg.a !== 'hi') return answer(peer, { t: 'ph-no', why: 'ask' });
      answer(peer, { t: 'ph-no', why: 'ask' });
      if (!(await ask(peer))) return answer(peer, { t: 'ph-no', why: 'denied' });
      setAllowed(allowed().filter((k) => k !== key).concat(key));
      settingsUi();
    }
    switch (msg.a) {
      case 'hi':
      case 'state':
        return state(peer);
      case 'media':
        if (!['play', 'pause', 'toggle', 'next', 'prev'].includes(msg.k)) return;
        await a.phone({ a: 'media', k: msg.k }).catch(() => null);
        return setTimeout(() => state(peer), 400);
      case 'dnd':
        await a.phone({ a: 'dnd', on: !!msg.on }).catch(() => null);
        return state(peer);
      case 'ring': {
        if (!['normal', 'vibrate', 'silent'].includes(msg.k)) return;
        const r = await a.phone({ a: 'ring', k: msg.k }).catch(() => null);
        return state(peer, r && r.ok === false && r.why === 'policy' ? { why: 'ring' } : {});
      }
      case 'vol':
        await a.phone({ a: 'vol', d: msg.d > 0 ? 1 : -1 }).catch(() => null);
        return state(peer);
      case 'dial': {
        const n = String(msg.n || '').replace(/[^0-9+*#,;]/g, '').slice(0, 40);
        if (!n) return;
        const r = await a.phone({ a: 'dial', n }).catch(() => null);
        return state(peer, r?.ok ? {} : { why: r?.why === 'perm' ? 'dial-perm' : 'dial-fail' });
      }
      case 'log': {
        const r = await a.phone({ a: 'log' }).catch(() => null);
        if (r?.ok && Array.isArray(r.calls)) return answer(peer, { t: 'ph-log', calls: r.calls.slice(0, 30) });
        return state(peer, { why: r?.why === 'perm' ? 'log-perm' : 'log-fail' });
      }
      case 'access':
        return a.phone({ a: 'access' }).catch(() => null);
      case 'touch':
        return a.phone({ a: 'touch' }).catch(() => null);
      case 'calls':
        try { if (msg.on) localStorage.setItem(CALLS_KEY, key); else if (localStorage.getItem(CALLS_KEY) === key) localStorage.removeItem(CALLS_KEY); } catch {}
        a.phone({ a: 'calls', on: !!callsTo() }).catch(() => null);
        if (msg.on) wsSend({ type: 'stat', kind: 'pcalls' });
        return state(peer);
      case 'screen':
        screenPeer = peer;
        return a.phone({ a: 'screen-start', who: Nicknames.of(peer.pairSecret, peer.info.name) }).catch(() => null);
      case 'screen-stop':
        if (screenPeer === peer) window.Media?.stopSharing?.();
        return;
      case 'tap':
      case 'swipe':
      case 'key': {
        if (screenPeer !== peer) return; // only while this phone shows its screen to that computer
        const n = (v) => Math.max(0, Math.min(1, Number(v) || 0));
        if (msg.a === 'tap') return a.phone({ a: 'tap', x: n(msg.x), y: n(msg.y), long: !!msg.long }).catch(() => null);
        if (msg.a === 'swipe') return a.phone({ a: 'swipe', x1: n(msg.x1), y1: n(msg.y1), x2: n(msg.x2), y2: n(msg.y2), ms: Math.max(80, Math.min(2000, Math.round(Number(msg.ms) || 300))) }).catch(() => null);
        if (['back', 'home', 'recents'].includes(msg.k)) return a.phone({ a: 'key', k: msg.k }).catch(() => null);
      }
    }
  }
  function callsTo() {
    try {
      const id = localStorage.getItem(CALLS_KEY) || '';
      return loadPaired().some((p) => p.secret.slice(0, 16) === id) ? id : '';
    } catch { return ''; }
  }
  // The app's screen pictures (JPEG), drawn on a canvas whose picture goes to the computer like a shared screen
  function frame(b64, w, h) {
    if (!canvas || !screenPeer) return;
    const img = new Image();
    img.onload = () => {
      if (!canvas) return;
      if (canvas.width !== img.width || canvas.height !== img.height) { canvas.width = img.width; canvas.height = img.height; }
      ctx2d.drawImage(img, 0, 0);
    };
    img.src = 'data:image/jpeg;base64,' + b64;
  }
  async function screenState(on, why) {
    const peer = screenPeer;
    if (!on) {
      if (canvas) { canvas = null; window.Media?.stopSharing?.(); }
      if (peer && why === 'denied') state(peer, { why: 'screen' });
      return;
    }
    if (!peer || !live(peer)) { app()?.phone({ a: 'screen-stop' }); return; }
    canvas = document.createElement('canvas');
    canvas.width = 360;
    canvas.height = 640;
    ctx2d = canvas.getContext('2d');
    ctx2d.fillStyle = '#000';
    ctx2d.fillRect(0, 0, canvas.width, canvas.height);
    const stream = canvas.captureStream(12);
    if (!window.Media) await loadMedia();
    wsSend({ type: 'stat', kind: 'phscreen' });
    window.Media.shareScreen(peer, {
      stream,
      phone: true,
      onStop: () => { canvas = null; screenPeer = null; app()?.phone({ a: 'screen-stop' }); },
    });
  }
  // A call on this phone (PhoneNotifs.java): to the computer chosen above
  function call(c) {
    const id = callsTo();
    if (!id || !c || AppLock.locked) return;
    const pair = loadPaired().find((p) => p.secret.slice(0, 16) === id);
    const peer = pair && [...peers.values()].find((p) => p.pairSecret === pair.secret);
    if (!peer) return;
    const st = ['ring', 'talk', 'end'].includes(c.state) ? c.state : 'end';
    peer.connect().then(() => peer.sendJson({ t: 'pcall', who: String(c.who || '').slice(0, 80), state: st })).catch(() => {});
  }
  // Settings, Apps (the Android app): which computers can use this phone, with Remove
  function settingsUi() {
    const after = document.getElementById('apps-pnotifs') || document.getElementById('apps-shots');
    if (!after || !app()) return;
    addStyle();
    let sec = document.getElementById('apps-phone');
    const keys = allowed();
    const pairs = loadPaired().filter((p) => keys.includes(p.secret.slice(0, 16)));
    if (!pairs.length) { sec?.remove(); return; }
    if (!sec) {
      sec = document.createElement('section');
      sec.className = 'set-sec';
      sec.id = 'apps-phone';
      after.after(sec);
      sec.onclick = (e) => {
        const k = e.target.closest('[data-rm]')?.dataset.rm;
        if (!k) return;
        setAllowed(allowed().filter((x) => x !== k));
        try { if (localStorage.getItem(CALLS_KEY) === k) { localStorage.removeItem(CALLS_KEY); app()?.phone({ a: 'calls', on: false }); } } catch {}
        if (screenPeer && keyOf(screenPeer) === k) window.Media?.stopSharing?.();
        settingsUi();
      };
    }
    sec.innerHTML = `<p class="step step-b">${esc(t('Computers that can use this phone'))}</p>`
      + pairs.map((p) => `<p class="ph-row"><span>${esc(Nicknames.of(p.secret, p.name))}</span><button type="button" class="btn small ghost" data-rm="${esc(p.secret.slice(0, 16))}">${esc(t('Remove'))}</button></p>`).join('');
  }
  function start() {
    const a = app();
    if (!a || start.done) return;
    start.done = true;
    a.onScreenFrame?.((b64, w, h) => frame(b64, w, h));
    a.onScreenState?.((on, why) => screenState(on, why));
    a.onPhoneCall?.((c) => call(c));
    a.phone({ a: 'calls', on: !!callsTo() }).catch(() => {});
  }

  // A phone number link clicked on this computer (app.js): call it with a paired phone that is here
  function dialLink(num) {
    const phone = [...peers.values()].find((p) => p.pairSecret && deviceType(p.info.device) === 'mobile' && !p.isTv);
    if (!phone) return false;
    open(phone, { dial: num });
    return true;
  }

  window.Phone = { open, onCmd, viewer, expects, settingsUi, start, allowed, pauseMusic, dialLink };
  start();
})();
