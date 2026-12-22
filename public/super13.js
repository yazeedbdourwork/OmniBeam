// OmniBeam: three File tools of 2026-12-22, loaded by ftools.js the first time one of their tabs is shown. Everything
// is done in this browser: no file is uploaded.
//   - Join sounds (Video and sound): songs, voice notes and recordings one after another in one file, in the order
//     chosen, with a pause or a smooth crossfade between them; the sound of a video can be one of them.
//   - Change sound format (Video and sound): any sound (or the sound of a video) as MP3, M4A (AAC), WAV, FLAC
//     (lossless, written here) or OGG (Opus, from the browser's own encoder in an Ogg file written here), many at once.
//   - Mark up a picture (Photos): arrows, boxes, circles, numbered steps, text, a highlighter, a pen and blur boxes
//     on a screenshot or photo, with Undo; saved as a PNG the same size as the picture.
// The sound is read by super11.js (soundOf: the browser's decoder, then Mediabunny) and MP3/M4A made there too.
// Uses app.js's helpers ($, t, toast, escapeHtml, formatSize, loadScript, wsSend) directly.
'use strict';
(function () {
  const S11 = '/super11.js?v=1';
  const AV = 'audio/*,video/*,.mp3,.m4a,.aac,.wav,.ogg,.oga,.opus,.flac,.weba,.webm,.mp4,.mov,.m4v,.mkv,.amr,.3gp';
  const mine = (msg) => Object.assign(new Error(msg), { mine: 1 });
  const stat = (kind) => { try { wsSend({ type: 'stat', kind }); } catch {} };
  const baseName = (name) => String(name || 'file').replace(/\.[^./]*$/, '') || 'file';
  const size = (n) => (typeof formatSize === 'function' ? formatSize(n) : `${Math.round(n / 1024)} KB`);
  const esc = (s) => escapeHtml(String(s));
  const tick = () => new Promise((r) => setTimeout(r, 0));
  const clock = (s) => { s = Math.max(0, Math.round(s)); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };
  const s11 = () => loadScript(S11).then(() => window.Super11);
  let api = null;

  const STYLE = `
.s13-row { display: flex; gap: 8px; flex-wrap: wrap; align-items: center; margin: 8px 0; }
.s13-row label { display: flex; gap: 6px; align-items: center; }
.s13-row select { padding: 8px 10px; border-radius: 10px; border: 1px solid rgba(127,127,127,.35); background: transparent; color: inherit; font: inherit; min-width: 0; }
.s13-list { list-style: none; margin: 8px 0; padding: 0; display: flex; flex-direction: column; gap: 6px; max-height: 34vh; overflow-y: auto; }
.s13-list li { display: flex; gap: 6px; align-items: center; padding: 6px 8px; border-radius: 12px; background: rgba(127,127,127,.1); }
.s13-list li b { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; unicode-bidi: plaintext; }
.s13-list li small { opacity: .75; white-space: nowrap; }
.s13-list li button { border: 0; background: rgba(127,127,127,.15); color: inherit; border-radius: 8px; width: 32px; height: 32px; cursor: pointer; font: inherit; flex: none; }
.s13-list li button:disabled { opacity: .35; cursor: default; }
.s13-tools { display: flex; gap: 6px; flex-wrap: wrap; margin: 8px 0; }
.s13-tools button { border: 0; border-radius: 10px; padding: 7px 10px; background: rgba(127,127,127,.14); color: inherit; font: inherit; font-size: 13px; font-weight: 600; cursor: pointer; }
.s13-tools button[aria-pressed=true] { background: var(--accent, #5248e8); color: #fff; }
.s13-tools .sw { width: 30px; height: 30px; padding: 0; border-radius: 50%; box-shadow: inset 0 0 0 2px rgba(255,255,255,.6); }
.s13-tools .sw[aria-pressed=true] { outline: 3px solid var(--accent, #5248e8); outline-offset: 1px; }
.s13-stage { position: relative; display: flex; justify-content: center; background: repeating-conic-gradient(rgba(127,127,127,.18) 0 25%, transparent 0 50%) 0 0 / 16px 16px; border-radius: 12px; overflow: hidden; }
.s13-stage canvas { max-width: 100%; max-height: 52vh; touch-action: none; cursor: crosshair; display: block; }
.s13-stage input { position: absolute; min-width: 140px; padding: 4px 6px; border-radius: 6px; border: 2px solid var(--accent, #5248e8); font: 600 16px/1.2 system-ui, sans-serif; background: #fff; color: #111; }
.s13-stage[hidden], .s13-tools[hidden] { display: none; }
`;
  let styled = false;
  function style() {
    if (styled) return;
    styled = true;
    document.head.appendChild(Object.assign(document.createElement('style'), { textContent: STYLE }));
  }
  const btn = (act, label, cls = 'btn ghost') => `<button type="button" class="${cls}" data-s13="${act}">${esc(label)}</button>`;
  const on = (pane, handlers) => pane.addEventListener('click', (e) => {
    const b = e.target.closest('button[data-s13]');
    if (b && handlers[b.dataset.s13]) handlers[b.dataset.s13](b, e);
  });

  // ---------- Sound out ----------
  const mono = (buf, ch) => {
    if (buf.numberOfChannels <= ch) return buf;
    const out = new AudioBuffer({ numberOfChannels: ch, length: buf.length, sampleRate: buf.sampleRate });
    for (let c = 0; c < ch; c++) out.copyToChannel(buf.getChannelData(c), c);
    return out;
  };
  async function resample(buf, rate, ch) {
    ch = Math.min(ch, 2);
    if (buf.sampleRate === rate && buf.numberOfChannels === ch) return buf;
    const ctx = new OfflineAudioContext(ch, Math.max(1, Math.ceil(buf.duration * rate)), rate);
    const s = ctx.createBufferSource();
    s.buffer = buf;
    s.connect(ctx.destination);
    s.start();
    return ctx.startRendering();
  }
  const int16 = (f) => { const v = Math.max(-1, Math.min(1, f)); return Math.round(v < 0 ? v * 32768 : v * 32767); };
  // 16-bit PCM in a RIFF/WAVE box
  function wavOf(buf) {
    buf = mono(buf, 2);
    const ch = buf.numberOfChannels, n = buf.length, rate = buf.sampleRate;
    const out = new DataView(new ArrayBuffer(44 + n * ch * 2));
    const str = (at, s) => { for (let i = 0; i < s.length; i++) out.setUint8(at + i, s.charCodeAt(i)); };
    str(0, 'RIFF'); out.setUint32(4, 36 + n * ch * 2, true); str(8, 'WAVE'); str(12, 'fmt ');
    out.setUint32(16, 16, true); out.setUint16(20, 1, true); out.setUint16(22, ch, true); out.setUint32(24, rate, true);
    out.setUint32(28, rate * ch * 2, true); out.setUint16(32, ch * 2, true); out.setUint16(34, 16, true);
    str(36, 'data'); out.setUint32(40, n * ch * 2, true);
    const d = [...Array(ch)].map((_, c) => buf.getChannelData(c));
    let p = 44;
    for (let i = 0; i < n; i++) for (let c = 0; c < ch; c++) { out.setInt16(p, int16(d[c][i]), true); p += 2; }
    return new Blob([out.buffer], { type: 'audio/wav' });
  }

  // A bit writer for FLAC (most significant bit first)
  class Bits {
    constructor(cap) { this.b = new Uint8Array(cap); this.p = 0; this.acc = 0; this.n = 0; }
    room(k) { if (this.p + k <= this.b.length) return; const nb = new Uint8Array(Math.max(this.b.length * 2, this.p + k + 65536)); nb.set(this.b.subarray(0, this.p)); this.b = nb; }
    put(v, n) { // n <= 24 bits, v >= 0
      if (!n) return;
      this.acc = (this.acc << n) | v;
      this.n += n;
      if (this.n >= 8) this.room(4);
      while (this.n >= 8) { this.n -= 8; this.b[this.p++] = (this.acc >>> this.n) & 255; }
      this.acc &= (1 << this.n) - 1;
    }
    big(v, n) { while (n > 24) { n -= 24; this.put(Math.floor(v / 2 ** n) % 16777216, 24); } this.put(v % 2 ** n, n); }
    zeros(q) { while (q > 24) { this.put(0, 24); q -= 24; } this.put(0, q); }
    align() { if (this.n) this.put(0, 8 - this.n); }
  }
  const CRC8 = new Uint8Array(256), CRC16 = new Uint16Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let k = 0; k < 8; k++) c = (c & 0x80) ? ((c << 1) ^ 0x07) & 255 : (c << 1) & 255;
    CRC8[i] = c;
    let d = i << 8;
    for (let k = 0; k < 8; k++) d = (d & 0x8000) ? ((d << 1) ^ 0x8005) & 0xffff : (d << 1) & 0xffff;
    CRC16[i] = d;
  }
  const utf8Num = (v) => {
    if (v < 0x80) return [v];
    const out = [];
    let bytes = v < 0x800 ? 2 : v < 0x10000 ? 3 : v < 0x200000 ? 4 : v < 0x4000000 ? 5 : 6;
    for (let i = bytes - 1; i > 0; i--) { out.unshift(0x80 | (v & 0x3f)); v = Math.floor(v / 64); }
    out.unshift(((0xff00 >> bytes) & 0xff) | v);
    return out;
  };
  // The residuals of the fixed predictors 0-4 (FLAC "FIXED" subframes)
  function residual(x, order, out) {
    const n = x.length;
    for (let i = order; i < n; i++) {
      out[i - order] = order === 0 ? x[i] : order === 1 ? x[i] - x[i - 1] : order === 2 ? x[i] - 2 * x[i - 1] + x[i - 2]
        : order === 3 ? x[i] - 3 * x[i - 1] + 3 * x[i - 2] - x[i - 3] : x[i] - 4 * x[i - 1] + 6 * x[i - 2] - 4 * x[i - 3] + x[i - 4];
    }
    return n - order;
  }
  // The best Rice parameter for a partition whose zigzagged residuals add up to sum: the bits it takes (about)
  const riceK = (sum, cnt) => { let k = 0; while (k < 14 && cnt * 2 ** (k + 1) < sum) k++; return k; };
  const PRE = new Float64Array(4097);
  function subframe(w, x, tmp) {
    const n = x.length;
    let same = true;
    for (let i = 1; i < n && same; i++) same = x[i] === x[0];
    if (same) { w.put(0, 8); w.put(x[0] & 0xffff, 16); return; } // CONSTANT
    let best = null;
    for (let order = 0; order <= Math.min(4, n - 1); order++) {
      const m = residual(x, order, tmp);
      for (let i = 0; i < m; i++) { const v = tmp[i]; PRE[i + 1] = PRE[i] + (v >= 0 ? 2 * v : -2 * v - 1); }
      // Partitions: 2^po of them (the first one shorter by the order), each with its own parameter
      for (let po = 0; po <= 6; po++) {
        const parts = 1 << po;
        if (n % parts || (n >> po) <= order) break;
        let bits = 0;
        const ks = [];
        for (let p = 0; p < parts; p++) {
          const from = p === 0 ? 0 : p * (n >> po) - order, to = (p + 1) * (n >> po) - order;
          const sum = PRE[to] - PRE[from], cnt = to - from, k = riceK(sum, cnt);
          ks.push(k);
          bits += 4 + cnt * (k + 1) + sum / 2 ** k;
        }
        if (!best || bits < best.bits) best = { order, po, ks, bits };
      }
    }
    if (best.bits + best.order * 16 >= n * 16) { // VERBATIM
      w.put(2, 8);
      for (let i = 0; i < n; i++) w.put(x[i] & 0xffff, 16);
      return;
    }
    residual(x, best.order, tmp);
    w.put(0x10 | best.order << 1, 8); // 0 001xxx 0
    for (let i = 0; i < best.order; i++) w.put(x[i] & 0xffff, 16);
    w.put(0, 2);
    w.put(best.po, 4);
    const parts = 1 << best.po;
    for (let p = 0; p < parts; p++) {
      const k = best.ks[p], from = p === 0 ? 0 : p * (n >> best.po) - best.order, to = (p + 1) * (n >> best.po) - best.order;
      w.put(k, 4);
      const lim = 2 ** k;
      for (let i = from; i < to; i++) {
        const v = tmp[i], u = v >= 0 ? 2 * v : -2 * v - 1;
        const q = Math.floor(u / lim);
        w.zeros(q);
        w.put(1, 1);
        w.put(u % lim, k);
      }
    }
  }
  const RATE_CODE = { 8000: 4, 16000: 5, 22050: 6, 24000: 7, 32000: 8, 44100: 9, 48000: 10, 96000: 11 };
  // A lossless FLAC file (16 bits), fixed predictors and Rice codes: about half the size of a WAV for music
  async function flacOf(buf, onStep = () => {}) {
    buf = mono(buf, 2);
    const ch = buf.numberOfChannels, n = buf.length, rate = buf.sampleRate, BS = 4096;
    const pcm = [...Array(ch)].map((_, c) => { const f = buf.getChannelData(c), o = new Int32Array(n); for (let i = 0; i < n; i++) o[i] = int16(f[i]); return o; });
    const w = new Bits(Math.max(65536, n * ch));
    for (const c of 'fLaC') w.put(c.charCodeAt(0), 8);
    w.put(0x80, 8); w.put(34, 24); // last metadata block, STREAMINFO, 34 bytes
    w.put(BS, 16); w.put(BS, 16); w.put(0, 24); w.put(0, 24);
    w.put(rate, 20); w.put(ch - 1, 3); w.put(15, 5); w.big(n, 36);
    for (let i = 0; i < 16; i++) w.put(0, 8); // no MD5
    const tmp = new Int32Array(BS);
    let frame = 0;
    for (let at = 0; at < n; at += BS, frame++) {
      const len = Math.min(BS, n - at), start = w.p;
      w.put(0xfff8, 16);
      w.put(len === BS ? 12 : 7, 4);
      w.put(RATE_CODE[rate] || 0, 4);
      w.put(ch - 1, 4); w.put(4, 3); w.put(0, 1);
      for (const b of utf8Num(frame)) w.put(b, 8);
      if (len !== BS) w.put(len - 1, 16);
      let c8 = 0;
      for (let i = start; i < w.p; i++) c8 = CRC8[c8 ^ w.b[i]];
      w.put(c8, 8);
      for (let c = 0; c < ch; c++) subframe(w, pcm[c].subarray(at, at + len), tmp);
      w.align();
      let c16 = 0;
      for (let i = start; i < w.p; i++) c16 = ((c16 << 8) & 0xffff) ^ CRC16[(c16 >> 8) ^ w.b[i]];
      w.put(c16, 16);
      if (frame % 64 === 63) { onStep(at / n); await tick(); }
    }
    return new Blob([w.b.subarray(0, w.p)], { type: 'audio/flac' });
  }

  // Ogg pages (RFC 3533) around Opus packets (RFC 7845)
  const OGG_CRC = new Uint32Array(256);
  for (let i = 0; i < 256; i++) { let c = i << 24; for (let k = 0; k < 8; k++) c = (c & 0x80000000) ? (c << 1) ^ 0x04c11db7 : c << 1; OGG_CRC[i] = c >>> 0; }
  function oggPage(packets, flags, granule, serial, seq) {
    const segs = [];
    for (const p of packets) { let left = p.length; while (left >= 255) { segs.push(255); left -= 255; } segs.push(left); }
    const body = packets.reduce((s, p) => s + p.length, 0);
    const page = new Uint8Array(27 + segs.length + body);
    const dv = new DataView(page.buffer);
    page.set([79, 103, 103, 83], 0);
    page[5] = flags;
    dv.setUint32(6, granule % 4294967296, true); dv.setUint32(10, Math.floor(granule / 4294967296), true);
    dv.setUint32(14, serial, true); dv.setUint32(18, seq, true);
    page[26] = segs.length;
    page.set(segs, 27);
    let at = 27 + segs.length;
    for (const p of packets) { page.set(p, at); at += p.length; }
    let crc = 0;
    for (let i = 0; i < page.length; i++) crc = ((crc << 8) ^ OGG_CRC[((crc >>> 24) ^ page[i]) & 255]) >>> 0;
    dv.setUint32(22, crc, true);
    return page;
  }
  // An AudioBuffer as Opus in an Ogg file, where the browser can make Opus (WebCodecs): null where it can't
  async function opusOf(buf, kbps = 128, onStep = () => {}) {
    if (!window.AudioEncoder || !window.AudioData) return null;
    const ch = Math.min(2, buf.numberOfChannels);
    const cfg = { codec: 'opus', sampleRate: 48000, numberOfChannels: ch, bitrate: Math.min(256, kbps) * 1000 };
    if (!(await AudioEncoder.isConfigSupported(cfg).catch(() => null))?.supported) return null;
    const b = await resample(buf, 48000, ch);
    const packets = [];
    let preSkip = 312, failed = null;
    const enc = new AudioEncoder({
      output: (chunk, meta) => {
        const d = new Uint8Array(chunk.byteLength);
        chunk.copyTo(d);
        packets.push({ d, n: Math.round((chunk.duration || 20000) * 48 / 1000) });
        const desc = meta?.decoderConfig?.description;
        if (desc && packets.length === 1) {
          const v = new Uint8Array(desc.buffer || desc, desc.byteOffset || 0, desc.byteLength);
          if (v.length >= 12 && String.fromCharCode(...v.subarray(0, 8)) === 'OpusHead') preSkip = v[10] | v[11] << 8;
        }
      },
      error: (e) => { failed = e; },
    });
    enc.configure(cfg);
    const STEP = 48000;
    for (let i = 0; i < b.length && !failed; i += STEP) {
      const n = Math.min(STEP, b.length - i);
      const data = new Float32Array(n * ch);
      for (let c = 0; c < ch; c++) data.set(b.getChannelData(c).subarray(i, i + n), c * n);
      enc.encode(new AudioData({ format: 'f32-planar', sampleRate: 48000, numberOfFrames: n, numberOfChannels: ch, timestamp: Math.round(i / 48 * 1000), data }));
      if (enc.encodeQueueSize > 8) await new Promise((r) => setTimeout(r, 5));
      if ((i / STEP) % 10 === 0) { onStep(i / b.length); await tick(); }
    }
    await enc.flush();
    enc.close();
    if (failed || !packets.length) return null;
    const serial = crypto.getRandomValues(new Uint32Array(1))[0];
    const head = new Uint8Array(19);
    head.set([...'OpusHead'].map((c) => c.charCodeAt(0)));
    head[8] = 1; head[9] = ch; head[10] = preSkip & 255; head[11] = preSkip >> 8;
    new DataView(head.buffer).setUint32(12, buf.sampleRate, true);
    const vendor = [...'OmniBeam'].map((c) => c.charCodeAt(0));
    const tags = new Uint8Array(8 + 4 + vendor.length + 4);
    tags.set([...'OpusTags'].map((c) => c.charCodeAt(0)));
    tags[8] = vendor.length;
    tags.set(vendor, 12);
    const pages = [oggPage([head], 2, 0, serial, 0), oggPage([tags], 0, 0, serial, 1)];
    let seq = 2, gran = preSkip, group = [], segs = 0;
    const end = preSkip + b.length;
    for (let i = 0; i < packets.length; i++) {
      const p = packets[i];
      group.push(p.d);
      segs += Math.floor(p.d.length / 255) + 1;
      gran += p.n;
      const last = i === packets.length - 1;
      if (last || segs > 200 || group.length >= 50) {
        pages.push(oggPage(group, last ? 4 : 0, last ? Math.min(gran, end) : gran, serial, seq++));
        group = []; segs = 0;
      }
    }
    return new Blob(pages, { type: 'audio/ogg' });
  }

  const FORMATS = [
    { v: 'mp3', label: 'MP3', ext: 'mp3' },
    { v: 'm4a', label: 'M4A (AAC)', ext: 'm4a' },
    { v: 'wav', label: 'WAV', ext: 'wav' },
    { v: 'flac', label: 'FLAC', ext: 'flac' },
    { v: 'ogg', label: 'OGG (Opus)', ext: 'ogg' },
  ];
  const LOSSLESS = new Set(['wav', 'flac']);
  // One AudioBuffer in the chosen format: { blob, ext }
  async function encode(buf, fmt, kbps = 192, onStep) {
    if (fmt === 'wav') return { blob: wavOf(buf), ext: 'wav' };
    if (fmt === 'flac') return { blob: await flacOf(buf, onStep), ext: 'flac' };
    if (fmt === 'ogg') {
      const blob = await opusOf(buf, kbps, onStep);
      if (!blob) throw mine(t('This browser can\'t make {what} files. Choose another format.', { what: 'OGG (Opus)' }));
      return { blob, ext: 'ogg' };
    }
    const S = await s11();
    if (fmt === 'm4a') {
      const blob = await S.aacOf(buf);
      if (!blob) throw mine(t('This browser can\'t make {what} files. Choose another format.', { what: 'M4A' }));
      return { blob, ext: 'm4a' };
    }
    if (buf.sampleRate > 48000) buf = await resample(buf, 48000, buf.numberOfChannels);
    return { blob: await S.mp3Of(buf, Math.min(320, kbps), onStep), ext: 'mp3' };
  }
  const extOf = (name) => (String(name).match(/\.([a-z0-9]{2,5})$/i)?.[1] || '').toUpperCase();
  const formatSelect = (act, selected) => `<select data-s13="${act}">${FORMATS.map((f) => `<option value="${f.v}"${f.v === selected ? ' selected' : ''}>${f.label}</option>`).join('')}</select>`;
  const qualitySelect = (act) => `<select data-s13="${act}"><option value="128">128 kbps</option><option value="192" selected>192 kbps</option><option value="256">256 kbps</option><option value="320">320 kbps</option></select>`;

  // ---------- Join sounds ----------
  // The sounds one after another (44.1 kHz): gap seconds of quiet between them, or a crossfade of cross seconds, and
  // fade: half a second in at the start and out at the end
  async function joinBuffers(bufs, { gap = 0, cross = 0, fade = false } = {}) {
    const RATE = 44100;
    const ch = Math.min(2, Math.max(...bufs.map((b) => b.numberOfChannels)));
    const parts = [];
    let at = 0;
    bufs.forEach((b, i) => {
      const c = i && cross ? Math.min(cross, b.duration / 2, bufs[i - 1].duration / 2) : 0;
      at -= c;
      parts.push({ b, at, c });
      at += b.duration + (!cross && i < bufs.length - 1 ? gap : 0);
    });
    const total = at;
    if (total > 3 * 3600) throw mine(t('Together they are too long (up to 3 hours).'));
    const ctx = new OfflineAudioContext(ch, Math.max(1, Math.ceil(total * RATE)), RATE);
    parts.forEach((p, i) => {
      const src = ctx.createBufferSource();
      src.buffer = p.b;
      const g = ctx.createGain();
      src.connect(g).connect(ctx.destination);
      const end = p.at + p.b.duration, next = parts[i + 1]?.c || 0;
      g.gain.setValueAtTime(p.c ? 0 : 1, p.at);
      if (p.c) g.gain.linearRampToValueAtTime(1, p.at + p.c);
      if (next) { g.gain.setValueAtTime(1, end - next); g.gain.linearRampToValueAtTime(0, end); }
      src.start(p.at);
    });
    let out = await ctx.startRendering();
    if (fade) {
      const f = Math.min(Math.floor(RATE / 2), Math.floor(out.length / 4));
      for (let c = 0; c < out.numberOfChannels; c++) {
        const d = out.getChannelData(c);
        for (let i = 0; i < f; i++) { const k = i / f; d[i] *= k; d[d.length - 1 - i] *= k; }
      }
    }
    return out;
  }
  function mountJoin(pane) {
    let files = [];
    pane.innerHTML = `<p class="muted small" data-k="about"></p>
      <div class="s13-row">${btn('pick', t('Choose sounds'))}<span class="small" data-k="n"></span></div>
      <ol class="s13-list" data-k="list"></ol>
      <div class="s13-row">
        <label><span data-k="between"></span><select data-s13="gap"><option value="0"></option><option value="1" selected></option><option value="2"></option><option value="x2"></option><option value="x5"></option></select></label>
        <label><input type="checkbox" data-s13="fade"><span data-k="fade"></span></label>
      </div>
      <div class="s13-row"><label><span data-k="fmt"></span>${formatSelect('fmt', 'mp3')}</label><label data-k="qbox"><span data-k="q"></span>${qualitySelect('q')}</label></div>
      <div class="s13-row">${btn('go', t('Join the sounds'), 'btn')}</div>`;
    $('[data-k=about]', pane).textContent = t('Put songs, voice notes and recordings one after another in one file, in the order you choose. The sound of a video works too. Done on this device.');
    $('[data-k=between]', pane).textContent = t('Between them');
    const g = $('[data-s13=gap]', pane).options;
    g[0].textContent = t('Nothing'); g[1].textContent = t('{n} second of quiet', { n: 1 }); g[2].textContent = t('{n} seconds of quiet', { n: 2 });
    g[3].textContent = t('Crossfade {n} seconds', { n: 2 }); g[4].textContent = t('Crossfade {n} seconds', { n: 5 });
    $('[data-k=fade]', pane).textContent = t('Fade in and out');
    $('[data-k=fmt]', pane).textContent = t('Format');
    $('[data-k=q]', pane).textContent = t('Quality');
    const list = $('[data-k=list]', pane);
    const show = () => {
      list.replaceChildren(...files.map((f, i) => {
        const li = document.createElement('li');
        li.innerHTML = `<small>${i + 1}.</small><b></b><small></small><button type="button" data-mv="-1">↑</button><button type="button" data-mv="1">↓</button><button type="button" data-mv="x">✕</button>`;
        li.dataset.i = i;
        $('b', li).textContent = f.name;
        $('b + small', li).textContent = size(f.size);
        $('[data-mv="-1"]', li).disabled = i === 0;
        $('[data-mv="1"]', li).disabled = i === files.length - 1;
        for (const b of li.querySelectorAll('button')) b.setAttribute('aria-label', b.dataset.mv === 'x' ? t('Remove') : b.dataset.mv === '1' ? t('Move down') : t('Move up'));
        return li;
      }));
    };
    list.addEventListener('click', (e) => {
      const b = e.target.closest('[data-mv]');
      if (!b || api.busy()) return;
      const i = Number(b.closest('li').dataset.i);
      if (b.dataset.mv === 'x') files.splice(i, 1);
      else { const j = i + Number(b.dataset.mv); [files[i], files[j]] = [files[j], files[i]]; }
      show(); paint();
    });
    const paint = () => {
      $('[data-k=n]', pane).textContent = files.length ? t('{n} sounds', { n: files.length }) : '';
      $('[data-k=qbox]', pane).hidden = LOSSLESS.has($('[data-s13=fmt]', pane).value);
      $('[data-s13=go]', pane).disabled = api.busy() || files.length < 2;
    };
    pane.addEventListener('change', paint);
    const set = (fs) => {
      files = files.concat(fs).slice(0, 50);
      api.setResults([]);
      api.say(files.length === 1 ? t('Add at least one more sound.') : '');
      show(); paint();
    };
    const run = async () => {
      if (api.busy() || files.length < 2) return;
      api.setBusy(true);
      try {
        const S = await s11();
        const bufs = [];
        for (let i = 0; i < files.length; i++) {
          api.say(t('Reading {name}…', { name: files[i].name }));
          bufs.push(await S.soundOf(files[i]));
          await tick();
        }
        const gv = $('[data-s13=gap]', pane).value;
        const joined = await joinBuffers(bufs, { gap: gv[0] === 'x' ? 0 : Number(gv), cross: gv[0] === 'x' ? Number(gv.slice(1)) : 0, fade: $('[data-s13=fade]', pane).checked });
        bufs.length = 0;
        api.say(t('Making the file…'));
        const fmt = $('[data-s13=fmt]', pane).value;
        const { blob, ext } = await encode(joined, fmt, Number($('[data-s13=q]', pane).value) || 192, (p) => api.say(t('Making the file… {pct}%', { pct: Math.round(p * 100) })));
        const file = new File([blob], `${baseName(files[0].name)} + ${files.length - 1}.${ext}`, { type: blob.type });
        file.note = clock(joined.duration) + ' · ' + size(file.size);
        api.setResults([file]);
        api.say(t('Done: {n} sounds in one file, {time} long.', { n: files.length, time: clock(joined.duration) }));
        stat('ftsjoin');
      } catch (err) {
        if (!err?.mine) console.warn('sjoin', err);
        api.say(err?.mine ? err.message : t('No sound could be read from one of the files.'));
      } finally { api.setBusy(false); }
    };
    on(pane, { pick: () => api.pick(AV, set), go: run });
    return { paint, set, run, get files() { return files; } };
  }

  // ---------- Change sound format ----------
  function mountConv(pane) {
    let files = [];
    pane.innerHTML = `<p class="muted small" data-k="about"></p>
      <div class="s13-row">${btn('pick', t('Choose sounds'))}<span class="small" data-k="n"></span></div>
      <div class="s13-row"><label><span data-k="fmt"></span>${formatSelect('fmt', 'mp3')}</label><label data-k="qbox"><span data-k="q"></span>${qualitySelect('q')}</label></div>
      <p class="muted small" data-k="hint"></p>
      <div class="s13-row">${btn('go', t('Change the format'), 'btn')}</div>`;
    $('[data-k=about]', pane).textContent = t('Turn any sound, or the sound of a video, into MP3, M4A, WAV, FLAC or OGG. Many at once, done on this device.');
    $('[data-k=fmt]', pane).textContent = t('Format');
    $('[data-k=q]', pane).textContent = t('Quality');
    const HINT = {
      mp3: 'Plays everywhere: phones, cars, old players.', m4a: 'Smaller than MP3 at the same quality; iPhone and Apple Music like it.',
      wav: 'No quality lost, the biggest files: for editing.', flac: 'No quality lost, about half the size of WAV: for keeping music.',
      ogg: 'Very small at good quality: for voice and the web.',
    };
    const paint = () => {
      const fmt = $('[data-s13=fmt]', pane).value;
      $('[data-k=n]', pane).textContent = files.length ? t('{n} sounds', { n: files.length }) + ' · ' + size(files.reduce((s, f) => s + f.size, 0)) : '';
      $('[data-k=qbox]', pane).hidden = LOSSLESS.has(fmt);
      $('[data-k=hint]', pane).textContent = t(HINT[fmt]);
      $('[data-s13=go]', pane).disabled = api.busy() || !files.length;
    };
    pane.addEventListener('change', paint);
    const set = (fs) => { files = fs.slice(0, 50); api.setResults([]); api.say(''); paint(); };
    const run = async () => {
      if (api.busy() || !files.length) return;
      api.setBusy(true);
      const fmt = $('[data-s13=fmt]', pane).value, kbps = Number($('[data-s13=q]', pane).value) || 192;
      const out = [];
      let bad = 0, why = '';
      try {
        const S = await s11();
        for (let i = 0; i < files.length; i++) {
          const f = files[i];
          const say = (p) => api.say(t('Changing {i} of {n}: {name}… {pct}%', { i: i + 1, n: files.length, name: f.name, pct: Math.round(p * 100) }));
          say(0);
          try {
            const buf = await S.soundOf(f, (p) => say(p / 2));
            const { blob, ext } = await encode(buf, fmt, kbps, (p) => say(0.5 + p / 2));
            const file = new File([blob], `${baseName(f.name)}.${ext}`, { type: blob.type });
            file.note = `${extOf(f.name) || '?'} → ${ext.toUpperCase()} · ${clock(buf.duration)} · ${size(file.size)}`;
            out.push(file);
          } catch (err) { bad++; if (err?.mine) why = err.message; else console.warn('sconv', err); }
          await tick();
        }
        api.setResults(out);
        api.say(why && !out.length ? why : bad ? t('{n} ready. {bad} could not be read.', { n: out.length, bad }) : t('Done: {n} files.', { n: out.length }));
        if (out.length) stat('ftsconv');
      } finally { api.setBusy(false); }
    };
    on(pane, { pick: () => api.pick(AV, set), go: run });
    return { paint, set, run, get files() { return files; } };
  }

  // ---------- Mark up a picture ----------
  const COLOURS = ['#ef4444', '#f59e0b', '#22c55e', '#3b82f6', '#a855f7', '#111111', '#ffffff'];
  const TOOLS = [['arrow', 'Arrow'], ['box', 'Box'], ['oval', 'Circle'], ['num', 'Number'], ['text', 'Text'], ['mark', 'Highlight'], ['pen', 'Pen'], ['blur', 'Blur']];
  // Draws one mark on a 2D context (picture pixels); base: the picture, for blur boxes
  function drawMark(g, m, base) {
    const lw = m.w;
    g.save();
    g.lineCap = 'round';
    g.lineJoin = 'round';
    g.strokeStyle = g.fillStyle = m.c;
    g.lineWidth = lw;
    const x = Math.min(m.x, m.x2), y = Math.min(m.y, m.y2), w = Math.abs(m.x2 - m.x), h = Math.abs(m.y2 - m.y);
    if (m.k === 'box') g.strokeRect(x, y, w, h);
    else if (m.k === 'oval') { g.beginPath(); g.ellipse(x + w / 2, y + h / 2, Math.max(1, w / 2), Math.max(1, h / 2), 0, 0, Math.PI * 2); g.stroke(); }
    else if (m.k === 'mark') { g.globalAlpha = 0.38; g.fillRect(x, y, w, h); }
    else if (m.k === 'arrow') {
      const a = Math.atan2(m.y2 - m.y, m.x2 - m.x), head = Math.max(lw * 3.2, 14);
      g.beginPath(); g.moveTo(m.x, m.y); g.lineTo(m.x2 - Math.cos(a) * head * 0.6, m.y2 - Math.sin(a) * head * 0.6); g.stroke();
      g.beginPath(); g.moveTo(m.x2, m.y2);
      g.lineTo(m.x2 - head * Math.cos(a - 0.45), m.y2 - head * Math.sin(a - 0.45));
      g.lineTo(m.x2 - head * Math.cos(a + 0.45), m.y2 - head * Math.sin(a + 0.45));
      g.closePath(); g.fill();
    } else if (m.k === 'pen') {
      g.beginPath();
      m.pts.forEach((p, i) => (i ? g.lineTo(p[0], p[1]) : g.moveTo(p[0], p[1])));
      g.stroke();
    } else if (m.k === 'num') {
      const r = Math.max(lw * 3, 16);
      g.beginPath(); g.arc(m.x, m.y, r, 0, Math.PI * 2); g.fill();
      g.fillStyle = m.c === '#ffffff' || m.c === '#f59e0b' ? '#111' : '#fff';
      g.font = `700 ${Math.round(r * 1.15)}px system-ui, sans-serif`;
      g.textAlign = 'center'; g.textBaseline = 'middle';
      g.fillText(String(m.n), m.x, m.y + r * 0.06);
    } else if (m.k === 'text') {
      const px = Math.max(lw * 5, 18);
      g.font = `700 ${px}px system-ui, sans-serif`;
      g.textBaseline = 'top';
      g.lineWidth = Math.max(2, px / 7);
      g.strokeStyle = m.c === '#111111' ? '#fff' : '#000';
      g.globalAlpha = 0.55;
      g.strokeText(m.text, m.x, m.y);
      g.globalAlpha = 1;
      g.fillText(m.text, m.x, m.y);
    } else if (m.k === 'blur' && w > 2 && h > 2) {
      const cell = Math.max(6, Math.round(Math.max(w, h) / 14));
      const sw = Math.max(1, Math.round(w / cell)), sh = Math.max(1, Math.round(h / cell));
      const c = Object.assign(document.createElement('canvas'), { width: sw, height: sh });
      c.getContext('2d').drawImage(base, x, y, w, h, 0, 0, sw, sh);
      g.imageSmoothingEnabled = false;
      g.drawImage(c, 0, 0, sw, sh, x, y, w, h);
    }
    g.restore();
  }
  function render(canvas, img, marks) {
    const g = canvas.getContext('2d');
    g.clearRect(0, 0, canvas.width, canvas.height);
    g.drawImage(img, 0, 0, canvas.width, canvas.height);
    const k = canvas.width / img.width;
    g.save();
    g.scale(k, k);
    for (const m of marks) drawMark(g, m, img);
    g.restore();
  }
  function mountMarkup(pane) {
    let file = null, img = null, marks = [], tool = 'arrow', colour = COLOURS[0], width = 0, drawing = null, typing = null;
    pane.innerHTML = `<p class="muted small" data-k="about"></p>
      <div class="s13-row">${btn('pick', t('Choose a picture'))}<span class="small" data-k="n"></span></div>
      <div class="s13-tools" data-k="tools" role="toolbar">${TOOLS.map(([k]) => `<button type="button" data-tool="${k}" aria-pressed="${k === tool}"></button>`).join('')}</div>
      <div class="s13-tools" data-k="colours">${COLOURS.map((c) => `<button type="button" class="sw" data-colour="${c}" style="background:${c}" aria-pressed="${c === colour}"></button>`).join('')}
        <button type="button" data-width="1">S</button><button type="button" data-width="2" aria-pressed="true">M</button><button type="button" data-width="3">L</button>
        ${btn('undo', t('Undo'))}${btn('clear', t('Clear'))}</div>
      <div class="s13-stage" data-k="stage"><canvas></canvas></div>
      <div class="s13-row">${btn('go', t('Save the picture'), 'btn')}</div>`;
    $('[data-k=about]', pane).textContent = t('Draw arrows, boxes, circles, numbered steps and text on a screenshot or photo, highlight a part or blur what is private, then save or send it. Paste a screenshot with Ctrl+V.');
    const LABELS = { arrow: 'Arrow', box: 'Box', oval: 'Circle', num: 'Number', text: 'Text', mark: 'Highlight', pen: 'Pen', blur: 'Blur' };
    for (const b of pane.querySelectorAll('[data-tool]')) b.textContent = t(LABELS[b.dataset.tool]);
    const NAMES = ['Red', 'Orange', 'Green', 'Blue', 'Purple', 'Black', 'White'];
    pane.querySelectorAll('[data-colour]').forEach((b, i) => { b.title = t(NAMES[i]); b.setAttribute('aria-label', b.title); });
    pane.querySelectorAll('[data-width]').forEach((b) => b.setAttribute('aria-label', t(['Thin', 'Medium', 'Thick'][b.dataset.width - 1])));
    const stage = $('[data-k=stage]', pane), canvas = $('canvas', stage);
    width = 2;
    const lineW = () => (img ? Math.max(2, Math.round(Math.max(img.width, img.height) / 400)) : 3) * [0, 0.6, 1, 1.8][width];
    const paintCanvas = () => { if (img) render(canvas, img, drawing ? marks.concat(drawing) : marks); };
    const paint = () => {
      $('[data-k=n]', pane).textContent = file ? `${file.name} · ${img ? `${img.width}×${img.height}` : ''}` : '';
      stage.hidden = !img;
      $('[data-k=tools]', pane).hidden = !img;
      $('[data-k=colours]', pane).hidden = !img;
      $('[data-s13=undo]', pane).disabled = !marks.length;
      $('[data-s13=clear]', pane).disabled = !marks.length;
      $('[data-s13=go]', pane).disabled = api.busy() || !img;
    };
    const set = async (fs) => {
      const f = fs.find((x) => /^image\//.test(x.type) || /\.(png|jpe?g|webp|gif|bmp|avif)$/i.test(x.name));
      if (!f) return;
      try {
        const bmp = await createImageBitmap(f, { imageOrientation: 'from-image' });
        file = f; img = bmp; marks = [];
        // The canvas has the picture's own pixels up to 1600 wide (drawn smaller by CSS); marks are kept in picture pixels
        const k = Math.min(1, 1600 / bmp.width);
        canvas.width = Math.round(bmp.width * k);
        canvas.height = Math.round(bmp.height * k);
        api.setResults([]);
        api.say('');
        paintCanvas();
      } catch { api.say(t('This picture could not be opened.')); }
      paint();
    };
    const at = (e) => {
      const r = canvas.getBoundingClientRect();
      return [(e.clientX - r.left) * (img.width / r.width), (e.clientY - r.top) * (img.height / r.height)];
    };
    const commitText = () => {
      if (!typing) return;
      const { input, x, y } = typing;
      typing = null;
      const text = input.value.trim();
      input.remove();
      if (text) marks.push({ k: 'text', x, y, text: text.slice(0, 200), c: colour, w: lineW() });
      paintCanvas(); paint();
    };
    canvas.addEventListener('pointerdown', (e) => {
      if (!img || e.button) return;
      e.preventDefault();
      commitText();
      const [x, y] = at(e);
      if (tool === 'num') { marks.push({ k: 'num', x, y, n: marks.filter((m) => m.k === 'num').length + 1, c: colour, w: lineW() }); paintCanvas(); paint(); return; }
      if (tool === 'text') {
        const input = Object.assign(document.createElement('input'), { type: 'text', maxLength: 200 });
        input.setAttribute('aria-label', t('Text'));
        const r = canvas.getBoundingClientRect(), s = stage.getBoundingClientRect();
        input.style.left = `${Math.min(e.clientX - s.left, s.width - 150)}px`;
        input.style.top = `${e.clientY - s.top - 4}px`;
        stage.appendChild(input);
        typing = { input, x, y };
        input.addEventListener('keydown', (ev) => { if (ev.key === 'Enter') { ev.preventDefault(); commitText(); } else if (ev.key === 'Escape') { ev.preventDefault(); ev.stopPropagation(); input.value = ''; commitText(); } });
        setTimeout(() => input.focus(), 50);
        void r;
        return;
      }
      try { canvas.setPointerCapture(e.pointerId); } catch {}
      drawing = { k: tool, x, y, x2: x, y2: y, c: colour, w: tool === 'mark' ? 0 : lineW(), pts: [[x, y]] };
      paintCanvas();
    });
    canvas.addEventListener('pointermove', (e) => {
      if (!drawing) return;
      const [x, y] = at(e);
      drawing.x2 = x; drawing.y2 = y;
      if (drawing.k === 'pen') drawing.pts.push([x, y]);
      paintCanvas();
    });
    const up = () => {
      if (!drawing) return;
      const d = drawing;
      drawing = null;
      const big = Math.hypot(d.x2 - d.x, d.y2 - d.y) > 4 || (d.k === 'pen' && d.pts.length > 2);
      if (big) { if (d.k !== 'pen') delete d.pts; marks.push(d); }
      paintCanvas(); paint();
    };
    canvas.addEventListener('pointerup', up);
    canvas.addEventListener('pointercancel', up);
    pane.addEventListener('click', (e) => {
      const b = e.target.closest('[data-tool],[data-colour],[data-width]');
      if (!b) return;
      if (b.dataset.tool) { tool = b.dataset.tool; pane.querySelectorAll('[data-tool]').forEach((x) => x.setAttribute('aria-pressed', String(x === b))); }
      if (b.dataset.colour) { colour = b.dataset.colour; pane.querySelectorAll('[data-colour]').forEach((x) => x.setAttribute('aria-pressed', String(x === b))); }
      if (b.dataset.width) { width = Number(b.dataset.width); pane.querySelectorAll('[data-width]').forEach((x) => x.setAttribute('aria-pressed', String(x === b))); }
    });
    // Ctrl+Z while this tool is open
    pane.addEventListener('keydown', (e) => { if ((e.ctrlKey || e.metaKey) && e.key === 'z' && !typing) { e.preventDefault(); marks.pop(); paintCanvas(); paint(); } });
    const save = async () => {
      if (!img || api.busy()) return;
      commitText();
      api.setBusy(true);
      try {
        const c = Object.assign(document.createElement('canvas'), { width: img.width, height: img.height });
        render(c, img, marks);
        const blob = await new Promise((r) => c.toBlob(r, 'image/png'));
        c.width = c.height = 0;
        const out = new File([blob], `${baseName(file.name)} (marked).png`, { type: 'image/png' });
        out.note = `${img.width}×${img.height} · ${size(out.size)}`;
        api.setResults([out]);
        api.say(t('Done: {n} marks on the picture.', { n: marks.length }));
        stat('ftmarkup');
      } finally { api.setBusy(false); }
    };
    on(pane, {
      pick: () => api.pick('image/*', set), go: save,
      undo: () => { marks.pop(); paintCanvas(); paint(); },
      clear: () => { marks = []; paintCanvas(); paint(); },
    });
    return { paint, set, save, get marks() { return marks; }, add: (m) => { marks.push(m); paintCanvas(); paint(); }, tool: (k) => pane.querySelector(`[data-tool=${k}]`)?.click() };
  }

  // ---------- File tools panes ----------
  const MOUNTS = { sjoin: mountJoin, sconv: mountConv, markup: mountMarkup };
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
  window.Super13 = { mount, paint, panes, wavOf, flacOf, opusOf, encode, joinBuffers, drawMark, FORMATS };
})();
