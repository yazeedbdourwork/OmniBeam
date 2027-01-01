// OmniBeam: windows and dialogs that are opened by a tap, moved out of app.js (2026-12-11) so phones download and
// run less before the page is ready: the history window (Received, Sent, Gallery, export), the More… window of a
// device, the Accept files? window, the Received window, Send a link, Send to all, the keyboard shortcuts list,
// the device name window, printed posters, saving an album and clearing a chat on both devices.
// app.js loads this file in idle time after the page is up, or the first time one of these is needed
// (laterUi in app.js), and calls them through window.LaterUi. They use app.js's helpers and state ($, t, peers…)
// directly, like more.js.
'use strict';
(function () {
// Clean up text (File tools, super12.js, 2026-12-21) opened with this text in its box
function openTextClean(text) {
  window.obCleanText = String(text || '');
  return loadFileTools().then(() => { window.FileTools.openTab('txclean'); window.Super12?.panes?.txclean?.take(); }, (err) => toast(err.message));
}
window.openTextClean = openTextClean;
// A received message (#dlg-text) gets a Clean up button next to Copy
(function textCleanButton() {
  const row = document.querySelector('#dlg-text .row');
  if (!row || row.querySelector('[data-act=clean]')) return;
  const b = Object.assign(document.createElement('button'), { type: 'button', className: 'btn ghost', textContent: t('Clean up') });
  b.dataset.act = 'clean';
  row.insertBefore(b, row.lastElementChild);
  b.addEventListener('click', () => {
    const dlg = document.querySelector('#dlg-text');
    const text = dlg.querySelector('.text-body').innerText;
    dlg.close();
    openTextClean(text);
  });
})();
async function printPoster({ kicker = '', title = '', codes = [], lines = [], small = '' }) {
  await loadQr();
  const esc = escapeHtml;
  const svg = (text) => { const q = qrcode(0, 'M'); q.addData(text); q.make(); return q.createSvgTag({ cellSize: 8, margin: 2, scalable: true }); };
  const root = document.documentElement;
  const html = `<!doctype html><html lang="${esc(root.lang || 'en')}" dir="${esc(root.dir || 'ltr')}"><head><meta charset="utf-8">`
    + `<meta name="viewport" content="width=device-width, initial-scale=1"><title>${esc(title || kicker)} | OmniBeam</title><style>`
    + '@page { margin: 14mm; } body { font-family: system-ui, -apple-system, "Segoe UI", Roboto, sans-serif; color: #111; background: #fff; text-align: center; margin: 0; padding: 16px; }'
    + '.k { margin: 6px 0 0; font-weight: 700; letter-spacing: .1em; text-transform: uppercase; color: #555; } h1 { font-size: 30pt; margin: 6px 0 16px; overflow-wrap: anywhere; }'
    + '.codes { display: flex; justify-content: center; gap: 8mm; flex-wrap: wrap; } figure { margin: 0; flex: 1 1 0; min-width: 60mm; max-width: 120mm; } figure svg { width: 100%; height: auto; }'
    + 'figcaption { font-size: 19pt; font-weight: 800; margin-top: 2px; } .l { font-size: 15pt; margin: 10px 0 0; overflow-wrap: anywhere; } .s { font-size: 12pt; color: #333; margin: 16px 0 4px; }'
    + '.b { font-weight: 700; color: #5248e8; } .p { margin: 18px auto 0; padding: 10px 26px; border: 0; border-radius: 999px; background: #5248e8; color: #fff; font: inherit; font-weight: 700; cursor: pointer; }'
    + '@media print { .p { display: none; } body { padding: 0; } }</style></head><body>'
    + (kicker ? `<p class="k">${esc(kicker)}</p>` : '') + (title ? `<h1>${esc(title)}</h1>` : '')
    + `<div class="codes">${codes.map((c) => `<figure>${svg(c.text)}${c.caption ? `<figcaption>${esc(c.caption)}</figcaption>` : ''}</figure>`).join('')}</div>`
    + lines.filter(Boolean).map((l) => `<p class="l">${esc(l)}</p>`).join('') + (small ? `<p class="s">${esc(small)}</p>` : '')
    + `<p class="b">omnibeam.site</p><button type="button" class="p">${esc(t('Print poster'))}</button></body></html>`;
  let w = null;
  try { w = window.open('', '_blank'); } catch {}
  if (w && w.document) {
    w.document.open();
    w.document.write(html);
    w.document.close();
    w.document.querySelector('.p').onclick = () => w.print();
    setTimeout(() => { try { w.focus(); w.print(); } catch {} }, 300);
    return;
  }
  const frame = document.createElement('iframe');
  frame.setAttribute('aria-hidden', 'true');
  frame.tabIndex = -1;
  frame.style.cssText = 'position:fixed;right:0;bottom:0;width:1px;height:1px;border:0;opacity:0';
  document.body.appendChild(frame);
  frame.contentDocument.open();
  frame.contentDocument.write(html);
  frame.contentDocument.close();
  setTimeout(() => { frame.contentWindow.focus(); frame.contentWindow.print(); }, 300);
  setTimeout(() => frame.remove(), 120000);
}

function openSendLink(peer) {
  let dlg = document.getElementById('dlg-send-link');
  if (!dlg) {
    dlg = document.createElement('dialog');
    dlg.id = 'dlg-send-link';
    dlg.className = 'info-dialog send-link-dialog';
    dlg.setAttribute('aria-labelledby', 'send-link-title');
    dlg.innerHTML = `<div role="heading" aria-level="3" class="h3" id="send-link-title"></div>
      <p class="muted small send-link-note"></p>
      <input type="url" class="send-link-url" inputmode="url" autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="https://">
      <p class="muted small send-link-err" role="alert" hidden></p>
      <div class="row">
        <button type="button" class="btn ghost" data-act="paste" hidden></button>
        <button type="button" class="btn ghost" data-act="close"></button>
        <button type="button" class="btn" data-act="send"></button>
      </div>`;
    document.body.appendChild(dlg);
  }
  const input = $('.send-link-url', dlg);
  const err = $('.send-link-err', dlg);
  $('#send-link-title', dlg).textContent = t('Open a link on {name}', { name: peer.info.name });
  $('.send-link-note', dlg).textContent = t('Paste a web page or YouTube link. It opens on {name} by itself if it allows that, or with one tap.', { name: peer.info.name });
  input.setAttribute('aria-label', t('Web address'));
  $('[data-act=paste]', dlg).textContent = t('Paste');
  $('[data-act=paste]', dlg).hidden = !navigator.clipboard?.readText;
  $('[data-act=close]', dlg).textContent = t('Cancel');
  $('[data-act=send]', dlg).textContent = t('Send link');
  input.value = '';
  err.hidden = true;
  const clean = (v) => {
    v = String(v || '').trim();
    if (v && !/^[a-z][a-z0-9+.-]*:/i.test(v) && /^[^\s/]+\.[^\s]{2,}/.test(v)) v = 'https://' + v; // example.com/page
    return linkOnly(v);
  };
  const send = () => {
    const url = clean(input.value);
    if (!url) { err.textContent = t('That is not a web address. It should look like https://example.com'); err.hidden = false; input.focus(); return; }
    if (peers.get(peer.info.id) !== peer) { dlg.close(); return toast(t('{name} is no longer available', { name: peer.info.name })); }
    dlg.close();
    peer.sendText(url);
    toast(t('Link sent to {name}', { name: peer.info.name }));
  };
  input.onkeydown = (e) => { if (e.key === 'Enter') { e.preventDefault(); send(); } };
  input.oninput = () => { err.hidden = true; };
  dlg.onclick = (e) => {
    const act = e.target.closest('[data-act]')?.dataset.act;
    if (act === 'close') dlg.close();
    if (act === 'send') send();
    if (act === 'paste') navigator.clipboard.readText().then((v) => { input.value = String(v || '').trim().slice(0, 4000); input.focus(); }, () => toast(t('Could not paste. Long-press the box and choose Paste.')));
  };
  dlg.showModal();
  setTimeout(() => input.focus(), 50);
}

function askClearChat(peer) {
  const who = chatWho(peer);
  if (!chatItems(who).length) return peer.sendJson({ t: 'clear-done' }); // nothing here to delete
  let dlg = document.getElementById('dlg-clear-ask');
  if (!dlg) {
    dlg = document.createElement('dialog');
    dlg.id = 'dlg-clear-ask';
    dlg.setAttribute('aria-labelledby', 'clear-ask-title');
    dlg.innerHTML = '<h3 id="clear-ask-title"></h3><p class="muted"></p><div class="row"><button type="button" class="btn ghost" data-act="keep"></button><button type="button" class="btn danger" data-act="delete"></button></div>';
    document.body.appendChild(dlg);
  }
  const name = peer.info.name;
  $('h3', dlg).textContent = t('{name} cleared your chat', { name });
  $('p', dlg).textContent = t('{name} deleted your chat on that device and asks you to delete it on this device too. Messages and file entries with {name} are removed from this device only.', { name });
  $('[data-act=keep]', dlg).textContent = t('Keep it');
  $('[data-act=delete]', dlg).textContent = t('Delete here');
  const answer = (del) => {
    if (dlg.open) dlg.close();
    dlg.onclick = dlg.oncancel = null;
    if (del) clearChat(who);
    try { if (peers.get(peer.info.id) === peer) peer.sendJson({ t: del ? 'clear-done' : 'clear-kept' }); } catch {}
  };
  dlg.onclick = (e) => {
    const act = e.target.closest('[data-act]')?.dataset.act;
    if (act) answer(act === 'delete');
  };
  dlg.oncancel = () => answer(false);
  if (!dlg.open) dlg.showModal();
  $('[data-act=keep]', dlg).focus();
  messageSound();
  if (document.visibilityState !== 'visible') notify(t('{name} cleared your chat', { name }), t('Delete here'), { chat: chatKey(who), always: true });
}

function exportHistory() {
  History.sync();
  Messages.load();
  Sent.load();
  const pad = (n) => String(n).padStart(2, '0');
  const when = (at) => { const d = new Date(at); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`; };
  const results = { ok: t('Sent'), declined: t('Declined'), failed: t('Not finished'), cancelled: t('Cancelled') };
  const rows = [];
  for (const e of Sent.items) {
    if (e.text !== undefined) rows.push([e.at, t('Sent'), e.to, t('Message'), e.text, '', results[e.result] || '']);
    else {
      for (const f of e.files || []) rows.push([e.at, t('Sent'), e.to, t('File'), f.name, f.size, results[e.result] || '']);
      if ((e.n || 0) > (e.files || []).length) rows.push([e.at, t('Sent'), e.to, t('File'), t('… and {n} more', { n: e.n - e.files.length }), '', results[e.result] || '']);
    }
  }
  for (const f of History.items) rows.push([f.at, t('Received'), f.from, t('File'), f.name, f.size, t('Received')]);
  for (const m of Messages.items) rows.push([m.at, t('Received'), m.from, t('Message'), m.text, '', t('Received')]);
  if (!rows.length) return toast(t('Nothing to export yet'));
  rows.sort((a, b) => b[0] - a[0]);
  // Quoted cells; a leading = + - @ is made plain text, so a spreadsheet never runs a file name as a formula
  const cell = (v) => {
    let s = String(v ?? '');
    if (/^[=+\-@\t\r]/.test(s)) s = "'" + s;
    return /[",\n\r;]/.test(s) || s !== s.trim() ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const head = [t('Date'), t('Direction'), t('Device'), t('Type'), t('Name or text'), t('Size (bytes)'), t('Result')];
  const csv = [head, ...rows.map((r) => [when(r[0]), ...r.slice(1)])].map((r) => r.map(cell).join(',')).join('\r\n');
  const d = new Date();
  // The byte order mark lets Excel read accents and Arabic, Hindi… correctly
  downloadBlob({ name: `omnibeam-history-${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}.csv`,
    blob: new Blob(['﻿' + csv], { type: 'text/csv;charset=utf-8' }) });
  toast(t('History exported: {n} rows', { n: rows.length }));
  wsSend({ type: 'stat', kind: 'export' });
}

// The received photos on a map (super7.js reads their place on this device)
async function photoMap() {
  const list = History.items.filter((f) => /^image\//.test(f.mime || f.type || '')).slice(-3000);
  const files = [];
  for (const f of list) {
    const blob = f.blob || (await History.blobOf(f).catch(() => null));
    if (blob) files.push(new File([blob], f.name.split('/').pop(), { type: f.mime || blob.type || '' }));
  }
  await window.loadSuper7();
  await window.Super7.open(files);
}
const Gallery = {
  urls: [],
  urlOf(blob) {
    const url = URL.createObjectURL(blob);
    this.urls.push(url);
    return url;
  },
  // Thumbnails for items: [{ name, mime, size, blob?, load?() }]. Returns the items it shows.
  render(box, items) {
    this.observer?.disconnect();
    box.innerHTML = '';
    const media = items.filter(isMediaFile);
    const fill = async (btn, f) => {
      const blob = f.blob || (f.load && (await f.load()));
      if (!blob) { btn.classList.add('gone'); return; }
      f.blob = blob;
      const video = /^video\//.test(mediaType(f));
      const el = document.createElement(video ? 'video' : 'img');
      if (video) { el.muted = true; el.preload = 'metadata'; el.playsInline = true; el.src = this.urlOf(blob) + '#t=0.1'; }
      else { el.alt = ''; el.decoding = 'async'; el.src = this.urlOf(blob); }
      // A photo this browser can't show (HEIC outside Safari): its name instead
      el.onerror = () => { el.remove(); btn.classList.add('no-preview'); };
      btn.prepend(el);
    };
    this.observer = 'IntersectionObserver' in window ? new IntersectionObserver((entries) => {
      for (const e of entries) {
        if (!e.isIntersecting) continue;
        this.observer.unobserve(e.target);
        fill(e.target, e.target._item).catch(() => {});
      }
    }, { root: box.closest('dialog'), rootMargin: '200px' }) : null;
    media.forEach((f, i) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'thumb';
      btn.title = f.name;
      btn.innerHTML = `<span class="thumb-name"></span>${/^video\//.test(mediaType(f)) ? '<span class="play" aria-hidden="true">▶</span>' : ''}`;
      $('.thumb-name', btn).textContent = f.name.split('/').pop();
      btn.setAttribute('aria-label', f.name);
      btn._item = f;
      btn.onclick = () => this.view(media, i);
      box.appendChild(btn);
      if (this.observer) this.observer.observe(btn);
      else fill(btn, f).catch(() => {});
    });
    // On iPhone the share sheet must open straight from the tap, so the files are read before Save all is tapped
    if (isIOS) media.slice(0, 60).forEach((f) => { if (!f.blob && f.load) f.load().then((b) => { if (b) f.blob = b; }).catch(() => {}); });
    return media;
  },
  clear() {
    this.observer?.disconnect();
    this.urls.forEach((u) => URL.revokeObjectURL(u));
    this.urls = [];
  },
  // Full size, one at a time
  async view(items, at) {
    const dlg = $('#dlg-viewer');
    const stage = $('.viewer-stage', dlg);
    let i = at;
    let url = null;
    const show = async () => {
      const f = items[i];
      stage.querySelector('video')?.pause();
      stage.innerHTML = '';
      if (url) { URL.revokeObjectURL(url); url = null; }
      $('.viewer-name', dlg).textContent = `${f.name.split('/').pop()} · ${i + 1} / ${items.length}`;
      $('[data-act=prev]', dlg).disabled = i === 0;
      $('[data-act=next]', dlg).disabled = i === items.length - 1;
      const blob = f.blob || (f.load && (await f.load()));
      if (items[i] !== f) return; // moved on meanwhile
      if (!blob) { stage.textContent = t('This file is no longer available'); return; }
      f.blob = blob;
      url = URL.createObjectURL(blob);
      const video = /^video\//.test(mediaType(f));
      const el = document.createElement(video ? 'video' : 'img');
      if (video) { el.controls = true; el.playsInline = true; el.autoplay = true; }
      else el.alt = f.name;
      el.onerror = () => { stage.textContent = t('This browser can\'t show this file. Save it to open it.'); };
      el.src = url;
      stage.appendChild(el);
      const save = $('[data-act=save]', dlg);
      save.textContent = canSaveToPhotos([{ ...f, blob }]) ? t('Save to Photos') : t('Save');
    };
    const go = (d) => { const n = i + d; if (n >= 0 && n < items.length) { i = n; show(); } };
    dlg.onclick = (e) => {
      const act = e.target.closest('[data-act]')?.dataset.act;
      if (act === 'prev') go(-1);
      if (act === 'next') go(1);
      if (act === 'close') dlg.close();
      if (act === 'save') {
        const f = items[i];
        if (!f.blob) return;
        if (canSaveToPhotos([f])) saveToPhotos([f]);
        else downloadBlob(f);
      }
    };
    // Right-to-left languages: the next one is on the left
    const rtl = document.documentElement.dir === 'rtl';
    dlg.onkeydown = (e) => {
      if (e.key === 'ArrowRight') go(rtl ? -1 : 1);
      if (e.key === 'ArrowLeft') go(rtl ? 1 : -1);
    };
    let x0 = null;
    stage.onpointerdown = (e) => { x0 = e.clientX; };
    stage.onpointerup = (e) => {
      if (x0 === null) return;
      const dx = e.clientX - x0;
      x0 = null;
      if (Math.abs(dx) > 50) go((dx < 0) !== rtl ? 1 : -1);
    };
    dlg.onclose = () => { stage.querySelector('video')?.pause(); stage.innerHTML = ''; if (url) URL.revokeObjectURL(url); url = null; };
    if (!dlg.open) dlg.showModal();
    await show();
  },
};

async function saveAlbum(files, btn) {
  const total = files.length;
  const progress = (n) => { btn.textContent = t('Saving {n} of {total}…', { n, total }); };
  if (isIOS && navigator.canShare) {
    const BATCH = 20;
    let at = btn.albumAt || 0;
    const batch = files.slice(at, at + BATCH);
    try {
      await navigator.share({ files: batch.map(toShareFile) });
    } catch (err) {
      if (err.name !== 'AbortError') toast(t('Could not open the Photos menu, so it was saved to Files instead'));
      if (err.name === 'AbortError') return;
      batch.forEach((f, i) => setTimeout(() => downloadBlob(f), i * 300));
    }
    at += batch.length;
    btn.albumAt = at < total ? at : 0;
    btn.textContent = at < total ? t('Save next ({n} of {total} saved)', { n: at, total }) : t('Saved to Photos');
    if (at >= total) toast(t('In Photos, select them and tap Add to Album to keep them together.'), 6000);
    return;
  }
  if (window.showDirectoryPicker && !window.showDirectoryPicker.android) {
    let dir;
    try {
      const root = await window.showDirectoryPicker({ id: 'omnibeam-album', mode: 'readwrite', startIn: 'pictures' });
      dir = await root.getDirectoryHandle(albumName(files), { create: true });
    } catch (err) {
      if (err.name === 'AbortError') return;
      dir = null;
    }
    if (dir) {
      btn.disabled = true;
      let n = 0;
      try {
        for (const f of files) {
          progress(n + 1);
          const name = safePath(f.name).split('/').pop();
          const out = await (await dir.getFileHandle(name, { create: true })).createWritable();
          await out.write(f.blob);
          await out.close();
          n++;
        }
        btn.textContent = t('Saved to the album {name}', { name: dir.name });
        toast(t('Saved to the album {name}', { name: dir.name }));
      } catch (err) {
        btn.disabled = false;
        btn.textContent = t('Save to gallery as an album');
        toast(t('Could not save') + ` (${err.message})`);
      }
      return;
    }
  }
  files.forEach((f, i) => setTimeout(() => downloadBlob({ name: safePath(f.name).split('/').pop(), blob: f.blob }), i * 400));
  btn.textContent = t('Saved to Downloads');
}

// History window, super upgrade of 2026-12-25: a summary line, counts on the tabs, filter chips (messages, photos,
// videos…, kept), sort, a file icon or photo thumbnail on each row, short times ("5 minutes ago"), a ⋯ menu on each
// file (Send to…, Share, Keep, Vault, Delete), Keep (📌 never deleted by Keep history), Undo after Delete and Clear
// all, the search words marked, / to search, and friendly empty pages. The extra parts are made here, not in
// index.html (the home page keeps under 1500 tags), and styled by histStyle().
const HIST_SORT_KEY = 'omnibeam-hist-sort';
function histStyle() {
  if (document.getElementById('hist-style')) return;
  const st = document.createElement('style');
  st.id = 'hist-style';
  st.textContent = `
#dlg-history .hist-sum { margin: -6px 0 12px; font-size: .85rem; }
#dlg-history .hist-sum:empty { display: none; }
#dlg-history .tab .tab-n { display: inline-block; min-width: 18px; margin-inline-start: 5px; padding: 0 5px; border-radius: 999px; font-size: .68rem; line-height: 17px; font-weight: 800; background: var(--accent-soft, rgba(124, 108, 255, .18)); color: var(--accent); vertical-align: 1px; }
#dlg-history .tab .tab-n:empty { display: none; }
#dlg-history .hist-tools { display: flex; flex-wrap: wrap; align-items: center; gap: 8px 14px; margin: 2px 0 10px; }
#dlg-history .hist-tools[hidden], #dlg-history .hist-chips[hidden] { display: none; }
#dlg-history .hist-tools label { display: flex; align-items: center; gap: 6px; margin: 0 !important; }
#dlg-history .hist-tools select { padding: 5px 10px; border: 0; border-radius: 999px; background: var(--bg); color: var(--fg); font: inherit; font-size: .82rem; box-shadow: var(--raise-sm); }
#dlg-history .hist-chips { display: flex; gap: 8px; overflow-x: auto; padding: 4px 2px 8px; margin: 0 0 4px; scrollbar-width: none; }
#dlg-history .hist-chips::-webkit-scrollbar { display: none; }
#dlg-history .hist-chip { flex: none; padding: 6px 12px; border: 0; border-radius: 999px; background: var(--bg); color: var(--fg); box-shadow: var(--raise-sm); font: inherit; font-size: .8rem; font-weight: 600; cursor: pointer; white-space: nowrap; }
#dlg-history .hist-chip b { margin-inline-start: 4px; color: var(--muted); font-weight: 700; }
#dlg-history .hist-chip[aria-pressed=true] { background: var(--accent); color: var(--accent-fg, #fff); box-shadow: none; }
#dlg-history .hist-chip[aria-pressed=true] b { color: inherit; opacity: .8; }
#dlg-history .hist-ico { flex: none; position: relative; width: 46px; height: 46px; border-radius: 13px; display: flex; align-items: center; justify-content: center; font-size: 1.3rem; overflow: hidden; background: rgba(138, 144, 166, .16); }
#dlg-history .hist-ico.t-img { background: rgba(34, 160, 107, .16); } #dlg-history .hist-ico.t-vid { background: rgba(229, 72, 77, .16); }
#dlg-history .hist-ico.t-aud { background: rgba(214, 64, 159, .16); } #dlg-history .hist-ico.t-doc { background: rgba(62, 99, 221, .16); }
#dlg-history .hist-ico.t-zip { background: rgba(194, 124, 14, .16); }
#dlg-history .received .item .hist-ico img { position: absolute; top: 0; left: 0; width: 100%; height: 100%; object-fit: cover; border-radius: 0; }
#dlg-history .hist-ico .pin { position: absolute; bottom: 1px; right: 1px; font-size: .7rem; line-height: 1; }
#dlg-history .received .item > .hist-ico + .info { flex-basis: calc(100% - 60px); }
@container (min-width: 501px) { #dlg-history .received .item > .hist-ico + .info { flex-basis: 160px; } }
#dlg-history .hist-name mark, #dlg-history .msg-text mark { background: rgba(255, 196, 0, .45); color: inherit; border-radius: 3px; padding: 0 1px; }
#dlg-history .hist-acts { display: flex; gap: 8px; align-items: center; margin-inline-start: auto; position: relative; }
@container (max-width: 500px) { #dlg-history .hist-acts { flex: 1 1 100%; } #dlg-history .hist-acts > .btn:not(.hist-more) { flex: 1 1 auto; } }
#dlg-history .hist-more { min-width: 40px; padding-inline: 10px; font-weight: 800; letter-spacing: .08em; }
#dlg-history .hist-menu { position: absolute; z-index: 5; top: calc(100% + 6px); right: 0; min-width: 190px; padding: 6px; border-radius: 16px; background: var(--bg); box-shadow: var(--raise-lg, 0 10px 30px rgba(0, 0, 0, .35)); display: grid; gap: 2px; }
[dir=rtl] #dlg-history .hist-menu { right: auto; left: 0; }
#dlg-history .hist-menu[hidden] { display: none; }
#dlg-history .hist-menu button { display: block; width: 100%; padding: 9px 12px; border: 0; border-radius: 10px; background: none; color: var(--fg); font: inherit; font-size: .9rem; text-align: start; cursor: pointer; }
#dlg-history .hist-menu button:hover, #dlg-history .hist-menu button:focus-visible { background: rgba(124, 108, 255, .14); outline: none; }
#dlg-history .hist-menu button.danger { color: var(--danger, #e5484d); }
#dlg-history .hist-left { color: var(--danger, #e5484d); }
#dlg-history .hist-empty { display: grid; justify-items: center; gap: 6px; text-align: center; padding: 22px 12px 10px; margin: 0; }
#dlg-history .hist-empty[hidden] { display: none; }
#dlg-history .hist-empty .he-ico { width: 64px; height: 64px; border-radius: 50%; display: flex; align-items: center; justify-content: center; font-size: 1.8rem; background: var(--bg); box-shadow: var(--inset-sm); margin-bottom: 6px; }
#dlg-history .hist-empty .he-title { color: var(--fg); font-size: 1.02rem; font-weight: 700; }
#dlg-history .hist-empty .he-text { max-width: 34ch; line-height: 1.45; }
#dlg-history .hist-undo { position: sticky; bottom: 0; z-index: 6; display: flex; align-items: center; gap: 12px; margin: 10px 0 0; padding: 10px 10px 10px 16px; border-radius: 16px; background: var(--fg); color: var(--bg); font-size: .9rem; box-shadow: 0 8px 24px rgba(0, 0, 0, .3); }
#dlg-history .hist-undo[hidden] { display: none; }
#dlg-history .hist-undo span { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
#dlg-history .hist-undo button { flex: none; padding: 6px 14px; border: 0; border-radius: 999px; background: none; color: var(--accent); font: inherit; font-weight: 800; cursor: pointer; }
#dlg-history .hist-msgs { display: flex; align-items: center; gap: 8px; margin: -4px 2px 10px; cursor: pointer; width: fit-content; }
#dlg-history .hist-msgs[hidden] { display: none; }
#dlg-history .hist-msgs input { width: 18px; height: 18px; margin: 0; accent-color: var(--accent); }
#dlg-history .recv-head { position: sticky; top: -6px; z-index: 2; padding: 6px 4px; background: var(--bg); }
`;
  document.head.appendChild(st);
}

function openHistory() {
  histStyle();
  const dlg = $('#dlg-history');
  const box = $('.received:not(.messages):not(.sent-list):not(.clip-list)', dlg);
  const msgBox = $('.messages', dlg);
  const sentBox = $('.sent-list', dlg);
  const clipBox = $('.clip-list', dlg);
  const galleryBox = $('.gallery', dlg);
  let tab = 'received';
  try { tab = localStorage.getItem(HISTORY_TAB_KEY) || 'received'; } catch {}
  if (!['received', 'gallery', 'sent', 'clips'].includes(tab)) tab = 'received';
  if (window.openHistory.tab) { tab = window.openHistory.tab; window.openHistory.tab = ''; }
  let galleryItems = [];
  let galleryCounted = false;
  const lang = document.documentElement.lang || undefined;
  // Search: names of files, devices and the words of messages, on the tab that is open (case and accents ignored)
  const search = $('.history-search input', dlg);
  search.value = '';
  let words = [];
  const fold = (x) => String(x || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  const hit = (...parts) => { const all = fold(parts.flat().join(' ')); return words.every((w) => all.includes(w)); };
  // The words searched for, marked in a name or message (only where they are written the same way, accents and all)
  const marked = (el, text, html) => {
    const typed = search.value.trim().split(/\s+/).filter((w) => w.length > 1).map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
    if (html) { el.innerHTML = linkify(text); if (!typed.length) return; } else { el.textContent = text; if (!typed.length) return; }
    const re = new RegExp('(' + typed.join('|') + ')', 'gi');
    const walk = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
    const nodes = [];
    while (walk.nextNode()) nodes.push(walk.currentNode);
    for (const n of nodes) {
      const parts = n.data.split(re);
      if (parts.length < 2) continue;
      const frag = document.createDocumentFragment();
      parts.forEach((p, i) => { if (!p) return; if (i % 2) { const m = document.createElement('mark'); m.textContent = p; frag.appendChild(m); } else frag.appendChild(document.createTextNode(p)); });
      n.replaceWith(frag);
    }
  };
  let shownCount = 0;
  const full = (at) => new Date(at).toLocaleString(lang, { weekday: 'short', month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
  // Short times: "now", "5 minutes ago", "3 hours ago", "yesterday", then the date (the full time on hover)
  let rtf = null;
  try { rtf = new Intl.RelativeTimeFormat(lang, { numeric: 'auto', style: 'long' }); } catch {}
  const when = (at) => {
    const s = (Date.now() - at) / 1000;
    if (rtf && s >= -60) {
      if (s < 45) return rtf.format(0, 'second');
      if (s < 3600) return rtf.format(-Math.round(s / 60), 'minute');
      if (s < 86400 && new Date(at).toDateString() === new Date().toDateString()) return rtf.format(-Math.round(s / 3600), 'hour');
      if (new Date(at).toDateString() === new Date(Date.now() - 864e5).toDateString()) return rtf.format(-1, 'day');
    }
    return new Date(at).toLocaleString(lang, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
  };
  // Group by date, type or device (2026-12-19): a heading before each group, the choice kept
  const RG_KEY = 'omnibeam-recv-group';
  let groupBy = '';
  try { groupBy = localStorage.getItem(RG_KEY) || ''; } catch {}
  let sortBy = 'new';
  try { sortBy = localStorage.getItem(HIST_SORT_KEY) || 'new'; } catch {}
  // Chat messages (received ones on Received, sent ones on Sent) are left out unless "Show chat messages" is on
  // (2026-12-25, Yazeed: History is for files; the chat already has the messages)
  const MSG_KEY = 'omnibeam-hist-msgs';
  let showMsgs = false;
  try { showMsgs = localStorage.getItem(MSG_KEY) === '1'; } catch {}
  let typeF = ''; // the chip picked: '' all, 'msg', 'pin' or a kind of file
  // The summary under the title, the counts on the tabs, the chips and the sort/group row: made once
  let sum = $('.hist-sum', dlg);
  if (!sum) {
    sum = document.createElement('p');
    sum.className = 'muted hist-sum';
    $('.tabs', dlg).before(sum);
    for (const b of dlg.querySelectorAll('[data-tab]')) { const n = document.createElement('span'); n.className = 'tab-n'; n.setAttribute('aria-hidden', 'true'); b.appendChild(n); }
  }
  let chips = $('.hist-chips', dlg);
  if (!chips) {
    chips = document.createElement('div');
    chips.className = 'hist-chips';
    chips.setAttribute('role', 'toolbar');
    $('.empty-history', dlg).after(chips);
  }
  let tools = $('.hist-tools', dlg);
  if (!tools) {
    tools = document.createElement('div');
    tools.className = 'hist-tools muted small';
    tools.innerHTML = '<label class="hist-sort"><span></span><select></select></label>';
    chips.after(tools);
  }
  let rg = $('.recv-group', dlg);
  if (!rg) {
    rg = document.createElement('label');
    rg.className = 'recv-group muted small';
    rg.innerHTML = '<span></span><select></select>';
  }
  if (rg.parentNode !== tools) { rg.style.cssText = ''; tools.appendChild(rg); }
  $('span', rg).textContent = t('Group by');
  const sel = $('select', rg);
  sel.innerHTML = '';
  for (const [v, label] of [['', t('Nothing')], ['date', t('Date')], ['type', t('Type')], ['device', t('Device')]]) sel.add(new Option(label, v, false, v === groupBy));
  sel.onchange = () => { groupBy = sel.value; try { localStorage.setItem(RG_KEY, groupBy); } catch {} render(); };
  $('.hist-sort span', tools).textContent = t('Sort');
  const sortSel = $('.hist-sort select', tools);
  sortSel.innerHTML = '';
  for (const [v, label] of [['new', t('Newest first')], ['old', t('Oldest first')], ['big', t('Largest first')], ['name', t('Name A to Z')]]) sortSel.add(new Option(label, v, false, v === sortBy));
  sortSel.onchange = () => { sortBy = sortSel.value; try { localStorage.setItem(HIST_SORT_KEY, sortBy); } catch {} render(); };
  // Undo bar (Delete and Clear all wait 6 s before they really delete) and the friendly empty pages
  let undoBar = $('.hist-undo', dlg);
  if (!undoBar) {
    undoBar = document.createElement('div');
    undoBar.className = 'hist-undo';
    undoBar.hidden = true;
    undoBar.setAttribute('role', 'status');
    undoBar.innerHTML = '<span></span><button type="button" data-act="undo"></button>';
    $('.history-note', dlg).before(undoBar);
  }
  $('button', undoBar).textContent = t('Undo');
  const EMPTY = {
    'empty-history': ['📥', t('Nothing received yet')],
    'empty-gallery': ['🖼️', t('No photos or videos yet')],
    'empty-sent': ['📤', t('Nothing sent yet')],
    'empty-clips': ['📋', t('No copied texts yet')],
  };
  for (const [cls, [ico, title]] of Object.entries(EMPTY)) {
    const p = $('.' + cls, dlg);
    if (!p.classList.contains('hist-empty')) {
      const text = p.textContent;
      p.classList.add('hist-empty');
      p.innerHTML = '<span class="he-ico" aria-hidden="true"></span><span class="he-title"></span><span class="he-text"></span>';
      $('.he-text', p).textContent = text;
    }
    $('.he-ico', p).textContent = ico;
    $('.he-title', p).textContent = title;
  }
  const TYPES = [['img', '🖼️ ' + t('Photos')], ['vid', '🎬 ' + t('Videos')], ['aud', '🎵 ' + t('Music and sound')], ['doc', '📄 ' + t('Documents')], ['zip', '🗜️ ' + t('Archives')], ['other', '📁 ' + t('Other files')]];
  const ICONS = { img: '🖼️', vid: '🎬', aud: '🎵', doc: '📄', zip: '🗜️', other: '📁' };
  const typeOf = (f) => {
    const m = f.mime || '', ext = (String(f.name).match(/\.(\w+)$/) || [])[1]?.toLowerCase() || '';
    if (/^image\//.test(m) || /^(jpe?g|png|gif|webp|heic|heif|avif|bmp|svg|dng|cr2|nef|arw)$/.test(ext)) return 'img';
    if (/^video\//.test(m) || /^(mp4|mov|m4v|webm|mkv|avi|3gp)$/.test(ext)) return 'vid';
    if (/^audio\//.test(m) || /^(mp3|m4a|wav|ogg|opus|flac|aac|m4r)$/.test(ext)) return 'aud';
    if (/pdf|word|excel|sheet|presentation|text\//.test(m) || /^(pdf|docx?|xlsx?|pptx?|txt|csv|odt|ods|odp|rtf|md|epub)$/.test(ext)) return 'doc';
    if (/zip|rar|7z|tar|gzip/.test(m) || /^(zip|rar|7z|tar|gz|tgz)$/.test(ext)) return 'zip';
    return 'other';
  };
  const dayName = (at) => {
    const d = new Date(at), now = new Date();
    if (d.toDateString() === now.toDateString()) return t('Today');
    if (d.toDateString() === new Date(now - 864e5).toDateString()) return t('Yesterday');
    return d.toLocaleDateString(lang || [], { weekday: 'long', day: 'numeric', month: 'long' });
  };
  const groupKey = (f) => (groupBy === 'date' ? dayName(f.at) : groupBy === 'type' ? typeOf(f) : groupBy === 'device' ? f.from : '');
  const groupLabel = (k) => (groupBy === 'type' ? (TYPES.find((x) => x[0] === k) || TYPES[5])[1] : groupBy === 'device' ? '💻 ' + k : '📅 ' + k);
  const grouped = (list) => {
    if (!groupBy) return list;
    const map = new Map();
    if (groupBy === 'type') for (const [k] of TYPES) map.set(k, []);
    for (const f of list) { const k = groupKey(f); if (!map.has(k)) map.set(k, []); map.get(k).push(f); }
    return [...map.values()].flat();
  };
  const sorted = (list) => {
    const out = [...list];
    if (sortBy === 'old') out.sort((a, b) => a.at - b.at);
    else if (sortBy === 'big') out.sort((a, b) => (b.size || 0) - (a.size || 0));
    else if (sortBy === 'name') out.sort((a, b) => String(a.name).localeCompare(String(b.name), lang, { numeric: true, sensitivity: 'base' }));
    else out.sort((a, b) => b.at - a.at);
    return out;
  };
  // Deleting waits a moment so it can be undone: the rows are hidden at once, really deleted after 6 s, when another
  // delete comes or when the window closes
  const gone = new Set();
  const keyOf = { f: (f) => 'f:' + (f.id || f.at + '/' + f.name), m: (m) => 'm:' + m.at + '/' + m.text, s: (e) => 's:' + e.id, c: (c) => 'c:' + c.id };
  let undo = null;
  const commitUndo = () => {
    if (!undo) return;
    const u = undo;
    undo = null;
    clearTimeout(u.timer);
    undoBar.hidden = true;
    for (const x of u.list) { gone.delete(x.key); try { x.commit(); } catch {} }
  };
  const drop = (list, label) => {
    if (!list.length) return;
    commitUndo();
    list.forEach((x) => gone.add(x.key));
    undo = { list, timer: setTimeout(() => { commitUndo(); if (dlg.open) render(); }, 6000) };
    $('span', undoBar).textContent = label;
    $('button', undoBar).hidden = false;
    undoBar.hidden = false;
    render();
  };
  const dropFile = (f) => drop([{ key: keyOf.f(f), commit: () => History.remove(f) }], t('Deleted') + ': ' + f.name);
  const say = (text) => {
    commitUndo();
    $('span', undoBar).textContent = text;
    $('button', undoBar).hidden = true;
    undoBar.hidden = false;
    clearTimeout(say.timer);
    say.timer = setTimeout(() => { if (!undo) undoBar.hidden = true; }, 3500);
  };
  const live = {
    files: () => History.items.filter((f) => !gone.has(keyOf.f(f))),
    msgs: () => (showMsgs ? Messages.items.filter((m) => !gone.has(keyOf.m(m))) : []),
    sent: () => Sent.items.filter((e) => !gone.has(keyOf.s(e)) && (showMsgs || e.text === undefined)),
    clips: () => ClipHistory.items.filter((c) => !gone.has(keyOf.c(c))),
  };
  // Keep: a file marked 📌 stays until it is deleted, whatever Keep history says (app.js History.load/prune skip pin)
  const togglePin = (f) => {
    History.sync();
    const it = History.items.find((x) => x === f || (f.id && x.id === f.id));
    if (!it) return;
    if (it.pin) delete it.pin; else it.pin = 1;
    History.save();
    say(it.pin ? '📌 ' + t('Kept until you delete it') : t('Deleted after {time} like the rest', { time: keepText() }));
    render();
  };
  // Photo thumbnails, read from storage only when the row comes into view; let go when the list is drawn again
  let urls = [];
  let seen = null;
  const freeThumbs = () => { urls.forEach((u) => URL.revokeObjectURL(u)); urls = []; seen?.disconnect(); seen = null; };
  const thumb = (ico, f) => {
    if (typeOf(f) !== 'img' || !window.IntersectionObserver || /heic|heif|dng|cr2|nef|arw/i.test(f.mime + f.name)) return;
    if (!seen) {
      seen = new IntersectionObserver((list) => {
        for (const en of list) {
          if (!en.isIntersecting) continue;
          seen.unobserve(en.target);
          const el = en.target;
          History.blobOf(el._f).then((b) => {
            if (!b || b.size > 30e6 || !el.isConnected) return;
            const u = URL.createObjectURL(b);
            urls.push(u);
            const img = new Image();
            img.alt = '';
            img.decoding = 'async';
            img.onload = () => el.prepend(img);
            img.src = u;
          }, () => {});
        }
      }, { root: dlg, rootMargin: '200px' });
    }
    ico._f = f;
    seen.observe(ico);
  };
  // The ⋯ menu of a file: one open at a time, closed by a tap outside or Escape
  const closeMenus = () => { for (const m of dlg.querySelectorAll('.hist-menu:not([hidden])')) { m.hidden = true; m.previousElementSibling?.setAttribute('aria-expanded', 'false'); } };
  const menuFor = (f, row) => {
    const wrap = document.createElement('div');
    wrap.className = 'hist-acts';
    const more = document.createElement('button');
    more.type = 'button';
    more.className = 'btn ghost small hist-more';
    more.textContent = '⋯';
    more.title = t('More');
    more.setAttribute('aria-label', t('More') + ': ' + f.name);
    more.setAttribute('aria-haspopup', 'menu');
    more.setAttribute('aria-expanded', 'false');
    const menu = document.createElement('div');
    menu.className = 'hist-menu';
    menu.setAttribute('role', 'menu');
    menu.hidden = true;
    const add = (label, fn, cls) => {
      const b = document.createElement('button');
      b.type = 'button';
      if (cls) b.className = cls;
      b.textContent = label;
      b.onclick = (e) => { e.stopPropagation(); closeMenus(); fn(); };
      menu.appendChild(b);
      return b;
    };
    // Send it on to a device here (or back)
    add('📲 ' + t('Send to…'), () => forwardReceived(f, () => { History.remove(f); render(); })).dataset.fwd = f.id || '';
    if (navigator.canShare) {
      add('↗️ ' + t('Share'), async () => {
        const blob = await History.blobOf(f);
        if (!blob) return toast(t('This file is no longer available'));
        const file = new File([blob], String(f.name).split('/').pop(), { type: f.mime || blob.type || '' });
        if (!navigator.canShare({ files: [file] })) return say(t('These files can\'t be shared from this browser. Use Save instead.'));
        navigator.share({ files: [file] }).catch(() => {});
      });
    }
    add(f.pin ? '📍 ' + t('Stop keeping') : '📌 ' + t('Keep'), () => togglePin(f)).dataset.pin = f.pin ? '1' : '';
    // Move it to the Private vault (super10.js): encrypted there with a PIN, gone from Received
    add('🔒 ' + t('Vault'), async () => {
      const blob = await History.blobOf(f);
      if (!blob) return toast(t('This file is no longer available'));
      dlg.close();
      await loadScript('/super10.js?v=3');
      await window.Super10.vault([{ name: f.name, mime: f.mime, blob }], () => History.remove(f));
    }).title = t('Move to the private vault');
    add('🗑️ ' + t('Delete'), () => dropFile(f), 'danger');
    more.onclick = (e) => {
      e.stopPropagation();
      const open = menu.hidden;
      closeMenus();
      menu.hidden = !open;
      more.setAttribute('aria-expanded', String(open));
      if (open) menu.querySelector('button')?.focus();
    };
    menu.onkeydown = (e) => {
      const items = [...menu.querySelectorAll('button')];
      const i = items.indexOf(document.activeElement);
      if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); closeMenus(); more.focus(); }
      if (e.key === 'ArrowDown') { e.preventDefault(); items[(i + 1) % items.length].focus(); }
      if (e.key === 'ArrowUp') { e.preventDefault(); items[(i - 1 + items.length) % items.length].focus(); }
    };
    wrap.append(more, menu);
    row.addEventListener('keydown', (e) => { if (e.key === 'Delete' && e.target === row) dropFile(f); });
    return wrap;
  };
  const leftText = (f) => {
    if (f.pin) return '';
    const left = f.at + keepMs() - Date.now();
    if (left > 864e5 || !rtf) return '';
    return left < 36e5 ? rtf.format(Math.max(1, Math.round(left / 6e4)), 'minute') : rtf.format(Math.round(left / 36e5), 'hour');
  };
  const renderChips = (files, msgs) => {
    const counts = { msg: msgs.length, pin: files.filter((f) => f.pin).length };
    for (const f of files) { const k = typeOf(f); counts[k] = (counts[k] || 0) + 1; }
    const list = [['', t('All'), files.length + msgs.length], ['msg', '💬 ' + t('Messages'), counts.msg], ...TYPES.map(([k, l]) => [k, l, counts[k] || 0]), ['pin', '📌 ' + t('Kept'), counts.pin]]
      .filter(([k, , n]) => k === '' || n > 0);
    if (typeF && !list.some(([k]) => k === typeF)) typeF = '';
    chips.hidden = list.length < 3;
    chips.innerHTML = '';
    for (const [k, label, n] of list) {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'hist-chip';
      b.dataset.type = k;
      b.setAttribute('aria-pressed', String(k === typeF));
      b.textContent = label;
      const c = document.createElement('b');
      c.textContent = n;
      b.appendChild(c);
      b.onclick = () => { typeF = k; render(); };
      chips.appendChild(b);
    }
  };
  const renderReceived = () => {
    box.innerHTML = '';
    msgBox.innerHTML = '';
    Messages.load();
    freeThumbs();
    const allFiles = live.files();
    const allMsgs = live.msgs();
    $('.empty-history', dlg).hidden = allFiles.length + allMsgs.length > 0;
    renderChips(allFiles, allMsgs);
    const msgs = typeF && typeF !== 'msg' ? [] : allMsgs.filter((m) => hit(m.text, m.from));
    const recv = typeF === 'msg' ? [] : sorted(allFiles.filter((f) => (!typeF || (typeF === 'pin' ? f.pin : typeOf(f) === typeF)) && hit(f.name, f.from, PhotoText.of(f))));
    tools.hidden = allFiles.length < 2 || typeF === 'msg';
    rg.hidden = false;
    shownCount = msgs.length + recv.length;
    $('.messages-title', dlg).hidden = msgs.length === 0;
    for (const m of msgs) {
      const item = document.createElement('div');
      item.className = 'item message';
      const info = document.createElement('div');
      info.className = 'info';
      info.innerHTML = '<div class="msg-text"></div><div class="muted"></div>';
      marked(info.children[0], m.text, true);
      info.children[1].textContent = `${t('from {name}', { name: m.from })} · ${when(m.at)}`;
      info.children[1].title = full(m.at);
      const copy = document.createElement('button');
      copy.className = 'btn small';
      copy.textContent = t('Copy');
      copy.onclick = () => navigator.clipboard.writeText(m.text).then(() => say('✓ ' + t('Copied to clipboard')), () => toast(t('Could not copy')));
      const del = document.createElement('button');
      del.className = 'btn ghost small';
      del.textContent = t('Delete');
      del.onclick = () => drop([{ key: keyOf.m(m), commit: () => Messages.remove(m) }], t('Deleted') + ': ' + m.text.slice(0, 60));
      // Messages are read and answered in the chat of the device: the row (or its Chat button) opens it
      const chat = document.createElement('button');
      chat.className = 'btn small';
      chat.textContent = t('Chat');
      chat.dataset.chat = m.pair ? 'p:' + m.pair : 'n:' + m.from;
      const toChat = () => { dlg.close(); openChatByKey(chat.dataset.chat); };
      chat.onclick = toChat;
      info.classList.add('msg-open');
      info.onclick = (e) => { if (!e.target.closest('a')) toChat(); };
      item.append(info, chat, copy, del);
      msgBox.appendChild(item);
    }
    let lastKey = null;
    for (const f of grouped(recv)) {
      if (groupBy && groupKey(f) !== lastKey) {
        lastKey = groupKey(f);
        const h = document.createElement('div');
        h.className = 'h4 recv-head';
        h.setAttribute('role', 'heading');
        h.setAttribute('aria-level', '4');
        h.style.cssText = 'margin: 12px 0 4px; font-weight: 700';
        h.textContent = groupLabel(lastKey) + ' · ' + recv.filter((x) => groupKey(x) === lastKey).length;
        box.appendChild(h);
      }
      const item = document.createElement('div');
      item.className = 'item hist-file' + (f.pin ? ' pinned' : '');
      item.tabIndex = 0;
      const kind = typeOf(f);
      const ico = document.createElement('div');
      ico.className = 'hist-ico t-' + kind;
      ico.setAttribute('aria-hidden', 'true');
      ico.textContent = ICONS[kind];
      if (f.pin) { const p = document.createElement('span'); p.className = 'pin'; p.textContent = '📌'; ico.appendChild(p); }
      thumb(ico, f);
      const info = document.createElement('div');
      info.className = 'info';
      info.innerHTML = '<div class="hist-name"></div><div class="muted"></div>';
      marked(info.children[0], f.name);
      info.children[0].title = f.name;
      const meta = info.children[1];
      meta.textContent = `${formatSize(f.size)} · ${t('from {name}', { name: f.from })} · ${when(f.at)}`;
      meta.title = full(f.at);
      const left = leftText(f);
      if (left) {
        const l = document.createElement('span');
        l.className = 'hist-left';
        l.textContent = ' · ⏳ ' + left;
        l.title = t('Deleted automatically {when}', { when: left });
        meta.appendChild(l);
      }
      item.append(ico, info);
      const loadIt = () => History.blobOf(f).then((blob) => {
        if (blob) return blob;
        toast(t('This file is no longer available')); History.remove(f); render();
        return null;
      });
      const acts = menuFor(f, item);
      if (previewKind(f)) acts.prepend(previewButton(f, loadIt));
      acts.insertBefore(saveButton(f, loadIt), acts.querySelector('.hist-more'));
      item.append(acts);
      item._edFile = f;
      box.appendChild(item);
    }
    // 2026-12-20: tick several and Save, Send to…, Share or Delete them together (Delete can be undone too)
    edSelect(box, {
      load: (f) => History.blobOf(f),
      remove: (list) => drop(list.map((f) => ({ key: keyOf.f(f), commit: () => History.remove(f) })), t('{n} deleted', { n: list.length })),
      after: () => render(),
    });
  };
  const renderGallery = () => {
    Gallery.clear();
    const items = live.files().filter((f) => hit(f.name, f.from, PhotoText.of(f))).map((f) => ({ name: f.name, mime: f.mime, size: f.size, blob: f.blob, load: () => History.blobOf(f) }));
    galleryItems = Gallery.render(galleryBox, items);
    if (!galleryCounted && galleryItems.length) { galleryCounted = true; wsSend({ type: 'stat', kind: 'gallery' }); }
    $('.empty-gallery', dlg).hidden = galleryItems.length > 0 || words.length > 0;
    shownCount = galleryItems.length;
  };
  const results = { ok: '✓ ' + t('Sent'), declined: t('Declined'), failed: t('Not finished'), cancelled: t('Cancelled') };
  const renderSent = () => {
    Sent.load();
    sentBox.innerHTML = '';
    const all = live.sent();
    $('.empty-sent', dlg).hidden = all.length > 0;
    const list = all.filter((e) => hit(e.text, e.to, (e.files || []).map((f) => f.name)));
    shownCount = list.length;
    for (const e of list) {
      const item = document.createElement('div');
      item.className = 'item sent ' + (e.result || '');
      const info = document.createElement('div');
      info.className = 'info';
      info.innerHTML = `<div${e.text !== undefined ? ' class="msg-text"' : ''}></div><div class="muted"></div>`;
      const files = e.files || [];
      marked(info.children[0], e.text !== undefined ? e.text
        : files.length === 1 && e.n === 1 ? files[0].name
        : t('{n} files', { n: e.n }) + ': ' + files.slice(0, 3).map((f) => f.name.split('/').pop()).join(', ') + (e.n > 3 ? '…' : ''));
      info.children[1].textContent = [e.text !== undefined ? t('Message') : formatSize(e.bytes || 0), t('to {name}', { name: e.to }), when(e.at), results[e.result] || '', e.result === 'failed' && e.why ? e.why : '']
        .filter(Boolean).join(' · ');
      info.children[1].title = full(e.at);
      const again = document.createElement('button');
      again.className = 'btn small';
      again.dataset.again = e.id;
      again.textContent = t('Send again');
      again.title = e.text !== undefined || sentFiles.has(e.id) || e.kept ? '' : t('You will choose the files again');
      again.onclick = () => sendAgain(e);
      const del = document.createElement('button');
      del.className = 'btn ghost small';
      del.textContent = t('Delete');
      del.onclick = () => drop([{ key: keyOf.s(e), commit: () => Sent.remove(e.id) }], t('Deleted'));
      item.append(info, again, del);
      sentBox.appendChild(item);
    }
  };
  const renderClips = () => {
    ClipHistory.load();
    clipBox.innerHTML = '';
    const all = live.clips();
    $('.empty-clips', dlg).hidden = all.length > 0;
    const clips = all.filter((c) => hit(c.text, c.who));
    shownCount = clips.length;
    for (const c of clips) {
      const item = document.createElement('div');
      item.className = 'item message clip ' + c.dir;
      const info = document.createElement('div');
      info.className = 'info';
      info.innerHTML = '<div class="msg-text"></div><div class="muted"></div>';
      marked(info.children[0], c.text.length > 400 ? c.text.slice(0, 400) + '…' : c.text);
      info.children[1].textContent = `${c.dir === 'in' ? '↓ ' + t('from {name}', { name: c.who }) : '↑ ' + t('to {name}', { name: c.who })} · ${when(c.at)}`;
      info.children[1].title = full(c.at);
      const copy = document.createElement('button');
      copy.className = 'btn small ghost';
      copy.textContent = t('Copy');
      copy.onclick = () => navigator.clipboard.writeText(c.text).then(() => { lastClip = c.text; say('✓ ' + t('Copied to clipboard')); }, () => toast(t('Could not copy')));
      const again = document.createElement('button');
      again.className = 'btn small';
      again.dataset.clipAgain = c.id;
      again.textContent = t('Send again');
      again.onclick = () => resendClip(c.text);
      const del = document.createElement('button');
      del.className = 'btn ghost small';
      del.textContent = t('Delete');
      del.onclick = () => drop([{ key: keyOf.c(c), commit: () => ClipHistory.remove(c.id) }], t('Deleted'));
      // 2026-12-21: tidy it in File tools, Clean up text (JSON, links without tracking, plain text)
      const tidy = document.createElement('button');
      tidy.className = 'btn ghost small';
      tidy.dataset.clipClean = c.id;
      tidy.textContent = t('Clean up');
      tidy.onclick = () => { dlg.close(); openTextClean(c.text); };
      item.append(info, copy, tidy, again, del);
      clipBox.appendChild(item);
    }
  };
  const render = () => {
    for (const b of dlg.querySelectorAll('[data-tab]')) b.setAttribute('aria-selected', String(b.dataset.tab === tab));
    for (const pane of dlg.querySelectorAll('[data-pane]')) pane.hidden = pane.dataset.pane !== tab;
    if (tab !== 'received') { freeThumbs(); chips.hidden = true; tools.hidden = true; }
    if (tab === 'received') renderReceived();
    if (tab === 'gallery') renderGallery();
    if (tab === 'sent') renderSent();
    if (tab === 'clips') renderClips();
    Messages.load();
    Sent.load();
    const files = live.files(), msgs = live.msgs(), sent = live.sent(), clipList = live.clips();
    const media = files.filter((f) => /^(image|video)\//.test(f.mime || '') || ['img', 'vid'].includes(typeOf(f)));
    const counts = { received: files.length + msgs.length, gallery: tab === 'gallery' ? galleryItems.length : media.length, sent: sent.length, clips: clipList.length };
    for (const b of dlg.querySelectorAll('[data-tab]')) $('.tab-n', b).textContent = counts[b.dataset.tab] ? (counts[b.dataset.tab] > 99 ? '99+' : counts[b.dataset.tab]) : '';
    const count = counts[tab];
    // The summary: how many, how much space they take on this device, how many are kept
    const bytes = files.reduce((s, f) => s + (f.size || 0), 0);
    const pins = files.filter((f) => f.pin).length;
    sum.textContent = tab === 'sent' || tab === 'clips' ? ''
      : [files.length ? '📁 ' + files.length + ' · ' + formatSize(bytes) : '', msgs.length ? '💬 ' + msgs.length : '', pins ? '📌 ' + pins : ''].filter(Boolean).join('  ·  ');
    sum.title = files.length ? t('Space used on this device: {size}', { size: formatSize(bytes) }) : '';
    const note = $('.history-note', dlg);
    note.textContent = tab === 'clips'
      ? (ClipHistory.on ? t('The last {n} texts sent or received with Clipboard sync, kept only on this device.', { n: CLIPS_MAX }) : t('Clipboard history is off (Settings).'))
      : tab === 'sent'
      ? (window.indexedDB ? t('Kept on this device for {time}, with the files themselves up to 50 MB a send, so Send again works after a reload.', { time: keepText() })
        : t('Names and sizes are kept for {time}. The files themselves only while this page is open.', { time: keepText() }))
      : Store.kind === 'memory'
      ? t('This browser can\'t store files, so this list is cleared when you close or reload the page.')
      : t('Files are kept on this device for {time}.', { time: keepText() }) + (files.length && tab === 'received' ? ' ' + t('Tap ⋯ and Keep to keep a file longer.') : '');
    // An empty page already says how long things stay: the note under it is only for lists (and Clipboard sync off)
    note.hidden = count === 0 && !(tab === 'clips' && !ClipHistory.on) && Store.kind !== 'memory';
    $('[data-act=clear]', dlg).hidden = tab === 'gallery' || count === 0;
    let mt = $('.hist-msgs', dlg);
    if (!mt) {
      mt = document.createElement('label');
      mt.className = 'hist-msgs muted small';
      mt.innerHTML = '<input type="checkbox"> <span></span>';
      $('.history-search', dlg).after(mt);
    }
    $('span', mt).textContent = t('Show chat messages');
    const mtBox = $('input', mt);
    mtBox.checked = showMsgs;
    mtBox.onchange = () => { showMsgs = mtBox.checked; try { localStorage.setItem(MSG_KEY, showMsgs ? '1' : '0'); } catch {} typeF = ''; render(); };
    mt.hidden = tab === 'received' ? !Messages.items.length : tab === 'sent' ? !Sent.items.some((e) => e.text !== undefined) : true;
    // The search box once there is something to search; "No matches" when nothing fits the words
    const anything = files.length + msgs.length + sent.length + clipList.length > 0 || !mt.hidden;
    $('.history-search', dlg).hidden = !anything && !words.length;
    // Search the words in photos too (2026-12-10): offered on Received and Gallery while some photos aren't read yet
    let pw = $('.photo-words', dlg);
    if (!pw) {
      pw = document.createElement('p');
      pw.className = 'photo-words';
      pw.hidden = true;
      pw.innerHTML = '<button type="button" class="btn ghost small" data-act="photo-words"></button> <span class="muted small photo-words-state" role="status"></span>';
      $('.history-none', dlg).after(pw);
    }
    // Find a photo by describing it (ai.js, 2026-12-13): AI on this device, for received photos
    let pf = $('.photo-find', dlg);
    if (!pf) {
      pf = document.createElement('p');
      pf.className = 'photo-find';
      pf.innerHTML = '<button type="button" class="btn ghost small" data-act="photo-find"></button>';
      $('.history-none', dlg).after(pf);
    }
    $('button', pf).textContent = '✨ ' + t('Find a photo by describing it');
    pf.hidden = IS_TV || (tab !== 'received' && tab !== 'gallery') || !History.items.some((f) => /^image\//.test(f.mime || f.type || ''));
    // Photos on a map (2026-12-17, super7.js): where the received photos were taken, for those that kept their place
    let pm = $('.photo-map', dlg);
    if (!pm) {
      pm = document.createElement('p');
      pm.className = 'photo-map';
      pm.innerHTML = '<button type="button" class="btn ghost small" data-act="photo-map"></button>';
      pf.after(pm);
    }
    $('button', pm).textContent = '🗺️ ' + t('Photos on a map');
    pm.hidden = IS_TV || tab !== 'gallery' || !History.items.some((f) => /^image\//.test(f.mime || f.type || ''));
    const unread = (tab === 'received' || tab === 'gallery') && PhotoText.able() ? PhotoText.unread(History.items).length : 0;
    pw.hidden = !PhotoText.busy && (!unread || (tab !== 'received' && tab !== 'gallery'));
    if (!PhotoText.busy) $('button', pw).textContent = t('Search the words in {n} photos too', { n: unread });
    $('button', pw).hidden = PhotoText.busy;
    const none = $('.history-none', dlg);
    none.hidden = !(words.length || typeF) || shownCount > 0 || (tab !== 'gallery' && count === 0);
    none.textContent = words.length ? t('Nothing matches “{q}”', { q: search.value.trim() }) : '';
    $('[data-act=gallery-save]', dlg).hidden = tab !== 'gallery' || galleryItems.length === 0;
    $('[data-act=gallery-save]', dlg).textContent = canSaveToPhotos(galleryItems.filter((f) => f.blob)) && galleryItems.every((f) => f.blob)
      ? t('Save all to Photos') : t('Save all');
    $('[data-act=export]', dlg).hidden = files.length + msgs.length + sent.length === 0;
  };
  search.oninput = () => {
    words = fold(search.value).split(/\s+/).filter(Boolean);
    render();
  };
  search.onkeydown = (e) => { if (e.key === 'Escape' && search.value) { e.preventDefault(); e.stopPropagation(); search.value = ''; search.oninput(); } };
  render();
  History.onChange = () => { if (tab !== 'gallery') render(); };
  ClipHistory.onChange = () => { if (tab === 'clips') render(); };
  dlg.onclose = () => { commitUndo(); freeThumbs(); History.onChange = ClipHistory.onChange = null; Gallery.clear(); dlg.onkeydown = null; };
  // "/" (or Ctrl/⌘+F) jumps to the search box; Escape closes an open ⋯ menu before the window
  dlg.onkeydown = (e) => {
    const typing = /^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName);
    if (!typing && (e.key === '/' || ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'f')) && !$('.history-search', dlg).hidden) { e.preventDefault(); search.focus(); search.select(); }
    if (e.key === 'Escape' && dlg.querySelector('.hist-menu:not([hidden])')) { e.preventDefault(); closeMenus(); }
  };
  dlg.onclick = async (e) => {
    if (!e.target.closest('.hist-menu, .hist-more')) closeMenus();
    if (e.target.closest('[data-act=undo]')) {
      if (!undo) return;
      clearTimeout(undo.timer);
      undo.list.forEach((x) => gone.delete(x.key));
      undo = null;
      undoBar.hidden = true;
      render();
      return;
    }
    if (e.target.closest('[data-act=photo-map]')) { photoMap().catch((err) => toast(err.message)); return; }
    if (e.target.closest('[data-act=photo-find]')) { loadAi().then(() => window.Ai.openPhotoFind(), (err) => toast(err.message)); return; }
    if (e.target.closest('[data-act=photo-words]')) {
      const state = $('.photo-words-state', dlg);
      const n = await PhotoText.readAll((done, all) => { state.textContent = done < all ? t('Reading the words in photos… {n} of {all}', { n: done + 1, all }) : ''; render(); });
      state.textContent = n ? '✓ ' + t('Done. You can now search the words in {n} photos.', { n }) : '';
      render();
      return;
    }
    const tabBtn = e.target.closest('[data-tab]');
    if (tabBtn) {
      tab = tabBtn.dataset.tab;
      try { localStorage.setItem(HISTORY_TAB_KEY, tab); } catch {}
      render();
      return;
    }
    const act = e.target.dataset?.act;
    // (deletes waiting for Undo go now: the close event comes a moment later)
    if (act === 'close') { commitUndo(); dlg.close(); }
    if (act === 'export') exportHistory();
    if (act === 'clear') {
      // Clear all can be undone for a few seconds too; files marked Keep stay unless they are all that is left
      let list;
      if (tab === 'sent') list = live.sent().map((x) => ({ key: keyOf.s(x), commit: () => Sent.remove(x.id) }));
      else if (tab === 'clips') list = live.clips().map((x) => ({ key: keyOf.c(x), commit: () => ClipHistory.remove(x.id) }));
      else {
        const files = live.files();
        const loose = files.filter((f) => !f.pin);
        list = [...(loose.length ? loose : files).map((f) => ({ key: keyOf.f(f), commit: () => History.remove(f) })),
          ...live.msgs().map((m) => ({ key: keyOf.m(m), commit: () => Messages.remove(m) }))];
      }
      drop(list, t('{n} deleted', { n: list.length }));
    }
    if (act === 'gallery-save') {
      const btn = e.target;
      // Photos and videos still on disk are read first (they're already read on iPhone, see Gallery.render)
      if (!isIOS) await Promise.all(galleryItems.map(async (f) => { if (!f.blob) f.blob = await f.load(); }));
      const files = galleryItems.filter((f) => f.blob);
      if (files.length) saveAllFiles(files, btn);
    }
  };
  // Arrow keys move between the tabs
  dlg.querySelector('.tabs').onkeydown = (e) => {
    if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return;
    const tabs = [...dlg.querySelectorAll('[data-tab]')];
    const next = tabs[(tabs.indexOf(document.activeElement) + ((e.key === 'ArrowRight') !== (document.documentElement.dir === 'rtl') ? 1 : tabs.length - 1)) % tabs.length];
    next?.focus();
    next?.click();
  };
  dlg.showModal();
}

function askAccept(peer, files, dups = []) {
  peer.acceptSkip = null;
  peer.acceptPick = null;
  if (chatShowing(peer) && window.Chat.ask) return window.Chat.ask(peer, files);
  const dlg = $('#dlg-request');
  $('.who', dlg).textContent = peer.info.name;
  thumbStrip($('.req-thumbs', dlg), files);
  const list = $('.file-list', dlg);
  list.innerHTML = '';
  const shown = files.length > 60 ? files.slice(0, 50) : files;
  const rows = shown.map((f, i) => [f.name + (dups.includes(i) ? ` (${t('already here')})` : ''), formatSize(f.size)]);
  const dupBox = $('.req-dups', dlg);
  dupBox.hidden = !dups.length;
  if (dups.length) {
    $('span', dupBox).textContent = t('Skip {n} file(s) you already have (same name and size)', { n: dups.length });
    $('#req-skip').checked = Dups.on();
  }
  if (shown.length < files.length) {
    rows.push([t('… and {n} more', { n: files.length - shown.length }), formatSize(files.slice(shown.length).reduce((s, f) => s + f.size, 0))]);
  }
  if (files.length > 1) rows.push([t('{n} files in total', { n: files.length }), formatSize(files.reduce((s, f) => s + f.size, 0))]);
  const mob = $('.req-mobile', dlg);
  mob.hidden = !MobileData.asks(files);
  if (!mob.hidden) mob.textContent = '📶 ' + t('You are on mobile data: accepting uses {size} of it.', { size: formatSize(MobileData.total(files)) });
  // Pick which files to take (2026-12-11, as LocalSend and Quick Share do): a tick box on each file when there are a
  // few; the ones taken off are skipped like files this device already has (the sender sends only the rest)
  const pickable = files.length > 1 && shown.length === files.length;
  const acceptBtn = $('[data-act=accept]', dlg);
  acceptBtn.disabled = false;
  rows.forEach(([name, size], i) => {
    const li = document.createElement('li');
    li.innerHTML = '<span></span><span></span>';
    if (pickable && i < files.length) {
      li.innerHTML = '<label class="req-pick-row"><input type="checkbox" class="req-pick" checked> <span></span></label><span></span>';
      li.querySelector('.req-pick').dataset.i = i;
      li.querySelector('label span').textContent = name;
    } else li.children[0].textContent = name;
    li.lastElementChild.textContent = size;
    // 2026-12-20: a type badge (JPG, PDF, MP4…) on each file
    if (i < shown.length) {
      const b = edBadge(shown[i].name, shown[i].mime || shown[i].type);
      if (li.querySelector('.req-pick')) li.querySelector('.req-pick').after(b); else li.children[0].prepend(b);
    }
    if (pickable && i === files.length) li.className = 'req-pick-total';
    list.appendChild(li);
  });
  if (pickable) {
    if (!document.getElementById('req-pick-style')) {
      const st = document.createElement('style');
      st.id = 'req-pick-style';
      st.textContent = '.req-pick-row{display:flex;align-items:center;gap:8px;min-width:0;overflow:hidden;font-weight:700;cursor:pointer}.req-pick-row span{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.req-pick{flex:none;width:18px;height:18px;margin:0}.file-list li.off .req-pick-row span{opacity:.5;text-decoration:line-through}';
      document.head.appendChild(st);
    }
    list.onchange = () => {
      const picks = [...list.querySelectorAll('.req-pick')];
      const on = picks.filter((b) => b.checked).map((b) => Number(b.dataset.i));
      picks.forEach((b) => b.closest('li').classList.toggle('off', !b.checked));
      const total = list.querySelector('.req-pick-total');
      const size = formatSize(on.reduce((s, i) => s + files[i].size, 0));
      if (total) {
        total.firstElementChild.textContent = on.length === files.length ? t('{n} files in total', { n: files.length }) : t('{n} of {total} files picked', { n: on.length, total: files.length });
        total.lastElementChild.textContent = size;
      }
      acceptBtn.disabled = !on.length;
      acceptBtn.title = on.length ? '' : t('Pick at least one file');
    };
  } else list.onchange = null;
  // 2026-12-20: "Always accept from {name}" for a paired device that still asks (Auto-accept in Pair devices)
  edStyle();
  let always = $('.req-always', dlg);
  if (!always) {
    always = document.createElement('label');
    always.className = 'req-always';
    always.innerHTML = '<input type="checkbox"> <span></span>';
    $('.row', dlg).before(always);
  }
  const paired = peer.pairSecret && loadPaired().find((p) => p.secret === peer.pairSecret);
  always.hidden = !paired || !!paired.auto || !!paired.trusted || IS_TV;
  $('input', always).checked = false;
  $('span', always).textContent = t('Always accept from {name}', { name: peer.info.name });
  return new Promise((resolve) => {
    // The sender can cancel while we're still asking
    const finish = (ok) => {
      peer.asking = null;
      if (ok && !always.hidden && $('input', always).checked) {
        updatePairing(peer.pairSecret, { auto: true });
        toast(t('Files from {name} now arrive without asking. Change it in Pair devices.', { name: peer.info.name }), 5000);
      }
      if (dups.length) peer.acceptSkip = $('#req-skip').checked;
      peer.acceptPick = pickable ? [...list.querySelectorAll('.req-pick')].filter((b) => !b.checked).map((b) => Number(b.dataset.i)) : null;
      if (peer.acceptPick && !peer.acceptPick.length) peer.acceptPick = null;
      if (dlg.open) dlg.close();
      resolve(ok);
    };
    peer.asking = finish;
    dlg.onclick = (e) => {
      const act = e.target.dataset?.act;
      if (act) finish(act === 'accept');
    };
    dlg.oncancel = () => finish(false);
    dlg.showModal();
  });
}

function showReceived(peer, files) {
  if (IS_TV) {
    if (window.Tv) return window.Tv.received(peer, files);
    return void loadTv().then(() => window.Tv.received(peer, files), () => {});
  }
  const dlg = $('#dlg-received');
  $('.who', dlg).textContent = peer.info.name;
  const box = $('.received', dlg);
  box.innerHTML = '';
  for (const f of files) {
    const item = document.createElement('div');
    item.className = 'item';
    const kind = (f.mime || '').split('/')[0];
    if (kind === 'image') {
      const img = document.createElement('img');
      img.src = URL.createObjectURL(f.blob);
      img.alt = '';
      item.appendChild(img);
    } else if (kind === 'video' || kind === 'audio') {
      // Play received videos and audio right in the dialog
      const media = document.createElement(kind);
      media.controls = true;
      media.preload = 'metadata';
      media.playsInline = true;
      media.src = URL.createObjectURL(f.blob);
      media.className = 'preview-media';
      item.classList.add('has-media');
      item.appendChild(media);      if (kind === 'video') Subs.attach(media, f, [...files, ...History.items]).catch(() => {});
    }
    const info = document.createElement('div');
    info.className = 'info';
    info.innerHTML = '<div></div><div class="muted"></div>';
    info.children[0].textContent = f.name;
    intactEls.set(f, info.children[1]);
    showIntact(f);
    item.appendChild(info);
    if (['pdf', 'text', 'office'].includes(previewKind(f))) item.appendChild(previewButton(f));
    // A PDF on a computer: show it as slides (a phone can be the remote)
    if (previewKind(f) === 'pdf' && !isPhone) {
      const pres = document.createElement('button');
      pres.className = 'btn ghost small';
      pres.textContent = t('Present');
      pres.onclick = () => { dlg.close(); loadRemote().then(() => window.Remote.present([f], peer), (err) => toast(err.message)); };
      item.appendChild(pres);
    }
    if (kind === 'image' && CAN_COPY_IMAGE) {
      const copy = document.createElement('button');
      copy.className = 'btn ghost small';
      copy.textContent = t('Copy');
      copy.onclick = () => copyImage(f.blob);
      item.appendChild(copy);
    }
    item.appendChild(saveButton(f));
    item._edFile = f;
    box.appendChild(item);
  }
  // 2026-12-20: tick several and Save, Send to… or Share just those
  edSelect(box, { load: async (f) => f.blob });
  // iPhone and iPad: photos and videos go to Photos through the share sheet (see saveToPhotos)
  const toPhotos = canSaveToPhotos(files);
  const anyPhotos = toPhotos || files.some((f) => canSaveToPhotos([f]));
  let hint = $('.photos-hint', dlg);
  if (!hint) {
    hint = document.createElement('p');
    hint.className = 'muted photos-hint';
    box.after(hint);
  }
  hint.hidden = !anyPhotos;
  hint.textContent = t('In the menu that opens, tap “Save Image” or “Save Video” to put it in Photos.');
  const saveAll = $('[data-act=save-all]', dlg);
  const asZip = !toPhotos && (files.length > 1 || files.some((f) => f.name.includes('/')));
  saveAll.textContent = toPhotos ? (files.length > 1 ? t('Save all to Photos') : t('Save to Photos'))
    : asZip ? t('Save all as ZIP') : t('Save');
  // Several photos or videos: see them one by one, full size
  const media = files.filter(isMediaFile);
  $('[data-act=gallery]', dlg).hidden = media.length < 2;
  // A phone getting several photos and videos (or a folder of them): straight into its gallery, as one album
  const albumBtn = $('[data-act=album-save]', dlg);
  albumBtn.hidden = !isPhone || media.length < 2;
  albumBtn.disabled = false;
  albumBtn.textContent = t('Save to gallery as an album');
  albumBtn.onclick = () => saveAlbum(media, albumBtn);
  // Save to a folder is on, but the browser wants a tap to let OmniBeam write there again: "Save to {folder}"
  const folderBtn = $('[data-act=folder-save]', dlg);
  folderBtn.hidden = !SaveFolder.on();
  folderBtn.disabled = false;
  if (!folderBtn.hidden) folderBtn.textContent = t('Save to {folder}', { folder: SaveFolder.name() });
  folderBtn.onclick = () => SaveFolder.saveNow(peer, files).then((r) => { if (r && r.all) dlg.close(); }, (err) => toast(err.message));
  dlg.onclick = async (e) => {
    const act = e.target.dataset?.act;
    if (act === 'close') { dlg.querySelectorAll('video, audio').forEach((m) => m.pause()); dlg.close(); }
    if (act === 'gallery') { dlg.querySelectorAll('video, audio').forEach((m) => m.pause()); Gallery.view(media, 0); }
    if (act === 'save-all') {
      await saveAllFiles(files, saveAll);
      dlg.querySelectorAll('video, audio').forEach((m) => m.pause());
      dlg.close();
    }
  };
  showLoop(dlg);
  if (!dlg.open) dlg.showModal();
  chime();
  // Save on the notification saves these (the newest ones from this device)
  const key = chatKey(chatWho(peer));
  lastReceived.set(key, files);
  notify(t('Received files from {name}', { name: peer.info.name }), files.map((f) => f.name).join(', '), { chat: key, actions: ['save', 'open'], always: WatchNotes.on() });
}

function showLoop(dlg) {
  const box = $('.loop', dlg);
  // The GitHub star note takes this card's place the one time it shows
  if (showStar(dlg)) { box.hidden = true; return; }
  let st = {};
  try { st = JSON.parse(localStorage.getItem(LOOP_KEY) || '{}') || {}; } catch {}
  st.n = (st.n || 0) + 1;
  const save = () => { try { localStorage.setItem(LOOP_KEY, JSON.stringify(st)); } catch {} };
  const show = st.n >= 2 && (st.no || 0) < 3 && Date.now() - (st.at || 0) > 14 * 86400000;
  box.hidden = !show;
  if (show) st.at = Date.now();
  save();
  if (!show) return;
  const ua = navigator.userAgent;
  const standalone = matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
  const phone = isIOS || /Android/.test(ua);
  const chromium = /Chrome\//.test(ua) && !/OPR\/|SamsungBrowser/.test(ua);
  const storeApp = standalone && /Windows/.test(ua) && !phone;
  $('[data-app=windows]', box).hidden = standalone || phone || IN_APP || !/Windows/.test(ua);
  $('[data-app=chrome]', box).hidden = phone || !chromium || extensionHere || /Windows/.test(ua) && !standalone;
  // Android: the app (stays online in the background) rather than adding the site to the home screen
  const android = /Android/.test(ua) && !IN_APP && !standalone;
  $('[data-app=android]', box).hidden = !android;
  $('[data-act=install]', box).hidden = standalone || !phone || android || IN_APP;
  // "Rate OmniBeam" only where there's a store page to rate it on: the Windows app (Microsoft Store), or Chrome
  // with the OmniBeam extension (Chrome Web Store)
  const rate = $('[data-app=rate]', box);
  rate.href = storeApp ? RATE_WINDOWS_WEB : RATE_CHROME;
  rate.hidden = !storeApp && !(extensionHere && chromium && !phone);
  box.onclick = async (e) => {
    if (storeApp && e.target.closest('[data-app=rate]')) return openWindowsReview(e);
    const act = e.target.closest('[data-act]')?.dataset.act;
    if (act === 'tell') tellFriend();
    if (act === 'install') window.dispatchEvent(new Event('omnibeam-install'));
    if (act === 'loop-no') { st.no = (st.no || 0) + 1; save(); box.hidden = true; }
  };
}

// 2026-12-20 tidy: the More… window had up to 30 buttons in one unsorted grid. They now sit in four titled groups,
// in the order people use them; a group with nothing to show on this device pair has no title either.
const ACTION_SECTIONS = [
  ['Send', ['files', 'folder', 'photo', 'voice', 'secret', 'scan', 'link', 'print', 'person-send', 'ftools']],
  ['Talk and share', ['message', 'screen', 'watch', 'board', 'speaker', 'webcam', 'rcam']],
  ['Control', ['tv-remote', 'remote', 'pc', 'phone', 'second', 'game']],
  ['Device', ['ring', 'lost', 'safety', 'speed', 'browse', 'pbackup', 'freeup', 'links', 'fav', 'person-set']],
];
function actionSections(dlg) {
  const grid = $('.action-grid', dlg);
  if (!grid.dataset.sorted) {
    grid.dataset.sorted = '1';
    const named = new Set(ACTION_SECTIONS.flatMap(([, acts]) => acts));
    const rest = [...grid.children].filter((b) => !named.has(b.dataset.act));
    for (const [title, acts] of ACTION_SECTIONS) {
      const head = document.createElement('div');
      head.className = 'act-head';
      head.setAttribute('role', 'heading');
      head.setAttribute('aria-level', '4');
      head.textContent = t(title);
      grid.appendChild(head);
      for (const act of acts) { const b = $(`[data-act="${act}"]`, grid); if (b) grid.appendChild(b); }
      // Buttons added later by other parts (not named above) stay, at the end of Device
      if (title === 'Device') for (const b of rest) grid.appendChild(b);
    }
  }
  // A title shows only when one of its buttons does
  let head = null; let any = false;
  const done = () => { if (head) head.hidden = !any; };
  for (const el of grid.children) {
    if (el.classList.contains('act-head')) { done(); head = el; any = false; } else if (!el.hidden) any = true;
  }
  done();
}

function openActions(peer) {
  const dlg = $('#dlg-actions');
  $('.who', dlg).textContent = peer.info.name;
  $('[data-act=folder]', dlg).hidden = !CAN_PICK_FOLDER;
  $('[data-act=voice]', dlg).hidden = !window.MediaRecorder || !navigator.mediaDevices?.getUserMedia;
  // Phones and tablets can't share their screen from a browser; they can still watch one
  $('[data-act=screen]', dlg).hidden = !navigator.mediaDevices?.getDisplayMedia || isPhone;
  // A phone as a webcam or mic: on the phone ("Be its webcam or mic"), or on a computer for a phone's card
  const camBtn = $('[data-act=webcam]', dlg);
  camBtn.hidden = !window.RTCPeerConnection || (isPhone ? !navigator.mediaDevices?.getUserMedia : deviceType(peer.info.device) !== 'mobile');
  $('span', camBtn).textContent = isPhone ? t('Be its webcam or mic') : t('Use as webcam or mic');
  // Looking in a folder another device shares: only between paired devices
  $('[data-act=browse]', dlg).hidden = !peer.pairSecret;
  $('[data-act=pbackup]', dlg).hidden = !peer.pairSecret || !window.crypto?.subtle;
  // Send a link that opens there; and, for a paired device, whether its links open here by themselves
  $('[data-act=link]', dlg).hidden = peer.isTv || IS_TV;
  const linksBtn = $('[data-act=links]', dlg);
  linksBtn.hidden = !peer.pairSecret || IS_TV || openLinksAuto;
  $('span', linksBtn).textContent = linksFrom(peer) ? t('Stop opening its links') : t('Open its links by themselves');
  // Favorite: paired devices only
  const favBtn = $('[data-act=fav]', dlg);
  favBtn.hidden = !peer.pairSecret || IS_TV;
  $('span', favBtn).textContent = Fav.has(peer) ? t('Remove from favorites') : t('Add to favorites');
  favBtn.classList.toggle('on', Fav.has(peer));
  $('[data-act=safety]', dlg).hidden = !window.crypto?.subtle || IS_TV;
  $('[data-act=board]', dlg).hidden = peer.isTv || IS_TV || !window.PointerEvent;
  $('[data-act=watch]', dlg).hidden = peer.isTv || IS_TV;
  $('[data-act=tv-remote]', dlg).hidden = !peer.isTv;
  // The remote of a computer's slides and videos (a TV has its own remote above)
  $('[data-act=remote]', dlg).hidden = peer.isTv || IS_TV || deviceType(peer.info.device) === 'mobile';
  // 2026-12-11: control a computer (its OmniBeam app does it), its sound on a phone, Send to a person
  moreButtons(dlg);
  const desktop = !peer.isTv && deviceType(peer.info.device) !== 'mobile';
  const pcBtn = $('[data-act=pc]', dlg);
  pcBtn.hidden = IS_TV || !desktop || !peer.pairSecret;
  $('span', pcBtn).textContent = t('Control this computer');
  const sndBtn = $('[data-act=speaker]', dlg);
  sndBtn.hidden = IS_TV || peer.isTv || !window.RTCPeerConnection || (isPhone ? !desktop : (desktop || !navigator.mediaDevices?.getDisplayMedia));
  $('span', sndBtn).textContent = isPhone ? t('Play its sound here') : t('Play my sound on it');
  const who = People.of(peer);
  const setBtn = $('[data-act=person-set]', dlg);
  setBtn.hidden = IS_TV || !peer.pairSecret;
  $('span', setBtn).textContent = who ? t('{person}\'s device (change)', { person: who }) : t('Whose device is this?');
  // 2026-12-11 (second list): a paired phone's music, sound, calls and screen, used from this computer (phone.js)
  const phoneBtn = $('[data-act=phone]', dlg);
  phoneBtn.hidden = IS_TV || isPhone || peer.isTv || !peer.pairSecret || deviceType(peer.info.device) !== 'mobile';
  $('span', phoneBtn).textContent = t('Use this phone from here');
  // 2026-12-12: a tablet or phone as a second screen of this computer (second.js; the computer's app picks the screen)
  const secondBtn = $('[data-act=second]', dlg);
  secondBtn.hidden = IS_TV || isPhone || peer.isTv || !peer.pairSecret || !navigator.mediaDevices?.getDisplayMedia || deviceType(peer.info.device) !== 'mobile';
  $('span', secondBtn).textContent = t('Use it as a second screen');
  // 2026-12-13: print on a paired computer from this phone (print.js); find a paired phone (lost.js)
  const printBtn = $('[data-act=print]', dlg);
  printBtn.hidden = IS_TV || !isPhone || !desktop || !peer.pairSecret;
  $('span', printBtn).textContent = t('Print on this computer');
  const lostBtn = $('[data-act=lost]', dlg);
  lostBtn.hidden = IS_TV || peer.isTv || !peer.pairSecret || deviceType(peer.info.device) !== 'mobile';
  $('span', lostBtn).textContent = t('Find this phone');
  // 2026-12-13 (second list): this phone as a game controller for a computer (pcremote.js, its Game tab); free up
  // this phone's space: photos and videos that computer already has (freeup.js, the Android app)
  const gameBtn = $('[data-act=game]', dlg);
  gameBtn.hidden = IS_TV || !isPhone || !desktop || !peer.pairSecret;
  $('span', gameBtn).textContent = t('Use this phone as a game controller');
  const freeBtn = $('[data-act=freeup]', dlg);
  freeBtn.hidden = IS_TV || !isPhone || !desktop || !peer.pairSecret || !window.OmniBeamApp?.media;
  $('span', freeBtn).textContent = t('Free up space on this phone');
  // 2026-12-14: take a photo with a paired phone's camera, from this device (super3.js RemoteCam)
  const rcamBtn = $('[data-act=rcam]', dlg);
  rcamBtn.hidden = IS_TV || peer.isTv || !peer.pairSecret || deviceType(peer.info.device) !== 'mobile' || !window.RTCPeerConnection;
  $('span', rcamBtn).textContent = t('Take a photo with its camera');
  const sendBtn = $('[data-act=person-send]', dlg);
  sendBtn.hidden = IS_TV || !who || People.count(who) < 2;
  $('span', sendBtn).textContent = t('Send to {person} (all their devices)', { person: who });
  actionSections(dlg);
  updateShrinkUi();
  dlg.onclick = (e) => {
    const act = e.target.closest('[data-act]')?.dataset.act;
    if (!act) return;
    dlg.close();
    if (peers.get(peer.info.id) !== peer) return toast(t('{name} is no longer available', { name: peer.info.name }));
    peer.warmUp();
    if (act === 'files') pickAndSend(fileInput, [peer]);
    else if (act === 'folder') pickAndSend(folderInput, [peer]);
    else if (act === 'message') openChat(peer);
    else if (act === 'photo') media('snapPhoto')(peer);
    else if (act === 'voice') media('recordVoice')(peer);
    else if (act === 'screen') media('shareScreen')(peer);
    else if (act === 'webcam') webcam(isPhone ? 'sendCamera' : 'useAsWebcam')(peer);
    else if (act === 'secret') media('secretNote')(peer);
    else if (act === 'speed') checkSpeedWith(peer.info.id);
    else if (act === 'scan') openScan(peer);
    else if (act === 'ring') ringDevice(peer);
    else if (act === 'browse') loadBrowse().then(() => window.Browse.look(peer), (err) => toast(err.message));
    else if (act === 'pbackup') loadPBackup().then(() => window.PhotoBackup.look(peer), (err) => toast(err.message));
    else if (act === 'tv-remote') openTvRemote(peer);
    else if (act === 'remote') loadRemote().then(() => window.Remote.open(peer), (err) => toast(err.message));
    else if (act === 'safety') loadSafety().then(() => window.Safety.open(peer), (err) => toast(err.message));
    else if (act === 'board') loadBoard().then(() => window.Board.open(peer), (err) => toast(err.message));
    else if (act === 'watch') loadWatch().then(() => window.Watch.start(peer), (err) => toast(err.message));
    else if (act === 'link') openSendLink(peer);
    else if (act === 'links') setLinksFrom(peer, !linksFrom(peer));
    else if (act === 'fav') { if (peer.pairSecret) Fav.set(peer.pairSecret, !Fav.has(peer)); }
    else if (act === 'ftools') loadFileTools().then(() => window.FileTools.open(peer), (err) => toast(err.message));
    else if (act === 'pc') loadPcRemote().then(() => window.PcRemote.open(peer), (err) => toast(err.message));
    else if (act === 'speaker') loadSpeaker().then(() => (isPhone ? window.Speaker.ask(peer) : window.Speaker.start(peer)), (err) => toast(err.message));
    else if (act === 'phone') loadPhone().then(() => window.Phone.open(peer), (err) => toast(err.message));
    else if (act === 'second') loadSecond().then(() => window.Second.start(peer), (err) => toast(err.message));
    else if (act === 'game') loadPcRemote().then(() => window.PcRemote.open(peer, 'game'), (err) => toast(err.message));
    else if (act === 'freeup') loadSuper2().then(() => window.FreeUp.open(peer), (err) => toast(err.message));
    else if (act === 'print') loadPrint().then(() => window.Print.send(peer), (err) => toast(err.message));
    else if (act === 'rcam') window.loadSuper3().then(() => window.RemoteCam.open(peer), (err) => toast(err.message));
    else if (act === 'lost') loadLost().then(() => window.Lost.open(peer), (err) => toast(err.message));
    else if (act === 'person-set') People.ask(peer);
    else if (act === 'person-send') People.pick(People.of(peer));
  };
  if (!dlg.open) dlg.showModal();
}

// Your own photo as the picture (2026-12-16): picked from the phone or computer, moved and zoomed inside a circle,
// then made a small square JPEG here (PHOTO_PX, a data: URL of at most PHOTO_MAX letters). The server passes it on
// like an emoji (cleanAvatar in server.js) and doesn't keep it: only this device and the devices that see it have it.
const PHOTO_PX = 144;
const PHOTO_MAX = 15500;
const PHOTO_ICON = '<svg viewBox="0 0 24 24"><path d="M4 8h3l2-3h6l2 3h3v11H4z"/><circle cx="12" cy="13" r="3.5"/></svg>';
// The picked file as something a canvas can draw (phone photos turned the right way up), or null
async function photoSource(file) {
  try { return await createImageBitmap(file, { imageOrientation: 'from-image' }); } catch {}
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    return img.naturalWidth ? img : null;
  } catch { return null; } finally { setTimeout(() => URL.revokeObjectURL(url), 1000); }
}
// The photo made small: a square JPEG of what is inside the circle
function photoData(src, view) {
  for (const px of [PHOTO_PX, 112, 96]) {
    const c = document.createElement('canvas');
    c.width = c.height = px;
    const g = c.getContext('2d');
    g.fillStyle = '#fff';
    g.fillRect(0, 0, px, px);
    g.imageSmoothingQuality = 'high';
    const k = px / view.size;
    g.drawImage(src, (view.x - view.w * view.s / 2) * k, (view.y - view.h * view.s / 2) * k, view.w * view.s * k, view.h * view.s * k);
    for (const q of [0.86, 0.78, 0.68, 0.56]) {
      const url = c.toDataURL('image/jpeg', q);
      if (url.startsWith('data:image/jpeg') && url.length <= PHOTO_MAX) return url;
    }
  }
  return '';
}
// Move and zoom the photo in the circle (drag, two fingers, the wheel, the slider or the arrow keys).
// Resolves with the small photo as a data: URL, or '' for Back.
function cropPhoto(dlg, src) {
  return new Promise((resolve) => {
    const pane = document.createElement('div');
    pane.className = 'me-crop';
    pane.innerHTML = `<p class="muted">${t('Drag the photo to move it. Zoom so your face fits in the circle.')}</p>`
      + '<div class="me-crop-box"><canvas tabindex="0"></canvas></div>'
      + `<label class="me-crop-zoom"><span>${t('Zoom')}</span><input type="range" min="1" max="4" step="0.01" value="1"></label>`
      + `<div class="me-crop-row"><button type="button" class="btn ghost" data-crop="back">${t('Back')}</button>`
      + `<button type="button" class="btn" data-crop="use">${t('Use this photo')}</button></div>`;
    const canvas = $('canvas', pane);
    const range = $('input', pane);
    canvas.setAttribute('aria-label', t('Your photo'));
    const w = src.width || src.naturalWidth;
    const h = src.height || src.naturalHeight;
    const size = 240; // the square, in CSS pixels
    const cover = size / Math.min(w, h);
    // x, y: where the middle of the photo is, from the top left of the square; s: its scale
    const view = { w, h, size, s: cover, x: size / 2, y: size / 2 };
    const dpr = Math.min(3, window.devicePixelRatio || 1);
    canvas.width = canvas.height = Math.round(size * dpr);
    const g = canvas.getContext('2d');
    const fit = () => {
      view.s = Math.min(cover * 4, Math.max(cover, view.s));
      const hw = w * view.s / 2;
      const hh = h * view.s / 2;
      view.x = Math.min(hw, Math.max(size - hw, view.x));
      view.y = Math.min(hh, Math.max(size - hh, view.y));
    };
    const draw = () => {
      fit();
      g.setTransform(dpr, 0, 0, dpr, 0, 0);
      g.clearRect(0, 0, size, size);
      g.drawImage(src, view.x - w * view.s / 2, view.y - h * view.s / 2, w * view.s, h * view.s);
      range.value = String(view.s / cover);
    };
    // Zoom around a point of the square (the middle, between two fingers or under the wheel)
    const zoomTo = (s, px = size / 2, py = size / 2) => {
      const next = Math.min(cover * 4, Math.max(cover, s));
      view.x = px - (px - view.x) * next / view.s;
      view.y = py - (py - view.y) * next / view.s;
      view.s = next;
      draw();
    };
    const pts = new Map();
    let pinch = 0;
    const local = (e) => { const r = canvas.getBoundingClientRect(); return [(e.clientX - r.left) * size / r.width, (e.clientY - r.top) * size / r.height]; };
    canvas.onpointerdown = (e) => {
      try { canvas.setPointerCapture(e.pointerId); } catch {}
      pts.set(e.pointerId, local(e));
      pinch = 0;
    };
    canvas.onpointermove = (e) => {
      if (!pts.has(e.pointerId)) return;
      const [x, y] = local(e);
      const [ox, oy] = pts.get(e.pointerId);
      pts.set(e.pointerId, [x, y]);
      if (pts.size === 1) { view.x += x - ox; view.y += y - oy; draw(); return; }
      const [a, b] = [...pts.values()];
      const d = Math.hypot(a[0] - b[0], a[1] - b[1]);
      if (pinch && d) zoomTo(view.s * d / pinch, (a[0] + b[0]) / 2, (a[1] + b[1]) / 2);
      pinch = d;
    };
    canvas.onpointerup = canvas.onpointercancel = (e) => { pts.delete(e.pointerId); pinch = 0; };
    canvas.onwheel = (e) => { e.preventDefault(); const [x, y] = local(e); zoomTo(view.s * (e.deltaY < 0 ? 1.1 : 1 / 1.1), x, y); };
    canvas.onkeydown = (e) => {
      const step = e.shiftKey ? 30 : 8;
      const move = { ArrowLeft: [step, 0], ArrowRight: [-step, 0], ArrowUp: [0, step], ArrowDown: [0, -step] }[e.key];
      if (move) { view.x += move[0]; view.y += move[1]; draw(); }
      else if (e.key === '+' || e.key === '=') zoomTo(view.s * 1.1);
      else if (e.key === '-') zoomTo(view.s / 1.1);
      else return;
      e.preventDefault();
    };
    range.oninput = () => zoomTo(cover * Number(range.value));
    const done = (url) => {
      dlg.classList.remove('cropping');
      pane.remove();
      dlg.removeEventListener('close', onClose);
      resolve(url);
    };
    const onClose = () => done('');
    dlg.addEventListener('close', onClose);
    pane.onclick = (e) => {
      const act = e.target.closest('[data-crop]')?.dataset.crop;
      if (act) { e.stopPropagation(); done(act === 'use' ? photoData(src, view) : ''); }
    };
    dlg.classList.add('cropping');
    dlg.appendChild(pane);
    draw();
    canvas.focus();
  });
}
function openMeDialog() {
  const dlg = $('#dlg-me');
  const input = $('#me-name-input');
  input.value = me.name || customName();
  let pick = customAvatar();
  const before = pick;
  let photo = isPhotoAv(pick) ? pick : '';
  const box = $('#avatar-pick');
  const render = () => {
    box.innerHTML = '';
    // First: Upload a photo (then the photo itself, once there is one)
    const add = document.createElement('button');
    add.type = 'button';
    add.className = 'avatar-opt avatar-add';
    add.dataset.act = 'photo';
    add.title = t('Upload a photo');
    add.setAttribute('aria-label', t('Upload a photo'));
    add.innerHTML = PHOTO_ICON + '<b aria-hidden="true">+</b>';
    box.appendChild(add);
    for (const a of [...(photo ? [photo] : []), '', ...AVATARS, ...(Supporter.on() ? SUPPORTER_AVATARS : [])]) {
      const mine = !!a && a === photo;
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'avatar-opt';
      b.setAttribute('role', 'radio');
      b.setAttribute('aria-checked', String(a === pick));
      b.setAttribute('aria-label', mine ? t('Your photo') : a || t('Device icon'));
      b.dataset.avatar = mine ? 'photo' : a;
      b.innerHTML = avatarHtml(a, deviceName());
      b.onclick = () => {
        pick = a;
        for (const x of box.children) x.setAttribute('aria-checked', String(x === b));
      };
      box.appendChild(b);
    }
  };
  render();
  const choose = () => {
    const f = document.createElement('input');
    f.type = 'file';
    f.accept = 'image/*';
    f.onchange = async () => {
      const file = f.files[0];
      if (!file) return;
      const src = await photoSource(file);
      if (!src) return toast(t('This picture could not be opened. Try a JPG or PNG photo.'), 5000);
      const url = await cropPhoto(dlg, src);
      src.close?.();
      if (!url) return;
      photo = pick = url;
      render();
      $('[data-avatar="photo"]', box)?.focus();
    };
    f.click();
  };
  input.onkeydown = (e) => { if (e.key === 'Enter') $('[data-act=save]', dlg).click(); };
  dlg.onclick = (e) => {
    const act = e.target.closest('[data-act]')?.dataset.act;
    if (act === 'random') { input.value = ''; input.focus(); }
    if (act === 'photo') choose();
    if (act !== 'save') return;
    const clean = input.value.replace(/[\x00-\x1f<>]/g, '').trim().slice(0, 40);
    try {
      if (clean) localStorage.setItem(NAME_KEY, clean); else localStorage.removeItem(NAME_KEY);
      if (pick) localStorage.setItem(AVATAR_KEY, pick); else localStorage.removeItem(AVATAR_KEY);
    } catch {}
    // An empty name: the server picks a new random one
    wsSend(clean ? { type: 'rename', name: clean, avatar: pick } : { type: 'rename', random: true, avatar: pick });
    if (isPhotoAv(pick) && pick !== before) wsSend({ type: 'stat', kind: 'avphoto' });
    showMyAvatar();
    dlg.close();
    toast(t('Saved. Other devices now see the new name and picture.'));
  };
  // Phones: no keyboard straight away (it covered half the pictures), so the chosen picture gets the focus
  // instead of the name box; tap the name to type
  const touch = matchMedia('(pointer: coarse)').matches;
  const chosen = box.querySelector('[aria-checked="true"]') || box.firstElementChild;
  if (touch && chosen) chosen.autofocus = true;
  dlg.showModal();
  if (!touch) input.select();
  // Keyboard open (iPhone): the dialog ends above it, so the pictures scroll and Cancel / Save stay in sight
  const vv = window.visualViewport;
  if (vv) {
    const fit = () => {
      const top = dlg.getBoundingClientRect().top;
      const room = vv.height + vv.offsetTop - top - 12;
      const short = room < innerHeight - top - 40;
      dlg.classList.toggle('vv', short);
      if (short) dlg.style.setProperty('--vv-max', Math.max(220, room) + 'px');
    };
    vv.addEventListener('resize', fit);
    dlg.addEventListener('close', () => { vv.removeEventListener('resize', fit); dlg.classList.remove('vv'); }, { once: true });
    fit();
  }
}

function openSendAll(dropped) {
  const all = sendAllTargets();
  if (all.length < 2) return;
  if (dropped?.length) return sendToAll(all, dropped, '');
  const dlg = $('#dlg-send-all');
  const list = $('.send-all-list', dlg);
  list.innerHTML = '';
  all.forEach((x, i) => {
    const row = document.createElement('label');
    row.className = 'send-all-row';
    row.innerHTML = '<input type="checkbox" checked> <span class="send-all-name"></span> <small class="muted"></small>';
    $('input', row).dataset.i = i;
    $('.send-all-name', row).textContent = x.name;
    $('small', row).textContent = x.peer ? t('Online now') : t('Offline');
    list.appendChild(row);
  });
  const ta = $('textarea', dlg);
  ta.value = '';
  const chosen = () => [...list.querySelectorAll('input:checked')].map((el) => all[Number(el.dataset.i)]);
  const paint = () => {
    const n = chosen().length;
    for (const b of dlg.querySelectorAll('[data-act=files], [data-act=message]')) b.disabled = !n;
  };
  list.onchange = paint;
  paint();
  dlg.onclick = (e) => {
    const act = e.target.closest('[data-act]')?.dataset.act;
    if (act === 'close') dlg.close();
    else if (act === 'files') {
      const targets = chosen();
      for (const x of targets) x.peer?.warmUp();
      fileInput.onchange = () => {
        const files = [...fileInput.files];
        fileInput.value = '';
        if (files.length) { dlg.close(); sendToAll(targets, files, ''); }
      };
      fileInput.click();
    } else if (act === 'message') {
      const text = ta.value.trim();
      if (!text) { ta.focus(); return toast(t('Write a message first')); }
      dlg.close();
      sendToAll(chosen(), [], text);
    }
  };
  if (!dlg.open) dlg.showModal();
}

function openShortcuts() {
  let dlg = $('#dlg-keys');
  if (!dlg) {
    dlg = document.createElement('dialog');
    dlg.id = 'dlg-keys';
    dlg.className = 'keys-dialog';
    dlg.setAttribute('aria-labelledby', 'keys-title');
    document.body.appendChild(dlg);
    dlg.addEventListener('click', (e) => { if (e.target === dlg || e.target.closest('[data-act=close]')) dlg.close(); });
  }
  const mod = MAC ? '⌘' : 'Ctrl';
  const k = (...keys) => keys.map((x) => `<kbd>${escapeHtml(x)}</kbd>`).join(' + ');
  const groups = [
    [t('Main screen'), [
      [k('?'), t('Show these shortcuts')],
      [k(mod, 'K'), t('Search features')],
      [k('1') + ' … ' + k('9'), t('Send files to the 1st … 9th device')],
      [k('Shift', '1') + ' … ' + k('9'), t('Open the chat with the 1st … 9th device')],
      [k(mod, 'V'), t('Send what you copied to the only device here')],
      [k('P'), t('Pair a device')],
      [k('H'), t('Received files and history')],
      [k('L'), t('Share files by link')],
      [k('R'), t('Request files')],
      [k('F'), t('File tools')],
      [k('N'), t('Notes and to-dos')],
      [k('Q'), t('Scan a QR code')],
      [k('T'), t('Change the theme')],
      [k('S'), t('Settings')],
      [k('Esc'), t('Close the window')],
    ]],
    [t('Chat'), [
      [k('Enter'), t('Send the message')],
      [k('Shift', 'Enter'), t('New line')],
      [k('↑'), t('Edit your last message (in an empty box)')],
      [k('Esc'), t('Stop editing or close the chat')],
    ]],
    [t('Whiteboard'), [
      [k(mod, 'Z'), t('Undo')],
      [k(mod, 'Y'), t('Redo')],
      [k(mod, '+') + ' / ' + k(mod, '−'), t('Zoom in / out')],
      [k(mod, '0'), t('Fit the board')],
      [k('V') + ' ' + k('P') + ' ' + k('H') + ' ' + k('E') + ' ' + k('X') + ' ' + k('L') + ' ' + k('A') + ' ' + k('R') + ' ' + k('O') + ' ' + k('T') + ' ' + k('N') + ' ' + k('S') + ' ' + k('K'), t('Pick a tool (Select, Pen, Highlighter, Eraser…)')],
      [k('Space'), t('Hold to move the board')],
      [k('Delete'), t('Delete what is selected')],
      [k(mod, 'D'), t('Duplicate')],
      [k(mod, 'A'), t('Select all')],
      [k('Shift'), t('Straight lines and squares')],
    ]],
    [t('Slides'), [
      [k('→') + ' / ' + k('Space'), t('Next slide')],
      [k('←'), t('Previous slide')],
      [k('B'), t('Black screen')],
      [k('F'), t('Full screen')],
      [k('Esc'), t('Stop the slides')],
    ]],
  ];
  dlg.innerHTML = `<h3 id="keys-title">${escapeHtml(t('Keyboard shortcuts'))}</h3>`
    + groups.map(([title, rows]) => `<h4>${escapeHtml(title)}</h4><dl class="keys-list">${rows.map(([keys, what]) => `<dt>${keys}</dt><dd>${escapeHtml(what)}</dd>`).join('')}</dl>`).join('')
    + `<div class="row"><button type="button" class="btn" data-act="close">${escapeHtml(t('Close'))}</button></div>`;
  if (!dlg.open) dlg.showModal();
}

// More… buttons that are made here, not in index.html (the home page keeps under 1500 tags): Control this computer,
// its sound on a phone, whose device this is, and Send to that person
function moreButtons(dlg) {
  const grid = $('.action-grid', dlg);
  if ($('[data-act=pc]', grid)) return;
  const ICONS = {
    pc: 'M2 4h20v12H2zM8 20h8M12 16v4M9 9l2 2 4-4',
    speaker: 'M11 5 6 9H2v6h4l5 4zM15.5 8.5a5 5 0 0 1 0 7M19 5a10 10 0 0 1 0 14',
    'person-set': 'M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM4 21a8 8 0 0 1 16 0',
    'person-send': 'M9 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM2 21a7 7 0 0 1 14 0M17 8l4 4-4 4M21 12h-6',
    phone: 'M7 2h10v20H7zM11 18h2M10 8l4 2-4 2z',
    second: 'M1 5h13v9H1zM16 8h7v12h-7zM5 18h5M7.5 14v4',
    print: 'M6 9V2h12v7M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2M6 14h12v8H6z',
    lost: 'M12 21s-7-6.2-7-11a7 7 0 0 1 14 0c0 4.8-7 11-7 11zM9.5 10a2.5 2.5 0 1 0 5 0a2.5 2.5 0 1 0 -5 0',
    game: 'M6 8h12a4 4 0 0 1 4 4v3a3 3 0 0 1-5.4 1.8L15 15H9l-1.6 1.8A3 3 0 0 1 2 15v-3a4 4 0 0 1 4-4zM7 11v3M5.5 12.5h3M16 11h.01M18 13h.01',
    freeup: 'M3 6h18M8 6V4h8v2M6 6l1 15h10l1-15M10 11v6M14 11v6',
    rcam: 'M23 19a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4l2-3h6l2 3h4a2 2 0 0 1 2 2zM12 17a4 4 0 1 0 0-8 4 4 0 0 0 0 8z',
  };
  const after = $('[data-act=webcam]', grid);
  let at = after;
  for (const [act, d] of Object.entries(ICONS)) {
    const b = document.createElement('button');
    b.type = 'button';
    b.dataset.act = act;
    b.hidden = true;
    b.innerHTML = `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${d}"/></svg><span></span>`;
    at.after(b);
    at = b;
  }
}

// Clear chat (chat view): the messages and file entries with that device go from this device's history only (nothing
// is sent to the other device). For 6 seconds Undo brings them back; then received files are deleted from storage.
function clearChat(who) {
  History.sync();
  Messages.load();
  Sent.load();
  const files = History.items.filter((f) => chatMine(who, f, 'from'));
  const msgs = Messages.items.filter((m) => chatMine(who, m, 'from'));
  const sent = Sent.items.filter((e) => chatMine(who, e, 'to'));
  if (!files.length && !msgs.length && !sent.length) return false;
  History.items = History.items.filter((f) => !files.includes(f));
  History.save();
  History.updateButton();
  Messages.items = Messages.items.filter((m) => !msgs.includes(m));
  Messages.save();
  Sent.items = Sent.items.filter((e) => !sent.includes(e));
  Sent.save();
  History.onChange?.();
  let undone = false;
  const forget = setTimeout(() => { if (!undone) { files.forEach((f) => f.id && Store.remove(f.id)); SentStore.del(sent.filter((e) => e.kept).map((e) => e.id)); } }, 6500);
  undoToast(t('Chat with {name} cleared', { name: who.name }), () => {
    undone = true;
    clearTimeout(forget);
    const back = (list, add) => [...list, ...add].sort((a, b) => b.at - a.at);
    History.sync();
    History.items = back(History.items, files);
    History.save();
    History.updateButton();
    Messages.load();
    Messages.items = back(Messages.items, msgs);
    Messages.save();
    Sent.load();
    Sent.items = back(Sent.items, sent);
    Sent.save();
    History.onChange?.();
  });
  return true;
}

// Where the browser needs a tap to put a picture on the clipboard (iPhone): the picture with Copy and Save
function showClipImage(peer, blob) {
  let dlg = document.getElementById('dlg-clip-img');
  if (!dlg) {
    dlg = document.createElement('dialog');
    dlg.id = 'dlg-clip-img';
    dlg.setAttribute('aria-labelledby', 'clip-img-title');
    dlg.innerHTML = '<h3 id="clip-img-title"></h3><img class="clip-img" alt="" style="display:block;max-width:100%;max-height:60vh;margin:10px auto;border-radius:12px"><div class="row"><button type="button" class="btn ghost" data-act="close"></button>'
      + '<button type="button" class="btn ghost" data-act="save"></button><button type="button" class="btn" data-act="copy"></button></div>';
    document.body.appendChild(dlg);
  }
  $('h3', dlg).textContent = t('Clipboard from {name}', { name: peer.info.name });
  const img = $('img', dlg);
  if (img.src) URL.revokeObjectURL(img.src);
  img.src = URL.createObjectURL(blob);
  $('[data-act=close]', dlg).textContent = t('Close');
  $('[data-act=save]', dlg).textContent = canSaveToPhotos([{ name: 'clipboard.png', mime: blob.type, blob }]) ? t('Save to Photos') : t('Save');
  $('[data-act=copy]', dlg).textContent = t('Copy');
  $('[data-act=copy]', dlg).hidden = !CAN_COPY_IMAGE;
  dlg.onclick = (e) => {
    const act = e.target.closest('[data-act]')?.dataset.act;
    if (!act) return;
    const name = `${t('Clipboard')} ${new Date().toISOString().slice(0, 19).replace(/[T:]/g, '-')}.${(blob.type.split('/')[1] || 'png').replace('jpeg', 'jpg')}`;
    if (act === 'copy') copyImage(blob);
    if (act === 'save') {
      const f = { name, mime: blob.type, blob };
      if (canSaveToPhotos([f])) saveToPhotos([f]); else downloadBlob(f);
    }
    dlg.close();
  };
  if (!dlg.open) dlg.showModal();
}

// link: the message is only a web address; the banner then opens it (and its last button opens the chat)
function messageBanner(peer, text, link) {
  const who = chatWho(peer);
  const flat = (link ? linkLabel(link) : text).replace(/\s+/g, ' ').trim();
  const short = flat.length > 60 ? flat.slice(0, 60).trimEnd() + '…' : flat;
  let el = document.getElementById('msg-banner');
  if (!el) {
    el = document.createElement('div');
    el.id = 'msg-banner';
    el.className = 'msg-banner';
    el.setAttribute('role', 'status');
    el.innerHTML = '<button type="button" class="msg-banner-open"><b></b> <span class="msg-banner-text"></span> <span class="msg-banner-act"></span></button>'
      + '<button type="button" class="msg-banner-always" hidden></button>'
      + '<button type="button" class="msg-banner-chat" hidden></button>'
      + '<button type="button" class="msg-banner-x"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M18 6 6 18M6 6l12 12"/></svg></button>';
    $('.msg-banner-x', el).onclick = hideMessageBanner;
  }
  // Inside the window that is open (if any), so it shows above it and can be tapped
  const host = [...document.querySelectorAll('dialog[open]')].pop() || document.body;
  if (el.parentNode !== host) host.appendChild(el);
  $('b', el).textContent = peer.info.name + ':';
  $('.msg-banner-text', el).textContent = short;
  $('.msg-banner-act', el).textContent = '· ' + t(link ? 'Open link' : 'Open chat');
  $('.msg-banner-x', el).setAttribute('aria-label', t('Close'));
  const toChat = () => { hideMessageBanner(); openChat(peers.get(peer.info.id) === peer ? peer : who); };
  el.classList.toggle('is-link', !!link);
  $('.msg-banner-open', el).onclick = link ? () => { hideMessageBanner(); if (!openLink(link)) toChat(); } : toChat;
  // A link from a paired device that didn't open by itself: Always open (opens this one, and the next ones by themselves)
  const always = $('.msg-banner-always', el);
  always.hidden = !link || !peer.pairSecret || openLinksAuto || linksFrom(peer) || IS_TV;
  always.textContent = t('Always open');
  always.title = t('Open links from {name} by themselves from now on', { name: peer.info.name });
  always.onclick = () => { hideMessageBanner(); setLinksFrom(peer, true); openLink(link); };
  const chatBtn = $('.msg-banner-chat', el);
  chatBtn.hidden = !link;
  chatBtn.textContent = t('Chat');
  chatBtn.onclick = toChat;
  el.classList.add('show');
  clearTimeout(bannerTimer);
  bannerTimer = setTimeout(hideMessageBanner, link ? 20000 : 9000);
}
// 2026-12-19: Recent calls and Private vault in the ⋯ menu, and Manage on each team room (super10.js)
document.addEventListener('click', (e) => {
  const b = e.target.closest('#menu-calls, #menu-vault, [data-team=manage]');
  if (!b) return;
  const secret = b.dataset.secret;
  loadScript('/super10.js?v=3').then(() => {
    if (b.id === 'menu-calls') window.Super10.calls();
    else if (b.id === 'menu-vault') window.Super10.vault();
    else window.Super10.team(secret);
  }, (err) => toast(err.message));
});
// Each team room row: its picture before the name, and Manage (who is here, name, picture, remove a device)
if (typeof Teams === 'object' && !Teams.render.s10) {
  const render = Teams.render;
  Teams.render = function () {
    render.call(this);
    const rows = document.querySelectorAll('#team-list .team-row');
    this.list().forEach((team, i) => {
      const row = rows[i];
      if (!row || row.querySelector('[data-team=manage]')) return;
      if (team.pic) $('.team-name', row).textContent = team.pic + ' ' + team.name;
      const b = document.createElement('button');
      b.className = 'btn ghost small';
      b.dataset.team = 'manage';
      b.dataset.secret = team.secret;
      b.textContent = t('Manage');
      $('[data-team=leave]', row)?.before(b);
    });
  };
  Teams.render.s10 = true;
  if (typeof pairDlg !== 'undefined' && pairDlg.open) Teams.render();
}
// ---------- Everyday upgrades (2026-12-20): the ten features people use most, one level deeper ----------
// File type badge: a short coloured label (JPG, PDF, MP4…) so a list of files reads at a glance
const ED_KINDS = [['img', /^image\//, /^(jpe?g|png|gif|webp|heic|heif|avif|bmp|svg|tiff?|raw|cr2|nef|arw|dng)$/],
  ['vid', /^video\//, /^(mp4|mov|m4v|webm|mkv|avi|3gp)$/], ['aud', /^audio\//, /^(mp3|m4a|wav|ogg|opus|flac|aac|m4r)$/],
  ['pdf', /pdf/, /^pdf$/], ['doc', /word|excel|sheet|presentation|text\//, /^(docx?|xlsx?|pptx?|txt|csv|odt|ods|odp|rtf|md|epub)$/],
  ['zip', /zip|rar|7z|tar|gzip/, /^(zip|rar|7z|tar|gz|tgz|apk|exe|dmg|msi)$/]];
function edKind(name, mime) {
  const ext = (/\.([^./]+)$/.exec(String(name || '')) || [])[1]?.toLowerCase() || '';
  const m = String(mime || '');
  return (ED_KINDS.find(([, re, ex]) => (m && re.test(m)) || ex.test(ext)) || ['other'])[0];
}
function edBadge(name, mime) {
  const ext = (/\.([^./]+)$/.exec(String(name || '')) || [])[1] || '';
  const b = document.createElement('span');
  b.className = `ed-badge ed-${edKind(name, mime)}`;
  b.setAttribute('aria-hidden', 'true');
  b.textContent = (ext && ext.length <= 4 ? ext : '•').toUpperCase();
  return b;
}
function edStyle() {
  if (document.getElementById('ed-style')) return;
  const st = document.createElement('style');
  st.id = 'ed-style';
  st.textContent = `
.ed-badge { flex: none; display: inline-flex; align-items: center; justify-content: center; min-width: 34px; height: 22px; padding: 0 5px; margin-inline-end: 8px; border-radius: 6px; font-size: .62rem; font-weight: 800; letter-spacing: .03em; color: #fff; background: #8a90a6; }
.ed-img { background: #22a06b; } .ed-vid { background: #e5484d; } .ed-aud { background: #d6409f; } .ed-pdf { background: #dc3e42; } .ed-doc { background: #3e63dd; } .ed-zip { background: #c27c0e; }
#dlg-request .file-list li > span:first-child, #dlg-request .req-pick-row { display: flex; align-items: center; min-width: 0; }
.req-always { display: flex; align-items: center; gap: 8px; margin: 10px 2px 0; font-size: .9rem; cursor: pointer; }
.req-always input { width: 18px; height: 18px; accent-color: var(--accent); }
.xfer-file { margin-top: 2px; font-size: .78rem; font-weight: 600; color: var(--fg); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; max-width: 100%; }
.xfer-all { margin-top: 4px; padding: 3px 10px; border: 0; border-radius: 999px; background: var(--bg); color: var(--accent); box-shadow: var(--raise-sm); font: inherit; font-size: .75rem; font-weight: 700; cursor: pointer; }
.xfer-all[hidden] { display: none; }
#dlg-ed-files ul { list-style: none; margin: 10px 0; padding: 0; display: grid; gap: 6px; max-height: 55vh; overflow-y: auto; }
#dlg-ed-files li { display: grid; grid-template-columns: auto 1fr auto; align-items: center; gap: 4px 0; padding: 8px 10px; border-radius: 12px; box-shadow: var(--inset-sm); }
#dlg-ed-files .n { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-weight: 600; font-size: .9rem; }
#dlg-ed-files .st { font-size: .8rem; color: var(--muted); margin-inline-start: 8px; white-space: nowrap; }
#dlg-ed-files li.done .st { color: #1f9d55; font-weight: 700; }
#dlg-ed-files li.now .st { color: var(--accent); font-weight: 700; }
#dlg-ed-files .bar { grid-column: 1 / -1; height: 4px; border-radius: 4px; background: var(--border); overflow: hidden; }
#dlg-ed-files .bar span { display: block; height: 100%; width: 0; background: var(--accent); transition: width .25s; }
.ed-seltool { display: flex; justify-content: flex-end; margin: 0 0 6px; }
.ed-sel-on .item { position: relative; padding-inline-start: 44px !important; }
.ed-check { position: absolute; left: 12px; top: 50%; transform: translateY(-50%); width: 22px; height: 22px; accent-color: var(--accent); cursor: pointer; }
[dir="rtl"] .ed-check { left: auto; right: 12px; }
.ed-selbar { position: sticky; bottom: 0; z-index: 2; display: flex; flex-wrap: wrap; align-items: center; gap: 6px; margin-top: 8px; padding: 10px; border-radius: 16px; background: var(--bg); box-shadow: var(--raise); }
.ed-selbar[hidden] { display: none; }
.ed-selbar .cnt { font-weight: 700; margin-inline-end: auto; }
#dlg-ed-paste .ed-paste-list { display: flex; flex-wrap: wrap; gap: 8px; margin: 12px 0; max-height: 45vh; overflow-y: auto; }
#dlg-ed-paste .ed-paste-list img { width: 96px; height: 96px; object-fit: cover; border-radius: 12px; box-shadow: var(--raise-sm); }
#dlg-ed-paste .ed-paste-list span.f { display: flex; align-items: center; padding: 8px 10px; border-radius: 12px; box-shadow: var(--inset-sm); font-size: .85rem; max-width: 100%; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
`;
  document.head.appendChild(st);
}

// 1. Sending and receiving: the card names the file going now, and "All files" lists each one (done, now, waiting)
const edFilesOf = (peer) => {
  const p = peer.prog;
  if (!p) return null;
  if (p.sending) {
    const list = peer.edOut;
    if (!list?.length) return null;
    const i = Math.max(0, Math.min(list.length - 1, peer.edI || 0));
    const cur = list[i];
    return { list: list.map((f) => ({ name: pathOf(f), size: f.size })), i, frac: cur.size ? Math.min(1, (peer.edAt || 0) / cur.size) : 1, sending: true };
  }
  const inc = peer.incoming;
  if (!inc) return null;
  const i = Math.max(0, (inc.index || 1) - 1);
  const c = inc.current;
  const list = Array.isArray(inc.req) && inc.req.length === inc.count ? inc.req.map((f) => ({ name: f.name, size: f.size })) : null;
  return { list: list || (c ? [{ name: c.name, size: c.size }] : []), i: list ? i : 0, frac: c?.size ? Math.min(1, (c.got || 0) / c.size) : 0, sending: false, single: !list };
};
const edFilesDlg = () => {
  let dlg = $('#dlg-ed-files');
  if (!dlg) {
    dlg = document.createElement('dialog');
    dlg.id = 'dlg-ed-files';
    dlg.setAttribute('aria-labelledby', 'ed-files-title');
    dlg.innerHTML = '<div role="heading" aria-level="3" class="h3" id="ed-files-title"></div><p class="muted small ed-files-sum"></p><ul></ul><div class="row"><button type="button" class="btn" data-act="close"></button></div>';
    dlg.addEventListener('click', (e) => { if (e.target === dlg || e.target.closest('[data-act=close]')) dlg.close(); });
    document.body.appendChild(dlg);
  }
  return dlg;
};
function edRenderFiles(peer, finished) {
  const dlg = $('#dlg-ed-files');
  if (!dlg?.open || dlg.peer !== peer) return;
  const info = edFilesOf(peer) || dlg.last;
  if (!info) return;
  dlg.last = info;
  $('#ed-files-title', dlg).textContent = info.sending ? t('Sending to {name}', { name: peer.info.name }) : t('Receiving from {name}', { name: peer.info.name });
  const done = finished ? info.list.length : info.i;
  $('.ed-files-sum', dlg).textContent = t('{n} of {total} files done', { n: done, total: info.list.length });
  const ul = $('ul', dlg);
  if (ul.children.length !== info.list.length) {
    ul.innerHTML = '';
    for (const f of info.list) {
      const li = document.createElement('li');
      li.append(edBadge(f.name), Object.assign(document.createElement('span'), { className: 'n', textContent: f.name.split('/').pop(), title: f.name }),
        Object.assign(document.createElement('span'), { className: 'st' }));
      li.insertAdjacentHTML('beforeend', '<div class="bar"><span></span></div>');
      ul.appendChild(li);
    }
  }
  [...ul.children].forEach((li, i) => {
    const state = finished || i < info.i ? 'done' : i === info.i ? 'now' : 'wait';
    li.className = state;
    $('.st', li).textContent = state === 'done' ? '✓ ' + formatSize(info.list[i].size)
      : state === 'now' ? `${Math.floor(info.frac * 100)}% · ${formatSize(info.list[i].size)}` : formatSize(info.list[i].size);
    $('.bar span', li).style.width = state === 'done' ? '100%' : state === 'now' ? `${(info.frac * 100).toFixed(1)}%` : '0';
  });
}
function edPatchTransfers() {
  if (Peer.prototype.edPatched) return;
  Peer.prototype.edPatched = true;
  const sendFrom = Peer.prototype.sendFrom;
  Peer.prototype.sendFrom = function (files, ...rest) { this.edOut = files; return sendFrom.call(this, files, ...rest); };
  const sumBlock = Peer.prototype.sumBlock;
  Peer.prototype.sumBlock = function (i, offset, block) { this.edI = i; this.edAt = offset + (block?.byteLength || 0); return sumBlock.call(this, i, offset, block); };
  const render = Peer.prototype.renderProgress;
  Peer.prototype.renderProgress = function (...args) {
    const r = render.apply(this, args);
    try {
      const xfer = $('.xfer', this.el);
      if (!xfer) return r;
      let line = $('.xfer-file', xfer);
      let all = $('.xfer-all', xfer);
      if (!line) {
        line = Object.assign(document.createElement('div'), { className: 'xfer-file' });
        all = Object.assign(document.createElement('button'), { type: 'button', className: 'xfer-all' });
        all.onclick = (e) => {
          e.stopPropagation();
          edStyle();
          const dlg = edFilesDlg();
          dlg.peer = this;
          dlg.last = null;
          $('ul', dlg).innerHTML = '';
          $('[data-act=close]', dlg).textContent = t('Close');
          if (!dlg.open) dlg.showModal();
          edRenderFiles(this);
        };
        $('.xfer-sub', xfer).after(line, all);
      }
      const info = edFilesOf(this);
      const cur = info?.list[info.i];
      line.textContent = cur ? cur.name.split('/').pop() : '';
      line.title = cur ? cur.name : '';
      all.hidden = !info || info.single || info.list.length < 2;
      all.textContent = t('All files') + (info && info.list.length > 1 ? ` (${info.list.length})` : '');
      edRenderFiles(this);
    } catch {}
    return r;
  };
  const end = Peer.prototype.endProgress;
  Peer.prototype.endProgress = function (completed = false) {
    try { edRenderFiles(this, completed); } catch {}
    return end.call(this, completed);
  };
}
edStyle();
edPatchTransfers();

// 3 + 4. Received files and History: tick several, then Save, Send to…, Share or Delete them together
// box: the list (.item rows, each with ._edFile); load(f): its Blob; remove(list): delete them (History only)
function edSelect(box, { load, remove, after }) {
  edStyle();
  const items = () => [...box.querySelectorAll(':scope > .item')].filter((el) => el._edFile);
  let tool = box.previousElementSibling?.classList.contains('ed-seltool') ? box.previousElementSibling : null;
  if (!tool) {
    tool = document.createElement('div');
    tool.className = 'ed-seltool';
    tool.innerHTML = '<button type="button" class="btn ghost small" data-ed="sel"></button>';
    box.before(tool);
  }
  let bar = box.nextElementSibling?.classList.contains('ed-selbar') ? box.nextElementSibling : null;
  if (!bar) {
    bar = document.createElement('div');
    bar.className = 'ed-selbar';
    bar.hidden = true;
    bar.innerHTML = '<span class="cnt" role="status"></span><button type="button" class="btn ghost small" data-ed="all"></button>'
      + '<button type="button" class="btn small" data-ed="save"></button><button type="button" class="btn ghost small" data-ed="send"></button>'
      + '<button type="button" class="btn ghost small" data-ed="share"></button><button type="button" class="btn ghost small" data-ed="del"></button>';
    box.after(bar);
  }
  const selBtn = $('[data-ed=sel]', tool);
  let on = false;
  const picked = () => items().filter((el) => $('.ed-check', el)?.checked).map((el) => el._edFile);
  const paint = () => {
    const n = picked().length;
    $('.cnt', bar).textContent = t('{n} selected', { n });
    for (const b of bar.querySelectorAll('[data-ed=save], [data-ed=send], [data-ed=share], [data-ed=del]')) b.disabled = !n;
    $('[data-ed=all]', bar).textContent = n === items().length ? t('Clear') : t('Select all');
  };
  const set = (v) => {
    on = v;
    box.classList.toggle('ed-sel-on', on);
    bar.hidden = !on;
    selBtn.textContent = on ? t('Done') : t('Select');
    selBtn.setAttribute('aria-pressed', String(on));
    for (const el of items()) {
      let c = $('.ed-check', el);
      if (on && !c) {
        c = Object.assign(document.createElement('input'), { type: 'checkbox', className: 'ed-check' });
        c.setAttribute('aria-label', el._edFile.name);
        c.onchange = paint;
        el.prepend(c);
      } else if (!on && c) c.remove();
    }
    if (on) paint();
  };
  tool.hidden = items().length < 2;
  set(false);
  selBtn.onclick = () => set(!on);
  $('[data-ed=save]', bar).textContent = t('Save');
  $('[data-ed=send]', bar).textContent = t('Send to…');
  $('[data-ed=share]', bar).textContent = t('Share');
  $('[data-ed=del]', bar).textContent = t('Delete');
  $('[data-ed=share]', bar).hidden = !navigator.canShare;
  $('[data-ed=del]', bar).hidden = !remove;
  const blobs = async (list) => {
    const out = [];
    for (const f of list) {
      const blob = await load(f);
      if (blob) out.push({ name: f.name, mime: f.mime || blob.type || '', size: blob.size, blob });
    }
    if (out.length < list.length) toast(t('This file is no longer available'));
    return out;
  };
  const asFiles = (list) => list.map((f) => new File([f.blob], f.name.split('/').pop(), { type: f.mime || f.blob.type || '' }));
  bar.onclick = async (e) => {
    const act = e.target.closest('[data-ed]')?.dataset.ed;
    if (!act) return;
    const list = picked();
    if (act === 'all') {
      const all = list.length !== items().length;
      for (const el of items()) $('.ed-check', el).checked = all;
      return paint();
    }
    if (!list.length) return;
    const btn = e.target.closest('button');
    if (act === 'save') {
      btn.disabled = true;
      try { await saveAllFiles(await blobs(list), btn); } finally { btn.disabled = false; }
    } else if (act === 'send') {
      const peer = await chooseDevice();
      if (!peer || peers.get(peer.info.id) !== peer) return;
      const files = asFiles(await blobs(list));
      if (files.length) { box.closest('dialog')?.close(); peer.sendFiles(files); }
    } else if (act === 'share') {
      const files = asFiles(await blobs(list));
      if (!files.length) return;
      if (!navigator.canShare({ files })) return toast(t('These files can\'t be shared from this browser. Use Save instead.'));
      navigator.share({ files }).catch(() => {});
    } else if (act === 'del') {
      remove(list);
      set(false);
      after?.();
    }
  };
}

// The pasted-files check (chat, the main screen): the files, and Send / Cancel. Resolves true to send.
function edPasteName(f) {
  if (!/^image\.(png|jpe?g|gif|webp)$/i.test(f.name || '') && f.name) return f;
  const d = new Date();
  const p = (n) => String(n).padStart(2, '0');
  const ext = ((f.type || 'image/png').split('/')[1] || 'png').replace('jpeg', 'jpg');
  return new File([f], `${t('Pasted image')} ${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}-${p(d.getMinutes())}-${p(d.getSeconds())}.${ext}`, { type: f.type });
}
function pasteConfirm(files, name) {
  edStyle();
  let dlg = $('#dlg-ed-paste');
  if (!dlg) {
    dlg = document.createElement('dialog');
    dlg.id = 'dlg-ed-paste';
    dlg.setAttribute('aria-labelledby', 'ed-paste-title');
    dlg.innerHTML = '<div role="heading" aria-level="3" class="h3" id="ed-paste-title"></div><div class="ed-paste-list"></div><div class="row"><button type="button" class="btn ghost" data-act="no"></button><button type="button" class="btn" data-act="yes"></button></div>';
    document.body.appendChild(dlg);
  }
  $('#ed-paste-title', dlg).textContent = t('Send {n} pasted file(s) to {name}?', { n: files.length, name });
  $('[data-act=no]', dlg).textContent = t('Cancel');
  $('[data-act=yes]', dlg).textContent = t('Send');
  const box = $('.ed-paste-list', dlg);
  for (const img of box.querySelectorAll('img')) URL.revokeObjectURL(img.src);
  box.innerHTML = '';
  for (const f of files.slice(0, 12)) {
    if (/^image\//.test(f.type)) box.appendChild(Object.assign(document.createElement('img'), { src: URL.createObjectURL(f), alt: f.name }));
    else { const s = Object.assign(document.createElement('span'), { className: 'f' }); s.append(edBadge(f.name, f.type), f.name); box.appendChild(s); }
  }
  return new Promise((resolve) => {
    const done = (ok) => { dlg.onclick = null; dlg.oncancel = null; if (dlg.open) dlg.close(); resolve(ok); };
    dlg.onclick = (e) => { const a = e.target.closest('[data-act]')?.dataset.act; if (a) done(a === 'yes'); else if (e.target === dlg) done(false); };
    dlg.oncancel = () => done(false);
    dlg.showModal();
    $('[data-act=yes]', dlg).focus();
  });
}

// 6. Paste on the main screen with several devices here (app.js handles one device): choose which one gets it
document.addEventListener('paste', async (e) => {
  if (document.querySelector('dialog[open]') || peers.size < 2 || !menuEl.hidden || IS_TV) return;
  if (e.target?.closest?.('input, textarea, select, [contenteditable]')) return;
  const files = [...(e.clipboardData?.files || [])].map(edPasteName);
  const text = files.length ? '' : (e.clipboardData?.getData('text') || '').trim();
  if (!files.length && !text) return;
  e.preventDefault();
  const peer = await chooseDevice();
  if (!peer || peers.get(peer.info.id) !== peer) return;
  if (files.length) peer.sendFiles(files);
  else peer.sendText(text);
});

// Chat lock windows (moved from app.js 2027-01-01 to make room there): called as ChatLock methods (this = ChatLock)
const chatLock = {
  dialog(mode, key, hide) {
    let dlg = document.getElementById('dlg-chatlock');
    if (!dlg) {
      dlg = document.createElement('dialog');
      dlg.id = 'dlg-chatlock';
      dlg.className = 'lock-dialog';
      dlg.setAttribute('aria-labelledby', 'chatlock-title');
      dlg.innerHTML = '<form class="lock-box" autocomplete="off" novalidate>'
        + '<svg class="lock-icon" viewBox="0 0 24 24" aria-hidden="true"><rect x="4" y="11" width="16" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/></svg>'
        + '<div role="heading" aria-level="3" class="h3" id="chatlock-title"></div><p class="muted cl-sub"></p>'
        + '<input id="chatlock-a" class="pass-input lock-input" type="password" inputmode="numeric" pattern="[0-9]*" maxlength="8" autocomplete="off">'
        + '<input id="chatlock-b" class="pass-input lock-input" type="password" inputmode="numeric" pattern="[0-9]*" maxlength="8" autocomplete="off">'
        + '<div class="choice cl-hide"><label><input type="checkbox" id="chatlock-hide"> <span></span></label></div>'
        + '<div class="choice cl-bio"><label><input type="checkbox" id="chatlock-bio"> <span></span></label></div>'
        + '<p class="small lock-msg cl-msg" role="alert"></p>'
        + '<div class="row lock-row"><button type="button" class="btn ghost" data-act="no"></button><button type="submit" class="btn" data-act="yes"></button></div>'
        + '<p class="center"><button type="button" class="btn ghost small" data-act="bio"></button></p>'
        + '<p class="center"><button type="button" class="link-btn small" data-act="forgot"></button></p></form>';
      document.body.appendChild(dlg);
    }
    const set = mode === 'set';
    const c = this.conf;
    const name = key[0] === 'p' ? loadPaired().find((p) => p.secret.startsWith(key.slice(2)))?.name || '' : key.slice(2);
    $('#chatlock-title', dlg).textContent = set ? t('Lock this chat') : t('This chat is locked');
    $('.cl-sub', dlg).textContent = set ? t('Choose a chat PIN (4 to 8 digits). It opens every chat you lock on this device.') : t('Type the chat PIN to open the chat with {name}.', { name });
    for (const [id, label] of [['#chatlock-a', set ? t('New PIN') : t('Chat PIN')], ['#chatlock-b', t('Type it again')]]) {
      $(id, dlg).placeholder = label;
      $(id, dlg).setAttribute('aria-label', label);
    }
    $('#chatlock-b', dlg).hidden = !set;
    $('.cl-hide', dlg).hidden = !set;
    $('.cl-hide span', dlg).textContent = t('Hide it too: no pop-up, sound or number for its new messages');
    $('#chatlock-hide', dlg).checked = !!hide;
    $('.cl-bio span', dlg).textContent = t('Also open with fingerprint, face or Windows Hello');
    $('#chatlock-bio', dlg).checked = false;
    $('.cl-bio', dlg).hidden = true;
    if (set) AppLock.bioAvailable().then((ok) => { $('.cl-bio', dlg).hidden = !ok; });
    $('[data-act=bio]', dlg).textContent = t('Use fingerprint or face');
    $('[data-act=bio]', dlg).parentElement.hidden = set || !(c?.bio && window.PublicKeyCredential);
    $('[data-act=forgot]', dlg).textContent = t('Forgot the PIN?');
    $('[data-act=forgot]', dlg).parentElement.hidden = set;
    $('[data-act=no]', dlg).textContent = t('Cancel');
    $('[data-act=yes]', dlg).textContent = set ? t('Lock chat') : t('Open');
    $('.cl-msg', dlg).textContent = '';
    $('#chatlock-a', dlg).value = $('#chatlock-b', dlg).value = '';
    return new Promise((resolve) => {
      let done = false;
      const finish = (v) => { if (done) return; done = true; if (dlg.open) dlg.close(); resolve(v); };
      const msg = (s) => { $('.cl-msg', dlg).textContent = s; };
      dlg.onclose = () => finish(false);
      dlg.onclick = async (e) => {
        const act = e.target.closest('[data-act]')?.dataset.act;
        if (act === 'no') finish(false);
        else if (act === 'bio') { if (await this.bioCheck()) finish(true); else msg(t('That didn\'t work. Type your PIN instead.')); }
        else if (act === 'forgot') {
          if (!confirm(t('Remove the chat lock? The locked chats are cleared on this device.'))) return;
          this.forgot();
          finish(false);
        }
      };
      $('form', dlg).onsubmit = async (e) => {
        e.preventDefault();
        const a = $('#chatlock-a', dlg).value.trim();
        if (!/^\d{4,8}$/.test(a)) return msg(t('The PIN is 4 to 8 digits.'));
        if (set) {
          if (a !== $('#chatlock-b', dlg).value.trim()) return msg(t('The two PINs are not the same.'));
          const salt = b64u(crypto.getRandomValues(new Uint8Array(16)));
          const iter = 200000;
          const conf = { salt, iter, hash: await AppLock.hash(a, salt, iter), keys: { [key]: { hide: !!$('#chatlock-hide', dlg).checked } } };
          this.conf = conf;
          if ($('#chatlock-bio', dlg).checked) { try { await this.bioCreate(); } catch {} }
          return finish(true);
        }
        if (this.waitLeft()) return msg(t('Too many wrong PINs. Try again in {n} s.', { n: this.waitLeft() }));
        if (await this.check(a)) { this.tries = { n: 0, until: 0 }; return finish(true); }
        const tr = this.tries;
        tr.n++;
        if (tr.n >= 5) tr.until = Date.now() + Math.min(36e5, 30000 * 2 ** (tr.n - 5));
        $('#chatlock-a', dlg).value = '';
        msg(this.waitLeft() ? t('Too many wrong PINs. Try again in {n} s.', { n: this.waitLeft() }) : t('Wrong PIN. Try again.'));
      };
      dlg.showModal();
      $('#chatlock-a', dlg).focus();
    });
  },
  async bioCreate() {
    const cred = await navigator.credentials.create({ publicKey: {
      challenge: crypto.getRandomValues(new Uint8Array(32)),
      rp: { name: 'OmniBeam', id: location.hostname },
      user: { id: crypto.getRandomValues(new Uint8Array(16)), name: 'OmniBeam chat lock', displayName: me.name || 'OmniBeam' },
      pubKeyCredParams: [{ type: 'public-key', alg: -7 }, { type: 'public-key', alg: -257 }],
      authenticatorSelection: { authenticatorAttachment: 'platform', userVerification: 'required', residentKey: 'discouraged' },
      timeout: 60000, attestation: 'none',
    } });
    if (!cred) return;
    this.conf = { ...this.conf, bio: b64u(cred.rawId) };
  },
  async bioCheck() {
    const c = this.conf;
    if (!c?.bio) return false;
    try {
      const a = await navigator.credentials.get({ publicKey: {
        challenge: crypto.getRandomValues(new Uint8Array(32)), rpId: location.hostname, timeout: 60000,
        allowCredentials: [{ type: 'public-key', id: unb64u(c.bio) }], userVerification: 'required',
      } });
      return !!(a && new Uint8Array(a.response.authenticatorData)[32] & 0x04);
    } catch { return false; }
  },
  // Forgot the PIN: the locked chats' messages and files are deleted here, then the lock is gone
  forgot() {
    for (const key of Object.keys(this.keys())) {
      const who = key[0] === 'p' ? { pair: key.slice(2), name: loadPaired().find((p) => p.secret.startsWith(key.slice(2)))?.name || '' } : { pair: '', name: key.slice(2) };
      for (const x of chatItems(who)) {
        try {
          if (x.dir === 'out') Sent.remove(x.item.id);
          else if (x.kind === 'text') Messages.remove(x.item);
          else History.remove(x.item);
        } catch {}
      }
    }
    this.conf = null;
    this.open.clear();
    chatChanged();
    toast(t('The chat lock is removed and the locked chats are cleared.'), 5000);
  },
};

// Texts and pictures that arrive, straight onto the clipboard (2027-01-02; app.js AutoCopy calls this when it is on)
const autoCopy = {
  wait: null,
  async write(it) {
    const app = window.OmniBeamApp;
    if (app?.copy) {
      const r = await app.copy(it.text != null ? { text: it.text } : { png: new Uint8Array(await (await toPng(it.blob)).arrayBuffer()) }).catch(() => null);
      if (r && r.ok) return true;
    }
    return it.text != null ? writeClip(it.text) : writeClipImage(it.blob);
  },
  async put(peer, it) {
    if (!AutoCopy.on() || IS_TV) return;
    if (it.text != null) { it.text = String(it.text).slice(0, CLIP_MAX); lastClip = it.text; }
    else if (it.blob) lastClipSig = await clipSig(it.blob).catch(() => lastClipSig);
    if (await this.write(it)) return this.done(peer, it);
    this.wait = { peer, it }; // a browser writes the clipboard only while the page is in front
  },
  done(peer, it) {
    toast(it.text != null ? t('Copied what {name} sent', { name: peer.info.name }) : t('Picture from {name} copied', { name: peer.info.name }));
    wsSend({ type: 'stat', kind: 'autocopy' });
  },
  // Received files: only one picture or one small text file (the clipboard holds one thing)
  async files(peer, files) {
    if (!AutoCopy.on() || files.length !== 1 || !files[0].blob) return;
    const f = files[0];
    if (/^image\/(png|jpeg|webp|gif|bmp)$/.test(f.mime || f.blob.type) || /\.(png|jpe?g|webp|gif|bmp)$/i.test(f.name)) return this.put(peer, { blob: f.blob });
    if (f.size <= CLIP_MAX && (/^text\/plain/.test(f.mime || '') || /\.(txt|md)$/i.test(f.name))) return this.put(peer, { text: await f.blob.text() });
  },
};
window.addEventListener('focus', () => {
  const w = autoCopy.wait;
  if (!w || document.hidden) return;
  autoCopy.wait = null;
  autoCopy.write(w.it).then((ok) => ok && autoCopy.done(w.peer, w.it));
});

window.LaterUi = { autoCopy, chatLock, pasteConfirm, edPasteName, messageBanner, clearChat, showClipImage, openHistory, Gallery, exportHistory, openShortcuts, openMeDialog, openSendLink, printPoster, saveAlbum, openSendAll, askClearChat, openActions, showReceived, showLoop, askAccept };
})();
