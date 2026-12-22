// OmniBeam: voice messages in a chat (the one with a device, chat.js, and the group chat of a room, group.js).
// Loaded with the chat. The microphone button of the message box records: hold it and let go to send (slide to
// the side to throw it away), or tap it once to record hands-free, then tap Send or the bin. A voice message travels
// inside the chat's own encrypted connection like a text message (Peer.sendVoice in app.js), arrives without asking,
// and plays right in its bubble: play and pause, tap the bars to jump, 1× / 1.5× / 2×. Each device keeps its own
// copy (VoiceStore in app.js), with the chat's messages; nothing is kept on the server.
// Voice message to text (2026-11-29): with "Voice messages with text" on (the chat's ⋮ menu), the browser's own speech
// recognition (Chrome, Edge, Safari) writes the words down while recording, and they go with the message: "Show
// text" under its player, on both devices. The browser's speech service does the listening (on Chrome, Google's), so
// it is off until turned on. Messages recorded without it have no text, but any voice message (sent or received) can
// be turned into text on this device with "Turn into text" (aiBox, 2026-12-18: Whisper from ai.js, nothing uploaded).
// Voice effects (2026-12-22): the recording bar's effect button (tap to record hands-free) changes the voice while it
// records: deep, high, robot, echo or old radio, done by the browser's own sound engine (Web Audio) on this device; the
// other device gets the changed voice. The choice is kept for the next message (omnibeam-vm-fx). Where the sound
// engine can't start, the voice is recorded as it is.
// It uses app.js's helpers ($, t, toast, keepAwake, VoiceStore…) directly.
'use strict';
(function () {
  const MAX_MS = 5 * 60 * 1000; // five minutes at most, a few MB
  const MIN_MS = 600;
  // AAC in MP4 plays everywhere (iPhone too); Chromium without it records Opus in WebM, Firefox Opus in Ogg
  const TYPES = ['audio/mp4;codecs=mp4a.40.2', 'audio/mp4', 'audio/webm;codecs=opus', 'audio/webm', 'audio/ogg;codecs=opus'];
  const RATE_KEY = 'omnibeam-vm-rate';
  const RATES = [1, 1.5, 2];
  const BARS = 28;
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
  const clock = (ms) => {
    const s = Math.max(0, Math.round(ms / 1000));
    return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
  };
  const can = () => !!window.MediaRecorder && !!navigator.mediaDevices?.getUserMedia;
  const TEXT_KEY = 'omnibeam-vm-text';
  const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  const canText = () => !!SR && can();
  const textOn = () => { try { return canText() && localStorage.getItem(TEXT_KEY) === '1'; } catch { return false; } };
  const setText = (on) => { try { localStorage.setItem(TEXT_KEY, on ? '1' : '0'); } catch {} };
  // The language to listen in: the page's (Settings, Language), as the browser names it
  const SR_LANG = { en: 'en-US', ar: 'ar-SA', es: 'es-ES', fr: 'fr-FR', de: 'de-DE', tr: 'tr-TR', pt: 'pt-BR', it: 'it-IT', ru: 'ru-RU', ja: 'ja-JP', zh: 'zh-CN', ko: 'ko-KR', id: 'id-ID', hi: 'hi-IN', ur: 'ur-PK', fa: 'fa-IR', bn: 'bn-BD', vi: 'vi-VN', th: 'th-TH', pl: 'pl-PL' };
  function listen() {
    if (!textOn()) return null;
    const st = { words: [], part: '', rec: null, alive: true };
    try {
      const r = new SR();
      r.lang = SR_LANG[(document.documentElement.lang || 'en').slice(0, 2)] || navigator.language || 'en-US';
      r.continuous = true;
      r.interimResults = true;
      r.onresult = (e) => {
        st.part = '';
        for (let i = e.resultIndex; i < e.results.length; i++) {
          const x = e.results[i];
          if (x.isFinal) st.words.push(x[0].transcript.trim());
          else st.part += x[0].transcript;
        }
      };
      // Some browsers stop listening after a pause: start again while still recording
      r.onend = () => { if (st.alive) { try { r.start(); } catch {} } };
      r.onerror = (e) => { if (e.error === 'not-allowed' || e.error === 'service-not-allowed') st.alive = false; };
      r.start();
      st.rec = r;
    } catch { return null; }
    return st;
  }
  function stopListening(st) {
    if (!st) return '';
    st.alive = false;
    try { st.rec?.stop(); } catch {}
    return [...st.words, st.part.trim()].filter(Boolean).join(' ').replace(/\s+/g, ' ').trim();
  }
  // "Show text" under a voice message's player
  function textBox(tx) {
    const d = document.createElement('details');
    d.className = 'vm-tx';
    d.innerHTML = '<summary></summary><p></p>';
    d.firstChild.textContent = t('Show text');
    d.lastChild.textContent = tx;
    d.onclick = (e) => e.stopPropagation();
    return d;
  }
  // "Turn into text" under a voice message that came without words (2026-12-18): Whisper (ai.js) listens on this
  // device, nothing is uploaded; the words are kept on this device (AI_KEY) so it is done once per message
  const AI_KEY = 'omnibeam-vm-ai';
  const aiTexts = () => { try { return JSON.parse(localStorage.getItem(AI_KEY)) || {}; } catch { return {}; } };
  function aiBox(id, load) {
    const done = aiTexts()[id];
    if (done) { const d = textBox(done); d.classList.add('ai'); return d; }
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'vm-ai';
    b.textContent = t('Turn into text');
    b.onclick = async (e) => {
      e.stopPropagation();
      if (b.disabled) return;
      b.disabled = true;
      const say = (s) => { b.textContent = s; };
      try {
        say(t('Listening…'));
        if (!window.Ai) await loadScript('/ai.js?v=8');
        const blob = await load();
        if (!blob) throw new Error(t('This voice message is no longer on this device.'));
        const r = await window.Ai.subtitles(blob, { size: 'base' }, () => say(t('Listening…')), (p) => { if (p?.status === 'progress' && p.total) say(t('Downloading the AI… {n}%', { n: Math.round(p.loaded / p.total * 100) })); });
        const text = String(r.text || '').trim() || t('No speech was heard in this recording.');
        const all = aiTexts();
        all[id] = text.slice(0, 4000);
        const keys = Object.keys(all);
        for (const k of keys.slice(0, Math.max(0, keys.length - 300))) delete all[k];
        try { localStorage.setItem(AI_KEY, JSON.stringify(all)); } catch {}
        const d = textBox(text);
        d.classList.add('ai');
        d.open = true;
        b.replaceWith(d);
        try { wsSend({ type: 'stat', kind: 'vmaitext' }); } catch {}
      } catch (err) {
        console.warn('Voice text', err);
        b.disabled = false;
        say(t('Turn into text'));
        toast(err?.message || t('Something went wrong. Try again.'));
      }
    };
    return b;
  }
  const STYLE = `
.vm { display: flex; align-items: center; gap: 8px; min-width: min(240px, 62vw); padding: 2px 0; }
.vm-play { flex: none; width: 38px; height: 38px; border-radius: 50%; border: 0; display: flex; align-items: center; justify-content: center; cursor: pointer; background: var(--accent, #6c5ce7); color: #fff; }
.bubble.out .vm-play { background: rgba(255,255,255,.25); }
.vm-play svg { width: 18px; height: 18px; fill: currentColor; }
.vm-bars { flex: 1; display: flex; align-items: center; gap: 2px; height: 30px; cursor: pointer; min-width: 0; touch-action: none; }
.vm-bars i { flex: 1; min-width: 2px; max-width: 4px; border-radius: 2px; background: currentColor; opacity: .3; }
.vm-bars i.on { opacity: .95; }
.bubble.voice .vm { padding-inline-end: 12px; }
.vm-side { flex: none; display: flex; flex-direction: column; align-items: flex-end; gap: 2px; font-size: 12px; font-variant-numeric: tabular-nums; }
.vm-rate { border: 0; border-radius: 999px; padding: 1px 7px; font: inherit; font-size: 11px; font-weight: 700; cursor: pointer; background: rgba(127,127,127,.2); color: inherit; }
.vm-rec { position: absolute; top: 0; right: 0; bottom: 0; left: 0; z-index: 3; display: flex; align-items: center; gap: 10px; padding: 0 10px; }
.vm-rec.hold { padding-inline-end: 64px; }
.vm-busy > :not(.vm-rec):not(.holding) { visibility: hidden; }
.vm-rec[hidden] { display: none; }
.vm-tx { margin: 2px 0 0; font-size: 13.5px; }
.vm-tx summary { cursor: pointer; font-size: 12.5px; font-weight: 600; opacity: .85; }
.vm-ai { display: block; margin: 2px 0 0; padding: 0; border: 0; background: none; color: inherit; font: inherit; font-size: 12.5px; font-weight: 600; opacity: .85; cursor: pointer; text-decoration: underline dotted; }
.vm-ai:disabled { cursor: default; text-decoration: none; }
.vm-tx p { margin: 4px 0 0; white-space: pre-wrap; overflow-wrap: anywhere; unicode-bidi: plaintext; }
.vm-rec .dot { width: 10px; height: 10px; border-radius: 50%; background: #e53935; animation: vm-blink 1s infinite; flex: none; }
@keyframes vm-blink { 50% { opacity: .25; } }
.vm-rec .vm-t { font-variant-numeric: tabular-nums; font-weight: 700; min-width: 40px; }
.vm-rec .vm-hint { flex: 1; min-width: 0; font-size: 13px; opacity: .75; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.vm-rec .vm-bin, .vm-rec .vm-go { flex: none; width: 40px; height: 40px; border-radius: 50%; border: 0; display: flex; align-items: center; justify-content: center; cursor: pointer; }
.vm-rec .vm-bin { background: rgba(229,57,53,.12); color: #e53935; }
.vm-rec .vm-go { background: var(--accent, #6c5ce7); color: #fff; }
.vm-rec .vm-bin svg, .vm-rec .vm-go svg { width: 20px; height: 20px; fill: none; stroke: currentColor; stroke-width: 2; }
.vm-rec .vm-bin[hidden], .vm-rec .vm-go[hidden], .vm-rec .vm-fx[hidden] { display: none; }
.vm-rec .vm-fx { flex: none; border: 0; border-radius: 999px; padding: 7px 11px; background: rgba(127,127,127,.16); color: inherit; font: inherit; font-size: 13px; font-weight: 700; cursor: pointer; white-space: nowrap; }
.vm-rec .vm-fx.on { background: var(--accent, #6c5ce7); color: #fff; }
.vm-rec.away .vm-hint { color: #e53935; opacity: 1; }
[data-act=voice].holding { position: relative; z-index: 4; border-radius: 50%; background: #e53935 !important; color: #fff !important; transform: scale(1.2); }
`;
  let styled = false;
  function addStyle() {
    if (styled) return;
    styled = true;
    const s = document.createElement('style');
    s.textContent = STYLE;
    document.head.appendChild(s);
  }
  const ICON = {
    play: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 4v16l13-8z"/></svg>',
    pause: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 4h4v16H6zM14 4h4v16h-4z"/></svg>',
    bin: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 6h18M8 6V4h8v2M19 6l-1 14H6L5 6"/></svg>',
    send: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M22 2 11 13M22 2l-7 20-4-9-9-4z"/></svg>',
  };

  // ---------- Playing ----------
  // One player for every voice bubble: the chat draws its bubbles again whenever something changes, and the
  // sound must go on meanwhile, so the bubbles only show this player's state (found by data-vid)
  const audio = new Audio();
  audio.preload = 'auto';
  let playing = null; // { id, url, ms }
  let rate = (() => { try { return Number(localStorage.getItem(RATE_KEY)) || 1; } catch { return 1; } })();
  if (!RATES.includes(rate)) rate = 1;
  // Bars of the same voice message always look the same (made from its id)
  function heights(id) {
    let h = 2166136261;
    const out = [];
    for (let i = 0; i < BARS; i++) {
      h ^= (id.charCodeAt(i % id.length) || 7) + i * 31;
      h = Math.imul(h, 16777619) >>> 0;
      out.push(25 + (h % 75));
    }
    return out;
  }
  function paint(id) {
    for (const el of document.querySelectorAll('.vm')) {
      if (el.dataset.vid !== id && !el.classList.contains('vm-on')) continue;
      const on = !!playing && playing.id === el.dataset.vid;
      el.classList.toggle('vm-on', on);
      const btn = $('.vm-play', el);
      const going = on && !audio.paused;
      btn.innerHTML = going ? ICON.pause : ICON.play;
      btn.setAttribute('aria-label', going ? t('Pause') : t('Play'));
      btn.title = btn.getAttribute('aria-label');
      const ms = Number(el.dataset.ms) || 0;
      const dur = on && isFinite(audio.duration) && audio.duration > 0 ? audio.duration * 1000 : ms;
      const at = on ? audio.currentTime * 1000 : 0;
      const frac = on && dur ? Math.min(1, at / dur) : 0;
      el.querySelectorAll('.vm-bars i').forEach((b, i) => b.classList.toggle('on', on && (i + 0.5) / BARS <= frac));
      $('.vm-time', el).textContent = clock(on && at > 0 ? at : ms);
      $('.vm-bars', el).setAttribute('aria-valuenow', String(Math.round(frac * 100)));
    }
  }
  audio.ontimeupdate = () => playing && paint(playing.id);
  audio.onplay = audio.onpause = () => playing && paint(playing.id);
  audio.onended = () => {
    const was = playing;
    stop();
    if (was) paint(was.id);
  };
  function stop() {
    if (!playing) return;
    audio.pause();
    if (playing.url) URL.revokeObjectURL(playing.url);
    playing = null;
    audio.removeAttribute('src');
  }
  async function toggle(id, ms, load, at) {
    if (playing && playing.id === id) {
      if (typeof at === 'number') { if (isFinite(audio.duration)) audio.currentTime = at * audio.duration; if (audio.paused) audio.play().catch(() => {}); return; }
      if (audio.paused) audio.play().catch(() => {}); else audio.pause();
      return;
    }
    const was = playing?.id;
    stop();
    if (was) paint(was);
    let blob = null;
    try { blob = await load(); } catch {}
    if (!blob) return toast(t('This file is no longer available'));
    playing = { id, ms, url: URL.createObjectURL(blob) };
    audio.src = playing.url;
    audio.playbackRate = rate;
    try {
      await audio.play();
      if (typeof at === 'number') audio.addEventListener('loadedmetadata', () => { if (isFinite(audio.duration)) audio.currentTime = at * audio.duration; }, { once: true });
    } catch {
      toast(t('This browser can\'t play this voice message'));
      stop();
    }
    paint(id);
  }
  // The player inside a bubble. opts: { id, ms, load() -> Promise<Blob> }
  function player(opts) {
    addStyle();
    const el = document.createElement('div');
    el.className = 'vm';
    el.dataset.vid = opts.id;
    el.dataset.ms = String(opts.ms || 0);
    el.innerHTML = `<button type="button" class="vm-play">${ICON.play}</button>`
      + `<div class="vm-bars" role="slider" tabindex="0" aria-label="${esc(t('Voice note'))}" aria-valuemin="0" aria-valuemax="100" aria-valuenow="0">${heights(opts.id).map((h) => `<i style="height:${h}%"></i>`).join('')}</div>`
      + `<div class="vm-side"><span class="vm-time"></span><button type="button" class="vm-rate" title="${esc(t('Playback speed'))}" aria-label="${esc(t('Playback speed'))}">${rate}×</button></div>`;
    const go = (at) => toggle(opts.id, opts.ms, opts.load, at);
    $('.vm-play', el).onclick = (e) => { e.stopPropagation(); go(); };
    const bars = $('.vm-bars', el);
    bars.onclick = (e) => {
      e.stopPropagation();
      const r = bars.getBoundingClientRect();
      let frac = (e.clientX - r.left) / (r.width || 1);
      if (getComputedStyle(bars).direction === 'rtl') frac = 1 - frac;
      go(Math.max(0, Math.min(0.99, frac)));
    };
    bars.onkeydown = (e) => {
      if (!playing || playing.id !== opts.id) { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); go(); } return; }
      if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
        e.preventDefault();
        audio.currentTime = Math.max(0, audio.currentTime + (e.key === 'ArrowRight' ? 5 : -5));
      } else if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); go(); }
    };
    $('.vm-rate', el).onclick = (e) => {
      e.stopPropagation();
      rate = RATES[(RATES.indexOf(rate) + 1) % RATES.length];
      try { localStorage.setItem(RATE_KEY, String(rate)); } catch {}
      audio.playbackRate = rate;
      document.querySelectorAll('.vm-rate').forEach((b) => { b.textContent = `${rate}×`; });
    };
    // Its look right away (also when it is the one playing now)
    queueMicrotask(() => paint(opts.id));
    const btn = $('.vm-play', el);
    btn.setAttribute('aria-label', t('Play'));
    btn.title = t('Play');
    $('.vm-time', el).textContent = clock(opts.ms || 0);
    return el;
  }

  // ---------- Voice effects (2026-12-22) ----------
  const FX_KEY = 'omnibeam-vm-fx';
  const FX = [['none', 'Normal voice'], ['deep', 'Deep voice'], ['high', 'High voice'], ['robot', 'Robot'], ['echo', 'Echo'], ['radio', 'Old radio']];
  const fxNow = () => { try { const v = localStorage.getItem(FX_KEY); return FX.some(([k]) => k === v) ? v : 'none'; } catch { return 'none'; } };
  const fxLabel = (k) => t((FX.find(([x]) => x === k) || FX[0])[1]);
  // A pitch shifter from plain Web Audio nodes (two delay lines whose delay grows or shrinks, crossfaded): mult > 0
  // higher, < 0 lower (0.5 = about half an octave)
  function shifter(ctx, mult) {
    const rate = ctx.sampleRate, BUF = 0.1, FADE = 0.05, DELAY = 0.1;
    const len1 = Math.round(BUF * rate), len = len1 + Math.round((BUF - 2 * FADE) * rate);
    const ramp = (up) => { const b = ctx.createBuffer(1, len, rate), p = b.getChannelData(0); for (let i = 0; i < len1; i++) p[i] = up ? (len1 - i) / len : i / len1; return b; };
    const fadeBuf = ctx.createBuffer(1, len, rate), fp = fadeBuf.getChannelData(0), fl = Math.round(FADE * rate);
    for (let i = 0; i < len1; i++) fp[i] = i < fl ? Math.sqrt(i / fl) : i >= len1 - fl ? Math.sqrt(1 - (i - (len1 - fl)) / fl) : 1;
    const input = ctx.createGain(), output = ctx.createGain();
    const src = (buf) => { const b = ctx.createBufferSource(); b.buffer = buf; b.loop = true; return b; };
    const up = mult > 0, mod = [src(ramp(up)), src(ramp(up))], fade = [src(fadeBuf), src(fadeBuf)];
    const at = ctx.currentTime + 0.05, at2 = at + BUF - FADE;
    mod.forEach((m, i) => {
      const g = ctx.createGain(), d = ctx.createDelay(1), mix = ctx.createGain();
      g.gain.value = 0.5 * DELAY * Math.abs(mult);
      mix.gain.value = 0;
      m.connect(g).connect(d.delayTime);
      fade[i].connect(mix.gain);
      input.connect(d).connect(mix).connect(output);
      m.start(i ? at2 : at);
      fade[i].start(i ? at2 : at);
    });
    return { input, output, stop: () => [...mod, ...fade].forEach((b) => { try { b.stop(); } catch {} }) };
  }
  // The microphone through the chosen effect into a stream MediaRecorder records; set(name) changes it while recording
  function effects(ctx, stream) {
    const mic = ctx.createMediaStreamSource(stream), dest = ctx.createMediaStreamDestination();
    let parts = null;
    const set = (name) => {
      try { mic.disconnect(); } catch {}
      parts?.stop?.();
      parts?.nodes.forEach((n) => { try { n.disconnect(); } catch {} });
      parts = { nodes: [] };
      const node = (n) => { parts.nodes.push(n); return n; };
      if (name === 'deep' || name === 'high') {
        const sh = shifter(ctx, name === 'deep' ? -0.6 : 0.9);
        parts.stop = sh.stop;
        mic.connect(node(sh.input));
        node(sh.output).connect(dest);
      } else if (name === 'robot') {
        // Ring modulation (the voice times a 50 Hz tone) and a short metal echo
        const ring = node(ctx.createGain()), osc = ctx.createOscillator(), comb = node(ctx.createDelay(0.1)), fb = node(ctx.createGain()), out = node(ctx.createGain());
        ring.gain.value = 0;
        osc.frequency.value = 50;
        osc.connect(ring.gain);
        osc.start();
        parts.stop = () => { try { osc.stop(); } catch {} };
        comb.delayTime.value = 0.011;
        fb.gain.value = 0.45;
        out.gain.value = 1.6;
        mic.connect(ring);
        ring.connect(out);
        ring.connect(comb).connect(fb).connect(comb);
        comb.connect(out);
        out.connect(dest);
      } else if (name === 'echo') {
        const d = node(ctx.createDelay(1)), fb = node(ctx.createGain()), wet = node(ctx.createGain());
        d.delayTime.value = 0.28;
        fb.gain.value = 0.38;
        wet.gain.value = 0.55;
        mic.connect(dest);
        mic.connect(d).connect(fb).connect(d);
        d.connect(wet).connect(dest);
      } else if (name === 'radio') {
        const hp = node(ctx.createBiquadFilter()), lp = node(ctx.createBiquadFilter()), sh = node(ctx.createWaveShaper()), g = node(ctx.createGain());
        hp.type = 'highpass'; hp.frequency.value = 550;
        lp.type = 'lowpass'; lp.frequency.value = 2800;
        const curve = new Float32Array(256);
        for (let i = 0; i < 256; i++) { const x = i / 128 - 1; curve[i] = Math.tanh(x * 3) / Math.tanh(3); }
        sh.curve = curve;
        g.gain.value = 0.9;
        mic.connect(hp).connect(lp).connect(sh).connect(g).connect(dest);
      } else mic.connect(dest);
    };
    return { stream: dest.stream, set, stop: () => { parts?.stop?.(); try { mic.disconnect(); } catch {} } };
  }

  // ---------- Recording ----------
  // Wires the microphone button of a message box. box: the element the recording bar covers (the message box row);
  // opts.send(blob, ms) sends it; opts.allowed() says whether sending is possible now.
  function wire(btn, box, opts) {
    addStyle();
    if (getComputedStyle(box).position === 'static') box.style.position = 'relative';
    let bar = box.querySelector(':scope > .vm-rec');
    if (!bar) {
      bar = document.createElement('div');
      bar.className = 'vm-rec';
      bar.hidden = true;
      bar.innerHTML = `<button type="button" class="vm-bin" title="${esc(t('Delete'))}" aria-label="${esc(t('Delete'))}">${ICON.bin}</button>`
        + '<span class="dot" aria-hidden="true"></span><span class="vm-t" role="timer">0:00</span><span class="vm-hint" aria-live="polite"></span><button type="button" class="vm-fx" hidden></button>'
        + `<button type="button" class="vm-go" title="${esc(t('Send'))}" aria-label="${esc(t('Send'))}">${ICON.send}</button>`;
      box.appendChild(bar);
    }
    let st = null; // { stream, rec, chunks, at, timer, mode: 'hold' | 'tap', startX, state }
    const hint = $('.vm-hint', bar);
    const ui = () => {
      bar.hidden = !st;
      box.classList.toggle('vm-busy', !!st);
      bar.classList.toggle('hold', !!st && st.mode === 'hold');
      btn.classList.toggle('holding', !!st && st.mode === 'hold');
      if (!st) return;
      $('.vm-go', bar).hidden = st.mode === 'hold';
      $('.vm-bin', bar).hidden = st.mode === 'hold';
      const fxb = $('.vm-fx', bar);
      fxb.hidden = st.mode === 'hold' || !st.fx;
      fxb.textContent = '🎭 ' + fxLabel(st.fxName || 'none');
      fxb.classList.toggle('on', (st.fxName || 'none') !== 'none');
      fxb.title = t('Voice effect');
      hint.textContent = st.state === 'starting' ? t('Waiting…')
        : st.mode === 'hold' ? t('Release to send, slide to the side to cancel') : t('Recording… tap to stop.');
    };
    const finish = (send) => {
      const s = st;
      if (!s) return;
      st = null;
      clearInterval(s.timer);
      keepAwake('voice', false);
      const ms = s.at ? Date.now() - s.at : 0;
      const end = () => { s.stream?.getTracks().forEach((tr) => tr.stop()); s.fx?.stop(); s.ctx?.close?.().catch?.(() => {}); };
      // The words heard: a moment later, so the last ones are in
      const words = new Promise((resolve) => { if (!s.heard) return resolve(''); setTimeout(() => resolve(stopListening(s.heard)), send ? 700 : 0); });
      if (!s.rec || s.rec.state === 'inactive') { end(); ui(); return; }
      s.rec.onstop = () => {
        end();
        if (!send) return;
        if (ms < MIN_MS) return toast(t('Too short. Hold the button while you speak.'));
        const mime = (s.rec.mimeType || s.type || 'audio/webm').split(';')[0];
        const blob = new Blob(s.chunks, { type: mime });
        if (!blob.size) return toast(t('The microphone could not be opened here'));
        words.then((tx) => opts.send(blob, Math.min(ms, MAX_MS), tx));
      };
      try { s.rec.stop(); } catch { end(); }
      ui();
    };
    const end0 = (s) => { s.stream?.getTracks().forEach((tr) => tr.stop()); s.fx?.stop(); s.ctx?.close?.().catch?.(() => {}); };
    const start = async (mode, x) => {
      if (st || !can() || (opts.allowed && !opts.allowed())) return;
      const s = { mode, startX: x || 0, state: 'starting', chunks: [], fxName: fxNow() };
      st = s;
      // The sound engine for voice effects starts here, inside the tap (iPhone only lets sound start then)
      try { const Ctx = window.AudioContext || window.webkitAudioContext; if (Ctx) { s.ctx = new Ctx(); s.ctx.resume?.().catch(() => {}); } } catch { s.ctx = null; }
      ui();
      let stream;
      try {
        stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } });
      } catch (err) {
        if (st === s) { st = null; ui(); }
        return toast(err && err.name === 'NotAllowedError' ? t('Microphone access was not allowed') : t('The microphone could not be opened here'));
      }
      if (st !== s) { stream.getTracks().forEach((tr) => tr.stop()); s.ctx?.close?.().catch?.(() => {}); return; } // let go (or cancelled) while asking
      s.stream = stream;
      let recStream = stream;
      if (s.ctx) {
        try {
          const fx = effects(s.ctx, stream);
          fx.set(s.fxName);
          if (s.ctx.state !== 'running') await Promise.race([s.ctx.resume(), new Promise((r) => setTimeout(r, 400))]);
          if (s.ctx.state === 'running') { s.fx = fx; recStream = fx.stream; } else fx.stop();
        } catch { s.fx = null; }
        if (!s.fx) { s.ctx.close?.().catch?.(() => {}); s.ctx = null; }
      }
      if (st !== s) { end0(s); return; }
      s.type = TYPES.find((m) => { try { return MediaRecorder.isTypeSupported(m); } catch { return false; } }) || '';
      try { s.rec = new MediaRecorder(recStream, s.type ? { mimeType: s.type, audioBitsPerSecond: 48000 } : {}); } catch { s.rec = new MediaRecorder(recStream); }
      s.rec.ondataavailable = (e) => { if (e.data.size) s.chunks.push(e.data); };
      s.rec.start(1000);
      s.heard = listen();
      s.at = Date.now();
      s.state = 'rec';
      // Let go while the browser was still asking for the microphone: keep recording until Send
      if (s.released) s.mode = 'tap';
      keepAwake('voice', true);
      navigator.vibrate?.(20);
      s.timer = setInterval(() => {
        const ms = Date.now() - s.at;
        $('.vm-t', bar).textContent = clock(ms);
        if (ms >= MAX_MS) finish(true);
      }, 200);
      $('.vm-t', bar).textContent = '0:00';
      ui();
    };
    btn.onpointerdown = (e) => {
      if (e.button) return;
      e.preventDefault();
      if (st) return;
      try { btn.setPointerCapture(e.pointerId); } catch {}
      start('hold', e.clientX);
    };
    btn.onpointermove = (e) => {
      if (!st || st.mode !== 'hold') return;
      const away = Math.abs(e.clientX - st.startX) > 90;
      bar.classList.toggle('away', away);
      if (away) hint.textContent = t('Let go to delete');
      else ui();
    };
    const up = (e) => {
      if (!st || st.mode !== 'hold') return;
      if (st.state === 'starting') { st.released = true; return; }
      const away = e && Math.abs(e.clientX - st.startX) > 90;
      bar.classList.remove('away');
      // A short tap: keep recording hands-free (Send or the bin end it)
      if (!away && Date.now() - st.at < 700) { st.mode = 'tap'; ui(); return; }
      finish(!away);
    };
    btn.onpointerup = up;
    btn.onpointercancel = () => { if (st && st.mode === 'hold') { st.mode = 'tap'; ui(); } };
    btn.oncontextmenu = (e) => e.preventDefault();
    btn.onclick = (e) => e.preventDefault();
    btn.onkeydown = (e) => {
      if (e.key !== 'Enter' && e.key !== ' ') return;
      e.preventDefault();
      if (!st) start('tap');
    };
    $('.vm-go', bar).onclick = (e) => { e.stopPropagation(); finish(true); };
    // The effect button: the next effect, heard in the rest of the message, and kept for next time
    $('.vm-fx', bar).onclick = (e) => {
      e.stopPropagation();
      if (!st?.fx) return;
      const i = FX.findIndex(([k]) => k === st.fxName);
      st.fxName = FX[(i + 1) % FX.length][0];
      st.fx.set(st.fxName);
      try { localStorage.setItem(FX_KEY, st.fxName); } catch {}
      if (st.fxName !== 'none') { try { wsSend({ type: 'stat', kind: 'vmfx' }); } catch {} }
      ui();
    };
    $('.vm-bin', bar).onclick = (e) => { e.stopPropagation(); finish(false); };
    bar.onkeydown = (e) => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); finish(false); } };
    return { cancel: () => finish(false), get busy() { return !!st; } };
  }

  window.Voice = { can, player, wire, stop, clock, canText, textOn, setText, textBox, aiBox, effects, FX };
})();
