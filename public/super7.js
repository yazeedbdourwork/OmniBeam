// OmniBeam: Photos on a map (2026-12-17), loaded by app.js / ftools.js the first time it is used.
// File tools > Photos > Photos on a map (choose photos or a folder) and the Gallery's "Photos on a map" button
// (received photos) show where each photo was taken, as round pictures on an OpenStreetMap map. Photos close
// together are one pin with a number; tap it for its photos, tap a photo to see it big.
// The place is read on this device from the photo's EXIF (GPS latitude / longitude, and DateTimeOriginal for the
// order): JPG, HEIC/HEIF/AVIF, WebP, PNG, TIFF and camera RAW files all keep EXIF the same way. Nothing is uploaded:
// only the map pictures come from tile.openstreetmap.org (allowed in the site's CSP img-src).
// Note: photos sent with OmniBeam lose their place by default (nogps.js, Settings > Privacy), as with WhatsApp.
// Uses app.js's helpers ($, t, toast, escapeHtml, wsSend).
'use strict';
(function () {
  const HEAD = 1024 * 1024; // EXIF is near the start of a photo
  const stat = (kind) => { try { wsSend({ type: 'stat', kind }); } catch {} };
  const isPhoto = (f) => /^image\//.test(f.type || f.mime || '') || /\.(jpe?g|heic|heif|avif|webp|png|tiff?|dng|cr2|cr3|nef|arw|raf|orf|rw2)$/i.test(f.name || '');

  // ---------- The place in a photo ----------
  // The first TIFF block after "Exif\0\0" (JPG APP1, HEIC/AVIF Exif item, WebP EXIF chunk, PNG eXIf) or at the start
  // of a TIFF / RAW file. Returns { lat, lon, at (ms or 0) } or null.
  function readTiff(b, t0) {
    const le = b[t0] === 0x49 && b[t0 + 1] === 0x49;
    if (!le && !(b[t0] === 0x4d && b[t0 + 1] === 0x4d)) return null;
    const dv = new DataView(b.buffer, b.byteOffset, b.byteLength);
    const u16 = (o) => dv.getUint16(o, le), u32 = (o) => dv.getUint32(o, le);
    if (u16(t0 + 2) !== 42) return null;
    const entries = (ifd) => {
      const out = {};
      if (ifd < 8 || t0 + ifd + 2 > b.length) return out;
      const n = u16(t0 + ifd);
      for (let k = 0; k < n && k < 400; k++) {
        const o = t0 + ifd + 2 + k * 12;
        if (o + 12 > b.length) break;
        out[u16(o)] = { type: u16(o + 2), count: u32(o + 4), at: o + 8 };
      }
      return out;
    };
    const ifd0 = entries(u32(t0 + 4));
    const rationals = (e) => {
      if (!e || (e.type !== 5 && e.type !== 10) || e.count < 1) return null;
      const off = t0 + u32(e.at);
      const out = [];
      for (let k = 0; k < Math.min(3, e.count); k++) {
        if (off + k * 8 + 8 > b.length) return null;
        const d = u32(off + k * 8 + 4);
        out.push(d ? u32(off + k * 8) / d : 0);
      }
      return out;
    };
    const ascii = (e) => {
      if (!e || e.type !== 2) return '';
      const off = e.count <= 4 ? e.at : t0 + u32(e.at);
      let s = '';
      for (let k = 0; k < e.count - 1 && off + k < b.length; k++) s += String.fromCharCode(b[off + k]);
      return s;
    };
    let at = 0;
    if (ifd0[0x8769]) {
      const ex = entries(u32(ifd0[0x8769].at));
      const m = /^(\d{4}):(\d\d):(\d\d) (\d\d):(\d\d):(\d\d)/.exec(ascii(ex[0x9003]) || ascii(ex[0x9004]) || ascii(ifd0[0x0132]));
      if (m) at = new Date(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +m[6]).getTime() || 0;
    }
    if (!ifd0[0x8825]) return null;
    const g = entries(u32(ifd0[0x8825].at));
    const la = rationals(g[2]), lo = rationals(g[4]);
    if (!la || !lo) return null;
    const ref = (e) => (e ? String.fromCharCode(b[e.at]) : '');
    let lat = la[0] + (la[1] || 0) / 60 + (la[2] || 0) / 3600;
    let lon = lo[0] + (lo[1] || 0) / 60 + (lo[2] || 0) / 3600;
    if (ref(g[1]) === 'S') lat = -lat;
    if (ref(g[3]) === 'W') lon = -lon;
    // A wiped place (nogps.js) or 0,0 is no place
    if (!Number.isFinite(lat) || !Number.isFinite(lon) || Math.abs(lat) > 90 || Math.abs(lon) > 180 || (lat === 0 && lon === 0)) return null;
    return { lat, lon, at };
  }
  async function placeOf(file) {
    try {
      const b = new Uint8Array(await file.slice(0, HEAD).arrayBuffer());
      const head = readTiff(b, 0);
      if (head) return head;
      // "Exif\0\0" then the TIFF block
      for (let i = 0; i + 14 < b.length; i++) {
        if (b[i] === 0x45 && b[i + 1] === 0x78 && b[i + 2] === 0x69 && b[i + 3] === 0x66 && b[i + 4] === 0 && b[i + 5] === 0) {
          const p = readTiff(b, i + 6);
          if (p) return p;
        }
        // PNG eXIf and WebP EXIF chunks hold the TIFF block straight away
        if ((b[i] === 0x65 && b[i + 1] === 0x58 && b[i + 2] === 0x49 && b[i + 3] === 0x66) || (b[i] === 0x45 && b[i + 1] === 0x58 && b[i + 2] === 0x49 && b[i + 3] === 0x46)) {
          const p = readTiff(b, i + 8);
          if (p) return p;
        }
      }
    } catch {}
    return null;
  }
  // [{ file, lat, lon, at }] for the photos that have a place; onStep(done, all)
  async function places(files, onStep) {
    const out = [];
    const photos = files.filter(isPhoto);
    for (let i = 0; i < photos.length; i++) {
      const p = await placeOf(photos[i]);
      if (p) out.push({ file: photos[i], ...p });
      if (onStep && (i % 10 === 9 || i === photos.length - 1)) onStep(i + 1, photos.length);
    }
    return out;
  }

  // ---------- The map ----------
  const TILE = 256;
  const TILE_URL = (z, x, y) => `https://tile.openstreetmap.org/${z}/${x}/${y}.png`;
  const project = (lat, lon, z) => {
    const s = TILE * 2 ** z;
    const sin = Math.sin((Math.max(-85, Math.min(85, lat)) * Math.PI) / 180);
    return { x: ((lon + 180) / 360) * s, y: (0.5 - Math.log((1 + sin) / (1 - sin)) / (4 * Math.PI)) * s };
  };
  const unproject = (x, y, z) => {
    const s = TILE * 2 ** z;
    const lon = (x / s) * 360 - 180;
    const n = Math.PI - (2 * Math.PI * y) / s;
    return { lat: (180 / Math.PI) * Math.atan(0.5 * (Math.exp(n) - Math.exp(-n))), lon };
  };
  const STYLE = `
.pm-dialog { width: min(1000px, 100vw); max-width: 100vw; height: min(92vh, 900px); max-height: 100vh; padding: 0; display: flex; flex-direction: column; overflow: hidden; }
.pm-dialog:not([open]) { display: none; }
.pm-head { display: flex; align-items: center; gap: 8px; padding: 10px 12px; flex-wrap: wrap; }
.pm-head h3 { margin: 0; flex: 1 1 160px; font-size: 1.05rem; }
.pm-map { position: relative; flex: 1 1 auto; min-height: 240px; overflow: hidden; background: #aad3df; touch-action: none; cursor: grab; user-select: none; }
.pm-map.drag { cursor: grabbing; }
.pm-tiles, .pm-pins { position: absolute; left: 0; top: 0; }
.pm-tiles img { position: absolute; width: 256px; height: 256px; pointer-events: none; }
.pm-pin { position: absolute; width: 52px; height: 52px; margin: -60px 0 0 -26px; padding: 0; border: 3px solid #fff; border-radius: 50%; overflow: visible; background: #5248e8; box-shadow: 0 2px 8px rgba(0,0,0,.45); cursor: pointer; }
.pm-pin img { width: 100%; height: 100%; object-fit: cover; border-radius: 50%; display: block; }
.pm-pin::after { content: ''; position: absolute; left: 50%; bottom: -9px; margin-left: -6px; border: 6px solid transparent; border-top-color: #fff; border-bottom: 0; }
.pm-pin b { position: absolute; top: -8px; right: -10px; min-width: 22px; padding: 2px 6px; border-radius: 999px; background: #e8484f; color: #fff; font-size: 12px; line-height: 16px; text-align: center; }
.pm-pin.on { border-color: #ffd23f; }
.pm-zoom { position: absolute; right: 10px; top: 10px; display: grid; gap: 6px; z-index: 2; }
.pm-zoom button { width: 40px; height: 40px; border: 0; border-radius: 10px; background: rgba(255,255,255,.92); color: #222; font-size: 22px; line-height: 1; box-shadow: 0 1px 5px rgba(0,0,0,.35); cursor: pointer; }
.pm-credit { position: absolute; right: 0; bottom: 0; padding: 2px 6px; background: rgba(255,255,255,.8); color: #333; font-size: 11px; z-index: 2; }
.pm-credit a { color: #333; }
.pm-strip { display: flex; gap: 8px; padding: 8px 10px; overflow-x: auto; min-height: 0; }
.pm-strip:empty { display: none; }
.pm-strip button { flex: none; width: 84px; height: 84px; padding: 0; border: 0; border-radius: 10px; overflow: hidden; background: rgba(128,128,128,.25); cursor: pointer; }
.pm-strip img { width: 100%; height: 100%; object-fit: cover; display: block; }
.pm-big { position: absolute; left: 0; right: 0; top: 0; bottom: 0; z-index: 3; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 8px; padding: 12px; background: rgba(0,0,0,.88); color: #fff; }
.pm-big[hidden] { display: none; }
.pm-big img { max-width: 100%; max-height: calc(100% - 90px); object-fit: contain; }
.pm-big p { margin: 0; text-align: center; font-size: 0.9rem; }
.pm-big a { color: #c9c4ff; }
.pm-big .row { display: flex; gap: 8px; }`;
  let dlg = null;
  let map = null;
  const thumbs = new Map(); // File -> Promise<object URL of a small picture>
  function thumbOf(file) {
    if (!thumbs.has(file)) {
      thumbs.set(file, (async () => {
        let src = file;
        if (window.RawPreview?.isRaw(file.name)) src = (await window.RawPreview.jpeg(file)) || file;
        const bmp = await createImageBitmap(src, { resizeWidth: 160, resizeQuality: 'medium' }).catch(() => createImageBitmap(src));
        const k = Math.min(1, 160 / Math.max(bmp.width, bmp.height));
        const c = Object.assign(document.createElement('canvas'), { width: Math.max(1, Math.round(bmp.width * k)), height: Math.max(1, Math.round(bmp.height * k)) });
        c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height);
        bmp.close?.();
        const blob = await new Promise((r) => c.toBlob(r, 'image/jpeg', 0.8));
        return blob ? URL.createObjectURL(blob) : '';
      })().catch(() => ''));
    }
    return thumbs.get(file);
  }
  function dialog() {
    if (dlg) return dlg;
    const s = document.createElement('style');
    s.textContent = STYLE;
    document.head.appendChild(s);
    dlg = document.createElement('dialog');
    dlg.id = 'dlg-photomap';
    dlg.className = 'pm-dialog';
    dlg.setAttribute('aria-labelledby', 'pm-title');
    dlg.innerHTML = `<div class="pm-head"><h3 id="pm-title"></h3><span class="muted small pm-count"></span><button type="button" class="btn ghost small" data-pm="close"></button></div>
      <div class="pm-map"><div class="pm-tiles"></div><div class="pm-pins"></div>
        <div class="pm-zoom"><button type="button" data-pm="in">+</button><button type="button" data-pm="out">−</button></div>
        <div class="pm-credit">© <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer">OpenStreetMap</a></div>
        <div class="pm-big" hidden><img alt=""><p class="pm-big-text"></p><div class="row"><button type="button" class="btn ghost small" data-pm="prev"></button><button type="button" class="btn ghost small" data-pm="big-close"></button><button type="button" class="btn ghost small" data-pm="next"></button></div></div></div>
      <div class="pm-strip" role="list"></div>`;
    $('#pm-title', dlg).textContent = '🗺️ ' + t('Photos on a map');
    $('[data-pm=close]', dlg).textContent = t('Close');
    $('[data-pm=big-close]', dlg).textContent = t('Close');
    $('[data-pm=prev]', dlg).textContent = t('Previous');
    $('[data-pm=next]', dlg).textContent = t('Next');
    $('[data-pm=in]', dlg).setAttribute('aria-label', t('Zoom in'));
    $('[data-pm=out]', dlg).setAttribute('aria-label', t('Zoom out'));
    dlg.addEventListener('click', (e) => {
      const b = e.target.closest('[data-pm]');
      if (!b) return;
      const k = b.dataset.pm;
      if (k === 'close') dlg.close();
      else if (k === 'in') map?.zoomBy(1);
      else if (k === 'out') map?.zoomBy(-1);
      else if (k === 'big-close') $('.pm-big', dlg).hidden = true;
      else if (k === 'prev') map?.showBig(-1);
      else if (k === 'next') map?.showBig(1);
    });
    dlg.addEventListener('close', () => { map?.stop(); map = null; });
    document.body.appendChild(dlg);
    return dlg;
  }
  // The map in the dialog for points [{ file, lat, lon, at }]
  function makeMap(points) {
    const box = $('.pm-map', dlg);
    const tilesEl = $('.pm-tiles', dlg), pinsEl = $('.pm-pins', dlg), strip = $('.pm-strip', dlg);
    let z = 2, cx = 0, cy = 0; // the world pixel at the middle of the box, at zoom z
    let raf = 0;
    let picked = null; // the photos of the pin tapped
    let bigAt = 0;
    const W = () => box.clientWidth || 600, H = () => box.clientHeight || 400;
    function fit() {
      const lats = points.map((p) => p.lat), lons = points.map((p) => p.lon);
      const n = Math.max(...lats), s = Math.min(...lats), e = Math.max(...lons), w = Math.min(...lons);
      z = 16;
      while (z > 1) {
        const a = project(n, w, z), b = project(s, e, z);
        if (b.x - a.x < W() - 120 && b.y - a.y < H() - 140) break;
        z--;
      }
      const c = project((n + s) / 2, (e + w) / 2, z);
      cx = c.x; cy = c.y;
      if (points.length === 1) z = Math.min(z, 15);
    }
    function draw() {
      raf = 0;
      const w = W(), h = H();
      const n = 2 ** z;
      const x0 = cx - w / 2, y0 = cy - h / 2;
      const html = [];
      for (let ty = Math.floor(y0 / TILE); ty <= Math.floor((y0 + h) / TILE); ty++) {
        if (ty < 0 || ty >= n) continue;
        for (let tx = Math.floor(x0 / TILE); tx <= Math.floor((x0 + w) / TILE); tx++) {
          html.push(`<img alt="" src="${TILE_URL(z, ((tx % n) + n) % n, ty)}" style="left:${Math.round(tx * TILE - x0)}px;top:${Math.round(ty * TILE - y0)}px">`);
        }
      }
      tilesEl.innerHTML = html.join('');
      // Pins: photos within 64 pixels of each other are one pin
      const groups = new Map();
      for (const p of points) {
        const q = project(p.lat, p.lon, z);
        const key = `${Math.floor(q.x / 64)}:${Math.floor(q.y / 64)}`;
        const g = groups.get(key) || { x: 0, y: 0, list: [] };
        g.x += q.x; g.y += q.y; g.list.push(p);
        groups.set(key, g);
      }
      pinsEl.innerHTML = '';
      for (const g of groups.values()) {
        const x = g.x / g.list.length - x0, y = g.y / g.list.length - y0;
        if (x < -60 || y < -10 || x > w + 60 || y > h + 70) continue;
        const pin = document.createElement('button');
        pin.type = 'button';
        pin.className = 'pm-pin' + (picked && g.list.includes(picked[0]) ? ' on' : '');
        pin.style.left = `${Math.round(x)}px`;
        pin.style.top = `${Math.round(y)}px`;
        pin.setAttribute('aria-label', g.list.length > 1 ? t('{n} photos here', { n: g.list.length }) : g.list[0].file.name);
        if (g.list.length > 1) pin.innerHTML = `<b>${g.list.length}</b>`;
        thumbOf(g.list[0].file).then((u) => { if (u && pin.isConnected) { const img = new Image(); img.alt = ''; img.src = u; pin.prepend(img); } });
        pin.onclick = (e) => { e.stopPropagation(); pick(g.list); };
        pinsEl.appendChild(pin);
      }
    }
    const redraw = () => { if (!raf) raf = requestAnimationFrame(draw); };
    function pick(list) {
      picked = list.slice().sort((a, b) => (a.at || 0) - (b.at || 0));
      strip.innerHTML = '';
      picked.slice(0, 200).forEach((p, i) => {
        const b = document.createElement('button');
        b.type = 'button';
        b.setAttribute('role', 'listitem');
        b.setAttribute('aria-label', p.file.name);
        thumbOf(p.file).then((u) => { if (u) { const img = new Image(); img.alt = ''; img.src = u; b.appendChild(img); } });
        b.onclick = () => { bigAt = i; showBig(0); };
        strip.appendChild(b);
      });
      redraw();
      if (picked.length === 1) { bigAt = 0; showBig(0); }
    }
    let bigUrl = '';
    async function showBig(d) {
      if (!picked) return;
      bigAt = Math.max(0, Math.min(picked.length - 1, bigAt + d));
      const p = picked[bigAt];
      const big = $('.pm-big', dlg);
      big.hidden = false;
      $('[data-pm=prev]', big).disabled = bigAt === 0;
      $('[data-pm=next]', big).disabled = bigAt >= picked.length - 1;
      let src = p.file;
      if (window.RawPreview?.isRaw(p.file.name)) src = (await window.RawPreview.jpeg(p.file).catch(() => null)) || p.file;
      if (bigUrl) URL.revokeObjectURL(bigUrl);
      bigUrl = URL.createObjectURL(src);
      $('img', big).src = bigUrl;
      const when = p.at ? new Date(p.at).toLocaleString(document.documentElement.lang || undefined, { dateStyle: 'medium', timeStyle: 'short' }) : '';
      const text = $('.pm-big-text', big);
      text.textContent = [p.file.name, when].filter(Boolean).join(' · ') + ' · ';
      const a = Object.assign(document.createElement('a'), { href: `https://www.openstreetmap.org/?mlat=${p.lat.toFixed(6)}&mlon=${p.lon.toFixed(6)}#map=17/${p.lat.toFixed(6)}/${p.lon.toFixed(6)}`, target: '_blank', rel: 'noopener noreferrer' });
      a.textContent = t('Open this place in a maps app');
      text.appendChild(a);
    }
    function zoomBy(d, px = W() / 2, py = H() / 2) {
      const nz = Math.max(1, Math.min(18, z + d));
      if (nz === z) return;
      // keep the point under the finger / mouse where it is
      const at = unproject(cx - W() / 2 + px, cy - H() / 2 + py, z);
      const q = project(at.lat, at.lon, nz);
      z = nz;
      cx = q.x + W() / 2 - px;
      cy = q.y + H() / 2 - py;
      redraw();
    }
    // Moving with a finger or the mouse; two fingers to zoom; the mouse wheel to zoom
    const pointers = new Map();
    let pinch = 0;
    let moved = 0;
    box.onpointerdown = (e) => {
      if (e.target.closest('.pm-zoom, .pm-big, .pm-credit, .pm-pin')) return;
      box.setPointerCapture?.(e.pointerId);
      pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (pointers.size === 2) { const [a, b] = [...pointers.values()]; pinch = Math.hypot(a.x - b.x, a.y - b.y); }
      moved = 0;
      box.classList.add('drag');
    };
    box.onpointermove = (e) => {
      const was = pointers.get(e.pointerId);
      if (!was) return;
      const now = { x: e.clientX, y: e.clientY };
      pointers.set(e.pointerId, now);
      if (pointers.size === 2) {
        const [a, b] = [...pointers.values()];
        const dist = Math.hypot(a.x - b.x, a.y - b.y);
        if (pinch && (dist / pinch > 1.6 || dist / pinch < 0.62)) {
          const r = box.getBoundingClientRect();
          zoomBy(dist > pinch ? 1 : -1, (a.x + b.x) / 2 - r.left, (a.y + b.y) / 2 - r.top);
          pinch = dist;
        }
        return;
      }
      cx -= now.x - was.x;
      cy -= now.y - was.y;
      moved += Math.abs(now.x - was.x) + Math.abs(now.y - was.y);
      redraw();
    };
    box.onpointerup = box.onpointercancel = (e) => {
      pointers.delete(e.pointerId);
      if (pointers.size < 2) pinch = 0;
      if (!pointers.size) box.classList.remove('drag');
    };
    let wheelAt = 0;
    box.onwheel = (e) => {
      e.preventDefault();
      if (Date.now() - wheelAt < 250) return;
      wheelAt = Date.now();
      const r = box.getBoundingClientRect();
      zoomBy(e.deltaY < 0 ? 1 : -1, e.clientX - r.left, e.clientY - r.top);
    };
    box.ondblclick = (e) => { if (!e.target.closest('.pm-zoom, .pm-big, .pm-pin')) { const r = box.getBoundingClientRect(); zoomBy(1, e.clientX - r.left, e.clientY - r.top); } };
    const ro = typeof ResizeObserver === 'function' ? new ResizeObserver(redraw) : null;
    ro?.observe(box);
    fit();
    draw();
    return {
      zoomBy, showBig, pick, redraw,
      get z() { return z; },
      stop() { ro?.disconnect(); if (bigUrl) URL.revokeObjectURL(bigUrl); strip.innerHTML = ''; pinsEl.innerHTML = ''; tilesEl.innerHTML = ''; $('.pm-big', dlg).hidden = true; },
    };
  }
  // Opens the map with these files (the photos without a place are left out). Returns how many have a place.
  async function open(files, opts = {}) {
    if (window.RawPreview == null && files.some((f) => /\.(dng|cr2|cr3|nef|arw|raf|orf|rw2)$/i.test(f.name || ''))) await loadScript('/raw.js?v=1').catch(() => {});
    const points = opts.points || (await places(files, opts.onStep));
    if (!points.length) {
      toast(t('None of these photos has its place saved. Phones save it only when the camera may use the location, and many apps take it out when sending (OmniBeam too, unless you turn that off in Settings > Privacy).'), 9000);
      return 0;
    }
    const d = dialog();
    $('.pm-count', d).textContent = t('{n} of {m} photos have a place', { n: points.length, m: opts.total || files.filter(isPhoto).length });
    if (!d.open) d.showModal();
    map?.stop();
    map = makeMap(points);
    stat('photomap');
    return points.length;
  }

  // ---------- File tools tab ----------
  let api = null;
  const panes = {};
  function mountMap(pane) {
    let files = [];
    pane.innerHTML = `<p class="muted small" data-k="pm-about"></p>
      <p class="small pm-sum" role="status"></p>
      <div class="row"><button type="button" class="btn ghost" data-s7="pick"></button><button type="button" class="btn ghost" data-s7="folder"></button><button type="button" class="btn" data-s7="show"></button></div>`;
    $('[data-k=pm-about]', pane).textContent = t('See where your photos were taken, on a map. Choose photos or a whole folder: the places are read on this device, and only the map pictures come from OpenStreetMap.');
    $('[data-s7=pick]', pane).textContent = t('Choose photos');
    $('[data-s7=folder]', pane).textContent = t('Choose a folder');
    $('[data-s7=show]', pane).textContent = t('Show on the map');
    const folderOk = 'webkitdirectory' in document.createElement('input') && !(typeof isIOS !== 'undefined' && isIOS);
    $('[data-s7=folder]', pane).hidden = !folderOk;
    let points = [];
    const paint = () => { $('[data-s7=show]', pane).disabled = !points.length || api.busy(); };
    const read = async (fs) => {
      files = fs.filter(isPhoto).slice(0, 5000);
      points = [];
      const sum = $('.pm-sum', pane);
      if (!files.length) { sum.textContent = t('Choose photos'); paint(); return; }
      api.setBusy(true);
      try {
        if (window.RawPreview == null) await loadScript('/raw.js?v=1').catch(() => {});
        points = await places(files, (i, n) => { sum.textContent = t('Reading the places… {i} of {n}', { i, n }); });
        sum.textContent = t('{n} of {m} photos have a place', { n: points.length, m: files.length });
        if (!points.length) api.say(t('None of these photos has its place saved. Phones save it only when the camera may use the location, and many apps take it out when sending (OmniBeam too, unless you turn that off in Settings > Privacy).'));
        else { api.say(''); open(files, { points, total: files.length }); }
      } finally { api.setBusy(false); }
    };
    pane.addEventListener('click', (e) => {
      const b = e.target.closest('button[data-s7]');
      if (!b) return;
      if (b.dataset.s7 === 'pick') api.pick('image/*,.heic,.heif,.dng,.cr2,.cr3,.nef,.arw,.raf,.orf,.rw2', read);
      else if (b.dataset.s7 === 'folder') {
        const input = Object.assign(document.createElement('input'), { type: 'file', webkitdirectory: true });
        input.onchange = () => { read([...input.files]); input.remove(); };
        input.click();
      } else if (b.dataset.s7 === 'show' && points.length) open(files, { points, total: files.length });
    });
    return { paint, set: read };
  }
  const MOUNTS = { map: mountMap };
  function mount(name, pane, a) {
    api = a;
    if (panes[name] || !MOUNTS[name]) return panes[name];
    panes[name] = MOUNTS[name](pane);
    panes[name].paint();
    return panes[name];
  }
  const paint = () => { for (const p of Object.values(panes)) p.paint(); };
  window.Super7 = { mount, paint, panes, open, places, placeOf, readTiff, project, unproject };
})();
