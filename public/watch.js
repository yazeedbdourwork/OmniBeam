// OmniBeam: Watch together (More… on a device → Watch together), loaded by app.js when first used. One device picks
// a video or a song; the other is asked, and when it says yes the file is sent to it (straight into its player,
// not into Received files) and both players open. Play, pause, jumping and the speed then happen on both devices at
// the same time, whoever does them, and the device that started keeps both in step every few seconds. Small
// reactions (😂 ❤️ 😮 👏) float up on both screens. Everything goes over the two devices' own encrypted connection.
// Messages: {t:'wt', a, id}: ask (name, size, kind) → yes | no; ready (the file is in its player); st (p: playing,
// ct: time, r: speed); tick (the starter's time while playing); emo (e); bye.
// It uses app.js's helpers ($, t, toast, peers, escapeHtml, formatSize…) directly.
'use strict';
(function () {
  const STYLE = `
.watch-dialog { width: min(960px, 100vw); max-width: 100vw; padding: 0; overflow: hidden; }
.watch-dialog:not([open]) { display: none; }
@media (max-width: 640px) { .watch-dialog { width: 100vw; height: 100dvh; max-height: 100dvh; margin: 0; border-radius: 0; display: flex; flex-direction: column; } .watch-dialog .w-stage { flex: 1; } }
.watch-dialog .w-head { display: flex; align-items: center; gap: 10px; padding: 10px 14px; }
.watch-dialog .w-head div { flex: 1; min-width: 0; }
.watch-dialog .w-head b { display: block; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.watch-dialog .w-head small { opacity: .8; }
.watch-dialog .w-stage { position: relative; background: #000; display: flex; align-items: center; justify-content: center; min-height: 220px; }
.watch-dialog video { display: block; width: 100%; max-height: 70vh; background: #000; }
.watch-dialog .w-audio { display: flex; flex-direction: column; align-items: center; gap: 14px; padding: 30px 16px; color: #fff; width: 100%; }
.watch-dialog .w-audio .w-note { font-size: 64px; }
.watch-dialog .w-audio audio { width: min(520px, 100%); }
.watch-dialog .w-wait { position: absolute; inset: 0; display: flex; align-items: center; justify-content: center; text-align: center; padding: 20px; background: rgba(0,0,0,.65); color: #fff; font-weight: 600; }
.watch-dialog .w-wait[hidden] { display: none; }
.watch-dialog .w-emos { display: flex; gap: 6px; justify-content: center; padding: 8px 12px 12px; flex-wrap: wrap; }
.watch-dialog .w-emos button { border: 0; border-radius: 999px; padding: 6px 12px; font-size: 22px; cursor: pointer; background: rgba(127,127,127,.15); }
.watch-dialog .w-float { position: absolute; bottom: 12%; font-size: 40px; pointer-events: none; animation: w-up 2.4s ease-out forwards; }
@keyframes w-up { from { transform: translateY(0); opacity: 1; } to { transform: translateY(-220px); opacity: 0; } }
@media (prefers-reduced-motion: reduce) { .watch-dialog .w-float { animation-duration: 1.4s; } }
.watch-ask-dlg .w-file { font-weight: 600; overflow-wrap: anywhere; }
`;
  const EMOS = ['😂', '❤️', '😮', '👏', '🔥'];
  const isMedia = (f) => /^(video|audio)\//.test(f.type || '') || /\.(mp4|m4v|mov|webm|mkv|mp3|m4a|aac|wav|ogg|oga|opus|flac)$/i.test(f.name || '');
  const kindOf = (f) => (/^audio\//.test(f.type || '') || /\.(mp3|m4a|aac|wav|ogg|oga|opus|flac)$/i.test(f.name || '') ? 'audio' : 'video');
  let styled = false;
  let s = null; // the session: { id, peer, host, file, url, el (video|audio), dlg, ready, quiet, tick }
  const asks = new Map(); // id -> { peerId, name, size, at } that this device said yes to

  function addStyle() {
    if (styled) return;
    styled = true;
    const st = document.createElement('style');
    st.textContent = STYLE;
    document.head.appendChild(st);
  }
  const tell = (peer, obj) => { try { if (peer && (peer.direct || peer.relayed)) { peer.sendJson({ t: 'wt', ...obj }); return true; } } catch {} return false; };
  const here = (peer) => peer && peers.get(peer.info.id) === peer;

  // ---- Starting: pick the file, ask the other device ----
  function start(peer) {
    addStyle();
    if (s) return toast(t('Watch together is already open.'));
    const input = Object.assign(document.createElement('input'), { type: 'file', accept: 'video/*,audio/*' });
    input.onchange = async () => {
      const file = input.files[0];
      input.remove();
      if (!file) return;
      if (!isMedia(file)) return toast(t('Choose a video or a song.'));
      if (!here(peer)) return toast(t('{name} is no longer available', { name: peer.info.name }));
      try { await peer.connect(); } catch { return toast(t('{name} is not answering right now.', { name: peer.info.name })); }
      const id = randomHex(8);
      s = { id, peer, host: true, file, ready: false };
      openPlayer();
      wait(t('Waiting for {name} to join…', { name: peer.info.name }));
      if (!tell(peer, { a: 'ask', id, name: file.name.slice(0, 200), size: file.size, kind: kindOf(file) })) { close(false); toast(t('{name} is not answering right now.', { name: peer.info.name })); }
    };
    input.click();
  }
  function ask(peer, msg) {
    addStyle();
    if (s) return tell(peer, { a: 'no', id: msg.id, busy: 1 });
    let dlg = document.getElementById('dlg-watch-ask');
    if (!dlg) {
      dlg = document.createElement('dialog');
      dlg.id = 'dlg-watch-ask';
      dlg.className = 'watch-ask-dlg';
      dlg.setAttribute('aria-labelledby', 'watch-ask-title');
      dlg.innerHTML = '<h3 id="watch-ask-title"></h3><p class="w-file"></p><p class="muted small w-note"></p><div class="row"><button type="button" class="btn ghost" data-act="no"></button><button type="button" class="btn" data-act="yes"></button></div>';
      document.body.appendChild(dlg);
    }
    $('h3', dlg).textContent = t('{name} wants to watch together', { name: peer.info.name });
    $('.w-file', dlg).textContent = `${msg.kind === 'audio' ? '🎵' : '🎬'} ${String(msg.name || '').slice(0, 200)} · ${formatSize(Number(msg.size) || 0)}`;
    $('.w-note', dlg).textContent = t('It is sent to this device first, then you both play, pause and jump at the same time.');
    $('[data-act=no]', dlg).textContent = t('Not now');
    $('[data-act=yes]', dlg).textContent = t('Watch');
    dlg.onclick = (e) => {
      const act = e.target.closest('[data-act]')?.dataset.act;
      if (!act) return;
      dlg.close();
      if (act === 'no') return tell(peer, { a: 'no', id: msg.id });
      if (s) return tell(peer, { a: 'no', id: msg.id, busy: 1 });
      asks.set(msg.id, { peerId: peer.info.id, name: String(msg.name || ''), size: Number(msg.size) || 0, at: Date.now() });
      s = { id: msg.id, peer, host: false, file: null, ready: false };
      openPlayer();
      wait(t('Getting the file from {name}…', { name: peer.info.name }));
      tell(peer, { a: 'yes', id: msg.id });
    };
    dlg.oncancel = () => tell(peer, { a: 'no', id: msg.id });
    chime();
    dlg.showModal();
  }
  // The transfer of the file this device said yes to (app.js asks before showing "Accept files?")
  function wanted(peerId, want, files) {
    if (typeof want !== 'string' || !want.startsWith('wt')) return false;
    const a = asks.get(want.slice(2));
    return !!a && a.peerId === peerId && Date.now() - a.at < 6 * 3600000 && Array.isArray(files) && files.length === 1 && files[0].size === a.size;
  }
  function received(peer, files, want) {
    const id = want.slice(2);
    asks.delete(id);
    const f = files[0];
    if (!s || s.id !== id || !f || !f.blob) return;
    s.file = new File([f.blob], f.name.split('/').pop(), { type: f.mime || f.blob.type || '' });
    s.rx = f;
    load();
    s.ready = true;
    wait('');
    tell(peer, { a: 'ready', id });
    toast(t('Ready. Press play on either device.'));
  }

  // ---- The player ----
  function openPlayer() {
    let dlg = document.getElementById('dlg-watch');
    if (!dlg) {
      dlg = document.createElement('dialog');
      dlg.id = 'dlg-watch';
      dlg.className = 'watch-dialog';
      dlg.setAttribute('aria-labelledby', 'watch-title');
      dlg.innerHTML = `<div class="w-head"><div><b id="watch-title"></b><small class="w-state"></small></div>
        <button type="button" class="btn ghost small" data-act="save" hidden></button>
        <button type="button" class="icon-btn" data-act="close"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M18 6 6 18M6 6l12 12"/></svg></button></div>
        <div class="w-stage"><div class="w-wait" role="status"></div></div>
        <div class="w-emos" role="group">${EMOS.map((e) => `<button type="button" data-emo="${e}">${e}</button>`).join('')}</div>`;
      document.body.appendChild(dlg);
    }
    s.dlg = dlg;
    $('#watch-title', dlg).textContent = t('Watch together with {name}', { name: s.peer.info.name });
    $('.w-state', dlg).textContent = '';
    $('[data-act=close]', dlg).title = t('Close');
    $('[data-act=close]', dlg).setAttribute('aria-label', t('Close'));
    $('.w-emos', dlg).setAttribute('aria-label', t('Reactions'));
    const save = $('[data-act=save]', dlg);
    save.textContent = t('Save');
    save.hidden = true;
    for (const old of dlg.querySelectorAll('.w-stage video, .w-stage .w-audio, .w-float')) old.remove();
    dlg.onclick = (e) => {
      const emo = e.target.closest('[data-emo]')?.dataset.emo;
      if (emo) { float(emo); tell(s?.peer, { a: 'emo', id: s?.id, e: emo }); return; }
      const act = e.target.closest('[data-act]')?.dataset.act;
      if (act === 'close') dlg.close();
      else if (act === 'save' && s?.file) {
        const a = document.createElement('a');
        a.href = s.url;
        a.download = s.file.name;
        document.body.appendChild(a);
        a.click();
        a.remove();
      }
    };
    dlg.onclose = () => { if (s && s.dlg === dlg) close(true); };
    if (s.host) load();
    if (!dlg.open) dlg.showModal();
  }
  function load() {
    const stage = $('.w-stage', s.dlg);
    s.url = URL.createObjectURL(s.file);
    let el;
    if (kindOf(s.file) === 'audio') {
      const box = document.createElement('div');
      box.className = 'w-audio';
      box.innerHTML = '<div class="w-note" aria-hidden="true">🎵</div><b></b>';
      $('b', box).textContent = s.file.name;
      el = document.createElement('audio');
      box.appendChild(el);
      stage.prepend(box);
    } else {
      el = document.createElement('video');
      el.playsInline = true;
      stage.prepend(el);
    }
    el.controls = true;
    el.preload = 'auto';
    el.src = s.url;
    s.el = el;
    s.quiet = 0;
    const send = () => {
      if (!s || !s.ready || Date.now() < s.quiet) return;
      tell(s.peer, { a: 'st', id: s.id, p: !el.paused, ct: Math.round(el.currentTime * 100) / 100, r: el.playbackRate });
    };
    el.addEventListener('play', send);
    el.addEventListener('pause', send);
    el.addEventListener('seeked', send);
    el.addEventListener('ratechange', send);
    $('[data-act=save]', s.dlg).hidden = s.host;
    // The starter keeps both in step while it plays
    clearInterval(s.tick);
    if (s.host) s.tick = setInterval(() => { if (s && s.ready && !el.paused) tell(s.peer, { a: 'tick', id: s.id, ct: el.currentTime }); }, 4000);
  }
  function wait(text) {
    const w = $('.w-wait', s.dlg);
    w.textContent = text;
    w.hidden = !text;
  }
  function float(e) {
    if (!s) return;
    const f = document.createElement('span');
    f.className = 'w-float';
    f.textContent = e;
    f.style.left = `${10 + Math.random() * 75}%`;
    $('.w-stage', s.dlg).appendChild(f);
    setTimeout(() => f.remove(), 2600);
  }
  // What the other device did: the same here, without telling it back
  async function apply(msg) {
    const el = s?.el;
    if (!el) return;
    s.quiet = Date.now() + 700;
    const ct = Number(msg.ct);
    const r = Number(msg.r);
    if (r >= 0.25 && r <= 4 && el.playbackRate !== r) el.playbackRate = r;
    if (Number.isFinite(ct) && Math.abs(el.currentTime - ct) > 0.6) el.currentTime = Math.max(0, ct);
    if (msg.p && el.paused) {
      try { await el.play(); } catch { $('.w-state', s.dlg).textContent = t('{name} pressed play. Tap play here to join.', { name: s.peer.info.name }); }
    } else if (!msg.p && !el.paused) el.pause();
    if (msg.p) $('.w-state', s.dlg).textContent = '';
  }
  function close(tellIt) {
    const was = s;
    if (!was) return;
    s = null;
    clearInterval(was.tick);
    try { was.el?.pause(); } catch {}
    if (was.url) setTimeout(() => URL.revokeObjectURL(was.url), 1000);
    asks.delete(was.id);
    if (tellIt) tell(was.peer, { a: 'bye', id: was.id });
    if (was.dlg?.open) was.dlg.close();
  }

  function onMsg(peer, msg) {
    if (msg.a === 'ask') return typeof msg.id === 'string' && /^[0-9a-f]{8,24}$/.test(msg.id) ? ask(peer, msg) : undefined;
    if (!s || s.id !== msg.id || s.peer.info.id !== peer.info.id) return;
    if (msg.a === 'no') {
      toast(msg.busy ? t('{name} is busy right now', { name: peer.info.name }) : t('{name} declined', { name: peer.info.name }));
      return close(false);
    }
    if (msg.a === 'yes' && s.host) {
      wait(t('Sending it to {name}…', { name: peer.info.name }));
      peer.sendFiles([s.file], { want: 'wt' + s.id });
      return;
    }
    if (msg.a === 'ready' && s.host) {
      s.ready = true;
      wait('');
      return toast(t('{name} is ready. Press play.', { name: peer.info.name }));
    }
    if (msg.a === 'st' && s.ready) return apply(msg);
    if (msg.a === 'tick' && s.ready && !s.host && s.el && !s.el.paused && Math.abs(s.el.currentTime - Number(msg.ct)) > 1) {
      s.quiet = Date.now() + 700;
      s.el.currentTime = Number(msg.ct) + 0.15;
      return;
    }
    if (msg.a === 'emo' && EMOS.includes(msg.e)) return float(msg.e);
    if (msg.a === 'bye') {
      toast(t('{name} left Watch together', { name: peer.info.name }), 4000);
      close(false);
    }
  }
  window.addEventListener('omnibeam-peer-left', () => { if (s && !here(s.peer)) { toast(t('{name} left Watch together', { name: s.peer.info.name }), 4000); close(false); } });

  window.Watch = { start, onMsg, wanted, received, get open() { return !!s; } };
})();
