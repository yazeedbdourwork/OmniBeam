// OmniBeam: Scan a QR code with this device's camera, inside OmniBeam (⋯ menu → Scan a QR code, Q on a computer, or
// "Scan a code with this camera" in the pairing window). Loaded by app.js when first used. (2026-11-29)
//   - The camera's picture is read a few times a second: the browser's own BarcodeDetector where it has one (Chrome
//     on Android, Edge, Chrome on Mac), otherwise jsQR (public/jsqr.js, Apache-2.0, loaded on first use). A picture
//     of a code (a screenshot) can be chosen instead of the camera.
//   - An OmniBeam pairing code (the QR of another device, a TV, a room or a team room) pairs or joins straight away,
//     the same as opening its link (app.js: joinCodeFromLink), without leaving this page.
//   - A Wi-Fi code (WIFI:S:…;P:…;;) shows the network name and its password with Copy.
//   - A link: Open link, Copy, or Send to a device that is here. Any other text: Copy or Send.
// Nothing leaves this device: the camera's picture is only read here, and only what was read is sent, when asked.
// It uses app.js's helpers ($, t, toast, peers, loadScript, openLink…) directly.
'use strict';
(function () {
  const JSQR = '/jsqr.js?v=1.4.0';
  const STYLE = `
.qrscan-dialog { width: min(480px, 100vw); max-width: 100vw; max-height: 100dvh; }
@media (max-width: 520px) { .qrscan-dialog { width: 100vw; margin: 0; border-radius: 0; height: 100dvh; } }
.qs-cam { position: relative; width: 100%; aspect-ratio: 1; max-height: 56dvh; border-radius: 16px; overflow: hidden; background: #000; }
.qs-cam video { width: 100%; height: 100%; object-fit: cover; display: block; }
.qs-cam .qs-frame { position: absolute; inset: 16%; border: 3px solid rgba(255,255,255,.9); border-radius: 18px; box-shadow: 0 0 0 999px rgba(0,0,0,.35); pointer-events: none; }
.qs-cam[hidden], .qs-result[hidden] { display: none; }
.qs-result { padding: 12px; border-radius: 14px; background: rgba(127,127,127,.1); margin: 8px 0; }
.qs-result .qs-kind { font-size: 13px; opacity: .75; margin: 0 0 4px; }
.qs-result .qs-text { margin: 0; overflow-wrap: anywhere; white-space: pre-wrap; unicode-bidi: plaintext; max-height: 30dvh; overflow-y: auto; font-weight: 600; }
.qs-result dl { display: grid; grid-template-columns: auto 1fr; gap: 4px 10px; margin: 0; }
.qs-result dt { opacity: .75; }
.qs-result dd { margin: 0; font-weight: 600; overflow-wrap: anywhere; }
.qs-acts, .qs-send { display: flex; gap: 8px; flex-wrap: wrap; margin-top: 10px; }
.qs-send select { flex: 1 1 160px; padding: 9px 10px; border-radius: 12px; border: 1px solid rgba(127,127,127,.35); background: transparent; color: inherit; font: inherit; }
.qs-state { min-height: 1.4em; margin: 8px 0; }
.qrscan-dialog .row { flex-wrap: wrap; }
`;
  let dlg = null;
  let stream = null;
  let timer = 0;
  let detector = null;
  let busy = false;
  let found = '';
  let canvas = null;

  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  function dialog() {
    if (dlg) return dlg;
    const s = document.createElement('style');
    s.textContent = STYLE;
    document.head.appendChild(s);
    dlg = document.createElement('dialog');
    dlg.id = 'dlg-qrscan';
    dlg.className = 'qrscan-dialog';
    dlg.setAttribute('aria-labelledby', 'qs-title');
    dlg.innerHTML = `<h3 id="qs-title">${esc(t('Scan a QR code'))}</h3>
      <p class="muted small">${esc(t('Point the camera at a QR code. OmniBeam pairing codes pair at once; links and text can be opened, copied or sent to a device.'))}</p>
      <div class="qs-cam"><video playsinline muted autoplay></video><div class="qs-frame" aria-hidden="true"></div></div>
      <p class="qs-state" role="status" aria-live="polite"></p>
      <div class="qs-result" hidden></div>
      <div class="row">
        <button type="button" class="btn ghost" data-act="pic">${esc(t('Choose a picture'))}</button>
        <button type="button" class="btn ghost" data-act="again" hidden>${esc(t('Scan again'))}</button>
        <button type="button" class="btn ghost" data-act="close">${esc(t('Close'))}</button>
      </div>`;
    document.body.appendChild(dlg);
    dlg.addEventListener('close', stop);
    dlg.addEventListener('click', (e) => {
      const b = e.target.closest('button');
      if (!b) return;
      const act = b.dataset.act;
      if (act === 'close') dlg.close();
      else if (act === 'again') start();
      else if (act === 'pic') pickPicture();
      else if (act === 'open') { if (!openLink(found)) toast(t('Your browser blocked the new tab. Tap the link itself instead.')); }
      else if (act === 'copy') copy(found);
      else if (act === 'copy-pass') copy(b.dataset.v || '');
      else if (act === 'send') sendTo();
    });
    return dlg;
  }
  const say = (text) => { $('.qs-state', dlg).textContent = text; };
  function copy(text) {
    navigator.clipboard.writeText(text).then(() => toast(t('Copied to clipboard')), () => toast(t('Could not copy')));
  }

  // ---- Reading a picture: BarcodeDetector, or jsQR ----
  async function reader() {
    if (detector === null) {
      detector = false;
      try {
        if ('BarcodeDetector' in window && (await window.BarcodeDetector.getSupportedFormats()).includes('qr_code')) detector = new window.BarcodeDetector({ formats: ['qr_code'] });
      } catch {}
    }
    if (!detector && !window.jsQR) await loadScript(JSQR);
  }
  // source: a video or an image (or ImageBitmap). Returns the text of a code it finds, or ''.
  async function read(source, w, h) {
    if (detector) {
      try {
        const codes = await detector.detect(source);
        const c = codes.find((x) => x.rawValue);
        if (c) return c.rawValue;
        return '';
      } catch { detector = false; if (!window.jsQR) await loadScript(JSQR); }
    }
    if (!window.jsQR || !w || !h) return '';
    const k = Math.min(1, 800 / Math.max(w, h));
    const cw = Math.max(1, Math.round(w * k)), ch = Math.max(1, Math.round(h * k));
    canvas = canvas || document.createElement('canvas');
    canvas.width = cw;
    canvas.height = ch;
    const g = canvas.getContext('2d', { willReadFrequently: true });
    g.drawImage(source, 0, 0, cw, ch);
    const img = g.getImageData(0, 0, cw, ch);
    const code = window.jsQR(img.data, cw, ch, { inversionAttempts: 'attemptBoth' });
    return code && code.data ? code.data : '';
  }

  // ---- The camera ----
  async function start() {
    found = '';
    $('.qs-result', dlg).hidden = true;
    $('[data-act=again]', dlg).hidden = true;
    const cam = $('.qs-cam', dlg);
    cam.hidden = false;
    if (!navigator.mediaDevices?.getUserMedia) { cam.hidden = true; return say(t('This browser can\'t use the camera here. Choose a picture of the code instead.')); }
    say(t('Starting the camera…'));
    try {
      await reader();
      stop();
      stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 }, height: { ideal: 720 } }, audio: false });
      if (!dlg.open) return stop();
      const v = $('video', dlg);
      v.srcObject = stream;
      await v.play().catch(() => {});
      say(t('Looking for a QR code…'));
      tick();
    } catch (err) {
      cam.hidden = true;
      say(err && err.name === 'NotAllowedError' ? t('The camera is blocked for this site. Allow it in the browser\'s site settings, or choose a picture of the code.')
        : t('Could not start the camera. Choose a picture of the code instead.'));
    }
  }
  function stop() {
    clearTimeout(timer);
    timer = 0;
    if (stream) for (const tr of stream.getTracks()) tr.stop();
    stream = null;
    const v = dlg && $('video', dlg);
    if (v) v.srcObject = null;
  }
  function tick() {
    timer = setTimeout(async () => {
      if (!stream || !dlg.open) return;
      const v = $('video', dlg);
      if (!busy && v.readyState >= 2 && v.videoWidth) {
        busy = true;
        try {
          const text = await read(v, v.videoWidth, v.videoHeight);
          if (text) { busy = false; return got(text); }
        } catch {}
        busy = false;
      }
      tick();
    }, 180);
  }
  function pickPicture() {
    const input = Object.assign(document.createElement('input'), { type: 'file', accept: 'image/*' });
    input.onchange = async () => {
      const f = input.files[0];
      input.remove();
      if (!f) return;
      say(t('Reading the picture…'));
      try {
        await reader();
        const bmp = await createImageBitmap(f);
        let text = '';
        try { text = await read(bmp, bmp.width, bmp.height); } finally { bmp.close?.(); }
        if (text) got(text);
        else say(t('No QR code found in this picture. Try a sharper picture, closer to the code.'));
      } catch {
        say(t('This picture could not be opened.'));
      }
    };
    input.click();
  }

  // ---- What the code says ----
  // An OmniBeam pairing link of this site: its part after # is what pairs (see joinCodeFromLink in app.js)
  function pairingHash(text) {
    try {
      const u = new URL(text);
      if (u.origin !== location.origin && !/(^|\.)omnibeam\.site$/.test(u.hostname)) return '';
      return /^#.*(qr=[0-9a-f]{64}|pair=\d{6}|room=[a-z]{5}|team=[0-9a-f]{64})/i.test(u.hash) ? u.hash : '';
    } catch { return ''; }
  }
  // WIFI:T:WPA;S:name;P:password;H:false;;  (\ escapes ; , : \ and ")
  function wifiOf(text) {
    if (!/^WIFI:/i.test(text)) return null;
    const out = {};
    const body = text.slice(5);
    let key = '', val = '', inVal = false;
    for (let i = 0; i < body.length; i++) {
      const c = body[i];
      if (c === '\\' && i + 1 < body.length) { (inVal ? (val += body[++i]) : (key += body[++i])); continue; }
      if (!inVal && c === ':') { inVal = true; continue; }
      if (c === ';') { if (key) out[key.toUpperCase()] = val; key = ''; val = ''; inVal = false; continue; }
      if (inVal) val += c; else key += c;
    }
    if (key && inVal) out[key.toUpperCase()] = val;
    return out.S !== undefined ? { ssid: out.S, pass: out.P || '', type: out.T || '' } : null;
  }
  const isUrl = (text) => /^https?:\/\/\S+$/i.test(text.trim());
  function got(text) {
    stop();
    text = String(text).slice(0, 4000);
    found = text;
    navigator.vibrate?.(40);
    $('.qs-cam', dlg).hidden = true;
    $('[data-act=again]', dlg).hidden = false;
    // One of the moving codes of "Send with no internet" (super3.js QrBeam): its own window reads the rest
    if (/^OBQ1\//.test(text)) {
      dlg.close();
      window.loadSuper3?.().then(() => window.QrBeam.open('get'), (err) => toast(err.message));
      return;
    }
    const hash = pairingHash(text);
    if (hash) {
      say(t('OmniBeam code found.'));
      dlg.close();
      // As if its link had been opened here: pairs with the device, or joins the room
      location.hash = hash;
      if (typeof joinCodeFromLink === 'function') joinCodeFromLink();
      return;
    }
    say('');
    const box = $('.qs-result', dlg);
    box.hidden = false;
    const wifi = wifiOf(text);
    const list = [...peers.values()];
    const sendRow = list.length ? `<div class="qs-send"><select aria-label="${esc(t('Send to'))}">${list.map((p) => `<option value="${esc(p.info.id)}">${esc(p.info.name)}</option>`).join('')}</select><button type="button" class="btn" data-act="send">${esc(t('Send'))}</button></div>` : '';
    if (wifi) {
      box.innerHTML = `<p class="qs-kind">📶 ${esc(t('Wi-Fi network'))}</p><dl><dt>${esc(t('Network'))}</dt><dd></dd>${wifi.pass ? `<dt>${esc(t('Password'))}</dt><dd></dd>` : ''}</dl>
        <div class="qs-acts">${wifi.pass ? `<button type="button" class="btn" data-act="copy-pass">${esc(t('Copy password'))}</button>` : ''}</div>`;
      const dds = box.querySelectorAll('dd');
      dds[0].textContent = wifi.ssid;
      if (wifi.pass) { dds[1].textContent = wifi.pass; box.querySelector('[data-act=copy-pass]').dataset.v = wifi.pass; }
      found = wifi.pass ? `${t('Wi-Fi network')}: ${wifi.ssid}\n${t('Password')}: ${wifi.pass}` : `${t('Wi-Fi network')}: ${wifi.ssid}`;
      box.insertAdjacentHTML('beforeend', sendRow);
    } else if (isUrl(text)) {
      box.innerHTML = `<p class="qs-kind">🔗 ${esc(t('Link'))}</p><p class="qs-text"></p>
        <div class="qs-acts"><button type="button" class="btn" data-act="open">${esc(t('Open link'))}</button><button type="button" class="btn ghost" data-act="copy">${esc(t('Copy'))}</button></div>${sendRow}`;
      $('.qs-text', box).textContent = text;
    } else {
      box.innerHTML = `<p class="qs-kind">📝 ${esc(t('Text'))}</p><p class="qs-text"></p>
        <div class="qs-acts"><button type="button" class="btn ghost" data-act="copy">${esc(t('Copy'))}</button></div>${sendRow}`;
      $('.qs-text', box).textContent = text;
    }
  }
  function sendTo() {
    const sel = $('.qs-send select', dlg);
    const p = sel && peers.get(sel.value);
    if (!p) return toast(t('No device here yet'));
    p.sendText(found);
    toast(t('Sent to {name}', { name: p.info.name }));
  }

  function open() {
    dialog();
    if (!dlg.open) dlg.showModal();
    start();
  }
  window.QrScan = { open, wifiOf, pairingHash };
})();
