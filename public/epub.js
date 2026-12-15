// OmniBeam: an e-book (EPUB) reader, made in this browser (2026-12-15). Used by Preview of a received file (media.js),
// the share link page (get.js: Preview before downloading) and TV mode (tv.js: a book that arrives opens full screen,
// turned with the remote). Loaded on first use.
// An EPUB is a ZIP of web pages: the ZIP is read here (its list at the end, each file inflated with the browser's
// DecompressionStream), the book's order and chapter names come from its package file (OPF) and its table of
// contents, and each chapter is shown in a frame with no scripts allowed, split into pages (CSS columns).
// Pictures and the book's own styles are kept; its scripts, forms, fonts and anything from the internet are left out.
// The last page read of each book is remembered on this device.
'use strict';
(function () {
  const MAX = 150 * 1024 * 1024;  // the largest book opened
  const MAX_PART = 30 * 1024 * 1024; // the largest single file inside
  const POS_KEY = 'omnibeam-epub-pos';
  const SIZE_KEY = 'omnibeam-epub-size';
  const STYLE = `
.ep-reader { display: flex; flex-direction: column; gap: 8px; width: 100%; height: min(78vh, 900px); min-height: 320px; color: inherit; text-align: start; }
.ep-reader.ep-full { height: 100%; }
.ep-bar { display: flex; gap: 6px; align-items: center; flex-wrap: wrap; }
.ep-bar select { flex: 1 1 160px; min-width: 0; padding: 6px 10px; border-radius: 10px; border: 1px solid rgba(127,127,127,.4); background: transparent; color: inherit; font: inherit; font-size: 14px; }
.ep-bar button { min-width: 38px; height: 34px; padding: 0 10px; border-radius: 10px; border: 1px solid rgba(127,127,127,.4); background: transparent; color: inherit; font: inherit; cursor: pointer; }
.ep-bar button:focus-visible, .ep-bar select:focus-visible { outline: 3px solid #6c5ce7; }
.ep-page { font-size: 13px; opacity: .75; min-width: 5em; text-align: center; }
.ep-frame { flex: 1 1 auto; width: 100%; border: 0; border-radius: 8px; background: #fbf8f1; min-height: 0; }
.ep-title { font-weight: 600; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; flex: 1 1 100%; }
.ep-tv { position: fixed; top: 0; left: 0; right: 0; bottom: 0; z-index: 2147483000; background: #111; color: #fff; padding: 16px 24px; box-sizing: border-box; }
.ep-tv .ep-frame { background: #f5f1e6; }
`;
  // Inside the frame: pages side by side (CSS columns), moved with transform
  const BASE = `html{height:100%;overflow:hidden;background:#fbf8f1;color:#1d1d1d}
body{margin:0;box-sizing:border-box;height:100vh;padding:22px 26px;column-width:calc(100vw - 52px);column-gap:52px;column-fill:auto;
font:1em/1.6 Georgia,'Times New Roman',serif;overflow-wrap:break-word;transition:transform .18s ease}
img,svg,video{max-width:100%;max-height:calc(100vh - 48px);height:auto;object-fit:contain;break-inside:avoid}
h1,h2,h3{break-after:avoid}p{orphans:2;widows:2}a{color:#4a3fc0}table{max-width:100%}pre{white-space:pre-wrap}`;
  let styled = false;
  const tr = (s, v) => {
    const fn = window.EpubView.t || (typeof t === 'function' ? t : null);
    return fn ? fn(s, v) : s.replace(/\{(\w+)\}/g, (m, k) => (v && k in v ? v[k] : m));
  };
  const can = () => typeof DecompressionStream === 'function' && typeof DOMParser === 'function';
  const isEpub = (name, type = '') => /\.epub$/i.test(name || '') || type === 'application/epub+zip';

  // ---- The ZIP ----
  async function zipEntries(blob) {
    const tail = new DataView(await blob.slice(Math.max(0, blob.size - 66000)).arrayBuffer());
    let end = -1;
    for (let i = tail.byteLength - 22; i >= 0; i--) if (tail.getUint32(i, true) === 0x06054b50) { end = i; break; }
    if (end < 0) throw new Error('not a zip');
    const count = tail.getUint16(end + 10, true);
    const cdSize = tail.getUint32(end + 12, true);
    const cdAt = tail.getUint32(end + 16, true);
    const cd = new DataView(await blob.slice(cdAt, cdAt + cdSize).arrayBuffer());
    const out = new Map();
    const dec = new TextDecoder();
    for (let p = 0, n = 0; n < count && p + 46 <= cd.byteLength; n++) {
      if (cd.getUint32(p, true) !== 0x02014b50) break;
      const method = cd.getUint16(p + 10, true);
      const csize = cd.getUint32(p + 20, true);
      const usize = cd.getUint32(p + 24, true);
      const nlen = cd.getUint16(p + 28, true), xlen = cd.getUint16(p + 30, true), clen = cd.getUint16(p + 32, true);
      const at = cd.getUint32(p + 42, true);
      const name = dec.decode(new Uint8Array(cd.buffer, cd.byteOffset + p + 46, nlen));
      out.set(name, { method, csize, usize, at });
      p += 46 + nlen + xlen + clen;
    }
    return out;
  }
  async function zipBlob(blob, entries, name, type = '') {
    const e = entries.get(name);
    if (!e) return null;
    if (e.usize > MAX_PART) throw new Error('too big');
    const head = new DataView(await blob.slice(e.at, e.at + 30).arrayBuffer());
    if (head.getUint32(0, true) !== 0x04034b50) throw new Error('bad zip');
    const start = e.at + 30 + head.getUint16(26, true) + head.getUint16(28, true);
    const raw = blob.slice(start, start + e.csize);
    if (e.method === 0) return new Blob([raw], { type });
    if (e.method !== 8) throw new Error('zip method');
    return new Response(raw.stream().pipeThrough(new DecompressionStream('deflate-raw'))).blob().then((b) => new Blob([b], { type }));
  }
  const zipText = async (blob, entries, name) => { const b = await zipBlob(blob, entries, name); return b ? b.text() : null; };
  const parse = (text, type) => {
    let doc = new DOMParser().parseFromString(text, type || 'application/xml');
    if (doc.getElementsByTagName('parsererror').length) {
      if (type === 'application/xml') throw new Error('xml');
      doc = new DOMParser().parseFromString(text, 'text/html');
    }
    return doc;
  };
  const byName = (el, name) => [...el.getElementsByTagName('*')].filter((x) => x.localName === name);
  // A path inside the book, from a link written in the file at `from`
  function resolve(from, href) {
    const clean = decodeURIComponent(String(href || '').split('#')[0]);
    if (!clean) return from;
    if (/^[a-z][a-z0-9+.-]*:/i.test(clean)) return '';
    const parts = (clean.startsWith('/') ? [] : from.split('/').slice(0, -1));
    for (const p of clean.replace(/^\//, '').split('/')) {
      if (p === '..') parts.pop();
      else if (p && p !== '.') parts.push(p);
    }
    return parts.join('/');
  }

  // ---- The book: { title, dir, spine: [path], toc: [{ title, path }], entries, blob, urls } ----
  async function openBook(blob) {
    if (!can()) throw new Error('unsupported');
    if (blob.size > MAX) throw new Error('too big');
    const entries = await zipEntries(blob);
    const container = await zipText(blob, entries, 'META-INF/container.xml');
    if (!container) throw new Error('not an epub');
    const root = byName(parse(container, 'application/xml'), 'rootfile')[0]?.getAttribute('full-path');
    const opfText = root && (await zipText(blob, entries, root));
    if (!opfText) throw new Error('no opf');
    const opf = parse(opfText, 'application/xml');
    const items = new Map();
    for (const it of byName(opf, 'item')) items.set(it.getAttribute('id'), { path: resolve(root, it.getAttribute('href')), type: it.getAttribute('media-type') || '', props: it.getAttribute('properties') || '' });
    const spineEl = byName(opf, 'spine')[0];
    const spine = byName(opf, 'itemref').filter((r) => r.getAttribute('linear') !== 'no').map((r) => items.get(r.getAttribute('idref'))?.path).filter((p) => p && entries.has(p));
    if (!spine.length) throw new Error('empty');
    const title = (byName(opf, 'title')[0]?.textContent || '').trim();
    const lang = (byName(opf, 'language')[0]?.textContent || '').trim().slice(0, 12);
    const dir = spineEl?.getAttribute('page-progression-direction') === 'rtl' ? 'rtl' : '';
    // The table of contents: EPUB 3 nav, or EPUB 2 NCX
    let toc = [];
    try {
      const nav = [...items.values()].find((x) => /\bnav\b/.test(x.props));
      if (nav) {
        const doc = parse(await zipText(blob, entries, nav.path), 'application/xhtml+xml');
        const el = [...doc.getElementsByTagName('nav')].find((n) => /toc/.test(n.getAttribute('epub:type') || n.getAttributeNS?.('http://www.idpf.org/2007/ops', 'type') || '')) || doc.getElementsByTagName('nav')[0];
        if (el) toc = [...el.getElementsByTagName('a')].map((a) => ({ title: a.textContent.trim(), path: resolve(nav.path, a.getAttribute('href')) }));
      } else {
        const ncxItem = items.get(spineEl?.getAttribute('toc')) || [...items.values()].find((x) => x.type === 'application/x-dtbncx+xml');
        if (ncxItem) {
          const ncx = parse(await zipText(blob, entries, ncxItem.path), 'application/xml');
          toc = byName(ncx, 'navPoint').map((p) => ({ title: (byName(p, 'text')[0]?.textContent || '').trim(), path: resolve(ncxItem.path, byName(p, 'content')[0]?.getAttribute('src')) }));
        }
      }
    } catch {}
    toc = toc.filter((x) => x.title && spine.includes(x.path)).slice(0, 500);
    return { title, lang, dir, spine, toc, entries, blob, urls: new Map() };
  }
  const MIME = { jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', gif: 'image/gif', webp: 'image/webp', svg: 'image/svg+xml', avif: 'image/avif', bmp: 'image/bmp' };
  async function urlFor(book, path) {
    if (book.urls.has(path)) return book.urls.get(path);
    const type = MIME[(/\.(\w+)$/.exec(path) || [])[1]?.toLowerCase()];
    if (!type || !book.entries.has(path)) return '';
    const b = await zipBlob(book.blob, book.entries, path, type).catch(() => null);
    const url = b ? URL.createObjectURL(b) : '';
    book.urls.set(path, url);
    return url;
  }
  // The book's CSS, safe: no @import, no fonts, url() only to its own pictures
  async function cleanCss(book, css, from) {
    css = String(css || '').replace(/@import[^;]*;?/gi, '').replace(/@font-face\s*\{[^}]*\}/gi, '').replace(/expression\s*\(/gi, '(').slice(0, 400000);
    const found = [...css.matchAll(/url\(\s*(['"]?)([^'")]+)\1\s*\)/gi)];
    for (const m of found) {
      const u = await urlFor(book, resolve(from, m[2]));
      css = css.split(m[0]).join(u ? `url("${u}")` : 'none');
    }
    return css;
  }
  // One chapter as a safe HTML page for the frame
  async function chapterHtml(book, path, fontPct) {
    const text = await zipText(book.blob, book.entries, path);
    const doc = parse(text || '', /\.x?html?$/i.test(path) && !/\.html?$/i.test(path) ? 'application/xhtml+xml' : 'text/html');
    let css = '';
    for (const l of [...doc.getElementsByTagName('link')]) {
      if (/stylesheet/i.test(l.getAttribute('rel') || '')) {
        const p = resolve(path, l.getAttribute('href'));
        const c = p && book.entries.has(p) ? await zipText(book.blob, book.entries, p).catch(() => '') : '';
        css += await cleanCss(book, c, p);
      }
    }
    for (const s of [...doc.getElementsByTagName('style')]) css += await cleanCss(book, s.textContent, path);
    const body = doc.body || doc.getElementsByTagName('body')[0] || doc.documentElement;
    for (const el of [...body.querySelectorAll('script, iframe, object, embed, form, input, button, textarea, select, link, meta, base, style, audio, video, frame, frameset, portal')]) el.remove();
    for (const el of [...body.getElementsByTagName('*')]) {
      for (const a of [...el.attributes]) {
        const n = a.name.toLowerCase();
        if (n.startsWith('on') || n === 'srcset' || n === 'formaction' || /^\s*(javascript|data|vbscript):/i.test(a.value) && /href|src|action/.test(n)) el.removeAttribute(a.name);
      }
      const ln = el.localName;
      if (ln === 'img') {
        const u = await urlFor(book, resolve(path, el.getAttribute('src')));
        if (u) el.setAttribute('src', u); else el.removeAttribute('src');
      } else if (ln === 'image') {
        const href = el.getAttribute('href') || el.getAttributeNS('http://www.w3.org/1999/xlink', 'href');
        const u = await urlFor(book, resolve(path, href));
        el.removeAttributeNS('http://www.w3.org/1999/xlink', 'href');
        if (u) el.setAttribute('href', u); else el.removeAttribute('href');
      } else if (ln === 'a') {
        const href = el.getAttribute('href') || '';
        const to = /^[a-z][a-z0-9+.-]*:/i.test(href) ? '' : resolve(path, href);
        el.removeAttribute('href');
        if (to && book.spine.includes(to)) el.setAttribute('data-go', to);
      }
    }
    const html = body.innerHTML;
    const dir = book.dir || (/^(ar|fa|ur|he|yi)\b/i.test(book.lang) ? 'rtl' : '');
    return `<!doctype html><html${dir ? ` dir="${dir}"` : ''}${book.lang ? ` lang="${book.lang.replace(/[^\w-]/g, '')}"` : ''}><head><meta charset="utf-8">`
      + `<style>${BASE}</style><style>${css.replace(/<\/style/gi, '<\\/style')}</style><style>body{font-size:${fontPct}% !important}</style></head><body>${html}</body></html>`;
  }

  // ---- The reader ----
  const posKey = (name, size) => `${String(name).slice(0, 80)}|${size}`;
  function loadPos(key) {
    try { return JSON.parse(localStorage.getItem(POS_KEY) || '{}')[key] || null; } catch { return null; }
  }
  function savePos(key, ch, frac) {
    try {
      const all = JSON.parse(localStorage.getItem(POS_KEY) || '{}');
      delete all[key];
      all[key] = [ch, Math.round(frac * 1000) / 1000];
      const keys = Object.keys(all);
      for (const k of keys.slice(0, Math.max(0, keys.length - 50))) delete all[k];
      localStorage.setItem(POS_KEY, JSON.stringify(all));
    } catch {}
  }
  // A reader element for blob; opts.full: fills its parent (TV)
  async function render(blob, name, opts = {}) {
    if (!styled) {
      styled = true;
      const s = document.createElement('style');
      s.textContent = STYLE;
      document.head.appendChild(s);
    }
    const book = await openBook(blob);
    const where = posKey(name, blob.size);
    let font = 100;
    try { font = Math.min(200, Math.max(70, Number(localStorage.getItem(SIZE_KEY)) || 100)); } catch {}
    const el = document.createElement('div');
    el.className = 'ep-reader' + (opts.full ? ' ep-full' : '');
    el.tabIndex = -1;
    el.innerHTML = `<div class="ep-bar">${opts.full ? '<span class="ep-title"></span>' : ''}<select class="ep-toc"></select>
      <button type="button" data-ep="smaller">A−</button><button type="button" data-ep="bigger">A+</button>
      <button type="button" data-ep="prev">◀</button><span class="ep-page" aria-live="polite"></span><button type="button" data-ep="next">▶</button></div>
      <iframe class="ep-frame" sandbox="allow-same-origin" referrerpolicy="no-referrer"></iframe>`;
    const frame = el.querySelector('iframe');
    frame.title = book.title || name;
    if (opts.full) el.querySelector('.ep-title').textContent = book.title || name;
    el.querySelector('[data-ep=smaller]').setAttribute('aria-label', tr('Smaller text'));
    el.querySelector('[data-ep=bigger]').setAttribute('aria-label', tr('Bigger text'));
    el.querySelector('[data-ep=prev]').setAttribute('aria-label', tr('Previous page'));
    el.querySelector('[data-ep=next]').setAttribute('aria-label', tr('Next page'));
    const sel = el.querySelector('.ep-toc');
    sel.setAttribute('aria-label', tr('Chapters'));
    const names = book.spine.map((p, i) => book.toc.find((x) => x.path === p)?.title || tr('Part {n}', { n: i + 1 }));
    sel.replaceChildren(...names.map((n, i) => Object.assign(document.createElement('option'), { value: String(i), textContent: n.slice(0, 90) })));
    const state = { ch: 0, page: 0, pages: 1, job: 0 };
    const saved = loadPos(where);
    let startFrac = 0;
    if (saved && saved[0] < book.spine.length) { state.ch = saved[0]; startFrac = saved[1] || 0; }
    const doc = () => frame.contentDocument;
    function layout() {
      const d = doc();
      if (!d?.body) return;
      const w = frame.clientWidth || 1;
      state.pages = Math.max(1, Math.ceil((d.body.scrollWidth - 1) / w));
      state.page = Math.min(state.page, state.pages - 1);
      const rtl = (d.documentElement.getAttribute('dir') || d.body.getAttribute('dir')) === 'rtl';
      d.body.style.transform = `translateX(${(rtl ? 1 : -1) * state.page * w}px)`;
      el.querySelector('.ep-page').textContent = `${state.page + 1} / ${state.pages}`;
      sel.value = String(state.ch);
      savePos(where, state.ch, state.pages > 1 ? state.page / (state.pages - 1) : 0);
    }
    async function show(ch, at = 0) {
      const job = ++state.job;
      state.ch = Math.max(0, Math.min(book.spine.length - 1, ch));
      const html = await chapterHtml(book, book.spine[state.ch], font);
      if (job !== state.job) return;
      await new Promise((resolve) => {
        frame.onload = () => resolve();
        frame.srcdoc = html;
      });
      if (job !== state.job) return;
      const d = doc();
      if (!d) return;
      d.addEventListener('keydown', key);
      d.addEventListener('click', (e) => {
        const a = e.target.closest?.('[data-go]');
        if (a) { e.preventDefault(); const i = book.spine.indexOf(a.getAttribute('data-go')); if (i >= 0) show(i); return; }
        if (e.target.closest?.('a')) return;
        const x = e.clientX / (frame.clientWidth || 1);
        if (x < 0.3) turn(-1); else if (x > 0.7) turn(1);
      });
      // Pictures change the length when they arrive
      for (const img of d.images) if (!img.complete) img.addEventListener('load', layout, { once: true });
      state.pages = 1;
      layout();
      state.page = at === 'end' ? state.pages - 1 : Math.round(at * (state.pages - 1));
      layout();
      if (d.fonts?.ready) d.fonts.ready.then(layout);
    }
    function turn(k) {
      if (k > 0 && state.page < state.pages - 1) { state.page++; layout(); }
      else if (k < 0 && state.page > 0) { state.page--; layout(); }
      else if (k > 0 && state.ch < book.spine.length - 1) show(state.ch + 1, 0);
      else if (k < 0 && state.ch > 0) show(state.ch - 1, 'end');
    }
    function key(e) {
      const rtl = (doc()?.documentElement.getAttribute('dir')) === 'rtl';
      if (e.key === 'ArrowRight' || e.key === 'PageDown' || e.key === ' ') { e.preventDefault(); turn(e.key === 'ArrowRight' && rtl ? -1 : 1); }
      else if (e.key === 'ArrowLeft' || e.key === 'PageUp') { e.preventDefault(); turn(e.key === 'ArrowLeft' && rtl ? 1 : -1); }
    }
    el.addEventListener('keydown', (e) => { if (e.target.tagName !== 'SELECT') key(e); });
    el.addEventListener('click', (e) => {
      const act = e.target.closest('[data-ep]')?.dataset.ep;
      if (act === 'prev') turn(-1);
      else if (act === 'next') turn(1);
      else if (act === 'smaller' || act === 'bigger') {
        font = Math.min(200, Math.max(70, font + (act === 'bigger' ? 10 : -10)));
        try { localStorage.setItem(SIZE_KEY, String(font)); } catch {}
        const frac = state.pages > 1 ? state.page / (state.pages - 1) : 0;
        show(state.ch, frac);
      }
    });
    sel.onchange = () => show(Number(sel.value), 0);
    let rt = 0;
    const ro = typeof ResizeObserver === 'function' ? new ResizeObserver(() => { clearTimeout(rt); rt = setTimeout(layout, 120); }) : null;
    ro?.observe(frame);
    el.epub = { book, turn, show, state: () => ({ ...state, chapters: book.spine.length, title: book.title }), close: () => { ro?.disconnect(); for (const u of book.urls.values()) if (u) URL.revokeObjectURL(u); } };
    // Shown once it is in the page (the frame needs its size)
    requestAnimationFrame(() => show(state.ch, startFrac));
    return el;
  }
  // TV mode: the book full screen; ◀ ▶ turn the pages, Back closes
  async function present(blob, name, onClose) {
    const box = document.createElement('div');
    box.className = 'ep-tv';
    document.body.appendChild(box);
    let el;
    try { el = await render(blob, name, { full: true }); } catch (err) { box.remove(); throw err; }
    box.appendChild(el);
    el.focus();
    const close = () => {
      document.removeEventListener('keydown', onKey, true);
      el.epub.close();
      box.remove();
      onClose?.();
    };
    const onKey = (e) => {
      if (['Escape', 'Backspace', 'BrowserBack', 'GoBack'].includes(e.key) || e.keyCode === 10009 || e.keyCode === 461) { e.preventDefault(); e.stopPropagation(); close(); }
      else if (e.key === 'ArrowRight' || e.key === 'ArrowDown') { e.preventDefault(); e.stopPropagation(); el.epub.turn(1); }
      else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') { e.preventDefault(); e.stopPropagation(); el.epub.turn(-1); }
    };
    document.addEventListener('keydown', onKey, true);
    return { el, close };
  }
  window.EpubView = Object.assign(window.EpubView || {}, { isEpub, can, render, present, openBook });
})();
