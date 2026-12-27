// OmniBeam: group voice and video calls in a room's group chat (2026-11-29), loaded by app.js the first time a group
// call starts or one rings (the phone and camera buttons at the top of a group chat, group.js). Up to 8 devices of
// the same public room or team room talk and see each other. Each pair of devices in the call has its own WebRTC
// connection (sound and picture go straight between them, encrypted by WebRTC; through the TURN relay only when no
// direct route exists, which can't read them either). Nothing is recorded or kept, and the server only passes the
// set-up messages along (signal {gcall: …}), like the calls between two devices (call.js).
//   {t:'ring', id, g, video, name}  the device that starts the call rings everyone in the room that is here now
//   {t:'here', id, g, re?}           a device in the call says so to everyone in the room (on joining, then every
//                                    20 s); a device already in it answers once (re), and of each pair the device
//                                    with the smaller id makes the offer
//   {t:'sdp', id, sdp} {t:'ice', id, c}  setting up one pair's connection
//   {t:'cam', id, on}                camera turned off or on (the others show the name instead of a black picture)
//   {t:'bye', id}                    leaving the call
//   {t:'react', id, e}               an emoji reaction (2026-12-27): e is its place in REACTIONS; it floats up over
//                                    the sender's picture on every device
//   {t:'hand', id, up}               a raised (or lowered) hand: a ✋ on the picture and a list at the top, in the
//                                    order the hands went up; sent again to each device that joins
// Only devices that are in the room (Groups in app.js knows who is, from their proofs) are listened to.
'use strict';
(function () {
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
  const sig = (to, data) => wsSend({ type: 'signal', to, data: { gcall: data } });
  const stopStream = (s) => s && s.getTracks().forEach((tr) => tr.stop());
  const MAX = 8;
  const RING_MS = 45000;
  const HERE_MS = 20000;
  const STALE_MS = 50000;
  const REACTIONS = ['👍', '❤️', '😂', '😮', '👏', '🎉'];
  const STYLE = `
.gcall-dialog { width: min(980px, 100vw); max-width: 100vw; height: min(760px, 100dvh); max-height: 100dvh; padding: 0; border: 0; border-radius: 22px; overflow: hidden; background: #15171f; color: #fff; }
.gcall-dialog:not([open]) { display: none; }
@media (max-width: 720px) { .gcall-dialog { width: 100vw; height: 100dvh; margin: 0; border-radius: 0; } }
.gcall-dialog::backdrop { background: rgba(0,0,0,.6); }
.gc-stage { position: relative; height: 100%; display: flex; flex-direction: column; }
.gc-top { padding: 14px 16px 6px; padding-top: calc(14px + env(safe-area-inset-top)); }
.gc-top b { display: block; font-size: 17px; }
.gc-top span { font-size: 13px; opacity: .85; font-variant-numeric: tabular-nums; }
.gc-grid { flex: 1; min-height: 0; display: grid; gap: 8px; padding: 8px 12px; grid-template-columns: repeat(auto-fit, minmax(min(100%, 260px), 1fr)); grid-auto-rows: minmax(140px, 1fr); overflow-y: auto; }
.gc-tile { position: relative; border-radius: 16px; overflow: hidden; background: #262a36; display: flex; align-items: center; justify-content: center; }
.gc-tile video { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: cover; background: #000; }
.gc-tile video[hidden] { display: none; }
.gc-tile.me video { transform: scaleX(-1); }
.gc-tile .av { width: 76px; height: 76px; border-radius: 50%; display: flex; align-items: center; justify-content: center; font-size: 36px; color: #fff; }
.gc-tile .av svg { width: 40px; height: 40px; fill: none; stroke: currentColor; stroke-width: 1.6; }
.gc-tile .nm { position: absolute; left: 10px; bottom: 8px; z-index: 1; font-size: 13.5px; background: rgba(0,0,0,.5); padding: 2px 9px; border-radius: 9px; max-width: calc(100% - 20px); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
[dir=rtl] .gc-tile .nm { left: auto; right: 10px; }
.gc-tile.wait .nm::after { content: ' …'; }
.gc-ring { flex: 1; display: flex; flex-direction: column; align-items: center; justify-content: center; text-align: center; padding: 20px; }
.gc-ring[hidden], .gc-grid[hidden], .gc-top[hidden] { display: none; }
.gc-ring .av { width: 110px; height: 110px; border-radius: 50%; margin: 0 auto 16px; display: flex; align-items: center; justify-content: center; font-size: 52px; background: linear-gradient(145deg, #8f84ff, #5248e8); animation: gc-pulse 1.4s infinite; }
@keyframes gc-pulse { 0% { box-shadow: 0 0 0 0 rgba(255,255,255,.45); } 100% { box-shadow: 0 0 0 26px rgba(255,255,255,0); } }
.gc-ring h3 { margin: 0 0 6px; font-size: 24px; color: #fff; }
.gc-ring p { margin: 0; opacity: .85; }
.gc-bar { display: flex; justify-content: center; gap: 16px; flex-wrap: wrap; padding: 12px 12px calc(18px + env(safe-area-inset-bottom)); }
.gc-bar button { width: 60px; height: 60px; border-radius: 50%; border: 0; display: flex; align-items: center; justify-content: center; background: rgba(255,255,255,.18); color: #fff; cursor: pointer; }
.gc-bar button svg { width: 26px; height: 26px; fill: none; stroke: currentColor; stroke-width: 2; }
.gc-bar button[hidden] { display: none; }
.gc-bar button[aria-pressed="true"] { background: #fff; color: #15171f; }
.gc-bar .end, .gc-bar .no { background: #e53935; }
.gc-bar .end svg, .gc-bar .no svg { transform: rotate(135deg); }
.gc-bar .yes { background: #2fbf71; }
.gc-bar button:focus-visible { outline: 3px solid #8fe3ff; outline-offset: 2px; }
.gc-empty { grid-column: 1 / -1; align-self: center; text-align: center; opacity: .8; }
.gc-tile .gc-hand { position: absolute; top: 8px; left: 10px; z-index: 2; font-size: 26px; line-height: 1; padding: 4px 6px; border-radius: 12px; background: #f4c430; animation: gc-wave 1s ease-in-out 2; }
[dir=rtl] .gc-tile .gc-hand { left: auto; right: 10px; }
.gc-tile.hand { box-shadow: inset 0 0 0 3px #f4c430; }
@keyframes gc-wave { 25% { transform: rotate(-14deg); } 75% { transform: rotate(14deg); } }
.gc-hands { display: block; margin-top: 4px; font-size: 13px; color: #ffe38a; }
.gc-hands[hidden] { display: none; }
.gc-fly { position: absolute; bottom: 14%; z-index: 3; font-size: 44px; line-height: 1; pointer-events: none; animation: gc-fly 2.6s ease-out forwards; }
@keyframes gc-fly { 0% { transform: translateY(0) scale(.6); opacity: 0; } 12% { transform: translateY(-14px) scale(1.15); opacity: 1; } 100% { transform: translateY(-170px) scale(1); opacity: 0; } }
@media (prefers-reduced-motion: reduce) { .gc-fly { animation-duration: 1.6s; } .gc-tile .gc-hand { animation: none; } }
.gc-reacts { position: absolute; left: 50%; bottom: calc(92px + env(safe-area-inset-bottom)); transform: translateX(-50%); z-index: 4; display: flex; gap: 4px; padding: 6px 8px; border-radius: 999px; background: rgba(30,32,42,.95); box-shadow: 0 6px 20px rgba(0,0,0,.4); }
.gc-reacts[hidden] { display: none; }
.gc-reacts button { width: 46px; height: 46px; border: 0; border-radius: 50%; background: transparent; font-size: 27px; cursor: pointer; }
.gc-reacts button:hover, .gc-reacts button:focus-visible { background: rgba(255,255,255,.16); outline: none; }
.gc-bar [data-act=hand][aria-pressed="true"] { background: #f4c430; color: #15171f; }
.gc-say { position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0); }
`;
  const ICON = {
    bg: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM4 21c0-4 3.6-7 8-7s8 3 8 7M2 6V3h3M19 3h3v3M2 18v3h3M22 18v3h-3"/></svg>',
    phone: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M22 16.9v3a2 2 0 0 1-2.2 2 19.8 19.8 0 0 1-8.6-3.1 19.5 19.5 0 0 1-6-6A19.8 19.8 0 0 1 2.1 4.2 2 2 0 0 1 4.1 2h3a2 2 0 0 1 2 1.7c.1.9.4 1.8.7 2.7a2 2 0 0 1-.5 2.1L8 9.8a16 16 0 0 0 6 6l1.3-1.3a2 2 0 0 1 2.1-.5c.9.3 1.8.6 2.7.7a2 2 0 0 1 1.7 2z"/></svg>',
    video: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m23 7-7 5 7 5zM1 5h15v14H1z"/></svg>',
    mic: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 1a3 3 0 0 0-3 3v8a3 3 0 0 0 6 0V4a3 3 0 0 0-3-3zM19 10v2a7 7 0 0 1-14 0v-2M12 19v4M8 23h8"/></svg>',
    micOff: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M1 1l22 22M9 9v3a3 3 0 0 0 5.1 2.1M15 9.3V4a3 3 0 0 0-5.9-.6M17 16.9A7 7 0 0 1 5 12v-2m14 0v2c0 .8-.1 1.5-.4 2.2M12 19v4M8 23h8"/></svg>',
    react: '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M8.5 14.5a4.5 4.5 0 0 0 7 0M9 9.5h.01M15 9.5h.01"/></svg>',
    hand: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 12V5.5a1.5 1.5 0 0 1 3 0V11M11 11V4a1.5 1.5 0 0 1 3 0v7M14 11V5.5a1.5 1.5 0 0 1 3 0V13c0 4-2.5 8-6.5 8-3 0-4.5-1.7-6.3-4.6L3 14a1.5 1.5 0 0 1 2.4-1.7L8 15"/></svg>',
    camOff: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M1 1l22 22M16 16v1a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2h2m5 0h4a2 2 0 0 1 2 2v3.3l1 1L23 7v10"/></svg>',
  };
  let styled = false;
  let gc = null;      // the call this device is in: { id, gid, video, local, links: Map(peer id -> link), startedAt, timer, here }
  let ring = null;    // a call ringing here: { id, gid, from, name, video, timer }
  const known = new Map(); // group id -> { id, who: Map(peer id -> last heard) }: calls going on in my rooms

  const inRoom = (from, gid) => typeof gid === 'string' && Groups.mine.has(gid) && !!peers.get(from)?.groups?.has(gid);
  const groupName = (gid) => Groups.mine.get(gid)?.name || t('Group chat');
  const nameOf = (id) => peers.get(id)?.info.name || '';

  function dialog() {
    if (!styled) {
      styled = true;
      document.head.appendChild(Object.assign(document.createElement('style'), { textContent: STYLE }));
    }
    let dlg = document.getElementById('dlg-gcall');
    if (dlg) return dlg;
    dlg = document.createElement('dialog');
    dlg.id = 'dlg-gcall';
    dlg.className = 'gcall-dialog';
    dlg.setAttribute('aria-labelledby', 'gc-name');
    dlg.innerHTML = `
      <div class="gc-stage">
        <div class="gc-top"><b id="gc-name"></b><span class="gc-time" role="status"></span><span class="gc-hands" hidden></span><span class="gc-say" role="status" aria-live="polite"></span></div>
        <div class="gc-ring" hidden><div class="av" aria-hidden="true">👥</div><h3></h3><p></p></div>
        <div class="gc-grid"></div>
        <div class="gc-bar">
          <button type="button" class="no" data-act="no" title="${esc(t('Decline'))}" aria-label="${esc(t('Decline'))}">${ICON.phone}</button>
          <button type="button" class="yes" data-act="join-voice" title="${esc(t('Join'))}" aria-label="${esc(t('Join'))}">${ICON.phone}</button>
          <button type="button" class="yes" data-act="join-video" title="${esc(t('Join with video'))}" aria-label="${esc(t('Join with video'))}">${ICON.video}</button>
          <button type="button" data-act="mute" aria-pressed="false" title="${esc(t('Mute'))}" aria-label="${esc(t('Mute'))}">${ICON.mic}</button>
          <button type="button" data-act="cam" aria-pressed="false" title="${esc(t('Turn camera off'))}" aria-label="${esc(t('Turn camera off'))}">${ICON.video}</button>
          <button type="button" data-act="bg" aria-pressed="false" title="${esc(t('Background'))}" aria-label="${esc(t('Background'))}">${ICON.bg}</button>
          <button type="button" data-act="react" aria-expanded="false" title="${esc(t('Send a reaction'))}" aria-label="${esc(t('Send a reaction'))}">${ICON.react}</button>
          <button type="button" data-act="hand" aria-pressed="false" title="${esc(t('Raise your hand'))}" aria-label="${esc(t('Raise your hand'))}">${ICON.hand}</button>
          <button type="button" class="end" data-act="end" title="${esc(t('Leave the call'))}" aria-label="${esc(t('Leave the call'))}">${ICON.phone}</button>
        </div>
        <div class="gc-reacts" role="group" aria-label="${esc(t('Send a reaction'))}" hidden>${REACTIONS.map((e, i) => `<button type="button" data-react="${i}" aria-label="${e}">${e}</button>`).join('')}</div>
      </div>`;
    document.body.appendChild(dlg);
    dlg.onclick = (e) => {
      const r = e.target.closest('[data-react]');
      if (r) { react(Number(r.dataset.react)); reactMenu(false); return; }
      const b = e.target.closest('[data-act]');
      if (b?.dataset.act !== 'react') reactMenu(false);
      if (!b) return;
      const act = b.dataset.act;
      if (act === 'no') decline();
      else if (act === 'join-voice' || act === 'join-video') { const r = ring; if (r) enter(r.gid, r.id, act === 'join-video'); }
      else if (act === 'end') leave();
      else if (act === 'mute') toggle('audio', b);
      else if (act === 'cam') toggle('video', b);
      else if (act === 'bg') bgMenu();
      else if (act === 'react') reactMenu(!!$('.gc-reacts', dlg).hidden);
      else if (act === 'hand') raiseHand(!gc?.hand);
    };
    dlg.oncancel = (e) => {
      e.preventDefault();
      if (!$('.gc-reacts', dlg).hidden) return reactMenu(false);
      if (gc) leave();
      else if (ring) decline();
      else dlg.close();
    };
    return dlg;
  }
  function tile(id, name, avatar, device) {
    const el = document.createElement('div');
    el.className = 'gc-tile wait';
    el.dataset.peer = id;
    el.innerHTML = '<div class="av" aria-hidden="true"></div><video playsinline autoplay hidden></video><span class="nm"></span>';
    $('.av', el).style.background = colorFor(name);
    $('.av', el).innerHTML = avatarHtml(avatar, device || '');
    $('.nm', el).textContent = name;
    return el;
  }
  function paint() {
    const dlg = dialog();
    const grid = $('.gc-grid', dlg);
    const ringBox = $('.gc-ring', dlg);
    const bar = (a) => $(`[data-act=${a}]`, dlg);
    const ringing = !gc && !!ring;
    ringBox.hidden = !ringing;
    grid.hidden = ringing;
    bar('no').hidden = bar('join-voice').hidden = !ringing;
    bar('join-video').hidden = !ringing || !ring?.video;
    bar('mute').hidden = bar('end').hidden = !gc;
    bar('cam').hidden = !gc || !gc.local?.getVideoTracks().length;
    bar('bg').hidden = bar('cam').hidden || typeof HTMLCanvasElement.prototype.captureStream !== 'function' || typeof WebAssembly !== 'object';
    bar('bg').setAttribute('aria-pressed', String(!!gc?.fx));
    bar('react').hidden = bar('hand').hidden = !gc;
    bar('hand').setAttribute('aria-pressed', String(!!gc?.hand));
    bar('hand').title = t(gc?.hand ? 'Lower your hand' : 'Raise your hand');
    bar('hand').setAttribute('aria-label', bar('hand').title);
    if (!gc) { $('.gc-reacts', dlg).hidden = true; $('.gc-hands', dlg).hidden = true; }
    if (ringing) {
      $('#gc-name').textContent = groupName(ring.gid);
      $('h3', ringBox).textContent = ring.video ? t('Group video call') : t('Group voice call');
      $('p', ringBox).textContent = t('{name} is calling the room', { name: ring.name });
      $('.gc-time', dlg).textContent = '';
      return;
    }
    if (!gc) return;
    $('#gc-name').textContent = groupName(gc.gid);
    // My tile first, then one per device in the call
    if (!$('.gc-tile.me', grid)) {
      const mine = tile('me', t('You'), customAvatar() || '', deviceName());
      mine.classList.add('me');
      mine.classList.remove('wait');
      const v = $('video', mine);
      v.muted = true;
      v.srcObject = gc.local;
      v.hidden = !gc.local.getVideoTracks().some((tr) => tr.enabled);
      v.play().catch(() => {});
      grid.prepend(mine);
    } else $('.gc-tile.me video', grid).hidden = !gc.local.getVideoTracks().some((tr) => tr.enabled);
    for (const [id, L] of gc.links) {
      let el = grid.querySelector(`.gc-tile[data-peer="${CSS.escape(id)}"]`);
      if (!el) {
        const p = peers.get(id);
        el = tile(id, L.name, p?.info.avatar, p?.info.device);
        grid.appendChild(el);
      }
      const v = $('video', el);
      if (L.stream && v.srcObject !== L.stream) { v.srcObject = L.stream; v.play().catch(() => {}); }
      v.hidden = !L.video || L.camOff;
      el.classList.toggle('wait', !L.on);
      handMark(el, !!L.hand);
    }
    handMark($('.gc-tile.me', grid), !!gc.hand);
    // Raised hands at the top, the first raised first
    const up = [...(gc.hand ? [[t('You'), gc.hand]] : []), ...[...gc.links.values()].filter((L) => L.hand).map((L) => [L.name, L.hand])].sort((a, b) => a[1] - b[1]);
    const hands = $('.gc-hands', dlg);
    hands.hidden = !up.length;
    hands.textContent = up.length ? '✋ ' + up.map((x) => x[0]).join(', ') : '';
    for (const el of grid.querySelectorAll('.gc-tile:not(.me)')) if (!gc.links.has(el.dataset.peer)) el.remove();
    let empty = $('.gc-empty', grid);
    if (!gc.links.size) {
      if (!empty) { empty = document.createElement('p'); empty.className = 'gc-empty'; grid.appendChild(empty); }
      empty.textContent = t('Waiting for others to join…');
    } else empty?.remove();
    paintTime();
  }
  function paintTime() {
    if (!gc) return;
    const s = Math.floor((Date.now() - gc.startedAt) / 1000);
    const n = gc.links.size + 1;
    $('.gc-time', dialog()).textContent = `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')} · ${t('{n} in the call', { n })}`;
  }
  // The ring of an incoming group call (made here, no sound files); Quiet hours don't stop it, like calls
  let tone = null;
  function ringTone() {
    stopTone();
    let ctx;
    try { ctx = new (window.AudioContext || window.webkitAudioContext)(); } catch { return; }
    const beep = () => {
      const now = ctx.currentTime;
      for (const [at, f] of [[0, 784], [0.2, 988], [0.4, 1175]]) {
        const o = ctx.createOscillator();
        const g = ctx.createGain();
        o.frequency.value = f;
        g.gain.setValueAtTime(0, now + at);
        g.gain.linearRampToValueAtTime(0.2, now + at + 0.03);
        g.gain.linearRampToValueAtTime(0, now + at + 0.18);
        o.connect(g).connect(ctx.destination);
        o.start(now + at);
        o.stop(now + at + 0.3);
      }
      navigator.vibrate?.([300, 150, 300]);
    };
    beep();
    tone = { ctx, timer: setInterval(beep, 2200) };
  }
  function stopTone() {
    if (!tone) return;
    clearInterval(tone.timer);
    tone.ctx.close().catch(() => {});
    tone = null;
    navigator.vibrate?.(0);
  }
  function getMedia(video) {
    return navigator.mediaDevices.getUserMedia({
      audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
      video: video ? { facingMode: 'user', width: { ideal: 640 }, height: { ideal: 480 } } : false,
    });
  }
  // Calls going on in my rooms (for the Join bar in the group chat)
  function heard(gid, id, from) {
    let k = known.get(gid);
    if (!k || k.id !== id) { k = { id, who: new Map() }; known.set(gid, k); }
    k.who.set(from, Date.now());
    window.Group?.callBar?.();
  }
  function forget(id, from) {
    for (const [gid, k] of known) if (k.id === id) { k.who.delete(from); if (!k.who.size) known.delete(gid); }
    window.Group?.callBar?.();
  }
  function info(gid) {
    if (gc && gc.gid === gid) return { joined: true, names: [...gc.links.values()].map((L) => L.name) };
    const k = known.get(gid);
    if (!k) return null;
    for (const [id, at] of k.who) if (Date.now() - at > STALE_MS || !peers.get(id)) k.who.delete(id);
    if (!k.who.size) { known.delete(gid); return null; }
    return { joined: false, id: k.id, names: [...k.who.keys()].map(nameOf).filter(Boolean) };
  }

  // ---- One pair's connection ----
  function link(id, offerer) {
    let L = gc.links.get(id);
    if (L) return L;
    const c = gc;
    const pc = new RTCPeerConnection(RTC_CONFIG);
    L = { pc, pending: [], name: nameOf(id) || '…', on: false, video: false, camOff: false };
    gc.links.set(id, L);
    if (offerer) {
      for (const tr of c.local.getTracks()) pc.addTrack(tr, c.local);
      // Always room for the other's picture, even from a device in the call without a camera
      if (!c.local.getVideoTracks().length) pc.addTransceiver('video', { direction: 'recvonly' });
    }
    pc.onicecandidate = (e) => { if (e.candidate && gc === c) sig(id, { t: 'ice', id: c.id, c: e.candidate }); };
    pc.ontrack = (e) => {
      if (gc !== c) return;
      L.stream = e.streams[0] || L.stream || new MediaStream();
      if (!e.streams[0]) L.stream.addTrack(e.track);
      if (e.track.kind === 'video') {
        L.video = !e.track.muted;
        e.track.onmute = () => { L.video = false; if (gc === c) paint(); };
        e.track.onunmute = () => { L.video = true; if (gc === c) paint(); };
      }
      paint();
    };
    pc.onconnectionstatechange = () => {
      if (gc !== c) return;
      const st = pc.connectionState;
      if (st === 'connected') { L.on = true; clearTimeout(L.lost); if (c.hand) sig(id, { t: 'hand', id: c.id, up: true }); paint(); }
      if (st === 'disconnected') { clearTimeout(L.lost); L.lost = setTimeout(() => { if (gc === c && pc.connectionState !== 'connected') drop(id); }, 10000); }
      if (st === 'failed') drop(id);
    };
    return L;
  }
  function drop(id) {
    const L = gc?.links.get(id);
    if (!L) return;
    clearTimeout(L.lost);
    try { L.pc.close(); } catch {}
    gc.links.delete(id);
    paint();
  }
  async function offer(id) {
    const c = gc;
    if (!c || c.links.has(id)) return;
    if (c.links.size + 1 >= MAX) return;
    const L = link(id, true);
    try {
      await L.pc.setLocalDescription(await L.pc.createOffer());
      if (gc === c) sig(id, { t: 'sdp', id: c.id, sdp: L.pc.localDescription });
    } catch { drop(id); }
  }
  const flushIce = async (L) => { for (const x of L.pending.splice(0)) { try { await L.pc.addIceCandidate(x); } catch {} } };

  // ---- Starting, joining and leaving ----
  async function start(gid, video) {
    if (!Groups.mine.has(gid)) return;
    const k = info(gid);
    if (k && !k.joined) return enter(gid, k.id, video); // one is going on already: join it
    if (gc) return toast(gc.gid === gid ? t('You are already in this call') : t('You are already in a call'));
    const id = randomHex(8);
    if (!(await enter(gid, id, video))) return;
    for (const p of Groups.members(gid)) sig(p.info.id, { t: 'ring', id, g: gid, video: !!video, name: me.name });
  }
  async function join(gid) {
    const k = info(gid);
    if (!k || k.joined) return;
    return enter(gid, k.id, false);
  }
  async function enter(gid, id, video) {
    if (gc) { toast(t('You are already in a call')); return false; }
    if (window.Calls?.active) { toast(t('You are already in a call')); return false; }
    if (!navigator.mediaDevices?.getUserMedia) { toast(t('This browser can\'t make calls')); return false; }
    stopTone();
    let local;
    try { local = await getMedia(video); } catch {
      try { local = video ? await getMedia(false) : null; } catch {}
      if (!local) { toast(video ? t('Allow the camera and microphone to make a video call') : t('Allow the microphone to make a call'), 5000); return false; }
    }
    if (gc) { stopStream(local); return false; }
    if (ring) { clearTimeout(ring.timer); ring = null; }
    gc = { id, gid, video: !!local.getVideoTracks().length, local, links: new Map(), startedAt: Date.now() };
    const c = gc;
    c.timer = setInterval(paintTime, 1000);
    // Say I'm here to everyone in the room now, and again every 20 s (latecomers see the call and its Join)
    const hello = () => { if (gc === c) for (const p of Groups.members(gid)) sig(p.info.id, { t: 'here', id, g: gid }); };
    hello();
    c.here = setInterval(hello, HERE_MS);
    keepAwake('gcall', true);
    const dlg = dialog();
    $('.gc-grid', dlg).innerHTML = '';
    for (const b of dlg.querySelectorAll('[aria-pressed]')) b.setAttribute('aria-pressed', 'false');
    $('[data-act=mute]', dlg).innerHTML = ICON.mic;
    $('[data-act=cam]', dlg).innerHTML = ICON.video;
    paint();
    if (!dlg.open) dlg.showModal();
    autoBg(gc);
    // The ones I already know are in it
    const k = known.get(gid);
    if (k && k.id === id) for (const pid of k.who.keys()) if (peers.get(pid) && me.id < pid) offer(pid);
    window.Group?.callBar?.();
    return true;
  }
  function leave() {
    const c = gc;
    if (!c) return;
    gc = null;
    for (const id of c.links.keys()) sig(id, { t: 'bye', id: c.id });
    for (const p of Groups.members(c.gid)) if (!c.links.has(p.info.id)) sig(p.info.id, { t: 'bye', id: c.id });
    for (const L of c.links.values()) { clearTimeout(L.lost); try { L.pc.close(); } catch {} }
    clearInterval(c.timer);
    clearInterval(c.here);
    stopStream(c.local);
    c.fx?.stop(true);
    keepAwake('gcall', false);
    const dlg = document.getElementById('dlg-gcall');
    if (dlg) {
      for (const v of dlg.querySelectorAll('video')) v.srcObject = null;
      $('.gc-grid', dlg).innerHTML = '';
      if (dlg.open) dlg.close();
    }
    const took = Math.floor((Date.now() - c.startedAt) / 1000);
    toast(`${t('You left the call')} · ${Math.floor(took / 60)}:${String(took % 60).padStart(2, '0')}`, 4000);
    window.Group?.callBar?.();
  }
  // Background (2026-12-22, callbg.js): blurred, a plain colour or a photo, on every link of the call
  const loadBg = () => loadScript('/callbg.js?v=2');
  const pcsOf = (c) => () => [...c.links.values()].map((L) => L.pc).filter(Boolean);
  const fresh = (c) => {
    if (gc !== c) { c.fx?.stop(true); c.fx = null; return; }
    const v = $('.gc-tile.me video', dialog());
    if (v) { v.srcObject = null; v.srcObject = c.local; v.play().catch(() => {}); }
    paint();
  };
  function bgMenu() {
    const c = gc;
    if (!c?.local?.getVideoTracks().length) return;
    loadBg().then(() => window.CallBg.menu($('.gc-stage', dialog()), c, pcsOf(c), () => fresh(c)), (err) => toast(err.message));
  }
  function autoBg(c) {
    let o = null;
    try { o = JSON.parse(localStorage.getItem('omnibeam-call-bg')); } catch {}
    if (!o || !o.mode || o.mode === 'off' || !c.local.getVideoTracks().length) return;
    loadBg().then(() => window.CallBg.restore(c, pcsOf(c))).then(() => fresh(c), () => {});
  }
  function decline() {
    if (!ring) return;
    clearTimeout(ring.timer);
    ring = null;
    stopTone();
    const dlg = document.getElementById('dlg-gcall');
    if (dlg?.open && !gc) dlg.close();
  }
  function toggle(kind, btn) {
    const tracks = kind === 'audio' ? gc.local.getAudioTracks() : gc.local.getVideoTracks();
    if (!tracks.length) return;
    const off = tracks[0].enabled;
    for (const tr of tracks) tr.enabled = !off;
    btn.setAttribute('aria-pressed', String(off));
    if (kind === 'audio') {
      btn.innerHTML = off ? ICON.micOff : ICON.mic;
      btn.title = off ? t('Unmute') : t('Mute');
    } else {
      btn.innerHTML = off ? ICON.camOff : ICON.video;
      btn.title = off ? t('Turn camera on') : t('Turn camera off');
      for (const id of gc.links.keys()) sig(id, { t: 'cam', id: gc.id, on: !off });
      paint();
    }
    btn.setAttribute('aria-label', btn.title);
  }

  // ---- Reactions and raised hands (2026-12-27) ----
  function handMark(el, on) {
    if (!el) return;
    el.classList.toggle('hand', on);
    let m = $('.gc-hand', el);
    if (on && !m) { m = document.createElement('span'); m.className = 'gc-hand'; m.textContent = '✋'; m.setAttribute('aria-hidden', 'true'); el.appendChild(m); }
    else if (!on && m) m.remove();
  }
  function reactMenu(open) {
    const dlg = document.getElementById('dlg-gcall');
    if (!dlg) return;
    const box = $('.gc-reacts', dlg);
    box.hidden = !open || !gc;
    $('[data-act=react]', dlg).setAttribute('aria-expanded', String(!box.hidden));
    if (!box.hidden) $('button', box).focus();
  }
  // The emoji floats up over a person's picture (me: 'me')
  function fly(who, i) {
    const dlg = document.getElementById('dlg-gcall');
    const tileEl = dlg && (who === 'me' ? $('.gc-tile.me', dlg) : dlg.querySelector(`.gc-tile[data-peer="${CSS.escape(who)}"]`));
    if (!tileEl) return;
    const f = document.createElement('span');
    f.className = 'gc-fly';
    f.textContent = REACTIONS[i];
    f.setAttribute('aria-hidden', 'true');
    f.style.left = `${15 + Math.random() * 60}%`;
    tileEl.appendChild(f);
    setTimeout(() => f.remove(), 2700);
  }
  const say = (text) => { const el = document.getElementById('dlg-gcall') && $('.gc-say', dialog()); if (el) { el.textContent = ''; setTimeout(() => { el.textContent = text; }, 30); } };
  let lastReact = 0;
  function react(i) {
    if (!gc || !REACTIONS[i]) return;
    // At most about three a second, so a held finger doesn't flood the call
    if (Date.now() - lastReact < 300) return;
    lastReact = Date.now();
    for (const id of gc.links.keys()) sig(id, { t: 'react', id: gc.id, e: i });
    fly('me', i);
    try { wsSend({ type: 'stat', kind: 'callreact' }); } catch {}
  }
  function raiseHand(up) {
    if (!gc) return;
    gc.hand = up ? Date.now() : 0;
    for (const id of gc.links.keys()) sig(id, { t: 'hand', id: gc.id, up: !!up });
    if (up) try { wsSend({ type: 'stat', kind: 'callhand' }); } catch {}
    say(t(up ? 'Your hand is raised' : 'Your hand is down'));
    paint();
  }

  // ---- What the others say ----
  async function onSignal(from, d) {
    const id = typeof d.id === 'string' && /^[0-9a-f]{8,32}$/.test(d.id) ? d.id : '';
    if (!id || !peers.get(from)) return;
    if (d.t === 'ring' || d.t === 'here') {
      if (!inRoom(from, d.g)) return;
      heard(d.g, id, from);
      if (gc && gc.id === id) {
        // Someone in my call: of each pair, the smaller id makes the offer; the other answers "I'm here too" once
        if (!gc.links.has(from)) {
          if (me.id < from) offer(from);
          else if (!d.re) sig(from, { t: 'here', id, g: d.g, re: 1 });
        }
        return;
      }
      if (d.t !== 'ring' || gc || ring || window.Calls?.active) return;
      const name = nameOf(from) || String(d.name || '').slice(0, 60);
      ring = { id, gid: d.g, from, name, video: !!d.video };
      const r = ring;
      r.timer = setTimeout(() => {
        if (ring !== r) return;
        decline();
        toast(t('Missed group call from {name}', { name: r.name }), 8000);
      }, RING_MS);
      const dlg = dialog();
      paint();
      if (!dlg.open) dlg.showModal();
      $('[data-act=join-voice]', dlg).focus();
      ringTone();
      notify(t('{name} is calling the room', { name }), groupName(d.g), { always: true, sticky: true });
      return;
    }
    if (d.t === 'bye') {
      forget(id, from);
      if (gc && gc.id === id) drop(from);
      // The one who rang left before anyone answered
      if (ring && ring.id === id && ring.from === from && !info(ring.gid)) { const r = ring; decline(); toast(t('Missed group call from {name}', { name: r.name }), 8000); }
      return;
    }
    if (!gc || gc.id !== id) return;
    const c = gc;
    if (d.t === 'cam') {
      const L = c.links.get(from);
      if (L) { L.camOff = d.on === false; paint(); }
      return;
    }
    if (d.t === 'react') {
      const L = c.links.get(from);
      const i = Number(d.e);
      if (!L || !Number.isInteger(i) || !REACTIONS[i]) return;
      if (Date.now() - (L.reactAt || 0) < 250) return;
      L.reactAt = Date.now();
      fly(from, i);
      return;
    }
    if (d.t === 'hand') {
      const L = c.links.get(from);
      if (!L) return;
      const was = !!L.hand;
      L.hand = d.up ? L.hand || Date.now() : 0;
      if (!was && L.hand) { say(t('{name} raised a hand', { name: L.name })); toast(t('✋ {name} raised a hand', { name: L.name }), 4000); }
      paint();
      return;
    }
    if (d.t === 'ice' && d.c) {
      const L = c.links.get(from);
      if (!L) return;
      if (!L.pc.remoteDescription) L.pending.push(d.c);
      else try { await L.pc.addIceCandidate(d.c); } catch {}
      return;
    }
    if (d.t === 'sdp' && d.sdp?.type === 'offer') {
      if (c.links.has(from) || c.links.size + 1 >= MAX || !Groups.members(c.gid).some((p) => p.info.id === from)) return;
      const L = link(from, false);
      try {
        await L.pc.setRemoteDescription(d.sdp);
        for (const tr of c.local.getTracks()) L.pc.addTrack(tr, c.local);
        await flushIce(L);
        await L.pc.setLocalDescription(await L.pc.createAnswer());
        if (gc === c) sig(from, { t: 'sdp', id, sdp: L.pc.localDescription });
      } catch { drop(from); }
      return;
    }
    if (d.t === 'sdp' && d.sdp?.type === 'answer') {
      const L = c.links.get(from);
      if (!L || L.pc.signalingState !== 'have-local-offer') return;
      try {
        await L.pc.setRemoteDescription(d.sdp);
        await flushIce(L);
      } catch { drop(from); }
    }
  }
  window.addEventListener('omnibeam-peer-left', (e) => {
    const id = e.detail;
    for (const k of known.values()) k.who.delete(id);
    if (gc) drop(id);
    if (ring && ring.from === id && !info(ring.gid)) decline();
    window.Group?.callBar?.();
  });
  window.addEventListener('pagehide', () => { if (gc) leave(); });

  window.GroupCalls = { start, join, onSignal, info, leave, get active() { return !!gc; }, get count() { return gc ? gc.links.size + 1 : 0; } };
})();
