// OmniBeam: take the hidden place (GPS location) out of photos and videos before they leave this device
// (2026-12-14). Loaded by app.js before a send or a share link when a photo or video is in it, unless Settings >
// Privacy > "Remove the place from photos and videos" is off (localStorage omnibeam-nogps = '0'; on by default).
//   - Photos (JPG, HEIC/HEIF/AVIF, WebP, PNG): the EXIF "GPS" part keeps its place in the file but all of its
//     values are wiped (the GPS list is left empty), and XMP GPS fields are blanked. Nothing else changes: the
//     picture itself, its date and which way up it is stay the same, and the file keeps its size.
//   - Videos (MP4/MOV from phones): the place written in the "moov" part (©xyz, Apple's ISO 6709 location) is
//     blanked with spaces, same length.
// Only the first part of a file is read and changed (a few MB at most); the rest is the same bytes, so this is fast
// even for big videos. A file without a place is sent as it is (the same File).
'use strict';
(function () {
  const HEAD = 4 * 1024 * 1024;     // how far into a photo to look for EXIF
  const MOOV_MAX = 48 * 1024 * 1024; // a moov bigger than this is left alone
  const enc = new TextEncoder();
  const dec = new TextDecoder('latin1');

  // ---- EXIF (TIFF) ----
  const SIZE = [0, 1, 1, 2, 4, 8, 1, 1, 2, 4, 8, 4, 8]; // bytes per value, by TIFF type
  // Wipes the GPS IFD of the TIFF block that starts at `t` in `b`; true when something was changed
  function wipeTiff(b, t, end) {
    if (t + 8 > end) return false;
    const le = b[t] === 0x49 && b[t + 1] === 0x49;
    if (!le && !(b[t] === 0x4d && b[t + 1] === 0x4d)) return false;
    const dv = new DataView(b.buffer, b.byteOffset, b.byteLength);
    const u16 = (o) => dv.getUint16(o, le), u32 = (o) => dv.getUint32(o, le);
    if (u16(t + 2) !== 42) return false;
    const ifd0 = t + u32(t + 4);
    if (ifd0 + 2 > end) return false;
    const n0 = u16(ifd0);
    let gps = 0;
    for (let i = 0; i < n0 && ifd0 + 2 + i * 12 + 12 <= end; i++) {
      const e = ifd0 + 2 + i * 12;
      if (u16(e) === 0x8825) gps = t + u32(e + 8);
    }
    if (!gps || gps + 2 > end) return false;
    const n = u16(gps);
    if (!n) return false;
    for (let i = 0; i < n && gps + 2 + i * 12 + 12 <= end; i++) {
      const e = gps + 2 + i * 12;
      const bytes = (SIZE[u16(e + 2)] || 1) * u32(e + 4);
      if (bytes > 4) {
        const at = t + u32(e + 8);
        if (at >= t && at + bytes <= end) b.fill(0, at, at + bytes);
      }
    }
    const stop = Math.min(end, gps + 2 + n * 12 + 4);
    b.fill(0, gps, stop); // no entries, no next list
    return true;
  }
  // XMP: exif:GPS… values (attributes or elements) become spaces
  function wipeXmp(b, from, to) {
    const text = dec.decode(b.subarray(from, to));
    if (!/GPS(Latitude|Longitude|Altitude|DestLat|DestLong)/.test(text)) return false;
    // (one character per byte, so a place in the text is the same place in the bytes)
    let changed = false;
    for (const re of [/((?:exif|exifEX|drone-dji|Camera):GPS[A-Za-z]*=")([^"]*)"/g, /(<(?:exif|exifEX):GPS[A-Za-z]*>)([^<]*)<\//g]) {
      for (const m of text.matchAll(re)) {
        if (!m[2].length) continue;
        const at = from + m.index + m[1].length;
        b.fill(0x20, at, at + m[2].length);
        changed = true;
      }
    }
    return changed;
  }
  const findBytes = (b, needle, from = 0, to = b.length) => {
    outer: for (let i = from; i <= to - needle.length; i++) {
      for (let k = 0; k < needle.length; k++) if (b[i + k] !== needle[k]) continue outer;
      return i;
    }
    return -1;
  };
  const EXIF = enc.encode('Exif\0\0');
  const XMP = enc.encode('http://ns.adobe.com/xap/1.0/');

  function jpeg(b) {
    if (b[0] !== 0xff || b[1] !== 0xd8) return false;
    let p = 2, changed = false;
    while (p + 4 <= b.length && b[p] === 0xff) {
      const m = b[p + 1];
      if (m === 0xda || m === 0xd9) break; // the picture itself starts
      const len = (b[p + 2] << 8) | b[p + 3];
      const end = p + 2 + len;
      if (m === 0xe1 && end <= b.length) {
        if (findBytes(b, EXIF, p + 4, p + 10) === p + 4) changed = wipeTiff(b, p + 10, end) || changed;
        else if (findBytes(b, XMP, p + 4, p + 4 + XMP.length) === p + 4) changed = wipeXmp(b, p + 4, end) || changed;
      }
      p = end;
    }
    return changed;
  }
  // HEIC/HEIF/AVIF and anything else with an "Exif\0\0" block near the start
  function anyExif(b) {
    let changed = false, i = 0;
    while ((i = findBytes(b, EXIF, i)) >= 0) {
      changed = wipeTiff(b, i + 6, b.length) || changed;
      i += 6;
    }
    let x = findBytes(b, enc.encode('<x:xmpmeta'));
    if (x >= 0) {
      const end = findBytes(b, enc.encode('</x:xmpmeta>'), x);
      if (end > x) changed = wipeXmp(b, x, end) || changed;
    }
    return changed;
  }
  // PNG eXIf chunk: wiped, then its CRC written again
  let crcTable = null;
  function crc32(b, from, to) {
    if (!crcTable) {
      crcTable = new Uint32Array(256);
      for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; crcTable[n] = c >>> 0; }
    }
    let c = 0xffffffff;
    for (let i = from; i < to; i++) c = crcTable[(c ^ b[i]) & 255] ^ (c >>> 8);
    return (c ^ 0xffffffff) >>> 0;
  }
  function png(b) {
    if (b[0] !== 0x89 || b[1] !== 0x50) return false;
    const dv = new DataView(b.buffer, b.byteOffset, b.byteLength);
    let p = 8, changed = false;
    while (p + 12 <= b.length) {
      const len = dv.getUint32(p);
      const type = dec.decode(b.subarray(p + 4, p + 8));
      const end = p + 8 + len;
      if (end + 4 > b.length) break;
      let hit = false;
      if (type === 'eXIf') hit = wipeTiff(b, p + 8, end);
      else if (type === 'iTXt' || type === 'tEXt') hit = wipeXmp(b, p + 8, end);
      if (hit) { dv.setUint32(end, crc32(b, p + 4, end)); changed = true; }
      if (type === 'IDAT' || type === 'IEND') break;
      p = end + 4;
    }
    return changed;
  }

  // ---- Videos: the moov box ----
  async function readBox(file, at) {
    const h = new Uint8Array(await file.slice(at, at + 16).arrayBuffer());
    if (h.length < 8) return null;
    const dv = new DataView(h.buffer);
    let size = dv.getUint32(0);
    const type = dec.decode(h.subarray(4, 8));
    let head = 8;
    if (size === 1 && h.length >= 16) { size = Number(dv.getBigUint64(8)); head = 16; } else if (size === 0) size = file.size - at;
    if (size < head) return null;
    return { at, size, type, head };
  }
  const ISO6709 = /[+-]\d{1,3}(?:\.\d+)?[+-]\d{1,3}(?:\.\d+)?(?:[+-]\d+(?:\.\d+)?)?(?:CRS[^/]*)?\//g;
  async function video(file) {
    let at = 0, box, n = 0;
    while (at < file.size && n++ < 64 && (box = await readBox(file, at))) {
      if (box.type === 'moov') {
        if (box.size > MOOV_MAX) return null;
        const b = new Uint8Array(await file.slice(box.at, box.at + box.size).arrayBuffer());
        let changed = false;
        // ©xyz (Android, older iPhones): a 2-byte length, 2-byte language, then "+37.7749-122.4194/"
        const XYZ = Uint8Array.of(0xa9, 0x78, 0x79, 0x7a);
        let i = 0;
        while ((i = findBytes(b, XYZ, i)) >= 0) {
          const len = (b[i + 4] << 8) | b[i + 5];
          if (len > 0 && len < 200 && i + 8 + len <= b.length) { b.fill(0x20, i + 8, i + 8 + len); changed = true; }
          i += 4;
        }
        // Apple's com.apple.quicktime.location.ISO6709 value (and any other ISO 6709 text in there)
        const text = dec.decode(b);
        for (const m of text.matchAll(ISO6709)) { b.fill(0x20, m.index, m.index + m[0].length); changed = true; }
        if (!changed) return null;
        return { at: box.at, bytes: b };
      }
      at += box.size;
    }
    return null;
  }

  const isImage = (f) => /^image\/(jpeg|heic|heif|avif|webp|png)$/.test(f.type) || /\.(jpe?g|heic|heif|avif|webp|png)$/i.test(f.name);
  const isVideo = (f) => /^video\/(mp4|quicktime|3gpp)$/.test(f.type) || /\.(mp4|mov|m4v|3gp)$/i.test(f.name);
  function remake(file, parts) {
    const out = new File(parts, file.name, { type: file.type, lastModified: file.lastModified });
    const path = file.relPath || file.webkitRelativePath;
    if (path && path !== file.name) out.relPath = path;
    for (const k of Object.keys(file)) if (!(k in out)) { try { out[k] = file[k]; } catch {} }
    out.noGps = 1;
    return out;
  }
  // The same file, or a copy without the place
  async function clean(file) {
    try {
      if (!file || !file.size || file.noGps) return file;
      if (isImage(file)) {
        const n = Math.min(file.size, HEAD);
        const b = new Uint8Array(await file.slice(0, n).arrayBuffer());
        const changed = jpeg(b) || png(b) || anyExif(b);
        return changed ? remake(file, [b, file.slice(n)]) : file;
      }
      if (isVideo(file)) {
        const v = await video(file);
        return v ? remake(file, [file.slice(0, v.at), v.bytes, file.slice(v.at + v.bytes.length)]) : file;
      }
    } catch (err) { console.warn('Remove place', err); }
    return file;
  }
  async function cleanAll(files) {
    const out = [];
    let n = 0;
    for (const f of files) {
      const c = await clean(f);
      if (c !== f) n++;
      out.push(c);
    }
    out.cleaned = n;
    return out;
  }
  window.NoGps = { clean, cleanAll, wants: (f) => isImage(f) || isVideo(f), _test: { jpeg, png, anyExif, wipeTiff } };
})();
