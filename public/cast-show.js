// OmniBeam on the TV (2026-12-15): the page a Chromecast or TV shows for "Show on TV" (cast.js). It is opened by
// the sending browser with the Presentation API and gets the photos, videos and music over that connection, in
// pieces: { t: 'file', id, name, type, size }, then the bytes, then { t: 'end', id }; then { t: 'show', ids, at,
// sec } and the remote buttons { t: 'play' | 'pause' | 'next' | 'prev' }. It answers { t: 'ready' } and
// { t: 'state', at, playing }. Nothing is uploaded.
'use strict';
(function () {
  const stage = document.getElementById('stage');
  const nameEl = document.getElementById('cs-name');
  const files = new Map(); // id -> { name, type, size, parts: [], got, blob, url }
  let conn = null;
  let list = [];   // ids being shown
  let at = 0;
  let sec = 7;
  let timer = 0;
  let playing = true;
  let current = null; // { id, el }
  let nameTimer = 0;
  const send = (o) => { try { conn?.send(JSON.stringify(o)); } catch {} };
  const kind = (f) => (/^video\//.test(f.type) ? 'video' : /^audio\//.test(f.type) ? 'audio' : /^image\//.test(f.type) ? 'image' : '');
  function state() { send({ t: 'state', at, n: list.length, playing }); }
  function showName(text) {
    nameEl.textContent = text;
    nameEl.hidden = !text;
    clearTimeout(nameTimer);
    nameTimer = setTimeout(() => { nameEl.hidden = true; }, 4000);
  }
  function show(i) {
    clearTimeout(timer);
    if (!list.length) return;
    at = (i + list.length) % list.length;
    const f = files.get(list[at]);
    if (!f || !f.url) return; // still arriving: shown when it's there (see end)
    if (current?.el?.pause) current.el.pause();
    const k = kind(f);
    let el;
    if (k === 'image') {
      el = new Image();
      el.alt = '';
      el.src = f.url;
      if (playing && list.length > 1) timer = setTimeout(() => show(at + 1), sec * 1000);
    } else if (k === 'video' || k === 'audio') {
      el = document.createElement(k);
      el.src = f.url;
      el.autoplay = playing;
      el.playsInline = true;
      el.onended = () => { if (list.length > 1) show(at + 1); };
      if (k === 'audio') {
        const box = document.createElement('div');
        box.className = 'cs-audio';
        box.innerHTML = '<span>🎵</span><p></p>';
        box.querySelector('p').textContent = f.name;
        box.appendChild(el);
        current = { id: list[at], el };
        stage.replaceChildren(box);
        showName(list.length > 1 ? `${at + 1} / ${list.length}` : '');
        return state();
      }
    } else return;
    current = { id: list[at], el };
    stage.replaceChildren(el);
    showName((list.length > 1 ? `${at + 1} / ${list.length} · ` : '') + f.name);
    state();
  }
  function onMessage(e) {
    const d = e.data;
    if (typeof d !== 'string') {
      // A piece of the file that is arriving
      const f = [...files.values()].find((x) => x.open);
      if (!f) return;
      const part = d instanceof Blob ? d : new Blob([d]);
      f.parts.push(part);
      f.got += part.size;
      return;
    }
    let m;
    try { m = JSON.parse(d); } catch { return; }
    if (m.t === 'file') {
      for (const x of files.values()) x.open = false;
      const old = files.get(m.id);
      if (old?.url) URL.revokeObjectURL(old.url);
      files.set(m.id, { name: String(m.name || ''), type: String(m.type || ''), size: Number(m.size) || 0, parts: [], got: 0, open: true });
      // Only the last 40 are kept (a TV has little memory)
      while (files.size > 40) {
        const [k, x] = files.entries().next().value;
        if (x.url) URL.revokeObjectURL(x.url);
        files.delete(k);
      }
    } else if (m.t === 'end') {
      const f = files.get(m.id);
      if (!f) return;
      f.open = false;
      f.blob = new Blob(f.parts, { type: f.type });
      f.parts = [];
      f.url = URL.createObjectURL(f.blob);
      send({ t: 'got', id: m.id });
      if (list[at] === m.id && current?.id !== m.id) show(at);
    } else if (m.t === 'show') {
      list = (Array.isArray(m.ids) ? m.ids : []).filter((id) => files.has(id));
      sec = Math.min(60, Math.max(2, Number(m.sec) || 7));
      playing = true;
      current = null;
      show(Number(m.at) || 0);
    } else if (m.t === 'next') show(at + 1);
    else if (m.t === 'prev') show(at - 1);
    else if (m.t === 'pause' || m.t === 'play') {
      playing = m.t === 'play';
      clearTimeout(timer);
      const el = current?.el;
      if (el?.play) { if (playing) el.play().catch(() => {}); else el.pause(); } else if (playing && list.length > 1) timer = setTimeout(() => show(at + 1), sec * 1000);
      state();
    }
  }
  function use(c) {
    conn = c;
    c.onmessage = onMessage;
    c.onclose = () => { if (conn === c) conn = null; };
    send({ t: 'ready' });
  }
  const receiver = navigator.presentation && navigator.presentation.receiver;
  if (receiver) {
    receiver.connectionList.then((l) => {
      l.connections.forEach(use);
      l.onconnectionavailable = (e) => use(e.connection);
    });
  }
})();
