// OmniBeam: seven File tools of 2027-01-01, the ones people look for most on free tool sites that OmniBeam did not
// have yet. ftools.js loads this file the first time one of their tabs is shown. Everything is done in this browser:
// nothing is uploaded.
//   - Meme maker (Photos, Create): words on the top and bottom of a photo (white letters with a black edge), or a
//     white caption bar above it. Any language, right to left too.
//   - Signature maker (PDF, Edit and sign): draw your signature with a finger, pen or mouse, or type your name in a
//     handwriting font, in black or blue ink. Saved as a see-through PNG cut to the signature.
//   - Images from a PDF (PDF, Convert): every photo and picture inside a PDF saved as its own file, in its own size
//     (not a screenshot of the page). Tiny lines and icons are left out.
//   - Photo info (Photos, Sort and find): what a photo says about itself (camera, lens, date, exposure, place on a
//     map), and Remove all the info: JPEG, PNG and WebP keep every pixel (the info is cut out of the file).
//   - Barcode maker (Files, Create): Code 128, EAN-13, UPC-A and EAN-8, one per line, as PNG and SVG with the numbers
//     under the bars. The check digit is worked out for you.
//   - Voice recorder (Video and sound, Sound): record from the microphone with pause, a level meter and the time, then
//     save as MP3 (lamejs), WAV or as it was recorded.
//   - Word counter (Files, Check and tidy): words, characters, sentences, paragraphs, reading and speaking time and
//     the most used words, live as you type (Intl.Segmenter, so Thai, Japanese and Chinese count right); UPPER,
//     lower, Title and Sentence case, sort lines, remove repeated or empty lines; Copy or save as a .txt file.
// Uses app.js's helpers ($, t, toast, escapeHtml, formatSize, loadScript, wsSend) directly.
'use strict';
(function () {
  const PDFJS = '/pdfjs/pdf.min.js?v=3.11.174';
  const PDF_WORKER = '/pdfjs/pdf.worker.min.js?v=3.11.174';
  const LAME = '/lame.min.js?v=1.2.1';
  const stat = (kind) => { try { wsSend({ type: 'stat', kind }); } catch {} };
  const esc = (s) => escapeHtml(String(s));
  const size = (n) => (typeof formatSize === 'function' ? formatSize(n) : `${Math.round(n / 1024)} KB`);
  const canvasOf = (w, h) => Object.assign(document.createElement('canvas'), { width: Math.max(1, Math.round(w)), height: Math.max(1, Math.round(h)) });
  const blobOf = (c, type = 'image/png', q) => new Promise((r, j) => c.toBlob((b) => (b ? r(b) : j(new Error('toBlob'))), type, q));
  const tick = () => new Promise((r) => setTimeout(r, 0));
  const mine = (msg) => Object.assign(new Error(msg), { mine: 1 });
  const baseName = (n) => String(n || 'file').replace(/\.[^.]+$/, '') || 'file';
  const RTL = /[\u0590-\u08ff\ufb1d-\ufdff\ufe70-\ufeff]/;
  let api = null;

  const STYLE = `
.s18-row { display: flex; gap: 8px; flex-wrap: wrap; align-items: center; margin: 8px 0; }
.s18-row label { display: flex; gap: 6px; align-items: center; }
.s18-row select, .s18-in { padding: 8px 10px; border-radius: 10px; border: 1px solid rgba(127,127,127,.35); background: transparent; color: inherit; font: inherit; min-width: 0; box-sizing: border-box; }
.s18-in { width: 100%; }
.s18-row input[type=range] { flex: 1; min-width: 120px; }
.s18-stage { margin: 8px 0; text-align: center; }
.s18-stage canvas { max-width: 100%; max-height: 52vh; border-radius: 10px; background: repeating-conic-gradient(rgba(127,127,127,.18) 0 25%, transparent 0 50%) 0 0 / 16px 16px; }
.s18-pad { width: 100%; height: 200px; border-radius: 12px; border: 1px dashed rgba(127,127,127,.55); background: #fff; touch-action: none; cursor: crosshair; display: block; }
.s18-ink { display: flex; gap: 6px; }
.s18-ink button { width: 28px; height: 28px; border-radius: 50%; border: 3px solid transparent; padding: 0; cursor: pointer; }
.s18-ink button[aria-pressed="true"] { border-color: rgba(127,127,127,.9); box-shadow: 0 0 0 2px #fff inset; }
.s18-info { width: 100%; border-collapse: collapse; font-size: 14px; margin: 8px 0; }
.s18-info th, .s18-info td { text-align: start; padding: 6px 8px; border-bottom: 1px solid rgba(127,127,127,.2); vertical-align: top; overflow-wrap: anywhere; }
.s18-info th { font-weight: 600; width: 38%; }
.s18-stats { display: grid; grid-template-columns: repeat(4, 1fr); gap: 6px; margin: 8px 0; }
.s18-stats div { padding: 8px; border-radius: 10px; background: rgba(127,127,127,.1); text-align: center; }
.s18-stats b { display: block; font-size: 20px; }
.s18-stats span { font-size: 12px; opacity: .8; }
.s18-text { width: 100%; min-height: 160px; padding: 10px; border-radius: 10px; border: 1px solid rgba(127,127,127,.35); background: transparent; color: inherit; font: inherit; resize: vertical; box-sizing: border-box; }
.s18-rec { display: flex; align-items: center; gap: 12px; margin: 10px 0; }
.s18-rec output { font: 600 28px/1 ui-monospace, Menlo, Consolas, monospace; min-width: 110px; }
.s18-meter { flex: 1; height: 10px; border-radius: 5px; background: rgba(127,127,127,.2); overflow: hidden; }
.s18-meter i { display: block; height: 100%; width: 0; background: #1a9a4b; transition: width .08s; }
.s18-dot { width: 12px; height: 12px; border-radius: 50%; background: #e5383b; opacity: 0; }
.s18-dot.on { animation: s18-blink 1s infinite; }
@keyframes s18-blink { 50% { opacity: 1; } }
@media (max-width: 560px) { .s18-stats { grid-template-columns: repeat(2, 1fr); } .s18-info th { width: 44%; } }
`;
  let styled = false;
  function style() {
    if (styled) return;
    styled = true;
    document.head.appendChild(Object.assign(document.createElement('style'), { textContent: STYLE }));
  }
  const btn = (act, label, cls = 'btn ghost') => `<button type="button" class="${cls}" data-s18="${act}">${esc(label)}</button>`;
  const on = (pane, handlers) => pane.addEventListener('click', (e) => {
    const b = e.target.closest('button[data-s18]');
    if (b && handlers[b.dataset.s18]) handlers[b.dataset.s18](b, e);
  });
  const panes = {};
  const repaint = () => { for (const p of Object.values(panes)) p.paint(); };
  async function job(name, fn) {
    if (api.busy()) return;
    api.setBusy(true);
    repaint();
    try {
      const out = await fn();
      if (out) api.setResults([].concat(out.files || out));
      if (out?.say != null) api.say(out.say);
      stat(name);
    } catch (err) {
      if (!err?.mine) console.warn(name, err);
      api.say(err?.mine ? err.message : t('Something went wrong. Try again.'));
    } finally { api.setBusy(false); repaint(); }
  }
  const fileOf = (blob, name, note) => Object.assign(new File([blob], name, { type: blob.type }), note ? { note } : {});
  async function bitmapOf(file) {
    try { return await createImageBitmap(file, { imageOrientation: 'from-image' }); } catch {}
    const url = URL.createObjectURL(file);
    try {
      const img = new Image();
      img.src = url;
      await img.decode();
      return img;
    } catch { throw mine(t('This picture could not be opened.')); } finally { setTimeout(() => URL.revokeObjectURL(url), 1000); }
  }
  // Lines of text that fit a width (words; a word longer than the width is cut by letters)
  function wrap(g, text, width) {
    const out = [];
    for (const para of String(text).split(/\n/)) {
      const words = para.split(/\s+/).filter(Boolean);
      let line = '';
      for (let w of words) {
        while (g.measureText(w).width > width && w.length > 1) {
          let i = w.length - 1;
          while (i > 1 && g.measureText(w.slice(0, i)).width > width) i--;
          if (line) { out.push(line); line = ''; }
          out.push(w.slice(0, i));
          w = w.slice(i);
        }
        const next = line ? `${line} ${w}` : w;
        if (line && g.measureText(next).width > width) { out.push(line); line = w; } else line = next;
      }
      if (line || !words.length) out.push(line);
    }
    while (out.length && !out[out.length - 1]) out.pop();
    return out;
  }

  // ======================================================================================
  // Meme maker
  // ======================================================================================
  const MEME_FONT = 'Impact, Haettenschweiler, "Arial Narrow Bold", "Arial Black", system-ui, sans-serif';
  // o: { top, bottom, look: 'classic' | 'caption', size (share of the width, 0.05..0.2), caps }
  function drawMeme(src, o = {}) {
    const W0 = src.width, H0 = src.height;
    const s = Math.min(1, 2400 / Math.max(W0, H0));
    const W = Math.round(W0 * s), H = Math.round(H0 * s);
    const caps = o.caps !== false;
    const prep = (x) => (caps ? String(x || '').toLocaleUpperCase() : String(x || '')).trim();
    const top = prep(o.top), bottom = prep(o.bottom);
    const fs = Math.max(12, Math.round(W * (o.size || 0.1)));
    if (o.look === 'caption') {
      const pad = Math.round(fs * 0.6);
      const meas = canvasOf(10, 10).getContext('2d');
      meas.font = `600 ${fs}px system-ui, -apple-system, "Segoe UI", Roboto, sans-serif`;
      const lines = [...(top ? wrap(meas, top, W - pad * 2) : []), ...(bottom ? wrap(meas, bottom, W - pad * 2) : [])];
      const barH = lines.length ? Math.round(lines.length * fs * 1.2 + pad * 2) : 0;
      const c = canvasOf(W, H + barH);
      const g = c.getContext('2d');
      g.fillStyle = '#fff';
      g.fillRect(0, 0, W, barH);
      g.drawImage(src, 0, barH, W, H);
      g.font = meas.font;
      g.fillStyle = '#111';
      g.textAlign = 'center';
      g.textBaseline = 'top';
      if (lines.some((l) => RTL.test(l))) g.direction = 'rtl';
      lines.forEach((l, i) => g.fillText(l, W / 2, pad + i * fs * 1.2));
      return c;
    }
    const c = canvasOf(W, H);
    const g = c.getContext('2d');
    g.drawImage(src, 0, 0, W, H);
    g.font = `900 ${fs}px ${MEME_FONT}`;
    g.textAlign = 'center';
    g.lineJoin = 'round';
    g.lineWidth = Math.max(2, fs / 7);
    g.strokeStyle = '#000';
    g.fillStyle = '#fff';
    const pad = Math.round(fs * 0.35);
    const put = (lines, y) => lines.forEach((l, i) => {
      g.direction = RTL.test(l) ? 'rtl' : 'ltr';
      g.strokeText(l, W / 2, y + i * fs * 1.05);
      g.fillText(l, W / 2, y + i * fs * 1.05);
    });
    g.textBaseline = 'top';
    if (top) put(wrap(g, top, W - pad * 2), pad);
    if (bottom) {
      const lines = wrap(g, bottom, W - pad * 2);
      put(lines, H - pad - fs - (lines.length - 1) * fs * 1.05);
    }
    return c;
  }
  function mountMeme(pane) {
    let file = null, bmp = null;
    pane.innerHTML = `<p class="muted small" data-k="about"></p>
      <div class="s18-row">${btn('pick', t('Choose a photo'))}<span class="small" data-k="n"></span></div>
      <input class="s18-in" data-p="top" maxlength="200">
      <div style="height:6px"></div>
      <input class="s18-in" data-p="bottom" maxlength="200">
      <div class="s18-row"><label><span data-k="llook"></span><select data-p="look"><option value="classic"></option><option value="caption"></option></select></label>
        <label><input type="checkbox" data-p="caps" checked><span data-k="lcaps"></span></label></div>
      <div class="s18-row"><span data-k="lsize"></span><input type="range" data-p="size" min="5" max="20" value="10"></div>
      <div class="s18-stage" hidden><canvas></canvas></div>
      <div class="s18-row">${btn('go', t('Save the meme'), 'btn')}</div>`;
    $('[data-k=about]', pane).textContent = t('Put words on the top and bottom of a photo, or a white caption above it, and save it as a picture. Any language works.');
    $('[data-p=top]', pane).placeholder = t('Top text');
    $('[data-p=bottom]', pane).placeholder = t('Bottom text');
    $('[data-k=llook]', pane).textContent = t('Look');
    $('[data-k=lcaps]', pane).textContent = t('Capital letters');
    $('[data-k=lsize]', pane).textContent = t('Text size');
    const look = $('[data-p=look]', pane);
    look.options[0].textContent = t('Classic (white letters, black edge)');
    look.options[1].textContent = t('Caption above the photo');
    const p = (k) => $(`[data-p=${k}]`, pane);
    const opts = () => ({ top: p('top').value, bottom: p('bottom').value, look: look.value, caps: p('caps').checked, size: Number(p('size').value) / 100 });
    const stage = $('.s18-stage', pane), view = $('canvas', stage);
    let raf = 0;
    const preview = () => {
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(() => {
        if (!bmp) return;
        const c = drawMeme(bmp, opts());
        const s = Math.min(1, 900 / c.width);
        view.width = Math.round(c.width * s); view.height = Math.round(c.height * s);
        view.getContext('2d').drawImage(c, 0, 0, view.width, view.height);
      });
    };
    const paint = () => {
      $('[data-k=n]', pane).textContent = file ? `${file.name} · ${size(file.size)}` : '';
      stage.hidden = !bmp;
      $('[data-s18=go]', pane).disabled = api.busy() || !bmp || !(p('top').value.trim() || p('bottom').value.trim());
    };
    const set = async (fs) => {
      const f = fs.find((x) => /^image\//.test(x.type) || /\.(jpe?g|png|webp|gif|bmp|avif)$/i.test(x.name));
      if (!f) return;
      file = f;
      bmp = await bitmapOf(f).catch((err) => { api.say(err.message); return null; });
      paint(); preview();
    };
    pane.addEventListener('input', () => { paint(); preview(); });
    pane.addEventListener('change', () => { paint(); preview(); });
    on(pane, {
      pick: () => api.pick('image/*', set),
      go: () => job('ftmeme', async () => {
        const c = drawMeme(bmp, opts());
        const b = await blobOf(c, 'image/jpeg', 0.92);
        return fileOf(b, `${baseName(file.name)} meme.jpg`, `${c.width} × ${c.height} · ${size(b.size)}`);
      }),
    });
    return { paint, set, opts, canvas: () => (bmp ? drawMeme(bmp, opts()) : null) };
  }

  // ======================================================================================
  // Signature maker
  // ======================================================================================
  const INKS = ['#111111', '#1a2f8a', '#0b57d0'];
  const SIG_FONTS = ['"Segoe Script", "Snell Roundhand", "Brush Script MT", "Apple Chancery", cursive',
    '"Lucida Handwriting", "Bradley Hand", "Segoe Print", cursive',
    '"Brush Script MT", "Savoye LET", "Zapfino", "Segoe Script", cursive',
    'Georgia, "Times New Roman", serif'];
  // The part of a canvas that has ink in it (with a small edge), as a new canvas; null when it is empty
  function trimmed(c, edge = 12) {
    const g = c.getContext('2d', { willReadFrequently: true });
    const { data, width: W, height: H } = g.getImageData(0, 0, c.width, c.height);
    let x0 = W, y0 = H, x1 = -1, y1 = -1;
    for (let y = 0; y < H; y++) {
      for (let x = 0; x < W; x++) {
        if (data[(y * W + x) * 4 + 3] > 8) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
      }
    }
    if (x1 < 0) return null;
    x0 = Math.max(0, x0 - edge); y0 = Math.max(0, y0 - edge); x1 = Math.min(W - 1, x1 + edge); y1 = Math.min(H - 1, y1 + edge);
    const out = canvasOf(x1 - x0 + 1, y1 - y0 + 1);
    out.getContext('2d').drawImage(c, x0, y0, out.width, out.height, 0, 0, out.width, out.height);
    return out;
  }
  // A typed name in a handwriting font on a see-through canvas
  function typedSignature(name, font = 0, ink = INKS[0]) {
    const fs = 120;
    const meas = canvasOf(10, 10).getContext('2d');
    meas.font = `${font === 3 ? 'italic ' : ''}${fs}px ${SIG_FONTS[font] || SIG_FONTS[0]}`;
    const w = Math.ceil(meas.measureText(name).width) + 80;
    const c = canvasOf(Math.min(4000, w), fs * 2);
    const g = c.getContext('2d');
    g.font = meas.font;
    g.fillStyle = ink;
    g.textBaseline = 'middle';
    if (RTL.test(name)) { g.direction = 'rtl'; g.textAlign = 'right'; g.fillText(name, c.width - 40, fs); } else g.fillText(name, 40, fs);
    return c;
  }
  function mountSig(pane) {
    let mode = 'draw', ink = INKS[0], strokes = [], cur = null, width = 3;
    pane.innerHTML = `<p class="muted small" data-k="about"></p>
      <div class="s18-row"><label><span data-k="lmode"></span><select data-p="mode"><option value="draw"></option><option value="type"></option></select></label>
        <div class="s18-ink">${INKS.map((c, i) => `<button type="button" data-ink="${i}" style="background:${c}" aria-pressed="${i ? 'false' : 'true'}"></button>`).join('')}</div></div>
      <div data-k="draw"><canvas class="s18-pad"></canvas>
        <div class="s18-row"><span data-k="lpen"></span><input type="range" data-p="pen" min="1" max="8" value="3">${btn('undo', t('Undo'))}${btn('clear', t('Clear'))}</div></div>
      <div data-k="type" hidden><input class="s18-in" data-p="name" maxlength="60">
        <div class="s18-row"><label><span data-k="lfont"></span><select data-p="font"><option value="0">1</option><option value="1">2</option><option value="2">3</option><option value="3">4</option></select></label></div>
        <div class="s18-stage"><canvas></canvas></div></div>
      <div class="s18-row">${btn('go', t('Save the signature'), 'btn')}</div>`;
    $('[data-k=about]', pane).textContent = t('Draw your signature with a finger, pen or mouse, or type your name in a handwriting font. It is saved as a see-through PNG you can put on PDFs and documents.');
    $('[data-k=lmode]', pane).textContent = t('How');
    $('[data-k=lpen]', pane).textContent = t('Pen size');
    $('[data-k=lfont]', pane).textContent = t('Font');
    $('[data-p=name]', pane).placeholder = t('Your name');
    const modeSel = $('[data-p=mode]', pane);
    modeSel.options[0].textContent = t('Draw it');
    modeSel.options[1].textContent = t('Type it');
    const pad = $('.s18-pad', pane);
    const fit = () => {
      const r = pad.getBoundingClientRect();
      if (!r.width) return;
      const k = Math.min(3, window.devicePixelRatio || 1);
      const W = Math.round(r.width * k), H = Math.round(r.height * k);
      if (pad.width !== W || pad.height !== H) { pad.width = W; pad.height = H; redraw(); }
    };
    const line = (g, pts, k) => {
      if (!pts.length) return;
      g.strokeStyle = pts.ink; g.fillStyle = pts.ink;
      g.lineWidth = pts.w * k; g.lineCap = 'round'; g.lineJoin = 'round';
      if (pts.length === 1) { g.beginPath(); g.arc(pts[0][0] * k, pts[0][1] * k, pts.w * k / 2, 0, 7); g.fill(); return; }
      g.beginPath();
      g.moveTo(pts[0][0] * k, pts[0][1] * k);
      for (let i = 1; i < pts.length - 1; i++) {
        const mx = (pts[i][0] + pts[i + 1][0]) / 2, my = (pts[i][1] + pts[i + 1][1]) / 2;
        g.quadraticCurveTo(pts[i][0] * k, pts[i][1] * k, mx * k, my * k);
      }
      const l = pts[pts.length - 1];
      g.lineTo(l[0] * k, l[1] * k);
      g.stroke();
    };
    function redraw() {
      const g = pad.getContext('2d');
      g.clearRect(0, 0, pad.width, pad.height);
      const k = pad.width / (pad.getBoundingClientRect().width || pad.width);
      for (const s of strokes) line(g, s, k);
    }
    const at = (e) => { const r = pad.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
    pad.addEventListener('pointerdown', (e) => {
      fit();
      pad.setPointerCapture?.(e.pointerId);
      cur = Object.assign([at(e)], { ink, w: width });
      strokes.push(cur);
      redraw(); paint();
    });
    pad.addEventListener('pointermove', (e) => { if (!cur) return; cur.push(at(e)); redraw(); });
    const end = () => { cur = null; paint(); };
    pad.addEventListener('pointerup', end);
    pad.addEventListener('pointercancel', end);
    const typed = () => typedSignature($('[data-p=name]', pane).value.trim(), Number($('[data-p=font]', pane).value), ink);
    const preview = () => {
      const view = $('[data-k=type] canvas', pane);
      if (!$('[data-p=name]', pane).value.trim()) { view.width = 1; view.height = 1; return; }
      const c = typed();
      const s = Math.min(1, 700 / c.width);
      view.width = Math.round(c.width * s); view.height = Math.round(c.height * s);
      view.getContext('2d').drawImage(c, 0, 0, view.width, view.height);
    };
    // The signature as a trimmed see-through canvas (drawn at 3x the pad's size on screen, for sharp edges)
    const make = () => {
      if (mode === 'type') return $('[data-p=name]', pane).value.trim() ? trimmed(typed()) : null;
      const r = pad.getBoundingClientRect();
      const k = 3;
      const c = canvasOf((r.width || 600) * k, (r.height || 200) * k);
      const g = c.getContext('2d');
      for (const s of strokes) line(g, s, k);
      return trimmed(c, 18);
    };
    const paint = () => {
      $('[data-k=draw]', pane).hidden = mode !== 'draw';
      $('[data-k=type]', pane).hidden = mode !== 'type';
      $('[data-s18=go]', pane).disabled = api.busy() || (mode === 'draw' ? !strokes.length : !$('[data-p=name]', pane).value.trim());
      $('[data-s18=undo]', pane).disabled = !strokes.length;
    };
    pane.addEventListener('input', (e) => {
      if (e.target.dataset.p === 'pen') width = Number(e.target.value);
      if (e.target.dataset.p === 'name' || e.target.dataset.p === 'font') preview();
      paint();
    });
    pane.addEventListener('change', (e) => {
      if (e.target.dataset.p === 'mode') { mode = e.target.value; paint(); requestAnimationFrame(() => { fit(); preview(); }); }
      if (e.target.dataset.p === 'font') preview();
    });
    pane.addEventListener('click', (e) => {
      const b = e.target.closest('[data-ink]');
      if (!b) return;
      ink = INKS[Number(b.dataset.ink)];
      for (const x of pane.querySelectorAll('[data-ink]')) x.setAttribute('aria-pressed', String(x === b));
      for (const s of strokes) s.ink = ink;
      redraw(); preview();
    });
    addEventListener('resize', () => { if (!pane.hidden) fit(); });
    requestAnimationFrame(fit);
    on(pane, {
      undo: () => { strokes.pop(); redraw(); paint(); },
      clear: () => { strokes = []; redraw(); paint(); },
      go: () => job('ftsig', async () => {
        const c = make();
        if (!c) throw mine(t('Draw your signature first'));
        const b = await blobOf(c, 'image/png');
        return fileOf(b, 'signature.png', `${c.width} × ${c.height} · ${size(b.size)}`);
      }),
    });
    // For tests: strokes in pad points
    return { paint, make, draw: (list) => { fit(); strokes = list.map((pts) => Object.assign(pts.map((q) => q.slice()), { ink, w: width })); redraw(); paint(); } };
  }

  // ======================================================================================
  // Images from a PDF
  // ======================================================================================
  async function pdfjs() {
    await loadScript(PDFJS);
    const lib = window.pdfjsLib;
    if (!lib) throw mine(t('Something went wrong. Try again.'));
    lib.GlobalWorkerOptions.workerSrc = PDF_WORKER;
    return lib;
  }
  const objOf = (page, id) => new Promise((resolve) => {
    const store = /^g_/.test(id) ? page.commonObjs : page.objs;
    const timer = setTimeout(() => resolve(null), 15000);
    try { store.get(id, (o) => { clearTimeout(timer); resolve(o); }); } catch { clearTimeout(timer); resolve(null); }
  });
  // A pdf.js image object as a canvas (and whether it has see-through parts)
  function canvasOfImage(img) {
    if (!img || !img.width || !img.height) return null;
    const c = canvasOf(img.width, img.height);
    const g = c.getContext('2d');
    if (img.bitmap) {
      g.drawImage(img.bitmap, 0, 0);
      const d = g.getImageData(0, 0, c.width, c.height).data;
      let alpha = false;
      for (let i = 3; i < d.length; i += 16) if (d[i] < 250) { alpha = true; break; }
      return { c, alpha };
    }
    if (!img.data) return null;
    const out = g.createImageData(img.width, img.height), d = out.data, s = img.data, n = img.width * img.height;
    let alpha = false;
    if (img.kind === 3) { d.set(s.subarray(0, d.length)); for (let i = 3; i < d.length; i += 4) if (d[i] < 250) { alpha = true; break; } } else if (img.kind === 2) {
      for (let i = 0, j = 0; i < n; i++, j += 3) { d[i * 4] = s[j]; d[i * 4 + 1] = s[j + 1]; d[i * 4 + 2] = s[j + 2]; d[i * 4 + 3] = 255; }
    } else if (img.kind === 1) {
      const row = (img.width + 7) >> 3;
      for (let y = 0; y < img.height; y++) {
        for (let x = 0; x < img.width; x++) {
          const v = (s[y * row + (x >> 3)] >> (7 - (x & 7))) & 1 ? 255 : 0;
          const k = (y * img.width + x) * 4;
          d[k] = d[k + 1] = d[k + 2] = v; d[k + 3] = 255;
        }
      }
    } else return null;
    g.putImageData(out, 0, 0);
    return { c, alpha };
  }
  // Every picture in a PDF: [{ page, c, alpha }], repeats (the same picture on many pages) once. min: smallest side in px
  async function pdfImages(file, { min = 48, onStep = () => {} } = {}) {
    const lib = await pdfjs();
    let doc;
    try { doc = await lib.getDocument({ data: new Uint8Array(await file.arrayBuffer()), isEvalSupported: false }).promise; } catch (err) {
      throw mine(/password/i.test(err?.name || err?.message || '') ? t('This PDF is locked with a password. Unlock it first (Lock or unlock a PDF).') : t('This PDF could not be opened.'));
    }
    const OPS = lib.OPS;
    const kinds = new Set([OPS.paintImageXObject, OPS.paintInlineImageXObject, OPS.paintJpegXObject, OPS.paintImageXObjectRepeat].filter((x) => x != null));
    const seen = new Set(), out = [];
    for (let p = 1; p <= doc.numPages; p++) {
      onStep(p, doc.numPages);
      const page = await doc.getPage(p);
      const ops = await page.getOperatorList();
      for (let i = 0; i < ops.fnArray.length; i++) {
        if (!kinds.has(ops.fnArray[i])) continue;
        const arg = ops.argsArray[i][0];
        let img = null, key = null;
        if (typeof arg === 'string') {
          key = arg.startsWith('g_') ? arg : `${p}:${arg}`;
          if (seen.has(key)) continue;
          img = await objOf(page, arg);
        } else img = arg;
        const got = canvasOfImage(img);
        if (!got || Math.min(got.c.width, got.c.height) < min) continue;
        // Same size and same middle row of pixels = the same picture again
        const g = got.c.getContext('2d', { willReadFrequently: true });
        const mid = g.getImageData(0, got.c.height >> 1, got.c.width, 1).data;
        let h = 0;
        for (let j = 0; j < mid.length; j += 7) h = (h * 31 + mid[j]) >>> 0;
        const sig = `${got.c.width}x${got.c.height}:${h}`;
        if (seen.has(sig)) continue;
        seen.add(sig);
        if (key) seen.add(key);
        out.push({ page: p, ...got });
      }
      page.cleanup?.();
      await tick();
    }
    doc.destroy?.();
    return out;
  }
  function mountPdfImg(pane) {
    let file = null;
    pane.innerHTML = `<p class="muted small" data-k="about"></p>
      <div class="s18-row">${btn('pick', t('Choose a PDF'))}<span class="small" data-k="n"></span></div>
      <div class="s18-row"><label><input type="checkbox" data-p="small"><span data-k="lsmall"></span></label></div>
      <div class="s18-row">${btn('go', t('Save the images'), 'btn')}</div>`;
    $('[data-k=about]', pane).textContent = t('Save every photo and picture inside a PDF as its own file, in its own size and quality (not a picture of the page).');
    $('[data-k=lsmall]', pane).textContent = t('Also small pictures (icons, logos)');
    const paint = () => {
      $('[data-k=n]', pane).textContent = file ? `${file.name} · ${size(file.size)}` : '';
      $('[data-s18=go]', pane).disabled = api.busy() || !file;
    };
    const set = (fs) => { file = fs.find((f) => f.type === 'application/pdf' || /\.pdf$/i.test(f.name)) || file; paint(); };
    on(pane, {
      pick: () => api.pick('application/pdf,.pdf', set),
      go: () => job('ftpdfimg', async () => {
        const list = await pdfImages(file, { min: $('[data-p=small]', pane).checked ? 8 : 48, onStep: (p, n) => api.say(t('Page {p} of {n}…', { p, n })) });
        if (!list.length) throw mine(t('No pictures were found in this PDF. It may be text only, or scanned pages: PDF to pictures saves whole pages.'));
        const base = baseName(file.name), files = [];
        const count = {};
        for (const it of list) {
          count[it.page] = (count[it.page] || 0) + 1;
          const png = it.alpha || it.c.width * it.c.height < 160000;
          const b = await blobOf(it.c, png ? 'image/png' : 'image/jpeg', 0.93);
          files.push(fileOf(b, `${base} p${it.page}-${count[it.page]}.${png ? 'png' : 'jpg'}`, `${it.c.width} × ${it.c.height} · ${size(b.size)}`));
        }
        return { files, say: t('{n} pictures found', { n: files.length }) };
      }),
    });
    return { paint, set };
  }

  // ======================================================================================
  // Photo info (EXIF) and Remove all the info
  // ======================================================================================
  // The TIFF block (EXIF) in a photo: JPEG APP1, HEIC, WebP, PNG eXIf or TIFF/DNG, found by its header
  function tiffOf(u8) {
    const n = Math.min(u8.length, 4 * 1024 * 1024);
    const isTiff = (i) => (u8[i] === 0x49 && u8[i + 1] === 0x49 && u8[i + 2] === 0x2a && u8[i + 3] === 0) || (u8[i] === 0x4d && u8[i + 1] === 0x4d && u8[i + 2] === 0 && u8[i + 3] === 0x2a);
    if (isTiff(0)) return 0;
    for (let i = 0; i < n - 10; i++) {
      // "Exif\0\0" then the TIFF header
      if (u8[i] === 0x45 && u8[i + 1] === 0x78 && u8[i + 2] === 0x69 && u8[i + 3] === 0x66 && u8[i + 4] === 0 && u8[i + 5] === 0 && isTiff(i + 6)) return i + 6;
      // PNG eXIf / WebP EXIF chunk: the TIFF header straight after the 4-byte size
      if (((u8[i] === 0x65 && u8[i + 1] === 0x58 && u8[i + 2] === 0x49 && u8[i + 3] === 0x66) || (u8[i] === 0x45 && u8[i + 1] === 0x58 && u8[i + 2] === 0x49 && u8[i + 3] === 0x46)) && isTiff(i + 4)) return i + 4;
    }
    return -1;
  }
  const TAGS = { 0x010f: 'make', 0x0110: 'model', 0x0112: 'orientation', 0x0131: 'software', 0x0132: 'changed', 0x013b: 'artist', 0x8298: 'copyright',
    0x829a: 'exposure', 0x829d: 'fnumber', 0x8827: 'iso', 0x9003: 'taken', 0x920a: 'focal', 0xa434: 'lens', 0x9209: 'flash', 0xa002: 'pw', 0xa003: 'ph', 0xa405: 'focal35', 0xa433: 'lensMake' };
  // Tags of a photo as { make, model, taken, exposure, fnumber, iso, focal, lens, lat, lon, alt, ... }
  function readExif(u8) {
    const at = tiffOf(u8);
    if (at < 0) return null;
    const dv = new DataView(u8.buffer, u8.byteOffset + at, Math.min(u8.length - at, 1024 * 1024));
    const le = dv.getUint8(0) === 0x49;
    const u16 = (o) => dv.getUint16(o, le), u32 = (o) => dv.getUint32(o, le), s32 = (o) => dv.getInt32(o, le);
    const SIZE = { 1: 1, 2: 1, 3: 2, 4: 4, 5: 8, 7: 1, 9: 4, 10: 8 };
    const out = {};
    const val = (type, count, off) => {
      const bytes = (SIZE[type] || 1) * count;
      const p = bytes <= 4 ? off : u32(off);
      if (p + bytes > dv.byteLength) return null;
      if (type === 2) { let s = ''; for (let i = 0; i < count; i++) { const c = dv.getUint8(p + i); if (!c) break; s += String.fromCharCode(c); } return s.trim(); }
      const one = (i) => {
        if (type === 3) return u16(p + i * 2);
        if (type === 4) return u32(p + i * 4);
        if (type === 9) return s32(p + i * 4);
        if (type === 5) { const d = u32(p + i * 8 + 4); return d ? u32(p + i * 8) / d : 0; }
        if (type === 10) { const d = s32(p + i * 8 + 4); return d ? s32(p + i * 8) / d : 0; }
        return dv.getUint8(p + i);
      };
      if (count === 1) return one(0);
      return Array.from({ length: Math.min(count, 16) }, (_, i) => one(i));
    };
    const ifd = (off, names, into) => {
      if (!off || off + 2 > dv.byteLength) return {};
      const ptr = {};
      const n = u16(off);
      for (let i = 0; i < n && off + 2 + i * 12 + 12 <= dv.byteLength; i++) {
        const e = off + 2 + i * 12;
        const tag = u16(e), type = u16(e + 2), count = u32(e + 4);
        if (tag === 0x8769 || tag === 0x8825) { ptr[tag] = u32(e + 8); continue; }
        const name = names[tag];
        if (!name) continue;
        try { const v = val(type, count, e + 8); if (v != null && v !== '') into[name] = v; } catch {}
      }
      return ptr;
    };
    const p0 = ifd(u32(4), TAGS, out);
    if (p0[0x8769]) ifd(p0[0x8769], TAGS, out);
    if (p0[0x8825]) {
      const g = {};
      ifd(p0[0x8825], { 1: 'latRef', 2: 'lat', 3: 'lonRef', 4: 'lon', 6: 'alt', 5: 'altRef' }, g);
      const deg = (a) => (Array.isArray(a) ? a[0] + (a[1] || 0) / 60 + (a[2] || 0) / 3600 : Number(a));
      if (g.lat != null && g.lon != null) {
        const lat = deg(g.lat) * (/S/i.test(g.latRef) ? -1 : 1), lon = deg(g.lon) * (/W/i.test(g.lonRef) ? -1 : 1);
        if (isFinite(lat) && isFinite(lon) && (lat || lon)) { out.lat = lat; out.lon = lon; }
      }
      if (typeof g.alt === 'number') out.alt = g.alt * (g.altRef === 1 ? -1 : 1);
    }
    return out;
  }
  const exifDate = (s) => {
    const m = /^(\d{4}):(\d\d):(\d\d)[ T](\d\d):(\d\d)(?::(\d\d))?/.exec(String(s || ''));
    if (!m) return s || '';
    const d = new Date(+m[1], m[2] - 1, +m[3], +m[4], +m[5], +(m[6] || 0));
    try { return d.toLocaleString((window.I18N && I18N.lang) || undefined, { dateStyle: 'medium', timeStyle: 'short' }); } catch { return d.toLocaleString(); }
  };
  // Rows to show: [[label, value, link?]]
  function infoRows(file, ex, dims) {
    const rows = [[t('File'), `${file.name} · ${size(file.size)}`]];
    if (dims) rows.push([t('Size in pixels'), `${dims[0]} × ${dims[1]} (${(dims[0] * dims[1] / 1e6).toFixed(1)} MP)`]);
    if (!ex) return rows;
    const cam = [ex.make, ex.model && ex.make && String(ex.model).startsWith(ex.make) ? String(ex.model).slice(ex.make.length).trim() : ex.model].filter(Boolean).join(' ');
    if (cam) rows.push([t('Camera'), cam]);
    if (ex.lens) rows.push([t('Lens'), [ex.lensMake, ex.lens].filter(Boolean).join(' ')]);
    if (ex.taken || ex.changed) rows.push([t('Taken'), exifDate(ex.taken || ex.changed)]);
    const shot = [];
    if (ex.exposure) shot.push(ex.exposure >= 1 ? `${+ex.exposure.toFixed(1)} s` : `1/${Math.round(1 / ex.exposure)} s`);
    if (ex.fnumber) shot.push(`f/${+ex.fnumber.toFixed(1)}`);
    if (ex.iso) shot.push(`ISO ${Array.isArray(ex.iso) ? ex.iso[0] : ex.iso}`);
    if (ex.focal) shot.push(`${+ex.focal.toFixed(1)} mm${ex.focal35 ? ` (${ex.focal35} mm)` : ''}`);
    if (shot.length) rows.push([t('Exposure'), shot.join(' · ')]);
    if (typeof ex.flash === 'number') rows.push([t('Flash'), ex.flash & 1 ? t('Yes') : t('No')]);
    if (ex.software) rows.push([t('Made with'), ex.software]);
    if (ex.artist) rows.push([t('Author'), ex.artist]);
    if (ex.copyright) rows.push([t('Copyright'), ex.copyright]);
    if (ex.lat != null) {
      const where = `${ex.lat.toFixed(5)}, ${ex.lon.toFixed(5)}${ex.alt != null ? ` · ${Math.round(ex.alt)} m` : ''}`;
      rows.push([t('Place'), where, `https://www.openstreetmap.org/?mlat=${ex.lat.toFixed(6)}&mlon=${ex.lon.toFixed(6)}#map=16/${ex.lat.toFixed(6)}/${ex.lon.toFixed(6)}`]);
    }
    return rows;
  }
  // JPEG without APP1 (EXIF, XMP), APP13 (IPTC) and comments; the colour profile (APP2) and the pixels stay
  function stripJpeg(u8) {
    if (u8[0] !== 0xff || u8[1] !== 0xd8) return null;
    const parts = [u8.subarray(0, 2)];
    let i = 2;
    while (i + 4 <= u8.length) {
      if (u8[i] !== 0xff) return null;
      const m = u8[i + 1];
      if (m === 0xd9 || m === 0xda) { parts.push(u8.subarray(i)); break; }
      if (m === 0xff) { i++; continue; }
      if ((m >= 0xd0 && m <= 0xd7) || m === 0x01) { parts.push(u8.subarray(i, i + 2)); i += 2; continue; }
      const len = (u8[i + 2] << 8) | u8[i + 3];
      if (m !== 0xe1 && m !== 0xed && m !== 0xfe) parts.push(u8.subarray(i, i + 2 + len));
      i += 2 + len;
    }
    return new Blob(parts, { type: 'image/jpeg' });
  }
  function stripPng(u8) {
    if (u8[0] !== 0x89 || u8[1] !== 0x50) return null;
    const dv = new DataView(u8.buffer, u8.byteOffset, u8.length);
    const parts = [u8.subarray(0, 8)];
    let i = 8;
    while (i + 12 <= u8.length) {
      const len = dv.getUint32(i);
      const type = String.fromCharCode(u8[i + 4], u8[i + 5], u8[i + 6], u8[i + 7]);
      if (!['tEXt', 'iTXt', 'zTXt', 'eXIf', 'tIME'].includes(type)) parts.push(u8.subarray(i, i + 12 + len));
      i += 12 + len;
      if (type === 'IEND') break;
    }
    return new Blob(parts, { type: 'image/png' });
  }
  function stripWebp(u8) {
    const str = (i) => String.fromCharCode(u8[i], u8[i + 1], u8[i + 2], u8[i + 3]);
    if (str(0) !== 'RIFF' || str(8) !== 'WEBP') return null;
    const dv = new DataView(u8.buffer, u8.byteOffset, u8.length);
    const chunks = [];
    let i = 12;
    while (i + 8 <= u8.length) {
      const type = str(i), len = dv.getUint32(i + 4, true);
      const whole = u8.slice(i, Math.min(u8.length, i + 8 + len + (len & 1)));
      if (type === 'VP8X') whole[8] &= ~0x0c; // no EXIF, no XMP
      if (type !== 'EXIF' && type !== 'XMP ') chunks.push(whole);
      i += 8 + len + (len & 1);
    }
    const body = chunks.reduce((n, c) => n + c.length, 4);
    const head = new Uint8Array(12);
    head.set([0x52, 0x49, 0x46, 0x46]);
    new DataView(head.buffer).setUint32(4, body, true);
    head.set([0x57, 0x45, 0x42, 0x50], 8);
    return new Blob([head, ...chunks], { type: 'image/webp' });
  }
  // A photo without its info. A JPEG turned by its EXIF is drawn again upright (else it would show sideways).
  async function stripInfo(file) {
    const u8 = new Uint8Array(await file.arrayBuffer());
    const ex = readExif(u8);
    const turned = ex && ex.orientation > 1;
    let out = null;
    if (!turned) out = stripJpeg(u8) || stripPng(u8) || stripWebp(u8);
    if (!out) {
      const bmp = await bitmapOf(file);
      const c = canvasOf(bmp.width, bmp.height);
      c.getContext('2d').drawImage(bmp, 0, 0);
      const png = /png$/i.test(file.type) || /\.png$/i.test(file.name);
      out = await blobOf(c, png ? 'image/png' : 'image/jpeg', 0.95);
    }
    const ext = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' }[out.type] || 'jpg';
    return new File([out], `${baseName(file.name)} no info.${ext}`, { type: out.type });
  }
  function mountExif(pane) {
    let files = [], at = 0, info = null;
    pane.innerHTML = `<p class="muted small" data-k="about"></p>
      <div class="s18-row">${btn('pick', t('Choose photos'))}<select data-p="which" hidden></select></div>
      <table class="s18-info" hidden><tbody></tbody></table>
      <p class="small" data-k="none" hidden></p>
      <div class="s18-row">${btn('go', t('Remove all the info'), 'btn')}</div>`;
    $('[data-k=about]', pane).textContent = t('See what a photo says about itself: the camera, lens, date and time, exposure and the place it was taken, on a map. Remove all the info makes copies without it; JPEG, PNG and WebP keep every pixel.');
    $('[data-k=none]', pane).textContent = t('This photo has no camera info (photos from chat apps and screenshots often have none).');
    const show = async () => {
      const f = files[at];
      if (!f) { info = null; paint(); return; }
      const u8 = new Uint8Array(await f.slice(0, 8 * 1024 * 1024).arrayBuffer());
      const ex = readExif(u8);
      let dims = null;
      try { const b = await createImageBitmap(f); dims = [b.width, b.height]; b.close?.(); } catch {}
      if (ex?.pw && ex?.ph && !dims) dims = [ex.pw, ex.ph];
      info = { ex, rows: infoRows(f, ex, dims) };
      paint();
    };
    const paint = () => {
      const tb = $('.s18-info tbody', pane);
      $('.s18-info', pane).hidden = !info;
      tb.textContent = '';
      for (const [k, v, link] of info?.rows || []) {
        const tr = document.createElement('tr');
        const th = document.createElement('th'); th.textContent = k;
        const td = document.createElement('td');
        if (link) {
          td.textContent = v + ' ';
          const a = Object.assign(document.createElement('a'), { href: link, target: '_blank', rel: 'noopener noreferrer', textContent: t('Show on a map') });
          td.appendChild(a);
        } else td.textContent = v;
        tr.append(th, td);
        tb.appendChild(tr);
      }
      const ex = info?.ex;
      $('[data-k=none]', pane).hidden = !info || !!(ex && Object.keys(ex).some((k) => !['orientation', 'pw', 'ph'].includes(k)));
      const sel = $('[data-p=which]', pane);
      sel.hidden = files.length < 2;
      $('[data-s18=go]', pane).disabled = api.busy() || !files.length;
      $('[data-s18=go]', pane).textContent = files.length > 1 ? t('Remove all the info from {n} photos', { n: files.length }) : t('Remove all the info');
    };
    const set = (fs) => {
      const pics = fs.filter((f) => /^image\//.test(f.type) || /\.(jpe?g|png|webp|heic|heif|tiff?|dng|avif)$/i.test(f.name));
      if (!pics.length) return;
      files = pics.slice(0, 200); at = 0;
      const sel = $('[data-p=which]', pane);
      sel.textContent = '';
      files.forEach((f, i) => sel.append(Object.assign(document.createElement('option'), { value: String(i), textContent: f.name })));
      show();
    };
    pane.addEventListener('change', (e) => { if (e.target.dataset.p === 'which') { at = Number(e.target.value); show(); } });
    on(pane, {
      // No "image/*" here: iPhone photos must reach the tool as they are (HEIC), not turned into JPG without their info
      pick: () => api.pick('.jpg,.jpeg,.png,.webp,.heic,.heif,.tif,.tiff,.dng,.avif', set),
      go: () => job('ftexif', async () => {
        const out = [];
        for (const f of files) {
          try { const c = await stripInfo(f); c.note = `${size(c.size)} · ${t('No info left')}`; out.push(c); } catch { api.say(t('{name} could not be opened.', { name: f.name })); }
          await tick();
        }
        if (!out.length) throw mine(t('This picture could not be opened.'));
        return out;
      }),
    });
    return { paint, set, info: () => info };
  }

  // ======================================================================================
  // Barcode maker
  // ======================================================================================
  // Code 128 bar and space widths of the values 0..106 (106 = stop, 7 widths)
  const C128 = ('212222 222122 222221 121223 121322 131222 122213 122312 132212 221213 221312 231212 112232 122132 122231 113222 123122 123221 223211 221132 221231 213212 223112 312131 311222 321122 321221 312212 322112 322211 212123 212321 232121 111323 131123 131321 112313 132113 132311 211313 231113 231311 112133 112331 132131 113123 113321 133121 313121 211331 231131 213113 213311 213131 311123 311321 331121 312113 312311 332111 314111 221411 431111 111224 111422 121124 121421 141122 141221 112214 112412 122114 122411 142112 142211 241211 221114 413111 241112 134111 111242 121142 121241 114212 124112 124211 411212 421112 421211 212141 214121 412121 111143 111341 131141 114113 114311 411113 411311 113141 114131 311141 411131 211412 211214 211232 2331112').split(' ');
  // The values of a Code 128 text: code C for runs of digits, code B for the rest
  function code128Values(text) {
    const s = String(text);
    if (!s.length) throw mine(t('Write what the barcode should say'));
    for (const ch of s) { const c = ch.charCodeAt(0); if (c < 32 || c > 126) throw mine(t('Code 128 takes letters, numbers and signs on a keyboard (no accents or emoji).')); }
    const vals = [];
    let set = null, i = 0;
    const digitsAt = (k) => { let n = 0; while (k + n < s.length && /\d/.test(s[k + n])) n++; return n; };
    while (i < s.length) {
      const run = digitsAt(i);
      const useC = run >= 4 && (i === 0 || i + run === s.length || run >= 6);
      if (useC) {
        const even = run - (run % 2);
        if (set !== 'C') { vals.push(set ? 99 : 105); set = 'C'; }
        for (let k = 0; k < even; k += 2) vals.push(Number(s.slice(i + k, i + k + 2)));
        i += even;
        continue;
      }
      if (set !== 'B') { vals.push(set ? 100 : 104); set = 'B'; }
      vals.push(s.charCodeAt(i) - 32);
      i++;
    }
    let sum = vals[0];
    for (let k = 1; k < vals.length; k++) sum += vals[k] * k;
    vals.push(sum % 103, 106);
    return vals;
  }
  // Modules as a string of 1 (bar) and 0 (space)
  function code128Bits(text) {
    return code128Values(text).map((v) => [...C128[v]].map((w, i) => (i % 2 ? '0' : '1').repeat(Number(w))).join('')).join('');
  }
  const EAN_L = ['0001101', '0011001', '0010011', '0111101', '0100011', '0110001', '0101111', '0111011', '0110111', '0001011'];
  const EAN_R = EAN_L.map((p) => [...p].map((b) => (b === '1' ? '0' : '1')).join(''));
  const EAN_G = EAN_R.map((p) => [...p].reverse().join(''));
  const EAN_PAR = ['LLLLLL', 'LLGLGG', 'LLGGLG', 'LLGGGL', 'LGLLGG', 'LGGLLG', 'LGGGLL', 'LGLGLG', 'LGLGGL', 'LGGLGL'];
  // The check digit of EAN/UPC digits (without it): weights 3,1,3… from the right
  const eanCheck = (d) => { let s = 0; [...d].reverse().forEach((c, i) => { s += Number(c) * (i % 2 ? 1 : 3); }); return String((10 - (s % 10)) % 10); };
  function eanDigits(text, len) {
    const d = String(text).replace(/[\s-]/g, '');
    if (!/^\d+$/.test(d) || (d.length !== len - 1 && d.length !== len)) throw mine(t('{kind} needs {n} numbers (or {m} without the last check number).', { kind: len === 13 ? 'EAN-13' : len === 12 ? 'UPC-A' : 'EAN-8', n: len, m: len - 1 }));
    if (d.length === len) {
      if (eanCheck(d.slice(0, -1)) !== d.slice(-1)) throw mine(t('The last number should be {c}: the check number does not match.', { c: eanCheck(d.slice(0, -1)) }));
      return d;
    }
    return d + eanCheck(d);
  }
  function ean13Bits(d) {
    const par = EAN_PAR[Number(d[0])];
    let bits = '101';
    for (let i = 1; i <= 6; i++) bits += (par[i - 1] === 'L' ? EAN_L : EAN_G)[Number(d[i])];
    bits += '01010';
    for (let i = 7; i <= 12; i++) bits += EAN_R[Number(d[i])];
    return bits + '101';
  }
  function ean8Bits(d) {
    let bits = '101';
    for (let i = 0; i < 4; i++) bits += EAN_L[Number(d[i])];
    bits += '01010';
    for (let i = 4; i < 8; i++) bits += EAN_R[Number(d[i])];
    return bits + '101';
  }
  // { bits, text, kind, guards: [module ranges that go lower] }
  function barcode(kind, text) {
    if (kind === 'ean13') { const d = eanDigits(text, 13); return { bits: ean13Bits(d), text: d, kind, guards: [[0, 3], [45, 50], [92, 95]], label: [d[0], d.slice(1, 7), d.slice(7)] }; }
    if (kind === 'upca') { const d = eanDigits(text, 12); return { bits: ean13Bits('0' + d), text: d, kind, guards: [[0, 10], [45, 50], [85, 95]], label: [d[0], d.slice(1, 6), d.slice(6, 11), d[11]] }; }
    if (kind === 'ean8') { const d = eanDigits(text, 8); return { bits: ean8Bits(d), text: d, kind, guards: [[0, 3], [31, 36], [64, 67]], label: [d.slice(0, 4), d.slice(4)] }; }
    const s = String(text);
    return { bits: code128Bits(s), text: s, kind: 'code128', guards: [], label: [s] };
  }
  // Where the numbers go under an EAN/UPC (in modules from the left of the bars)
  function labelSpots(b) {
    if (b.kind === 'ean13') return [[-7, b.label[0], 'left'], [3 + 21, b.label[1]], [50 + 21, b.label[2]]];
    if (b.kind === 'upca') return [[-7, b.label[0], 'left'], [10 + 17.5, b.label[1]], [50 + 17.5, b.label[2]], [97, b.label[3], 'left']];
    if (b.kind === 'ean8') return [[3 + 14, b.label[0]], [36 + 14, b.label[1]]];
    return [[b.bits.length / 2, b.label[0]]];
  }
  const QUIET = 11;
  function barcodeCanvas(b, { mod = 4, height = 70, text = true } = {}) {
    const W = (b.bits.length + QUIET * 2) * mod, barH = height * mod / 2, fs = Math.round(mod * 9);
    const c = canvasOf(W, barH + (text ? fs * 1.4 : 0) + mod * 8);
    const g = c.getContext('2d');
    g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height);
    g.fillStyle = '#000';
    const low = (i) => b.guards.some(([a, z]) => i >= a && i < z);
    const y0 = mod * 4;
    for (let i = 0; i < b.bits.length; i++) {
      if (b.bits[i] !== '1') continue;
      const h = text && b.guards.length && !low(i) ? barH : barH + (text && b.guards.length ? fs * 0.7 : 0);
      g.fillRect((QUIET + i) * mod, y0, mod, h);
    }
    if (text) {
      g.font = `${fs}px ui-monospace, Menlo, Consolas, "Courier New", monospace`;
      g.textBaseline = 'top';
      for (const [x, s, al] of labelSpots(b)) {
        g.textAlign = al === 'left' ? 'left' : 'center';
        g.fillText(s, (QUIET + x) * mod, y0 + barH + mod * 2);
      }
    }
    return c;
  }
  function barcodeSvg(b, { mod = 2, height = 70, text = true } = {}) {
    const W = (b.bits.length + QUIET * 2) * mod, barH = height * mod / 2, fs = mod * 9, y0 = mod * 4;
    const H = barH + (text ? fs * 1.4 : 0) + mod * 8;
    const low = (i) => b.guards.some(([a, z]) => i >= a && i < z);
    let rects = '';
    for (let i = 0; i < b.bits.length; i++) {
      if (b.bits[i] !== '1') continue;
      let n = 1;
      while (b.bits[i + n] === '1' && low(i + n) === low(i)) n++;
      const h = text && b.guards.length && !low(i) ? barH : barH + (text && b.guards.length ? fs * 0.7 : 0);
      rects += `<rect x="${(QUIET + i) * mod}" y="${y0}" width="${n * mod}" height="${h}"/>`;
      i += n - 1;
    }
    const xml = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
    const words = text ? labelSpots(b).map(([x, s, al]) => `<text x="${(QUIET + x) * mod}" y="${y0 + barH + mod * 2 + fs * 0.85}" text-anchor="${al === 'left' ? 'start' : 'middle'}">${xml(s)}</text>`).join('') : '';
    return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}"><rect width="100%" height="100%" fill="#fff"/><g fill="#000">${rects}</g><g font-family="monospace" font-size="${fs}" fill="#000">${words}</g></svg>\n`;
  }
  function mountBarcode(pane) {
    pane.innerHTML = `<p class="muted small" data-k="about"></p>
      <div class="s18-row"><label><span data-k="lkind"></span><select data-p="kind"><option value="code128">Code 128</option><option value="ean13">EAN-13</option><option value="upca">UPC-A</option><option value="ean8">EAN-8</option></select></label>
        <label><input type="checkbox" data-p="text" checked><span data-k="ltext"></span></label></div>
      <textarea class="s18-text" data-p="list" style="min-height:90px" spellcheck="false"></textarea>
      <div class="s18-stage"><canvas></canvas></div>
      <p class="small" data-k="err" hidden></p>
      <div class="s18-row">${btn('go', t('Save the barcodes'), 'btn')}<label><input type="checkbox" data-p="svg"><span data-k="lsvg"></span></label></div>`;
    $('[data-k=about]', pane).textContent = t('Make barcodes for products, shelves and stock: Code 128 for any text, EAN-13, UPC-A and EAN-8 for products. One per line; the check number is added for you.');
    $('[data-k=lkind]', pane).textContent = t('Kind');
    $('[data-k=ltext]', pane).textContent = t('Numbers under the bars');
    $('[data-k=lsvg]', pane).textContent = t('Also as SVG (for printing)');
    const list = $('[data-p=list]', pane);
    list.placeholder = t('One barcode per line');
    const p = (k) => $(`[data-p=${k}]`, pane);
    const lines = () => list.value.split(/\n/).map((s) => s.trim()).filter(Boolean).slice(0, 200);
    const paint = () => {
      const view = $('.s18-stage canvas', pane), err = $('[data-k=err]', pane);
      const first = lines()[0];
      err.hidden = true;
      view.parentElement.hidden = !first;
      if (first) {
        try {
          const c = barcodeCanvas(barcode(p('kind').value, first), { mod: 2, text: p('text').checked });
          view.width = c.width; view.height = c.height;
          view.getContext('2d').drawImage(c, 0, 0);
        } catch (e) { err.hidden = false; err.textContent = e.mine ? e.message : t('Something went wrong. Try again.'); view.parentElement.hidden = true; }
      }
      $('[data-s18=go]', pane).disabled = api.busy() || !first;
    };
    pane.addEventListener('input', paint);
    pane.addEventListener('change', paint);
    on(pane, {
      go: () => job('ftbarcode', async () => {
        const files = [], kind = p('kind').value, text = p('text').checked;
        const used = {};
        for (const line of lines()) {
          const b = barcode(kind, line);
          const c = barcodeCanvas(b, { text });
          let name = b.text.replace(/[\\/:*?"<>|\s]+/g, '-').slice(0, 60) || 'barcode';
          used[name] = (used[name] || 0) + 1;
          if (used[name] > 1) name += ` (${used[name]})`;
          const png = await blobOf(c, 'image/png');
          files.push(fileOf(png, `${name}.png`, `${kind === 'code128' ? 'Code 128' : kind.toUpperCase().replace('UPCA', 'UPC-A').replace('EAN13', 'EAN-13').replace('EAN8', 'EAN-8')} · ${size(png.size)}`));
          if (p('svg').checked) files.push(fileOf(new Blob([barcodeSvg(b, { text })], { type: 'image/svg+xml' }), `${name}.svg`));
        }
        return files;
      }),
    });
    return { paint };
  }

  // ======================================================================================
  // Voice recorder
  // ======================================================================================
  function wavOf(buf) {
    const ch = Math.min(2, buf.numberOfChannels), rate = buf.sampleRate, n = buf.length;
    const out = new DataView(new ArrayBuffer(44 + n * ch * 2));
    const w = (o, s) => { for (let i = 0; i < s.length; i++) out.setUint8(o + i, s.charCodeAt(i)); };
    w(0, 'RIFF'); out.setUint32(4, 36 + n * ch * 2, true); w(8, 'WAVE'); w(12, 'fmt ');
    out.setUint32(16, 16, true); out.setUint16(20, 1, true); out.setUint16(22, ch, true); out.setUint32(24, rate, true);
    out.setUint32(28, rate * ch * 2, true); out.setUint16(32, ch * 2, true); out.setUint16(34, 16, true); w(36, 'data'); out.setUint32(40, n * ch * 2, true);
    const data = [...Array(ch)].map((_, c) => buf.getChannelData(c));
    let o = 44;
    for (let i = 0; i < n; i++) for (let c = 0; c < ch; c++) { const v = Math.max(-1, Math.min(1, data[c][i])); out.setInt16(o, v < 0 ? v * 0x8000 : v * 0x7fff, true); o += 2; }
    return new Blob([out], { type: 'audio/wav' });
  }
  async function mp3Of(buf, kbps = 128) {
    await loadScript(LAME);
    if (!window.lamejs) throw mine(t('Something went wrong. Try again.'));
    let rate = buf.sampleRate;
    if (![32000, 44100, 48000].includes(rate)) {
      rate = 44100;
      const ctx = new OfflineAudioContext(Math.min(2, buf.numberOfChannels), Math.ceil(buf.duration * rate), rate);
      const s = ctx.createBufferSource(); s.buffer = buf; s.connect(ctx.destination); s.start();
      buf = await ctx.startRendering();
    }
    const ch = Math.min(2, buf.numberOfChannels);
    const enc = new window.lamejs.Mp3Encoder(ch, rate, kbps);
    const toInt = (f) => { const o = new Int16Array(f.length); for (let i = 0; i < f.length; i++) { const v = Math.max(-1, Math.min(1, f[i])); o[i] = v < 0 ? v * 0x8000 : v * 0x7fff; } return o; };
    const L = toInt(buf.getChannelData(0)), R = ch > 1 ? toInt(buf.getChannelData(1)) : null;
    const parts = [];
    const STEP = 1152 * 20;
    for (let i = 0; i < L.length; i += STEP) {
      const o = R ? enc.encodeBuffer(L.subarray(i, i + STEP), R.subarray(i, i + STEP)) : enc.encodeBuffer(L.subarray(i, i + STEP));
      if (o.length) parts.push(new Uint8Array(o));
      if ((i / STEP) % 40 === 0) await tick();
    }
    const end = enc.flush();
    if (end.length) parts.push(new Uint8Array(end));
    return new Blob(parts, { type: 'audio/mpeg' });
  }
  const clock = (ms) => { const s = Math.floor(ms / 1000); return `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`; };
  function stamp() {
    const d = new Date(), z = (n) => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${z(d.getMonth() + 1)}-${z(d.getDate())} ${z(d.getHours())}-${z(d.getMinutes())}`;
  }
  // Recorded sound (any kind the browser made) as the chosen format: 'mp3', 'wav' or 'raw'
  async function saveRecording(blob, format = 'mp3', name = `Recording ${stamp()}`) {
    const ext0 = /mp4|aac|m4a/.test(blob.type) ? 'm4a' : /ogg/.test(blob.type) ? 'ogg' : 'webm';
    if (format === 'raw') return new File([blob], `${name}.${ext0}`, { type: blob.type || 'audio/webm' });
    const ctx = new (window.AudioContext || window.webkitAudioContext)();
    let buf;
    try { buf = await ctx.decodeAudioData(await blob.arrayBuffer()); } catch { return new File([blob], `${name}.${ext0}`, { type: blob.type || 'audio/webm' }); } finally { ctx.close?.(); }
    if (format === 'wav') return new File([wavOf(buf)], `${name}.wav`, { type: 'audio/wav' });
    return new File([await mp3Of(buf)], `${name}.mp3`, { type: 'audio/mpeg' });
  }
  function mountRec(pane) {
    let rec = null, stream = null, chunks = [], began = 0, pausedFor = 0, pauseAt = 0, timer = 0, meter = null, last = null;
    pane.innerHTML = `<p class="muted small" data-k="about"></p>
      <div class="s18-rec"><span class="s18-dot"></span><output>00:00</output><div class="s18-meter"><i></i></div></div>
      <div class="s18-row">${btn('start', t('Start recording'), 'btn')}${btn('pause', t('Pause'))}${btn('stop', t('Stop and save'))}</div>
      <div class="s18-row"><label><span data-k="lfmt"></span><select data-p="fmt"><option value="mp3">MP3</option><option value="wav">WAV</option><option value="raw"></option></select></label>
        <label><input type="checkbox" data-p="clean" checked><span data-k="lclean"></span></label></div>
      <audio controls hidden style="width:100%"></audio>`;
    $('[data-k=about]', pane).textContent = t('Record your voice, a lesson or a meeting with the microphone, then save it as MP3 or WAV. The recording stays on this device until you send or save it.');
    $('[data-k=lfmt]', pane).textContent = t('Save as');
    $('[data-k=lclean]', pane).textContent = t('Less background noise');
    $('[data-p=fmt]', pane).options[2].textContent = t('As recorded (smallest)');
    const out = $('output', pane), dot = $('.s18-dot', pane), bar = $('.s18-meter i', pane), audio = $('audio', pane);
    const elapsed = () => (began ? (pauseAt || Date.now()) - began - pausedFor : 0);
    const paint = () => {
      const on = !!rec && rec.state !== 'inactive';
      $('[data-s18=start]', pane).hidden = on;
      $('[data-s18=pause]', pane).hidden = !on;
      $('[data-s18=stop]', pane).hidden = !on;
      $('[data-s18=pause]', pane).textContent = rec?.state === 'paused' ? t('Go on') : t('Pause');
      $('[data-s18=start]', pane).disabled = api.busy() || !navigator.mediaDevices?.getUserMedia || !window.MediaRecorder;
      dot.classList.toggle('on', rec?.state === 'recording');
      out.textContent = clock(elapsed());
    };
    const stopAll = () => {
      clearInterval(timer);
      meter?.ctx.close?.(); meter = null;
      stream?.getTracks().forEach((x) => x.stop()); stream = null;
      bar.style.width = '0';
    };
    const level = () => {
      if (!meter) return;
      meter.an.getByteTimeDomainData(meter.buf);
      let peak = 0;
      for (const v of meter.buf) peak = Math.max(peak, Math.abs(v - 128));
      bar.style.width = `${Math.min(100, peak / 100 * 100)}%`;
    };
    on(pane, {
      start: async () => {
        try {
          const clean = $('[data-p=clean]', pane).checked;
          stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: clean, noiseSuppression: clean, autoGainControl: clean } });
        } catch { api.say(t('The microphone could not be used. Allow it for this site and try again.')); return; }
        const type = ['audio/webm;codecs=opus', 'audio/mp4', 'audio/ogg;codecs=opus', 'audio/webm'].find((x) => MediaRecorder.isTypeSupported?.(x));
        rec = new MediaRecorder(stream, type ? { mimeType: type } : {});
        chunks = [];
        rec.ondataavailable = (e) => { if (e.data.size) chunks.push(e.data); };
        rec.onstop = () => {
          const blob = new Blob(chunks, { type: rec.mimeType || type || 'audio/webm' });
          stopAll();
          last = blob;
          audio.hidden = false;
          audio.src = URL.createObjectURL(blob);
          const fmt = $('[data-p=fmt]', pane).value;
          job('ftrec', async () => {
            const f = await saveRecording(blob, fmt);
            f.note = `${clock(elapsed())} · ${size(f.size)}`;
            return f;
          }).then(() => { began = 0; paint(); });
          paint();
        };
        try {
          const ctx = new (window.AudioContext || window.webkitAudioContext)();
          const an = ctx.createAnalyser(); an.fftSize = 512;
          ctx.createMediaStreamSource(stream).connect(an);
          meter = { ctx, an, buf: new Uint8Array(an.fftSize) };
        } catch {}
        rec.start(1000);
        began = Date.now(); pausedFor = 0; pauseAt = 0;
        timer = setInterval(() => { level(); out.textContent = clock(elapsed()); }, 100);
        api.say('');
        paint();
      },
      pause: () => {
        if (!rec) return;
        if (rec.state === 'recording') { rec.pause(); pauseAt = Date.now(); } else if (rec.state === 'paused') { rec.resume(); pausedFor += Date.now() - pauseAt; pauseAt = 0; }
        paint();
      },
      stop: () => { if (rec && rec.state !== 'inactive') { if (!pauseAt) pauseAt = Date.now(); rec.stop(); } },
    });
    return { paint, last: () => last };
  }

  // ======================================================================================
  // Word counter and text case
  // ======================================================================================
  const lang = () => (window.I18N && I18N.lang) || 'en';
  function countText(s) {
    s = String(s || '');
    let words = [];
    if (window.Intl?.Segmenter) {
      try { for (const x of new Intl.Segmenter(lang(), { granularity: 'word' }).segment(s)) if (x.isWordLike) words.push(x.segment); } catch { words = []; }
    }
    if (!words.length) words = s.split(/[\s\u3000]+/).map((w) => w.replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, '')).filter(Boolean);
    let sentences = 0;
    if (window.Intl?.Segmenter) {
      try { for (const x of new Intl.Segmenter(lang(), { granularity: 'sentence' }).segment(s)) if (/[\p{L}\p{N}]/u.test(x.segment)) sentences++; } catch { sentences = 0; }
    }
    if (!sentences && /[\p{L}\p{N}]/u.test(s)) sentences = (s.match(/[^.!?。！？؟।]+[.!?。！？؟।]+|[^.!?。！？؟।]+$/g) || []).filter((x) => /[\p{L}\p{N}]/u.test(x)).length;
    const chars = [...s].length;
    const noSpace = [...s.replace(/\s/g, '')].length;
    const paragraphs = s.split(/\n\s*\n/).filter((p) => /[\p{L}\p{N}]/u.test(p)).length;
    const freq = new Map();
    for (const w of words) { const k = w.toLocaleLowerCase(); if ([...k].length >= 4 || /[\u3040-\u30ff\u4e00-\u9fff\u0e00-\u0e7f]/.test(k)) freq.set(k, (freq.get(k) || 0) + 1); }
    const top = [...freq].filter(([, n]) => n > 1).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).slice(0, 8);
    return { words: words.length, chars, noSpace, sentences, paragraphs, readMin: words.length / 230, speakMin: words.length / 130, top };
  }
  const CASES = {
    upper: (s) => s.toLocaleUpperCase(),
    lower: (s) => s.toLocaleLowerCase(),
    title: (s) => s.toLocaleLowerCase().replace(/(^|[\s\-–—(“"'«])(\p{L})/gu, (m, a, b) => a + b.toLocaleUpperCase()),
    sentence: (s) => s.toLocaleLowerCase().replace(/(^\s*|[.!?؟。！？]\s+|\n\s*)(\p{L})/gu, (m, a, b) => a + b.toLocaleUpperCase()),
    sort: (s) => s.split('\n').sort((a, b) => a.localeCompare(b, lang(), { numeric: true, sensitivity: 'base' })).join('\n'),
    dedupe: (s) => { const seen = new Set(); return s.split('\n').filter((l) => { const k = l.trim(); if (!k) return true; if (seen.has(k)) return false; seen.add(k); return true; }).join('\n'); },
    empty: (s) => s.split('\n').filter((l) => l.trim()).join('\n'),
  };
  const minutes = (m) => (m < 1 ? t('{n} s', { n: Math.max(0, Math.round(m * 60)) }) : t('{n} min', { n: Math.round(m) }));
  function mountWords(pane) {
    pane.innerHTML = `<p class="muted small" data-k="about"></p>
      <textarea class="s18-text" data-p="text"></textarea>
      <div class="s18-stats">
        <div><b data-c="words">0</b><span data-k="cw"></span></div><div><b data-c="chars">0</b><span data-k="cc"></span></div>
        <div><b data-c="noSpace">0</b><span data-k="cn"></span></div><div><b data-c="sentences">0</b><span data-k="cs"></span></div>
        <div><b data-c="paragraphs">0</b><span data-k="cp"></span></div><div><b data-c="read">0</b><span data-k="cr"></span></div>
        <div><b data-c="speak">0</b><span data-k="ck"></span></div><div><b data-c="avg">0</b><span data-k="ca"></span></div>
      </div>
      <p class="small" data-k="top"></p>
      <div class="s18-row">${btn('upper', 'ABC')}${btn('lower', 'abc')}${btn('title', 'Abc Abc')}${btn('sentence', 'Abc abc.')}${btn('sort', t('Sort lines A–Z'))}${btn('dedupe', t('Remove repeated lines'))}${btn('empty', t('Remove empty lines'))}</div>
      <div class="s18-row">${btn('copy', t('Copy'), 'btn')}${btn('go', t('Save as a .txt file'))}${btn('clear', t('Clear'))}</div>`;
    $('[data-k=about]', pane).textContent = t('Paste or type any text to count its words, characters, sentences and paragraphs, with reading and speaking time. Change it to UPPER, lower, Title or Sentence case, or tidy its lines.');
    const L = { cw: 'Words', cc: 'Characters', cn: 'Without spaces', cs: 'Sentences', cp: 'Paragraphs', cr: 'Reading time', ck: 'Speaking time', ca: 'Letters per word' };
    for (const [k, v] of Object.entries(L)) $(`[data-k=${k}]`, pane).textContent = t(v);
    const box = $('[data-p=text]', pane);
    box.placeholder = t('Paste or type your text here');
    for (const [k, v] of Object.entries({ upper: 'UPPER CASE', lower: 'lower case', title: 'Title Case', sentence: 'Sentence case' })) $(`[data-s18=${k}]`, pane).title = t(v);
    let raf = 0;
    const paint = () => {
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(() => {
        const c = countText(box.value);
        const num = (n) => Number(n).toLocaleString(lang());
        $('[data-c=words]', pane).textContent = num(c.words);
        $('[data-c=chars]', pane).textContent = num(c.chars);
        $('[data-c=noSpace]', pane).textContent = num(c.noSpace);
        $('[data-c=sentences]', pane).textContent = num(c.sentences);
        $('[data-c=paragraphs]', pane).textContent = num(c.paragraphs);
        $('[data-c=read]', pane).textContent = minutes(c.readMin);
        $('[data-c=speak]', pane).textContent = minutes(c.speakMin);
        $('[data-c=avg]', pane).textContent = c.words ? (c.noSpace / c.words).toFixed(1) : '0';
        $('[data-k=top]', pane).textContent = c.top.length ? `${t('Most used words')}: ${c.top.map(([w, n]) => `${w} (${n})`).join(', ')}` : '';
      });
      for (const b of pane.querySelectorAll('[data-s18]')) b.disabled = !box.value || (b.dataset.s18 === 'go' && api.busy());
    };
    let counted = false;
    box.addEventListener('input', () => { paint(); if (!counted && box.value.length > 20) { counted = true; stat('ftwords'); } });
    const change = (k) => () => {
      const v = CASES[k](box.value);
      box.focus();
      box.select();
      // execCommand keeps Undo working where the browser supports it
      if (!document.execCommand?.('insertText', false, v) || box.value !== v) box.value = v;
      paint();
    };
    on(pane, {
      ...Object.fromEntries(Object.keys(CASES).map((k) => [k, change(k)])),
      copy: async () => { try { await navigator.clipboard.writeText(box.value); toast(t('Copied')); } catch { box.select(); document.execCommand?.('copy'); } },
      clear: () => { box.value = ''; paint(); box.focus(); },
      go: () => job('ftwords', async () => {
        const first = box.value.trim().split('\n')[0].replace(/[\\/:*?"<>|]+/g, '').slice(0, 40).trim() || 'text';
        const b = new Blob([box.value.replace(/\r?\n/g, '\r\n')], { type: 'text/plain' });
        return fileOf(b, `${first}.txt`, t('{n} words', { n: countText(box.value).words }));
      }),
    });
    return { paint, set: (s) => { box.value = s; paint(); } };
  }

  // ---------- File tools panes ----------
  const MOUNTS = { meme: mountMeme, sig: mountSig, pdfimg: mountPdfImg, exif: mountExif, barcode: mountBarcode, rec: mountRec, words: mountWords };
  function mount(name, pane, a) {
    api = a;
    style();
    if (panes[name] || !MOUNTS[name]) return panes[name];
    panes[name] = MOUNTS[name](pane);
    panes[name].paint();
    return panes[name];
  }
  window.Super18 = { mount, paint: repaint, panes, drawMeme, typedSignature, trimmed, pdfImages, readExif, stripInfo, stripJpeg, infoRows,
    barcode, code128Values, code128Bits, barcodeCanvas, barcodeSvg, eanCheck, C128, wavOf, saveRecording, countText, CASES };
})();
