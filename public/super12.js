// OmniBeam: four File tools of 2026-12-21, loaded by ftools.js the first time one of their tabs is shown. Everything
// is done in this browser: no photo, file or text is uploaded.
//   - HEIC to JPG (Photos): iPhone photos (HEIC) as JPG that open everywhere, and any photo made smaller (quality and
//     size), many at once. ftools.js pick() has already turned HEIC into JPG (heic.js) and kept the photo's first
//     size in f.heicSize, so "Best quality, same size" keeps that JPG as it is.
//   - File hash checker (Files): MD5, SHA-1, SHA-256 (and SHA-512 for files that fit in memory) of any file, read
//     4 MB at a time so big downloads work on phones too, compared with the hash a website gives; a .sha256 list
//     in the "sha256sum" format.
//   - My IP and WebRTC test (Files): the address websites see (from the OmniBeam server), what WebRTC shows
//     (local address, the address STUN sees, TURN), and whether a VPN is being gone around (a WebRTC leak).
//   - Clean up text (Files): one tap tidies whatever is in the box: JSON is formatted, links lose their tracking
//     parts (utm_, fbclid, Google and Facebook redirects), other text becomes plain (no invisible characters, smart
//     quotes, extra spaces or blank lines). Also opened from Clipboard history and a received message (later-ui.js).
// Uses app.js's helpers ($, t, toast, escapeHtml, formatSize, loadScript, wsSend, myPublicIp, RTC_CONFIG) directly.
'use strict';
(function () {
  const stat = (kind) => { try { wsSend({ type: 'stat', kind }); } catch {} };
  const baseName = (name) => String(name || 'file').replace(/\.[^./]*$/, '') || 'file';
  const size = (n) => (typeof formatSize === 'function' ? formatSize(n) : `${Math.round(n / 1024)} KB`);
  const esc = (s) => escapeHtml(String(s));
  const tick = () => new Promise((r) => setTimeout(r, 0));
  const copy = (text) => navigator.clipboard.writeText(text).then(() => toast(t('Copied to clipboard')), () => toast(t('Could not copy')));
  let api = null;

  const STYLE = `
.s12-row { display: flex; gap: 8px; flex-wrap: wrap; align-items: center; margin: 8px 0; }
.s12-row label { display: flex; gap: 6px; align-items: center; }
.s12-row select, .s12-row input[type=text] { padding: 8px 10px; border-radius: 10px; border: 1px solid rgba(127,127,127,.35); background: transparent; color: inherit; font: inherit; min-width: 0; }
.s12-row input[type=text] { flex: 1; min-width: 180px; font-family: ui-monospace, Menlo, Consolas, monospace; }
.s12-box { width: 100%; box-sizing: border-box; min-height: 160px; max-height: 40vh; resize: vertical; padding: 10px; border-radius: 12px; border: 1px solid rgba(127,127,127,.35); background: rgba(127,127,127,.06); color: inherit; font: 13px/1.45 ui-monospace, Menlo, Consolas, monospace; unicode-bidi: plaintext; }
.s12-hashes { display: flex; flex-direction: column; gap: 10px; margin: 8px 0; max-height: 40vh; overflow-y: auto; }
.s12-file { padding: 8px 10px; border-radius: 12px; background: rgba(127,127,127,.1); }
.s12-file > b { display: block; overflow-wrap: anywhere; unicode-bidi: plaintext; }
.s12-h { display: grid; grid-template-columns: 68px 1fr auto; gap: 6px; align-items: center; margin-top: 4px; }
.s12-h code { font: 12px/1.35 ui-monospace, Menlo, Consolas, monospace; overflow-wrap: anywhere; direction: ltr; text-align: left; }
.s12-h.ok code { color: #15803d; font-weight: 700; }
.s12-h button { border: 0; background: rgba(127,127,127,.15); color: inherit; border-radius: 8px; padding: 4px 8px; cursor: pointer; font: inherit; font-size: 12px; }
.s12-verdict { font-weight: 700; margin: 6px 0 0; }
.s12-verdict.ok { color: #15803d; } .s12-verdict.bad { color: #dc2626; }
.s12-ip { font: 700 26px/1.2 ui-monospace, Menlo, Consolas, monospace; overflow-wrap: anywhere; direction: ltr; }
.s12-list { list-style: none; margin: 8px 0; padding: 0; display: flex; flex-direction: column; gap: 6px; }
.s12-list li { padding: 8px 10px; border-radius: 12px; background: rgba(127,127,127,.1); }
.s12-list li b { display: block; }
.s12-list li span { opacity: .8; font-size: 13px; overflow-wrap: anywhere; }
.s12-list li.ok b::before { content: "✓ "; color: #15803d; } .s12-list li.warn b::before { content: "! "; color: #d97706; } .s12-list li.bad b::before { content: "✕ "; color: #dc2626; }
`;
  let styled = false;
  function style() {
    if (styled) return;
    styled = true;
    document.head.appendChild(Object.assign(document.createElement('style'), { textContent: STYLE }));
  }
  const btn = (act, label, cls = 'btn ghost') => `<button type="button" class="${cls}" data-s12="${act}">${esc(label)}</button>`;
  const on = (pane, handlers) => pane.addEventListener('click', (e) => {
    const b = e.target.closest('button[data-s12]');
    if (b && handlers[b.dataset.s12]) handlers[b.dataset.s12](b);
  });

  // ---------- HEIC to JPG (and make photos smaller) ----------
  const PHOTOS = 'image/*,.heic,.heif';
  const isPic = (f) => /^image\//.test(f.type) || /\.(jpe?g|png|webp|gif|bmp|avif|heic|heif)$/i.test(f.name);
  const isHeicName = (f) => /\.hei[cf]$/i.test(f.name) || /^image\/hei[cf]/.test(f.type);
  // One photo as a JPG: q 0..1, max = longest side in pixels (0 = as it is). A JPG that would come out bigger
  // than the photo it came from (already small) keeps the photo's own JPG instead.
  async function toJpg(f, q, max) {
    const from = f.heicSize || f.size;
    if (f.type === 'image/jpeg' && f.heicSize && q >= 0.92 && !max) return Object.assign(f, { note: `HEIC ${size(from)} → JPG ${size(f.size)}` });
    const bmp = await createImageBitmap(f, { imageOrientation: 'from-image' });
    const k = max ? Math.min(1, max / Math.max(bmp.width, bmp.height)) : 1;
    const w = Math.max(1, Math.round(bmp.width * k)), h = Math.max(1, Math.round(bmp.height * k));
    const c = Object.assign(document.createElement('canvas'), { width: w, height: h });
    const g = c.getContext('2d');
    g.fillStyle = '#fff';
    g.fillRect(0, 0, w, h);
    g.imageSmoothingQuality = 'high';
    g.drawImage(bmp, 0, 0, w, h);
    bmp.close?.();
    let blob = await new Promise((r) => c.toBlob(r, 'image/jpeg', q));
    c.width = c.height = 0;
    if (!blob) throw new Error('toBlob');
    if (blob.size >= f.size && f.type === 'image/jpeg' && k === 1) blob = f;
    const out = new File([blob], `${baseName(f.name)}.jpg`, { type: 'image/jpeg', lastModified: f.lastModified || Date.now() });
    out.note = `${f.heicSize ? 'HEIC ' : ''}${size(from)} → ${size(out.size)}${k < 1 ? ` · ${w}×${h}` : ''}`;
    return out;
  }
  function mountHeic(pane) {
    let pics = [];
    pane.innerHTML = `<p class="muted small" data-k="about"></p>
      <div class="s12-row">${btn('pick', t('Choose photos'))}<span class="small" data-k="n"></span></div>
      <div class="s12-row">
        <label><span data-k="q"></span><select data-s12="q"><option value="0.92"></option><option value="0.8" selected></option><option value="0.65"></option></select></label>
        <label><span data-k="max"></span><select data-s12="max"><option value="0" selected></option><option value="3840">3840 px (4K)</option><option value="1920">1920 px (Full HD)</option><option value="1280">1280 px</option></select></label>
      </div>
      <div class="s12-row">${btn('go', t('Make JPGs'), 'btn')}</div>`;
    $('[data-k=about]', pane).textContent = t('Turn iPhone photos (HEIC) into JPG that opens on any computer or phone, and make any photo smaller to send or upload. Many at once, done on this device. The place where a photo was taken is left out.');
    $('[data-k=q]', pane).textContent = t('Quality');
    $('[data-k=max]', pane).textContent = t('Size');
    const q = $('[data-s12=q]', pane).options;
    q[0].textContent = t('Best'); q[1].textContent = t('Smaller file'); q[2].textContent = t('Smallest file');
    $('[data-s12=max]', pane).options[0].textContent = t('Same size');
    const paint = () => {
      $('[data-k=n]', pane).textContent = pics.length ? t('{n} photos', { n: pics.length }) + ' · ' + size(pics.reduce((s, f) => s + (f.heicSize || f.size), 0)) : '';
      $('[data-s12=go]', pane).disabled = api.busy() || !pics.length;
    };
    const set = (fs) => {
      const left = fs.filter(isHeicName).length;
      pics = fs.filter((f) => isPic(f) && !isHeicName(f)).slice(0, 200);
      api.setResults([]);
      if (left) api.say(t('{n} iPhone photos (HEIC) could not be opened in this browser.', { n: left }));
      paint();
    };
    const run = async () => {
      if (api.busy() || !pics.length) return;
      api.setBusy(true);
      const qv = Number($('[data-s12=q]', pane).value) || 0.8, max = Number($('[data-s12=max]', pane).value) || 0;
      const out = [];
      let failed = 0;
      try {
        for (let i = 0; i < pics.length; i++) {
          api.say(t('Making JPG {i} of {n}…', { i: i + 1, n: pics.length }));
          try { out.push(await toJpg(pics[i], qv, max)); } catch { failed++; }
          await tick();
        }
        api.setResults(out);
        const before = pics.reduce((s, f) => s + (f.heicSize || f.size), 0), after = out.reduce((s, f) => s + f.size, 0);
        api.say(failed ? t('{n} pictures ready. {bad} could not be opened in this browser.', { n: out.length, bad: failed })
          : t('{n} pictures ready: {before} → {after}.', { n: out.length, before: size(before), after: size(after) }));
        stat('ftheic');
      } finally { api.setBusy(false); }
    };
    on(pane, { pick: () => api.pick(PHOTOS, set), go: run });
    return { paint, set, run, get pics() { return pics; } };
  }

  // ---------- File hash checker ----------
  // MD5 (RFC 1321) a piece at a time
  const MD5_K = new Int32Array(64).map((_, i) => Math.floor(Math.abs(Math.sin(i + 1)) * 0x100000000) | 0);
  const MD5_S = [7, 12, 17, 22, 5, 9, 14, 20, 4, 11, 16, 23, 6, 10, 15, 21];
  function md5() {
    const h = new Int32Array([0x67452301, 0xefcdab89 | 0, 0x98badcfe | 0, 0x10325476]);
    const w = new Int32Array(16);
    const tail = new Uint8Array(64);
    let tailLen = 0, total = 0;
    function block(b, o) {
      for (let i = 0; i < 16; i++) w[i] = b[o + i * 4] | (b[o + i * 4 + 1] << 8) | (b[o + i * 4 + 2] << 16) | (b[o + i * 4 + 3] << 24);
      let a = h[0], bb = h[1], c = h[2], d = h[3];
      for (let i = 0; i < 64; i++) {
        let f, g;
        if (i < 16) { f = (bb & c) | (~bb & d); g = i; }
        else if (i < 32) { f = (d & bb) | (~d & c); g = (5 * i + 1) & 15; }
        else if (i < 48) { f = bb ^ c ^ d; g = (3 * i + 5) & 15; }
        else { f = c ^ (bb | ~d); g = (7 * i) & 15; }
        const s = MD5_S[(i >> 4) * 4 + (i & 3)];
        const x = (a + f + MD5_K[i] + w[g]) | 0;
        a = d; d = c; c = bb;
        bb = (bb + ((x << s) | (x >>> (32 - s)))) | 0;
      }
      h[0] += a; h[1] += bb; h[2] += c; h[3] += d;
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
        const pad = new Uint8Array(tailLen < 56 ? 64 : 128);
        pad.set(tail.subarray(0, tailLen));
        pad[tailLen] = 0x80;
        const dv = new DataView(pad.buffer);
        dv.setUint32(pad.length - 8, (total * 8) >>> 0, true);
        dv.setUint32(pad.length - 4, Math.floor(total / 0x20000000), true);
        for (let o = 0; o < pad.length; o += 64) block(pad, o);
        return [...new Uint8Array(h.buffer)].map((x) => x.toString(16).padStart(2, '0')).join('');
      },
    };
  }
  // SHA-1 a piece at a time
  function sha1() {
    const h = new Int32Array([0x67452301, 0xefcdab89 | 0, 0x98badcfe | 0, 0x10325476, 0xc3d2e1f0 | 0]);
    const w = new Int32Array(80);
    const tail = new Uint8Array(64);
    let tailLen = 0, total = 0;
    function block(b, o) {
      for (let i = 0; i < 16; i++) w[i] = (b[o + i * 4] << 24) | (b[o + i * 4 + 1] << 16) | (b[o + i * 4 + 2] << 8) | b[o + i * 4 + 3];
      for (let i = 16; i < 80; i++) { const x = w[i - 3] ^ w[i - 8] ^ w[i - 14] ^ w[i - 16]; w[i] = (x << 1) | (x >>> 31); }
      let a = h[0], bb = h[1], c = h[2], d = h[3], e = h[4];
      for (let i = 0; i < 80; i++) {
        const f = i < 20 ? ((bb & c) | (~bb & d)) + 0x5a827999 : i < 40 ? (bb ^ c ^ d) + 0x6ed9eba1 : i < 60 ? ((bb & c) | (bb & d) | (c & d)) + 0x8f1bbcdc : (bb ^ c ^ d) + 0xca62c1d6;
        const x = (((a << 5) | (a >>> 27)) + f + e + w[i]) | 0;
        e = d; d = c; c = (bb << 30) | (bb >>> 2); bb = a; a = x;
      }
      h[0] += a; h[1] += bb; h[2] += c; h[3] += d; h[4] += e;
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
        const pad = new Uint8Array(tailLen < 56 ? 64 : 128);
        pad.set(tail.subarray(0, tailLen));
        pad[tailLen] = 0x80;
        const dv = new DataView(pad.buffer);
        dv.setUint32(pad.length - 8, Math.floor(total / 0x20000000));
        dv.setUint32(pad.length - 4, (total * 8) >>> 0);
        for (let o = 0; o < pad.length; o += 64) block(pad, o);
        return [...h].map((x) => (x >>> 0).toString(16).padStart(8, '0')).join('');
      },
    };
  }
  const isPhone = /Android|iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  const SHA512_MAX = (isPhone ? 64 : 256) * 1048576;
  const PIECE = 4 * 1048576;
  const ALGOS = ['MD5', 'SHA-1', 'SHA-256', 'SHA-512'];
  const BY_LENGTH = { 32: 'MD5', 40: 'SHA-1', 64: 'SHA-256', 128: 'SHA-512' };
  // { MD5, 'SHA-1', 'SHA-256', 'SHA-512' (or '' when too big for this browser) } of a file, onStep(0..1)
  async function hashFile(file, onStep = () => {}) {
    await loadScript('/sha256.js?v=1');
    const hs = [md5(), sha1(), window.Sha256.create()];
    const small = file.size <= SHA512_MAX && !!crypto.subtle;
    const whole = small ? [] : null;
    for (let at = 0; at < file.size || at === 0; at += PIECE) {
      const b = new Uint8Array(await file.slice(at, at + PIECE).arrayBuffer());
      for (const h of hs) h.update(b);
      if (whole) whole.push(b);
      onStep(Math.min(1, (at + PIECE) / Math.max(1, file.size)));
      await tick();
      if (!file.size) break;
    }
    let s512 = '';
    if (whole) {
      const buf = whole.length === 1 ? whole[0] : await new Blob(whole).arrayBuffer();
      s512 = [...new Uint8Array(await crypto.subtle.digest('SHA-512', buf))].map((x) => x.toString(16).padStart(2, '0')).join('');
    }
    return { MD5: hs[0].digest(), 'SHA-1': hs[1].digest(), 'SHA-256': hs[2].digest(), 'SHA-512': s512 };
  }
  const cleanHash = (s) => String(s || '').trim().toLowerCase().replace(/^(md5|sha-?1|sha-?256|sha-?512)\s*[:=]?\s*/, '').replace(/[\s:-]/g, '');
  function mountHash(pane) {
    let files = [];
    let done = [];   // [{ file, h }]
    pane.innerHTML = `<p class="muted small" data-k="about"></p>
      <div class="s12-row">${btn('pick', t('Choose files'))}<span class="small" data-k="n"></span></div>
      <div class="s12-row"><input type="text" data-k="want" autocomplete="off" spellcheck="false" dir="ltr"></div>
      <div class="s12-row">${btn('go', t('Check'), 'btn')}${btn('list', t('Save a .sha256 list'))}</div>
      <p class="s12-verdict" data-k="verdict" role="status"></p>
      <div class="s12-hashes" data-k="out"></div>`;
    $('[data-k=about]', pane).textContent = t('See the MD5, SHA-1, SHA-256 and SHA-512 of any file, and check that a download is complete and not changed: paste the hash the website gives. Big files work too. Done on this device.');
    const want = $('[data-k=want]', pane);
    want.placeholder = t('Paste the hash to compare (optional)');
    want.setAttribute('aria-label', want.placeholder);
    const verdict = $('[data-k=verdict]', pane);
    const judge = () => {
      const w = cleanHash(want.value);
      const algo = BY_LENGTH[w.length];
      verdict.className = 's12-verdict';
      verdict.textContent = '';
      for (const el of pane.querySelectorAll('.s12-h')) el.classList.remove('ok');
      if (done.length > 1 && !w) {
        const same = done.every((d) => d.h['SHA-256'] === done[0].h['SHA-256']);
        verdict.textContent = same ? t('✓ The files are the same.') : t('These files are different.');
        verdict.classList.add(same ? 'ok' : 'bad');
        return;
      }
      if (!w || !done.length) return;
      if (!algo || !/^[0-9a-f]+$/.test(w)) { verdict.textContent = t('This doesn\'t look like an MD5, SHA-1, SHA-256 or SHA-512 hash.'); verdict.classList.add('bad'); return; }
      const hit = done.find((d) => d.h[algo] === w);
      if (hit) {
        verdict.textContent = t('✓ It matches ({algo}): {name} is complete and not changed.', { algo, name: hit.file.name });
        verdict.classList.add('ok');
        pane.querySelector(`.s12-h[data-i="${done.indexOf(hit)}"][data-algo="${algo}"]`)?.classList.add('ok');
      } else if (algo === 'SHA-512' && done.some((d) => !d.h[algo])) {
        verdict.textContent = t('This file is too big for SHA-512 in this browser. Use SHA-256 if the website gives it.');
        verdict.classList.add('bad');
      } else {
        verdict.textContent = t('✕ It does not match ({algo}). The file may be broken or changed: download it again.', { algo });
        verdict.classList.add('bad');
      }
    };
    want.addEventListener('input', judge);
    const show = () => {
      const out = $('[data-k=out]', pane);
      out.innerHTML = done.map((d, i) => `<div class="s12-file"><b>${esc(d.file.name)} · ${esc(size(d.file.size))}</b>`
        + ALGOS.filter((a) => d.h[a]).map((a) => `<div class="s12-h" data-i="${i}" data-algo="${a}"><span class="small">${a}</span><code>${d.h[a]}</code><button type="button" data-copy="${d.h[a]}">${esc(t('Copy'))}</button></div>`).join('')
        + '</div>').join('');
      judge();
    };
    pane.addEventListener('click', (e) => { const b = e.target.closest('button[data-copy]'); if (b) copy(b.dataset.copy); });
    const paint = () => {
      $('[data-k=n]', pane).textContent = files.length ? t('{n} files', { n: files.length }) + ' · ' + size(files.reduce((s, f) => s + f.size, 0)) : '';
      $('[data-s12=go]', pane).disabled = api.busy() || !files.length;
      $('[data-s12=list]', pane).disabled = api.busy() || !done.length;
    };
    const run = async () => {
      if (api.busy() || !files.length) return;
      api.setBusy(true);
      done = [];
      show();
      try {
        const all = files.reduce((s, f) => s + f.size, 0) || 1;
        let before = 0;
        for (const f of files) {
          const h = await hashFile(f, (p) => api.say(t('Reading {name}… {pct}%', { name: f.name, pct: Math.round(((before + p * f.size) / all) * 100) })));
          before += f.size;
          done.push({ file: f, h });
          show();
        }
        api.say(t('Done: {n} files.', { n: done.length }));
        stat('fthash');
      } catch (err) {
        console.warn('hash', err);
        api.say(t('Something went wrong. Try again.'));
      } finally { api.setBusy(false); }
    };
    const set = (fs) => { files = fs.slice(0, 50); done = []; api.setResults([]); show(); paint(); if (files.length) run(); };
    const list = () => {
      if (!done.length) return;
      const text = done.map((d) => `${d.h['SHA-256']}  ${d.file.name}`).join('\n') + '\n';
      const name = done.length === 1 ? `${done[0].file.name}.sha256` : 'checksums.sha256';
      api.setResults([new File([text], name, { type: 'text/plain' })]);
    };
    on(pane, { pick: () => api.pick('', set), go: run, list });
    return { paint, set, run, judge, get done() { return done; }, want };
  }

  // ---------- My IP and WebRTC test ----------
  const isPrivateV4 = (a) => /^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|169\.254\.|100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\.)/.test(a);
  const isV4 = (a) => /^\d+\.\d+\.\d+\.\d+$/.test(a);
  const isLocalV6 = (a) => /^(fe80:|fc|fd)/i.test(a);
  async function gather() {
    if (!window.RTCPeerConnection) return null;
    const pc = new RTCPeerConnection(typeof RTC_CONFIG === 'object' ? RTC_CONFIG : { iceServers: [{ urls: 'stun:stun.l.google.com:19302' }] });
    const found = [];
    pc.onicecandidate = (e) => { if (e.candidate && e.candidate.candidate) found.push(e.candidate.candidate); };
    pc.createDataChannel('ip');
    await pc.setLocalDescription(await pc.createOffer());
    await new Promise((resolve) => {
      const timer = setTimeout(resolve, 6000);
      pc.onicegatheringstatechange = () => { if (pc.iceGatheringState === 'complete') { clearTimeout(timer); resolve(); } };
    });
    pc.close();
    return found.map((c) => { const p = c.split(' '); return { address: p[4] || '', type: p[p.indexOf('typ') + 1] || '', proto: (p[2] || '').toLowerCase() }; });
  }
  // What the test found, as rows { state: ok|warn|bad|info, title, detail }
  function judgeIp(site, cands) {
    const rows = [];
    const uniq = (a) => [...new Set(a)];
    if (!cands) {
      rows.push({ state: 'bad', title: t('WebRTC is off in this browser'), detail: t('Video calls and direct transfers can\'t work here, but WebRTC can\'t show your address either.') });
      return rows;
    }
    const hosts = cands.filter((c) => c.type === 'host').map((c) => c.address);
    const local = uniq(hosts.filter((a) => isPrivateV4(a) || isLocalV6(a)));
    const mdns = hosts.some((a) => a.endsWith('.local'));
    const pub = uniq([...cands.filter((c) => c.type === 'srflx').map((c) => c.address), ...hosts.filter((a) => !a.endsWith('.local') && !isPrivateV4(a) && !isLocalV6(a))]);
    const relay = cands.some((c) => c.type === 'relay');
    if (!cands.length) rows.push({ state: 'warn', title: t('WebRTC found no address'), detail: t('A VPN, a firewall or a privacy add-on may be blocking it.') });
    if (local.length) rows.push({ state: 'warn', title: t('Websites can see your local address'), detail: local.join(', ') });
    else if (mdns) rows.push({ state: 'ok', title: t('Your local address is hidden'), detail: t('This browser shows websites a random name instead.') });
    if (pub.length) {
      const leak = site && pub.some((a) => a !== site && isV4(a) === isV4(site));
      rows.push(leak
        ? { state: 'bad', title: t('WebRTC leak: a different address shows'), detail: t('Websites see {a}, but WebRTC shows {b}. If you use a VPN, WebRTC goes around it: turn on its WebRTC protection.', { a: site, b: pub.join(', ') }) }
        : { state: 'ok', title: t('WebRTC shows the same address (no leak)'), detail: pub.join(', ') });
      rows.push({ state: 'ok', title: t('Direct connections work (UDP)'), detail: '' });
    } else if (cands.length) {
      rows.push({ state: 'warn', title: t('UDP to the internet is blocked'), detail: t('Devices on other networks will connect through the server. On the same Wi-Fi a direct connection can still work.') });
    }
    if (relay) rows.push({ state: 'ok', title: t('TURN server available'), detail: '' });
    return rows;
  }
  function mountIp(pane) {
    let running = false;
    pane.innerHTML = `<p class="muted small" data-k="about"></p>
      <p class="small" data-k="seen"></p>
      <div class="s12-ip" data-k="ip" aria-live="polite"></div>
      <p class="muted small" data-k="kind"></p>
      <ul class="s12-list" data-k="rows"></ul>
      <div class="s12-row">${btn('copy', t('Copy my IP'))}${btn('again', t('Test again'))}${btn('full', t('Full connection check'))}</div>`;
    $('[data-k=about]', pane).textContent = t('See your public IP address and test WebRTC: what websites and video calls can see, and whether your VPN leaks your real address. Done in this browser.');
    $('[data-k=seen]', pane).textContent = t('Your IP address, as websites see it:');
    const site = () => (typeof myPublicIp === 'string' && myPublicIp) || '';
    const paintIp = () => {
      const ip = site();
      $('[data-k=ip]', pane).textContent = ip || '…';
      const online = typeof ws === 'object' && ws && ws.readyState === 1;
      $('[data-k=kind]', pane).textContent = ip ? (isV4(ip) ? 'IPv4' : 'IPv6') : online ? '' : t('Not connected to the OmniBeam server');
    };
    const run = async () => {
      if (running) return;
      running = true;
      paintIp();
      const rows = $('[data-k=rows]', pane);
      rows.innerHTML = `<li class="info"><b>${esc(t('Testing WebRTC…'))}</b></li>`;
      let cands = null;
      try { cands = await gather(); } catch { cands = []; }
      paintIp();
      rows.innerHTML = judgeIp(site(), cands).map((r) => `<li class="${r.state}"><b>${esc(r.title)}</b>${r.detail ? `<span>${esc(r.detail)}</span>` : ''}</li>`).join('');
      running = false;
      stat('ftmyip');
    };
    on(pane, {
      copy: () => (site() ? copy(site()) : toast(t('Not connected to the OmniBeam server'))),
      again: run,
      full: () => { try { runConnectionCheck(); } catch {} },
    });
    run();
    return { paint: paintIp, run, judge: judgeIp };
  }

  // ---------- Clean up text ----------
  // Parts of a link that only say where it was clicked (ads, newsletters, shares), not what it shows
  const TRACK = /^(utm_[a-z_]+|fbclid|gclid|gclsrc|dclid|gbraid|wbraid|msclkid|yclid|twclid|ttclid|li_fat_id|igshid|igsh|mc_cid|mc_eid|_hsenc|_hsmi|hsctatracking|mkt_tok|vero_id|oly_anon_id|oly_enc_id|rb_clickid|s_cid|_ga|_gl|ref_src|ref_url|si|spm|scm|share_id|sharer_id|wt_mc|cmpid|icid|trk|trkCampaign|sc_campaign|sc_channel|ncid|ocid)$/i;
  // Redirect links (Google, Facebook, Instagram, Outlook safe links...): the real link inside them
  function unwrap(u) {
    const host = u.hostname.replace(/^www\./, '');
    const get = (k) => u.searchParams.get(k);
    let inner = null;
    if (/^google\.[a-z.]+$/.test(host) && u.pathname === '/url') inner = get('q') || get('url');
    else if (/^(l|lm)\.(facebook|instagram|messenger)\.com$/.test(host)) inner = get('u');
    else if (/safelinks\.protection\.outlook\.com$/.test(host)) inner = get('url');
    else if (host === 'youtube.com' && u.pathname === '/redirect') inner = get('q');
    else if (host === 'out.reddit.com') inner = get('url');
    else if (host === 'href.li') inner = u.search.slice(1);
    if (inner && /^https?:\/\//i.test(inner)) { try { return new URL(inner); } catch {} }
    return null;
  }
  function cleanLink(s) {
    let u;
    try { u = new URL(s); } catch { return s; }
    for (let i = 0; i < 3; i++) { const v = unwrap(u); if (!v) break; u = v; }
    for (const k of [...u.searchParams.keys()]) if (TRACK.test(k)) u.searchParams.delete(k);
    if (/(^|\.)amazon\.[a-z.]+$/.test(u.hostname)) { u.pathname = u.pathname.replace(/\/ref=[^/]*$/, ''); for (const k of [...u.searchParams.keys()]) if (/^(ref|ref_|pf_rd_.*|pd_rd_.*|content-id|psc|th|crid|sprefix|qid|sr|keywords|dib|dib_tag)$/.test(k)) u.searchParams.delete(k); }
    if (/(^|\.)(youtube\.com|youtu\.be)$/.test(u.hostname)) u.searchParams.delete('feature');
    let out = u.toString();
    if (!u.search && out.endsWith('?')) out = out.slice(0, -1);
    if (u.hash === '#' || /#:~:text=/.test(out)) out = out.replace(/#(:~:text=.*)?$/, '');
    return out;
  }
  const LINK_RE = /\bhttps?:\/\/[^\s<>"'`]+/gi;
  // Trailing punctuation after a link in a sentence is not part of it
  const cleanLinks = (text) => String(text).replace(LINK_RE, (m) => { const end = m.match(/[).,;:!?\]]+$/)?.[0] || ''; return cleanLink(m.slice(0, m.length - end.length)) + end; });
  function formatJson(text, indent = 2) {
    const v = JSON.parse(text);
    return JSON.stringify(v, null, indent);
  }
  function plain(text) {
    let s = String(text);
    if (/<\/?(p|div|br|span|b|i|a|li|ul|ol|h\d|table|tr|td|strong|em)\b[^>]*>/i.test(s)) {
      s = s.replace(/<(br|\/p|\/div|\/li|\/h\d|\/tr)\b[^>]*>/gi, '\n').replace(/<li\b[^>]*>/gi, '• ').replace(/<[^>]+>/g, '');
      const ta = document.createElement('textarea');
      ta.innerHTML = s;
      s = ta.value;
    }
    return s
      .replace(/\r\n?/g, '\n')
      .replace(/[\u200B-\u200D\u2060\uFEFF\u00AD]/g, '')                 // invisible characters
      .replace(/[\u00A0\u2000-\u200A\u202F\u205F\u3000\t]/g, ' ')       // odd spaces and tabs
      .replace(/[\u2018\u2019\u201A\u2032]/g, "'").replace(/[\u201C\u201D\u201E\u2033]/g, '"')
      .replace(/\u2026/g, '...').replace(/[\u2013\u2014]/g, '-')
      .split('\n').map((l) => l.replace(/ {2,}/g, ' ').trim()).join('\n')
      .replace(/\n{3,}/g, '\n\n')
      .trim();
  }
  // Lines broken in the middle of sentences (copied from a PDF or an email) joined back into paragraphs
  const joinLines = (text) => plain(text).split(/\n{2,}/).map((p) => p.replace(/-\n(?=\p{Ll})/gu, '').replace(/\n/g, ' ')).join('\n\n');
  const looksJson = (s) => /^\s*[[{]/.test(s) && /[\]}]\s*$/.test(s);
  // One tap: JSON formatted, links cleaned, everything else plain
  function autoClean(text) {
    const s = String(text);
    if (looksJson(s)) { try { return { text: formatJson(s), kind: 'json' }; } catch {} }
    const links = s.match(LINK_RE) || [];
    const out = plain(cleanLinks(s));
    return { text: out, kind: links.length ? 'links' : 'text' };
  }
  function mountClean(pane) {
    let undo = null;
    pane.innerHTML = `<p class="muted small" data-k="about"></p>
      <textarea class="s12-box" data-k="box" spellcheck="false" autocomplete="off"></textarea>
      <div class="s12-row">${btn('auto', t('Clean up'), 'btn')}${btn('paste', t('Paste'))}${btn('copy', t('Copy'))}${btn('undo', t('Undo'))}</div>
      <div class="s12-row">${btn('json', t('Format JSON'))}${btn('mini', t('Compact JSON'))}${btn('links', t('Clean links'))}${btn('plain', t('Plain text'))}${btn('join', t('Join broken lines'))}${btn('dec', t('Decode link'))}${btn('enc', t('Encode link'))}${btn('file', t('Save as a .txt file'))}</div>
      <p class="muted small" data-k="count"></p>`;
    $('[data-k=about]', pane).textContent = t('Paste text and tap Clean up: JSON is formatted, links lose their tracking parts (utm_, fbclid…), and other text becomes plain text without invisible characters, odd spaces or extra blank lines. Done on this device.');
    const box = $('[data-k=box]', pane);
    box.placeholder = t('Paste or type text here');
    box.setAttribute('aria-label', box.placeholder);
    const count = () => {
      const s = box.value;
      $('[data-k=count]', pane).textContent = s ? t('{c} characters · {w} words · {l} lines', { c: s.length, w: (s.match(/\S+/g) || []).length, l: s.split('\n').length }) : '';
    };
    box.addEventListener('input', () => { count(); paint(); });
    const paint = () => {
      const empty = !box.value.trim();
      for (const b of pane.querySelectorAll('[data-s12]')) if (!['paste', 'undo'].includes(b.dataset.s12)) b.disabled = empty;
      $('[data-s12=undo]', pane).disabled = undo === null;
    };
    const put = (text, msg) => {
      if (text === box.value) { api.say(t('Nothing to clean: the text is already tidy.')); return; }
      undo = box.value;
      box.value = text;
      count();
      paint();
      api.say(msg || '');
      stat('fttxclean');
    };
    const tryJson = (fn) => { try { put(fn(box.value), t('Done: valid JSON.')); } catch (err) { api.say(t('Not valid JSON: {err}', { err: String(err.message || err).replace(/^JSON\.parse: /, '') })); } };
    const set = (text) => { undo = null; box.value = String(text || ''); count(); paint(); api.setResults([]); api.say(''); };
    on(pane, {
      auto: () => {
        const r = autoClean(box.value);
        put(r.text, r.kind === 'json' ? t('Done: valid JSON.') : r.kind === 'links' ? t('Done: links cleaned and text tidied.') : t('Done: plain text.'));
      },
      paste: () => (navigator.clipboard?.readText ? navigator.clipboard.readText().then((s) => { set(s); }, () => { box.focus(); toast(t('Press Ctrl+V or hold and Paste in the box.')); }) : box.focus()),
      copy: () => copy(box.value),
      undo: () => { if (undo === null) return; box.value = undo; undo = null; count(); paint(); api.say(''); },
      json: () => tryJson((s) => formatJson(s)),
      mini: () => tryJson((s) => JSON.stringify(JSON.parse(s))),
      links: () => put(cleanLinks(box.value), t('Done: links cleaned.')),
      plain: () => put(plain(box.value), t('Done: plain text.')),
      join: () => put(joinLines(box.value), t('Done: plain text.')),
      dec: () => { try { put(decodeURIComponent(box.value.replace(/\+/g, ' '))); } catch { api.say(t('This can\'t be decoded.')); } },
      enc: () => put(encodeURIComponent(box.value)),
      file: () => api.setResults([new File([box.value], `${t('Text')} ${new Date().toISOString().slice(0, 10)}.txt`, { type: 'text/plain' })]),
    });
    // Text handed over from Clipboard history or a received message (later-ui.js openTextClean)
    const take = () => { if (typeof window.obCleanText === 'string') { set(window.obCleanText); window.obCleanText = null; } };
    take();
    count();
    return { paint, set, take, box, auto: () => pane.querySelector('[data-s12=auto]').click() };
  }

  // ---------- File tools panes ----------
  const MOUNTS = { heic: mountHeic, hash: mountHash, myip: mountIp, txclean: mountClean };
  const panes = {};
  function mount(name, pane, a) {
    api = a;
    style();
    if (panes[name] || !MOUNTS[name]) { panes[name]?.take?.(); return panes[name]; }
    panes[name] = MOUNTS[name](pane);
    panes[name].paint();
    return panes[name];
  }
  const paint = () => { for (const p of Object.values(panes)) p.paint(); };
  window.Super12 = { mount, paint, panes, md5, sha1, hashFile, cleanLink, cleanLinks, plain, joinLines, autoClean, judgeIp, toJpg };
})();
