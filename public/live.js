// OmniBeam: live links (2026-12-11), loaded by app.js when first used.
// A live link sends files straight from this open page to whoever opens the link: no size limit, and nothing is kept
// on the server. Made from Share files by link ("Too big? Make a live link") when a file is over the link limit, or
// any time. The link is omnibeam.site/#live=<secret>&n=<what>: the part after # never reaches a server.
//   - The sender's page and every page that opens the link join a "live" room on the server, named by a hash of the
//     secret (join-live). Like a team room, they then see each other (the server adds `live` to the device's info).
//   - When a device with this link's room shows up, the sender's page sends it the files, as to any device: it taps
//     Accept, and the files come over the usual encrypted connection (direct, else through the server, with resume).
//   - Who got them shows in the live link's window. Stop (or closing the page) ends the link.
// The device that opens it sees a short window: waiting for the sender's page, then connected.
// It uses app.js's helpers ($, t, toast, peers, wsSend, sha256Hex, randomSecret, keepAwake, formatSize…) directly.
'use strict';
(function () {
  const STYLE = `
.live-dialog { width: min(480px, 100vw); max-width: 100vw; }
.live-dialog .live-url { width: 100%; font: 13px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; direction: ltr; }
.live-dialog .live-qr { width: 180px; height: 180px; margin: 10px auto; background: #fff; border-radius: 10px; padding: 6px; }
.live-dialog .live-qr svg { width: 100%; height: 100%; display: block; }
.live-dialog .live-who { list-style: none; margin: 10px 0; padding: 0; }
.live-dialog .live-who li { padding: 6px 0; border-bottom: 1px solid rgba(127, 127, 127, .2); display: flex; justify-content: space-between; gap: 8px; }
.live-dialog .live-who li span:last-child { color: var(--muted, #888); }
.live-dialog .live-who li.ok span:last-child { color: #1a9a4b; font-weight: 600; }
.live-dialog .row { flex-wrap: wrap; }
.live-dialog .row .btn { flex: 1 1 120px; }
.live-wait { text-align: center; }
.live-wait .live-spin { width: 28px; height: 28px; margin: 12px auto; border-radius: 50%; border: 3px solid rgba(127, 127, 127, .3); border-top-color: var(--accent, #6c63ff); animation: live-spin 1s linear infinite; }
@keyframes live-spin { to { transform: rotate(360deg); } }
`;
  let styled = false;
  let mine = null; // the live link this page sends: { secret, id, files, url, got: Map(peer id -> { name, state }) }
  let opened = null; // a live link opened here: { id, what, found, timer }

  function addStyle() {
    if (styled) return;
    styled = true;
    const s = document.createElement('style');
    s.textContent = STYLE;
    document.head.appendChild(s);
  }
  const esc = (v) => String(v).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
  const roomOf = (secret) => sha256Hex(`omnibeam-live:${secret}`);
  const tag = (id) => id.slice(0, 16);
  const inRoom = (peer, id) => !!id && [].concat(peer?.info?.live || []).includes(tag(id));
  const whatOf = (files) => {
    const size = formatSize(files.reduce((s, f) => s + f.size, 0));
    return files.length > 1 ? `${t('{n} files', { n: files.length })} · ${size}` : `${files[0].name} · ${size}`;
  };
  function join() {
    if (mine) wsSend({ type: 'join-live', id: mine.id, made: 1 });
    if (opened) wsSend({ type: 'join-live', id: opened.id });
  }
  // The connection to the server came back (or opened late): join again
  window.addEventListener('omnibeam-ws-open', join);

  // ---------- Making a live link ----------
  function pick() {
    const input = document.createElement('input');
    input.type = 'file';
    input.multiple = true;
    input.onchange = () => { const files = [...input.files]; if (files.length) make(files); };
    input.click();
  }
  async function make(files) {
    if (!files.length) return;
    if (!window.crypto?.subtle || !window.RTCPeerConnection) return toast(t('This browser can\'t do that here'));
    if (!(await confirmRights())) return;
    if (mine) stop(false);
    const secret = randomSecret();
    const id = await roomOf(secret);
    const what = whatOf(files);
    mine = { secret, id, files, what, url: `${location.origin}/#live=${secret}&n=${encodeURIComponent(what)}`, got: new Map() };
    join();
    keepAwake('live', true);
    show();
    // Someone who opened it may already be here
    for (const p of peers.values()) seen(p);
  }
  function dialog() {
    addStyle();
    let dlg = document.getElementById('dlg-live');
    if (dlg) return dlg;
    dlg = document.createElement('dialog');
    dlg.id = 'dlg-live';
    dlg.className = 'live-dialog';
    dlg.setAttribute('aria-labelledby', 'live-title');
    dlg.innerHTML = `<h3 id="live-title"></h3>
      <p class="muted" data-k="about"></p>
      <p><b class="live-what"></b></p>
      <input class="live-url" readonly aria-label="">
      <div class="live-qr" aria-hidden="true"></div>
      <p class="muted small" data-k="keep"></p>
      <ul class="live-who" aria-live="polite"></ul>
      <div class="row">
        <button type="button" class="btn" data-act="copy"></button>
        <button type="button" class="btn ghost" data-act="share"></button>
        <button type="button" class="btn ghost" data-act="hide"></button>
        <button type="button" class="btn danger" data-act="stop"></button>
      </div>`;
    dlg.onclick = (e) => {
      const act = e.target.closest('[data-act]')?.dataset.act;
      if (!act || !mine) return;
      if (act === 'copy') navigator.clipboard?.writeText(mine.url).then(() => toast(t('Link copied')), () => { $('.live-url', dlg).select(); });
      if (act === 'share') navigator.share?.({ title: t('Live link'), text: mine.what, url: mine.url }).catch(() => {});
      if (act === 'hide') dlg.close();
      if (act === 'stop') stop(true);
    };
    document.body.appendChild(dlg);
    return dlg;
  }
  async function show() {
    if (!mine) return;
    const dlg = dialog();
    $('#live-title', dlg).textContent = t('Live link');
    $('[data-k=about]', dlg).textContent = t('Anyone with this link gets these files straight from this page: no size limit, and nothing is kept on the server.');
    $('[data-k=keep]', dlg).textContent = t('Keep this page open until they have the files. The link stops working when you close it or tap Stop.');
    $('.live-what', dlg).textContent = mine.what;
    $('.live-url', dlg).value = mine.url;
    $('.live-url', dlg).setAttribute('aria-label', t('Live link'));
    $('[data-act=copy]', dlg).textContent = t('Copy link');
    $('[data-act=share]', dlg).textContent = t('Share');
    $('[data-act=share]', dlg).hidden = !navigator.share;
    $('[data-act=hide]', dlg).textContent = t('Close');
    $('[data-act=stop]', dlg).textContent = t('Stop the live link');
    render();
    if (!dlg.open) dlg.showModal();
    const box = $('.live-qr', dlg);
    box.innerHTML = '';
    try {
      await window.loadQr();
      const qr = qrcode(0, 'M');
      qr.addData(mine.url);
      qr.make();
      box.innerHTML = qr.createSvgTag({ cellSize: 4, margin: 2, scalable: true });
    } catch { box.hidden = true; }
  }
  const STATES = {
    asking: 'Waiting for them to accept…',
    sending: 'Sending…',
    ok: '✓ Got the files',
    declined: 'Declined',
    failed: 'Not finished',
    cancelled: 'Cancelled',
  };
  function render() {
    const dlg = document.getElementById('dlg-live');
    if (!dlg || !mine) return;
    const list = $('.live-who', dlg);
    list.innerHTML = '';
    if (!mine.got.size) {
      const li = document.createElement('li');
      li.innerHTML = `<span class="muted">${esc(t('Nobody has opened it yet.'))}</span>`;
      list.appendChild(li);
    }
    for (const g of mine.got.values()) {
      const li = document.createElement('li');
      li.className = g.state;
      li.innerHTML = `<span>${esc(g.name)}</span><span>${esc(t(STATES[g.state] || g.state))}</span>`;
      list.appendChild(li);
    }
  }
  // A device is here (or its info changed): if it opened this page's live link, it gets the files
  function seen(peer) {
    if (mine && inRoom(peer, mine.id) && !mine.got.has(peer.info.id)) {
      const live = mine;
      const g = { name: peer.info.name, state: 'asking' };
      live.got.set(peer.info.id, g);
      render();
      toast(t('{name} opened your live link', { name: peer.info.name }));
      peer.sendFiles(live.files, { onAccept: () => { g.state = 'sending'; render(); } }).then(() => {
        if (mine !== live) return;
        g.state = peer.lastSendResult === 'ok' ? 'ok' : peer.lastSendResult || 'failed';
        render();
      }).catch(() => { g.state = 'failed'; render(); });
    }
    if (opened && !opened.found && inRoom(peer, opened.id)) found(peer);
  }
  function stop(tell) {
    if (!mine) return;
    wsSend({ type: 'leave-live', id: mine.id });
    // Transfers still going are stopped too: the link said it would end here
    for (const [pid, g] of mine.got) if (g.state === 'asking' || g.state === 'sending') peers.get(pid)?.abort('Transfer cancelled');
    mine = null;
    keepAwake('live', false);
    const dlg = document.getElementById('dlg-live');
    if (dlg?.open) dlg.close();
    if (tell) toast(t('The live link was stopped'));
  }

  // ---------- Opening a live link ----------
  async function open(secret, what) {
    const id = await roomOf(secret);
    if (mine && mine.id === id) return show(); // (this page's own link)
    if (opened) leave();
    opened = { id, what: String(what || '').slice(0, 120), found: false, timer: 0 };
    wsSend({ type: 'join-live', id });
    const dlg = waitDialog();
    $('.live-state', dlg).textContent = t('Connecting to the sender…');
    $('.live-spin', dlg).hidden = false;
    if (!dlg.open) dlg.showModal();
    // The sender's page isn't here after a while
    opened.timer = setTimeout(() => {
      if (!opened || opened.found) return;
      $('.live-state', dlg).textContent = t('The sender\'s page isn\'t open right now. Ask them to open OmniBeam with the live link, and keep this page open.');
      $('.live-spin', dlg).hidden = true;
    }, 15000);
    for (const p of peers.values()) seen(p);
  }
  function waitDialog() {
    addStyle();
    let dlg = document.getElementById('dlg-live-wait');
    if (dlg) return dlg;
    dlg = document.createElement('dialog');
    dlg.id = 'dlg-live-wait';
    dlg.className = 'live-dialog live-wait';
    dlg.setAttribute('aria-labelledby', 'live-wait-title');
    dlg.innerHTML = `<h3 id="live-wait-title"></h3>
      <p><b class="live-what"></b></p>
      <div class="live-spin" aria-hidden="true"></div>
      <p class="live-state" role="status" aria-live="polite"></p>
      <div class="row"><button type="button" class="btn ghost" data-act="leave"></button></div>`;
    dlg.onclick = (e) => { if (e.target.closest('[data-act=leave]')) { leave(); dlg.close(); } };
    document.body.appendChild(dlg);
    $('#live-wait-title', dlg).textContent = t('Live link');
    $('[data-act=leave]', dlg).textContent = t('Close');
    return dlg;
  }
  function found(peer) {
    opened.found = true;
    clearTimeout(opened.timer);
    const dlg = waitDialog();
    if (dlg.open) dlg.close();
    toast(t('Connected to {name}. Tap Accept when the files are offered.', { name: peer.info.name }), 6000);
  }
  function leave() {
    if (!opened) return;
    clearTimeout(opened.timer);
    wsSend({ type: 'leave-live', id: opened.id });
    opened = null;
  }
  function openFromHash(secret, what) {
    const dlg = waitDialog();
    $('.live-what', dlg).textContent = what || '';
    open(secret, what).catch(() => {});
  }

  window.Live = { pick, make, seen, open: openFromHash, show, stop, active: () => !!mine };
})();
