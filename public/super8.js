// OmniBeam: seven File tools of 2026-12-18 ("super upgrades people want"), loaded by ftools.js the first time one
// of their tabs is shown. Everything is done in this browser: no photo, recording or document is uploaded.
//   - Magic eraser (Photos): rub over a person, a thing or words in a photo and an AI fills the place in. MI-GAN
//     (Picsart AI Research, MIT), public/bg/erase.onnx, run with ONNX Runtime Web (public/bg/).
//   - Sticker maker (Photos): the person or thing cut out (the Remove the background models: person.onnx for
//     people, u2netp.onnx for anything else) with a white border, 512 × 512 WebP under 100 KB, as WhatsApp wants.
//   - Photo to cartoon (Photos): cartoon (Kuwahara smoothing, fewer colours, ink lines), comic (black and white
//     ink) or pencil sketch (colour dodge). Plain picture maths, no model.
//   - Screenshot in a frame (Photos): a phone, tablet, laptop or browser window drawn around a screenshot on a
//     coloured background, as a PNG for posts and store pages.
//   - Business card to contact (Files): the card's words read with ocr.js (Tesseract), the name, phones, email,
//     website and address picked out (parseCard), checked by the person, saved as a .vcf contact.
//   - Meeting notes (Video and sound): a recording (made here or chosen) heard by Whisper (ai.js subtitles), then
//     a summary (Chrome's own Summarizer when there is one, else ai.js plainSummary) and the to-dos (sentences that
//     say what someone will do), saved as text.
//   - Compare two files (Files): the old and the new version of a PDF, Word, PowerPoint or text file; their text
//     compared line by line, then word by word inside changed lines (Myers' diff); added words green, removed red.
// Uses app.js's helpers ($, t, toast, escapeHtml, formatSize, loadScript, wsSend, isIOS) directly.
'use strict';
(function () {
  const ORT = '/bg/ort.wasm.min.js?v=1.31.1';
  const MODEL = { erase: '/bg/erase.onnx?v=1', cut: '/bg/u2netp.onnx?v=1' };
  const mine = (msg) => Object.assign(new Error(msg), { mine: 1 });
  const stat = (kind, n) => { try { wsSend({ type: 'stat', kind, ...(n ? { n } : {}) }); } catch {} };
  const baseName = (name) => String(name || 'file').replace(/\.[^./]*$/, '') || 'file';
  const size = (n) => (typeof formatSize === 'function' ? formatSize(n) : `${Math.round(n / 1024)} KB`);
  const esc = (s) => escapeHtml(String(s));
  const canvasOf = (w, h) => Object.assign(document.createElement('canvas'), { width: w, height: h });
  const ctxOf = (c) => c.getContext('2d', { willReadFrequently: true });
  const blobOf = (c, type = 'image/jpeg', q = 0.92) => new Promise((r) => c.toBlob(r, type, q));
  const isPhoto = (f) => /^image\//.test(f.type || '') || /\.(jpe?g|png|webp|gif|bmp|avif|heic|heif)$/i.test(f.name || '');
  let api = null;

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
    if (!sessions[name]) {
      sessions[name] = (async () => {
        const ort = await ortReady();
        const res = await fetch(MODEL[name]);
        if (!res.ok) throw new Error('model ' + res.status);
        return ort.InferenceSession.create(new Uint8Array(await res.arrayBuffer()), { executionProviders: ['wasm'], graphOptimizationLevel: 'all' });
      })();
      sessions[name].catch(() => { delete sessions[name]; });
    }
    return sessions[name];
  }
  async function bitmapOf(file) {
    try { return await createImageBitmap(file, { imageOrientation: 'from-image' }); } catch {}
    const url = URL.createObjectURL(file);
    try {
      return await new Promise((resolve, reject) => { const i = new Image(); i.onload = () => resolve(i); i.onerror = reject; i.src = url; });
    } catch {
      throw mine(t('This picture could not be opened. Try a JPG or PNG photo.'));
    } finally { setTimeout(() => URL.revokeObjectURL(url), 1000); }
  }
  const dims = (src) => ({ W: src.width || src.naturalWidth, H: src.height || src.naturalHeight });
  // A photo as a canvas, at most `max` pixels
  async function photoCanvas(file, max) {
    const bmp = await bitmapOf(file);
    const { W, H } = dims(bmp);
    const k = Math.min(1, Math.sqrt(max / (W * H)));
    const c = canvasOf(Math.max(1, Math.round(W * k)), Math.max(1, Math.round(H * k)));
    const g = ctxOf(c);
    g.imageSmoothingQuality = 'high';
    g.drawImage(bmp, 0, 0, c.width, c.height);
    bmp.close?.();
    return c;
  }
  // A preview canvas the pane's width shows
  function showIn(holder, src) {
    let c = holder.querySelector('canvas');
    if (!c) { c = document.createElement('canvas'); holder.appendChild(c); }
    const k = Math.min(1, 900 / Math.max(src.width, src.height));
    c.width = Math.round(src.width * k);
    c.height = Math.round(src.height * k);
    const g = c.getContext('2d');
    g.clearRect(0, 0, c.width, c.height);
    g.drawImage(src, 0, 0, c.width, c.height);
    holder.hidden = false;
    return c;
  }

  const STYLE = `
.s8-stage { position: relative; margin: 8px 0; text-align: center; }
.s8-stage[hidden] { display: none; }
.s8-stage canvas { max-width: 100%; max-height: 56vh; border-radius: 10px; background: repeating-conic-gradient(#ddd 0 25%, #fff 0 50%) 0 0 / 16px 16px; touch-action: none; }
.s8-erase canvas { cursor: crosshair; }
.s8-row { display: flex; gap: 8px; flex-wrap: wrap; align-items: center; margin: 8px 0; }
.s8-row label { display: flex; gap: 6px; align-items: center; }
.s8-row input[type=text], .s8-row select, .s8-form input, .s8-form textarea { padding: 8px 10px; border-radius: 10px; border: 1px solid rgba(127,127,127,.35); background: transparent; color: inherit; font: inherit; min-width: 0; }
.s8-row input[type=text] { flex: 1 1 180px; }
.s8-swatches { display: flex; gap: 6px; flex-wrap: wrap; }
.s8-swatches button { width: 34px; height: 34px; border-radius: 50%; border: 2px solid rgba(127,127,127,.4); cursor: pointer; padding: 0; }
.s8-swatches button[aria-pressed="true"] { border-color: var(--accent, #5248e8); box-shadow: 0 0 0 2px var(--accent, #5248e8); }
.s8-form { display: grid; grid-template-columns: max-content 1fr; gap: 6px 10px; align-items: center; margin: 8px 0; }
.s8-form textarea { min-height: 3em; resize: vertical; }
.s8-notes h4 { margin: 12px 0 4px; }
.s8-notes .s8-text { white-space: pre-wrap; unicode-bidi: plaintext; overflow-wrap: anywhere; max-height: 34vh; overflow: auto; padding: 8px 10px; border-radius: 10px; background: rgba(127,127,127,.1); line-height: 1.5; margin: 0; }
.s8-notes ul { margin: 0; padding-inline-start: 1.3em; }
.s8-notes li { margin: 2px 0; unicode-bidi: plaintext; }
.s8-rec { font-variant-numeric: tabular-nums; }
.s8-rec.on::before { content: ''; display: inline-block; width: 10px; height: 10px; border-radius: 50%; background: #e8484f; margin-inline-end: 6px; animation: s8blink 1s infinite; }
@keyframes s8blink { 50% { opacity: .2; } }
.s8-files { display: grid; grid-template-columns: repeat(auto-fit, minmax(200px, 1fr)); gap: 8px; margin: 8px 0; }
.s8-files > div { padding: 8px 10px; border-radius: 10px; background: rgba(127,127,127,.1); }
.s8-files b { display: block; overflow-wrap: anywhere; font-weight: 600; }
.s8-diff { max-height: 52vh; overflow: auto; padding: 10px 12px; border-radius: 10px; background: #fff; color: #222; line-height: 1.55; white-space: pre-wrap; overflow-wrap: anywhere; unicode-bidi: plaintext; font-size: 14px; }
.s8-diff ins { background: #c9f2d0; color: #0b4d18; text-decoration: none; border-radius: 3px; }
.s8-diff del { background: #ffd2d2; color: #7a0c0c; border-radius: 3px; }
.s8-diff .gap { display: block; color: #888; text-align: center; margin: 4px 0; }
`;
  let styled = false;
  function style() {
    if (styled) return;
    styled = true;
    const s = document.createElement('style');
    s.textContent = STYLE;
    document.head.appendChild(s);
  }
  const btn = (act, label, cls = 'btn ghost') => `<button type="button" class="${cls}" data-s8="${act}">${esc(label)}</button>`;

  // =================== 1. Magic eraser ===================
  const ERASE_MAX = 12e6; // pixels worked on (the model only changes the part around the marks)
  // The photo with the marked parts filled in. photo: canvas; mask: canvas the same size, black where it goes
  async function erase(photo, mask) {
    const s = await session('erase');
    const W = photo.width, H = photo.height, N = W * H;
    const px = ctxOf(photo).getImageData(0, 0, W, H);
    const mk = ctxOf(mask).getImageData(0, 0, W, H).data;
    const img = new Uint8Array(3 * N), m = new Uint8Array(N);
    let any = false;
    for (let i = 0; i < N; i++) {
      img[i] = px.data[i * 4];
      img[N + i] = px.data[i * 4 + 1];
      img[2 * N + i] = px.data[i * 4 + 2];
      const hole = mk[i * 4] < 128 && mk[i * 4 + 3] > 0;
      m[i] = hole ? 0 : 255;
      if (hole) any = true;
    }
    if (!any) return null;
    const ort = window.ort;
    const out = await s.run({ image: new ort.Tensor('uint8', img, [1, 3, H, W]), mask: new ort.Tensor('uint8', m, [1, 1, H, W]) });
    const r = out[s.outputNames[0]].data;
    const res = canvasOf(W, H);
    const g = ctxOf(res);
    const d = g.createImageData(W, H);
    for (let i = 0; i < N; i++) {
      // Only the marked places change: the rest stays exactly the photo
      if (m[i]) { d.data[i * 4] = px.data[i * 4]; d.data[i * 4 + 1] = px.data[i * 4 + 1]; d.data[i * 4 + 2] = px.data[i * 4 + 2]; }
      else { d.data[i * 4] = r[i]; d.data[i * 4 + 1] = r[N + i]; d.data[i * 4 + 2] = r[2 * N + i]; }
      d.data[i * 4 + 3] = 255;
    }
    g.putImageData(d, 0, 0);
    return res;
  }
  function mountErase(pane) {
    let file = null, photo = null, strokes = [], undo = [], drawing = null;
    pane.innerHTML = `<p class="muted small" data-k="about"></p>
      <div class="s8-row">${btn('pick', t('Choose a photo'))}<label class="s8-brush" hidden><span></span><input type="range" min="8" max="120" value="40" data-s8="brush"></label></div>
      <div class="s8-stage s8-erase" hidden></div>
      <div class="s8-row s8-acts" hidden>${btn('go', t('Erase it'), 'btn')}${btn('undo', t('Undo'))}${btn('again', t('Start again'))}${btn('save', t('Save the photo'))}</div>`;
    $('[data-k=about]', pane).textContent = t('Rub over a person, a thing or words you don\'t want, then tap Erase it. An AI on this device fills the place in: nothing is uploaded.');
    $('.s8-brush span', pane).textContent = t('Brush size');
    const stage = $('.s8-stage', pane);
    let view = null;
    const paintView = () => {
      if (!photo) return;
      view = showIn(stage, photo);
      const g = view.getContext('2d');
      const k = view.width / photo.width;
      g.save();
      g.lineCap = g.lineJoin = 'round';
      g.strokeStyle = 'rgba(232,72,79,.55)';
      g.fillStyle = 'rgba(232,72,79,.55)';
      for (const s of strokes) {
        g.lineWidth = s.w * k;
        g.beginPath();
        s.pts.forEach(([x, y], i) => (i ? g.lineTo(x * k, y * k) : g.moveTo(x * k, y * k)));
        if (s.pts.length === 1) g.lineTo(s.pts[0][0] * k + 0.1, s.pts[0][1] * k);
        g.stroke();
      }
      g.restore();
    };
    const paint = () => {
      const busy = api.busy();
      $('.s8-acts', pane).hidden = !photo;
      $('.s8-brush', pane).hidden = !photo;
      $('[data-s8=go]', pane).disabled = busy || !strokes.length;
      $('[data-s8=undo]', pane).disabled = busy || (!strokes.length && !undo.length);
      $('[data-s8=again]', pane).disabled = busy || !undo.length;
      $('[data-s8=save]', pane).disabled = busy || !undo.length;
    };
    const set = async (f) => {
      if (!f) return;
      try {
        file = f;
        photo = await photoCanvas(f, ERASE_MAX);
        strokes = [];
        undo = [];
        api.setResults([]);
        paintView();
        api.say(t('Paint over what should go first.'));
      } catch (err) { api.say(err.mine ? err.message : t('This picture could not be opened. Try a JPG or PNG photo.')); }
      paint();
      // The model is fetched while the person paints
      session('erase').catch(() => {});
    };
    const at = (e) => {
      const r = view.getBoundingClientRect();
      return [((e.clientX - r.left) / r.width) * photo.width, ((e.clientY - r.top) / r.height) * photo.height];
    };
    stage.addEventListener('pointerdown', (e) => {
      if (!photo || !view || api.busy() || e.target !== view) return;
      e.preventDefault();
      view.setPointerCapture?.(e.pointerId);
      const r = view.getBoundingClientRect();
      const brush = +$('[data-s8=brush]', pane).value * (photo.width / r.width);
      drawing = { w: brush, pts: [at(e)] };
      strokes.push(drawing);
      paintView();
      paint();
    });
    stage.addEventListener('pointermove', (e) => { if (!drawing) return; drawing.pts.push(at(e)); paintView(); });
    const end = () => { drawing = null; };
    stage.addEventListener('pointerup', end);
    stage.addEventListener('pointercancel', end);
    const run = async () => {
      if (!strokes.length || api.busy()) return;
      api.setBusy(true);
      try {
        api.say(sessions.erase ? t('Erasing…') : t('Getting the eraser ready (about 28 MB, only the first time)…'));
        await session('erase');
        api.say(t('Erasing…'));
        const mask = canvasOf(photo.width, photo.height);
        const g = ctxOf(mask);
        g.fillStyle = '#fff';
        g.fillRect(0, 0, mask.width, mask.height);
        g.strokeStyle = g.fillStyle = '#000';
        g.lineCap = g.lineJoin = 'round';
        for (const s of strokes) {
          g.lineWidth = s.w * 1.15; // a little more than was painted: shadows and edges go too
          g.beginPath();
          s.pts.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y)));
          if (s.pts.length === 1) g.lineTo(s.pts[0][0] + 0.1, s.pts[0][1]);
          g.stroke();
        }
        const done = await erase(photo, mask);
        mask.width = mask.height = 0;
        if (done) {
          undo.push(photo);
          if (undo.length > 6) { const old = undo.shift(); if (old !== undo[0]) old.width = old.height = 0; }
          photo = done;
          strokes = [];
          stat('fterase');
        }
        paintView();
        api.say(t('Done. Rub over more to erase more, or save the photo.'));
      } catch (err) {
        if (!err.mine) console.warn('Magic eraser', err);
        api.say(err.mine ? err.message : t('Something went wrong. Try again.'));
      } finally { api.setBusy(false); }
    };
    const save = async () => {
      const blob = await blobOf(photo, 'image/jpeg', 0.92);
      if (!blob) return;
      const out = new File([blob], `${baseName(file.name)} (${t('erased')}).jpg`, { type: 'image/jpeg' });
      out.note = `${photo.width} × ${photo.height} · ${size(out.size)}`;
      api.setResults([out]);
      api.say(t('Done: {n} pictures.', { n: 1 }));
    };
    pane.addEventListener('click', (e) => {
      const b = e.target.closest('button[data-s8]');
      if (!b) return;
      const act = b.dataset.s8;
      if (act === 'pick') api.pick('image/*', (fs) => set(fs.find(isPhoto)));
      else if (act === 'go') run();
      else if (act === 'undo') {
        if (strokes.length) strokes.pop();
        else if (undo.length) photo = undo.pop();
        paintView();
        paint();
      } else if (act === 'again') {
        if (undo.length) photo = undo[0];
        undo = [];
        strokes = [];
        paintView();
        paint();
      } else if (act === 'save') save();
    });
    return { paint, set, run, save, mark: (pts, w) => { strokes.push({ w, pts }); paintView(); paint(); }, photo: () => photo };
  }

  // =================== 2. Sticker maker ===================
  const STICKER = 512, STICKER_MAX = 100 * 1024;
  let canWebp = null;
  const webpOk = () => (canWebp ??= canvasOf(2, 2).toDataURL('image/webp').startsWith('data:image/webp'));
  // The part kept (0..1 per pixel, W×H) of a photo canvas: a person (when there is a face) or the main thing
  async function cutOut(c) {
    const W = c.width, H = c.height;
    let alpha = null;
    try {
      await window.loadSuper3();
      const fc = (await window.Super3.faces(c)).filter((b) => b.s > 0.7);
      if (fc[0] && fc[0].w * fc[0].h > 0.004 * W * H) {
        await window.loadSuper4();
        alpha = await window.Super4.personMatte(c, W, H, await generalMask(c));
      }
    } catch (err) { console.warn('Sticker person', err); }
    if (alpha) return alpha;
    const m = await generalMask(c);
    const big = canvasOf(W, H);
    const g = ctxOf(big);
    g.imageSmoothingQuality = 'high';
    g.drawImage(m, 0, 0, W, H);
    const d = g.getImageData(0, 0, W, H).data;
    const out = new Float32Array(W * H);
    for (let i = 0; i < out.length; i++) out[i] = d[i * 4] / 255;
    big.width = big.height = 0;
    return out;
  }
  // u2netp's outline at 320 × 320, white = kept (the general Remove the background model)
  async function generalMask(src) {
    const S = 320, N = S * S;
    const s = await session('cut');
    const c = canvasOf(S, S);
    const g = ctxOf(c);
    g.drawImage(src, 0, 0, S, S);
    const px = g.getImageData(0, 0, S, S).data;
    let mx = 0;
    for (let i = 0; i < N; i++) mx = Math.max(mx, px[i * 4], px[i * 4 + 1], px[i * 4 + 2]);
    mx = mx || 255;
    const mean = [0.485, 0.456, 0.406], sd = [0.229, 0.224, 0.225];
    const data = new Float32Array(3 * N);
    for (let i = 0; i < N; i++) for (let k = 0; k < 3; k++) data[k * N + i] = (px[i * 4 + k] / mx - mean[k]) / sd[k];
    const out = await s.run({ [s.inputNames[0]]: new window.ort.Tensor('float32', data, [1, 3, S, S]) });
    const pred = out[s.outputNames[0]].data;
    let lo = Infinity, hi = -Infinity;
    for (let i = 0; i < N; i++) { lo = Math.min(lo, pred[i]); hi = Math.max(hi, pred[i]); }
    const span = hi - lo || 1;
    const m = g.createImageData(S, S);
    for (let i = 0; i < N; i++) { const a = Math.round(((pred[i] - lo) / span) * 255); m.data[i * 4] = m.data[i * 4 + 1] = m.data[i * 4 + 2] = a; m.data[i * 4 + 3] = 255; }
    g.putImageData(m, 0, 0);
    return c;
  }
  // One sticker canvas (512 × 512, see-through around it). opts: { whole, border, words }
  async function stickerCanvas(file, opts = {}) {
    const src = await photoCanvas(file, 2.5e6);
    const W = src.width, H = src.height;
    const out = canvasOf(STICKER, STICKER);
    const g = ctxOf(out);
    const words = String(opts.words || '').trim().slice(0, 40);
    const textH = words ? 92 : 0;
    const pad = opts.border === false ? 8 : 26;
    const boxW = STICKER - 2 * pad, boxH = STICKER - 2 * pad - textH;
    if (opts.whole) {
      // The whole photo in a rounded square with a white edge
      const k = Math.min(boxW / W, boxH / H);
      const w = W * k, h = H * k, x = (STICKER - w) / 2, y = pad + (boxH - h) / 2;
      const r = Math.min(w, h) * 0.12;
      const round = (gg, a, b, c2, d2, rr) => { gg.beginPath(); gg.moveTo(a + rr, b); gg.arcTo(a + c2, b, a + c2, b + d2, rr); gg.arcTo(a + c2, b + d2, a, b + d2, rr); gg.arcTo(a, b + d2, a, b, rr); gg.arcTo(a, b, a + c2, b, rr); gg.closePath(); };
      if (opts.border !== false) { g.fillStyle = '#fff'; round(g, x - 10, y - 10, w + 20, h + 20, r + 10); g.fill(); }
      g.save();
      round(g, x, y, w, h, r);
      g.clip();
      g.drawImage(src, x, y, w, h);
      g.restore();
    } else {
      const alpha = await cutOut(src);
      // Where the cut-out is (a little above nothing), so the sticker is as big as it can be
      let x0 = W, y0 = H, x1 = -1, y1 = -1;
      for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (alpha[y * W + x] > 0.15) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
      if (x1 < 0) throw mine(t('Nothing to cut out was found in {name}. Try Keep the whole photo.', { name: file.name }));
      const cut = canvasOf(W, H);
      const cg = ctxOf(cut);
      cg.drawImage(src, 0, 0);
      const d = cg.getImageData(0, 0, W, H);
      for (let i = 0; i < alpha.length; i++) d.data[i * 4 + 3] = Math.round(Math.min(1, Math.max(0, (alpha[i] - 0.1) / 0.8)) * 255);
      cg.putImageData(d, 0, 0);
      const bw = x1 - x0 + 1, bh = y1 - y0 + 1;
      const k = Math.min(boxW / bw, boxH / bh);
      const w = bw * k, h = bh * k, x = (STICKER - w) / 2, y = pad + (boxH - h) / 2;
      const piece = canvasOf(STICKER, STICKER);
      const pg = ctxOf(piece);
      pg.imageSmoothingQuality = 'high';
      pg.drawImage(cut, x0, y0, bw, bh, x, y, w, h);
      cut.width = cut.height = 0;
      if (opts.border !== false) {
        // The white border: the shape drawn white, moved around a circle (14 px), under the picture
        const white = canvasOf(STICKER, STICKER);
        const wg = ctxOf(white);
        wg.drawImage(piece, 0, 0);
        wg.globalCompositeOperation = 'source-in';
        wg.fillStyle = '#fff';
        wg.fillRect(0, 0, STICKER, STICKER);
        g.shadowColor = 'rgba(0,0,0,.25)';
        g.shadowBlur = 6;
        for (let a = 0; a < 24; a++) g.drawImage(white, Math.cos((a / 24) * 2 * Math.PI) * 12, Math.sin((a / 24) * 2 * Math.PI) * 12);
        g.shadowColor = 'transparent';
        for (let a = 0; a < 16; a++) g.drawImage(white, Math.cos((a / 16) * 2 * Math.PI) * 7, Math.sin((a / 16) * 2 * Math.PI) * 7);
        white.width = white.height = 0;
      }
      g.drawImage(piece, 0, 0);
      piece.width = piece.height = 0;
    }
    src.width = src.height = 0;
    if (words) {
      let fs = 64;
      g.font = `900 ${fs}px system-ui, sans-serif`;
      while (fs > 24 && g.measureText(words).width > STICKER - 24) { fs -= 4; g.font = `900 ${fs}px system-ui, sans-serif`; }
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      g.lineJoin = 'round';
      g.lineWidth = Math.max(6, fs / 5);
      g.strokeStyle = '#111';
      const ty = STICKER - pad - textH / 2 + 6;
      g.strokeText(words, STICKER / 2, ty);
      g.fillStyle = '#fff';
      g.fillText(words, STICKER / 2, ty);
    }
    return out;
  }
  // The sticker as a file under 100 KB (WebP; PNG where the browser can't write WebP, e.g. older Safari)
  async function stickerFile(c, name) {
    let blob = null, type = 'image/webp';
    if (webpOk()) {
      for (const q of [0.9, 0.8, 0.7, 0.6, 0.5, 0.4, 0.3]) { blob = await blobOf(c, 'image/webp', q); if (blob && blob.size <= STICKER_MAX) break; }
    } else { type = 'image/png'; blob = await blobOf(c, 'image/png'); }
    const f = new File([blob], `${baseName(name)} (${t('sticker')}).${type === 'image/webp' ? 'webp' : 'png'}`, { type });
    f.note = `512 × 512 · ${size(f.size)}`;
    return f;
  }
  function mountSticker(pane) {
    let files = [];
    pane.innerHTML = `<p class="muted small" data-k="about"></p>
      <div class="s8-row">${btn('pick', t('Choose photos'))}<span class="small s8-sum"></span></div>
      <div class="s8-row"><input type="text" maxlength="40" data-s8="words"></div>
      <div class="s8-row"><label><input type="checkbox" data-s8="border" checked><span data-k="border"></span></label><label><input type="checkbox" data-s8="whole"><span data-k="whole"></span></label></div>
      <div class="s8-row">${btn('go', t('Make the stickers'), 'btn')}</div>
      <div class="s8-stage" hidden></div>`;
    $('[data-k=about]', pane).textContent = t('Turn photos into WhatsApp stickers: the person or thing is cut out with a white border, 512 × 512 and under 100 KB. Made on this device.');
    $('[data-s8=words]', pane).placeholder = t('Words on the sticker (optional)');
    $('[data-k=border]', pane).textContent = t('White border');
    $('[data-k=whole]', pane).textContent = t('Keep the whole photo');
    const paint = () => {
      $('[data-s8=go]', pane).disabled = api.busy() || !files.length;
      $('.s8-sum', pane).textContent = files.length ? t('{n} photos', { n: files.length }) : '';
    };
    const set = (fs) => { files = fs.filter(isPhoto).slice(0, 30); api.setResults([]); paint(); };
    const run = async () => {
      if (!files.length || api.busy()) return;
      api.setBusy(true);
      const made = [];
      const opts = { words: $('[data-s8=words]', pane).value, border: $('[data-s8=border]', pane).checked, whole: $('[data-s8=whole]', pane).checked };
      let fail = '';
      try {
        if (!opts.whole) { api.say(t('Getting the tool ready…')); await session('cut'); }
        for (let i = 0; i < files.length; i++) {
          api.say(t('Making sticker {i} of {n}…', { i: i + 1, n: files.length }));
          try {
            const c = await stickerCanvas(files[i], opts);
            if (i === 0) showIn($('.s8-stage', pane), c);
            made.push(await stickerFile(c, files[i].name));
            c.width = c.height = 0;
          } catch (err) { fail = err.mine ? err.message : fail; if (!err.mine) console.warn('Sticker', err); }
        }
        api.setResults(made);
        api.say(made.length ? t('Done: {n} stickers. In WhatsApp on a computer or WhatsApp Web: Stickers, Create, then choose a sticker.', { n: made.length }) + (fail ? ' ' + fail : '') : fail || t('Something went wrong. Try again.'));
        if (made.length) stat('ftsticker', made.length);
      } catch (err) {
        if (!err.mine) console.warn('Sticker maker', err);
        api.say(err.mine ? err.message : t('Something went wrong. Try again.'));
      } finally { api.setBusy(false); }
    };
    pane.addEventListener('click', (e) => {
      const b = e.target.closest('button[data-s8]');
      if (!b) return;
      if (b.dataset.s8 === 'pick') api.pick('image/*', set);
      else if (b.dataset.s8 === 'go') run();
    });
    return { paint, set, run };
  }

  // =================== 3. Photo to cartoon ===================
  const TOON_MAX = 1.6e6;
  // The mean of each (r+1)×(r+1) block whose top-left corner is at (x, y), cut at the edges
  function blockMean(src, W, H, r) {
    const tmp = new Float32Array(W * H), out = new Float32Array(W * H);
    for (let y = 0; y < H; y++) {
      const row = y * W;
      let s = 0;
      for (let x = 0; x <= r && x < W; x++) s += src[row + x];
      for (let x = 0; x < W; x++) {
        const n = Math.min(r, W - 1 - x) + 1;
        tmp[row + x] = s / n;
        s -= src[row + x];
        if (x + r + 1 < W) s += src[row + x + r + 1];
      }
    }
    for (let x = 0; x < W; x++) {
      let s = 0;
      for (let y = 0; y <= r && y < H; y++) s += tmp[y * W + x];
      for (let y = 0; y < H; y++) {
        const n = Math.min(r, H - 1 - y) + 1;
        out[y * W + x] = s / n;
        s -= tmp[y * W + x];
        if (y + r + 1 < H) s += tmp[(y + r + 1) * W + x];
      }
    }
    return out;
  }
  // A centred box blur (radius r)
  function boxBlur(src, W, H, r) {
    const m = blockMean(src, W, H, 2 * r);
    const out = new Float32Array(W * H);
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) out[y * W + x] = m[Math.max(0, y - r) * W + Math.max(0, x - r)];
    return out;
  }
  // Kuwahara: each pixel takes the mean colour of the calmest of the four blocks around it (flat areas, sharp edges)
  function kuwahara(R, G, B, L, W, H, r) {
    const L2 = new Float32Array(L.length);
    for (let i = 0; i < L.length; i++) L2[i] = L[i] * L[i];
    const mr = blockMean(R, W, H, r), mg = blockMean(G, W, H, r), mb = blockMean(B, W, H, r), ml = blockMean(L, W, H, r), ml2 = blockMean(L2, W, H, r);
    const oR = new Float32Array(W * H), oG = new Float32Array(W * H), oB = new Float32Array(W * H);
    for (let y = 0; y < H; y++) {
      for (let x = 0; x < W; x++) {
        let best = -1, bv = Infinity;
        const xa = Math.max(0, x - r), ya = Math.max(0, y - r);
        for (const j of [ya * W + xa, ya * W + x, y * W + xa, y * W + x]) {
          const v = ml2[j] - ml[j] * ml[j];
          if (v < bv) { bv = v; best = j; }
        }
        const i = y * W + x;
        oR[i] = mr[best]; oG[i] = mg[best]; oB[i] = mb[best];
      }
    }
    return [oR, oG, oB];
  }
  // How dark the ink line is at each pixel (0..1): edges where the difference of two blurs goes below 0
  function inkLines(L, W, H, scale, strength = 1) {
    const a = boxBlur(L, W, H, Math.max(1, Math.round(scale))), b = boxBlur(L, W, H, Math.max(2, Math.round(scale * 2.2)));
    const out = new Float32Array(W * H);
    for (let i = 0; i < out.length; i++) {
      const d = a[i] - 0.985 * b[i];
      out[i] = d < -1.5 ? Math.min(1, ((-d - 1.5) / 7) * strength) : 0;
    }
    return out;
  }
  // The picture in a style: 'cartoon', 'comic' or 'sketch'. src: canvas. Returns a new canvas.
  function toon(src, kind = 'cartoon') {
    const W = src.width, H = src.height, N = W * H;
    const d = ctxOf(src).getImageData(0, 0, W, H);
    const R = new Float32Array(N), G = new Float32Array(N), B = new Float32Array(N), L = new Float32Array(N);
    for (let i = 0; i < N; i++) { R[i] = d.data[i * 4]; G[i] = d.data[i * 4 + 1]; B[i] = d.data[i * 4 + 2]; L[i] = 0.299 * R[i] + 0.587 * G[i] + 0.114 * B[i]; }
    const scale = Math.max(1, Math.max(W, H) / 700);
    const out = canvasOf(W, H);
    const g = ctxOf(out);
    const o = g.createImageData(W, H);
    if (kind === 'sketch') {
      // Pencil: the grey picture divided by the blurred negative (colour dodge), then a little darker
      const inv = new Float32Array(N);
      for (let i = 0; i < N; i++) inv[i] = 255 - L[i];
      const bl = boxBlur(boxBlur(inv, W, H, Math.round(6 * scale)), W, H, Math.round(4 * scale));
      for (let i = 0; i < N; i++) {
        const v = Math.min(255, (L[i] * 255) / Math.max(1, 255 - bl[i]));
        const p = 255 * Math.pow(v / 255, 1.8);
        o.data[i * 4] = o.data[i * 4 + 1] = o.data[i * 4 + 2] = p;
        o.data[i * 4 + 3] = 255;
      }
    } else {
      const r = Math.max(2, Math.round(3 * scale));
      let [sR, sG, sB] = kuwahara(R, G, B, L, W, H, r);
      [sR, sG, sB] = kuwahara(sR, sG, sB, sR.map((v, i) => 0.299 * v + 0.587 * sG[i] + 0.114 * sB[i]), W, H, Math.max(2, Math.round(r * 0.7)));
      const lines = inkLines(L, W, H, scale, kind === 'comic' ? 1.4 : 1);
      const step = 255 / 6;
      for (let i = 0; i < N; i++) {
        let r2 = sR[i], g2 = sG[i], b2 = sB[i];
        const ink = 1 - lines[i];
        if (kind === 'comic') {
          // Black and white ink: three tones and dots in the middle one
          const l = 0.299 * r2 + 0.587 * g2 + 0.114 * b2;
          const x = i % W, y = (i / W) | 0, cell = Math.max(4, Math.round(4 * scale));
          const dot = ((x % cell) - cell / 2) ** 2 + ((y % cell) - cell / 2) ** 2 < (cell * cell) / 7;
          const v = l > 165 ? 255 : l > 90 ? (dot ? 40 : 255) : 25;
          r2 = g2 = b2 = v * ink;
        } else {
          // Fewer colours, a little brighter and more colourful
          const l = 0.299 * r2 + 0.587 * g2 + 0.114 * b2;
          r2 = l + (r2 - l) * 1.25; g2 = l + (g2 - l) * 1.25; b2 = l + (b2 - l) * 1.25;
          r2 = Math.round(r2 / step) * step; g2 = Math.round(g2 / step) * step; b2 = Math.round(b2 / step) * step;
          r2 *= ink; g2 *= ink; b2 *= ink;
        }
        o.data[i * 4] = Math.max(0, Math.min(255, r2));
        o.data[i * 4 + 1] = Math.max(0, Math.min(255, g2));
        o.data[i * 4 + 2] = Math.max(0, Math.min(255, b2));
        o.data[i * 4 + 3] = 255;
      }
    }
    g.putImageData(o, 0, 0);
    return out;
  }
  function mountCartoon(pane) {
    let files = [];
    pane.innerHTML = `<p class="muted small" data-k="about"></p>
      <div class="s8-row">${btn('pick', t('Choose photos'))}<span class="small s8-sum"></span></div>
      <div class="s8-row"><label><span data-k="style"></span><select data-s8="kind"><option value="cartoon"></option><option value="comic"></option><option value="sketch"></option></select></label></div>
      <div class="s8-row">${btn('go', t('Make it'), 'btn')}</div>
      <div class="s8-stage" hidden></div>`;
    $('[data-k=about]', pane).textContent = t('Turn photos into a cartoon, a comic drawing or a pencil sketch. Made on this device.');
    $('[data-k=style]', pane).textContent = t('Style');
    const opt = $('[data-s8=kind]', pane).options;
    opt[0].textContent = t('Cartoon');
    opt[1].textContent = t('Comic');
    opt[2].textContent = t('Pencil sketch');
    const paint = () => {
      $('[data-s8=go]', pane).disabled = api.busy() || !files.length;
      $('.s8-sum', pane).textContent = files.length ? t('{n} photos', { n: files.length }) : '';
    };
    const set = (fs, kind) => { files = fs.filter(isPhoto).slice(0, 20); if (kind) $('[data-s8=kind]', pane).value = kind; api.setResults([]); paint(); };
    const run = async () => {
      if (!files.length || api.busy()) return;
      api.setBusy(true);
      const kind = $('[data-s8=kind]', pane).value;
      const made = [];
      try {
        for (let i = 0; i < files.length; i++) {
          api.say(t('Drawing {i} of {n}…', { i: i + 1, n: files.length }));
          await new Promise((r) => setTimeout(r, 30));
          let src;
          try { src = await photoCanvas(files[i], TOON_MAX); } catch { continue; }
          const c = toon(src, kind);
          if (i === 0) showIn($('.s8-stage', pane), c);
          const blob = await blobOf(c, 'image/jpeg', 0.9);
          const label = { cartoon: t('Cartoon'), comic: t('Comic'), sketch: t('Pencil sketch') }[kind];
          const f = new File([blob], `${baseName(files[i].name)} (${label}).jpg`, { type: 'image/jpeg' });
          f.note = `${c.width} × ${c.height} · ${size(f.size)}`;
          made.push(f);
          src.width = src.height = c.width = c.height = 0;
        }
        api.setResults(made);
        api.say(made.length ? t('Done: {n} pictures.', { n: made.length }) : t('These pictures could not be opened in this browser.'));
        if (made.length) stat('ftcartoon', made.length);
      } catch (err) {
        console.warn('Cartoon', err);
        api.say(t('Something went wrong. Try again.'));
      } finally { api.setBusy(false); }
    };
    pane.addEventListener('click', (e) => {
      const b = e.target.closest('button[data-s8]');
      if (!b) return;
      if (b.dataset.s8 === 'pick') api.pick('image/*', set);
      else if (b.dataset.s8 === 'go') run();
    });
    return { paint, set, run };
  }

  // =================== 4. Screenshot in a frame ===================
  const BACKS = {
    purple: ['#6a5cff', '#c86dd7'], sunset: ['#ff9a5a', '#ff5e7e'], ocean: ['#1fa2ff', '#12d8a5'],
    light: ['#f3f4f8', '#dfe3ec'], dark: ['#1d1f2b', '#3a3f55'], none: null,
  };
  const frameFor = (w, h) => (h / w >= 1.5 ? 'phone' : h / w >= 1.05 ? 'tablet' : w / h >= 1.45 ? 'laptop' : 'browser');
  function roundRect(g, x, y, w, h, r) {
    r = Math.min(r, w / 2, h / 2);
    g.beginPath();
    g.moveTo(x + r, y);
    g.arcTo(x + w, y, x + w, y + h, r);
    g.arcTo(x + w, y + h, x, y + h, r);
    g.arcTo(x, y + h, x, y, r);
    g.arcTo(x, y, x + w, y, r);
    g.closePath();
  }
  // The screenshot in a frame on a background. kind: auto, phone, tablet, laptop, browser; back: a BACKS key
  function frameCanvas(shot, kind = 'auto', back = 'purple') {
    let sw = shot.width, sh = shot.height;
    const kk = Math.min(1, 2400 / Math.max(sw, sh));
    sw = Math.round(sw * kk); sh = Math.round(sh * kk);
    if (kind === 'auto') kind = frameFor(sw, sh);
    const u = Math.min(sw, sh);
    // The frame's size around the screen
    let left, top, right, bottom;
    if (kind === 'phone') { left = right = top = bottom = u * 0.045; }
    else if (kind === 'tablet') { left = right = top = bottom = u * 0.06; }
    else if (kind === 'laptop') { left = right = sw * 0.035; top = sw * 0.04; bottom = sw * 0.035 + sw * 0.06; }
    else { left = right = bottom = 0; top = Math.max(28, sw * 0.045); }
    const fw = sw + left + right, fh = sh + top + bottom;
    const extra = kind === 'laptop' ? sw * 0.1 : 0; // the laptop's base is wider than its lid
    const pad = Math.round(Math.max(fw + extra, fh) * 0.1);
    const W = Math.round(fw + extra + 2 * pad), H = Math.round(fh + 2 * pad);
    const c = canvasOf(W, H);
    const g = ctxOf(c);
    const b = BACKS[back];
    if (b) {
      const gr = g.createLinearGradient(0, 0, W, H);
      gr.addColorStop(0, b[0]);
      gr.addColorStop(1, b[1]);
      g.fillStyle = gr;
      g.fillRect(0, 0, W, H);
    }
    const fx = (W - fw) / 2, fy = pad;
    const sx = fx + left, sy = fy + top;
    g.save();
    g.shadowColor = 'rgba(0,0,0,.35)';
    g.shadowBlur = Math.round(Math.max(W, H) * 0.03);
    g.shadowOffsetY = Math.round(Math.max(W, H) * 0.012);
    if (kind === 'phone') {
      const R = u * 0.17;
      g.fillStyle = '#111';
      roundRect(g, fx, fy, fw, fh, R);
      g.fill();
      g.shadowColor = 'transparent';
      // Side buttons
      g.fillStyle = '#222';
      g.fillRect(fx - u * 0.012, fy + fh * 0.2, u * 0.012, fh * 0.06);
      g.fillRect(fx - u * 0.012, fy + fh * 0.29, u * 0.012, fh * 0.06);
      g.fillRect(fx + fw, fy + fh * 0.25, u * 0.012, fh * 0.09);
      g.save();
      roundRect(g, sx, sy, sw, sh, R - left);
      g.clip();
      g.drawImage(shot, sx, sy, sw, sh);
      g.restore();
      // The camera island
      g.fillStyle = '#000';
      roundRect(g, sx + sw / 2 - sw * 0.15, sy + sh * 0.012, sw * 0.3, Math.max(8, sw * 0.085), sw * 0.05);
      g.fill();
    } else if (kind === 'tablet') {
      g.fillStyle = '#1a1a1a';
      roundRect(g, fx, fy, fw, fh, u * 0.08);
      g.fill();
      g.shadowColor = 'transparent';
      g.save();
      roundRect(g, sx, sy, sw, sh, u * 0.025);
      g.clip();
      g.drawImage(shot, sx, sy, sw, sh);
      g.restore();
    } else if (kind === 'laptop') {
      const lidH = sh + top + sw * 0.035;
      g.fillStyle = '#1b1b1d';
      roundRect(g, fx, fy, fw, lidH, sw * 0.025);
      g.fill();
      g.shadowColor = 'transparent';
      g.drawImage(shot, sx, sy, sw, sh);
      // The base: a thin wedge, with a notch to open the lid
      const by = fy + lidH, bw = fw + extra, bx = (W - bw) / 2, bh = sw * 0.045;
      const gr = g.createLinearGradient(0, by, 0, by + bh);
      gr.addColorStop(0, '#d9dbe0');
      gr.addColorStop(1, '#9ea2ab');
      g.fillStyle = gr;
      g.beginPath();
      g.moveTo(bx, by);
      g.lineTo(bx + bw, by);
      g.lineTo(bx + bw - bw * 0.02, by + bh);
      g.lineTo(bx + bw * 0.02, by + bh);
      g.closePath();
      g.fill();
      g.fillStyle = '#8a8e96';
      roundRect(g, W / 2 - bw * 0.07, by, bw * 0.14, bh * 0.35, bh * 0.15);
      g.fill();
    } else {
      // A browser window: a bar with three dots and an address box
      g.fillStyle = '#e8e9ee';
      roundRect(g, fx, fy, fw, fh, Math.max(8, sw * 0.012));
      g.fill();
      g.shadowColor = 'transparent';
      const dr = top * 0.16;
      ['#ff5f57', '#febc2e', '#28c840'].forEach((col, i) => { g.fillStyle = col; g.beginPath(); g.arc(fx + top * 0.55 + i * dr * 3.2, fy + top / 2, dr, 0, 2 * Math.PI); g.fill(); });
      g.fillStyle = '#fff';
      roundRect(g, fx + fw * 0.2, fy + top * 0.22, fw * 0.6, top * 0.56, top * 0.28);
      g.fill();
      g.save();
      roundRect(g, sx, sy, sw, sh + 0.5, Math.max(8, sw * 0.012));
      g.clip();
      g.fillRect(sx, sy, sw, 1);
      g.drawImage(shot, sx, sy, sw, sh);
      g.restore();
    }
    g.restore();
    return c;
  }
  function mountMockup(pane) {
    let files = [];
    let back = 'purple';
    pane.innerHTML = `<p class="muted small" data-k="about"></p>
      <div class="s8-row">${btn('pick', t('Choose screenshots'))}<span class="small s8-sum"></span></div>
      <div class="s8-row"><label><span data-k="frame"></span><select data-s8="kind"><option value="auto"></option><option value="phone"></option><option value="tablet"></option><option value="laptop"></option><option value="browser"></option></select></label></div>
      <div class="s8-row"><span data-k="back"></span><div class="s8-swatches" role="group">${Object.entries(BACKS).map(([k, v]) => `<button type="button" data-back="${k}" aria-pressed="${k === back}" style="background:${v ? `linear-gradient(135deg,${v[0]},${v[1]})` : 'repeating-conic-gradient(#ccc 0 25%,#fff 0 50%) 0 0/10px 10px'}"></button>`).join('')}</div></div>
      <div class="s8-row">${btn('go', t('Make the pictures'), 'btn')}</div>
      <div class="s8-stage" hidden></div>`;
    $('[data-k=about]', pane).textContent = t('Put screenshots in a phone, tablet, laptop or browser frame on a coloured background, for posts and store pages.');
    $('[data-k=frame]', pane).textContent = t('Frame');
    $('[data-k=back]', pane).textContent = t('Background');
    const o = $('[data-s8=kind]', pane).options;
    o[0].textContent = t('Fits each picture');
    o[1].textContent = t('Phone');
    o[2].textContent = t('Tablet');
    o[3].textContent = t('Laptop');
    o[4].textContent = t('Browser window');
    const NAMES = { purple: 'Purple', sunset: 'Sunset', ocean: 'Ocean', light: 'Light', dark: 'Dark', none: 'See-through' };
    for (const b of pane.querySelectorAll('[data-back]')) { b.title = t(NAMES[b.dataset.back]); b.setAttribute('aria-label', b.title); }
    const paint = () => {
      $('[data-s8=go]', pane).disabled = api.busy() || !files.length;
      $('.s8-sum', pane).textContent = files.length ? t('{n} photos', { n: files.length }) : '';
    };
    const set = (fs, kind, bk) => {
      files = fs.filter(isPhoto).slice(0, 20);
      if (kind) $('[data-s8=kind]', pane).value = kind;
      if (bk && bk in BACKS) { back = bk; for (const b of pane.querySelectorAll('[data-back]')) b.setAttribute('aria-pressed', String(b.dataset.back === back)); }
      api.setResults([]);
      paint();
    };
    const run = async () => {
      if (!files.length || api.busy()) return;
      api.setBusy(true);
      const made = [];
      try {
        for (let i = 0; i < files.length; i++) {
          let src;
          try { src = await photoCanvas(files[i], 8e6); } catch { continue; }
          const c = frameCanvas(src, $('[data-s8=kind]', pane).value, back);
          if (i === 0) showIn($('.s8-stage', pane), c);
          const blob = await blobOf(c, 'image/png');
          const f = new File([blob], `${baseName(files[i].name)} (${t('framed')}).png`, { type: 'image/png' });
          f.note = `${c.width} × ${c.height} · ${size(f.size)}`;
          made.push(f);
          src.width = src.height = c.width = c.height = 0;
        }
        api.setResults(made);
        api.say(made.length ? t('Done: {n} pictures.', { n: made.length }) : t('These pictures could not be opened in this browser.'));
        if (made.length) stat('ftmockup', made.length);
      } catch (err) {
        console.warn('Frame', err);
        api.say(t('Something went wrong. Try again.'));
      } finally { api.setBusy(false); }
    };
    pane.addEventListener('click', (e) => {
      const sw = e.target.closest('[data-back]');
      if (sw) { set(files, null, sw.dataset.back); return; }
      const b = e.target.closest('button[data-s8]');
      if (!b) return;
      if (b.dataset.s8 === 'pick') api.pick('image/*', (fs) => set(fs));
      else if (b.dataset.s8 === 'go') run();
    });
    return { paint, set, run };
  }

  // =================== 5. Business card to contact ===================
  const TITLE_WORDS = /\b(ceo|cto|cfo|coo|founder|co-founder|owner|president|director|manager|head|lead|engineer|developer|designer|consultant|officer|partner|specialist|sales|marketing|assistant|accountant|lawyer|attorney|advocate|doctor|dr\.|architect|agent|advisor|adviser|analyst|executive|supervisor|coordinator|representative|chairman|professor|teacher|photographer|technician|administrator)\b|مدير|مهندس|رئيس|مؤسس|مستشار|محامي|طبيب|مصمم|مندوب|مسؤول|مالك|أخصائي|محاسب/i;
  const ORG_WORDS = /\b(inc|ltd|llc|l\.l\.c|gmbh|co\.|corp|corporation|company|group|holding|holdings|s\.a\.|sarl|plc|limited|enterprises|solutions|technologies|technology|studio|agency|bank|hotel|university|clinic|hospital|trading|consulting|services|industries|international)\b|شركة|مؤسسة|مجموعة|بنك|فندق|جامعة|مستشفى|عيادة|مكتب/i;
  const ADDR_WORDS = /\b(street|st\.|road|rd\.|avenue|ave\.|blvd|building|bldg|floor|suite|p\.?o\.? box|box|district|city|zip|postal)\b|\d{1,5}\s+\w+\s+(st|street|rd|road|ave|avenue)\b|شارع|عمارة|مبنى|طابق|ص\.ب|صندوق بريد|حي /i;
  // A card's line without the bits the little icons beside it are read as ("o |", "[o]", "»", "@ ") at its start
  const ICON_BITS = /^(?:[^\p{L}\p{N}+(]+|\(?[\p{L}\d]{1,2} ?[|\]})>»:]+|[\p{L}\d][|\]})>»]?(?=\s+(?:\+|\(?\d|[\w.+-]+@)))\s*/u;
  function cleanLine(l) {
    let s = l.replace(/\s+/g, ' ').trim();
    for (let i = 0; i < 3; i++) { const n = s.replace(ICON_BITS, ''); if (n === s) break; s = n; }
    return s.replace(/[\s|_~=—–-]+$/, '').trim();
  }
  // Two words the same but for at most one letter changed, added or left out
  const oneOff = (a, b) => {
    if (a === b) return true;
    if (Math.abs(a.length - b.length) > 1) return false;
    let i = 0;
    while (a[i] === b[i]) i++;
    return a.slice(i + 1) === b.slice(i + 1) || a.slice(i + 1) === b.slice(i) || a.slice(i) === b.slice(i + 1);
  };
  const plain = (l) => l.toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');
  // The parts of a card's text: { name, org, title, tels: [], email, url, adr }
  function parseCard(text) {
    let lines = String(text || '').replace(/[•·]/g, '\n').split(/\n+/).map(cleanLine).filter((l) => l.length > 1 && /[\p{L}\p{N}]{2}/u.test(l));
    // A small piece of a line read twice ("+123" next to "+123 456 789 000") is left out; the same line twice is kept once
    const seen = [];
    lines = lines.filter((l) => {
      const p = l.toLowerCase();
      if (seen.includes(p) && !/\d{6}/.test(p)) return false;
      seen.push(p);
      return true;
    });
    // (a short line that is inside a longer one, or starts the same way, like "123 yc" beside "123 your street name")
    lines = lines.filter((l) => {
      const p = plain(l);
      return p.length >= 10 || !lines.some((o) => { const q = plain(o); return q.length > p.length && (q.includes(p) || (p.length >= 4 && q.startsWith(p.slice(0, -2)))); });
    });
    const out = { name: '', org: '', title: '', tels: [], email: '', url: '', adr: '' };
    const used = new Set();
    // "name@site-com", "name@site,com", "name@site com": the dot before the last part of an email read as a dash or comma
    const all = lines.join('\n').replace(/(@ ?[\w-]+(?:\.[\w-]+)*)[-, ](com|net|org|co|io)\b/gi, '$1.$2');
    const EMAIL = /[\w.+-]+ ?@ ?[\w-]+(?: [\w-]{1,4}(?= ?\.))?(?: ?\. ?[\w-]+)+/gi;
    const emails = [];
    for (const m of all.match(EMAIL) || []) {
      const e = m.replace(/\s/g, '').toLowerCase().replace(/[.,;]+$/, '');
      // The same email read twice with one letter wrong ("yaurgmail@" beside "yourgmail@") is kept once
      if (/\.[a-z]{2,}$/.test(e) && !emails.some((x) => oneOff(x, e))) emails.push(e);
    }
    out.email = emails.slice(0, 3).join(', ');
    const web = lines.filter((l) => !l.includes('@')).join('\n').match(/\b((https?:\/\/)?(www\.)[\w-]+(\.[\w-]+)+(\/\S*)?|https?:\/\/[\w-]+(\.[\w-]+)+(\/\S*)?|[\w-]{2,}\.(com|net|org|io|co|me|info|biz|app|site|dev|ai|jo|sa|ae|eg|uk|de|fr|es|it|tr|in|pk|id|ru|jp|cn|kr|br)(\.[a-z]{2})?\b)/i);
    if (web) out.url = web[0].replace(/[.,;]$/, '');
    const seenTel = [];
    lines.forEach((l, i) => {
      if (/@/.test(l) && EMAIL.test(l)) used.add(i);
      EMAIL.lastIndex = 0;
      if (out.url && l.includes(out.url)) used.add(i);
      // Phone numbers: + and 7 to 15 digits, with spaces, dots, dashes or brackets between
      const nums = l.replace(EMAIL, ' ').match(/(\+|00)?\(?\d[\d\s().-]{6,20}\d/g) || [];
      EMAIL.lastIndex = 0;
      for (const n of nums) {
        const digits = n.replace(/[^\d+]/g, '');
        const d = digits.replace(/\D/g, '');
        if (d.length < 7 || d.length > 15) continue;
        // The same number read twice (once with its +, once without, or its end only) is kept once
        if (seenTel.some((x) => x.slice(-9) === d.slice(-9) || x.endsWith(d) || d.endsWith(x))) { used.add(i); continue; }
        seenTel.push(d);
        out.tels.push(digits);
        used.add(i);
      }
    });
    lines.forEach((l, i) => {
      if (used.has(i)) return;
      if (!out.title && TITLE_WORDS.test(l) && l.length < 60) { out.title = l; used.add(i); return; }
      if (!out.org && ORG_WORDS.test(l) && l.length < 70) { out.org = l; used.add(i); return; }
      if (!out.adr && ADDR_WORDS.test(l)) {
        out.adr = l;
        used.add(i);
        // The rest of the address on the next line ("Amman, Jordan", "your city, Country", a postcode) when this line has
        // no comma (an address with commas is already whole)
        const next = lines[i + 1];
        if (next && !l.includes(',') && !used.has(i + 1) && !/@/.test(next) && !TITLE_WORDS.test(next) && (/,/.test(next) || ADDR_WORDS.test(next) || /\b\d{4,6}\b/.test(next)) && next.length < 70) {
          out.adr = `${l}, ${next}`;
          used.add(i + 1);
        }
      }
    });
    // Words that look like words: mostly letters, each word with a vowel or not Latin at all
    const wordy = (l) => {
      const letters = (l.match(/\p{L}/gu) || []).length;
      return letters >= 3 && /\p{L}{3}/u.test(l) && letters / l.replace(/\s/g, '').length > 0.75 && l.split(' ').every((w) => !/^[a-z]+$/i.test(w.replace(/[^a-z]/gi, '')) || /[aeiouy]/i.test(w) || w.length <= 3);
    };
    // The name: the first line of two to four words, letters only, not a title, company or address
    const nameOk = (l) => {
      const words = l.split(' ');
      return words.length >= 2 && words.length <= 4 && /^[\p{L}][\p{L}' .-]+$/u.test(l) && !/\d/.test(l) && wordy(l) && words.filter((w) => /\p{L}{2}/u.test(w)).length >= 2 && words.some((w) => /\p{L}{3}/u.test(w));
    };
    const ni = lines.findIndex((l, i) => !used.has(i) && nameOk(l));
    if (ni >= 0) { out.name = lines[ni]; used.add(ni); }
    // A line the same as the title or name (read twice) is not the company
    lines.forEach((l, i) => { if (!used.has(i) && [out.title, out.name].some((x) => x && plain(x) === plain(l))) used.add(i); });
    if (!out.org) {
      const oi = lines.findIndex((l, i) => !used.has(i) && l.length >= 2 && l.length < 50 && !/@|\d{4,}/.test(l) && wordy(l));
      if (oi >= 0) { out.org = lines[oi]; used.add(oi); }
    }
    return out;
  }
  const vEsc = (s) => String(s || '').replace(/\\/g, '\\\\').replace(/\n/g, '\\n').replace(/([,;])/g, '\\$1');
  // A vCard 3.0 (phones, the address book apps of iPhone, Android, Windows and Mac open it)
  function vcard(c) {
    const name = String(c.name || '').trim();
    const parts = name.split(/\s+/);
    const last = parts.length > 1 ? parts.pop() : '';
    const lines = ['BEGIN:VCARD', 'VERSION:3.0', `N:${vEsc(last)};${vEsc(parts.join(' '))};;;`, `FN:${vEsc(name || c.org || 'Contact')}`];
    if (c.org) lines.push(`ORG:${vEsc(c.org)}`);
    if (c.title) lines.push(`TITLE:${vEsc(c.title)}`);
    (c.tels || []).filter(Boolean).forEach((n, i) => lines.push(`TEL;TYPE=${i ? 'WORK' : 'CELL'}:${vEsc(n)}`));
    String(c.email || '').split(/[,;\s]+/).filter(Boolean).forEach((e) => lines.push(`EMAIL;TYPE=INTERNET:${vEsc(e)}`));
    if (c.url) lines.push(`URL:${vEsc(/^https?:/i.test(c.url) ? c.url : 'https://' + c.url)}`);
    if (c.adr) lines.push(`ADR;TYPE=WORK:;;${vEsc(c.adr)};;;;`);
    lines.push('END:VCARD');
    return lines.join('\r\n') + '\r\n';
  }
  function mountCard(pane) {
    const FIELDS = [['name', 'Name'], ['org', 'Company'], ['title', 'Job title'], ['tel', 'Phone'], ['tel2', 'Other phone'], ['email', 'Email'], ['url', 'Website'], ['adr', 'Address']];
    pane.innerHTML = `<p class="muted small" data-k="about"></p>
      <div class="s8-row">${btn('cam', t('Take a photo'))}${btn('pick', t('Choose a photo'))}</div>
      <div class="s8-stage" hidden></div>
      <div class="s8-form" hidden>${FIELDS.map(([k]) => `<label for="s8-c-${k}"></label>${k === 'adr' ? `<textarea id="s8-c-${k}" data-f="${k}"></textarea>` : `<input id="s8-c-${k}" data-f="${k}" type="${k === 'email' ? 'email' : k.startsWith('tel') ? 'tel' : 'text'}"${k === 'email' ? ' multiple' : ''} dir="auto">`}`).join('')}</div>
      <div class="s8-row s8-acts" hidden>${btn('save', t('Save the contact'), 'btn')}</div>`;
    $('[data-k=about]', pane).textContent = t('Take a photo of a business card: the name, phone numbers, email and website are read on this device and saved as a contact.');
    for (const [k, label] of FIELDS) $(`label[for=s8-c-${k}]`, pane).textContent = t(label);
    let busy = false;
    const form = $('.s8-form', pane);
    const paint = () => {
      $('[data-s8=save]', pane).disabled = api.busy();
      for (const b of pane.querySelectorAll('[data-s8=cam],[data-s8=pick]')) b.disabled = api.busy();
    };
    const fill = (c) => {
      const v = { ...c, tel: c.tels?.[0] || '', tel2: c.tels?.slice(1).join(', ') || '' };
      for (const [k] of FIELDS) $(`[data-f=${k}]`, form).value = v[k] || '';
      form.hidden = false;
      $('.s8-acts', pane).hidden = false;
    };
    const read = () => {
      const v = {};
      for (const [k] of FIELDS) v[k] = $(`[data-f=${k}]`, form).value.trim();
      return { ...v, tels: [v.tel, ...v.tel2.split(/[,;]/).map((x) => x.trim())].filter(Boolean) };
    };
    const set = async (f) => {
      if (!f || busy) return;
      busy = true;
      api.setBusy(true);
      try {
        const src = await photoCanvas(f, 6e6);
        showIn($('.s8-stage', pane), src);
        api.say(t('Reading the card…'));
        if (!window.Ocr?.card) await loadScript('/ocr.js?v=8');
        const blob = await blobOf(src, 'image/jpeg', 0.95);
        src.width = src.height = 0;
        const text = await window.Ocr.card(blob, (f) => api.say(`${t('Reading the card…')} ${Math.round(f * 100)}%`));
        const c = parseCard(text);
        fill(c);
        api.say(text.trim() ? t('Check the details, then save the contact.') : t('No words were found on this card. Try a sharper photo in good light.'));
      } catch (err) {
        if (!err.mine) console.warn('Card', err);
        api.say(err.mine ? err.message : t('Something went wrong. Try again.'));
      } finally { busy = false; api.setBusy(false); }
    };
    const save = () => {
      const c = read();
      if (!c.name && !c.org && !c.tels.length && !c.email) { api.say(t('Type at least a name or a phone number.')); return; }
      const name = (c.name || c.org || t('Contact')).replace(/[\\/:*?"<>|]+/g, ' ').trim().slice(0, 60);
      const f = new File([vcard(c)], `${name}.vcf`, { type: 'text/vcard' });
      f.note = t('Contact') + ' · ' + size(f.size);
      api.setResults([f]);
      api.say(t('Open the .vcf file on your phone to add it to your contacts.'));
      stat('ftcard');
    };
    pane.addEventListener('click', (e) => {
      const b = e.target.closest('button[data-s8]');
      if (!b) return;
      if (b.dataset.s8 === 'pick') api.pick('image/*', (fs) => set(fs.find(isPhoto)));
      else if (b.dataset.s8 === 'cam') {
        const input = Object.assign(document.createElement('input'), { type: 'file', accept: 'image/*' });
        input.setAttribute('capture', 'environment');
        input.onchange = () => { set(input.files[0]); input.remove(); };
        input.click();
      } else if (b.dataset.s8 === 'save') save();
    });
    return { paint, set, fill, read, save };
  }

  // =================== 6. Meeting notes ===================
  const AV_ACCEPT = 'audio/*,video/*,.mp3,.m4a,.wav,.ogg,.opus,.webm,.mp4,.mov,.aac,.flac';
  const TODO = [
    /\b(i|we|you|he|she|they|i'll|we'll|you'll|he'll|she'll|they'll)\b.{0,30}\b(will|need to|needs to|have to|has to|must|should|are going to|is going to|am going to|'ll)\b/i,
    /\b(let's|let us|to do|todo|action item|follow up|follow-up|deadline|due|remind|send|call|email|book|prepare|finish|check|review|schedule)\b.{0,60}\b(by|before|tomorrow|today|next|monday|tuesday|wednesday|thursday|friday|saturday|sunday|week|month|end of)\b/i,
    /\b(please|don't forget|make sure|remember to|action:|task:)\b/i,
    /(لازم|يجب|سوف|سأ|سن[ا-ي]|راح|رح |بكرة|بكره|غدا|غداً|الموعد النهائي|مطلوب|لا تنس|تأكد)/,
    /\b(müssen|werden|bis (morgen|montag|freitag)|bitte)\b|\b(debemos|vamos a|hay que|tenemos que|antes del|mañana)\b|\b(il faut|nous allons|on doit|avant le|demain)\b|\b(yapmalıyız|yarın|lazım|gerekiyor)\b/i,
  ];
  // The sentences that say what someone will do
  function todos(text) {
    const sents = (String(text).replace(/\s+/g, ' ').match(/[^.!?。！？؟]+[.!?。！？؟]?/g) || []).map((s) => s.trim()).filter((s) => s.split(' ').length >= 3);
    const out = [];
    for (const s of sents) if (TODO.some((re) => re.test(s)) && !out.includes(s)) out.push(s);
    return out.slice(0, 20);
  }
  const clock = (sec) => `${Math.floor(sec / 60)}:${String(Math.floor(sec % 60)).padStart(2, '0')}`;
  // { summary, todos, text, lines } from a recording. ai: window.Ai (ai.js)
  async function meetingNotes(file, onStep = () => {}, onLoad = () => {}) {
    if (!window.Ai) await loadScript('/ai.js?v=8');
    const ai = window.Ai;
    const r = await ai.subtitles(file, { size: 'base' }, onStep, onLoad);
    const text = r.text || '';
    if (!text.trim()) throw mine(t('No speech was heard in this recording.'));
    const lines = (r.cues || []).map((c) => `[${clock(c.from)}] ${String(c.text).replace(/\n/g, ' ')}`);
    let summary = '';
    try {
      if (window.Summarizer?.availability && (await window.Summarizer.availability()) !== 'unavailable') {
        onStep(t('Writing the summary…'), 1);
        const s = await window.Summarizer.create({ type: 'key-points', format: 'plain-text', length: 'medium' });
        summary = await s.summarize(text.slice(0, 12000));
      }
    } catch (err) { console.warn('Summarizer', err); }
    if (!summary) summary = ai.plainSummary ? ai.plainSummary(text, 5) : text.slice(0, 600);
    return { summary: String(summary).trim(), todos: todos(text), text, lines };
  }
  function notesText(n, name) {
    const parts = [`${t('Meeting notes')} · ${name}`, '', `== ${t('Summary')} ==`, n.summary, '', `== ${t('To-do')} ==`, ...(n.todos.length ? n.todos.map((x) => '☐ ' + x) : [t('No to-dos were found.')]), '', `== ${t('Full text')} ==`, ...(n.lines.length ? n.lines : [n.text])];
    return parts.join('\n') + '\n';
  }
  function mountNotes(pane) {
    let file = null, rec = null, notes = null, timer = 0, recorded = null;
    pane.innerHTML = `<p class="muted small" data-k="about"></p>
      <div class="s8-row">${btn('rec', t('Record'))}${btn('pick', t('Choose a recording'))}<span class="small s8-rec" role="status"></span></div>
      <div class="s8-row">${btn('go', t('Make the notes'), 'btn')}</div>
      <div class="s8-notes" hidden>
        <h4 data-k="sum"></h4><p class="s8-text" data-o="sum"></p>
        <h4 data-k="todo"></h4><ul data-o="todo"></ul>
        <h4 data-k="full"></h4><p class="s8-text" data-o="full"></p>
        <div class="s8-row">${btn('copy', t('Copy'))}</div>
      </div>`;
    $('[data-k=about]', pane).textContent = t('Record a meeting or choose a recording: you get the full text, a short summary and the to-dos. An AI on this device listens; nothing is uploaded.');
    $('[data-k=sum]', pane).textContent = t('Summary');
    $('[data-k=todo]', pane).textContent = t('To-do');
    $('[data-k=full]', pane).textContent = t('Full text');
    const recBtn = $('[data-s8=rec]', pane);
    recBtn.hidden = !navigator.mediaDevices?.getUserMedia || !window.MediaRecorder;
    const paint = () => {
      const busy = api.busy();
      $('[data-s8=go]', pane).disabled = busy || !file || !!rec;
      $('[data-s8=pick]', pane).disabled = busy || !!rec;
      recBtn.disabled = busy && !rec;
      recBtn.textContent = rec ? t('Stop') : t('Record');
      if (!rec) $('.s8-rec', pane).classList.remove('on');
      if (!rec && file) $('.s8-rec', pane).textContent = file.name;
    };
    const set = (f, own = false) => { if (!f) return; file = f; recorded = own ? f : null; notes = null; $('.s8-notes', pane).hidden = true; api.setResults([]); paint(); };
    const record = async () => {
      if (rec) { rec.stop(); return; }
      let stream;
      try { stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } }); } catch { api.say(t('The microphone could not be used. Allow it for this site and try again.')); return; }
      const chunks = [];
      const type = ['audio/webm;codecs=opus', 'audio/mp4', 'audio/webm'].find((x) => MediaRecorder.isTypeSupported?.(x)) || '';
      rec = new MediaRecorder(stream, type ? { mimeType: type } : {});
      const started = Date.now();
      const st = $('.s8-rec', pane);
      st.classList.add('on');
      const tick = () => { st.textContent = t('Recording… {time}', { time: clock((Date.now() - started) / 1000) }); };
      tick();
      timer = setInterval(tick, 500);
      rec.ondataavailable = (e) => { if (e.data.size) chunks.push(e.data); };
      rec.onstop = () => {
        clearInterval(timer);
        stream.getTracks().forEach((x) => x.stop());
        const mime = rec.mimeType || 'audio/webm';
        rec = null;
        const d = new Date();
        const stamp = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')} ${String(d.getHours()).padStart(2, '0')}.${String(d.getMinutes()).padStart(2, '0')}`;
        set(new File(chunks, `${t('Meeting')} ${stamp}.${/mp4/.test(mime) ? 'm4a' : 'webm'}`, { type: mime.split(';')[0] }), true);
      };
      rec.start(1000);
      paint();
    };
    const show = (n) => {
      $('[data-o=sum]', pane).textContent = n.summary;
      const ul = $('[data-o=todo]', pane);
      ul.innerHTML = n.todos.length ? n.todos.map((x) => `<li>${esc(x)}</li>`).join('') : `<li class="muted">${esc(t('No to-dos were found.'))}</li>`;
      $('[data-o=full]', pane).textContent = n.lines.length ? n.lines.join('\n') : n.text;
      $('.s8-notes', pane).hidden = false;
    };
    const run = async () => {
      if (!file || api.busy()) return;
      api.setBusy(true);
      try {
        api.say(t('Getting the tool ready…'));
        notes = await meetingNotes(file, (msg) => api.say(msg), (p, total) => api.say(t('Downloading the AI… {n}%', { n: Math.round(p * 100) }) + (total ? ` (${size(total)})` : '')));
        show(notes);
        const txt = new File([notesText(notes, file.name)], `${baseName(file.name)} (${t('notes')}).txt`, { type: 'text/plain' });
        txt.note = size(txt.size);
        api.setResults(recorded ? [txt, recorded] : [txt]); // a recording made here is kept too
        api.say(t('Done. The notes are below and in a text file.'));
        stat('ftnotes');
      } catch (err) {
        if (!err.mine) console.warn('Meeting notes', err);
        api.say(err.message || t('Something went wrong. Try again.'));
      } finally { api.setBusy(false); }
    };
    pane.addEventListener('click', (e) => {
      const b = e.target.closest('button[data-s8]');
      if (!b) return;
      if (b.dataset.s8 === 'pick') api.pick(AV_ACCEPT, (fs) => set(fs[0]));
      else if (b.dataset.s8 === 'rec') record();
      else if (b.dataset.s8 === 'go') run();
      else if (b.dataset.s8 === 'copy' && notes) navigator.clipboard?.writeText(notesText(notes, file.name)).then(() => toast(t('Copied')), () => {});
    });
    return { paint, set, run, notes: () => notes };
  }

  // =================== 7. Compare two files ===================
  const PDFJS = '/pdfjs/pdf.min.js?v=3.11.174';
  const PDF_WORKER = '/pdfjs/pdf.worker.min.js?v=3.11.174';
  async function pdfText(f) {
    await loadScript(PDFJS);
    const lib = window.pdfjsLib;
    lib.GlobalWorkerOptions.workerSrc = PDF_WORKER;
    const doc = await lib.getDocument({ data: new Uint8Array(await f.arrayBuffer()) }).promise;
    const out = [];
    for (let p = 1; p <= Math.min(doc.numPages, 500); p++) {
      const tc = await (await doc.getPage(p)).getTextContent();
      let line = '';
      for (const it of tc.items) {
        line += it.str;
        if (it.hasEOL) { out.push(line); line = ''; } else if (it.str && !/\s$/.test(it.str)) line += ' ';
      }
      if (line.trim()) out.push(line);
    }
    doc.destroy?.();
    return out.join('\n');
  }
  async function fileText(f) {
    const name = f.name || '';
    if (f.type === 'application/pdf' || /\.pdf$/i.test(name)) return pdfText(f);
    if (/\.(docx|pptx|xlsx)$/i.test(name) || /officedocument/.test(f.type)) {
      await loadScript('/office.js?v=2');
      const el = await window.OfficePreview.render(f, name, f.type);
      const parts = [...el.querySelectorAll('h2, h3, h4, p, .li, tr, .ppt-p')].filter((x) => !x.closest('td') || x.tagName === 'TR');
      return parts.map((x) => (x.tagName === 'TR' ? [...x.cells].map((c) => c.textContent.trim()).join('\t') : x.textContent)).join('\n');
    }
    if (/\.(doc|xls|ppt|odt|pages|key|numbers)$/i.test(name)) throw mine(t('{name} can\'t be read here. Save it as PDF, .docx or text first.', { name }));
    return (await f.text()).replace(/\r\n?/g, '\n');
  }
  // Myers' diff of two lists: [['=', a, b], ['-', a], ['+', b]] in order. Gives up (all removed, all added) past
  // maxD differences, so a very different pair can't take minutes
  function diff(A, B, maxD = 3000) {
    let s = 0;
    while (s < A.length && s < B.length && A[s] === B[s]) s++;
    let ea = A.length, eb = B.length;
    while (ea > s && eb > s && A[ea - 1] === B[eb - 1]) { ea--; eb--; }
    const head = [], tail = [];
    for (let i = 0; i < s; i++) head.push(['=', i, i]);
    for (let k = 0; ea + k < A.length; k++) tail.push(['=', ea + k, eb + k]);
    const a = A.slice(s, ea), b = B.slice(s, eb);
    const N = a.length, M = b.length, MAX = N + M;
    let mid = [];
    if (!N) mid = b.map((_, j) => ['+', s + j]);
    else if (!M) mid = a.map((_, i) => ['-', s + i]);
    else {
      const off = MAX + 1;
      let v = new Int32Array(2 * MAX + 3);
      const trace = [];
      let found = -1;
      for (let d = 0; d <= Math.min(MAX, maxD); d++) {
        trace.push(v.slice(off - d - 1, off + d + 2));
        for (let k = -d; k <= d; k += 2) {
          let x = k === -d || (k !== d && v[off + k - 1] < v[off + k + 1]) ? v[off + k + 1] : v[off + k - 1] + 1;
          let y = x - k;
          while (x < N && y < M && a[x] === b[y]) { x++; y++; }
          v[off + k] = x;
          if (x >= N && y >= M) { found = d; break; }
        }
        if (found >= 0) break;
      }
      if (found < 0) mid = [...a.map((_, i) => ['-', s + i]), ...b.map((_, j) => ['+', s + j])];
      else {
        // Walk back through the saved rows
        let x = N, y = M;
        const rev = [];
        for (let d = found; d > 0; d--) {
          const row = trace[d]; // v[k] for k in -d-1 .. d+1 of the row before step d
          const at = (k) => row[k + d + 1];
          const k = x - y;
          const pk = k === -d || (k !== d && at(k - 1) < at(k + 1)) ? k + 1 : k - 1;
          const px = at(pk), py = px - pk;
          while (x > px && y > py) { rev.push(['=', s + x - 1, s + y - 1]); x--; y--; }
          if (x === px) rev.push(['+', s + y - 1]); else rev.push(['-', s + x - 1]);
          x = px; y = py;
        }
        while (x > 0 && y > 0) { rev.push(['=', s + x - 1, s + y - 1]); x--; y--; }
        mid = rev.reverse();
      }
    }
    return [...head, ...mid, ...tail];
  }
  const words = (s) => s.match(/\s+|[\p{L}\p{N}_'’-]+|[^\s\p{L}\p{N}]/gu) || [];
  // Compare two texts: { html, added, removed, same }. only: just the changed lines with a little around them
  function compareTexts(oldText, newText, only = false) {
    const A = oldText.split('\n'), B = newText.split('\n');
    const ops = diff(A.map((l) => l.trim()), B.map((l) => l.trim()), 4000);
    let html = '', added = 0, removed = 0;
    const count = (s) => (s.match(/[\p{L}\p{N}]+/gu) || []).length;
    // Group the ops: runs of the same lines, and changed parts (lines removed and added together)
    const groups = [];
    for (const op of ops) {
      const kind = op[0] === '=' ? 'same' : 'change';
      const last = groups[groups.length - 1];
      if (last && last.kind === kind) last.ops.push(op); else groups.push({ kind, ops: [op] });
    }
    groups.forEach((gr, gi) => {
      if (gr.kind === 'same') {
        const ls = gr.ops.map((o) => B[o[2]]);
        if (only && ls.length > 4) {
          const first = gi === 0 ? [] : ls.slice(0, 2), last = gi === groups.length - 1 ? [] : ls.slice(-2);
          html += first.map((l) => esc(l) + '\n').join('') + `<span class="gap">⋯ ${esc(t('{n} lines the same', { n: ls.length - first.length - last.length }))} ⋯</span>` + last.map((l) => esc(l) + '\n').join('');
        } else html += ls.map((l) => esc(l) + '\n').join('');
        return;
      }
      const gone = gr.ops.filter((o) => o[0] === '-').map((o) => A[o[1]]).join('\n');
      const came = gr.ops.filter((o) => o[0] === '+').map((o) => B[o[1]]).join('\n');
      const wa = words(gone), wb = words(came);
      const wops = wa.length + wb.length < 40000 ? diff(wa, wb, 2500) : [...wa.map((_, i) => ['-', i]), ...wb.map((_, j) => ['+', j])];
      let cur = '', tag = '';
      const flush = () => { if (cur) html += tag ? `<${tag}>${esc(cur)}</${tag}>` : esc(cur); cur = ''; };
      for (const o of wops) {
        const t2 = o[0] === '=' ? '' : o[0] === '-' ? 'del' : 'ins';
        const w = o[0] === '+' ? wb[o[1]] : wa[o[1]];
        if (t2 === 'del') removed += count(w); else if (t2 === 'ins') added += count(w);
        if (t2 !== tag) { flush(); tag = t2; }
        cur += w;
      }
      flush();
      html += '\n';
    });
    return { html, added, removed, same: !added && !removed && oldText.trim() === newText.trim() };
  }
  function reportHtml(res, a, b) {
    return `<!DOCTYPE html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(a)} → ${esc(b)}</title>
<style>body{font:15px/1.6 system-ui,sans-serif;max-width:900px;margin:24px auto;padding:0 16px;color:#222}pre{white-space:pre-wrap;overflow-wrap:anywhere;unicode-bidi:plaintext;font:inherit}ins{background:#c9f2d0;color:#0b4d18;text-decoration:none}del{background:#ffd2d2;color:#7a0c0c}.gap{display:block;color:#888;text-align:center}</style></head>
<body><h1 style="font-size:20px">${esc(a)} → ${esc(b)}</h1><p>${esc(t('{a} words added, {r} removed', { a: res.added, r: res.removed }))} · OmniBeam</p><pre>${res.html}</pre></body></html>`;
  }
  function mountCompare(pane) {
    const files = { a: null, b: null };
    let res = null;
    pane.innerHTML = `<p class="muted small" data-k="about"></p>
      <div class="s8-files"><div><span class="small" data-k="old"></span><b data-n="a"></b>${btn('a', t('Choose a file'))}</div><div><span class="small" data-k="new"></span><b data-n="b"></b>${btn('b', t('Choose a file'))}</div></div>
      <div class="s8-row">${btn('go', t('Compare them'), 'btn')}<label><input type="checkbox" data-s8="only" checked><span data-k="only"></span></label></div>
      <p class="small s8-count" role="status"></p>
      <div class="s8-diff" hidden></div>`;
    $('[data-k=about]', pane).textContent = t('Choose the old and the new version of a PDF, Word or text file to see what changed: added words in green, removed in red. Read on this device.');
    $('[data-k=old]', pane).textContent = t('Old version');
    $('[data-k=new]', pane).textContent = t('New version');
    $('[data-k=only]', pane).textContent = t('Only the changes');
    let texts = null;
    const paint = () => {
      $('[data-s8=go]', pane).disabled = api.busy() || !files.a || !files.b;
      $('[data-n=a]', pane).textContent = files.a ? files.a.name : '';
      $('[data-n=b]', pane).textContent = files.b ? files.b.name : '';
    };
    const set = (a, b) => { if (a) files.a = a; if (b) files.b = b; texts = null; res = null; $('.s8-diff', pane).hidden = true; $('.s8-count', pane).textContent = ''; api.setResults([]); paint(); };
    const draw = () => {
      if (!texts) return;
      res = compareTexts(texts[0], texts[1], $('[data-s8=only]', pane).checked);
      const box = $('.s8-diff', pane);
      box.innerHTML = res.html;
      box.hidden = res.same;
      $('.s8-count', pane).textContent = res.same ? t('The two files have the same text.') : t('{a} words added, {r} removed', { a: res.added.toLocaleString(), r: res.removed.toLocaleString() });
      return res;
    };
    const run = async () => {
      if (!files.a || !files.b || api.busy()) return;
      api.setBusy(true);
      try {
        const out = [];
        for (const f of [files.a, files.b]) {
          api.say(t('Reading {name}…', { name: f.name }));
          const text = await fileText(f);
          if (!text.trim()) throw mine(t('{name} has no text to compare (a scan is only pictures).', { name: f.name }));
          out.push(text);
        }
        texts = out;
        api.say('');
        draw();
        const full = compareTexts(texts[0], texts[1], false);
        const rep = new File([reportHtml(full, files.a.name, files.b.name)], `${baseName(files.a.name)} → ${baseName(files.b.name)}.html`, { type: 'text/html' });
        rep.note = size(rep.size);
        api.setResults(full.same ? [] : [rep]);
        stat('ftcompare');
      } catch (err) {
        if (!err.mine) console.warn('Compare', err);
        api.say(err.mine ? err.message : t('Something went wrong. Try again.'));
      } finally { api.setBusy(false); }
    };
    pane.addEventListener('change', (e) => { if (e.target.closest('[data-s8=only]')) draw(); });
    pane.addEventListener('click', (e) => {
      const b = e.target.closest('button[data-s8]');
      if (!b) return;
      const act = b.dataset.s8;
      if (act === 'a' || act === 'b') api.pick('.pdf,.docx,.pptx,.xlsx,.txt,.md,.csv,.json,.html,.htm,.xml,.rtf,.srt,.vtt,text/*,application/pdf', (fs) => { if (fs[0]) set(act === 'a' ? fs[0] : null, act === 'b' ? fs[0] : null); });
      else if (act === 'go') run();
    });
    return { paint, set, run, result: () => res };
  }

  // ---------- File tools panes ----------
  const MOUNTS = { erase: mountErase, sticker: mountSticker, cartoon: mountCartoon, mockup: mountMockup, card: mountCard, notes: mountNotes, compare: mountCompare };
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
  window.Super8 = { mount, paint, panes, erase, session, cutOut, stickerCanvas, stickerFile, toon, frameCanvas, frameFor, parseCard, vcard, todos, meetingNotes, notesText, diff, compareTexts, fileText };
})();
