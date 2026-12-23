// OmniBeam: six File tools of 2026-12-19, loaded by ftools.js the first time one of their tabs is shown. Everything
// is done in this browser: no song, video or document is uploaded.
//   - Convert to MP3 (Video and sound): the sound of any video or recording as an .mp3 (lamejs, LGPL-3.0).
//   - Ringtone maker (Video and sound): up to 30 seconds of a song, from where you choose, faded in and out: .m4r
//     for iPhone (AAC) and .mp3 for Android.
//   - Vocal remover (Video and sound): the voice taken out of a song for karaoke. The voice is usually the same in
//     both speakers and the instruments are not, so one speaker minus the other leaves the music; the low notes
//     (bass and drums, also the same in both) are put back from below 160 Hz.
//   - Reverse a video (Video and sound): played backwards, sound too, or forwards then backwards (boomerang).
//   - Music under a video (Video and sound): a song under the video, looped or cut to its length, faded out at the
//     end, with the video's own sound kept quieter or taken away.
//   - PDF to Word (PDF): the words of each page in paragraphs and headings (bigger letters), right-to-left lines
//     marked as such, and pages with no words (scans) as pictures, in a .docx file.
// Uses app.js's helpers ($, t, toast, escapeHtml, formatSize, loadScript, wsSend, loadMore) directly.
'use strict';
(function () {
  const MEDIABUNNY = '/mediabunny.js?v=1.63.0-4';
  const LAME = '/lame.min.js?v=1.2.1';
  const PDFJS = '/pdfjs/pdf.min.js?v=3.11.174';
  const PDF_WORKER = '/pdfjs/pdf.worker.min.js?v=3.11.174';
  const AV = 'audio/*,video/*,.mp3,.m4a,.aac,.wav,.ogg,.oga,.opus,.flac,.weba,.webm,.mp4,.mov,.m4v,.mkv';
  const VIDEO = 'video/*,.mp4,.mov,.m4v,.webm,.mkv';
  const mine = (msg) => Object.assign(new Error(msg), { mine: 1 });
  const stat = (kind) => { try { wsSend({ type: 'stat', kind }); } catch {} };
  const baseName = (name) => String(name || 'file').replace(/\.[^./]*$/, '') || 'file';
  const size = (n) => (typeof formatSize === 'function' ? formatSize(n) : `${Math.round(n / 1024)} KB`);
  const esc = (s) => escapeHtml(String(s));
  const clock = (s) => { s = Math.max(0, Math.round(s)); const m = Math.floor(s / 60), x = s % 60; return `${m}:${String(x).padStart(2, '0')}`; };
  const tick = () => new Promise((r) => setTimeout(r, 0));
  const even = (n) => Math.max(2, Math.round(n / 2) * 2);
  const NO_SOUND = () => t('This browser can\'t change this video. Chrome, Edge and Safari can.');
  let api = null;

  const STYLE = `
.s11-row { display: flex; gap: 8px; flex-wrap: wrap; align-items: center; margin: 8px 0; }
.s11-row label { display: flex; gap: 6px; align-items: center; }
.s11-row select, .s11-row input[type=number] { padding: 8px 10px; border-radius: 10px; border: 1px solid rgba(127,127,127,.35); background: transparent; color: inherit; font: inherit; min-width: 0; }
.s11-row input[type=range] { flex: 1; min-width: 160px; }
.s11-wave { display: block; width: 100%; height: 70px; border-radius: 10px; background: rgba(127,127,127,.1); cursor: pointer; touch-action: none; }
`;
  let styled = false;
  function style() {
    if (styled) return;
    styled = true;
    document.head.appendChild(Object.assign(document.createElement('style'), { textContent: STYLE }));
  }
  const btn = (act, label, cls = 'btn ghost') => `<button type="button" class="${cls}" data-s11="${act}">${esc(label)}</button>`;
  const on = (pane, handlers) => pane.addEventListener('click', (e) => {
    const b = e.target.closest('button[data-s11]');
    if (b && handlers[b.dataset.s11]) handlers[b.dataset.s11](b);
  });
  // A tool's run: busy while it works, its result in the list, a plain message when it fails
  async function job(name, fn) {
    if (api.busy()) return;
    api.setBusy(true);
    try {
      const out = await fn();
      if (out) api.setResults([].concat(out.files || out));
      if (out?.say) api.say(out.say);
      stat(name);
    } catch (err) {
      if (!err?.mine) console.warn(name, err);
      api.say(err?.mine ? err.message : NO_SOUND());
    } finally { api.setBusy(false); }
  }

  // ---------- Sound in and out ----------
  // The whole sound of a file as an AudioBuffer (stereo stays stereo): the browser's own decoder first, then
  // Mediabunny (WebCodecs) for videos it can't open that way (iPhone Safari and .mov files)
  async function soundOf(file, onStep = () => {}) {
    const Ctx = window.AudioContext || window.webkitAudioContext;
    if (Ctx && file.size < 400 * 1024 * 1024) {
      const ctx = new Ctx();
      try { return await ctx.decodeAudioData(await file.arrayBuffer()); } catch {} finally { ctx.close?.(); }
    }
    await loadScript(MEDIABUNNY);
    const M = window.Mediabunny;
    if (!M || !window.AudioDecoder) throw mine(t('No sound could be read from {name}.', { name: file.name }));
    const input = new M.Input({ source: new M.BlobSource(file), formats: M.ALL_FORMATS || [M.MP4, M.QTFF, M.WEBM, M.MATROSKA, M.MP3, M.WAVE, M.OGG, M.ADTS, M.FLAC].filter(Boolean) });
    try {
      const at = await input.getPrimaryAudioTrack().catch(() => null);
      if (!at || !(await at.canDecode())) throw mine(t('No sound could be read from {name}.', { name: file.name }));
      const first = await at.getFirstTimestamp().catch(() => 0);
      const dur = Math.max(0.1, (await at.computeDuration()) - first);
      if (dur > 3 * 3600) throw mine(t('{name} is too long (up to 3 hours).', { name: file.name }));
      const RATE = 44100;
      const ctx = new OfflineAudioContext(2, Math.ceil(dur * RATE), RATE);
      for await (const w of new M.AudioBufferSink(at).buffers()) {
        const src = ctx.createBufferSource();
        src.buffer = w.buffer;
        src.connect(ctx.destination);
        const ts = w.timestamp - first;
        if (ts >= 0) src.start(ts); else src.start(0, -ts);
        onStep(Math.min(0.99, ts / dur));
      }
      return await ctx.startRendering();
    } finally { input.dispose?.(); }
  }
  // An AudioBuffer as an .mp3 (lamejs): stereo or mono, 32 to 48 kHz
  async function mp3Of(buf, kbps = 192, onStep = () => {}) {
    await loadScript(LAME);
    if (!window.lamejs) throw mine(t('Something went wrong. Try again.'));
    let rate = buf.sampleRate;
    if (![32000, 44100, 48000].includes(rate)) {
      rate = 44100;
      const ctx = new OfflineAudioContext(Math.min(2, buf.numberOfChannels), Math.ceil(buf.duration * rate), rate);
      const s = ctx.createBufferSource();
      s.buffer = buf;
      s.connect(ctx.destination);
      s.start();
      buf = await ctx.startRendering();
    }
    const ch = Math.min(2, buf.numberOfChannels);
    const enc = new window.lamejs.Mp3Encoder(ch, rate, kbps);
    const toInt = (f) => { const o = new Int16Array(f.length); for (let i = 0; i < f.length; i++) { const v = Math.max(-1, Math.min(1, f[i])); o[i] = v < 0 ? v * 0x8000 : v * 0x7fff; } return o; };
    const L = toInt(buf.getChannelData(0)), R = ch > 1 ? toInt(buf.getChannelData(1)) : null;
    const parts = [];
    const STEP = 1152 * 20;
    for (let i = 0; i < L.length; i += STEP) {
      const out = R ? enc.encodeBuffer(L.subarray(i, i + STEP), R.subarray(i, i + STEP)) : enc.encodeBuffer(L.subarray(i, i + STEP));
      if (out.length) parts.push(new Uint8Array(out));
      if ((i / STEP) % 40 === 0) { onStep(i / L.length); await tick(); }
    }
    const end = enc.flush();
    if (end.length) parts.push(new Uint8Array(end));
    return new Blob(parts, { type: 'audio/mpeg' });
  }
  // An AudioBuffer as AAC in an MP4 box (.m4a / .m4r), where the browser can make AAC
  async function aacOf(buf) {
    await loadScript(MEDIABUNNY);
    const M = window.Mediabunny;
    if (!M || !window.AudioEncoder) return null;
    const output = new M.Output({ format: new M.Mp4OutputFormat({ fastStart: 'in-memory' }), target: new M.BufferTarget() });
    const ok = await M.canEncodeAudio('aac', { numberOfChannels: buf.numberOfChannels, sampleRate: buf.sampleRate }).catch(() => false);
    if (!ok) return null;
    const src = new M.AudioBufferSource({ codec: 'aac', bitrate: 192e3 });
    output.addAudioTrack(src);
    await output.start();
    await src.add(buf);
    src.close();
    await output.finalize();
    return output.target.buffer ? new Blob([output.target.buffer], { type: 'audio/mp4' }) : null;
  }
  // A part of a sound (from, length in seconds), faded in and out
  function cut(buf, from, len, fade = 0) {
    const rate = buf.sampleRate;
    const a = Math.max(0, Math.floor(from * rate)), n = Math.max(1, Math.min(buf.length - a, Math.floor(len * rate)));
    const out = new AudioBuffer({ numberOfChannels: buf.numberOfChannels, length: n, sampleRate: rate });
    const f = Math.min(n / 2, Math.floor(fade * rate));
    for (let c = 0; c < buf.numberOfChannels; c++) {
      const d = buf.getChannelData(c).subarray(a, a + n);
      const o = out.getChannelData(c);
      o.set(d);
      for (let i = 0; i < f; i++) { const k = i / f; o[i] *= k; o[n - 1 - i] *= k; }
    }
    return out;
  }
  // A picture of the sound (loudness), with the chosen part marked
  function drawWave(c, buf, from, len) {
    const W = c.width = c.clientWidth * (window.devicePixelRatio || 1) || 600;
    const H = c.height = 70 * (window.devicePixelRatio || 1);
    const g = c.getContext('2d');
    g.clearRect(0, 0, W, H);
    const d = buf.getChannelData(0), step = Math.max(1, Math.floor(d.length / W));
    const x0 = from / buf.duration * W, x1 = (from + len) / buf.duration * W;
    g.fillStyle = 'rgba(82,72,232,.18)';
    g.fillRect(x0, 0, x1 - x0, H);
    for (let x = 0; x < W; x++) {
      let m = 0;
      for (let i = x * step, e = Math.min(d.length, i + step); i < e; i += 4) m = Math.max(m, Math.abs(d[i]));
      g.fillStyle = x >= x0 && x <= x1 ? '#5248e8' : 'rgba(127,127,127,.6)';
      const h = Math.max(1, m * H * 0.9);
      g.fillRect(x, (H - h) / 2, 1, h);
    }
  }

  // ---------- Convert to MP3 ----------
  function mountMp3(pane) {
    let file = null;
    pane.innerHTML = `<p class="muted small" data-k="about"></p>
      <div class="s11-row">${btn('pick', t('Choose a video or sound'))}<span class="small s11-name"></span></div>
      <div class="s11-row"><label><span data-k="q"></span><select data-s11="q"><option value="128"></option><option value="192" selected></option><option value="320"></option></select></label></div>
      <div class="s11-row">${btn('go', t('Make the MP3'), 'btn')}</div>`;
    $('[data-k=about]', pane).textContent = t('Turn a video, voice note or any song into an MP3 that plays everywhere: cars, old phones, music apps. Done on this device.');
    $('[data-k=q]', pane).textContent = t('Quality');
    const q = $('[data-s11=q]', pane).options;
    q[0].textContent = t('Smaller file (128 kbps)'); q[1].textContent = t('Good (192 kbps)'); q[2].textContent = t('Best (320 kbps)');
    const paint = () => {
      $('.s11-name', pane).textContent = file ? `${file.name} · ${size(file.size)}` : '';
      $('[data-s11=go]', pane).disabled = api.busy() || !file;
    };
    const set = (f) => { if (f) { file = f; api.setResults([]); paint(); } };
    const run = () => job('ftmp3', async () => {
      api.say(t('Reading the sound…'));
      const buf = await soundOf(file);
      api.say(t('Making the MP3… {pct}%', { pct: 0 }));
      const blob = await mp3Of(buf, Number($('[data-s11=q]', pane).value) || 192, (p) => api.say(t('Making the MP3… {pct}%', { pct: Math.round(p * 100) })));
      const out = new File([blob], `${baseName(file.name)}.mp3`, { type: 'audio/mpeg' });
      out.note = `${clock(buf.duration)} · ${size(out.size)}`;
      return { files: out, say: t('Done: {name}', { name: out.name }) };
    });
    on(pane, { pick: () => api.pick(AV, (fs) => set(fs[0])), go: run });
    return { paint, set, run };
  }

  // ---------- Ringtone maker ----------
  function mountRing(pane) {
    let file = null, buf = null, player = null;
    pane.innerHTML = `<p class="muted small" data-k="about"></p>
      <div class="s11-row">${btn('pick', t('Choose a song'))}<span class="small s11-name"></span></div>
      <div data-k="edit" hidden>
        <canvas class="s11-wave" aria-hidden="true"></canvas>
        <div class="s11-row"><label style="flex: 1"><span data-k="from"></span><input type="range" data-s11="from" min="0" step="0.1" value="0"></label><b class="small" data-k="at"></b></div>
        <div class="s11-row"><label><span data-k="len"></span><select data-s11="len"><option>15</option><option>20</option><option>25</option><option selected>30</option></select></label>
          <label><input type="checkbox" data-s11="fade" checked> <span data-k="fade"></span></label>${btn('play', t('Listen'))}</div>
        <div class="s11-row">${btn('iphone', t('Make for iPhone (.m4r)'), 'btn')}${btn('android', t('Make for Android (.mp3)'), 'btn')}</div>
        <p class="muted small" data-k="how"></p>
      </div>`;
    $('[data-k=about]', pane).textContent = t('Make a ringtone from any song or video: pick the best 30 seconds, faded in and out. Done on this device.');
    $('[data-k=from]', pane).textContent = t('Start');
    $('[data-k=len]', pane).textContent = t('Seconds');
    $('[data-k=fade]', pane).textContent = t('Fade in and out');
    $('[data-k=how]', pane).textContent = t('iPhone: add the .m4r with a computer (Finder or iTunes) or GarageBand, then pick it in Settings, Sounds. Android: put the .mp3 in Ringtones, or pick it in Settings, Sound, Phone ringtone.');
    const range = $('[data-s11=from]', pane);
    const len = () => Number($('[data-s11=len]', pane).value) || 30;
    const stop = () => { try { player?.stop(); player?.context.close(); } catch {} player = null; };
    const paint = () => {
      $('.s11-name', pane).textContent = file ? `${file.name}${buf ? ' · ' + clock(buf.duration) : ''}` : '';
      $('[data-k=edit]', pane).hidden = !buf;
      for (const b of pane.querySelectorAll('[data-s11=iphone], [data-s11=android]')) b.disabled = api.busy() || !buf;
      if (!buf) return;
      range.max = String(Math.max(0, buf.duration - 1));
      $('[data-k=at]', pane).textContent = `${clock(Number(range.value))} – ${clock(Math.min(buf.duration, Number(range.value) + len()))}`;
      drawWave($('.s11-wave', pane), buf, Number(range.value), Math.min(len(), buf.duration));
    };
    const set = async (f) => {
      if (!f || api.busy()) return;
      stop();
      file = f; buf = null; api.setResults([]); paint();
      api.setBusy(true);
      api.say(t('Reading the sound…'));
      try { buf = await soundOf(f); api.say(''); range.value = String(Math.min(30, Math.max(0, buf.duration / 3)).toFixed(1)); } catch (err) { api.say(err?.mine ? err.message : NO_SOUND()); file = null; } finally { api.setBusy(false); }
      paint();
    };
    range.oninput = paint;
    $('[data-s11=len]', pane).onchange = paint;
    $('.s11-wave', pane).onpointerdown = (e) => {
      if (!buf) return;
      const r = e.currentTarget.getBoundingClientRect();
      range.value = String(Math.max(0, Math.min(Number(range.max), ((e.clientX - r.left) / r.width) * buf.duration - len() / 2)).toFixed(1));
      paint();
    };
    const piece = () => cut(buf, Number(range.value), Math.min(len(), buf.duration - Number(range.value)), $('[data-s11=fade]', pane).checked ? 1.5 : 0);
    const make = (iphone) => job(iphone ? 'ftring' : 'ftring', async () => {
      stop();
      const part = piece();
      const name = baseName(file.name).slice(0, 60);
      if (iphone) {
        const blob = await aacOf(part);
        if (!blob) throw mine(t('This browser can\'t make iPhone ringtones. Try Safari or Chrome on a computer, or make the Android one.'));
        const out = new File([blob], `${name}.m4r`, { type: 'audio/x-m4r' });
        out.note = `${clock(part.duration)} · ${size(out.size)}`;
        return { files: out, say: t('Done: {name}', { name: out.name }) };
      }
      const out = new File([await mp3Of(part, 192)], `${name} (ringtone).mp3`, { type: 'audio/mpeg' });
      out.note = `${clock(part.duration)} · ${size(out.size)}`;
      return { files: out, say: t('Done: {name}', { name: out.name }) };
    });
    on(pane, {
      pick: () => api.pick(AV, (fs) => set(fs[0])),
      play: () => {
        if (player) return stop();
        const ctx = new (window.AudioContext || window.webkitAudioContext)();
        player = ctx.createBufferSource();
        player.buffer = piece();
        player.connect(ctx.destination);
        player.onended = stop;
        player.start();
      },
      iphone: () => make(true),
      android: () => make(false),
    });
    return { paint, set, run: () => make(false) };
  }

  // ---------- Vocal remover ----------
  // Side (L − R) / 2 keeps what differs between the speakers (most instruments); the low notes of the middle
  // (L + R) / 2 below 160 Hz are added back so the beat stays. Rendered by the browser's own audio engine.
  async function removeVoice(buf) {
    if (buf.numberOfChannels < 2) throw mine(t('This song has one channel (mono), so the voice can\'t be told apart from the music. Try a stereo song.'));
    const L = buf.getChannelData(0), R = buf.getChannelData(1);
    let diff = 0, sum = 0;
    for (let i = 0; i < L.length; i += 64) { diff += Math.abs(L[i] - R[i]); sum += Math.abs(L[i] + R[i]); }
    if (sum > 0 && diff / sum < 0.01) throw mine(t('Both speakers of this song are the same (mono), so the voice can\'t be told apart from the music. Try a stereo song.'));
    const ctx = new OfflineAudioContext(2, buf.length, buf.sampleRate);
    const src = ctx.createBufferSource();
    src.buffer = buf;
    const split = ctx.createChannelSplitter(2);
    src.connect(split);
    const side = ctx.createGain(); // L − R
    const neg = ctx.createGain();
    neg.gain.value = -1;
    split.connect(side, 0);
    split.connect(neg, 1);
    neg.connect(side);
    const mid = ctx.createGain(); // L + R
    split.connect(mid, 0);
    split.connect(mid, 1);
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 160;
    lp.Q.value = 0.7;
    const lp2 = ctx.createBiquadFilter();
    lp2.type = 'lowpass';
    lp2.frequency.value = 160;
    lp2.Q.value = 0.7;
    mid.connect(lp).connect(lp2);
    const hp = ctx.createBiquadFilter(); // the side's own lows would double the bass
    hp.type = 'highpass';
    hp.frequency.value = 160;
    side.connect(hp);
    const out = ctx.createGain();
    out.gain.value = 0.5;
    hp.connect(out);
    lp2.connect(out);
    out.connect(ctx.destination);
    src.start();
    return ctx.startRendering();
  }
  function mountKaraoke(pane) {
    let file = null;
    pane.innerHTML = `<p class="muted small" data-k="about"></p>
      <div class="s11-row">${btn('pick', t('Choose a song'))}<span class="small s11-name"></span></div>
      <div class="s11-row">${btn('go', t('Remove the voice'), 'btn')}</div>`;
    $('[data-k=about]', pane).textContent = t('Take the singing out of a song for karaoke. Works best on studio songs where the voice is in the middle. Done on this device.');
    const paint = () => {
      $('.s11-name', pane).textContent = file ? `${file.name} · ${size(file.size)}` : '';
      $('[data-s11=go]', pane).disabled = api.busy() || !file;
    };
    const set = (f) => { if (f) { file = f; api.setResults([]); paint(); } };
    const run = () => job('ftkaraoke', async () => {
      api.say(t('Reading the sound…'));
      const buf = await soundOf(file);
      api.say(t('Taking the voice out…'));
      const music = await removeVoice(buf);
      api.say(t('Making the MP3… {pct}%', { pct: 0 }));
      const blob = await mp3Of(music, 192, (p) => api.say(t('Making the MP3… {pct}%', { pct: Math.round(p * 100) })));
      const out = new File([blob], `${baseName(file.name)} (karaoke).mp3`, { type: 'audio/mpeg' });
      out.note = `${clock(music.duration)} · ${size(out.size)}`;
      return { files: out, say: t('Done: {name}', { name: out.name }) };
    });
    on(pane, { pick: () => api.pick(AV, (fs) => set(fs[0])), go: run });
    return { paint, set, run };
  }

  // ---------- Video out: frames drawn into a canvas, sound from an AudioBuffer (MP4) ----------
  async function videoIn(file) {
    await loadScript(MEDIABUNNY);
    const M = window.Mediabunny;
    if (!M || !window.VideoEncoder || !window.VideoDecoder) throw mine(NO_SOUND());
    const input = new M.Input({ source: new M.BlobSource(file), formats: [M.MP4, M.QTFF, M.WEBM, M.MATROSKA] });
    const vt = await input.getPrimaryVideoTrack().catch(() => null);
    if (!vt || !(await vt.canDecode())) { input.dispose?.(); throw mine(t('{name} can\'t be read here.', { name: file.name })); }
    const first = await vt.getFirstTimestamp().catch(() => 0);
    const dur = Math.max(0.1, (await vt.computeDuration()) - first);
    return { M, input, vt, first, dur };
  }
  async function videoOut(M, W, H, withSound) {
    const output = new M.Output({ format: new M.Mp4OutputFormat({ fastStart: 'in-memory' }), target: new M.BufferTarget() });
    const vcodec = await M.getFirstEncodableVideoCodec(output.format.getSupportedVideoCodecs(), { width: W, height: H });
    if (!vcodec) throw mine(NO_SOUND());
    const canvas = Object.assign(document.createElement('canvas'), { width: W, height: H });
    const vsrc = new M.CanvasSource(canvas, { codec: vcodec, bitrate: M.QUALITY_HIGH, keyFrameInterval: 2 });
    output.addVideoTrack(vsrc, { frameRate: 30 });
    let asrc = null;
    if (withSound) {
      const acodec = await M.getFirstEncodableAudioCodec(output.format.getSupportedAudioCodecs(), { numberOfChannels: 2, sampleRate: 48000 });
      if (acodec) { asrc = new M.AudioBufferSource({ codec: acodec, bitrate: M.QUALITY_HIGH }); output.addAudioTrack(asrc); }
    }
    await output.start();
    return { output, canvas, g: canvas.getContext('2d'), vsrc, asrc };
  }
  // A video's sound as 48 kHz stereo exactly `dur` long (silence where there is none)
  async function trackSound(M, input, first, dur) {
    const RATE = 48000;
    const ctx = new OfflineAudioContext(2, Math.max(1, Math.round(dur * RATE)), RATE);
    const at = await input.getPrimaryAudioTrack().catch(() => null);
    if (at && (await at.canDecode().catch(() => false))) {
      for await (const w of new M.AudioBufferSink(at).buffers()) {
        const ts = w.timestamp - first;
        if (ts >= dur) break;
        const src = ctx.createBufferSource();
        src.buffer = w.buffer;
        src.connect(ctx.destination);
        if (ts >= 0) src.start(ts); else src.start(0, -ts);
      }
    }
    return { buf: await ctx.startRendering(), has: !!at };
  }
  const REV_MAX = 60;
  async function reverseVideo(file, boomerang, onStep = () => {}) {
    const { M, input, vt, first, dur } = await videoIn(file);
    try {
      if (dur > REV_MAX + 0.5) throw mine(t('Reverse works on videos up to {n} seconds. Trim it first (Trim a video).', { n: REV_MAX }));
      const k = Math.min(1, 1280 / Math.max(vt.displayWidth, vt.displayHeight));
      const W = even(vt.displayWidth * k), H = even(vt.displayHeight * k);
      // 1. Every frame (30 a second at most), kept small as JPEG
      const work = Object.assign(document.createElement('canvas'), { width: W, height: H });
      const wg = work.getContext('2d');
      const frames = [];
      let last = -1;
      for await (const s of new M.VideoSampleSink(vt).samples()) {
        const ts = s.timestamp - first;
        if (ts < 0 || (last >= 0 && ts - last < 1 / 30 - 0.002)) { s.close(); continue; }
        // drawWithFit keeps the turn saved in the video (iPhone videos are stored sideways)
        s.drawWithFit(wg, { fit: 'fill' });
        s.close();
        frames.push(await new Promise((r) => work.toBlob(r, 'image/jpeg', 0.9)));
        last = ts;
        onStep(Math.min(0.45, (ts / dur) * 0.45));
      }
      if (frames.length < 2) throw mine(t('{name} can\'t be read here.', { name: file.name }));
      const { buf: sound, has } = await trackSound(M, input, first, dur);
      // 2. The frames backwards (after the frames forwards, for a boomerang)
      const order = boomerang ? [...frames.keys(), ...[...frames.keys()].reverse().slice(1)] : [...frames.keys()].reverse();
      const out = await videoOut(M, W, H, has);
      const step = dur / frames.length;
      for (const [n, i] of order.entries()) {
        const bmp = await createImageBitmap(frames[i]);
        out.g.drawImage(bmp, 0, 0, W, H);
        bmp.close?.();
        await out.vsrc.add(n * step, step);
        if (n % 10 === 0) onStep(0.45 + (n / order.length) * 0.5);
      }
      if (out.asrc) {
        const rev = new AudioBuffer({ numberOfChannels: 2, length: sound.length, sampleRate: sound.sampleRate });
        for (let c = 0; c < 2; c++) rev.getChannelData(c).set(sound.getChannelData(c).slice().reverse());
        if (boomerang) {
          const both = new AudioBuffer({ numberOfChannels: 2, length: sound.length * 2, sampleRate: sound.sampleRate });
          for (let c = 0; c < 2; c++) { both.getChannelData(c).set(sound.getChannelData(c)); both.getChannelData(c).set(rev.getChannelData(c), sound.length); }
          await out.asrc.add(both);
        } else await out.asrc.add(rev);
        out.asrc.close();
      }
      out.vsrc.close();
      await out.output.finalize();
      const res = new File([out.output.target.buffer], `${baseName(file.name)} (${boomerang ? 'boomerang' : 'reversed'}).mp4`, { type: 'video/mp4' });
      res.note = `${clock(order.length * step)} · ${size(res.size)}`;
      return res;
    } finally { input.dispose?.(); }
  }
  function mountRev(pane) {
    let file = null;
    pane.innerHTML = `<p class="muted small" data-k="about"></p>
      <div class="s11-row">${btn('pick', t('Choose a video'))}<span class="small s11-name"></span></div>
      <div class="s11-row"><label><input type="radio" name="s11-rev" value="rev" checked> <span data-k="rev"></span></label><label><input type="radio" name="s11-rev" value="boom"> <span data-k="boom"></span></label></div>
      <div class="s11-row">${btn('go', t('Make it'), 'btn')}</div>`;
    $('[data-k=about]', pane).textContent = t('Play a video backwards, sound too, or forwards then backwards like a boomerang. Videos up to 60 seconds. Done on this device.');
    $('[data-k=rev]', pane).textContent = t('Backwards');
    $('[data-k=boom]', pane).textContent = t('Boomerang (forwards, then backwards)');
    const paint = () => {
      $('.s11-name', pane).textContent = file ? `${file.name} · ${size(file.size)}` : '';
      $('[data-s11=go]', pane).disabled = api.busy() || !file;
    };
    const set = (f) => { if (f) { file = f; api.setResults([]); paint(); } };
    const run = () => job('ftreverse', async () => {
      const boom = $('input[name=s11-rev]:checked', pane).value === 'boom';
      const out = await reverseVideo(file, boom, (p) => api.say(t('Making the video… {pct}%', { pct: Math.round(p * 100) })));
      return { files: out, say: t('Done: {name}', { name: out.name }) };
    });
    on(pane, { pick: () => api.pick(VIDEO, (fs) => set(fs[0])), go: run });
    return { paint, set, run };
  }

  // ---------- Music under a video ----------
  async function musicOnVideo(video, song, opts, onStep = () => {}) {
    const { M, input, vt, first, dur } = await videoIn(video);
    try {
      if (dur > 15 * 60) throw mine(t('{name} is too long (up to {n} minutes).', { name: video.name, n: 15 }));
      const music = await soundOf(song);
      const { buf: own } = await trackSound(M, input, first, dur);
      // The sound: the music (looped if asked) at its volume, the video's own sound at its volume, faded out at the end
      const RATE = 48000;
      const ctx = new OfflineAudioContext(2, Math.round(dur * RATE), RATE);
      const mg = ctx.createGain();
      mg.gain.value = opts.music;
      const fadeAt = Math.max(0, dur - 2);
      mg.gain.setValueAtTime(opts.music, fadeAt);
      mg.gain.linearRampToValueAtTime(0, dur);
      mg.connect(ctx.destination);
      for (let at = 0; at < dur; at += music.duration) {
        const s = ctx.createBufferSource();
        s.buffer = music;
        s.connect(mg);
        s.start(at);
        if (!opts.loop) break;
      }
      if (opts.own > 0) {
        const og = ctx.createGain();
        og.gain.value = opts.own;
        og.connect(ctx.destination);
        const s = ctx.createBufferSource();
        s.buffer = own;
        s.connect(og);
        s.start(0);
      }
      const sound = await ctx.startRendering();
      const k = Math.min(1, 1920 / Math.max(vt.displayWidth, vt.displayHeight));
      const W = even(vt.displayWidth * k), H = even(vt.displayHeight * k);
      const out = await videoOut(M, W, H, true);
      if (!out.asrc) throw mine(NO_SOUND());
      let last = -1;
      for await (const s of new M.VideoSampleSink(vt).samples()) {
        const ts = s.timestamp - first;
        if (ts < 0 || ts >= dur || (last >= 0 && ts - last < 1 / 30 - 0.002)) { s.close(); continue; }
        s.drawWithFit(out.g, { fit: 'fill' });
        s.close();
        await out.vsrc.add(ts, 1 / 30);
        last = ts;
        onStep(Math.min(0.99, ts / dur));
      }
      await out.asrc.add(sound);
      out.vsrc.close();
      out.asrc.close();
      await out.output.finalize();
      const res = new File([out.output.target.buffer], `${baseName(video.name)} (music).mp4`, { type: 'video/mp4' });
      res.note = `${clock(dur)} · ${size(res.size)}`;
      return res;
    } finally { input.dispose?.(); }
  }
  function mountMusic(pane) {
    let video = null, song = null;
    pane.innerHTML = `<p class="muted small" data-k="about"></p>
      <div class="s11-row">${btn('pick', t('Choose a video'))}<span class="small s11-name"></span></div>
      <div class="s11-row">${btn('song', t('Choose the music'))}<span class="small s11-song"></span></div>
      <div class="s11-row"><label style="flex: 1"><span data-k="mv"></span><input type="range" data-s11="mv" min="0" max="100" value="80"></label></div>
      <div class="s11-row"><label style="flex: 1"><span data-k="ov"></span><input type="range" data-s11="ov" min="0" max="100" value="30"></label></div>
      <div class="s11-row"><label><input type="checkbox" data-s11="loop" checked> <span data-k="loop"></span></label></div>
      <div class="s11-row">${btn('go', t('Put the music on'), 'btn')}</div>`;
    $('[data-k=about]', pane).textContent = t('Put a song under a video for Status, Reels or a family video. The music fades out at the end. Done on this device.');
    $('[data-k=mv]', pane).textContent = t('Music volume');
    $('[data-k=ov]', pane).textContent = t('Video\'s own sound');
    $('[data-k=loop]', pane).textContent = t('Repeat the music if the video is longer');
    const paint = () => {
      $('.s11-name', pane).textContent = video ? `${video.name} · ${size(video.size)}` : '';
      $('.s11-song', pane).textContent = song ? song.name : '';
      $('[data-s11=go]', pane).disabled = api.busy() || !video || !song;
    };
    const set = (f) => { if (!f) return; if (/^video\//.test(f.type) || /\.(mp4|mov|m4v|webm|mkv)$/i.test(f.name)) video = f; else song = f; api.setResults([]); paint(); };
    const run = () => job('ftmusic', async () => {
      const opts = { music: Number($('[data-s11=mv]', pane).value) / 100, own: Number($('[data-s11=ov]', pane).value) / 100, loop: $('[data-s11=loop]', pane).checked };
      api.say(t('Reading the sound…'));
      const out = await musicOnVideo(video, song, opts, (p) => api.say(t('Making the video… {pct}%', { pct: Math.round(p * 100) })));
      return { files: out, say: t('Done: {name}', { name: out.name }) };
    });
    on(pane, { pick: () => api.pick(VIDEO, (fs) => { video = fs[0] || video; api.setResults([]); paint(); }), song: () => api.pick(AV, (fs) => { song = fs[0] || song; api.setResults([]); paint(); }), go: run });
    return { paint, set, run };
  }

  // ---------- PDF to Word ----------
  const xmlEsc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c])).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/g, '');
  const RTL = /[\u0590-\u08ff\ufb1d-\ufdff\ufe70-\ufeff]/;
  async function pdfjs() {
    await loadScript(PDFJS);
    const lib = window.pdfjsLib;
    if (!lib) throw mine(t('Something went wrong. Try again.'));
    lib.GlobalWorkerOptions.workerSrc = PDF_WORKER;
    return lib;
  }
  // The words of a page as paragraphs: { text, size (letters' height), bold, rtl }
  function paragraphsOf(items, lib, vp, styles) {
    const words = [];
    for (const it of items) {
      if (!it.str || !it.str.trim()) continue;
      const m = lib.Util.transform(vp.transform, it.transform);
      const h = Math.hypot(m[2], m[3]) || 10;
      const font = (styles[it.fontName]?.fontFamily || '') + ' ' + (it.fontName || '');
      words.push({ x: m[4], y: m[5], w: it.width || h * it.str.length * 0.5, h, str: it.str, bold: /bold|black|heavy/i.test(font), rtl: it.dir === 'rtl' || RTL.test(it.str) });
    }
    // Lines: words at the same height
    words.sort((a, b) => a.y - b.y || a.x - b.x);
    const lines = [];
    for (const w of words) {
      const line = lines.find((l) => Math.abs(l.y - w.y) < Math.max(2, Math.min(l.h, w.h) * 0.5));
      if (line) { line.words.push(w); line.h = Math.max(line.h, w.h); } else lines.push({ y: w.y, h: w.h, words: [w] });
    }
    lines.sort((a, b) => a.y - b.y);
    for (const l of lines) {
      l.rtl = l.words.filter((w) => w.rtl).length > l.words.length / 2;
      l.words.sort((a, b) => (l.rtl ? b.x - a.x : a.x - b.x));
      let text = '';
      let end = null;
      for (const w of l.words) {
        if (end !== null && Math.abs((l.rtl ? end - (w.x + w.w) : w.x - end)) > w.h * 0.15 && !/\s$/.test(text) && !/^\s/.test(w.str)) text += ' ';
        text += w.str;
        end = l.rtl ? w.x : w.x + w.w;
      }
      l.text = text.replace(/\s+/g, ' ').trim();
      l.x = Math.min(...l.words.map((w) => w.x));
      l.right = Math.max(...l.words.map((w) => w.x + w.w));
      l.bold = l.words.every((w) => w.bold);
    }
    // Paragraphs: lines close together with the same size of letters
    const paras = [];
    let p = null;
    for (const [i, l] of lines.entries()) {
      const prev = lines[i - 1];
      const gap = prev ? l.y - prev.y : 0;
      const same = p && Math.abs(l.h - p.size) < p.size * 0.15 && gap < l.h * 1.9 && l.bold === p.bold;
      if (same) { p.text += (p.text.endsWith('-') && !p.rtl ? '' : ' ') + l.text; if (p.text.endsWith('-')) p.text = p.text.slice(0, -1); }
      else { p = { text: l.text, size: l.h, bold: l.bold, rtl: l.rtl }; paras.push(p); }
    }
    return paras;
  }
  async function pdfToWord(file, onStep = () => {}) {
    const lib = await pdfjs();
    let doc;
    try { doc = await lib.getDocument({ data: new Uint8Array(await file.arrayBuffer()) }).promise; } catch (err) {
      if (err?.name === 'PasswordException') throw mine(t('{name} is locked with a password. Unlock it first (Lock or unlock a PDF).', { name: file.name }));
      throw mine(t('{name} can\'t be read here.', { name: file.name }));
    }
    const pages = [];
    const pics = [];
    try {
      const n = Math.min(doc.numPages, 300);
      for (let i = 1; i <= n; i++) {
        onStep(i, n);
        const page = await doc.getPage(i);
        const vp = page.getViewport({ scale: 1 });
        const tc = await page.getTextContent();
        const paras = paragraphsOf(tc.items, lib, vp, tc.styles || {});
        if (paras.length) pages.push({ paras, w: vp.width, h: vp.height });
        else {
          // A scan: the page as a picture
          const s = Math.min(2, 1600 / Math.max(vp.width, vp.height));
          const v2 = page.getViewport({ scale: s });
          const c = Object.assign(document.createElement('canvas'), { width: Math.round(v2.width), height: Math.round(v2.height) });
          const g = c.getContext('2d');
          g.fillStyle = '#fff';
          g.fillRect(0, 0, c.width, c.height);
          await page.render({ canvasContext: g, viewport: v2 }).promise;
          const blob = await new Promise((r) => c.toBlob(r, 'image/jpeg', 0.85));
          pics.push(blob);
          pages.push({ pic: pics.length, w: vp.width, h: vp.height });
        }
        page.cleanup?.();
        if (i % 5 === 0) await tick();
      }
    } finally { doc.destroy?.(); }
    // The usual size of letters: bigger ones are headings
    const sizes = pages.flatMap((pg) => (pg.paras || []).map((x) => x.size)).sort((a, b) => a - b);
    const body = sizes[Math.floor(sizes.length / 2)] || 11;
    const run = (text, rtl, bold, half) => `<w:r><w:rPr>${bold ? '<w:b/><w:bCs/>' : ''}${rtl ? '<w:rtl/>' : ''}${half ? `<w:sz w:val="${half}"/><w:szCs w:val="${half}"/>` : ''}</w:rPr><w:t xml:space="preserve">${xmlEsc(text)}</w:t></w:r>`;
    const xml = [];
    pages.forEach((pg, i) => {
      if (i) xml.push('<w:p><w:r><w:br w:type="page"/></w:r></w:p>');
      if (pg.pic) {
        const cx = Math.round(Math.min(6.3, pg.w / 72) * 914400), cy = Math.round(cx * (pg.h / pg.w));
        xml.push(`<w:p><w:r><w:drawing><wp:inline><wp:extent cx="${cx}" cy="${cy}"/><wp:docPr id="${pg.pic}" name="Page ${i + 1}"/><a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:pic><pic:nvPicPr><pic:cNvPr id="${pg.pic}" name="page${pg.pic}.jpg"/><pic:cNvPicPr/></pic:nvPicPr><pic:blipFill><a:blip r:embed="rIdP${pg.pic}"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill><pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="${cx}" cy="${cy}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr></pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing></w:r></w:p>`);
        return;
      }
      for (const p of pg.paras) {
        const k = p.size / body;
        const style = k > 1.6 ? 'Heading1' : k > 1.25 ? 'Heading2' : '';
        const half = style ? 0 : Math.round(Math.max(8, Math.min(28, p.size * 0.75 * 1.05)) * 2);
        xml.push(`<w:p><w:pPr>${style ? `<w:pStyle w:val="${style}"/>` : ''}${p.rtl ? '<w:bidi/><w:jc w:val="right"/>' : ''}</w:pPr>${run(p.text, p.rtl, p.bold && !style, half)}</w:p>`);
      }
    });
    if (!window.More) await loadMore();
    const enc = (s) => new Blob([s], { type: 'application/xml' });
    const NS = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture"';
    const first = pages[0] || { w: 595, h: 842 };
    const twip = (pt) => Math.round(pt * 20);
    const files = [
      { name: '[Content_Types].xml', blob: enc('<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Default Extension="jpg" ContentType="image/jpeg"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/><Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/></Types>') },
      { name: '_rels/.rels', blob: enc('<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>') },
      { name: 'word/_rels/document.xml.rels', blob: enc(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rIdS" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>${pics.map((_, i) => `<Relationship Id="rIdP${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="media/page${i + 1}.jpg"/>`).join('')}</Relationships>`) },
      { name: 'word/styles.xml', blob: enc('<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="Calibri" w:hAnsi="Calibri" w:cs="Arial"/><w:sz w:val="22"/><w:szCs w:val="22"/></w:rPr></w:rPrDefault><w:pPrDefault><w:pPr><w:spacing w:after="120" w:line="264" w:lineRule="auto"/></w:pPr></w:pPrDefault></w:docDefaults><w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/></w:style><w:style w:type="paragraph" w:styleId="Heading1"><w:name w:val="heading 1"/><w:basedOn w:val="Normal"/><w:next w:val="Normal"/><w:pPr><w:keepNext/><w:spacing w:before="240" w:after="120"/><w:outlineLvl w:val="0"/></w:pPr><w:rPr><w:b/><w:bCs/><w:sz w:val="36"/><w:szCs w:val="36"/></w:rPr></w:style><w:style w:type="paragraph" w:styleId="Heading2"><w:name w:val="heading 2"/><w:basedOn w:val="Normal"/><w:next w:val="Normal"/><w:pPr><w:keepNext/><w:spacing w:before="200" w:after="80"/><w:outlineLvl w:val="1"/></w:pPr><w:rPr><w:b/><w:bCs/><w:sz w:val="28"/><w:szCs w:val="28"/></w:rPr></w:style></w:styles>') },
      { name: 'word/document.xml', blob: enc(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<w:document ${NS}><w:body>${xml.join('')}<w:sectPr><w:pgSz w:w="${twip(first.w)}" w:h="${twip(first.h)}"/><w:pgMar w:top="1134" w:right="1134" w:bottom="1134" w:left="1134" w:header="567" w:footer="567" w:gutter="0"/></w:sectPr></w:body></w:document>`) },
      ...pics.map((b, i) => ({ name: `word/media/page${i + 1}.jpg`, blob: b })),
    ];
    const zip = await window.More.makeZip(files);
    const out = new File([zip], `${baseName(file.name)}.docx`, { type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' });
    out.note = t('{n} pages', { n: pages.length }) + ' · ' + size(out.size);
    return { file: out, pages: pages.length, scans: pics.length };
  }
  function mountPdfWord(pane) {
    let file = null;
    pane.innerHTML = `<p class="muted small" data-k="about"></p>
      <div class="s11-row">${btn('pick', t('Choose a PDF'))}<span class="small s11-name"></span></div>
      <div class="s11-row">${btn('go', t('Make the Word file'), 'btn')}</div>`;
    $('[data-k=about]', pane).textContent = t('Turn a PDF into a Word file (.docx) you can change: paragraphs and headings, Arabic and other right-to-left writing too. Scanned pages come in as pictures. Done on this device.');
    const paint = () => {
      $('.s11-name', pane).textContent = file ? `${file.name} · ${size(file.size)}` : '';
      $('[data-s11=go]', pane).disabled = api.busy() || !file;
    };
    const set = (f) => { if (f) { file = f; api.setResults([]); paint(); } };
    const run = () => job('ftpdfword', async () => {
      const r = await pdfToWord(file, (i, n) => api.say(t('Reading page {i} of {n}…', { i, n })));
      return { files: r.file, say: r.scans ? t('Done: {n} pages ({s} scanned pages as pictures).', { n: r.pages, s: r.scans }) : t('Done: {n} pages.', { n: r.pages }) };
    });
    on(pane, { pick: () => api.pick('application/pdf,.pdf', (fs) => set(fs[0])), go: run });
    return { paint, set, run };
  }

  // ---------- File tools panes ----------
  const MOUNTS = { mp3: mountMp3, ring: mountRing, karaoke: mountKaraoke, rev: mountRev, music: mountMusic, pdfword: mountPdfWord };
  const panes = {};
  function mount(name, pane, a) {
    api = a;
    style();
    if (panes[name] || !MOUNTS[name]) return panes[name];
    panes[name] = MOUNTS[name](pane);
    panes[name].paint();
    return panes[name];
  }
  const paint = () => { for (const p of Object.values(panes)) p.paint(); };
  window.Super11 = { mount, paint, panes, soundOf, mp3Of, aacOf, cut, removeVoice, reverseVideo, musicOnVideo, pdfToWord, paragraphsOf };
})();
