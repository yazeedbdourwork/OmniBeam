// OmniBeam: a computer's sound on a phone (2026-12-11), loaded by app.js when first used.
// The phone works as a wireless speaker or headphones for the computer: a film, music, a call.
//   - On the computer: More… on the phone's card → "Play my sound on it". The browser asks what to share: the whole
//     screen with "Share system audio" ticked (Chrome and Edge on Windows), or one tab with its sound. Only the sound
//     is sent; the picture stays here.
//   - On the phone: More… on the computer's card → "Play its sound here" asks the computer, which shows Start (a
//     browser only lets a page share its sound after a tap there).
// The sound goes over its own WebRTC connection, set up through the server's usual signalling ({snd: …}): direct when
// possible, else through the TURN relay, which only sees encrypted media. Nothing is recorded.
// Messages: computer -> phone {t:'ask', sid, name, want}; phone -> {t:'yes'|'no'|'busy', sid}; the computer makes the
// offer ({t:'sdp'}), both swap routes ({t:'ice'}); {t:'stop'} from either side ends it. Phone -> computer
// {t:'want', sid, name} asks the computer to start; its ask then carries that sid in `want`, so it is taken at once.
// It uses app.js's helpers ($, t, toast, peers, me, wsSend, RTC_CONFIG, keepAwake, chime, notify…) directly.
'use strict';
(function () {
  const STYLE = `
.snd-bar { position: fixed; left: 50%; bottom: 16px; transform: translateX(-50%); z-index: 60; display: flex; gap: 10px; align-items: center; flex-wrap: wrap; justify-content: center;
  background: var(--card, #fff); color: inherit; border-radius: 16px; padding: 10px 14px; box-shadow: 0 8px 30px rgba(0, 0, 0, .25); max-width: calc(100vw - 24px); }
.snd-bar input[type=range] { width: 120px; }
.snd-dialog { width: min(420px, 100vw); max-width: 100vw; text-align: center; }
.snd-dialog .row { justify-content: center; flex-wrap: wrap; }
`;
  let styled = false;
  let out = null; // this computer's sound going to a phone: { to, sid, name, stream, pc, state }
  let inc = null; // a computer's sound playing here: { from, sid, name, pc, audio }
  const wanted = new Map(); // sid -> peer id: a phone asked this computer to start
  const askedFor = new Set(); // sids this phone asked for (their ask is taken at once)
  const esc = (v) => String(v).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
  const randomId = () => [...crypto.getRandomValues(new Uint8Array(8))].map((b) => b.toString(16).padStart(2, '0')).join('');
  const signal = (to, data) => wsSend({ type: 'signal', to, data: { snd: data } });
  const nameOf = (id) => peers.get(id)?.info.name || t('Another device');
  const stopStream = (s) => s && s.getTracks().forEach((tr) => tr.stop());
  function addStyle() {
    if (styled) return;
    styled = true;
    const s = document.createElement('style');
    s.textContent = STYLE;
    document.head.appendChild(s);
  }
  function newPc(to, sid, onState) {
    const pc = new RTCPeerConnection(RTC_CONFIG);
    pc.onicecandidate = (e) => { if (e.candidate) signal(to, { t: 'ice', sid, c: e.candidate }); };
    pc.onconnectionstatechange = () => onState(pc.connectionState);
    return pc;
  }
  async function addIce(entry, c) {
    if (!entry?.pc) return;
    if (!entry.pc.remoteDescription) { (entry.pending ||= []).push(c); return; }
    try { await entry.pc.addIceCandidate(c); } catch {}
  }
  async function flushIce(entry) {
    for (const c of entry.pending || []) { try { await entry.pc.addIceCandidate(c); } catch {} }
    entry.pending = [];
  }

  // ---------- The computer: its sound goes out ----------
  async function start(peer, want = '') {
    if (!navigator.mediaDevices?.getDisplayMedia) return toast(t('This browser can\'t share its sound. Try Chrome or Edge on a computer.'));
    if (out) stopOut(true);
    let stream;
    try {
      stream = await navigator.mediaDevices.getDisplayMedia({ video: true, audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false }, systemAudio: 'include' });
    } catch {
      return toast(t('Sharing the sound was cancelled'));
    }
    const track = stream.getAudioTracks()[0];
    if (!track) {
      stopStream(stream);
      return toast(t('No sound was shared. Choose the entire screen and turn on "Share system audio" (or choose a tab and share its audio).'), 8000);
    }
    // Only the sound is sent: the picture isn't needed (it is stopped where the browser allows it)
    for (const v of stream.getVideoTracks()) { try { v.enabled = false; } catch {} }
    if (!peers.has(peer.info.id)) { stopStream(stream); return toast(t('{name} is no longer available', { name: peer.info.name })); }
    const sid = want || randomId();
    out = { to: peer.info.id, sid, name: peer.info.name, stream, pc: null, state: 'asking' };
    track.addEventListener('ended', () => stopOut(true));
    signal(peer.info.id, { t: 'ask', sid, name: me.name, ...(want ? { want } : {}) });
    keepAwake('speaker', true);
    wsSend({ type: 'stat', kind: 'speaker' });
    bar();
    setTimeout(() => { if (out && out.sid === sid && out.state === 'asking') { stopOut(true); toast(t('{name} didn\'t answer', { name: peer.info.name })); } }, 60000);
  }
  async function connectOut() {
    const o = out;
    o.state = 'connecting';
    bar();
    o.pc = newPc(o.to, o.sid, (st) => {
      if (out !== o) return;
      if (st === 'connected') { o.state = 'on'; bar(); }
      if (st === 'failed') { stopOut(true); toast(t('Could not connect to {name}', { name: o.name })); }
    });
    o.pc.addTrack(o.stream.getAudioTracks()[0], o.stream);
    // Music, not a voice: a higher bitrate and stereo where the browser allows it
    try {
      const offer = await o.pc.createOffer();
      offer.sdp = offer.sdp.replace(/(a=fmtp:\d+ .*minptime=\d+;useinbandfec=1)/g, '$1;stereo=1;maxaveragebitrate=192000');
      await o.pc.setLocalDescription(offer);
      signal(o.to, { t: 'sdp', sid: o.sid, sdp: o.pc.localDescription });
    } catch {
      stopOut(true);
    }
  }
  function stopOut(tell) {
    if (!out) return;
    const o = out;
    out = null;
    if (tell) signal(o.to, { t: 'stop', sid: o.sid });
    try { o.pc?.close(); } catch {}
    stopStream(o.stream);
    keepAwake('speaker', false);
    bar();
  }

  // ---------- The phone: a computer's sound plays here ----------
  function ask(peer) {
    const sid = randomId();
    askedFor.add(sid);
    signal(peer.info.id, { t: 'want', sid, name: me.name });
    toast(t('Asking {name} to share its sound… Tap Start on it.', { name: peer.info.name }), 6000);
  }
  function answer(from, sid, name) {
    const dlg = dialog('dlg-snd-ask');
    $('h3', dlg).textContent = t('Play {name}\'s sound here?', { name });
    $('p', dlg).textContent = t('This device plays the sound of {name} live, like a speaker or headphones. Nothing is recorded.', { name });
    $('[data-act=no]', dlg).textContent = t('No thanks');
    $('[data-act=yes]', dlg).textContent = t('Play it here');
    return new Promise((resolve) => {
      const timer = setTimeout(() => { dlg.onclose = null; if (dlg.open) dlg.close(); resolve(false); }, 55000);
      dlg.onclick = (e) => {
        const act = e.target.closest('[data-act]')?.dataset.act;
        if (!act) return;
        clearTimeout(timer);
        dlg.onclose = null;
        dlg.close();
        resolve(act === 'yes');
      };
      dlg.onclose = () => { clearTimeout(timer); resolve(false); };
      dlg.showModal();
      chime();
      notify(t('Play {name}\'s sound here?', { name }), t('Open OmniBeam to play it.'));
    });
  }
  function dialog(id) {
    addStyle();
    let dlg = document.getElementById(id);
    if (dlg) return dlg;
    dlg = document.createElement('dialog');
    dlg.id = id;
    dlg.className = 'snd-dialog';
    dlg.innerHTML = '<h3></h3><p class="muted"></p><div class="row"><button type="button" class="btn ghost" data-act="no"></button><button type="button" class="btn" data-act="yes"></button></div>';
    document.body.appendChild(dlg);
    return dlg;
  }
  function stopIn(tell) {
    if (!inc) return;
    const i = inc;
    inc = null;
    if (tell) signal(i.from, { t: 'stop', sid: i.sid });
    try { i.pc?.close(); } catch {}
    if (i.audio) { i.audio.srcObject = null; i.audio.remove(); }
    keepAwake('speaker-in', false);
    try { if (navigator.mediaSession?.metadata?.artist === 'OmniBeam speaker') navigator.mediaSession.metadata = null; } catch {}
    bar();
  }

  // ---------- The bar at the bottom while sound goes out or plays here ----------
  function bar() {
    addStyle();
    let el = document.getElementById('snd-bar');
    if (!out && !inc) { el?.remove(); return; }
    if (!el) {
      el = document.createElement('div');
      el.id = 'snd-bar';
      el.className = 'snd-bar';
      el.setAttribute('role', 'status');
      document.body.appendChild(el);
    }
    if (out) {
      const what = out.state === 'on' ? t('Your sound plays on {name}', { name: out.name })
        : out.state === 'asking' ? t('Waiting for {name} to accept…', { name: out.name }) : t('Connecting…');
      el.innerHTML = `<span>🔊 ${esc(what)}</span><button type="button" class="btn small" data-snd="stop">${esc(t('Stop'))}</button>`;
    } else {
      el.innerHTML = `<span>🔊 ${esc(t('Sound from {name}', { name: inc.name }))}</span>`
        + `<input type="range" min="0" max="100" value="${Math.round((inc.audio?.volume ?? 1) * 100)}" aria-label="${esc(t('Volume'))}">`
        + `<button type="button" class="btn ghost small" data-snd="tap" hidden>${esc(t('Turn on sound'))}</button>`
        + `<button type="button" class="btn small" data-snd="stop">${esc(t('Stop'))}</button>`;
      $('input', el).oninput = (e) => { if (inc?.audio) inc.audio.volume = Number(e.target.value) / 100; };
      if (inc.blocked) $('[data-snd=tap]', el).hidden = false;
    }
    el.onclick = (e) => {
      const a = e.target.closest('[data-snd]')?.dataset.snd;
      if (a === 'stop') { if (out) stopOut(true); else stopIn(true); }
      if (a === 'tap' && inc?.audio) { inc.audio.play().then(() => { inc.blocked = false; bar(); }).catch(() => {}); }
    };
  }

  // ---------- Signals ----------
  async function onSignal(from, d) {
    const sid = typeof d?.sid === 'string' ? d.sid.slice(0, 32) : '';
    if (!sid || !peers.has(from)) return;
    // The computer: a phone asks for its sound (Start needs a tap here)
    if (d.t === 'want') {
      if (isPhone || IS_TV) return signal(from, { t: 'no', sid });
      const name = nameOf(from);
      wanted.set(sid, from);
      const dlg = dialog('dlg-snd-want');
      $('h3', dlg).textContent = t('{name} wants to play this computer\'s sound', { name });
      $('p', dlg).textContent = t('Tap Start, then choose the entire screen and turn on "Share system audio" (or choose a tab with its audio). Only the sound is sent.');
      $('[data-act=no]', dlg).textContent = t('No thanks');
      $('[data-act=yes]', dlg).textContent = t('Start');
      dlg.onclick = (e) => {
        const act = e.target.closest('[data-act]')?.dataset.act;
        if (!act) return;
        dlg.close();
        const peer = peers.get(from);
        if (act === 'yes' && peer) start(peer, sid);
        else signal(from, { t: 'no', sid });
      };
      if (!dlg.open) dlg.showModal();
      chime();
      return;
    }
    // The phone: the computer offers its sound
    if (d.t === 'ask') {
      if (inc) return signal(from, { t: 'busy', sid });
      const name = nameOf(from);
      const auto = typeof d.want === 'string' && askedFor.delete(d.want);
      inc = { from, sid, name, pc: null, audio: null };
      if (!auto && !(await answer(from, sid, name))) { inc = null; return signal(from, { t: 'no', sid }); }
      if (!inc || inc.sid !== sid) return;
      const i = inc;
      i.audio = document.createElement('audio');
      i.audio.autoplay = true;
      i.audio.hidden = true;
      document.body.appendChild(i.audio);
      i.pc = newPc(from, sid, (st) => {
        if (inc !== i) return;
        if (st === 'failed') { stopIn(false); toast(t('Could not connect to {name}', { name })); }
      });
      i.pc.ontrack = (e) => {
        if (inc !== i) return;
        i.audio.srcObject = e.streams[0] || new MediaStream([e.track]);
        i.audio.play().catch(() => { i.blocked = true; bar(); });
        try { navigator.mediaSession.metadata = new MediaMetadata({ title: t('Sound from {name}', { name }), artist: 'OmniBeam speaker' }); } catch {}
      };
      keepAwake('speaker-in', true);
      bar();
      return signal(from, { t: 'yes', sid });
    }
    if (out && out.to === from && out.sid === sid) {
      if (d.t === 'yes') return connectOut();
      if (d.t === 'no' || d.t === 'busy') { const n = out.name; stopOut(false); return toast(d.t === 'busy' ? t('{name} is busy', { name: n }) : t('{name} declined', { name: n })); }
      if (d.t === 'sdp' && d.sdp?.type === 'answer') { try { await out.pc.setRemoteDescription(d.sdp); await flushIce(out); } catch { stopOut(true); } return; }
      if (d.t === 'ice' && d.c) return addIce(out, d.c);
      if (d.t === 'stop') { const n = out.name; stopOut(false); return toast(t('{name} stopped playing your sound', { name: n })); }
    }
    if (inc && inc.from === from && inc.sid === sid) {
      if (d.t === 'sdp' && d.sdp?.type === 'offer' && inc.pc) {
        const i = inc;
        try {
          await i.pc.setRemoteDescription(d.sdp);
          await flushIce(i);
          await i.pc.setLocalDescription(await i.pc.createAnswer());
          signal(from, { t: 'sdp', sid, sdp: i.pc.localDescription });
        } catch { stopIn(true); }
        return;
      }
      if (d.t === 'ice' && d.c) return addIce(inc, d.c);
      if (d.t === 'stop') { const n = inc.name; stopIn(false); return toast(t('{name} stopped sharing its sound', { name: n })); }
    }
    // A phone that asked was told no
    if (d.t === 'no' && askedFor.delete(sid)) toast(t('{name} declined', { name: nameOf(from) }));
  }
  // A device went away
  function gone(id) {
    if (out?.to === id) stopOut(false);
    if (inc?.from === id) stopIn(false);
  }

  window.Speaker = { start, ask, onSignal, gone, state: () => ({ out: out ? out.state : '', inc: inc ? inc.name : '' }) };
})();
