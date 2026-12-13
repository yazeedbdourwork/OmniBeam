// OmniBeam: Make a website from a folder (⋯ menu, 2026-12-13). Loaded by app.js when first used. The files of a
// folder go to the OmniBeam server in one piece (server.js handleSite) and are shown at omnibeam.site/w/<id>/ for 1,
// 7 or 30 days. A folder with no index.html gets a simple page made here that lists its files (photos shown). The
// same address can get a new version of the folder ("Update"), so the link stays the same. Sites are public: the
// server keeps them in a sandbox, refuses pages with a password box and adds a small "Made with OmniBeam" note.
// It uses app.js's helpers ($, t, toast, escapeHtml, formatSize, wsSend…) directly.
'use strict';
(function () {
  const KEY = 'omnibeam-sites';
  const MAX = 30 * 1048576;
  const MAX_FILES = 500;
  const SKIP = /(^|\/)(\.DS_Store|Thumbs\.db|desktop\.ini|\.git(\/|$)|node_modules\/)/i;
  const STYLE = `
.site-dialog { width: min(600px, 100vw); max-width: 100vw; max-height: 100dvh; }
@media (max-width: 600px) { .site-dialog { width: 100vw; margin: 0; border-radius: 0; height: 100dvh; } }
.site-dialog .row { flex-wrap: wrap; }
.st-pick { display: flex; gap: 8px; flex-wrap: wrap; align-items: center; margin: 8px 0; }
.st-info { overflow-wrap: anywhere; }
.st-opts { display: flex; gap: 8px; align-items: center; flex-wrap: wrap; margin: 8px 0; }
.st-opts select { padding: 9px 10px; border-radius: 12px; border: 1px solid rgba(127,127,127,.35); background: transparent; color: inherit; font: inherit; }
.st-link { word-break: break-all; padding: 8px 10px; border-radius: 10px; background: rgba(127,127,127,.12); font-size: 14px; user-select: all; }
.st-qr svg { width: 150px; height: 150px; background: #fff; border-radius: 8px; }
.st-list { list-style: none; padding: 0; margin: 8px 0; display: flex; flex-direction: column; gap: 8px; }
.st-list li { padding: 10px 12px; border-radius: 12px; background: rgba(127,127,127,.1); display: flex; flex-direction: column; gap: 6px; }
.st-list .st-name { font-weight: 600; overflow-wrap: anywhere; }
.st-list .st-btns { display: flex; gap: 6px; flex-wrap: wrap; }
.st-done[hidden], .st-new[hidden] { display: none; }
`;
  let dlg = null;
  let chosen = null; // { name, files: [{ p, f }], made (an index.html was made here) }
  let updating = null; // a site of the list getting a new version
  const esc = (s) => escapeHtml(String(s));
  const load = () => { try { return (JSON.parse(localStorage.getItem(KEY)) || []).filter((l) => l.expires > Date.now()); } catch { return []; } };
  const save = (list) => { try { localStorage.setItem(KEY, JSON.stringify(list.slice(-30))); } catch {} };
  const when = (at) => new Date(at).toLocaleString([], { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });

  // A simple home page for a folder with no index.html: its files, with the photos shown
  function makeIndex(name, paths) {
    const h = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
    const url = (p) => p.split('/').map(encodeURIComponent).join('/');
    const pics = paths.filter((p) => /\.(jpe?g|png|gif|webp|avif|svg)$/i.test(p));
    const vids = paths.filter((p) => /\.(mp4|webm)$/i.test(p));
    const rest = paths.filter((p) => !pics.includes(p) && !vids.includes(p));
    return `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${h(name)}</title>
<style>body{font:16px/1.5 system-ui,sans-serif;margin:0 auto;max-width:1100px;padding:20px;color:#222;background:#f6f7fb}h1{font-size:26px}
.g{display:grid;grid-template-columns:repeat(auto-fill,minmax(220px,1fr));gap:10px}.g a{display:block;border-radius:10px;overflow:hidden;background:#ddd;aspect-ratio:4/3}
.g img{width:100%;height:100%;object-fit:cover;display:block}video{width:100%;max-height:70vh;border-radius:10px;background:#000;margin:8px 0}ul{padding-left:20px}
@media (prefers-color-scheme:dark){body{background:#1d1f26;color:#e6e8ef}a{color:#a59fff}}</style></head><body><h1>${h(name)}</h1>
${pics.length ? `<div class="g">${pics.map((p) => `<a href="${url(p)}" target="_blank"><img src="${url(p)}" alt="${h(p)}" loading="lazy"></a>`).join('')}</div>` : ''}
${vids.map((p) => `<video src="${url(p)}" controls preload="metadata"></video>`).join('')}
${rest.length ? `<ul>${rest.map((p) => `<li><a href="${url(p)}">${h(p)}</a></li>`).join('')}</ul>` : ''}
</body></html>`;
  }
  // The files picked (a folder or loose files) -> { name, files: [{ p, f }], made }, or an error text
  async function prepare(list) {
    let files = [...list].filter((f) => !SKIP.test(f.webkitRelativePath || f.name));
    if (!files.length) return t('This folder is empty.');
    if (files.length > MAX_FILES) return t('Too many files in this folder (up to {n}).', { n: MAX_FILES });
    let paths = files.map((f) => (f.webkitRelativePath || f.name).replace(/\\/g, '/'));
    // The folder's own name is not part of the addresses
    const tops = new Set(paths.map((p) => (p.includes('/') ? p.split('/')[0] : '')));
    let name = t('My website');
    if (tops.size === 1 && !tops.has('')) { name = [...tops][0]; paths = paths.map((p) => p.slice(name.length + 1)); }
    let out = files.map((f, i) => ({ p: paths[i], f }));
    // One folder inside with the index.html: that folder is the site
    if (!out.some((x) => /^index\.html?$/i.test(x.p))) {
      const inner = out.find((x) => /^[^/]+\/index\.html?$/i.test(x.p));
      if (inner) { const dir = inner.p.split('/')[0] + '/'; out = out.filter((x) => x.p.startsWith(dir)).map((x) => ({ p: x.p.slice(dir.length), f: x.f })); }
    }
    out = out.map((x) => ({ ...x, p: /^index\.htm$/i.test(x.p) ? x.p : /^index\.html$/i.test(x.p) ? 'index.html' : x.p }));
    let made = false;
    if (!out.some((x) => x.p === 'index.html' || x.p === 'index.htm')) {
      const html = makeIndex(name, out.map((x) => x.p));
      out.unshift({ p: 'index.html', f: new File([html], 'index.html', { type: 'text/html' }) });
      made = true;
    }
    const size = out.reduce((s, x) => s + x.f.size, 0);
    if (size > MAX) return t('Too large: a website can hold up to {size}.', { size: formatSize(MAX) });
    // Pages with a password box are refused by the server: say so before uploading
    for (const x of out) {
      if (/\.html?$/i.test(x.p) && x.f.size < 4 * 1048576 && /type\s*=\s*["']?password/i.test(await x.f.text())) return t('{name} asks for a password. Websites made here can\'t have password boxes.', { name: x.p });
    }
    return { name, files: out, made, size };
  }
  // [length of the list][the list as JSON][the files one after another]
  function bundle(files) {
    const head = new TextEncoder().encode(JSON.stringify(files.map((x) => ({ p: x.p, s: x.f.size }))));
    const len = new Uint8Array(4);
    new DataView(len.buffer).setUint32(0, head.length);
    return new Blob([len, head, ...files.map((x) => x.f)]);
  }
  async function publish(site, days, old = null) {
    const r = await fetch(old ? `/api/site/${old.id}` : '/api/site', {
      method: old ? 'PUT' : 'POST',
      headers: { 'Content-Type': 'application/octet-stream', 'X-Site-Days': String(days), ...(old ? { 'X-Site-Token': old.token } : {}) },
      body: bundle(site.files),
    });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) {
      throw new Error(j.error === 'too-many' ? t('Too many links from your network today. Try again later.')
        : j.error === 'full' ? t('Link storage is full right now. Try again later, or send directly to a device.')
        : j.error === 'too-large' ? t('Too large: a website can hold up to {size}.', { size: formatSize(MAX) })
        : j.error === 'password' ? t('A page asks for a password. Websites made here can\'t have password boxes.')
        : j.error === 'gone' ? t('This link has expired or was deleted.')
        : t('Could not create the link. Try again.'));
    }
    const url = `${location.origin}/w/${j.id}/`;
    const item = { id: j.id, token: old ? old.token : j.token, name: site.name, url, expires: j.expires, at: Date.now() };
    save([...load().filter((x) => x.id !== j.id), item]);
    return item;
  }
  async function remove(l) {
    try { await fetch(`/api/site/${l.id}`, { method: 'DELETE', headers: { 'X-Site-Token': l.token } }); } catch {}
    save(load().filter((x) => x.id !== l.id));
    render();
  }
  async function views(l, el) {
    try {
      const r = await fetch(`/api/site/${l.id}`, { headers: { 'X-Site-Token': l.token } });
      if (r.status === 404) { save(load().filter((x) => x.id !== l.id)); return render(); }
      const j = await r.json();
      el.textContent = `${t('Views: {n}', { n: j.views || 0 })} · ${t('{n} files', { n: j.files })} · ${t('until {date}', { date: when(j.expires) })}`;
    } catch {}
  }
  async function copy(text) {
    try { await navigator.clipboard.writeText(text); toast(t('Link copied')); } catch { toast(t('Could not copy')); }
  }
  function render() {
    if (!dlg) return;
    const list = load().reverse();
    const box = $('.st-list', dlg);
    box.textContent = '';
    $('.st-none', dlg).hidden = list.length > 0;
    for (const l of list) {
      const li = document.createElement('li');
      li.innerHTML = '<span class="st-name"></span><a class="small" target="_blank" rel="noopener"></a><span class="small muted st-what"></span><span class="st-btns"></span>';
      $('.st-name', li).textContent = l.name;
      $('a', li).href = l.url;
      $('a', li).textContent = l.url;
      $('.st-what', li).textContent = t('until {date}', { date: when(l.expires) });
      views(l, $('.st-what', li));
      const add = (label, fn, ghost = true) => {
        const b = document.createElement('button');
        b.type = 'button';
        b.className = `btn small${ghost ? ' ghost' : ''}`;
        b.textContent = label;
        b.onclick = fn;
        $('.st-btns', li).appendChild(b);
      };
      add(t('Copy link'), () => copy(l.url), false);
      add(t('Update with a new version'), () => { updating = l; pick(true); });
      add(t('Delete'), () => remove(l));
      box.appendChild(li);
    }
  }
  function show(view) {
    $('.st-new', dlg).hidden = view !== 'new';
    $('.st-done', dlg).hidden = view !== 'done';
  }
  function pick(folder) {
    const input = Object.assign(document.createElement('input'), { type: 'file', multiple: true });
    if (folder && 'webkitdirectory' in input) input.webkitdirectory = true;
    input.onchange = () => take(input.files);
    input.click();
  }
  async function take(list) {
    const state = $('.st-state', dlg);
    const site = await prepare(list);
    if (typeof site === 'string') { updating = null; state.textContent = site; return; }
    if (updating) {
      const old = updating;
      updating = null;
      state.textContent = t('Uploading the new version…');
      try {
        await publish(site, 7, old);
        state.textContent = '✓ ' + t('Updated: the same link shows the new version.');
        render();
      } catch (err) { state.textContent = err.message; }
      return;
    }
    chosen = site;
    $('.st-info', dlg).textContent = `${site.name} · ${t('{n} files', { n: site.files.length })} · ${formatSize(site.size)}${site.made ? ' · ' + t('No index.html: a page listing the files is made for it.') : ''}`;
    $('[data-act=make]', dlg).disabled = false;
    state.textContent = '';
  }
  function dialog() {
    if (dlg) return dlg;
    const st = document.createElement('style');
    st.textContent = STYLE;
    document.head.appendChild(st);
    dlg = document.createElement('dialog');
    dlg.id = 'dlg-site';
    dlg.className = 'site-dialog';
    dlg.setAttribute('aria-labelledby', 'st-title');
    dlg.innerHTML = `<h3 id="st-title">${esc(t('Make a website from a folder'))}</h3>
      <div class="st-new">
        <p class="muted small">${esc(t('Pick a folder (with an index.html, or just photos and files) and get a link to it as a website, live at once. Send a new version to the same link any time. Anyone with the link can see it.'))}</p>
        <div class="st-pick"><button type="button" class="btn ghost" data-act="folder">${esc(t('Choose a folder'))}</button><button type="button" class="btn ghost" data-act="files">${esc(t('Choose files'))}</button></div>
        <p class="small st-info"></p>
        <div class="st-opts"><label for="st-days">${esc(t('The link works for'))}</label><select id="st-days"><option value="1">${esc(t('1 day'))}</option><option value="7" selected>${esc(t('7 days'))}</option><option value="30">${esc(t('30 days'))}</option></select></div>
        <div class="row"><button type="button" class="btn" data-act="make" disabled>${esc(t('Make the website'))}</button></div>
      </div>
      <div class="st-done" hidden>
        <p>${esc(t('Your website is live:'))}</p>
        <p class="st-link"></p>
        <div class="st-qr"></div>
        <div class="row"><button type="button" class="btn" data-act="copy">${esc(t('Copy link'))}</button><button type="button" class="btn ghost" data-act="open">${esc(t('Open it'))}</button><button type="button" class="btn ghost" data-act="another">${esc(t('Make another'))}</button></div>
      </div>
      <p class="small st-state" role="status"></p>
      <h4>${esc(t('Your websites'))}</h4>
      <p class="muted small st-none">${esc(t('None yet.'))}</p>
      <ul class="st-list"></ul>
      <p class="muted small">${esc(t('Pages may use their own files, styles and scripts. For everyone\'s safety they can\'t send data anywhere or ask for passwords.'))}</p>
      <div class="row"><button type="button" class="btn ghost" data-act="close">${esc(t('Close'))}</button></div>`;
    document.body.appendChild(dlg);
    let made = null;
    let busy = false;
    dlg.addEventListener('click', async (e) => {
      const act = e.target.closest('button[data-act]')?.dataset.act;
      if (act === 'close') dlg.close();
      else if (act === 'folder') { updating = null; pick(true); }
      else if (act === 'files') { updating = null; pick(false); }
      else if (act === 'make' && chosen && !busy) {
        busy = true;
        $('[data-act=make]', dlg).disabled = true;
        $('.st-state', dlg).textContent = t('Uploading…');
        try {
          made = await publish(chosen, Number($('#st-days', dlg).value));
          $('.st-link', dlg).textContent = made.url;
          $('.st-state', dlg).textContent = '';
          const qr = $('.st-qr', dlg);
          qr.textContent = '';
          try {
            await window.loadQr();
            const code = qrcode(0, 'M');
            code.addData(made.url);
            code.make();
            qr.innerHTML = code.createSvgTag({ cellSize: 4, margin: 2, scalable: true });
          } catch {}
          show('done');
          render();
        } catch (err) {
          $('.st-state', dlg).textContent = err.message;
        } finally {
          busy = false;
          $('[data-act=make]', dlg).disabled = !chosen;
        }
      } else if (act === 'copy' && made) copy(made.url);
      else if (act === 'open' && made) window.open(made.url, '_blank', 'noopener');
      else if (act === 'another') {
        chosen = made = null;
        $('.st-info', dlg).textContent = '';
        $('[data-act=make]', dlg).disabled = true;
        show('new');
      }
    });
    return dlg;
  }
  function open() {
    dialog();
    if ($('.st-done', dlg).hidden) show('new');
    render();
    if (!dlg.open) dlg.showModal();
  }
  window.Site = { open, prepare, bundle, publish, makeIndex, list: load };
})();
