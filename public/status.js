// OmniBeam: a status for 24 hours (⋯ menu → My status, 2026-12-01). Loaded by app.js when first used, when a status
// arrives, or at the start when this device has one.
// A line of text on a colour, or a photo with a few words, that this device's paired devices can see for one day,
// then it is gone everywhere. Only paired devices get it, over their encrypted connection; nothing is kept on the
// server. It goes to the paired devices that are here now, and to the others when they next meet this one (onPairHello
// in app.js calls hello).
//   {t:'st-put', id, at, text, bg}     a text status (bg: one of BGS)
//   sendBlobNote('st', photo, {id, at, text})   a photo status (BlobIn in app.js hands it to onPhoto)
//   {t:'st-del', id}                   deleted before the 24 hours
//   {t:'st-seen', id}                  the other device opened it: "Seen by" on this one
// localStorage omnibeam-status: { mine: {id, at, text, bg, photo, seen: [names]}, others: { chat key: {id, at, text,
// bg, photo, name, viewed} } }. Photos are kept in the received-file storage as 'st' + id.
// The strip of round buttons above the devices (#status-strip) shows while there is any status: mine first, then
// the others', a coloured ring until opened.
// It uses app.js's helpers ($, t, toast, peers, Store, chatKey, chatWho, timeAgo, escapeHtml, randomHex…) directly.
'use strict';
(function () {
  const KEY = 'omnibeam-status';
  const DAY = 24 * 3600 * 1000;
  const TEXT_MAX = 200;
  const BGS = ['#5248e8', '#e5484d', '#12a150', '#f59f00', '#222222'];
  const PHOTO_SIDE = 1280;
  const STYLE = `
.status-dialog { width: min(480px, 100vw); max-width: 100vw; max-height: 100dvh; }
@media (max-width: 600px) { .status-dialog { width: 100vw; margin: 0; border-radius: 0; height: 100dvh; } }
.st-text { width: 100%; min-height: 110px; padding: 14px; border-radius: 16px; border: 0; color: #fff; font: inherit; font-size: 20px; font-weight: 700; text-align: center; box-sizing: border-box; resize: none; unicode-bidi: plaintext; }
.st-text::placeholder { color: rgba(255,255,255,.75); }
.st-bgs { display: flex; gap: 10px; justify-content: center; margin: 10px 0; }
.st-bgs button { width: 34px; height: 34px; border-radius: 50%; border: 3px solid transparent; cursor: pointer; }
.st-bgs button[aria-pressed="true"] { border-color: var(--text, #111); box-shadow: 0 0 0 2px var(--bg, #fff) inset; }
.st-photo { display: block; max-width: 100%; max-height: 40vh; margin: 8px auto; border-radius: 12px; }
.st-photo[hidden], .st-mine[hidden], .st-new[hidden] { display: none; }
.st-seen { margin: 6px 0; }
.status-dialog .row { flex-wrap: wrap; }
.st-view { position: fixed; inset: 0; width: 100vw; height: 100dvh; max-width: none; max-height: none; margin: 0; padding: 0; border: 0; border-radius: 0; background: #000; color: #fff; }
.st-view[open] { display: flex; flex-direction: column; }
.st-vhead { display: flex; align-items: center; gap: 10px; padding: 14px 16px; }
.st-vhead div { flex: 1; min-width: 0; }
.st-vhead b { display: block; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.st-vhead small { opacity: .75; }
.st-vhead button { width: 40px; height: 40px; border: 0; border-radius: 50%; background: rgba(255,255,255,.15); color: #fff; font-size: 20px; cursor: pointer; }
.st-vbody { flex: 1; display: flex; flex-direction: column; align-items: center; justify-content: center; padding: 16px; gap: 12px; min-height: 0; }
.st-vbody img { max-width: 100%; max-height: 70vh; object-fit: contain; }
.st-vbody p { margin: 0; font-size: 26px; font-weight: 700; text-align: center; overflow-wrap: anywhere; unicode-bidi: plaintext; white-space: pre-wrap; max-width: 30ch; }
.st-vbody .cap { font-size: 18px; font-weight: 600; }
.st-vbar { height: 3px; margin: 0 16px; background: rgba(255,255,255,.3); border-radius: 2px; overflow: hidden; }
.st-vbar span { display: block; height: 100%; background: #fff; width: 0; }
`;
  let dlg = null, view = null, styled = false;
  let draft = { bg: BGS[0], photo: null };
  const esc = (s) => escapeHtml(String(s));
  const clean = (s) => String(s || '').replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, ' ').trim().slice(0, TEXT_MAX);
  const okId = (id) => typeof id === 'string' && /^[0-9a-f]{8,24}$/.test(id);
  const okBg = (bg) => BGS.includes(bg) ? bg : BGS[0];
  const photoUrls = new Map(); // store key -> object URL

  function load() {
    let s = null;
    try { s = JSON.parse(localStorage.getItem(KEY)); } catch {}
    s = s && typeof s === 'object' ? s : {};
    return { mine: s.mine && okId(s.mine.id) ? s.mine : null, others: s.others && typeof s.others === 'object' ? s.others : {} };
  }
  function save(s) {
    try {
      if (!s.mine && !Object.keys(s.others).length) localStorage.removeItem(KEY);
      else localStorage.setItem(KEY, JSON.stringify(s));
    } catch {}
  }
  // Statuses older than a day go, with their photos
  function sweep() {
    const s = load();
    const now = Date.now();
    let changed = false;
    if (s.mine && now - s.mine.at > DAY) { if (s.mine.photo) Store.remove('st' + s.mine.id); s.mine = null; changed = true; }
    for (const [k, o] of Object.entries(s.others)) {
      if (!o || !okId(o.id) || now - o.at > DAY) { if (o?.photo) Store.remove('st' + o.id); delete s.others[k]; changed = true; }
    }
    if (changed) save(s);
    return s;
  }
  const paired = () => [...peers.values()].filter((p) => p.pairSecret);
  async function sendTo(p, mine) {
    if (!mine || !p.pairSecret) return;
    try {
      await p.connect();
      if (peers.get(p.info.id) !== p) return;
      if (mine.photo) {
        const blob = await Store.get('st' + mine.id);
        if (blob) await p.sendBlobNote('st', new Blob([blob], { type: 'image/jpeg' }), { id: mine.id, at: mine.at, text: mine.text || '' });
      } else p.sendJson({ t: 'st-put', id: mine.id, at: mine.at, text: mine.text, bg: mine.bg });
    } catch {}
  }
  // A paired device met this one: it gets this device's status if there is one (it ignores one it has)
  function hello(p) {
    const s = sweep();
    if (s.mine) sendTo(p, s.mine);
  }

  // ---- What arrives ----
  function keep(peer, item) {
    if (!peer.pairSecret) return false;
    const s = sweep();
    const key = chatKey(chatWho(peer));
    const old = s.others[key];
    if (old && old.id === item.id) return false;
    if (old?.photo) Store.remove('st' + old.id);
    s.others[key] = { ...item, name: peer.info.name, viewed: false };
    save(s);
    paint();
    if (!IS_TV) toast(t('{name} posted a status', { name: peer.info.name }), 4000);
    return true;
  }
  function onMsg(peer, msg) {
    if (!peer.pairSecret) return;
    if (msg.t === 'st-put') {
      if (!okId(msg.id)) return;
      const text = clean(msg.text);
      if (!text) return;
      keep(peer, { id: msg.id, at: Math.min(Date.now(), Number(msg.at) || Date.now()), text, bg: okBg(msg.bg), photo: false });
    } else if (msg.t === 'st-del') {
      const s = load();
      const key = chatKey(chatWho(peer));
      if (s.others[key]?.id === msg.id) {
        if (s.others[key].photo) Store.remove('st' + msg.id);
        delete s.others[key];
        save(s);
        paint();
      }
    } else if (msg.t === 'st-seen') {
      const s = load();
      if (s.mine?.id === msg.id) {
        s.mine.seen = [...new Set([...(s.mine.seen || []), peer.info.name])].slice(0, 50);
        save(s);
        if (dlg?.open) paintDialog();
      }
    }
  }
  async function onPhoto(peer, blob, meta) {
    if (!peer.pairSecret || !okId(meta.id) || !/^image\/(jpeg|png|webp)$/.test(blob.type)) return;
    const s = load();
    if (s.others[chatKey(chatWho(peer))]?.id === meta.id) return;
    await storePhoto(meta.id, blob);
    keep(peer, { id: meta.id, at: Math.min(Date.now(), Number(meta.at) || Date.now()), text: clean(meta.text), bg: BGS[4], photo: true });
  }
  async function storePhoto(id, blob) {
    const sink = await Store.create('st' + id);
    if (sink) { await sink.write(new Uint8Array(await blob.arrayBuffer())); await sink.finish(); }
  }
  async function photoUrl(id) {
    const k = 'st' + id;
    if (photoUrls.has(k)) return photoUrls.get(k);
    const b = await Store.get(k);
    if (!b) return '';
    const url = URL.createObjectURL(new Blob([b], { type: 'image/jpeg' }));
    photoUrls.set(k, url);
    return url;
  }

  // ---- The strip above the devices ----
  function paint() {
    const strip = document.getElementById('status-strip');
    if (!strip) return;
    const s = sweep();
    const others = Object.entries(s.others).sort((a, b) => (a[1].viewed - b[1].viewed) || (b[1].at - a[1].at));
    strip.hidden = !s.mine && !others.length;
    if (strip.hidden) { strip.replaceChildren(); return; }
    const bubble = (label, sub, bg, unseen, data) => `<button type="button" class="st-bubble${unseen ? ' unseen' : ''}" ${data}><span class="st-ring" style="background:${esc(bg)}" aria-hidden="true">${esc((label || '?').trim().slice(0, 1).toUpperCase())}</span><span class="st-name">${esc(label)}</span><span class="sr-only">${esc(sub)}</span></button>`;
    strip.innerHTML = (s.mine ? bubble(t('My status'), timeAgo(s.mine.at), okBg(s.mine.bg), false, 'data-st="mine"')
      : bubble(t('My status'), t('Post a status'), 'rgba(127,127,127,.35)', false, 'data-st="new"'))
      + others.map(([k, o]) => bubble(o.name, `${timeAgo(o.at)}${o.viewed ? '' : ' · ' + t('New')}`, okBg(o.bg), !o.viewed, `data-st="${esc(k)}"`)).join('');
    strip.setAttribute('aria-label', t('Status'));
  }
  function wireStrip() {
    const strip = document.getElementById('status-strip');
    if (!strip || strip.dataset.wired) return;
    strip.dataset.wired = '1';
    strip.addEventListener('click', (e) => {
      const k = e.target.closest('[data-st]')?.dataset.st;
      if (!k) return;
      if (k === 'mine' || k === 'new') open();
      else show(k);
    });
  }

  // ---- Post or see my status ----
  function addStyle() {
    if (styled) return;
    styled = true;
    const st = document.createElement('style');
    st.textContent = STYLE;
    document.head.appendChild(st);
  }
  function dialog() {
    if (dlg) return dlg;
    addStyle();
    dlg = document.createElement('dialog');
    dlg.id = 'dlg-status';
    dlg.className = 'status-dialog';
    dlg.setAttribute('aria-labelledby', 'st-title');
    dlg.innerHTML = `<h3 id="st-title">${esc(t('My status'))}</h3>
      <p class="muted small">${esc(t('Your paired devices can see it for 24 hours, then it is gone everywhere.'))}</p>
      <div class="st-mine" hidden>
        <div class="st-vbody st-mprev" style="border-radius:16px;color:#fff;min-height:140px"></div>
        <p class="small muted st-when"></p>
        <p class="small st-seen"></p>
        <div class="row"><button type="button" class="btn ghost danger" data-act="del">${esc(t('Delete status'))}</button><button type="button" class="btn ghost" data-act="new">${esc(t('Post a new one'))}</button></div>
      </div>
      <div class="st-new">
        <textarea class="st-text" maxlength="${TEXT_MAX}" rows="3" aria-label="${esc(t('What\'s on your mind?'))}" placeholder="${esc(t('What\'s on your mind?'))}"></textarea>
        <div class="st-bgs" role="group" aria-label="${esc(t('Colour'))}">${BGS.map((c) => `<button type="button" data-bg="${c}" style="background:${c}" aria-label="${c}" aria-pressed="false"></button>`).join('')}</div>
        <img class="st-photo" alt="" hidden>
        <div class="row"><button type="button" class="btn ghost" data-act="photo">${esc(t('Add a photo'))}</button><button type="button" class="btn ghost" data-act="nophoto" hidden>${esc(t('Remove photo'))}</button><button type="button" class="btn" data-act="post">${esc(t('Post'))}</button></div>
      </div>
      <div class="row"><button type="button" class="btn ghost" data-act="close">${esc(t('Close'))}</button></div>`;
    document.body.appendChild(dlg);
    dlg.addEventListener('click', (e) => {
      const b = e.target.closest('button');
      if (!b) return;
      if (b.dataset.bg) { draft.bg = b.dataset.bg; paintDialog(); return; }
      const act = b.dataset.act;
      if (act === 'close') dlg.close();
      else if (act === 'post') post();
      else if (act === 'del') remove();
      else if (act === 'new') { dlg.dataset.mode = 'new'; paintDialog(); }
      else if (act === 'photo') {
        const input = Object.assign(document.createElement('input'), { type: 'file', accept: 'image/*' });
        input.onchange = () => { const f = input.files[0]; if (f) setPhoto(f); input.remove(); };
        input.click();
      } else if (act === 'nophoto') setPhoto(null);
    });
    return dlg;
  }
  function setPhoto(f) {
    const img = $('.st-photo', dlg);
    if (img.src) URL.revokeObjectURL(img.src);
    draft.photo = f && /^image\//.test(f.type) ? f : null;
    if (draft.photo) img.src = URL.createObjectURL(draft.photo); else img.removeAttribute('src');
    paintDialog();
  }
  async function paintDialog() {
    const s = sweep();
    const mode = s.mine && dlg.dataset.mode !== 'new' ? 'mine' : 'new';
    $('.st-mine', dlg).hidden = mode !== 'mine';
    $('.st-new', dlg).hidden = mode !== 'new';
    if (mode === 'mine') {
      const m = s.mine;
      const box = $('.st-mprev', dlg);
      box.style.background = m.photo ? '#000' : okBg(m.bg);
      const url = m.photo ? await photoUrl(m.id) : '';
      box.innerHTML = (url ? `<img src="${esc(url)}" alt="">` : '') + (m.text ? `<p class="${url ? 'cap' : ''}">${esc(m.text)}</p>` : '');
      $('.st-when', dlg).textContent = t('Posted {time}. Gone in {h} h.', { time: timeAgo(m.at), h: Math.max(1, Math.ceil((m.at + DAY - Date.now()) / 3600000)) });
      $('.st-seen', dlg).textContent = m.seen?.length ? t('Seen by {names}', { names: m.seen.join(', ') }) : t('Not seen yet');
    } else {
      const ta = $('.st-text', dlg);
      ta.style.background = draft.photo ? 'rgba(127,127,127,.25)' : draft.bg;
      ta.style.color = draft.photo ? 'inherit' : '#fff';
      ta.placeholder = draft.photo ? t('Add a few words (optional)') : t('What\'s on your mind?');
      for (const b of dlg.querySelectorAll('[data-bg]')) { b.setAttribute('aria-pressed', String(b.dataset.bg === draft.bg)); b.hidden = !!draft.photo; }
      $('.st-photo', dlg).hidden = !draft.photo;
      $('[data-act=nophoto]', dlg).hidden = !draft.photo;
      $('[data-act=photo]', dlg).hidden = !!draft.photo;
    }
  }
  async function jpeg(f) {
    const bmp = await createImageBitmap(f, { imageOrientation: 'from-image' });
    const k = Math.min(1, PHOTO_SIDE / Math.max(bmp.width, bmp.height));
    const c = document.createElement('canvas');
    c.width = Math.max(1, Math.round(bmp.width * k));
    c.height = Math.max(1, Math.round(bmp.height * k));
    c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height);
    bmp.close?.();
    const blob = await new Promise((r) => c.toBlob(r, 'image/jpeg', 0.82));
    c.width = c.height = 0;
    return blob;
  }
  async function post() {
    const text = clean($('.st-text', dlg).value);
    if (!text && !draft.photo) { $('.st-text', dlg).focus(); return toast(t('Write something or add a photo.')); }
    const s = sweep();
    if (s.mine) { tellDelete(s.mine); if (s.mine.photo) Store.remove('st' + s.mine.id); }
    const mine = { id: randomHex(8), at: Date.now(), text, bg: draft.bg, photo: false, seen: [] };
    if (draft.photo) {
      try { await storePhoto(mine.id, await jpeg(draft.photo)); mine.photo = true; } catch { return toast(t('Something went wrong. Try again.')); }
    }
    s.mine = mine;
    save(s);
    $('.st-text', dlg).value = '';
    setPhoto(null);
    dlg.dataset.mode = '';
    paint();
    paintDialog();
    const list = paired();
    for (const p of list) sendTo(p, mine);
    toast(list.length ? t('Status posted. Your paired devices here can see it now; the others when they are next online.') : t('Status posted. Your paired devices see it when they are next online.'), 5000);
    wsSend({ type: 'stat', kind: 'status' });
  }
  function tellDelete(mine) {
    for (const p of paired()) p.connect().then(() => { if (peers.get(p.info.id) === p) p.sendJson({ t: 'st-del', id: mine.id }); }, () => {});
  }
  function remove() {
    const s = load();
    if (!s.mine) return;
    tellDelete(s.mine);
    if (s.mine.photo) Store.remove('st' + s.mine.id);
    s.mine = null;
    save(s);
    paint();
    paintDialog();
    toast(t('Status deleted'));
  }
  function open() {
    dialog();
    dlg.dataset.mode = '';
    draft = { bg: draft.bg || BGS[0], photo: null };
    paintDialog();
    if (!dlg.open) dlg.showModal();
  }

  // ---- See someone's status ----
  async function show(key) {
    const s = sweep();
    const o = s.others[key];
    if (!o) return paint();
    addStyle();
    if (!view) {
      view = document.createElement('dialog');
      view.id = 'dlg-status-view';
      view.className = 'st-view';
      view.innerHTML = `<div class="st-vbar"><span></span></div><div class="st-vhead"><div><b></b><small></small></div><button type="button" data-act="close" aria-label="${esc(t('Close'))}">✕</button></div><div class="st-vbody"></div>`;
      document.body.appendChild(view);
      view.addEventListener('click', () => view.close());
      view.addEventListener('close', () => { clearTimeout(view.timer); });
    }
    $('.st-vhead b', view).textContent = o.name;
    $('.st-vhead small', view).textContent = timeAgo(o.at);
    view.style.background = o.photo ? '#000' : okBg(o.bg);
    const url = o.photo ? await photoUrl(o.id) : '';
    $('.st-vbody', view).innerHTML = (url ? `<img src="${esc(url)}" alt="">` : '') + (o.text ? `<p class="${url ? 'cap' : ''}">${esc(o.text)}</p>` : '');
    const bar = $('.st-vbar span', view);
    bar.style.transition = 'none';
    bar.style.width = '0';
    if (!view.open) view.showModal();
    requestAnimationFrame(() => { bar.style.transition = 'width 7s linear'; bar.style.width = '100%'; });
    clearTimeout(view.timer);
    view.timer = setTimeout(() => { if (view.open) view.close(); }, 7000);
    if (!o.viewed) {
      o.viewed = true;
      save(s);
      paint();
      // "Seen by" on the device that posted it
      const p = [...peers.values()].find((x) => x.pairSecret && chatKey(chatWho(x)) === key);
      if (p) p.connect().then(() => { if (peers.get(p.info.id) === p) p.sendJson({ t: 'st-seen', id: o.id }); }, () => {});
    }
  }

  wireStrip();
  paint();
  setInterval(paint, 5 * 60000);
  window.addEventListener('storage', (e) => { if (e.key === KEY) paint(); });
  window.Status = { open, hello, onMsg, onPhoto, paint, show, all: () => sweep(), BGS };
})();
