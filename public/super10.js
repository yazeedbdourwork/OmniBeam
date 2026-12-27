// OmniBeam: chat upgrades of 2026-12-19, loaded when first needed (app.js sends every peer message whose type
// starts with "x-" here, chat.js and group.js load it too).
// - Delete for everyone: a message sent from here in the last two days is taken back on the other device too
//   ({t:'x-unsend', id}); both show "This message was deleted" in its place.
// - Group chat files: photos, videos and files to everyone in the room ({t:'x-gf'} then pieces {t:'x-gfp'}),
//   each over its own encrypted connection, kept on each device (IndexedDB omnibeam-gfiles).
// - Group catch-up: a device of the room that comes back (or joins) gets what this device wrote in the last two
//   days while it was away ({t:'x-gold'} for words, the same file and voice messages again). Who got a message is
//   kept on it (got: names), so nothing is sent twice.
'use strict';
(function () {
  const DAY2 = 2 * 864e5;
  const GF_MAX = 25 * 1024 * 1024; // one file
  const GF_FILES = 10; // at once
  const DB = 'omnibeam-gfiles';
  const okId = (id) => typeof id === 'string' && /^[0-9a-f]{8,24}$/.test(id);
  const idb = () => new Promise((resolve, reject) => {
    const r = indexedDB.open(DB, 1);
    r.onupgradeneeded = () => r.result.createObjectStore('f');
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
  });
  const mem = new Map();
  async function put(id, blob) {
    mem.set(id, blob);
    try {
      const db = await idb();
      await new Promise((res, rej) => { const tx = db.transaction('f', 'readwrite'); tx.objectStore('f').put(blob, id); tx.oncomplete = res; tx.onerror = () => rej(tx.error); });
      mem.delete(id);
    } catch {}
  }
  async function get(id) {
    if (mem.has(id)) return mem.get(id);
    try {
      const db = await idb();
      return await new Promise((res) => { const r = db.transaction('f').objectStore('f').get(id); r.onsuccess = () => res(r.result || null); r.onerror = () => res(null); });
    } catch { return null; }
  }
  // Files no group message has any more (older than Keep history, or the group's oldest went): let go
  async function prune() {
    try {
      const keep = new Set();
      for (const g of Object.values(Groups.all())) for (const m of g.items || []) if (m.gf) keep.add(m.id);
      const db = await idb();
      const store = db.transaction('f', 'readwrite').objectStore('f');
      const r = store.getAllKeys();
      r.onsuccess = () => { for (const k of r.result) if (!keep.has(k)) store.delete(k); };
    } catch {}
  }
  setTimeout(prune, 8000);

  // ---- Delete for everyone ----
  async function unsend(peer, id) {
    if (!okId(id)) return;
    const yes = await ask(t('Delete for everyone?'), t('This message is deleted on this device and on {name}.', { name: peer.info.name }), t('Delete for everyone'));
    if (!yes) return;
    try { await peer.connect(); peer.sendJson({ t: 'x-unsend', id }); } catch { return toast(t('Not delivered to {names}', { names: peer.info.name })); }
    Sent.load();
    const e = Sent.items.find((x) => x.id === id && x.text !== undefined);
    if (e) {
      if (e.voice) VoiceStore.remove(id);
      e.text = t('You deleted this message');
      e.del = 1;
      delete e.voice;
      Sent.save();
    }
    toast(t('Deleted for everyone'));
  }
  function unsent(peer, id) {
    if (!okId(id)) return;
    Messages.load();
    const pair = peer.pairSecret;
    const m = Messages.items.find((x) => x.id === id && (pair ? x.pair === pair.slice(0, 16) : x.from === peer.info.name && !x.pair));
    if (!m || m.del) return;
    if (m.voice) VoiceStore.remove(id);
    m.text = t('This message was deleted');
    m.del = 1;
    for (const k of ['voice', 'once', 'loc', 're', 'fwd', 'ed']) delete m[k];
    Messages.save();
  }

  // ---- Group files ----
  const thumbOf = (file) => new Promise((resolve) => {
    if (!/^image\//.test(file.type) || file.size > GF_MAX) return resolve('');
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      const s = Math.min(1, 320 / Math.max(img.naturalWidth, img.naturalHeight));
      const c = document.createElement('canvas');
      c.width = Math.max(1, Math.round(img.naturalWidth * s));
      c.height = Math.max(1, Math.round(img.naturalHeight * s));
      c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
      URL.revokeObjectURL(url);
      try { resolve(c.toDataURL('image/jpeg', 0.7)); } catch { resolve(''); }
    };
    img.onerror = () => { URL.revokeObjectURL(url); resolve(''); };
    img.src = url;
  });
  async function sendFileTo(p, gid, m, blob) {
    try {
      await p.connect();
      const buf = new Uint8Array(await blob.arrayBuffer());
      const n = Math.max(1, Math.ceil(buf.length / BLOB_PART));
      p.sendJson({ t: 'x-gf', g: gid, id: m.id, n, size: buf.length, name: m.gf.name, mime: m.gf.mime, th: m.gf.th || '', ...(m.late ? { old: m.at } : {}) });
      for (let i = 0; i < n; i++) {
        await p.waitForBuffer();
        if (peers.get(p.info.id) !== p) throw new Error('Connection lost');
        p.sendJson({ t: 'x-gfp', id: m.id, i, d: bytesToB64(buf.subarray(i * BLOB_PART, (i + 1) * BLOB_PART)) });
      }
      return true;
    } catch { return false; }
  }
  async function sendFiles(gid, files) {
    const members = Groups.members(gid);
    if (!members.length) return toast(t('Nobody else in this room is here right now.'));
    files = [...files];
    if (files.length > GF_FILES) { toast(t('Up to {n} files at once', { n: GF_FILES })); files = files.slice(0, GF_FILES); }
    const big = files.filter((f) => f.size > GF_MAX || !f.size);
    if (big.length) toast(t('{name} is too big for the group chat (up to {size}). Send it to one device instead.', { name: big[0].name, size: formatSize(GF_MAX) }), 6000);
    for (const f of files.filter((x) => !big.includes(x))) {
      const id = randomHex(8);
      const gf = { name: String(f.name || 'file').slice(0, 200), size: f.size, mime: String(f.type || '').slice(0, 80), th: await thumbOf(f) };
      await put(id, f);
      const m = { id, text: '📎 ' + gf.name, gf, mine: 1, from: me.name, at: Date.now(), to: members.length };
      Groups.add(gid, m);
      const res = await Promise.all(members.map((p) => sendFileTo(p, gid, m, f)));
      markGot(gid, id, members.filter((p, i) => res[i]).map((p) => p.info.name));
      const failed = members.filter((p, i) => !res[i]).map((p) => p.info.name);
      if (failed.length) toast(t('Not delivered to {names}', { names: failed.join(', ') }), 5000);
    }
  }
  const open = new Map(); // peer id:file id -> { meta, parts, got, at }
  function fileStart(peer, msg) {
    const size = Number(msg.size) || 0, n = Number(msg.n) || 0;
    if (!okId(msg.id) || typeof msg.g !== 'string' || !Groups.mine.has(msg.g) || !peer.groups?.has(msg.g)) return;
    if (size <= 0 || size > GF_MAX || n !== Math.max(1, Math.ceil(size / BLOB_PART))) return;
    for (const [k, v] of open) if (Date.now() - v.at > 120000) open.delete(k);
    if (open.size > 12) return;
    const th = typeof msg.th === 'string' && /^data:image\/jpeg;base64,[A-Za-z0-9+/=]+$/.test(msg.th) && msg.th.length < 120000 ? msg.th : '';
    open.set(`${peer.info.id}:${msg.id}`, { meta: { g: msg.g, id: msg.id, n, size, th, old: Number(msg.old) || 0, name: String(msg.name || 'file').replace(/[\\/]/g, '_').slice(0, 200), mime: String(msg.mime || '').slice(0, 80) }, parts: new Array(n), got: 0, at: Date.now() });
  }
  async function filePart(peer, msg) {
    const key = `${peer.info.id}:${msg.id}`;
    const e = open.get(key);
    const i = Number(msg.i);
    if (!e || !Number.isInteger(i) || i < 0 || i >= e.meta.n || e.parts[i] || typeof msg.d !== 'string') return;
    try { e.parts[i] = new Uint8Array(b64ToBuffer(msg.d)); } catch { open.delete(key); return; }
    e.got++;
    e.at = Date.now();
    if (e.got < e.meta.n) return;
    open.delete(key);
    const { g, id, size, th, name, mime, old } = e.meta;
    const blob = new Blob(e.parts, { type: mime });
    if (blob.size !== size || Groups.all()[g]?.items?.some((m) => m.id === id)) return;
    await put(id, blob);
    const item = { id, text: '📎 ' + name, gf: { name, size, mime, th } };
    if (old) return lateAdd(peer, g, [{ ...item, at: old }]);
    Groups.arrived(peer, g, item);
  }

  // ---- Catch-up: what this device wrote while a member was away ----
  function markGot(gid, id, names) {
    const all = Groups.all();
    const m = all[gid]?.items?.find((x) => x.id === id);
    if (!m) return;
    m.got = [...new Set([...(m.got || []), ...names])].slice(-60);
    try { localStorage.setItem('omnibeam-groups', JSON.stringify(all)); } catch {}
  }
  const busy = new Set();
  async function catchUp(p) {
    const name = p.info?.name;
    if (!name || busy.has(p.info.id)) return;
    busy.add(p.info.id);
    try {
      for (const gid of p.groups || []) {
        const since = Date.now() - DAY2;
        const todo = Groups.items(gid).filter((m) => m.mine && m.id && m.at >= since && !m.del && !(m.got || []).includes(name));
        if (!todo.length) continue;
        await p.connect();
        const words = todo.filter((m) => !m.voice && !m.gf);
        if (words.length) p.sendJson({ t: 'x-gold', g: gid, list: words.slice(-50).map((m) => ({ id: m.id, text: m.text, at: m.at })) });
        for (const m of todo.filter((x) => x.voice)) {
          const blob = await VoiceStore.get(m.id, m.voice.mime);
          if (blob) await p.sendVoice(blob, m.voice.ms, { id: m.id, g: gid, ...(m.voice.tx ? { tx: m.voice.tx } : {}) });
        }
        for (const m of todo.filter((x) => x.gf)) {
          const blob = await get(m.id);
          if (blob) await sendFileTo(p, gid, { ...m, late: 1 }, blob);
        }
        for (const m of todo) markGot(gid, m.id, [name]);
      }
    } catch {} finally { busy.delete(p.info.id); }
  }
  // Older messages from a member: in their place by time, one note for all of them
  function lateAdd(peer, gid, list) {
    if (!Groups.mine.has(gid) || !peer.groups?.has(gid)) return;
    const all = Groups.all();
    const g = all[gid] || (all[gid] = { items: [], read: 0 });
    const have = new Set(g.items.map((m) => m.id));
    const now = Date.now();
    const fresh = list.filter((m) => okId(m.id) && !have.has(m.id)).map((m) => ({ ...m, from: peer.info.name, at: Math.min(now, Math.max(now - DAY2, Number(m.at) || now)), late: 1 }));
    if (!fresh.length) return;
    g.name = Groups.mine.get(gid)?.name || g.name;
    g.items = [...g.items, ...fresh].sort((a, b) => a.at - b.at).slice(-200);
    // Unread: what came late counts as new
    if (g.read && fresh.some((m) => m.at <= g.read)) g.read = Math.min(g.read, fresh[0].at - 1);
    Groups.save(all);
    if (window.Group?.showing?.(gid)) Groups.read(gid);
    else toast(t('{n} messages you missed in {group}', { n: fresh.length, group: Groups.mine.get(gid).name }), 5000);
  }

  // ---- A small Yes / Cancel window ----
  function ask(title, text, yes) {
    return new Promise((resolve) => {
      let dlg = document.getElementById('dlg-s10-ask');
      if (!dlg) {
        dlg = document.createElement('dialog');
        dlg.id = 'dlg-s10-ask';
        dlg.setAttribute('aria-labelledby', 's10-ask-title');
        dlg.innerHTML = '<h3 id="s10-ask-title"></h3><p class="muted"></p><div class="row"><button type="button" class="btn ghost" data-act="no"></button><button type="button" class="btn danger" data-act="yes"></button></div>';
        document.body.appendChild(dlg);
      }
      $('h3', dlg).textContent = title;
      $('p', dlg).textContent = text;
      $('[data-act=no]', dlg).textContent = t('Cancel');
      $('[data-act=yes]', dlg).textContent = yes;
      let done = false;
      const end = (v) => { if (done) return; done = true; if (dlg.open) dlg.close(); resolve(v); };
      dlg.onclick = (e) => { const act = e.target.closest('[data-act]')?.dataset.act; if (act) end(act === 'yes'); };
      dlg.onclose = () => end(false);
      dlg.showModal();
      $('[data-act=no]', dlg).focus();
    });
  }


  // ---- Recent calls (2026-12-19): call.js keeps the last 50 (omnibeam-call-log); Call back when that device is here ----
  const CSS = `
.s10-list { list-style: none; margin: 8px 0; padding: 0; max-height: 60vh; overflow: auto; }
.s10-list li { display: flex; align-items: center; gap: 10px; padding: 8px 2px; border-bottom: 1px solid var(--border, rgba(127,127,127,.2)); }
.s10-list li > span { flex: 1; min-width: 0; }
.s10-list b, .s10-list small { display: block; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.s10-list .miss { color: #e53935; }
.s10-ico { font-size: 22px; width: 30px; text-align: center; }
.s10-pics { display: flex; flex-wrap: wrap; gap: 6px; margin: 6px 0 10px; }
.s10-pics button { width: 40px; height: 40px; font-size: 22px; border-radius: 10px; border: 1px solid rgba(127,127,127,.35); background: transparent; cursor: pointer; }
.s10-pics button[aria-pressed=true] { border-color: var(--accent, #5248e8); box-shadow: 0 0 0 2px var(--accent, #5248e8); }
.s10-row { display: flex; gap: 8px; align-items: center; margin: 8px 0; }
.s10-row input { flex: 1; min-width: 0; }
.s10-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(96px, 1fr)); gap: 8px; margin: 8px 0; max-height: 55vh; overflow: auto; }
.s10-grid figure { margin: 0; border: 1px solid rgba(127,127,127,.25); border-radius: 10px; overflow: hidden; display: flex; flex-direction: column; }
.s10-grid .th { height: 84px; display: flex; align-items: center; justify-content: center; font-size: 34px; background: rgba(127,127,127,.1); cursor: pointer; border: 0; padding: 0; width: 100%; }
.s10-grid .th img { width: 100%; height: 100%; object-fit: cover; }
.s10-grid figcaption { font-size: 12px; padding: 4px 6px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.s10-grid .acts { display: flex; }
.s10-grid .acts button { flex: 1; border: 0; background: transparent; color: inherit; padding: 6px 0; cursor: pointer; font-size: 15px; }
`;
  let styled = false;
  function box(id, title) {
    if (!styled) { styled = true; document.head.appendChild(Object.assign(document.createElement('style'), { textContent: CSS })); }
    let dlg = document.getElementById(id);
    if (!dlg) {
      dlg = document.createElement('dialog');
      dlg.id = id;
      dlg.setAttribute('aria-labelledby', id + '-t');
      document.body.appendChild(dlg);
    }
    dlg.innerHTML = `<h3 id="${id}-t"></h3><div class="s10-body"></div><div class="row"><button type="button" class="btn ghost" data-close>${escapeHtml(t('Close'))}</button></div>`;
    $('h3', dlg).textContent = title;
    return dlg;
  }
  const findPeer = (c) => [...peers.values()].find((p) => (c.pair && p.pairSecret?.slice(0, 16) === c.pair) || (!c.pair && p.info.name === c.name)) || [...peers.values()].find((p) => p.info.name === c.name);
  function callsWindow() {
    const dlg = box('dlg-s10-calls', t('Recent calls'));
    const body = $('.s10-body', dlg);
    const paint = () => {
      let list = [];
      try { list = JSON.parse(localStorage.getItem('omnibeam-call-log')) || []; } catch {}
      body.innerHTML = '';
      if (!list.length) {
        body.innerHTML = `<p class="muted">${escapeHtml(t('Calls you make and get show up here.'))}</p>`;
        return;
      }
      const ul = document.createElement('ul');
      ul.className = 's10-list';
      for (const c of list) {
        const li = document.createElement('li');
        const miss = !c.ok && !c.out;
        const how = c.ok ? (c.out ? t('Outgoing') : t('Incoming')) + ' · ' + `${Math.floor(c.took / 60)}:${String(c.took % 60).padStart(2, '0')}` : c.out ? t('No answer') : t('Missed');
        li.innerHTML = `<i class="s10-ico" aria-hidden="true">${c.video ? '📹' : '📞'}</i><span><b></b><small></small></span>`;
        $('b', li).textContent = c.name;
        if (miss) $('b', li).classList.add('miss');
        $('small', li).textContent = `${c.out ? '↗' : '↙'} ${how} · ${new Date(c.at).toLocaleString(document.documentElement.lang || [], { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}`;
        const p = findPeer(c);
        const b = document.createElement('button');
        b.type = 'button';
        b.className = 'btn small';
        b.textContent = t('Call back');
        b.disabled = !p;
        b.title = p ? '' : t('{name} isn\'t here right now', { name: c.name });
        b.onclick = () => { const q = findPeer(c); if (!q) return toast(b.title); dlg.close(); calls('start')(q, !!c.video).catch(() => {}); };
        li.appendChild(b);
        ul.appendChild(li);
      }
      body.appendChild(ul);
      clearBtn();
    };
    // Call link (2026-12-19): anyone who opens it, in any browser, no app and no pairing, gets a call from here
    const linkBox = document.createElement('div');
    linkBox.className = 's10-link';
    const paintLink = () => {
      linkBox.innerHTML = '';
      const p = document.createElement('p');
      p.className = 'muted small';
      if (!linkCall) {
        p.textContent = t('Call link: send it to anyone. When they open it in any browser (no app, no pairing), this device calls them.');
        const row = document.createElement('div');
        row.className = 's10-row';
        row.innerHTML = `<button type="button" class="btn small" data-cl="video">📹 ${escapeHtml(t('Make a video call link'))}</button><button type="button" class="btn ghost small" data-cl="voice">📞 ${escapeHtml(t('Voice only'))}</button>`;
        row.onclick = async (e) => { const v = e.target.closest('[data-cl]')?.dataset.cl; if (!v) return; await startCallLink(v === 'video'); paintLink(); };
        linkBox.append(p, row);
        return;
      }
      p.textContent = t('Keep OmniBeam open here. When someone opens the link, this device calls them.');
      const row = document.createElement('div');
      row.className = 's10-row';
      row.innerHTML = '<input type="text" readonly class="s10-url"><button type="button" class="btn small" data-cl="copy"></button><button type="button" class="btn ghost small" data-cl="stop"></button>';
      $('input', row).value = linkCall.url;
      $('input', row).setAttribute('aria-label', t('Call link'));
      $('[data-cl=copy]', row).textContent = navigator.share && isPhone ? t('Share') : t('Copy');
      $('[data-cl=stop]', row).textContent = t('Stop the link');
      row.onclick = (e) => {
        const v = e.target.closest('[data-cl]')?.dataset.cl;
        if (v === 'copy') {
          if (navigator.share && isPhone) navigator.share({ title: t('Call me on OmniBeam'), url: linkCall.url }).catch(() => {});
          else navigator.clipboard?.writeText(linkCall.url).then(() => toast(t('Link copied')), () => toast(linkCall.url));
        }
        if (v === 'stop') { stopCallLink(true); paintLink(); }
      };
      linkBox.append(p, row);
    };
    paintLink();
    function clearBtn() {
      const clear = document.createElement('button');
      clear.type = 'button';
      clear.className = 'btn ghost small';
      clear.textContent = t('Clear the list');
      clear.onclick = () => { try { localStorage.removeItem('omnibeam-call-log'); } catch {} paint(); };
      body.appendChild(clear);
    }
    paint();
    $('h3', dlg).after(linkBox);
    dlg.showModal();
  }
  // The link is a public room of its own (omnibeam.site/#room=xxxxx): whoever comes into it is called, once
  let linkCall = null; // { code, url, video, gid, seen, timer }
  async function startCallLink(video) {
    stopCallLink(false);
    const code = randomRoomCode();
    await joinPublic(code);
    const gid = 'g' + (await sha256Hex('omnibeam-group:room:' + code)).slice(0, 16);
    linkCall = { code, url: publicLink(code), video, gid, seen: new Set(), timer: 0 };
    const lc = linkCall;
    lc.timer = setInterval(() => {
      if (linkCall !== lc) return clearInterval(lc.timer);
      if (publicRoom && publicRoom !== code) { stopCallLink(false); return; }
      if (window.Calls?.active) return;
      const p = Groups.members(gid).find((x) => !lc.seen.has(x.info.id));
      if (!p) return;
      lc.seen.add(p.info.id);
      calls('start')(p, video).catch(() => {});
    }, 1000);
    navigator.clipboard?.writeText(linkCall.url).then(() => toast(t('Link copied')), () => {});
    return linkCall;
  }
  function stopCallLink(leave) {
    if (!linkCall) return;
    clearInterval(linkCall.timer);
    if (leave && publicRoom === linkCall.code) wsSend({ type: 'leave-public' });
    linkCall = null;
  }

  // ---- Private vault (2026-12-19): files kept on this device, encrypted with a key made from a PIN ----
  // PBKDF2 (SHA-256, 250,000 rounds) turns the PIN into an AES-GCM key; each file and its name are encrypted with
  // it in IndexedDB (omnibeam-vault). The PIN itself is never kept: a small encrypted check tells a right PIN from a
  // wrong one. A forgotten PIN can't be got back; Empty the vault starts again.
  const VKEY = 'omnibeam-vault';
  const vdb = () => new Promise((resolve, reject) => {
    const r = indexedDB.open('omnibeam-vault', 1);
    r.onupgradeneeded = () => r.result.createObjectStore('v', { keyPath: 'id' });
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
  });
  const vtx = async (mode, fn) => {
    const db = await vdb();
    return new Promise((res, rej) => { const tx = db.transaction('v', mode); const out = fn(tx.objectStore('v')); tx.oncomplete = () => res(out?.result); tx.onerror = () => rej(tx.error); });
  };
  const te = new TextEncoder(), td = new TextDecoder();
  let vaultKey = null;
  const vInfo = () => { try { return JSON.parse(localStorage.getItem(VKEY)) || null; } catch { return null; } };
  async function deriveKey(pin, salt) {
    const base = await crypto.subtle.importKey('raw', te.encode(pin), 'PBKDF2', false, ['deriveKey']);
    return crypto.subtle.deriveKey({ name: 'PBKDF2', salt, iterations: 250000, hash: 'SHA-256' }, base, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
  }
  async function enc(key, data) {
    const iv = crypto.getRandomValues(new Uint8Array(12));
    return { iv: bytesToB64(iv), d: await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, data) };
  }
  const dec = (key, o) => crypto.subtle.decrypt({ name: 'AES-GCM', iv: new Uint8Array(b64ToBuffer(o.iv)) }, key, o.d);
  async function unlock(pin) {
    const info = vInfo();
    const salt = info ? new Uint8Array(b64ToBuffer(info.salt)) : crypto.getRandomValues(new Uint8Array(16));
    const key = await deriveKey(pin, salt);
    if (!info) {
      const chk = await enc(key, te.encode('omnibeam-vault'));
      localStorage.setItem(VKEY, JSON.stringify({ salt: bytesToB64(salt), iv: chk.iv, chk: bytesToB64(new Uint8Array(chk.d)) }));
      return key;
    }
    try {
      const out = await dec(key, { iv: info.iv, d: b64ToBuffer(info.chk) });
      return td.decode(out) === 'omnibeam-vault' ? key : null;
    } catch { return null; }
  }
  async function vaultAdd(files) {
    if (!vaultKey) return 0;
    let n = 0;
    for (const f of files) {
      const blob = f.blob || f;
      const meta = { name: String(f.name || 'file').slice(0, 200), size: blob.size, mime: String(f.mime || blob.type || '').slice(0, 80), at: Date.now() };
      let th = '';
      if (/^image\//.test(meta.mime)) th = await thumbOf(blob instanceof File ? blob : new File([blob], meta.name, { type: meta.mime }));
      const m = await enc(vaultKey, te.encode(JSON.stringify({ ...meta, th })));
      const d = await enc(vaultKey, await blob.arrayBuffer());
      await vtx('readwrite', (st) => st.put({ id: randomHex(8), at: meta.at, m, d }));
      n++;
    }
    return n;
  }
  async function vaultList() {
    const rows = (await vtx('readonly', (st) => st.getAll())) || [];
    const out = [];
    for (const r of rows) { try { out.push({ id: r.id, ...JSON.parse(td.decode(await dec(vaultKey, r.m))), row: r }); } catch {} }
    return out.sort((a, b) => b.at - a.at);
  }
  const vaultBlob = async (it) => new Blob([await dec(vaultKey, it.row.d)], { type: it.mime });
  const iconFor = (mime) => (/^image\//.test(mime) ? '🖼️' : /^video\//.test(mime) ? '🎬' : /^audio\//.test(mime) ? '🎵' : /pdf/.test(mime) ? '📕' : '📄');
  async function vault(add, onAdded) {
    const dlg = box('dlg-s10-vault', '🔒 ' + t('Private vault'));
    const body = $('.s10-body', dlg);
    const lock = () => { vaultKey = null; };
    dlg.onclose = lock;
    const askPin = () => {
      const first = !vInfo();
      body.innerHTML = `<p class="muted"></p><form class="s10-row"><input type="password" inputmode="numeric" autocomplete="off" minlength="4" maxlength="32" required><button class="btn" type="submit"></button></form><p class="muted small s10-forgot"></p>`;
      $('p', body).textContent = first ? t('Choose a PIN for your vault (4 or more digits or letters). Files in it are encrypted with it on this device. Nobody can open them without the PIN, not even OmniBeam, and a forgotten PIN can\'t be got back.') : t('Enter your vault PIN');
      const input = $('input', body);
      input.setAttribute('aria-label', t('PIN'));
      $('button', body).textContent = first ? t('Set PIN') : t('Open');
      const forgot = $('.s10-forgot', body);
      forgot.hidden = first;
      forgot.innerHTML = `<button type="button" class="btn ghost small">${escapeHtml(t('Forgot the PIN? Empty the vault'))}</button>`;
      $('button', forgot).onclick = async () => {
        if (!(await ask(t('Empty the vault?'), t('Every file in the vault is deleted for good, and you choose a new PIN.'), t('Empty the vault')))) return dlg.open || dlg.showModal();
        await vtx('readwrite', (st) => st.clear()).catch(() => {});
        localStorage.removeItem(VKEY);
        if (!dlg.open) dlg.showModal();
        askPin();
      };
      let again = '';
      $('form', body).onsubmit = async (e) => {
        e.preventDefault();
        const pin = input.value;
        if (pin.length < 4) return;
        if (first && !again) { again = pin; input.value = ''; $('p', body).textContent = t('Enter the same PIN again'); return input.focus(); }
        if (first && again !== pin) { again = ''; input.value = ''; $('p', body).textContent = t('The PINs were not the same. Choose a PIN again.'); return input.focus(); }
        $('button', body).disabled = true;
        const key = await unlock(pin).catch(() => null);
        $('button', body).disabled = false;
        if (!key) { input.value = ''; toast(t('Wrong PIN')); return input.focus(); }
        vaultKey = key;
        if (add?.length) { const n = await vaultAdd(add); add = null; toast(t('{n} files moved to the vault', { n })); if (n) onAdded?.(); }
        show();
      };
      input.focus();
    };
    const show = async () => {
      body.innerHTML = `<div class="s10-row"><button type="button" class="btn small" data-v="add">${escapeHtml(t('Add files'))}</button><button type="button" class="btn ghost small" data-v="lock">🔒 ${escapeHtml(t('Lock'))}</button><input type="file" multiple hidden></div><div class="s10-grid"></div>`;
      const grid = $('.s10-grid', body);
      const items = await vaultList();
      if (!items.length) grid.outerHTML = `<p class="muted">${escapeHtml(t('Nothing in the vault yet. Add files here, or use Vault on a received file.'))}</p>`;
      for (const it of items) {
        const fig = document.createElement('figure');
        fig.innerHTML = `<button type="button" class="th"></button><figcaption></figcaption><div class="acts"><button type="button" data-v="save" title="${escapeHtml(t('Save'))}" aria-label="${escapeHtml(t('Save'))}">⬇️</button><button type="button" data-v="del" title="${escapeHtml(t('Delete'))}" aria-label="${escapeHtml(t('Delete'))}">🗑️</button></div>`;
        const th = $('.th', fig);
        if (it.th) th.innerHTML = `<img alt="" src="${escapeHtml(it.th)}">`; else th.textContent = iconFor(it.mime);
        th.setAttribute('aria-label', t('Open {name}', { name: it.name }));
        $('figcaption', fig).textContent = it.name;
        fig.onclick = async (e) => {
          const v = e.target.closest('[data-v]')?.dataset.v;
          if (e.target.closest('.th')) {
            const blob = await vaultBlob(it);
            const f = { name: it.name, size: it.size, mime: it.mime, blob };
            if (typeof previewKind === 'function' && previewKind(f)) media('preview')(f, null, null).catch(() => {});
            else downloadBlob({ name: it.name, blob });
          } else if (v === 'save') downloadBlob({ name: it.name, blob: await vaultBlob(it) });
          else if (v === 'del') {
            if (!(await ask(t('Delete from the vault?'), it.name, t('Delete')))) return dlg.open || dlg.showModal();
            await vtx('readwrite', (st) => st.delete(it.id));
            if (!dlg.open) dlg.showModal();
            show();
          }
        };
        grid.appendChild(fig);
      }
      const fin = $('input[type=file]', body);
      body.querySelector('[data-v=add]').onclick = () => fin.click();
      body.querySelector('[data-v=lock]').onclick = () => { lock(); askPin(); };
      fin.onchange = async () => {
        const files = [...fin.files];
        fin.value = '';
        const n = await vaultAdd(files);
        if (n) toast(t('{n} files moved to the vault', { n }));
        show();
      };
    };
    if (vaultKey) { if (add?.length) { const n = await vaultAdd(add); add = null; toast(t('{n} files moved to the vault', { n })); if (n) onAdded?.(); } show(); } else askPin();
    if (!dlg.open) dlg.showModal();
  }

  // ---- Team room manager (2026-12-19): who is here, a name and a picture, remove a device ----
  // Anyone with a team link can come in, so removing a device gives the room a new link: the devices here now are
  // moved to it ({t:'x-team', old, secret}); the removed one (and the old link) stay outside. Devices that are away
  // need the new link. A new name or picture goes to the devices here the same way.
  const PICS = ['👨‍👩‍👧', '🏠', '🏢', '💼', '🎓', '⚽', '🎮', '🎵', '❤️', '⭐', '🌍', '🚀'];
  const teamOf = (secret) => Teams.list().find((x) => x.secret === secret);
  const membersOf = (team) => [...peers.values()].filter((p) => Teams.shared(p.info).some((x) => x.secret === team.secret));
  async function tellTeam(team, change, except) {
    const list = membersOf(team).filter((p) => p !== except);
    await Promise.all(list.map(async (p) => { try { await p.connect(); p.sendJson({ t: 'x-team', old: team.id, ...change }); } catch {} }));
    return list.length;
  }
  // `leaveLater`: the one who removes a device stays in the old room a few seconds, so the others still see it there
  // when its message with the new link comes in (the server may tell them it left first)
  async function moveTeam(team, change, leaveLater) {
    const fresh = { ...(teamOf(team.secret) || team), ...change };
    if (change.secret && change.secret !== team.secret) {
      fresh.id = await sha256Hex(`omnibeam-team:${change.secret}`);
      const leave = () => wsSend({ type: 'leave-team', id: team.id });
      if (leaveLater) setTimeout(leave, 8000); else leave();
    }
    Teams.save(Teams.list().map((x) => (x.secret === team.secret ? fresh : x)));
    if (fresh.id !== team.id) Teams.join([fresh]);
    Teams.render();
    return fresh;
  }
  function teamWindow(secret) {
    const team0 = teamOf(secret);
    if (!team0) return;
    const dlg = box('dlg-s10-team', t('Manage team room'));
    const body = $('.s10-body', dlg);
    let cur = team0;
    const paint = () => {
      const team = teamOf(cur.secret) || cur;
      cur = team;
      const here = membersOf(team);
      body.innerHTML = `<div class="s10-row"><input type="text" maxlength="30" aria-label="${escapeHtml(t('Team room name'))}"><button type="button" class="btn small" data-tm="name">${escapeHtml(t('Save'))}</button></div>`
        + `<p class="muted small">${escapeHtml(t('Picture'))}</p><div class="s10-pics" role="group" aria-label="${escapeHtml(t('Picture'))}"></div>`
        + `<p class="step"><b></b></p><ul class="s10-list"></ul><p class="muted small">${escapeHtml(t('Remove gives the room a new link. The devices here now move to it by themselves; devices that are away need the new link.'))}</p>`;
      $('input', body).value = team.name;
      const pics = $('.s10-pics', body);
      for (const e of PICS) {
        const b = document.createElement('button');
        b.type = 'button';
        b.textContent = e;
        b.dataset.pic = e;
        b.setAttribute('aria-pressed', String(team.pic === e));
        pics.appendChild(b);
      }
      $('.step b', body).textContent = t('Here now') + ` (${here.length + 1})`;
      const ul = $('.s10-list', body);
      const meLi = document.createElement('li');
      meLi.innerHTML = '<i class="s10-ico" aria-hidden="true">📱</i><span><b></b></span>';
      $('b', meLi).textContent = (customName() || me.name) + ' (' + t('You') + ')';
      ul.appendChild(meLi);
      for (const p of here) {
        const li = document.createElement('li');
        li.innerHTML = '<i class="s10-ico" aria-hidden="true">💻</i><span><b></b><small></small></span>';
        $('b', li).textContent = p.info.name;
        $('small', li).textContent = p.pairSecret ? t('Paired') : '';
        const b = document.createElement('button');
        b.type = 'button';
        b.className = 'btn ghost small';
        b.textContent = t('Remove');
        b.onclick = async () => {
          if (!(await ask(t('Remove {name}?', { name: p.info.name }), t('Remove gives the room a new link. The devices here now move to it by themselves; devices that are away need the new link.'), t('Remove')))) return dlg.showModal();
          const secret = randomSecret();
          await tellTeam(cur, { secret, name: cur.name, pic: cur.pic || '' }, p);
          cur = await moveTeam(cur, { secret }, true);
          toast(t('{name} was removed from {team}', { name: p.info.name, team: cur.name }), 5000);
          if (!dlg.open) dlg.showModal();
          setTimeout(paint, 1500);
          paint();
        };
        li.appendChild(b);
        ul.appendChild(li);
      }
      $('[data-tm=name]', body).onclick = async () => {
        const name = cleanTeamName($('input', body).value);
        if (!name || name === cur.name) return;
        const was = cur;
        cur = await moveTeam(cur, { name });
        tellTeam(was, { name });
        toast(t('Saved'));
        paint();
      };
      pics.onclick = async (e) => {
        const pic = e.target.closest('[data-pic]')?.dataset.pic;
        if (!pic) return;
        const next = cur.pic === pic ? '' : pic;
        const was = cur;
        cur = await moveTeam(cur, { pic: next });
        tellTeam(was, { pic: next });
        paint();
      };
    };
    paint();
    dlg.showModal();
  }
  // A member changed the room (new link, name or picture): only from a device in that room with this one
  async function teamChanged(peer, msg) {
    const team = Teams.shared(peer.info).find((x) => x.id === msg.old);
    if (!team) return;
    const change = {};
    if (typeof msg.secret === 'string' && /^[0-9a-f]{64}$/.test(msg.secret)) change.secret = msg.secret;
    if (typeof msg.name === 'string' && cleanTeamName(msg.name)) change.name = cleanTeamName(msg.name);
    if (typeof msg.pic === 'string' && (msg.pic === '' || PICS.includes(msg.pic))) change.pic = msg.pic;
    if (!Object.keys(change).length) return;
    await moveTeam(team, change);
    if (change.secret) toast(t('{name} gave the team room {team} a new link. This device moved to it.', { name: peer.info.name, team: change.name || team.name }), 6000);
  }

  function onMsg(peer, msg) {
    if (IS_TV && msg.t !== 'x-tp') return;
    if (msg.t === 'x-unsend') return unsent(peer, msg.id);
    if (msg.t === 'x-gf') return fileStart(peer, msg);
    if (msg.t === 'x-gfp') return filePart(peer, msg).catch(() => {});
    if (msg.t === 'x-gold' && typeof msg.g === 'string' && Array.isArray(msg.list)) {
      return lateAdd(peer, msg.g, msg.list.slice(0, 50).filter((m) => m && typeof m.text === 'string' && m.text.trim()).map((m) => ({ id: m.id, text: m.text.slice(0, 5000), at: m.at })));
    }
    if (msg.t === 'x-team') return teamChanged(peer, msg).catch(() => {});
    // 2026-12-22 (super14.js): barcodes sent from a phone, the teleprompter worked from another device
    if (msg.t === 'x-bar' || msg.t === 'x-tp') return loadScript('/super14.js?v=1').then(() => window.Super14.onMsg(peer, msg), () => {});
    // 2026-12-27 (games.js): a move of a game in the chat
    if (msg.t === 'x-game') return loadScript('/games.js?v=1').then(() => window.ChatGames.onMsg(peer, msg), () => {});
    window.Super10x?.onMsg?.(peer, msg); // later additions
  }
  window.Super10 = { onMsg, unsend, catchUp, sendFiles, markGot, getFile: get, ask, calls: callsWindow, startCallLink, vault, team: teamWindow, PICS };
})();
