// OmniBeam: five of the 2026-12-14 upgrades, loaded by app.js / ftools.js / edit.js the first time one is used.
//   - Find faces and number plates in a photo (Faces): RetinaFace MobileNet 0.25 (MIT, public/bg/faces.onnx, 1.7 MB)
//     and a YOLOv9-tiny licence plate finder (open-image-models, MIT, public/bg/plates.onnx, 7.8 MB), run on this
//     device by ONNX Runtime Web (public/bg/, shared with Remove the background). Used by File tools > Blur faces and
//     number plates and the photo editor's Auto blur: what they find is covered with big squares.
//   - Sharpen and enlarge a photo (Sharpen): Real-ESRGAN general x4 v3 (BSD-3-Clause, public/bg/sharpen.onnx,
//     4.9 MB) on this device, in small pieces. Best for small, old or blurry photos; big photos are first made
//     smaller so it doesn't take ages.
//   - Clean up the sound (CleanSound): RNNoise (BSD, Jitsi's WebAssembly build, Apache-2.0, public/bg/rnnoise.wasm)
//     takes the steady background noise (fans, traffic, wind, hum) out of a voice recording or a video's sound.
//     A video keeps its picture as it is (not re-encoded); only the sound is made again.
//   - Send with no internet (QrBeam, ⋯ menu): text or a small file shown as a run of QR codes that the other
//     device's camera reads. No network, no pairing, nothing leaves the two screens. A SHA-256 check at the end.
//   - Take a photo with a paired phone's camera (RemoteCam, More… on the phone's card): the phone asks its owner,
//     then shows its camera; small preview pictures come here (each one waits for the last to arrive), the shutter
//     button here takes a full-quality photo there, which is sent here (accepted by itself because this device
//     asked) and also kept on the phone to save.
// Nothing is uploaded: all of this runs on the devices. It uses app.js's helpers ($, t, toast, peers, loadScript,
// escapeHtml, formatSize, randomHex, wsSend, keepAwake, chime…).
'use strict';
(function () {
  const ORT = '/bg/ort.wasm.min.js?v=1.31.1';
  const MODEL = { faces: '/bg/faces.onnx?v=1', plates: '/bg/plates.onnx?v=1', sharpen: '/bg/sharpen.onnx?v=1', person: '/bg/person.onnx?v=1' };
  const RNNOISE = '/bg/rnnoise.wasm?v=1';
  const MEDIABUNNY = '/mediabunny.js?v=1.63.0-4';
  const mine = (msg) => Object.assign(new Error(msg), { mine: 1 });
  const stat = (kind, n) => { try { wsSend({ type: 'stat', kind, ...(n ? { n } : {}) }); } catch {} };
  const baseName = (name) => String(name || 'file').replace(/\.[^./]*$/, '') || 'file';
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

  // ---------- ONNX Runtime and the models ----------
  let ortP = null;
  const sessions = {};
  function ortReady() {
    if (!ortP) {
      ortP = loadScript(ORT).then(() => {
        const ort = window.ort;
        if (!ort || typeof WebAssembly !== 'object') throw mine(t('This browser can\'t do that here'));
        if (!ort.env.wasm.wasmPaths) ort.env.wasm.wasmPaths = { mjs: `${location.origin}/bg/ort-wasm-simd-threaded.mjs?v=1.31.1`, wasm: `${location.origin}/bg/ort-wasm-simd-threaded.wasm?v=1.31.1` };
        ort.env.wasm.numThreads = 1;
        ort.env.logLevel = 'error';
        return ort;
      });
      ortP.catch(() => { ortP = null; });
    }
    return ortP;
  }
  async function session(name) {
    if (sessions[name]) return sessions[name];
    const ort = await ortReady();
    const res = await fetch(MODEL[name]);
    if (!res.ok) throw new Error('model ' + res.status);
    sessions[name] = await ort.InferenceSession.create(new Uint8Array(await res.arrayBuffer()), { executionProviders: ['wasm'], graphOptimizationLevel: 'all' });
    return sessions[name];
  }
  const canvasOf = (w, h) => Object.assign(document.createElement('canvas'), { width: w, height: h });
  const ctxOf = (c) => c.getContext('2d', { willReadFrequently: true });
  async function bitmapOf(file) {
    try { return await createImageBitmap(file, { imageOrientation: 'from-image' }); } catch {}
    const url = URL.createObjectURL(file);
    try { return await new Promise((resolve, reject) => { const i = new Image(); i.onload = () => resolve(i); i.onerror = reject; i.src = url; }); } finally { setTimeout(() => URL.revokeObjectURL(url), 1000); }
  }
  const dims = (src) => ({ W: src.width || src.naturalWidth || src.videoWidth, H: src.height || src.naturalHeight || src.videoHeight });

  // ---------- Faces and number plates ----------
  function iou(a, b) {
    const x1 = Math.max(a.x, b.x), y1 = Math.max(a.y, b.y), x2 = Math.min(a.x + a.w, b.x + b.w), y2 = Math.min(a.y + a.h, b.y + b.h);
    const inter = Math.max(0, x2 - x1) * Math.max(0, y2 - y1);
    return inter / (a.w * a.h + b.w * b.h - inter || 1);
  }
  function nms(boxes, th) {
    boxes.sort((a, b) => b.s - a.s);
    const keep = [];
    for (const b of boxes) if (keep.every((k) => iou(k, b) < th)) keep.push(b);
    return keep;
  }
  // RetinaFace priors (steps 8/16/32, two sizes each), in 0..1 of the input
  function priors(ih, iw) {
    const out = [];
    const steps = [8, 16, 32], sizes = [[16, 32], [64, 128], [256, 512]];
    steps.forEach((step, k) => {
      const fh = Math.ceil(ih / step), fw = Math.ceil(iw / step);
      for (let i = 0; i < fh; i++) for (let j = 0; j < fw; j++) for (const m of sizes[k]) out.push([(j + 0.5) * step / iw, (i + 0.5) * step / ih, m / iw, m / ih]);
    });
    return out;
  }
  async function findFaces(src, W, H, side = 1280) {
    const s = await session('faces');
    const ort = window.ort;
    const k = Math.min(1, side / Math.max(W, H));
    const w = Math.max(1, Math.round(W * k)), h = Math.max(1, Math.round(H * k));
    const iw = Math.ceil(w / 32) * 32, ih = Math.ceil(h / 32) * 32;
    const c = canvasOf(iw, ih);
    const g = ctxOf(c);
    g.fillStyle = '#000';
    g.fillRect(0, 0, iw, ih);
    g.drawImage(src, 0, 0, w, h);
    const px = g.getImageData(0, 0, iw, ih).data;
    const N = iw * ih;
    const data = new Float32Array(3 * N);
    for (let i = 0; i < N; i++) { data[i] = px[i * 4 + 2] - 104; data[N + i] = px[i * 4 + 1] - 117; data[2 * N + i] = px[i * 4] - 123; } // BGR
    const out = await s.run({ [s.inputNames[0]]: new ort.Tensor('float32', data, [1, 3, ih, iw]) });
    const loc = out.loc?.data || out[s.outputNames[0]].data;
    const conf = out.conf?.data || out[s.outputNames[1]].data;
    const lms = out.landmarks?.data || (s.outputNames[2] && out[s.outputNames[2]]?.data) || null;
    const pr = priors(ih, iw);
    const found = [];
    for (let p = 0; p < pr.length; p++) {
      const score = conf[p * 2 + 1];
      if (!(score > 0.5)) continue;
      const [cx, cy, sw, sh] = pr[p];
      const x = cx + loc[p * 4] * 0.1 * sw, y = cy + loc[p * 4 + 1] * 0.1 * sh;
      const bw = sw * Math.exp(loc[p * 4 + 2] * 0.2), bh = sh * Math.exp(loc[p * 4 + 3] * 0.2);
      const box = { x: (x - bw / 2) * iw / k, y: (y - bh / 2) * ih / k, w: bw * iw / k, h: bh * ih / k, s: score, kind: 'face' };
      // The five points (eyes, nose tip, mouth corners), in the photo's pixels: Passport photo levels the eyes with them
      if (lms) box.pts = [0, 1, 2, 3, 4].map((q) => [(cx + lms[p * 10 + q * 2] * 0.1 * sw) * iw / k, (cy + lms[p * 10 + q * 2 + 1] * 0.1 * sh) * ih / k]);
      found.push(box);
    }
    c.width = c.height = 0;
    return nms(found, 0.4);
  }
  // Number plates: the whole photo, and for a big one also four overlapping quarters (plates are small)
  async function findPlates(src, W, H) {
    const s = await session('plates');
    const ort = window.ort;
    const S = 384;
    const parts = [[0, 0, W, H]];
    if (Math.max(W, H) > 1000) {
      const pw = W * 0.6, ph = H * 0.6;
      for (const [x, y] of [[0, 0], [W - pw, 0], [0, H - ph], [W - pw, H - ph]]) parts.push([x, y, pw, ph]);
    }
    const c = canvasOf(S, S);
    const g = ctxOf(c);
    const found = [];
    for (const [sx, sy, sw, sh] of parts) {
      const r = Math.min(S / sw, S / sh);
      const nw = Math.round(sw * r), nh = Math.round(sh * r);
      const dw = (S - nw) / 2, dh = (S - nh) / 2;
      g.fillStyle = 'rgb(114,114,114)';
      g.fillRect(0, 0, S, S);
      g.drawImage(src, sx, sy, sw, sh, Math.round(dw - 0.1), Math.round(dh - 0.1), nw, nh);
      const px = g.getImageData(0, 0, S, S).data;
      const N = S * S;
      const data = new Float32Array(3 * N);
      for (let i = 0; i < N; i++) { data[i] = px[i * 4] / 255; data[N + i] = px[i * 4 + 1] / 255; data[2 * N + i] = px[i * 4 + 2] / 255; }
      const out = await s.run({ [s.inputNames[0]]: new ort.Tensor('float32', data, [1, 3, S, S]) });
      const o = out[s.outputNames[0]];
      const rows = o.dims[0], cols = o.dims[1] || 7;
      for (let i = 0; i < rows; i++) {
        const row = o.data.subarray(i * cols, i * cols + cols);
        if (!(row[6] >= 0.35)) continue;
        const x1 = (row[1] - dw) / r + sx, y1 = (row[2] - dh) / r + sy, x2 = (row[3] - dw) / r + sx, y2 = (row[4] - dh) / r + sy;
        if (x2 - x1 < 4 || y2 - y1 < 2) continue;
        found.push({ x: x1, y: y1, w: x2 - x1, h: y2 - y1, s: row[6], kind: 'plate' });
      }
    }
    c.width = c.height = 0;
    return nms(found, 0.45);
  }
  // Both, a little bigger than what was found (hair, the plate's frame), inside the picture
  async function findAreas(src, opts = {}) {
    const { W, H } = dims(src);
    const out = [];
    if (opts.faces !== false) out.push(...(await findFaces(src, W, H)));
    if (opts.plates !== false) out.push(...(await findPlates(src, W, H)));
    return out.map((b) => {
      const m = b.kind === 'face' ? 0.18 : 0.12;
      const x = Math.max(0, b.x - b.w * m), y = Math.max(0, b.y - b.h * m * (b.kind === 'face' ? 1.4 : 1));
      return { kind: b.kind, s: b.s, x, y, w: Math.min(W, b.x + b.w * (1 + m)) - x, h: Math.min(H, b.y + b.h * (1 + m)) - y };
    }).filter((b) => b.w > 2 && b.h > 2);
  }
  // Big squares over a part: drawn very small, then stretched back without smoothing (can't be undone)
  function pixelate(ctx, b, W, H) {
    const block = Math.max(6, Math.round(Math.max(b.w, b.h) / 7), Math.round(Math.max(W, H) / 160));
    const x = Math.round(b.x), y = Math.round(b.y), w = Math.round(b.w), h = Math.round(b.h);
    const sw = Math.max(1, Math.round(w / block)), sh = Math.max(1, Math.round(h / block));
    const small = canvasOf(sw, sh);
    small.getContext('2d').drawImage(ctx.canvas, x, y, w, h, 0, 0, sw, sh);
    ctx.save();
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(small, 0, 0, sw, sh, x, y, w, h);
    ctx.restore();
  }
  // File tools: blur what it finds in each photo; resolves to { files, found }
  async function blurFiles(files, opts = {}, onStep = () => {}) {
    const made = [];
    let total = 0;
    for (let i = 0; i < files.length; i++) {
      const f = files[i];
      onStep(i, files.length);
      let bmp;
      try { bmp = await bitmapOf(f); } catch { continue; }
      const { W, H } = dims(bmp);
      const k = Math.min(1, 8192 / Math.max(W, H));
      const c = canvasOf(Math.round(W * k), Math.round(H * k));
      const g = c.getContext('2d');
      g.drawImage(bmp, 0, 0, c.width, c.height);
      bmp.close?.();
      const areas = await findAreas(c, opts);
      for (const b of areas) pixelate(g, b, c.width, c.height);
      total += areas.length;
      const png = f.type === 'image/png';
      const blob = await new Promise((r) => c.toBlob(r, png ? 'image/png' : 'image/jpeg', 0.92));
      const preview = canvasOf(Math.round(c.width * Math.min(1, 480 / Math.max(c.width, c.height))), Math.round(c.height * Math.min(1, 480 / Math.max(c.width, c.height))));
      preview.getContext('2d').drawImage(c, 0, 0, preview.width, preview.height);
      c.width = c.height = 0;
      if (!blob) continue;
      const out = new File([blob], `${baseName(f.name)} (${t('blurred')}).${png ? 'png' : 'jpg'}`, { type: blob.type });
      out.note = areas.length ? t('{n} blurred', { n: areas.length }) : t('Nothing found to blur');
      out.preview = preview;
      made.push(out);
    }
    onStep(files.length, files.length);
    if (made.length) stat('ftfaces', total);
    return { files: made, found: total };
  }

  // ---------- Sharpen and enlarge ----------
  const SR_IN = 360000;   // pixels the model looks at, at most (it makes each 16: 4× wider and 4× taller)
  const SR_TILE = 128, SR_PAD = 8, SR_OUT = 4096;
  async function sharpen(file, onStep = () => {}) {
    const s = await session('sharpen');
    const ort = window.ort;
    const bmp = await bitmapOf(file);
    const { W, H } = dims(bmp);
    const k = Math.min(1, Math.sqrt(SR_IN / (W * H)));
    const w = Math.max(1, Math.round(W * k)), h = Math.max(1, Math.round(H * k));
    const src = canvasOf(w, h);
    const sg = ctxOf(src);
    sg.drawImage(bmp, 0, 0, w, h);
    bmp.close?.();
    const px = sg.getImageData(0, 0, w, h).data;
    const big = canvasOf(w * 4, h * 4);
    const bg = big.getContext('2d');
    const tiles = [];
    for (let y = 0; y < h; y += SR_TILE) for (let x = 0; x < w; x += SR_TILE) tiles.push([x, y]);
    for (let n = 0; n < tiles.length; n++) {
      onStep(n, tiles.length);
      const [x, y] = tiles[n];
      const x0 = Math.max(0, x - SR_PAD), y0 = Math.max(0, y - SR_PAD);
      const x1 = Math.min(w, x + SR_TILE + SR_PAD), y1 = Math.min(h, y + SR_TILE + SR_PAD);
      const tw = x1 - x0, th = y1 - y0, N = tw * th;
      const data = new Float32Array(3 * N);
      for (let j = 0; j < th; j++) for (let i = 0; i < tw; i++) {
        const p = ((y0 + j) * w + x0 + i) * 4, q = j * tw + i;
        data[q] = px[p] / 255; data[N + q] = px[p + 1] / 255; data[2 * N + q] = px[p + 2] / 255;
      }
      const out = await s.run({ [s.inputNames[0]]: new ort.Tensor('float32', data, [1, 3, th, tw]) });
      const o = out[s.outputNames[0]].data;
      const OW = tw * 4, OH = th * 4, ON = OW * OH;
      // Only the middle of the piece (without the overlap) goes into the big picture
      const cx = (x - x0) * 4, cy = (y - y0) * 4;
      const cw = Math.min(SR_TILE, w - x) * 4, ch = Math.min(SR_TILE, h - y) * 4;
      const img = bg.createImageData(cw, ch);
      for (let j = 0; j < ch; j++) for (let i = 0; i < cw; i++) {
        const q = (cy + j) * OW + cx + i, p = (j * cw + i) * 4;
        img.data[p] = Math.max(0, Math.min(255, o[q] * 255 + 0.5));
        img.data[p + 1] = Math.max(0, Math.min(255, o[ON + q] * 255 + 0.5));
        img.data[p + 2] = Math.max(0, Math.min(255, o[2 * ON + q] * 255 + 0.5));
        img.data[p + 3] = 255;
      }
      bg.putImageData(img, x * 4, y * 4);
      await sleep(0);
    }
    onStep(tiles.length, tiles.length);
    src.width = src.height = 0;
    let final = big;
    const kk = Math.min(1, SR_OUT / Math.max(big.width, big.height));
    if (kk < 1) {
      final = canvasOf(Math.round(big.width * kk), Math.round(big.height * kk));
      const fg = final.getContext('2d');
      fg.imageSmoothingQuality = 'high';
      fg.drawImage(big, 0, 0, final.width, final.height);
      big.width = big.height = 0;
    }
    const blob = await new Promise((r) => final.toBlob(r, 'image/jpeg', 0.93));
    const preview = canvasOf(Math.round(final.width * Math.min(1, 480 / Math.max(final.width, final.height))), Math.round(final.height * Math.min(1, 480 / Math.max(final.width, final.height))));
    preview.getContext('2d').drawImage(final, 0, 0, preview.width, preview.height);
    const size = `${final.width} × ${final.height}`;
    final.width = final.height = 0;
    if (!blob) throw mine(t('These pictures could not be opened in this browser.'));
    const out = new File([blob], `${baseName(file.name)} (${t('sharper')}).jpg`, { type: 'image/jpeg' });
    out.note = size;
    out.preview = preview;
    out.from = { W, H };
    stat('ftsharp');
    return out;
  }

  // ---------- Clean up the sound ----------
  let rnP = null;
  function rnnoise() {
    if (!rnP) {
      rnP = (async () => {
        const res = await fetch(RNNOISE);
        if (!res.ok) throw new Error('rnnoise ' + res.status);
        const bytes = await res.arrayBuffer();
        let mem;
        const env = {
          a: (want) => { try { mem.grow(Math.ceil((want - mem.buffer.byteLength) / 65536)); return 1; } catch { return 0; } }, // resize heap
          b: (d, s, n) => { new Uint8Array(mem.buffer).copyWithin(d, s, s + n); }, // memcpy
        };
        const { instance } = await WebAssembly.instantiate(bytes, { a: env });
        const e = instance.exports;
        mem = e.c;
        e.d(); // constructors
        return { create: () => e.f(0), destroy: (st) => e.h(st), malloc: (n) => e.g(n), free: (p) => e.i(p), frame: (st, out, inp) => e.j(st, out, inp), mem: () => mem };
      })();
      rnP.catch(() => { rnP = null; });
    }
    return rnP;
  }
  // mono 48 kHz Float32Array (-1..1) -> cleaned copy. The first 1.5 s are run once first so the noise is known
  // from the very start.
  async function denoise(x, onStep = () => {}) {
    const rn = await rnnoise();
    const st = rn.create();
    const pin = rn.malloc(480 * 4), pout = rn.malloc(480 * 4);
    const out = new Float32Array(x.length);
    try {
      const run = (from, to, keep) => {
        for (let f = from; f < to; f += 480) {
          const heap = new Float32Array(rn.mem().buffer);
          const n = Math.min(480, x.length - f);
          for (let k = 0; k < 480; k++) heap[pin / 4 + k] = k < n ? x[f + k] * 32768 : 0;
          rn.frame(st, pout, pin);
          if (keep) { const h2 = new Float32Array(rn.mem().buffer); for (let k = 0; k < n; k++) out[f + k] = h2[pout / 4 + k] / 32768; }
        }
      };
      run(0, Math.min(x.length, 72000), false);
      const step = 480 * 500;
      for (let f = 0; f < x.length; f += step) {
        run(f, Math.min(x.length, f + step), true);
        onStep(f / x.length);
        await sleep(0);
      }
    } finally { rn.free(pin); rn.free(pout); rn.destroy(st); }
    return out;
  }
  async function resample(chans, from, to, len) {
    const frames = chans[0].length;
    const outLen = len || Math.max(1, Math.round(frames * to / from));
    const ctx = new OfflineAudioContext(chans.length, outLen, to);
    const buf = ctx.createBuffer(chans.length, frames, from);
    chans.forEach((c, i) => buf.copyToChannel(c, i));
    const node = ctx.createBufferSource();
    node.buffer = buf;
    node.connect(ctx.destination);
    node.start();
    const r = await ctx.startRendering();
    return [...Array(chans.length)].map((_, i) => r.getChannelData(i));
  }
  const CLEAN_MAX_S = 30 * 60;
  async function cleanSound(file, onStep = () => {}) {
    await loadScript(MEDIABUNNY);
    const M = window.Mediabunny;
    const input = new M.Input({ source: new M.BlobSource(file), formats: [M.MP4, M.QTFF, M.MATROSKA, M.WEBM, M.MP3, M.WAVE, M.OGG, M.ADTS, M.FLAC] });
    try {
      const track = await input.getPrimaryAudioTrack();
      if (!track) throw mine(t('This file has no sound.'));
      const dur = await input.computeDuration();
      if (dur > CLEAN_MAX_S) throw mine(t('Up to {n} minutes.', { n: CLEAN_MAX_S / 60 }));
      const rate = track.sampleRate, chs = track.numberOfChannels;
      // 1. The sound, as one channel (all channels mixed)
      onStep(t('Reading the sound…'));
      const mono = new Float32Array(Math.ceil((dur + 1) * rate));
      let end = 0;
      for await (const { buffer, timestamp } of new M.AudioBufferSink(track).buffers()) {
        const at = Math.max(0, Math.round(timestamp * rate));
        const n = Math.min(buffer.length, mono.length - at);
        for (let c = 0; c < buffer.numberOfChannels; c++) {
          const d = buffer.getChannelData(c);
          for (let i = 0; i < n; i++) mono[at + i] += d[i] / buffer.numberOfChannels;
        }
        end = Math.max(end, at + n);
      }
      const src = mono.subarray(0, end);
      // 2. Cleaned at 48 kHz, then back to the file's own rate
      const [x48] = rate === 48000 ? [src] : await resample([src], rate, 48000);
      const clean48 = await denoise(x48, (p) => onStep(t('Cleaning the sound: {p}%', { p: Math.round(p * 100) })));
      const [clean] = rate === 48000 ? [clean48] : await resample([clean48], 48000, rate, src.length);
      onStep(t('Saving…'));
      const video = await input.getPrimaryVideoTrack();
      let out;
      if (video) {
        // The picture as it is; each piece of sound is replaced by the cleaned one at the same time
        const target = new M.BufferTarget();
        const output = new M.Output({ format: new M.Mp4OutputFormat({ fastStart: 'in-memory' }), target });
        const conv = await M.Conversion.init({
          input, output,
          audio: {
            process: (sample) => {
              const n = sample.numberOfFrames, at = Math.round(sample.timestamp * rate);
              const data = new Float32Array(n * chs);
              for (let c = 0; c < chs; c++) for (let i = 0; i < n; i++) data[c * n + i] = clean[at + i] || 0;
              return new M.AudioSample({ data, format: 'f32-planar', numberOfChannels: chs, sampleRate: rate, timestamp: sample.timestamp });
            },
          },
        });
        if (!conv.isValid) throw mine(t('This browser can\'t change this video. Chrome, Edge and Safari can.'));
        conv.onProgress = (p) => onStep(t('Saving: {p}%', { p: Math.round(p * 100) }));
        await conv.execute();
        out = new File([target.buffer], `${baseName(file.name)} (${t('clean sound')}).mp4`, { type: 'video/mp4' });
      } else {
        const ctx = new OfflineAudioContext(1, 1, rate);
        const buf = ctx.createBuffer(1, clean.length, rate);
        buf.copyToChannel(clean, 0);
        const codec = await M.getFirstEncodableAudioCodec(['aac', 'opus']).catch(() => null);
        const target = new M.BufferTarget();
        const wav = !codec;
        const output = new M.Output({ format: wav ? new M.WavOutputFormat() : new M.Mp4OutputFormat({ fastStart: 'in-memory' }), target });
        const asrc = new M.AudioBufferSource(wav ? { codec: 'pcm-s16' } : { codec, bitrate: M.QUALITY_HIGH });
        output.addAudioTrack(asrc);
        await output.start();
        await asrc.add(buf);
        await output.finalize();
        out = new File([target.buffer], `${baseName(file.name)} (${t('clean sound')}).${wav ? 'wav' : 'm4a'}`, { type: wav ? 'audio/wav' : 'audio/mp4' });
      }
      stat('ftclean');
      return out;
    } finally {
      try { input.dispose?.(); } catch {}
    }
  }

  // ---------- Send with no internet: QR codes ----------
  const QB_CHUNK = 360;           // base64 characters in each code
  const QB_MAX = 150 * 1024;      // a file, at most
  const QB_FPS = [5, 3, 8];       // codes a second: normal, slower, faster
  const QB_STYLE = `
.qb-dialog { width: min(560px, 100vw); max-width: 100vw; max-height: 100dvh; }
@media (max-width: 600px) { .qb-dialog { width: 100vw; margin: 0; border-radius: 0; height: 100dvh; } }
.qb-tabs { display: flex; gap: 6px; margin: 6px 0 10px; }
.qb-tabs button[aria-selected="true"] { background: var(--accent, #2563eb); color: #fff; border-color: transparent; }
.qb-pane[hidden], .qb-show[hidden], .qb-cam[hidden], .qb-got[hidden] { display: none; }
.qb-pane textarea { width: 100%; min-height: 110px; box-sizing: border-box; border-radius: 12px; padding: 10px; font: inherit; border: 1px solid rgba(127,127,127,.35); background: transparent; color: inherit; }
.qb-show { text-align: center; }
.qb-show canvas { width: min(84vmin, 460px); height: auto; image-rendering: pixelated; background: #fff; border-radius: 10px; }
.qb-cam { position: relative; width: 100%; aspect-ratio: 1; max-height: 56dvh; border-radius: 16px; overflow: hidden; background: #000; }
.qb-cam video { width: 100%; height: 100%; object-fit: cover; display: block; }
.qb-bar { height: 8px; border-radius: 4px; background: rgba(127,127,127,.25); overflow: hidden; margin: 8px 0; }
.qb-bar i { display: block; height: 100%; width: 0; background: var(--accent, #2563eb); transition: width .2s; }
.qb-got pre { white-space: pre-wrap; overflow-wrap: anywhere; max-height: 30dvh; overflow-y: auto; padding: 10px; border-radius: 12px; background: rgba(127,127,127,.1); unicode-bidi: plaintext; }
.qb-dialog .row { flex-wrap: wrap; }
`;
  const b64 = (u8) => { let s = ''; for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode.apply(null, u8.subarray(i, i + 0x8000)); return btoa(s); };
  const unb64 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
  const hex8 = async (u8) => [...new Uint8Array(await crypto.subtle.digest('SHA-256', u8))].slice(0, 8).map((b) => b.toString(16).padStart(2, '0')).join('');
  // The whole thing as the codes' texts: "OBQ1/<id>/<i>/<n>/<base64 piece>"
  async function qrFrames(meta, bytes) {
    const head = new TextEncoder().encode(JSON.stringify({ ...meta, size: bytes.length, h: await hex8(bytes) }) + '\n');
    const all = new Uint8Array(head.length + bytes.length);
    all.set(head);
    all.set(bytes, head.length);
    const text = b64(all);
    const id = randomHex(2);
    const n = Math.max(1, Math.ceil(text.length / QB_CHUNK));
    return [...Array(n)].map((_, i) => `OBQ1/${id}/${i}/${n}/${text.slice(i * QB_CHUNK, (i + 1) * QB_CHUNK)}`);
  }
  // Pieces put back together; null until all are there
  function qrCollector() {
    const c = { id: '', n: 0, parts: [], got: 0 };
    c.add = (text) => {
      const m = /^OBQ1\/([0-9a-f]{4})\/(\d+)\/(\d+)\/([A-Za-z0-9+/=]*)$/.exec(String(text || ''));
      if (!m) return false;
      const i = Number(m[2]), n = Number(m[3]);
      if (!(n > 0 && n < 100000 && i < n)) return false;
      if (c.id !== m[1]) { c.id = m[1]; c.n = n; c.parts = new Array(n); c.got = 0; }
      if (c.parts[i] === undefined) { c.parts[i] = m[4]; c.got++; }
      return true;
    };
    c.done = () => c.n > 0 && c.got === c.n;
    c.result = async () => {
      const all = unb64(c.parts.join(''));
      const nl = all.indexOf(10);
      const meta = JSON.parse(new TextDecoder().decode(all.subarray(0, nl)));
      const bytes = all.slice(nl + 1);
      if (bytes.length !== meta.size || (await hex8(bytes)) !== meta.h) throw mine(t('The codes did not add up. Try again.'));
      return { meta, bytes };
    };
    return c;
  }
  function drawQr(canvas, text) {
    const q = qrcode(0, 'L');
    q.addData(text);
    q.make();
    const n = q.getModuleCount(), m = 4, px = Math.max(3, Math.floor(560 / (n + 2 * m)));
    canvas.width = canvas.height = (n + 2 * m) * px;
    const g = canvas.getContext('2d');
    g.fillStyle = '#fff';
    g.fillRect(0, 0, canvas.width, canvas.height);
    g.fillStyle = '#000';
    for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) if (q.isDark(r, c)) g.fillRect((c + m) * px, (r + m) * px, px, px);
  }
  let qb = null;
  function qbDialog() {
    if (qb) return qb;
    document.head.appendChild(Object.assign(document.createElement('style'), { textContent: QB_STYLE }));
    const d = document.createElement('dialog');
    d.id = 'dlg-qrbeam';
    d.className = 'qb-dialog';
    d.setAttribute('aria-labelledby', 'qb-title');
    d.innerHTML = `<h3 id="qb-title"></h3>
      <p class="muted small" data-k="about"></p>
      <div class="qb-tabs" role="tablist"><button type="button" class="btn ghost small" role="tab" data-tab="send"></button><button type="button" class="btn ghost small" role="tab" data-tab="get"></button></div>
      <div class="qb-pane" data-pane="send">
        <textarea data-k="text" maxlength="20000"></textarea>
        <p class="muted small" data-k="file"></p>
        <div class="row"><button type="button" class="btn ghost" data-act="pick"></button><button type="button" class="btn" data-act="show"></button></div>
        <div class="qb-show" hidden><canvas></canvas><div class="qb-bar"><i></i></div><p class="small" data-k="sending" role="status"></p>
          <div class="row"><button type="button" class="btn ghost small" data-act="speed"></button><button type="button" class="btn ghost small" data-act="stop"></button></div></div>
      </div>
      <div class="qb-pane" data-pane="get" hidden>
        <div class="qb-cam"><video playsinline muted></video></div>
        <div class="qb-bar"><i></i></div>
        <p class="small" data-k="getting" role="status"></p>
        <div class="qb-got" hidden><pre></pre><div class="row"><button type="button" class="btn" data-act="copy"></button><button type="button" class="btn" data-act="save"></button><button type="button" class="btn ghost" data-act="again"></button></div></div>
      </div>
      <div class="row"><button type="button" class="btn ghost" data-act="close"></button></div>`;
    $('#qb-title', d).textContent = t('Send with no internet (QR codes)');
    $('[data-k=about]', d).textContent = t('For text, a password or a small file when there is no internet and no Wi-Fi. This screen shows a run of codes; the other device reads them with its camera here (⋯ > Send with no internet > Receive). Nothing goes anywhere else.');
    $('[data-tab=send]', d).textContent = t('Send');
    $('[data-tab=get]', d).textContent = t('Receive');
    $('[data-k=text]', d).placeholder = t('Type or paste text to send');
    $('[data-act=pick]', d).textContent = t('Or choose a small file');
    $('[data-act=show]', d).textContent = t('Show the codes');
    $('[data-act=stop]', d).textContent = t('Stop');
    $('[data-act=copy]', d).textContent = t('Copy');
    $('[data-act=save]', d).textContent = t('Save');
    $('[data-act=again]', d).textContent = t('Receive another');
    $('[data-act=close]', d).textContent = t('Close');
    d.addEventListener('click', (e) => {
      const tab = e.target.closest('[data-tab]')?.dataset.tab;
      if (tab) return qbTab(tab);
      const act = e.target.closest('[data-act]')?.dataset.act;
      if (act === 'close') d.close();
      else if (act === 'pick') qbPick();
      else if (act === 'show') qbShow();
      else if (act === 'stop') qbStop();
      else if (act === 'speed') { qbState.speed = (qbState.speed + 1) % QB_FPS.length; qbSpeedLabel(); qbLoop(); }
      else if (act === 'copy') navigator.clipboard?.writeText(qbState.text || '').then(() => toast(t('Copied to clipboard')), () => {});
      else if (act === 'save') qbSave();
      else if (act === 'again') qbTab('get');
    });
    d.addEventListener('close', () => { qbStop(); qbCamOff(); });
    document.body.appendChild(d);
    qb = d;
    return d;
  }
  const qbState = { frames: [], i: 0, timer: 0, speed: 0, file: null, text: '', got: null, stream: null, scan: 0, col: null };
  function qbSpeedLabel() { $('[data-act=speed]', qb).textContent = [t('Slower'), t('Faster'), t('Normal speed')][qbState.speed]; }
  function qbTab(tab) {
    for (const b of qb.querySelectorAll('[data-tab]')) b.setAttribute('aria-selected', String(b.dataset.tab === tab));
    for (const p of qb.querySelectorAll('[data-pane]')) p.hidden = p.dataset.pane !== tab;
    if (tab === 'get') { qbStop(); qbCamOn(); } else qbCamOff();
  }
  function qbPick() {
    const input = Object.assign(document.createElement('input'), { type: 'file' });
    input.onchange = () => {
      const f = input.files[0];
      if (!f) return;
      if (f.size > QB_MAX) return toast(t('Too large: up to {size} this way.', { size: formatSize(QB_MAX) }));
      qbState.file = f;
      $('[data-k=file]', qb).textContent = `${f.name} · ${formatSize(f.size)}`;
    };
    input.click();
  }
  async function qbShow() {
    const text = $('[data-k=text]', qb).value;
    const f = qbState.file;
    if (!f && !text.trim()) return toast(t('Type some text or choose a file first'));
    const meta = f ? { k: 'f', name: f.name.slice(0, 120), type: f.type || '' } : { k: 't' };
    const bytes = f ? new Uint8Array(await f.arrayBuffer()) : new TextEncoder().encode(text);
    qbState.frames = await qrFrames(meta, bytes);
    qbState.i = 0;
    qbState.round = 1;
    $('.qb-show', qb).hidden = false;
    qbSpeedLabel();
    window.keepAwake?.('qrbeam', true);
    stat('qrbeam');
    qbLoop();
  }
  function qbLoop() {
    clearInterval(qbState.timer);
    if (!qbState.frames.length) return;
    const canvas = $('.qb-show canvas', qb);
    const tick = () => {
      const n = qbState.frames.length;
      drawQr(canvas, qbState.frames[qbState.i]);
      $('.qb-show .qb-bar i', qb).style.width = `${((qbState.i + 1) / n) * 100}%`;
      $('[data-k=sending]', qb).textContent = t('Code {i} of {n} (round {r}). Keep showing until the other device says it has everything.', { i: qbState.i + 1, n, r: qbState.round });
      qbState.i = (qbState.i + 1) % n;
      if (!qbState.i) qbState.round++;
    };
    tick();
    qbState.timer = setInterval(tick, 1000 / QB_FPS[qbState.speed]);
  }
  function qbStop() {
    clearInterval(qbState.timer);
    qbState.timer = 0;
    window.keepAwake?.('qrbeam', false);
    if (qb) $('.qb-show', qb).hidden = true;
  }
  let qbDetector = null;
  async function qbRead(video, canvas) {
    if (qbDetector === null) {
      qbDetector = false;
      try { if ('BarcodeDetector' in window && (await window.BarcodeDetector.getSupportedFormats()).includes('qr_code')) qbDetector = new window.BarcodeDetector({ formats: ['qr_code'] }); } catch {}
      if (!qbDetector && !window.jsQR) await loadScript('/jsqr.js?v=1.4.0');
    }
    if (qbDetector) { try { const r = await qbDetector.detect(video); return r[0]?.rawValue || ''; } catch { return ''; } }
    const w = video.videoWidth, h = video.videoHeight;
    if (!w || !h) return '';
    const k = Math.min(1, 720 / Math.max(w, h));
    canvas.width = Math.round(w * k);
    canvas.height = Math.round(h * k);
    const g = canvas.getContext('2d', { willReadFrequently: true });
    g.drawImage(video, 0, 0, canvas.width, canvas.height);
    const img = g.getImageData(0, 0, canvas.width, canvas.height);
    return window.jsQR(img.data, canvas.width, canvas.height, { inversionAttempts: 'dontInvert' })?.data || '';
  }
  async function qbCamOn() {
    qbCamOff();
    $('.qb-got', qb).hidden = true;
    $('.qb-cam', qb).hidden = false;
    $('.qb-pane[data-pane=get] .qb-bar i', qb).style.width = '0';
    const say = (s) => { $('[data-k=getting]', qb).textContent = s; };
    say(t('Point this camera at the codes on the other screen.'));
    qbState.col = qrCollector();
    try {
      qbState.stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment', width: { ideal: 1280 }, height: { ideal: 720 } }, audio: false });
    } catch { return say(t('The camera could not be opened. Allow the camera for this site, then try again.')); }
    const video = $('.qb-cam video', qb);
    video.srcObject = qbState.stream;
    try { await video.play(); } catch {}
    const canvas = document.createElement('canvas');
    const run = async () => {
      if (!qbState.stream || !qb.open) return;
      const text = await qbRead(video, canvas).catch(() => '');
      const col = qbState.col;
      if (text && col.add(text)) {
        $('.qb-pane[data-pane=get] .qb-bar i', qb).style.width = `${(col.got / col.n) * 100}%`;
        say(t('Got {i} of {n} codes…', { i: col.got, n: col.n }));
        if (col.done()) {
          navigator.vibrate?.(60);
          try { qbGot(await col.result()); } catch (err) { say(err.mine ? err.message : t('The codes did not add up. Try again.')); qbState.col = qrCollector(); }
          if (!qbState.stream) return;
        }
      }
      qbState.scan = setTimeout(run, 60);
    };
    run();
  }
  function qbCamOff() {
    clearTimeout(qbState.scan);
    qbState.stream?.getTracks().forEach((tr) => tr.stop());
    qbState.stream = null;
  }
  function qbGot({ meta, bytes }) {
    qbCamOff();
    $('.qb-cam', qb).hidden = true;
    $('.qb-got', qb).hidden = false;
    const isText = meta.k === 't';
    qbState.text = isText ? new TextDecoder().decode(bytes) : '';
    qbState.got = isText ? null : new File([bytes], String(meta.name || 'file').replace(/[\\/\x00-\x1f]/g, '_').slice(0, 120), { type: String(meta.type || '') });
    $('.qb-got pre', qb).textContent = isText ? qbState.text : `${qbState.got.name} · ${formatSize(qbState.got.size)}`;
    $('[data-act=copy]', qb).hidden = !isText;
    $('[data-act=save]', qb).hidden = isText;
    $('[data-k=getting]', qb).textContent = t('Received. You can close the codes on the other screen.');
    stat('qrbeamgot');
  }
  function qbSave() {
    const f = qbState.got;
    if (!f) return;
    const url = URL.createObjectURL(f);
    const a = Object.assign(document.createElement('a'), { href: url, download: f.name });
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 60000);
  }
  window.QrBeam = {
    open(tab = 'send') { qbDialog(); if (!qb.open) qb.showModal(); qbTab(tab); },
    frames: qrFrames, collector: qrCollector,
  };

  // ---------- Take a photo with a paired phone's camera ----------
  // {t:'rcam', a:'ask', sid} -> {a:'ok'|'no'|'busy', sid}; then the phone sends {t:'rcamf', sid, d (small JPEG)} and waits
  // for {a:'seen'}; {a:'shoot', sid, want, timer} takes a photo, sent with { want } (accepted by itself here);
  // {a:'flip'} switches front/back; {a:'stop'} from either side ends it.
  const RC_STYLE = `
.rc-dialog { width: min(520px, 100vw); max-width: 100vw; max-height: 100dvh; }
@media (max-width: 560px) { .rc-dialog { width: 100vw; margin: 0; border-radius: 0; height: 100dvh; } }
.rc-view { position: relative; width: 100%; aspect-ratio: 3 / 4; max-height: 60dvh; background: #000; border-radius: 16px; overflow: hidden; display: flex; align-items: center; justify-content: center; }
.rc-view img, .rc-view video { max-width: 100%; max-height: 100%; display: block; }
.rc-count { position: absolute; font-size: 96px; font-weight: 800; color: #fff; text-shadow: 0 2px 12px rgba(0,0,0,.6); }
.rc-count[hidden], .rc-shots[hidden] { display: none; }
.rc-flash { animation: rcflash .35s ease-out; }
@keyframes rcflash { from { filter: brightness(3); } to { filter: none; } }
.rc-shutter { width: 72px; height: 72px; border-radius: 50%; border: 5px solid currentColor; background: #fff; box-shadow: inset 0 0 0 4px rgba(0,0,0,.15); cursor: pointer; }
.rc-shutter:disabled { opacity: .4; }
.rc-row { display: flex; align-items: center; justify-content: space-around; gap: 10px; margin: 10px 0; flex-wrap: wrap; }
.rc-shots { display: flex; gap: 6px; overflow-x: auto; padding: 4px 0; }
.rc-shots img { width: 64px; height: 64px; object-fit: cover; border-radius: 8px; cursor: pointer; }
`;
  let rcStyled = false;
  const rcStyle = () => { if (!rcStyled) { rcStyled = true; document.head.appendChild(Object.assign(document.createElement('style'), { textContent: RC_STYLE })); } };
  const live = (peer) => peer && peers.get(peer.info.id) === peer;
  const rcWants = new Map(); // want -> { peer id, at }
  let rcView = null;  // this device takes the photos: { peer, sid, dlg, ok }
  let rcCam = null;   // this phone is the camera: { peer, sid, dlg, stream, facing, sending, shots: [] }

  function rcDialog(id) {
    rcStyle();
    let d = document.getElementById(id);
    if (!d) { d = document.createElement('dialog'); d.id = id; d.className = 'rc-dialog'; document.body.appendChild(d); }
    return d;
  }
  async function rcSend(peer, o) { await peer.connect(); peer.sendJson(o); }
  // This device: open the window, ask the phone
  function openView(peer) {
    if (rcView) closeView(true);
    const sid = randomHex(8);
    const d = rcDialog('dlg-rcam');
    d.setAttribute('aria-labelledby', 'rc-title');
    d.innerHTML = `<h3 id="rc-title"></h3>
      <div class="rc-view"><img alt=""><span class="rc-count" hidden></span></div>
      <p class="small" data-k="state" role="status"></p>
      <div class="rc-row">
        <label class="auto-toggle"><input type="checkbox" data-k="timer"> <span></span></label>
        <button type="button" class="rc-shutter" data-act="shoot" disabled></button>
        <button type="button" class="btn ghost small" data-act="flip" disabled></button>
      </div>
      <div class="row"><button type="button" class="btn ghost" data-act="close"></button></div>`;
    $('#rc-title', d).textContent = t('Camera of {name}', { name: peer.info.name });
    $('[data-k=timer] + span', d).textContent = t('3-second timer');
    $('[data-act=shoot]', d).setAttribute('aria-label', t('Take a photo'));
    $('[data-act=flip]', d).textContent = t('Switch camera');
    $('[data-act=close]', d).textContent = t('Close');
    $('[data-k=state]', d).textContent = t('Asking {name}… Tap Allow on it.', { name: peer.info.name });
    rcView = { peer, sid, dlg: d, ok: false };
    d.onclick = (e) => {
      const act = e.target.closest('[data-act]')?.dataset.act;
      if (act === 'close') d.close();
      else if (act === 'flip') rcSend(peer, { t: 'rcam', a: 'flip', sid }).catch(() => {});
      else if (act === 'shoot') shoot();
    };
    d.onclose = () => closeView(true);
    d.showModal();
    rcSend(peer, { t: 'rcam', a: 'ask', sid }).catch((err) => { $('[data-k=state]', d).textContent = t(err.message || 'Connection lost'); });
    stat('rcam');
  }
  function shoot() {
    const v = rcView;
    if (!v?.ok || !live(v.peer)) return;
    const want = randomHex(16);
    rcWants.set(want, { peer: v.peer.info.id, at: Date.now() });
    const timer = $('[data-k=timer]', v.dlg).checked ? 3 : 0;
    rcSend(v.peer, { t: 'rcam', a: 'shoot', sid: v.sid, want, timer }).catch(() => {});
    $('[data-k=state]', v.dlg).textContent = timer ? t('Taking the photo in 3 seconds…') : t('Taking the photo…');
    $('.rc-view', v.dlg).classList.remove('rc-flash');
    void $('.rc-view', v.dlg).offsetWidth;
    if (!timer) $('.rc-view', v.dlg).classList.add('rc-flash');
  }
  function closeView(tell) {
    const v = rcView;
    if (!v) return;
    rcView = null;
    if (tell && live(v.peer)) rcSend(v.peer, { t: 'rcam', a: 'stop', sid: v.sid }).catch(() => {});
    if (v.dlg.open) v.dlg.close();
  }
  // The phone: asked by another device
  function askAllow(peer) {
    return new Promise((resolve) => {
      const d = rcDialog('dlg-rcam-ask');
      d.innerHTML = `<h3></h3><p class="muted"></p><div class="row"><button type="button" class="btn ghost" data-act="no"></button><button type="button" class="btn" data-act="yes"></button></div>`;
      $('h3', d).textContent = t('Use this camera?');
      $('p', d).textContent = t('{name} wants to take photos with this phone\'s camera. It sees what the camera sees while this window is open, and each photo is sent to it.', { name: peer.info.name });
      $('[data-act=no]', d).textContent = t('No');
      $('[data-act=yes]', d).textContent = t('Allow');
      let answer = false;
      d.onclick = (e) => { const act = e.target.closest('[data-act]')?.dataset.act; if (act) { answer = act === 'yes'; d.close(); } };
      d.onclose = () => resolve(answer);
      d.showModal();
      try { navigator.vibrate?.(200); chime(); } catch {}
    });
  }
  async function camStream(facing) {
    return navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: facing, width: { ideal: 4096 }, height: { ideal: 3072 } } });
  }
  async function openCam(peer, sid) {
    if (rcCam) return rcSend(peer, { t: 'rcam', a: 'busy', sid }).catch(() => {});
    if (!(await askAllow(peer))) return rcSend(peer, { t: 'rcam', a: 'no', sid }).catch(() => {});
    let stream;
    try { stream = await camStream('environment'); } catch { toast(t('The camera could not be opened. Allow the camera for this site, then try again.')); return rcSend(peer, { t: 'rcam', a: 'no', sid }).catch(() => {}); }
    const d = rcDialog('dlg-rcam-cam');
    d.innerHTML = `<h3></h3>
      <div class="rc-view"><video playsinline muted></video><span class="rc-count" hidden></span></div>
      <p class="small" data-k="state" role="status"></p>
      <div class="rc-shots" hidden></div>
      <div class="row"><button type="button" class="btn ghost" data-act="flip"></button><button type="button" class="btn" data-act="stop"></button></div>`;
    $('h3', d).textContent = t('{name} is using this camera', { name: peer.info.name });
    $('[data-k=state]', d).textContent = t('Photos are sent to {name}. A copy stays here: tap one to save it.', { name: peer.info.name });
    $('[data-act=flip]', d).textContent = t('Switch camera');
    $('[data-act=stop]', d).textContent = t('Stop');
    rcCam = { peer, sid, dlg: d, stream, facing: 'environment', sending: false, shots: [], timer: 0 };
    const video = $('video', d);
    video.srcObject = stream;
    video.play().catch(() => {});
    d.onclick = (e) => {
      const act = e.target.closest('[data-act]')?.dataset.act;
      if (act === 'stop') d.close();
      else if (act === 'flip') flip();
      const img = e.target.closest('.rc-shots img');
      if (img) saveShot(rcCam?.shots[Number(img.dataset.i)]);
    };
    d.onclose = () => closeCam(true);
    d.showModal();
    window.keepAwake?.('rcam', true);
    await rcSend(peer, { t: 'rcam', a: 'ok', sid }).catch(() => {});
    rcCam.timer = setInterval(sendPreview, 250);
  }
  function sendPreview() {
    const c = rcCam;
    if (!c || c.sending) return;
    if (!live(c.peer)) return closeCam(false);
    const video = $('video', c.dlg);
    const w = video.videoWidth, h = video.videoHeight;
    if (!w || !h) return;
    const k = 360 / Math.max(w, h);
    const cv = canvasOf(Math.round(w * k), Math.round(h * k));
    cv.getContext('2d').drawImage(video, 0, 0, cv.width, cv.height);
    c.sending = true;
    c.sentAt = Date.now();
    try { c.peer.sendJson({ t: 'rcamf', sid: c.sid, d: cv.toDataURL('image/jpeg', 0.55) }); } catch { c.sending = false; }
  }
  async function flip() {
    const c = rcCam;
    if (!c) return;
    const facing = c.facing === 'environment' ? 'user' : 'environment';
    try {
      const s = await camStream(facing);
      c.stream.getTracks().forEach((tr) => tr.stop());
      c.stream = s;
      c.facing = facing;
      $('video', c.dlg).srcObject = s;
      $('video', c.dlg).play().catch(() => {});
    } catch { toast(t('The camera could not be opened. Allow the camera for this site, then try again.')); }
  }
  async function takePhoto(c) {
    const track = c.stream.getVideoTracks()[0];
    if (window.ImageCapture && track) {
      try { const b = await new window.ImageCapture(track).takePhoto(); if (b && b.size) return b; } catch {}
    }
    const video = $('video', c.dlg);
    const cv = canvasOf(video.videoWidth, video.videoHeight);
    cv.getContext('2d').drawImage(video, 0, 0);
    return new Promise((r) => cv.toBlob(r, 'image/jpeg', 0.95));
  }
  async function camShoot(msg) {
    const c = rcCam;
    if (!c || typeof msg.want !== 'string' || !/^[0-9a-f]{32}$/.test(msg.want)) return;
    const count = $('.rc-count', c.dlg);
    for (let s = msg.timer === 3 ? 3 : 0; s > 0; s--) {
      count.hidden = false;
      count.textContent = String(s);
      try { chime(); } catch {}
      await sleep(1000);
      if (rcCam !== c) return;
    }
    count.hidden = true;
    const view = $('.rc-view', c.dlg);
    view.classList.remove('rc-flash');
    void view.offsetWidth;
    view.classList.add('rc-flash');
    const blob = await takePhoto(c);
    if (!blob || rcCam !== c) return;
    const d = new Date();
    const pad = (n) => String(n).padStart(2, '0');
    const file = new File([blob], `Photo ${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}.${pad(d.getMinutes())}.${pad(d.getSeconds())}.jpg`, { type: 'image/jpeg', lastModified: Date.now() });
    c.shots.push(file);
    const box = $('.rc-shots', c.dlg);
    const img = document.createElement('img');
    img.src = URL.createObjectURL(file);
    img.dataset.i = String(c.shots.length - 1);
    img.alt = t('Save');
    box.prepend(img);
    box.hidden = false;
    c.peer.sendFiles([file], { want: msg.want });
    stat('rcamshot');
  }
  function saveShot(file) {
    if (!file) return;
    const share = isPhone && navigator.canShare?.({ files: [file] });
    if (share) return navigator.share({ files: [file] }).catch(() => {});
    const url = URL.createObjectURL(file);
    const a = Object.assign(document.createElement('a'), { href: url, download: file.name });
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 60000);
  }
  function closeCam(tell) {
    const c = rcCam;
    if (!c) return;
    rcCam = null;
    clearInterval(c.timer);
    c.stream.getTracks().forEach((tr) => tr.stop());
    window.keepAwake?.('rcam', false);
    if (tell && live(c.peer)) rcSend(c.peer, { t: 'rcam', a: 'stop', sid: c.sid }).catch(() => {});
    if (c.dlg.open) c.dlg.close();
  }
  function onMsg(peer, msg) {
    const sid = String(msg.sid || '');
    if (msg.t === 'rcamf') {
      const v = rcView;
      if (!v || v.sid !== sid || v.peer !== peer) return;
      if (typeof msg.d === 'string' && msg.d.length < 200000 && /^data:image\/jpeg;base64,[A-Za-z0-9+/]+=*$/.test(msg.d)) $('.rc-view img', v.dlg).src = msg.d;
      peer.sendJson({ t: 'rcam', a: 'seen', sid });
      return;
    }
    switch (msg.a) {
      case 'ask': return openCam(peer, sid);
      case 'seen': if (rcCam && rcCam.sid === sid) rcCam.sending = false; return;
      case 'shoot': if (rcCam && rcCam.sid === sid && rcCam.peer === peer) camShoot(msg); return;
      case 'flip': if (rcCam && rcCam.sid === sid && rcCam.peer === peer) flip(); return;
      case 'stop':
        if (rcCam && rcCam.sid === sid) closeCam(false);
        if (rcView && rcView.sid === sid) { toast(t('{name} closed its camera', { name: peer.info.name })); closeView(false); }
        return;
      case 'ok': case 'no': case 'busy': {
        const v = rcView;
        if (!v || v.sid !== sid) return;
        const state = $('[data-k=state]', v.dlg);
        if (msg.a === 'ok') {
          v.ok = true;
          $('[data-act=shoot]', v.dlg).disabled = false;
          $('[data-act=flip]', v.dlg).disabled = false;
          state.textContent = t('Tap the round button to take a photo. It arrives here in full quality.');
        } else state.textContent = msg.a === 'busy' ? t('{name} is already busy with its camera.', { name: peer.info.name }) : t('{name} said no.', { name: peer.info.name });
      }
    }
  }
  window.addEventListener('omnibeam-peer-left', (e) => {
    const id = e.detail;
    if (rcCam && rcCam.peer.info.id === id) closeCam(false);
    if (rcView && rcView.peer.info.id === id) closeView(false);
  });
  window.RemoteCam = {
    open: openView,
    onMsg,
    // app.js: an incoming photo this device asked for with the shutter (accepted without asking)
    wanted(peerId, want) {
      for (const [k, v] of rcWants) if (Date.now() - v.at > 10 * 60000) rcWants.delete(k);
      const w = typeof want === 'string' && rcWants.get(want);
      if (!w || w.peer !== peerId) return false;
      rcWants.delete(want);
      return true;
    },
  };

  // The faces as the model found them (no margin added): { x, y, w, h, s, pts }, the biggest first
  async function faces(src) {
    const { W, H } = dims(src);
    return (await findFaces(src, W, H)).sort((a, b) => b.w * b.h - a.w * a.h);
  }
  window.Super3 = { faces, findAreas, pixelate, blurFiles, sharpen, cleanSound, denoise, rnnoise, session };
})();
