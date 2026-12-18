// OmniBeam: seven File tools of 2026-12-18 (second list of "super upgrades"), loaded by ftools.js the first time one
// of their tabs is shown. Everything is done in this browser: no photo, video or document is uploaded.
//   - Edit a PDF (PDF): add words, change words already there (a cover in the page's own colour with the new words
//     on it), white boxes and pictures, on any page; saved with pdf-lib. Words are drawn as pictures, so every
//     language and writing direction comes out right.
//   - PDF table to Excel (PDF): the words of each page and where they are (pdf.js) put in rows and columns, saved
//     as an .xlsx file (numbers as numbers) written here (ZIP from more.js).
//   - Colour old photos (Photos): a black-and-white photo coloured by an AI (Zhang, Isola, Efros, "Colorful Image
//     Colorization", ECCV 2016, BSD-2: public/bg/colour.onnx) that guesses the colours at 256 × 256; the photo's own
//     light and shade at full size are kept, only the colours come from the AI.
//   - Instagram grid (Photos): one photo cut into 3, 6 or 9 squares for a profile grid (numbered in the order to
//     post), or into 2 to 5 slides for a carousel that moves across the picture.
//   - Picture to SVG (Photos): a logo, drawing or photo traced into shapes (imagetracer.js, public domain) as an SVG
//     that stays sharp at any size: for printing, cutting machines and stickers.
//   - Subtitles on the video (Video and sound): the words of an .srt or .vtt file, or of subtitles the AI makes
//     here (ai.js), written onto the video's picture, so they show everywhere (Status, Reels, TikTok).
//   - Remove silences (Video and sound): the quiet parts of a video or recording found from its sound and cut
//     out, with a little kept on each side so no word is cut.
// Uses app.js's helpers ($, t, toast, escapeHtml, formatSize, loadScript, wsSend, loadMore) directly.
'use strict';
(function () {
  const ORT = '/bg/ort.wasm.min.js?v=1.31.1';
  const COLOUR_MODEL = '/bg/colour.onnx?v=1';
  const PDFLIB = '/pdf-lib.js?v=1.17.1';
  const PDFJS = '/pdfjs/pdf.min.js?v=3.11.174';
  const PDF_WORKER = '/pdfjs/pdf.worker.min.js?v=3.11.174';
  const MEDIABUNNY = '/mediabunny.js?v=1.63.0-4';
  const TRACER = '/imagetracer.js?v=1.2.6';
  const mine = (msg) => Object.assign(new Error(msg), { mine: 1 });
  const stat = (kind, n) => { try { wsSend({ type: 'stat', kind, ...(n ? { n } : {}) }); } catch {} };
  const baseName = (name) => String(name || 'file').replace(/\.[^./]*$/, '') || 'file';
  const size = (n) => (typeof formatSize === 'function' ? formatSize(n) : `${Math.round(n / 1024)} KB`);
  const esc = (s) => escapeHtml(String(s));
  const canvasOf = (w, h) => Object.assign(document.createElement('canvas'), { width: w, height: h });
  const ctxOf = (c) => c.getContext('2d', { willReadFrequently: true });
  const blobOf = (c, type = 'image/jpeg', q = 0.92) => new Promise((r) => c.toBlob(r, type, q));
  const isPhoto = (f) => /^image\//.test(f.type || '') || /\.(jpe?g|png|webp|gif|bmp|avif|heic|heif)$/i.test(f.name || '');
  const isPdf = (f) => f.type === 'application/pdf' || /\.pdf$/i.test(f.name || '');
  const even = (n) => Math.max(2, Math.round(n / 2) * 2);
  const clock = (s) => { s = Math.max(0, Math.round(s)); const h = Math.floor(s / 3600), m = Math.floor(s % 3600 / 60), x = s % 60; return (h ? `${h}:${String(m).padStart(2, '0')}` : `${m}`) + `:${String(x).padStart(2, '0')}`; };
  const tick = () => new Promise((r) => setTimeout(r, 0));
  let api = null;

  async function bitmapOf(file) {
    try { return await createImageBitmap(file, { imageOrientation: 'from-image' }); } catch {}
    const url = URL.createObjectURL(file);
    try {
      return await new Promise((resolve, reject) => { const i = new Image(); i.onload = () => resolve(i); i.onerror = reject; i.src = url; });
    } catch {
      throw mine(t('This picture could not be opened. Try a JPG or PNG photo.'));
    } finally { setTimeout(() => URL.revokeObjectURL(url), 1000); }
  }
  // A photo as a canvas, at most `max` pixels
  async function photoCanvas(file, max) {
    const bmp = await bitmapOf(file);
    const W = bmp.width || bmp.naturalWidth, H = bmp.height || bmp.naturalHeight;
    const k = Math.min(1, Math.sqrt(max / (W * H)));
    const c = canvasOf(Math.max(1, Math.round(W * k)), Math.max(1, Math.round(H * k)));
    const g = ctxOf(c);
    g.imageSmoothingQuality = 'high';
    g.drawImage(bmp, 0, 0, c.width, c.height);
    bmp.close?.();
    return c;
  }
  function showIn(holder, src) {
    let c = holder.querySelector('canvas');
    if (!c) { c = document.createElement('canvas'); holder.prepend(c); }
    const k = Math.min(1, 900 / Math.max(src.width, src.height));
    c.width = Math.max(1, Math.round(src.width * k));
    c.height = Math.max(1, Math.round(src.height * k));
    const g = c.getContext('2d');
    g.clearRect(0, 0, c.width, c.height);
    g.drawImage(src, 0, 0, c.width, c.height);
    holder.hidden = false;
    return c;
  }

  const STYLE = `
.s9-stage { position: relative; margin: 8px 0; text-align: center; }
.s9-stage[hidden] { display: none; }
.s9-stage canvas, .s9-stage img { max-width: 100%; max-height: 56vh; border-radius: 10px; background: repeating-conic-gradient(#ddd 0 25%, #fff 0 50%) 0 0 / 16px 16px; }
.s9-row { display: flex; gap: 8px; flex-wrap: wrap; align-items: center; margin: 8px 0; }
.s9-row label { display: flex; gap: 6px; align-items: center; }
.s9-row select, .s9-row input[type=text] { padding: 8px 10px; border-radius: 10px; border: 1px solid rgba(127,127,127,.35); background: transparent; color: inherit; font: inherit; min-width: 0; }
.s9-row .on { box-shadow: 0 0 0 2px var(--accent, #5248e8); }
.s9-page { position: relative; display: inline-block; margin: 8px auto; line-height: 0; touch-action: pan-y; user-select: none; -webkit-user-select: none; }
.s9-page > canvas { display: block; max-width: 100%; box-shadow: 0 1px 6px rgba(0,0,0,.25); background: #fff; }
.s9-page.adding { cursor: crosshair; }
.s9-it { position: absolute; line-height: 1.2; box-sizing: border-box; outline: 1px dashed rgba(82,72,232,.6); outline-offset: 1px; }
.s9-it.sel { outline: 2px solid var(--accent, #5248e8); }
.s9-it .tx { display: block; white-space: pre; min-width: 1ch; outline: none; font-family: Arial, Helvetica, "Noto Sans", sans-serif; unicode-bidi: plaintext; padding: 0 1px; }
.s9-it img { width: 100%; height: 100%; display: block; pointer-events: none; }
.s9-it .h { position: absolute; width: 22px; height: 22px; border-radius: 50%; background: var(--accent, #5248e8); color: #fff; font: 13px/22px system-ui, sans-serif; text-align: center; cursor: pointer; touch-action: none; display: none; z-index: 2; }
.s9-it.sel .h { display: block; }
.s9-it .h.mv { top: -24px; cursor: move; left: -12px; }
.s9-it .h.rm { right: -12px; top: -24px; background: #e8484f; }
.s9-it .h.rs { right: -12px; bottom: -12px; cursor: nwse-resize; }
.s9-pnav { display: flex; gap: 8px; align-items: center; justify-content: center; }
.s9-table { max-height: 40vh; overflow: auto; margin: 8px 0; border-radius: 10px; background: #fff; color: #222; }
.s9-table table { border-collapse: collapse; font-size: 13px; }
.s9-table td { border: 1px solid #ddd; padding: 3px 6px; white-space: nowrap; unicode-bidi: plaintext; }
.s9-table td.n { text-align: right; font-variant-numeric: tabular-nums; }
.s9-grid { position: relative; display: inline-block; line-height: 0; }
.s9-grid i { position: absolute; background: rgba(255,255,255,.9); box-shadow: 0 0 2px rgba(0,0,0,.6); }
.s9-grid b { position: absolute; font: 700 15px/26px system-ui, sans-serif; width: 26px; height: 26px; border-radius: 50%; background: rgba(0,0,0,.6); color: #fff; text-align: center; }
`;
  let styled = false;
  function style() {
    if (styled) return;
    styled = true;
    const s = document.createElement('style');
    s.textContent = STYLE;
    document.head.appendChild(s);
  }
  const btn = (act, label, cls = 'btn ghost') => `<button type="button" class="${cls}" data-s9="${act}">${esc(label)}</button>`;
  const on = (pane, handlers) => pane.addEventListener('click', (e) => {
    const b = e.target.closest('button[data-s9]');
    if (b && handlers[b.dataset.s9]) handlers[b.dataset.s9](b);
  });
  async function pdfjs() {
    await loadScript(PDFJS);
    const lib = window.pdfjsLib;
    if (!lib) throw mine(t('Something went wrong. Try again.'));
    lib.GlobalWorkerOptions.workerSrc = PDF_WORKER;
    return lib;
  }
  async function openPdf(f) {
    const lib = await pdfjs();
    try {
      return await lib.getDocument({ data: new Uint8Array(await f.arrayBuffer()) }).promise;
    } catch (err) {
      if (err?.name === 'PasswordException') throw mine(t('{name} is locked with a password. Unlock it first (Lock or unlock a PDF).', { name: f.name }));
      throw mine(t('{name} can\'t be read here.', { name: f.name }));
    }
  }

  // =================== 1. Edit a PDF ===================
  const EDIT_SCALE = 2; // the page is drawn at twice its size in points, then shown as wide as the window allows
  const COLOURS = { black: '#111111', blue: '#1a4fd8', red: '#d32020', white: '#ffffff' };
  // The words of a text item, drawn as a picture (4 pixels a point) for the PDF
  function wordsCanvas(text, pt, colour, bold) {
    const k = 4, font = `${bold ? '700 ' : ''}${pt * k}px Arial, Helvetica, "Noto Sans", sans-serif`;
    const lines = String(text).split('\n');
    const m = canvasOf(1, 1).getContext('2d');
    m.font = font;
    const w = Math.max(1, ...lines.map((l) => Math.ceil(m.measureText(l).width)));
    const lh = Math.ceil(pt * k * 1.2);
    const c = canvasOf(w + 4, lh * lines.length);
    const g = c.getContext('2d');
    g.font = font;
    g.fillStyle = colour;
    g.textBaseline = 'top';
    lines.forEach((l, i) => {
      g.direction = /[\u0590-\u08ff\ufb1d-\ufdff\ufe70-\ufeff]/.test(l) ? 'rtl' : 'ltr';
      g.textAlign = g.direction === 'rtl' ? 'right' : 'left';
      g.fillText(l, g.direction === 'rtl' ? w + 2 : 2, i * lh + pt * k * 0.1);
    });
    return c;
  }
  // Save: every page's items drawn onto the PDF. items[p] = [{ kind, x, y, w, h (points, from the top left of the
  // page as shown), text, pt, colour, fill, blob }]
  async function savePdfEdits(file, items, rot = []) {
    await loadScript(PDFLIB);
    const { PDFDocument, rgb, degrees } = window.PDFLib;
    const doc = await PDFDocument.load(await file.arrayBuffer(), { ignoreEncryption: true });
    const pages = doc.getPages();
    const hex = (h) => { const n = parseInt(h.slice(1), 16); return rgb((n >> 16 & 255) / 255, (n >> 8 & 255) / 255, (n & 255) / 255); };
    let count = 0;
    for (const [pi, list] of Object.entries(items)) {
      const page = pages[pi];
      if (!page || !list?.length) continue;
      const { x: bx, y: by, width: PW, height: PH } = page.getCropBox ? page.getCropBox() : { x: 0, y: 0, ...page.getSize() };
      const r = ((rot[pi] ?? page.getRotation().angle) % 360 + 360) % 360;
      // A point on the page as shown (left, top, in points) to PDF space
      const VW = r % 180 ? PH : PW;
      const VH = r % 180 ? PW : PH;
      const toPdf = (vx, vy) => {
        if (r === 90) return [bx + vy, by + vx];
        if (r === 180) return [bx + VW - vx, by + vy];
        if (r === 270) return [bx + PW - vy, by + PH - vx];
        return [bx + vx, by + VH - vy];
      };
      for (const it of list) {
        const [ax, ay] = toPdf(it.x, it.y + it.h); // the item's bottom left as shown
        const opts = { x: ax, y: ay, width: it.w, height: it.h, rotate: degrees(r) };
        if (it.kind === 'box') page.drawRectangle({ ...opts, color: hex(it.fill || '#ffffff'), borderWidth: 0 });
        else if (it.kind === 'text') {
          if (it.fill) page.drawRectangle({ ...opts, color: hex(it.fill), borderWidth: 0 });
          if (!String(it.text || '').trim()) continue;
          const c = wordsCanvas(it.text, it.pt, it.colour, it.bold);
          const img = await doc.embedPng(await (await blobOf(c, 'image/png')).arrayBuffer());
          const w = c.width / 4, h = c.height / 4;
          const [tx, ty] = toPdf(it.x + (it.pad || 0), it.y + (it.pad || 0) + h);
          page.drawImage(img, { x: tx, y: ty, width: w, height: h, rotate: degrees(r) });
        } else if (it.kind === 'pic' && it.blob) {
          const bytes = new Uint8Array(await it.blob.arrayBuffer());
          const img = it.blob.type === 'image/png' ? await doc.embedPng(bytes) : await doc.embedJpg(bytes);
          page.drawImage(img, opts);
        }
        count++;
      }
    }
    const out = await doc.save();
    return { file: new File([out], `${baseName(file.name)} (edited).pdf`, { type: 'application/pdf' }), count };
  }
  // A picture as JPEG (photos) or PNG (with see-through parts), at most 2000 px
  async function picFor(f) {
    const c = await photoCanvas(f, 4e6);
    const png = /png|webp|gif/.test(f.type || '') || /\.(png|webp|gif)$/i.test(f.name || '');
    return { blob: await blobOf(c, png ? 'image/png' : 'image/jpeg', 0.9), w: c.width, h: c.height };
  }
  function mountPdfEdit(pane) {
    let file = null, doc = null, at = 0, mode = '', pending = null, sel = null;
    const items = {}; // page index -> items (points, as shown)
    let view = null; // { scale, width, height, text: [{ x, y, w, h, str, pt }] }
    pane.innerHTML = `<p class="muted small" data-k="about"></p>
      <div class="s9-row">${btn('pick', t('Choose a PDF'))}<span class="small s9-name"></span></div>
      <div class="s9-tools" hidden>
        <div class="s9-row">${btn('add-text', t('Add words'))}${btn('change', t('Change words'))}${btn('add-box', t('White box'))}${btn('add-pic', t('Add a picture'))}</div>
        <div class="s9-row"><label><span data-k="size"></span><select data-s9="pt">${[8, 9, 10, 11, 12, 14, 16, 18, 20, 24, 28, 36, 48].map((n) => `<option value="${n}"${n === 12 ? ' selected' : ''}>${n}</option>`).join('')}</select></label>
          <label><span data-k="colour"></span><select data-s9="colour">${Object.keys(COLOURS).map((k) => `<option value="${k}"></option>`).join('')}</select></label>
          <label><input type="checkbox" data-s9="bold"> <span data-k="bold"></span></label></div>
        <p class="small muted s9-hint" role="status"></p>
        <div class="s9-pnav">${btn('prev', '‹')}<span class="small s9-pn"></span>${btn('next', '›')}</div>
        <div style="text-align:center"><div class="s9-page"><canvas></canvas></div></div>
        <div class="s9-row">${btn('save', t('Save the PDF'), 'btn')}</div>
      </div>`;
    $('[data-k=about]', pane).textContent = t('Add words, change words, cover parts with a white box or add pictures and signatures on any page of a PDF. Done on this device.');
    $('[data-k=size]', pane).textContent = t('Size');
    $('[data-k=colour]', pane).textContent = t('Colour');
    $('[data-k=bold]', pane).textContent = t('Bold');
    const copt = $('[data-s9=colour]', pane).options;
    copt[0].textContent = t('Black'); copt[1].textContent = t('Blue'); copt[2].textContent = t('Red'); copt[3].textContent = t('White');
    const box = $('.s9-page', pane);
    const cv = $('canvas', box);
    const hint = (s) => { $('.s9-hint', pane).textContent = s; };
    const total = () => Object.values(items).reduce((s, l) => s + l.length, 0);
    const paint = () => {
      $('.s9-tools', pane).hidden = !doc;
      $('.s9-name', pane).textContent = file ? file.name : '';
      if (!doc) return;
      $('.s9-pn', pane).textContent = t('Page {i} of {n}', { i: at + 1, n: doc.numPages });
      $('[data-s9=prev]', pane).disabled = at <= 0;
      $('[data-s9=next]', pane).disabled = at >= doc.numPages - 1;
      $('[data-s9=save]', pane).disabled = api.busy() || !total();
      for (const b of pane.querySelectorAll('[data-s9^=add-],[data-s9=change]')) b.classList.toggle('on', b.dataset.s9 === mode);
      box.classList.toggle('adding', !!mode);
    };
    // Where on the shown page (in points) a pointer is
    const ptOf = (e) => {
      const r = cv.getBoundingClientRect();
      return { x: (e.clientX - r.left) / r.width * view.width, y: (e.clientY - r.top) / r.height * view.height };
    };
    const px = () => cv.getBoundingClientRect().width / view.width; // screen pixels per point
    function place(it) {
      const k = px();
      const el = it.el || document.createElement('div');
      if (!it.el) {
        it.el = el;
        el.className = 's9-it';
        el.innerHTML = `${it.kind === 'text' ? '<span class="tx" contenteditable="true" spellcheck="false"></span>' : it.kind === 'pic' ? '<img alt="">' : ''}<span class="h mv" title="${esc(t('Move'))}">✥</span><span class="h rm" title="${esc(t('Delete'))}">✕</span>${it.kind === 'text' ? '' : '<span class="h rs">⤡</span>'}`;
        if (it.kind === 'text') {
          const tx = $('.tx', el);
          tx.textContent = it.text;
          tx.addEventListener('input', () => { it.text = tx.innerText.replace(/\n$/, ''); fit(it); });
          tx.addEventListener('focus', () => select(it));
        }
        if (it.kind === 'pic') $('img', el).src = URL.createObjectURL(it.blob);
        el.addEventListener('pointerdown', (e) => drag(e, it));
        box.appendChild(el);
      }
      el.style.left = `${it.x * k}px`;
      el.style.top = `${it.y * k}px`;
      if (it.kind === 'text') {
        const tx = $('.tx', el);
        tx.style.fontSize = `${it.pt * k}px`;
        tx.style.color = it.colour;
        tx.style.fontWeight = it.bold ? '700' : '400';
        el.style.background = it.fill || 'transparent';
        el.style.padding = `${(it.pad || 0) * k}px`;
        el.style.minWidth = it.fill ? `${it.w * k}px` : '';
        el.style.minHeight = it.fill ? `${it.h * k}px` : '';
        el.style.width = el.style.height = '';
      } else {
        el.style.width = `${it.w * k}px`;
        el.style.height = `${it.h * k}px`;
        if (it.kind === 'box') el.style.background = it.fill;
      }
    }
    // A text item's size follows its words
    function fit(it) {
      const r = it.el.getBoundingClientRect(), k = px();
      it.w = Math.max(it.minW || 0, r.width / k);
      it.h = Math.max(it.minH || 0, r.height / k);
    }
    function select(it) {
      sel = it;
      for (const el of box.querySelectorAll('.s9-it')) el.classList.toggle('sel', el === it?.el);
      if (it?.kind === 'text') {
        $('[data-s9=pt]', pane).value = String(Math.round(it.pt));
        const ck = Object.keys(COLOURS).find((c) => COLOURS[c] === it.colour);
        if (ck) $('[data-s9=colour]', pane).value = ck;
        $('[data-s9=bold]', pane).checked = !!it.bold;
      }
    }
    function remove(it) {
      const list = items[at] || [];
      const i = list.indexOf(it);
      if (i >= 0) list.splice(i, 1);
      it.el?.remove();
      if (sel === it) sel = null;
      paint();
    }
    function drag(e, it) {
      const h = e.target.closest('.h');
      if (h?.classList.contains('rm')) { e.preventDefault(); remove(it); return; }
      select(it);
      if (!h) return; // a tap in the words places the caret
      e.preventDefault();
      const start = ptOf(e), o = { x: it.x, y: it.y, w: it.w, h: it.h };
      const resize = h.classList.contains('rs');
      const move = (ev) => {
        const p = ptOf(ev);
        if (resize) {
          let w = Math.max(6, o.w + p.x - start.x), hh = Math.max(6, o.h + p.y - start.y);
          if (it.kind === 'pic') hh = w * o.h / o.w; // pictures keep their shape
          it.w = w; it.h = hh;
        } else {
          it.x = Math.min(view.width - 4, Math.max(-it.w + 4, o.x + p.x - start.x));
          it.y = Math.min(view.height - 4, Math.max(-it.h + 4, o.y + p.y - start.y));
        }
        place(it);
      };
      const up = () => { window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); };
      window.addEventListener('pointermove', move);
      window.addEventListener('pointerup', up);
    }
    function add(it) {
      (items[at] ||= []).push(it);
      place(it);
      if (it.kind === 'text') {
        fit(it);
        const tx = $('.tx', it.el);
        tx.focus();
        const r = document.createRange();
        r.selectNodeContents(tx);
        const s = getSelection();
        s.removeAllRanges();
        s.addRange(r);
      }
      select(it);
      paint();
      return it;
    }
    // The colour of the page just around a place (for the cover of changed words)
    function pageColour(x, y, w, h) {
      const g = ctxOf(cv), s = view.scale;
      const spots = [[x - 2, y + h / 2], [x + w + 2, y + h / 2], [x + w / 2, y - 2], [x + w / 2, y + h + 2]];
      const seen = {};
      for (const [sx, sy] of spots) {
        const X = Math.round(sx * s), Y = Math.round(sy * s);
        if (X < 0 || Y < 0 || X >= cv.width || Y >= cv.height) continue;
        const d = g.getImageData(X, Y, 1, 1).data;
        const k = '#' + [d[0], d[1], d[2]].map((v) => v.toString(16).padStart(2, '0')).join('');
        seen[k] = (seen[k] || 0) + 1;
      }
      return Object.entries(seen).sort((a, b) => b[1] - a[1])[0]?.[0] || '#ffffff';
    }
    box.addEventListener('pointerdown', (e) => {
      if (e.target !== cv || !view) return;
      const p = ptOf(e);
      const pt = Number($('[data-s9=pt]', pane).value) || 12;
      const colour = COLOURS[$('[data-s9=colour]', pane).value] || COLOURS.black;
      const bold = $('[data-s9=bold]', pane).checked;
      if (mode === 'add-text') {
        e.preventDefault();
        add({ kind: 'text', x: p.x, y: p.y - pt * 0.6, w: pt, h: pt * 1.2, text: t('Type here'), pt, colour, bold });
      } else if (mode === 'change') {
        const hit = view.text.find((w) => p.x >= w.x - 2 && p.x <= w.x + w.w + 2 && p.y >= w.y - 2 && p.y <= w.y + w.h + 2);
        if (!hit) { hint(t('Tap right on the words to change.')); return; }
        e.preventDefault();
        const fill = pageColour(hit.x, hit.y, hit.w, hit.h);
        add({ kind: 'text', x: hit.x - 1, y: hit.y - 1, w: hit.w + 2, h: hit.h + 2, minW: hit.w + 2, minH: hit.h + 2, pad: 1, text: hit.str, pt: hit.pt, colour, bold, fill });
      } else if (mode === 'add-box') {
        e.preventDefault();
        add({ kind: 'box', x: p.x - 40, y: p.y - 10, w: 80, h: 20, fill: '#ffffff' });
      } else if (mode === 'add-pic' && pending) {
        e.preventDefault();
        const w = Math.min(view.width * 0.4, pending.w / 2), h = w * pending.h / pending.w;
        add({ kind: 'pic', x: p.x - w / 2, y: p.y - h / 2, w, h, blob: pending.blob });
        pending = null;
      } else { select(null); return; }
      mode = '';
      hint('');
      paint();
    });
    const restyle = () => {
      if (sel?.kind !== 'text') return;
      sel.pt = Number($('[data-s9=pt]', pane).value) || 12;
      sel.colour = COLOURS[$('[data-s9=colour]', pane).value] || COLOURS.black;
      sel.bold = $('[data-s9=bold]', pane).checked;
      place(sel);
      fit(sel);
    };
    pane.addEventListener('change', (e) => { if (e.target.closest('[data-s9=pt],[data-s9=colour],[data-s9=bold]')) restyle(); });
    async function show(i) {
      at = Math.max(0, Math.min(doc.numPages - 1, i));
      for (const el of box.querySelectorAll('.s9-it')) el.remove();
      sel = null;
      const page = await doc.getPage(at + 1);
      const vp = page.getViewport({ scale: EDIT_SCALE });
      cv.width = Math.round(vp.width);
      cv.height = Math.round(vp.height);
      await page.render({ canvasContext: cv.getContext('2d'), viewport: vp }).promise;
      const lib = window.pdfjsLib;
      const text = [];
      try {
        const tc = await page.getTextContent();
        for (const it of tc.items) {
          if (!it.str || !it.str.trim()) continue;
          const m = lib.Util.transform(vp.transform, it.transform);
          const fh = Math.hypot(m[2], m[3]) / EDIT_SCALE;
          const w = (it.width || 0) * (it.transform[0] ? Math.hypot(m[0], m[1]) / Math.hypot(it.transform[0], it.transform[1]) : 1) / EDIT_SCALE;
          text.push({ x: m[4] / EDIT_SCALE, y: m[5] / EDIT_SCALE - fh, w: Math.max(w, fh / 2), h: fh * 1.15, str: it.str, pt: Math.max(4, Math.round(fh)) });
        }
      } catch {}
      view = { scale: EDIT_SCALE, width: vp.width / EDIT_SCALE, height: vp.height / EDIT_SCALE, text, rot: vp.rotation };
      for (const it of items[at] || []) { it.el = null; place(it); }
      paint();
    }
    const set = async (f) => {
      if (!f || !isPdf(f) || api.busy()) return;
      api.setBusy(true);
      api.setResults([]);
      try {
        const d = await openPdf(f);
        doc?.destroy?.();
        doc = d; file = f;
        for (const k of Object.keys(items)) delete items[k];
        mode = '';
        hint(t('Choose what to do, then tap the page.'));
        await show(0);
      } catch (err) {
        api.say(err?.mine ? err.message : t('{name} can\'t be read here.', { name: f.name }));
      } finally { api.setBusy(false); }
    };
    const save = async () => {
      if (!file || !total() || api.busy()) return;
      api.setBusy(true);
      api.say(t('Saving…'));
      try {
        const rot = [];
        for (const k of Object.keys(items)) rot[k] = (await doc.getPage(Number(k) + 1)).rotate;
        const { file: out, count } = await savePdfEdits(file, items, rot);
        out.note = size(out.size);
        api.setResults([out]);
        api.say(t('Done. The PDF has your {n} changes.', { n: count }));
        stat('ftpdfedit', count);
      } catch (err) {
        console.warn('Edit a PDF', err);
        api.say(t('Something went wrong. Try again.'));
      } finally { api.setBusy(false); }
    };
    // Pages draw again when the window changes size (the items follow)
    window.addEventListener('resize', () => { if (view && !pane.hidden) for (const it of items[at] || []) place(it); });
    on(pane, {
      pick: () => api.pick('application/pdf,.pdf', (fs) => set(fs[0])),
      prev: () => show(at - 1),
      next: () => show(at + 1),
      'add-text': () => { mode = mode === 'add-text' ? '' : 'add-text'; hint(t('Tap the page where the words go.')); paint(); },
      change: () => { mode = mode === 'change' ? '' : 'change'; hint(t('Tap the words to change.')); paint(); },
      'add-box': () => { mode = mode === 'add-box' ? '' : 'add-box'; hint(t('Tap the page where the box goes.')); paint(); },
      'add-pic': () => api.pick('image/*', async (fs) => {
        if (!fs[0]) return;
        try { pending = await picFor(fs[0]); mode = 'add-pic'; hint(t('Tap the page where the picture goes.')); paint(); } catch (err) { api.say(err.message); }
      }),
      save,
    });
    return { paint, set, save, show, items, add: (it) => add(it), view: () => view, at: () => at };
  }

  // =================== 2. PDF table to Excel ===================
  // The words of a page in rows (by height) and cells (by the gaps between words)
  function rowsOf(words) {
    const sorted = words.slice().sort((a, b) => a.y - b.y || a.x - b.x);
    const rows = [];
    for (const w of sorted) {
      const r = rows.find((x) => Math.abs(x.y - w.y) <= Math.max(2, Math.min(x.h, w.h) * 0.5));
      if (r) { r.words.push(w); r.y = (r.y * (r.words.length - 1) + w.y) / r.words.length; } else rows.push({ y: w.y, h: w.h, words: [w] });
    }
    rows.sort((a, b) => a.y - b.y);
    return rows.map((r) => {
      const ws = r.words.sort((a, b) => a.x - b.x);
      const cells = [];
      for (const w of ws) {
        const c = cells[cells.length - 1];
        // A gap wider than about one letter starts a new cell
        if (c && w.x - (c.x + c.w) < Math.max(3, w.h * 0.8)) { c.text += (w.x - (c.x + c.w) > w.h * 0.15 ? ' ' : '') + w.str; c.w = w.x + w.w - c.x; } else cells.push({ x: w.x, w: w.w, text: w.str });
      }
      return cells.map((c) => ({ ...c, text: c.text.trim() })).filter((c) => c.text);
    }).filter((r) => r.length);
  }
  // Columns: the left-to-right spans of the cells of rows with two or more cells, joined where they overlap (so
  // right-aligned numbers and their header share a column); each cell goes in the column it overlaps most
  function tableOf(rows) {
    const spans = rows.filter((r) => r.length > 1).flat().map((c) => [c.x, c.x + c.w]).sort((a, b) => a[0] - b[0]);
    const cols = [];
    for (const [a, b] of spans) { const c = cols[cols.length - 1]; if (c && a <= c[1] + 1) c[1] = Math.max(c[1], b); else cols.push([a, b]); }
    if (!cols.length) cols.push([0, 1e6]);
    const at = (c) => {
      let best = 0, score = -Infinity;
      cols.forEach(([a, b], i) => {
        const over = Math.min(b, c.x + c.w) - Math.max(a, c.x);
        const s = over > 0 ? over : -Math.min(Math.abs(c.x - b), Math.abs(a - (c.x + c.w)));
        if (s > score) { score = s; best = i; }
      });
      return best;
    };
    return rows.map((r) => {
      const out = new Array(cols.length).fill('');
      // A row with one cell (a title, a sentence) goes in the column where it starts
      for (const c of r) { const i = r.length === 1 ? at({ x: c.x, w: 1 }) : at(c); out[i] = out[i] ? `${out[i]} ${c.text}` : c.text; }
      while (out.length && out[out.length - 1] === '') out.pop();
      return out;
    });
  }
  // "1,234.50", "(12)", "-3.5", "45%" as numbers; anything else stays words
  function numberOf(s) {
    const x = String(s).trim();
    if (!/^[-+(]?[$€£¥]?\s?\d[\d,]*(\.\d+)?\)?%?$/.test(x) || /^0\d/.test(x.replace(/^[-+($€£¥\s]+/, '')) && !/\./.test(x)) return null;
    if (/,\d{1,2}$/.test(x) && !/\./.test(x)) return null; // 1,5 (a comma for the decimal point) stays words
    let n = Number(x.replace(/[$€£¥,()%\s+]/g, ''));
    if (!Number.isFinite(n)) return null;
    if (/^\(.*\)$/.test(x.replace(/%$/, ''))) n = -Math.abs(n);
    if (/%$/.test(x)) n /= 100;
    return { n, pct: /%$/.test(x) };
  }
  async function pdfTables(f, onStep = () => {}) {
    const doc = await openPdf(f);
    const pages = [];
    try {
      const lib = window.pdfjsLib;
      for (let p = 1; p <= Math.min(doc.numPages, 300); p++) {
        onStep(p, doc.numPages);
        const page = await doc.getPage(p);
        const vp = page.getViewport({ scale: 1 });
        const tc = await page.getTextContent();
        const words = [];
        for (const it of tc.items) {
          if (!it.str || !it.str.trim()) continue;
          const m = lib.Util.transform(vp.transform, it.transform);
          const h = Math.hypot(m[2], m[3]) || 10;
          words.push({ x: m[4], y: m[5] - h, w: it.width || h * it.str.length * 0.5, h, str: it.str });
        }
        const rows = tableOf(rowsOf(words));
        if (rows.length) pages.push({ page: p, rows });
        if (p % 5 === 0) await tick();
      }
    } finally { doc.destroy?.(); }
    return pages;
  }
  const xmlEsc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c])).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '');
  const colName = (i) => { let s = ''; i++; while (i) { const m = (i - 1) % 26; s = String.fromCharCode(65 + m) + s; i = Math.floor((i - 1) / 26); } return s; };
  // An .xlsx file: sheets = [{ name, rows: [[cell…]] }]
  async function xlsx(sheets) {
    if (!window.More) await loadMore();
    const sheetXml = (rows) => {
      const widths = [];
      const body = rows.map((r, ri) => `<row r="${ri + 1}">${r.map((v, ci) => {
        if (v === '' || v == null) return '';
        widths[ci] = Math.max(widths[ci] || 8, Math.min(60, String(v).length + 2));
        const ref = `${colName(ci)}${ri + 1}`;
        const num = numberOf(v);
        if (num) return `<c r="${ref}"${num.pct ? ' s="1"' : ''}><v>${num.n}</v></c>`;
        return `<c r="${ref}" t="inlineStr"><is><t xml:space="preserve">${xmlEsc(v)}</t></is></c>`;
      }).join('')}</row>`).join('');
      const cols = widths.length ? `<cols>${widths.map((w, i) => `<col min="${i + 1}" max="${i + 1}" width="${w || 8}" customWidth="1"/>`).join('')}</cols>` : '';
      return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">${cols}<sheetData>${body}</sheetData></worksheet>`;
    };
    const enc = (s) => new Blob([s], { type: 'application/xml' });
    const files = [
      { name: '[Content_Types].xml', blob: enc(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>${sheets.map((s, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join('')}</Types>`) },
      { name: '_rels/.rels', blob: enc('<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>') },
      { name: 'xl/workbook.xml', blob: enc(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets>${sheets.map((s, i) => `<sheet name="${xmlEsc(String(s.name).replace(/[\\/?*[\]:]/g, ' ').slice(0, 31))}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join('')}</sheets></workbook>`) },
      { name: 'xl/_rels/workbook.xml.rels', blob: enc(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${sheets.map((s, i) => `<Relationship Id="rId${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join('')}<Relationship Id="rId${sheets.length + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>`) },
      { name: 'xl/styles.xml', blob: enc('<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><fonts count="1"><font><sz val="11"/><name val="Calibri"/></font></fonts><fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills><borders count="1"><border/></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="2"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="10" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/></cellXfs></styleSheet>') },
      ...sheets.map((s, i) => ({ name: `xl/worksheets/sheet${i + 1}.xml`, blob: enc(sheetXml(s.rows)) })),
    ];
    const zip = await window.More.makeZip(files);
    return new Blob([zip], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
  }
  function tableHtml(rows, max = 40) {
    return `<table>${rows.slice(0, max).map((r) => `<tr>${r.map((c) => `<td${numberOf(c) ? ' class="n"' : ''}>${esc(c)}</td>`).join('')}</tr>`).join('')}</table>`;
  }
  function mountPdfXls(pane) {
    let file = null;
    pane.innerHTML = `<p class="muted small" data-k="about"></p>
      <div class="s9-row">${btn('pick', t('Choose a PDF'))}<span class="small s9-name"></span></div>
      <div class="s9-row"><label><input type="checkbox" data-s9="one"> <span data-k="one"></span></label></div>
      <div class="s9-row">${btn('go', t('Make the Excel file'), 'btn')}</div>
      <div class="s9-table" hidden></div>`;
    $('[data-k=about]', pane).textContent = t('Turn the tables in a PDF into an Excel file you can work with: each page becomes a sheet, numbers stay numbers. Read on this device.');
    $('[data-k=one]', pane).textContent = t('All pages in one sheet');
    const paint = () => {
      $('.s9-name', pane).textContent = file ? file.name : '';
      $('[data-s9=go]', pane).disabled = api.busy() || !file;
    };
    const set = (f, one) => { if (f && isPdf(f)) file = f; if (one != null) $('[data-s9=one]', pane).checked = one; $('.s9-table', pane).hidden = true; api.setResults([]); paint(); };
    const run = async () => {
      if (!file || api.busy()) return;
      api.setBusy(true);
      try {
        const pages = await pdfTables(file, (p, n) => api.say(t('Reading page {i} of {n}…', { i: p, n })));
        if (!pages.length) throw mine(t('{name} has no text to read (a scan is only pictures). Make it searchable first: File tools, PDF, Scan to PDF.', { name: file.name }));
        const one = $('[data-s9=one]', pane).checked;
        const sheets = one ? [{ name: baseName(file.name), rows: pages.flatMap((p, i) => (i ? [[], ...p.rows] : p.rows)) }] : pages.map((p) => ({ name: t('Page {n}', { n: p.page }), rows: p.rows }));
        const blob = await xlsx(sheets);
        const out = new File([blob], `${baseName(file.name)}.xlsx`, { type: blob.type });
        const nrows = pages.reduce((s, p) => s + p.rows.length, 0);
        out.note = `${t('{n} rows', { n: nrows })} · ${size(out.size)}`;
        const tb = $('.s9-table', pane);
        tb.innerHTML = tableHtml(pages[0].rows);
        tb.hidden = false;
        api.setResults([out]);
        api.say(t('Done: {n} pages, {r} rows.', { n: pages.length, r: nrows }));
        stat('ftpdfxls', pages.length);
      } catch (err) {
        if (!err?.mine) console.warn('PDF to Excel', err);
        api.say(err?.mine ? err.message : t('Something went wrong. Try again.'));
      } finally { api.setBusy(false); }
    };
    on(pane, { pick: () => api.pick('application/pdf,.pdf', (fs) => set(fs[0])), go: run });
    return { paint, set, run };
  }

  // =================== 3. Colour old photos ===================
  let ortP = null, colourS = null;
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
  function colourSession() {
    if (!colourS) {
      colourS = (async () => {
        const ort = await ortReady();
        const res = await fetch(COLOUR_MODEL);
        if (!res.ok) throw new Error('model ' + res.status);
        return ort.InferenceSession.create(new Uint8Array(await res.arrayBuffer()), { executionProviders: ['wasm'], graphOptimizationLevel: 'all' });
      })();
      colourS.catch(() => { colourS = null; });
    }
    return colourS;
  }
  // sRGB 0..255 <-> CIE Lab (D65)
  const LIN = new Float32Array(256).map((_, i) => { const c = i / 255; return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; });
  const fLab = (v) => (v > 0.008856 ? Math.cbrt(v) : 7.787 * v + 16 / 116);
  const lightOf = (r, g, b) => 116 * fLab(0.2126 * LIN[r] + 0.7152 * LIN[g] + 0.0722 * LIN[b]) - 16;
  function labToRgb(L, a, b, out, o) {
    const fy = (L + 16) / 116, fx = fy + a / 500, fz = fy - b / 200;
    const inv = (f) => (f > 0.206893 ? f * f * f : (f - 16 / 116) / 7.787);
    const X = 0.95047 * inv(fx), Y = inv(fy), Z = 1.08883 * inv(fz);
    const rl = 3.2404542 * X - 1.5371385 * Y - 0.4985314 * Z;
    const gl = -0.969266 * X + 1.8760108 * Y + 0.041556 * Z;
    const bl = 0.0556434 * X - 0.2040259 * Y + 1.0572252 * Z;
    const g = (c) => { c = c <= 0.0031308 ? 12.92 * c : 1.055 * c ** (1 / 2.4) - 0.055; return c <= 0 ? 0 : c >= 1 ? 255 : Math.round(c * 255); };
    out[o] = g(rl); out[o + 1] = g(gl); out[o + 2] = g(bl);
  }
  const COLOUR_MAX = 16e6;
  const NET = 256;
  // The photo coloured: the AI guesses a and b (the colours) at 256 × 256; L (light) stays the photo's own.
  // strength 0..1.5 makes the colours weaker or stronger.
  async function colourPhoto(src, strength = 1) {
    const s = await colourSession();
    const W = src.width, H = src.height;
    const small = canvasOf(NET, NET);
    const sg = ctxOf(small);
    sg.imageSmoothingQuality = 'high';
    sg.drawImage(src, 0, 0, NET, NET);
    const sd = sg.getImageData(0, 0, NET, NET).data;
    const L = new Float32Array(NET * NET);
    for (let i = 0; i < L.length; i++) L[i] = lightOf(sd[i * 4], sd[i * 4 + 1], sd[i * 4 + 2]);
    const ort = window.ort;
    const res = await s.run({ [s.inputNames[0]]: new ort.Tensor('float32', L, [1, 1, NET, NET]) });
    const ab = res[s.outputNames[0]].data; // 1 × 2 × 256 × 256
    const g = ctxOf(src);
    const img = g.getImageData(0, 0, W, H);
    const d = img.data;
    const kx = NET / W, ky = NET / H, A = NET * NET;
    for (let y = 0; y < H; y++) {
      const fy = Math.min(NET - 1, Math.max(0, (y + 0.5) * ky - 0.5));
      const y0 = Math.floor(fy), y1 = Math.min(NET - 1, y0 + 1), wy = fy - y0;
      for (let x = 0; x < W; x++) {
        const fx = Math.min(NET - 1, Math.max(0, (x + 0.5) * kx - 0.5));
        const x0 = Math.floor(fx), x1 = Math.min(NET - 1, x0 + 1), wx = fx - x0;
        const i00 = y0 * NET + x0, i01 = y0 * NET + x1, i10 = y1 * NET + x0, i11 = y1 * NET + x1;
        const bil = (o) => (ab[o + i00] * (1 - wx) + ab[o + i01] * wx) * (1 - wy) + (ab[o + i10] * (1 - wx) + ab[o + i11] * wx) * wy;
        const p = (y * W + x) * 4;
        labToRgb(lightOf(d[p], d[p + 1], d[p + 2]), bil(0) * strength, bil(A) * strength, d, p);
      }
      if (y % 256 === 255) await tick();
    }
    const out = canvasOf(W, H);
    ctxOf(out).putImageData(img, 0, 0);
    return out;
  }
  function mountColour(pane) {
    let files = [];
    pane.innerHTML = `<p class="muted small" data-k="about"></p>
      <div class="s9-row">${btn('pick', t('Choose photos'))}<span class="small s9-sum"></span></div>
      <div class="s9-row"><label><span data-k="str"></span><select data-s9="str"><option value="0.8"></option><option value="1" selected></option><option value="1.3"></option></select></label></div>
      <div class="s9-row">${btn('go', t('Colour them'), 'btn')}</div>
      <div class="s9-stage" hidden></div>`;
    $('[data-k=about]', pane).textContent = t('Bring colour to black-and-white photos. An AI on this device guesses the colours; nothing is uploaded.');
    $('[data-k=str]', pane).textContent = t('Colours');
    const o = $('[data-s9=str]', pane).options;
    o[0].textContent = t('Soft'); o[1].textContent = t('Normal'); o[2].textContent = t('Strong');
    const paint = () => {
      $('[data-s9=go]', pane).disabled = api.busy() || !files.length;
      $('.s9-sum', pane).textContent = files.length ? t('{n} photos', { n: files.length }) : '';
    };
    const set = (fs) => { files = fs.filter(isPhoto).slice(0, 20); api.setResults([]); paint(); };
    const run = async () => {
      if (!files.length || api.busy()) return;
      api.setBusy(true);
      const made = [];
      try {
        api.say(t('Getting the AI ready (about 39 MB, only the first time)…'));
        await colourSession();
        const k = Number($('[data-s9=str]', pane).value) || 1;
        for (let i = 0; i < files.length; i++) {
          api.say(t('Colouring {i} of {n}…', { i: i + 1, n: files.length }));
          await tick();
          let src;
          try { src = await photoCanvas(files[i], COLOUR_MAX); } catch { continue; }
          const c = await colourPhoto(src, k);
          if (i === 0) showIn($('.s9-stage', pane), c);
          const f = new File([await blobOf(c, 'image/jpeg', 0.92)], `${baseName(files[i].name)} (colour).jpg`, { type: 'image/jpeg' });
          f.note = `${c.width} × ${c.height} · ${size(f.size)}`;
          made.push(f);
          src.width = src.height = c.width = c.height = 0;
        }
        api.setResults(made);
        api.say(made.length ? t('Done: {n} pictures.', { n: made.length }) : t('These pictures could not be opened in this browser.'));
        if (made.length) stat('ftcolour', made.length);
      } catch (err) {
        console.warn('Colour', err);
        api.say(err?.mine ? err.message : t('Something went wrong. Try again.'));
      } finally { api.setBusy(false); }
    };
    on(pane, { pick: () => api.pick('image/*', set), go: run });
    return { paint, set, run };
  }

  // =================== 4. Instagram grid ===================
  const GRIDS = { g3: [3, 1], g6: [3, 2], g9: [3, 3], c2: [2, 1], c3: [3, 1], c4: [4, 1], c5: [5, 1] };
  // The pieces of a photo: grids are squares (posted last piece first), carousels 4:5 slides left to right
  function gridPieces(src, kind = 'g9') {
    const [cols, rows] = GRIDS[kind] || GRIDS.g9;
    const carousel = kind[0] === 'c';
    const cw = 1080, ch = carousel ? 1350 : 1080;
    const aw = cols * cw, ah = rows * ch;
    // The biggest part of the photo with the grid's shape, from the middle
    const k = Math.min(src.width / aw, src.height / ah);
    const sw = aw * k, sh = ah * k, sx = (src.width - sw) / 2, sy = (src.height - sh) / 2;
    const out = [];
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        const p = canvasOf(cw, ch);
        const g = p.getContext('2d');
        g.imageSmoothingQuality = 'high';
        g.drawImage(src, sx + c * cw * k, sy + r * ch * k, cw * k, ch * k, 0, 0, cw, ch);
        out.push({ canvas: p, r, c });
      }
    }
    // A profile shows the newest post first (top left), so the bottom right piece is posted first
    if (!carousel) out.reverse();
    return { pieces: out, cols, rows, carousel, crop: { sx, sy, sw, sh } };
  }
  function mountGrid(pane) {
    let file = null, src = null;
    pane.innerHTML = `<p class="muted small" data-k="about"></p>
      <div class="s9-row">${btn('pick', t('Choose a photo'))}<span class="small s9-name"></span></div>
      <div class="s9-row"><label><span data-k="kind"></span><select data-s9="kind">${Object.keys(GRIDS).map((k) => `<option value="${k}"${k === 'g9' ? ' selected' : ''}></option>`).join('')}</select></label></div>
      <div class="s9-stage" hidden><div class="s9-grid"></div></div>
      <div class="s9-row">${btn('go', t('Cut the photo'), 'btn')}</div>`;
    $('[data-k=about]', pane).textContent = t('Cut one photo into squares for your Instagram profile grid, or into slides for a carousel that moves across the picture.');
    $('[data-k=kind]', pane).textContent = t('Cut into');
    const names = { g3: t('Grid: 3 squares (1 row)'), g6: t('Grid: 6 squares (2 rows)'), g9: t('Grid: 9 squares (3 rows)'), c2: t('Carousel: {n} slides', { n: 2 }), c3: t('Carousel: {n} slides', { n: 3 }), c4: t('Carousel: {n} slides', { n: 4 }), c5: t('Carousel: {n} slides', { n: 5 }) };
    for (const o of $('[data-s9=kind]', pane).options) o.textContent = names[o.value];
    const preview = () => {
      const stage = $('.s9-stage', pane);
      if (!src) { stage.hidden = true; return; }
      const kind = $('[data-s9=kind]', pane).value;
      const [cols, rows] = GRIDS[kind];
      const carousel = kind[0] === 'c';
      const aw = cols * 1080, ah = rows * (carousel ? 1350 : 1080), k = Math.min(src.width / aw, src.height / ah);
      const crop = { sx: (src.width - aw * k) / 2, sy: (src.height - ah * k) / 2, sw: aw * k, sh: ah * k };
      const holder = $('.s9-grid', pane);
      const c = canvasOf(1, 1);
      const K = Math.min(1, 600 / Math.max(crop.sw, crop.sh));
      c.width = Math.round(crop.sw * K); c.height = Math.round(crop.sh * K);
      c.getContext('2d').drawImage(src, crop.sx, crop.sy, crop.sw, crop.sh, 0, 0, c.width, c.height);
      holder.innerHTML = '';
      holder.appendChild(c);
      for (let i = 1; i < cols; i++) holder.insertAdjacentHTML('beforeend', `<i style="left:${i / cols * 100}%;top:0;bottom:0;width:2px"></i>`);
      for (let i = 1; i < rows; i++) holder.insertAdjacentHTML('beforeend', `<i style="top:${i / rows * 100}%;left:0;right:0;height:2px"></i>`);
      const n = cols * rows;
      for (let r = 0; r < rows; r++) for (let q = 0; q < cols; q++) {
        const num = carousel ? r * cols + q + 1 : n - (r * cols + q);
        holder.insertAdjacentHTML('beforeend', `<b style="left:calc(${(q + 0.5) / cols * 100}% - 13px);top:calc(${(r + 0.5) / rows * 100}% - 13px)">${num}</b>`);
      }
      stage.hidden = false;
    };
    const paint = () => {
      $('.s9-name', pane).textContent = file ? file.name : '';
      $('[data-s9=go]', pane).disabled = api.busy() || !src;
    };
    const set = async (f, kind) => {
      if (kind) $('[data-s9=kind]', pane).value = kind;
      if (f && isPhoto(f)) {
        try { src = await photoCanvas(f, 40e6); file = f; } catch (err) { api.say(err.message); }
      }
      api.setResults([]);
      preview();
      paint();
    };
    const run = async () => {
      if (!src || api.busy()) return;
      api.setBusy(true);
      try {
        const kind = $('[data-s9=kind]', pane).value;
        const { pieces, carousel } = gridPieces(src, kind);
        const made = [];
        for (const [i, p] of pieces.entries()) {
          const name = carousel ? t('slide {i} of {n}', { i: i + 1, n: pieces.length }) : t('post {i} of {n}', { i: i + 1, n: pieces.length });
          const f = new File([await blobOf(p.canvas, 'image/jpeg', 0.92)], `${baseName(file.name)} (${name}).jpg`, { type: 'image/jpeg' });
          f.note = `${p.canvas.width} × ${p.canvas.height} · ${size(f.size)}`;
          made.push(f);
        }
        api.setResults(made);
        api.say(carousel ? t('Done: {n} slides. Post them together as one carousel, in number order.', { n: made.length }) : t('Done: {n} squares. Post them one by one in number order (1 first), so they line up on your profile.', { n: made.length }));
        stat('ftgrid', made.length);
      } catch (err) {
        console.warn('Grid', err);
        api.say(t('Something went wrong. Try again.'));
      } finally { api.setBusy(false); }
    };
    pane.addEventListener('change', (e) => { if (e.target.closest('[data-s9=kind]')) preview(); });
    on(pane, { pick: () => api.pick('image/*', (fs) => set(fs[0])), go: run });
    return { paint, set, run };
  }

  // =================== 5. Picture to SVG ===================
  const SVG_SIDE = 1000;
  // Otsu's threshold: the grey that best splits dark from light
  function otsu(d) {
    const hist = new Array(256).fill(0);
    let n = 0;
    for (let i = 0; i < d.length; i += 4) { if (d[i + 3] < 128) continue; hist[Math.round(d[i] * 0.299 + d[i + 1] * 0.587 + d[i + 2] * 0.114)]++; n++; }
    let sum = 0; for (let i = 0; i < 256; i++) sum += i * hist[i];
    let sB = 0, wB = 0, best = 0, th = 128;
    for (let i = 0; i < 256; i++) {
      wB += hist[i]; if (!wB) continue;
      const wF = n - wB; if (!wF) break;
      sB += i * hist[i];
      const mB = sB / wB, mF = (sum - sB) / wF, v = wB * wF * (mB - mF) ** 2;
      if (v > best) { best = v; th = i; }
    }
    return th;
  }
  // kind: 'bw' (black shapes, nothing behind), or 4 / 8 / 16 colours
  async function traceSvg(src, kind = 'bw', smooth = 1) {
    await loadScript(TRACER);
    const T = window.ImageTracer;
    if (!T) throw mine(t('Something went wrong. Try again.'));
    const k = Math.min(1, SVG_SIDE / Math.max(src.width, src.height));
    const c = canvasOf(Math.max(1, Math.round(src.width * k)), Math.max(1, Math.round(src.height * k)));
    const g = ctxOf(c);
    g.imageSmoothingQuality = 'high';
    g.drawImage(src, 0, 0, c.width, c.height);
    const img = g.getImageData(0, 0, c.width, c.height);
    const opts = { ltres: smooth, qtres: smooth, pathomit: Math.round(8 * smooth), rightangleenhance: true, colorsampling: 2, colorquantcycles: 3, blurradius: 0, strokewidth: 0, linefilter: smooth > 1, scale: 1 / k, roundcoords: 1, viewbox: true, desc: false };
    if (kind === 'bw') {
      const th = otsu(img.data);
      const d = img.data;
      for (let i = 0; i < d.length; i += 4) {
        const dark = d[i + 3] >= 128 && d[i] * 0.299 + d[i + 1] * 0.587 + d[i + 2] * 0.114 < th;
        d[i] = d[i + 1] = d[i + 2] = dark ? 0 : 255;
        d[i + 3] = 255;
      }
      opts.pal = [{ r: 0, g: 0, b: 0, a: 255 }, { r: 255, g: 255, b: 255, a: 255 }];
      opts.colorsampling = 0;
      opts.colorquantcycles = 1;
    } else opts.numberofcolors = Number(kind) || 8;
    await tick();
    let svg = T.imagedataToSVG(img, opts);
    // Black and white: the white shapes are the background, left out
    if (kind === 'bw') svg = svg.replace(/<path[^>]*fill="rgb\(255,255,255\)"[^>]*\/>/g, '');
    svg = svg.replace(/<path[^>]*opacity="0"[^>]*\/>/g, '');
    return { svg, paths: (svg.match(/<path/g) || []).length, w: Math.round(c.width / k), h: Math.round(c.height / k) };
  }
  function mountSvg(pane) {
    let file = null, src = null, url = '';
    pane.innerHTML = `<p class="muted small" data-k="about"></p>
      <div class="s9-row">${btn('pick', t('Choose a picture'))}<span class="small s9-name"></span></div>
      <div class="s9-row"><label><span data-k="kind"></span><select data-s9="kind"><option value="bw" selected></option><option value="4"></option><option value="8"></option><option value="16"></option></select></label>
        <label><span data-k="smooth"></span><select data-s9="smooth"><option value="0.5"></option><option value="1" selected></option><option value="2"></option></select></label></div>
      <div class="s9-row">${btn('go', t('Make the SVG'), 'btn')}</div>
      <div class="s9-stage" hidden><img alt=""></div>`;
    $('[data-k=about]', pane).textContent = t('Turn a logo, drawing or signature into an SVG that stays sharp at any size, for printing, cutting machines and stickers. Made on this device.');
    $('[data-k=kind]', pane).textContent = t('Colours');
    $('[data-k=smooth]', pane).textContent = t('Detail');
    const ko = $('[data-s9=kind]', pane).options;
    ko[0].textContent = t('Black shapes only'); ko[1].textContent = t('{n} colours', { n: 4 }); ko[2].textContent = t('{n} colours', { n: 8 }); ko[3].textContent = t('{n} colours', { n: 16 });
    const so = $('[data-s9=smooth]', pane).options;
    so[0].textContent = t('More detail'); so[1].textContent = t('Normal'); so[2].textContent = t('Smoother');
    const paint = () => {
      $('.s9-name', pane).textContent = file ? file.name : '';
      $('[data-s9=go]', pane).disabled = api.busy() || !src;
    };
    const set = async (f, kind, smooth) => {
      if (kind) $('[data-s9=kind]', pane).value = String(kind);
      if (smooth) $('[data-s9=smooth]', pane).value = String(smooth);
      if (f && isPhoto(f)) { try { src = await photoCanvas(f, 16e6); file = f; } catch (err) { api.say(err.message); } }
      api.setResults([]);
      paint();
    };
    const run = async () => {
      if (!src || api.busy()) return;
      api.setBusy(true);
      api.say(t('Tracing the shapes…'));
      try {
        const r = await traceSvg(src, $('[data-s9=kind]', pane).value, Number($('[data-s9=smooth]', pane).value) || 1);
        const blob = new Blob([r.svg], { type: 'image/svg+xml' });
        const out = new File([blob], `${baseName(file.name)}.svg`, { type: 'image/svg+xml' });
        out.note = `${t('{n} shapes', { n: r.paths })} · ${size(out.size)}`;
        if (url) URL.revokeObjectURL(url);
        url = URL.createObjectURL(blob);
        const stage = $('.s9-stage', pane);
        $('img', stage).src = url;
        stage.hidden = false;
        api.setResults([out]);
        api.say(t('Done: {n} shapes.', { n: r.paths }));
        stat('ftsvg');
      } catch (err) {
        console.warn('SVG', err);
        api.say(err?.mine ? err.message : t('Something went wrong. Try again.'));
      } finally { api.setBusy(false); }
    };
    on(pane, { pick: () => api.pick('image/*', (fs) => set(fs[0])), go: run });
    return { paint, set, run };
  }

  // =================== 6. Subtitles on the video ===================
  const TIME = /(?:(\d+):)?(\d{1,2}):(\d{2})[.,](\d{1,3})/;
  const secOf = (m) => (Number(m[1] || 0) * 3600) + Number(m[2]) * 60 + Number(m[3]) + Number(m[4].padEnd(3, '0')) / 1000;
  // The cues of an .srt or .vtt file: [{ from, to, text }]
  function parseCues(text) {
    const out = [];
    const blocks = String(text).replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n').split(/\n{2,}/);
    for (const b of blocks) {
      const lines = b.split('\n');
      const i = lines.findIndex((l) => /-->/.test(l));
      if (i < 0) continue;
      const [a, z] = lines[i].split('-->');
      const ma = TIME.exec(a), mz = TIME.exec(z || '');
      if (!ma || !mz) continue;
      const words = lines.slice(i + 1).join('\n').replace(/<[^>]+>/g, '').replace(/\{\\[^}]*\}/g, '').trim();
      if (words) out.push({ from: secOf(ma), to: secOf(mz), text: words });
    }
    return out.sort((x, y) => x.from - y.from);
  }
  const SUB_SIZES = { s: 0.042, m: 0.055, l: 0.07 };
  const RTL = /[\u0590-\u08ff\ufb1d-\ufdff\ufe70-\ufeff]/;
  // Wrap words to lines no wider than max (measured with the canvas's font)
  function wrapLines(g, text, max) {
    const out = [];
    for (const para of String(text).split('\n')) {
      let line = '';
      for (const w of para.split(/\s+/).filter(Boolean)) {
        const tryL = line ? `${line} ${w}` : w;
        if (line && g.measureText(tryL).width > max) { out.push(line); line = w; } else line = tryL;
      }
      if (line) out.push(line);
    }
    return out;
  }
  // The words of a cue drawn at the bottom (or the top) of a frame: white with a black edge, or on a dark box
  function drawCue(g, W, H, text, opts = {}) {
    const px = Math.max(12, Math.round(Math.min(W, H * 1.2) * (SUB_SIZES[opts.size] || SUB_SIZES.m)));
    g.save();
    g.font = `700 ${px}px system-ui, "Segoe UI", Roboto, "Noto Sans", "Noto Sans Arabic", Arial, sans-serif`;
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.direction = RTL.test(text) ? 'rtl' : 'ltr';
    const lines = wrapLines(g, text, W * 0.88);
    const lh = px * 1.25;
    const y0 = opts.top ? H * 0.06 + lh / 2 : H - H * 0.07 - lh * (lines.length - 0.5);
    lines.forEach((l, i) => {
      const y = y0 + i * lh;
      if (opts.box) {
        const w = g.measureText(l).width + px * 0.6;
        g.fillStyle = 'rgba(0,0,0,.62)';
        g.fillRect(W / 2 - w / 2, y - lh / 2, w, lh);
      } else {
        g.lineJoin = 'round';
        g.lineWidth = Math.max(2, px * 0.16);
        g.strokeStyle = '#000';
        g.strokeText(l, W / 2, y);
      }
      g.fillStyle = opts.colour || '#fff';
      g.fillText(l, W / 2, y);
    });
    g.restore();
  }
  async function burnSubs(file, cues, opts = {}, onStep = () => {}, stopped = () => false) {
    await loadScript(MEDIABUNNY);
    const M = window.Mediabunny;
    if (!M || !window.VideoEncoder) throw mine(t('This browser can\'t change this video. Chrome, Edge and Safari can.'));
    const input = new M.Input({ source: new M.BlobSource(file), formats: [M.MP4, M.QTFF, M.WEBM, M.MATROSKA] });
    try {
      const vt = await input.getPrimaryVideoTrack();
      if (!vt) throw mine(t('{name} can\'t be read here.', { name: file.name }));
      const first = await vt.getFirstTimestamp().catch(() => 0);
      const k = Math.min(1, 1920 / Math.max(vt.displayWidth, vt.displayHeight));
      const W = even(vt.displayWidth * k), H = even(vt.displayHeight * k);
      const canvas = canvasOf(W, H);
      const g = canvas.getContext('2d');
      let ci = 0;
      const output = new M.Output({ format: new M.Mp4OutputFormat({ fastStart: 'in-memory' }), target: new M.BufferTarget() });
      const conv = await M.Conversion.init({ input, output, showWarnings: false, tracks: 'primary',
        video: { width: W, height: H, fit: 'fill', process: (sample) => {
          const ts = sample.timestamp - first;
          g.drawImage(sample.toCanvasImageSource(), 0, 0, W, H);
          while (ci > 0 && cues[ci - 1] && cues[ci - 1].from > ts) ci--;
          while (ci < cues.length && cues[ci].to <= ts) ci++;
          const cue = cues[ci];
          if (cue && cue.from <= ts && ts < cue.to) drawCue(g, W, H, cue.text, opts);
          return canvas;
        } } });
      if (!conv.isValid || !conv.utilizedTracks.some((tr) => tr.type === 'video')) throw mine(t('This browser can\'t change this video. Chrome, Edge and Safari can.'));
      conv.onProgress = (p) => { onStep(p); if (stopped()) conv.cancel(); };
      await conv.execute();
      const buf = output.target.buffer;
      if (!buf || !buf.byteLength) throw mine(t('Something went wrong. Try again.'));
      const out = new File([buf], `${baseName(file.name)} (subtitles).mp4`, { type: 'video/mp4' });
      out.note = `${W} × ${H} · ${size(out.size)}`;
      return out;
    } finally { try { input.dispose(); } catch {} }
  }
  function mountBurn(pane) {
    let video = null, cues = null, cueName = '';
    pane.innerHTML = `<p class="muted small" data-k="about"></p>
      <div class="s9-row">${btn('pick', t('Choose a video'))}<span class="small s9-name"></span></div>
      <div class="s9-row">${btn('subs', t('Choose subtitles (.srt or .vtt)'))}${btn('ai', t('Make them with AI'))}<span class="small s9-subs"></span></div>
      <div class="s9-row"><label><span data-k="size"></span><select data-s9="size"><option value="s"></option><option value="m" selected></option><option value="l"></option></select></label>
        <label><span data-k="place"></span><select data-s9="place"><option value="b" selected></option><option value="t"></option></select></label>
        <label><input type="checkbox" data-s9="box"> <span data-k="box"></span></label></div>
      <div class="s9-stage" hidden></div>
      <div class="s9-row">${btn('go', t('Put them on the video'), 'btn')}</div>`;
    $('[data-k=about]', pane).textContent = t('Write subtitles onto the video itself, so they show everywhere: WhatsApp Status, Reels, TikTok. Use an .srt file or let the AI on this device make them.');
    $('[data-k=size]', pane).textContent = t('Size');
    $('[data-k=place]', pane).textContent = t('Place');
    $('[data-k=box]', pane).textContent = t('Dark box behind the words');
    const so = $('[data-s9=size]', pane).options;
    so[0].textContent = t('Small'); so[1].textContent = t('Medium'); so[2].textContent = t('Large');
    const po = $('[data-s9=place]', pane).options;
    po[0].textContent = t('Bottom'); po[1].textContent = t('Top');
    const opts = () => ({ size: $('[data-s9=size]', pane).value, top: $('[data-s9=place]', pane).value === 't', box: $('[data-s9=box]', pane).checked });
    // A still of the video with the first words on it
    const preview = async () => {
      const stage = $('.s9-stage', pane);
      if (!video || !cues?.length) { stage.hidden = true; return; }
      try {
        const url = URL.createObjectURL(video);
        const v = Object.assign(document.createElement('video'), { muted: true, playsInline: true, preload: 'auto', src: url });
        await new Promise((r, j) => { v.onloadeddata = r; v.onerror = j; setTimeout(r, 4000); });
        v.currentTime = Math.min((cues[0].from + cues[0].to) / 2, (v.duration || 1) - 0.1);
        await new Promise((r) => { v.onseeked = r; setTimeout(r, 3000); });
        const k = Math.min(1, 640 / Math.max(v.videoWidth || 640, v.videoHeight || 360));
        const c = canvasOf(Math.round((v.videoWidth || 640) * k), Math.round((v.videoHeight || 360) * k));
        const g = c.getContext('2d');
        g.drawImage(v, 0, 0, c.width, c.height);
        drawCue(g, c.width, c.height, cues[0].text, opts());
        showIn(stage, c);
        URL.revokeObjectURL(url);
      } catch {}
    };
    const paint = () => {
      $('.s9-name', pane).textContent = video ? video.name : '';
      $('.s9-subs', pane).textContent = cues ? t('{name}: {n} subtitles', { name: cueName, n: cues.length }) : '';
      $('[data-s9=go]', pane).disabled = api.busy() || !video || !cues?.length;
      $('[data-s9=ai]', pane).disabled = api.busy() || !video;
    };
    const setVideo = (f) => { if (f) { video = f; api.setResults([]); paint(); preview(); } };
    const setSubs = async (f, text) => {
      const list = parseCues(text ?? (window.Subs ? window.Subs.vtt(new Uint8Array(await f.arrayBuffer())) : await f.text()));
      if (!list.length) { api.say(t('No subtitles were found in {name}.', { name: f?.name || '' })); return; }
      cues = list; cueName = f?.name || t('Subtitles');
      api.say('');
      paint();
      preview();
    };
    const makeWithAi = async () => {
      if (!video || api.busy()) return;
      api.setBusy(true);
      try {
        if (!window.Ai) await loadScript('/ai.js?v=7');
        const r = await window.Ai.subtitles(video, { size: 'base' }, (msg) => api.say(msg), (p) => { if (p?.status === 'progress' && p.total) api.say(t('Downloading the AI… {n}%', { n: Math.round(p.loaded / p.total * 100) })); });
        if (!r.cues?.length) throw mine(t('No speech was heard in this recording.'));
        cues = r.cues; cueName = t('AI subtitles');
        api.say(t('{n} subtitles made. Check the look, then put them on the video.', { n: cues.length }));
        preview();
      } catch (err) {
        if (!err?.mine) console.warn('AI subtitles', err);
        api.say(err?.mine || err?.message ? err.message : t('Something went wrong. Try again.'));
      } finally { api.setBusy(false); }
    };
    const run = async () => {
      if (!video || !cues?.length || api.busy()) return;
      api.setBusy(true);
      try {
        const out = await burnSubs(video, cues, opts(), (p) => api.say(t('Writing the subtitles… {pct}%', { pct: Math.round(p * 100) })), () => pane.hidden);
        api.setResults([out]);
        api.say(t('Done. The subtitles are part of the video now.'));
        stat('ftburn');
      } catch (err) {
        if (!err?.mine) console.warn('Burn subtitles', err);
        api.say(err?.mine ? err.message : t('This browser can\'t change this video. Chrome, Edge and Safari can.'));
      } finally { api.setBusy(false); }
    };
    pane.addEventListener('change', (e) => { if (e.target.closest('[data-s9=size],[data-s9=place],[data-s9=box]')) preview(); });
    on(pane, {
      pick: () => api.pick('video/*,.mp4,.mov,.webm,.mkv,.m4v', (fs) => setVideo(fs[0])),
      subs: () => api.pick('.srt,.vtt,text/vtt,application/x-subrip', (fs) => fs[0] && setSubs(fs[0])),
      ai: makeWithAi,
      go: run,
    });
    return { paint, setVideo, setSubs, run, cues: () => cues };
  }

  // =================== 7. Remove silences ===================
  const FRAME = 0.02; // the loudness is measured every 20 ms
  const PAD = 0.15; // kept on each side of a pause
  // The parts to keep, from the loudness of each 20 ms: pauses at least `gap` seconds long are cut
  function keptParts(db, dur, gap = 0.8) {
    const sorted = Array.from(db).filter((x) => x > -100).sort((a, b) => a - b);
    const floor = sorted.length ? sorted[Math.floor(sorted.length * 0.1)] : -60;
    const th = Math.min(-26, Math.max(-52, floor + 10));
    const quiet = [];
    let s = -1;
    for (let i = 0; i <= db.length; i++) {
      const q = i < db.length && db[i] < th;
      if (q && s < 0) s = i;
      if (!q && s >= 0) {
        const a = s * FRAME, b = Math.min(dur, i * FRAME);
        if (b - a >= gap) quiet.push([a + (a > 0 ? PAD : 0), b - (b < dur - 0.01 ? PAD : 0)]);
        s = -1;
      }
    }
    const keep = [];
    let at = 0;
    for (const [a, b] of quiet) { if (a > at + 0.01) keep.push([at, a]); at = Math.max(at, b); }
    if (dur - at > 0.01) keep.push([at, dur]);
    return { keep, cut: quiet.reduce((x, [a, b]) => x + Math.max(0, b - a), 0), pauses: quiet.length, th };
  }
  async function removeSilences(file, gap = 0.8, onStep = () => {}, stopped = () => false) {
    await loadScript(MEDIABUNNY);
    const M = window.Mediabunny;
    if (!M || !window.AudioEncoder) throw mine(t('This browser can\'t change this video. Chrome, Edge and Safari can.'));
    const input = new M.Input({ source: new M.BlobSource(file), formats: M.ALL_FORMATS || [M.MP4, M.QTFF, M.WEBM, M.MATROSKA, M.MP3, M.WAVE, M.OGG, M.ADTS, M.FLAC].filter(Boolean) });
    try {
      const at = await input.getPrimaryAudioTrack().catch(() => null);
      if (!at || !(await at.canDecode())) throw mine(t('No sound could be read from {name}.', { name: file.name }));
      const vt = await input.getPrimaryVideoTrack().catch(() => null);
      const first = Math.min(await at.getFirstTimestamp().catch(() => 0), vt ? await vt.getFirstTimestamp().catch(() => 0) : Infinity);
      const dur = Math.max(0.1, (await (vt || at).computeDuration()) - first);
      // 1. How loud each 20 ms is
      onStep(t('Listening for pauses…'), 0);
      const db = new Float32Array(Math.ceil(dur / FRAME) + 1).fill(-120);
      const sums = new Float64Array(db.length), counts = new Uint32Array(db.length);
      for await (const w of new M.AudioBufferSink(at).buffers()) {
        const b = w.buffer, rate = b.sampleRate, t0 = w.timestamp - first;
        const ch = [];
        for (let c = 0; c < b.numberOfChannels; c++) ch.push(b.getChannelData(c));
        for (let i = 0; i < b.length; i += 4) {
          let v = 0;
          for (const d of ch) v += d[i];
          v /= ch.length;
          const f = Math.floor((t0 + i / rate) / FRAME);
          if (f >= 0 && f < db.length) { sums[f] += v * v; counts[f]++; }
        }
        if (stopped()) throw mine(t('Stopped.'));
      }
      for (let i = 0; i < db.length; i++) if (counts[i]) db[i] = 10 * Math.log10(sums[i] / counts[i] + 1e-12);
      const plan = keptParts(db, dur, gap);
      if (!plan.pauses) throw mine(t('No pauses longer than {s} seconds were found.', { s: Number(gap).toLocaleString() }));
      const newLen = plan.keep.reduce((s, [a, b]) => s + b - a, 0);
      // Where a time of the original lands in the new one (null when cut)
      const segs = [];
      let acc = 0;
      for (const [a, b] of plan.keep) { segs.push({ a, b, n: acc }); acc += b - a; }
      const mapT = (ts) => { for (const s of segs) if (ts >= s.a && ts < s.b) return s.n + ts - s.a; return null; };
      // 2. The new file
      const output = new M.Output({ format: new M.Mp4OutputFormat({ fastStart: 'in-memory' }), target: new M.BufferTarget() });
      let vsrc = null, g = null, W = 0, H = 0, canvas = null;
      if (vt && (await vt.canDecode())) {
        const k = Math.min(1, 1920 / Math.max(vt.displayWidth, vt.displayHeight));
        W = even(vt.displayWidth * k); H = even(vt.displayHeight * k);
        const vcodec = await M.getFirstEncodableVideoCodec(output.format.getSupportedVideoCodecs(), { width: W, height: H });
        if (!vcodec) throw mine(t('This browser can\'t change this video. Chrome, Edge and Safari can.'));
        canvas = canvasOf(W, H);
        g = canvas.getContext('2d');
        vsrc = new M.CanvasSource(canvas, { codec: vcodec, bitrate: M.QUALITY_HIGH, keyFrameInterval: 2 });
        output.addVideoTrack(vsrc, { frameRate: 30 });
      }
      const acodec = await M.getFirstEncodableAudioCodec(output.format.getSupportedAudioCodecs(), { numberOfChannels: Math.min(2, at.numberOfChannels || 2), sampleRate: at.sampleRate || 48000 });
      if (!acodec) throw mine(t('This browser can\'t change this video. Chrome, Edge and Safari can.'));
      const asrc = new M.AudioBufferSource({ codec: acodec, bitrate: M.QUALITY_HIGH });
      output.addAudioTrack(asrc);
      await output.start();
      if (vsrc) {
        let last = -1;
        for await (const s of new M.VideoSampleSink(vt).samples()) {
          const nt = mapT(s.timestamp - first);
          if (nt == null || (last >= 0 && nt - last < 1 / 30 - 0.002) || nt < last) { s.close(); continue; }
          g.fillStyle = '#000';
          g.fillRect(0, 0, W, H);
          s.drawWithFit(g, { fit: 'contain' });
          s.close();
          await vsrc.add(nt, 1 / 30);
          last = nt;
          onStep(t('Cutting out the pauses… {pct}%', { pct: Math.min(95, Math.round(nt / newLen * 90)) }), nt / newLen);
          if (stopped()) throw mine(t('Stopped.'));
        }
        vsrc.close();
      }
      // The sound of the kept parts, one after the other, with a 5 ms fade at each cut so it doesn't click
      const FADE = 0.005;
      for await (const w of new M.AudioBufferSink(at).buffers()) {
        const b = w.buffer, rate = b.sampleRate, t0 = w.timestamp - first, t1 = t0 + b.length / rate;
        for (const s of segs) {
          const a = Math.max(s.a, t0), z = Math.min(s.b, t1);
          if (z - a < 1 / rate) continue;
          const i0 = Math.round((a - t0) * rate), n = Math.max(1, Math.round((z - a) * rate));
          const nb = new AudioBuffer({ length: n, numberOfChannels: Math.min(2, b.numberOfChannels), sampleRate: rate });
          for (let c = 0; c < nb.numberOfChannels; c++) {
            const d = b.getChannelData(c).subarray(i0, i0 + n), o = nb.getChannelData(c);
            o.set(d.subarray(0, Math.min(d.length, n)));
            for (let i = 0; i < n; i++) {
              const tt = a + i / rate;
              const f = Math.min(1, (tt - s.a) / FADE, (s.b - tt) / FADE);
              if (f < 1) o[i] *= Math.max(0, f);
            }
          }
          await asrc.add(nb);
        }
        if (stopped()) throw mine(t('Stopped.'));
      }
      asrc.close();
      await output.finalize();
      const buf = output.target.buffer;
      if (!buf || !buf.byteLength) throw mine(t('Something went wrong. Try again.'));
      const ext = vsrc ? 'mp4' : 'm4a';
      const out = new File([buf], `${baseName(file.name)} (no pauses).${ext}`, { type: vsrc ? 'video/mp4' : 'audio/mp4' });
      out.note = `${clock(dur)} → ${clock(newLen)} · ${size(out.size)}`;
      return { file: out, before: dur, after: newLen, pauses: plan.pauses };
    } finally { try { input.dispose(); } catch {} }
  }
  function mountSilence(pane) {
    let file = null;
    pane.innerHTML = `<p class="muted small" data-k="about"></p>
      <div class="s9-row">${btn('pick', t('Choose a video or sound'))}<span class="small s9-name"></span></div>
      <div class="s9-row"><label><span data-k="gap"></span><select data-s9="gap"><option value="0.5"></option><option value="0.8" selected></option><option value="1.5"></option><option value="3"></option></select></label></div>
      <div class="s9-row">${btn('go', t('Remove the pauses'), 'btn')}</div>`;
    $('[data-k=about]', pane).textContent = t('Cut the quiet parts out of a video or recording: lessons, talks, voice notes and vlogs get shorter and livelier. A little quiet is kept around each word. Done on this device.');
    $('[data-k=gap]', pane).textContent = t('Cut pauses longer than');
    for (const o of $('[data-s9=gap]', pane).options) o.textContent = t('{s} seconds', { s: Number(o.value).toLocaleString() });
    const paint = () => {
      $('.s9-name', pane).textContent = file ? file.name : '';
      $('[data-s9=go]', pane).disabled = api.busy() || !file;
    };
    const set = (f, gap) => { if (f) file = f; if (gap) $('[data-s9=gap]', pane).value = String(gap); api.setResults([]); paint(); };
    const run = async () => {
      if (!file || api.busy()) return;
      api.setBusy(true);
      try {
        const r = await removeSilences(file, Number($('[data-s9=gap]', pane).value) || 0.8, (msg) => api.say(msg), () => pane.hidden);
        api.setResults([r.file]);
        api.say(t('Done: {n} pauses cut, {a} → {b}.', { n: r.pauses, a: clock(r.before), b: clock(r.after) }));
        stat('ftsilence');
      } catch (err) {
        if (!err?.mine) console.warn('Remove silences', err);
        api.say(err?.mine ? err.message : t('This browser can\'t change this video. Chrome, Edge and Safari can.'));
      } finally { api.setBusy(false); }
    };
    on(pane, { pick: () => api.pick('video/*,audio/*,.mp4,.mov,.webm,.mkv,.m4a,.mp3,.wav,.ogg,.opus,.flac', (fs) => set(fs[0])), go: run });
    return { paint, set, run };
  }

  // ---------- File tools panes ----------
  const MOUNTS = { pdfedit: mountPdfEdit, pdfxls: mountPdfXls, colour: mountColour, grid: mountGrid, svg: mountSvg, burn: mountBurn, silence: mountSilence };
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
  window.Super9 = { mount, paint, panes, savePdfEdits, wordsCanvas, rowsOf, tableOf, numberOf, pdfTables, xlsx, colourPhoto, lightOf, labToRgb, gridPieces, traceSvg, parseCues, drawCue, burnSubs, keptParts, removeSilences };
})();
