// OmniBeam: previews of camera RAW photos (2026-12-17): Canon CR2/CR3/CRW, Nikon NEF/NRW, Sony ARW/SR2/SRF, Adobe
// DNG, Fujifilm RAF, Olympus ORF, Panasonic RW2, Pentax PEF, Samsung SRW, Leica RWL, Sigma X3F, Hasselblad 3FR.
// Browsers can't show a RAW file, but cameras put a full-size (or near) JPEG preview inside every RAW file. This finds
// the biggest JPEG inside (it reads the JPEG markers, skips the lossless ones that hold the RAW data itself), turns it
// the way the camera was held (the RAW's own Orientation tag: previews are often stored sideways) and returns it as a
// JPEG Blob. Nothing is uploaded: all here.
// window.RawPreview: isRaw(name), jpeg(blob) -> Promise<Blob|null>, find(bytes) -> [{ at, end, w, h }].
// Used by get.js (share link page: Preview and small pictures) and media.js (Preview of received files).
'use strict';
(function () {
  const EXT = /\.(cr2|cr3|crw|nef|nrw|arw|sr2|srf|dng|raf|orf|rw2|pef|srw|rwl|x3f|3fr|erf|kdc|mrw|mos|iiq)$/i;
  const isRaw = (name) => EXT.test(String(name || ''));
  const MAX = 160 * 1048576; // bigger files aren't read

  // Every JPEG that starts at an FF D8 FF in the bytes and ends at its FF D9: { at, end, w, h }. Lossless ones (SOF3:
  // the RAW sensor data in CR2/DNG) and tiny ones are left out.
  function find(b) {
    const out = [];
    const n = b.length;
    for (let i = 0; i + 4 < n; i++) {
      if (b[i] !== 0xff || b[i + 1] !== 0xd8 || b[i + 2] !== 0xff) continue;
      // Walk the markers up to the picture data (SOS)
      let p = i + 2;
      let w = 0, h = 0, ok = true, sos = -1;
      while (p + 4 < n) {
        if (b[p] !== 0xff) { ok = false; break; }
        const m = b[p + 1];
        if (m === 0xff) { p++; continue; }
        if (m === 0xd8 || (m >= 0xd0 && m <= 0xd7) || m === 0x01) { p += 2; continue; }
        const len = (b[p + 2] << 8) | b[p + 3];
        if (len < 2) { ok = false; break; }
        if (m === 0xc3 || m === 0xc7 || m === 0xcb || m === 0xcf) { ok = false; break; } // lossless: RAW data
        if (m >= 0xc0 && m <= 0xcf && m !== 0xc4 && m !== 0xc8 && m !== 0xcc) { h = (b[p + 5] << 8) | b[p + 6]; w = (b[p + 7] << 8) | b[p + 8]; }
        if (m === 0xda) { sos = p + 2 + len; break; }
        p += 2 + len;
      }
      if (!ok || sos < 0 || !w || !h) continue;
      // The end: FF D9 (FF 00 and the restart markers FF D0..D7 are part of the data)
      let e = sos;
      let end = -1;
      while (e + 1 < n) {
        if (b[e] === 0xff) {
          const m = b[e + 1];
          if (m === 0xd9) { end = e + 2; break; }
          if (m === 0x00 || (m >= 0xd0 && m <= 0xd7) || m === 0xff) { e += m === 0xff ? 1 : 2; continue; }
          // Another marker in the data (a progressive JPEG's next scan): walk over it
          if (e + 3 < n) { const len = (b[e + 2] << 8) | b[e + 3]; e += 2 + Math.max(2, len); continue; }
        }
        e++;
      }
      if (end < 0) continue;
      if (w * h >= 160 * 120) out.push({ at: i, end, w, h });
      i = end - 1; // the next one starts after this one (thumbnails inside a preview's EXIF are skipped)
    }
    return out;
  }
  // The RAW's Orientation (TIFF tag 0x0112 in the first directory): 1 normal, 3 upside down, 6 / 8 turned
  function orientation(b) {
    try {
      let t = 0;
      if (b[0] === 0x46 && b[1] === 0x55 && b[2] === 0x4a) return 1; // Fujifilm RAF: its JPEG has its own EXIF
      const le = b[t] === 0x49 && b[t + 1] === 0x49;
      if (!le && !(b[t] === 0x4d && b[t + 1] === 0x4d)) return 1;
      const dv = new DataView(b.buffer, b.byteOffset, b.byteLength);
      const ifd = dv.getUint32(t + 4, le);
      if (ifd + 2 > b.length) return 1;
      const count = dv.getUint16(ifd, le);
      for (let k = 0; k < count && ifd + 2 + k * 12 + 12 <= b.length; k++) {
        const o = ifd + 2 + k * 12;
        if (dv.getUint16(o, le) === 0x0112) return dv.getUint16(o + 8, le) || 1;
      }
    } catch {}
    return 1;
  }
  // The JPEG's own EXIF orientation, if it has one (then the browser turns it by itself)
  function jpegHasOrientation(b) {
    const s = new TextDecoder('latin1').decode(b.subarray(0, Math.min(b.length, 65536)));
    return s.includes('Exif') && (s.includes('\u0001\u0012\u0000\u0003') || s.includes('\u0012\u0001\u0003\u0000'));
  }
  async function jpeg(blob) {
    if (!blob || blob.size > MAX) return null;
    const b = new Uint8Array(await blob.arrayBuffer());
    const found = find(b);
    if (!found.length) return null;
    found.sort((x, y) => y.w * y.h - x.w * x.h);
    const orient = orientation(b);
    for (const f of found) {
      const bytes = b.slice(f.at, f.end);
      const out = new Blob([bytes], { type: 'image/jpeg' });
      let bmp;
      try { bmp = await createImageBitmap(out); } catch { continue; } // not one this browser can draw: the next one
      if (![3, 6, 8].includes(orient) || jpegHasOrientation(bytes)) { bmp.close?.(); return out; }
      const turn = orient === 6 || orient === 8;
      const c = Object.assign(document.createElement('canvas'), { width: turn ? bmp.height : bmp.width, height: turn ? bmp.width : bmp.height });
      const g = c.getContext('2d');
      g.translate(c.width / 2, c.height / 2);
      g.rotate(orient === 3 ? Math.PI : orient === 6 ? Math.PI / 2 : -Math.PI / 2);
      g.drawImage(bmp, -bmp.width / 2, -bmp.height / 2);
      bmp.close?.();
      const turned = await new Promise((resolve) => c.toBlob(resolve, 'image/jpeg', 0.9));
      c.width = c.height = 0;
      return turned || out;
    }
    return null;
  }
  window.RawPreview = { isRaw, jpeg, find, orientation };
})();
