// OmniBeam: six File tools of 2026-12-25, loaded by ftools.js the first time one of their tabs is shown. Everything
// is done in this browser: no file is uploaded.
//   - Make it louder (Video and sound): a quiet song, voice note, recording or video made louder to a set level
//     (the loudness of its loud parts is measured first, like streaming apps do), with a limiter so it never
//     crackles, quiet and loud parts evened out if wanted, and a fade in / fade out. A video keeps its picture
//     as it is (only its sound is made again), so it is quick.
//   - Text or logo on a video (Video and sound): a line of text (a name, a price, "© …") and/or a logo picture
//     written on every frame, in a corner, the top, the middle or the bottom.
//   - Sound to video (Video and sound): a song, voice note or podcast as an MP4 with moving bars or a moving wave
//     over a colour or a picture, with a title: to post sound on Status, Reels, TikTok or YouTube.
//   - Crop a PDF (PDF): the white margins cut off every page by themselves, or one box drawn on the first page
//     used for all of them (CropBox + MediaBox, pdf-lib); nothing else in the PDF changes.
//   - CSV and Excel (Files): CSV/TSV files as an Excel file (numbers as numbers, several CSVs as sheets of one
//     file), Excel sheets as CSV (UTF-8, opens right in Excel with Arabic or other writing) or JSON, with a look
//     at the first rows.
//   - Adjust a photo (Photos): light, contrast, colour, warmth, vignette, ready looks (Vivid, Warm, Black and
//     white…), turn, mirror and cut to a shape (square, 4:5, 9:16, 16:9); one photo or many with the same changes.
// Uses app.js's helpers ($, t, toast, escapeHtml, formatSize, loadScript, wsSend, loadMore) directly.
'use strict';
(function () {
  const MEDIABUNNY = '/mediabunny.js?v=1.63.0-4';
  const S11 = '/super11.js?v=2';
  const PDFLIB = '/pdf-lib.js?v=1.17.1';
  const PDFJS = '/pdfjs/pdf.min.js?v=3.11.174';
  const PDF_WORKER = '/pdfjs/pdf.worker.min.js?v=3.11.174';
  const AV = 'audio/*,video/*,.mp3,.m4a,.aac,.wav,.ogg,.oga,.opus,.flac,.weba,.webm,.mp4,.mov,.m4v,.mkv,.amr,.3gp';
  const AUDIO = 'audio/*,.mp3,.m4a,.aac,.wav,.ogg,.oga,.opus,.flac,.weba,.amr,video/*,.mp4,.mov,.m4v,.webm,.mkv';
  const VIDEO = 'video/*,.mp4,.mov,.m4v,.webm,.mkv';
  const SHEETS = '.csv,.tsv,.txt,.xlsx,text/csv,text/tab-separated-values,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
  const mine = (msg) => Object.assign(new Error(msg), { mine: 1 });
  const stat = (kind) => { try { wsSend({ type: 'stat', kind }); } catch {} };
  const baseName = (name) => String(name || 'file').replace(/\.[^./]*$/, '') || 'file';
  const size = (n) => (typeof formatSize === 'function' ? formatSize(n) : `${Math.round(n / 1024)} KB`);
  const esc = (s) => escapeHtml(String(s));
  const tick = () => new Promise((r) => setTimeout(r, 0));
  const even = (n) => Math.max(2, Math.round(n / 2) * 2);
  const clock = (s) => { s = Math.max(0, Math.round(s)); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };
  const canvasOf = (w, h) => Object.assign(document.createElement('canvas'), { width: w, height: h });
  const blobOf = (c, type = 'image/jpeg', q = 0.92) => new Promise((r) => c.toBlob(r, type, q));
  const isVideo = (f) => /^video\//.test(f.type) || /\.(mp4|mov|m4v|webm|mkv|3gp)$/i.test(f.name);
  const isPic = (f) => /^image\//.test(f.type) || /\.(jpe?g|png|webp|gif|bmp|avif)$/i.test(f.name);
  const NO_VIDEO = () => t('This browser can\'t change this video. Chrome, Edge and Safari can.');
  const RTL = /[\u0590-\u08ff\ufb1d-\ufdff\ufe70-\ufeff]/;
  const s11 = () => loadScript(S11).then(() => window.Super11);
  let api = null;

  const STYLE = `
.s15-row { display: flex; gap: 8px; flex-wrap: wrap; align-items: center; margin: 8px 0; }
.s15-row label { display: flex; gap: 6px; align-items: center; }
.s15-row select, .s15-row input[type=text], .s15-row input[type=number] { padding: 8px 10px; border-radius: 10px; border: 1px solid rgba(127,127,127,.35); background: transparent; color: inherit; font: inherit; min-width: 0; }
.s15-row input[type=text] { flex: 1; min-width: 160px; }
.s15-row input[type=color] { width: 40px; height: 34px; padding: 0; border: 0; background: none; }
.s15-sliders { display: grid; grid-template-columns: auto 1fr 3em; gap: 6px 10px; align-items: center; margin: 8px 0; }
.s15-sliders output { text-align: end; font-variant-numeric: tabular-nums; opacity: .8; }
.s15-chips { display: flex; gap: 6px; flex-wrap: wrap; margin: 8px 0; }
.s15-chips button { border: 0; border-radius: 999px; padding: 6px 12px; background: rgba(127,127,127,.14); color: inherit; font: inherit; font-size: 13px; font-weight: 600; cursor: pointer; }
.s15-chips button[aria-pressed=true] { background: var(--accent, #5248e8); color: #fff; }
.s15-chips button[data-bg][aria-pressed=true] { outline: 3px solid var(--accent, #5248e8); outline-offset: 2px; }
.s15-stage { position: relative; display: flex; justify-content: center; align-items: center; min-height: 60px; background: repeating-conic-gradient(rgba(127,127,127,.18) 0 25%, transparent 0 50%) 0 0 / 16px 16px; border-radius: 12px; overflow: hidden; margin: 8px 0; }
.s15-stage canvas { display: block; max-width: 100%; max-height: 46vh; touch-action: none; }
.s15-stage .band { position: absolute; border: 2px dashed #fff; box-shadow: 0 0 0 9999px rgba(0,0,0,.45); pointer-events: none; }
.s15-stage[hidden], .s15-stage .band[hidden], .s15-sliders[hidden], .s15-row[hidden] { display: none; }
.s15-table { overflow: auto; max-height: 34vh; border-radius: 10px; margin: 8px 0; box-shadow: inset 0 0 0 1px rgba(127,127,127,.25); }
.s15-table table { border-collapse: collapse; font-size: 12.5px; }
.s15-table td { padding: 4px 8px; border: 1px solid rgba(127,127,127,.2); white-space: nowrap; max-width: 18em; overflow: hidden; text-overflow: ellipsis; unicode-bidi: plaintext; }
.s15-table td.n { text-align: end; font-variant-numeric: tabular-nums; }
.s15-table[hidden] { display: none; }
`;
  let styled = false;
  function style() {
    if (styled) return;
    styled = true;
    document.head.appendChild(Object.assign(document.createElement('style'), { textContent: STYLE }));
  }
  const btn = (act, label, cls = 'btn ghost') => `<button type="button" class="${cls}" data-s15="${act}">${esc(label)}</button>`;
  const on = (pane, handlers) => pane.addEventListener('click', (e) => {
    const b = e.target.closest('button[data-s15]');
    if (b && handlers[b.dataset.s15]) handlers[b.dataset.s15](b, e);
  });
  const opt = (sel, labels) => { [...sel.options].forEach((o, i) => { if (labels[i] != null) o.textContent = labels[i]; }); };
  // A tool's run: busy while it works, its result in the list, a plain message when it fails
  async function job(name, fn, fail = NO_VIDEO) {
    if (api.busy()) return;
    api.setBusy(true);
    try {
      const out = await fn();
      if (out) api.setResults([].concat(out.files || out));
      if (out?.say) api.say(out.say);
      stat(name);
    } catch (err) {
      if (!err?.mine) console.warn(name, err);
      api.say(err?.mine ? err.message : fail());
    } finally { api.setBusy(false); }
  }
  async function mb() {
    await loadScript(MEDIABUNNY);
    const M = window.Mediabunny;
    if (!M || !window.VideoDecoder || !window.VideoEncoder) throw mine(NO_VIDEO());
    return M;
  }
  const inputOf = (M, file) => new M.Input({ source: new M.BlobSource(file), formats: [M.MP4, M.QTFF, M.WEBM, M.MATROSKA].filter(Boolean) });

  // ======================================================================================
  // Make it louder
  // ======================================================================================
  const LEVELS = { a: -18, b: -14, c: -11 }; // dBFS of the loud parts' RMS: a bit louder, louder, much louder
  const CEIL = 0.89; // -1 dBFS: the limiter's ceiling
  const db = (v) => 10 ** (v / 20);
  // The loudness of the parts that are not quiet: 400 ms windows, those within 20 dB of the loudest kept
  // (a rough version of how LUFS leaves out silence), their power averaged
  function loudness(chans, rate) {
    const n = chans[0].length, w = Math.max(1, Math.round(rate * 0.4));
    const pw = [];
    for (let a = 0; a + w <= n || (a === 0 && n); a += w) {
      let s = 0;
      const end = Math.min(n, a + w);
      for (const d of chans) for (let i = a; i < end; i += 2) s += d[i] * d[i];
      pw.push(s / (Math.ceil((end - a) / 2) * chans.length));
      if (end >= n) break;
    }
    const top = Math.max(...pw, 1e-12);
    const kept = pw.filter((p) => p > top / 100 && p > 1e-9);
    if (!kept.length) return 0;
    return Math.sqrt(kept.reduce((s, p) => s + p, 0) / kept.length);
  }
  // The gain chain, run on pieces of sound one after another (its state carries on between pieces):
  // gain -> evener (a slow compressor) -> limiter (instant attack, 80 ms release) -> fades
  class Louder {
    constructor(rate, opts) {
      this.rate = rate;
      this.gain = 1;
      this.even = !!opts.even;
      this.fin = Math.max(0, opts.fadeIn || 0);
      this.fout = Math.max(0, opts.fadeOut || 0);
      this.dur = opts.dur || 0;
      this.env = 0; this.cenv = 0;
      this.rel = Math.exp(-1 / (rate * 0.08));
      this.catk = Math.exp(-1 / (rate * 0.01));
      this.crel = Math.exp(-1 / (rate * 0.25));
      // The evener starts 8 dB under the level asked for (on the peaks, after the gain)
      this.thr = db((LEVELS[opts.level] ?? LEVELS.b) - 8 + 3);
      this.peak = 0;
    }
    // chans: Float32Arrays (changed in place), at = the time of their first frame (s); limit false = measure only
    run(chans, at = 0, limit = true) {
      const n = chans[0].length, rate = this.rate, g0 = this.gain;
      for (let i = 0; i < n; i++) {
        let m = 0;
        for (const d of chans) { const v = Math.abs(d[i]); if (v > m) m = v; }
        let g = g0;
        if (this.even) {
          const x = m * g0;
          this.cenv = x > this.cenv ? x + (this.cenv - x) * this.catk : x + (this.cenv - x) * this.crel;
          // above the threshold the level grows at a third of the speed (3:1)
          if (this.cenv > this.thr) g *= (this.thr / this.cenv) ** (2 / 3);
        }
        if (limit) {
          const y = m * g;
          this.env = y > this.env ? y : this.env * this.rel + y * (1 - this.rel);
          if (this.env > CEIL) g *= CEIL / this.env;
          const t2 = at + i / rate;
          if (this.fin && t2 < this.fin) g *= t2 / this.fin;
          if (this.fout && this.dur && t2 > this.dur - this.fout) g *= Math.max(0, (this.dur - t2) / this.fout);
        }
        for (const d of chans) d[i] *= g;
        if (m * g > this.peak) this.peak = m * g;
      }
    }
  }
  // How much gain the sound needs to reach the level (measured after the evener when it is on)
  function gainFor(buf, opts) {
    const want = db(LEVELS[opts.level] ?? LEVELS.b);
    const chans = [...Array(Math.min(2, buf.numberOfChannels))].map((_, c) => buf.getChannelData(c));
    const now = loudness(chans, buf.sampleRate);
    if (!now) return { gain: 1, now: 0 };
    const clamp = (g) => Math.max(0.25, Math.min(40, g));
    let gain = clamp(want / now);
    // With the evener on, the loud parts come out quieter: measure through it and make up the difference (twice)
    if (opts.even) {
      for (let k = 0; k < 2; k++) {
        const copy = chans.map((d) => d.slice());
        const L = new Louder(buf.sampleRate, { even: true, level: opts.level });
        L.gain = gain;
        L.run(copy, 0, false);
        const got = loudness(copy, buf.sampleRate);
        if (!got) break;
        gain = clamp(gain * (want / got));
      }
    }
    return { gain, now };
  }
  const dbText = (v) => `${v >= 0 ? '+' : ''}${Math.round(20 * Math.log10(v))} dB`;
  async function louderSound(file, opts, onStep = () => {}) {
    const S = await s11();
    const buf = await S.soundOf(file, (p) => onStep(p * 0.4));
    if (buf.duration > 3 * 3600) throw mine(t('{name} is too long (up to 3 hours).', { name: file.name }));
    const { gain, now } = gainFor(buf, opts);
    if (!now) throw mine(t('No sound could be heard in {name}.', { name: file.name }));
    const ch = Math.min(2, buf.numberOfChannels);
    const out = new AudioBuffer({ numberOfChannels: ch, length: buf.length, sampleRate: buf.sampleRate });
    const chans = [...Array(ch)].map((_, c) => { const d = buf.getChannelData(c).slice(); return d; });
    const L = new Louder(buf.sampleRate, { ...opts, dur: buf.duration });
    L.gain = gain;
    const STEP = buf.sampleRate * 10;
    for (let a = 0; a < buf.length; a += STEP) {
      L.run(chans.map((d) => d.subarray(a, a + STEP)), a / buf.sampleRate);
      onStep(0.4 + (a / buf.length) * 0.3);
      await tick();
    }
    chans.forEach((d, c) => out.copyToChannel(d, c));
    let blob = null, ext = 'mp3';
    if (opts.format === 'm4a') { blob = await S.aacOf(out).catch(() => null); ext = 'm4a'; }
    if (!blob) { blob = await S.mp3Of(out, 192, (p) => onStep(0.7 + p * 0.3)); ext = 'mp3'; }
    const res = new File([blob], `${baseName(file.name)} (louder).${ext}`, { type: ext === 'mp3' ? 'audio/mpeg' : 'audio/mp4' });
    res.note = `${dbText(gain)} · ${clock(buf.duration)} · ${size(res.size)}`;
    res.gain = gain;
    return res;
  }
  // A video: its picture copied as it is, its sound made again through the chain
  async function louderVideo(file, opts, onStep = () => {}) {
    const S = await s11();
    const buf = await S.soundOf(file, (p) => onStep(p * 0.3));
    const { gain, now } = gainFor(buf, opts);
    if (!now) throw mine(t('No sound could be heard in {name}.', { name: file.name }));
    const M = await mb();
    const input = inputOf(M, file);
    try {
      const at = await input.getPrimaryAudioTrack().catch(() => null);
      if (!at) throw mine(t('No sound could be heard in {name}.', { name: file.name }));
      const first = await at.getFirstTimestamp().catch(() => 0);
      const L = new Louder(at.sampleRate || buf.sampleRate, { ...opts, dur: buf.duration });
      L.gain = gain;
      const output = new M.Output({ format: new M.Mp4OutputFormat({ fastStart: 'in-memory' }), target: new M.BufferTarget() });
      const conv = await M.Conversion.init({ input, output, showWarnings: false, tracks: 'primary',
        audio: { process: (sample) => {
          const ch = sample.numberOfChannels, n = sample.numberOfFrames;
          const chans = [...Array(ch)].map((_, c) => { const d = new Float32Array(n); sample.copyTo(d, { planeIndex: c, format: 'f32-planar' }); return d; });
          L.run(chans.slice(0, 2), sample.timestamp - first);
          for (let c = 2; c < ch; c++) chans[c].fill(0);
          const data = new Float32Array(n * ch);
          chans.forEach((d, c) => data.set(d, c * n));
          return new M.AudioSample({ data, format: 'f32-planar', numberOfChannels: ch, sampleRate: sample.sampleRate, timestamp: sample.timestamp });
        } } });
      if (!conv.isValid || !conv.utilizedTracks.some((tr) => tr.type === 'audio')) throw mine(NO_VIDEO());
      conv.onProgress = (p) => onStep(0.3 + p * 0.7);
      await conv.execute();
      const b = output.target.buffer;
      if (!b || !b.byteLength) throw mine(t('Something went wrong. Try again.'));
      const res = new File([b], `${baseName(file.name)} (louder).mp4`, { type: 'video/mp4' });
      res.note = `${dbText(gain)} · ${clock(buf.duration)} · ${size(res.size)}`;
      res.gain = gain;
      return res;
    } finally { try { input.dispose(); } catch {} }
  }
  function mountLoud(pane) {
    let file = null;
    pane.innerHTML = `<p class="muted small" data-k="about"></p>
      <div class="s15-row">${btn('pick', t('Choose a sound or video'))}<span class="small" data-k="n"></span></div>
      <div class="s15-row"><label><span data-k="lv"></span><select data-s15="level"><option value="a"></option><option value="b" selected></option><option value="c"></option></select></label>
        <label data-k="fmtbox"><span data-k="fmt"></span><select data-s15="fmt"><option value="mp3">MP3</option><option value="m4a">M4A</option></select></label></div>
      <div class="s15-row"><label><input type="checkbox" data-s15="even" checked> <span data-k="even"></span></label></div>
      <div class="s15-row"><label><span data-k="fi"></span><select data-s15="fin"><option value="0" selected></option><option value="1">1 s</option><option value="2">2 s</option><option value="3">3 s</option></select></label>
        <label><span data-k="fo"></span><select data-s15="fout"><option value="0" selected></option><option value="1">1 s</option><option value="2">2 s</option><option value="3">3 s</option><option value="5">5 s</option></select></label></div>
      <div class="s15-row">${btn('go', t('Make it louder'), 'btn')}</div>`;
    $('[data-k=about]', pane).textContent = t('Make a quiet song, voice note, recording or video louder without crackling. Quiet and loud parts can be evened out, so every word is heard. A video keeps its picture as it is. Done on this device.');
    $('[data-k=lv]', pane).textContent = t('How loud');
    opt($('[data-s15=level]', pane), [t('A bit louder'), t('Louder'), t('Much louder')]);
    $('[data-k=fmt]', pane).textContent = t('Save as');
    $('[data-k=even]', pane).textContent = t('Even out quiet and loud parts');
    $('[data-k=fi]', pane).textContent = t('Fade in');
    $('[data-k=fo]', pane).textContent = t('Fade out');
    for (const s of pane.querySelectorAll('[data-s15=fin],[data-s15=fout]')) s.options[0].textContent = t('No');
    const paint = () => {
      $('[data-k=n]', pane).textContent = file ? `${file.name} · ${size(file.size)}` : '';
      $('[data-k=fmtbox]', pane).hidden = !!file && isVideo(file);
      $('[data-s15=go]', pane).disabled = api.busy() || !file;
    };
    const set = (fs) => { const f = fs.find((x) => /^(audio|video)\//.test(x.type) || /\.(mp3|m4a|aac|wav|ogg|oga|opus|flac|weba|webm|mp4|mov|m4v|mkv|amr|3gp)$/i.test(x.name)); if (f) { file = f; api.setResults([]); api.say(''); paint(); } };
    const opts = () => ({ level: $('[data-s15=level]', pane).value, even: $('[data-s15=even]', pane).checked, fadeIn: Number($('[data-s15=fin]', pane).value), fadeOut: Number($('[data-s15=fout]', pane).value), format: $('[data-s15=fmt]', pane).value });
    const run = () => job('ftloud', async () => {
      api.say(t('Reading the sound…'));
      const step = (p) => api.say(t('Making it louder… {pct}%', { pct: Math.round(p * 100) }));
      const out = isVideo(file) ? await louderVideo(file, opts(), step) : await louderSound(file, opts(), step);
      return { files: out, say: out.gain < 1.05 ? t('Done. It was already loud, so only a little changed.') : t('Done: {db} louder.', { db: dbText(out.gain) }) };
    });
    on(pane, { pick: () => api.pick(AV, set), go: run });
    return { paint, set, run, opts };
  }

  // ======================================================================================
  // Text or logo on a video
  // ======================================================================================
  const PLACES = ['tl', 't', 'tr', 'm', 'bl', 'b', 'br'];
  function wrap(g, text, max) {
    const out = [];
    for (const para of String(text).split(/\n/)) {
      let line = '';
      for (const w of para.split(/\s+/)) {
        const tryL = line ? `${line} ${w}` : w;
        if (g.measureText(tryL).width > max && line) { out.push(line); line = w; } else line = tryL;
      }
      out.push(line);
    }
    return out.filter((l, i, a) => l || a.length === 1).slice(0, 6);
  }
  // Draws the text and logo on a frame (g is W x H). o = { text, logo (ImageBitmap), place, size, colour, box, alpha }
  function drawOverlay(g, W, H, o) {
    const base = Math.min(W, H);
    const px = Math.round(base * ({ s: 0.045, m: 0.065, l: 0.095 }[o.size] || 0.065));
    const pad = Math.round(base * 0.045);
    const p = o.place || 'br';
    const ax = /l$/.test(p) ? 'l' : /r$/.test(p) ? 'r' : 'c';
    const ay = p[0] === 't' ? 't' : p[0] === 'b' ? 'b' : 'm';
    g.save();
    g.globalAlpha = o.alpha ?? 1;
    let lines = [], lw = 0, lh = px * 1.22;
    if (o.text) {
      g.font = `700 ${px}px system-ui, -apple-system, "Segoe UI", Roboto, "Noto Sans", "Noto Sans Arabic", sans-serif`;
      g.direction = RTL.test(o.text) ? 'rtl' : 'ltr';
      lines = wrap(g, o.text, W - pad * 2 - (o.logo ? px * 2.4 : 0));
      lw = Math.max(...lines.map((l) => g.measureText(l).width), 0);
    }
    const lgH = o.logo ? Math.round(Math.max(px * 1.8, Math.min(base * 0.22, lines.length * lh || px * 2.4))) : 0;
    const lgW = o.logo ? Math.round(lgH * (o.logo.width / o.logo.height)) : 0;
    const gap = o.logo && lines.length ? Math.round(px * 0.5) : 0;
    const blockW = lgW + gap + lw, blockH = Math.max(lgH, lines.length * lh);
    const x0 = ax === 'l' ? pad : ax === 'r' ? W - pad - blockW : (W - blockW) / 2;
    const y0 = ay === 't' ? pad : ay === 'b' ? H - pad - blockH : (H - blockH) / 2;
    if (o.box && (lines.length || o.logo)) {
      g.fillStyle = 'rgba(0,0,0,.55)';
      const r = px * 0.3;
      g.beginPath();
      if (g.roundRect) g.roundRect(x0 - r, y0 - r, blockW + r * 2, blockH + r * 2, r); else g.rect(x0 - r, y0 - r, blockW + r * 2, blockH + r * 2);
      g.fill();
    }
    if (o.logo) g.drawImage(o.logo, x0, y0 + (blockH - lgH) / 2, lgW, lgH);
    if (lines.length) {
      g.textBaseline = 'middle';
      g.textAlign = 'left';
      const tx = x0 + lgW + gap;
      const ty = y0 + (blockH - lines.length * lh) / 2 + lh / 2;
      lines.forEach((l, i) => {
        const w = g.measureText(l).width;
        const x = ax === 'r' ? tx + lw - w : ax === 'c' ? tx + (lw - w) / 2 : tx;
        const y = ty + i * lh;
        g.save();
        g.direction = 'ltr';
        if (!o.box) {
          g.shadowColor = 'rgba(0,0,0,.65)';
          g.shadowBlur = px * 0.25;
          g.lineJoin = 'round';
          g.lineWidth = Math.max(2, px * 0.12);
          g.strokeStyle = o.colour === '#111111' ? 'rgba(255,255,255,.85)' : 'rgba(0,0,0,.75)';
          g.strokeText(l, x, y);
          g.shadowBlur = 0;
        }
        g.fillStyle = o.colour || '#ffffff';
        g.fillText(l, x, y);
        g.restore();
      });
    }
    g.restore();
  }
  async function textOnVideo(file, o, onStep = () => {}) {
    const M = await mb();
    const input = inputOf(M, file);
    try {
      const vt = await input.getPrimaryVideoTrack().catch(() => null);
      if (!vt || !(await vt.canDecode())) throw mine(t('{name} can\'t be read here.', { name: file.name }));
      const k = Math.min(1, 1920 / Math.max(vt.displayWidth, vt.displayHeight));
      const W = even(vt.displayWidth * k), H = even(vt.displayHeight * k);
      const canvas = canvasOf(W, H), g = canvas.getContext('2d');
      const output = new M.Output({ format: new M.Mp4OutputFormat({ fastStart: 'in-memory' }), target: new M.BufferTarget() });
      const conv = await M.Conversion.init({ input, output, showWarnings: false, tracks: 'primary',
        video: { width: W, height: H, fit: 'fill', process: (sample) => {
          sample.drawWithFit(g, { fit: 'fill' });
          drawOverlay(g, W, H, o);
          return canvas;
        } } });
      if (!conv.isValid || !conv.utilizedTracks.some((tr) => tr.type === 'video')) throw mine(NO_VIDEO());
      conv.onProgress = (p) => onStep(p);
      await conv.execute();
      const b = output.target.buffer;
      if (!b || !b.byteLength) throw mine(t('Something went wrong. Try again.'));
      const res = new File([b], `${baseName(file.name)} (with text).mp4`, { type: 'video/mp4' });
      res.note = `${W} × ${H} · ${size(res.size)}`;
      return res;
    } finally { try { input.dispose(); } catch {} }
  }
  const PLACE_NAMES = { tl: 'Top left', t: 'Top', tr: 'Top right', m: 'Middle', bl: 'Bottom left', b: 'Bottom', br: 'Bottom right' };
  function mountVText(pane) {
    let file = null, logo = null, logoName = '', still = null;
    pane.innerHTML = `<p class="muted small" data-k="about"></p>
      <div class="s15-row">${btn('pick', t('Choose a video'))}<span class="small" data-k="n"></span></div>
      <div class="s15-row"><input type="text" data-s15="text" maxlength="200"></div>
      <div class="s15-row">${btn('logo', t('Add a logo (optional)'))}<span class="small" data-k="logo"></span>${btn('nologo', t('Remove'), 'btn ghost small')}</div>
      <div class="s15-row"><label><span data-k="place"></span><select data-s15="place">${PLACES.map((p) => `<option value="${p}"${p === 'br' ? ' selected' : ''}></option>`).join('')}</select></label>
        <label><span data-k="size"></span><select data-s15="size"><option value="s"></option><option value="m" selected></option><option value="l"></option></select></label>
        <label><span data-k="col"></span><select data-s15="colour"><option value="#ffffff"></option><option value="#ffd60a"></option><option value="#111111"></option></select></label></div>
      <div class="s15-row"><label><input type="checkbox" data-s15="box"> <span data-k="box"></span></label>
        <label><span data-k="alpha"></span><select data-s15="alpha"><option value="1" selected>100%</option><option value="0.8">80%</option><option value="0.6">60%</option><option value="0.4">40%</option></select></label></div>
      <div class="s15-stage" hidden><canvas></canvas></div>
      <div class="s15-row">${btn('go', t('Put it on the video'), 'btn')}</div>`;
    $('[data-k=about]', pane).textContent = t('Write your name, a price, a date or "©" on a video, and add your logo, before you post or send it. Done on this device.');
    const ti = $('[data-s15=text]', pane);
    ti.placeholder = t('Your text, for example @yourname');
    ti.setAttribute('aria-label', t('Text'));
    $('[data-k=place]', pane).textContent = t('Place');
    opt($('[data-s15=place]', pane), PLACES.map((p) => t(PLACE_NAMES[p])));
    $('[data-k=size]', pane).textContent = t('Size');
    opt($('[data-s15=size]', pane), [t('Small'), t('Medium'), t('Large')]);
    $('[data-k=col]', pane).textContent = t('Colour');
    opt($('[data-s15=colour]', pane), [t('White'), t('Yellow'), t('Black')]);
    $('[data-k=box]', pane).textContent = t('Dark box behind');
    $('[data-k=alpha]', pane).textContent = t('See-through');
    const o = () => ({ text: ti.value.trim(), logo, place: $('[data-s15=place]', pane).value, size: $('[data-s15=size]', pane).value, colour: $('[data-s15=colour]', pane).value, box: $('[data-s15=box]', pane).checked, alpha: Number($('[data-s15=alpha]', pane).value) });
    const stage = $('.s15-stage', pane), cv = $('canvas', stage);
    const preview = () => {
      if (!still) { stage.hidden = true; return; }
      stage.hidden = false;
      const g = cv.getContext('2d');
      g.drawImage(still, 0, 0, cv.width, cv.height);
      drawOverlay(g, cv.width, cv.height, o());
    };
    const grab = async () => {
      still = null;
      const url = URL.createObjectURL(file);
      try {
        const v = Object.assign(document.createElement('video'), { muted: true, playsInline: true, preload: 'auto', src: url });
        await new Promise((r, j) => { v.onloadeddata = r; v.onerror = j; setTimeout(j, 8000); });
        v.currentTime = Math.min(1, (v.duration || 2) / 3);
        await new Promise((r) => { v.onseeked = r; setTimeout(r, 3000); });
        const k = Math.min(1, 720 / Math.max(v.videoWidth, v.videoHeight));
        cv.width = Math.max(2, Math.round(v.videoWidth * k)); cv.height = Math.max(2, Math.round(v.videoHeight * k));
        const c = canvasOf(cv.width, cv.height);
        c.getContext('2d').drawImage(v, 0, 0, c.width, c.height);
        still = c;
      } catch {} finally { URL.revokeObjectURL(url); }
      preview();
    };
    const paint = () => {
      $('[data-k=n]', pane).textContent = file ? `${file.name} · ${size(file.size)}` : '';
      $('[data-k=logo]', pane).textContent = logoName;
      $('[data-s15=nologo]', pane).hidden = !logo;
      $('[data-s15=go]', pane).disabled = api.busy() || !file || (!ti.value.trim() && !logo);
    };
    const set = (fs) => {
      const v = fs.find(isVideo);
      const p = fs.find(isPic);
      if (v) { file = v; api.setResults([]); api.say(''); grab(); }
      if (p) setLogo(p);
      paint();
    };
    const setLogo = async (f) => {
      try { logo = await createImageBitmap(f); logoName = f.name; } catch { api.say(t('This picture could not be opened.')); }
      paint(); preview();
    };
    pane.addEventListener('input', () => { paint(); preview(); });
    pane.addEventListener('change', () => { paint(); preview(); });
    const run = () => job('ftvtext', async () => {
      const out = await textOnVideo(file, o(), (p) => api.say(t('Making the video… {pct}%', { pct: Math.round(p * 100) })));
      return { files: out, say: t('Done: {name}', { name: out.name }) };
    });
    on(pane, {
      pick: () => api.pick(VIDEO, set), go: run,
      logo: () => api.pick('image/*', (fs) => { const p = fs.find(isPic); if (p) setLogo(p); }),
      nologo: () => { logo = null; logoName = ''; paint(); preview(); },
    });
    return { paint, set, run, o, setText: (s) => { ti.value = s; paint(); preview(); } };
  }

  // ======================================================================================
  // Sound to video (moving bars / wave over a colour or a picture)
  // ======================================================================================
  const SHAPES = { sq: [720, 720], tall: [720, 1280], wide: [1280, 720] };
  const BGS = { purple: ['#5248e8', '#b44be0'], night: ['#0f172a', '#334155'], sea: ['#0ea5e9', '#14b8a6'], sun: ['#f97316', '#ec4899'], green: ['#16a34a', '#65a30d'] };
  const WAVE_MAX = 15 * 60;
  const FPS = 25;
  // A small FFT (radix 2, in place) for the bars
  function fft(re, im) {
    const n = re.length;
    for (let i = 1, j = 0; i < n; i++) {
      let bit = n >> 1;
      for (; j & bit; bit >>= 1) j ^= bit;
      j ^= bit;
      if (i < j) { [re[i], re[j]] = [re[j], re[i]]; [im[i], im[j]] = [im[j], im[i]]; }
    }
    for (let len = 2; len <= n; len <<= 1) {
      const a = (-2 * Math.PI) / len, wr = Math.cos(a), wi = Math.sin(a);
      for (let i = 0; i < n; i += len) {
        let cr = 1, ci = 0;
        for (let k = 0; k < len / 2; k++) {
          const p = i + k, q = p + len / 2;
          const tr = re[q] * cr - im[q] * ci, tii = re[q] * ci + im[q] * cr;
          re[q] = re[p] - tr; im[q] = im[p] - tii; re[p] += tr; im[p] += tii;
          const nr = cr * wr - ci * wi; ci = cr * wi + ci * wr; cr = nr;
        }
      }
    }
  }
  const BARS = 48;
  // The bars' heights (0..1) at time ts: 48 bands spread like hearing (more for low notes), smoothed later
  function barsAt(mono, rate, ts, re, im, hann) {
    const N = re.length, a = Math.round(ts * rate) - N / 2;
    for (let i = 0; i < N; i++) { const j = a + i; re[i] = (j >= 0 && j < mono.length ? mono[j] : 0) * hann[i]; im[i] = 0; }
    fft(re, im);
    const out = new Float32Array(BARS);
    const lo = 60, hi = Math.min(12000, rate / 2);
    for (let b = 0; b < BARS; b++) {
      const f1 = lo * (hi / lo) ** (b / BARS), f2 = lo * (hi / lo) ** ((b + 1) / BARS);
      const k1 = Math.max(1, Math.floor((f1 / rate) * N)), k2 = Math.max(k1 + 1, Math.ceil((f2 / rate) * N));
      let s = 0;
      for (let k = k1; k < k2 && k < N / 2; k++) s = Math.max(s, Math.hypot(re[k], im[k]));
      const v = (20 * Math.log10(s / (N / 4) + 1e-9) + 60) / 60; // -60..0 dB -> 0..1
      out[b] = Math.max(0, Math.min(1, v));
    }
    return out;
  }
  function drawBackground(g, W, H, o) {
    if (o.picture) {
      const p = o.picture, k = Math.max(W / p.width, H / p.height);
      g.drawImage(p, (W - p.width * k) / 2, (H - p.height * k) / 2, p.width * k, p.height * k);
      g.fillStyle = 'rgba(0,0,0,.35)';
      g.fillRect(0, 0, W, H);
    } else {
      const [c1, c2] = BGS[o.bg] || BGS.purple;
      const gr = g.createLinearGradient(0, 0, W, H);
      gr.addColorStop(0, c1); gr.addColorStop(1, c2);
      g.fillStyle = gr;
      g.fillRect(0, 0, W, H);
    }
    if (o.title) {
      const px = Math.round(Math.min(W, H) * 0.07);
      g.save();
      g.font = `800 ${px}px system-ui, -apple-system, "Segoe UI", Roboto, "Noto Sans", sans-serif`;
      g.fillStyle = '#fff';
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      g.direction = RTL.test(o.title) ? 'rtl' : 'ltr';
      g.shadowColor = 'rgba(0,0,0,.4)';
      g.shadowBlur = px * 0.3;
      const lines = wrap(g, o.title, W * 0.86).slice(0, 3);
      const top = H * (H > W ? 0.24 : 0.2);
      lines.forEach((l, i) => g.fillText(l, W / 2, top + i * px * 1.2));
      g.restore();
    }
  }
  function drawBars(g, W, H, bars, o, frac) {
    const mid = H * (H > W ? 0.58 : 0.6);
    const span = W * 0.84, x0 = (W - span) / 2;
    const maxH = H * (H > W ? 0.2 : 0.26);
    g.save();
    g.fillStyle = 'rgba(255,255,255,.92)';
    g.strokeStyle = 'rgba(255,255,255,.92)';
    if (o.style === 'wave') {
      g.lineWidth = Math.max(3, W / 240);
      g.lineJoin = g.lineCap = 'round';
      g.beginPath();
      for (let i = 0; i <= BARS * 2; i++) {
        const b = bars[Math.min(BARS - 1, Math.floor((i < BARS ? i : BARS * 2 - i) / 1))] || 0;
        const x = x0 + (span * i) / (BARS * 2);
        const y = mid + Math.sin(i * 0.9 + frac * 40) * b * maxH;
        if (i) g.lineTo(x, y); else g.moveTo(x, y);
      }
      g.stroke();
    } else {
      const step = span / BARS, w = step * 0.62;
      for (let i = 0; i < BARS; i++) {
        const h = Math.max(w, bars[i] * maxH * 2);
        const x = x0 + i * step + (step - w) / 2;
        g.beginPath();
        if (g.roundRect) g.roundRect(x, mid - h / 2, w, h, w / 2); else g.rect(x, mid - h / 2, w, h);
        g.fill();
      }
    }
    // The time line
    const ly = H * (H > W ? 0.8 : 0.86), lx = W * 0.12, lw = W * 0.76;
    g.fillStyle = 'rgba(255,255,255,.3)';
    g.fillRect(lx, ly, lw, Math.max(4, H / 180));
    g.fillStyle = '#fff';
    g.fillRect(lx, ly, lw * frac, Math.max(4, H / 180));
    g.restore();
  }
  async function soundToVideo(file, o, onStep = () => {}) {
    const S = await s11();
    const buf = await S.soundOf(file, (p) => onStep(p * 0.1));
    if (buf.duration > WAVE_MAX + 1) throw mine(t('{name} is too long (up to {n} minutes).', { name: file.name, n: WAVE_MAX / 60 }));
    const M = await mb();
    const [W, H] = SHAPES[o.shape] || SHAPES.sq;
    const output = new M.Output({ format: new M.Mp4OutputFormat({ fastStart: 'in-memory' }), target: new M.BufferTarget() });
    const vcodec = await M.getFirstEncodableVideoCodec(output.format.getSupportedVideoCodecs(), { width: W, height: H });
    const acodec = await M.getFirstEncodableAudioCodec(output.format.getSupportedAudioCodecs(), { numberOfChannels: 2, sampleRate: 48000 });
    if (!vcodec || !acodec) throw mine(NO_VIDEO());
    const canvas = canvasOf(W, H), g = canvas.getContext('2d');
    const vsrc = new M.CanvasSource(canvas, { codec: vcodec, bitrate: M.QUALITY_MEDIUM, keyFrameInterval: 4 });
    output.addVideoTrack(vsrc, { frameRate: FPS });
    const asrc = new M.AudioBufferSource({ codec: acodec, bitrate: M.QUALITY_HIGH });
    output.addAudioTrack(asrc);
    await output.start();
    // The background (and title) drawn once
    const bg = canvasOf(W, H);
    drawBackground(bg.getContext('2d'), W, H, o);
    const ch = buf.numberOfChannels, rate = buf.sampleRate;
    const mono = new Float32Array(buf.length);
    for (let c = 0; c < ch; c++) { const d = buf.getChannelData(c); for (let i = 0; i < d.length; i++) mono[i] += d[i] / ch; }
    const N = 2048, re = new Float32Array(N), im = new Float32Array(N), hann = new Float32Array(N);
    for (let i = 0; i < N; i++) hann[i] = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / (N - 1));
    const frames = Math.max(1, Math.ceil(buf.duration * FPS));
    let smooth = new Float32Array(BARS);
    for (let f = 0; f < frames; f++) {
      const ts = f / FPS;
      const now = barsAt(mono, rate, ts, re, im, hann);
      for (let i = 0; i < BARS; i++) smooth[i] = now[i] > smooth[i] ? now[i] * 0.7 + smooth[i] * 0.3 : smooth[i] * 0.78 + now[i] * 0.22;
      g.drawImage(bg, 0, 0);
      drawBars(g, W, H, smooth, o, ts / buf.duration);
      await vsrc.add(ts, 1 / FPS);
      if (f % 25 === 0) onStep(0.1 + (f / frames) * 0.88);
    }
    let sound = buf;
    if (buf.sampleRate !== 48000 || buf.numberOfChannels !== 2) {
      const ctx = new OfflineAudioContext(2, Math.max(1, Math.ceil(buf.duration * 48000)), 48000);
      const s = ctx.createBufferSource();
      s.buffer = buf;
      s.connect(ctx.destination);
      s.start();
      sound = await ctx.startRendering();
    }
    await asrc.add(sound);
    vsrc.close();
    asrc.close();
    await output.finalize();
    const res = new File([output.target.buffer], `${baseName(file.name)} (video).mp4`, { type: 'video/mp4' });
    res.note = `${W} × ${H} · ${clock(buf.duration)} · ${size(res.size)}`;
    return res;
  }
  function mountWave(pane) {
    let file = null, picture = null, picName = '';
    pane.innerHTML = `<p class="muted small" data-k="about"></p>
      <div class="s15-row">${btn('pick', t('Choose a sound'))}<span class="small" data-k="n"></span></div>
      <div class="s15-row"><input type="text" data-s15="title" maxlength="120"></div>
      <div class="s15-row"><label><span data-k="shape"></span><select data-s15="shape"><option value="sq" selected></option><option value="tall"></option><option value="wide"></option></select></label>
        <label><span data-k="style"></span><select data-s15="style"><option value="bars" selected></option><option value="wave"></option></select></label></div>
      <div class="s15-chips" data-k="bgs">${Object.keys(BGS).map((k, i) => `<button type="button" data-bg="${k}" aria-pressed="${i === 0}" style="background:linear-gradient(135deg,${BGS[k][0]},${BGS[k][1]});color:#fff"></button>`).join('')}
        ${btn('pic', t('Own picture'))}</div>
      <div class="s15-stage" hidden><canvas></canvas></div>
      <div class="s15-row">${btn('go', t('Make the video'), 'btn')}</div>`;
    $('[data-k=about]', pane).textContent = t('Turn a song, voice note or podcast into a video with moving bars, to post it on Status, Reels, TikTok or YouTube. Done on this device.');
    const ti = $('[data-s15=title]', pane);
    ti.placeholder = t('Title (optional)');
    ti.setAttribute('aria-label', t('Title'));
    $('[data-k=shape]', pane).textContent = t('Shape');
    opt($('[data-s15=shape]', pane), [t('Square'), t('Tall (Status, Reels)'), t('Wide (YouTube)')]);
    $('[data-k=style]', pane).textContent = t('Look');
    opt($('[data-s15=style]', pane), [t('Bars'), t('Wave')]);
    const BG_NAMES = { purple: 'Purple', night: 'Night', sea: 'Sea', sun: 'Sunset', green: 'Green' };
    for (const b of pane.querySelectorAll('[data-bg]')) b.textContent = t(BG_NAMES[b.dataset.bg]);
    let bg = 'purple';
    const o = () => ({ title: ti.value.trim(), shape: $('[data-s15=shape]', pane).value, style: $('[data-s15=style]', pane).value, bg, picture });
    const stage = $('.s15-stage', pane), cv = $('canvas', stage);
    const preview = () => {
      const [W, H] = SHAPES[o().shape];
      const k = 360 / Math.max(W, H);
      cv.width = Math.round(W * k); cv.height = Math.round(H * k);
      const g = cv.getContext('2d');
      drawBackground(g, cv.width, cv.height, o());
      const demo = new Float32Array(BARS).map((_, i) => 0.25 + 0.6 * Math.abs(Math.sin(i * 0.45)) * (1 - i / BARS / 1.4));
      drawBars(g, cv.width, cv.height, demo, o(), 0.35);
      stage.hidden = false;
    };
    const paint = () => {
      $('[data-k=n]', pane).textContent = file ? `${file.name} · ${size(file.size)}` : '';
      $('[data-s15=pic]', pane).textContent = picName ? `🖼️ ${picName}` : t('Own picture');
      $('[data-s15=pic]', pane).setAttribute('aria-pressed', String(!!picture));
      $('[data-s15=go]', pane).disabled = api.busy() || !file;
    };
    const setPic = async (f) => {
      try { picture = await createImageBitmap(f, { imageOrientation: 'from-image' }); picName = f.name; } catch { api.say(t('This picture could not be opened.')); }
      for (const b of pane.querySelectorAll('[data-bg]')) b.setAttribute('aria-pressed', 'false');
      paint(); preview();
    };
    const set = (fs) => {
      const a = fs.find((x) => /^(audio|video)\//.test(x.type) || /\.(mp3|m4a|aac|wav|ogg|oga|opus|flac|weba|webm|mp4|mov|m4v|mkv|amr)$/i.test(x.name));
      const p = fs.find(isPic);
      if (a) { file = a; if (!ti.value) ti.value = baseName(a.name).slice(0, 80); api.setResults([]); api.say(''); }
      if (p) setPic(p);
      paint(); preview();
    };
    pane.addEventListener('input', preview);
    pane.addEventListener('change', preview);
    pane.addEventListener('click', (e) => {
      const b = e.target.closest('[data-bg]');
      if (!b) return;
      bg = b.dataset.bg; picture = null; picName = '';
      for (const x of pane.querySelectorAll('[data-bg]')) x.setAttribute('aria-pressed', String(x === b));
      paint(); preview();
    });
    const run = () => job('ftwave', async () => {
      api.say(t('Reading the sound…'));
      const out = await soundToVideo(file, o(), (p) => api.say(t('Making the video… {pct}%', { pct: Math.round(p * 100) })));
      return { files: out, say: t('Done: {name}', { name: out.name }) };
    });
    on(pane, { pick: () => api.pick(AUDIO, set), go: run, pic: () => api.pick('image/*', (fs) => { const p = fs.find(isPic); if (p) setPic(p); }) });
    preview();
    return { paint, set, run, o };
  }

  // ======================================================================================
  // Crop a PDF
  // ======================================================================================
  async function pdfjs() {
    await loadScript(PDFJS);
    const lib = window.pdfjsLib;
    if (!lib) throw mine(t('Something went wrong. Try again.'));
    lib.GlobalWorkerOptions.workerSrc = PDF_WORKER;
    return lib;
  }
  // The part of a rendered page that is not white: [x1, y1, x2, y2] in canvas pixels, or null for an empty page
  function inkBox(c) {
    const g = c.getContext('2d', { willReadFrequently: true });
    const { data, width: W, height: H } = g.getImageData(0, 0, c.width, c.height);
    let x1 = W, y1 = H, x2 = -1, y2 = -1;
    for (let y = 0; y < H; y++) {
      for (let x = 0; x < W; x++) {
        const i = (y * W + x) * 4;
        if (data[i + 3] > 20 && (data[i] < 235 || data[i + 1] < 235 || data[i + 2] < 235)) {
          if (x < x1) x1 = x; if (x > x2) x2 = x; if (y < y1) y1 = y; if (y > y2) y2 = y;
        }
      }
    }
    return x2 < 0 ? null : [x1, y1, x2 + 1, y2 + 1];
  }
  const MM = 72 / 25.4;
  // o = { mode: 'auto' | 'box', margin (mm), box: [fx1, fy1, fx2, fy2] parts of the shown first page }
  async function cropPdf(file, o, onStep = () => {}) {
    const lib = await pdfjs();
    await loadScript(PDFLIB);
    const { PDFDocument } = window.PDFLib;
    const bytes = new Uint8Array(await file.arrayBuffer());
    let doc;
    try { doc = await lib.getDocument({ data: bytes.slice(), isEvalSupported: false }).promise; } catch (err) {
      if (err?.name === 'PasswordException') throw mine(t('This PDF is locked with a password. Unlock it first (Lock or unlock a PDF).'));
      throw mine(t('{name} can\'t be read here.', { name: file.name }));
    }
    let pdf;
    try { pdf = await PDFDocument.load(bytes, { ignoreEncryption: true }); } catch { doc.destroy?.(); throw mine(t('{name} can\'t be read here.', { name: file.name })); }
    let cut = 0;
    try {
      const pages = pdf.getPages();
      const n = Math.min(pages.length, doc.numPages);
      for (let p = 1; p <= n; p++) {
        const page = await doc.getPage(p);
        const vp0 = page.getViewport({ scale: 1 });
        let px = null; // the crop in viewport pixels at scale 1
        if (o.mode === 'box' && o.box) {
          px = [o.box[0] * vp0.width, o.box[1] * vp0.height, o.box[2] * vp0.width, o.box[3] * vp0.height];
        } else {
          const scale = Math.min(2, 900 / Math.max(vp0.width, vp0.height));
          const vp = page.getViewport({ scale });
          const c = canvasOf(Math.ceil(vp.width), Math.ceil(vp.height));
          const g = c.getContext('2d');
          g.fillStyle = '#fff';
          g.fillRect(0, 0, c.width, c.height);
          await page.render({ canvasContext: g, viewport: vp }).promise;
          const b = inkBox(c);
          c.width = c.height = 0;
          if (b) px = b.map((v) => v / scale);
        }
        page.cleanup?.();
        if (!px) continue;
        const m = (o.mode === 'box' ? 0 : (o.margin || 0)) * MM;
        // Two corners back to the PDF's own points (the viewport knows the page's turn and its crop box)
        const [ax, ay] = vp0.convertToPdfPoint(px[0], px[1]);
        const [bx, by] = vp0.convertToPdfPoint(px[2], px[3]);
        const v = page.view; // the current crop box [x1, y1, x2, y2]
        const x1 = Math.max(v[0], Math.min(ax, bx) - m), y1 = Math.max(v[1], Math.min(ay, by) - m);
        const x2 = Math.min(v[2], Math.max(ax, bx) + m), y2 = Math.min(v[3], Math.max(ay, by) + m);
        if (x2 - x1 < 10 || y2 - y1 < 10) continue;
        if (x2 - x1 > v[2] - v[0] - 1 && y2 - y1 > v[3] - v[1] - 1) continue;
        const pg = pages[p - 1];
        pg.setMediaBox(x1, y1, x2 - x1, y2 - y1);
        pg.setCropBox(x1, y1, x2 - x1, y2 - y1);
        cut++;
        onStep(p / n);
        if (p % 5 === 0) await tick();
      }
      if (!cut) throw mine(t('Nothing to cut: the pages have no white margins.'));
      const out = await pdf.save();
      const res = new File([out], `${baseName(file.name)} (cropped).pdf`, { type: 'application/pdf' });
      res.note = `${t('{n} pages', { n })} · ${size(res.size)}`;
      res.cut = cut;
      return res;
    } finally { doc.destroy?.(); }
  }
  function mountPdfCrop(pane) {
    let file = null, box = null;
    pane.innerHTML = `<p class="muted small" data-k="about"></p>
      <div class="s15-row">${btn('pick', t('Choose a PDF'))}<span class="small" data-k="n"></span></div>
      <div class="s15-row"><label><input type="radio" name="s15-crop" value="auto" checked> <span data-k="auto"></span></label><label><input type="radio" name="s15-crop" value="box"> <span data-k="box"></span></label></div>
      <div class="s15-row" data-k="mbox"><label><span data-k="m"></span><select data-s15="margin"><option value="0">0 mm</option><option value="3">3 mm</option><option value="6" selected>6 mm</option><option value="10">10 mm</option></select></label></div>
      <div class="s15-stage" hidden><canvas></canvas><div class="band" hidden></div></div>
      <p class="muted small" data-k="hint" hidden></p>
      <div class="s15-row">${btn('go', t('Crop the PDF'), 'btn')}</div>`;
    $('[data-k=about]', pane).textContent = t('Cut the white margins off every page of a PDF, or draw a box on the first page to keep only that part of every page. Good for scans, slides and printing bigger. Done on this device.');
    $('[data-k=auto]', pane).textContent = t('Cut white margins by itself');
    $('[data-k=box]', pane).textContent = t('Draw the part to keep');
    $('[data-k=m]', pane).textContent = t('Leave a margin');
    $('[data-k=hint]', pane).textContent = t('Drag on the page to draw the part to keep. It is used for every page.');
    const stage = $('.s15-stage', pane), cv = $('canvas', stage), band = $('.band', stage);
    const mode = () => $('input[name=s15-crop]:checked', pane).value;
    const paint = () => {
      $('[data-k=n]', pane).textContent = file ? `${file.name} · ${size(file.size)}` : '';
      const isBox = mode() === 'box';
      $('[data-k=mbox]', pane).hidden = isBox;
      $('[data-k=hint]', pane).hidden = !isBox || !file;
      stage.hidden = !file || !isBox;
      showBand();
      $('[data-s15=go]', pane).disabled = api.busy() || !file || (isBox && !box);
    };
    const showBand = () => {
      if (!box) { band.hidden = true; return; }
      const r = cv.getBoundingClientRect(), s = stage.getBoundingClientRect();
      band.hidden = false;
      Object.assign(band.style, { left: `${r.left - s.left + box[0] * r.width}px`, top: `${r.top - s.top + box[1] * r.height}px`, width: `${(box[2] - box[0]) * r.width}px`, height: `${(box[3] - box[1]) * r.height}px` });
    };
    const first = async () => {
      try {
        const lib = await pdfjs();
        const doc = await lib.getDocument({ data: new Uint8Array(await file.arrayBuffer()), isEvalSupported: false }).promise;
        const page = await doc.getPage(1);
        const v1 = page.getViewport({ scale: 1 });
        const vp = page.getViewport({ scale: Math.min(2, 640 / Math.max(v1.width, v1.height)) });
        cv.width = Math.ceil(vp.width); cv.height = Math.ceil(vp.height);
        const g = cv.getContext('2d');
        g.fillStyle = '#fff'; g.fillRect(0, 0, cv.width, cv.height);
        await page.render({ canvasContext: g, viewport: vp }).promise;
        doc.destroy?.();
      } catch { api.say(t('{name} can\'t be read here.', { name: file.name })); }
      paint();
    };
    let drag = null;
    const at = (e) => { const r = cv.getBoundingClientRect(); return [Math.max(0, Math.min(1, (e.clientX - r.left) / r.width)), Math.max(0, Math.min(1, (e.clientY - r.top) / r.height))]; };
    cv.addEventListener('pointerdown', (e) => { e.preventDefault(); drag = at(e); try { cv.setPointerCapture(e.pointerId); } catch {} });
    cv.addEventListener('pointermove', (e) => {
      if (!drag) return;
      const [x, y] = at(e);
      box = [Math.min(drag[0], x), Math.min(drag[1], y), Math.max(drag[0], x), Math.max(drag[1], y)];
      showBand();
    });
    const up = () => { if (!drag) return; drag = null; if (box && (box[2] - box[0] < 0.03 || box[3] - box[1] < 0.03)) box = null; paint(); };
    cv.addEventListener('pointerup', up);
    cv.addEventListener('pointercancel', up);
    pane.addEventListener('change', paint);
    const set = (fs) => { const f = fs.find((x) => x.type === 'application/pdf' || /\.pdf$/i.test(x.name)); if (f) { file = f; box = null; api.setResults([]); api.say(''); paint(); first(); } };
    const run = () => job('ftpdfcrop', async () => {
      const out = await cropPdf(file, { mode: mode(), margin: Number($('[data-s15=margin]', pane).value), box }, (p) => api.say(t('Cropping… {pct}%', { pct: Math.round(p * 100) })));
      return { files: out, say: t('Done: {n} pages cropped.', { n: out.cut }) };
    }, () => t('Something went wrong. Try again.'));
    on(pane, { pick: () => api.pick('application/pdf,.pdf', set), go: run });
    return { paint, set, run, setBox: (b) => { box = b; paint(); } };
  }

  // ======================================================================================
  // CSV and Excel
  // ======================================================================================
  // CSV text to rows: the separator guessed from the first lines (comma, semicolon, tab or |), quotes kept right
  function parseCsv(text) {
    text = String(text).replace(/^\ufeff/, '');
    const head = text.slice(0, 4000).split(/\r?\n/).slice(0, 5).join('\n');
    const count = (ch) => head.split(ch).length;
    const sep = ['\t', ';', ',', '|'].map((c) => [c, count(c)]).sort((a, b) => b[1] - a[1])[0][0];
    const rows = [];
    let row = [], cell = '', q = false;
    for (let i = 0; i < text.length; i++) {
      const ch = text[i];
      if (q) {
        if (ch === '"') { if (text[i + 1] === '"') { cell += '"'; i++; } else q = false; } else cell += ch;
      } else if (ch === '"' && !cell) q = true;
      else if (ch === sep) { row.push(cell); cell = ''; }
      else if (ch === '\n' || ch === '\r') {
        if (ch === '\r' && text[i + 1] === '\n') i++;
        row.push(cell); rows.push(row); row = []; cell = '';
      } else cell += ch;
    }
    if (cell || row.length) { row.push(cell); rows.push(row); }
    while (rows.length && rows[rows.length - 1].every((c) => c === '')) rows.pop();
    return { rows, sep };
  }
  const csvCell = (v) => { v = v == null ? '' : String(v); return /[",\n\r;]/.test(v) || /^\s|\s$/.test(v) ? `"${v.replace(/"/g, '""')}"` : v; };
  const toCsv = (rows) => '\ufeff' + rows.map((r) => r.map(csvCell).join(',')).join('\r\n') + '\r\n';
  // ZIP reading (an .xlsx is a ZIP of XML files)
  async function zipEntries(blob) {
    const tail = new DataView(await blob.slice(Math.max(0, blob.size - 66000)).arrayBuffer());
    let end = -1;
    for (let i = tail.byteLength - 22; i >= 0; i--) if (tail.getUint32(i, true) === 0x06054b50) { end = i; break; }
    if (end < 0) throw new Error('not a zip');
    const count = tail.getUint16(end + 10, true), cdSize = tail.getUint32(end + 12, true), cdAt = tail.getUint32(end + 16, true);
    const cd = new DataView(await blob.slice(cdAt, cdAt + cdSize).arrayBuffer());
    const out = new Map();
    const dec = new TextDecoder();
    for (let p = 0, n = 0; n < count && p + 46 <= cd.byteLength; n++) {
      if (cd.getUint32(p, true) !== 0x02014b50) break;
      const nlen = cd.getUint16(p + 28, true), xlen = cd.getUint16(p + 30, true), clen = cd.getUint16(p + 32, true);
      out.set(dec.decode(new Uint8Array(cd.buffer, cd.byteOffset + p + 46, nlen)), { method: cd.getUint16(p + 10, true), csize: cd.getUint32(p + 20, true), at: cd.getUint32(p + 42, true) });
      p += 46 + nlen + xlen + clen;
    }
    return out;
  }
  async function zipText(blob, entries, name) {
    const e = entries.get(name);
    if (!e) return null;
    const head = new DataView(await blob.slice(e.at, e.at + 30).arrayBuffer());
    const start = e.at + 30 + head.getUint16(26, true) + head.getUint16(28, true);
    const raw = blob.slice(start, start + e.csize);
    if (e.method === 0) return raw.text();
    return new Response(raw.stream().pipeThrough(new DecompressionStream('deflate-raw'))).text();
  }
  const xmlDoc = (s) => new DOMParser().parseFromString(s, 'application/xml');
  const byName = (el, n) => [...el.getElementsByTagName('*')].filter((e) => e.localName === n);
  const colNum = (ref) => { let n = 0; for (const ch of ref) n = n * 26 + ch.charCodeAt(0) - 64; return n - 1; };
  const MAX_ROWS = 200000;
  // An .xlsx file's sheets as rows of text (values as saved: the results of formulas)
  async function readXlsx(file) {
    const entries = await zipEntries(file);
    const wb = xmlDoc(await zipText(file, entries, 'xl/workbook.xml') || '<x/>');
    const relsText = await zipText(file, entries, 'xl/_rels/workbook.xml.rels');
    const rels = new Map();
    if (relsText) for (const r of byName(xmlDoc(relsText), 'Relationship')) rels.set(r.getAttribute('Id'), r.getAttribute('Target'));
    const ssText = await zipText(file, entries, 'xl/sharedStrings.xml');
    const shared = ssText ? [...xmlDoc(ssText).documentElement.children].filter((e) => e.localName === 'si')
      .map((si) => byName(si, 't').filter((e) => e.parentNode.localName !== 'rPh').map((e) => e.textContent).join('')) : [];
    // Which number styles are dates (to write 2026-12-25, not 46381)
    const stText = await zipText(file, entries, 'xl/styles.xml');
    const dateStyle = [];
    if (stText) {
      const st = xmlDoc(stText);
      const own = new Map(byName(st, 'numFmt').map((n) => [Number(n.getAttribute('numFmtId')), n.getAttribute('formatCode') || '']));
      const xfs = byName(st, 'cellXfs')[0];
      if (xfs) [...xfs.children].filter((e) => e.localName === 'xf').forEach((xf, i) => {
        const id = Number(xf.getAttribute('numFmtId')) || 0;
        dateStyle[i] = (id >= 14 && id <= 22) || (own.has(id) && /[dmy]/i.test(own.get(id).replace(/"[^"]*"|\[[^\]]*\]/g, '')) && !/^[#0.,%]+$/.test(own.get(id)));
      });
    }
    const dateOf = (n) => { const d = new Date(Math.round((n - 25569) * 86400000)); const iso = d.toISOString(); return n % 1 ? iso.slice(0, 16).replace('T', ' ') : iso.slice(0, 10); };
    const sheets = [];
    for (const [i, s] of byName(wb, 'sheet').entries()) {
      const rid = s.getAttribute('r:id') || [...s.attributes].find((a) => a.localName === 'id')?.value;
      let target = (rels.get(rid) || `worksheets/sheet${i + 1}.xml`).replace(/^\/?xl\//, '').replace(/^\//, '');
      const text = await zipText(file, entries, 'xl/' + target);
      if (text == null) continue;
      const rows = [];
      for (const row of byName(xmlDoc(text), 'row')) {
        const r = (Number(row.getAttribute('r')) || rows.length + 1) - 1;
        if (r >= MAX_ROWS) break;
        const cells = [];
        let auto = 0;
        for (const c of [...row.children].filter((e) => e.localName === 'c')) {
          const ref = /^([A-Z]+)/.exec(c.getAttribute('r') || '');
          const col = ref ? colNum(ref[1]) : auto;
          auto = col + 1;
          if (col > 2000) continue;
          const type = c.getAttribute('t') || '';
          const v = [...c.children].find((e) => e.localName === 'v')?.textContent ?? '';
          let val = v;
          if (type === 's') val = shared[Number(v)] ?? '';
          else if (type === 'inlineStr') val = byName(c, 't').map((e) => e.textContent).join('');
          else if (type === 'b') val = v === '1' ? 'TRUE' : 'FALSE';
          else if (v !== '' && isFinite(Number(v)) && type !== 'str' && type !== 'e') {
            const n = Number(v);
            val = dateStyle[Number(c.getAttribute('s')) || 0] && n > 0 && n < 2958466 ? dateOf(n) : (Number.isInteger(n) || Math.abs(n) >= 1e15 ? String(n) : String(Number(n.toPrecision(15))));
          }
          cells[col] = val;
        }
        rows[r] = [...cells].map((x) => x ?? '');
      }
      const filled = [...rows].map((x) => x || []);
      while (filled.length && !filled[filled.length - 1].some((x) => x !== '')) filled.pop();
      sheets.push({ name: s.getAttribute('name') || `Sheet${i + 1}`, rows: filled });
    }
    if (!sheets.length) throw mine(t('{name} can\'t be read here.', { name: file.name }));
    return sheets;
  }
  const isXlsx = (f) => /\.xlsx$/i.test(f.name) || /spreadsheetml/.test(f.type);
  async function readTable(file) {
    if (isXlsx(file)) return readXlsx(file);
    let text;
    const raw = new Uint8Array(await file.arrayBuffer());
    try { text = new TextDecoder('utf-8', { fatal: true }).decode(raw); } catch { text = new TextDecoder('windows-1252').decode(raw); }
    if (raw[0] === 0xff && raw[1] === 0xfe) text = new TextDecoder('utf-16le').decode(raw);
    return [{ name: baseName(file.name).slice(0, 31), rows: parseCsv(text).rows }];
  }
  async function writeXlsx(sheets) {
    await loadScript('/super9.js?v=2');
    if (!window.Super9?.xlsx) throw mine(t('Something went wrong. Try again.'));
    const used = new Set();
    const named = sheets.map((s) => {
      let n = String(s.name || 'Sheet').replace(/[\\/?*[\]:]/g, ' ').slice(0, 28) || 'Sheet', k = 2;
      const b = n;
      while (used.has(n.toLowerCase())) n = `${b} ${k++}`;
      used.add(n.toLowerCase());
      return { name: n, rows: s.rows };
    });
    return window.Super9.xlsx(named);
  }
  // to: 'xlsx' | 'csv' | 'json'; one: all files in one Excel file
  async function convertTables(files, to, one, onStep = () => {}) {
    const out = [];
    const all = [];
    for (const [i, f] of files.entries()) {
      onStep(i / files.length);
      const sheets = await readTable(f);
      if (to === 'xlsx') {
        if (one) all.push(...sheets.map((s) => ({ ...s, name: sheets.length > 1 ? `${baseName(f.name)} ${s.name}` : baseName(f.name) })));
        else out.push(new File([await writeXlsx(sheets)], `${baseName(f.name)}.xlsx`, { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }));
      } else {
        for (const s of sheets) {
          const nm = sheets.length > 1 ? `${baseName(f.name)} - ${s.name}` : baseName(f.name);
          if (to === 'json') {
            const [head = [], ...rest] = s.rows;
            const keys = head.map((h, k) => String(h || `column${k + 1}`));
            const list = rest.map((r) => Object.fromEntries(keys.map((k, j) => [k, r[j] ?? ''])));
            out.push(new File([JSON.stringify(list, null, 2)], `${nm}.json`, { type: 'application/json' }));
          } else out.push(new File([toCsv(s.rows)], `${nm}.csv`, { type: 'text/csv' }));
        }
      }
      await tick();
    }
    if (one && to === 'xlsx' && all.length) out.push(new File([await writeXlsx(all)], `${files.length === 1 ? baseName(files[0].name) : t('Tables')}.xlsx`, { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }));
    for (const f of out) f.note = size(f.size);
    return out;
  }
  function tableHtml(rows, max = 30) {
    const width = Math.min(30, Math.max(0, ...rows.slice(0, max).map((r) => r.length)));
    return `<table>${rows.slice(0, max).map((r) => `<tr>${[...Array(width)].map((_, i) => { const c = r[i] ?? ''; return `<td${/^-?[\d.,\s]+%?$/.test(c) && /\d/.test(c) ? ' class="n"' : ''}>${esc(c)}</td>`; }).join('')}</tr>`).join('')}</table>`;
  }
  function mountSheet(pane) {
    let files = [];
    pane.innerHTML = `<p class="muted small" data-k="about"></p>
      <div class="s15-row">${btn('pick', t('Choose CSV or Excel files'))}<span class="small" data-k="n"></span></div>
      <div class="s15-table" hidden></div>
      <p class="small muted" data-k="rows"></p>
      <div class="s15-row"><label><input type="checkbox" data-s15="one"> <span data-k="one"></span></label></div>
      <div class="s15-row">${btn('xlsx', t('Make Excel (.xlsx)'), 'btn')}${btn('csv', t('Make CSV'), 'btn ghost')}${btn('json', t('Make JSON'), 'btn ghost')}</div>`;
    $('[data-k=about]', pane).textContent = t('Turn CSV files into an Excel file, or Excel sheets into CSV or JSON. Numbers stay numbers, dates stay dates, and Arabic or other writing opens right in Excel. Done on this device.');
    $('[data-k=one]', pane).textContent = t('All in one Excel file (a sheet for each)');
    const paint = () => {
      $('[data-k=n]', pane).textContent = files.length ? (files.length === 1 ? `${files[0].name} · ${size(files[0].size)}` : t('{n} files', { n: files.length })) : '';
      $('[data-s15=one]', pane).closest('.s15-row').hidden = files.length < 2;
      for (const b of pane.querySelectorAll('[data-s15=xlsx],[data-s15=csv],[data-s15=json]')) b.disabled = api.busy() || !files.length;
    };
    const look = async () => {
      const box = $('.s15-table', pane);
      box.hidden = true;
      $('[data-k=rows]', pane).textContent = '';
      if (!files[0]) return;
      try {
        const sheets = await readTable(files[0]);
        box.innerHTML = tableHtml(sheets[0].rows);
        box.hidden = !sheets[0].rows.length;
        const cols = Math.max(0, ...sheets[0].rows.map((r) => r.length));
        $('[data-k=rows]', pane).textContent = t('{rows} rows, {cols} columns', { rows: sheets[0].rows.length, cols }) + (sheets.length > 1 ? ` · ${t('{n} sheets', { n: sheets.length })}` : '');
      } catch (err) { api.say(err?.mine ? err.message : t('{name} can\'t be read here.', { name: files[0].name })); }
    };
    const set = (fs) => {
      const ok = fs.filter((f) => /\.(csv|tsv|txt|xlsx)$/i.test(f.name) || /^text\/(csv|tab-separated-values|plain)$/.test(f.type) || /spreadsheetml/.test(f.type));
      if (!ok.length) return;
      files = files.concat(ok).slice(0, 50);
      api.setResults([]); api.say('');
      paint(); look();
    };
    const run = (to) => job('ftsheet', async () => {
      const out = await convertTables(files, to, $('[data-s15=one]', pane).checked, (p) => api.say(t('Making the files… {pct}%', { pct: Math.round(p * 100) })));
      return { files: out, say: out.length === 1 ? t('Done: {name}', { name: out[0].name }) : t('Done: {n} files.', { n: out.length }) };
    }, () => t('Something went wrong. Try again.'));
    on(pane, { pick: () => api.pick(SHEETS, set), xlsx: () => run('xlsx'), csv: () => run('csv'), json: () => run('json') });
    return { paint, set, run, clear: () => { files = []; paint(); look(); } };
  }

  // ======================================================================================
  // Adjust a photo
  // ======================================================================================
  const LOOKS = {
    none: {}, vivid: { c: 12, s: 35 }, warm: { w: 30, s: 8 }, cool: { w: -28 }, bw: { bw: 1, c: 15 },
    sepia: { sepia: 1 }, fade: { c: -22, b: 8, s: -22 }, drama: { c: 35, s: -12, v: 40 },
  };
  const LOOK_NAMES = { none: 'Original', vivid: 'Vivid', warm: 'Warm', cool: 'Cool', bw: 'Black and white', sepia: 'Old photo', fade: 'Soft', drama: 'Dramatic' };
  const SLIDERS = [['b', 'Light'], ['c', 'Contrast'], ['s', 'Colour'], ['w', 'Warmth'], ['v', 'Dark edges']];
  const RATIOS = { orig: 0, sq: 1, p45: 4 / 5, s916: 9 / 16, w169: 16 / 9 };
  // Changes the pixels of a canvas: a = { b, c, s, w (-100..100), v (0..100), bw, sepia }
  function adjustPixels(c, a) {
    const g = c.getContext('2d', { willReadFrequently: true });
    const W = c.width, H = c.height;
    const img = g.getImageData(0, 0, W, H), d = img.data;
    const cf = 1 + (a.c || 0) / 100, bOff = (a.b || 0) * 1.1;
    const lut = new Uint8ClampedArray(256);
    for (let i = 0; i < 256; i++) lut[i] = (i - 128) * cf + 128 + bOff;
    const sat = 1 + (a.s || 0) / 100, warm = (a.w || 0) * 0.35;
    const vig = (a.v || 0) / 100, cx = W / 2, cy = H / 2, rr = 1 / (cx * cx + cy * cy);
    for (let y = 0, p = 0; y < H; y++) {
      const dy = (y - cy) * (y - cy);
      for (let x = 0; x < W; x++, p += 4) {
        let r = lut[d[p]], gg = lut[d[p + 1]], b = lut[d[p + 2]];
        const l = 0.299 * r + 0.587 * gg + 0.114 * b;
        if (a.bw) { r = gg = b = l; } else if (a.sepia) {
          const r2 = 0.393 * r + 0.769 * gg + 0.189 * b, g2 = 0.349 * r + 0.686 * gg + 0.168 * b, b2 = 0.272 * r + 0.534 * gg + 0.131 * b;
          r = r2; gg = g2; b = b2;
        } else if (sat !== 1) { r = l + (r - l) * sat; gg = l + (gg - l) * sat; b = l + (b - l) * sat; }
        if (warm) { r += warm; b -= warm; }
        if (vig) { const k = 1 - vig * 0.75 * ((x - cx) * (x - cx) + dy) * rr * 1.6; const m = Math.max(0.15, Math.min(1, k)); r *= m; gg *= m; b *= m; }
        d[p] = r; d[p + 1] = gg; d[p + 2] = b;
      }
    }
    g.putImageData(img, 0, 0);
  }
  // The photo turned (0/90/180/270), mirrored and cut to the shape, drawn at most maxSide pixels on its long side
  function drawTurned(bmp, o, maxSide = Infinity) {
    const side = o.rot % 180 !== 0;
    const sw0 = side ? bmp.height : bmp.width, sh0 = side ? bmp.width : bmp.height;
    let cw = sw0, ch = sh0;
    const ratio = RATIOS[o.shape] || 0;
    if (ratio) { if (sw0 / sh0 > ratio) cw = sh0 * ratio; else ch = sw0 / ratio; }
    const k = Math.min(1, maxSide / Math.max(cw, ch));
    const c = canvasOf(Math.max(1, Math.round(cw * k)), Math.max(1, Math.round(ch * k)));
    const g = c.getContext('2d');
    g.imageSmoothingQuality = 'high';
    g.translate(c.width / 2, c.height / 2);
    g.scale(k, k);
    if (o.flip) g.scale(-1, 1);
    g.rotate((o.rot * Math.PI) / 180);
    g.drawImage(bmp, -bmp.width / 2, -bmp.height / 2);
    return c;
  }
  async function adjustPhoto(file, o) {
    const bmp = await createImageBitmap(file, { imageOrientation: 'from-image' });
    try {
      const c = drawTurned(bmp, o, 8000);
      adjustPixels(c, { ...LOOKS[o.look], ...o.values, bw: LOOKS[o.look]?.bw, sepia: LOOKS[o.look]?.sepia });
      const png = /png$/i.test(file.type) || /\.png$/i.test(file.name);
      const blob = await blobOf(c, png ? 'image/png' : 'image/jpeg', 0.93);
      const out = new File([blob], `${baseName(file.name)} (edited).${png ? 'png' : 'jpg'}`, { type: blob.type });
      out.note = `${c.width}×${c.height} · ${size(out.size)}`;
      c.width = c.height = 0;
      return out;
    } finally { bmp.close?.(); }
  }
  function mountAdjust(pane) {
    let files = [], bmp = null, look = 'none', rot = 0, flip = false, shape = 'orig', raf = 0;
    const values = { b: 0, c: 0, s: 0, w: 0, v: 0 };
    pane.innerHTML = `<p class="muted small" data-k="about"></p>
      <div class="s15-row">${btn('pick', t('Choose photos'))}<span class="small" data-k="n"></span></div>
      <div class="s15-stage" hidden><canvas></canvas></div>
      <div class="s15-chips" data-k="looks">${Object.keys(LOOKS).map((k) => `<button type="button" data-look="${k}" aria-pressed="${k === 'none'}"></button>`).join('')}</div>
      <div class="s15-sliders">${SLIDERS.map(([k]) => `<label for="s15-${k}"></label><input type="range" id="s15-${k}" data-v="${k}" min="${k === 'v' ? 0 : -100}" max="100" value="0"><output data-o="${k}">0</output>`).join('')}</div>
      <div class="s15-chips" data-k="shapes">${Object.keys(RATIOS).map((k) => `<button type="button" data-shape="${k}" aria-pressed="${k === 'orig'}"></button>`).join('')}</div>
      <div class="s15-row">${btn('left', '⟲')}${btn('right', '⟳')}${btn('flip', '⇋')}${btn('reset', t('Start again'))}</div>
      <div class="s15-row">${btn('go', t('Save the photos'), 'btn')}</div>`;
    $('[data-k=about]', pane).textContent = t('Make a photo brighter, warmer or more colourful, pick a ready look, turn it or cut it to a square or a Status shape. Choose many photos to change them all the same way. Done on this device.');
    for (const b of pane.querySelectorAll('[data-look]')) b.textContent = t(LOOK_NAMES[b.dataset.look]);
    for (const [k, name] of SLIDERS) $(`label[for=s15-${k}]`, pane).textContent = t(name);
    const SHAPE_NAMES = { orig: 'Own shape', sq: 'Square', p45: '4:5 (Instagram)', s916: '9:16 (Status)', w169: '16:9 (wide)' };
    for (const b of pane.querySelectorAll('[data-shape]')) b.textContent = t(SHAPE_NAMES[b.dataset.shape]);
    $('[data-s15=left]', pane).setAttribute('aria-label', t('Turn left'));
    $('[data-s15=right]', pane).setAttribute('aria-label', t('Turn right'));
    $('[data-s15=flip]', pane).setAttribute('aria-label', t('Mirror'));
    const stage = $('.s15-stage', pane), cv = $('canvas', stage);
    const o = () => ({ look, values: { ...values }, rot, flip, shape });
    const preview = () => {
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(() => {
        if (!bmp) { stage.hidden = true; return; }
        const c = drawTurned(bmp, o(), 640);
        adjustPixels(c, { ...LOOKS[look], ...values, bw: LOOKS[look]?.bw, sepia: LOOKS[look]?.sepia });
        cv.width = c.width; cv.height = c.height;
        cv.getContext('2d').drawImage(c, 0, 0);
        c.width = c.height = 0;
        stage.hidden = false;
      });
    };
    const paintSliders = () => {
      for (const [k] of SLIDERS) { $(`[data-v=${k}]`, pane).value = String(values[k]); $(`[data-o=${k}]`, pane).textContent = String(values[k]); }
      for (const b of pane.querySelectorAll('[data-look]')) b.setAttribute('aria-pressed', String(b.dataset.look === look));
      for (const b of pane.querySelectorAll('[data-shape]')) b.setAttribute('aria-pressed', String(b.dataset.shape === shape));
    };
    const paint = () => {
      $('[data-k=n]', pane).textContent = files.length ? (files.length === 1 ? `${files[0].name} · ${size(files[0].size)}` : t('{n} photos', { n: files.length })) : '';
      $('[data-s15=go]', pane).disabled = api.busy() || !files.length;
      $('[data-s15=go]', pane).textContent = files.length > 1 ? t('Save the photos') : t('Save the photo');
    };
    const set = async (fs) => {
      const ok = fs.filter(isPic);
      if (!ok.length) return;
      files = files.concat(ok).slice(0, 50);
      if (!bmp) { try { bmp = await createImageBitmap(files[0], { imageOrientation: 'from-image' }); } catch { api.say(t('This picture could not be opened.')); } }
      api.setResults([]); api.say('');
      paint(); preview();
    };
    pane.addEventListener('input', (e) => {
      const k = e.target.dataset?.v;
      if (!k) return;
      values[k] = Number(e.target.value);
      $(`[data-o=${k}]`, pane).textContent = String(values[k]);
      preview();
    });
    pane.addEventListener('click', (e) => {
      const b = e.target.closest('[data-look],[data-shape]');
      if (!b) return;
      if (b.dataset.look) look = b.dataset.look;
      if (b.dataset.shape) shape = b.dataset.shape;
      paintSliders(); preview();
    });
    const run = () => job('ftadjust', async () => {
      const out = [];
      for (const [i, f] of files.entries()) {
        api.say(t('Saving {i} of {n}…', { i: i + 1, n: files.length }));
        try { out.push(await adjustPhoto(f, o())); } catch (err) { console.warn('adjust', err); }
        await tick();
      }
      if (!out.length) throw mine(t('These pictures could not be opened in this browser.'));
      return { files: out, say: t('Done: {n} pictures.', { n: out.length }) };
    }, () => t('Something went wrong. Try again.'));
    on(pane, {
      pick: () => api.pick('image/*', set), go: run,
      left: () => { rot = (rot + 270) % 360; preview(); },
      right: () => { rot = (rot + 90) % 360; preview(); },
      flip: () => { flip = !flip; preview(); },
      reset: () => { look = 'none'; rot = 0; flip = false; shape = 'orig'; for (const k of Object.keys(values)) values[k] = 0; paintSliders(); preview(); },
    });
    return { paint, set, run, o, setValue: (k, v) => { values[k] = v; paintSliders(); preview(); }, setLook: (k) => { look = k; paintSliders(); preview(); }, setShape: (k) => { shape = k; paintSliders(); preview(); } };
  }

  // ---------- File tools panes ----------
  const MOUNTS = { loud: mountLoud, vtext: mountVText, wave: mountWave, pdfcrop: mountPdfCrop, sheet: mountSheet, adjust: mountAdjust };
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
  window.Super15 = { mount, paint, panes, loudness, Louder, gainFor, louderSound, louderVideo, drawOverlay, textOnVideo, soundToVideo, barsAt, fft, inkBox, cropPdf, parseCsv, toCsv, readXlsx, readTable, convertTables, adjustPixels, drawTurned, adjustPhoto, LOOKS };
})();
