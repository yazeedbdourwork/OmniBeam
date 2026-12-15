// OmniBeam: "Show on TV" (2026-12-15). Photos, videos, music or a slideshow shown on a Chromecast or a TV that
// Chrome can cast to, from Preview of a received file (media.js), the photo gallery and the share link page (get.js).
// It uses the Presentation API: Chrome opens /cast (cast.html + cast-show.js) for the TV, and the files go to it over
// that connection, in pieces. Nothing is uploaded to the internet. Where Chrome can't cast this way (most phones,
// Safari, Firefox), the button doesn't show; Safari's own video controls have AirPlay.
// Works on its own (no app.js needed): the page may set Cast.t to its translator.
'use strict';
(function () {
  const URL_TV = '/cast';
  const PIECE = 256 * 1024;
  const MAX = 800 * 1024 * 1024; // what is sent at most in one go
  const STYLE = `
.cast-bar { position: fixed; left: 50%; bottom: 16px; transform: translateX(-50%); z-index: 2147482000; display: flex; gap: 6px; align-items: center;
  padding: 8px 10px; border-radius: 999px; background: rgba(20,20,30,.92); color: #fff; box-shadow: 0 4px 18px rgba(0,0,0,.35); font: 14px system-ui, sans-serif; }
.cast-bar[hidden] { display: none; }
.cast-bar span { padding: 0 8px; white-space: nowrap; }
.cast-bar button { min-width: 36px; height: 34px; border-radius: 999px; border: 0; background: rgba(255,255,255,.14); color: #fff; font: inherit; cursor: pointer; }
.cast-bar button:hover { background: rgba(255,255,255,.26); }
`;
  const tr = (s, v) => {
    const fn = window.Cast.t || (typeof t === 'function' ? t : null);
    return fn ? fn(s, v) : s.replace(/\{(\w+)\}/g, (m, k) => (v && k in v ? v[k] : m));
  };
  let request = null;
  let available = null; // null: not known yet
  const waiting = new Set(); // buttons to show when a TV is found
  let conn = null;
  let ready = null;
  let sent = new Map(); // a file sent before (Blob) -> its id on the TV
  let seq = 0;
  let bar = null;
  let playing = true;
  const able = () => typeof window.PresentationRequest === 'function' && window.isSecureContext !== false;
  function req() {
    if (!request) request = new window.PresentationRequest([new URL(URL_TV, location.origin).href]);
    return request;
  }
  function watch() {
    if (available !== null || !able()) return;
    available = false;
    try {
      req().getAvailability().then((a) => {
        const set = () => { available = !!a.value; for (const b of waiting) b.hidden = !available; };
        a.onchange = set;
        set();
      }, () => {
        // Can't watch for TVs here (some Chrome builds): show the button, Chrome's own list says if there is none
        available = true;
        for (const b of waiting) b.hidden = false;
      });
    } catch { available = false; }
  }
  // A "Show on TV" button for what getItems() gives ([{ blob, name, type }]); hidden until a TV is there
  function button(getItems, opts = {}) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = opts.className || 'btn ghost';
    b.dataset.act = 'cast';
    b.textContent = tr('Show on TV');
    b.hidden = true;
    if (!able()) return b;
    waiting.add(b);
    watch();
    b.hidden = !available;
    b.onclick = async () => {
      try {
        const items = await getItems();
        await show(items, 0, opts.sec);
      } catch (err) {
        if (err?.name !== 'AbortError' && err?.name !== 'NotAllowedError') console.warn('Cast', err);
        if (err?.name === 'NotFoundError') toastish(tr('No TV found. Check that it is on the same Wi-Fi.'));
      }
    };
    return b;
  }
  function toastish(text) {
    if (typeof toast === 'function') return toast(text);
    if (typeof window.omniToast === 'function') return window.omniToast(text);
  }
  async function connect() {
    if (conn && conn.state === 'connected') return conn;
    const c = await req().start();
    conn = c;
    sent = new Map();
    ready = new Promise((resolve) => {
      const done = setTimeout(resolve, 8000); // older receivers say nothing: go on anyway
      c.addEventListener('message', (e) => {
        let m;
        try { m = JSON.parse(e.data); } catch { return; }
        if (m.t === 'ready') { clearTimeout(done); resolve(); }
        else if (m.t === 'state') { playing = !!m.playing; paintBar(m); }
      });
    });
    const gone = () => { if (conn === c) { conn = null; sent = new Map(); if (bar) bar.hidden = true; } };
    c.addEventListener('close', gone);
    c.addEventListener('terminate', gone);
    if (c.state !== 'connected') await new Promise((resolve, reject) => { c.addEventListener('connect', resolve, { once: true }); c.addEventListener('close', () => reject(new Error('closed')), { once: true }); });
    await ready;
    try { if (typeof wsSend === 'function') wsSend({ type: 'stat', kind: 'cast' }); } catch {}
    return c;
  }
  async function sendFile(c, item) {
    if (sent.has(item.blob)) return sent.get(item.blob);
    const id = `f${++seq}`;
    c.send(JSON.stringify({ t: 'file', id, name: item.name || '', type: item.type || item.blob.type || '', size: item.blob.size }));
    for (let at = 0, n = 0; at < item.blob.size; at += PIECE, n++) {
      if (c.state !== 'connected') throw new Error('closed');
      c.send(await item.blob.slice(at, at + PIECE).arrayBuffer());
      if (n % 8 === 7) await new Promise((r) => setTimeout(r, 0));
    }
    c.send(JSON.stringify({ t: 'end', id }));
    sent.set(item.blob, id);
    return id;
  }
  // Show items on the TV, starting at the one numbered `at` (a slideshow when there are more photos)
  async function show(items, at = 0, sec = 7) {
    items = (items || []).filter((x) => x && x.blob && /^(image|video|audio)\//.test(x.type || x.blob.type || ''));
    if (!items.length) return;
    let total = 0;
    items = items.filter((x) => (total += x.blob.size) <= MAX || x === items[0]);
    const c = await connect();
    paintBar({ at, n: items.length });
    // The one to show first goes first, then the others in the background
    const order = [at, ...items.map((_, i) => i).filter((i) => i !== at)];
    const ids = new Array(items.length);
    ids[at] = await sendFile(c, items[at]);
    c.send(JSON.stringify({ t: 'show', ids: [ids[at]], at: 0, sec }));
    if (items.length > 1) {
      for (const i of order.slice(1)) ids[i] = await sendFile(c, items[i]);
      c.send(JSON.stringify({ t: 'show', ids, at, sec }));
    }
  }
  function paintBar(s = {}) {
    if (!bar) {
      const st = document.createElement('style');
      st.textContent = STYLE;
      document.head.appendChild(st);
      bar = document.createElement('div');
      bar.className = 'cast-bar';
      bar.setAttribute('role', 'group');
      bar.innerHTML = '<span></span><button type="button" data-c="prev">◀</button><button type="button" data-c="pp">⏯</button><button type="button" data-c="next">▶</button><button type="button" data-c="stop">✕</button>';
      bar.querySelector('[data-c=prev]').setAttribute('aria-label', tr('Previous'));
      bar.querySelector('[data-c=next]').setAttribute('aria-label', tr('Next'));
      bar.querySelector('[data-c=pp]').setAttribute('aria-label', tr('Play or pause'));
      bar.querySelector('[data-c=stop]').setAttribute('aria-label', tr('Stop showing on TV'));
      bar.addEventListener('click', (e) => {
        const c = e.target.closest('[data-c]')?.dataset.c;
        if (!c || !conn) return;
        if (c === 'stop') { try { conn.terminate(); } catch {} conn = null; bar.hidden = true; return; }
        if (c === 'pp') { playing = !playing; conn.send(JSON.stringify({ t: playing ? 'play' : 'pause' })); return; }
        conn.send(JSON.stringify({ t: c }));
      });
      document.body.appendChild(bar);
    }
    bar.querySelector('span').textContent = '📺 ' + tr('On the TV') + (s.n > 1 ? ` · ${(s.at || 0) + 1} / ${s.n}` : '');
    const many = (s.n || 1) > 1;
    bar.querySelector('[data-c=prev]').hidden = bar.querySelector('[data-c=next]').hidden = !many;
    bar.hidden = false;
  }
  window.Cast = Object.assign(window.Cast || {}, { able, button, show, connected: () => !!conn && conn.state === 'connected' });
})();
