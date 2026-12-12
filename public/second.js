// OmniBeam: a tablet or phone as a second screen of a computer (2026-12-12, asked for on the KDE Connect list and by
// Spacedesk and Duet users). Loaded by app.js when first used.
//   - On the computer (the OmniBeam app for Windows, Mac or Linux): More… on a paired tablet's or phone's card → "Use
//     it as a second screen". The app lists this computer's screens; the one picked (a second screen, often a virtual
//     one added for this) is shown on the tablet, full size, and the tablet's taps and drags work the mouse there.
//     A computer with one screen can't extend to a tablet by itself (Windows, macOS and Linux need a second screen,
//     real or virtual, to put windows on): the window says how to add a virtual one, or shows the main screen instead.
//   - On the tablet: the screen opens like any shared screen (asked first), with Full screen; tap = click, hold =
//     right click, drag = drag.
// Messages (inside the encrypted connection): tablet -> {t:'ss', a: move | down | up | tap | rtap, x, y} with x and y
// from 0 to 1 on that screen. The computer only acts on them while it shows that screen to that tablet.
'use strict';
(function () {
  const STYLE = `
.ss-dialog { width: min(480px, 100vw); max-width: 100vw; }
.ss-list { display: grid; gap: 6px; margin: 10px 0; }
.ss-list label { display: flex; gap: 8px; align-items: center; padding: 8px 10px; border-radius: 12px; background: rgba(127, 127, 127, .10); }
.ss-how { font-size: 14px; margin: 6px 0; }
.ss-how b { display: block; margin-top: 6px; }
.screen-dialog.ss-on video { cursor: crosshair; touch-action: none; }
.ss-keys { display: flex; gap: 8px; justify-content: center; margin-top: 6px; }
`;
  let styled = false;
  const sessions = new Map(); // the computer: peer id -> the screen's id it shows there
  let control = null; // the tablet: { off() } while a computer's screen is used here
  const esc = (v) => String(v).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
  const live = (peer) => peer && peers.get(peer.info.id) === peer;
  function addStyle() {
    if (styled) return;
    styled = true;
    const s = document.createElement('style');
    s.textContent = STYLE;
    document.head.appendChild(s);
  }
  const OS = /Mac/.test(navigator.platform || '') ? 'mac' : /Linux/.test(navigator.platform || '') ? 'linux' : 'windows';

  // ---------- The computer ----------
  function dialog() {
    addStyle();
    let dlg = document.getElementById('dlg-second');
    if (dlg) return dlg;
    dlg = document.createElement('dialog');
    dlg.id = 'dlg-second';
    dlg.className = 'ss-dialog';
    dlg.setAttribute('aria-labelledby', 'ss-title');
    dlg.innerHTML = '<h3 id="ss-title"></h3><div class="ss-body"></div><div class="row"><button type="button" class="btn ghost" data-act="close"></button><button type="button" class="btn" data-act="go"></button></div>';
    document.body.appendChild(dlg);
    return dlg;
  }
  async function start(peer) {
    const app = window.OmniBeamApp;
    const name = Nicknames.of(peer.pairSecret, peer.info.name);
    const dlg = dialog();
    $('#ss-title', dlg).textContent = t('Use {name} as a second screen', { name });
    const body = $('.ss-body', dlg);
    const go = $('[data-act=go]', dlg);
    $('[data-act=close]', dlg).textContent = t('Close');
    if (!app?.screens || !app.pc) {
      body.innerHTML = `<p class="muted">${esc(t('This needs the OmniBeam app for Windows, Mac or Linux on this computer: it picks the screen and lets the tablet work the mouse. Install it from Settings, Apps.'))}</p>`;
      go.hidden = true;
    } else {
      const list = ((await Promise.resolve(app.screens({ a: 'list' })).catch(() => null))?.list || []).slice(0, 8);
      const extra = list.filter((s) => !s.primary);
      const how = OS === 'mac' ? t('Mac: a free app such as BetterDisplay or DeskPad adds a virtual screen.')
        : OS === 'linux' ? t('Linux: add a virtual screen in your desktop\'s display settings, or plug in a dummy HDMI plug.')
          : t('Windows: install a free virtual display driver (for example Virtual Display Driver, on GitHub), or plug in a dummy HDMI plug. Then choose Extend in Settings, System, Display.');
      if (!extra.length) {
        body.innerHTML = `<p class="muted">${esc(t('This computer has one screen. To give it more room on {name}, add a second (virtual) screen first, then come back here:', { name }))}</p>
          <p class="ss-how">${esc(how)}</p>
          <p class="muted">${esc(t('Or show the screen you have on {name} and use it from there.', { name }))}</p>`;
        go.textContent = t('Show my screen there');
        go.dataset.id = String(list.find((s) => s.primary)?.id || list[0]?.id || '');
      } else {
        body.innerHTML = `<p class="muted">${esc(t('Pick the screen to show on {name}. Move windows onto it as usual; tap on {name} to click there.', { name }))}</p>
          <div class="ss-list" role="radiogroup">${list.map((s) => `<label><input type="radio" name="ss-pick" value="${esc(s.id)}"${s === extra[0] ? ' checked' : ''}> <span>${esc(t('Screen {n}', { n: s.n }))} · ${s.w} × ${s.h}${s.primary ? ' · ' + esc(t('main')) : ''}</span></label>`).join('')}</div>`;
        go.textContent = t('Show it on {name}', { name });
        go.dataset.id = '';
      }
      go.hidden = false;
    }
    dlg.onclick = async (e) => {
      const act = e.target.closest('[data-act]')?.dataset.act;
      if (act === 'close') return dlg.close();
      if (act !== 'go') return;
      const id = go.dataset.id || $('input[name=ss-pick]:checked', dlg)?.value || '';
      dlg.close();
      if (!live(peer)) return toast(t('{name} is no longer available', { name }));
      await show(peer, id);
    };
    if (!dlg.open) dlg.showModal();
  }
  async function show(peer, id) {
    const app = window.OmniBeamApp;
    await Promise.resolve(app.screens({ a: 'pick', id })).catch(() => {});
    let stream;
    try {
      stream = await navigator.mediaDevices.getDisplayMedia({ video: { frameRate: { ideal: 30, max: 30 } }, audio: false });
    } catch {
      return toast(t('Screen sharing was cancelled'));
    }
    if (!window.Media) await loadMedia();
    sessions.set(peer.info.id, id);
    wsSend({ type: 'stat', kind: 'second' });
    window.Media.shareScreen(peer, { stream, second: id || '1', onStop: () => sessions.delete(peer.info.id) });
  }
  // The tablet's taps, on the screen shown there
  let lastMove = 0;
  function onMsg(peer, msg) {
    if (msg.t !== 'ss' || !sessions.has(peer.info.id)) return;
    const app = window.OmniBeamApp;
    if (!app?.pc) return;
    const d = sessions.get(peer.info.id);
    const n = (v) => Math.max(0, Math.min(1, Number(v) || 0));
    const at = { a: 'abs', d, fx: n(msg.x), fy: n(msg.y) };
    const pc = (c) => Promise.resolve(app.pc(c)).catch(() => {});
    if (msg.a === 'move') {
      if (performance.now() - lastMove < 15) return;
      lastMove = performance.now();
      return pc(at);
    }
    if (msg.a === 'down') return pc(at).then(() => pc({ a: 'down', b: 'l' }));
    if (msg.a === 'up') return pc(at).then(() => pc({ a: 'up', b: 'l' }));
    if (msg.a === 'tap') return pc(at).then(() => pc({ a: 'click', b: 'l' }));
    if (msg.a === 'rtap') return pc(at).then(() => pc({ a: 'click', b: 'r' }));
  }

  // ---------- The tablet ----------
  // The computer's screen shown here (media.js viewer): taps, holds and drags go back as its mouse. dlg null: it ended.
  function viewer(dlg, video, from) {
    if (control) { control.off(); control = null; }
    if (!dlg) return;
    const peer = peers.get(from);
    if (!peer) return;
    addStyle();
    dlg.classList.add('ss-on');
    const keys = document.createElement('div');
    keys.className = 'ss-keys';
    keys.innerHTML = `<button type="button" class="btn ghost small" data-k="full">⛶ ${esc(t('Full screen'))}</button>`;
    $('.screen-bar', dlg)?.before(keys);
    keys.onclick = (e) => {
      if (e.target.closest('[data-k=full]')) (video.requestFullscreen || video.webkitEnterFullscreen || (() => {})).call(video)?.catch?.(() => {});
    };
    const tell = (o) => { if (live(peer)) peer.sendJson({ t: 'ss', ...o }); };
    // Where on the computer's screen: the picture is letterboxed inside the video element
    const at = (e) => {
      const r = video.getBoundingClientRect();
      const vw = video.videoWidth || r.width;
      const vh = video.videoHeight || r.height;
      const k = Math.min(r.width / vw, r.height / vh);
      const w = vw * k, h = vh * k;
      const x = (e.clientX - r.left - (r.width - w) / 2) / w;
      const y = (e.clientY - r.top - (r.height - h) / 2) / h;
      return x < 0 || x > 1 || y < 0 || y > 1 ? null : { x: Math.round(x * 10000) / 10000, y: Math.round(y * 10000) / 10000 };
    };
    let down = null;
    let holdTimer = 0;
    let lastSent = 0;
    const onDown = (e) => {
      const p = at(e);
      if (!p) return;
      e.preventDefault();
      video.setPointerCapture?.(e.pointerId);
      down = { ...p, t: performance.now(), dragging: false, held: false };
      clearTimeout(holdTimer);
      // Held still for a while: a right click
      holdTimer = setTimeout(() => { if (down && !down.dragging) { down.held = true; tell({ a: 'rtap', x: down.x, y: down.y }); } }, 650);
    };
    const onMove = (e) => {
      if (!down) return;
      const p = at(e);
      if (!p) return;
      if (!down.dragging && Math.hypot(p.x - down.x, p.y - down.y) > 0.01) {
        down.dragging = true;
        clearTimeout(holdTimer);
        tell({ a: 'down', x: down.x, y: down.y });
      }
      if (down.dragging && performance.now() - lastSent > 30) { lastSent = performance.now(); tell({ a: 'move', x: p.x, y: p.y }); }
    };
    const onUp = (e) => {
      clearTimeout(holdTimer);
      const start = down;
      down = null;
      if (!start) return;
      const p = at(e) || start;
      if (start.dragging) tell({ a: 'up', x: p.x, y: p.y });
      else if (!start.held) tell({ a: 'tap', x: start.x, y: start.y });
    };
    video.addEventListener('pointerdown', onDown);
    video.addEventListener('pointermove', onMove);
    video.addEventListener('pointerup', onUp);
    video.addEventListener('pointercancel', onUp);
    control = {
      off() {
        clearTimeout(holdTimer);
        video.removeEventListener('pointerdown', onDown);
        video.removeEventListener('pointermove', onMove);
        video.removeEventListener('pointerup', onUp);
        video.removeEventListener('pointercancel', onUp);
        keys.remove();
        dlg.classList.remove('ss-on');
      },
    };
  }

  window.Second = { start, onMsg, viewer, sessions };
})();
