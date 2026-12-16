// OmniBeam: Send text by sound (⋯ menu, 2026-12-16 b). Loaded by app.js when first used.
// One device plays a short sound and the other listens with its microphone: no internet, no camera, no pairing.
// For a Wi-Fi password, a code or a link (up to 120 bytes of text). Anyone close enough to hear it could get it too.
// The sound: a start signal (a low tone then a high tone, 0.2 s each), then the text as tones, 4 bits each, 16
// tones from 1875 to 3750 Hz (every second one half a step higher), 80 ms per tone. [length][text as UTF-8][CRC-16] so a wrongly heard text is never shown.
// The listener measures each tone with the Goertzel method (the strength of one frequency) and looks for the start
// signal; the tones then come at fixed times after it. encode() and decode() work on plain samples (also for tests).
// It uses app.js's helpers ($, t, toast, escapeHtml, wsSend…) directly.
'use strict';
(function () {
  const MAX = 120;
  const SYM = 0.08;                      // seconds per tone
  const PRE = 0.2;                       // seconds of each start tone
  const LOW = 1250, HIGH = 4250;         // the start signal
  const TONES = Array.from({ length: 16 }, (_, k) => 1875 + 125 * k);
  // Every second tone is moved half a step up, so the echo of a tone in a room never sounds like the next one
  const toneOf = (i, nib) => TONES[nib] + (i % 2 ? 62.5 : 0);
  const RAMP = 0.006;

  // CRC-16-CCITT
  function crc16(bytes) {
    let c = 0xffff;
    for (const b of bytes) {
      c ^= b << 8;
      for (let i = 0; i < 8; i++) c = c & 0x8000 ? ((c << 1) ^ 0x1021) & 0xffff : (c << 1) & 0xffff;
    }
    return c;
  }
  const bytesOf = (text) => new TextEncoder().encode(String(text));
  function packet(text) {
    const body = bytesOf(text);
    if (body.length > MAX) throw new Error(t('Too long: up to {n} letters.', { n: MAX }));
    const head = [body.length, ...body];
    const c = crc16(head);
    return [...head, c >> 8, c & 0xff];
  }
  // How long the sound for this text lasts, in seconds
  const seconds = (text) => 2 * PRE + packet(text).length * 2 * SYM + 0.1;

  // ---- Making the sound ----
  function tone(out, at, len, freq, rate, amp = 0.6) {
    const n0 = Math.round(at * rate), n = Math.round(len * rate), r = Math.max(1, Math.round(RAMP * rate));
    const w = 2 * Math.PI * freq / rate;
    for (let i = 0; i < n && n0 + i < out.length; i++) {
      const edge = Math.min(1, i / r, (n - 1 - i) / r);
      out[n0 + i] += amp * edge * Math.sin(w * i);
    }
  }
  function encode(text, rate) {
    const p = packet(text);
    const out = new Float32Array(Math.ceil(seconds(text) * rate));
    tone(out, 0, PRE, LOW, rate);
    tone(out, PRE, PRE, HIGH, rate);
    let at = 2 * PRE;
    let i = 0;
    for (const b of p) for (const nib of [b >> 4, b & 15]) { tone(out, at, SYM, toneOf(i++, nib), rate); at += SYM; }
    return out;
  }

  // ---- Hearing it ----
  // The strength of one frequency in samples [a, b)
  function goertzel(s, a, b, freq, rate) {
    const k = 2 * Math.cos(2 * Math.PI * freq / rate);
    let p1 = 0, p2 = 0;
    for (let i = a; i < b; i++) { const p0 = s[i] + k * p1 - p2; p2 = p1; p1 = p0; }
    return (p1 * p1 + p2 * p2 - k * p1 * p2) / Math.max(1, b - a);
  }
  // Where data starts after each start signal found from sample `from` on: [{ start (sample), end }]
  function findStarts(s, rate, from = 0) {
    const W = Math.round(0.02 * rate), H = Math.round(0.005 * rate);
    const found = [];
    let lowRun = 0, lowEnd = -1, highRun = 0, highLast = -1;
    const need = Math.round(0.12 / 0.005);
    for (let x = from; x + W <= s.length; x += H) {
      const lo = goertzel(s, x, x + W, LOW, rate), hi = goertzel(s, x, x + W, HIGH, rate);
      const mid = goertzel(s, x, x + W, TONES[0], rate) + goertzel(s, x, x + W, TONES[8], rate) + goertzel(s, x, x + W, TONES[15], rate);
      if (lo > 6 * (hi + mid / 3) && lo > 1e-9) { lowRun++; lowEnd = x; highRun = 0; continue; }
      if (hi > 6 * (lo + mid / 3) && hi > 1e-9) {
        // The high tone only counts right after a long enough low tone
        if (highRun || (lowRun >= need && x - lowEnd <= 0.06 * rate)) { highRun++; highLast = x; }
        continue;
      }
      // Neither: a short gap (echo, the moment between the two tones) is let pass
      if (highRun && x - highLast > 3 * H) {
        if (highRun >= need) found.push({ start: highLast + Math.round(W / 2) });
        highRun = 0; lowRun = 0;
      }
      if (!highRun && lowRun && x - lowEnd > 0.06 * rate) lowRun = 0;
    }
    return found;
  }
  // The bytes after a start at sample `start`, or null when the text is not all there yet / not heard clearly
  function readAt(s, rate, start) {
    const a0 = Math.round(0.016 * rate), a1 = Math.round((SYM - 0.01) * rate), T = SYM * rate;
    const nib = (i) => {
      const x = start + Math.round(i * T);
      if (x + a1 > s.length) return -1;
      let best = 0, bi = 0;
      for (let k = 0; k < 16; k++) { const e = goertzel(s, x + a0, x + a1, toneOf(i, k), rate); if (e > best) { best = e; bi = k; } }
      return bi;
    };
    const byte = (j) => { const h = nib(2 * j), l = nib(2 * j + 1); return h < 0 || l < 0 ? -1 : (h << 4) | l; };
    const len = byte(0);
    if (len < 0) return { wait: true };
    if (len > MAX) return null;
    const all = [];
    for (let j = 0; j < len + 3; j++) { const b = byte(j); if (b < 0) return { wait: true }; all.push(b); }
    const c = crc16(all.slice(0, len + 1));
    if (((c >> 8) !== all[len + 1]) || ((c & 0xff) !== all[len + 2])) return null;
    try { return { text: new TextDecoder('utf-8', { fatal: true }).decode(new Uint8Array(all.slice(1, len + 1))), end: start + Math.round((len + 3) * 2 * T) }; } catch { return null; }
  }
  // All the texts in a recording: [{ text, end }], plus { wait: start } when one is still coming, { bad } when one was heard wrongly
  function decode(s, rate, from = 0) {
    const out = { texts: [], wait: -1, bad: 0, next: from };
    for (const st of findStarts(s, rate, from)) {
      if (st.start < out.next) continue;
      // The start can be heard a little early or late (echo): try a few. A misheard length can look unfinished, so
      // it only waits while there could still be more to come
      let r = null, wait = false;
      for (const d of [0, -0.008, 0.008, -0.016, 0.016, 0.024]) {
        const x = readAt(s, rate, st.start + Math.round(d * rate));
        if (x?.text != null) { r = x; break; }
        if (x?.wait) wait = true;
      }
      if (!r && wait && s.length - st.start < (MAX + 3) * 2 * SYM * rate) { if (out.wait < 0) out.wait = st.start; continue; }
      if (r?.text != null) { out.texts.push(r); out.next = r.end; out.wait = -1; } else { out.bad++; out.next = st.start + Math.round(0.5 * rate); }
    }
    return out;
  }

  // ---- The window ----
  const STYLE = `
.snd-dialog { width: min(520px, 100vw); max-width: 100vw; }
.snd-tabs { display: flex; gap: 8px; margin: 8px 0 12px; }
.snd-tabs button[aria-pressed=true] { background: var(--accent, #6c63ff); color: #fff; }
.snd-dialog textarea { width: 100%; min-height: 84px; }
.snd-meter { height: 8px; border-radius: 4px; background: rgba(127,127,127,.2); overflow: hidden; margin: 10px 0; }
.snd-meter i { display: block; height: 100%; width: 0; background: var(--accent, #6c63ff); transition: width .1s; }
.snd-got { padding: 10px 12px; border-radius: 12px; background: rgba(108,99,255,.1); overflow-wrap: anywhere; white-space: pre-wrap; user-select: text; }
.snd-dialog .row { flex-wrap: wrap; }
`;
  let dlg = null;
  let ctx = null;
  let playing = null;   // { src, loop }
  let mic = null;       // { stream, node, src, chunks, total, timer }
  const esc = (s) => escapeHtml(String(s));
  const audio = () => (ctx ||= new (window.AudioContext || window.webkitAudioContext)());

  function stopPlay() {
    if (!playing) return;
    playing.stop = true;
    try { playing.src?.stop(); } catch {}
    playing = null;
    paint();
  }
  async function play() {
    const text = $('#snd-text', dlg).value;
    if (!text.trim()) return toast(t('Type what to send first'));
    let samples;
    try { samples = encode(text, audio().sampleRate); } catch (err) { return toast(err.message); }
    stopPlay();
    await ctx.resume?.();
    const me = playing = { stop: false };
    const loop = $('#snd-loop', dlg).checked;
    const round = () => {
      if (me.stop) return;
      const buf = ctx.createBuffer(1, samples.length, ctx.sampleRate);
      buf.copyToChannel ? buf.copyToChannel(samples, 0) : buf.getChannelData(0).set(samples);
      const src = me.src = ctx.createBufferSource();
      src.buffer = buf;
      src.connect(ctx.destination);
      src.onended = () => {
        if (me.stop) return;
        if (loop) setTimeout(round, 1500);
        else { playing = null; paint(); say(t('Played. If it wasn\'t heard, play it again closer, a bit louder.')); }
      };
      src.start();
    };
    round();
    try { wsSend({ type: 'stat', kind: 'soundsend' }); } catch {}
    say(t('Playing… about {n} seconds. Keep the phones close.', { n: Math.ceil(samples.length / ctx.sampleRate) }));
    paint();
  }

  function stopListen() {
    if (!mic) return;
    clearInterval(mic.timer);
    try { mic.node.disconnect(); mic.src.disconnect(); } catch {}
    for (const tr of mic.stream.getTracks()) tr.stop();
    mic = null;
    paint();
  }
  async function listen() {
    if (mic) return stopListen();
    let stream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false } });
    } catch {
      return say(t('Allow the microphone to listen.'));
    }
    const c = audio();
    await c.resume?.();
    const src = c.createMediaStreamSource(stream);
    const node = c.createScriptProcessor(4096, 1, 1);
    const rate = c.sampleRate;
    const keep = Math.round(30 * rate);
    const m = mic = { stream, src, node, buf: new Float32Array(keep), len: 0, from: 0, level: 0, timer: 0, got: new Set() };
    node.onaudioprocess = (e) => {
      const d = e.inputBuffer.getChannelData(0);
      let peak = 0;
      for (let i = 0; i < d.length; i += 8) peak = Math.max(peak, Math.abs(d[i]));
      m.level = Math.max(peak, m.level * 0.85);
      // The last 30 seconds
      if (m.len + d.length > keep) {
        const drop = m.len + d.length - keep;
        m.buf.copyWithin(0, drop, m.len);
        m.len -= drop;
        m.from = Math.max(0, m.from - drop);
      }
      m.buf.set(d, m.len);
      m.len += d.length;
      e.outputBuffer.getChannelData(0).fill(0);
    };
    src.connect(node);
    node.connect(c.destination);
    m.timer = setInterval(() => {
      $('.snd-meter i', dlg).style.width = `${Math.min(100, Math.round(m.level * 200))}%`;
      const r = decode(m.buf.subarray(0, m.len), rate, m.from);
      for (const x of r.texts) shown(x.text);
      if (r.bad) say(t('Heard something, but not clearly. Play it again, closer.'));
      // Look again from where an unfinished text starts; else from a little before the end
      m.from = r.wait >= 0 ? Math.max(0, r.wait - Math.round(0.6 * rate)) : Math.max(r.next, m.len - Math.round(1.2 * rate));
    }, 400);
    say(t('Listening… Play the sound on the other device, close to this one.'));
    paint();
  }
  let lastGot = '';
  function shown(text) {
    // A sound played again and again: the same text once
    if (text === lastGot && !$('.snd-result', dlg).hidden) return;
    lastGot = text;
    const box = $('.snd-result', dlg);
    box.hidden = false;
    $('.snd-got', dlg).textContent = text;
    const url = /^https?:\/\/\S+$/i.test(text.trim()) ? text.trim() : '';
    $('[data-act=snd-open]', dlg).hidden = !url;
    $('[data-act=snd-open]', dlg).dataset.url = url;
    say('✓ ' + t('Got it.'));
    try { wsSend({ type: 'stat', kind: 'soundgot' }); } catch {}
    try { navigator.vibrate?.(60); } catch {}
  }
  function say(text) { $('.snd-state', dlg).textContent = text; }
  function paint() {
    if (!dlg) return;
    const sendTab = $('[data-tab=send]', dlg).getAttribute('aria-pressed') === 'true';
    $('.snd-send', dlg).hidden = !sendTab;
    $('.snd-listen', dlg).hidden = sendTab;
    $('[data-act=snd-play]', dlg).textContent = playing ? t('Stop') : t('Play the sound');
    $('[data-act=snd-listen]', dlg).textContent = mic ? t('Stop listening') : t('Start listening');
    $('.snd-meter', dlg).hidden = !mic;
    const n = bytesOf($('#snd-text', dlg).value).length;
    $('.snd-count', dlg).textContent = t('{n} of {max}', { n, max: MAX });
    $('[data-act=snd-play]', dlg).disabled = !playing && (n > MAX || !n);
  }
  function tab(name) {
    for (const b of dlg.querySelectorAll('[data-tab]')) b.setAttribute('aria-pressed', String(b.dataset.tab === name));
    if (name === 'send') stopListen(); else stopPlay();
    say('');
    paint();
  }
  function dialog() {
    if (dlg) return dlg;
    const st = document.createElement('style');
    st.textContent = STYLE;
    document.head.appendChild(st);
    dlg = document.createElement('dialog');
    dlg.id = 'dlg-sound';
    dlg.className = 'snd-dialog';
    dlg.setAttribute('aria-labelledby', 'snd-title');
    dlg.innerHTML = `<h3 id="snd-title">${esc(t('Send text by sound'))}</h3>
      <p class="muted small">${esc(t('No internet, no camera, no pairing: one device plays a short sound and the other listens. For a Wi-Fi password, a code or a link.'))}</p>
      <div class="snd-tabs" role="group"><button type="button" class="btn ghost" data-tab="send" aria-pressed="true">${esc(t('Send'))}</button><button type="button" class="btn ghost" data-tab="listen" aria-pressed="false">${esc(t('Listen'))}</button></div>
      <div class="snd-send">
        <label class="small" for="snd-text">${esc(t('Text to send'))}</label>
        <textarea id="snd-text" maxlength="${MAX}" autocomplete="off" spellcheck="false"></textarea>
        <p class="muted small snd-count"></p>
        <label class="small"><input type="checkbox" id="snd-loop"> ${esc(t('Keep playing it until I stop'))}</label>
        <div class="row"><button type="button" class="btn" data-act="snd-play"></button></div>
      </div>
      <div class="snd-listen" hidden>
        <div class="row"><button type="button" class="btn" data-act="snd-listen"></button></div>
        <div class="snd-meter" hidden><i></i></div>
        <div class="snd-result" hidden>
          <p class="snd-got"></p>
          <div class="row"><button type="button" class="btn ghost" data-act="snd-copy">${esc(t('Copy'))}</button><button type="button" class="btn ghost" data-act="snd-open" hidden>${esc(t('Open'))}</button></div>
        </div>
      </div>
      <p class="small snd-state" role="status"></p>
      <p class="muted small">${esc(t('Anyone close enough to hear it, with OmniBeam open, could get the text too.'))}</p>
      <div class="row"><button type="button" class="btn ghost" data-act="close">${esc(t('Close'))}</button></div>`;
    document.body.appendChild(dlg);
    $('#snd-text', dlg).addEventListener('input', paint);
    dlg.addEventListener('close', () => { stopPlay(); stopListen(); });
    dlg.addEventListener('click', (e) => {
      const tb = e.target.closest('button[data-tab]');
      if (tb) return tab(tb.dataset.tab);
      const act = e.target.closest('button[data-act]')?.dataset.act;
      if (act === 'close') dlg.close();
      else if (act === 'snd-play') (playing ? stopPlay() : play());
      else if (act === 'snd-listen') listen();
      else if (act === 'snd-copy') navigator.clipboard?.writeText($('.snd-got', dlg).textContent).then(() => toast(t('Copied')), () => {});
      else if (act === 'snd-open') { const u = e.target.closest('button').dataset.url; if (u) window.open(u, '_blank', 'noopener'); }
    });
    return dlg;
  }
  function open(text) {
    dialog();
    if (typeof text === 'string') { $('#snd-text', dlg).value = text.slice(0, MAX); tab('send'); }
    paint();
    if (!dlg.open) dlg.showModal();
  }
  window.SoundBeam = { open, encode, decode, findStarts, crc16, seconds, MAX };
})();
