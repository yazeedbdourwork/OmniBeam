// OmniBeam: six File tools of 2026-12-16, loaded by ftools.js the first time one of their tabs is opened.
//   - Photo to an exact size (kb, Photos): a photo made smaller than a size in KB (forms that ask for "under 50 KB")
//     and/or to exact pixels (600 × 600), as a JPEG. The best quality that still fits is looked for.
//   - Black out private parts (redact, PDF): boxes drawn over a PDF's pages or a photo, or every place a word is
//     found. Pages with boxes are turned into pictures, so the text under a box is really gone (not only covered).
//   - Lock or unlock a PDF (pdflock, PDF): a normal PDF password (AES-256) that every PDF reader asks for, or a
//     password taken off. qpdf 12.2.0 compiled to WebAssembly (public/qpdf/, Apache-2.0).
//   - Long screenshot (stitch, Photos): screenshots joined into one tall picture; where two overlap is found by
//     comparing their rows, and the bars that stay in place (status bar, top and bottom bars) are kept only once.
//   - Move contacts (contacts, Files): contacts files (.vcf) from an iPhone or an Android phone read, duplicates
//     merged, and one file made that both kinds of phone can add.
//   - WhatsApp chat viewer (wachat, Files): a chat exported from WhatsApp (.zip with its photos, or .txt) read like
//     in the app, with photos, videos and voice messages, search, and print or save as PDF.
//   - Crop a video (vcrop, Video, added 2026-12-16 b): tall 9:16, square, 4:5 or wide; a slider (or a drag on the
//     picture) chooses which part stays. Mediabunny crops while it saves the MP4.
// Everything happens on this device. ftools.js gives each tab its pane and a small api (say, pick, setResults…).
// It uses app.js's helpers ($, t, toast, escapeHtml, formatSize, wsSend, loadScript…) directly.
'use strict';
(function () {
  const stat = (kind, n) => { try { wsSend({ type: 'stat', kind, ...(n ? { n } : {}) }); } catch {} };
  const esc = (s) => escapeHtml(String(s));
  const canvasOf = (w, h) => Object.assign(document.createElement('canvas'), { width: w, height: h });
  const toBlob = (c, type, q) => new Promise((resolve, reject) => c.toBlob((b) => (b ? resolve(b) : reject(new Error(t('This browser can\'t do that here')))), type, q));
  const baseName = (n) => String(n || '').replace(/\.[^.]+$/, '') || 'file';
  const size = (n) => (typeof formatSize === 'function' ? formatSize(n) : `${Math.round(n / 1024)} KB`);
  const mine = (msg) => Object.assign(new Error(msg), { mine: 1 });
  const PDFLIB = '/pdf-lib.js?v=1.17.1';
  const isPdf = (f) => f && (f.type === 'application/pdf' || /\.pdf$/i.test(f.name));
  const isImg = (f) => f && (/^image\//.test(f.type) || /\.(jpe?g|png|webp|gif|bmp|avif|heic|heif)$/i.test(f.name));
  // The biggest canvas every browser can make (Safari: about 16.7 million pixels)
  const MAX_AREA = 16000000, MAX_SIDE = 16000;

  // A photo as something drawable, turned the right way (EXIF)
  async function decode(file) {
    try {
      return await createImageBitmap(file, { imageOrientation: 'from-image' });
    } catch {
      const url = URL.createObjectURL(file);
      try {
        const img = new Image();
        img.src = url;
        await img.decode();
        return img;
      } catch {
        throw mine(t('This picture could not be opened in this browser.'));
      } finally { setTimeout(() => URL.revokeObjectURL(url), 1000); }
    }
  }
  const dims = (im) => ({ w: im.naturalWidth || im.width, h: im.naturalHeight || im.height });

  // =================== 1. Photo to an exact size ===================
  // opts: { kb (the size it must stay under, 1 KB = 1000 bytes so it passes either way of counting), w, h (pixels; both:
  // cut to that shape from the middle) }. Returns a JPEG File, with .note
  async function fitKb(file, opts = {}) {
    const src = await decode(file);
    const { w: sw, h: sh } = dims(src);
    let W = Math.round(Number(opts.w) || 0), H = Math.round(Number(opts.h) || 0);
    const fixed = W > 0 || H > 0;
    if (W > 0 && !(H > 0)) H = Math.max(1, Math.round((sh * W) / sw));
    else if (H > 0 && !(W > 0)) W = Math.max(1, Math.round((sw * H) / sh));
    else if (!fixed) {
      // No pixel size asked for: a big phone photo (48-200 MP) is made smaller first instead of refused (2026-12-16)
      const k = Math.min(1, Math.sqrt(MAX_AREA / (sw * sh)), 8000 / Math.max(sw, sh));
      W = Math.max(1, Math.floor(sw * k)); H = Math.max(1, Math.floor(sh * k));
    }
    if (W * H > MAX_AREA || W > MAX_SIDE || H > MAX_SIDE) throw mine(t('That is too many pixels. Up to {n} pixels on a side.', { n: 8000 }));
    // The part of the photo used: all of it, or the middle when the shape is different
    let cx = 0, cy = 0, cw = sw, ch = sh;
    if (fixed && Math.abs(W / H - sw / sh) > 0.01) {
      if (W / H > sw / sh) { ch = Math.round((sw * H) / W); cy = Math.round((sh - ch) / 2); } else { cw = Math.round((sh * W) / H); cx = Math.round((sw - cw) / 2); }
    }
    const limit = Number(opts.kb) > 0 ? Math.floor(Number(opts.kb) * 1000) : 0;
    const draw = (w, h) => {
      const c = canvasOf(w, h);
      const g = c.getContext('2d');
      g.fillStyle = '#fff'; // transparent parts (PNG) become white, not black
      g.fillRect(0, 0, w, h);
      g.imageSmoothingQuality = 'high';
      g.drawImage(src, cx, cy, cw, ch, 0, 0, w, h);
      return c;
    };
    let w = W, h = H, blob = null;
    for (let round = 0; round < 14; round++) {
      const c = draw(w, h);
      if (!limit) { blob = await toBlob(c, 'image/jpeg', 0.92); break; }
      // The best quality that still fits: halve the range seven times
      // Free pixels (2026-12-16): fewer pixels rather than a blocky low-quality JPEG
      let lo = fixed ? 0.1 : 0.5, hi = 0.95, best = null;
      const top = await toBlob(c, 'image/jpeg', hi);
      if (top.size <= limit) best = top;
      else {
        const low = await toBlob(c, 'image/jpeg', lo);
        if (low.size <= limit) {
          best = low;
          for (let i = 0; i < 7; i++) {
            const q = (lo + hi) / 2;
            const b = await toBlob(c, 'image/jpeg', q);
            if (b.size <= limit) { best = b; lo = q; } else hi = q;
          }
        }
      }
      c.width = c.height = 0;
      if (best) { blob = best; break; }
      // Even the lowest quality is too big: fewer pixels (not when exact pixels were asked for)
      if (fixed) throw mine(t('{name} can\'t be made that small. Choose a bigger size in KB or fewer pixels.', { name: file.name }));
      w = Math.max(16, Math.round(w * 0.8));
      h = Math.max(16, Math.round(h * 0.8));
      if (w === 16 && h === 16 && round > 2) break;
    }
    src.close?.();
    if (!blob || (limit && blob.size > limit)) throw mine(t('{name} can\'t be made that small. Choose a bigger size in KB or fewer pixels.', { name: file.name }));
    const tag = [limit ? `${Number(opts.kb)}KB` : '', fixed ? `${W}x${H}` : ''].filter(Boolean).join(' ');
    const out = new File([blob], `${baseName(file.name)}${tag ? ' ' + tag : ''}.jpg`, { type: 'image/jpeg' });
    out.note = `${w} × ${h} · ${(blob.size / 1000).toLocaleString(undefined, { maximumFractionDigits: 1 })} KB`;
    out.px = { w, h };
    return out;
  }

  // =================== 2. Black out private parts ===================
  // Boxes are kept per page as fractions of the page (0..1), so any drawing size fits.
  let pdfjsReady = null;
  function loadPdfJs() {
    if (!pdfjsReady) {
      pdfjsReady = loadScript('/pdfjs/pdf.min.js?v=3.11.174').then(() => {
        const lib = window.pdfjsLib;
        if (!lib) throw new Error('PDF.js');
        lib.GlobalWorkerOptions.workerSrc = '/pdfjs/pdf.worker.min.js?v=3.11.174';
        return lib;
      });
      pdfjsReady.catch(() => { pdfjsReady = null; });
    }
    return pdfjsReady;
  }
  // { kind: 'pdf' | 'img', file, doc (PDF.js), n (pages), src (photo), boxes: { [page]: [{x,y,w,h}] } }
  async function redactOpen(file) {
    if (isPdf(file)) {
      const lib = await loadPdfJs();
      let doc;
      try {
        doc = await lib.getDocument({ data: new Uint8Array(await file.arrayBuffer()), isEvalSupported: false }).promise;
      } catch (err) {
        if (err?.name === 'PasswordException') throw mine(t('{name} is locked with a password. Unlock it first with Lock or unlock a PDF.', { name: file.name }));
        throw mine(t('{name} could not be read as a PDF.', { name: file.name }));
      }
      return { kind: 'pdf', file, doc, n: doc.numPages, boxes: {} };
    }
    if (!isImg(file)) throw mine(t('Choose a PDF or a photo'));
    const src = await decode(file);
    return { kind: 'img', file, src, n: 1, boxes: {} };
  }
  // Every place a word or number is written (PDF text, not scans). Adds the boxes; returns how many
  async function redactFind(rd, query) {
    const q = String(query || '').trim().toLocaleLowerCase();
    if (!q || rd.kind !== 'pdf') return 0;
    const lib = await loadPdfJs();
    let found = 0;
    for (let p = 0; p < rd.n; p++) {
      const page = await rd.doc.getPage(p + 1);
      const vp = page.getViewport({ scale: 1 });
      const text = await page.getTextContent();
      for (const item of text.items) {
        const str = String(item.str || '');
        const low = str.toLocaleLowerCase();
        if (!low.includes(q)) continue;
        const tx = lib.Util.transform(vp.transform, item.transform);
        const fh = Math.hypot(tx[2], tx[3]) || 10;
        const width = (item.width || 0) * vp.scale;
        // The text runs along the line: its part is about where the word starts in it
        for (let at = low.indexOf(q); at >= 0; at = low.indexOf(q, at + q.length)) {
          const x0 = tx[4] + (width * at) / Math.max(1, str.length);
          const w0 = (width * q.length) / Math.max(1, str.length);
          const box = { x: (x0 - 2) / vp.width, y: (tx[5] - fh * 1.05) / vp.height, w: (w0 + 4) / vp.width, h: (fh * 1.35) / vp.height };
          (rd.boxes[p] ||= []).push(clampBox(box));
          found++;
        }
      }
      page.cleanup();
    }
    return found;
  }
  const clampBox = (b) => {
    const x = Math.max(0, Math.min(1, b.x)), y = Math.max(0, Math.min(1, b.y));
    return { x, y, w: Math.max(0.002, Math.min(1 - x, b.w)), h: Math.max(0.002, Math.min(1 - y, b.h)) };
  };
  const boxCount = (rd) => Object.values(rd.boxes).reduce((n, l) => n + l.length, 0);
  // A page (or the photo) drawn on a canvas, with its boxes filled black. scale: pixels per PDF point
  async function redactCanvas(rd, p, scale, preview) {
    let c;
    if (rd.kind === 'pdf') {
      const page = await rd.doc.getPage(p + 1);
      let vp = page.getViewport({ scale });
      // Never a canvas bigger than the browser allows
      const k = Math.min(1, Math.sqrt(MAX_AREA / 2 / (vp.width * vp.height)), 5000 / Math.max(vp.width, vp.height));
      if (k < 1) vp = page.getViewport({ scale: scale * k });
      c = canvasOf(Math.round(vp.width), Math.round(vp.height));
      const g = c.getContext('2d');
      g.fillStyle = '#fff';
      g.fillRect(0, 0, c.width, c.height);
      await page.render({ canvasContext: g, viewport: vp }).promise;
      page.cleanup();
    } else {
      const { w, h } = dims(rd.src);
      const k = Math.min(scale, Math.sqrt(MAX_AREA / 2 / (w * h)));
      c = canvasOf(Math.max(1, Math.round(w * k)), Math.max(1, Math.round(h * k)));
      c.getContext('2d').drawImage(rd.src, 0, 0, c.width, c.height);
    }
    const g = c.getContext('2d');
    for (const b of rd.boxes[p] || []) {
      g.fillStyle = '#000';
      g.fillRect(Math.floor(b.x * c.width), Math.floor(b.y * c.height), Math.ceil(b.w * c.width) + 1, Math.ceil(b.h * c.height) + 1);
      if (preview) {
        g.strokeStyle = '#e5484d';
        g.lineWidth = 2;
        g.strokeRect(b.x * c.width, b.y * c.height, b.w * c.width, b.h * c.height);
      }
    }
    return c;
  }
  // The safe copy: a PDF (pages with boxes become pictures at 200 dpi, the others are copied) or the photo
  async function redactSave(rd) {
    const name = `${baseName(rd.file.name)} (${t('blacked out')})`;
    if (rd.kind === 'img') {
      const png = /png$/i.test(rd.file.type) || /\.png$/i.test(rd.file.name);
      const c = await redactCanvas(rd, 0, 1);
      const blob = await toBlob(c, png ? 'image/png' : 'image/jpeg', 0.92);
      c.width = c.height = 0;
      stat('ftredact', boxCount(rd));
      return new File([blob], `${name}.${png ? 'png' : 'jpg'}`, { type: blob.type });
    }
    if (!window.PDFLib) await loadScript(PDFLIB);
    const { PDFDocument } = window.PDFLib;
    let orig = null;
    try { orig = await PDFDocument.load(new Uint8Array(await rd.file.arrayBuffer()), { updateMetadata: false }); } catch {}
    const out = await PDFDocument.create();
    for (let p = 0; p < rd.n; p++) {
      if (!rd.boxes[p]?.length && orig) {
        const [copy] = await out.copyPages(orig, [p]);
        out.addPage(copy);
        continue;
      }
      const page = await rd.doc.getPage(p + 1);
      const vp = page.getViewport({ scale: 1 });
      page.cleanup();
      const c = await redactCanvas(rd, p, 200 / 72);
      // A text page is often much smaller as PNG (and sharper); a photo page as JPEG: the smaller one is kept
      const jpg = await toBlob(c, 'image/jpeg', 0.85);
      const png = await toBlob(c, 'image/png');
      c.width = c.height = 0;
      const img = png && png.size < jpg.size ? await out.embedPng(new Uint8Array(await png.arrayBuffer())) : await out.embedJpg(new Uint8Array(await jpg.arrayBuffer()));
      out.addPage([vp.width, vp.height]).drawImage(img, { x: 0, y: 0, width: vp.width, height: vp.height });
    }
    // Nothing of the old file's details (author, title…) is kept
    out.setTitle(name);
    out.setAuthor('');
    out.setSubject('');
    out.setKeywords([]);
    out.setCreator('OmniBeam');
    out.setProducer('OmniBeam');
    const bytes = await out.save();
    stat('ftredact', boxCount(rd));
    return new File([bytes], `${name}.pdf`, { type: 'application/pdf' });
  }

  // =================== 3. Lock or unlock a PDF ===================
  const QPDF = '/qpdf/qpdf.js?v=12.2.0', QPDF_WASM = '/qpdf/qpdf.wasm?v=12.2.0';
  // qpdf as a command, on a fresh copy each time (its memory is thrown away after): { code, out, err }
  async function qpdf(bytes, args) {
    if (!window.OmniQpdf) await loadScript(QPDF);
    if (typeof window.OmniQpdf !== 'function' || typeof WebAssembly !== 'object') throw mine(t('This browser can\'t do that here'));
    const errs = [];
    // This build writes what qpdf says with console.log / console.error, taken when it starts (its print options are
    // left out): for that moment they are ours, so its messages can be read and nothing goes to the console
    const con = { log: console.log, error: console.error };
    let start;
    console.log = () => {};
    console.error = (...a) => errs.push(a.join(' '));
    try { start = window.OmniQpdf({ noInitialRun: true, locateFile: () => QPDF_WASM }); } finally { Object.assign(console, con); }
    const q = await start;
    q.FS.writeFile('/in.pdf', bytes);
    let code;
    try { code = q.callMain(args.slice()); } catch (e) { code = typeof e?.status === 'number' ? e.status : 2; if (typeof e?.status !== 'number') errs.push(String(e?.message || e)); }
    let out = null;
    try { out = q.FS.readFile('/out.pdf'); } catch {}
    return { code, out, err: errs.join('\n') };
  }
  // 'none' (no password), 'open' (a password is needed to open it), 'limits' (it opens, but printing or copying
  // is limited by an owner password), or 'bad' (not a PDF qpdf can read)
  // (qpdf's --requires-password stops at "invalid password" in this build, so: is it encrypted (pdf-lib), and if so,
  // does it open with no password)
  async function pdfLockState(file) {
    const bytes = new Uint8Array(await file.arrayBuffer());
    if (!window.PDFLib) await loadScript(PDFLIB);
    try {
      await window.PDFLib.PDFDocument.load(bytes, { updateMetadata: false });
      return 'none';
    } catch (err) {
      const r = await qpdf(bytes, ['--password=', '--decrypt', '/in.pdf', '/out.pdf']);
      const opens = r.out && (r.code === 0 || r.code === 3);
      if (/encrypt/i.test(err?.message || '')) return opens ? 'limits' : 'open';
      // pdf-lib could not read it: qpdf decides
      return opens ? 'none' : /password/i.test(r.err) ? 'open' : 'bad';
    }
  }
  const randomPw = () => btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(18)))).replace(/[+/=]/g, 'x');
  // opts: { print (default true), copy (default true) }
  async function pdfLock(file, password, opts = {}) {
    password = String(password || '');
    if (password.length < 4) throw mine(t('Use a password of at least 4 characters.'));
    const bytes = new Uint8Array(await file.arrayBuffer());
    const args = ['/in.pdf', '--encrypt', `--user-password=${password}`, `--owner-password=${randomPw()}`, '--bits=256'];
    if (opts.print === false) args.push('--print=none');
    if (opts.copy === false) args.push('--extract=n');
    args.push('--', '/out.pdf');
    const r = await qpdf(bytes, args);
    if (!r.out || (r.code !== 0 && r.code !== 3)) {
      if (/password/i.test(r.err)) throw mine(t('{name} already has a password. Unlock it first.', { name: file.name }));
      throw mine(t('{name} could not be read as a PDF.', { name: file.name }));
    }
    stat('ftpdflock');
    return new File([r.out], `${baseName(file.name)} (${t('locked')}).pdf`, { type: 'application/pdf' });
  }
  async function pdfUnlock(file, password) {
    const bytes = new Uint8Array(await file.arrayBuffer());
    const r = await qpdf(bytes, [`--password=${String(password || '')}`, '--decrypt', '/in.pdf', '/out.pdf']);
    if (!r.out || (r.code !== 0 && r.code !== 3)) {
      if (/invalid password|password/i.test(r.err)) throw mine(t('That password is not right. Try again.'));
      throw mine(t('{name} could not be read as a PDF.', { name: file.name }));
    }
    stat('ftpdfunlock');
    return new File([r.out], `${baseName(file.name)} (${t('unlocked')}).pdf`, { type: 'application/pdf' });
  }

  // =================== 4. Long screenshot ===================
  const COLS = 64;
  // Each row of the picture (at width W) as COLS grey values
  function rowsOf(im, W) {
    const { w, h } = dims(im);
    const H = Math.max(1, Math.round((h * W) / w));
    const c = canvasOf(COLS, H);
    const g = c.getContext('2d', { willReadFrequently: true });
    g.drawImage(im, 0, 0, COLS, H);
    const d = g.getImageData(0, 0, COLS, H).data;
    const out = new Float32Array(COLS * H);
    for (let i = 0; i < COLS * H; i++) out[i] = d[i * 4] * 0.299 + d[i * 4 + 1] * 0.587 + d[i * 4 + 2] * 0.114;
    c.width = c.height = 0;
    return { rows: out, H };
  }
  const rowDiff = (a, ra, b, rb) => {
    let s = 0;
    for (let i = 0, oa = ra * COLS, ob = rb * COLS; i < COLS; i++) s += Math.abs(a[oa + i] - b[ob + i]);
    return s / COLS;
  };
  const rowFlat = (a, r) => {
    let lo = 255, hi = 0;
    for (let i = 0, o = r * COLS; i < COLS; i++) { const v = a[o + i]; if (v < lo) lo = v; if (v > hi) hi = v; }
    return hi - lo < 8;
  };
  // The rows that stay in place at the top and the bottom of every screenshot (status bar, app bars)
  function fixedBars(sigs) {
    if (sigs.length < 2 || sigs.some((s) => s.H !== sigs[0].H)) return { top: 0, bot: 0 };
    const H = sigs[0].H;
    // Most columns the same (a clock or battery that changed touches only a few)
    const same = (r) => sigs.every((s, i) => {
      if (!i) return true;
      const a = sigs[i - 1].rows;
      let ok = 0;
      for (let c = 0, o = r * COLS; c < COLS; c++) if (Math.abs(a[o + c] - s.rows[o + c]) < 8) ok++;
      return ok >= COLS * 0.8;
    });
    // A bar may change a little between screenshots (the clock, the battery): the bar is the longest top (bottom)
    // part whose rows are mostly the same and that ends on a row that is the same (2026-12-16)
    const edge = (max, rowAt) => {
      let n = 0, best = 0;
      for (let k = 0; k < max; k++) {
        if (same(rowAt(k))) { n++; if (n >= (k + 1) * 0.8) best = k + 1; }
      }
      return best;
    };
    const top = edge(Math.floor(H * 0.3), (k) => k);
    const bot = edge(Math.floor(H * 0.25), (k) => H - 1 - k);
    // A screenshot that is exactly the same as the one before has no bars to find
    if (top + bot >= H * 0.5) return { top: 0, bot: 0 };
    return { top, bot };
  }
  // How many rows at the end of a's middle part are the same as the start of b's middle part (0: not found)
  function overlap(a, b, top, bot) {
    const na = a.H - top - bot, nb = b.H - top - bot;
    const max = Math.min(na, nb) - 2;
    let best = 0, bestCost = Infinity;
    for (let L = max; L >= 12; L--) {
      const n = Math.min(48, L);
      let cost = 0, flat = 0;
      for (let k = 0; k < n; k++) {
        const i = Math.floor((k * (L - 1)) / Math.max(1, n - 1));
        cost += rowDiff(a.rows, top + na - L + i, b.rows, top + i);
        if (rowFlat(b.rows, top + i)) flat++;
        if (cost / n > bestCost + 0.01) break;
      }
      cost /= n;
      // Only blank rows match anything: not a real overlap
      if (flat > n * 0.85) continue;
      if (cost < bestCost - 0.01) { bestCost = cost; best = L; }
    }
    return bestCost < 6 ? best : 0;
  }
  // files in order (top first). Returns { file, missed: [picture numbers whose overlap was not found] }
  async function stitch(files, opts = {}) {
    if (files.length < 2) throw mine(t('Choose at least 2 screenshots'));
    const ims = [];
    for (const f of files) ims.push(await decode(f));
    const W = dims(ims[0]).w;
    const sigs = ims.map((im) => rowsOf(im, W));
    const { top, bot } = fixedBars(sigs);
    // The rows taken from each picture: [from, to) at width W
    const parts = [];
    const missed = [];
    sigs.forEach((s, i) => {
      const end = s.H - (i === sigs.length - 1 ? 0 : bot);
      if (!i) { parts.push({ i, from: 0, to: end }); return; }
      const L = overlap(sigs[i - 1], s, top, bot);
      if (!L) missed.push(i + 1);
      parts.push({ i, from: top + L, to: end });
    });
    // The last picture keeps its bottom bar; the ones before it lose it (above)
    let total = parts.reduce((n, p) => n + Math.max(0, p.to - p.from), 0);
    const k = Math.min(1, MAX_SIDE * 2 / total, Math.sqrt(MAX_AREA / (W * total)));
    const cw = Math.max(1, Math.round(W * k));
    total = Math.max(1, Math.round(total * k));
    const c = canvasOf(cw, total);
    const g = c.getContext('2d');
    g.imageSmoothingQuality = 'high';
    let y = 0;
    for (const p of parts) {
      const im = ims[p.i];
      const { w, h } = dims(im);
      const r = h / sigs[p.i].H; // picture rows per row at width W
      const rows = Math.max(0, p.to - p.from);
      if (!rows) continue;
      const dh = Math.round((y + rows) * k) - Math.round(y * k);
      g.drawImage(im, 0, p.from * r, w, rows * r, 0, Math.round(y * k), cw, dh);
      y += rows;
    }
    ims.forEach((im) => im.close?.());
    const png = opts.type !== 'jpeg' && cw * total <= 12000000;
    const blob = await toBlob(c, png ? 'image/png' : 'image/jpeg', 0.92);
    c.width = c.height = 0;
    stat('ftstitch', files.length);
    const file = new File([blob], `${baseName(files[0].name)} (${t('long')}).${png ? 'png' : 'jpg'}`, { type: blob.type });
    file.note = `${cw} × ${total} · ${size(blob.size)}`;
    return { file, missed, bars: { top, bot } };
  }

  // =================== 5. Move contacts ===================
  // Quoted-printable (old Android vCard 2.1) and its character set
  function unQp(s, charset) {
    const bytes = [];
    const str = s.replace(/=\r?\n/g, '');
    for (let i = 0; i < str.length; i++) {
      if (str[i] === '=' && /^[0-9A-Fa-f]{2}$/.test(str.slice(i + 1, i + 3))) { bytes.push(parseInt(str.slice(i + 1, i + 3), 16)); i += 2; } else {
        for (const b of new TextEncoder().encode(str[i])) bytes.push(b);
      }
    }
    try { return new TextDecoder(charset || 'utf-8').decode(new Uint8Array(bytes)); } catch { return new TextDecoder().decode(new Uint8Array(bytes)); }
  }
  const unEsc = (s) => s.replace(/\\n/gi, ' ').replace(/\\([,;:\\])/g, '$1');
  // One property line: { name, params (upper case), value (decoded) }
  function prop(line) {
    // The name and its parameters end at the first : that is not inside quotes
    let i = 0, q = false;
    for (; i < line.length; i++) { if (line[i] === '"') q = !q; else if (line[i] === ':' && !q) break; }
    const head = line.slice(0, i), raw = line.slice(i + 1);
    const bits = head.split(';');
    const name = bits[0].replace(/^item\d+\./i, '').toUpperCase();
    const params = bits.slice(1).join(';').toUpperCase();
    const charset = (/CHARSET=([\w-]+)/i.exec(head) || [])[1];
    const value = /QUOTED-PRINTABLE/i.test(params) ? unQp(raw, charset) : raw;
    return { name, params, value };
  }
  // A phone number to compare: its last 9 digits (+962 79… and 079… are the same number)
  const phoneKey = (v) => { const d = String(v).replace(/[^\d]/g, ''); return d.length >= 6 ? d.slice(-9) : ''; };
  // Contacts from .vcf text: [{ lines (the card as it was, without BEGIN/END), name, phones, emails }]
  function parseVcf(text) {
    // Folded lines (a line starting with a space goes on the one before), and quoted-printable soft breaks
    const lines = String(text).replace(/^﻿/, '').replace(/\r\n|\r/g, '\n').replace(/\n[ \t]/g, '').split('\n');
    const joined = [];
    for (const l of lines) {
      const prev = joined[joined.length - 1];
      if (prev != null && /QUOTED-PRINTABLE/i.test(prev.split(':')[0]) && /=$/.test(prev)) joined[joined.length - 1] = prev.slice(0, -1) + l;
      else joined.push(l);
    }
    const cards = [];
    let cur = null;
    for (const l of joined) {
      if (/^BEGIN:VCARD\s*$/i.test(l)) { cur = []; continue; }
      if (/^END:VCARD\s*$/i.test(l)) {
        if (cur) cards.push(cur);
        cur = null;
        continue;
      }
      if (cur && l.trim()) cur.push(l);
    }
    return cards.map((card) => {
      const c = { lines: card, name: '', phones: [], emails: [], org: '' };
      let n = '';
      for (const l of card) {
        const p = prop(l);
        if (p.name === 'FN' && !c.name) c.name = unEsc(p.value).trim();
        else if (p.name === 'N' && !n) {
          // N is family;given;middle: shown as given middle family
          const [fam, giv, mid] = p.value.split(';');
          n = [giv, mid, fam].filter((x) => x && x.trim()).map((x) => unEsc(x).trim()).join(' ');
        } else if (p.name === 'TEL' && p.value.trim()) c.phones.push(p.value.trim().replace(/^tel:/i, ''));
        else if (p.name === 'EMAIL' && p.value.trim()) c.emails.push(p.value.trim().replace(/^mailto:/i, ''));
        else if (p.name === 'ORG' && !c.org) c.org = p.value.split(';').map((x) => unEsc(x).trim()).filter(Boolean).join(', ');
      }
      if (!c.name) c.name = n;
      return c;
    }).filter((c) => c.name || c.phones.length || c.emails.length);
  }
  // Contacts from a CSV file (2026-12-25, chat "Send a contact" > Upload a contact file): Google Contacts
  // ("First Name", "Phone 1 - Value", "E-mail 1 - Value", "Organization Name"), Outlook ("Mobile Phone",
  // "E-mail Address", "Company"), Apple/iCloud exports and simple "Name, Phone, Email" sheets.
  // Returns [{ name, phones, emails, org }]
  function csvRows(text) {
    const t = String(text).replace(/^\uFEFF/, '');
    const first = t.split(/\r?\n/, 1)[0];
    const sep = (first.match(/;/g) || []).length > (first.match(/,/g) || []).length ? ';' : (first.match(/\t/g) || []).length > (first.match(/,/g) || []).length ? '\t' : ',';
    const rows = [];
    let row = [], cell = '', q = false;
    for (let i = 0; i < t.length; i++) {
      const ch = t[i];
      if (q) {
        if (ch === '"' && t[i + 1] === '"') { cell += '"'; i++; } else if (ch === '"') q = false; else cell += ch;
      } else if (ch === '"' && cell === '') q = true;
      else if (ch === sep) { row.push(cell); cell = ''; } else if (ch === '\n' || ch === '\r') {
        if (ch === '\r' && t[i + 1] === '\n') i++;
        row.push(cell); cell = '';
        if (row.some((x) => x.trim())) rows.push(row);
        row = [];
      } else cell += ch;
    }
    row.push(cell);
    if (row.some((x) => x.trim())) rows.push(row);
    return rows;
  }
  function parseContactsCsv(text) {
    const rows = csvRows(text);
    if (rows.length < 2) return [];
    const head = rows[0].map((h) => h.trim().toLowerCase());
    const find = (re, not) => head.map((h, i) => (re.test(h) && !(not && not.test(h)) ? i : -1)).filter((i) => i >= 0);
    const label = /type|label|kind|نوع/;
    const full = find(/^(name|full ?name|display ?name|contact ?name|الاسم|اسم)$/);
    const firstN = find(/^(first ?name|given ?name|الاسم الأول)$/);
    const midN = find(/^(middle ?name|additional ?name)$/);
    const lastN = find(/^(last ?name|family ?name|surname|اسم العائلة)$/);
    const tel = find(/phone|mobile|tel|cell|هاتف|جوال|موبايل/, new RegExp(label.source + '|fax'));
    const mail = find(/e-?mail|بريد/, label);
    const org = find(/^(organi[sz]ation( 1)?( - )?( ?name)?|company|الشركة)$/);
    if (!tel.length && !mail.length) return [];
    const out = [];
    for (const r of rows.slice(1)) {
      const v = (i) => (r[i] || '').trim();
      let name = full.map(v).find(Boolean) || '';
      if (!name) name = [...firstN, ...midN, ...lastN].map(v).filter(Boolean).join(' ');
      // A cell can hold more than one number or email (Google: "+1 555 ::: +1 666")
      const many = (cols) => [...new Set(cols.flatMap((i) => v(i).split(/\s*:::\s*|\s*\|\s*/)).map((x) => x.trim()).filter(Boolean))];
      const c = { name, phones: many(tel).filter((x) => /\d{3}/.test(x)), emails: many(mail).filter((x) => x.includes('@')), org: org.map(v).find(Boolean) || '' };
      if (!c.name) c.name = c.emails[0] || c.phones[0] || '';
      if (c.phones.length || c.emails.length) out.push(c);
    }
    return out;
  }
  // Contacts from files (.vcf or .csv, any number): [{ name, phones, emails, org }], at most `max`
  async function contactsOf(files, max = 2000) {
    let all = [];
    for (const f of files) {
      const text = await f.text();
      const list = /BEGIN:VCARD/i.test(text) ? parseVcf(text).map(({ name, phones, emails, org }) => ({ name: name || emails[0] || phones[0] || '', phones, emails, org })) : parseContactsCsv(text);
      all = all.concat(list);
      if (all.length >= max) break;
    }
    return all.slice(0, max);
  }
  // Groups of the same person: same phone number, same email, or (sameName) the same name
  function contactGroups(cards, opts = {}) {
    const parent = cards.map((_, i) => i);
    const find = (i) => (parent[i] === i ? i : (parent[i] = find(parent[i])));
    const join = (a, b) => { a = find(a); b = find(b); if (a !== b) parent[Math.max(a, b)] = Math.min(a, b); };
    const seen = new Map();
    const link = (key, i) => { if (!key) return; if (seen.has(key)) join(seen.get(key), i); else seen.set(key, i); };
    cards.forEach((c, i) => {
      for (const p of c.phones) link('t' + phoneKey(p), i);
      for (const e of c.emails) link('e' + e.toLowerCase(), i);
      if (opts.sameName && c.name) link('n' + c.name.toLocaleLowerCase().replace(/\s+/g, ' '), i);
    });
    const groups = new Map();
    cards.forEach((c, i) => { const r = find(i); if (!groups.has(r)) groups.set(r, []); groups.get(r).push(i); });
    return [...groups.values()];
  }
  // One card from a group: the fullest card, with the other cards' numbers and emails it doesn't have yet
  function mergeCards(list) {
    const base = list.slice().sort((a, b) => b.lines.length - a.lines.length)[0];
    const lines = base.lines.slice();
    const phones = new Set(base.phones.map(phoneKey));
    const emails = new Set(base.emails.map((e) => e.toLowerCase()));
    const v21 = lines.some((l) => /^VERSION:2\.1/i.test(l));
    for (const c of list) {
      if (c === base) continue;
      for (const p of c.phones) if (!phones.has(phoneKey(p))) { phones.add(phoneKey(p)); lines.push(v21 ? `TEL;CELL:${p}` : `TEL;TYPE=CELL:${p}`); }
      for (const e of c.emails) if (!emails.has(e.toLowerCase())) { emails.add(e.toLowerCase()); lines.push(v21 ? `EMAIL;INTERNET:${e}` : `EMAIL;TYPE=INTERNET:${e}`); }
    }
    return { ...base, lines, phones: [...base.phones], emails: [...base.emails] };
  }
  // One .vcf from one or more contacts files. opts: { merge (default true), sameName }
  async function contactsFile(files, opts = {}) {
    let cards = [];
    for (const f of files) cards = cards.concat(parseVcf(await f.text()));
    if (!cards.length) throw mine(t('No contacts were found in this file. Choose a .vcf contacts file.'));
    const groups = opts.merge === false ? cards.map((_, i) => [i]) : contactGroups(cards, opts);
    const out = groups.map((g) => (g.length > 1 ? mergeCards(g.map((i) => cards[i])) : cards[g[0]]));
    const text = out.map((c) => ['BEGIN:VCARD', ...c.lines, 'END:VCARD'].join('\r\n')).join('\r\n') + '\r\n';
    const file = new File([text], `${t('Contacts')} (${out.length}).vcf`, { type: 'text/vcard' });
    file.note = t('{n} contacts', { n: out.length.toLocaleString() }) + ' · ' + size(file.size);
    stat('ftcontacts', out.length);
    return { file, count: cards.length, kept: out.length, merged: cards.length - out.length };
  }

  // =================== 6. WhatsApp chat viewer ===================
  // A small ZIP reader (the export can hold thousands of photos): [{ name, method, csize, off, file }]
  async function zipList(f) {
    const u32 = (dv, o) => dv.getUint32(o, true), u16 = (dv, o) => dv.getUint16(o, true);
    const tailLen = Math.min(f.size, 65557);
    const tail = new DataView(await f.slice(f.size - tailLen).arrayBuffer());
    let e = -1;
    for (let i = tailLen - 22; i >= 0; i--) if (u32(tail, i) === 0x06054b50) { e = i; break; }
    if (e < 0) throw mine(t('{name} could not be read as a ZIP.', { name: f.name }));
    let count = u16(tail, e + 10), cdSize = u32(tail, e + 12), cdOff = u32(tail, e + 16);
    if (cdOff === 0xffffffff || count === 0xffff) {
      const loc = e - 20;
      if (loc >= 0 && u32(tail, loc) === 0x07064b50) {
        const at = Number(tail.getBigUint64(loc + 8, true));
        const rec = new DataView(await f.slice(at, at + 56).arrayBuffer());
        count = Number(rec.getBigUint64(32, true));
        cdSize = Number(rec.getBigUint64(40, true));
        cdOff = Number(rec.getBigUint64(48, true));
      }
    }
    const cd = new DataView(await f.slice(cdOff, cdOff + cdSize).arrayBuffer());
    const dec = new TextDecoder();
    const list = [];
    for (let p = 0, k = 0; k < count && p + 46 <= cd.byteLength; k++) {
      if (u32(cd, p) !== 0x02014b50) break;
      const flags = u16(cd, p + 8), method = u16(cd, p + 10);
      let csize = u32(cd, p + 20), usize = u32(cd, p + 24), off = u32(cd, p + 42);
      const nl = u16(cd, p + 28), xl = u16(cd, p + 30), cl = u16(cd, p + 32);
      const name = dec.decode(new Uint8Array(cd.buffer, p + 46, nl));
      for (let x = p + 46 + nl, end = x + xl; x + 4 <= end;) {
        const id = u16(cd, x), len = u16(cd, x + 2);
        if (id === 1) {
          let y = x + 4;
          if (usize === 0xffffffff) { usize = Number(cd.getBigUint64(y, true)); y += 8; }
          if (csize === 0xffffffff) { csize = Number(cd.getBigUint64(y, true)); y += 8; }
          if (off === 0xffffffff) off = Number(cd.getBigUint64(y, true));
        }
        x += 4 + len;
      }
      p += 46 + nl + xl + cl;
      if (!name.endsWith('/') && !(flags & 1) && !/(^|\/)__MACOSX\//.test(name)) list.push({ name, leaf: name.split('/').pop(), method, csize, usize, off, file: f });
    }
    return list;
  }
  async function zipBlob(x, type = '') {
    const head = new DataView(await x.file.slice(x.off, x.off + 30).arrayBuffer());
    const start = x.off + 30 + head.getUint16(26, true) + head.getUint16(28, true);
    const raw = x.file.slice(start, start + x.csize);
    if (x.method === 0) return new Blob([raw], { type });
    if (x.method !== 8 || typeof DecompressionStream !== 'function') throw mine(t('This browser can\'t open this ZIP. Try Chrome, Edge, Firefox or Safari.'));
    const b = await new Response(raw.stream().pipeThrough(new DecompressionStream('deflate-raw'))).blob();
    return new Blob([b], { type });
  }
  // Arabic-Indic and Persian digits as 0-9; the invisible direction marks WhatsApp puts in, taken out
  const plainDigits = (s) => s.replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x0660)).replace(/[۰-۹]/g, (d) => String(d.charCodeAt(0) - 0x06F0));
  const IOS = /^\[(\d{1,4}[./-]\d{1,2}[./-]\d{1,4}),? ([^\]]{3,24})\] ([\s\S]*)$/;
  const ANDROID = /^(\d{1,4}[./-]\d{1,2}[./-]\d{1,4}),? ([^-–]{3,24}?) [-–] ([\s\S]*)$/;
  // Messages from the chat's text: [{ date, time, who ('' for WhatsApp's own lines), text, media (file name) }]
  function parseChat(text, mediaNames = []) {
    const media = new Set(mediaNames.map((n) => n.toLowerCase()));
    const lines = String(text).replace(/^﻿/, '').replace(/\r\n|\r/g, '\n').split('\n');
    const msgs = [];
    for (const raw of lines) {
      const line = plainDigits(raw.replace(/[‎‏‪-‮⁦-⁩]/g, '').replace(/[  ]/g, ' '));
      const m = IOS.exec(line) || ANDROID.exec(line);
      if (!m || !/\d{1,2}[:.]\d{2}/.test(m[2])) {
        if (msgs.length) msgs[msgs.length - 1].text += '\n' + raw.replace(/[‎‏]/g, '');
        continue;
      }
      let who = '', body = m[3];
      const c = body.indexOf(': ');
      if (c > 0 && c <= 60 && !body.slice(0, c).includes('\n')) { who = body.slice(0, c).trim(); body = body.slice(c + 2); }
      msgs.push({ date: m[1], time: m[2].trim(), who, text: body });
    }
    // Attachments: a file of the ZIP named in the message (<attached: X> on iPhone, "X (file attached)" on Android)
    for (const msg of msgs) {
      const att = /<[^<>:]{2,30}: ([^<>]+?)>/.exec(msg.text);
      let name = att && media.has(att[1].trim().toLowerCase()) ? att[1].trim() : '';
      if (name) msg.text = msg.text.replace(att[0], '').trim();
      else {
        for (const tok of msg.text.match(/[\w~.()-]+\.[A-Za-z0-9]{2,5}/g) || []) {
          if (media.has(tok.toLowerCase())) { name = tok; break; }
        }
        if (name) {
          const at = msg.text.indexOf(name);
          // and the words after it in brackets, "(file attached)" in the phone's language
          msg.text = (msg.text.slice(0, at) + msg.text.slice(at + name.length).replace(/^\s*\([^)\n]{1,40}\)/, '')).trim();
        }
      }
      if (name) msg.media = name;
    }
    return msgs;
  }
  // The people in it, most messages first
  const chatPeople = (msgs) => {
    const n = new Map();
    for (const m of msgs) if (m.who) n.set(m.who, (n.get(m.who) || 0) + 1);
    return [...n.entries()].sort((a, b) => b[1] - a[1]).map(([w]) => w);
  };
  // The chat's name from the file's name ("WhatsApp Chat with Sam.zip", "WhatsApp Chat - Sam.zip", in other languages too)
  const chatTitle = (name) => baseName(name).replace(/^WhatsApp\s*/i, '').replace(/^(chat with|chat -|chat)\s*/i, '').replace(/^[-–:\s]+/, '').trim() || baseName(name);
  // Opens a chat: from a .zip (text + media) or a .txt. Returns { title, msgs, media: Map(lower name -> zip entry) }
  async function openChat(file) {
    let text = '', media = new Map();
    const head = new Uint8Array(await file.slice(0, 2).arrayBuffer());
    if (head[0] === 0x50 && head[1] === 0x4b) {
      const list = await zipList(file);
      const txt = list.filter((x) => /\.txt$/i.test(x.leaf)).sort((a, b) => (/chat/i.test(b.leaf) - /chat/i.test(a.leaf)) || b.usize - a.usize)[0];
      if (!txt) throw mine(t('No WhatsApp chat was found in {name}. Export the chat from WhatsApp and choose that file.', { name: file.name }));
      text = await (await zipBlob(txt)).text();
      for (const x of list) if (x !== txt) media.set(x.leaf.toLowerCase(), x);
    } else {
      text = await file.text();
    }
    const msgs = parseChat(text, [...media.keys()]);
    if (msgs.length < 1) throw mine(t('No WhatsApp chat was found in {name}. Export the chat from WhatsApp and choose that file.', { name: file.name }));
    stat('ftwachat', Math.min(100000, msgs.length));
    return { title: chatTitle(file.name), msgs, media };
  }
  const MEDIA_TYPES = { jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp', gif: 'image/gif', mp4: 'video/mp4', '3gp': 'video/3gpp', mov: 'video/quicktime',
    opus: 'audio/ogg', ogg: 'audio/ogg', m4a: 'audio/mp4', mp3: 'audio/mpeg', aac: 'audio/aac', amr: 'audio/amr', wav: 'audio/wav', pdf: 'application/pdf', vcf: 'text/vcard' };
  const extOf = (n) => (/\.(\w+)$/.exec(n) || [])[1]?.toLowerCase() || '';

  const WA_STYLE = `
.wa-dialog { width: min(760px, 100vw); max-width: 100vw; height: min(92vh, 1000px); max-height: 100vh; padding: 0; display: flex; flex-direction: column; overflow: hidden; }
.wa-dialog:not([open]) { display: none; }
.wa-head { display: flex; align-items: center; gap: 8px; padding: 10px 12px; border-bottom: 1px solid var(--border); flex-wrap: wrap; }
.wa-head h3 { margin: 0; flex: 1 1 160px; font-size: 1.05rem; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.wa-head input[type=search] { flex: 1 1 140px; min-width: 0; }
.wa-head select { max-width: 40%; }
.wa-body { flex: 1; overflow-y: auto; padding: 10px 12px 16px; background: rgba(0,0,0,.03); }
.wa-more { display: block; margin: 0 auto 10px; }
.wa-day { text-align: center; margin: 12px 0 6px; }
.wa-day span { display: inline-block; font-size: .78rem; padding: 3px 10px; border-radius: 8px; background: var(--accent-soft); }
.wa-sys { text-align: center; font-size: .8rem; opacity: .75; margin: 6px 10%; white-space: pre-wrap; }
.wa-msg { max-width: 78%; margin: 3px 0; padding: 6px 9px 4px; border-radius: 10px; background: var(--card, #fff); color: var(--fg); box-shadow: 0 1px 1px rgba(0,0,0,.08); white-space: pre-wrap; overflow-wrap: anywhere; width: fit-content; }
.wa-msg.me { margin-left: auto; background: #d9fdd3; color: #111; }
.wa-msg b { display: block; font-size: .78rem; margin-bottom: 2px; }
.wa-msg small { display: block; text-align: end; font-size: .7rem; opacity: .65; margin-top: 2px; }
.wa-msg img, .wa-msg video { display: block; max-width: 100%; max-height: 320px; border-radius: 6px; margin: 2px 0; }
.wa-msg audio { display: block; max-width: 100%; margin: 2px 0; }
.wa-msg .wa-file { display: inline-block; margin: 2px 0; }
.wa-msg mark { background: #ffe066; color: #111; border-radius: 2px; }
.wa-count { font-size: .85rem; opacity: .8; text-align: center; margin: 4px 0 8px; }
`;
  let waDlg = null, wa = null; // wa: { chat, me, shown (how many from the end), query, urls: Map }
  const WA_PAGE = 300;
  function waDialog() {
    if (waDlg) return waDlg;
    const s = document.createElement('style');
    s.textContent = WA_STYLE;
    document.head.appendChild(s);
    waDlg = document.createElement('dialog');
    waDlg.id = 'dlg-wachat';
    waDlg.className = 'wa-dialog';
    waDlg.setAttribute('aria-labelledby', 'wa-title');
    waDlg.innerHTML = `<div class="wa-head"><h3 id="wa-title"></h3>
      <select id="wa-me"></select>
      <input type="search" id="wa-find" autocomplete="off">
      <button type="button" class="btn ghost small" data-wa="print"></button>
      <button type="button" class="btn ghost small" data-wa="close"></button></div>
      <div class="wa-body" role="log"></div>`;
    $('#wa-me', waDlg).setAttribute('aria-label', t('Which one is you?'));
    $('#wa-find', waDlg).placeholder = t('Search the chat');
    $('#wa-find', waDlg).setAttribute('aria-label', t('Search the chat'));
    $('[data-wa=print]', waDlg).textContent = t('Print or save as PDF');
    $('[data-wa=close]', waDlg).textContent = t('Close');
    waDlg.addEventListener('click', (e) => {
      const b = e.target.closest('button');
      if (!b) return;
      if (b.dataset.wa === 'close') waDlg.close();
      else if (b.dataset.wa === 'print') waPrint();
      else if (b.dataset.wa === 'more') { const body = $('.wa-body', waDlg); const h = body.scrollHeight; wa.shown += WA_PAGE; waRender(); body.scrollTop = body.scrollHeight - h; }
      else if (b.dataset.wa === 'file') waSave(b.dataset.name);
    });
    $('#wa-me', waDlg).onchange = (e) => { wa.me = e.target.value; waRender(true); };
    let tm = 0;
    $('#wa-find', waDlg).oninput = (e) => { clearTimeout(tm); tm = setTimeout(() => { wa.query = e.target.value.trim(); waRender(true); }, 250); };
    waDlg.addEventListener('close', () => { for (const u of wa?.urls.values() || []) URL.revokeObjectURL(u); if (wa) wa.urls = new Map(); });
    document.body.appendChild(waDlg);
    return waDlg;
  }
  async function waUrl(name) {
    const key = name.toLowerCase();
    if (wa.urls.has(key)) return wa.urls.get(key);
    const x = wa.chat.media.get(key);
    if (!x) return '';
    const url = URL.createObjectURL(await zipBlob(x, MEDIA_TYPES[extOf(name)] || ''));
    wa.urls.set(key, url);
    return url;
  }
  async function waSave(name) {
    try {
      const x = wa.chat.media.get(name.toLowerCase());
      if (!x) return;
      const blob = await zipBlob(x, MEDIA_TYPES[extOf(name)] || '');
      const a = Object.assign(document.createElement('a'), { href: URL.createObjectURL(blob), download: x.leaf });
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(a.href), 30000);
    } catch (err) { toast(err.message); }
  }
  // Text with the found words marked
  function marked(text, q) {
    if (!q) return esc(text);
    const low = text.toLocaleLowerCase(), lq = q.toLocaleLowerCase();
    let out = '', at = 0;
    for (let i = low.indexOf(lq); i >= 0; i = low.indexOf(lq, i + lq.length)) { out += esc(text.slice(at, i)) + '<mark>' + esc(text.slice(i, i + q.length)) + '</mark>'; at = i + q.length; }
    return out + esc(text.slice(at));
  }
  function waRender(reset) {
    const body = $('.wa-body', waDlg);
    if (reset) wa.shown = WA_PAGE;
    const q = wa.query || '';
    const all = wa.chat.msgs;
    let list = q ? all.filter((m) => m.text.toLocaleLowerCase().includes(q.toLocaleLowerCase()) || (m.media || '').toLowerCase().includes(q.toLowerCase())) : all;
    const found = list.length;
    const from = Math.max(0, list.length - wa.shown);
    list = list.slice(from);
    const group = chatPeople(all).length > 2;
    const html = [];
    if (q) html.push(`<p class="wa-count">${esc(found ? t('{n} found', { n: found.toLocaleString() }) : t('Nothing found'))}</p>`);
    if (from > 0) html.push(`<button type="button" class="btn ghost small wa-more" data-wa="more">${esc(t('Show earlier messages'))}</button>`);
    let day = '';
    list.forEach((m) => {
      if (m.date !== day) { day = m.date; html.push(`<div class="wa-day"><span>${esc(day)}</span></div>`); }
      if (!m.who) { html.push(`<div class="wa-sys">${marked(m.text, q)}</div>`); return; }
      const me = m.who === wa.me;
      let media = '';
      if (m.media) {
        const ext = extOf(m.media), type = MEDIA_TYPES[ext] || '';
        const n = esc(m.media);
        if (!wa.chat.media.has(m.media.toLowerCase())) media = `<span class="wa-file">📎 ${n}</span>`;
        else if (/^image\//.test(type)) media = `<img alt="${n}" data-media="${n}" loading="lazy">`;
        else if (/^video\//.test(type)) media = `<video controls preload="none" data-media="${n}"></video>`;
        else if (/^audio\//.test(type)) media = `<audio controls preload="none" data-media="${n}"></audio>`;
        else media = `<button type="button" class="btn ghost small wa-file" data-wa="file" data-name="${n}">📎 ${n}</button>`;
      }
      const who = !me && (group || !wa.me) ? `<b style="color:${nameColor(m.who)}">${esc(m.who)}</b>` : '';
      html.push(`<div class="wa-msg${me ? ' me' : ''}">${who}${media}${m.text ? marked(m.text, q) : ''}<small>${esc(m.time)}</small></div>`);
    });
    body.innerHTML = html.join('');
    // Photos, videos and voice messages are taken out of the ZIP when they come into view
    const io = 'IntersectionObserver' in window ? new IntersectionObserver((es) => {
      for (const e of es) if (e.isIntersecting) { io.unobserve(e.target); loadMedia(e.target); }
    }, { root: body, rootMargin: '400px' }) : null;
    for (const el of body.querySelectorAll('[data-media]')) (io ? io.observe(el) : loadMedia(el));
    if (reset || !q) body.scrollTop = body.scrollHeight;
  }
  const loadMedia = (el) => waUrl(el.dataset.media).then((u) => { if (u) el.src = u; }, () => {});
  const nameColor = (s) => { let h = 0; for (const ch of s) h = (h * 31 + ch.codePointAt(0)) % 360; return `hsl(${h} 55% 38%)`; };
  // What is shown, in a hidden frame, printed (the browser's print window can save it as a PDF)
  async function waPrint() {
    const body = $('.wa-body', waDlg);
    const imgs = [...body.querySelectorAll('img[data-media]')];
    await Promise.all(imgs.map((el) => (el.src ? null : loadMedia(el))));
    const frame = document.createElement('iframe');
    frame.className = 'print-frame';
    frame.setAttribute('aria-hidden', 'true');
    frame.style.cssText = 'position:fixed;right:0;bottom:0;width:0;height:0;border:0;';
    const copy = body.cloneNode(true);
    for (const el of copy.querySelectorAll('button, video, audio')) el.replaceWith(Object.assign(document.createElement('span'), { textContent: el.dataset.media ? `📎 ${el.dataset.media}` : '' }));
    frame.srcdoc = `<!doctype html><html dir="${document.documentElement.dir || 'ltr'}"><head><meta charset="utf-8"><title>${esc(wa.chat.title)}</title><style>
      body { font: 13px/1.4 system-ui, sans-serif; color: #111; margin: 12mm; } h1 { font-size: 16px; }
      .wa-day { text-align: center; margin: 10px 0 4px; color: #555; font-size: 11px; } .wa-sys { text-align: center; color: #666; font-size: 11px; }
      .wa-msg { max-width: 75%; margin: 3px 0; padding: 5px 8px; border: 1px solid #ddd; border-radius: 8px; white-space: pre-wrap; break-inside: avoid; width: fit-content; }
      .wa-msg.me { margin-left: auto; background: #e9fbe5; } .wa-msg b { display: block; font-size: 11px; } .wa-msg small { display: block; text-align: right; color: #777; font-size: 10px; }
      .wa-msg img { display: block; max-width: 60mm; max-height: 60mm; } .wa-more, .wa-count { display: none; }
    </style></head><body><h1>${esc(wa.chat.title)}</h1>${copy.innerHTML}</body></html>`;
    frame.onload = () => {
      setTimeout(() => {
        try { frame.contentWindow.focus(); frame.contentWindow.print(); } catch { toast(t('This browser can\'t do that here')); }
        setTimeout(() => frame.remove(), 60000);
      }, 300);
    };
    document.body.appendChild(frame);
  }
  // Shows a chat (from openChat) in its window
  function showChat(chat) {
    waDialog();
    for (const u of wa?.urls.values() || []) URL.revokeObjectURL(u);
    const people = chatPeople(chat.msgs);
    // The other person is in the file's name: in a chat of two, the one who is not is "me"
    const titled = people.find((p) => p.toLocaleLowerCase() === chat.title.toLocaleLowerCase());
    const me = people.length === 2 && titled ? people.find((p) => p !== titled) : '';
    wa = { chat, me, shown: WA_PAGE, query: '', urls: new Map() };
    $('#wa-title', waDlg).textContent = chat.title;
    const sel = $('#wa-me', waDlg);
    sel.replaceChildren(Object.assign(document.createElement('option'), { value: '', textContent: t('Which one is you?') }),
      ...people.map((p) => Object.assign(document.createElement('option'), { value: p, textContent: t('I am {name}', { name: p }) })));
    sel.value = me;
    $('#wa-find', waDlg).value = '';
    if (!waDlg.open) waDlg.showModal();
    waRender(true);
    return waDlg;
  }

  // =================== The panes in File tools ===================
  const panes = {};
  let api = null;
  const html = (s) => { const d = document.createElement('div'); d.innerHTML = s; return d; };
  function listRows(ul, files, opts = {}) {
    ul.replaceChildren(...files.map((f, i) => {
      const li = document.createElement('li');
      li.dataset.i = i;
      li.innerHTML = '<span class="n"></span><small></small>' + (opts.moves
        ? `<button type="button" data-s6="up" ${i ? '' : 'disabled'}>↑</button><button type="button" data-s6="down" ${i < files.length - 1 ? '' : 'disabled'}>↓</button>` : '')
        + '<button type="button" data-s6="x">✕</button>';
      $('.n', li).textContent = f.name;
      $('small', li).textContent = size(f.size);
      for (const [a, l] of [['up', 'Move up'], ['down', 'Move down'], ['x', 'Remove']]) $(`[data-s6=${a}]`, li)?.setAttribute('aria-label', t(l));
      return li;
    }));
  }
  function rowAction(files, e, after) {
    const b = e.target.closest('button[data-s6]');
    const li = b?.closest('li');
    if (!li) return false;
    const i = Number(li.dataset.i);
    if (b.dataset.s6 === 'x') files.splice(i, 1);
    else if (b.dataset.s6 === 'up' && i > 0) [files[i - 1], files[i]] = [files[i], files[i - 1]];
    else if (b.dataset.s6 === 'down' && i < files.length - 1) [files[i + 1], files[i]] = [files[i], files[i + 1]];
    after();
    return true;
  }
  // Runs one job: busy while it works, its files in the results, or its error said
  async function job(what, fn) {
    if (api.busy()) return;
    api.setBusy(true);
    try {
      await fn();
    } catch (err) {
      api.failSay(err, what, t('Something went wrong. Try again.'));
    } finally { api.setBusy(false); }
  }

  // ---- 1. Photo to an exact size ----
  const KB_MAX = 50;
  function mountKb(pane) {
    const st = { files: [] };
    pane.append(html(`<p class="muted small" data-k="kb-about"></p>
      <ul class="ft-list" data-list="kb"></ul>
      <div class="ft-opts">
        <label for="ft-kb"></label>
        <select id="ft-kb"><option value="20">20 KB</option><option value="50" selected>50 KB</option><option value="100">100 KB</option><option value="150">150 KB</option><option value="200">200 KB</option><option value="300">300 KB</option><option value="500">500 KB</option><option value="1000">1 MB</option><option value="2000">2 MB</option><option value="other"></option><option value="0"></option></select>
        <input type="number" id="ft-kbn" min="5" max="50000" step="1" inputmode="numeric" hidden>
        <label for="ft-kbw"></label>
        <span class="ft-kbpx"><input type="number" id="ft-kbw" min="16" max="8000" step="1" inputmode="numeric"> × <input type="number" id="ft-kbh" min="16" max="8000" step="1" inputmode="numeric"></span>
      </div>
      <p class="muted small" data-k="kb-px"></p>
      <div class="row"><button type="button" class="btn ghost" data-s6="add-kb"></button><button type="button" class="btn" data-s6="kb"></button></div>`));
    $('[data-k=kb-about]', pane).textContent = t('For forms that want a photo under a size, like 50 KB, or exactly 600 × 600 pixels: the photo is made a JPEG that fits, as sharp as it can be.');
    $('label[for=ft-kb]', pane).textContent = t('Smaller than');
    $('#ft-kb option[value=other]', pane).textContent = t('Other size…');
    $('#ft-kb option[value="0"]', pane).textContent = t('Any size (only the pixels)');
    $('#ft-kbn', pane).setAttribute('aria-label', t('Smaller than'));
    $('#ft-kbn', pane).placeholder = 'KB';
    $('label[for=ft-kbw]', pane).textContent = t('Pixels (optional)');
    $('#ft-kbw', pane).setAttribute('aria-label', t('Width'));
    $('#ft-kbw', pane).placeholder = t('Width');
    $('#ft-kbh', pane).setAttribute('aria-label', t('Height'));
    $('#ft-kbh', pane).placeholder = t('Height');
    $('[data-k=kb-px]', pane).textContent = t('Leave the pixels empty to keep the shape. With both, the middle of the photo is cut to that shape.');
    $('[data-s6=add-kb]', pane).textContent = t('Choose photos');
    $('[data-s6=kb]', pane).textContent = t('Make them that size');
    const paint = () => {
      listRows($('[data-list=kb]', pane), st.files);
      const other = $('#ft-kb', pane).value === 'other';
      $('#ft-kbn', pane).hidden = !other;
      $('[data-s6=kb]', pane).disabled = api.busy() || !st.files.length;
    };
    $('#ft-kb', pane).onchange = paint;
    pane.addEventListener('click', (e) => {
      if (rowAction(st.files, e, paint)) return;
      const b = e.target.closest('button[data-s6]');
      if (b?.dataset.s6 === 'add-kb') api.pick('image/*', (fs) => { st.files = st.files.concat(fs.filter(isImg)).slice(0, KB_MAX); paint(); });
      else if (b?.dataset.s6 === 'kb') run();
    });
    const opts = () => {
      const v = $('#ft-kb', pane).value;
      return { kb: v === 'other' ? Number($('#ft-kbn', pane).value) || 0 : Number(v), w: Number($('#ft-kbw', pane).value) || 0, h: Number($('#ft-kbh', pane).value) || 0 };
    };
    const run = () => job('Photo size', async () => {
      const o = opts();
      if (!o.kb && !o.w && !o.h) throw mine(t('Choose a size in KB or type the pixels'));
      const out = [];
      for (const [i, f] of st.files.entries()) {
        api.say(t('Making photo {i} of {n}…', { i: i + 1, n: st.files.length }));
        out.push(await fitKb(f, o));
      }
      api.setResults(out);
      stat('ftkb', out.length);
      api.say(out.length === 1 ? t('Done: {size}.', { size: out[0].note }) : t('Done: {n} photos.', { n: out.length }));
    });
    return { paint, set: (fs, o = {}) => { st.files = fs.slice(0, KB_MAX); if (o.kb != null) $('#ft-kb', pane).value = String(o.kb); if (o.w != null) $('#ft-kbw', pane).value = o.w || ''; if (o.h != null) $('#ft-kbh', pane).value = o.h || ''; paint(); }, run };
  }

  // ---- 2. Black out ----
  function mountRedact(pane) {
    let rd = null, page = 0, view = null, scale = 1, drag = null;
    pane.append(html(`<p class="muted small" data-k="rd-about"></p>
      <p class="small ft-rdname" hidden></p>
      <div class="ft-rdview" hidden>
        <div class="row ft-rdnav"><button type="button" class="btn ghost small" data-s6="rd-prev">‹</button><span class="ft-rdpage small"></span><button type="button" class="btn ghost small" data-s6="rd-next">›</button></div>
        <canvas class="ft-rdcanvas"></canvas>
        <p class="muted small" data-k="rd-drag"></p>
        <div class="ft-opts ft-rdfind"><label for="ft-rdword"></label><input type="search" id="ft-rdword" autocomplete="off"><button type="button" class="btn ghost small" data-s6="rd-find"></button></div>
        <div class="row"><button type="button" class="btn ghost small" data-s6="rd-undo"></button><button type="button" class="btn ghost small" data-s6="rd-clear"></button></div>
      </div>
      <p class="muted small" data-k="rd-safe"></p>
      <div class="row"><button type="button" class="btn ghost" data-s6="add-rd"></button><button type="button" class="btn" data-s6="redact"></button></div>`));
    $('[data-k=rd-about]', pane).textContent = t('Hide ID numbers, addresses, signatures or faces before you send a PDF or a photo: draw black boxes over them.');
    $('[data-k=rd-drag]', pane).textContent = t('Drag over what to hide. Tap a box to take it away.');
    $('label[for=ft-rdword]', pane).textContent = t('Black out a word everywhere');
    $('#ft-rdword', pane).placeholder = t('A name, a number…');
    $('[data-s6=rd-find]', pane).textContent = t('Find and black out');
    $('[data-s6=rd-undo]', pane).textContent = t('Undo');
    $('[data-s6=rd-clear]', pane).textContent = t('Take all boxes away');
    $('[data-s6=rd-prev]', pane).setAttribute('aria-label', t('Previous page'));
    $('[data-s6=rd-next]', pane).setAttribute('aria-label', t('Next page'));
    $('[data-k=rd-safe]', pane).textContent = t('Pages with boxes become pictures, so the hidden text is really gone and can\'t be copied or uncovered.');
    $('[data-s6=add-rd]', pane).textContent = t('Choose a PDF or a photo');
    $('[data-s6=redact]', pane).textContent = t('Make the safe copy');
    const cv = $('.ft-rdcanvas', pane);
    cv.style.cssText = 'display:block;max-width:100%;margin:6px auto;touch-action:none;cursor:crosshair;border-radius:4px;box-shadow:0 1px 4px rgba(0,0,0,.2)';
    const undo = [];
    const draw = async () => {
      if (!rd) return;
      const box = Math.min(560, pane.clientWidth || 560);
      let w0, h0;
      if (rd.kind === 'pdf') { const p = await rd.doc.getPage(page + 1); const vp = p.getViewport({ scale: 1 }); w0 = vp.width; h0 = vp.height; } else ({ w: w0, h: h0 } = dims(rd.src));
      scale = Math.min(box / w0, (window.innerHeight * 0.55) / h0, 3) * Math.min(2, window.devicePixelRatio || 1);
      view = await redactCanvas(rd, page, scale, true);
      cv.width = view.width;
      cv.height = view.height;
      cv.style.width = `${view.width / Math.min(2, window.devicePixelRatio || 1)}px`;
      paintView();
    };
    const paintView = (live) => {
      if (!view) return;
      const g = cv.getContext('2d');
      g.drawImage(view, 0, 0);
      if (live) {
        g.fillStyle = 'rgba(0,0,0,.7)';
        g.fillRect(live.x * cv.width, live.y * cv.height, live.w * cv.width, live.h * cv.height);
      }
    };
    const at = (e) => { const r = cv.getBoundingClientRect(); return { x: (e.clientX - r.left) / r.width, y: (e.clientY - r.top) / r.height }; };
    const norm = (a, b) => ({ x: Math.min(a.x, b.x), y: Math.min(a.y, b.y), w: Math.abs(a.x - b.x), h: Math.abs(a.y - b.y) });
    cv.onpointerdown = (e) => { if (!rd || api.busy()) return; drag = { a: at(e) }; cv.setPointerCapture?.(e.pointerId); e.preventDefault(); };
    cv.onpointermove = (e) => { if (drag) paintView(norm(drag.a, at(e))); };
    cv.onpointerup = (e) => {
      if (!drag) return;
      const b = norm(drag.a, at(e));
      drag = null;
      const r = cv.getBoundingClientRect();
      if (b.w * r.width < 6 && b.h * r.height < 6) {
        // A tap: the box under it goes
        const list = rd.boxes[page] || [];
        const i = list.findIndex((x) => b.x >= x.x && b.x <= x.x + x.w && b.y >= x.y && b.y <= x.y + x.h);
        if (i >= 0) { undo.push({ page, list: list.slice() }); list.splice(i, 1); }
      } else {
        undo.push({ page, list: (rd.boxes[page] || []).slice() });
        (rd.boxes[page] ||= []).push(clampBox(b));
      }
      draw().then(paint);
    };
    cv.onpointercancel = () => { drag = null; paintView(); };
    const paint = () => {
      const has = !!rd;
      $('.ft-rdview', pane).hidden = !has;
      $('.ft-rdname', pane).hidden = !has;
      if (has) {
        $('.ft-rdname', pane).textContent = `${rd.file.name} · ${t('{n} boxes', { n: boxCount(rd) })}`;
        $('.ft-rdnav', pane).hidden = rd.n < 2;
        $('.ft-rdpage', pane).textContent = t('Page {i} of {n}', { i: page + 1, n: rd.n });
        $('[data-s6=rd-prev]', pane).disabled = page <= 0;
        $('[data-s6=rd-next]', pane).disabled = page >= rd.n - 1;
        $('.ft-rdfind', pane).hidden = rd.kind !== 'pdf';
      }
      $('[data-s6=rd-undo]', pane).disabled = !undo.length;
      $('[data-s6=redact]', pane).disabled = api.busy() || !rd || !boxCount(rd);
    };
    const set = (f) => job('Black out', async () => {
      api.say(t('Opening {name}…', { name: f.name }));
      rd?.doc?.destroy?.();
      rd = await redactOpen(f);
      page = 0;
      undo.length = 0;
      await draw();
      api.say(t('Drag over what to hide. Tap a box to take it away.'));
    }).then(paint);
    pane.addEventListener('click', (e) => {
      const b = e.target.closest('button[data-s6]');
      if (!b) return;
      const a = b.dataset.s6;
      if (a === 'add-rd') api.pick('application/pdf,.pdf,image/*', (fs) => { const f = fs.find(isPdf) || fs.find(isImg); if (f) set(f); });
      else if (a === 'rd-prev' && page > 0) { page--; draw().then(paint); }
      else if (a === 'rd-next' && rd && page < rd.n - 1) { page++; draw().then(paint); }
      else if (a === 'rd-undo' && undo.length) { const u = undo.pop(); rd.boxes[u.page] = u.list; page = u.page; draw().then(paint); }
      else if (a === 'rd-clear' && rd) { undo.push(...Object.entries(rd.boxes).map(([p, list]) => ({ page: Number(p), list: list.slice() }))); rd.boxes = {}; draw().then(paint); }
      else if (a === 'rd-find') find();
      else if (a === 'redact') save();
    });
    $('#ft-rdword', pane).onkeydown = (e) => { if (e.key === 'Enter') { e.preventDefault(); find(); } };
    const find = () => job('Black out find', async () => {
      const q = $('#ft-rdword', pane).value;
      if (!rd || !q.trim()) return;
      undo.push(...Object.entries(rd.boxes).map(([p, list]) => ({ page: Number(p), list: list.slice() })));
      const n = await redactFind(rd, q);
      api.say(n ? t('Found {n} times. Check each page before you make the copy.', { n }) : t('Not found. A scanned page has no text to search: draw the boxes yourself.'));
      await draw();
    }).then(paint);
    const save = () => job('Black out', async () => {
      api.say(t('Making the safe copy…'));
      const f = await redactSave(rd);
      api.setResults([f]);
      api.say(t('Done: what you blacked out is gone from the copy.'));
    }).then(paint);
    return { paint, set, state: () => rd, setPage: (p) => { page = p; return draw().then(paint); }, find: (q) => { $('#ft-rdword', pane).value = q; return find(); }, save, canvas: cv };
  }

  // ---- 3. Lock or unlock a PDF ----
  function mountLock(pane) {
    let file = null, state = '';
    pane.append(html(`<p class="muted small" data-k="pl-about"></p>
      <p class="small ft-plname" hidden></p>
      <div class="ft-pllock" hidden>
        <div class="ft-opts"><label for="ft-plpw"></label><input type="password" id="ft-plpw" autocomplete="new-password">
        <label for="ft-plpw2"></label><input type="password" id="ft-plpw2" autocomplete="new-password"></div>
        <div class="choice"><label><input type="checkbox" id="ft-plshow"> <span data-k="pl-show"></span></label>
        <label><input type="checkbox" id="ft-plprint" checked> <span data-k="pl-print"></span></label>
        <label><input type="checkbox" id="ft-plcopy" checked> <span data-k="pl-copy"></span></label></div>
        <p class="muted small" data-k="pl-keep"></p>
      </div>
      <div class="ft-plopen" hidden>
        <div class="ft-opts"><label for="ft-plold"></label><input type="password" id="ft-plold" autocomplete="current-password"></div>
      </div>
      <div class="row"><button type="button" class="btn ghost" data-s6="add-pl"></button><button type="button" class="btn" data-s6="pl-go"></button></div>`));
    $('[data-k=pl-about]', pane).textContent = t('Put a password on a PDF, so it opens only for people who know it, or take a password off a PDF you can open.');
    $('label[for=ft-plpw]', pane).textContent = t('New password');
    $('label[for=ft-plpw2]', pane).textContent = t('The same password again');
    $('[data-k=pl-show]', pane).textContent = t('Show the password');
    $('[data-k=pl-print]', pane).textContent = t('Let people print it');
    $('[data-k=pl-copy]', pane).textContent = t('Let people copy its text');
    $('[data-k=pl-keep]', pane).textContent = t('Keep the password safe: if it is forgotten, the PDF can\'t be opened again.');
    $('label[for=ft-plold]', pane).textContent = t('Its password');
    $('[data-s6=add-pl]', pane).textContent = t('Choose a PDF');
    $('#ft-plshow', pane).onchange = (e) => { for (const id of ['#ft-plpw', '#ft-plpw2']) $(id, pane).type = e.target.checked ? 'text' : 'password'; };
    const paint = () => {
      $('.ft-plname', pane).hidden = !file;
      if (file) {
        $('.ft-plname', pane).textContent = `${file.name} · ${state === 'open' ? t('Locked with a password') : state === 'limits' ? t('Printing or copying is limited') : state === 'none' ? t('No password') : ''}`;
      }
      $('.ft-pllock', pane).hidden = state !== 'none';
      $('.ft-plopen', pane).hidden = state !== 'open';
      const go = $('[data-s6=pl-go]', pane);
      go.textContent = state === 'open' ? t('Unlock it') : state === 'limits' ? t('Take the limits off') : t('Lock it');
      const pw = $('#ft-plpw', pane).value;
      go.disabled = api.busy() || !file || !state || state === 'bad' || (state === 'none' && (pw.length < 4 || pw !== $('#ft-plpw2', pane).value)) || (state === 'open' && !$('#ft-plold', pane).value);
    };
    for (const id of ['#ft-plpw', '#ft-plpw2', '#ft-plold']) $(id, pane).oninput = paint;
    $('#ft-plold', pane).onkeydown = (e) => { if (e.key === 'Enter') { e.preventDefault(); go(); } };
    const set = (f) => job('PDF lock', async () => {
      file = f;
      state = '';
      api.say(t('Opening {name}…', { name: f.name }));
      state = await pdfLockState(f);
      if (state === 'bad') throw mine(t('{name} could not be read as a PDF.', { name: f.name }));
      api.say(state === 'open' ? t('Type its password to take it off.') : state === 'limits' ? t('It opens without a password, but printing or copying is limited. You can take the limits off.') : t('Type a password twice to lock it.'));
    }).then(paint);
    const go = () => job('PDF lock', async () => {
      if (!file) return;
      let out;
      if (state === 'none') {
        const pw = $('#ft-plpw', pane).value;
        if (pw !== $('#ft-plpw2', pane).value) throw mine(t('The two passwords are not the same.'));
        api.say(t('Locking…'));
        out = await pdfLock(file, pw, { print: $('#ft-plprint', pane).checked, copy: $('#ft-plcopy', pane).checked });
        api.say(t('Done: the PDF now asks for the password.'));
      } else {
        api.say(t('Unlocking…'));
        out = await pdfUnlock(file, state === 'open' ? $('#ft-plold', pane).value : '');
        api.say(t('Done: the PDF opens without a password.'));
      }
      api.setResults([out]);
    }).then(paint);
    pane.addEventListener('click', (e) => {
      const b = e.target.closest('button[data-s6]');
      if (b?.dataset.s6 === 'add-pl') api.pick('application/pdf,.pdf', (fs) => { const f = fs.find(isPdf); if (f) set(f); });
      else if (b?.dataset.s6 === 'pl-go') go();
    });
    return { paint, set, go, state: () => state };
  }

  // ---- 4. Long screenshot ----
  const ST_MAX = 20;
  function mountStitch(pane) {
    const st = { files: [] };
    pane.append(html(`<p class="muted small" data-k="st-about"></p>
      <ul class="ft-list" data-list="st"></ul>
      <div class="row"><button type="button" class="btn ghost" data-s6="add-st"></button><button type="button" class="btn" data-s6="stitch"></button></div>`));
    $('[data-k=st-about]', pane).textContent = t('Join screenshots of a long chat or page into one tall picture. Put them in order from the top; where they overlap is found for you.');
    $('[data-s6=add-st]', pane).textContent = t('Choose screenshots');
    $('[data-s6=stitch]', pane).textContent = t('Join them');
    const paint = () => {
      listRows($('[data-list=st]', pane), st.files, { moves: true });
      $('[data-s6=stitch]', pane).disabled = api.busy() || st.files.length < 2;
    };
    const run = () => job('Long screenshot', async () => {
      api.say(t('Joining {n} screenshots…', { n: st.files.length }));
      const r = await stitch(st.files);
      api.setResults([r.file]);
      api.say(r.missed.length ? t('Done, but where picture {list} overlaps the one before was not found: it was put under it as it is.', { list: r.missed.join(', ') }) : t('Done: one long picture.'));
    });
    pane.addEventListener('click', (e) => {
      if (rowAction(st.files, e, paint)) return;
      const b = e.target.closest('button[data-s6]');
      // Screenshots are named by the time they were taken: in that order
      if (b?.dataset.s6 === 'add-st') api.pick('image/*', (fs) => { st.files = st.files.concat(fs.filter(isImg).sort((a, c) => a.lastModified - c.lastModified || a.name.localeCompare(c.name, undefined, { numeric: true }))).slice(0, ST_MAX); paint(); });
      else if (b?.dataset.s6 === 'stitch') run();
    });
    return { paint, set: (fs) => { st.files = fs.slice(0, ST_MAX); paint(); }, run };
  }

  // ---- 5. Move contacts ----
  function mountContacts(pane) {
    let files = [], cards = [];
    pane.append(html(`<p class="muted small" data-k="ct-about"></p>
      <details class="ft-cthow"><summary data-k="ct-how"></summary><p class="small" data-k="ct-ios"></p><p class="small" data-k="ct-android"></p><p class="small" data-k="ct-add"></p></details>
      <ul class="ft-list" data-list="ct"></ul>
      <p class="small ft-ctsum" hidden></p>
      <div class="choice"><label><input type="checkbox" id="ft-ctmerge" checked> <span data-k="ct-merge"></span></label>
      <label><input type="checkbox" id="ft-ctname"> <span data-k="ct-name"></span></label></div>
      <div class="row"><button type="button" class="btn ghost" data-s6="add-ct"></button><button type="button" class="btn" data-s6="contacts"></button></div>`));
    $('[data-k=ct-about]', pane).textContent = t('Moving from an iPhone to an Android phone, or back? Choose the contacts file (.vcf) of the old phone, or of both phones, and get one file without duplicates to open on the new phone.');
    $('[data-k=ct-how]', pane).textContent = t('How to get the contacts file');
    $('[data-k=ct-ios]', pane).textContent = t('iPhone: open Contacts, tap Lists, touch and hold All Contacts, then tap Export.');
    $('[data-k=ct-android]', pane).textContent = t('Android: open Contacts, tap Fix and manage (or Settings), then Export to file.');
    $('[data-k=ct-add]', pane).textContent = t('Then send the new file to the other phone with OmniBeam and open it there: the phone asks to add the contacts.');
    $('[data-k=ct-merge]', pane).textContent = t('Merge duplicates (same phone number or email)');
    $('[data-k=ct-name]', pane).textContent = t('Also merge contacts with exactly the same name');
    $('[data-s6=add-ct]', pane).textContent = t('Choose a contacts file');
    $('[data-s6=contacts]', pane).textContent = t('Make one contacts file');
    const paint = () => {
      listRows($('[data-list=ct]', pane), files);
      const sum = $('.ft-ctsum', pane);
      sum.hidden = !cards.length;
      if (cards.length) {
        const groups = $('#ft-ctmerge', pane).checked ? contactGroups(cards, { sameName: $('#ft-ctname', pane).checked }) : cards;
        sum.textContent = t('{n} contacts, {d} of them duplicates', { n: cards.length.toLocaleString(), d: (cards.length - groups.length).toLocaleString() });
      }
      $('#ft-ctname', pane).disabled = !$('#ft-ctmerge', pane).checked;
      $('[data-s6=contacts]', pane).disabled = api.busy() || !cards.length;
    };
    const read = async () => {
      cards = [];
      for (const f of files) cards = cards.concat(parseVcf(await f.text()));
      if (files.length && !cards.length) api.say(t('No contacts were found in this file. Choose a .vcf contacts file.'));
      else api.say('');
      paint();
    };
    for (const id of ['#ft-ctmerge', '#ft-ctname']) $(id, pane).onchange = paint;
    const run = () => job('Contacts', async () => {
      const r = await contactsFile(files, { merge: $('#ft-ctmerge', pane).checked, sameName: $('#ft-ctname', pane).checked });
      api.setResults([r.file]);
      api.say(t('Done: {n} contacts, {d} duplicates merged.', { n: r.kept.toLocaleString(), d: r.merged.toLocaleString() }));
    });
    pane.addEventListener('click', (e) => {
      if (rowAction(files, e, () => read())) return;
      const b = e.target.closest('button[data-s6]');
      if (b?.dataset.s6 === 'add-ct') api.pick('.vcf,text/vcard,text/x-vcard', (fs) => { files = files.concat(fs).slice(0, 10); read(); });
      else if (b?.dataset.s6 === 'contacts') run();
    });
    return { paint, set: (fs) => { files = fs.slice(0, 10); return read(); }, run };
  }

  // ---- 6. WhatsApp chat viewer ----
  function mountWa(pane) {
    pane.append(html(`<p class="muted small" data-k="wa-about"></p>
      <details class="ft-wahow"><summary data-k="wa-how"></summary><p class="small" data-k="wa-steps"></p></details>
      <p class="muted small" data-k="wa-here"></p>
      <div class="row"><button type="button" class="btn" data-s6="add-wa"></button></div>`));
    $('[data-k=wa-about]', pane).textContent = t('Read a chat you exported from WhatsApp like in the app: bubbles, photos, videos and voice messages, with search. Print it or save it as a PDF.');
    $('[data-k=wa-how]', pane).textContent = t('How to export a chat');
    $('[data-k=wa-steps]', pane).textContent = t('In WhatsApp, open the chat, tap the name at the top (or ⋮, More), then Export chat, and choose Attach media to keep the photos. Send the file to this device with OmniBeam.');
    $('[data-k=wa-here]', pane).textContent = t('The chat is opened on this device: nothing is uploaded.');
    $('[data-s6=add-wa]', pane).textContent = t('Choose the exported chat');
    const open = (f) => job('WhatsApp', async () => {
      api.say(t('Opening {name}…', { name: f.name }));
      const chat = await openChat(f);
      api.say(t('{n} messages', { n: chat.msgs.length.toLocaleString() }));
      showChat(chat);
    });
    pane.addEventListener('click', (e) => {
      const b = e.target.closest('button[data-s6]');
      if (b?.dataset.s6 === 'add-wa') api.pick('.zip,.txt,application/zip,text/plain', (fs) => { if (fs[0]) open(fs[0]); });
    });
    return { paint: () => { $('[data-s6=add-wa]', pane).disabled = api.busy(); }, open };
  }

  // ---- 7. Crop a video (2026-12-16 b): vertical 9:16 for Status, Reels and TikTok, square, 4:5 or wide ----
  const MEDIABUNNY = '/mediabunny.js?v=1.63.0-4';
  const isVid = (f) => f && (/^video\//.test(f.type) || /\.(mp4|m4v|mov|webm|mkv)$/i.test(f.name));
  const SHAPES = { v: [9, 16], sq: [1, 1], p45: [4, 5], w: [16, 9] };
  const even = (n) => Math.max(2, Math.floor(n / 2) * 2);
  // The part kept: the biggest box of that shape, slid along by pos (0 = left / top, 0.5 = middle, 1 = right / bottom)
  function cropBox(W, H, shape, pos = 0.5) {
    const [a, b] = SHAPES[shape] || SHAPES.v;
    let w = W, h = Math.round(W * b / a);
    if (h > H) { h = H; w = Math.round(H * a / b); }
    w = even(Math.min(w, W)); h = even(Math.min(h, H));
    const p = Math.min(1, Math.max(0, Number(pos)));
    const off = (n) => Math.floor(n / 2) * 2;
    return { left: off((W - w) * p), top: off((H - h) * p), width: w, height: h };
  }
  async function cropVideo(file, shape, pos, onStep = () => {}, stopped = () => false) {
    await loadScript(MEDIABUNNY);
    const M = window.Mediabunny;
    if (!M || !window.VideoEncoder) throw mine(t('This browser can\'t change this video. Chrome, Edge and Safari can.'));
    const input = new M.Input({ source: new M.BlobSource(file), formats: [M.MP4, M.QTFF, M.WEBM, M.MATROSKA] });
    try {
      const vt = await input.getPrimaryVideoTrack();
      if (!vt) throw mine(t('{name} can\'t be read here.', { name: file.name }));
      const box = cropBox(vt.displayWidth, vt.displayHeight, shape, pos);
      // At most 1920 pixels on the long side
      const k = Math.min(1, 1920 / Math.max(box.width, box.height));
      const output = new M.Output({ format: new M.Mp4OutputFormat({ fastStart: 'in-memory' }), target: new M.BufferTarget() });
      const conv = await M.Conversion.init({ input, output, showWarnings: false, tracks: 'primary',
        video: { crop: box, ...(k < 1 ? { width: even(box.width * k), height: even(box.height * k), fit: 'fill' } : {}) } });
      if (!conv.isValid || !conv.utilizedTracks.some((tr) => tr.type === 'video')) throw mine(t('This browser can\'t change this video. Chrome, Edge and Safari can.'));
      conv.onProgress = (p) => { onStep(p); if (stopped()) conv.cancel(); };
      await conv.execute();
      const buf = output.target.buffer;
      if (!buf || !buf.byteLength) throw mine(t('Something went wrong. Try again.'));
      const tag = { v: '9x16', sq: 'square', p45: '4x5', w: '16x9' }[shape] || shape;
      const out = new File([buf], `${baseName(file.name)} (${tag}).mp4`, { type: 'video/mp4' });
      out.note = `${even(box.width * k)} × ${even(box.height * k)} · ${size(out.size)}`;
      return out;
    } finally { try { input.dispose(); } catch {} }
  }
  function mountCrop(pane) {
    const st = { file: null, url: '', v: null };
    pane.append(html(`<p class="muted small" data-k="vc-about"></p>
      <p class="small ft-vcname" hidden></p>
      <div class="ft-vcview" hidden><canvas class="ft-vccanvas"></canvas></div>
      <div class="ft-opts">
        <label for="ft-vcshape"></label>
        <select id="ft-vcshape"><option value="v" selected></option><option value="sq"></option><option value="p45"></option><option value="w"></option></select>
        <label for="ft-vcpos"></label><input type="range" id="ft-vcpos" min="0" max="100" value="50">
      </div>
      <div class="row"><button type="button" class="btn ghost" data-s6="add-vc"></button><button type="button" class="btn" data-s6="vcrop"></button></div>`));
    $('[data-k=vc-about]', pane).textContent = t('Make a wide video fit Status, Reels and TikTok (tall 9:16), or make it square. Slide to choose which part stays.');
    $('label[for=ft-vcshape]', pane).textContent = t('Shape');
    const names = { v: t('Tall 9:16 (Status, Reels, TikTok)'), sq: t('Square 1:1'), p45: t('Portrait 4:5 (Instagram)'), w: t('Wide 16:9 (YouTube)') };
    for (const [k, v] of Object.entries(names)) $(`#ft-vcshape option[value=${k}]`, pane).textContent = v;
    $('label[for=ft-vcpos]', pane).textContent = t('Part to keep');
    $('[data-s6=add-vc]', pane).textContent = t('Choose a video');
    $('[data-s6=vcrop]', pane).textContent = t('Crop the video');
    const cv = $('.ft-vccanvas', pane);
    cv.style.cssText = 'display:block;max-width:100%;max-height:46vh;margin:6px auto;border-radius:6px;touch-action:none';
    const draw = () => {
      const v = st.v;
      if (!v || !v.videoWidth) return;
      const k = Math.min(1, 640 / Math.max(v.videoWidth, v.videoHeight));
      cv.width = Math.round(v.videoWidth * k); cv.height = Math.round(v.videoHeight * k);
      const g = cv.getContext('2d');
      g.drawImage(v, 0, 0, cv.width, cv.height);
      const b = cropBox(v.videoWidth, v.videoHeight, $('#ft-vcshape', pane).value, $('#ft-vcpos', pane).value / 100);
      g.fillStyle = 'rgba(0,0,0,.62)';
      g.beginPath();
      g.rect(0, 0, cv.width, cv.height);
      g.rect(b.left * k, b.top * k, b.width * k, b.height * k);
      g.fill('evenodd');
      g.strokeStyle = '#fff'; g.lineWidth = 2;
      g.strokeRect(b.left * k + 1, b.top * k + 1, b.width * k - 2, b.height * k - 2);
    };
    const paint = () => {
      $('.ft-vcname', pane).hidden = !st.file;
      if (st.file) $('.ft-vcname', pane).textContent = `${st.file.name} · ${size(st.file.size)}`;
      $('.ft-vcview', pane).hidden = !st.file;
      $('[data-s6=vcrop]', pane).disabled = api.busy() || !st.file;
      $('[data-s6=add-vc]', pane).disabled = api.busy();
    };
    const set = (f) => {
      if (!isVid(f)) return toast(t('Choose a video'));
      if (st.url) URL.revokeObjectURL(st.url);
      st.file = f; st.url = URL.createObjectURL(f);
      const v = st.v = document.createElement('video');
      v.muted = true; v.playsInline = true; v.preload = 'auto';
      v.onloadedmetadata = () => { v.currentTime = Math.min(1, (v.duration || 2) / 3); };
      v.onseeked = draw;
      v.src = st.url;
      paint();
    };
    $('#ft-vcshape', pane).onchange = draw;
    $('#ft-vcpos', pane).oninput = draw;
    // Dragging on the picture slides the part kept
    cv.addEventListener('pointerdown', (e) => {
      const move = (ev) => {
        const r = cv.getBoundingClientRect();
        const tall = cv.width / cv.height < 1;
        const p = tall ? (ev.clientY - r.top) / r.height : (ev.clientX - r.left) / r.width;
        $('#ft-vcpos', pane).value = Math.round(Math.min(1, Math.max(0, p)) * 100);
        draw();
      };
      move(e);
      cv.setPointerCapture(e.pointerId);
      cv.onpointermove = move;
      cv.onpointerup = cv.onpointercancel = () => { cv.onpointermove = null; };
    });
    const run = () => job('Crop video', async () => {
      api.say(t('Saving the video… {pct}%', { pct: 0 }));
      const out = await cropVideo(st.file, $('#ft-vcshape', pane).value, $('#ft-vcpos', pane).value / 100,
        (p) => api.say(t('Saving the video… {pct}%', { pct: Math.round(p * 100) })), () => !document.getElementById('dlg-ftools')?.open);
      api.setResults([out]);
      api.say(t('Done: {size}.', { size: size(out.size) }));
      stat('ftvcrop');
    });
    pane.addEventListener('click', (e) => {
      const b = e.target.closest('button[data-s6]');
      if (b?.dataset.s6 === 'add-vc') api.pick('video/*', (fs) => { if (fs[0]) set(fs[0]); });
      else if (b?.dataset.s6 === 'vcrop' && st.file) run();
    });
    return { paint, set };
  }

  const MOUNTS = { kb: mountKb, redact: mountRedact, pdflock: mountLock, stitch: mountStitch, contacts: mountContacts, wachat: mountWa, vcrop: mountCrop };
  // ftools.js: a tab's pane is filled the first time it is shown
  function mount(name, pane, a) {
    api = a;
    if (panes[name] || !MOUNTS[name]) return panes[name];
    panes[name] = MOUNTS[name](pane);
    panes[name].paint();
    return panes[name];
  }
  // ftools.js paint(): the buttons follow busy
  const paint = () => { for (const p of Object.values(panes)) p.paint(); };

  window.Super6 = { mount, paint, panes, fitKb, redactOpen, redactFind, redactCanvas, redactSave, qpdf, pdfLockState, pdfLock, pdfUnlock, stitch, fixedBars, overlap, rowsOf,
    cropBox, cropVideo, parseVcf, parseContactsCsv, contactsOf, contactGroups, mergeCards, contactsFile, phoneKey, zipList, parseChat, chatPeople, chatTitle, openChat, showChat };
})();
