// OmniBeam: walkie-talkie between two paired devices (2026-11-29), loaded by app.js when it is first used (a chat's
// ⋮ -> Walkie-talkie: hold the big button and talk) or when the other device starts talking. While the button is
// held, the microphone's sound goes live to the other device, which plays it at once: no call to answer, nothing
// recorded or kept. Each direction is its own small WebRTC connection that only sends sound (set up through the
// server's usual signalling, signal {wt: …}, like calls); it stays ready for a minute after letting go, so the next
// press talks at once, then it closes and the microphone is let go.
//   {t:'sdp', sid, sdp} {t:'ice', sid, c}  setting it up (the talking device makes the offer)
//   {t:'talk', sid, on}                    the button is held (on) or let go
//   {t:'bye', sid}                         closed
//   {t:'no', sid}                          the other device only takes walkie-talkie from paired devices
// Only paired devices can talk this way (sound that plays by itself must never come from a stranger in a room).
'use strict';
(function () {
  const sig = (to, data) => wsSend({ type: 'signal', to, data: { wt: data } });
  const IDLE_MS = 60000;
  const out = new Map(); // peer id -> { sid, pc, stream, ready, talking, idle, pending }
  const inc = new Map(); // peer id -> { sid, pc, audio, hearing, pending, until }
  let pressed = null;    // the peer id the button is held for
  const changed = () => window.dispatchEvent(new Event('omnibeam-walkie'));
  const pairedPeer = (id) => { const p = peers.get(id); return p && p.pairSecret ? p : null; };

  // A short click at the start and end of talking, like a walkie-talkie (made here, quiet)
  function click(up) {
    try {
      if (typeof Quiet !== 'undefined' && Quiet.now()) return;
      const ctx = window.__wtCtx || (window.__wtCtx = new (window.AudioContext || window.webkitAudioContext)());
      if (ctx.state === 'suspended') ctx.resume().catch(() => {});
      const now = ctx.currentTime;
      const o = ctx.createOscillator();
      const g = ctx.createGain();
      o.frequency.value = up ? 1320 : 880;
      g.gain.setValueAtTime(0.0001, now);
      g.gain.exponentialRampToValueAtTime(0.12, now + 0.01);
      g.gain.exponentialRampToValueAtTime(0.0001, now + 0.09);
      o.connect(g).connect(ctx.destination);
      o.start(now);
      o.stop(now + 0.1);
    } catch {}
  }

  // ---- Talking ----
  async function press(peer) {
    const id = peer.info.id;
    if (!pairedPeer(id)) return toast(t('Walkie-talkie works with paired devices. Pair this device first.'), 5000);
    if (inc.get(id)?.hearing) return;
    pressed = id;
    let L = out.get(id);
    clearTimeout(L?.idle);
    if (!L) {
      L = { sid: randomHex(8), pending: [], ready: false, talking: false, starting: true };
      out.set(id, L);
      changed();
      try {
        L.stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } });
      } catch {
        out.delete(id);
        pressed = null;
        changed();
        return toast(t('Allow the microphone to use the walkie-talkie'), 5000);
      }
      if (out.get(id) !== L) { L.stream.getTracks().forEach((tr) => tr.stop()); return; }
      const tr = L.stream.getAudioTracks()[0];
      tr.enabled = false;
      const pc = new RTCPeerConnection(RTC_CONFIG);
      L.pc = pc;
      pc.addTransceiver(tr, { direction: 'sendonly', streams: [L.stream] });
      pc.onicecandidate = (e) => { if (e.candidate && out.get(id) === L) sig(id, { t: 'ice', sid: L.sid, c: e.candidate }); };
      pc.onconnectionstatechange = () => {
        if (out.get(id) !== L) return;
        if (pc.connectionState === 'connected') { L.ready = true; L.starting = false; if (pressed === id) talk(id, true); changed(); }
        if (pc.connectionState === 'failed' || pc.connectionState === 'closed') { closeOut(id, false); toast(t('Could not reach {name}', { name: peer.info.name })); }
      };
      try {
        await pc.setLocalDescription(await pc.createOffer());
        sig(id, { t: 'sdp', sid: L.sid, sdp: pc.localDescription });
      } catch { closeOut(id, true); return; }
      // No answer within 15 s
      setTimeout(() => { if (out.get(id) === L && !L.ready) { closeOut(id, true); toast(t('Could not reach {name}', { name: peer.info.name })); } }, 15000);
      return;
    }
    if (L.ready) talk(id, true);
  }
  function talk(id, on) {
    const L = out.get(id);
    if (!L?.ready) return;
    if (L.talking === on) return;
    L.talking = on;
    for (const tr of L.stream.getAudioTracks()) tr.enabled = on;
    sig(id, { t: 'talk', sid: L.sid, on });
    click(on);
    if (on) navigator.vibrate?.(20);
    clearTimeout(L.idle);
    if (!on) L.idle = setTimeout(() => closeOut(id, true), IDLE_MS);
    changed();
  }
  // Let go of the button (also when the chat closes)
  function release() {
    const id = pressed;
    pressed = null;
    if (!id) return;
    const L = out.get(id);
    if (!L) return;
    if (L.ready) talk(id, false);
    else { clearTimeout(L.idle); L.idle = setTimeout(() => closeOut(id, true), IDLE_MS); }
    changed();
  }
  function closeOut(id, tell) {
    const L = out.get(id);
    if (!L) return;
    out.delete(id);
    if (pressed === id) pressed = null;
    clearTimeout(L.idle);
    if (tell) sig(id, { t: 'bye', sid: L.sid });
    try { L.pc?.close(); } catch {}
    L.stream?.getTracks().forEach((tr) => tr.stop());
    changed();
  }

  // ---- Hearing ----
  function closeIn(id) {
    const R = inc.get(id);
    if (!R) return;
    inc.delete(id);
    clearTimeout(R.until);
    try { R.pc.close(); } catch {}
    if (R.audio) { R.audio.srcObject = null; R.audio.remove(); }
    changed();
  }
  async function onSignal(from, d) {
    const sid = typeof d.sid === 'string' && /^[0-9a-f]{8,32}$/.test(d.sid) ? d.sid : '';
    const peer = peers.get(from);
    if (!sid || !peer) return;
    // Answers to what this device sent
    const L = out.get(from);
    if (L && L.sid === sid) {
      if (d.t === 'sdp' && d.sdp?.type === 'answer' && L.pc?.signalingState === 'have-local-offer') {
        try {
          await L.pc.setRemoteDescription(d.sdp);
          for (const x of L.pending.splice(0)) { try { await L.pc.addIceCandidate(x); } catch {} }
        } catch { closeOut(from, true); }
      } else if (d.t === 'ice' && d.c && L.pc) {
        if (!L.pc.remoteDescription) L.pending.push(d.c); else try { await L.pc.addIceCandidate(d.c); } catch {}
      } else if (d.t === 'bye') closeOut(from, false);
      else if (d.t === 'no') { closeOut(from, false); toast(t('Walkie-talkie works with paired devices. Pair this device first.'), 5000); }
      return;
    }
    // What the other device sends
    if (d.t === 'sdp' && d.sdp?.type === 'offer') {
      if (!pairedPeer(from)) return sig(from, { t: 'no', sid });
      closeIn(from);
      const pc = new RTCPeerConnection(RTC_CONFIG);
      const R = { sid, pc, pending: [], hearing: false };
      inc.set(from, R);
      pc.onicecandidate = (e) => { if (e.candidate && inc.get(from) === R) sig(from, { t: 'ice', sid, c: e.candidate }); };
      pc.ontrack = (e) => {
        if (inc.get(from) !== R) return;
        if (!R.audio) {
          R.audio = document.createElement('audio');
          R.audio.autoplay = true;
          R.audio.hidden = true;
          R.audio.className = 'wt-audio';
          document.body.appendChild(R.audio);
        }
        R.audio.srcObject = e.streams[0] || new MediaStream([e.track]);
        R.audio.play().catch(() => {});
      };
      pc.onconnectionstatechange = () => { if (inc.get(from) === R && (pc.connectionState === 'failed' || pc.connectionState === 'closed')) closeIn(from); };
      try {
        await pc.setRemoteDescription(d.sdp);
        await pc.setLocalDescription(await pc.createAnswer());
        sig(from, { t: 'sdp', sid, sdp: pc.localDescription });
        for (const x of R.pending.splice(0)) { try { await pc.addIceCandidate(x); } catch {} }
      } catch { closeIn(from); }
      return;
    }
    const R = inc.get(from);
    if (!R || R.sid !== sid) return;
    if (d.t === 'ice' && d.c) {
      if (!R.pc.remoteDescription) R.pending.push(d.c); else try { await R.pc.addIceCandidate(d.c); } catch {}
    } else if (d.t === 'talk') {
      R.hearing = !!d.on;
      clearTimeout(R.until);
      if (R.hearing) {
        // Never stuck on "talking" if the let-go was lost: 2 minutes at most
        R.until = setTimeout(() => { R.hearing = false; changed(); }, 120000);
        R.audio?.play().catch(() => {});
        click(true);
        if (!window.Chat?.showing?.(peer)) toast('🎙️ ' + t('{name} is talking…', { name: peer.info.name }), 3500);
      } else click(false);
      changed();
    } else if (d.t === 'bye') closeIn(from);
  }
  window.addEventListener('omnibeam-peer-left', (e) => { closeOut(e.detail, false); closeIn(e.detail); });
  window.addEventListener('pagehide', () => { for (const id of [...out.keys()]) closeOut(id, true); });

  window.Walkie = {
    press,
    release,
    onSignal,
    state(id) {
      const L = out.get(id), R = inc.get(id);
      return { talking: !!L?.talking || (pressed === id && !!L), starting: !!L && !L.ready && pressed === id, hearing: !!R?.hearing };
    },
  };
})();
