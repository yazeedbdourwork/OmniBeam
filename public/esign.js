// OmniBeam: Ask someone to sign a PDF (2026-12-13). Loaded by app.js when first used (⋯ menu, File tools' Sign a PDF,
// or when a signature link made here may have an answer). The PDF is encrypted here (AES-GCM, a new key per link)
// and kept on the OmniBeam server until the link expires; the key is only in the link (after #), so the server can't
// read the PDF. The other person opens omnibeam.site/s/<id>#<key> (sign.js), signs and sends it back, encrypted the
// same way. This device checks its links (and gets a notification when one is signed) and downloads the signed copy.
// It uses app.js's helpers ($, t, toast, escapeHtml, formatSize, wsSend, notify, downloadBlob…) directly.
'use strict';
(function () {
  const KEY = 'omnibeam-signs';
  const MAX = 30 * 1048576;
  const STYLE = `
.esign-dialog { width: min(600px, 100vw); max-width: 100vw; max-height: 100dvh; }
@media (max-width: 600px) { .esign-dialog { width: 100vw; margin: 0; border-radius: 0; height: 100dvh; } }
.esign-dialog .row { flex-wrap: wrap; }
.es-form { display: flex; flex-direction: column; gap: 8px; margin: 8px 0; }
.es-form input, .es-form textarea, .es-form select { padding: 10px 12px; border-radius: 12px; border: 1px solid rgba(127,127,127,.35); background: transparent; color: inherit; font: inherit; }
.es-file { display: flex; gap: 8px; align-items: center; flex-wrap: wrap; }
.es-file b { overflow-wrap: anywhere; }
.es-link { word-break: break-all; padding: 8px 10px; border-radius: 10px; background: rgba(127,127,127,.12); font-size: 14px; user-select: all; }
.es-list { list-style: none; padding: 0; margin: 8px 0; display: flex; flex-direction: column; gap: 8px; }
.es-list li { padding: 10px 12px; border-radius: 12px; background: rgba(127,127,127,.1); display: flex; flex-direction: column; gap: 6px; }
.es-list .es-name { font-weight: 600; overflow-wrap: anywhere; }
.es-list .es-btns { display: flex; gap: 6px; flex-wrap: wrap; }
.es-list .ok { color: var(--ok, #0b6b40); }
.es-state[hidden], .es-done[hidden], .es-new[hidden] { display: none; }
`;
  let dlg = null;
  let file = null;
  const esc = (s) => escapeHtml(String(s));
  const b64u = (bytes) => btoa(String.fromCharCode(...new Uint8Array(bytes))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  const fromB64u = (s) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));
  const load = () => { try { return (JSON.parse(localStorage.getItem(KEY)) || []).filter((l) => l.expires > Date.now()); } catch { return []; } };
  const save = (list) => { try { localStorage.setItem(KEY, JSON.stringify(list.slice(-50))); } catch {} };
  const update = (id, patch) => save(load().map((l) => (l.id === id ? { ...l, ...patch } : l)));
  async function keyOf(text, use = ['encrypt', 'decrypt']) { return crypto.subtle.importKey('raw', fromB64u(text), 'AES-GCM', false, use); }
  async function seal(key, bytes) {
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, bytes));
    const all = new Uint8Array(12 + ct.length);
    all.set(iv);
    all.set(ct, 12);
    return all;
  }
  async function open(key, bytes) {
    const b = new Uint8Array(bytes);
    return new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: b.subarray(0, 12) }, key, b.subarray(12)));
  }
  const when = (at) => new Date(at).toLocaleString([], { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });

  // A new signature link: { url, id, token, expires }
  async function create(f, from, note, hours) {
    if (!f || !(f.type === 'application/pdf' || /\.pdf$/i.test(f.name))) throw new Error(t('Choose a PDF'));
    if (f.size > MAX) throw new Error(t('This file is too large (up to {size}).', { size: formatSize(MAX) }));
    const raw = crypto.getRandomValues(new Uint8Array(16));
    const key = await crypto.subtle.importKey('raw', raw, 'AES-GCM', false, ['encrypt', 'decrypt']);
    const meta = b64u(await seal(key, new TextEncoder().encode(JSON.stringify({ name: f.name.slice(0, 200), from: String(from || '').slice(0, 80), note: String(note || '').slice(0, 1000) }))));
    const body = await seal(key, new Uint8Array(await f.arrayBuffer()));
    const r = await fetch('/api/sign', { method: 'POST', headers: { 'Content-Type': 'application/octet-stream', 'X-Sign-Meta': meta, 'X-Sign-Hours': String(hours || 168) }, body });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) {
      throw new Error(j.error === 'too-many' ? t('Too many links from your network today. Try again later.')
        : j.error === 'full' ? t('Link storage is full right now. Try again later, or send directly to a device.')
        : j.error === 'too-large' ? t('This file is too large (up to {size}).', { size: formatSize(MAX) })
        : t('Could not create the link. Try again.'));
    }
    const url = `${location.origin}/s/${j.id}#${b64u(raw)}`;
    const link = { id: j.id, token: j.token, key: b64u(raw), url, name: f.name, expires: j.expires, state: '', at: Date.now() };
    save([...load(), link]);
    window.sendPushSub?.(); // the server learns this device wants to hear when it is signed
    return link;
  }
  // Look at the links still waiting: returns the ones whose answer just came
  async function check() {
    const fresh = [];
    for (const l of load()) {
      if (l.state) continue;
      try {
        const r = await fetch(`/api/sign/${l.id}`, { headers: { 'X-Sign-Token': l.token } });
        if (r.status === 404) { save(load().filter((x) => x.id !== l.id)); continue; }
        const j = await r.json();
        const patch = { views: j.views || 0 };
        if (j.state) {
          let by = {};
          try { by = JSON.parse(new TextDecoder().decode(await open(await keyOf(l.key), fromB64u(j.by)))); } catch {}
          Object.assign(patch, { state: j.state, by: String(by.name || '').slice(0, 80), why: String(by.why || '').slice(0, 500), doneAt: j.at });
          fresh.push({ ...l, ...patch });
        }
        update(l.id, patch);
      } catch {}
    }
    for (const l of fresh) {
      const title = l.state === 'signed' ? t('{name} signed {file}', { name: l.by || t('Someone'), file: l.name }) : t('{name} won\'t sign {file}', { name: l.by || t('Someone'), file: l.name });
      notify(title, l.why || t('Open OmniBeam to see it.'));
      toast(title, 6000);
    }
    if (dlg?.open) render();
    return fresh;
  }
  async function getSigned(l) {
    const r = await fetch(`/api/sign/${l.id}/signed`);
    if (!r.ok) throw new Error(t('This link has expired or was deleted.'));
    const bytes = await open(await keyOf(l.key), await r.arrayBuffer());
    return new File([bytes], `${l.name.replace(/\.pdf$/i, '')} (signed).pdf`, { type: 'application/pdf' });
  }
  async function remove(l) {
    try { await fetch(`/api/sign/${l.id}`, { method: 'DELETE', headers: { 'X-Sign-Token': l.token } }); } catch {}
    save(load().filter((x) => x.id !== l.id));
    render();
  }
  async function copy(text) {
    try { await navigator.clipboard.writeText(text); toast(t('Link copied')); } catch { toast(t('Could not copy')); }
  }

  function render() {
    if (!dlg) return;
    const list = load().reverse();
    const box = $('.es-list', dlg);
    box.textContent = '';
    $('.es-none', dlg).hidden = list.length > 0;
    for (const l of list) {
      const li = document.createElement('li');
      li.innerHTML = '<span class="es-name"></span><span class="small es-what"></span><span class="es-btns"></span>';
      $('.es-name', li).textContent = l.name;
      const what = $('.es-what', li);
      const btns = $('.es-btns', li);
      const add = (label, fn, ghost = true) => {
        const b = document.createElement('button');
        b.type = 'button';
        b.className = `btn small${ghost ? ' ghost' : ''}`;
        b.textContent = label;
        b.onclick = fn;
        btns.appendChild(b);
      };
      if (l.state === 'signed') {
        what.className = 'small es-what ok';
        what.textContent = '✓ ' + t('Signed by {name} · {date}', { name: l.by || t('Someone'), date: when(l.doneAt || l.at) });
        add(t('Download the signed PDF'), async () => { try { downloadBlob({ blob: await getSigned(l), name: `${l.name.replace(/\.pdf$/i, '')} (signed).pdf` }); } catch (err) { toast(err.message); } }, false);
        if (peers.size) add(t('Send to…'), async () => { try { const f = await getSigned(l); const peer = await chooseDevice(); if (peer && peers.get(peer.info.id) === peer) peer.sendFiles([f]); } catch (err) { toast(err.message); } });
      } else if (l.state === 'no') {
        what.textContent = t('{name} won\'t sign', { name: l.by || t('Someone') }) + (l.why ? `: “${l.why}”` : '');
      } else {
        what.textContent = `${t('Waiting for the signature')} · ${t('Views: {n}', { n: l.views || 0 })} · ${t('until {date}', { date: when(l.expires) })}`;
        add(t('Copy link'), () => copy(l.url), false);
        if (navigator.share) add(t('Share'), () => navigator.share({ title: t('Please sign {name}', { name: l.name }), url: l.url }).catch(() => {}));
      }
      add(t('Delete'), () => remove(l));
      box.appendChild(li);
    }
  }
  function show(view) {
    $('.es-new', dlg).hidden = view !== 'new';
    $('.es-done', dlg).hidden = view !== 'done';
  }
  function setFile(f) {
    if (!f) return;
    if (!(f.type === 'application/pdf' || /\.pdf$/i.test(f.name))) return toast(t('Choose a PDF'));
    file = f;
    $('.es-file b', dlg).textContent = `${f.name} · ${formatSize(f.size)}`;
    $('[data-act=make]', dlg).disabled = false;
  }
  function dialog() {
    if (dlg) return dlg;
    const st = document.createElement('style');
    st.textContent = STYLE;
    document.head.appendChild(st);
    dlg = document.createElement('dialog');
    dlg.id = 'dlg-esign';
    dlg.className = 'esign-dialog';
    dlg.setAttribute('aria-labelledby', 'es-title');
    dlg.innerHTML = `<h3 id="es-title">${esc(t('Ask someone to sign a PDF'))}</h3>
      <div class="es-new">
        <p class="muted small">${esc(t('Send a link: they read the PDF, sign it on their phone or computer (no app, no account) and it comes back to you signed. The PDF is encrypted; the key is only in the link.'))}</p>
        <div class="es-form">
          <div class="es-file"><button type="button" class="btn ghost" data-act="pick">${esc(t('Choose a PDF'))}</button><b></b></div>
          <input type="text" id="es-from" maxlength="80" autocomplete="name" placeholder="${esc(t('Your name (they see it)'))}" aria-label="${esc(t('Your name (they see it)'))}">
          <textarea id="es-note" rows="2" maxlength="1000" placeholder="${esc(t('A message for them (optional)'))}" aria-label="${esc(t('A message for them (optional)'))}"></textarea>
          <select id="es-hours" aria-label="${esc(t('The link works for'))}">
            <option value="24">${esc(t('1 day'))}</option><option value="72">${esc(t('3 days'))}</option><option value="168" selected>${esc(t('7 days'))}</option><option value="720">${esc(t('30 days'))}</option>
          </select>
        </div>
        <div class="row"><button type="button" class="btn" data-act="make" disabled>${esc(t('Make the signing link'))}</button></div>
      </div>
      <div class="es-done" hidden>
        <p>${esc(t('Send this link to the person who signs. You will get a notification here when it is signed.'))}</p>
        <p class="es-link"></p>
        <div class="row"><button type="button" class="btn" data-act="copy">${esc(t('Copy link'))}</button><button type="button" class="btn ghost" data-act="share" hidden>${esc(t('Share'))}</button><button type="button" class="btn ghost" data-act="mail">${esc(t('Email'))}</button><button type="button" class="btn ghost" data-act="another">${esc(t('Ask for another signature'))}</button></div>
      </div>
      <p class="small es-state" role="status"></p>
      <h4>${esc(t('Your signature requests'))}</h4>
      <p class="muted small es-none">${esc(t('None yet.'))}</p>
      <ul class="es-list"></ul>
      <div class="row"><button type="button" class="btn ghost" data-act="close">${esc(t('Close'))}</button></div>`;
    document.body.appendChild(dlg);
    try { $('#es-from', dlg).value = localStorage.getItem('omnibeam-name') || ''; } catch {}
    let made = null;
    let busy = false;
    dlg.addEventListener('click', async (e) => {
      const act = e.target.closest('button[data-act]')?.dataset.act;
      if (act === 'close') dlg.close();
      else if (act === 'pick') {
        const input = Object.assign(document.createElement('input'), { type: 'file', accept: 'application/pdf,.pdf' });
        input.onchange = () => setFile(input.files[0]);
        input.click();
      } else if (act === 'make' && file && !busy) {
        busy = true;
        $('[data-act=make]', dlg).disabled = true;
        $('.es-state', dlg).textContent = t('Encrypting and uploading…');
        try {
          made = await create(file, $('#es-from', dlg).value.trim(), $('#es-note', dlg).value.trim(), Number($('#es-hours', dlg).value));
          $('.es-link', dlg).textContent = made.url;
          $('[data-act=share]', dlg).hidden = !navigator.share;
          $('.es-state', dlg).textContent = '';
          show('done');
          render();
        } catch (err) {
          $('.es-state', dlg).textContent = err.message || t('Could not create the link. Try again.');
        } finally {
          busy = false;
          $('[data-act=make]', dlg).disabled = !file;
        }
      } else if (act === 'copy' && made) copy(made.url);
      else if (act === 'share' && made) navigator.share({ title: t('Please sign {name}', { name: made.name }), url: made.url }).catch(() => {});
      else if (act === 'mail' && made) location.href = `mailto:?subject=${encodeURIComponent(t('Please sign {name}', { name: made.name }))}&body=${encodeURIComponent(made.url)}`;
      else if (act === 'another') {
        file = null;
        made = null;
        $('.es-file b', dlg).textContent = '';
        $('#es-note', dlg).value = '';
        $('[data-act=make]', dlg).disabled = true;
        show('new');
      }
    });
    return dlg;
  }
  function openDialog(f = null) {
    if (!window.crypto?.subtle) return toast(t('This browser can\'t do this. Try Chrome, Edge, Firefox or Safari.'));
    dialog();
    if (!$('.es-done', dlg).hidden && !f) show('done'); else show('new');
    if (f) setFile(f);
    render();
    if (!dlg.open) dlg.showModal();
    check().catch(() => {});
  }
  window.ESign = { open: openDialog, create, check, getSigned, list: load };
})();
