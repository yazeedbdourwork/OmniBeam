// OmniBeam: Copy text from a received photo or scan (the Copy text button in a picture's or PDF's preview, media.js).
// Loaded by app.js when first used. The text is read in this browser with Tesseract.js 7 (public/ocr/, Apache-2.0)
// and its trained language data (public/ocr/lang/, tessdata best_int, Apache-2.0): nothing is uploaded. The first
// time, the reader and one language (about 4 to 7 MB) come from omnibeam.site; the browser keeps them for later.
// A PDF's own text is used when it has some; a scanned PDF (only pictures) is read page by page (up to 20 pages,
// with PDF.js, public/pdfjs/). The language list has the 20 site languages; English is always read too.
// textLayer (2026-12-09) gives Scan to PDF an invisible text layer for each page, so the scan can be searched.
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
  const langName = () => LANGS[pickedLang()][1];
  // Find photos by the words in them (app.js PhotoText, 2026-12-10): a picture's words, quietly (no window)
  async function read(blob) {
    const w = await getWorker(langsFor(pickedLang()), () => {});
    const { data } = await w.recognize(await pictureBlob(blob));
    return tidy(data.text);
  }
  // Camera translate (super4.js, 2026-12-15): each paragraph's words and where it is, read in the language given
  // (a site language code). The picture should be at most 3000 px, so the places match its own pixels.
  // Words on a photo (a sign, a phone screen, a box) often sit on a busy background: the plain reader then sees
  // cracks and trees as letters. So the picture is read three ways: as it is, and as two black-on-white masks of
  // what is clearly lighter (white text) or darker (dark text) than what is around it. Only lines with several
  // sure words are kept, the best reading of each place wins, and lines one under the other are joined.
  function masks(img) {
    const c = document.createElement('canvas');
    c.width = img.width; c.height = img.height;
    const g = c.getContext('2d', { willReadFrequently: true });
    g.drawImage(img, 0, 0);
    const W = c.width, H = c.height, px = g.getImageData(0, 0, W, H).data;
    const lum = new Float32Array(W * H);
    for (let i = 0; i < W * H; i++) lum[i] = 0.299 * px[i * 4] + 0.587 * px[i * 4 + 1] + 0.114 * px[i * 4 + 2];
    // Sums over the picture, for the average brightness around each point
    const S = new Float64Array((W + 1) * (H + 1));
    for (let y = 0; y < H; y++) {
      let row = 0;
      for (let x = 0; x < W; x++) { row += lum[y * W + x]; S[(y + 1) * (W + 1) + x + 1] = S[y * (W + 1) + x + 1] + row; }
    }
    const r = Math.max(8, Math.round(Math.max(W, H) / 60));
    const mask = (sign) => {
      const o = document.createElement('canvas');
      o.width = W; o.height = H;
      const og = o.getContext('2d');
      const im = og.createImageData(W, H);
      for (let y = 0; y < H; y++) {
        const y0 = Math.max(0, y - r), y1 = Math.min(H, y + r + 1);
        for (let x = 0; x < W; x++) {
          const x0 = Math.max(0, x - r), x1 = Math.min(W, x + r + 1);
          const m = (S[y1 * (W + 1) + x1] - S[y0 * (W + 1) + x1] - S[y1 * (W + 1) + x0] + S[y0 * (W + 1) + x0]) / ((x1 - x0) * (y1 - y0));
          const v = sign * (lum[y * W + x] - m) > 30 ? 0 : 255;
          const j = (y * W + x) * 4;
          im.data[j] = im.data[j + 1] = im.data[j + 2] = v;
          im.data[j + 3] = 255;
        }
      }
      og.putImageData(im, 0, 0);
      return o;
    };
    return [c, mask(1), mask(-1)];
  }
  const ALNUM = /[\p{L}\p{N}]/u;
  const alnum = (s) => (s.match(/[\p{L}\p{N}]/gu) || []).length;
  // The sure lines of one reading: { text, x, y, w, h, score }
  function sureLines(data) {
    const out = [];
    for (const b of data.blocks || []) {
      for (const p of b.paragraphs || []) {
        for (const ln of p.lines || []) {
          const words = (ln.words || []).filter((w) => w.confidence >= 20 && ALNUM.test(w.text));
          // A lone unsure mark at either end is an icon or a scratch, not a word
          const stray = (w) => w && alnum(w.text) <= 1 && w.confidence < 85;
          while (stray(words[0])) words.shift();
          while (stray(words[words.length - 1])) words.pop();
          const strong = words.filter((w) => w.confidence >= 80 && alnum(w.text) >= 2);
          const ok = strong.length >= 2 || (strong.length === 1 && words.length <= 2 && alnum(strong[0].text) >= 3);
          // Unsure, but could be a real word or two in a thin or fancy letter (kept only next to a sure line)
          const all = (ln.words || []).filter((w) => ALNUM.test(w.text));
          const maybe = !ok && all.length && all.length <= 3 && all.every((w) => w.confidence >= 15 && /^[\p{L}]{4,}[.,:!]?$/u.test(w.text));
          if (maybe) words.splice(0, words.length, ...all);
          if ((!ok && !maybe) || !ln.bbox) continue;
          const text = tidy(words.map((w) => w.text).join(' '));
          if (alnum(text) < 2) continue;
          // The box of the kept words only
          const x0 = Math.min(...words.map((w) => w.bbox.x0)), x1 = Math.max(...words.map((w) => w.bbox.x1));
          const y0 = Math.min(...words.map((w) => w.bbox.y0)), y1 = Math.max(...words.map((w) => w.bbox.y1));
          out.push({ text, x: x0, y: y0, w: x1 - x0, h: y1 - y0, score: strong.reduce((n, w) => n + alnum(w.text), 0), maybe });
        }
      }
    }
    return out;
  }
  const overlap = (a, b) => {
    const w = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x), h = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y);
    return w > 0 && h > 0 ? (w * h) / Math.min(a.w * a.h, b.w * b.h) : 0;
  };
  async function paragraphs(blob, l, onStep) {
    const code = LANGS[l] ? l : pickedLang();
    const w = await getWorker(langsFor(code), () => {});
    const img = await createImageBitmap(await pictureBlob(blob));
    const views = masks(img);
    img.close?.();
    let lines = [];
    try {
      for (const [i, v] of views.entries()) {
        onStep?.(i + 1, views.length);
        // As it is: whole pages and boxes; the masks: words scattered over a picture
        await w.setParameters({ tessedit_pageseg_mode: i ? '11' : '3' });
        const { data } = await w.recognize(v, {}, { text: true, blocks: true });
        for (const ln of sureLines(data)) {
          const same = lines.findIndex((o) => overlap(o, ln) > 0.5);
          if (same < 0) lines.push(ln);
          else if (ln.score > lines[same].score) lines[same] = ln;
        }
      }
    } finally { await w.setParameters({ tessedit_pageseg_mode: '3' }).catch(() => {}); }
    // An unsure line counts only right above or below a sure one, about as tall and lined up with it
    const sure = lines.filter((ln) => !ln.maybe);
    lines = sure.concat(lines.filter((ln) => ln.maybe && sure.some((s) => {
      const gap = Math.max(s.y - (ln.y + ln.h), ln.y - (s.y + s.h));
      const mid = Math.abs(s.x + s.w / 2 - (ln.x + ln.w / 2));
      return gap < Math.max(s.h, ln.h) * 1.5 && mid < Math.max(s.w, ln.w) * 0.35 && ln.h < s.h * 1.8 && s.h < ln.h * 1.8;
    })));
    // Lines one under the other, about as tall, side by side: one paragraph
    lines.sort((a, b) => a.y - b.y || a.x - b.x);
    const out = [];
    for (const ln of lines) {
      const p = out.find((q) => {
        const gap = ln.y - (q.y + q.h);
        return gap > -ln.h * 0.3 && gap < ln.h * 0.9 && Math.abs(ln.h - q.lineH) < q.lineH * 0.45
          && Math.min(ln.x + ln.w, q.x + q.w) - Math.max(ln.x, q.x) > 0;
      });
      if (!p) { out.push({ text: ln.text, x: ln.x, y: ln.y, w: ln.w, h: ln.h, lineH: ln.h, lines: 1 }); continue; }
      const x1 = Math.max(p.x + p.w, ln.x + ln.w), y1 = Math.max(p.y + p.h, ln.y + ln.h);
      p.text += '\n' + ln.text;
      p.x = Math.min(p.x, ln.x); p.w = x1 - p.x; p.h = y1 - p.y;
      p.lineH = (p.lineH * p.lines + ln.h) / (p.lines + 1);
      p.lines++;
    }
    return out.map(({ text, x, y, w, h, lineH }) => ({ text, x, y, w, h, lineH: Math.round(lineH) }));
  }
  window.Ocr = { open, tidy, textLayer, langName, read, paragraphs };
})();
