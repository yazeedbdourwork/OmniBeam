// OmniBeam: Search all chats and Archived chats (⋯ menu, 2026-12-01). Loaded by app.js when first used.
// Search all chats: the words typed are looked for in every message kept on this device (received: Messages, sent:
// Sent) and in the names of the files sent and received (History, Sent), newest first. A locked chat that isn't open
// right now is left out. A result opens its chat at that message.
// Archived chats: chats hidden from the list of devices (Archive in app.js), with Open and Unarchive.
// Nothing goes to the server. It uses app.js's helpers ($, t, toast, Messages, Sent, History, loadPaired, chatKey,
// ChatLock, Archive, openChatByKey, timeAgo, escapeHtml…) directly.
'use strict';
(function () {
  const MAX_HITS = 200;
  const STYLE = `
.chats-dialog { width: min(560px, 100vw); max-width: 100vw; max-height: 100dvh; }
@media (max-width: 600px) { .chats-dialog { width: 100vw; margin: 0; border-radius: 0; height: 100dvh; } }
.cs-input { width: 100%; padding: 10px 12px; border-radius: 12px; border: 1px solid rgba(127,127,127,.35); background: transparent; color: inherit; font: inherit; box-sizing: border-box; }
.cs-list { list-style: none; margin: 10px 0; padding: 0; display: flex; flex-direction: column; gap: 6px; max-height: 56vh; overflow-y: auto; }
.cs-list li > button { display: flex; flex-direction: column; align-items: stretch; gap: 2px; width: 100%; text-align: start; padding: 9px 12px; border: 0; border-radius: 12px; background: rgba(127,127,127,.1); color: inherit; font: inherit; cursor: pointer; }
.cs-list li > button:hover, .cs-list li > button:focus-visible { background: rgba(127,127,127,.2); }
.cs-list .cs-who { display: flex; gap: 8px; justify-content: space-between; font-size: 13px; opacity: .8; }
.cs-list .cs-text { overflow: hidden; text-overflow: ellipsis; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; unicode-bidi: plaintext; }
.cs-list mark { background: var(--accent, #5248e8); color: #fff; border-radius: 4px; padding: 0 2px; }
.cs-count { min-height: 1.3em; }
.ca-row { display: flex; align-items: center; gap: 8px; padding: 8px 10px; border-radius: 12px; background: rgba(127,127,127,.1); }
.ca-row .ca-name { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-weight: 600; }
.chats-dialog .row { flex-wrap: wrap; }
`;
  let styled = false;
  let sdlg = null, adlg = null;
  let timer = 0;
  const esc = (s) => escapeHtml(String(s));
  function addStyle() {
    if (styled) return;
    styled = true;
    const s = document.createElement('style');
    s.textContent = STYLE;
    document.head.appendChild(s);
  }
  // The chat an item belongs to: { key, name }
  function whoOf(item, field) {
    if (item.pair) {
      const p = loadPaired().find((x) => x.secret.startsWith(item.pair));
      return { key: 'p:' + item.pair, name: p?.name || item[field] || '?' };
    }
    return { key: 'n:' + (item[field] || ''), name: item[field] || '?' };
  }
  const fold = (s) => String(s).toLocaleLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '');
  // Everything that matches q, newest first
  function find(q) {
    const want = fold(q.trim());
    if (want.length < 2) return [];
    Messages.load();
    Sent.load();
    const hits = [];
    const add = (who, at, text, mid, dir) => {
      if (ChatLock.guards(who.key)) return;
      if (fold(text).includes(want)) hits.push({ ...who, at, text, mid, dir });
    };
    for (const m of Messages.items) if (typeof m.text === 'string') add(whoOf(m, 'from'), m.at, m.text, m.id, 'in');
    for (const e of Sent.items) {
      if (e.text !== undefined) add(whoOf(e, 'to'), e.at, e.text, e.id, 'out');
      else for (const f of e.files || []) add(whoOf(e, 'to'), e.at, '📎 ' + f.name, null, 'out');
    }
    for (const f of History.items) add(whoOf(f, 'from'), f.at, '📎 ' + f.name, null, 'in');
    return hits.sort((a, b) => b.at - a.at).slice(0, MAX_HITS);
  }
  // The text around the first match, with the match marked
  function snippet(text, q) {
    const s = String(text).replace(/\s+/g, ' ');
    const i = fold(s).indexOf(fold(q.trim()));
    if (i < 0) return esc(s.slice(0, 160));
    const from = Math.max(0, i - 40);
    const n = q.trim().length;
    return (from ? '…' : '') + esc(s.slice(from, i)) + '<mark>' + esc(s.slice(i, i + n)) + '</mark>' + esc(s.slice(i + n, i + n + 110));
  }
  function paintHits() {
    const q = $('.cs-input', sdlg).value;
    const hits = find(q);
    const list = $('.cs-list', sdlg);
    list.replaceChildren(...hits.map((h) => {
      const li = document.createElement('li');
      li.innerHTML = '<button type="button"><span class="cs-who"><b></b><small></small></span><span class="cs-text"></span></button>';
      $('b', li).textContent = (h.dir === 'out' ? t('You') + ' → ' : '') + h.name;
      $('small', li).textContent = timeAgo(h.at);
      $('.cs-text', li).innerHTML = snippet(h.text, q);
      $('button', li).onclick = () => go(h);
      return li;
    }));
    $('.cs-count', sdlg).textContent = q.trim().length < 2 ? t('Type at least 2 letters.') : hits.length ? t('{n} found', { n: hits.length }) : t('Nothing found');
  }
  async function go(h) {
    sdlg.close();
    await openChatByKey(h.key);
    if (h.mid) setTimeout(() => window.Chat?.jumpTo?.(h.mid), 350);
  }
  function search(q = '') {
    addStyle();
    if (!sdlg) {
      sdlg = document.createElement('dialog');
      sdlg.id = 'dlg-chatsearch';
      sdlg.className = 'chats-dialog';
      sdlg.setAttribute('aria-labelledby', 'cs-title');
      sdlg.innerHTML = `<h3 id="cs-title">${esc(t('Search all chats'))}</h3>
        <input type="search" class="cs-input" maxlength="100" aria-label="${esc(t('Search all chats'))}" placeholder="${esc(t('Words or a file name'))}">
        <p class="muted small cs-count" role="status" aria-live="polite"></p>
        <ul class="cs-list"></ul>
        <div class="row"><button type="button" class="btn ghost" data-act="close">${esc(t('Close'))}</button></div>`;
      document.body.appendChild(sdlg);
      $('.cs-input', sdlg).addEventListener('input', () => { clearTimeout(timer); timer = setTimeout(paintHits, 150); });
      $('[data-act=close]', sdlg).onclick = () => sdlg.close();
    }
    if (q) $('.cs-input', sdlg).value = q;
    paintHits();
    if (!sdlg.open) sdlg.showModal();
    $('.cs-input', sdlg).focus();
    wsSend({ type: 'stat', kind: 'chatsearch' });
  }
  function paintArchived() {
    const list = $('.cs-list', adlg);
    const rows = Archive.list();
    list.replaceChildren(...rows.map((a) => {
      const li = document.createElement('li');
      li.className = 'ca-row';
      li.innerHTML = '<span class="ca-name"></span><small class="muted"></small><button type="button" class="btn small" data-act="open"></button><button type="button" class="btn ghost small" data-act="unarchive"></button>';
      $('.ca-name', li).textContent = a.name;
      $('small', li).textContent = a.at ? timeAgo(a.at) : '';
      $('[data-act=open]', li).textContent = t('Open');
      $('[data-act=unarchive]', li).textContent = t('Unarchive');
      $('[data-act=open]', li).onclick = () => { adlg.close(); openChatByKey('p:' + a.pair); };
      $('[data-act=unarchive]', li).onclick = () => { Archive.set(a.pair, false); toast(t('{name} is back in the list', { name: a.name })); paintArchived(); };
      return li;
    }));
    $('.cs-count', adlg).textContent = rows.length ? '' : t('No archived chats.');
  }
  function archived() {
    addStyle();
    if (!adlg) {
      adlg = document.createElement('dialog');
      adlg.id = 'dlg-archived';
      adlg.className = 'chats-dialog';
      adlg.setAttribute('aria-labelledby', 'ca-title');
      adlg.innerHTML = `<h3 id="ca-title">${esc(t('Archived chats'))}</h3>
        <p class="muted small">${esc(t('Archived chats are hidden from your devices. Nothing is deleted, and a chat comes back by itself when a new message arrives.'))}</p>
        <p class="muted small cs-count" role="status"></p>
        <ul class="cs-list"></ul>
        <div class="row"><button type="button" class="btn ghost" data-act="close">${esc(t('Close'))}</button></div>`;
      document.body.appendChild(adlg);
      $('[data-act=close]', adlg).onclick = () => adlg.close();
    }
    paintArchived();
    if (!adlg.open) adlg.showModal();
  }
  window.Chats = { search, find, archived };
})();
