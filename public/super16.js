// OmniBeam: six File tools of 2026-12-25 (second list), loaded by ftools.js the first time one of their tabs is
// shown. Everything is done in this browser: no file is uploaded.
//   - Video converter (Video and sound): MOV, MKV, WebM, 3GP… as an MP4 that plays on every phone, computer and TV.
//     When the picture and sound inside can go in an MP4 as they are, they are only copied (fast, same quality);
//     "Works everywhere" makes them H.264 and AAC; "Smaller file" makes them again at a lower bitrate.
//   - Invoice maker (PDF): an invoice, receipt or quote as a PDF from a short form (logo, items, tax, discount,
//     notes), drawn by the browser so Arabic and every other writing comes out right; the seller, logo, currency,
//     tax and the next number are kept on this device for the next one.
//   - Favicon and app icons (Photos): one picture as favicon.ico, the PNG sizes phones and browsers ask for, a
//     maskable icon, site.webmanifest and the lines to paste in the page, in one ZIP.
//   - Colour picker (Photos): the main colours of a photo, and the colour of any point of it (or of the screen,
//     where the browser has an eyedropper), as HEX, RGB and HSL to copy; the palette as a picture or CSS.
//   - Speed and pitch of a song (Video and sound): slower or faster without the voice going deep or high, or a song
//     in another key at the same speed (WSOLA time stretch written here).
//   - PDF to Markdown (PDF): a PDF's text as Markdown with its headings, lists, paragraphs and simple tables, to
//     paste into an AI chat, a notes app or GitHub.
// Uses app.js's helpers ($, t, toast, escapeHtml, formatSize, loadScript, loadMore, wsSend) directly.
'use strict';
(function () {
  const MEDIABUNNY = '/mediabunny.js?v=1.63.0-4';
  const S11 = '/super11.js?v=2';
  const PDFLIB = '/pdf-lib.js?v=1.17.1';
  const PDFJS = '/pdfjs/pdf.min.js?v=3.11.174';
  const PDF_WORKER = '/pdfjs/pdf.worker.min.js?v=3.11.174';
  const VIDEO = 'video/*,.mp4,.mov,.m4v,.webm,.mkv,.3gp';
  const AUDIO = 'audio/*,.mp3,.m4a,.aac,.wav,.ogg,.oga,.opus,.flac,.weba,.amr,video/*,.mp4,.mov,.m4v,.webm,.mkv';
  const mine = (msg) => Object.assign(new Error(msg), { mine: 1 });
  const stat = (kind) => { try { wsSend({ type: 'stat', kind }); } catch {} };
  const baseName = (name) => String(name || 'file').replace(/\.[^./]*$/, '') || 'file';
  const size = (n) => (typeof formatSize === 'function' ? formatSize(n) : `${Math.round(n / 1024)} KB`);
  const esc = (s) => escapeHtml(String(s));
  const tick = () => new Promise((r) => setTimeout(r, 0));
  const clock = (s) => { s = Math.max(0, Math.round(s)); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };
  const canvasOf = (w, h) => Object.assign(document.createElement('canvas'), { width: w, height: h });
  const blobOf = (c, type = 'image/png', q) => new Promise((r) => c.toBlob(r, type, q));
  const isVideo = (f) => /^video\//.test(f.type) || /\.(mp4|mov|m4v|webm|mkv|3gp)$/i.test(f.name);
  const isPic = (f) => /^image\//.test(f.type) || /\.(jpe?g|png|webp|gif|bmp|avif|svg)$/i.test(f.name);
  const isSound = (f) => /^(audio|video)\//.test(f.type) || /\.(mp3|m4a|aac|wav|ogg|oga|opus|flac|weba|webm|mp4|mov|m4v|mkv|amr|3gp)$/i.test(f.name);
  const NO_VIDEO = () => t('This browser can\'t change this video. Chrome, Edge and Safari can.');
  const RTL = /[\u0590-\u08ff\ufb1d-\ufdff\ufe70-\ufeff]/;
  const s11 = () => loadScript(S11).then(() => window.Super11);
  const copy = async (text) => {
    try { await navigator.clipboard.writeText(text); toast(t('Copied')); } catch { toast(text); }
  };
  let api = null;

  const STYLE = `
.s16-row { display: flex; gap: 8px; flex-wrap: wrap; align-items: center; margin: 8px 0; }
.s16-row label { display: flex; gap: 6px; align-items: center; }
.s16-row select, .s16-in, .s16-row input[type=text], .s16-row input[type=number], .s16-row input[type=date] { padding: 8px 10px; border-radius: 10px; border: 1px solid rgba(127,127,127,.35); background: transparent; color: inherit; font: inherit; min-width: 0; }
.s16-row input[type=color] { width: 40px; height: 34px; padding: 0; border: 0; background: none; }
.s16-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; margin: 8px 0; }
.s16-grid label { display: flex; flex-direction: column; gap: 4px; font-size: 13px; }
.s16-grid textarea, .s16-grid input { padding: 8px 10px; border-radius: 10px; border: 1px solid rgba(127,127,127,.35); background: transparent; color: inherit; font: inherit; min-width: 0; resize: vertical; }
.s16-items { width: 100%; border-collapse: collapse; margin: 6px 0; }
.s16-items td { padding: 2px; }
.s16-items input { width: 100%; box-sizing: border-box; padding: 7px 8px; border-radius: 8px; border: 1px solid rgba(127,127,127,.35); background: transparent; color: inherit; font: inherit; }
.s16-items td.q { width: 4.5em; } .s16-items td.p { width: 7em; } .s16-items td.x { width: 2em; }
.s16-items button { border: 0; background: none; color: inherit; font-size: 18px; cursor: pointer; opacity: .7; }
.s16-total { font-weight: 700; margin: 6px 0; font-variant-numeric: tabular-nums; }
.s16-stage { position: relative; display: flex; justify-content: center; align-items: center; background: repeating-conic-gradient(rgba(127,127,127,.18) 0 25%, transparent 0 50%) 0 0 / 16px 16px; border-radius: 12px; overflow: hidden; margin: 8px 0; }
.s16-stage canvas { display: block; max-width: 100%; max-height: 42vh; cursor: crosshair; touch-action: none; }
.s16-stage[hidden], .s16-row[hidden], .s16-sw[hidden], .s16-pre[hidden] { display: none; }
.s16-sw { display: flex; gap: 8px; flex-wrap: wrap; margin: 8px 0; }
.s16-sw button { display: flex; flex-direction: column; align-items: stretch; gap: 0; border: 0; padding: 0; border-radius: 12px; overflow: hidden; cursor: pointer; background: rgba(127,127,127,.12); color: inherit; font: inherit; font-size: 12px; min-width: 76px; box-shadow: inset 0 0 0 1px rgba(127,127,127,.25); }
.s16-sw button span:first-child { height: 46px; }
.s16-sw button span:last-child { padding: 4px 6px; font-variant-numeric: tabular-nums; font-family: ui-monospace, Menlo, Consolas, monospace; }
.s16-pick { display: flex; gap: 10px; align-items: center; flex-wrap: wrap; margin: 8px 0; }
.s16-pick .dot { width: 46px; height: 46px; border-radius: 12px; box-shadow: inset 0 0 0 1px rgba(127,127,127,.35); }
.s16-pick button { font-family: ui-monospace, Menlo, Consolas, monospace; font-size: 13px; }
.s16-icons { display: flex; gap: 10px; align-items: flex-end; flex-wrap: wrap; margin: 8px 0; }
.s16-icons canvas { border-radius: 6px; box-shadow: 0 0 0 1px rgba(127,127,127,.25); background: repeating-conic-gradient(rgba(127,127,127,.18) 0 25%, transparent 0 50%) 0 0 / 8px 8px; }
.s16-pre { white-space: pre-wrap; max-height: 30vh; overflow: auto; font: 12.5px/1.45 ui-monospace, Menlo, Consolas, monospace; padding: 10px; border-radius: 10px; box-shadow: inset 0 0 0 1px rgba(127,127,127,.25); margin: 8px 0; unicode-bidi: plaintext; }
@media (max-width: 560px) { .s16-grid { grid-template-columns: 1fr; } }
`;
  let styled = false;
  function style() {
    if (styled) return;
    styled = true;
    document.head.appendChild(Object.assign(document.createElement('style'), { textContent: STYLE }));
  }
  const btn = (act, label, cls = 'btn ghost') => `<button type="button" class="${cls}" data-s16="${act}">${esc(label)}</button>`;
  const on = (pane, handlers) => pane.addEventListener('click', (e) => {
    const b = e.target.closest('button[data-s16]');
    if (b && handlers[b.dataset.s16]) handlers[b.dataset.s16](b, e);
  });
  const opt = (sel, labels) => { [...sel.options].forEach((o, i) => { if (labels[i] != null) o.textContent = labels[i]; }); };
  const panes = {};
  const repaint = () => { for (const p of Object.values(panes)) p.paint(); };
  // A tool's run: busy while it works, its result in the list, a plain message when it fails
  async function job(name, fn, fail = NO_VIDEO) {
    if (api.busy()) return;
    api.setBusy(true);
    repaint();
    try {
      const out = await fn();
      if (out) api.setResults([].concat(out.files || out));
      if (out?.say) api.say(out.say);
      stat(name);
    } catch (err) {
      if (!err?.mine) console.warn(name, err);
      api.say(err?.mine ? err.message : fail());
    } finally { api.setBusy(false); repaint(); }
  }
  async function mb() {
    await loadScript(MEDIABUNNY);
    const M = window.Mediabunny;
    if (!M || !window.VideoDecoder || !window.VideoEncoder) throw mine(NO_VIDEO());
    return M;
  }
  const inputOf = (M, file) => new M.Input({ source: new M.BlobSource(file), formats: [M.MP4, M.QTFF, M.WEBM, M.MATROSKA].filter(Boolean) });
  async function pdfjs() {
    await loadScript(PDFJS);
    const lib = window.pdfjsLib;
    if (!lib) throw mine(t('Something went wrong. Try again.'));
    lib.GlobalWorkerOptions.workerSrc = PDF_WORKER;
    return lib;
  }

  // ======================================================================================
  // Video converter
  // ======================================================================================
  // mode: 'fast' (copy what an MP4 can hold as it is), 'every' (H.264 + AAC: every phone, PC and TV), 'small'
  async function convertVideo(file, mode = 'every', onStep = () => {}) {
    const M = await mb();
    const input = inputOf(M, file);
    try {
      const vt = await input.getPrimaryVideoTrack().catch(() => null);
      if (!vt) throw mine(t('{name} has no picture to convert.', { name: file.name }));
      const output = new M.Output({ format: new M.Mp4OutputFormat({ fastStart: 'in-memory' }), target: new M.BufferTarget() });
      const video = mode === 'fast' ? {} : mode === 'small'
        ? { codec: 'avc', bitrate: M.QUALITY_MEDIUM, forceTranscode: true }
        : { codec: 'avc' };
      // AAC where the browser can make it (Chrome, Edge, Safari); Opus in the MP4 otherwise, rather than no sound
      const at = await input.getPrimaryAudioTrack().catch(() => null);
      let acodec = 'aac';
      if (at && mode !== 'fast' && !(at.codec === 'aac' && mode === 'every')) {
        acodec = (await M.getFirstEncodableAudioCodec(['aac', 'opus'], { numberOfChannels: Math.min(2, at.numberOfChannels || 2), sampleRate: at.sampleRate || 48000 }).catch(() => null)) || 'aac';
      }
      const audio = mode === 'fast' ? {} : mode === 'small' ? { codec: acodec, bitrate: 128e3, forceTranscode: true } : { codec: acodec };
      const conv = await M.Conversion.init({ input, output, showWarnings: false, tracks: 'primary', video, audio });
      if (!conv.isValid || !conv.utilizedTracks.some((tr) => tr.type === 'video')) throw mine(NO_VIDEO());
      conv.onProgress = (p) => onStep(p);
      await conv.execute();
      const b = output.target.buffer;
      if (!b || !b.byteLength) throw mine(t('Something went wrong. Try again.'));
      const res = new File([b], `${baseName(file.name)}.mp4`, { type: 'video/mp4' });
      const dur = await input.computeDuration().catch(() => 0);
      res.note = `${dur ? clock(dur) + ' · ' : ''}${size(res.size)}`;
      res.from = [vt.codec, at?.codec].filter(Boolean).join(' + ');
      return res;
    } finally { try { input.dispose(); } catch {} }
  }
  function mountVConv(pane) {
    let files = [];
    pane.innerHTML = `<p class="muted small" data-k="about"></p>
      <div class="s16-row">${btn('pick', t('Choose videos'))}<span class="small" data-k="n"></span></div>
      <div class="s16-row"><label><span data-k="how"></span><select data-s16="mode"><option value="every" selected></option><option value="fast"></option><option value="small"></option></select></label></div>
      <p class="small muted" data-k="hint"></p>
      <div class="s16-row">${btn('go', t('Convert to MP4'), 'btn')}</div>`;
    $('[data-k=about]', pane).textContent = t('Turn MOV (iPhone), MKV, WebM or 3GP videos into MP4 that plays on every phone, computer, TV and website. Done on this device.');
    $('[data-k=how]', pane).textContent = t('Make it');
    opt($('[data-s16=mode]', pane), [t('Works everywhere (H.264)'), t('Fastest, same quality'), t('Smaller file')]);
    const hints = { every: t('The picture is made again only when it has to be, so old phones and TVs can play it.'), fast: t('The picture and sound are copied as they are: quick, but some old TVs may not play HEVC or VP9.'), small: t('The picture is made again at a lower bitrate: a smaller file for WhatsApp or email.') };
    const paint = () => {
      $('[data-k=n]', pane).textContent = files.length ? (files.length === 1 ? `${files[0].name} · ${size(files[0].size)}` : t('{n} videos', { n: files.length })) : '';
      $('[data-k=hint]', pane).textContent = hints[$('[data-s16=mode]', pane).value];
      $('[data-s16=go]', pane).disabled = api.busy() || !files.length;
    };
    pane.addEventListener('change', paint);
    const set = (fs) => { const ok = fs.filter(isVideo); if (!ok.length) return; files = files.concat(ok).slice(0, 20); api.setResults([]); api.say(''); paint(); };
    const run = () => job('ftvconv', async () => {
      const out = [];
      const mode = $('[data-s16=mode]', pane).value;
      for (const [i, f] of files.entries()) {
        const step = (p) => api.say(files.length > 1 ? t('Converting {i} of {n}… {pct}%', { i: i + 1, n: files.length, pct: Math.round(p * 100) }) : t('Converting… {pct}%', { pct: Math.round(p * 100) }));
        step(0);
        try { out.push(await convertVideo(f, mode, step)); } catch (err) { if (files.length === 1) throw err; console.warn('vconv', err); }
      }
      if (!out.length) throw mine(NO_VIDEO());
      return { files: out, say: out.length === 1 ? t('Done: {name}', { name: out[0].name }) : t('Done: {n} files.', { n: out.length }) };
    });
    on(pane, { pick: () => api.pick(VIDEO, set), go: run });
    return { paint, set, run, clear: () => { files = []; paint(); } };
  }

  // ======================================================================================
  // Invoice maker
  // ======================================================================================
  const INV_KEY = 'omnibeam-invoice';
  const KINDS = { inv: 'Invoice', rec: 'Receipt', quote: 'Quote' };
  const num = (v) => { const n = Number(String(v ?? '').replace(/[^\d.,-]/g, '').replace(/,(?=\d{3}\b)/g, '').replace(',', '.')); return Number.isFinite(n) ? n : 0; };
  function money(v, cur) {
    const lang = document.documentElement.lang || 'en';
    const c = String(cur || '').trim();
    if (/^[A-Za-z]{3}$/.test(c)) {
      try { return new Intl.NumberFormat(lang, { style: 'currency', currency: c.toUpperCase() }).format(v); } catch {}
    }
    const s = new Intl.NumberFormat(lang, { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(v);
    return c ? `${s} ${c}` : s;
  }
  // d = { kind, number, date, due, from, to, currency, items: [{ desc, qty, price }], tax (%), discount, notes, logo (ImageBitmap|null) }
  function totals(d) {
    const sub = d.items.reduce((s, it) => s + num(it.qty || 1) * num(it.price), 0);
    const disc = Math.min(sub, Math.max(0, num(d.discount)));
    const tax = Math.max(0, (sub - disc) * num(d.tax) / 100);
    return { sub, disc, tax, total: sub - disc + tax };
  }
  function drawInvoice(d, W = 1654) {
    const H = Math.round(W * 297 / 210);
    const c = canvasOf(W, H);
    const g = c.getContext('2d');
    const u = W / 1000; // one unit = 1/1000 of the page width
    // Right to left when the seller or the customer is written so (or the page is): one Arabic item alone keeps it as it is
    const rtl = [d.from, d.to].some((s) => RTL.test(s || '')) || document.documentElement.dir === 'rtl';
    const X = (x) => (rtl ? W - x * u : x * u);
    const A = (a) => (!rtl ? a : a === 'left' ? 'right' : a === 'right' ? 'left' : a);
    g.fillStyle = '#fff'; g.fillRect(0, 0, W, H);
    const font = (px, w = 400) => `${w} ${Math.round(px * u)}px system-ui, -apple-system, "Segoe UI", Roboto, "Noto Sans", "Noto Sans Arabic", Tahoma, Arial, sans-serif`;
    const text = (s, x, y, o = {}) => { g.font = font(o.px || 14, o.w || 400); g.fillStyle = o.c || '#1d1d27'; g.textAlign = A(o.a || 'left'); g.textBaseline = 'alphabetic'; g.direction = RTL.test(String(s)) ? 'rtl' : 'ltr'; g.fillText(String(s), X(x), y * u, o.max ? o.max * u : undefined); };
    const lines = (s, x, y, o = {}) => { const ls = String(s || '').split(/\r?\n/).filter((l, i, all) => l.trim() || i < all.length - 1).slice(0, o.maxLines || 8); ls.forEach((l, i) => text(l, x, y + i * (o.lh || 20), o)); return y + ls.length * (o.lh || 20); };
    const accent = '#5248e8';
    g.fillStyle = accent; g.fillRect(0, 0, W, 10 * u);
    // Top: logo and title
    let top = 70;
    if (d.logo) {
      const s = Math.min(150 / d.logo.width, 90 / d.logo.height);
      const w = d.logo.width * s, h = d.logo.height * s;
      g.drawImage(d.logo, rtl ? W - (60 + w) * u : 60 * u, 50 * u, w * u, h * u);
    }
    text(t(KINDS[d.kind] || 'Invoice'), 940, top + 22, { px: 40, w: 700, a: 'right', c: accent });
    let ry = top + 62;
    const meta = [[t('Number'), d.number], [t('Date'), d.date], ...(d.due ? [[d.kind === 'quote' ? t('Valid until') : t('Due by'), d.due]] : [])];
    for (const [k, v] of meta) { if (!v) continue; text(`${k}: ${v}`, 940, ry, { px: 14, a: 'right', c: '#555' }); ry += 22; }
    // From and to
    let y = Math.max(ry, 170) + 30;
    text(t('From'), 60, y, { px: 12, w: 700, c: '#888' });
    text(d.kind === 'rec' ? t('Received from') : t('Bill to'), 520, y, { px: 12, w: 700, c: '#888' });
    const y1 = lines(d.from, 60, y + 24, { px: 15, max: 420 });
    const y2 = lines(d.to, 520, y + 24, { px: 15, max: 420 });
    y = Math.max(y1, y2) + 40;
    // Items
    g.fillStyle = '#f2f1fb'; g.fillRect(rtl ? W - 940 * u : 60 * u, (y - 26) * u, 880 * u, 38 * u);
    text(t('Description'), 76, y, { px: 13, w: 700, c: '#444' });
    text(t('Qty'), 640, y, { px: 13, w: 700, a: 'right', c: '#444' });
    text(t('Price'), 780, y, { px: 13, w: 700, a: 'right', c: '#444' });
    text(t('Amount'), 924, y, { px: 13, w: 700, a: 'right', c: '#444' });
    y += 42;
    const items = d.items.filter((it) => String(it.desc || '').trim() || num(it.price)).slice(0, 30);
    for (const it of items) {
      const q = num(it.qty || 1), p = num(it.price);
      text(it.desc || '', 76, y, { px: 14, max: 480 });
      text(new Intl.NumberFormat(document.documentElement.lang || 'en').format(q), 640, y, { px: 14, a: 'right' });
      text(money(p, d.currency), 780, y, { px: 14, a: 'right', max: 130 });
      text(money(q * p, d.currency), 924, y, { px: 14, a: 'right', max: 140 });
      g.fillStyle = '#e6e6ee'; g.fillRect(rtl ? W - 940 * u : 60 * u, (y + 14) * u, 880 * u, 1.2 * u);
      y += 38;
    }
    // Totals
    const tt = totals({ ...d, items });
    y += 14;
    const row = (k, v, o = {}) => { text(k, 780, y, { px: o.px || 14, a: 'right', w: o.w || 400, c: o.c || '#555' }); text(v, 924, y, { px: o.px || 14, a: 'right', w: o.w || 400, c: o.c }); y += (o.px || 14) + 14; };
    row(t('Subtotal'), money(tt.sub, d.currency));
    if (tt.disc) row(t('Discount'), `− ${money(tt.disc, d.currency)}`);
    if (num(d.tax)) row(`${t('Tax')} (${num(d.tax)}%)`, money(tt.tax, d.currency));
    y += 6;
    g.fillStyle = accent; g.fillRect(rtl ? W - 940 * u : 560 * u, (y - 22) * u, 380 * u, 2 * u);
    y += 10;
    row(d.kind === 'rec' ? t('Paid') : t('Total'), money(tt.total, d.currency), { px: 22, w: 700, c: '#1d1d27' });
    // Notes
    if (String(d.notes || '').trim()) {
      y += 30;
      text(t('Notes'), 60, y, { px: 12, w: 700, c: '#888' });
      lines(d.notes, 60, y + 24, { px: 14, max: 880, maxLines: 10, c: '#444' });
    }
    return { canvas: c, totals: tt };
  }
  async function makeInvoice(d) {
    await loadScript(PDFLIB);
    const { PDFDocument } = window.PDFLib;
    const { canvas, totals: tt } = drawInvoice(d);
    const jpg = await blobOf(canvas, 'image/jpeg', 0.92);
    canvas.width = canvas.height = 0;
    const pdf = await PDFDocument.create();
    pdf.setTitle(`${t(KINDS[d.kind] || 'Invoice')} ${d.number || ''}`.trim());
    pdf.setProducer('OmniBeam');
    pdf.setCreator('OmniBeam Invoice maker');
    const img = await pdf.embedJpg(new Uint8Array(await jpg.arrayBuffer()));
    const page = pdf.addPage([595.28, 841.89]);
    page.drawImage(img, { x: 0, y: 0, width: 595.28, height: 841.89 });
    const bytes = await pdf.save();
    const safe = String(d.number || '').replace(/[\\/:*?"<>|]+/g, '-').trim();
    const res = new File([bytes], `${t(KINDS[d.kind] || 'Invoice')}${safe ? ' ' + safe : ''}.pdf`, { type: 'application/pdf' });
    res.note = `${money(tt.total, d.currency)} · ${size(res.size)}`;
    res.total = tt.total;
    return res;
  }
  const nextNumber = (n) => { const m = String(n || '').match(/^(.*?)(\d+)(\D*)$/); return m ? m[1] + String(Number(m[2]) + 1).padStart(m[2].length, '0') + m[3] : n; };
  function mountInvoice(pane) {
    let saved = {};
    try { saved = JSON.parse(localStorage.getItem(INV_KEY) || '{}') || {}; } catch {}
    let logo = null, logoUrl = saved.logo || '';
    const today = new Date();
    const iso = (dt) => `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}-${String(dt.getDate()).padStart(2, '0')}`;
    const guessCur = () => { try { const r = new Intl.Locale(navigator.language).maximize().region; return { JO: 'JOD', SA: 'SAR', AE: 'AED', EG: 'EGP', GB: 'GBP', US: 'USD', IN: 'INR', PK: 'PKR', TR: 'TRY', ID: 'IDR', BD: 'BDT', BR: 'BRL', JP: 'JPY', KR: 'KRW', CN: 'CNY', RU: 'RUB', IR: 'IRR', VN: 'VND', TH: 'THB', PL: 'PLN', KW: 'KWD', QA: 'QAR', MA: 'MAD', IQ: 'IQD' }[r] || (['DE', 'FR', 'ES', 'IT', 'NL', 'PT', 'AT', 'BE', 'IE', 'FI', 'GR'].includes(r) ? 'EUR' : 'USD'); } catch { return 'USD'; } };
    pane.innerHTML = `<p class="muted small" data-k="about"></p>
      <div class="s16-row"><select data-s16="kind"><option value="inv"></option><option value="rec"></option><option value="quote"></option></select>
        ${btn('pick', t('Add a logo'))}${btn('nologo', '✕')}<span class="small" data-k="logo"></span></div>
      <div class="s16-grid">
        <label><span data-k="lfrom"></span><textarea data-f="from" rows="3"></textarea></label>
        <label><span data-k="lto"></span><textarea data-f="to" rows="3"></textarea></label>
        <label><span data-k="lnum"></span><input data-f="number" type="text"></label>
        <label><span data-k="lcur"></span><input data-f="currency" type="text" maxlength="12"></label>
        <label><span data-k="ldate"></span><input data-f="date" type="date"></label>
        <label><span data-k="ldue"></span><input data-f="due" type="date"></label>
      </div>
      <table class="s16-items"><tbody></tbody></table>
      <div class="s16-row">${btn('row', t('Add a line'))}</div>
      <div class="s16-grid">
        <label><span data-k="ltax"></span><input data-f="tax" type="number" min="0" max="100" step="0.5" inputmode="decimal"></label>
        <label><span data-k="ldisc"></span><input data-f="discount" type="number" min="0" step="0.01" inputmode="decimal"></label>
      </div>
      <div class="s16-grid" style="grid-template-columns:1fr"><label><span data-k="lnotes"></span><textarea data-f="notes" rows="2"></textarea></label></div>
      <p class="s16-total" data-k="total"></p>
      <div class="s16-row">${btn('go', t('Make the PDF'), 'btn')}</div>`;
    $('[data-k=about]', pane).textContent = t('Make an invoice, receipt or quote as a PDF in a minute: your logo, the items, tax and discount. Your details and the next number are kept on this device for next time.');
    opt($('[data-s16=kind]', pane), [t('Invoice'), t('Receipt'), t('Quote')]);
    $('[data-s16=nologo]', pane).setAttribute('aria-label', t('Remove the logo'));
    const L = { lfrom: 'From (you or your shop)', lto: 'To (the customer)', lnum: 'Number', lcur: 'Currency (USD, EUR, JOD…)', ldate: 'Date', ldue: 'Due by (optional)', ltax: 'Tax %', ldisc: 'Discount (amount)', lnotes: 'Notes (bank details, thank you…)' };
    for (const [k, v] of Object.entries(L)) $(`[data-k=${k}]`, pane).textContent = t(v);
    const f = (k) => $(`[data-f=${k}]`, pane);
    f('from').value = saved.from || '';
    f('number').value = saved.next || `${today.getFullYear()}-001`;
    f('currency').value = saved.currency || guessCur();
    f('date').value = iso(today);
    f('tax').value = saved.tax ?? '';
    f('notes').value = saved.notes || '';
    $('[data-s16=kind]', pane).value = saved.kind || 'inv';
    const body = $('.s16-items tbody', pane);
    const addRow = (it = {}) => {
      if (body.rows.length >= 30) return;
      const tr = document.createElement('tr');
      tr.innerHTML = `<td><input type="text" data-i="desc"></td><td class="q"><input type="number" data-i="qty" min="0" step="any" inputmode="decimal"></td><td class="p"><input type="number" data-i="price" min="0" step="any" inputmode="decimal"></td><td class="x"><button type="button" data-s16="del">✕</button></td>`;
      $('[data-i=desc]', tr).placeholder = t('Item or service');
      $('[data-i=qty]', tr).placeholder = t('Qty');
      $('[data-i=price]', tr).placeholder = t('Price');
      $('[data-s16=del]', tr).setAttribute('aria-label', t('Remove'));
      $('[data-i=desc]', tr).value = it.desc || '';
      $('[data-i=qty]', tr).value = it.qty ?? 1;
      $('[data-i=price]', tr).value = it.price ?? '';
      body.appendChild(tr);
    };
    addRow(); addRow({ qty: '' });
    const data = () => ({
      kind: $('[data-s16=kind]', pane).value, logo,
      ...Object.fromEntries(['from', 'to', 'number', 'currency', 'date', 'due', 'tax', 'discount', 'notes'].map((k) => [k, f(k).value])),
      items: [...body.rows].map((tr) => ({ desc: $('[data-i=desc]', tr).value, qty: $('[data-i=qty]', tr).value, price: $('[data-i=price]', tr).value })),
    });
    const fmtDate = (v) => { if (!v) return ''; const dt = new Date(v + 'T12:00:00'); return isNaN(dt) ? v : dt.toLocaleDateString(document.documentElement.lang || undefined, { year: 'numeric', month: 'long', day: 'numeric' }); };
    const paint = () => {
      const d = data();
      const tt = totals(d);
      $('[data-k=total]', pane).textContent = `${d.kind === 'rec' ? t('Paid') : t('Total')}: ${money(tt.total, d.currency)}`;
      $('[data-k=logo]', pane).textContent = logo ? t('Logo added') : '';
      $('[data-s16=nologo]', pane).hidden = !logo;
      $('[data-s16=go]', pane).disabled = api.busy() || !d.items.some((it) => num(it.price) || String(it.desc).trim());
    };
    pane.addEventListener('input', paint);
    pane.addEventListener('change', paint);
    const loadLogo = async (blob) => { try { logo = await createImageBitmap(blob); } catch { logo = null; api.say(t('This picture could not be opened.')); } paint(); };
    if (logoUrl) fetch(logoUrl).then((r) => r.blob()).then(loadLogo).catch(() => {});
    const set = async (fs) => {
      const pic = fs.find(isPic);
      if (!pic) return;
      await loadLogo(pic);
      if (!logo) return;
      // Kept small for next time (at most 300 px wide)
      const s = Math.min(1, 300 / logo.width, 200 / logo.height);
      const c = canvasOf(Math.max(1, Math.round(logo.width * s)), Math.max(1, Math.round(logo.height * s)));
      c.getContext('2d').drawImage(logo, 0, 0, c.width, c.height);
      logoUrl = c.toDataURL('image/png');
      if (logoUrl.length > 250000) logoUrl = c.toDataURL('image/jpeg', 0.85);
    };
    const run = () => job('ftinvoice', async () => {
      const d = data();
      const res = await makeInvoice({ ...d, date: fmtDate(d.date), due: fmtDate(d.due) });
      try {
        localStorage.setItem(INV_KEY, JSON.stringify({ from: d.from, currency: d.currency, tax: d.tax, notes: d.notes, kind: d.kind, next: nextNumber(d.number), logo: logo ? logoUrl : '' }));
      } catch {}
      return { files: res, say: t('Done: {name}', { name: res.name }) };
    }, () => t('Something went wrong. Try again.'));
    on(pane, {
      pick: () => api.pick('image/*', set), go: run,
      nologo: () => { logo = null; logoUrl = ''; paint(); },
      row: () => { addRow({ qty: 1 }); paint(); $('tr:last-child [data-i=desc]', body)?.focus(); },
      del: (b) => { b.closest('tr').remove(); if (!body.rows.length) addRow(); paint(); },
    });
    return { paint, set, run, data, addRow, next: () => f('number').value };
  }

  // ======================================================================================
  // Favicon and app icons
  // ======================================================================================
  // An .ico file holding PNG pictures (every browser since IE Vista-era reads PNG inside ICO)
  function icoOf(pngs) {
    const head = new DataView(new ArrayBuffer(6 + 16 * pngs.length));
    head.setUint16(0, 0, true); head.setUint16(2, 1, true); head.setUint16(4, pngs.length, true);
    let off = head.byteLength;
    pngs.forEach(({ size: s, bytes }, i) => {
      const o = 6 + i * 16;
      head.setUint8(o, s >= 256 ? 0 : s); head.setUint8(o + 1, s >= 256 ? 0 : s);
      head.setUint8(o + 2, 0); head.setUint8(o + 3, 0);
      head.setUint16(o + 4, 1, true); head.setUint16(o + 6, 32, true);
      head.setUint32(o + 8, bytes.byteLength, true); head.setUint32(o + 12, off, true);
      off += bytes.byteLength;
    });
    return new Blob([head.buffer, ...pngs.map((p) => p.bytes)], { type: 'image/x-icon' });
  }
  // o = { fit: 'cover' | 'contain', bg: '#rrggbb' | '' (see-through), round: 0..0.5 (part of the side), pad: 0..0.3 }
  function iconCanvas(bmp, px, o = {}) {
    const c = canvasOf(px, px);
    const g = c.getContext('2d');
    g.imageSmoothingQuality = 'high';
    const r = Math.max(0, Math.min(0.5, o.round || 0)) * px;
    if (r) {
      g.beginPath();
      if (g.roundRect) g.roundRect(0, 0, px, px, r); else g.rect(0, 0, px, px);
      g.clip();
    }
    if (o.bg) { g.fillStyle = o.bg; g.fillRect(0, 0, px, px); }
    const pad = (o.pad || 0) * px, box = px - 2 * pad;
    const s = (o.fit === 'contain' ? Math.min : Math.max)(box / bmp.width, box / bmp.height);
    const w = bmp.width * s, h = bmp.height * s;
    // Big steps down first: a 4000 px photo drawn straight at 16 px looks rough
    let src = bmp;
    if (Math.max(bmp.width, bmp.height) > px * 4) {
      const k = Math.max(w, h) * 2 / Math.max(bmp.width, bmp.height);
      const m = canvasOf(Math.max(1, Math.round(bmp.width * k)), Math.max(1, Math.round(bmp.height * k)));
      const mg = m.getContext('2d'); mg.imageSmoothingQuality = 'high'; mg.drawImage(bmp, 0, 0, m.width, m.height);
      src = m;
    }
    g.drawImage(src, (px - w) / 2, (px - h) / 2, w, h);
    return c;
  }
  const pngBytes = async (c) => new Uint8Array(await (await blobOf(c, 'image/png')).arrayBuffer());
  async function makeIcons(file, o = {}) {
    let bmp;
    try { bmp = await createImageBitmap(file); } catch { throw mine(t('This picture could not be opened.')); }
    const name = String(o.name || '').trim() || baseName(file.name);
    const solid = o.bg || '#ffffff'; // Apple and Android masks show black behind see-through parts
    const files = [];
    const add = async (fname, px, oo) => { const c = iconCanvas(bmp, px, oo); const bytes = await pngBytes(c); files.push({ name: fname, blob: new Blob([bytes], { type: 'image/png' }) }); return { c, bytes }; };
    const ico = [];
    for (const px of [16, 32, 48]) { const c = iconCanvas(bmp, px, o); ico.push({ size: px, bytes: await pngBytes(c) }); }
    const icoBlob = icoOf(ico);
    files.push({ name: 'favicon.ico', blob: icoBlob });
    await add('favicon-16x16.png', 16, o);
    await add('favicon-32x32.png', 32, o);
    await add('apple-touch-icon.png', 180, { ...o, bg: solid, round: 0 });
    await add('android-chrome-192x192.png', 192, o);
    const big = await add('android-chrome-512x512.png', 512, o);
    await add('maskable-512x512.png', 512, { ...o, bg: solid, round: 0, pad: 0.1, fit: 'contain' });
    const theme = o.bg || '#ffffff';
    const manifest = { name, short_name: name.slice(0, 12), icons: [
      { src: '/android-chrome-192x192.png', sizes: '192x192', type: 'image/png' },
      { src: '/android-chrome-512x512.png', sizes: '512x512', type: 'image/png' },
      { src: '/maskable-512x512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' }],
      theme_color: theme, background_color: theme, display: 'standalone', start_url: '/' };
    files.push({ name: 'site.webmanifest', blob: new Blob([JSON.stringify(manifest, null, 2) + '\n'], { type: 'application/manifest+json' }) });
    const html = `<link rel="icon" href="/favicon.ico" sizes="48x48">\n<link rel="icon" type="image/png" sizes="32x32" href="/favicon-32x32.png">\n<link rel="icon" type="image/png" sizes="16x16" href="/favicon-16x16.png">\n<link rel="apple-touch-icon" sizes="180x180" href="/apple-touch-icon.png">\n<link rel="manifest" href="/site.webmanifest">\n<meta name="theme-color" content="${theme}">\n`;
    files.push({ name: 'paste-in-head.html', blob: new Blob([html], { type: 'text/html' }) });
    bmp.close?.();
    await loadMore();
    const zip = await window.More.makeZip(files);
    const zf = new File([zip], `${name} icons.zip`, { type: 'application/zip' });
    zf.note = t('{n} files', { n: files.length }) + ` · ${size(zf.size)}`;
    const icoFile = new File([icoBlob], 'favicon.ico', { type: 'image/x-icon' });
    icoFile.note = `16, 32, 48 px · ${size(icoFile.size)}`;
    const png = new File([big.bytes], `${name} 512.png`, { type: 'image/png' });
    png.note = `512 × 512 · ${size(png.size)}`;
    return { files: [zf, icoFile, png], html, names: files.map((x) => x.name) };
  }
  function mountFavicon(pane) {
    let file = null, bmp = null;
    pane.innerHTML = `<p class="muted small" data-k="about"></p>
      <div class="s16-row">${btn('pick', t('Choose a picture or logo'))}<span class="small" data-k="n"></span></div>
      <div class="s16-icons" hidden></div>
      <div class="s16-row"><label><span data-k="lfit"></span><select data-s16="fit"><option value="cover"></option><option value="contain" selected></option></select></label>
        <label><span data-k="lbg"></span><select data-s16="bgk"><option value="none" selected></option><option value="white"></option><option value="own"></option></select></label><input type="color" data-s16="bg" value="#5248e8" hidden>
        <label><span data-k="lround"></span><select data-s16="round"><option value="0" selected></option><option value="0.18"></option><option value="0.5"></option></select></label></div>
      <div class="s16-row"><label><span data-k="lname"></span><input type="text" data-s16="name" maxlength="40"></label></div>
      <div class="s16-row">${btn('go', t('Make the icons'), 'btn')}${btn('html', t('Copy the HTML lines'))}</div>`;
    $('[data-k=about]', pane).textContent = t('Make a favicon and app icons for your website or web app from one picture: favicon.ico, Apple and Android icons, a maskable icon and site.webmanifest, in one ZIP with the lines to paste.');
    $('[data-k=lfit]', pane).textContent = t('Fit');
    opt($('[data-s16=fit]', pane), [t('Fill the square'), t('Whole picture')]);
    $('[data-k=lbg]', pane).textContent = t('Background');
    opt($('[data-s16=bgk]', pane), [t('See-through'), t('White'), t('A colour')]);
    $('[data-k=lround]', pane).textContent = t('Corners');
    opt($('[data-s16=round]', pane), [t('Square'), t('Rounded'), t('Circle')]);
    $('[data-k=lname]', pane).textContent = t('Site or app name');
    $('[data-s16=bg]', pane).setAttribute('aria-label', t('Background colour'));
    let lastHtml = '';
    const o = () => {
      const k = $('[data-s16=bgk]', pane).value;
      return { fit: $('[data-s16=fit]', pane).value, bg: k === 'white' ? '#ffffff' : k === 'own' ? $('[data-s16=bg]', pane).value : '', round: Number($('[data-s16=round]', pane).value), name: $('[data-s16=name]', pane).value };
    };
    const preview = () => {
      const box = $('.s16-icons', pane);
      box.textContent = '';
      box.hidden = !bmp;
      if (!bmp) return;
      for (const [px, show] of [[16, 32], [32, 48], [180, 90], [512, 128]]) {
        const c = iconCanvas(bmp, px, px === 180 ? { ...o(), bg: o().bg || '#ffffff', round: 0 } : o());
        c.style.width = c.style.height = show + 'px';
        c.title = `${px} × ${px}`;
        box.appendChild(c);
      }
    };
    const paint = () => {
      $('[data-k=n]', pane).textContent = file ? `${file.name} · ${size(file.size)}` : '';
      $('[data-s16=bg]', pane).hidden = $('[data-s16=bgk]', pane).value !== 'own';
      $('[data-s16=go]', pane).disabled = api.busy() || !file;
      $('[data-s16=html]', pane).hidden = !lastHtml;
    };
    pane.addEventListener('change', () => { paint(); preview(); });
    pane.addEventListener('input', (e) => { if (e.target.type === 'color') preview(); });
    const set = async (fs) => {
      const f = fs.find(isPic);
      if (!f) return;
      try { bmp = await createImageBitmap(f); } catch { return api.say(t('This picture could not be opened.')); }
      file = f;
      if (!$('[data-s16=name]', pane).value) $('[data-s16=name]', pane).value = baseName(f.name).slice(0, 40);
      api.setResults([]); api.say('');
      paint(); preview();
    };
    const run = () => job('ftfavicon', async () => {
      const out = await makeIcons(file, o());
      lastHtml = out.html;
      return { files: out.files, say: t('Done: put the files in your website\'s main folder and paste the HTML lines in <head>.') };
    }, () => t('Something went wrong. Try again.'));
    on(pane, { pick: () => api.pick('image/*', set), go: run, html: () => copy(lastHtml) });
    return { paint, set, run, o };
  }

  // ======================================================================================
  // Colour picker and palette
  // ======================================================================================
  const hex = ([r, g, b]) => '#' + [r, g, b].map((v) => Math.round(v).toString(16).padStart(2, '0')).join('');
  function hsl([r, g, b]) {
    r /= 255; g /= 255; b /= 255;
    const mx = Math.max(r, g, b), mn = Math.min(r, g, b), l = (mx + mn) / 2;
    let h = 0, s = 0;
    if (mx !== mn) {
      const d = mx - mn;
      s = l > 0.5 ? d / (2 - mx - mn) : d / (mx + mn);
      h = mx === r ? (g - b) / d + (g < b ? 6 : 0) : mx === g ? (b - r) / d + 2 : (r - g) / d + 4;
      h *= 60;
    }
    return `hsl(${Math.round(h)}, ${Math.round(s * 100)}%, ${Math.round(l * 100)}%)`;
  }
  const rgb = (c) => `rgb(${c.map(Math.round).join(', ')})`;
  // The k main colours of a picture: k-means on up to ~12,000 of its pixels, the first centres spread out (k-means++
  // without randomness: each next one the pixel farthest from those chosen), biggest group first
  function paletteOf(data, k = 6) {
    const step = Math.max(1, Math.floor(data.length / 4 / 12000));
    const px = [];
    for (let i = 0; i < data.length; i += 4 * step) if (data[i + 3] > 128) px.push([data[i], data[i + 1], data[i + 2]]);
    if (!px.length) return [];
    const d2 = (a, b) => (a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2 + (a[2] - b[2]) ** 2;
    // First centre: the average; then the farthest pixels
    const avg = [0, 1, 2].map((j) => px.reduce((s, p) => s + p[j], 0) / px.length);
    const cs = [px.reduce((b, p) => (d2(p, avg) < d2(b, avg) ? p : b), px[0]).slice()];
    const near = px.map((p) => d2(p, cs[0]));
    while (cs.length < k) {
      let bi = 0;
      for (let i = 1; i < px.length; i++) if (near[i] > near[bi]) bi = i;
      if (near[bi] < 50) break; // no colour that different is left
      cs.push(px[bi].slice());
      for (let i = 0; i < px.length; i++) near[i] = Math.min(near[i], d2(px[i], px[bi]));
    }
    const lab = new Int32Array(px.length);
    let counts = [];
    for (let it = 0; it < 12; it++) {
      const sums = cs.map(() => [0, 0, 0]);
      counts = cs.map(() => 0);
      for (let i = 0; i < px.length; i++) {
        let b = 0, bd = Infinity;
        for (let j = 0; j < cs.length; j++) { const d = d2(px[i], cs[j]); if (d < bd) { bd = d; b = j; } }
        lab[i] = b; counts[b]++;
        sums[b][0] += px[i][0]; sums[b][1] += px[i][1]; sums[b][2] += px[i][2];
      }
      cs.forEach((c, j) => { if (counts[j]) for (let q = 0; q < 3; q++) c[q] = sums[j][q] / counts[j]; });
    }
    return cs.map((c, j) => ({ rgb: c.map(Math.round), hex: hex(c), share: counts[j] / px.length })).filter((c) => c.share > 0.005).sort((a, b) => b.share - a.share);
  }
  function paletteCard(colors, title = '') {
    const W = 1200, H = 520;
    const c = canvasOf(W, H);
    const g = c.getContext('2d');
    g.fillStyle = '#fff'; g.fillRect(0, 0, W, H);
    const n = colors.length || 1, w = (W - 80) / n;
    g.font = '600 26px system-ui, -apple-system, "Segoe UI", Roboto, Arial, sans-serif';
    g.textAlign = 'center';
    colors.forEach((col, i) => {
      g.fillStyle = col.hex; g.fillRect(40 + i * w, 40, w - 12, 340);
      g.fillStyle = '#1d1d27'; g.fillText(col.hex.toUpperCase(), 40 + i * w + (w - 12) / 2, 430);
      g.fillStyle = '#777'; g.font = '400 18px system-ui, -apple-system, "Segoe UI", Roboto, Arial, sans-serif';
      g.fillText(col.rgb.join(', '), 40 + i * w + (w - 12) / 2, 462);
      g.font = '600 26px system-ui, -apple-system, "Segoe UI", Roboto, Arial, sans-serif';
    });
    if (title) { g.fillStyle = '#aaa'; g.font = '400 16px system-ui, sans-serif'; g.textAlign = 'right'; g.fillText(title, W - 40, H - 18); }
    return c;
  }
  const cssOf = (colors) => ':root {\n' + colors.map((c, i) => `  --colour-${i + 1}: ${c.hex};`).join('\n') + '\n}\n';
  function mountPalette(pane) {
    let file = null, bmp = null, colors = [], picked = null;
    pane.innerHTML = `<p class="muted small" data-k="about"></p>
      <div class="s16-row">${btn('pick', t('Choose a photo or screenshot'))}${btn('eye', t('Pick from the screen'))}<span class="small" data-k="n"></span></div>
      <div class="s16-stage" hidden><canvas></canvas></div>
      <p class="small muted" data-k="tap" hidden></p>
      <div class="s16-pick" hidden><span class="dot"></span>${btn('chex', '')}${btn('crgb', '')}${btn('chsl', '')}</div>
      <div class="s16-sw" hidden></div>
      <div class="s16-row"><label><span data-k="lk"></span><select data-s16="k"><option>4</option><option>5</option><option selected>6</option><option>8</option><option>10</option></select></label></div>
      <div class="s16-row">${btn('go', t('Save the palette picture'), 'btn')}${btn('css', t('Copy as CSS'))}</div>`;
    $('[data-k=about]', pane).textContent = t('Find the main colours of a photo, logo or screenshot, or the colour of any point you tap. Copy them as HEX, RGB or HSL, or save the palette as a picture.');
    $('[data-k=tap]', pane).textContent = t('Tap the picture to pick a colour. Tap a colour to copy it.');
    $('[data-k=lk]', pane).textContent = t('Colours');
    $('[data-s16=eye]', pane).hidden = !window.EyeDropper;
    const stage = $('.s16-stage', pane), cv = $('canvas', stage);
    const showPicked = (c) => {
      picked = c;
      const box = $('.s16-pick', pane);
      box.hidden = !c;
      if (!c) return;
      $('.dot', box).style.background = hex(c);
      $('[data-s16=chex]', box).textContent = hex(c).toUpperCase();
      $('[data-s16=crgb]', box).textContent = rgb(c);
      $('[data-s16=chsl]', box).textContent = hsl(c);
    };
    const paintSwatches = () => {
      const sw = $('.s16-sw', pane);
      sw.textContent = '';
      sw.hidden = !colors.length;
      for (const col of colors) {
        const b = document.createElement('button');
        b.type = 'button';
        b.dataset.hex = col.hex;
        b.title = `${rgb(col.rgb)} · ${hsl(col.rgb)} · ${Math.round(col.share * 100)}%`;
        const a = document.createElement('span'); a.style.background = col.hex;
        const l = document.createElement('span'); l.textContent = col.hex.toUpperCase();
        b.append(a, l);
        sw.appendChild(b);
      }
    };
    const analyse = () => {
      if (!bmp) return;
      const s = Math.min(1, 220 / Math.max(bmp.width, bmp.height));
      const c = canvasOf(Math.max(1, Math.round(bmp.width * s)), Math.max(1, Math.round(bmp.height * s)));
      const g = c.getContext('2d', { willReadFrequently: true });
      g.drawImage(bmp, 0, 0, c.width, c.height);
      colors = paletteOf(g.getImageData(0, 0, c.width, c.height).data, Number($('[data-s16=k]', pane).value));
      paintSwatches(); paint();
    };
    const paint = () => {
      $('[data-k=n]', pane).textContent = file ? `${file.name} · ${size(file.size)}` : '';
      $('[data-k=tap]', pane).hidden = !bmp;
      $('[data-s16=go]', pane).disabled = $('[data-s16=css]', pane).disabled = api.busy() || !colors.length;
    };
    pane.addEventListener('change', (e) => { if (e.target.dataset.s16 === 'k') analyse(); });
    cv.addEventListener('pointerdown', (e) => {
      const r = cv.getBoundingClientRect();
      const x = Math.floor((e.clientX - r.left) / r.width * cv.width), y = Math.floor((e.clientY - r.top) / r.height * cv.height);
      const d = cv.getContext('2d', { willReadFrequently: true }).getImageData(Math.max(0, Math.min(cv.width - 1, x)), Math.max(0, Math.min(cv.height - 1, y)), 1, 1).data;
      showPicked([d[0], d[1], d[2]]);
    });
    pane.addEventListener('click', (e) => { const b = e.target.closest('.s16-sw button[data-hex]'); if (b) copy(b.dataset.hex.toUpperCase()); });
    const set = async (fs) => {
      const f = fs.find(isPic);
      if (!f) return;
      try { bmp = await createImageBitmap(f, { imageOrientation: 'from-image' }); } catch { return api.say(t('This picture could not be opened.')); }
      file = f;
      const s = Math.min(1, 900 / Math.max(bmp.width, bmp.height));
      cv.width = Math.max(1, Math.round(bmp.width * s)); cv.height = Math.max(1, Math.round(bmp.height * s));
      cv.getContext('2d', { willReadFrequently: true }).drawImage(bmp, 0, 0, cv.width, cv.height);
      stage.hidden = false;
      api.setResults([]); api.say('');
      showPicked(null);
      analyse();
    };
    const run = () => job('ftpalette', async () => {
      const c = paletteCard(colors, file ? file.name : '');
      const blob = await blobOf(c, 'image/png');
      const res = new File([blob], `${baseName(file?.name || 'colours')} palette.png`, { type: 'image/png' });
      res.note = colors.map((x) => x.hex.toUpperCase()).join(' ');
      return { files: res, say: t('Done: {name}', { name: res.name }) };
    }, () => t('Something went wrong. Try again.'));
    on(pane, {
      pick: () => api.pick('image/*', set), go: run,
      css: () => copy(cssOf(colors)),
      chex: () => picked && copy(hex(picked).toUpperCase()), crgb: () => picked && copy(rgb(picked)), chsl: () => picked && copy(hsl(picked)),
      eye: async () => {
        try { const r = await new window.EyeDropper().open(); const h = r.sRGBHex; const m = h.match(/^#?([\da-f]{2})([\da-f]{2})([\da-f]{2})/i); if (m) showPicked([1, 2, 3].map((i) => parseInt(m[i], 16))); } catch {}
      },
    });
    return { paint, set, run, colors: () => colors, pickAt: showPicked };
  }

  // ======================================================================================
  // Speed and pitch of a song
  // ======================================================================================
  // Linear resampling: f > 1 makes it shorter (and higher if played at the same rate)
  function resample(d, f) {
    if (Math.abs(f - 1) < 1e-4) return d;
    const n = Math.max(1, Math.floor(d.length / f));
    const out = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      const x = i * f, j = Math.floor(x), a = x - j;
      out[i] = (d[j] || 0) * (1 - a) + (d[j + 1] || 0) * a;
    }
    return out;
  }
  // WSOLA time stretch: speed > 1 makes it shorter at the same pitch. Frames of N samples (Hann) are laid every Hs
  // samples; each is taken from about k·Hs·speed in the input, moved by up to ±tol samples to where it best
  // continues the frame before it (cross-correlation on a 4× smaller copy of the mono mix, to keep it quick).
  async function stretch(chans, rate, speed, onStep = () => {}) {
    if (Math.abs(speed - 1) < 1e-3) return chans;
    const N = rate > 32000 ? 2048 : 1024, Hs = N / 4, tol = N / 8, OV = N / 2;
    const len = chans[0].length;
    const outLen = Math.ceil(len / speed) + N;
    const win = new Float32Array(N);
    for (let i = 0; i < N; i++) win[i] = 0.5 - 0.5 * Math.cos(2 * Math.PI * i / N);
    // The small mono copy used for the search
    const D = 4, sl = Math.ceil(len / D);
    const mono = new Float32Array(sl);
    for (let i = 0; i < sl; i++) { let s = 0; for (const c of chans) s += c[i * D] || 0; mono[i] = s; }
    const outs = chans.map(() => new Float32Array(outLen));
    const wsum = new Float32Array(outLen);
    const frames = Math.floor((outLen - N) / Hs);
    let prev = 0; // where the previous frame was taken from
    for (let k = 0; k < frames; k++) {
      const nominal = Math.round(k * Hs * speed);
      if (nominal + N >= len) break;
      let best = nominal;
      if (k > 0) {
        const target = (prev + Hs) / D | 0; // the natural continuation of the previous frame
        const ovl = OV / D, lo = Math.max(0, (nominal - tol) / D | 0), hi = Math.min(sl - ovl - 1, (nominal + tol) / D | 0);
        let bv = -Infinity;
        for (let p = lo; p <= hi; p++) {
          let s = 0;
          for (let i = 0; i < ovl; i += 2) s += mono[p + i] * mono[target + i];
          if (s > bv) { bv = s; best = p * D; }
        }
      }
      const o = k * Hs;
      for (let c = 0; c < chans.length; c++) {
        const src = chans[c], dst = outs[c];
        for (let i = 0; i < N; i++) dst[o + i] += (src[best + i] || 0) * win[i];
      }
      for (let i = 0; i < N; i++) wsum[o + i] += win[i];
      prev = best;
      if (k % 400 === 0) { onStep(k / frames); await tick(); }
    }
    const n = Math.min(outLen, Math.ceil(len / speed));
    return outs.map((d) => { const r = new Float32Array(n); for (let i = 0; i < n; i++) r[i] = wsum[i] > 1e-3 ? d[i] / wsum[i] : 0; return r; });
  }
  // o = { speed (0.5..2), semis (-12..12), keep (keep the pitch when the speed changes), format: 'mp3' | 'm4a' }
  async function changeSong(file, o, onStep = () => {}) {
    const S = await s11();
    const buf = await S.soundOf(file, (p) => onStep(p * 0.3));
    if (buf.duration > 30 * 60) throw mine(t('{name} is too long (up to 30 minutes).', { name: file.name }));
    const sp = Math.max(0.25, Math.min(4, Number(o.speed) || 1));
    const r = 2 ** ((Number(o.semis) || 0) / 12);
    const keep = o.keep !== false;
    if (Math.abs(sp - 1) < 1e-3 && Math.abs(r - 1) < 1e-3) throw mine(t('Choose another speed or pitch first.'));
    const f = keep ? r : sp * r; // resampling: pitch (and speed when it is not kept)
    const st = keep ? sp / r : 1 / r; // then the time stretch back to the length wanted
    let chans = [...Array(Math.min(2, buf.numberOfChannels))].map((_, c) => buf.getChannelData(c));
    chans = chans.map((d) => resample(d, f));
    chans = await stretch(chans, buf.sampleRate, st, (p) => onStep(0.3 + p * 0.45));
    // A gentle limiter so the overlap never clips
    let peak = 0;
    for (const d of chans) for (let i = 0; i < d.length; i++) { const a = Math.abs(d[i]); if (a > peak) peak = a; }
    if (peak > 0.99) for (const d of chans) for (let i = 0; i < d.length; i++) d[i] *= 0.99 / peak;
    const out = new AudioBuffer({ numberOfChannels: chans.length, length: chans[0].length, sampleRate: buf.sampleRate });
    chans.forEach((d, c) => out.copyToChannel(d, c));
    let blob = null, ext = 'mp3';
    if (o.format === 'm4a') { blob = await S.aacOf(out).catch(() => null); ext = 'm4a'; }
    if (!blob) { blob = await S.mp3Of(out, 192, (p) => onStep(0.75 + p * 0.25)); ext = 'mp3'; }
    const tag = [sp !== 1 ? `${sp}×` : '', o.semis ? `${o.semis > 0 ? '+' : ''}${o.semis}` : ''].filter(Boolean).join(' ');
    const res = new File([blob], `${baseName(file.name)} (${tag}).${ext}`, { type: ext === 'mp3' ? 'audio/mpeg' : 'audio/mp4' });
    res.note = `${clock(out.duration)} · ${size(res.size)}`;
    res.duration = out.duration;
    return res;
  }
  function mountPitch(pane) {
    let file = null;
    const SPEEDS = [0.5, 0.6, 0.75, 0.85, 0.9, 1, 1.1, 1.15, 1.25, 1.5, 2];
    const SEMIS = [-6, -5, -4, -3, -2, -1, 0, 1, 2, 3, 4, 5, 6];
    pane.innerHTML = `<p class="muted small" data-k="about"></p>
      <div class="s16-row">${btn('pick', t('Choose a song or sound'))}<span class="small" data-k="n"></span></div>
      <div class="s16-row"><label><span data-k="lsp"></span><select data-s16="speed">${SPEEDS.map((s) => `<option value="${s}"${s === 1 ? ' selected' : ''}>${s}×</option>`).join('')}</select></label>
        <label><span data-k="lpi"></span><select data-s16="semis">${SEMIS.map((s) => `<option value="${s}"${s === 0 ? ' selected' : ''}>${s > 0 ? '+' : ''}${s}</option>`).join('')}</select></label></div>
      <div class="s16-row"><label><input type="checkbox" data-s16="keep" checked> <span data-k="keep"></span></label>
        <label><span data-k="fmt"></span><select data-s16="fmt"><option value="mp3">MP3</option><option value="m4a">M4A</option></select></label></div>
      <div class="s16-row">${btn('go', t('Make it'), 'btn')}</div>`;
    $('[data-k=about]', pane).textContent = t('Slow a song down to learn it, or speed up a lecture, without the voice going deep or high. Or move a song to another key (semitones) at the same speed. Done on this device.');
    $('[data-k=lsp]', pane).textContent = t('Speed');
    $('[data-k=lpi]', pane).textContent = t('Pitch (semitones)');
    $('[data-k=keep]', pane).textContent = t('Keep the voice the same when the speed changes');
    $('[data-k=fmt]', pane).textContent = t('Save as');
    const o = () => ({ speed: Number($('[data-s16=speed]', pane).value), semis: Number($('[data-s16=semis]', pane).value), keep: $('[data-s16=keep]', pane).checked, format: $('[data-s16=fmt]', pane).value });
    const paint = () => {
      $('[data-k=n]', pane).textContent = file ? `${file.name} · ${size(file.size)}` : '';
      const x = o();
      $('[data-s16=go]', pane).disabled = api.busy() || !file || (x.speed === 1 && x.semis === 0);
    };
    pane.addEventListener('change', paint);
    const set = (fs) => { const f = fs.find(isSound); if (f) { file = f; api.setResults([]); api.say(''); paint(); } };
    const run = () => job('ftpitch', async () => {
      api.say(t('Reading the sound…'));
      const out = await changeSong(file, o(), (p) => api.say(t('Working… {pct}%', { pct: Math.round(p * 100) })));
      return { files: out, say: t('Done: {name}', { name: out.name }) };
    }, () => t('This sound can\'t be opened in this browser.'));
    on(pane, { pick: () => api.pick(AUDIO, set), go: run });
    return { paint, set, run, o };
  }

  // ======================================================================================
  // PDF to Markdown
  // ======================================================================================
  const BULLET = /^\s*([•●▪■◦○◆▶►–—\-*·])\s+/;
  const NUMBERED = /^\s*(\(?\d{1,3}[.)]|\(?[a-z][.)])\s+/i;
  // One page's text items as lines: [{ y, size, segs: [{ x, w, str }] }], top to bottom
  function pageLines(items, vpH) {
    const rows = [];
    for (const it of items) {
      if (!it.str || !it.str.trim()) { if (it.hasEOL && rows.length) rows[rows.length - 1].eol = 1; continue; }
      const tr = it.transform;
      const sz = Math.hypot(tr[2], tr[3]) || Math.abs(tr[3]) || 10;
      const x = tr[4], y = vpH - tr[5];
      let row = rows.find((r) => Math.abs(r.y - y) < Math.max(2, sz * 0.45));
      if (!row) { row = { y, size: sz, segs: [], rtl: 0 }; rows.push(row); }
      row.size = Math.max(row.size, sz);
      row.segs.push({ x, w: it.width || 0, str: it.str });
      if (it.dir === 'rtl' || RTL.test(it.str)) row.rtl++;
    }
    rows.sort((a, b) => a.y - b.y);
    for (const r of rows) {
      const rtl = r.rtl > r.segs.length / 2;
      r.segs.sort((a, b) => (rtl ? b.x - a.x : a.x - b.x));
      // Pieces close together are one: a space between them when there is a gap
      const parts = [];
      for (const s of r.segs) {
        const last = parts[parts.length - 1];
        const gap = last ? (rtl ? last.x - (s.x + s.w) : s.x - (last.x + last.w)) : 0;
        if (last && gap < r.size * 1.8) {
          last.str += (gap > r.size * 0.15 && !/\s$/.test(last.str) && !/^\s/.test(s.str) ? ' ' : '') + s.str;
          if (rtl) { last.x = Math.min(last.x, s.x); last.w = Math.max(last.w, last.x + last.w - s.x); } else last.w = s.x + s.w - last.x;
        } else parts.push({ ...s });
      }
      r.parts = parts.map((p) => ({ ...p, str: p.str.replace(/\s+/g, ' ').trim() })).filter((p) => p.str);
      r.text = r.parts.map((p) => p.str).join(rtl ? ' ' : ' ');
    }
    return rows.filter((r) => r.parts.length);
  }
  const mdEscape = (s) => s.replace(/([\\`*_[\]<>])/g, '\\$1').replace(/^(#+|\d+\.|[-+])(\s)/, '\\$1$2');
  // lines of all pages -> Markdown
  function linesToMarkdown(pages, o = {}) {
    // The body size: the size most characters are written in
    const bySize = new Map();
    for (const ls of pages) for (const l of ls) { const k = Math.round(l.size * 2) / 2; bySize.set(k, (bySize.get(k) || 0) + l.text.length); }
    const body = [...bySize.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] || 10;
    // Lines found on most pages at the same place (page numbers, running headers) are left out
    const seen = new Map();
    if (pages.length > 2) for (const ls of pages) for (const l of new Set(ls.map((x) => `${Math.round(x.y / 4)}|${x.text.replace(/\d+/g, '#')}`))) seen.set(l, (seen.get(l) || 0) + 1);
    const repeated = (l) => pages.length > 2 && (seen.get(`${Math.round(l.y / 4)}|${l.text.replace(/\d+/g, '#')}`) || 0) >= Math.max(3, pages.length * 0.6);
    const out = [];
    let para = null;
    const flush = () => { if (para) { out.push(para.text, ''); para = null; } };
    pages.forEach((ls, pi) => {
      if (pi && o.pageBreaks) { flush(); out.push('---', ''); }
      let i = 0;
      while (i < ls.length) {
        const l = ls[i];
        if (repeated(l) || /^\s*(page\s*)?\d{1,4}(\s*(\/|of)\s*\d{1,4})?\s*$/i.test(l.text)) { i++; continue; }
        // A table: 2+ lines in a row with the same number (3+) of separate parts
        if (l.parts.length >= 3) {
          let j = i + 1;
          while (j < ls.length && ls[j].parts.length === l.parts.length && ls[j].y - ls[j - 1].y < ls[j - 1].size * 3) j++;
          if (j - i >= 2) {
            flush();
            const cell = (s) => s.replace(/\|/g, '\\|');
            out.push('| ' + l.parts.map((p) => cell(p.str)).join(' | ') + ' |');
            out.push('|' + l.parts.map(() => ' --- ').join('|') + '|');
            for (let q = i + 1; q < j; q++) out.push('| ' + ls[q].parts.map((p) => cell(p.str)).join(' | ') + ' |');
            out.push('');
            i = j;
            continue;
          }
        }
        const txt = l.text;
        const ratio = l.size / body;
        const short = txt.length < 120 && !/[.,;:،]$/.test(txt);
        if (ratio >= 1.12 && short) {
          flush();
          const level = ratio >= 1.6 ? 1 : ratio >= 1.3 ? 2 : 3;
          // A heading on two lines (same size, close)
          let h = txt;
          while (ls[i + 1] && Math.abs(ls[i + 1].size - l.size) < 0.5 && ls[i + 1].y - ls[i].y < l.size * 1.6 && (h + ls[i + 1].text).length < 140) { h += ' ' + ls[i + 1].text; i++; }
          out.push(`${'#'.repeat(level)} ${mdEscape(h)}`, '');
          i++;
          continue;
        }
        if (BULLET.test(txt) || NUMBERED.test(txt)) {
          flush();
          const m = txt.match(NUMBERED);
          const item = m && !BULLET.test(txt) ? `${m[1].replace(/[()]/g, '').replace(/\)$/, '.').replace(/([a-z\d])$/i, '$1.')} ${mdEscape(txt.slice(m[0].length))}` : `- ${mdEscape(txt.replace(BULLET, ''))}`;
          para = { text: item, y: l.y, size: l.size, list: 1 };
          // Its next lines, indented and close, belong to it
          while (ls[i + 1] && !BULLET.test(ls[i + 1].text) && !NUMBERED.test(ls[i + 1].text) && ls[i + 1].parts[0].x > l.parts[0].x + 2 && ls[i + 1].y - ls[i].y < l.size * 1.7 && Math.abs(ls[i + 1].size - body) < 1) {
            para.text = joinLine(para.text, mdEscape(ls[i + 1].text)); i++;
          }
          out.push(para.text); para = null;
          if (!(ls[i + 1] && (BULLET.test(ls[i + 1].text) || NUMBERED.test(ls[i + 1].text)))) out.push('');
          i++;
          continue;
        }
        const e = mdEscape(txt);
        if (para && l.y - para.y < para.size * 1.75 && Math.abs(l.size - para.size) < 1) { para.text = joinLine(para.text, e); para.y = l.y; } else { flush(); para = { text: e, y: l.y, size: l.size }; }
        i++;
      }
      flush();
    });
    flush();
    return out.join('\n').replace(/\n{3,}/g, '\n\n').trim() + '\n';
  }
  // Two lines of one paragraph: "infor-" + "mation" -> "information"
  const joinLine = (a, b) => (/[A-Za-zÀ-ÿ]-$/.test(a) && /^[a-zà-ÿ]/.test(b) ? a.slice(0, -1) + b : `${a} ${b}`);
  async function pdfToMarkdown(file, o = {}, onStep = () => {}) {
    const lib = await pdfjs();
    let doc;
    try { doc = await lib.getDocument({ data: new Uint8Array(await file.arrayBuffer()), isEvalSupported: false }).promise; } catch (err) {
      if (err?.name === 'PasswordException') throw mine(t('This PDF is locked with a password. Unlock it first (Lock or unlock a PDF).'));
      throw mine(t('{name} can\'t be read here.', { name: file.name }));
    }
    try {
      const pages = [];
      let chars = 0;
      const n = Math.min(doc.numPages, 500);
      for (let p = 1; p <= n; p++) {
        const page = await doc.getPage(p);
        const vp = page.getViewport({ scale: 1 });
        const tc = await page.getTextContent();
        // pdf.js item coordinates are in the page's own space; the viewport turns them the right way up
        const items = tc.items.map((it) => {
          const [x, y] = vp.convertToViewportPoint(it.transform[4], it.transform[5]);
          return { ...it, transform: [it.transform[0], it.transform[1], it.transform[2], it.transform[3], x, vp.height - y] };
        });
        const ls = pageLines(items, vp.height);
        chars += ls.reduce((s, l) => s + l.text.length, 0);
        pages.push(ls);
        page.cleanup?.();
        onStep(p / n);
        if (p % 5 === 0) await tick();
      }
      if (chars < 20) throw mine(t('No text was found in {name}: it looks like a scan. Make it searchable first (PDF to text reads scans).', { name: file.name }));
      const title = String(o.title ?? '').trim();
      const md = (title ? `# ${title}\n\n` : '') + linesToMarkdown(pages, o);
      const res = new File([md], `${baseName(file.name)}.md`, { type: 'text/markdown' });
      res.note = `${t('{n} pages', { n })} · ${size(res.size)}`;
      res.md = md;
      return res;
    } finally { doc.destroy?.(); }
  }
  function mountPdfMd(pane) {
    let file = null, md = '';
    pane.innerHTML = `<p class="muted small" data-k="about"></p>
      <div class="s16-row">${btn('pick', t('Choose a PDF'))}<span class="small" data-k="n"></span></div>
      <div class="s16-row"><label><input type="checkbox" data-s16="breaks"> <span data-k="breaks"></span></label></div>
      <div class="s16-row">${btn('go', t('Make Markdown'), 'btn')}${btn('copy', t('Copy the text'))}</div>
      <pre class="s16-pre" hidden></pre>`;
    $('[data-k=about]', pane).textContent = t('Turn a PDF into Markdown with its headings, lists and tables, ready to paste into an AI chat, Notion, Obsidian or GitHub. Done on this device.');
    $('[data-k=breaks]', pane).textContent = t('A line between pages');
    const paint = () => {
      $('[data-k=n]', pane).textContent = file ? `${file.name} · ${size(file.size)}` : '';
      $('[data-s16=go]', pane).disabled = api.busy() || !file;
      $('[data-s16=copy]', pane).hidden = !md;
      const pre = $('.s16-pre', pane);
      pre.hidden = !md;
      pre.textContent = md.length > 20000 ? md.slice(0, 20000) + '\n…' : md;
    };
    const set = (fs) => { const f = fs.find((x) => x.type === 'application/pdf' || /\.pdf$/i.test(x.name)); if (f) { file = f; md = ''; api.setResults([]); api.say(''); paint(); } };
    const run = () => job('ftpdfmd', async () => {
      const out = await pdfToMarkdown(file, { pageBreaks: $('[data-s16=breaks]', pane).checked }, (p) => api.say(t('Reading the pages… {pct}%', { pct: Math.round(p * 100) })));
      md = out.md;
      return { files: out, say: t('Done: {name}', { name: out.name }) };
    }, () => t('Something went wrong. Try again.'));
    on(pane, { pick: () => api.pick('application/pdf,.pdf', set), go: run, copy: () => copy(md) });
    return { paint, set, run };
  }

  // ---------- File tools panes ----------
  const MOUNTS = { vconv: mountVConv, invoice: mountInvoice, favicon: mountFavicon, palette: mountPalette, pitch: mountPitch, pdfmd: mountPdfMd };
  function mount(name, pane, a) {
    api = a;
    style();
    if (panes[name] || !MOUNTS[name]) return panes[name];
    panes[name] = MOUNTS[name](pane);
    panes[name].paint();
    return panes[name];
  }
  window.Super16 = { mount, paint: repaint, panes, convertVideo, money, totals, drawInvoice, makeInvoice, nextNumber, icoOf, iconCanvas, makeIcons, paletteOf, paletteCard, cssOf, hex, hsl, resample, stretch, changeSong, pageLines, linesToMarkdown, pdfToMarkdown };
})();
