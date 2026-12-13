// OmniBeam: a phone as the mouse, keyboard and remote of a computer (2026-12-11), loaded by app.js when first used.
//   - On the phone: More… on a paired computer's card → "Control this computer": a touchpad (move a finger, tap to
//     click, two fingers to scroll, Hold to drag), a keyboard (what is typed goes there as it is typed, plus Enter,
//     arrows, Copy, Paste…), music and volume (play/pause, next, louder…) and power (lock, sleep).
//   - On the computer: only the OmniBeam app for Windows or Linux can move the mouse or press keys (a web page can't):
//     the app's pcinput.js does it (window.OmniBeamApp.pc). The person at the computer allows each phone once
//     ("Let Sara's phone control this computer?"); a bar shows while it does, with Stop. Only paired devices.
// Messages (inside the encrypted connection): phone -> {t:'pc', a: 'hi' | move | click | down | up | scroll | type |
// key | media | power, …}; computer -> {t:'pc-ok', mouse, keys, why} or {t:'pc-no', why: 'app' | 'paired' | 'denied'
// | 'stopped'}.
// 2026-12-12: "My commands" (what KDE Connect's Run command does): buttons on the phone that run commands the person
// added on the computer (Settings, Apps; the app asks them to confirm each one in its own window). The phone only
// sees the names: phone -> {t:'pc', a:'cmds'} -> {t:'pc-cmds', list:[{id, name}], old}; {t:'pc', a:'run', k: id} ->
// {t:'pc-ran', ok, name}.
// It uses app.js's helpers ($, t, toast, peers, isPhone, IS_TV…) directly.
'use strict';
(function () {
  const ALLOW_KEY = 'omnibeam-pc-allow'; // the paired phones (first 16 of the pairing) allowed to control this computer
  const STYLE = `
.pc-dialog { width: min(460px, 100vw); max-width: 100vw; }
.pc-tabs { display: flex; gap: 6px; margin: 8px 0; flex-wrap: wrap; }
.pc-tabs button { flex: 1 1 0; }
.pc-tabs button[aria-selected=true] { background: var(--accent, #6c63ff); color: #fff; }
.pc-pad { height: 260px; border-radius: 16px; background: rgba(127, 127, 127, .14); touch-action: none; user-select: none; -webkit-user-select: none;
  display: flex; align-items: flex-end; justify-content: center; padding: 8px; font-size: 13px; color: var(--muted, #888); }
.pc-pad.drag { outline: 3px solid var(--accent, #6c63ff); }
.pc-row { display: flex; gap: 8px; margin-top: 8px; flex-wrap: wrap; }
.pc-row .btn { flex: 1 1 90px; }
.pc-type { width: 100%; min-height: 64px; font-size: 16px; }
.pc-note { font-size: 13px; margin: 6px 0; }
.pc-game { display: flex; justify-content: space-between; align-items: center; gap: 12px; margin-top: 6px; touch-action: none; user-select: none; -webkit-user-select: none; }
.pc-dpad { display: grid; grid-template-columns: repeat(3, 56px); grid-template-rows: repeat(3, 56px); gap: 4px; }
.pc-dpad button, .pc-face button, .pc-sys button { touch-action: none; border-radius: 14px; font-size: 20px; padding: 0; }
.pc-dpad [data-g=up] { grid-column: 2; grid-row: 1; } .pc-dpad [data-g=left] { grid-column: 1; grid-row: 2; }
.pc-dpad [data-g=right] { grid-column: 3; grid-row: 2; } .pc-dpad [data-g=down] { grid-column: 2; grid-row: 3; }
.pc-face { display: grid; grid-template-columns: repeat(3, 54px); grid-template-rows: repeat(3, 54px); gap: 4px; }
.pc-face button { border-radius: 50%; font-weight: 700; }
.pc-face [data-g=y] { grid-column: 2; grid-row: 1; } .pc-face [data-g=x] { grid-column: 1; grid-row: 2; }
.pc-face [data-g=b] { grid-column: 3; grid-row: 2; } .pc-face [data-g=a] { grid-column: 2; grid-row: 3; }
.pc-sys { display: flex; gap: 6px; justify-content: center; margin-top: 8px; flex-wrap: wrap; }
.pc-sys button { font-size: 14px; padding: 6px 12px; }
.pc-game button.on { background: var(--accent, #6c63ff); color: #fff; }
.pc-bar { position: fixed; left: 50%; top: 12px; transform: translateX(-50%); z-index: 60; display: flex; gap: 10px; align-items: center;
  background: var(--card, #fff); border-radius: 14px; padding: 8px 12px; box-shadow: 0 8px 30px rgba(0, 0, 0, .25); max-width: calc(100vw - 24px); }
`;
  let styled = false;
  let cur = null; // the phone: { peer, ok, mouse, keys, tab }
  const sessions = new Map(); // the computer: peer id -> { name, at }
  const asking = new Map(); // the computer: peer id -> Promise of the answer
  const esc = (v) => String(v).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
  const allowed = () => { try { return JSON.parse(localStorage.getItem(ALLOW_KEY)) || []; } catch { return []; } };
  const setAllowed = (list) => { try { localStorage.setItem(ALLOW_KEY, JSON.stringify(list.slice(-20))); } catch {} };
  const keyOf = (peer) => (peer.pairSecret ? peer.pairSecret.slice(0, 16) : '');
  const live = (peer) => peer && peers.get(peer.info.id) === peer;
  function addStyle() {
    if (styled) return;
    styled = true;
    const s = document.createElement('style');
    s.textContent = STYLE;
    document.head.appendChild(s);
  }

  // ---------- The phone ----------
  const send = (o) => { if (cur && live(cur.peer)) cur.peer.sendJson({ t: 'pc', ...o }); };
  function open(peer, tab = '') {
    if (!peer.pairSecret) return toast(t('Pair with {name} first', { name: peer.info.name }));
    cur = { peer, ok: false, mouse: true, keys: true, tab: tab || (cur?.peer === peer ? cur.tab : 'pad') };
    if (tab === 'game') wsSend({ type: 'stat', kind: 'gamepad' });
    const dlg = dialog();
    $('#pc-title', dlg).textContent = t('Control {name}', { name: peer.info.name });
    state(t('Connecting…'));
    paint();
    if (!dlg.open) dlg.showModal();
    peer.connect().then(() => send({ a: 'hi' })).catch(() => state(t('Could not connect to {name}', { name: peer.info.name })));
    wsSend({ type: 'stat', kind: 'pcremote' });
  }
  function state(text) {
    const el = document.querySelector('#dlg-pc .pc-state');
    if (el) { el.textContent = text; el.hidden = !text; }
  }
  const TABS = [['pad', 'Mouse'], ['keys', 'Keyboard'], ['game', 'Game controller'], ['media', 'Music and sound'], ['power', 'Power'], ['cmds', 'My commands']];
  // Game controller (2026-12-13): buttons held down are keys held down on the computer (pcinput.js GAME), so games,
  // emulators and browser games work. The pad is the arrows or W A S D.
  const GAME_BTNS = [['a', 'space', 'A'], ['b', 'x', 'B'], ['x', 'z', 'X'], ['y', 'c', 'Y'], ['l', 'q', 'L'], ['r', 'e', 'R'], ['start', 'enter', 'Start'], ['select', 'esc', 'Select']];
  const PAD_KEYS = { arrows: { up: 'up', down: 'down', left: 'left', right: 'right' }, wasd: { up: 'w', down: 's', left: 'a', right: 'd' } };
  const GAME_KEY = 'omnibeam-game-pad';
  function dialog() {
    addStyle();
    let dlg = document.getElementById('dlg-pc');
    if (dlg) return dlg;
    dlg = document.createElement('dialog');
    dlg.id = 'dlg-pc';
    dlg.className = 'pc-dialog';
    dlg.setAttribute('aria-labelledby', 'pc-title');
    dlg.innerHTML = `<h3 id="pc-title"></h3>
      <p class="muted pc-state" role="status"></p>
      <div class="pc-tabs" role="tablist">${TABS.map(([k]) => `<button type="button" class="btn ghost small" role="tab" data-tab="${k}"></button>`).join('')}</div>
      <div data-pane="pad">
        <div class="pc-pad" aria-hidden="true"></div>
        <p class="muted pc-note" data-k="mouse-off" hidden></p>
        <div class="pc-row"><button type="button" class="btn ghost" data-pc="click-l"></button><button type="button" class="btn ghost" data-pc="hold"></button><button type="button" class="btn ghost" data-pc="click-r"></button></div>
      </div>
      <div data-pane="keys" hidden>
        <textarea class="pc-type" autocomplete="off" autocapitalize="off" spellcheck="false"></textarea>
        <div class="pc-row">${['enter', 'backspace', 'tab', 'esc', 'left', 'up', 'down', 'right', 'copy', 'paste', 'undo', 'alttab'].map((k) => `<button type="button" class="btn ghost small" data-key="${k}"></button>`).join('')}</div>
      </div>
      <div data-pane="game" hidden>
        <div class="pc-game">
          <div class="pc-dpad">${['up', 'left', 'right', 'down'].map((k) => `<button type="button" class="btn ghost" data-g="${k}">${{ up: '▲', left: '◀', right: '▶', down: '▼' }[k]}</button>`).join('')}</div>
          <div class="pc-face">${['y', 'x', 'b', 'a'].map((k) => `<button type="button" class="btn ghost" data-g="${k}">${k.toUpperCase()}</button>`).join('')}</div>
        </div>
        <div class="pc-sys">${['l', 'select', 'start', 'r'].map((k) => `<button type="button" class="btn ghost" data-g="${k}"></button>`).join('')}
          <button type="button" class="btn ghost small" data-act="padkeys"></button></div>
        <p class="muted pc-note pc-game-note"></p>
      </div>
      <div data-pane="media" hidden>
        <div class="pc-row">${['prev', 'play', 'next'].map((k) => `<button type="button" class="btn" data-media="${k}"></button>`).join('')}</div>
        <div class="pc-row">${['voldown', 'mute', 'volup'].map((k) => `<button type="button" class="btn ghost" data-media="${k}"></button>`).join('')}</div>
      </div>
      <div data-pane="cmds" hidden>
        <p class="muted pc-note pc-cmds-note"></p>
        <div class="pc-row pc-cmds"></div>
      </div>
      <div data-pane="power" hidden>
        <div class="pc-row"><button type="button" class="btn ghost" data-power="lock"></button><button type="button" class="btn ghost" data-power="sleep"></button><button type="button" class="btn ghost" data-key="desktop"></button></div>
      </div>
      <div class="row"><button type="button" class="btn" data-act="close"></button></div>`;
    document.body.appendChild(dlg);
    dlg.addEventListener('close', () => { if (cur?.dragging) send({ a: 'up', b: 'l' }); send({ a: 'kr' }); cur = null; });
    dlg.onclick = (e) => {
      const b = e.target.closest('button');
      if (!b || !cur) return;
      if (b.dataset.act === 'close') return dlg.close();
      if (b.dataset.g) return; // game buttons work on press and release (game() below)
      if (b.dataset.act === 'padkeys') { send({ a: 'kr' }); try { localStorage.setItem(GAME_KEY, padMode() === 'wasd' ? 'arrows' : 'wasd'); } catch {} return paint(); }
      if (b.dataset.tab) { cur.tab = b.dataset.tab; if (cur.tab === 'cmds' && cur.ok) send({ a: 'cmds' }); return paint(); }
      if (b.dataset.cmd) {
        if (!cur.ok) return toast(t('Not connected yet'));
        send({ a: 'run', k: b.dataset.cmd });
        b.disabled = true;
        setTimeout(() => { b.disabled = false; }, 1500);
        return;
      }
      if (!cur.ok) return toast(t('Not connected yet'));
      if (b.dataset.pc === 'click-l') send({ a: 'click', b: 'l' });
      if (b.dataset.pc === 'click-r') send({ a: 'click', b: 'r' });
      if (b.dataset.pc === 'hold') { cur.dragging = !cur.dragging; send({ a: cur.dragging ? 'down' : 'up', b: 'l' }); paint(); }
      if (b.dataset.key) send({ a: 'key', k: b.dataset.key });
      if (b.dataset.media) send({ a: 'media', k: b.dataset.media });
      if (b.dataset.power === 'lock') { send({ a: 'power', k: 'lock' }); toast(t('{name} is locked', { name: cur.peer.info.name })); }
      if (b.dataset.power === 'sleep') {
        if (b.dataset.sure !== '1') { b.dataset.sure = '1'; b.textContent = t('Tap again to put it to sleep'); setTimeout(() => { b.dataset.sure = ''; paint(); }, 4000); return; }
        send({ a: 'power', k: 'sleep' });
        toast(t('{name} is going to sleep', { name: cur.peer.info.name }));
      }
    };
    pad($('.pc-pad', dlg));
    game($('[data-pane=game]', dlg));
    typing($('.pc-type', dlg));
    return dlg;
  }
  const LABELS = {
    enter: 'Enter', backspace: '⌫', tab: 'Tab', esc: 'Esc', left: '←', up: '↑', down: '↓', right: '→', copy: 'Copy', paste: 'Paste', undo: 'Undo', alttab: 'Switch window', desktop: 'Show the desktop',
    prev: '⏮', play: '⏯', next: '⏭', voldown: '🔉', mute: '🔇', volup: '🔊',
  };
  function paint() {
    const dlg = document.getElementById('dlg-pc');
    if (!dlg || !cur) return;
    for (const b of dlg.querySelectorAll('[data-tab]')) {
      b.textContent = t(TABS.find(([k]) => k === b.dataset.tab)[1]);
      b.setAttribute('aria-selected', String(b.dataset.tab === cur.tab));
    }
    for (const p of dlg.querySelectorAll('[data-pane]')) p.hidden = p.dataset.pane !== cur.tab;
    for (const b of dlg.querySelectorAll('[data-key], [data-media]')) {
      const k = b.dataset.key || b.dataset.media;
      b.textContent = /^[⌫←↑↓→⏮⏯⏭🔉🔇🔊]/u.test(LABELS[k]) ? LABELS[k] : t(LABELS[k]);
      const names = { voldown: 'Quieter', volup: 'Louder', mute: 'Mute', prev: 'Previous', play: 'Play or pause', next: 'Next', backspace: 'Delete', left: 'Left', up: 'Up', down: 'Down', right: 'Right' };
      if (names[k]) b.setAttribute('aria-label', t(names[k]));
    }
    $('[data-pc=click-l]', dlg).textContent = t('Left click');
    $('[data-pc=click-r]', dlg).textContent = t('Right click');
    $('[data-pc=hold]', dlg).textContent = cur.dragging ? t('Let go') : t('Hold (to drag)');
    $('.pc-pad', dlg).classList.toggle('drag', !!cur.dragging);
    $('.pc-pad', dlg).textContent = t('Move a finger here. Tap to click, two fingers to scroll.');
    $('.pc-type', dlg).placeholder = t('Type here: it appears on the computer as you type');
    $('[data-power=lock]', dlg).textContent = t('Lock');
    if ($('[data-power=sleep]', dlg).dataset.sure !== '1') $('[data-power=sleep]', dlg).textContent = t('Sleep');
    $('[data-act=close]', dlg).textContent = t('Close');
    for (const b of dlg.querySelectorAll('.pc-sys [data-g]')) b.textContent = GAME_BTNS.find((g) => g[0] === b.dataset.g)[2];
    $('[data-act=padkeys]', dlg).textContent = padMode() === 'wasd' ? t('Pad: W A S D') : t('Pad: arrows');
    $('.pc-game-note', dlg).textContent = t('Hold a button to hold its key on {name}. A = Space, B = X, X = Z, Y = C, L = Q, R = E, Start = Enter, Select = Esc. Turn the phone sideways to play.', { name: cur.peer.info.name });
    const cmds = $('.pc-cmds', dlg);
    const list = cur.cmds || [];
    cmds.innerHTML = list.map((c) => `<button type="button" class="btn ghost" data-cmd="${esc(c.id)}">▶ ${esc(c.name)}</button>`).join('');
    $('.pc-cmds-note', dlg).textContent = cur.cmdsOld ? t('Update the OmniBeam app on {name} to use your own commands.', { name: cur.peer.info.name })
      : !cur.cmds ? t('Connecting…')
        : !list.length ? t('No commands yet. On {name}, open Settings, Apps, My commands and add some (for example: open a program, shut down in an hour).', { name: cur.peer.info.name })
          : t('Tap one to run it on {name}.', { name: cur.peer.info.name });
    const off = $('[data-k=mouse-off]', dlg);
    off.hidden = cur.mouse !== false;
    off.textContent = cur.why === 'wayland'
      ? t('The mouse and keys can\'t be worked on this Linux desktop (Wayland). Sound and power still work. Sign in with "Ubuntu on Xorg" to use them.')
      : t('Install xdotool on that computer for the mouse and keys (sudo apt install xdotool). Sound and power work already.');
  }
  // The touchpad: moves are added up and sent about 30 times a second
  function pad(el) {
    const touches = new Map();
    let acc = { x: 0, y: 0, s: 0 };
    let start = null;
    let timer = 0;
    const flush = () => {
      timer = 0;
      if (acc.x || acc.y) send({ a: 'move', x: Math.round(acc.x), y: Math.round(acc.y) });
      if (Math.abs(acc.s) >= 1) send({ a: 'scroll', y: Math.round(acc.s) });
      acc = { x: 0, y: 0, s: 0 };
    };
    const later = () => { if (!timer) timer = setTimeout(flush, 33); };
    el.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      el.setPointerCapture?.(e.pointerId);
      touches.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (touches.size === 1) start = { at: performance.now(), x: e.clientX, y: e.clientY, moved: 0, fingers: 1 };
      else if (start) start.fingers = Math.max(start.fingers, touches.size);
    });
    el.addEventListener('pointermove', (e) => {
      const last = touches.get(e.pointerId);
      if (!last || !cur?.ok) return;
      const dx = e.clientX - last.x;
      const dy = e.clientY - last.y;
      touches.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (start) start.moved += Math.abs(dx) + Math.abs(dy);
      // Faster moves go further (like a laptop's touchpad)
      const speed = Math.min(3.2, 1.4 + Math.hypot(dx, dy) / 12);
      if (touches.size >= 2) { if (e.pointerId === [...touches.keys()][0]) acc.s += -dy * 6; }
      else { acc.x += dx * speed; acc.y += dy * speed; }
      later();
    });
    const end = (e) => {
      if (!touches.has(e.pointerId)) return;
      touches.delete(e.pointerId);
      if (touches.size || !start) return;
      const quick = performance.now() - start.at < 250 && start.moved < 12;
      if (quick && cur?.ok) send({ a: 'click', b: start.fingers >= 2 ? 'r' : 'l' });
      start = null;
    };
    el.addEventListener('pointerup', end);
    el.addEventListener('pointercancel', end);
  }
  const padMode = () => { try { return localStorage.getItem(GAME_KEY) === 'wasd' ? 'wasd' : 'arrows'; } catch { return 'arrows'; } };
  // Game buttons: down when a finger touches, up when it lifts or slides off; several at once
  function game(el) {
    const down = new Map(); // pointer id -> key
    const keyOf2 = (b) => PAD_KEYS[padMode()][b.dataset.g] || GAME_BTNS.find((g) => g[0] === b.dataset.g)?.[1];
    el.addEventListener('pointerdown', (e) => {
      const b = e.target.closest('[data-g]');
      if (!b || !cur?.ok) return;
      e.preventDefault();
      b.setPointerCapture?.(e.pointerId);
      const k = keyOf2(b);
      if (!k) return;
      down.set(e.pointerId, { k, b });
      b.classList.add('on');
      send({ a: 'kd', k });
      navigator.vibrate?.(12);
    });
    const up = (e) => {
      const d = down.get(e.pointerId);
      if (!d) return;
      down.delete(e.pointerId);
      d.b.classList.remove('on');
      if (![...down.values()].some((x) => x.k === d.k)) send({ a: 'ku', k: d.k });
    };
    el.addEventListener('pointerup', up);
    el.addEventListener('pointercancel', up);
    el.addEventListener('contextmenu', (e) => e.preventDefault());
  }
  // Typing: each new letter goes at once; Enter and ⌫ in the box go as keys
  function typing(box) {
    box.addEventListener('beforeinput', (e) => {
      if (!cur?.ok) return;
      if (e.inputType === 'insertLineBreak' || e.inputType === 'insertParagraph') { e.preventDefault(); send({ a: 'key', k: 'enter' }); return; }
      if (e.inputType === 'deleteContentBackward') { send({ a: 'key', k: 'backspace' }); return; }
    });
    box.addEventListener('input', (e) => {
      if (!cur?.ok) return;
      if ((e.inputType === 'insertText' || e.inputType === 'insertReplacementText' || e.inputType === 'insertFromPaste' || e.inputType === 'insertCompositionText') && e.data) send({ a: 'type', text: e.data });
      // The box is only a place to type: it keeps the last few words
      if (box.value.length > 200) box.value = box.value.slice(-60);
    });
  }
  function onReply(peer, msg) {
    if (!cur || cur.peer !== peer) return;
    if (msg.t === 'pc-cmds') {
      cur.cmds = (Array.isArray(msg.list) ? msg.list : []).slice(0, 30).filter((c) => c && typeof c.id === 'string' && typeof c.name === 'string').map((c) => ({ id: c.id.slice(0, 20), name: c.name.slice(0, 40) }));
      cur.cmdsOld = !!msg.old;
      return paint();
    }
    if (msg.t === 'pc-ran') {
      const what = String(msg.name || '').slice(0, 40);
      return toast(msg.ok ? t('“{what}” is running on {name}', { what, name: peer.info.name }) : t('Could not run it on {name}', { name: peer.info.name }));
    }
    if (msg.t === 'pc-ok') {
      cur.ok = true;
      cur.mouse = msg.mouse !== false;
      cur.keys = msg.keys !== false;
      cur.why = String(msg.why || '');
      state('');
      if (cur.tab === 'cmds') send({ a: 'cmds' });
      paint();
      return;
    }
    cur.ok = false;
    const name = peer.info.name;
    state(msg.why === 'app' ? t('{name} needs the OmniBeam app for Windows or Linux to be controlled (a browser can\'t move the mouse). Install it there from Settings, Apps.', { name })
      : msg.why === 'denied' ? t('{name} didn\'t allow it', { name })
      : msg.why === 'stopped' ? t('{name} stopped the remote control', { name })
      : msg.why === 'paired' ? t('Pair with {name} first', { name })
      : t('Waiting for {name} to allow it…', { name }));
  }

  // ---------- The computer ----------
  async function onCmd(peer, msg) {
    if (msg.t !== 'pc') return onReply(peer, msg);
    const app = window.OmniBeamApp;
    if (msg.a === 'hi') {
      if (!app?.pc) return peer.sendJson({ t: 'pc-no', why: 'app' });
      if (!peer.pairSecret) return peer.sendJson({ t: 'pc-no', why: 'paired' });
      if (!allowed().includes(keyOf(peer))) {
        peer.sendJson({ t: 'pc-no', why: 'wait' });
        if (!asking.has(peer.info.id)) asking.set(peer.info.id, askAllow(peer).finally(() => asking.delete(peer.info.id)));
        if (!(await asking.get(peer.info.id))) return peer.sendJson({ t: 'pc-no', why: 'denied' });
      }
      const can = await app.pc({ a: 'hi' }).catch(() => null);
      if (!can?.ok) return peer.sendJson({ t: 'pc-no', why: 'app' });
      sessions.set(peer.info.id, { name: peer.info.name, at: Date.now() });
      bar();
      return peer.sendJson({ t: 'pc-ok', mouse: can.mouse !== false, keys: can.keys !== false, why: can.why || '' });
    }
    // Only from a phone allowed here, in a session it started with hi
    if (!app?.pc || !sessions.has(peer.info.id) || !allowed().includes(keyOf(peer))) return;
    const s = sessions.get(peer.info.id);
    s.at = Date.now();
    // My commands: the names to the phone; one run by its id (main.js runs only what the person added there)
    if (msg.a === 'cmds') {
      if (!app.commands) return peer.sendJson({ t: 'pc-cmds', list: [], old: true });
      const r = await Promise.resolve(app.commands({ a: 'list' })).catch(() => null);
      return peer.sendJson({ t: 'pc-cmds', list: (r?.list || []).map((c) => ({ id: c.id, name: c.name })) });
    }
    if (msg.a === 'run') {
      if (!app.commands || typeof msg.k !== 'string') return;
      const r = await Promise.resolve(app.commands({ a: 'run', id: msg.k.slice(0, 20) })).catch(() => null);
      if (r?.ok) wsSend({ type: 'stat', kind: 'cmdrun' });
      return peer.sendJson({ t: 'pc-ran', ok: !!r?.ok, name: r?.name || '' });
    }
    const cmd = { a: String(msg.a || '') };
    for (const k of ['x', 'y']) if (typeof msg[k] === 'number') cmd[k] = msg[k];
    for (const k of ['b', 'k']) if (typeof msg[k] === 'string') cmd[k] = msg[k].slice(0, 16);
    if (typeof msg.text === 'string') cmd.text = msg.text.slice(0, 500);
    app.pc(cmd).catch(() => {});
  }
  function askAllow(peer) {
    addStyle();
    let dlg = document.getElementById('dlg-pc-ask');
    if (!dlg) {
      dlg = document.createElement('dialog');
      dlg.id = 'dlg-pc-ask';
      dlg.className = 'pc-dialog';
      dlg.innerHTML = '<h3></h3><p class="muted"></p><div class="row"><button type="button" class="btn ghost" data-act="no"></button><button type="button" class="btn" data-act="yes"></button></div>';
      document.body.appendChild(dlg);
    }
    const name = peer.info.name;
    $('h3', dlg).textContent = t('Let {name} control this computer?', { name });
    $('p', dlg).textContent = t('{name} can then move the mouse, type, change the sound and lock or put this computer to sleep, whenever both are on. You can stop it at any time from the bar at the top.', { name });
    $('[data-act=no]', dlg).textContent = t('Don\'t allow');
    $('[data-act=yes]', dlg).textContent = t('Allow');
    return new Promise((resolve) => {
      dlg.onclick = (e) => {
        const act = e.target.closest('[data-act]')?.dataset.act;
        if (!act) return;
        dlg.onclose = null;
        dlg.close();
        if (act === 'yes') setAllowed([...allowed().filter((k) => k !== keyOf(peer)), keyOf(peer)]);
        resolve(act === 'yes');
      };
      dlg.onclose = () => resolve(false);
      if (!dlg.open) dlg.showModal();
      chime();
      notify(t('Let {name} control this computer?', { name }), t('Open OmniBeam to answer.'));
    });
  }
  // The bar while a phone controls this computer, with Stop (it must then be allowed again)
  function bar() {
    addStyle();
    let el = document.getElementById('pc-bar');
    if (!sessions.size) { el?.remove(); return; }
    if (!el) {
      el = document.createElement('div');
      el.id = 'pc-bar';
      el.className = 'pc-bar';
      el.setAttribute('role', 'status');
      document.body.appendChild(el);
    }
    const names = [...sessions.values()].map((x) => x.name).join(', ');
    el.innerHTML = `<span>🖱 ${esc(t('{name} can control this computer', { name: names }))}</span><button type="button" class="btn small" data-act="stop">${esc(t('Stop'))}</button>`;
    $('[data-act=stop]', el).onclick = () => {
      const keys = new Set();
      for (const id of sessions.keys()) {
        const p = peers.get(id);
        if (p) { keys.add(keyOf(p)); p.sendJson({ t: 'pc-no', why: 'stopped' }); }
      }
      setAllowed(allowed().filter((k) => !keys.has(k)));
      sessions.clear();
      window.OmniBeamApp?.pc?.({ a: 'kr' }).catch(() => {});
      bar();
    };
  }
  function gone(id) {
    if (cur?.peer.info.id === id) { state(t('{name} is no longer available', { name: cur.peer.info.name })); cur.ok = false; }
    if (sessions.delete(id)) { bar(); window.OmniBeamApp?.pc?.({ a: 'kr' }).catch(() => {}); }
  }

  // Settings, Apps (the OmniBeam app on a computer): My commands, added and removed here
  async function settingsUi() {
    const app = window.OmniBeamApp;
    const anchor = document.getElementById('apps-windows');
    if (!app?.commands || !anchor || isPhone) return;
    addStyle();
    let sec = document.getElementById('apps-cmds');
    if (!sec) {
      sec = document.createElement('section');
      sec.className = 'set-sec';
      sec.id = 'apps-cmds';
      anchor.parentElement.appendChild(sec);
      sec.innerHTML = `<p class="step step-b"></p><p class="muted small" data-k="about"></p><div class="pc-cmd-list"></div>
        <label class="small" for="cmd-name" data-k="name-l"></label><input id="cmd-name" type="text" maxlength="40" autocomplete="off">
        <label class="small" for="cmd-line" data-k="line-l"></label><input id="cmd-line" type="text" maxlength="1000" autocomplete="off" spellcheck="false" dir="ltr">
        <div class="row"><button type="button" class="btn small" data-act="add"></button></div>`;
      sec.onclick = async (e) => {
        const b = e.target.closest('button');
        if (!b) return;
        if (b.dataset.rm) { await Promise.resolve(app.commands({ a: 'remove', id: b.dataset.rm })).catch(() => {}); return settingsUi(); }
        if (b.dataset.act === 'add') {
          const name = $('#cmd-name', sec).value.trim();
          const cmd = $('#cmd-line', sec).value.trim();
          if (!name || !cmd) return toast(t('Type a name and the command first'));
          const r = await Promise.resolve(app.commands({ a: 'add', name, cmd })).catch(() => null);
          if (r?.ok) { $('#cmd-name', sec).value = ''; $('#cmd-line', sec).value = ''; toast(t('Added “{name}”', { name })); }
          else if (r?.why === 'full') toast(t('That is the most commands (30)'));
          settingsUi();
        }
      };
    }
    $('.step', sec).textContent = t('My commands (for your phone)');
    $('[data-k=about]', sec).textContent = t('Buttons on your paired phone (Control this computer, My commands) that run these here, as you. For example: notepad, or shutdown /s /t 3600 to shut down in an hour. Only add commands you understand.');
    $('[data-k=name-l]', sec).textContent = t('Button name');
    $('[data-k=line-l]', sec).textContent = t('Command');
    $('[data-act=add]', sec).textContent = t('Add');
    const r = await Promise.resolve(app.commands({ a: 'list' })).catch(() => null);
    $('.pc-cmd-list', sec).innerHTML = (r?.list || []).map((c) => `<p class="pc-row"><span><b>${esc(c.name)}</b> <code dir="ltr">${esc(c.cmd)}</code></span><button type="button" class="btn small ghost" data-rm="${esc(c.id)}">${esc(t('Remove'))}</button></p>`).join('');
  }

  window.PcRemote = { open, onCmd, gone, allowed, settingsUi };
})();
