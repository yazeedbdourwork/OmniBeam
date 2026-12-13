// OmniBeam: the page of a signature link, /s/<id>#<key> (2026-12-13). Someone sent a PDF to be signed (File tools,
// Sign a PDF, "Ask someone to sign"). The PDF is encrypted (AES-GCM, the key is after # in the link and never reaches
// the server); here it is decrypted, shown page by page (PDF.js), signed (drawn or typed, placed by tapping the page,
// with the name and the date under it) with pdf-lib, encrypted again and sent back, all in this browser. The person
// can also say they won't sign, with a short note. The words come from the app's own language files (public/lang/).
'use strict';
(function () {
  const PDFLIB = '/pdf-lib.js?v=1.17.1';
  const PDFJS = '/pdfjs/pdf.min.js?v=3.11.174';
  const PDF_WORKER = '/pdfjs/pdf.worker.min.js?v=3.11.174';
  const INK = '#1a237e';
  const $ = (s) => document.getElementById(s);
  const LANGV = (document.currentScript && document.currentScript.dataset.langv) || '1';
  const LANGS = ['ar', 'bn', 'de', 'es', 'fa', 'fr', 'hi', 'id', 'it', 'ja', 'ko', 'pl', 'pt', 'ru', 'th', 'tr', 'ur', 'vi', 'zh'];
  let lang = 'en';
  try { lang = localStorage.getItem('omnibeam-lang') || ''; } catch {}
  if (!LANGS.includes(lang)) lang = (navigator.languages || [navigator.language || 'en']).map((l) => String(l).slice(0, 2).toLowerCase()).find((l) => LANGS.includes(l)) || 'en';
  let strings = {};
  const t = (s, vars) => {
    let out = strings[s] || s;
    for (const [k, v] of Object.entries(vars || {})) out = out.split(`{${k}}`).join(v);
    return out;
  };
  const loadScript = (src) => new Promise((resolve, reject) => {
    const s = document.createElement('script');
    s.src = src;
    s.onload = resolve;
    s.onerror = () => reject(new Error('load'));
    document.head.appendChild(s);
  });
  const state = (text) => { $('sg-state').textContent = text; };
  const status = (text) => { $('sg-status').textContent = text; };
  const b64u = (bytes) => btoa(String.fromCharCode(...new Uint8Array(bytes))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  const fromB64u = (s) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));
  const today = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };

  const id = (location.pathname.match(/^\/s\/([A-Za-z0-9_-]{8,40})$/) || [])[1];
  const keyText = location.hash.slice(1);
  let key = null;
  let meta = {};
  let pdfBytes = null;
  let doc = null;      // PDF.js document
  let at = 0;          // page shown
  let pageBmp = null;  // that page drawn
  let ink = false;     // something drawn or typed in the box
  const marks = [];    // { p, x, y, w } (x, y: centre, 0..1 of the page as seen; w: width, part of the page width)
  let signed = null;   // the signed PDF (Blob), for "Download the signed PDF"

  async function seal(bytes) {
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, bytes));
    const all = new Uint8Array(12 + ct.length);
    all.set(iv);
    all.set(ct, 12);
    return all;
  }
  async function open(bytes) {
    const b = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
    return new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: b.subarray(0, 12) }, key, b.subarray(12)));
  }
  const openText = async (s) => JSON.parse(new TextDecoder().decode(await open(fromB64u(s))));

  async function start() {
    if (lang !== 'en') {
      try {
        await loadScript(`/lang/${lang}.js?v=${LANGV}`);
        strings = (window.OB_LANGS && window.OB_LANGS[lang] && window.OB_LANGS[lang].strings) || {};
        document.documentElement.lang = lang;
        document.documentElement.dir = ['ar', 'ur', 'fa'].includes(lang) ? 'rtl' : 'ltr';
        for (const a of document.querySelectorAll('a[href="/"]')) a.href = `/${lang}/`;
      } catch {}
    }
    for (const el of document.querySelectorAll('[data-t]')) el.textContent = t(el.dataset.t);
    document.title = `${t('A PDF for you to sign')} | OmniBeam`;
    $('sg-type').placeholder = t('Or type your signature');
    $('sg-type').setAttribute('aria-label', t('Or type your signature'));
    $('sg-name').placeholder = t('Your full name');
    $('sg-name').setAttribute('aria-label', t('Your full name'));
    $('sg-why').placeholder = t('Why not? (optional)');
    $('sg-why').setAttribute('aria-label', t('Why not? (optional)'));
    $('sg-pad').setAttribute('aria-label', t('Draw your signature here'));
    $('sg-page').setAttribute('aria-label', t('The PDF page: tap where the signature goes'));
    if (!id || !/^[A-Za-z0-9_-]{22}$/.test(keyText) || !window.crypto?.subtle) return status(t('This link is incomplete. Copy the whole link, including the part after #.'));
    try {
      key = await crypto.subtle.importKey('raw', fromB64u(keyText), 'AES-GCM', false, ['encrypt', 'decrypt']);
    } catch { return status(t('This link is incomplete. Copy the whole link, including the part after #.')); }
    let info;
    try {
      const r = await fetch(`/api/sign/${id}`, { headers: { 'X-Sign-View': '1' } });
      if (!r.ok) return status(t('This link has expired or was deleted.'));
      info = await r.json();
      meta = await openText(info.meta);
    } catch { return status(t('This link is incomplete. Copy the whole link, including the part after #.')); }
    const name = String(meta.name || 'document.pdf').slice(0, 200);
    $('sg-title').textContent = t('Please sign {name}', { name });
    document.title = `${t('Please sign {name}', { name })} | OmniBeam`;
    if (meta.from) { $('sg-from').textContent = t('From {name}', { name: String(meta.from).slice(0, 80) }); $('sg-from').hidden = false; }
    if (meta.note) { $('sg-note').textContent = String(meta.note).slice(0, 1000); $('sg-note').hidden = false; }
    if (info.state === 'signed') {
      let by = {};
      try { by = await openText(info.by); } catch {}
      return status(t('{name} already signed this on {date}.', { name: by.name || t('Someone'), date: new Date(info.at).toLocaleString() }));
    }
    if (info.state === 'no') return status(t('This PDF is no longer waiting for a signature.'));
    status(t('Loading…'));
    try {
      const r = await fetch(`/api/sign/${id}/doc`);
      if (!r.ok) throw new Error('gone');
      pdfBytes = await open(await r.arrayBuffer());
      await loadScript(PDFJS);
      window.pdfjsLib.GlobalWorkerOptions.workerSrc = PDF_WORKER;
      doc = await window.pdfjsLib.getDocument({ data: pdfBytes.slice(), isEvalSupported: false }).promise;
    } catch {
      return status(t('{name} could not be read as a PDF.', { name }));
    }
    const left = info.expires - Date.now();
    status(t('Read it, sign it and send it back. Available for {time}.', { time: left >= 3600000 ? t('{n} h', { n: Math.round(left / 3600000) }) : t('{n} min', { n: Math.max(1, Math.round(left / 60000)) }) }));
    $('sg-box').hidden = false;
    wire();
    await showPage();
  }

  async function showPage() {
    const n = at;
    const page = await doc.getPage(n + 1);
    const vp0 = page.getViewport({ scale: 1 });
    const vp = page.getViewport({ scale: Math.min(2, 1100 / vp0.width) });
    const c = document.createElement('canvas');
    c.width = Math.ceil(vp.width);
    c.height = Math.ceil(vp.height);
    await page.render({ canvasContext: c.getContext('2d'), viewport: vp }).promise;
    if (n !== at) return;
    pageBmp = c;
    paint();
  }
  // The signature in the box, cut to its ink (or null)
  function inkCanvas() {
    const pad = $('sg-pad');
    if (!ink) return null;
    const d = pad.getContext('2d').getImageData(0, 0, pad.width, pad.height).data;
    let x0 = pad.width, y0 = pad.height, x1 = -1, y1 = -1;
    for (let y = 0; y < pad.height; y += 2) {
      for (let x = 0; x < pad.width; x += 2) {
        if (d[(y * pad.width + x) * 4 + 3] > 10) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
      }
    }
    if (x1 < 0) return null;
    x0 = Math.max(0, x0 - 8); y0 = Math.max(0, y0 - 8); x1 = Math.min(pad.width - 1, x1 + 8); y1 = Math.min(pad.height - 1, y1 + 8);
    const c = document.createElement('canvas');
    c.width = x1 - x0 + 1;
    c.height = y1 - y0 + 1;
    c.getContext('2d').drawImage(pad, x0, y0, c.width, c.height, 0, 0, c.width, c.height);
    return c;
  }
  const caption = () => `${$('sg-name').value.trim()}${$('sg-date').checked ? ' · ' + today() : ''}`;
  function paint() {
    $('sg-n').textContent = t('Page {n} of {total}', { n: at + 1, total: doc.numPages });
    $('sg-prev').disabled = at === 0;
    $('sg-next').disabled = at >= doc.numPages - 1;
    $('sg-undo').disabled = !marks.length;
    if (!pageBmp) return;
    const c = $('sg-page');
    c.width = pageBmp.width;
    c.height = pageBmp.height;
    const g = c.getContext('2d');
    g.drawImage(pageBmp, 0, 0);
    const sig = inkCanvas();
    if (!sig) return;
    for (const m of marks) {
      if (m.p !== at) continue;
      const w = m.w * c.width, h = w * sig.height / sig.width;
      g.drawImage(sig, m.x * c.width - w / 2, m.y * c.height - h / 2, w, h);
      g.fillStyle = INK;
      g.font = `${Math.max(10, Math.round(w / 11))}px Helvetica, Arial, sans-serif`;
      g.textAlign = 'center';
      g.textBaseline = 'top';
      g.fillText(caption(), m.x * c.width, m.y * c.height + h / 2 + 2);
    }
  }
  function clearPad() {
    const pad = $('sg-pad');
    pad.getContext('2d').clearRect(0, 0, pad.width, pad.height);
    ink = false;
  }
  function wire() {
    const pad = $('sg-pad');
    const g = pad.getContext('2d');
    let last = null;
    const pos = (e) => { const r = pad.getBoundingClientRect(); return [(e.clientX - r.left) * pad.width / r.width, (e.clientY - r.top) * pad.height / r.height]; };
    pad.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      if ($('sg-type').value) { $('sg-type').value = ''; clearPad(); }
      try { pad.setPointerCapture(e.pointerId); } catch {}
      last = pos(e);
      g.fillStyle = INK;
      g.beginPath();
      g.arc(last[0], last[1], 3, 0, Math.PI * 2);
      g.fill();
      ink = true;
    });
    pad.addEventListener('pointermove', (e) => {
      if (!last) return;
      const p = pos(e);
      g.strokeStyle = INK;
      g.lineWidth = 6;
      g.lineCap = g.lineJoin = 'round';
      g.beginPath();
      g.moveTo(last[0], last[1]);
      g.lineTo(p[0], p[1]);
      g.stroke();
      last = p;
    });
    const up = () => { if (last) { last = null; paint(); } };
    pad.addEventListener('pointerup', up);
    pad.addEventListener('pointercancel', up);
    $('sg-type').addEventListener('input', (e) => {
      clearPad();
      const text = e.target.value.trim();
      if (text) {
        let px = 150;
        const font = (n) => `italic ${n}px "Segoe Script", "Brush Script MT", "Snell Roundhand", cursive`;
        g.fillStyle = INK;
        g.textAlign = 'center';
        g.textBaseline = 'middle';
        g.font = font(px);
        while (px > 30 && g.measureText(text).width > pad.width - 40) g.font = font(px -= 6);
        g.fillText(text, pad.width / 2, pad.height / 2);
        ink = true;
        if (!$('sg-name').value) $('sg-name').value = text;
      }
      paint();
    });
    $('sg-name').addEventListener('input', paint);
    $('sg-date').addEventListener('change', paint);
    $('sg-clear').onclick = () => { $('sg-type').value = ''; clearPad(); paint(); };
    $('sg-undo').onclick = () => { marks.pop(); paint(); };
    $('sg-prev').onclick = () => { if (at > 0) { at--; showPage(); } };
    $('sg-next').onclick = () => { if (at < doc.numPages - 1) { at++; showPage(); } };
    $('sg-page').addEventListener('click', (e) => {
      if (!ink) return state(t('Draw your signature in the white box first.'));
      const r = e.currentTarget.getBoundingClientRect();
      marks.push({ p: at, x: (e.clientX - r.left) / r.width, y: (e.clientY - r.top) / r.height, w: 0.28 });
      state('');
      paint();
    });
    $('sg-send').onclick = () => send().catch((err) => { state(err.message || t('Something went wrong. Try again.')); $('sg-send').disabled = false; });
    $('sg-no').onclick = () => { $('sg-nobox').hidden = false; $('sg-why').focus(); };
    $('sg-no-send').onclick = () => decline().catch(() => { state(t('Something went wrong. Try again.')); $('sg-no-send').disabled = false; });
    $('sg-copy').onclick = () => {
      if (!signed) return;
      const a = Object.assign(document.createElement('a'), { href: URL.createObjectURL(signed), download: signedName() });
      document.body.append(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(a.href), 60000);
    };
  }
  const signedName = () => `${String(meta.name || 'document').replace(/\.pdf$/i, '')} (signed).pdf`;

  async function send() {
    const name = $('sg-name').value.trim();
    if (!name) { $('sg-name').focus(); return state(t('Type your full name first.')); }
    const sig = inkCanvas();
    if (!sig) return state(t('Draw your signature in the white box first.'));
    if (!marks.length) return state(t('Tap the page where your signature goes.'));
    $('sg-send').disabled = true;
    state(t('Making the PDF…'));
    await loadScript(PDFLIB);
    const { PDFDocument, StandardFonts, rgb, degrees } = window.PDFLib;
    const out = await PDFDocument.load(pdfBytes);
    const png = await new Promise((r) => sig.toBlob(r, 'image/png'));
    const img = await out.embedPng(new Uint8Array(await png.arrayBuffer()));
    // The name under the signature: Helvetica can only write Latin letters; other names go as a small picture
    const font = await out.embedFont(StandardFonts.Helvetica);
    const text = caption();
    let textImg = null;
    try { font.encodeText(text); } catch {
      const c = document.createElement('canvas');
      const g = c.getContext('2d');
      g.font = '48px sans-serif';
      c.width = Math.ceil(g.measureText(text).width) + 8;
      c.height = 64;
      g.font = '48px sans-serif';
      g.fillStyle = INK;
      g.textBaseline = 'middle';
      g.fillText(text, 4, 32);
      textImg = await out.embedPng(new Uint8Array(await (await new Promise((r) => c.toBlob(r, 'image/png'))).arrayBuffer()));
    }
    for (const m of marks) {
      const page = out.getPage(m.p);
      const box = page.getCropBox();
      const rot = ((page.getRotation().angle % 360) + 360) % 360;
      const side = rot === 90 || rot === 270;
      const vw = side ? box.height : box.width, vh = side ? box.width : box.height;
      const w = m.w * vw, h = w * sig.height / sig.width;
      const cx = m.x * vw, cy = m.y * vh;
      const pt = (sx, sy) => (rot === 90 ? [box.x + sy, box.y + sx] : rot === 180 ? [box.x + box.width - sx, box.y + sy]
        : rot === 270 ? [box.x + box.width - sy, box.y + box.height - sx] : [box.x + sx, box.y + box.height - sy]);
      const [x, y] = pt(cx - w / 2, cy + h / 2);
      page.drawImage(img, { x, y, width: w, height: h, rotate: degrees(rot) });
      const fs = Math.max(6, w / 11);
      if (textImg) {
        const tw = fs * textImg.width / textImg.height * 1.3, th = fs * 1.3;
        const [tx, ty] = pt(cx - tw / 2, cy + h / 2 + th * 1.1);
        page.drawImage(textImg, { x: tx, y: ty, width: tw, height: th, rotate: degrees(rot) });
      } else {
        const tw = font.widthOfTextAtSize(text, fs);
        const [tx, ty] = pt(cx - tw / 2, cy + h / 2 + fs * 1.1);
        page.drawText(text, { x: tx, y: ty, size: fs, font, color: rgb(0.1, 0.14, 0.49), rotate: degrees(rot) });
      }
    }
    out.setProducer('OmniBeam (pdf-lib)');
    out.setModificationDate(new Date());
    const bytes = await out.save();
    signed = new Blob([bytes], { type: 'application/pdf' });
    state(t('Sending it back…'));
    const body = await seal(bytes);
    const by = b64u(await seal(new TextEncoder().encode(JSON.stringify({ name: name.slice(0, 80), at: Date.now() }))));
    const r = await fetch(`/api/sign/${id}/done`, { method: 'POST', headers: { 'Content-Type': 'application/octet-stream', 'X-Sign-By': by }, body });
    if (r.status === 409) throw new Error(t('This PDF is no longer waiting for a signature.'));
    if (!r.ok) throw new Error(t('Could not send it. Check the connection and try again.'));
    $('sg-box').hidden = true;
    $('sg-done').hidden = false;
    status(t('Signed and sent back. Thank you!'));
    state('');
  }
  async function decline() {
    $('sg-no-send').disabled = true;
    const by = b64u(await seal(new TextEncoder().encode(JSON.stringify({ name: $('sg-name').value.trim().slice(0, 80), why: $('sg-why').value.trim().slice(0, 500), at: Date.now() }))));
    const r = await fetch(`/api/sign/${id}/no`, { method: 'POST', headers: { 'X-Sign-By': by } });
    if (!r.ok && r.status !== 409) throw new Error('no');
    $('sg-box').hidden = true;
    status(t('The sender was told that you won\'t sign.'));
    state('');
  }
  start().catch(() => status(t('Something went wrong. Try again.')));
})();
