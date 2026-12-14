// OmniBeam: more super upgrades (2026-12-13, second list), loaded by app.js the first time one is used.
//   - MyLink: a personal link, omnibeam.site/@name. Anyone can send files to it at any time and they arrive on this
//     device (Received files and a notification). It is a request link (request.js) that lasts a year and is renewed
//     here; the server only maps the name to it (server.js handleAt). Uploads are sealed to this device's public key.
//   - Brand: a name, colour, logo and background picture shown on the page of every link this device shares
//     (drop.js puts them in the link's encrypted meta, get.js shows them). localStorage omnibeam-brand.
//   - FreeUp: free up space on this phone (the Android app): its camera photos and videos that a paired computer
//     already has in its photo backup (the same fingerprint) go to Android's trash, after Android asks.
//     Phone -> computer: bk-has { id, part, items } -> bk-had { id, part, have } (pbackup.js on the computer).
//   - OfficePdf: a Word (.docx) or Excel (.xlsx) file made into a PDF here (office.js reads it, the pages are drawn
//     as pictures and put in a PDF with pdf-lib). Where a browser can't draw them (Safari), its print window opens.
// (Translate a file is in ai.js, the game controller in pcremote.js, undo for synced folders in sync.js.)
// It uses app.js's helpers ($, t, toast, escapeHtml, formatSize, wsSend, peers, deviceName, downloadBlob…) directly.
'use strict';
(function () {
  const STYLE = `
.s2-dialog { width: min(480px, 100vw); max-width: 100vw; }
.s2-dialog .row { display: grid; grid-template-columns: repeat(auto-fit, minmax(130px, 1fr)); gap: 10px; margin-top: 12px; }
.s2-dialog .row .btn { width: 100%; margin: 0; justify-content: center; text-align: center; }
.s2-dialog .row .btn[hidden] { display: none; }
.s2-at { display: flex; align-items: center; gap: 4px; margin: 6px 0; }
.s2-at span { font-weight: 600; white-space: nowrap; }
.s2-at input { flex: 1; min-width: 0; }
.s2-url { font-weight: 700; font-size: 18px; word-break: break-all; margin: 8px 0; text-align: center; }
.s2-qr { width: 180px; max-width: 60vw; margin: 6px auto; background: #fff; padding: 6px; border-radius: 10px; }
.s2-qr svg { width: 100%; height: auto; display: block; }
.s2-state { min-height: 1.2em; }
.s2-preview { border-radius: 14px; padding: 16px; margin: 10px 0; background: rgba(127,127,127,.12); background-size: cover; background-position: center; color: inherit; }
.s2-preview .s2-ph { display: flex; align-items: center; gap: 10px; font-weight: 700; font-size: 18px; background: rgba(255,255,255,.9); color: #222; border-radius: 10px; padding: 10px; }
.s2-preview img { max-height: 44px; max-width: 140px; object-fit: contain; border-radius: 8px; }
.s2-preview .s2-btn { display: inline-block; margin-top: 10px; padding: 8px 16px; border-radius: 999px; color: #fff; font-weight: 600; }
.s2-grid { display: grid; grid-template-columns: auto 1fr; gap: 8px 10px; align-items: center; }
.s2-list { max-height: 180px; overflow: auto; font-size: 13px; margin: 6px 0; }
.s2-bar { height: 6px; border-radius: 3px; background: rgba(127,127,127,.25); overflow: hidden; margin: 8px 0; }
.s2-bar i { display: block; height: 100%; width: 0; background: var(--accent, #6c63ff); transition: width .2s; }
`;
  let styled = false;
  const esc = (s) => escapeHtml(String(s));
  const readLs = (k) => { try { return JSON.parse(localStorage.getItem(k)) || null; } catch { return null; } };
  const writeLs = (k, v) => { try { if (v) localStorage.setItem(k, JSON.stringify(v)); else localStorage.removeItem(k); } catch {} };
  function dialog(id, title) {
    if (!styled) {
      styled = true;
      const s = document.createElement('style');
      s.textContent = STYLE;
      document.head.appendChild(s);
    }
    let dlg = document.getElementById(id);
    if (!dlg) {
      dlg = document.createElement('dialog');
      dlg.id = id;
      dlg.className = 's2-dialog';
      dlg.setAttribute('aria-labelledby', id + '-title');
      document.body.appendChild(dlg);
    }
    dlg.innerHTML = `<h3 id="${id}-title">${esc(title)}</h3><div class="s2-body"></div><div class="row"><button type="button" class="btn ghost" data-act="close">${esc(t('Close'))}</button></div>`;
    $('[data-act=close]', dlg).onclick = () => dlg.close();
    if (!dlg.open) dlg.showModal();
    return dlg;
  }
  async function qrInto(box, url) {
    box.innerHTML = '';
    try {
      await window.loadQr();
      const qr = qrcode(0, 'M');
      qr.addData(url);
      qr.make();
      box.innerHTML = qr.createSvgTag({ cellSize: 4, margin: 2, scalable: true });
    } catch {}
  }
  async function copy(text) {
    try { await navigator.clipboard.writeText(text); toast(t('Link copied')); } catch { toast(text, 8000); }
  }

  // ---------- MyLink: omnibeam.site/@name ----------
  const ML_KEY = 'omnibeam-mylink'; // { name, req, token, url }
  const NAME_RE = /^[a-z0-9][a-z0-9_.-]{2,29}$/;
  const slug = (s) => String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9_.-]+/g, '').replace(/^[^a-z0-9]+/, '').slice(0, 30);
  const brandBits = () => {
    const b = readLs(BR_KEY);
    return b && b.on && /^#[0-9a-f]{6}$/i.test(b.c || '') ? { brand: { c: b.c } } : {};
  };
  async function takeName(name, old) {
    const L = window.ReqLinks;
    if (!L?.ready()) throw new Error(t('Personal links are not available right now.'));
    const r = await L.make({ hours: 8760, ask: t('Send me files'), extra: { at: name, ...brandBits() } });
    if (!r.pub) { L.remove(r); throw new Error(t('This browser can\'t make a personal link. Try Chrome, Edge, Firefox or Safari.')); }
    const res = await fetch('/api/at', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name, req: r.id, frag: `${r.key}.${r.pub}`, token: r.token, ...(old ? { old: old.token } : {}) }),
    });
    const j = await res.json().catch(() => ({}));
    if (!res.ok) {
      L.remove(r);
      throw new Error(j.error === 'taken' ? t('@{name} is taken. Try another name.', { name }) : j.error === 'too-many' ? t('Too many tries. Try again later.') : t('Could not save the name. Try again.'));
    }
    const saved = { name: j.name, req: r.id, token: r.token, url: `${location.origin}/@${j.name}` };
    writeLs(ML_KEY, saved);
    // The old link (a renewal or a new name) stays until files sent to it are picked up, then ends by itself
    return saved;
  }
  async function freeName(name) {
    try {
      const r = await fetch(`/api/at/${encodeURIComponent(name)}`);
      const j = await r.json();
      return j;
    } catch { return null; }
  }
  function openMyLink() {
    const dlg = dialog('dlg-mylink', t('My permanent link'));
    const body = $('.s2-body', dlg);
    const saved = readLs(ML_KEY);
    const showNew = (prefill) => {
      body.innerHTML = `<p class="muted small"></p>
        <div class="s2-at"><span>omnibeam.site/@</span><input type="text" id="ml-name" maxlength="30" autocomplete="off" autocapitalize="off" spellcheck="false" dir="ltr"></div>
        <p class="small s2-state" role="status"></p>
        <div class="row"><button type="button" class="btn" data-act="take"></button></div>`;
      $('p.muted', body).textContent = t('One link that is always yours, for your bio, email signature or business card. Anyone can send you files with it, at any time, without an app. They arrive here, end to end encrypted. You can change the name or turn it off later.');
      $('[data-act=take]', body).textContent = saved ? t('Change to this name') : t('Get my link');
      const input = $('#ml-name', body);
      const state = $('.s2-state', body);
      input.value = prefill || slug(me?.name || deviceName()) || '';
      let timer = 0;
      const look = async () => {
        const v = input.value.trim().toLowerCase();
        if (!NAME_RE.test(v)) { state.textContent = t('3 to 30 letters or numbers (a-z, 0-9, dot, dash, underscore).'); return false; }
        const j = await freeName(v);
        if (input.value.trim().toLowerCase() !== v) return false;
        state.textContent = !j ? '' : j.free ? t('@{name} is free', { name: v }) : t('@{name} is taken. Try another name.', { name: v });
        return !!j?.free;
      };
      input.oninput = () => { input.value = input.value.toLowerCase().replace(/[^a-z0-9_.-]/g, ''); clearTimeout(timer); timer = setTimeout(look, 400); };
      look();
      $('[data-act=take]', body).onclick = async (e) => {
        const name = input.value.trim().toLowerCase();
        if (!NAME_RE.test(name)) return look();
        e.target.disabled = true;
        state.textContent = t('Making your link…');
        try {
          const old = readLs(ML_KEY);
          await takeName(name, old);
          if (old && old.name !== name) fetch(`/api/at/${encodeURIComponent(old.name)}`, { method: 'DELETE', headers: { 'X-Request-Token': old.token } }).catch(() => {});
          sendPushSub?.(); // a notification when files arrive while OmniBeam is closed
          showMine();
        } catch (err) {
          state.textContent = err.message;
          e.target.disabled = false;
        }
      };
    };
    const showMine = () => {
      const m = readLs(ML_KEY);
      if (!m) return showNew('');
      body.innerHTML = `<p class="muted small"></p><p class="s2-url" dir="ltr"></p><div class="s2-qr"></div>
        <div class="row"><button type="button" class="btn" data-act="copy"></button><button type="button" class="btn ghost" data-act="share"></button>
        <button type="button" class="btn ghost" data-act="rename"></button><button type="button" class="btn ghost" data-act="off"></button></div>`;
      $('p.muted', body).textContent = t('Files sent to this link arrive on this device, in Received files, with a notification. Keep OmniBeam on this device: it picks them up when it opens.');
      $('.s2-url', body).textContent = m.url.replace(/^https?:\/\//, '');
      $('[data-act=copy]', body).textContent = t('Copy link');
      $('[data-act=share]', body).textContent = t('Share');
      $('[data-act=rename]', body).textContent = t('Change name');
      $('[data-act=off]', body).textContent = t('Turn off');
      qrInto($('.s2-qr', body), m.url);
      body.onclick = async (e) => {
        const act = e.target.closest('[data-act]')?.dataset.act;
        if (act === 'copy') copy(m.url);
        else if (act === 'share') { if (navigator.share) navigator.share({ title: 'OmniBeam', text: t('Send me files'), url: m.url }).catch(() => {}); else copy(m.url); }
        else if (act === 'rename') { body.onclick = null; showNew(m.name); }
        else if (act === 'off') {
          if (e.target.dataset.sure !== '1') { e.target.dataset.sure = '1'; e.target.textContent = t('Tap again to turn it off'); return; }
          await fetch(`/api/at/${encodeURIComponent(m.name)}`, { method: 'DELETE', headers: { 'X-Request-Token': m.token } }).catch(() => {});
          const r = window.ReqLinks?.load().find((x) => x.id === m.req);
          if (r) window.ReqLinks.remove(r);
          writeLs(ML_KEY, null);
          toast(t('Your personal link is off'));
          body.onclick = null;
          showNew('');
        }
      };
    };
    if (saved) showMine(); else showNew('');
  }
  // At start (app.js): a personal link whose request link ends within 30 days (or is gone here) moves to a new one
  async function renewMyLink() {
    const m = readLs(ML_KEY);
    const L = window.ReqLinks;
    if (!m || !L?.ready()) return;
    const r = L.load().find((x) => x.id === m.req);
    if (r && r.expires - Date.now() > 30 * 86400000) return;
    try { await takeName(m.name, m); } catch {}
  }

  // ---------- Brand ----------
  const BR_KEY = 'omnibeam-brand'; // { on, n, c, l, b }
  // A picture made smaller: the logo as a PNG (keeps see-through parts) up to 256 px, the background as a JPEG
  async function shrink(file, side, type, maxLen) {
    const url = URL.createObjectURL(file);
    try {
      const img = await new Promise((resolve, reject) => { const i = new Image(); i.onload = () => resolve(i); i.onerror = reject; i.src = url; });
      for (const s of [side, side * 0.75, side * 0.5, side * 0.35]) {
        const k = Math.min(1, s / Math.max(img.naturalWidth, img.naturalHeight));
        const c = Object.assign(document.createElement('canvas'), { width: Math.max(1, Math.round(img.naturalWidth * k)), height: Math.max(1, Math.round(img.naturalHeight * k)) });
        c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
        for (const q of [0.8, 0.65, 0.5]) {
          const data = c.toDataURL(type, q);
          if (data.length <= maxLen) return data;
          if (type === 'image/png') break;
        }
      }
    } finally { URL.revokeObjectURL(url); }
    return '';
  }
  function openBrand() {
    const dlg = dialog('dlg-brand', t('Your brand'));
    const body = $('.s2-body', dlg);
    const b = readLs(BR_KEY) || { on: true, n: '', c: '#5248e8', l: '', b: '' };
    body.innerHTML = `<p class="muted small"></p>
      <div class="s2-grid">
        <label for="br-name"></label><input type="text" id="br-name" maxlength="60" autocomplete="off">
        <label for="br-color"></label><input type="color" id="br-color">
        <span data-k="logo"></span><span><button type="button" class="btn ghost small" data-act="logo"></button> <button type="button" class="btn ghost small" data-act="logo-x" hidden>✕</button></span>
        <span data-k="bg"></span><span><button type="button" class="btn ghost small" data-act="bg"></button> <button type="button" class="btn ghost small" data-act="bg-x" hidden>✕</button></span>
      </div>
      <label class="small"><input type="checkbox" id="br-on"> <span></span></label>
      <div class="s2-preview"><div class="s2-ph"></div><span class="s2-btn"></span></div>
      <div class="row"><button type="button" class="btn" data-act="save"></button><button type="button" class="btn ghost" data-act="remove"></button></div>`;
    $('p.muted', body).textContent = t('Your name, colour, logo and a background picture on the page of every link you share, instead of plain OmniBeam. Great for photographers, designers and small businesses. It goes inside each link, encrypted.');
    $('label[for=br-name]', body).textContent = t('Name or business');
    $('label[for=br-color]', body).textContent = t('Colour');
    $('[data-k=logo]', body).textContent = t('Logo');
    $('[data-k=bg]', body).textContent = t('Background picture');
    $('#br-on + span', body).textContent = t('Use it on all my links');
    $('[data-act=save]', body).textContent = t('Save');
    $('[data-act=remove]', body).textContent = t('Remove my brand');
    $('#br-name', body).value = b.n || '';
    $('#br-color', body).value = /^#[0-9a-f]{6}$/i.test(b.c || '') ? b.c : '#5248e8';
    $('#br-on', body).checked = b.on !== false;
    const paint = () => {
      b.n = $('#br-name', body).value.trim().slice(0, 60);
      b.c = $('#br-color', body).value;
      $('[data-act=logo]', body).textContent = b.l ? t('Change') : t('Choose…');
      $('[data-act=bg]', body).textContent = b.b ? t('Change') : t('Choose…');
      $('[data-act=logo-x]', body).hidden = !b.l;
      $('[data-act=bg-x]', body).hidden = !b.b;
      const pv = $('.s2-preview', body);
      pv.style.backgroundImage = b.b ? `url("${b.b}")` : '';
      const ph = $('.s2-ph', pv);
      ph.innerHTML = (b.l ? `<img alt="" src="${b.l}">` : '') + `<span>${esc(b.n || t('Files shared with you'))}</span>`;
      const btn = $('.s2-btn', pv);
      btn.textContent = t('Download');
      btn.style.background = b.c;
    };
    paint();
    body.oninput = paint;
    const pick = (accept) => new Promise((resolve) => {
      const i = Object.assign(document.createElement('input'), { type: 'file', accept });
      i.onchange = () => resolve(i.files[0] || null);
      i.click();
    });
    body.onclick = async (e) => {
      const act = e.target.closest('[data-act]')?.dataset.act;
      if (act === 'logo' || act === 'bg') {
        const f = await pick('image/*');
        if (!f) return;
        const data = act === 'logo' ? await shrink(f, 256, 'image/png', 90000) || await shrink(f, 256, 'image/jpeg', 60000) : await shrink(f, 1600, 'image/jpeg', 250000);
        if (!data) return toast(t('Could not read this picture.'));
        b[act === 'logo' ? 'l' : 'b'] = data;
        paint();
      } else if (act === 'logo-x') { b.l = ''; paint(); }
      else if (act === 'bg-x') { b.b = ''; paint(); }
      else if (act === 'save') {
        b.on = $('#br-on', body).checked;
        writeLs(BR_KEY, b);
        toast(b.on ? t('Saved: your links now show your brand') : t('Saved'));
        dlg.close();
      } else if (act === 'remove') {
        writeLs(BR_KEY, null);
        toast(t('Your brand is removed'));
        dlg.close();
      }
    };
  }

  // ---------- FreeUp: free up space on this phone (Android app) ----------
  const waits = new Map(); // check id -> { peer, parts: Map(part -> have[]), need, resolve, reject }
  const randomId = () => [...crypto.getRandomValues(new Uint8Array(12))].map((x) => x.toString(16).padStart(2, '0')).join('');
  const PART = 300;
  function onMsg(peer, msg) {
    const w = waits.get(msg.id);
    if (!w || w.peer !== peer) return;
    if (msg.t === 'bk-no') { waits.delete(msg.id); return w.reject(Object.assign(new Error(msg.why || 'no'), { why: msg.why })); }
    if (msg.t !== 'bk-had') return;
    w.parts.set(Number(msg.part) || 0, Array.isArray(msg.have) ? msg.have.filter((i) => Number.isInteger(i) && i >= 0 && i < PART) : []);
    if (w.parts.size >= w.need) { waits.delete(msg.id); w.resolve(w.parts); }
  }
  async function whichHas(peer, items) {
    await peer.connect();
    const id = randomId();
    const need = Math.ceil(items.length / PART);
    const parts = await new Promise((resolve, reject) => {
      waits.set(id, { peer, parts: new Map(), need, resolve, reject });
      setTimeout(() => { if (waits.delete(id)) reject(Object.assign(new Error('timeout'), { why: 'timeout' })); }, 10 * 60000);
      for (let i = 0; i < items.length; i += PART) {
        peer.sendJson({ t: 'bk-has', id, part: i / PART, items: items.slice(i, i + PART).map((it) => ({ h: it.h, n: it.n, s: it.s })) });
      }
    });
    const have = [];
    for (const [p, list] of parts) for (const i of list) if (items[p * PART + i]) have.push(items[p * PART + i]);
    return have;
  }
  function openFreeUp(peer) {
    const app = window.OmniBeamApp;
    const dlg = dialog('dlg-freeup', t('Free up space on this phone'));
    const body = $('.s2-body', dlg);
    const name = peer.info.name;
    if (!app?.media) {
      body.innerHTML = `<p class="muted"></p>`;
      $('p', body).textContent = t('This needs the OmniBeam app for Android (Settings, Apps). A web page can\'t delete photos from a phone.');
      return;
    }
    body.innerHTML = `<p class="muted small"></p>
      <label class="small" for="fu-age"></label>
      <select id="fu-age"><option value="30"></option><option value="90"></option><option value="365"></option><option value="0"></option></select>
      <div class="s2-bar" hidden><i></i></div>
      <p class="s2-state" role="status"></p>
      <div class="row"><button type="button" class="btn" data-act="look"></button><button type="button" class="btn" data-act="trash" hidden></button></div>`;
    $('p.muted', body).textContent = t('Finds the photos and videos from this phone\'s camera that {name} already has in its photo backup (exactly the same file), and moves them to this phone\'s trash, after Android asks you. You can bring them back from the trash for 30 days. Nothing is uploaded.', { name });
    $('label[for=fu-age]', body).textContent = t('Taken more than');
    const opts = $('#fu-age', body).options;
    opts[0].textContent = t('1 month ago');
    opts[1].textContent = t('3 months ago');
    opts[2].textContent = t('1 year ago');
    opts[3].textContent = t('Any time');
    $('[data-act=look]', body).textContent = t('Look for them');
    const state = $('.s2-state', body);
    let found = [];
    body.onclick = async (e) => {
      const act = e.target.closest('[data-act]')?.dataset.act;
      if (act === 'look') {
        e.target.disabled = true;
        $('[data-act=trash]', body).hidden = true;
        state.textContent = t('Reading this phone\'s photos and videos…');
        try {
          const days = Number($('#fu-age', body).value) || 0;
          const r = await app.media({ a: 'list', before: days ? Date.now() - days * 86400000 : 0 });
          if (!r.ok) {
            state.textContent = r.why === 'perm' ? t('Allow OmniBeam to see photos and videos, then tap again.') : t('Could not read the photos on this phone.');
            return;
          }
          const items = (r.items || []).filter((it) => /^[0-9a-f]{32}$/.test(it.h));
          if (!items.length) { state.textContent = t('No camera photos or videos from then on this phone.'); return; }
          state.textContent = t('Asking {name} which of {n} photos and videos it has…', { name, n: items.length });
          found = await whichHas(peer, items);
          const bytes = found.reduce((s, it) => s + it.s, 0);
          if (!found.length) {
            state.textContent = t('{name} has none of them yet. Back them up first: More… on {name}, Back up photos.', { name });
            return;
          }
          state.textContent = t('{n} photos and videos ({size}) are safely on {name}. Move them to this phone\'s trash?', { n: found.length, size: formatSize(bytes), name });
          const tb = $('[data-act=trash]', body);
          tb.textContent = t('Free up {size}', { size: formatSize(bytes) });
          tb.hidden = false;
        } catch (err) {
          state.textContent = err.why === 'off' || err.why === 'denied' ? t('{name} needs photo backup turned on for this phone first (it shows a card there now).', { name })
            : err.why === 'paused' ? t('{name} needs its backup folder allowed again. Look at its screen.', { name })
              : t('Could not check with {name}. Keep OmniBeam open on both and try again.', { name });
        } finally { e.target.disabled = false; }
      } else if (act === 'trash' && found.length) {
        e.target.disabled = true;
        const r = await app.media({ a: 'trash', uris: found.map((it) => it.u) });
        e.target.disabled = false;
        if (r.ok) {
          const bytes = found.reduce((s, it) => s + it.s, 0);
          state.textContent = t('Done: {size} freed. They stay in the trash for 30 days.', { size: formatSize(bytes) });
          e.target.hidden = true;
          found = [];
          wsSend({ type: 'stat', kind: 'freeup' });
        } else {
          state.textContent = r.why === 'old' ? t('This needs Android 11 or newer.') : r.why === 'cancelled' ? t('Nothing was deleted.') : t('Could not move them to the trash.');
        }
      }
    };
  }

  // ---------- OfficePdf: Word or Excel to PDF ----------
  const A4 = { w: 794, h: 1123 }; // CSS pixels at 96 dpi
  async function officePages(file) {
    await loadScript('/office.js?v=1');
    const O = window.OfficePreview;
    if (!O.kindOf(file.name, file.type)) throw new Error(t('Choose a Word (.docx) or Excel (.xlsx) file.'));
    const el = await O.render(file, file.name, file.type);
    // Laid out off screen at the width of an A4 page, every sheet one after the other
    const host = document.createElement('div');
    host.style.cssText = `position:fixed;left:-20000px;top:0;width:${A4.w}px;background:#fff;color:#222`;
    document.body.appendChild(host);
    const blocks = [];
    if (el.classList.contains('office-sheet')) {
      const tabs = [...el.querySelectorAll('.os-tabs button')];
      host.appendChild(el);
      for (let k = 0; k < Math.max(1, tabs.length); k++) {
        if (tabs[k]) { tabs[k].click(); await new Promise((r) => setTimeout(r, 300)); }
        const table = el.querySelector('.os-wrap table');
        if (!table) continue;
        const sec = document.createElement('div');
        sec.style.cssText = 'padding:24px 28px;font:13px system-ui,sans-serif';
        if (tabs.length > 1) { const h = document.createElement('h3'); h.textContent = tabs[k].textContent; h.style.margin = '0 0 8px'; sec.appendChild(h); }
        const copyT = table.cloneNode(true);
        copyT.style.cssText = 'border-collapse:collapse;font-size:11px;color:#222';
        for (const c of copyT.querySelectorAll('th,td')) c.style.cssText = 'border:1px solid #ccc;padding:2px 5px;white-space:nowrap;max-width:240px;overflow:hidden';
        sec.appendChild(copyT);
        blocks.push(sec);
      }
      el.remove();
    } else {
      el.style.cssText = 'max-width:none;border-radius:0;padding:56px 64px;margin:0';
      blocks.push(el);
    }
    for (const b of blocks) host.appendChild(b);
    // Page breaks between paragraphs and table rows, never through a line
    const cuts = [0];
    const top = host.getBoundingClientRect().top;
    const parts = [...host.querySelectorAll('.office-doc > *, tr, h3')].map((n) => { const r = n.getBoundingClientRect(); return { y: r.top - top, b: r.bottom - top }; });
    const total = host.scrollHeight;
    const pageH = A4.h - 40;
    let at = 0;
    while (total - at > A4.h) {
      let cut = at + pageH;
      const across = parts.find((p) => p.y < cut && p.b > cut && p.b - p.y < pageH);
      if (across && across.y > at + 100) cut = across.y;
      cuts.push(cut);
      at = cut;
    }
    return { host, cuts, total };
  }
  // The laid-out pages as JPEG pictures, through an SVG with the page's HTML (a browser that won't allow it throws)
  async function drawPages(host, cuts, total) {
    const styles = [...document.querySelectorAll('style')].map((s) => s.textContent).filter((x) => /\.office-(doc|sheet)/.test(x)).join('\n');
    const html = new XMLSerializer().serializeToString(host.cloneNode(true));
    const scale = 2;
    const pics = [];
    for (let i = 0; i < cuts.length; i++) {
      const y = cuts[i];
      const h = Math.min(A4.h, (cuts[i + 1] ?? total) - y);
      const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${A4.w}" height="${A4.h}"><foreignObject x="0" y="0" width="${A4.w}" height="${A4.h}">`
        + `<div xmlns="http://www.w3.org/1999/xhtml" style="width:${A4.w}px;height:${A4.h}px;overflow:hidden;background:#fff"><style>${styles.replace(/</g, '')}</style>`
        + `<div style="position:relative;top:${-y}px;height:${y + h}px;overflow:hidden">${html}</div></div></foreignObject></svg>`;
      const img = await new Promise((resolve, reject) => {
        const im = new Image();
        im.onload = () => resolve(im);
        im.onerror = reject;
        im.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
      });
      const c = Object.assign(document.createElement('canvas'), { width: A4.w * scale, height: A4.h * scale });
      const g = c.getContext('2d');
      g.fillStyle = '#fff';
      g.fillRect(0, 0, c.width, c.height);
      g.drawImage(img, 0, 0, c.width, c.height);
      pics.push(c.toDataURL('image/jpeg', 0.88)); // throws where the browser won't share the picture (Safari)
    }
    return pics;
  }
  async function officeToPdf(file) {
    const { host, cuts, total } = await officePages(file);
    try {
      let pics;
      try { pics = await drawPages(host, cuts, total); } catch {
        // Safari: its print window instead, where "Save as PDF" makes the file
        printHtml(host.innerHTML, file.name);
        return null;
      }
      await loadScript('/pdf-lib.js?v=1.17.1');
      const pdf = await window.PDFLib.PDFDocument.create();
      for (const p of pics) {
        const jpg = await pdf.embedJpg(Uint8Array.from(atob(p.split(',')[1]), (ch) => ch.charCodeAt(0)));
        const page = pdf.addPage([595.28, 841.89]);
        page.drawImage(jpg, { x: 0, y: 0, width: 595.28, height: 841.89 });
      }
      const bytes = await pdf.save();
      wsSend({ type: 'stat', kind: 'officepdf' });
      return new File([bytes], file.name.replace(/\.(docx|xlsx)$/i, '') + '.pdf', { type: 'application/pdf' });
    } finally { host.remove(); }
  }
  function printHtml(inner, name) {
    const f = document.createElement('iframe');
    f.style.cssText = 'position:fixed;width:0;height:0;border:0';
    document.body.appendChild(f);
    const styles = [...document.querySelectorAll('style')].map((s) => s.textContent).filter((x) => /\.office-(doc|sheet)/.test(x)).join('\n');
    f.contentDocument.open();
    f.contentDocument.write(`<!doctype html><title>${esc(name)}</title><style>${styles}@page{size:A4;margin:12mm}body{margin:0}</style>${inner}`);
    f.contentDocument.close();
    toast(t('Choose “Save as PDF” in the print window'), 6000);
    setTimeout(() => { f.contentWindow.print(); setTimeout(() => f.remove(), 60000); }, 300);
  }
  async function pickOffice() {
    const i = Object.assign(document.createElement('input'), { type: 'file', accept: '.docx,.xlsx,application/vnd.openxmlformats-officedocument.wordprocessingml.document,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
    i.onchange = async () => {
      const f = i.files[0];
      if (!f) return;
      if (f.size > 50 * 1048576) return toast(t('This file is too large (up to {size}).', { size: formatSize(50 * 1048576) }));
      toast(t('Making the PDF…'));
      try {
        const pdf = await officeToPdf(f);
        if (pdf) { downloadBlob({ blob: pdf, name: pdf.name }); toast(t('PDF ready: {name}', { name: pdf.name })); }
      } catch (err) {
        toast(err.message && !/unsupported|no document|no sheets/.test(err.message) ? err.message : t('Could not read this file.'));
      }
    };
    i.click();
  }

  window.MyLink = { open: openMyLink, renew: renewMyLink, slug };
  window.Brand = { open: openBrand };
  window.FreeUp = { open: openFreeUp, onMsg, waits: (id) => waits.has(id), whichHas };
  window.OfficePdf = { pick: pickOffice, make: officeToPdf };
})();
