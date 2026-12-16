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
  // Size in mm, how much of the height the head (chin to the top of the hair) takes, and the space above the head
  const PASSPORT = {
    eu: { w: 35, h: 45, head: 0.76, top: 0.09, label: '35 × 45 mm (Europe, UK, Japan, Australia and most countries)' },
    us: { w: 50.8, h: 50.8, head: 0.6, top: 0.12, label: '2 × 2 in (USA, India)' },
    ca: { w: 50, h: 70, head: 0.49, top: 0.17, label: '50 × 70 mm (Canada)' },
    cn: { w: 33, h: 48, head: 0.64, top: 0.09, label: '33 × 48 mm (China)' },
    visa: { w: 40, h: 60, head: 0.55, top: 0.13, label: '40 × 60 mm (some visas)' },
  };
  const DPI = 300;
  const mmPx = (mm) => Math.round((mm / 25.4) * DPI);
  // Finds the face once per photo: { bmp, face, many, notes }. 2026-12-16: from the model's own box and its five
  // points (it used to undo the Blur tool's margin and guess the head as 1.5 faces, which made the head ~30% too
  // small). Measured on real portraits: the top of the hair is ~0.15 of the box above it, the chin at its bottom.
  async function passportFace(file) {
    const bmp = await decode(file);
    if (!bmp) throw mine(t('This picture could not be opened in this browser.'));
    await window.loadSuper3();
    const found = (await window.Super3.faces(bmp)).filter((b) => b.s > 0.6);
    if (!found.length) throw mine(t('No face found. Use a photo where the face looks straight at the camera.'));
    const b = found[0];
    const W = bmp.width || bmp.naturalWidth, H = bmp.height || bmp.naturalHeight;
    let ex = b.x + b.w / 2, ey = b.y + b.h * 0.4, angle = 0, yaw = 0;
    if (b.pts) {
      const [p1, p2, nose] = b.pts;
      const [le, re] = p1[0] <= p2[0] ? [p1, p2] : [p2, p1];
      ex = (le[0] + re[0]) / 2;
      ey = (le[1] + re[1]) / 2;
      const a = Math.atan2(re[1] - le[1], re[0] - le[0]);
      if (Math.abs(a) < 0.45) angle = a;   // more than ~25° is a bad read: leave the photo as it is
      const d = Math.hypot(re[0] - le[0], re[1] - le[1]) || 1;
      yaw = ((nose[0] - ex) * Math.cos(angle) + (nose[1] - ey) * Math.sin(angle)) / d;
    }
    // In the straightened face: how far the top of the head and the chin are from the eye line, and how far the
    // middle of the head is from the point between the eyes (a head turned a little)
    const crown = b.y - 0.15 * b.h, chin = b.y + 0.99 * b.h;
    const face = { ex, ey, angle, up: ey - crown, down: chin - ey, dx: (b.x + b.w / 2 - ex) / 2, yaw };
    const notes = [];
    if (found.length > 1 && found[1].w * found[1].h > 0.25 * b.w * b.h) notes.push(t('More than one face: the biggest one is used.'));
    if (Math.abs(yaw) > 0.22) notes.push(t('The face is turned to one side. Most countries want it looking straight at the camera.'));
    if (Math.abs(angle) > 0.035 && angle === face.angle) notes.push(t('The head was tilted: the photo was turned so the eyes are level.'));
    if (face.up + face.down < 320) notes.push(t('The face is small in this photo, so the print may look soft. A closer photo is better.'));
    return { bmp, face, many: found.length > 1, notes, W, H };
  }
  // Where the top of the head and the chin are, as parts of the photo's height
  function passportGuides(preset, zoom = 1, up = 0) {
    const p = PASSPORT[preset] || PASSPORT.eu;
    const top = p.top + (p.head * (1 - zoom)) / 2 + up;
    return [top, top + p.head * zoom];
  }
  // The transform for a W×H photo: [scale, eye point x, y on the photo]
  function passportFit(face, p, W, H, zoom = 1, up = 0) {
    const top = p.top + (p.head * (1 - zoom)) / 2 + up;
    const scale = (H * p.head * zoom) / (face.up + face.down);
    return { scale, x: W / 2 - face.dx * scale, y: top * H + face.up * scale };
  }
  function drawPlaced(g, src, face, f) {
    g.translate(f.x, f.y);
    g.rotate(-face.angle);
    g.scale(f.scale, f.scale);
    g.translate(-face.ex, -face.ey);
    g.drawImage(src, 0, 0);
  }
  // The passport photo as a canvas, at 300 dpi. zoom 0.8…1.25 (bigger head), up -0.15…0.15 (of the photo's height).
  // canvas.edges says which sides had to be filled because the photo ends there.
  function passportCanvas(src, face, preset, zoom = 1, up = 0) {
    const p = PASSPORT[preset] || PASSPORT.eu;
    const W = mmPx(p.w), H = mmPx(p.h);
    const c = canvasOf(W, H);
    const g = c.getContext('2d');
    g.fillStyle = '#fff';
    g.fillRect(0, 0, W, H);
    g.imageSmoothingQuality = 'high';
    const f = passportFit(face, p, W, H, zoom, up);
    g.save();
    drawPlaced(g, src, face, f);
    g.restore();
    // Which sides are past the photo's edge (more than 2% of the side)
    const SW = src.width || src.naturalWidth, SH = src.height || src.naturalHeight;
    const back = (x, y) => {
      const u = (x - f.x) / f.scale, v = (y - f.y) / f.scale, cs = Math.cos(face.angle), sn = Math.sin(face.angle);
      return [face.ex + u * cs - v * sn, face.ey + u * sn + v * cs];
    };
    const out = ([x, y]) => x < -0.02 * SW || y < -0.02 * SH || x > SW * 1.02 || y > SH * 1.02;
    c.edges = { top: out(back(0, 0)) || out(back(W, 0)), bottom: out(back(0, H)) || out(back(W, H)), side: out(back(0, H / 2)) || out(back(W, H / 2)) };
    return c;
  }
  const smooth = (x, a, b) => { const v = Math.min(1, Math.max(0, (x - a) / (b - a))); return v * v * (3 - 2 * v); };
  // Box mean over a (2r+1)² window, with integral sums (edges use the part inside)
  function boxMean(a, W, H, r) {
    const S = new Float64Array((W + 1) * (H + 1));
    for (let y = 0; y < H; y++) {
      let row = 0;
      for (let x = 0; x < W; x++) { row += a[y * W + x]; S[(y + 1) * (W + 1) + x + 1] = S[y * (W + 1) + x + 1] + row; }
    }
    const out = new Float32Array(W * H);
    for (let y = 0; y < H; y++) {
      const y0 = Math.max(0, y - r), y1 = Math.min(H, y + r + 1);
      for (let x = 0; x < W; x++) {
        const x0 = Math.max(0, x - r), x1 = Math.min(W, x + r + 1);
        out[y * W + x] = (S[y1 * (W + 1) + x1] - S[y0 * (W + 1) + x1] - S[y1 * (W + 1) + x0] + S[y0 * (W + 1) + x0]) / ((y1 - y0) * (x1 - x0));
      }
    }
    return out;
  }
  // Guided filter (He et al.): the rough outline follows the photo's own edges (hair, ears, collar)
  function guided(I, p, W, H, r, eps) {
    const N = W * H, Ip = new Float32Array(N), II = new Float32Array(N);
    for (let i = 0; i < N; i++) { Ip[i] = I[i] * p[i]; II[i] = I[i] * I[i]; }
    const mI = boxMean(I, W, H, r), mp = boxMean(p, W, H, r), mIp = boxMean(Ip, W, H, r), mII = boxMean(II, W, H, r);
    const A = new Float32Array(N), B = new Float32Array(N);
    for (let i = 0; i < N; i++) { const a = (mIp[i] - mI[i] * mp[i]) / (mII[i] - mI[i] * mI[i] + eps); A[i] = a; B[i] = mp[i] - a * mI[i]; }
    const mA = boxMean(A, W, H, r), mB = boxMean(B, W, H, r);
    const q = new Float32Array(N);
    for (let i = 0; i < N; i++) q[i] = mA[i] * I[i] + mB[i];
    return q;
  }
  // How much of each point of the passport photo is the person: Selfie multiclass segmentation (public/bg/person.onnx,
  // made for people in front of a camera) looks at a wider view (1.5×, so the shoulders and clothes count as the
  // person), then the outline is fitted to the photo's edges. Returns a Float32Array, 0 = background, 1 = person.
  const PS = 256, WIDE = 1.5;
  async function personMask(src, face, preset, zoom, up, photo) {
    const p = PASSPORT[preset] || PASSPORT.eu;
    const W = photo.width, H = photo.height;
    const s = await window.Super3.session('person');
    const c = canvasOf(PS, PS);
    const g = ctxOf(c);
    g.fillStyle = '#fff';
    g.fillRect(0, 0, PS, PS);
    g.imageSmoothingQuality = 'high';
    g.setTransform(PS / W / WIDE, 0, 0, PS / H / WIDE, PS / 2 - PS / 2 / WIDE, PS / 2 - PS / 2 / WIDE);
    drawPlaced(g, src, face, passportFit(face, p, W, H, zoom, up));
    g.setTransform(1, 0, 0, 1, 0, 0);
    const px = g.getImageData(0, 0, PS, PS).data;
    const data = new Float32Array(PS * PS * 3);
    for (let i = 0; i < PS * PS; i++) { data[i * 3] = px[i * 4] / 255; data[i * 3 + 1] = px[i * 4 + 1] / 255; data[i * 3 + 2] = px[i * 4 + 2] / 255; }
    const out = await s.run({ [s.inputNames[0]]: new window.ort.Tensor('float32', data, [1, PS, PS, 3]) });
    const lg = out[s.outputNames[0]].data; // 1×256×256×6: background, hair, body skin, face skin, clothes, other
    const m = g.createImageData(PS, PS);
    for (let i = 0; i < PS * PS; i++) {
      let mx = -Infinity;
      for (let k = 0; k < 6; k++) mx = Math.max(mx, lg[i * 6 + k]);
      let sum = 0;
      for (let k = 0; k < 6; k++) sum += Math.exp(lg[i * 6 + k] - mx);
      const fg = 1 - Math.exp(lg[i * 6] - mx) / sum;
      m.data[i * 4] = m.data[i * 4 + 1] = m.data[i * 4 + 2] = Math.round(smooth(fg, 0.25, 0.75) * 255);
      m.data[i * 4 + 3] = 255;
    }
    g.putImageData(m, 0, 0);
    // The middle 1/1.5 is the photo itself
    const big = canvasOf(W, H);
    const bg = ctxOf(big);
    bg.imageSmoothingEnabled = true;
    bg.imageSmoothingQuality = 'high';
    const n = PS / WIDE, o = (PS - n) / 2;
    bg.drawImage(c, o, o, n, n, 0, 0, W, H);
    const mk = bg.getImageData(0, 0, W, H).data;
    const ph = ctxOf(photo).getImageData(0, 0, W, H).data;
    const rough = new Float32Array(W * H), gray = new Float32Array(W * H);
    for (let i = 0; i < W * H; i++) { rough[i] = mk[i * 4] / 255; gray[i] = (ph[i * 4] + ph[i * 4 + 1] + ph[i * 4 + 2]) / 765; }
    c.width = c.height = big.width = big.height = 0;
    const q = guided(gray, rough, W, H, Math.max(4, Math.round(W / 50)), 1e-3);
    for (let i = 0; i < q.length; i++) q[i] = smooth(q[i], 0.1, 0.9);
    return q;
  }
  // The person's outline in a whole photo (Remove the background, when it finds a face; 2026-12-16): W×H alpha
  // extra: another rough outline (a canvas, any size, white = kept) joined in, e.g. the general model's, which
  // keeps dark suits the person model can miss on a whole body
  async function personMatte(src, FW, FH, extra) {
    // Worked out at up to 4 MP (memory on phones), then made the photo's size
    const r = Math.min(1, Math.sqrt(4e6 / (FW * FH)));
    const W = Math.max(1, Math.round(FW * r)), H = Math.max(1, Math.round(FH * r));
    const s = await window.Super3.session('person');
    const c = canvasOf(PS, PS);
    const g = ctxOf(c);
    g.imageSmoothingQuality = 'high';
    g.drawImage(src, 0, 0, PS, PS);
    const px = g.getImageData(0, 0, PS, PS).data;
    const data = new Float32Array(PS * PS * 3);
    for (let i = 0; i < PS * PS; i++) { data[i * 3] = px[i * 4] / 255; data[i * 3 + 1] = px[i * 4 + 1] / 255; data[i * 3 + 2] = px[i * 4 + 2] / 255; }
    const out = await s.run({ [s.inputNames[0]]: new window.ort.Tensor('float32', data, [1, PS, PS, 3]) });
    const lg = out[s.outputNames[0]].data;
    const m = g.createImageData(PS, PS);
    for (let i = 0; i < PS * PS; i++) {
      let mx = -Infinity;
      for (let k = 0; k < 6; k++) mx = Math.max(mx, lg[i * 6 + k]);
      let sum = 0;
      for (let k = 0; k < 6; k++) sum += Math.exp(lg[i * 6 + k] - mx);
      const v = Math.round(smooth(1 - Math.exp(lg[i * 6] - mx) / sum, 0.25, 0.75) * 255);
      m.data[i * 4] = m.data[i * 4 + 1] = m.data[i * 4 + 2] = v;
      m.data[i * 4 + 3] = 255;
    }
    g.putImageData(m, 0, 0);
    const big = canvasOf(W, H);
    const bg = ctxOf(big);
    bg.imageSmoothingQuality = 'high';
    bg.drawImage(c, 0, 0, W, H);
    if (extra) { bg.globalCompositeOperation = 'lighten'; bg.drawImage(extra, 0, 0, W, H); bg.globalCompositeOperation = 'source-over'; }
    const mk = bg.getImageData(0, 0, W, H).data;
    bg.drawImage(src, 0, 0, W, H);
    const ph = bg.getImageData(0, 0, W, H).data;
    const rough = new Float32Array(W * H), gray = new Float32Array(W * H);
    for (let i = 0; i < W * H; i++) { rough[i] = mk[i * 4] / 255; gray[i] = (ph[i * 4] + ph[i * 4 + 1] + ph[i * 4 + 2]) / 765; }
    c.width = c.height = big.width = big.height = 0;
    const q = guided(gray, rough, W, H, Math.max(4, Math.round(Math.max(W, H) / 120)), 1e-3);
    for (let i = 0; i < q.length; i++) q[i] = smooth(q[i], 0.1, 0.9);
    if (r === 1) return q;
    const sm = canvasOf(W, H), sg = ctxOf(sm), im = sg.createImageData(W, H);
    for (let i = 0; i < q.length; i++) { im.data[i * 4] = Math.round(q[i] * 255); im.data[i * 4 + 3] = 255; }
    sg.putImageData(im, 0, 0);
    const up = canvasOf(FW, FH), ug = ctxOf(up);
    ug.imageSmoothingQuality = 'high';
    ug.drawImage(sm, 0, 0, FW, FH);
    const d = ug.getImageData(0, 0, FW, FH).data;
    const full = new Float32Array(FW * FH);
    for (let i = 0; i < full.length; i++) full[i] = d[i * 4] / 255;
    sm.width = sm.height = up.width = up.height = 0;
    return full;
  }
  // The finished photo: the background made one colour (opts.fill) with the person cut-out, unless opts.plain
  async function passportPhoto(src, face, preset, opts = {}) {
    const c = passportCanvas(src, face, preset, opts.zoom, opts.up);
    if (opts.plain) return c;
    const a = opts.mask ? await opts.mask(c) : await personMask(src, face, preset, opts.zoom || 1, opts.up || 0, c);
    const g = ctxOf(c);
    const img = g.getImageData(0, 0, c.width, c.height);
    const d = img.data;
    const hex = String(opts.fill || '#ffffff').replace('#', '');
    const fr = parseInt(hex.slice(0, 2), 16), fg = parseInt(hex.slice(2, 4), 16), fb = parseInt(hex.slice(4, 6), 16);
    for (let i = 0; i < a.length; i++) {
      const k = a[i];
      d[i * 4] = d[i * 4] * k + fr * (1 - k);
      d[i * 4 + 1] = d[i * 4 + 1] * k + fg * (1 - k);
      d[i * 4 + 2] = d[i * 4 + 2] * k + fb * (1 - k);
      d[i * 4 + 3] = 255;
    }
    g.putImageData(img, 0, 0);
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

  window.Super4 = { arcKind, openArchive, splitVideo, findDupes, fingerprint, distance, folderPhotos, moveExtras, EXTRA_DIR, PASSPORT, passportFace, passportGuides, passportCanvas, passportPhoto, personMask, personMatte, passportSheet, passportFiles, isPhoto, decode };
})();
