// OmniBeam: Manage a share link after making it (Your links > Manage, 2026-12-19), loaded by drop.js on first use.
// - Change files: keep some of the link's files, take others out, add new ones. Same address, key, PIN, settings,
//   downloads and expiry. The files kept are read back from the server (the sender's token, server.js GET data) and
//   decrypted here with the key in the link; the new set is encrypted here with the same key and uploaded as a
//   "redo" of the link (server.js dropSwap swaps it in when its last part arrives). The server never sees a key.
// - Download log: when each download happened, roughly where (country) and on what (device, browser).
// - Pause the link (its page says it is paused and nothing can be downloaded) and turn it back on.
// - Change the PIN or take it away (the link's page asks for the new one; pages open with the old one stop).
'use strict';
(function () {
  const D = window.DropApi;
  document.head.append(Object.assign(document.createElement('style'), { textContent: `
    .link-manage { flex: 1 0 100%; display: grid; gap: 8px; margin-top: 6px; }
    .link-manage .row { display: flex; flex-wrap: wrap; gap: 6px; }
    .link-manage [data-m].on { box-shadow: var(--inset-sm, inset 0 0 0 2px currentColor); }
    .link-files, .link-log { list-style: none; margin: 0; padding: 0; display: grid; gap: 4px; max-height: 240px; overflow: auto; font-size: .9rem; }
    .link-files li.new { color: var(--accent, #5248e8); }
    .link-log li { overflow-wrap: anywhere; }
    .link-newpin { width: 100%; max-width: 260px; }` }));
  const open = new Set(); // links whose Manage box is shown (kept open when the list is drawn again)
  const esc = (s) => escapeHtml(String(s));
  const where = (cc) => {
    if (!cc) return '';
    try { return new Intl.DisplayNames([document.documentElement.lang || 'en'], { type: 'region' }).of(cc) || cc; } catch { return cc; }
  };
  const keyOf = (l) => crypto.subtle.importKey('raw', D.fromB64u(l.url.split('#')[1] || ''), 'AES-GCM', false, ['encrypt', 'decrypt']);
  async function ownerInfo(l) {
    const r = await fetch(`/api/drop/${l.id}`, { cache: 'no-store', headers: { 'X-Drop-Token': l.token } });
    if (!r.ok) throw new Error(String(r.status));
    return r.json();
  }
  async function metaOf(l, info) {
    const key = await keyOf(l);
    const plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: D.ivFor(0, true) }, key, D.fromB64u(info.meta));
    return { key, meta: JSON.parse(new TextDecoder().decode(plain)) };
  }
  const update = (l, change) => {
    D.saveLinks(D.loadLinks().map((x) => (x.id === l.id ? { ...x, ...change } : x)));
    Object.assign(l, change);
  };

  function toggle(item, l, btn, keep) {
    let box = $('.link-manage', item);
    if (box && !keep) { box.remove(); open.delete(l.id); btn.setAttribute('aria-expanded', 'false'); return; }
    box?.remove();
    open.add(l.id);
    btn.setAttribute('aria-expanded', 'true');
    box = document.createElement('div');
    box.className = 'link-manage';
    box.innerHTML = `<div class="row">
        <button type="button" class="btn small" data-m="files">${esc(t('Change files'))}</button>
        <button type="button" class="btn small" data-m="log">${esc(t('Download log'))}</button>
        <button type="button" class="btn small" data-m="pause">${esc(l.paused ? t('Turn the link back on') : t('Pause the link'))}</button>
        <button type="button" class="btn small" data-m="pin">${esc(t('Change the PIN'))}</button>
      </div><div class="link-manage-pane"></div>`;
    item.appendChild(box);
    const pane = $('.link-manage-pane', box);
    box.addEventListener('click', (e) => {
      const m = e.target.closest('[data-m]')?.dataset.m;
      if (!m) return;
      for (const b of box.querySelectorAll('[data-m]')) b.classList.toggle('on', b.dataset.m === m);
      if (m === 'files') filesPane(l, pane);
      else if (m === 'log') logPane(l, pane);
      else if (m === 'pause') pause(l, e.target);
      else if (m === 'pin') pinPane(l, pane);
    });
  }

  // ---- Download log ----
  async function logPane(l, pane) {
    pane.innerHTML = `<p class="muted small">${esc(t('Loading…'))}</p>`;
    try {
      const info = await ownerInfo(l);
      const log = (info.log || []).slice().reverse();
      if (!log.length) { pane.innerHTML = `<p class="muted small">${esc(t('No downloads yet.'))}</p>`; return; }
      pane.innerHTML = '<ol class="link-log"></ol>';
      for (const x of log) {
        const li = document.createElement('li');
        li.textContent = [D.whenText(x.at), where(x.cc), [x.os, x.br].filter(Boolean).join(' · ')].filter(Boolean).join(' — ');
        $('.link-log', pane).append(li);
      }
      update(l, { downloads: info.downloads });
    } catch { pane.innerHTML = `<p class="muted small">${esc(t('Something went wrong. Try again.'))}</p>`; }
  }

  // ---- Pause ----
  async function pause(l, btn) {
    try {
      const r = await fetch(`/api/drop/${l.id}/pause`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Drop-Token': l.token }, body: JSON.stringify({ on: !l.paused }) });
      if (!r.ok) throw new Error();
      const { paused } = await r.json();
      update(l, { paused });
      toast(paused ? t('The link is paused: its page says so and nothing can be downloaded.') : t('The link works again.'));
      D.renderLinks();
    } catch { toast(t('Something went wrong. Try again.')); }
  }

  // ---- PIN ----
  function pinPane(l, pane) {
    pane.innerHTML = `<label class="small">${esc(t('New PIN or password'))} <input type="text" class="link-newpin" maxlength="32" autocomplete="off" spellcheck="false"></label>
      <div class="row"><button type="button" class="btn small" data-p="set">${esc(t('Save the PIN'))}</button>
      ${l.pin ? `<button type="button" class="btn small ghost" data-p="off">${esc(t('Remove the PIN'))}</button>` : ''}</div>`;
    const input = $('.link-newpin', pane);
    input.focus();
    pane.onclick = async (e) => {
      const p = e.target.closest('[data-p]')?.dataset.p;
      if (!p) return;
      const text = p === 'off' ? '' : input.value;
      if (p === 'set' && !D.PIN_RE.test(text)) { input.focus(); return toast(t('The PIN or password needs 4 to 32 characters.')); }
      try {
        const pin = text ? await D.pinProof(text, l.url.split('#')[1] || '') : '';
        const r = await fetch(`/api/drop/${l.id}/pin`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Drop-Token': l.token }, body: JSON.stringify({ pin }) });
        if (!r.ok) throw new Error();
        update(l, { pin: !!pin, locked: false });
        toast(pin ? t('The PIN was changed. Tell it to the people who need it.') : t('The PIN was removed.'));
        D.renderLinks();
      } catch { toast(t('Something went wrong. Try again.')); }
    };
  }

  // ---- Change files ----
  async function filesPane(l, pane) {
    pane.innerHTML = `<p class="muted small">${esc(t('Loading…'))}</p>`;
    let info, key, meta;
    try {
      info = await ownerInfo(l);
      ({ key, meta } = await metaOf(l, info));
    } catch { pane.innerHTML = `<p class="muted small">${esc(t('Something went wrong. Try again.'))}</p>`; return; }
    const added = [];
    pane.innerHTML = `<p class="small">${esc(t('Untick the files to take out, or add new ones. The link stays the same.'))}</p>
      <ul class="link-files"></ul>
      <div class="row"><label class="btn small ghost">${esc(t('Add files'))}<input type="file" multiple hidden class="link-add"></label>
      <button type="button" class="btn small" data-f="save">${esc(t('Save changes'))}</button></div>
      <p class="muted small link-fstatus" role="status"></p>`;
    const ul = $('.link-files', pane);
    meta.files.forEach((f, i) => {
      const li = document.createElement('li');
      li.innerHTML = '<label><input type="checkbox" checked> <span></span></label>';
      $('input', li).dataset.i = String(i);
      $('span', li).textContent = `${f.name} · ${formatSize(f.size)}`;
      ul.append(li);
    });
    const say = (s) => { $('.link-fstatus', pane).textContent = s; };
    $('.link-add', pane).addEventListener('change', (e) => {
      for (const f of e.target.files) {
        added.push(f);
        const li = document.createElement('li');
        li.className = 'new';
        li.innerHTML = '<label><input type="checkbox" checked> <span></span></label>';
        $('input', li).dataset.n = String(added.length - 1);
        $('span', li).textContent = `+ ${f.name} · ${formatSize(f.size)}`;
        ul.append(li);
      }
      e.target.value = '';
    });
    $('[data-f=save]', pane).onclick = async () => {
      const keep = [...ul.querySelectorAll('input[data-i]:checked')].map((x) => Number(x.dataset.i));
      const add = [...ul.querySelectorAll('input[data-n]:checked')].map((x) => added[Number(x.dataset.n)]);
      if (!keep.length && !add.length) return say(t('Keep at least one file, or add some.'));
      if (keep.length === meta.files.length && !add.length) return say(t('Nothing changed.'));
      if (D.busy() || pane.dataset.busy) return;
      if (add.length && !(await D.confirmRights())) return;
      pane.dataset.busy = '1';
      window.keepAwake?.('link', true);
      try {
        // The files kept: the link's data read back and decrypted here, part by part
        const kept = [];
        if (keep.length) {
          say(t('Reading the files on the link…'));
          const r = await fetch(`/api/drop/${l.id}/data`, { cache: 'no-store', headers: { 'X-Drop-Token': l.token } });
          if (!r.ok) throw new Error('data');
          const enc = new Uint8Array(await r.arrayBuffer());
          const plain = [];
          for (let n = 0, at = 0; at < enc.length; n++) {
            const len = Math.min(info.part, info.size - n * info.part) + 16;
            plain.push(new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: D.ivFor(n) }, key, enc.subarray(at, at + len))));
            at += len;
          }
          const all = new Blob(plain);
          let off = 0;
          const offs = meta.files.map((f) => { const o = off; off += f.size; return o; });
          for (const i of keep) {
            const f = meta.files[i];
            kept.push(new File([all.slice(offs[i], offs[i] + f.size)], f.name.split('/').pop(), { type: f.type || '' }));
            kept[kept.length - 1].keepName = f.name;
          }
        }
        let files = [...kept, ...(await window.stripPlaces(add))];
        const size = files.reduce((s, f) => s + f.size, 0);
        const cfg = D.cfg();
        if (cfg && size > (cfg.bigFrom || cfg.maxMb) * 1048576) throw Object.assign(new Error(), { why: t('Too large: a link can hold up to {size}. Send it directly to a device instead.', { size: formatSize((cfg.bigFrom || cfg.maxMb) * 1048576) }) });
        const next = { ...meta, files: files.map((f) => ({ name: (f.keepName || f.name).slice(0, 200), size: f.size, type: f.type || '' })) };
        const encMeta = await crypto.subtle.encrypt({ name: 'AES-GCM', iv: D.ivFor(0, true) }, key, new TextEncoder().encode(JSON.stringify(next)));
        const r = await fetch(`/api/drop/${l.id}/redo`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Drop-Token': l.token }, body: JSON.stringify({ size, meta: D.b64u(encMeta) }) });
        const made = await r.json().catch(() => ({}));
        if (!r.ok) throw Object.assign(new Error(), { why: made.error === 'too-many' ? t('Too many links from your network today. Try again later.') : made.error === 'full' ? t('Link storage is full right now. Try again later, or send directly to a device.') : '' });
        say(t('Uploading the changes… {pct}%', { pct: 0 }));
        await D.uploadParts(new Blob(files), size, made.part, key, `/api/drop/${made.id}`, made.token,
          (got, total) => say(t('Uploading the changes… {pct}%', { pct: Math.floor((got / total) * 100) })), () => false);
        files = next.files;
        const names = next.folder ? l.names : files.length > 1 ? t('{name} and {n} more', { name: files[0].name.split('/').pop(), n: files.length - 1 }) : files[0].name.split('/').pop();
        update(l, { names, size, ...(l.talk ? { files: files.slice(0, 100).map((f) => f.name) } : {}) });
        toast(t('Done: the same link now has these files.'));
        D.renderLinks();
      } catch (err) {
        say(err.why || t('Something went wrong. Try again.'));
      } finally {
        delete pane.dataset.busy;
        window.keepAwake?.('link', false);
      }
    };
  }
  window.LinkMore = { toggle, isOpen: (id) => open.has(id) };
})();
