// OmniBeam: two File tools of 2026-12-27, loaded by ftools.js the first time one of their tabs is shown (and by
// super5.js for "Make a strong password" in Secret note). Everything is done in this browser: nothing is uploaded.
//   - CV maker (PDF, Create): a CV / résumé as an A4 PDF from a short form (photo, name, job title, contact, about
//     me, jobs, studies, skills, languages), in two looks (a coloured side bar, or simple) and five colours. Drawn by
//     the browser, so Arabic and every other writing comes out right (right to left when the CV is written so);
//     more pages when it is long. What was typed is kept on this device for next time.
//   - Password maker (Files, Pack and protect): strong passwords from the browser's secure random numbers (random
//     letters, numbers and symbols, or easy to say), how strong it is, Copy, and "Send as a secret note" (a link
//     that can be read once, super5.js). Passwords are not kept.
// Uses app.js's helpers ($, t, toast, escapeHtml, formatSize, loadScript, loadSuper5, wsSend) directly.
'use strict';
(function () {
  const PDFLIB = '/pdf-lib.js?v=1.17.1';
  const CV_KEY = 'omnibeam-cv';
  const RTL = /[\u0590-\u08ff\ufb1d-\ufdff\ufe70-\ufeff]/;
  const ACCENTS = ['#2f4a7a', '#5248e8', '#0f766e', '#b4235a', '#3a3a44'];
  const stat = (kind) => { try { wsSend({ type: 'stat', kind }); } catch {} };
  const esc = (s) => escapeHtml(String(s));
  const size = (n) => (typeof formatSize === 'function' ? formatSize(n) : `${Math.round(n / 1024)} KB`);
  const canvasOf = (w, h) => Object.assign(document.createElement('canvas'), { width: w, height: h });
  const blobOf = (c, type = 'image/png', q) => new Promise((r) => c.toBlob(r, type, q));
  const isPic = (f) => /^image\//.test(f.type) || /\.(jpe?g|png|webp|gif|bmp|avif)$/i.test(f.name);
  const mine = (msg) => Object.assign(new Error(msg), { mine: 1 });
  let api = null;

  const STYLE = `
.s17-row { display: flex; gap: 8px; flex-wrap: wrap; align-items: center; margin: 8px 0; }
.s17-row label { display: flex; gap: 6px; align-items: center; }
.s17-row select { padding: 8px 10px; border-radius: 10px; border: 1px solid rgba(127,127,127,.35); background: transparent; color: inherit; font: inherit; }
.s17-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; margin: 8px 0; }
.s17-grid.one { grid-template-columns: 1fr; }
.s17-grid label { display: flex; flex-direction: column; gap: 4px; font-size: 13px; }
.s17-grid textarea, .s17-grid input, .s17-block input, .s17-block textarea { padding: 8px 10px; border-radius: 10px; border: 1px solid rgba(127,127,127,.35); background: transparent; color: inherit; font: inherit; min-width: 0; resize: vertical; box-sizing: border-box; width: 100%; }
.s17-h { margin: 14px 0 4px; font-size: 14px; }
.s17-block { position: relative; display: grid; grid-template-columns: 1fr 1fr; gap: 6px; padding: 10px; padding-inline-end: 40px; border-radius: 12px; background: rgba(127,127,127,.08); margin: 6px 0; }
.s17-block .wide { grid-column: 1 / -1; }
.s17-block [data-s17=del] { position: absolute; top: 6px; inset-inline-end: 6px; border: 0; background: none; color: inherit; font-size: 18px; cursor: pointer; opacity: .7; }
.s17-sw { display: flex; gap: 6px; }
.s17-sw button { width: 30px; height: 30px; border-radius: 50%; border: 3px solid transparent; cursor: pointer; padding: 0; }
.s17-sw button[aria-pressed="true"] { border-color: rgba(127,127,127,.9); box-shadow: 0 0 0 2px #fff inset; }
.s17-pw { display: flex; gap: 8px; align-items: center; margin: 10px 0; }
.s17-pw output { flex: 1; min-width: 0; padding: 12px 14px; border-radius: 12px; background: rgba(127,127,127,.12); font: 600 19px/1.35 ui-monospace, Menlo, Consolas, monospace; overflow-wrap: anywhere; user-select: all; direction: ltr; text-align: left; }
.s17-meter { height: 8px; border-radius: 4px; background: rgba(127,127,127,.2); overflow: hidden; margin: 4px 0; }
.s17-meter i { display: block; height: 100%; width: 0; border-radius: 4px; transition: width .2s; }
.s17-checks { display: grid; grid-template-columns: 1fr 1fr; gap: 6px; margin: 8px 0; font-size: 14px; }
.s17-checks label { display: flex; gap: 6px; align-items: center; }
.s17-row input[type=range] { flex: 1; min-width: 140px; }
@media (max-width: 560px) { .s17-grid, .s17-block, .s17-checks { grid-template-columns: 1fr; } }
`;
  let styled = false;
  function style() {
    if (styled) return;
    styled = true;
    document.head.appendChild(Object.assign(document.createElement('style'), { textContent: STYLE }));
  }
  const btn = (act, label, cls = 'btn ghost') => `<button type="button" class="${cls}" data-s17="${act}">${esc(label)}</button>`;
  const on = (pane, handlers) => pane.addEventListener('click', (e) => {
    const b = e.target.closest('button[data-s17]');
    if (b && handlers[b.dataset.s17]) handlers[b.dataset.s17](b, e);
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

  // ======================================================================================
  // CV maker
  // ======================================================================================
  // d = { name, title, contact, about, jobs: [{ role, org, when, what }], study: [{ what, org, when }], skills, langs,
  //       accent, look: 'side' | 'plain', photo (ImageBitmap | null) }
  const listOf = (s) => String(s || '').split(/[,،\n]/).map((x) => x.trim()).filter(Boolean).slice(0, 30);
  const linesOf = (s, max = 12) => String(s || '').split(/\r?\n/).map((x) => x.trim()).filter(Boolean).slice(0, max);
  function drawCv(d, W = 1654) {
    const H = Math.round(W * 297 / 210);
    const u = W / 1000;
    const rtl = [d.name, d.about, d.title].some((s) => RTL.test(s || '')) || document.documentElement.dir === 'rtl';
    const accent = /^#[0-9a-f]{6}$/i.test(d.accent || '') ? d.accent : ACCENTS[0];
    const side = d.look !== 'plain';
    const pages = [];
    let c, g;
    const font = (px, w = 400) => `${w} ${Math.round(px * u)}px system-ui, -apple-system, "Segoe UI", Roboto, "Noto Sans", "Noto Sans Arabic", Tahoma, Arial, sans-serif`;
    // x is measured from the start side (left, or right when right to left)
    const X = (x) => (rtl ? W - x * u : x * u);
    const A = (a) => (!rtl ? a : a === 'left' ? 'right' : a === 'right' ? 'left' : a);
    const text = (s, x, y, o = {}) => {
      g.font = font(o.px || 13, o.w || 400);
      g.fillStyle = o.c || '#1d1d27';
      g.textAlign = A(o.a || 'left');
      g.textBaseline = 'alphabetic';
      g.direction = RTL.test(String(s)) ? 'rtl' : 'ltr';
      g.fillText(String(s), X(x), y * u, o.max ? o.max * u : undefined);
    };
    // Words broken into lines no wider than `max` (in units)
    const wrap = (s, max, px, w = 400) => {
      g.font = font(px, w);
      const out = [];
      for (const para of String(s || '').split(/\r?\n/)) {
        let line = '';
        for (const word of para.split(/\s+/)) {
          if (!word) continue;
          const next = line ? line + ' ' + word : word;
          if (line && g.measureText(next).width > max * u) { out.push(line); line = word; } else line = next;
        }
        out.push(line);
      }
      while (out.length && !out[out.length - 1]) out.pop();
      return out;
    };
    const SIDE_W = side ? 330 : 0;
    const mainX = side ? SIDE_W + 50 : 70;
    const mainW = 1000 - mainX - 60;
    let y = 0;
    const newPage = () => {
      c = canvasOf(W, H);
      g = c.getContext('2d');
      g.fillStyle = '#fff';
      g.fillRect(0, 0, W, H);
      if (side) { g.fillStyle = accent; g.fillRect(rtl ? W - SIDE_W * u : 0, 0, SIDE_W * u, H); }
      else { g.fillStyle = accent; g.fillRect(0, 0, W, 12 * u); }
      pages.push(c);
      y = 70;
    };
    const room = (need) => { if (y + need > 1414 - 60) newPage(); };
    newPage();
    // ---- Side bar (first page): photo, contact, skills, languages ----
    const sideBlock = (title, list, x0, light) => {
      if (!list.length) return;
      sy += 34;
      text(title.toUpperCase(), x0, sy, { px: 12.5, w: 700, c: light ? 'rgba(255,255,255,.75)' : accent });
      sy += 8;
      g.fillStyle = light ? 'rgba(255,255,255,.35)' : accent;
      g.fillRect(rtl ? W - (x0 + 40) * u : x0 * u, sy * u, 40 * u, 2 * u);
      sy += 26;
      for (const item of list) {
        for (const l of wrap(item, SIDE_W - 80, 13.5)) { text(l, x0, sy, { px: 13.5, c: light ? '#fff' : '#333' }); sy += 21; }
        sy += 4;
      }
    };
    let sy = 60;
    const photoAt = (cx, cy, r) => {
      if (!d.photo) return;
      g.save();
      g.beginPath();
      g.arc(cx * u, cy * u, r * u, 0, Math.PI * 2);
      g.clip();
      const s = Math.max((2 * r) / d.photo.width, (2 * r) / d.photo.height);
      const w = d.photo.width * s, h = d.photo.height * s;
      g.drawImage(d.photo, (cx - w / 2) * u, (cy - h / 2) * u, w * u, h * u);
      g.restore();
      g.lineWidth = 4 * u;
      g.strokeStyle = 'rgba(255,255,255,.85)';
      g.beginPath();
      g.arc(cx * u, cy * u, r * u, 0, Math.PI * 2);
      g.stroke();
    };
    if (side) {
      if (d.photo) { const cx = rtl ? 1000 - SIDE_W / 2 : SIDE_W / 2; photoAt(cx, 150, 95); sy = 270; }
      sideBlock(t('Contact'), linesOf(d.contact, 8), 40, true);
      sideBlock(t('Skills'), listOf(d.skills), 40, true);
      sideBlock(t('Languages'), listOf(d.langs), 40, true);
    }
    // ---- Head: name and job title ----
    let hx = mainX;
    if (!side && d.photo) { photoAt(rtl ? 1000 - 70 - 60 : 70 + 60, 110, 60); hx = 70 + 150; }
    y = side ? 110 : 100;
    for (const l of wrap(d.name || '', 1000 - hx - 60, 38, 800).slice(0, 2)) { text(l, hx, y, { px: 38, w: 800, c: side ? '#1d1d27' : accent }); y += 46; }
    if (String(d.title || '').trim()) { text(d.title, hx, y, { px: 17, w: 500, c: '#555', max: 1000 - hx - 60 }); y += 26; }
    if (!side) {
      const contact = linesOf(d.contact, 8).join('   ·   ');
      if (contact) { y += 6; for (const l of wrap(contact, 1000 - hx - 60, 12.5)) { text(l, hx, y, { px: 12.5, c: '#444' }); y += 19; } }
      y = Math.max(y, d.photo ? 190 : y);
    }
    y += 16;
    // ---- Main column ----
    const head = (title) => {
      room(70);
      y += 24;
      text(title.toUpperCase(), mainX, y, { px: 14, w: 700, c: accent });
      y += 10;
      g.fillStyle = 'rgba(0,0,0,.12)';
      g.fillRect(rtl ? W - (mainX + mainW) * u : mainX * u, y * u, mainW * u, 1.5 * u);
      y += 28;
    };
    const para = (s, o = {}) => {
      for (const l of wrap(s, mainW - (o.indent || 0), o.px || 13.5, o.w)) { room(24); text(l, mainX + (o.indent || 0), y, { px: o.px || 13.5, w: o.w, c: o.c || '#333' }); y += (o.px || 13.5) * 1.55; }
    };
    if (String(d.about || '').trim()) { head(t('About me')); para(d.about); }
    const entries = (title, list, main, sub) => {
      const ok = list.filter((x) => Object.values(x).some((v) => String(v || '').trim()));
      if (!ok.length) return;
      head(title);
      for (const x of ok) {
        room(60);
        const whenW = x.when ? Math.min(220, (g.font = font(12.5, 600), g.measureText(x.when).width / u + 10)) : 0;
        const firstLines = wrap(x[main] || '', mainW - whenW - 10, 15, 700);
        firstLines.forEach((l, i) => { text(l, mainX, y + i * 22, { px: 15, w: 700, c: '#1d1d27' }); });
        if (x.when) text(x.when, mainX + mainW, y, { px: 12.5, w: 600, a: 'right', c: '#777', max: 220 });
        y += firstLines.length * 22 || 22;
        if (String(x[sub] || '').trim()) { text(x[sub], mainX, y, { px: 13.5, w: 500, c: accent, max: mainW }); y += 22; }
        if (main !== 'what' && String(x.what || '').trim()) {
          y += 2;
          for (const line of linesOf(x.what, 10)) {
            const bullet = /^[-•*]\s*/.test(line);
            const words = line.replace(/^[-•*]\s*/, '');
            if (bullet) { room(22); text('•', mainX + 4, y, { px: 13.5, c: accent }); }
            para(words, { indent: bullet ? 22 : 0 });
          }
        }
        y += 14;
      }
    };
    entries(t('Experience'), d.jobs || [], 'role', 'org');
    entries(t('Education'), d.study || [], 'what', 'org');
    if (!side) {
      const sk = listOf(d.skills), lg = listOf(d.langs);
      if (sk.length) { head(t('Skills')); para(sk.join('  ·  ')); }
      if (lg.length) { head(t('Languages')); para(lg.join('  ·  ')); }
    }
    return pages;
  }
  async function makeCv(d) {
    if (!String(d.name || '').trim()) throw mine(t('Write your name first'));
    await loadScript(PDFLIB);
    const { PDFDocument } = window.PDFLib;
    const pages = drawCv(d);
    const pdf = await PDFDocument.create();
    pdf.setTitle(`${d.name} CV`);
    pdf.setAuthor(String(d.name));
    pdf.setProducer('OmniBeam');
    pdf.setCreator('OmniBeam CV maker');
    let first = null;
    for (const c of pages) {
      const jpg = await blobOf(c, 'image/jpeg', 0.92);
      first ||= jpg;
      const img = await pdf.embedJpg(new Uint8Array(await jpg.arrayBuffer()));
      pdf.addPage([595.28, 841.89]).drawImage(img, { x: 0, y: 0, width: 595.28, height: 841.89 });
      c.width = c.height = 0;
    }
    const bytes = await pdf.save();
    const base = String(d.name).replace(/[\\/:*?"<>|]+/g, '-').trim().slice(0, 60) || 'CV';
    const res = new File([bytes], `${base} CV.pdf`, { type: 'application/pdf' });
    res.note = `${t('{n} pages', { n: pages.length })} · ${size(res.size)}`;
    const pic = new File([first], `${base} CV.jpg`, { type: 'image/jpeg' });
    pic.note = `A4 · ${size(pic.size)}`;
    return { files: [res, pic], pages: pages.length };
  }
  function mountCv(pane) {
    let saved = {};
    try { saved = JSON.parse(localStorage.getItem(CV_KEY) || '{}') || {}; } catch {}
    let photo = null, photoUrl = saved.photo || '';
    let accent = ACCENTS.includes(saved.accent) ? saved.accent : ACCENTS[0];
    pane.innerHTML = `<p class="muted small" data-k="about"></p>
      <div class="s17-row">${btn('pick', t('Add a photo'))}${btn('nophoto', '✕')}<span class="small" data-k="photo"></span></div>
      <div class="s17-grid">
        <label><span data-k="lname"></span><input data-f="name" type="text" maxlength="80" autocomplete="name"></label>
        <label><span data-k="ltitle"></span><input data-f="title" type="text" maxlength="100" autocomplete="organization-title"></label>
      </div>
      <div class="s17-grid one">
        <label><span data-k="lcontact"></span><textarea data-f="contact" rows="3"></textarea></label>
        <label><span data-k="labout"></span><textarea data-f="about" rows="3" maxlength="1500"></textarea></label>
      </div>
      <h4 class="s17-h" data-k="hjobs"></h4><div data-list="jobs"></div><div class="s17-row">${btn('job', t('Add a job'))}</div>
      <h4 class="s17-h" data-k="hstudy"></h4><div data-list="study"></div><div class="s17-row">${btn('study', t('Add a study'))}</div>
      <div class="s17-grid">
        <label><span data-k="lskills"></span><textarea data-f="skills" rows="2"></textarea></label>
        <label><span data-k="llangs"></span><textarea data-f="langs" rows="2"></textarea></label>
      </div>
      <div class="s17-row"><label><span data-k="llook"></span><select data-s17="look"><option value="side"></option><option value="plain"></option></select></label>
        <span class="s17-sw" role="group">${ACCENTS.map((c) => `<button type="button" data-s17="col" data-c="${c}" style="background:${c}"></button>`).join('')}</span></div>
      <div class="s17-row">${btn('go', t('Make the PDF'), 'btn')}</div>`;
    $('[data-k=about]', pane).textContent = t('Make a neat CV (résumé) as a PDF: your photo, jobs, studies, skills and languages, in two looks and five colours. What you type is kept on this device for next time.');
    const L = { lname: 'Full name', ltitle: 'Job title', lcontact: 'Contact (email, phone, city, website: one per line)', labout: 'About me',
      hjobs: 'Experience', hstudy: 'Education', lskills: 'Skills (separated by commas)', llangs: 'Languages (separated by commas)', llook: 'Look' };
    for (const [k, v] of Object.entries(L)) $(`[data-k=${k}]`, pane).textContent = t(v);
    const look = $('[data-s17=look]', pane);
    look.options[0].textContent = t('Side bar');
    look.options[1].textContent = t('Simple');
    look.value = saved.look === 'plain' ? 'plain' : 'side';
    $('[data-s17=nophoto]', pane).setAttribute('aria-label', t('Remove the photo'));
    for (const b of pane.querySelectorAll('[data-s17=col]')) b.setAttribute('aria-label', t('Colour'));
    const f = (k) => $(`[data-f=${k}]`, pane);
    for (const k of ['name', 'title', 'contact', 'about', 'skills', 'langs']) f(k).value = saved[k] || '';
    const FIELDS = {
      jobs: [['role', 'Job title or role', 'text'], ['org', 'Company', 'text'], ['when', 'Dates (like 2022 – now)', 'text'], ['what', 'What you did (one point per line)', 'area']],
      study: [['what', 'Degree or course', 'text'], ['org', 'School or university', 'text'], ['when', 'Dates (like 2022 – now)', 'text']],
    };
    const addBlock = (list, v = {}) => {
      const box = $(`[data-list=${list}]`, pane);
      if (box.children.length >= 12) return;
      const div = document.createElement('div');
      div.className = 's17-block';
      div.innerHTML = FIELDS[list].map(([k, label, kind]) => (kind === 'area'
        ? `<textarea class="wide" data-i="${k}" rows="3" maxlength="1200" aria-label="${esc(t(label))}" placeholder="${esc(t(label))}"></textarea>`
        : `<input type="text" data-i="${k}" maxlength="120" aria-label="${esc(t(label))}" placeholder="${esc(t(label))}"${k === 'when' && list === 'study' ? ' class="wide"' : ''}>`)).join('') + `<button type="button" data-s17="del" aria-label="${esc(t('Remove'))}">✕</button>`;
      for (const [k] of FIELDS[list]) $(`[data-i=${k}]`, div).value = v[k] || '';
      box.appendChild(div);
    };
    const blocks = (list) => [...$(`[data-list=${list}]`, pane).children].map((div) => Object.fromEntries(FIELDS[list].map(([k]) => [k, $(`[data-i=${k}]`, div).value])));
    for (const j of (Array.isArray(saved.jobs) && saved.jobs.length ? saved.jobs : [{}])) addBlock('jobs', j);
    for (const s of (Array.isArray(saved.study) && saved.study.length ? saved.study : [{}])) addBlock('study', s);
    const data = () => ({
      ...Object.fromEntries(['name', 'title', 'contact', 'about', 'skills', 'langs'].map((k) => [k, f(k).value])),
      jobs: blocks('jobs'), study: blocks('study'), accent, look: look.value, photo,
    });
    const keep = () => {
      const { photo: _, ...d } = data();
      try { localStorage.setItem(CV_KEY, JSON.stringify({ ...d, photo: photo ? photoUrl : '' })); } catch {}
    };
    let keepTimer = 0;
    const paint = () => {
      $('[data-k=photo]', pane).textContent = photo ? t('Photo added') : '';
      $('[data-s17=nophoto]', pane).hidden = !photo;
      for (const b of pane.querySelectorAll('[data-s17=col]')) b.setAttribute('aria-pressed', String(b.dataset.c === accent));
      $('[data-s17=go]', pane).disabled = api.busy() || !f('name').value.trim();
    };
    pane.addEventListener('input', () => { paint(); clearTimeout(keepTimer); keepTimer = setTimeout(keep, 600); });
    pane.addEventListener('change', paint);
    const loadPhoto = async (blob) => { try { photo = await createImageBitmap(blob, { imageOrientation: 'from-image' }); } catch { photo = null; api.say(t('This picture could not be opened.')); } paint(); };
    if (photoUrl) fetch(photoUrl).then((r) => r.blob()).then(loadPhoto).catch(() => {});
    const set = async (fs) => {
      const pic = fs.find(isPic);
      if (!pic) return;
      await loadPhoto(pic);
      if (!photo) return;
      // Kept small for next time: a 400 px square around the middle
      const s = Math.max(400 / photo.width, 400 / photo.height);
      const c = canvasOf(400, 400);
      c.getContext('2d').drawImage(photo, (400 - photo.width * s) / 2, (400 - photo.height * s) / 2, photo.width * s, photo.height * s);
      photoUrl = c.toDataURL('image/jpeg', 0.86);
      keep();
    };
    const run = () => job('ftcv', async () => {
      keep();
      const out = await makeCv(data());
      return { files: out.files, say: t('Done: {name}', { name: out.files[0].name }) };
    });
    on(pane, {
      pick: () => api.pick('image/*', set), go: run,
      nophoto: () => { photo = null; photoUrl = ''; keep(); paint(); },
      col: (b) => { accent = b.dataset.c; keep(); paint(); },
      job: () => { addBlock('jobs'); paint(); $('[data-list=jobs] .s17-block:last-child input', pane)?.focus(); },
      study: () => { addBlock('study'); paint(); $('[data-list=study] .s17-block:last-child input', pane)?.focus(); },
      del: (b) => {
        const box = b.closest('[data-list]');
        b.closest('.s17-block').remove();
        if (!box.children.length) addBlock(box.dataset.list);
        keep();
        paint();
      },
    });
    return { paint, set, run, data, addBlock };
  }

  // ======================================================================================
  // Password maker
  // ======================================================================================
  const SETS = { upper: 'ABCDEFGHIJKLMNOPQRSTUVWXYZ', lower: 'abcdefghijklmnopqrstuvwxyz', digits: '0123456789', symbols: '!@#$%^&*-_=+?~.:;' };
  const LOOKALIKE = /[Il1O0o|]/g;
  // A whole number from 0 to n - 1, the same chance for each (no modulo bias)
  function randInt(n) {
    const lim = Math.floor(0x100000000 / n) * n;
    const a = new Uint32Array(1);
    for (;;) { crypto.getRandomValues(a); if (a[0] < lim) return a[0] % n; }
  }
  // o = { len, upper, lower, digits, symbols, plain (no look-alikes), say (easy to say) }: { text, bits }
  function password(o = {}) {
    const len = Math.max(6, Math.min(128, Math.round(o.len || 16)));
    if (o.say) return sayable(len, o);
    const sets = Object.keys(SETS).filter((k) => o[k] !== false).map((k) => (o.plain ? SETS[k].replace(LOOKALIKE, '') : SETS[k]));
    if (!sets.length) sets.push(SETS.lower);
    const pool = sets.join('');
    // At least one from each kind picked, in random places
    const out = sets.map((s) => s[randInt(s.length)]);
    while (out.length < len) out.push(pool[randInt(pool.length)]);
    for (let i = out.length - 1; i > 0; i--) { const j = randInt(i + 1); [out[i], out[j]] = [out[j], out[i]]; }
    return { text: out.slice(0, len).join(''), bits: Math.round(len * Math.log2(pool.length)) };
  }
  // Easy to say: syllables like "Tavo-Rimek-Sulan" with a number and a symbol, about as long as asked
  function sayable(len, o) {
    const C = 'bdfghjkmnprstvz', V = 'aeiou';
    let bits = 0;
    const parts = [];
    let n = 0;
    while (n < len - (o.digits !== false ? 2 : 0) - (o.symbols !== false ? 1 : 0)) {
      let w = '';
      const syl = 2 + randInt(2);
      bits += Math.log2(2);
      for (let i = 0; i < syl; i++) { w += C[randInt(C.length)] + V[randInt(V.length)]; bits += Math.log2(C.length * V.length); }
      if (randInt(2)) { w += C[randInt(C.length)]; bits += Math.log2(C.length); }
      bits += 1;
      if (o.upper !== false) w = w[0].toUpperCase() + w.slice(1);
      parts.push(w);
      n += w.length + 1;
    }
    let text = parts.join('-');
    if (o.digits !== false) { text += '-' + String(randInt(90) + 10); bits += Math.log2(90); }
    if (o.symbols !== false) { const s = '!?#$%&*+='; text += s[randInt(s.length)]; bits += Math.log2(s.length); }
    return { text, bits: Math.round(bits) };
  }
  const strength = (bits) => (bits < 40 ? ['Weak', '#e5383b', 0.25] : bits < 60 ? ['Fair', '#f4a100', 0.5] : bits < 80 ? ['Strong', '#1a9a4b', 0.78] : ['Very strong', '#0f766e', 1]);
  function mountPass(pane) {
    pane.innerHTML = `<p class="muted small" data-k="about"></p>
      <div class="s17-pw"><output data-k="out" aria-live="polite"></output>${btn('copy', t('Copy'), 'btn')}</div>
      <div class="s17-meter" aria-hidden="true"><i></i></div><p class="small" data-k="strength"></p>
      <div class="s17-row"><label><span data-k="llen"></span> <b data-k="len"></b></label><input type="range" data-p="len" min="8" max="64" value="16"></div>
      <div class="s17-row"><label><span data-k="lkind"></span><select data-p="kind"><option value="rand"></option><option value="say"></option></select></label></div>
      <div class="s17-checks">
        <label><input type="checkbox" data-p="upper" checked><span data-k="cupper"></span></label>
        <label><input type="checkbox" data-p="lower" checked><span data-k="clower"></span></label>
        <label><input type="checkbox" data-p="digits" checked><span data-k="cdigits"></span></label>
        <label><input type="checkbox" data-p="symbols" checked><span data-k="csymbols"></span></label>
        <label><input type="checkbox" data-p="plain"><span data-k="cplain"></span></label>
      </div>
      <div class="s17-row">${btn('again', t('Make another'), 'btn')}${btn('note', t('Send as a secret note'))}</div>`;
    $('[data-k=about]', pane).textContent = t('Make a strong password on this device (the browser\'s secure random numbers). It is not kept or sent anywhere unless you send it as a secret note: a link that can be read once.');
    const L = { llen: 'Length', lkind: 'Kind', cupper: 'Capital letters (A–Z)', clower: 'Small letters (a–z)', cdigits: 'Numbers (0–9)', csymbols: 'Symbols (!@#…)', cplain: 'Leave out look-alikes (I, l, 1, O, 0)' };
    for (const [k, v] of Object.entries(L)) $(`[data-k=${k}]`, pane).textContent = t(v);
    const kind = $('[data-p=kind]', pane);
    kind.options[0].textContent = t('Random letters and numbers');
    kind.options[1].textContent = t('Easy to say');
    const p = (k) => $(`[data-p=${k}]`, pane);
    let cur = null;
    const opts = () => ({ len: Number(p('len').value), say: kind.value === 'say', ...Object.fromEntries(['upper', 'lower', 'digits', 'symbols', 'plain'].map((k) => [k, p(k).checked])) });
    const make = () => {
      cur = password(opts());
      $('[data-k=out]', pane).textContent = cur.text;
      paint();
    };
    const paint = () => {
      $('[data-k=len]', pane).textContent = p('len').value;
      p('lower').disabled = kind.value === 'say';
      p('plain').disabled = kind.value === 'say';
      if (!cur) return;
      const [label, col, part] = strength(cur.bits);
      $('.s17-meter i', pane).style.cssText = `width:${part * 100}%;background:${col}`;
      $('[data-k=strength]', pane).textContent = `${t(label)} · ${t('{n} bits', { n: cur.bits })}`;
    };
    pane.addEventListener('input', (e) => { if (e.target.matches('[data-p]')) make(); });
    on(pane, {
      again: make,
      copy: async () => { if (!cur) return; try { await navigator.clipboard.writeText(cur.text); toast(t('Copied')); } catch { toast(cur.text); } stat('ftpass'); },
      note: () => {
        if (!cur) return;
        const text = cur.text;
        stat('ftpass');
        loadSuper5().then(() => window.OnceNote.open(text), (err) => toast(err.message));
      },
    });
    make();
    return { paint, make, value: () => cur };
  }

  // ---------- File tools panes ----------
  const MOUNTS = { cv: mountCv, pass: mountPass };
  function mount(name, pane, a) {
    api = a;
    style();
    if (panes[name] || !MOUNTS[name]) return panes[name];
    panes[name] = MOUNTS[name](pane);
    panes[name].paint();
    return panes[name];
  }
  window.Super17 = { mount, paint: repaint, panes, drawCv, makeCv, password, strength, randInt };
})();
