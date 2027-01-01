// OmniBeam: three File tools of 2027-01-01 (second list), loaded by ftools.js the first time one of their tabs is
// shown. Everything is drawn in this browser: nothing is uploaded. Arabic and every other writing come out right
// (the browser draws the words), right to left when the text is.
//   - Certificates, badges and labels (PDF, Create): one design, a list of names (typed, pasted, or from a CSV or
//     Excel file), one PDF with a page (or a place on a sheet) for each name: A4 certificates (two looks, a logo, up
//     to two signatures), name badges (8 on an A4 sheet, 90 × 55 mm) or address labels (21 on an A4 sheet,
//     63.5 × 38.1 mm, the common label sheets). Certificates can also come as one PDF per person in a ZIP.
//   - YouTube thumbnail (Pictures, Create): 1280 × 720 with big outlined words (words between *stars* in a second
//     colour), a photo or colour behind, and a person cut out of their photo and put in front with a white edge
//     (the Sticker maker's cut-out, super8.js). Saved as a JPEG under YouTube's 2 MB.
//   - Invitation card (Pictures, Create): a wedding, birthday, Eid, party, baby shower or graduation card with the
//     names, a message, when and where, a photo, and a QR code (to a Sign-up or RSVP form, forms.js, or any link).
//     Portrait (1080 × 1350), story (1080 × 1920) or square, as a PNG and an A5 PDF to print.
// Uses app.js's helpers ($, t, toast, escapeHtml, formatSize, loadScript, loadQr, wsSend) directly.
'use strict';
(function () {
  const PDFLIB = '/pdf-lib.js?v=1.17.1';
  const RTL = /[\u0590-\u08ff\ufb1d-\ufdff\ufe70-\ufeff]/;
  const SANS = 'system-ui, -apple-system, "Segoe UI", Roboto, "Noto Sans", "Noto Sans Arabic", Tahoma, Arial, sans-serif';
  const SERIF = 'Georgia, "Times New Roman", "Noto Serif", "Noto Naskh Arabic", serif';
  const ACCENTS = ['#1f3a6b', '#8a6d1f', '#0f766e', '#9b1c4a', '#4b2c83'];
  const stat = (kind) => { try { wsSend({ type: 'stat', kind }); } catch {} };
  const esc = (s) => escapeHtml(String(s ?? ''));
  const size = (n) => (typeof formatSize === 'function' ? formatSize(n) : `${Math.round(n / 1024)} KB`);
  const canvasOf = (w, h) => Object.assign(document.createElement('canvas'), { width: w, height: h });
  const blobOf = (c, type = 'image/png', q) => new Promise((r) => c.toBlob(r, type, q));
  const isPic = (f) => /^image\//.test(f.type) || /\.(jpe?g|png|webp|gif|bmp|avif)$/i.test(f.name);
  const mine = (msg) => Object.assign(new Error(msg), { mine: 1 });
  const safeName = (s, d) => String(s || '').replace(/[\\/:*?"<>|]+/g, '-').trim().slice(0, 60) || d;
  let api = null;

  const STYLE = `
.s19-row { display: flex; gap: 8px; flex-wrap: wrap; align-items: center; margin: 8px 0; }
.s19-row label { display: flex; gap: 6px; align-items: center; }
.s19-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; margin: 8px 0; }
.s19-grid.one { grid-template-columns: 1fr; }
.s19-grid label { display: flex; flex-direction: column; gap: 4px; font-size: 13px; }
.s19-grid textarea, .s19-grid input, .s19-row select, .s19-grid select { padding: 8px 10px; border-radius: 10px; border: 1px solid rgba(127,127,127,.35); background: transparent; color: inherit; font: inherit; min-width: 0; box-sizing: border-box; width: 100%; resize: vertical; }
.s19-row select { width: auto; }
.s19-sw { display: flex; gap: 6px; }
.s19-sw button { width: 30px; height: 30px; border-radius: 50%; border: 3px solid transparent; cursor: pointer; padding: 0; }
.s19-sw button[aria-pressed="true"] { border-color: rgba(127,127,127,.9); box-shadow: 0 0 0 2px #fff inset; }
.s19-view { display: block; width: 100%; height: auto; border-radius: 10px; background: repeating-conic-gradient(rgba(127,127,127,.15) 0 25%, transparent 0 50%) 0 0 / 16px 16px; margin: 8px 0; box-shadow: 0 1px 6px rgba(0,0,0,.2); }
.s19-view.tall { max-width: 360px; margin-inline: auto; }
.s19-row input[type=range] { flex: 1; min-width: 120px; }
.s19-hide { display: none !important; }
@media (max-width: 560px) { .s19-grid { grid-template-columns: 1fr; } }
`;
  let styled = false;
  function style() {
    if (styled) return;
    styled = true;
    document.head.appendChild(Object.assign(document.createElement('style'), { textContent: STYLE }));
  }
  const btn = (act, label, cls = 'btn ghost') => `<button type="button" class="${cls}" data-s19="${act}">${esc(label)}</button>`;
  const swatches = (list) => `<span class="s19-sw" role="group">${list.map((c) => `<button type="button" data-s19="col" data-c="${c}" style="background:${c}"></button>`).join('')}</span>`;
  const on = (pane, handlers) => pane.addEventListener('click', (e) => {
    const b = e.target.closest('button[data-s19]');
    if (b && handlers[b.dataset.s19]) handlers[b.dataset.s19](b, e);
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
      if (out?.say) api.say(out.say);
      stat(name);
    } catch (err) {
      if (!err?.mine) console.warn(name, err);
      api.say(err?.mine ? err.message : t('Something went wrong. Try again.'));
    } finally { api.setBusy(false); repaint(); }
  }
  async function bitmapOf(file) {
    try { return await createImageBitmap(file, { imageOrientation: 'from-image' }); } catch {}
    const url = URL.createObjectURL(file);
    try {
      const img = new Image();
      img.src = url;
      await img.decode();
      return img;
    } finally { URL.revokeObjectURL(url); }
  }
  // ---------- Text helpers ----------
  const fontOf = (px, w = 400, fam = SANS) => `${w} ${Math.round(px)}px ${fam}`;
  function fitFont(g, s, maxW, px, w, fam, min = 8) {
    let p = px;
    g.font = fontOf(p, w, fam);
    while (p > min && g.measureText(s).width > maxW) { p *= 0.94; g.font = fontOf(p, w, fam); }
    return p;
  }
  function wrap(g, s, maxW) {
    const out = [];
    for (const para of String(s || '').split(/\r?\n/)) {
      let line = '';
      for (const word of para.split(/\s+/)) {
        if (!word) continue;
        const next = line ? line + ' ' + word : word;
        if (line && g.measureText(next).width > maxW) { out.push(line); line = word; } else line = next;
      }
      out.push(line);
    }
    while (out.length && !out[out.length - 1]) out.pop();
    return out;
  }
  function centered(g, s, x, y, o = {}) {
    g.font = fontOf(o.px, o.w || 400, o.fam || SANS);
    g.fillStyle = o.c || '#222';
    g.textAlign = 'center';
    g.textBaseline = 'alphabetic';
    g.direction = RTL.test(String(s)) ? 'rtl' : 'ltr';
    g.fillText(String(s), x, y);
  }
  // A QR code drawn in a white box
  async function drawQr(g, text, x, y, side) {
    await loadQr();
    const q = qrcode(0, text.length > 200 ? 'L' : 'M');
    q.addData(text);
    q.make();
    const n = q.getModuleCount(), m = 2;
    const cell = side / (n + m * 2);
    g.fillStyle = '#fff';
    g.fillRect(x, y, side, side);
    g.fillStyle = '#111';
    for (let r = 0; r < n; r++) for (let k = 0; k < n; k++) if (q.isDark(r, k)) g.fillRect(x + (k + m) * cell, y + (r + m) * cell, Math.ceil(cell), Math.ceil(cell));
  }
  async function pdfOf(canvases, wPt, hPt, title, type = 'image/jpeg') {
    await loadScript(PDFLIB);
    const { PDFDocument } = window.PDFLib;
    const pdf = await PDFDocument.create();
    pdf.setTitle(title);
    pdf.setProducer('OmniBeam');
    pdf.setCreator('OmniBeam');
    for (const c of canvases) {
      const blob = await blobOf(c, type, 0.92);
      const bytes = new Uint8Array(await blob.arrayBuffer());
      const img = type === 'image/png' ? await pdf.embedPng(bytes) : await pdf.embedJpg(bytes);
      pdf.addPage([wPt, hPt]).drawImage(img, { x: 0, y: 0, width: wPt, height: hPt });
    }
    return pdf.save();
  }
  const MM = 72 / 25.4;

  // ======================================================================================
  // 1. Certificates, badges and labels from a list
  // ======================================================================================
  // "Sara Ali, Class 5B" / "Sara Ali<TAB>Class 5B" -> { name, line2 }. Labels keep every part, each on its own line.
  function namesOf(text, kind) {
    return String(text || '').split(/\r?\n/).map((l) => l.trim()).filter(Boolean).slice(0, 500).map((l) => {
      const parts = l.split(/\t|\s*[,،;|]\s*/).map((x) => x.trim()).filter(Boolean);
      return kind === 'labels' ? { name: parts[0] || '', lines: parts.slice(1) } : { name: parts[0] || '', line2: parts.slice(1).join(', ') };
    }).filter((x) => x.name);
  }
  // A certificate, A4 across. d: { title, above, below, date, signs: [{ name, role }], accent, look, logo }
  function drawCert(d, person, W = 2339) {
    const H = Math.round(W * 210 / 297);
    const c = canvasOf(W, H);
    const g = c.getContext('2d');
    const u = W / 1000;
    const accent = d.accent || ACCENTS[0];
    g.fillStyle = '#fffdf8';
    g.fillRect(0, 0, W, H);
    if (d.look === 'modern') {
      g.fillStyle = accent;
      g.fillRect(0, 0, W, 90 * u);
      g.globalAlpha = 0.12;
      g.beginPath();
      g.arc(W, H, 300 * u, 0, Math.PI * 2);
      g.fill();
      g.beginPath();
      g.arc(0, H, 160 * u, 0, Math.PI * 2);
      g.fill();
      g.globalAlpha = 1;
      g.fillRect(0, H - 14 * u, W, 14 * u);
    } else {
      g.strokeStyle = accent;
      g.lineWidth = 10 * u;
      g.strokeRect(22 * u, 22 * u, W - 44 * u, H - 44 * u);
      g.lineWidth = 2 * u;
      g.strokeRect(38 * u, 38 * u, W - 76 * u, H - 76 * u);
      // Small corner marks
      g.fillStyle = accent;
      for (const [x, y] of [[38, 38], [962, 38], [38, H / u - 38], [962, H / u - 38]]) {
        g.save();
        g.translate(x * u, y * u);
        g.rotate(Math.PI / 4);
        g.fillRect(-9 * u, -9 * u, 18 * u, 18 * u);
        g.restore();
      }
    }
    const cx = W / 2;
    let y = d.look === 'modern' ? 150 * u : 120 * u;
    if (d.logo) {
      const lh = 80 * u;
      const k = Math.min(lh / d.logo.height, (220 * u) / d.logo.width);
      const lw = d.logo.width * k;
      const top = d.look === 'modern' ? 105 * u : 70 * u;
      g.drawImage(d.logo, cx - lw / 2, top, lw, d.logo.height * k);
      y = top + d.logo.height * k + 60 * u;
    }
    const title = String(d.title || '').trim();
    if (title) {
      const px = fitFont(g, title.toUpperCase(), 820 * u, 46 * u, 700, SERIF);
      centered(g, RTL.test(title) ? title : title.toUpperCase(), cx, y, { px, w: 700, fam: SERIF, c: accent });
      y += 38 * u;
    }
    if (String(d.above || '').trim()) { y += 30 * u; centered(g, d.above, cx, y, { px: fitFont(g, d.above, 780 * u, 19 * u, 400), c: '#555' }); }
    y += 80 * u;
    const npx = fitFont(g, person.name, 820 * u, 64 * u, 700, SERIF);
    centered(g, person.name, cx, y, { px: npx, w: 700, fam: SERIF, c: '#1d1d27' });
    y += 18 * u;
    g.fillStyle = accent;
    g.fillRect(cx - 260 * u, y, 520 * u, 2 * u);
    if (person.line2) { y += 34 * u; centered(g, person.line2, cx, y, { px: fitFont(g, person.line2, 700 * u, 19 * u, 600), w: 600, c: '#444' }); }
    if (String(d.below || '').trim()) {
      g.font = fontOf(18 * u);
      const lines = wrap(g, d.below, 760 * u).slice(0, 3);
      y += 44 * u;
      for (const l of lines) { centered(g, l, cx, y, { px: 18 * u, c: '#444' }); y += 27 * u; }
    }
    // Date and signatures along the bottom
    const foot = H - (d.look === 'modern' ? 90 : 105) * u;
    const slots = [];
    if (String(d.date || '').trim()) slots.push({ top: d.date, sub: t('Date') });
    for (const s of d.signs || []) if (String(s.name || '').trim()) slots.push({ top: s.name, sub: s.role || '', sign: true });
    const n = slots.length;
    slots.forEach((s, i) => {
      const x = n === 1 ? cx : 170 * u + (i * (660 * u)) / Math.max(1, n - 1);
      g.fillStyle = '#333';
      g.fillRect(x - 120 * u, foot, 240 * u, 1.5 * u);
      centered(g, s.top, x, foot - 12 * u, { px: fitFont(g, s.top, 230 * u, s.sign ? 24 * u : 18 * u, s.sign ? 400 : 600, s.sign ? SERIF : SANS), w: s.sign ? 400 : 600, fam: s.sign ? SERIF : SANS, c: '#222' });
      if (s.sub) centered(g, s.sub, x, foot + 26 * u, { px: fitFont(g, s.sub, 240 * u, 14 * u, 400), c: '#666' });
    });
    return c;
  }
  // A4 sheets of name badges (2 × 4, 90 × 55 mm) or labels (3 × 7, 63.5 × 38.1 mm). 200 dots per inch.
  const SHEETS = {
    badges: { cols: 2, rows: 4, w: 90, h: 55, left: 15, top: 38.5, gx: 0, gy: 0 },
    labels: { cols: 3, rows: 7, w: 63.5, h: 38.1, left: 7.2, top: 15.15, gx: 2.5, gy: 0 },
  };
  const DPMM = 200 / 25.4;
  // One A4 sheet with up to cols × rows people on it
  function drawSheet(kind, d, people) {
    const S = SHEETS[kind];
    const W = Math.round(210 * DPMM), H = Math.round(297 * DPMM);
    const c = canvasOf(W, H);
    const g = c.getContext('2d');
    g.fillStyle = '#fff';
    g.fillRect(0, 0, W, H);
    people.slice(0, S.cols * S.rows).forEach((person, i) => {
      const col = i % S.cols, row = Math.floor(i / S.cols);
      const x = (S.left + col * (S.w + S.gx)) * DPMM, y = (S.top + row * (S.h + S.gy)) * DPMM;
      const w = S.w * DPMM, h = S.h * DPMM;
      g.save();
      g.beginPath();
      g.rect(x, y, w, h);
      g.clip();
      if (kind === 'badges') drawBadge(g, d, person, x, y, w, h);
      else drawLabel(g, person, x, y, w, h);
      g.restore();
      // A thin grey cutting line for badges (label sheets are already cut)
      if (kind === 'badges') { g.strokeStyle = '#bbb'; g.lineWidth = 1; g.setLineDash([8, 8]); g.strokeRect(x, y, w, h); g.setLineDash([]); }
    });
    return c;
  }
  function drawBadge(g, d, person, x, y, w, h) {
    const accent = d.accent || ACCENTS[0];
    g.fillStyle = accent;
    g.fillRect(x, y, w, h * 0.26);
    const event = String(d.title || '').trim();
    let left = x + w * 0.05;
    if (d.logo) {
      const lh = h * 0.18, k = Math.min(lh / d.logo.height, (w * 0.3) / d.logo.width);
      g.drawImage(d.logo, left, y + h * 0.04, d.logo.width * k, d.logo.height * k);
      left += d.logo.width * k + w * 0.03;
    }
    if (event) {
      const maxW = x + w * 0.95 - left;
      const px = fitFont(g, event, maxW, h * 0.11, 700);
      g.fillStyle = '#fff';
      g.direction = RTL.test(event) ? 'rtl' : 'ltr';
      g.textAlign = g.direction === 'rtl' ? 'right' : 'left';
      g.font = fontOf(px, 700);
      g.fillText(event, g.direction === 'rtl' ? x + w * 0.95 : left, y + h * 0.17, maxW);
    }
    const npx = fitFont(g, person.name, w * 0.88, h * 0.2, 800);
    centered(g, person.name, x + w / 2, y + h * (person.line2 ? 0.58 : 0.65), { px: npx, w: 800, c: '#1d1d27' });
    if (person.line2) centered(g, person.line2, x + w / 2, y + h * 0.78, { px: fitFont(g, person.line2, w * 0.86, h * 0.1, 600), w: 600, c: accent });
  }
  function drawLabel(g, person, x, y, w, h) {
    const lines = [person.name, ...(person.lines || [])].slice(0, 5);
    const lh = Math.min(h * 0.2, (h * 0.8) / lines.length);
    let yy = y + (h - lh * lines.length) / 2 + lh * 0.78;
    lines.forEach((l, i) => {
      const px = fitFont(g, l, w * 0.9, lh * 0.82, i ? 400 : 700);
      centered(g, l, x + w / 2, yy, { px, w: i ? 400 : 700, c: '#111' });
      yy += lh;
    });
  }
  // One page at a time into the PDF (500 A4 pictures at once would not fit in a phone's memory)
  async function makeCerts(d, people, kind, each) {
    if (!people.length) throw mine(t('Type or paste the names first (one per line)'));
    const base = safeName(d.title, kind === 'certs' ? 'Certificates' : kind === 'badges' ? 'Badges' : 'Labels');
    await loadScript(PDFLIB);
    const { PDFDocument } = window.PDFLib;
    const doc = await PDFDocument.create();
    doc.setTitle(base);
    doc.setProducer('OmniBeam');
    doc.setCreator('OmniBeam');
    const singles = [];
    let pages = 0;
    if (kind !== 'certs') {
      const per = SHEETS[kind].cols * SHEETS[kind].rows;
      for (let i = 0; i < people.length; i += per) {
        const c = drawSheet(kind, d, people.slice(i, i + per));
        const img = await doc.embedPng(new Uint8Array(await (await blobOf(c, 'image/png')).arrayBuffer()));
        c.width = c.height = 0;
        doc.addPage([210 * MM, 297 * MM]).drawImage(img, { x: 0, y: 0, width: 210 * MM, height: 297 * MM });
        pages++;
        api?.say(t('Page {n} of {total}', { n: pages, total: Math.ceil(people.length / per) }));
      }
    } else {
      for (const p of people) {
        const c = drawCert(d, p);
        const jpg = new Uint8Array(await (await blobOf(c, 'image/jpeg', 0.92)).arrayBuffer());
        c.width = c.height = 0;
        const img = await doc.embedJpg(jpg);
        doc.addPage([297 * MM, 210 * MM]).drawImage(img, { x: 0, y: 0, width: 297 * MM, height: 210 * MM });
        pages++;
        if (each) {
          const one = await PDFDocument.create();
          one.setTitle(`${d.title} – ${p.name}`);
          one.setProducer('OmniBeam');
          one.addPage([297 * MM, 210 * MM]).drawImage(await one.embedJpg(jpg), { x: 0, y: 0, width: 297 * MM, height: 210 * MM });
          singles.push({ name: `${safeName(p.name, 'certificate')}.pdf`, blob: new Blob([await one.save()], { type: 'application/pdf' }) });
        }
        api?.say(t('Page {n} of {total}', { n: pages, total: people.length }));
      }
    }
    const f = new File([await doc.save()], `${base}.pdf`, { type: 'application/pdf' });
    f.note = `${t('{n} pages', { n: pages })} · ${size(f.size)}`;
    const files = [f];
    if (singles.length) {
      if (!window.More) await loadMore();
      const used = new Set();
      for (const x of singles) { const n0 = x.name; let n = n0, k = 2; while (used.has(n.toLowerCase())) n = n0.replace(/\.pdf$/, ` ${k++}.pdf`); used.add(n.toLowerCase()); x.name = n; }
      const z = new File([await window.More.makeZip(singles)], `${base} (one each).zip`, { type: 'application/zip' });
      z.note = `${t('{n} files', { n: singles.length })} · ${size(z.size)}`;
      files.push(z);
    }
    return files;
  }
  function mountCert(pane) {
    let accent = ACCENTS[0];
    let logo = null;
    pane.innerHTML = `<p class="muted small" data-k="about"></p>
      <div class="s19-row"><label><span data-k="lkind"></span><select data-s19="kind"><option value="certs"></option><option value="badges"></option><option value="labels"></option></select></label></div>
      <div class="s19-grid one">
        <label><span data-k="lnames"></span><textarea data-f="names" rows="5" dir="auto"></textarea></label>
      </div>
      <div class="s19-row">${btn('pick', t('Open a list (CSV or Excel)'))}<span class="small" data-k="count"></span></div>
      <div class="s19-grid" data-for="certs badges">
        <label><span data-k="ltitle"></span><input data-f="title" type="text" maxlength="100" dir="auto"></label>
        <label data-for="certs"><span data-k="ldate"></span><input data-f="date" type="text" maxlength="60" dir="auto"></label>
      </div>
      <div class="s19-grid" data-for="certs">
        <label><span data-k="labove"></span><input data-f="above" type="text" maxlength="160" dir="auto"></label>
        <label><span data-k="lbelow"></span><input data-f="below" type="text" maxlength="300" dir="auto"></label>
        <label><span data-k="ls1"></span><input data-f="s1" type="text" maxlength="100" dir="auto"></label>
        <label><span data-k="ls2"></span><input data-f="s2" type="text" maxlength="100" dir="auto"></label>
      </div>
      <div class="s19-row" data-for="certs badges">${btn('logo', t('Add a logo'))}${btn('nologo', '✕')}<span class="small" data-k="logo"></span>
        <label data-for="certs"><span data-k="llook"></span><select data-s19="look"><option value="classic"></option><option value="modern"></option></select></label>${swatches(ACCENTS)}</div>
      <div class="s19-row" data-for="certs"><label><input type="checkbox" data-s19="each"> <span data-k="each"></span></label></div>
      <canvas class="s19-view" width="1" height="1" aria-hidden="true"></canvas>
      <div class="s19-row">${btn('go', t('Make the PDF'), 'btn')}</div>`;
    $('[data-k=about]', pane).textContent = t('One design, many names: certificates, name badges or address labels from a list, ready to print in one PDF. Type the names one per line (add a second line after a comma), or open a CSV or Excel file.');
    const L = { lkind: 'Make', lnames: 'Names, one per line (after a comma: a second line, like a class or a role)', ltitle: 'Title (or the event name on badges)', ldate: 'Date',
      labove: 'Words above the name', lbelow: 'Words below the name', ls1: 'Signature 1 (name, role)', ls2: 'Signature 2 (name, role)', llook: 'Look', each: 'Also one PDF per person (in a ZIP)' };
    for (const [k, v] of Object.entries(L)) $(`[data-k=${k}]`, pane).textContent = t(v);
    const kind = $('[data-s19=kind]', pane);
    ['Certificates (A4)', 'Name badges (8 on A4)', 'Address labels (21 on A4)'].forEach((s, i) => { kind.options[i].textContent = t(s); });
    const look = $('[data-s19=look]', pane);
    look.options[0].textContent = t('Classic frame');
    look.options[1].textContent = t('Modern');
    $('[data-s19=nologo]', pane).setAttribute('aria-label', t('Remove the logo'));
    for (const b of pane.querySelectorAll('[data-s19=col]')) b.setAttribute('aria-label', t('Colour'));
    const f = (k) => $(`[data-f=${k}]`, pane);
    f('title').value = t('Certificate of Achievement');
    f('above').value = t('This certificate is proudly presented to');
    f('date').value = new Date().toLocaleDateString([], { year: 'numeric', month: 'long', day: 'numeric' });
    const signOf = (s) => { const [name, ...role] = String(s || '').split(/\s*[,،]\s*/); return { name: name || '', role: role.join(', ') }; };
    const data = () => ({ title: f('title').value, above: f('above').value, below: f('below').value, date: f('date').value, signs: [signOf(f('s1').value), signOf(f('s2').value)], accent, look: look.value, logo });
    const people = () => namesOf(f('names').value, kind.value);
    let drawn = 0;
    const view = $('.s19-view', pane);
    const preview = () => {
      cancelAnimationFrame(drawn);
      drawn = requestAnimationFrame(() => {
        const list = people();
        const first = list[0] || { name: t('Your name'), line2: '', lines: [t('Street and number'), t('City')] };
        let c;
        if (kind.value === 'certs') c = drawCert(data(), first, 1000);
        else {
          const sheet = drawSheet(kind.value, data(), list.length ? list : [first]);
          c = canvasOf(700, Math.round(700 * 297 / 210));
          c.getContext('2d').drawImage(sheet, 0, 0, c.width, c.height);
          sheet.width = sheet.height = 0;
        }
        view.width = c.width;
        view.height = c.height;
        view.getContext('2d').drawImage(c, 0, 0);
        c.width = c.height = 0;
      });
    };
    const paint = () => {
      const k = kind.value;
      for (const el of pane.querySelectorAll('[data-for]')) el.classList.toggle('s19-hide', !el.dataset.for.split(' ').includes(k));
      const n = people().length;
      $('[data-k=count]', pane).textContent = n ? t('{n} names', { n }) : '';
      $('[data-k=logo]', pane).textContent = logo ? t('Logo added') : '';
      $('[data-s19=nologo]', pane).hidden = !logo;
      for (const b of pane.querySelectorAll('[data-s19=col]')) b.setAttribute('aria-pressed', String(b.dataset.c === accent));
      $('[data-s19=go]', pane).disabled = api.busy() || !n;
      preview();
    };
    pane.addEventListener('input', paint);
    pane.addEventListener('change', paint);
    const setList = async (fs) => {
      const file = fs[0];
      if (!file) return;
      try {
        await loadScript('/super15.js?v=1');
        const sheets = await window.Super15.readTable(file);
        let rows = (sheets[0]?.rows || []).filter((r) => r.some((c) => String(c).trim()));
        // A first row like "Name, Class" is a heading: left out
        if (rows.length > 1 && /^(name|names|full name|الاسم|اسم|nom|nombre|name\b)/i.test(String(rows[0][0]).trim())) rows = rows.slice(1);
        f('names').value = rows.map((r) => r.map((c) => String(c).trim()).filter(Boolean).join(', ')).join('\n');
        paint();
      } catch (err) { console.warn('cert list', err); api.say(t('This file could not be opened.')); }
    };
    on(pane, {
      pick: () => api.pick('.csv,.txt,.tsv,.xlsx,text/csv,text/plain,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', setList),
      logo: () => api.pick('image/*', async (fs) => { const p = fs.find(isPic); if (p) { try { logo = await bitmapOf(p); } catch { api.say(t('This picture could not be opened.')); } paint(); } }),
      nologo: () => { logo = null; paint(); },
      col: (b) => { accent = b.dataset.c; paint(); },
      go: () => job('ftcert', async () => {
        const files = await makeCerts(data(), people(), kind.value, kind.value === 'certs' && $('[data-s19=each]', pane).checked);
        return { files, say: t('Done: {name}', { name: files[0].name }) };
      }),
    });
    return { paint, set: setList, data, people };
  }

  // ======================================================================================
  // 2. YouTube thumbnail
  // ======================================================================================
  const TW = 1280, TH = 720;
  const GRADS = [['#ff3d3d', '#7a0000'], ['#ffb800', '#ff4d00'], ['#00c2ff', '#0037a8'], ['#13d67a', '#006b4e'], ['#a855f7', '#2e1065'], ['#222', '#000']];
  const LOOKS = { yw: ['#fff', '#ffe600'], wy: ['#ffe600', '#fff'], wr: ['#fff', '#ff3b3b'], bw: ['#111', '#e00'] };
  // Words with *stars* -> [{ text, hi }]
  const partsOf = (line) => String(line).split(/(\*[^*]+\*)/).filter(Boolean).map((p) => (/^\*[^*]+\*$/.test(p) ? { text: p.slice(1, -1), hi: true } : { text: p, hi: false }));
  // d: { bg (bitmap), grad, dim, person: { bmp, alpha (Float32Array) }, side ('right'|'left'), text, look, tag, zoom }
  function drawThumb(d, W = TW) {
    const k = W / TW;
    const H = Math.round(TH * k);
    const c = canvasOf(W, H);
    const g = c.getContext('2d');
    const [c1, c2] = GRADS[d.grad || 0] || GRADS[0];
    const gr = g.createLinearGradient(0, 0, W, H);
    gr.addColorStop(0, c1);
    gr.addColorStop(1, c2);
    g.fillStyle = gr;
    g.fillRect(0, 0, W, H);
    if (d.bg) {
      const s = Math.max(W / d.bg.width, H / d.bg.height);
      g.drawImage(d.bg, (W - d.bg.width * s) / 2, (H - d.bg.height * s) / 2, d.bg.width * s, d.bg.height * s);
      g.fillStyle = `rgba(0,0,0,${(d.dim ?? 30) / 100})`;
      g.fillRect(0, 0, W, H);
    }
    const side = d.side === 'left' ? 'left' : 'right';
    let textX = 60 * k, textW = W - 120 * k;
    if (d.person?.cut) {
      const p = d.person.cut;
      const zoom = (d.zoom || 100) / 100;
      const h = H * 0.98 * zoom;
      const w = (p.width / p.height) * h;
      const x = side === 'right' ? W - w * 0.92 : -w * 0.08;
      const y = H - h + 10 * k;
      // White edge + soft shadow behind the person
      const edge = canvasOf(Math.ceil(w), Math.ceil(h));
      const eg = edge.getContext('2d');
      eg.drawImage(p, 0, 0, w, h);
      eg.globalCompositeOperation = 'source-in';
      eg.fillStyle = '#fff';
      eg.fillRect(0, 0, w, h);
      g.save();
      g.shadowColor = 'rgba(0,0,0,.55)';
      g.shadowBlur = 30 * k;
      const r = 9 * k;
      for (let a = 0; a < 16; a++) g.drawImage(edge, x + Math.cos((a / 16) * Math.PI * 2) * r, y + Math.sin((a / 16) * Math.PI * 2) * r, w, h);
      g.restore();
      g.drawImage(p, x, y, w, h);
      edge.width = edge.height = 0;
      textW = W - w * 0.78 - 90 * k;
      if (side === 'left') textX = W - 60 * k - textW;
    }
    // The words: as big as fits, up to 3 lines, thick black edge
    const lines = String(d.text || '').split(/\r?\n/).map((l) => l.trim()).filter(Boolean).slice(0, 3);
    if (lines.length) {
      const [main, hi] = LOOKS[d.look] || LOOKS.yw;
      const plain = (l) => partsOf(l).map((p) => p.text).join('');
      let px = (H * 0.8) / lines.length / 1.05;
      const measure = () => Math.max(...lines.map((l) => { g.font = fontOf(px, 900); return g.measureText(plain(l).toUpperCase()).width; }));
      while (px > 20 && measure() > textW) px *= 0.95;
      px = Math.min(px, 170 * k);
      const lh = px * 1.05;
      let y = (H - lh * lines.length) / 2 + px * 0.82;
      for (const l of lines) {
        g.font = fontOf(px, 900);
        const parts = partsOf(l).map((p) => ({ ...p, text: RTL.test(p.text) ? p.text : p.text.toUpperCase() }));
        const rtl = RTL.test(plain(l));
        g.direction = rtl ? 'rtl' : 'ltr';
        g.textAlign = 'left';
        g.textBaseline = 'alphabetic';
        const full = parts.reduce((s, p) => s + g.measureText(p.text).width, 0);
        let x = side === 'right' || !d.person?.cut ? textX : textX + textW - full;
        if (!d.person?.cut) x = (W - full) / 2;
        const order = rtl ? [...parts].reverse() : parts;
        g.direction = 'ltr';
        for (const p of order) {
          g.direction = RTL.test(p.text) ? 'rtl' : 'ltr';
          g.textAlign = g.direction === 'rtl' ? 'right' : 'left';
          const pw = g.measureText(p.text).width;
          const at = g.direction === 'rtl' ? x + pw : x;
          g.lineJoin = 'round';
          g.lineWidth = Math.max(6, px * 0.16);
          g.strokeStyle = d.look === 'bw' ? '#fff' : '#000';
          g.shadowColor = 'rgba(0,0,0,.5)';
          g.shadowBlur = px * 0.12;
          g.shadowOffsetY = px * 0.05;
          g.strokeText(p.text, at, y);
          g.shadowColor = 'transparent';
          g.fillStyle = p.hi ? hi : main;
          g.fillText(p.text, at, y);
          x += pw;
        }
        y += lh;
      }
    }
    // A small label in a corner ("NEW", "PART 2")
    const tag = String(d.tag || '').trim().slice(0, 24);
    if (tag) {
      const px = 44 * k;
      g.font = fontOf(px, 900);
      g.direction = RTL.test(tag) ? 'rtl' : 'ltr';
      g.textAlign = 'center';
      const tw = g.measureText(tag.toUpperCase()).width + 40 * k;
      const tx = side === 'right' ? 30 * k : W - 30 * k - tw, ty = 30 * k;
      g.fillStyle = '#e00';
      g.beginPath();
      g.roundRect ? g.roundRect(tx, ty, tw, px * 1.5, 12 * k) : g.rect(tx, ty, tw, px * 1.5);
      g.fill();
      g.fillStyle = '#fff';
      g.fillText(RTL.test(tag) ? tag : tag.toUpperCase(), tx + tw / 2, ty + px * 1.12);
    }
    return c;
  }
  // The person cut out of their photo: a canvas with see-through around them, trimmed to them
  async function cutPerson(file) {
    const bmp = await bitmapOf(file);
    const s = Math.min(1, 1600 / Math.max(bmp.width, bmp.height));
    const W = Math.round(bmp.width * s), H = Math.round(bmp.height * s);
    const src = canvasOf(W, H);
    src.getContext('2d').drawImage(bmp, 0, 0, W, H);
    await window.loadSuper8();
    const alpha = await window.Super8.cutOut(src);
    const g = src.getContext('2d');
    const img = g.getImageData(0, 0, W, H);
    let x0 = W, y0 = H, x1 = 0, y1 = 0;
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      const a = alpha[y * W + x];
      img.data[(y * W + x) * 4 + 3] = Math.round(Math.min(1, Math.max(0, a)) * 255);
      if (a > 0.5) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
    }
    if (x1 <= x0 || y1 <= y0) throw mine(t('No person or main thing was found in this photo.'));
    g.putImageData(img, 0, 0);
    const out = canvasOf(x1 - x0 + 1, y1 - y0 + 1);
    out.getContext('2d').drawImage(src, -x0, -y0);
    src.width = src.height = 0;
    return out;
  }
  async function thumbFile(d) {
    const c = drawThumb(d);
    let q = 0.92, blob = await blobOf(c, 'image/jpeg', q);
    while (blob.size > 2e6 && q > 0.5) { q -= 0.08; blob = await blobOf(c, 'image/jpeg', q); }
    c.width = c.height = 0;
    const f = new File([blob], `${safeName(String(d.text || '').replace(/\*/g, '').split('\n')[0], 'thumbnail')} thumbnail.jpg`, { type: 'image/jpeg' });
    f.note = `1280 × 720 · ${size(f.size)}`;
    return f;
  }
  function mountThumb(pane) {
    const d = { bg: null, grad: 0, dim: 30, person: null, side: 'right', text: '', look: 'yw', tag: '', zoom: 100 };
    pane.innerHTML = `<p class="muted small" data-k="about"></p>
      <div class="s19-grid one"><label><span data-k="ltext"></span><textarea data-f="text" rows="2" dir="auto" maxlength="120"></textarea></label></div>
      <div class="s19-row">${btn('pick', t('Background photo'))}${btn('nobg', '✕')}${btn('person', t('Add a person (cut out)'))}${btn('noperson', '✕')}</div>
      <div class="s19-row"><span data-k="lgrad"></span>${`<span class="s19-sw" role="group">${GRADS.map((p, i) => `<button type="button" data-s19="grad" data-i="${i}" style="background:linear-gradient(135deg,${p[0]},${p[1]})"></button>`).join('')}</span>`}</div>
      <div class="s19-row">
        <label><span data-k="llook"></span><select data-s19="look"><option value="yw"></option><option value="wy"></option><option value="wr"></option><option value="bw"></option></select></label>
        <label><span data-k="lside"></span><select data-s19="side"><option value="right"></option><option value="left"></option></select></label>
        <label><span data-k="ltag"></span><input data-f="tag" type="text" maxlength="24" dir="auto" style="width:9em"></label>
      </div>
      <div class="s19-row" data-k2="dimrow"><span data-k="ldim"></span><input type="range" data-f="dim" min="0" max="80" value="30"></div>
      <div class="s19-row" data-k2="zoomrow"><span data-k="lzoom"></span><input type="range" data-f="zoom" min="60" max="140" value="100"></div>
      <canvas class="s19-view" width="1" height="1" aria-hidden="true"></canvas>
      <div class="s19-row">${btn('go', t('Save the thumbnail'), 'btn')}</div>`;
    $('[data-k=about]', pane).textContent = t('A YouTube thumbnail (1280 × 720) with big bold words, a photo or colour behind, and you cut out of your photo in front with a white edge. Put *stars* around words for a second colour. Saved under YouTube\'s 2 MB.');
    const L = { ltext: 'The words (up to 3 lines)', lgrad: 'Colour', llook: 'Words', lside: 'Person on the', ltag: 'Corner label', ldim: 'Darken the photo', lzoom: 'Person size' };
    for (const [k, v] of Object.entries(L)) $(`[data-k=${k}]`, pane).textContent = t(v);
    const look = $('[data-s19=look]', pane);
    ['White and yellow', 'Yellow and white', 'White and red', 'Black on light'].forEach((s, i) => { look.options[i].textContent = t(s); });
    const side = $('[data-s19=side]', pane);
    side.options[0].textContent = t('Right');
    side.options[1].textContent = t('Left');
    for (const b of pane.querySelectorAll('[data-s19=nobg], [data-s19=noperson]')) b.setAttribute('aria-label', t('Remove'));
    for (const b of pane.querySelectorAll('[data-s19=grad]')) b.setAttribute('aria-label', t('Colour'));
    const f = (k) => $(`[data-f=${k}]`, pane);
    const view = $('.s19-view', pane);
    let raf = 0;
    const read = () => Object.assign(d, { text: f('text').value, tag: f('tag').value, dim: Number(f('dim').value), zoom: Number(f('zoom').value), look: look.value, side: side.value });
    const paint = () => {
      read();
      $('[data-s19=nobg]', pane).hidden = !d.bg;
      $('[data-s19=noperson]', pane).hidden = !d.person;
      $('[data-k2=dimrow]', pane).hidden = !d.bg;
      $('[data-k2=zoomrow]', pane).hidden = !d.person;
      for (const b of pane.querySelectorAll('[data-s19=grad]')) b.setAttribute('aria-pressed', String(Number(b.dataset.i) === d.grad));
      $('[data-s19=go]', pane).disabled = api.busy() || (!d.text.trim() && !d.person && !d.bg);
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(() => {
        const c = drawThumb(d, 640);
        view.width = c.width;
        view.height = c.height;
        view.getContext('2d').drawImage(c, 0, 0);
        c.width = c.height = 0;
      });
    };
    pane.addEventListener('input', paint);
    pane.addEventListener('change', paint);
    const setBg = async (fs) => { const p = fs.find(isPic); if (!p) return; try { d.bg = await bitmapOf(p); } catch { api.say(t('This picture could not be opened.')); } paint(); };
    on(pane, {
      pick: () => api.pick('image/*', setBg),
      nobg: () => { d.bg = null; paint(); },
      person: () => api.pick('image/*', async (fs) => {
        const p = fs.find(isPic);
        if (!p) return;
        api.say(t('Cutting out the person…'));
        try { d.person = { cut: await cutPerson(p) }; api.say(''); } catch (err) { console.warn('thumb cut', err); api.say(err.mine ? err.message : t('Something went wrong. Try again.')); }
        paint();
      }),
      noperson: () => { d.person = null; paint(); },
      grad: (b) => { d.grad = Number(b.dataset.i); paint(); },
      go: () => job('ftthumb', async () => {
        const file = await thumbFile(read());
        return { files: [file], say: t('Done: {name}', { name: file.name }) };
      }),
    });
    return { paint, set: setBg, data: () => read(), setPerson: (canvas) => { d.person = { cut: canvas }; paint(); } };
  }

  // ======================================================================================
  // 3. Invitation card
  // ======================================================================================
  // Each occasion: colours, letters and the drawing around the words
  const OCCASIONS = {
    wedding: { head: 'Together with their families', bg: ['#fbf7ef', '#f1e7d6'], ink: '#4a3b2a', accent: '#b08d3c', fam: SERIF },
    birthday: { head: 'You are invited to a birthday party', bg: ['#fff4f8', '#e8f3ff'], ink: '#2b2d42', accent: '#ef476f', fam: SANS },
    eid: { head: 'Eid Mubarak', bg: ['#0b2545', '#13315c'], ink: '#fdf6e3', accent: '#e9c46a', fam: SERIF },
    party: { head: 'You are invited', bg: ['#1a1033', '#3b1f6b'], ink: '#ffffff', accent: '#ffd166', fam: SANS },
    baby: { head: 'Baby shower', bg: ['#eef7ff', '#fff0f6'], ink: '#35506b', accent: '#7fb3e0', fam: SANS },
    graduation: { head: 'Graduation party', bg: ['#0f1c3f', '#1e3a8a'], ink: '#ffffff', accent: '#f5c542', fam: SERIF },
  };
  const INVITE_SIZES = { portrait: [1080, 1350], story: [1080, 1920], square: [1080, 1080] };
  // The same "random" dots every time for the same card
  const seeded = (n) => { let s = n >>> 0; return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; }; };
  function decorate(g, kind, W, H, o) {
    const rnd = seeded(W * 7 + H);
    const A = o.accent;
    g.save();
    if (kind === 'wedding') {
      g.strokeStyle = A;
      g.lineWidth = W * 0.004;
      g.strokeRect(W * 0.04, W * 0.04, W - W * 0.08, H - W * 0.08);
      g.lineWidth = W * 0.0015;
      g.strokeRect(W * 0.055, W * 0.055, W - W * 0.11, H - W * 0.11);
      // Leaf sprigs in two corners
      for (const [cx, cy, rot] of [[W * 0.06, W * 0.06, 0], [W * 0.94, H - W * 0.06, Math.PI]]) {
        g.save();
        g.translate(cx, cy);
        g.rotate(rot);
        g.fillStyle = A;
        g.globalAlpha = 0.55;
        for (let i = 0; i < 9; i++) {
          const a = (i / 9) * (Math.PI / 2);
          const r = W * (0.06 + i * 0.018);
          g.save();
          g.translate(Math.cos(a) * r * 0.55, Math.sin(a) * r * 0.55);
          g.rotate(a + Math.PI / 4);
          g.beginPath();
          g.ellipse(0, 0, W * 0.028, W * 0.011, 0, 0, Math.PI * 2);
          g.fill();
          g.restore();
        }
        g.restore();
      }
    } else if (kind === 'birthday' || kind === 'party') {
      // Balloons (birthday) or streamers (party) and confetti
      if (kind === 'birthday') {
        const cols = ['#ef476f', '#ffd166', '#06d6a0', '#118ab2', '#a06cd5'];
        for (const [x, y, r, i] of [[0.12, 0.13, 0.075, 0], [0.24, 0.08, 0.06, 1], [0.86, 0.12, 0.078, 2], [0.75, 0.07, 0.058, 3], [0.93, 0.24, 0.05, 4]]) {
          g.fillStyle = cols[i];
          g.beginPath();
          g.ellipse(x * W, y * H, r * W, r * W * 1.22, 0, 0, Math.PI * 2);
          g.fill();
          g.strokeStyle = 'rgba(0,0,0,.25)';
          g.lineWidth = 2;
          g.beginPath();
          g.moveTo(x * W, y * H + r * W * 1.22);
          g.quadraticCurveTo(x * W + r * W * 0.5, y * H + r * W * 2.2, x * W, y * H + r * W * 3.2);
          g.stroke();
          g.fillStyle = 'rgba(255,255,255,.45)';
          g.beginPath();
          g.ellipse(x * W - r * W * 0.35, y * H - r * W * 0.45, r * W * 0.18, r * W * 0.3, -0.5, 0, Math.PI * 2);
          g.fill();
        }
      }
      const cols = kind === 'party' ? ['#ffd166', '#ef476f', '#06d6a0', '#4cc9f0', '#f72585'] : ['#ef476f', '#ffd166', '#06d6a0', '#118ab2'];
      for (let i = 0; i < 90; i++) {
        const x = rnd() * W, y = rnd() * H;
        const inMiddle = x > W * 0.15 && x < W * 0.85 && y > H * 0.22 && y < H * 0.86;
        if (inMiddle && rnd() < 0.9) continue;
        g.fillStyle = cols[i % cols.length];
        g.save();
        g.translate(x, y);
        g.rotate(rnd() * Math.PI);
        if (i % 3) g.fillRect(-W * 0.008, -W * 0.004, W * 0.016, W * 0.008);
        else { g.beginPath(); g.arc(0, 0, W * 0.006, 0, Math.PI * 2); g.fill(); }
        g.restore();
      }
    } else if (kind === 'eid') {
      // A crescent moon, stars and hanging lanterns
      const mx = W * 0.8, my = H * 0.12, mr = W * 0.09;
      g.fillStyle = A;
      g.beginPath();
      g.arc(mx, my, mr, 0, Math.PI * 2);
      g.fill();
      g.globalCompositeOperation = 'destination-out';
      g.beginPath();
      g.arc(mx + mr * 0.42, my - mr * 0.18, mr * 0.88, 0, Math.PI * 2);
      g.fill();
      g.globalCompositeOperation = 'source-over';
      const star = (x, y, r) => {
        g.beginPath();
        for (let i = 0; i < 10; i++) { const a = (i / 10) * Math.PI * 2 - Math.PI / 2; const rr = i % 2 ? r * 0.45 : r; g.lineTo(x + Math.cos(a) * rr, y + Math.sin(a) * rr); }
        g.closePath();
        g.fill();
      };
      for (let i = 0; i < 26; i++) { const x = rnd() * W, y = rnd() * H * 0.3; g.globalAlpha = 0.4 + rnd() * 0.6; star(x, y, W * (0.004 + rnd() * 0.01)); }
      g.globalAlpha = 1;
      for (const [x, len] of [[0.12, 0.16], [0.22, 0.1], [0.32, 0.2]]) {
        g.strokeStyle = A;
        g.lineWidth = 2;
        g.beginPath();
        g.moveTo(x * W, 0);
        g.lineTo(x * W, len * H);
        g.stroke();
        const lw = W * 0.045, lh = W * 0.075, ly = len * H;
        g.fillStyle = A;
        g.beginPath();
        g.moveTo(x * W - lw * 0.3, ly);
        g.lineTo(x * W + lw * 0.3, ly);
        g.lineTo(x * W + lw / 2, ly + lh * 0.3);
        g.lineTo(x * W + lw * 0.35, ly + lh);
        g.lineTo(x * W - lw * 0.35, ly + lh);
        g.lineTo(x * W - lw / 2, ly + lh * 0.3);
        g.closePath();
        g.fill();
        g.fillStyle = 'rgba(255,240,200,.85)';
        g.fillRect(x * W - lw * 0.18, ly + lh * 0.35, lw * 0.36, lh * 0.45);
      }
      g.strokeStyle = A;
      g.lineWidth = W * 0.003;
      g.strokeRect(W * 0.04, W * 0.04, W - W * 0.08, H - W * 0.08);
    } else if (kind === 'baby') {
      g.fillStyle = 'rgba(255,255,255,.9)';
      for (const [x, y, s] of [[0.15, 0.1, 1], [0.82, 0.16, 0.8], [0.88, 0.88, 1.1], [0.1, 0.9, 0.7]]) {
        const r = W * 0.05 * s;
        g.beginPath();
        g.arc(x * W, y * H, r, 0, Math.PI * 2);
        g.arc(x * W + r, y * H - r * 0.4, r * 1.1, 0, Math.PI * 2);
        g.arc(x * W + r * 2, y * H, r * 0.9, 0, Math.PI * 2);
        g.fill();
      }
      g.fillStyle = A;
      for (let i = 0; i < 30; i++) { const x = rnd() * W, y = rnd() * H; if (y > H * 0.2 && y < H * 0.82 && x > W * 0.12 && x < W * 0.88) continue; g.beginPath(); g.arc(x, y, W * 0.005, 0, Math.PI * 2); g.fill(); }
    } else if (kind === 'graduation') {
      // A cap at the top and gold lines
      const cx = W / 2, cy = H * 0.1, s = W * 0.1;
      g.fillStyle = '#111';
      g.beginPath();
      g.moveTo(cx, cy - s * 0.45);
      g.lineTo(cx + s, cy);
      g.lineTo(cx, cy + s * 0.45);
      g.lineTo(cx - s, cy);
      g.closePath();
      g.fill();
      g.fillRect(cx - s * 0.55, cy + s * 0.1, s * 1.1, s * 0.45);
      g.strokeStyle = A;
      g.lineWidth = W * 0.006;
      g.beginPath();
      g.moveTo(cx, cy);
      g.lineTo(cx + s * 0.8, cy + s * 0.2);
      g.lineTo(cx + s * 0.8, cy + s * 0.75);
      g.stroke();
      g.lineWidth = W * 0.003;
      g.strokeRect(W * 0.04, W * 0.04, W - W * 0.08, H - W * 0.08);
    }
    g.restore();
  }
  // d: { kind, head, names, msg, when, where, photo (bitmap), qr, qrText, size }
  async function drawInvite(d, scale = 1) {
    const [W0, H0] = INVITE_SIZES[d.size] || INVITE_SIZES.portrait;
    const W = Math.round(W0 * scale), H = Math.round(H0 * scale);
    const o = OCCASIONS[d.kind] || OCCASIONS.wedding;
    const c = canvasOf(W, H);
    const g = c.getContext('2d');
    const gr = g.createLinearGradient(0, 0, 0, H);
    gr.addColorStop(0, o.bg[0]);
    gr.addColorStop(1, o.bg[1]);
    g.fillStyle = gr;
    g.fillRect(0, 0, W, H);
    decorate(g, d.kind, W, H, o);
    const u = W / 1000;
    const maxW = W * 0.78;
    // Lay the parts out top to bottom, then centre the whole block in the card
    const blocks = [];
    if (d.photo) blocks.push({ h: 230 * u, draw: (y) => {
      const r = 105 * u, cx = W / 2, cy = y + 115 * u;
      g.save();
      g.beginPath();
      g.arc(cx, cy, r, 0, Math.PI * 2);
      g.clip();
      const s = Math.max((2 * r) / d.photo.width, (2 * r) / d.photo.height);
      g.drawImage(d.photo, cx - (d.photo.width * s) / 2, cy - (d.photo.height * s) / 2, d.photo.width * s, d.photo.height * s);
      g.restore();
      g.strokeStyle = o.accent;
      g.lineWidth = 6 * u;
      g.beginPath();
      g.arc(cx, cy, r + 4 * u, 0, Math.PI * 2);
      g.stroke();
    } });
    const text = (s, px, w, col, fam, gap = 0.5) => {
      g.font = fontOf(px, w, fam);
      const lines = wrap(g, s, maxW).slice(0, 4);
      return { h: lines.length * px * 1.25 + px * gap, draw: (y) => { lines.forEach((l, i) => centered(g, l, W / 2, y + px + i * px * 1.25, { px: fitFont(g, l, maxW, px, w, fam), w, fam, c: col })); } };
    };
    if (String(d.head || '').trim()) blocks.push(text(d.head, 34 * u, 500, o.ink, o.fam, 0.6));
    if (String(d.names || '').trim()) blocks.push(text(d.names, 78 * u, 700, o.accent, o.fam, 0.6));
    if (String(d.msg || '').trim()) blocks.push(text(d.msg, 30 * u, 400, o.ink, SANS, 0.8));
    if (String(d.when || '').trim()) blocks.push(text(`🗓  ${d.when}`, 32 * u, 700, o.ink, SANS, 0.4));
    if (String(d.where || '').trim()) blocks.push(text(`📍  ${d.where}`, 30 * u, 500, o.ink, SANS, 0.8));
    const qrSide = 190 * u;
    if (String(d.qr || '').trim()) blocks.push({ h: qrSide + 70 * u, draw: async (y) => {
      await drawQr(g, d.qr.trim(), W / 2 - qrSide / 2, y + 10 * u, qrSide);
      if (d.qrText) centered(g, d.qrText, W / 2, y + qrSide + 52 * u, { px: fitFont(g, d.qrText, maxW, 26 * u, 600), w: 600, c: o.ink });
    } });
    const total = blocks.reduce((s, b) => s + b.h, 0);
    const room = H - 2 * 110 * u;
    const k = total > room ? room / total : 1;
    let y = (H - total * k) / 2;
    for (const b of blocks) {
      g.save();
      if (k < 1) { g.translate(W / 2, y); g.scale(k, k); g.translate(-W / 2, -y); }
      await b.draw(y);
      g.restore();
      y += b.h * k;
    }
    return c;
  }
  async function inviteFiles(d, pdf) {
    const c = await drawInvite(d);
    const blob = await blobOf(c, 'image/png');
    const base = safeName(d.names, 'invitation');
    const png = new File([blob], `${base} invitation.png`, { type: 'image/png' });
    png.note = `${c.width} × ${c.height} · ${size(png.size)}`;
    const files = [png];
    if (pdf) {
      // A5 page (148 × 210 mm), the card as large as fits, centred on white
      const pw = 148 * MM, ph = 210 * MM;
      await loadScript(PDFLIB);
      const { PDFDocument } = window.PDFLib;
      const doc = await PDFDocument.create();
      doc.setTitle(base);
      doc.setProducer('OmniBeam');
      const jpg = await blobOf(c, 'image/jpeg', 0.94);
      const img = await doc.embedJpg(new Uint8Array(await jpg.arrayBuffer()));
      const k = Math.min(pw / c.width, ph / c.height);
      doc.addPage([pw, ph]).drawImage(img, { x: (pw - c.width * k) / 2, y: (ph - c.height * k) / 2, width: c.width * k, height: c.height * k });
      const f = new File([await doc.save()], `${base} invitation (A5).pdf`, { type: 'application/pdf' });
      f.note = `A5 · ${size(f.size)}`;
      files.push(f);
    }
    c.width = c.height = 0;
    return files;
  }
  function mountInvite(pane) {
    const d = { kind: 'wedding', head: '', names: '', msg: '', when: '', where: '', photo: null, qr: '', qrText: '', size: 'portrait' };
    pane.innerHTML = `<p class="muted small" data-k="about"></p>
      <div class="s19-row"><label><span data-k="lkind"></span><select data-s19="kind"><option value="wedding"></option><option value="birthday"></option><option value="eid"></option><option value="party"></option><option value="baby"></option><option value="graduation"></option></select></label>
        <label><span data-k="lsize"></span><select data-s19="size"><option value="portrait"></option><option value="story"></option><option value="square"></option></select></label></div>
      <div class="s19-grid">
        <label><span data-k="lhead"></span><input data-f="head" type="text" maxlength="120" dir="auto"></label>
        <label><span data-k="lnames"></span><input data-f="names" type="text" maxlength="120" dir="auto"></label>
        <label><span data-k="lwhen"></span><input data-f="when" type="text" maxlength="120" dir="auto"></label>
        <label><span data-k="lwhere"></span><input data-f="where" type="text" maxlength="200" dir="auto"></label>
      </div>
      <div class="s19-grid one"><label><span data-k="lmsg"></span><textarea data-f="msg" rows="2" maxlength="400" dir="auto"></textarea></label></div>
      <div class="s19-grid">
        <label><span data-k="lqr"></span><input data-f="qr" type="url" maxlength="600" dir="ltr" placeholder="https://"></label>
        <label><span data-k="lqrtext"></span><input data-f="qrText" type="text" maxlength="80" dir="auto"></label>
      </div>
      <div class="s19-row">${btn('form', t('Use my sign-up or RSVP form'))}${btn('pick', t('Add a photo'))}${btn('nophoto', '✕')}
        <label><input type="checkbox" data-s19="pdf" checked> <span data-k="pdf"></span></label></div>
      <canvas class="s19-view tall" width="1" height="1" aria-hidden="true"></canvas>
      <div class="s19-row">${btn('go', t('Save the invitation'), 'btn')}</div>`;
    $('[data-k=about]', pane).textContent = t('A beautiful invitation card for a wedding, birthday, Eid, party, baby shower or graduation, with the names, when and where, a photo, and a QR code people scan to reply. Saved as a picture to send on WhatsApp and as a PDF to print.');
    const L = { lkind: 'For', lsize: 'Shape', lhead: 'Top line', lnames: 'Names (or who it is for)', lwhen: 'When', lwhere: 'Where', lmsg: 'Message', lqr: 'QR code link (if you like)', lqrtext: 'Words under the QR code', pdf: 'Also an A5 PDF to print' };
    for (const [k, v] of Object.entries(L)) $(`[data-k=${k}]`, pane).textContent = t(v);
    const kind = $('[data-s19=kind]', pane);
    ['Wedding', 'Birthday', 'Eid', 'Party', 'Baby shower', 'Graduation'].forEach((s, i) => { kind.options[i].textContent = t(s); });
    const sz = $('[data-s19=size]', pane);
    ['Portrait 4:5 (Instagram)', 'Story', 'Square'].forEach((s, i) => { sz.options[i].textContent = t(s); });
    $('[data-s19=nophoto]', pane).setAttribute('aria-label', t('Remove the photo'));
    const f = (k) => $(`[data-f=${k}]`, pane);
    let headTouched = false;
    f('head').value = t(OCCASIONS.wedding.head);
    f('qrText').value = t('Scan to reply');
    f('head').addEventListener('input', () => { headTouched = true; });
    kind.addEventListener('change', () => { if (!headTouched) f('head').value = t(OCCASIONS[kind.value].head); });
    const view = $('.s19-view', pane);
    let drawing = 0;
    const read = () => Object.assign(d, { kind: kind.value, size: sz.value, head: f('head').value, names: f('names').value, msg: f('msg').value, when: f('when').value, where: f('where').value, qr: /^https?:\/\//i.test(f('qr').value.trim()) ? f('qr').value.trim() : '', qrText: f('qrText').value });
    const paint = () => {
      read();
      $('[data-s19=nophoto]', pane).hidden = !d.photo;
      let forms = [];
      try { forms = JSON.parse(localStorage.getItem('omnibeam-forms') || '[]').filter((x) => x && x.expires > Date.now()); } catch {}
      $('[data-s19=form]', pane).hidden = !forms.length;
      $('[data-s19=go]', pane).disabled = api.busy() || !(d.names.trim() || d.head.trim());
      const n = ++drawing;
      drawInvite(d, 0.4).then((c) => {
        if (n !== drawing) { c.width = c.height = 0; return; }
        view.width = c.width;
        view.height = c.height;
        view.getContext('2d').drawImage(c, 0, 0);
        c.width = c.height = 0;
      }, () => {});
    };
    pane.addEventListener('input', paint);
    pane.addEventListener('change', paint);
    const setPhoto = async (fs) => { const p = fs.find(isPic); if (!p) return; try { d.photo = await bitmapOf(p); } catch { api.say(t('This picture could not be opened.')); } paint(); };
    // From a form's "Make an invitation card" (forms.js)
    const fromForm = () => {
      const l = window.obInviteLink;
      if (!l) return;
      window.obInviteLink = null;
      f('qr').value = l.url;
      if (!f('names').value && l.title) f('names').value = l.title;
      kind.value = 'party';
      if (!headTouched) f('head').value = t(OCCASIONS.party.head);
    };
    on(pane, {
      pick: () => api.pick('image/*', setPhoto),
      nophoto: () => { d.photo = null; paint(); },
      form: () => {
        let forms = [];
        try { forms = JSON.parse(localStorage.getItem('omnibeam-forms') || '[]').filter((x) => x && x.expires > Date.now()); } catch {}
        if (!forms.length) return;
        f('qr').value = `${location.origin}/f/${forms[0].id}#${forms[0].key}`;
        api.say(t('Your newest form: {name}', { name: forms[0].title }));
        paint();
      },
      go: () => job('ftinvite', async () => {
        const files = await inviteFiles(read(), $('[data-s19=pdf]', pane).checked);
        return { files, say: t('Done: {name}', { name: files[0].name }) };
      }),
    });
    fromForm();
    return { paint: () => { fromForm(); paint(); }, set: setPhoto, data: () => read() };
  }

  // ---------- File tools panes ----------
  const MOUNTS = { cert: mountCert, thumb: mountThumb, invite: mountInvite };
  function mount(name, pane, a) {
    api = a;
    style();
    if (panes[name] || !MOUNTS[name]) { panes[name]?.paint(); return panes[name]; }
    panes[name] = MOUNTS[name](pane);
    panes[name].paint();
    return panes[name];
  }
  window.Super19 = { mount, paint: repaint, panes, namesOf, drawCert, drawSheet, makeCerts, drawThumb, thumbFile, cutPerson, partsOf, drawInvite, inviteFiles, OCCASIONS, SHEETS };
})();
