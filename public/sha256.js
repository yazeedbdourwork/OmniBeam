// OmniBeam: SHA-256 of a whole file, a piece at a time (2026-12-17, virus check on share links).
// crypto.subtle.digest needs the whole file in memory at once, which a phone can't do for a big video, so files over
// SUBTLE_MAX are hashed here in plain JavaScript, 4 MB at a time (the page stays responsive between pieces).
// window.Sha256.file(blob, onProgress(done, all)) -> hex string; window.Sha256.hex(bytes) -> hex string.
// Used by get.js
// (the share link page works it out from the file itself and shows it with a "Check on VirusTotal" button: only the
// fingerprint is looked up there, never the file).
'use strict';
(function () {
  const K = new Uint32Array([
    0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5, 0xd807aa98, 0x12835b01,
    0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174, 0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc,
    0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da, 0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147,
    0x06ca6351, 0x14292967, 0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
    0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070, 0x19a4c116, 0x1e376c08,
    0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3, 0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208,
    0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2]);
  // A running hash: update(bytes) as often as needed, then digest() -> hex
  function create() {
    const h = new Uint32Array([0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19]);
    const w = new Uint32Array(64);
    const tail = new Uint8Array(64);
    let tailLen = 0;
    let total = 0;
    function block(b, o) {
      for (let i = 0; i < 16; i++) w[i] = (b[o + i * 4] << 24) | (b[o + i * 4 + 1] << 16) | (b[o + i * 4 + 2] << 8) | b[o + i * 4 + 3];
      for (let i = 16; i < 64; i++) {
        const x = w[i - 15], y = w[i - 2];
        const s0 = ((x >>> 7) | (x << 25)) ^ ((x >>> 18) | (x << 14)) ^ (x >>> 3);
        const s1 = ((y >>> 17) | (y << 15)) ^ ((y >>> 19) | (y << 13)) ^ (y >>> 10);
        w[i] = (w[i - 16] + s0 + w[i - 7] + s1) | 0;
      }
      let a = h[0], bb = h[1], c = h[2], d = h[3], e = h[4], f = h[5], g = h[6], hh = h[7];
      for (let i = 0; i < 64; i++) {
        const S1 = ((e >>> 6) | (e << 26)) ^ ((e >>> 11) | (e << 21)) ^ ((e >>> 25) | (e << 7));
        const t1 = (hh + S1 + ((e & f) ^ (~e & g)) + K[i] + w[i]) | 0;
        const S0 = ((a >>> 2) | (a << 30)) ^ ((a >>> 13) | (a << 19)) ^ ((a >>> 22) | (a << 10));
        const t2 = (S0 + ((a & bb) ^ (a & c) ^ (bb & c))) | 0;
        hh = g; g = f; f = e; e = (d + t1) | 0; d = c; c = bb; bb = a; a = (t1 + t2) | 0;
      }
      h[0] += a; h[1] += bb; h[2] += c; h[3] += d; h[4] += e; h[5] += f; h[6] += g; h[7] += hh;
    }
    return {
      update(bytes) {
        let i = 0;
        total += bytes.length;
        if (tailLen) {
          const take = Math.min(64 - tailLen, bytes.length);
          tail.set(bytes.subarray(0, take), tailLen);
          tailLen += take;
          i = take;
          if (tailLen < 64) return;
          block(tail, 0);
          tailLen = 0;
        }
        for (; i + 64 <= bytes.length; i += 64) block(bytes, i);
        if (i < bytes.length) { tail.set(bytes.subarray(i), 0); tailLen = bytes.length - i; }
      },
      digest() {
        const bits = total * 8;
        const pad = new Uint8Array(tailLen < 56 ? 64 : 128);
        pad.set(tail.subarray(0, tailLen));
        pad[tailLen] = 0x80;
        const dv = new DataView(pad.buffer);
        dv.setUint32(pad.length - 8, Math.floor(bits / 0x100000000));
        dv.setUint32(pad.length - 4, bits >>> 0);
        for (let o = 0; o < pad.length; o += 64) block(pad, o);
        return [...h].map((x) => (x >>> 0).toString(16).padStart(8, '0')).join('');
      },
    };
  }
  const toHex = (buf) => [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
  const isPhone = /Android|iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  const SUBTLE_MAX = (isPhone ? 64 : 256) * 1048576;
  const PIECE = 4 * 1048576;
  async function file(blob, onProgress) {
    if (blob.size <= SUBTLE_MAX && window.crypto?.subtle) {
      const out = toHex(await crypto.subtle.digest('SHA-256', await blob.arrayBuffer()));
      onProgress?.(blob.size, blob.size);
      return out;
    }
    const s = create();
    for (let at = 0; at < blob.size; at += PIECE) {
      s.update(new Uint8Array(await blob.slice(at, at + PIECE).arrayBuffer()));
      onProgress?.(Math.min(blob.size, at + PIECE), blob.size);
    }
    return s.digest();
  }
  const hex = (bytes) => { const s = create(); s.update(bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes)); return s.digest(); };
  window.Sha256 = { create, file, hex };
})();
