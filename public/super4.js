// OmniBeam: five of the 2026-12-15 upgrades, loaded by ftools.js / app.js the first time one is used.
//   - Open RAR, 7z and TAR files (Arc): libarchive (BSD) built for the browser by libarchive.js (MIT, public/arc/,
//     about 1 MB, loaded only then) reads the archive in a worker on this device. ZIP files are still opened by
//     File tools itself (ftools.js unzipFile) without it. Locked archives ask for their password.
//   - Split a video for Status or Stories (splitVideo): a long video cut into parts of 15, 30, 60 or 90 seconds,
//     one after the other, each its own MP4 (Mediabunny, like Trim a video), ready for WhatsApp Status, Instagram
//     or TikTok.
//   - Find duplicate and look-alike photos (Dupes): each photo's "difference hash" (a 9×8 grey picture: is each
//     point brighter than the next one) and how sharp it is (the spread of its edges); the same file twice, or
//     photos that look almost the same, are put together and the sharpest, biggest one is kept. Blurry photos are
//     listed too. On a computer with a chosen folder, the extra copies can be moved into a folder inside it.
//   - Passport and ID photo (Passport): the face is found (super3.js, RetinaFace), the photo cut to the country's
//     size with the head at the right height, the background made white (File tools' Remove the background model)
//     and a 10 × 15 cm (4 × 6 in) sheet of copies to print made too.
//   - Camera translate (CamTr, ⋯ menu): point the camera at a sign, a menu or a page; the words are read on this
//     device (ocr.js, Tesseract) and translated on it (ai.js: the browser's own translator, or M2M-100 on a
//     computer), then written over the picture where they were.
// Nothing is uploaded: all of this runs on the device. It uses app.js's helpers ($, t, toast, loadScript,
// escapeHtml, formatSize, wsSend, isPhone, IS_TV…) directly.
'use strict';
(function () {
  const ARC = '/arc/libarchive.mjs?v=2.0.2';
  const ARC_WORKER = '/arc/worker-bundle.js?v=2.0.2';
  const MEDIABUNNY = '/mediabunny.js?v=1.63.0-4';
  const mine = (msg) => Object.assign(new Error(msg), { mine: 1 });
  const stat = (kind, n) => { try { wsSend({ type: 'stat', kind, ...(n ? { n } : {}) }); } catch {} };
  const baseName = (name) => String(name || 'file').split('/').pop().replace(/\.[^./]*$/, '') || 'file';
  const size = (n) => (typeof formatSize === 'function' ? formatSize(n) : `${Math.round(n / 1024)} KB`);
  const esc = (s) => escapeHtml(String(s));
  const canvasOf = (w, h) => Object.assign(document.createElement('canvas'), { width: w, height: h });
  const ctxOf = (c) => c.getContext('2d', { willReadFrequently: true });
  const toBlob = (c, type = 'image/jpeg', q = 0.92) => new Promise((r) => c.toBlob(r, type, q));
  const TYPES = { jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', gif: 'image/gif', webp: 'image/webp', heic: 'image/heic', avif: 'image/avif',
    mp4: 'video/mp4', mov: 'video/quicktime', m4v: 'video/x-m4v', webm: 'video/webm', mp3: 'audio/mpeg', m4a: 'audio/mp4', wav: 'audio/wav',
    pdf: 'application/pdf', txt: 'text/plain', csv: 'text/csv', json: 'application/json', zip: 'application/zip', html: 'text/html', epub: 'application/epub+zip',
    docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' };
  const typeByName = (n) => TYPES[(/\.(\w+)$/.exec(n) || [])[1]?.toLowerCase()] || '';

  // ======================= Open RAR, 7z and TAR files =======================
  const ARC_MAX_FILES = 1000;
  // The whole archive is read into the worker's memory, and what comes out too
  const arcMax = () => (typeof isPhone !== 'undefined' && isPhone ? 300 : 1000) * 1024 * 1024;
  // What a file is, from its first bytes: ZIP stays with File tools; the others need libarchive
  async function arcKind(file) {
    const b = new Uint8Array(await file.slice(0, 262).arrayBuffer());
    const is = (sig, at = 0) => sig.every((x, i) => b[at + i] === x);
    if (is([0x50, 0x4b, 0x03, 0x04]) || is([0x50, 0x4b, 0x05, 0x06])) return 'zip';
    if (is([0x52, 0x61, 0x72, 0x21, 0x1a, 0x07])) return 'rar';
    if (is([0x37, 0x7a, 0xbc, 0xaf, 0x27, 0x1c])) return '7z';
    if (is([0x1f, 0x8b])) return 'gz';
    if (is([0x42, 0x5a, 0x68])) return 'bz2';
    if (is([0xfd, 0x37, 0x7a, 0x58, 0x5a, 0x00])) return 'xz';
    if (b.length >= 262 && is([0x75, 0x73, 0x74, 0x61, 0x72], 257)) return 'tar';
    if (/\.(rar|7z|tar|tgz|tbz2?|txz|gz|bz2|xz|cab|iso|lzh|lha|arj|cpio)$/i.test(file.name)) return 'other';
    return '';
  }
  let arcLib = null;
  function arcReady() {
    if (!arcLib) {
      arcLib = import(ARC).then((m) => {
        if (typeof WebAssembly !== 'object' || typeof Worker !== 'function') throw mine(t('This browser can\'t open this kind of file. Chrome, Edge, Firefox and Safari can.'));
        m.Archive.init({ workerUrl: new URL(ARC_WORKER, location.origin).href });
        return m.Archive;
      });
      arcLib.catch(() => { arcLib = null; });
    }
    return arcLib;
  }
  // { kind, list: [{ path, name, size }], files(onStep) -> File[], close() }. A locked one: err.locked = true (not opened)
  async function openArchive(file) {
    if (file.size > arcMax()) throw mine(t('This file is too big to open here (up to {size}).', { size: size(arcMax()) }));
    const kind = await arcKind(file);
    const Archive = await arcReady();
    let a;
    try { a = await Archive.open(file); } catch (err) {
      console.warn('Archive', err);
      throw mine(t('{name} could not be opened. It may be damaged, or packed in a way this can\'t read.', { name: file.name }));
    }
    const close = () => { try { a.close(); } catch {} };
    try {
      // The browser's libarchive can't take out locked 7z or RAR files (only locked ZIPs, which File tools opens itself)
      const locked = await a.hasEncryptedData().catch(() => null);
      if (locked) throw Object.assign(mine(t('{name} is locked with a password. Open it with a ZIP app on your computer.', { name: file.name })), { locked: true });
      const all = await a.getFilesArray();
      const list = all.map((x) => ({ path: (x.path || '') + (x.file?.name || ''), name: x.file?.name || 'file', size: x.file?.size || 0, entry: x.file }))
        .filter((x) => !/(^|\/)__MACOSX\//.test(x.path) && !/(^|\/)\.DS_Store$/.test(x.path));
      if (!list.length) throw mine(t('This archive is empty.'));
      if (list.length > ARC_MAX_FILES) throw mine(t('This archive has {n} files. Up to {max} can be opened here.', { n: list.length, max: ARC_MAX_FILES }));
      return {
        kind, list, close,
        async files(onStep = () => {}) {
          onStep(0, list.length);
          let tree;
          try { tree = await a.extractFiles(); } catch (err) {
            console.warn('Archive extract', err);
            throw mine(t('{name} could not be opened. It may be damaged, or packed in a way this can\'t read.', { name: file.name }));
          }
          const out = [];
          const used = new Set();
          const walk = (obj, dir) => {
            for (const [k, v] of Object.entries(obj || {})) {
              if (v instanceof File || v instanceof Blob) {
                const p = dir + k;
                if (/(^|\/)__MACOSX\//.test(p) || /(^|\/)\.DS_Store$/.test(p)) continue;
                let name = k;
                for (let n = 2; used.has(name.toLowerCase()); n++) name = k.replace(/(\.[^.]*)?$/, ` (${n})$1`);
                used.add(name.toLowerCase());
                const f = new File([v], name, { type: typeByName(name), lastModified: v.lastModified || Date.now() });
                f.note = (dir ? dir.replace(/\/$/, '') + ' · ' : '') + size(f.size);
                out.push(f);
                onStep(out.length, list.length);
              } else if (v && typeof v === 'object') walk(v, dir + k + '/');
            }
          };
          walk(tree, '');
          return out;
        },
      };
    } catch (err) { close(); throw err; }
  }

  // ======================= Split a video into Status / Story parts =======================
  // A part shorter than this at the end is joined to the one before (no 2-second last part)
  const SPLIT_MIN_LAST = 3;
  async function splitVideo(file, secs, onStep = () => {}, stopped = () => false) {
    await loadScript(MEDIABUNNY);
    const M = window.Mediabunny;
    if (!M || !window.VideoEncoder) throw mine(t('This browser can\'t cut videos. Chrome, Edge and Safari can.'));
    const formats = [M.MP4, M.QTFF, M.WEBM, M.MATROSKA];
    let probe = new M.Input({ source: new M.BlobSource(file), formats });
    let dur;
    try {
      const vt = await probe.getPrimaryVideoTrack();
      if (!vt || !(await vt.canDecode())) throw mine(t('This browser can\'t change this video. Chrome, Edge and Safari can.'));
      dur = await probe.computeDuration();
    } finally { try { probe.dispose(); } catch {} probe = null; }
    if (!isFinite(dur) || dur <= 0) throw mine(t('This browser can\'t change this video. Chrome, Edge and Safari can.'));
    if (dur <= secs + 0.5) throw mine(t('This video is already {len} or shorter.', { len: clock(secs) }));
    const cuts = [];
    for (let s = 0; s < dur - 0.05; s += secs) cuts.push([s, Math.min(dur, s + secs)]);
    if (cuts.length > 1 && cuts[cuts.length - 1][1] - cuts[cuts.length - 1][0] < SPLIT_MIN_LAST) {
      const last = cuts.pop();
      cuts[cuts.length - 1][1] = last[1];
    }
    if (cuts.length > 60) throw mine(t('That would make {n} parts. Pick longer parts, or trim the video first.', { n: cuts.length }));
    const out = [];
    for (const [i, [s, e]] of cuts.entries()) {
      if (stopped()) throw mine(t('Stopped.'));
      const input = new M.Input({ source: new M.BlobSource(file), formats });
      try {
        const output = new M.Output({ format: new M.Mp4OutputFormat({ fastStart: 'in-memory' }), target: new M.BufferTarget() });
        const conv = await M.Conversion.init({ input, output, showWarnings: false, tracks: 'primary', trim: { start: s, end: e } });
        if (!conv.isValid || conv.discardedTracks.some((d) => d.track.type === 'video')) throw mine(t('This browser can\'t change this video. Chrome, Edge and Safari can.'));
        conv.onProgress = (p) => { if (stopped()) conv.cancel(); onStep(i, cuts.length, p); };
        await conv.execute();
        const buf = output.target.buffer;
        if (!buf || !buf.byteLength) throw mine(t('Something went wrong. Try again.'));
        const f = new File([buf], `${baseName(file.name)} (${i + 1} of ${cuts.length}).mp4`, { type: 'video/mp4' });
        f.note = `${clock(s)}–${clock(e)} · ${size(f.size)}`;
        out.push(f);
      } finally { try { input.dispose(); } catch {} }
    }
    stat('ftsplit', out.length);
    return out;
  }
  function clock(sec) {
    const x = Math.max(0, Math.round(sec));
    const h = Math.floor(x / 3600), m = Math.floor((x % 3600) / 60), s = x % 60;
    return (h ? `${h}:${String(m).padStart(2, '0')}` : String(m)) + ':' + String(s).padStart(2, '0');
  }

  // ======================= Find duplicate, look-alike and blurry photos =======================
  const DUP_MAX = 3000;
  const LOOK_ALIKE = 6;   // bits (of 64) that may differ for two photos to count as look-alikes
  const BLURRY = 45;      // less edge spread than this (on a 256 px grey copy) = blurry
  const isPhoto = (f) => /^image\/(jpeg|png|webp|gif|bmp|avif|heic|heif)$/.test(f.type) || /\.(jpe?g|png|webp|gif|bmp|avif|heic|heif)$/i.test(f.name);
  async function decode(file) {
    try { return await createImageBitmap(file, { imageOrientation: 'from-image' }); } catch {}
    const url = URL.createObjectURL(file);
    try {
      const img = new Image();
      img.src = url;
      await img.decode();
      return img;
    } catch { return null; } finally { URL.revokeObjectURL(url); }
  }
  // A photo's fingerprint: { w, h, hash: [hi, lo] (64 bits), sharp }
  const fpCanvas = canvasOf(256, 256);
  async function fingerprint(file) {
    const bmp = await decode(file);
    if (!bmp) return null;
    const W = bmp.width || bmp.naturalWidth, H = bmp.height || bmp.naturalHeight;
    if (!W || !H) return null;
    const k = 256 / Math.max(W, H);
    const w = Math.max(8, Math.round(W * k)), h = Math.max(8, Math.round(H * k));
    fpCanvas.width = w;
    fpCanvas.height = h;
    const g = ctxOf(fpCanvas);
    g.drawImage(bmp, 0, 0, w, h);
    bmp.close?.();
    const px = g.getImageData(0, 0, w, h).data;
    const gray = new Float32Array(w * h);
    for (let i = 0; i < w * h; i++) gray[i] = px[i * 4] * 0.299 + px[i * 4 + 1] * 0.587 + px[i * 4 + 2] * 0.114;
    // How sharp: the spread (variance) of the Laplacian (each point against its four neighbours)
    let sum = 0, sq = 0, n = 0;
    for (let y = 1; y < h - 1; y++) {
      for (let x = 1; x < w - 1; x++) {
        const i = y * w + x;
        const v = 4 * gray[i] - gray[i - 1] - gray[i + 1] - gray[i - w] - gray[i + w];
        sum += v;
        sq += v * v;
        n++;
      }
    }
    const sharp = n ? sq / n - (sum / n) ** 2 : 0;
    // Difference hash: the grey picture made 9×8, each point brighter than the one to its right or not
    const small = new Float32Array(72);
    for (let y = 0; y < 8; y++) {
      for (let x = 0; x < 9; x++) {
        const x0 = Math.floor((x * w) / 9), x1 = Math.max(x0 + 1, Math.floor(((x + 1) * w) / 9));
        const y0 = Math.floor((y * h) / 8), y1 = Math.max(y0 + 1, Math.floor(((y + 1) * h) / 8));
        let s = 0, c = 0;
        for (let yy = y0; yy < y1; yy++) for (let xx = x0; xx < x1; xx++) { s += gray[yy * w + xx]; c++; }
        small[y * 9 + x] = s / c;
      }
    }
    let hi = 0, lo = 0;
    for (let y = 0; y < 8; y++) {
      for (let x = 0; x < 8; x++) {
        const bit = small[y * 9 + x] > small[y * 9 + x + 1] ? 1 : 0;
        const b = y * 8 + x;
        if (b < 32) hi = (hi | (bit << b)) >>> 0; else lo = (lo | (bit << (b - 32))) >>> 0;
      }
    }
    return { w: W, h: H, hash: [hi, lo], sharp };
  }
  const bits = (x) => { x -= (x >>> 1) & 0x55555555; x = (x & 0x33333333) + ((x >>> 2) & 0x33333333); return (((x + (x >>> 4)) & 0x0f0f0f0f) * 0x01010101) >>> 24; };
  const distance = (a, b) => bits((a[0] ^ b[0]) >>> 0) + bits((a[1] ^ b[1]) >>> 0);
  async function sha(file) {
    const buf = await file.arrayBuffer();
    return [...new Uint8Array(await crypto.subtle.digest('SHA-256', buf))].map((x) => x.toString(16).padStart(2, '0')).join('');
  }
  // items: [{ file, ... }] -> { groups: [{ same (true: the same file), items: [i…], keep: i }], blurry: [i…], skipped }
  async function findDupes(items, onStep = () => {}, stopped = () => false) {
    const prints = [];
    let skipped = 0;
    for (let i = 0; i < items.length; i++) {
      if (stopped()) throw mine(t('Stopped.'));
      onStep(i, items.length);
      let fp = null;
      try { fp = await fingerprint(items[i].file); } catch {}
      if (!fp) skipped++;
      prints.push(fp);
      if (i % 20 === 19) await new Promise((r) => setTimeout(r, 0));
    }
    // Put together: the same bytes (same size, then the same SHA-256), or pictures that look almost the same
    const parent = items.map((_, i) => i);
    const find = (i) => { while (parent[i] !== i) { parent[i] = parent[parent[i]]; i = parent[i]; } return i; };
    const join = (a, b) => { a = find(a); b = find(b); if (a !== b) parent[Math.max(a, b)] = Math.min(a, b); };
    const same = new Set();
    const bySize = new Map();
    items.forEach((it, i) => { if (prints[i] || it.file.size) { const k = it.file.size; if (!bySize.has(k)) bySize.set(k, []); bySize.get(k).push(i); } });
    for (const list of bySize.values()) {
      if (list.length < 2) continue;
      const byHash = new Map();
      for (const i of list) {
        const h = await sha(items[i].file).catch(() => '');
        if (!h) continue;
        if (byHash.has(h)) { join(byHash.get(h), i); same.add(i); same.add(byHash.get(h)); } else byHash.set(h, i);
      }
    }
    const shape = (p) => p.w / p.h;
    for (let i = 0; i < items.length; i++) {
      const a = prints[i];
      if (!a) continue;
      for (let j = i + 1; j < items.length; j++) {
        const b = prints[j];
        if (!b || Math.abs(shape(a) / shape(b) - 1) > 0.12) continue;
        if (distance(a.hash, b.hash) <= LOOK_ALIKE) join(i, j);
      }
    }
    const sets = new Map();
    for (let i = 0; i < items.length; i++) {
      const r = find(i);
      if (!sets.has(r)) sets.set(r, []);
      sets.get(r).push(i);
    }
    const score = (i) => {
      const p = prints[i];
      return p ? Math.sqrt(Math.min(p.w * p.h, 24e6)) * Math.min(p.sharp, 2000) : 0;
    };
    const groups = [];
    for (const list of sets.values()) {
      if (list.length < 2) continue;
      const allSame = list.every((i) => same.has(i));
      // The same file: keep the oldest; look-alikes: the sharpest and biggest
      const keep = allSame ? list.slice().sort((a, b) => (items[a].file.lastModified || 0) - (items[b].file.lastModified || 0))[0]
        : list.slice().sort((a, b) => score(b) - score(a))[0];
      groups.push({ same: allSame, items: list, keep });
    }
    const inGroup = new Set(groups.flatMap((g) => g.items.filter((i) => i !== g.keep)));
    const blurry = prints.map((p, i) => (p && p.sharp < BLURRY && !inGroup.has(i) ? i : -1)).filter((i) => i >= 0);
    onStep(items.length, items.length);
    stat('ftdupes', groups.reduce((s, g) => s + g.items.length - 1, 0));
    return { groups, blurry, skipped, prints };
  }
  // The photos of a folder chosen on a computer (and its folders inside), with where each one is, to move extras
  async function folderPhotos(dir, onStep = () => {}) {
    const out = [];
    async function walk(d, path, depth) {
      for await (const [name, h] of d.entries()) {
        if (out.length >= DUP_MAX) return;
        if (h.kind === 'directory') {
          if (depth < 6 && !name.startsWith('.') && name !== EXTRA_DIR) await walk(h, path + name + '/', depth + 1);
        } else if (/\.(jpe?g|png|webp|gif|bmp|avif|heic|heif)$/i.test(name)) {
          const file = await h.getFile();
          out.push({ file, dir: d, path: path + name, name });
          if (out.length % 50 === 0) onStep(out.length);
        }
      }
    }
    await walk(dir, '', 0);
    return out;
  }
  const EXTRA_DIR = 'OmniBeam extras';
  // Move the extra copies into "OmniBeam extras" inside the chosen folder (copied there first, then taken away)
  async function moveExtras(root, items) {
    const into = await root.getDirectoryHandle(EXTRA_DIR, { create: true });
    let moved = 0;
    for (const it of items) {
      if (!it.dir) continue;
      let name = it.name;
      for (let n = 2; n < 1000; n++) {
        try { await into.getFileHandle(name); } catch { break; }
        name = it.name.replace(/(\.[^.]*)?$/, ` (${n})$1`);
      }
      const fh = await into.getFileHandle(name, { create: true });
      const w = await fh.createWritable();
      await w.write(it.file);
      await w.close();
      await it.dir.removeEntry(it.name);
      it.dir = null;
      moved++;
    }
    return moved;
  }

  // ======================= Passport and ID photos =======================
  // Size in mm and how much of the height the head (chin to the top of the hair) takes
  const PASSPORT = {
    eu: { w: 35, h: 45, head: 0.76, label: '35 × 45 mm (Europe, UK, Japan, Australia and most countries)' },
    us: { w: 50.8, h: 50.8, head: 0.6, label: '2 × 2 in (USA, India)' },
    ca: { w: 50, h: 70, head: 0.49, label: '50 × 70 mm (Canada)' },
    cn: { w: 33, h: 48, head: 0.64, label: '33 × 48 mm (China)' },
    visa: { w: 40, h: 60, head: 0.55, label: '40 × 60 mm (some visas)' },
  };
  const DPI = 300;
  const mmPx = (mm) => Math.round((mm / 25.4) * DPI);
  // Finds the face once per photo: { bmp, face }
  async function passportFace(file) {
    const bmp = await decode(file);
    if (!bmp) throw mine(t('This picture could not be opened in this browser.'));
    await window.loadSuper3();
    const found = (await window.Super3.findAreas(bmp, { faces: true, plates: false })).filter((b) => b.kind === 'face');
    if (!found.length) throw mine(t('No face found. Use a photo where the face looks straight at the camera.'));
    if (found.length > 1) found.sort((a, b) => b.w * b.h - a.w * a.h);
    const b = found[0];
    // findAreas made the box a little bigger (super3.js): take that off again (18% each side, 25% more on top)
    const fh = b.h / 1.432, fw = b.w / 1.36;
    const top = b.y + fh * 0.252;
    const chin = top + fh;
    const cx = b.x + b.w / 2;
    return { bmp, face: { cx, chin, fh, fw }, many: found.length > 1 };
  }
  // The passport photo as a canvas, at 300 dpi. zoom 0.8…1.25 (bigger head), up -0.2…0.2 (of the photo's height)
  function passportCanvas(src, face, preset, zoom = 1, up = 0) {
    const p = PASSPORT[preset] || PASSPORT.eu;
    const W = mmPx(p.w), H = mmPx(p.h);
    // The head is about 1.5 times the face box (the hair and the top of the head are above it)
    const head = face.fh * 1.5;
    const crown = face.chin - head;
    const hs = head / (p.head * zoom); // the height of the photo, in the source's pixels
    const ws = hs * (p.w / p.h);
    const gap = (1 - p.head * zoom) * 0.42 + up;
    const sy = crown - gap * hs;
    const sx = face.cx - ws / 2;
    const c = canvasOf(W, H);
    const g = c.getContext('2d');
    g.fillStyle = '#fff';
    g.fillRect(0, 0, W, H);
    g.imageSmoothingQuality = 'high';
    g.drawImage(src, sx, sy, ws, hs, 0, 0, W, H);
    return c;
  }
  // The background made one colour: cutout(canvas) -> the see-through layer (ftools.js bgMask), then filled
  async function passportPhoto(src, face, preset, opts = {}) {
    const c = passportCanvas(src, face, preset, opts.zoom, opts.up);
    if (opts.cutout) {
      const mask = await opts.cutout(c);
      const out = canvasOf(c.width, c.height);
      const g = out.getContext('2d');
      g.drawImage(c, 0, 0);
      g.globalCompositeOperation = 'destination-in';
      g.imageSmoothingEnabled = true;
      g.imageSmoothingQuality = 'high';
      g.drawImage(mask, 0, 0, c.width, c.height);
      g.globalCompositeOperation = 'destination-over';
      g.fillStyle = opts.fill || '#ffffff';
      g.fillRect(0, 0, c.width, c.height);
      g.globalCompositeOperation = 'source-over';
      c.width = c.height = 0;
      return out;
    }
    return c;
  }
  // A 6 × 4 inch (15 × 10 cm) sheet with as many copies as fit, thin grey lines to cut along
  function passportSheet(photo) {
    const W = 6 * DPI, H = 4 * DPI, gap = Math.round(DPI * 0.08);
    const pw = photo.width, ph = photo.height;
    const cols = Math.max(1, Math.floor((W + gap) / (pw + gap))), rows = Math.max(1, Math.floor((H + gap) / (ph + gap)));
    const c = canvasOf(W, H);
    const g = c.getContext('2d');
    g.fillStyle = '#fff';
    g.fillRect(0, 0, W, H);
    const x0 = Math.round((W - cols * pw - (cols - 1) * gap) / 2), y0 = Math.round((H - rows * ph - (rows - 1) * gap) / 2);
    g.strokeStyle = '#c8c8c8';
    g.lineWidth = 1;
    for (let r = 0; r < rows; r++) {
      for (let k = 0; k < cols; k++) {
        const x = x0 + k * (pw + gap), y = y0 + r * (ph + gap);
        g.drawImage(photo, x, y);
        g.strokeRect(x - 0.5, y - 0.5, pw + 1, ph + 1);
      }
    }
    return { canvas: c, n: rows * cols };
  }
  async function passportFiles(file, photo, sheet, preset) {
    const p = PASSPORT[preset] || PASSPORT.eu;
    const tag = p.w === 50.8 ? '2x2in' : `${p.w}x${p.h}mm`;
    const a = await toBlob(photo, 'image/jpeg', 0.95);
    const b = await toBlob(sheet.canvas, 'image/jpeg', 0.95);
    const one = new File([a], `${baseName(file.name)} (passport ${tag}).jpg`, { type: 'image/jpeg' });
    one.note = `${photo.width} × ${photo.height} px · ${size(one.size)}`;
    const many = new File([b], `${baseName(file.name)} (passport ${tag}, ${sheet.n} on 10x15 cm).jpg`, { type: 'image/jpeg' });
    many.note = t('{n} copies to print on 10 × 15 cm (4 × 6 in) photo paper', { n: sheet.n }) + ` · ${size(many.size)}`;
    stat('ftpassport');
    return [one, many];
  }

  // ======================= Camera translate =======================
  const LANGS = { en: 'English', ar: 'العربية', bn: 'বাংলা', de: 'Deutsch', es: 'Español', fa: 'فارسی', fr: 'Français', hi: 'हिन्दी', id: 'Bahasa Indonesia',
    it: 'Italiano', ja: '日本語', ko: '한국어', pl: 'Polski', pt: 'Português', ru: 'Русский', th: 'ไทย', tr: 'Türkçe', ur: 'اردو', vi: 'Tiếng Việt', zh: '中文' };
  const RTL = ['ar', 'fa', 'ur'];
  const CT_FROM = 'omnibeam-camtr-from';
  const CT_STYLE = `
.ct-dialog { width: min(720px, 100vw); max-width: 100vw; max-height: 100dvh; }
@media (max-width: 600px) { .ct-dialog { width: 100vw; margin: 0; border-radius: 0; height: 100dvh; } }
.ct-langs { display: grid; grid-template-columns: 1fr auto 1fr; gap: 8px; align-items: end; margin: 8px 0; }
.ct-langs label { display: flex; flex-direction: column; gap: 4px; font-size: 13px; }
.ct-langs select { padding: 8px 10px; border-radius: 12px; border: 1px solid rgba(127,127,127,.35); background: transparent; color: inherit; font: inherit; }
.ct-langs button { padding: 8px 10px; border-radius: 12px; border: 1px solid rgba(127,127,127,.35); background: transparent; color: inherit; cursor: pointer; }
.ct-stage { position: relative; background: #000; border-radius: 12px; overflow: hidden; display: flex; justify-content: center; }
.ct-stage video, .ct-stage canvas { display: block; max-width: 100%; max-height: 56dvh; }
.ct-stage [hidden] { display: none; }
.ct-state { min-height: 1.3em; margin: 8px 0; }
.ct-text { white-space: pre-wrap; unicode-bidi: plaintext; max-height: 22vh; overflow: auto; padding: 8px 10px; border-radius: 10px; background: rgba(127,127,127,.1); }
.ct-text:empty, .ct-text[hidden] { display: none; }
.ct-dialog .row { display: grid; grid-template-columns: repeat(auto-fit, minmax(120px, 1fr)); gap: 8px; margin-top: 10px; }
.ct-dialog .row .btn { width: 100%; margin: 0; justify-content: center; }
.ct-dialog .row .btn[hidden] { display: none; }
`;
  let ct = null; // { dlg, stream, busy, text }
  function ctDialog() {
    if (ct) return ct;
    const s = document.createElement('style');
    s.textContent = CT_STYLE;
    document.head.appendChild(s);
    const dlg = document.createElement('dialog');
    dlg.id = 'dlg-camtr';
    dlg.className = 'ct-dialog';
    dlg.setAttribute('aria-labelledby', 'ct-title');
    const opts = Object.entries(LANGS).map(([k, v]) => `<option value="${k}">${esc(v)}</option>`).join('');
    dlg.innerHTML = `<h3 id="ct-title"></h3>
      <p class="muted small" data-k="about"></p>
      <div class="ct-langs"><label><span data-k="from"></span><select id="ct-from">${opts}</select></label>
        <button type="button" data-act="swap" aria-label="">⇄</button>
        <label><span data-k="to"></span><select id="ct-to">${opts}</select></label></div>
      <div class="ct-stage"><video playsinline muted autoplay></video><canvas hidden></canvas></div>
      <p class="ct-state" role="status"></p>
      <div class="ct-text" hidden></div>
      <div class="row">
        <button type="button" class="btn" data-act="snap"></button>
        <button type="button" class="btn ghost" data-act="again" hidden></button>
        <button type="button" class="btn ghost" data-act="photo"></button>
        <button type="button" class="btn ghost" data-act="copy" hidden></button>
        <button type="button" class="btn ghost" data-act="save" hidden></button>
        <button type="button" class="btn ghost" data-act="close"></button>
      </div>`;
    $('#ct-title', dlg).textContent = t('Camera translate');
    $('[data-k=about]', dlg).textContent = t('Point the camera at a sign, a menu or a page and tap Translate. The words are read and translated on this device; the picture is not uploaded.');
    $('[data-k=from]', dlg).textContent = t('From');
    $('[data-k=to]', dlg).textContent = t('To');
    $('[data-act=swap]', dlg).setAttribute('aria-label', t('Swap the languages'));
    $('[data-act=snap]', dlg).textContent = t('Translate');
    $('[data-act=again]', dlg).textContent = t('Again');
    $('[data-act=photo]', dlg).textContent = t('Choose a photo');
    $('[data-act=copy]', dlg).textContent = t('Copy the text');
    $('[data-act=save]', dlg).textContent = t('Save the picture');
    $('[data-act=close]', dlg).textContent = t('Close');
    const page = (document.documentElement.lang || 'en').slice(0, 2);
    let from = '';
    try { from = localStorage.getItem(CT_FROM) || ''; } catch {}
    $('#ct-to', dlg).value = LANGS[page] ? page : 'en';
    $('#ct-from', dlg).value = LANGS[from] && from !== $('#ct-to', dlg).value ? from : ($('#ct-to', dlg).value === 'en' ? 'fr' : 'en');
    $('#ct-from', dlg).onchange = () => { try { localStorage.setItem(CT_FROM, $('#ct-from', dlg).value); } catch {} };
    dlg.addEventListener('click', (e) => {
      const act = e.target.closest('[data-act]')?.dataset.act;
      if (act === 'close') dlg.close();
      else if (act === 'swap') {
        const a = $('#ct-from', dlg), b = $('#ct-to', dlg);
        [a.value, b.value] = [b.value, a.value];
        a.onchange();
      } else if (act === 'snap') ctSnap();
      else if (act === 'again') ctLive();
      else if (act === 'photo') {
        const input = Object.assign(document.createElement('input'), { type: 'file', accept: 'image/*' });
        input.onchange = () => { if (input.files[0]) ctPhoto(input.files[0]); };
        input.click();
      } else if (act === 'copy') {
        navigator.clipboard?.writeText(ct.text || '').then(() => toast(t('Copied')), () => {});
      } else if (act === 'save') {
        $('.ct-stage canvas', dlg).toBlob((b) => {
          if (!b) return;
          const a = Object.assign(document.createElement('a'), { href: URL.createObjectURL(b), download: `Translated ${new Date().toISOString().slice(0, 10)}.jpg` });
          document.body.append(a);
          a.click();
          a.remove();
          setTimeout(() => URL.revokeObjectURL(a.href), 60000);
        }, 'image/jpeg', 0.92);
      }
    });
    dlg.addEventListener('close', ctStop);
    document.body.appendChild(dlg);
    ct = { dlg, stream: null, busy: false, text: '', job: 0 };
    return ct;
  }
  const ctSay = (s) => { $('.ct-state', ct.dlg).textContent = s; };
  function ctStop() {
    ct.job++;
    if (ct.stream) { ct.stream.getTracks().forEach((tr) => tr.stop()); ct.stream = null; }
  }
  async function ctLive() {
    const { dlg } = ct;
    const v = $('.ct-stage video', dlg), c = $('.ct-stage canvas', dlg);
    c.hidden = true;
    v.hidden = false;
    $('.ct-text', dlg).hidden = true;
    for (const a of ['again', 'copy', 'save']) $(`[data-act=${a}]`, dlg).hidden = true;
    $('[data-act=snap]', dlg).hidden = false;
    ctSay('');
    if (ct.stream) return;
    if (!navigator.mediaDevices?.getUserMedia) {
      v.hidden = true;
      $('[data-act=snap]', dlg).hidden = true;
      return ctSay(t('No camera here. Choose a photo instead.'));
    }
    try {
      ct.stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: 'environment' }, width: { ideal: 1920 }, height: { ideal: 1080 } }, audio: false });
      if (!dlg.open) return ctStop();
      v.srcObject = ct.stream;
      await v.play().catch(() => {});
    } catch {
      v.hidden = true;
      $('[data-act=snap]', dlg).hidden = true;
      ctSay(t('The camera could not be opened. Choose a photo instead.'));
    }
  }
  function open() {
    if (typeof IS_TV !== 'undefined' && IS_TV) return;
    ctDialog();
    if (!ct.dlg.open) ct.dlg.showModal();
    ctLive();
    stat('camtr');
  }
  async function ctSnap() {
    const v = $('.ct-stage video', ct.dlg);
    if (!v.videoWidth) return ctSay(t('The camera is not ready yet.'));
    const k = Math.min(1, 1600 / Math.max(v.videoWidth, v.videoHeight));
    const c = canvasOf(Math.round(v.videoWidth * k), Math.round(v.videoHeight * k));
    c.getContext('2d').drawImage(v, 0, 0, c.width, c.height);
    await ctRun(c);
  }
  async function ctPhoto(file) {
    ctDialog();
    if (!ct.dlg.open) ct.dlg.showModal();
    const bmp = await decode(file);
    if (!bmp) return ctSay(t('This picture could not be opened in this browser.'));
    const W = bmp.width || bmp.naturalWidth, H = bmp.height || bmp.naturalHeight;
    const k = Math.min(1, 1600 / Math.max(W, H));
    const c = canvasOf(Math.round(W * k), Math.round(H * k));
    c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height);
    bmp.close?.();
    await ctRun(c);
  }
  // Words in CAPITALS (labels, signs) are written as a sentence first: small translation models often get
  // capitals wrong ("AIR FRESHENER" came back as "agenda" in Arabic)
  function plainCase(text) {
    const up = (text.match(/\p{Lu}/gu) || []).length, low = (text.match(/\p{Ll}/gu) || []).length;
    if (up < 4 || up < (up + low) * 0.7) return text;
    const s = text.toLowerCase();
    return s.charAt(0).toUpperCase() + s.slice(1);
  }
  // Read the words, translate each paragraph, and write it over the picture where it was
  async function ctRun(c, deps = {}) {
    const { dlg } = ct;
    if (ct.busy) return;
    ct.busy = true;
    const job = ++ct.job;
    const from = $('#ct-from', dlg).value, to = $('#ct-to', dlg).value;
    if (ct.stream) { ct.stream.getTracks().forEach((tr) => tr.stop()); ct.stream = null; }
    const view = $('.ct-stage canvas', dlg);
    view.width = c.width;
    view.height = c.height;
    const g = view.getContext('2d');
    g.drawImage(c, 0, 0);
    view.hidden = false;
    $('.ct-stage video', dlg).hidden = true;
    $('[data-act=snap]', dlg).hidden = true;
    $('[data-act=again]', dlg).hidden = false;
    try {
      ctSay(t('Reading the text…'));
      const ocr = deps.ocr || (await loadOcr(), window.Ocr);
      const png = await toBlob(c, 'image/png');
      let paras = await ocr.paragraphs(png, from, (i, n) => { if (job === ct.job) ctSay(t('Reading the text… {i} of {n}', { i, n })); });
      if (job !== ct.job) return;
      if (!paras.length) { ctSay(t('No text found. Hold the camera closer and steady, with good light.')); return; }
      ctSay(t('Translating…'));
      let tr = deps.translate;
      if (!tr) {
        await loadAi();
        tr = await window.Ai.textTranslator(from, to, (frac, total) => {
          if (job === ct.job) ctSay(total ? t('Getting the AI model ready (only the first time)… {n}% of {size}', { n: Math.floor(frac * 100), size: size(total) })
            : t('Getting the AI model ready (only the first time)… {n}%', { n: Math.floor(frac * 100) }));
        });
      }
      if (!tr) { ctSay(typeof isPhone !== 'undefined' && isPhone ? t('No small translator goes into this language on a phone yet. Try it on a computer.') : t('This phone has no translator of its own. Try it on a computer, or in Chrome.')); return; }
      const out = [];
      // Only lines with letters are translated (a time or a price stays as it is)
      paras = paras.filter((p) => /\p{L}/u.test(p.text));
      if (!paras.length) { ctSay(t('No text found. Hold the camera closer and steady, with good light.')); return; }
      for (const [i, p] of paras.entries()) {
        if (job !== ct.job) return;
        ctSay(t('Translating… {i} of {n}', { i: i + 1, n: paras.length }));
        let text = '';
        try { text = String(await tr(plainCase(p.text.replace(/\s*\n\s*/g, ' ')))).trim(); } catch {}
        out.push({ ...p, tr: text || p.text });
        paintOver(g, out[out.length - 1], to);
      }
      ct.text = out.map((p) => p.tr).join('\n\n');
      const box = $('.ct-text', dlg);
      box.textContent = ct.text;
      box.dir = RTL.includes(to) ? 'rtl' : 'ltr';
      box.hidden = false;
      $('[data-act=copy]', dlg).hidden = !navigator.clipboard;
      $('[data-act=save]', dlg).hidden = false;
      ctSay(t('Done. Tap Again for a new picture.'));
      stat('camtrdone', out.length);
    } catch (err) {
      if (!err?.mine) console.warn('Camera translate', err);
      if (job === ct.job) ctSay(err?.mine ? err.message : t('This browser can\'t do that here'));
    } finally { ct.busy = false; }
  }
  // The colour around a box on the picture (the middle of the pixels just outside it)
  function colourAround(g, p) {
    const W = g.canvas.width, H = g.canvas.height, m = Math.max(2, Math.round((p.lineH || p.h) * 0.25));
    const x0 = Math.max(0, Math.floor(p.x - m)), y0 = Math.max(0, Math.floor(p.y - m));
    const x1 = Math.min(W, Math.ceil(p.x + p.w + m)), y1 = Math.min(H, Math.ceil(p.y + p.h + m));
    if (x1 - x0 < 2 || y1 - y0 < 2) return [255, 255, 255];
    const d = g.getImageData(x0, y0, x1 - x0, y1 - y0).data, w = x1 - x0, h = y1 - y0;
    const rs = [], gs = [], bs = [];
    const take = (x, y) => { const j = (y * w + x) * 4; rs.push(d[j]); gs.push(d[j + 1]); bs.push(d[j + 2]); };
    for (let x = 0; x < w; x++) { take(x, 0); take(x, h - 1); }
    for (let y = 1; y < h - 1; y++) { take(0, y); take(w - 1, y); }
    const mid = (a) => a.sort((u, v) => u - v)[a.length >> 1];
    return [mid(rs), mid(gs), mid(bs)];
  }
  // The words' own colour: the pixels in the box least like the background. Black or white if that is too faint.
  function inkOf(g, p, bg) {
    const x = Math.max(0, Math.floor(p.x)), y = Math.max(0, Math.floor(p.y));
    const w = Math.min(g.canvas.width - x, Math.ceil(p.w)), h = Math.min(g.canvas.height - y, Math.ceil(p.h));
    const lum = (c) => 0.299 * c[0] + 0.587 * c[1] + 0.114 * c[2];
    const plain = lum(bg) < 140 ? '#fff' : '#111';
    if (w < 2 || h < 2) return plain;
    const d = g.getImageData(x, y, w, h).data;
    const px = [];
    const step = Math.max(1, Math.floor((w * h) / 40000));
    for (let i = 0; i < w * h; i += step) {
      const j = i * 4;
      px.push([Math.abs(d[j] - bg[0]) + Math.abs(d[j + 1] - bg[1]) + Math.abs(d[j + 2] - bg[2]), d[j], d[j + 1], d[j + 2]]);
    }
    px.sort((u, v) => v[0] - u[0]);
    const top = px.slice(0, Math.max(1, Math.round(px.length * 0.08)));
    const c = [1, 2, 3].map((k) => Math.round(top.reduce((n, q) => n + q[k], 0) / top.length));
    return Math.abs(lum(c) - lum(bg)) >= 90 ? `rgb(${c[0]},${c[1]},${c[2]})` : plain;
  }
  // A box in the colour around the words, and the translation in it: about as big as the words were, smaller if it
  // has to be to fit
  function paintOver(g, p, lang) {
    const [r, gr, b] = colourAround(g, p);
    const ink = inkOf(g, p, [r, gr, b]);
    const rtl = RTL.includes(lang);
    const lineH = p.lineH || p.h;
    const pad = Math.max(2, Math.round(lineH * 0.15));
    const words = p.tr.split(/\s+/);
    const cjk = /[぀-ヿ一-鿿가-힯฀-๿]/.test(p.tr);
    const start = Math.round(Math.min(64, Math.max(9, lineH * 0.85)));
    g.direction = rtl ? 'rtl' : 'ltr';
    // One line of words: the box may grow sideways (up to the picture's edge) before the letters get smaller
    let boxW = p.w;
    if (p.h < lineH * 1.6) {
      g.font = `600 ${start}px system-ui, sans-serif`;
      const room = rtl ? p.x + p.w - pad : g.canvas.width - p.x - pad;
      boxW = Math.max(p.w, Math.min(room, p.w + lineH * 2, g.measureText(p.tr).width + 1));
    }
    let fs = start;
    let lines = [];
    for (; fs >= 9; fs--) {
      g.font = `600 ${fs}px system-ui, sans-serif`;
      lines = [];
      let cur = '';
      for (const w of cjk ? [...p.tr] : words) {
        const next = cur ? (cjk ? cur + w : `${cur} ${w}`) : w;
        if (g.measureText(next).width > boxW && cur) { lines.push(cur); cur = w; } else cur = next;
      }
      if (cur) lines.push(cur);
      if (lines.length * fs * 1.15 <= p.h + pad || fs === 9) break;
    }
    const left = rtl ? p.x + p.w - boxW : p.x;
    g.fillStyle = `rgb(${r},${gr},${b})`;
    g.fillRect(left - pad, p.y - pad, boxW + pad * 2, p.h + pad * 2);
    g.fillStyle = ink;
    g.textBaseline = 'top';
    g.textAlign = rtl ? 'right' : 'left';
    const x = rtl ? p.x + p.w : p.x;
    // Up and down in the middle of the box
    const top = p.y + Math.max(0, (p.h - lines.length * fs * 1.15) / 2);
    lines.forEach((l, i) => g.fillText(l, x, top + i * fs * 1.15, boxW + pad));
  }
  window.CamTr = { plainCase, open, photo: ctPhoto, run: (c, deps) => { ctDialog(); if (!ct.dlg.open) ct.dlg.showModal(); return ctRun(c, deps); }, paintOver };

  window.Super4 = { arcKind, openArchive, splitVideo, findDupes, fingerprint, distance, folderPhotos, moveExtras, EXTRA_DIR, PASSPORT, passportFace, passportCanvas, passportPhoto, passportSheet, passportFiles, isPhoto, decode };
})();
