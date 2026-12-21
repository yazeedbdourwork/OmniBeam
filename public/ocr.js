// OmniBeam: Copy text from a received photo or scan (the Copy text button in a picture's or PDF's preview, media.js).
// Loaded by app.js when first used. The text is read in this browser with Tesseract.js 7 (public/ocr/, Apache-2.0)
// and its trained language data (public/ocr/lang/, tessdata best_int, Apache-2.0): nothing is uploaded. The first
// time, the reader and one language (about 4 to 7 MB) come from omnibeam.site; the browser keeps them for later.
// A PDF's own text is used when it has some; a scanned PDF (only pictures) is read page by page (up to 20 pages,
// with PDF.js, public/pdfjs/). The language list has the 20 site languages; English is always read too.
// textLayer (2026-12-09) gives Scan to PDF an invisible text layer for each page, so the scan can be searched.
// card (2026-12-21) reads a photo of a business card (File tools > Business card, super8.js): small text, icons beside
// the lines, a card at an angle or a second card in the photo. A first look finds where the words are; each patch
// of same-size words is then cut out, turned straight and enlarged, and read again at two sizes (the surer one kept).
// It uses app.js's helpers ($, t, toast, loadScript, escapeHtml…) directly.
'use strict';
(function () {
  const BASE = new URL('/ocr/', location.origin).href;
  const VER = '7.0.0';
  const PDFJS = '/pdfjs/pdf.min.js?v=3.11.174';
  const PDF_WORKER = '/pdfjs/pdf.worker.min.js?v=3.11.174';
  const PDF_PAGES = 20;
  const LANG_KEY = 'omnibeam-ocr-lang';
  // Site language -> Tesseract's language data, and each language's own name
  const LANGS = {
    en: ['eng', 'English'], ar: ['ara', 'العربية'], bn: ['ben', 'বাংলা'], de: ['deu', 'Deutsch'], es: ['spa', 'Español'],
    fa: ['fas', 'فارسی'], fr: ['fra', 'Français'], hi: ['hin', 'हिन्दी'], id: ['ind', 'Bahasa Indonesia'], it: ['ita', 'Italiano'],
    ja: ['jpn', '日本語'], ko: ['kor', '한국어'], pl: ['pol', 'Polski'], pt: ['por', 'Português'], ru: ['rus', 'Русский'],
    th: ['tha', 'ไทย'], tr: ['tur', 'Türkçe'], ur: ['urd', 'اردو'], vi: ['vie', 'Tiếng Việt'], zh: ['chi_sim', '简体中文'],
  };
  const STYLE = `
.ocr-dialog { width: min(620px, 100vw); max-width: 100vw; max-height: 100dvh; }
@media (max-width: 600px) { .ocr-dialog { width: 100vw; margin: 0; border-radius: 0; height: 100dvh; } }
.ocr-dialog .ocr-lang { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; margin: 8px 0; font-weight: 600; }
.ocr-dialog .ocr-lang select { flex: 1 1 180px; padding: 8px 12px; border-radius: 12px; border: 1px solid rgba(127,127,127,.35); background: transparent; color: inherit; font: inherit; font-weight: 400; }
.ocr-dialog .ocr-state { min-height: 1.4em; margin: 6px 0; }
.ocr-dialog .ocr-bar { height: 6px; border-radius: 3px; background: rgba(127,127,127,.2); overflow: hidden; margin: 4px 0 8px; }
.ocr-dialog .ocr-bar[hidden] { display: none; }
.ocr-dialog .ocr-bar span { display: block; height: 100%; width: 0; background: var(--accent, #5248e8); transition: width .2s; }
.ocr-dialog textarea { width: 100%; min-height: 220px; max-height: 50vh; box-sizing: border-box; padding: 10px 12px; border-radius: 12px; border: 1px solid rgba(127,127,127,.35); background: transparent; color: inherit; font: inherit; line-height: 1.45; resize: vertical; unicode-bidi: plaintext; }
.ocr-dialog .row { flex-wrap: wrap; }
`;
  let dlg = null;
  let worker = null;
  let workerLangs = '';
  let job = 0; // the reading in progress (a newer one makes the older one stop showing)
  let source = null; // { blob, name, pdf }
  const esc = (s) => escapeHtml(String(s));
  // WebAssembly SIMD (faster) where the browser has it; the plain build otherwise
  const simd = () => {
    try { return WebAssembly.validate(new Uint8Array([0, 97, 115, 109, 1, 0, 0, 0, 1, 5, 1, 96, 0, 1, 123, 3, 2, 1, 0, 10, 10, 1, 8, 0, 65, 0, 253, 15, 253, 98, 11])); } catch { return false; }
  };
  const pickedLang = () => {
    let l = '';
    try { l = localStorage.getItem(LANG_KEY) || ''; } catch {}
    if (!LANGS[l]) l = LANGS[document.documentElement.lang] ? document.documentElement.lang : 'en';
    return l;
  };
  const langsFor = (l) => (l === 'en' ? 'eng' : `${LANGS[l][0]}+eng`);

  function state(text, frac) {
    if (!dlg) return;
    $('.ocr-state', dlg).textContent = text;
    const bar = $('.ocr-bar', dlg);
    bar.hidden = frac == null;
    if (frac != null) $('span', bar).style.width = `${Math.round(Math.max(0, Math.min(1, frac)) * 100)}%`;
  }
  async function getWorker(langs, onLog) {
    if (worker && workerLangs === langs) return worker;
    if (worker) { try { await worker.terminate(); } catch {} worker = null; }
    await loadScript(`/ocr/tesseract.min.js?v=${VER}`);
    worker = await window.Tesseract.createWorker(langs.split('+'), 1, {
      workerPath: `${BASE}worker.min.js?v=${VER}`,
      corePath: BASE + (simd() ? 'tesseract-core-simd-lstm.wasm.js' : 'tesseract-core-lstm.wasm.js'),
      langPath: `${BASE}lang`,
      gzip: true,
      logger: (m) => onLog(m),
    });
    workerLangs = langs;
    return worker;
  }
  // A picture as PNG at most 3000 px on its longest side, turned the right way (the browser reads JPEG, PNG, WebP,
  // HEIC on Apple devices…)
  async function pictureBlob(blob) {
    let img;
    try { img = await createImageBitmap(blob); } catch {
      img = await new Promise((resolve, reject) => {
        const el = new Image();
        const url = URL.createObjectURL(blob);
        el.onload = () => { URL.revokeObjectURL(url); resolve(el); };
        el.onerror = () => { URL.revokeObjectURL(url); reject(new Error('image')); };
        el.src = url;
      });
    }
    const w = img.width || img.naturalWidth;
    const h = img.height || img.naturalHeight;
    const k = Math.min(1, 3000 / Math.max(w, h));
    const c = document.createElement('canvas');
    c.width = Math.max(1, Math.round(w * k));
    c.height = Math.max(1, Math.round(h * k));
    const g = c.getContext('2d');
    g.fillStyle = '#fff';
    g.fillRect(0, 0, c.width, c.height);
    g.drawImage(img, 0, 0, c.width, c.height);
    img.close?.();
    return new Promise((resolve) => c.toBlob(resolve, 'image/png'));
  }
  // Tidy what came out: no spaces between Chinese, Japanese or Korean letters, no runs of empty lines
  const CJK = /([぀-ヿ㐀-鿿豈-﫿]) (?=[぀-ヿ㐀-鿿豈-﫿])/g;
  const tidy = (text) => String(text || '').replace(CJK, '$1').replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();

  async function readPicture(blob, my, part = '') {
    const langs = langsFor(pickedLang());
    const w = await getWorker(langs, (m) => {
      if (my !== job) return;
      if (m.status === 'recognizing text') state(t('Reading the text… {pct}%', { pct: Math.round(m.progress * 100) }) + part, m.progress);
      else state(t('Getting the text reader ready…') + part, null);
    });
    const png = await pictureBlob(blob);
    const { data } = await w.recognize(png);
    return tidy(data.text);
  }
  let pdfReady = null;
  function loadPdf() {
    if (!pdfReady) {
      pdfReady = loadScript(PDFJS).then(() => {
        const lib = window.pdfjsLib;
        if (!lib) throw new Error('PDF.js');
        lib.GlobalWorkerOptions.workerSrc = PDF_WORKER;
        return lib;
      });
      pdfReady.catch(() => { pdfReady = null; });
    }
    return pdfReady;
  }
  async function readPdf(blob, my) {
    const lib = await loadPdf();
    const doc = await lib.getDocument({ data: new Uint8Array(await blob.arrayBuffer()) }).promise;
    const pages = Math.min(doc.numPages, PDF_PAGES);
    const out = [];
    for (let n = 1; n <= pages && my === job; n++) {
      const page = await doc.getPage(n);
      const content = await page.getTextContent();
      let text = content.items.map((i) => i.str + (i.hasEOL ? '\n' : ' ')).join('').trim();
      // A scan: only a picture on the page, so read the picture
      if (text.replace(/\s/g, '').length < 20) {
        const vp = page.getViewport({ scale: 2 });
        const c = document.createElement('canvas');
        c.width = Math.ceil(vp.width);
        c.height = Math.ceil(vp.height);
        await page.render({ canvasContext: c.getContext('2d'), viewport: vp }).promise;
        const png = await new Promise((resolve) => c.toBlob(resolve, 'image/png'));
        text = await readPicture(png, my, pages > 1 ? ` (${n}/${pages})` : '');
      }
      out.push(text);
    }
    doc.destroy?.();
    return tidy(out.filter(Boolean).join('\n\n'));
  }
  async function run() {
    if (!source) return;
    const my = ++job;
    const ta = $('textarea', dlg);
    ta.value = '';
    $('[data-act=copy]', dlg).disabled = true;
    state(t('Getting the text reader ready…'), null);
    try {
      const text = source.pdf ? await readPdf(source.blob, my) : await readPicture(source.blob, my);
      if (my !== job) return;
      ta.value = text;
      $('[data-act=copy]', dlg).disabled = !text;
      state(text ? '' : t('No text found in this picture.'), null);
    } catch (err) {
      if (my !== job) return;
      console.warn('OCR', err);
      worker = null;
      workerLangs = '';
      state(t('Could not read the text here. Try again, or in another browser.'), null);
    }
  }
  function dialog() {
    if (dlg) return dlg;
    const s = document.createElement('style');
    s.textContent = STYLE;
    document.head.appendChild(s);
    dlg = document.createElement('dialog');
    dlg.id = 'dlg-ocr';
    dlg.className = 'ocr-dialog';
    dlg.setAttribute('aria-labelledby', 'ocr-title');
    const opts = Object.entries(LANGS).map(([code, [, name]]) => `<option value="${code}">${esc(name)}</option>`).join('');
    dlg.innerHTML = `<h3 id="ocr-title">${esc(t('Text in the picture'))}</h3>
      <p class="muted small">${esc(t('Read on this device: the picture is not uploaded.'))}</p>
      <label class="ocr-lang"><span>${esc(t('Language of the text'))}</span><select>${opts}</select></label>
      <p class="ocr-state muted small" aria-live="polite"></p>
      <div class="ocr-bar" hidden><span></span></div>
      <textarea spellcheck="false" aria-labelledby="ocr-title"></textarea>
      <div class="row">
        <button type="button" class="btn ghost" data-act="close">${esc(t('Close'))}</button>
        <button type="button" class="btn" data-act="copy">${esc(t('Copy'))}</button>
      </div>`;
    document.body.appendChild(dlg);
    $('select', dlg).addEventListener('change', (e) => {
      try { localStorage.setItem(LANG_KEY, e.target.value); } catch {}
      run();
    });
    dlg.addEventListener('click', async (e) => {
      const act = e.target.closest('[data-act]')?.dataset.act;
      if (act === 'close') dlg.close();
      if (act === 'copy') {
        const ta = $('textarea', dlg);
        try { await navigator.clipboard.writeText(ta.value); toast(t('Copied to clipboard')); } catch {
          ta.select();
          try { document.execCommand('copy'); toast(t('Copied to clipboard')); } catch { toast(t('Could not copy')); }
        }
      }
    });
    dlg.addEventListener('close', () => { job++; source = null; });
    return dlg;
  }
  // blob: the picture or PDF; name: its file name
  function open(blob, name = '') {
    if (!blob) return;
    dialog();
    source = { blob, name, pdf: blob.type === 'application/pdf' || /\.pdf$/i.test(name) };
    $('select', dlg).value = pickedLang();
    if (!dlg.open) dlg.showModal();
    run();
  }
  // Searchable scans (scan.js, 2026-12-09): a picture's words as a PDF page with only invisible text (Tesseract's
  // own PDF writer, textonly_pdf, with its glyph-less font, so every language works). scan.js lays it over the page
  // picture. onProgress(0…1) while reading.
  async function textLayer(canvas, onProgress) {
    const w = await getWorker(langsFor(pickedLang()), (m) => { if (m.status === 'recognizing text') onProgress?.(m.progress); });
    const png = await new Promise((r) => canvas.toBlob(r, 'image/png'));
    const { data } = await w.recognize(png, {}, { text: true, pdf: true, pdfTextOnly: true, pdfTitle: 'OmniBeam' });
    if (!data.pdf) throw new Error('no PDF from the reader');
    return { pdf: data.pdf instanceof Uint8Array ? data.pdf : new Uint8Array(data.pdf), text: tidy(data.text) };
  }
  // ---- Business cards (2026-12-21) ----
  const canvasOf = (w, h) => Object.assign(document.createElement('canvas'), { width: Math.max(1, Math.round(w)), height: Math.max(1, Math.round(h)) });
  const pngOf = (c) => new Promise((r) => c.toBlob(r, 'image/png'));
  const median = (a) => { const s = a.slice().sort((p, q) => p - q); return s[s.length >> 1] || 0; };
  // Grey, with the darkest and lightest 1% stretched to black and white (blue or grey card text reads better)
  function grey(c, invert) {
    const g = c.getContext('2d', { willReadFrequently: true });
    const d = g.getImageData(0, 0, c.width, c.height);
    const p = d.data;
    const hist = new Uint32Array(256);
    for (let i = 0; i < p.length; i += 4) { const y = (p[i] * 299 + p[i + 1] * 587 + p[i + 2] * 114) / 1000 | 0; p[i] = y; hist[y]++; }
    const n = p.length / 4;
    let lo = 0, hi = 255, a = 0;
    while (lo < 255 && (a += hist[lo]) < n * 0.01) lo++;
    a = 0;
    while (hi > 0 && (a += hist[hi]) < n * 0.01) hi--;
    const k = hi > lo + 10 ? 255 / (hi - lo) : 1;
    // Light text on a dark card is turned to dark text on light (the reader is surer of it)
    let sum = 0;
    for (let i = 0; i < p.length; i += 4) sum += p[i];
    const flip = invert && sum / n < lo + (hi - lo) / 2;
    for (let i = 0; i < p.length; i += 4) {
      const v = Math.max(0, Math.min(255, (p[i] - lo) * k));
      p[i] = p[i + 1] = p[i + 2] = flip ? 255 - v : v;
    }
    g.putImageData(d, 0, 0);
    return c;
  }
  const linesOf = (data) => {
    const out = [];
    for (const b of data.blocks || []) for (const pa of b.paragraphs || []) for (const l of pa.lines || []) if (l.text.trim()) out.push(l);
    return out;
  };
  // The patches of text in the first look: lines of about the same height close together, with their slant
  function patches(lines, k1) {
    const units = [];
    for (const l of lines) {
      const ws = (l.words || []).filter((x) => x.text.trim());
      if (!ws.length) continue;
      const bl = l.baseline || {};
      let a = bl.x1 > bl.x0 + 5 ? Math.atan2(bl.y1 - bl.y0, bl.x1 - bl.x0) : 0;
      if (Math.abs(a) > 0.6) a = 0;
      const h = Math.max(3, median(ws.map((x) => (x.bbox.y1 - x.bbox.y0) - Math.abs(Math.sin(a)) * (x.bbox.x1 - x.bbox.x0)))) / k1;
      const b = l.bbox;
      units.push({ x0: b.x0 / k1, y0: b.y0 / k1, x1: b.x1 / k1, y1: b.y1 / k1, h, a });
    }
    const up = units.map((_, i) => i);
    const top = (i) => (up[i] === i ? i : (up[i] = top(up[i])));
    for (let i = 0; i < units.length; i++) {
      for (let j = i + 1; j < units.length; j++) {
        const p = units[i], q = units[j];
        const h = Math.max(p.h, q.h);
        if (h / Math.min(p.h, q.h) > 1.7) continue;
        const gx = Math.max(0, Math.max(p.x0, q.x0) - Math.min(p.x1, q.x1));
        const gy = Math.max(0, Math.max(p.y0, q.y0) - Math.min(p.y1, q.y1));
        if (gx < h * 3 && gy < h * 1.8) up[top(i)] = top(j);
      }
    }
    const groups = new Map();
    units.forEach((u, i) => { const r = top(i); if (!groups.has(r)) groups.set(r, []); groups.get(r).push(u); });
    return [...groups.values()].map((g) => ({
      x0: Math.min(...g.map((u) => u.x0)), y0: Math.min(...g.map((u) => u.y0)), x1: Math.max(...g.map((u) => u.x1)), y1: Math.max(...g.map((u) => u.y1)),
      h: median(g.map((u) => u.h)), a: median(g.map((u) => u.a)),
    })).sort((p, q) => p.y0 - q.y0 || p.x0 - q.x0);
  }
  // One patch cut out of the photo, turned straight and enlarged so its letters are about `px` pixels high; only the
  // lines that are inside the patch (not a neighbour caught at the edge) are kept
  async function readPatch(w, img, r, px) {
    const m = r.h * 1.2;
    const cx = (r.x0 + r.x1) / 2, cy = (r.y0 + r.y1) / 2;
    const bw = r.x1 - r.x0, bh = r.y1 - r.y0;
    const cos = Math.abs(Math.cos(r.a)), sin = Math.abs(Math.sin(r.a));
    const sw = Math.min(bw / cos, bw + bh) + m * 3, sh = Math.max(r.h, bh * cos - bw * sin) + m * 2;
    const k = Math.min(Math.max(1, Math.min(5, px / r.h)), Math.sqrt(8e6 / (sw * sh)));
    const c = canvasOf(sw * k, sh * k);
    const g = c.getContext('2d', { willReadFrequently: true });
    g.fillStyle = '#fff';
    g.fillRect(0, 0, c.width, c.height);
    g.imageSmoothingQuality = 'high';
    g.translate(c.width / 2, c.height / 2);
    g.rotate(-r.a);
    g.scale(k, k);
    g.drawImage(img, -cx, -cy);
    grey(c, true);
    const { data } = await w.recognize(await pngOf(c), {}, { text: true, blocks: true });
    c.width = c.height = 0;
    const out = [];
    for (const l of linesOf(data)) {
      const dx = ((l.bbox.x0 + l.bbox.x1) / 2 - sw * k / 2) / k, dy = ((l.bbox.y0 + l.bbox.y1) / 2 - sh * k / 2) / k;
      const x = cx + dx * Math.cos(r.a) - dy * Math.sin(r.a), y = cy + dx * Math.sin(r.a) + dy * Math.cos(r.a);
      const half = (l.bbox.x1 - l.bbox.x0) / k / 2;
      if (x > r.x0 - r.h && x < r.x1 + r.h && y > r.y0 - r.h * 0.4 && y < r.y1 + r.h * 0.4) out.push({ text: l.text.trim(), conf: l.confidence, x0: x - half, x1: x + half, y });
    }
    return out;
  }
  // The text of a business card photo; onProgress(0…1)
  async function card(blob, onProgress) {
    const w = await getWorker(langsFor(pickedLang()), () => {});
    let img;
    try { img = await createImageBitmap(blob); } catch {
      img = await new Promise((resolve, reject) => {
        const el = new Image();
        const url = URL.createObjectURL(blob);
        el.onload = () => { URL.revokeObjectURL(url); resolve(el); };
        el.onerror = () => { URL.revokeObjectURL(url); reject(new Error('image')); };
        el.src = url;
      });
    }
    const W = img.width || img.naturalWidth, H = img.height || img.naturalHeight;
    try {
      // First look: the whole photo about 2400 px long, words found anywhere (sparse text)
      const k1 = Math.min(2400 / Math.max(W, H), 4);
      const c1 = canvasOf(W * k1, H * k1);
      const g1 = c1.getContext('2d');
      g1.fillStyle = '#fff';
      g1.fillRect(0, 0, c1.width, c1.height);
      g1.drawImage(img, 0, 0, c1.width, c1.height);
      grey(c1);
      await w.setParameters({ tessedit_pageseg_mode: '11' });
      const first = await w.recognize(await pngOf(c1), {}, { text: true, blocks: true });
      c1.width = c1.height = 0;
      onProgress?.(0.25);
      const regs = patches(linesOf(first.data), k1);
      if (!regs.length) return tidy(first.data.text);
      await w.setParameters({ tessedit_pageseg_mode: '6' });
      // The same line read twice (at both sizes, or by two patches that overlap): the surer reading is kept
      const best = [];
      for (let i = 0; i < regs.length; i++) {
        const r = regs[i];
        for (const l of [...await readPatch(w, img, r, 30), ...await readPatch(w, img, r, 44)]) {
          l.h = r.h;
          const j = best.findIndex((o) => Math.abs(o.y - l.y) < Math.min(o.h, l.h) * 0.6 && Math.min(o.x1, l.x1) - Math.max(o.x0, l.x0) > 0.5 * Math.min(o.x1 - o.x0, l.x1 - l.x0));
          if (j < 0) best.push(l);
          else if (l.conf > best[j].conf) best[j] = l;
        }
        onProgress?.(0.25 + 0.75 * (i + 1) / regs.length);
      }
      const texts = best.filter((l) => l.conf > 10).sort((p, q) => p.y - q.y || p.x0 - q.x0);
      // Lines the reader is unsure of go last, so a name or company is taken from the sure ones first
      return tidy([...texts.filter((l) => l.conf >= 45), ...texts.filter((l) => l.conf < 45)].map((l) => l.text).join('\n'));
    } finally {
      img.close?.();
      try { await w.setParameters({ tessedit_pageseg_mode: '3' }); } catch {}
    }
  }
  const langName = () => LANGS[pickedLang()][1];
  // Find photos by the words in them (app.js PhotoText, 2026-12-10): a picture's words, quietly (no window)
  async function read(blob) {
    const w = await getWorker(langsFor(pickedLang()), () => {});
    const { data } = await w.recognize(await pictureBlob(blob));
    return tidy(data.text);
  }
  window.Ocr = { open, tidy, textLayer, langName, read, card };
})();
