// OmniBeam: Make a website from a folder (⋯ menu, 2026-12-13). Loaded by app.js when first used. The files of a
// folder go to the OmniBeam server in one piece (server.js handleSite) and are shown at omnibeam.site/w/<id>/ for 1,
// 7 or 30 days. A folder with no index.html gets a page made here (2026-12-16): its own title and words, a search box,
// a preview of every file (photos, video frames, PDF first pages, text), photos and videos big with ← →, a Download
// button on each and one ZIP of everything. iPhone HEIC photos become JPG. The
// same address can get a new version of the folder ("Update"), so the link stays the same. Sites are public: the
// server keeps them in a sandbox, refuses pages with a password box and adds a small "Made with OmniBeam" note.
// It uses app.js's helpers ($, t, toast, escapeHtml, formatSize, wsSend…) directly.
'use strict';
(function () {
  const KEY = 'omnibeam-sites';
  const MAX = 60 * 1048576;
  const ZIP_MAX = 25 * 1048576; // the made page offers everything as one ZIP up to this size
  const MAX_FILES = 500;
  const SKIP = /(^|\/)(\.DS_Store|Thumbs\.db|desktop\.ini|\.git(\/|$)|node_modules\/)/i;
  const STYLE = `
.site-dialog { width: min(600px, 100vw); max-width: 100vw; max-height: 100dvh; }
@media (max-width: 600px) { .site-dialog { width: 100vw; margin: 0; border-radius: 0; height: 100dvh; } }
.site-dialog .row { flex-wrap: wrap; }
.st-pick { display: flex; gap: 8px; flex-wrap: wrap; align-items: center; margin: 8px 0; }
.st-info { overflow-wrap: anywhere; }
.st-page { display: grid; gap: 4px; margin: 8px 0; }
.st-page input, .st-page textarea { width: 100%; }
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

  // ---- The page made for a folder with no index.html (2026-12-16: previews of every file) ----
  // items: [{ p (path), s (size), k (img/vid/aud/pdf/txt/file), t (small picture path), x (first lines of a text),
  // d (seconds), n (PDF pages) }]. The page is one HTML file with its own script (allowed in the sandbox): a search box,
  // the files by folder as cards with a preview, photos and videos big with ← → and swipe, a Download button on each.
  const KIND = (p) => (/\.(jpe?g|png|gif|webp|avif|svg|bmp)$/i.test(p) ? 'img' : /\.(mp4|webm|mov|m4v)$/i.test(p) ? 'vid'
    : /\.(mp3|m4a|aac|ogg|oga|opus|wav|flac)$/i.test(p) ? 'aud' : /\.pdf$/i.test(p) ? 'pdf'
    : /\.(txt|md|csv|json|xml|log|ini|ya?ml|js|mjs|css|py|java|c|cpp|h|cs|go|rs|rb|php|sh|bat|sql|srt|vtt|tsv)$/i.test(p) ? 'txt' : 'file');
  const PAGE_WORDS = () => ({ search: t('Search the files'), all: t('Download everything (ZIP)'), dl: t('Download'), open: t('Open'),
    none: t('No files match.'), files: t('{n} files'), pages: t('{n} pages'), top: t('Files') });
  function makeIndex(name, paths, extra = {}) {
    const h = (v) => String(v).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
    const items = (extra.items || paths.map((p) => ({ p, s: 0, k: KIND(p) })));
    const data = JSON.stringify({ name, desc: extra.desc || '', zip: extra.zip || '', items, w: PAGE_WORDS() }).replace(/</g, '\\u003c');
    return `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${h(name)}</title>
<style>
*{box-sizing:border-box}body{font:16px/1.5 system-ui,-apple-system,sans-serif;margin:0;color:#1d2130;background:#f3f4f9}
header{padding:28px 20px 12px;max-width:1200px;margin:0 auto}h1{font-size:28px;margin:0 0 4px;overflow-wrap:anywhere}.desc{margin:0 0 12px;color:#555;white-space:pre-wrap}
.bar{display:flex;gap:10px;flex-wrap:wrap;align-items:center}.bar input{flex:1 1 220px;padding:10px 14px;border-radius:12px;border:1px solid #ccd;font:inherit;background:#fff;color:inherit}
.btn{display:inline-flex;align-items:center;gap:6px;padding:9px 14px;border-radius:12px;background:#5b54e8;color:#fff;text-decoration:none;font-weight:600;border:0;font:inherit;cursor:pointer}
.btn.ghost{background:rgba(91,84,232,.12);color:#4a43d6}.count{color:#667;font-size:14px}
main{max-width:1200px;margin:0 auto;padding:0 20px 80px}h2{font-size:18px;margin:22px 0 10px;overflow-wrap:anywhere}
.g{display:grid;grid-template-columns:repeat(auto-fill,minmax(210px,1fr));gap:12px}
.c{background:#fff;border-radius:14px;overflow:hidden;box-shadow:0 1px 3px rgba(0,0,0,.08);display:flex;flex-direction:column}
.th{aspect-ratio:4/3;background:#e6e8f0;display:flex;align-items:center;justify-content:center;position:relative;cursor:pointer;overflow:hidden;border:0;padding:0;width:100%;color:inherit}
.th img{width:100%;height:100%;object-fit:cover;display:block}.th .ic{font-size:44px}.th .tag{position:absolute;right:8px;bottom:8px;background:rgba(0,0,0,.65);color:#fff;font-size:12px;padding:2px 8px;border-radius:999px}
.th .play{position:absolute;width:54px;height:54px;border-radius:50%;background:rgba(0,0,0,.55);color:#fff;font-size:24px;display:flex;align-items:center;justify-content:center}
.th pre{margin:0;padding:10px;font:12px/1.35 ui-monospace,Menlo,Consolas,monospace;white-space:pre-wrap;overflow:hidden;text-align:left;width:100%;height:100%;color:#334;background:#fbfbfe}
.in{padding:10px 12px;display:flex;flex-direction:column;gap:6px}.nm{font-weight:600;overflow-wrap:anywhere;font-size:15px}.sz{color:#778;font-size:13px}
.in audio{width:100%}.acts{display:flex;gap:6px;flex-wrap:wrap}.acts .btn{padding:6px 10px;font-size:14px}
.lb{position:fixed;top:0;right:0;bottom:0;left:0;background:rgba(10,10,16,.94);display:none;align-items:center;justify-content:center;z-index:9}.lb.on{display:flex}
.lb img,.lb video{max-width:94vw;max-height:84vh;border-radius:8px}.lb .x,.lb .pv,.lb .nx{position:absolute;background:rgba(255,255,255,.14);color:#fff;border:0;border-radius:50%;width:48px;height:48px;font-size:24px;cursor:pointer}
.lb .x{top:max(14px,env(safe-area-inset-top));right:14px;background:rgba(255,255,255,.3);z-index:2}.lb .pv{left:14px;top:50%}.lb .nx{right:14px;top:50%}.lb .cap{position:absolute;bottom:14px;left:0;right:0;text-align:center;color:#ddd;font-size:14px;padding:0 70px}.lb .cap a{color:#fff}
.none{color:#778;margin:30px 0;text-align:center}
@media (prefers-color-scheme:dark){body{background:#15171d;color:#e6e8ef}.c{background:#1f222b}.th{background:#2a2e39}.th pre{background:#1b1d24;color:#cfd3e0}.bar input{background:#1f222b;border-color:#3a3f4d}.desc{color:#aab}.btn.ghost{color:#b4b0ff}}
</style></head><body><header><h1></h1><p class="desc"></p><div class="bar"><input type="search" class="q"><span class="count"></span><span class="zipbox"></span></div></header><main></main>
<div class="lb" role="dialog"><button class="x" aria-label="Close">✕</button><button class="pv" aria-label="Previous">‹</button><div class="st"></div><button class="nx" aria-label="Next">›</button><div class="cap"></div></div>
<script>
(function(){var D=${data};
var $=function(s,e){return (e||document).querySelector(s)};var el=function(t,c,x){var e=document.createElement(t);if(c)e.className=c;if(x!=null)e.textContent=x;return e};
var url=function(p){return p.split('/').map(encodeURIComponent).join('/')};
var size=function(b){if(!b)return '';var u=['B','KB','MB','GB'],i=0;while(b>=1024&&i<3){b/=1024;i++}return (i?b.toFixed(b<10?1:0):b)+' '+u[i]};
var dur=function(s){s=Math.round(s||0);return Math.floor(s/60)+':'+String(s%60).padStart(2,'0')};
var ICON={img:'🖼️',vid:'🎬',aud:'🎵',pdf:'📄',txt:'📝',file:'📦'};
$('h1').textContent=D.name;document.title=D.name;$('.desc').textContent=D.desc;if(!D.desc)$('.desc').remove();
var q=$('.q');q.placeholder=D.w.search;
if(D.zip){var z=el('a','btn ghost',D.w.all);z.href=url(D.zip);z.setAttribute('download','');$('.zipbox').appendChild(z)}
var view=D.items.filter(function(i){return i.k==='img'||i.k==='vid'});
function card(i){var c=el('div','c');var th=el('button','th');th.type='button';th.title=i.p;
 if(i.t){var im=el('img');im.src=url(i.t);im.alt='';im.loading='lazy';th.appendChild(im)}
 else if(i.k==='img'){var im2=el('img');im2.src=url(i.p);im2.alt='';im2.loading='lazy';th.appendChild(im2)}
 else if(i.x){th.appendChild(el('pre','',i.x))}else th.appendChild(el('span','ic',ICON[i.k]));
 if(i.k==='vid'){th.appendChild(el('span','play','▶'));if(i.d)th.appendChild(el('span','tag',dur(i.d)))}
 if(i.k==='pdf'&&i.n)th.appendChild(el('span','tag',D.w.pages.replace('{n}',i.n)));
 th.onclick=function(){if(i.k==='img'||i.k==='vid')show(view.indexOf(i));else location.href=url(i.p)};
 c.appendChild(th);var inn=el('div','in');inn.appendChild(el('span','nm',i.p.split('/').pop()));
 if(i.s)inn.appendChild(el('span','sz',size(i.s)));
 if(i.k==='aud'){var a=el('audio');a.controls=true;a.preload='none';a.src=url(i.p);inn.appendChild(a)}
 var acts=el('div','acts');if(i.k!=='img'&&i.k!=='vid'&&i.k!=='aud'){var o=el('a','btn ghost',D.w.open);o.href=url(i.p);acts.appendChild(o)}
 var d=el('a','btn ghost',D.w.dl);d.href=url(i.p);d.setAttribute('download',i.p.split('/').pop());acts.appendChild(d);inn.appendChild(acts);c.appendChild(inn);return c}
function draw(){var f=q.value.trim().toLowerCase();var m=$('main');m.textContent='';var groups={},order=[];
 D.items.forEach(function(i){if(f&&i.p.toLowerCase().indexOf(f)<0)return;var dir=i.p.indexOf('/')>=0?i.p.slice(0,i.p.lastIndexOf('/')):'';if(!groups[dir]){groups[dir]=[];order.push(dir)}groups[dir].push(i)});
 var n=0;order.sort().forEach(function(dir){if(order.length>1||dir)m.appendChild(el('h2','',dir||D.w.top));var g=el('div','g');groups[dir].forEach(function(i){g.appendChild(card(i));n++});m.appendChild(g)});
 $('.count').textContent=D.w.files.replace('{n}',n);if(!n)m.appendChild(el('p','none',D.w.none))}
q.oninput=draw;draw();
var lb=$('.lb'),at=-1;
function show(k){if(k<0||k>=view.length)return;at=k;var i=view[k],st=$('.st',lb);st.textContent='';
 if(i.k==='img'){var im=el('img');im.src=url(i.p);im.alt=i.p;st.appendChild(im)}else{var v=el('video');v.src=url(i.p);v.controls=true;v.autoplay=true;v.playsInline=true;st.appendChild(v)}
 var cap=$('.cap',lb);cap.textContent=i.p.split('/').pop()+' · '+(k+1)+' / '+view.length+' · ';var a=el('a','',D.w.dl);a.href=url(i.p);a.setAttribute('download','');cap.appendChild(a);lb.classList.add('on')}
function hide(){lb.classList.remove('on');$('.st',lb).textContent='';at=-1}
// The phone's Back (button or swipe) closes the viewer instead of leaving the site
var opn=show;show=function(k){var was=at>=0;opn(k);if(!was&&at>=0)try{history.pushState({lb:1},'')}catch(e){}};
var close=function(){if(at<0)return;if(history.state&&history.state.lb)history.back();else hide()};
addEventListener('popstate',function(){if(at>=0)hide()});
$('.x',lb).onclick=close;$('.pv',lb).onclick=function(){show(at-1)};$('.nx',lb).onclick=function(){show(at+1)};
lb.onclick=function(e){if(e.target===lb)close()};
document.onkeydown=function(e){if(at<0)return;if(e.key==='Escape')close();if(e.key==='ArrowLeft')show(at-1);if(e.key==='ArrowRight')show(at+1)};
var sx=null;lb.addEventListener('touchstart',function(e){sx=e.touches[0].clientX},{passive:true});
lb.addEventListener('touchend',function(e){if(sx==null)return;var dx=e.changedTouches[0].clientX-sx;sx=null;if(Math.abs(dx)>50)show(at+(dx<0?1:-1))});
})();
</script></body></html>`;
  }
  // ---- Small pictures for the made page: photos, a frame of each video, a PDF's first page; first lines of texts ----
  const THUMB = 1200; // sharp on 3x phone screens (a card is about 400 CSS px wide)
  const jpeg = (c) => new Promise((r) => c.toBlob(r, 'image/jpeg', 0.86));
  function fit(w, h) { const k = Math.min(1, THUMB / Math.max(w, h)); return [Math.max(1, Math.round(w * k)), Math.max(1, Math.round(h * k))]; }
  async function picThumb(f) {
    const bmp = await createImageBitmap(f);
    const [w, h] = fit(bmp.width, bmp.height);
    const c = Object.assign(document.createElement('canvas'), { width: w, height: h });
    c.getContext('2d').drawImage(bmp, 0, 0, w, h);
    bmp.close?.();
    return { blob: await jpeg(c) };
  }
  function vidThumb(f) {
    return new Promise((resolve) => {
      const v = document.createElement('video');
      const src = URL.createObjectURL(f);
      let done = false;
      const end = (r) => { if (done) return; done = true; clearTimeout(timer); URL.revokeObjectURL(src); v.removeAttribute('src'); v.load(); resolve(r); };
      const timer = setTimeout(() => end(null), 10000);
      v.muted = true; v.playsInline = true; v.preload = 'auto';
      v.onloadedmetadata = () => { v.currentTime = Math.min(1, (v.duration || 2) / 3); };
      v.onseeked = async () => {
        try {
          const [w, h] = fit(v.videoWidth, v.videoHeight);
          const c = Object.assign(document.createElement('canvas'), { width: w, height: h });
          c.getContext('2d').drawImage(v, 0, 0, w, h);
          end({ blob: await jpeg(c), d: v.duration });
        } catch { end(null); }
      };
      v.onerror = () => end(null);
      v.src = src;
    });
  }
  let pdfjs = null;
  const loadPdfJs = () => (pdfjs ||= loadScript('/pdfjs/pdf.min.js?v=3.11.174').then(() => {
    window.pdfjsLib.GlobalWorkerOptions.workerSrc = '/pdfjs/pdf.worker.min.js?v=3.11.174';
    return window.pdfjsLib;
  }).catch((err) => { pdfjs = null; throw err; }));
  async function pdfThumb(f) {
    const lib = await loadPdfJs();
    const doc = await lib.getDocument({ data: new Uint8Array(await f.arrayBuffer()) }).promise;
    try {
      const page = await doc.getPage(1);
      const v1 = page.getViewport({ scale: 1 });
      const vp = page.getViewport({ scale: THUMB / Math.max(v1.width, v1.height) });
      const c = Object.assign(document.createElement('canvas'), { width: Math.ceil(vp.width), height: Math.ceil(vp.height) });
      const g = c.getContext('2d');
      g.fillStyle = '#fff';
      g.fillRect(0, 0, c.width, c.height);
      await page.render({ canvasContext: g, viewport: vp }).promise;
      return { blob: await jpeg(c), n: doc.numPages };
    } finally { doc.destroy(); }
  }
  // The list for the made page, and the small pictures to add to the site (in "_previews/")
  async function previews(out, onStep) {
    const items = [];
    const add = [];
    let i = 0;
    for (const x of out) {
      onStep?.(++i, out.length);
      const it = { p: x.p, s: x.f.size, k: KIND(x.p) };
      try {
        let r = null;
        if (it.k === 'img' && !/\.svg$/i.test(x.p) && x.f.size > 150 * 1024) r = await picThumb(x.f);
        else if (it.k === 'vid') r = await vidThumb(x.f);
        else if (it.k === 'pdf') r = await pdfThumb(x.f);
        else if (it.k === 'txt' && x.f.size) it.x = (await x.f.slice(0, 1200).text()).slice(0, 600);
        if (r?.blob) {
          it.t = `_previews/${add.length + 1}.jpg`;
          add.push({ p: it.t, f: new File([r.blob], `${add.length + 1}.jpg`, { type: 'image/jpeg' }) });
        }
        if (r?.d) it.d = Math.round(r.d);
        if (r?.n) it.n = r.n;
      } catch {}
      items.push(it);
    }
    return { items, add };
  }
  // The files picked (a folder or loose files) -> { name, files: [{ p, f }], made }, or an error text
  async function prepare(list, opts = {}) {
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
    let page = null;
    if (!out.some((x) => x.p === 'index.html' || x.p === 'index.htm')) {
      // iPhone photos (HEIC) become JPG, so every browser shows them
      if (out.some((x) => /\.(heic|heif)$/i.test(x.p))) {
        for (const x of out) {
          if (!/\.(heic|heif)$/i.test(x.p)) continue;
          try {
            const [jpg] = await convertHeic([x.f], 'web');
            if (jpg && jpg !== x.f) { x.f = jpg; x.p = x.p.replace(/\.(heic|heif)$/i, '.jpg'); }
          } catch {}
        }
      }
      if (opts.title) name = opts.title;
      const pv = await previews(out, opts.onStep);
      let zip = '';
      const total = out.reduce((n, x) => n + x.f.size, 0);
      if (out.length > 1 && total <= ZIP_MAX) {
        try {
          await loadMore();
          const blob = await window.More.makeZip(out.map((x) => ({ name: x.p, blob: x.f })));
          zip = `${name.replace(/[\\/:*?"<>|]+/g, ' ').trim() || 'files'}.zip`;
          pv.add.push({ p: zip, f: new File([blob], zip, { type: 'application/zip' }) });
        } catch { zip = ''; }
      }
      page = { paths: out.map((x) => x.p), items: pv.items, zip };
      const html = makeIndex(name, page.paths, { items: pv.items, desc: opts.desc || '', zip });
      out.push(...pv.add);
      out.unshift({ p: 'index.html', f: new File([html], 'index.html', { type: 'text/html' }) });
      made = true;
    }
    const size = out.reduce((s, x) => s + x.f.size, 0);
    if (size > MAX) return t('Too large: a website can hold up to {size}.', { size: formatSize(MAX) });
    // Pages with a password box are refused by the server: say so before uploading
    for (const x of out) {
      if (/\.html?$/i.test(x.p) && x.f.size < 4 * 1048576 && /type\s*=\s*["']?password/i.test(await x.f.text())) return t('{name} asks for a password. Websites made here can\'t have password boxes.', { name: x.p });
    }
    return { name, files: out, made, size, page };
  }
  // A made page with the title and words typed in the box (the previews stay as they are)
  function retitle(site, title, desc) {
    if (!site.made || !site.page) return site;
    const name = (title || '').trim().slice(0, 120) || site.name;
    const html = new File([makeIndex(name, site.page.paths, { items: site.page.items, desc: (desc || '').trim().slice(0, 600), zip: site.page.zip })], 'index.html', { type: 'text/html' });
    const files = site.files.map((x) => (x.p === 'index.html' ? { p: 'index.html', f: html } : x));
    return { ...site, files, size: files.reduce((n, x) => n + x.f.size, 0) };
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
    state.textContent = t('Getting the files ready…');
    const site = await prepare(list, { onStep: (i, n) => { state.textContent = t('Making previews… {i} of {n}', { i, n }); } });
    if (typeof site === 'string') { updating = null; state.textContent = site; return; }
    if (updating) {
      const old = updating;
      updating = null;
      state.textContent = t('Uploading the new version…');
      try {
        await publish(retitle(site, $('#st-name', dlg).value, $('#st-desc', dlg).value), 7, old);
        state.textContent = '✓ ' + t('Updated: the same link shows the new version.');
        render();
      } catch (err) { state.textContent = err.message; }
      return;
    }
    chosen = site;
    $('.st-info', dlg).textContent = `${site.name} · ${t('{n} files', { n: site.files.length })} · ${formatSize(site.size)}${site.made ? ' · ' + t('No index.html: a page listing the files is made for it.') : ''}`;
    $('.st-page', dlg).hidden = !site.made;
    if (site.made && !$('#st-name', dlg).value) $('#st-name', dlg).value = site.name;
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
        <div class="st-page" hidden>
          <label class="small" for="st-name">${esc(t('Page title'))}</label><input id="st-name" maxlength="120">
          <label class="small" for="st-desc">${esc(t('A few words at the top (optional)'))}</label><textarea id="st-desc" rows="2" maxlength="600"></textarea>
        </div>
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
          made = await publish(retitle(chosen, $('#st-name', dlg).value, $('#st-desc', dlg).value), Number($('#st-days', dlg).value));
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
        $('#st-name', dlg).value = $('#st-desc', dlg).value = '';
        $('.st-page', dlg).hidden = true;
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
  window.Site = { open, prepare, retitle, bundle, publish, makeIndex, list: load };
})();
