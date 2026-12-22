// OmniBeam: barcode scanner, teleprompter and LocalSend (2026-12-22), loaded from the ⋯ menu the first time one is
// used, and by super10.js when another device's message for them arrives ({t:'x-bar'} / {t:'x-tp'}).
//   - Barcode scanner: the camera reads shop barcodes (EAN, UPC, Code 128, Code 39, ITF, QR, Data Matrix…) a few times
//     a second: the browser's own BarcodeDetector where it has one, else zxing-wasm (public/zx/, MIT, zxing-cpp
//     Apache-2.0). Each code goes in a list (scanning one again adds to its count), with Copy all and Save for Excel
//     (CSV). "Send to" a device that is here: each code also goes there ({t:'x-bar', code, f}), where it is added to
//     that device's own list, and, in the OmniBeam app for Windows, Mac or Linux, can be typed where the cursor is
//     (with Enter after it), like a USB barcode scanner.
//   - Teleprompter: the script scrolls over the camera's picture while it records a video (or without the camera),
//     speed and size changed on the go, mirrored for prompter glass. Another device can show the script on a phone
//     and work it as a remote ({t:'x-tp', a: open | go | pause | speed | top | stop} and back {t:'x-tp', a: ok | no |
//     state}); the phone asks its person first. The recorded video can be saved or sent to a device.
//   - LocalSend (OmniBeam app for Windows, Mac and Linux only): this computer shows up in the LocalSend app on phones
//     and computers on the same Wi-Fi, and sends files to them (apps/windows/localsend.js does the work).
// Uses app.js's helpers ($, t, toast, peers, escapeHtml, loadScript, wsSend, isPhone, IS_TV) directly.
'use strict';
(function () {
  const esc = (s) => escapeHtml(String(s));
  const stat = (kind) => { try { wsSend({ type: 'stat', kind }); } catch {} };
  const sendTo = (peer, o) => { try { return peer.connect().then(() => peer.sendJson(o)).catch(() => {}); } catch { return Promise.resolve(); } };
  const STYLE = `
.s14-dialog { width: min(520px, 100vw); max-width: 100vw; max-height: 100dvh; }
@media (max-width: 560px) { .s14-dialog { width: 100vw; margin: 0; border-radius: 0; height: 100dvh; } }
.s14-cam { position: relative; width: 100%; aspect-ratio: 4 / 3; max-height: 42dvh; border-radius: 16px; overflow: hidden; background: #000; }
.s14-cam video { width: 100%; height: 100%; object-fit: cover; display: block; }
.s14-cam .s14-line { position: absolute; left: 10%; right: 10%; top: 50%; height: 2px; background: #ef4444; box-shadow: 0 0 10px #ef4444; }
.s14-cam .s14-frame { position: absolute; left: 8%; right: 8%; top: 28%; bottom: 28%; border: 3px solid rgba(255,255,255,.9); border-radius: 14px; box-shadow: 0 0 0 999px rgba(0,0,0,.3); }
.s14-cam.hit .s14-frame { border-color: #22c55e; }
.s14-cam[hidden], .s14-type[hidden] { display: none; }
.s14-row { display: flex; gap: 8px; flex-wrap: wrap; align-items: center; margin: 8px 0; }
.s14-row label { display: flex; gap: 6px; align-items: center; }
.s14-row select { flex: 1 1 160px; padding: 8px 10px; border-radius: 10px; border: 1px solid rgba(127,127,127,.35); background: transparent; color: inherit; font: inherit; }
.s14-list { list-style: none; margin: 8px 0; padding: 0; display: flex; flex-direction: column; gap: 6px; max-height: 30dvh; overflow-y: auto; }
.s14-list li { display: flex; gap: 8px; align-items: center; padding: 8px 10px; border-radius: 12px; background: rgba(127,127,127,.1); }
.s14-list li code { flex: 1; min-width: 0; font: 600 15px/1.3 ui-monospace, Menlo, Consolas, monospace; overflow-wrap: anywhere; direction: ltr; text-align: start; }
.s14-list li small { opacity: .7; white-space: nowrap; }
.s14-list li b { min-width: 2.2em; text-align: center; padding: 2px 6px; border-radius: 999px; background: var(--accent, #5248e8); color: #fff; font-size: 13px; }
.s14-list li button { border: 0; background: rgba(127,127,127,.15); color: inherit; border-radius: 8px; width: 30px; height: 30px; cursor: pointer; flex: none; }
.s14-state { min-height: 1.4em; margin: 6px 0; }
.tp-dialog { width: min(760px, 100vw); max-width: 100vw; max-height: 100dvh; }
.tp-dialog textarea { width: 100%; box-sizing: border-box; min-height: 34vh; resize: vertical; padding: 10px; border-radius: 12px; border: 1px solid rgba(127,127,127,.35); background: rgba(127,127,127,.06); color: inherit; font: 16px/1.5 system-ui, sans-serif; unicode-bidi: plaintext; }
.tp-dialog input[type=range] { flex: 1; min-width: 120px; }
.tp-stage { position: fixed; top: 0; right: 0; bottom: 0; left: 0; z-index: 2147483000; background: #000; color: #fff; overflow: hidden; }
.tp-stage video { position: absolute; top: 0; left: 0; width: 100%; height: 100%; object-fit: cover; transform: scaleX(-1); opacity: .55; }
.tp-stage video.back { transform: none; }
.tp-text { position: absolute; left: 0; right: 0; top: 0; height: 62%; overflow: hidden; padding: 0 6%;
  -webkit-mask-image: linear-gradient(#000 70%, transparent); mask-image: linear-gradient(#000 70%, transparent); }
.tp-text.full { height: 100%; -webkit-mask-image: linear-gradient(transparent, #000 10%, #000 80%, transparent); mask-image: linear-gradient(transparent, #000 10%, #000 80%, transparent); }
.tp-roll { white-space: pre-wrap; font-weight: 700; line-height: 1.35; text-shadow: 0 2px 6px rgba(0,0,0,.9); unicode-bidi: plaintext; will-change: transform; padding: 30vh 0 70vh; }
.tp-mirror .tp-roll { transform-origin: center; }
.tp-mark { position: absolute; left: 0; right: 0; top: 24%; height: 0; border-top: 2px dashed rgba(255,255,255,.35); pointer-events: none; }
.tp-bar { position: absolute; left: 0; right: 0; bottom: 0; display: flex; gap: 10px; justify-content: center; align-items: center; flex-wrap: wrap; padding: 12px 12px calc(14px + env(safe-area-inset-bottom)); background: linear-gradient(transparent, rgba(0,0,0,.75)); }
.tp-bar button { min-width: 52px; height: 52px; border-radius: 26px; border: 0; padding: 0 16px; background: rgba(255,255,255,.18); color: #fff; font: 700 16px/1 system-ui, sans-serif; cursor: pointer; }
.tp-bar button.rec { background: #e53935; }
.tp-bar button[hidden] { display: none; }
.tp-time { position: absolute; top: calc(10px + env(safe-area-inset-top)); right: 14px; font: 700 15px/1 system-ui, sans-serif; background: rgba(0,0,0,.5); padding: 6px 10px; border-radius: 999px; }
.tp-time.rec::before { content: "● "; color: #ef4444; }
.tp-count { position: absolute; top: 0; left: 0; right: 0; bottom: 0; display: flex; align-items: center; justify-content: center; font: 800 28vmin/1 system-ui, sans-serif; text-shadow: 0 4px 20px #000; pointer-events: none; }
.tp-remote { display: flex; gap: 8px; flex-wrap: wrap; margin: 10px 0; }
.tp-remote .btn { flex: 1 1 100px; }
.tp-pos { height: 6px; border-radius: 3px; background: rgba(127,127,127,.25); overflow: hidden; }
.tp-pos i { display: block; height: 100%; width: 0; background: var(--accent, #5248e8); }
.ls-list { list-style: none; margin: 8px 0; padding: 0; display: flex; flex-direction: column; gap: 6px; }
.ls-list li { display: flex; gap: 10px; align-items: center; padding: 10px; border-radius: 12px; background: rgba(127,127,127,.1); }
.ls-list li span { flex: 1; min-width: 0; }
.ls-list li small { display: block; opacity: .7; }
`;
  let styled = false;
  function style() {
    if (styled) return;
    styled = true;
    document.head.appendChild(Object.assign(document.createElement('style'), { textContent: STYLE }));
  }
  function box(id, cls, title) {
    style();
    let dlg = document.getElementById(id);
    if (!dlg) {
      dlg = document.createElement('dialog');
      dlg.id = id;
      dlg.className = cls;
      dlg.setAttribute('aria-labelledby', id + '-t');
      document.body.appendChild(dlg);
    }
    dlg.innerHTML = `<h3 id="${id}-t"></h3><div class="s14-body"></div>`;
    $('h3', dlg).textContent = title;
    return dlg;
  }
  const deviceOptions = (sel, keep, none) => {
    const was = keep || sel.value;
    sel.innerHTML = `<option value="">${esc(none)}</option>` + [...peers.values()].map((p) => `<option value="${esc(p.info.id)}">${esc(p.info.name)}</option>`).join('');
    if ([...sel.options].some((o) => o.value === was)) sel.value = was;
  };
  const csvCell = (s) => (/[",\n;]/.test(s) || /^[=+\-@]/.test(s) ? `"${String(/^[=+\-@]/.test(s) ? "'" + s : s).replace(/"/g, '""')}"` : s);
  const saveFile = (file) => {
    const a = Object.assign(document.createElement('a'), { href: URL.createObjectURL(file), download: file.name });
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 60000);
  };

  // ======================= Barcode scanner =======================
  const ZX = '/zx/zxing_reader.js?v=3.1.9';
  const NAMES = { ean_13: 'EAN-13', ean_8: 'EAN-8', upc_a: 'UPC-A', upc_e: 'UPC-E', code_128: 'Code 128', code_39: 'Code 39', code_93: 'Code 93', codabar: 'Codabar', itf: 'ITF', qr_code: 'QR', data_matrix: 'Data Matrix', pdf417: 'PDF417', aztec: 'Aztec' };
  const fmtName = (f) => NAMES[f] || String(f || '').replace(/[^\w -]/g, '').slice(0, 20);
  const codes = []; // { code, f, n, at, from }
  let detector = null, zxReady = null;
  async function reader() {
    if (detector === null && 'BarcodeDetector' in window) {
      try {
        const formats = await window.BarcodeDetector.getSupportedFormats();
        if (formats.some((f) => f !== 'qr_code')) detector = new window.BarcodeDetector({ formats });
      } catch {}
    }
    if (detector) return detector;
    detector = false;
    zxReady ||= loadScript(ZX).then(() => window.ZXingWASM.prepareZXingModule({
      overrides: { locateFile: (p, prefix) => (p.endsWith('.wasm') ? '/zx/zxing_reader.wasm?v=3.1.9' : prefix + p) }, fireImmediately: true,
    }));
    zxReady.catch(() => { zxReady = null; });
    await zxReady;
    return null;
  }
  const ZX_NAMES = { EAN13: 'ean_13', EAN8: 'ean_8', UPCA: 'upc_a', UPCE: 'upc_e', Code128: 'code_128', Code39: 'code_39', Code93: 'code_93', Codabar: 'codabar', ITF: 'itf', QRCode: 'qr_code', DataMatrix: 'data_matrix', PDF417: 'pdf417', Aztec: 'aztec' };
  // The codes in a picture (video frame, canvas or ImageData): [{ code, f }]
  async function readCodes(source, canvas) {
    const d = await reader();
    if (d) {
      const found = await d.detect(source).catch(() => []);
      return found.map((c) => ({ code: c.rawValue, f: c.format })).filter((c) => c.code);
    }
    let data = source;
    if (!(source instanceof ImageData)) {
      const w = source.videoWidth || source.width, h = source.videoHeight || source.height;
      if (!w || !h) return [];
      const k = Math.min(1, 1280 / Math.max(w, h));
      canvas.width = Math.round(w * k); canvas.height = Math.round(h * k);
      const g = canvas.getContext('2d', { willReadFrequently: true });
      g.drawImage(source, 0, 0, canvas.width, canvas.height);
      data = g.getImageData(0, 0, canvas.width, canvas.height);
    }
    const out = await window.ZXingWASM.readBarcodes(data, { tryHarder: true, maxNumberOfSymbols: 4 }).catch(() => []);
    return out.filter((r) => r.isValid !== false && r.text).map((r) => ({ code: r.text, f: ZX_NAMES[r.format] || String(r.format) }));
  }
  let bar = null; // { dlg, stream, timer, last: {code, at}, typing }
  function beep() {
    try {
      const Ctx = window.AudioContext || window.webkitAudioContext;
      bar.ctx ||= new Ctx();
      const o = bar.ctx.createOscillator(), g = bar.ctx.createGain();
      o.frequency.value = 1760;
      g.gain.setValueAtTime(0.12, bar.ctx.currentTime);
      g.gain.exponentialRampToValueAtTime(0.001, bar.ctx.currentTime + 0.12);
      o.connect(g).connect(bar.ctx.destination);
      o.start(); o.stop(bar.ctx.currentTime + 0.13);
    } catch {}
    navigator.vibrate?.(40);
  }
  // One code read here or sent by another device: into the list (again = one more), sent on, typed
  function addCode(code, f, from = '') {
    code = String(code).slice(0, 500);
    const old = codes.find((c) => c.code === code);
    if (old) { old.n++; old.at = Date.now(); codes.splice(codes.indexOf(old), 1); codes.unshift(old); } else codes.unshift({ code, f: fmtName(f), n: 1, at: Date.now(), from });
    if (codes.length > 1000) codes.length = 1000;
    if (bar?.dlg) {
      const to = peers.get($('[data-k=to]', bar.dlg)?.value || '');
      if (to && !from) sendTo(to, { t: 'x-bar', code, f: String(f || '').slice(0, 20) });
      typeIt(code);
      paintList();
    }
  }
  async function typeIt(code) {
    const app = window.OmniBeamApp;
    if (!bar?.dlg || !app?.pc || !$('[data-k=type]', bar.dlg)?.checked) return;
    if (!bar.typing) bar.typing = app.pc({ a: 'hi' }).catch(() => null);
    const can = await bar.typing;
    if (can && can.ok === false) return;
    await app.pc({ a: 'type', text: code }).catch(() => {});
    if ($('[data-k=enter]', bar.dlg)?.checked) await app.pc({ a: 'key', k: 'enter' }).catch(() => {});
  }
  function paintList() {
    const dlg = bar?.dlg;
    if (!dlg) return;
    const ul = $('.s14-list', dlg);
    ul.replaceChildren(...codes.slice(0, 200).map((c) => {
      const li = document.createElement('li');
      li.innerHTML = '<code></code><small></small><b></b><button type="button" data-copy aria-label="">⧉</button>';
      $('code', li).textContent = c.code;
      $('small', li).textContent = c.from ? `${c.f} · ${c.from}` : c.f;
      $('b', li).textContent = `×${c.n}`;
      $('button', li).dataset.copy = c.code;
      $('button', li).setAttribute('aria-label', t('Copy'));
      return li;
    }));
    $('[data-k=count]', dlg).textContent = codes.length ? t('{n} codes, {total} scans', { n: codes.length, total: codes.reduce((s, c) => s + c.n, 0) }) : t('Point the camera at a barcode.');
    for (const b of dlg.querySelectorAll('[data-k=copyall],[data-k=csv],[data-k=clear]')) b.disabled = !codes.length;
  }
  function openBarcodes(opts = {}) {
    if (bar?.dlg?.open) { paintList(); return bar.dlg; }
    const dlg = box('dlg-barcode', 'modal s14-dialog', t('Barcode scanner'));
    bar = { dlg, last: null };
    const camOk = !!navigator.mediaDevices?.getUserMedia && !opts.listOnly;
    $('.s14-body', dlg).innerHTML = `
      <div class="s14-cam" ${camOk ? '' : 'hidden'}><video playsinline muted autoplay></video><div class="s14-frame"></div><div class="s14-line"></div></div>
      <p class="s14-state muted small" data-k="state" role="status"></p>
      <div class="s14-row"><label><span data-k="tol"></span><select data-k="to"></select></label></div>
      <div class="s14-type" data-k="typebox"><label class="s14-row"><input type="checkbox" data-k="type"> <span data-k="typel"></span></label>
        <label class="s14-row"><input type="checkbox" data-k="enter" checked> <span data-k="enterl"></span></label></div>
      <p class="small muted" data-k="count"></p>
      <ul class="s14-list"></ul>
      <div class="row s14-row">
        <button type="button" class="btn ghost" data-k="pic"></button>
        <button type="button" class="btn ghost" data-k="copyall"></button>
        <button type="button" class="btn ghost" data-k="csv"></button>
        <button type="button" class="btn ghost" data-k="clear"></button>
        <button type="button" class="btn" data-k="close"></button>
      </div>`;
    const k = (n) => $(`[data-k=${n}]`, dlg);
    k('tol').textContent = t('Send each code to');
    k('typel').textContent = t('Type each code where the cursor is on this computer');
    k('enterl').textContent = t('Press Enter after each code');
    k('pic').textContent = t('Choose a picture');
    k('copyall').textContent = t('Copy all');
    k('csv').textContent = t('Save for Excel');
    k('clear').textContent = t('Clear');
    k('close').textContent = t('Close');
    k('typebox').hidden = !window.OmniBeamApp?.pc;
    const paintTo = () => deviceOptions(k('to'), opts.to, t('Only this device'));
    paintTo();
    bar.peersTimer = setInterval(() => { if (dlg.open && document.activeElement !== k('to')) paintTo(); }, 4000);
    const typeToggle = () => { const on = k('type').checked; k('enter').disabled = !on; bar.typing = null; };
    k('type').addEventListener('change', typeToggle);
    typeToggle();
    const canvas = document.createElement('canvas');
    const video = $('video', dlg);
    const state = (s) => { k('state').textContent = s; };
    const look = async () => {
      if (!bar || bar.dlg !== dlg || !dlg.open) return;
      if (video.readyState >= 2 && !bar.busy) {
        bar.busy = true;
        try {
          for (const c of await readCodes(video, canvas)) {
            const now = Date.now();
            // The same code held in front of the camera counts once; again after it was away for 2 s
            if (bar.last?.code === c.code && now - bar.last.at < 2000) { bar.last.at = now; continue; }
            bar.last = { code: c.code, at: now };
            beep();
            $('.s14-cam', dlg).classList.add('hit');
            setTimeout(() => $('.s14-cam', dlg)?.classList.remove('hit'), 300);
            addCode(c.code, c.f);
            stat('barcode');
          }
        } catch {}
        bar.busy = false;
      }
      bar.timer = setTimeout(look, 180);
    };
    const start = async () => {
      if (!camOk) { state(opts.listOnly ? '' : t('This browser can\'t use the camera here. Choose a picture of the code instead.')); return; }
      state(t('Starting the camera…'));
      try {
        bar.stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 }, height: { ideal: 720 } }, audio: false });
        if (!dlg.open) { bar.stream.getTracks().forEach((tr) => tr.stop()); return; }
        video.srcObject = bar.stream;
        await video.play().catch(() => {});
        await reader().catch(() => null);
        state('');
        look();
      } catch {
        $('.s14-cam', dlg).hidden = true;
        state(t('The camera could not be opened. Allow it, or choose a picture of the code.'));
      }
    };
    dlg.addEventListener('close', () => {
      clearTimeout(bar?.timer);
      clearInterval(bar?.peersTimer);
      bar?.stream?.getTracks().forEach((tr) => tr.stop());
      if (bar) { bar.stream = null; bar.dlg = null; }
    });
    dlg.addEventListener('click', async (e) => {
      const b = e.target.closest('button');
      if (!b) return;
      if (b.dataset.copy) return navigator.clipboard.writeText(b.dataset.copy).then(() => toast(t('Copied to clipboard')), () => {});
      const act = b.dataset.k;
      if (act === 'close') dlg.close();
      else if (act === 'copyall') navigator.clipboard.writeText(codes.map((c) => c.code).join('\n')).then(() => toast(t('Copied to clipboard')), () => {});
      else if (act === 'clear') { codes.length = 0; paintList(); }
      else if (act === 'csv') {
        const rows = [[t('Code'), t('Type'), t('Count'), t('Time')].join(',')].concat(codes.slice().reverse().map((c) => [csvCell(c.code), c.f, c.n, new Date(c.at).toLocaleString()].map((v) => csvCell(String(v))).join(',')));
        saveFile(new File(['\ufeff' + rows.join('\r\n')], `${t('Barcodes')} ${new Date().toISOString().slice(0, 10)}.csv`, { type: 'text/csv' }));
      } else if (act === 'pic') {
        const input = Object.assign(document.createElement('input'), { type: 'file', accept: 'image/*' });
        input.onchange = async () => {
          const f = input.files[0];
          if (!f) return;
          try {
            const bmp = await createImageBitmap(f);
            const found = await readCodes(bmp, canvas);
            if (!found.length) return state(t('No barcode found in this picture.'));
            for (const c of found) addCode(c.code, c.f);
            beep();
            state('');
            stat('barcode');
          } catch { state(t('This picture could not be opened.')); }
        };
        input.click();
      }
    });
    paintList();
    dlg.showModal();
    start();
    return dlg;
  }

  // ======================= Teleprompter =======================
  const TP_KEY = 'omnibeam-prompter';
  const tpSaved = () => { try { return { text: '', speed: 4, size: 42, mirror: false, cam: true, ...JSON.parse(localStorage.getItem(TP_KEY)) }; } catch { return { text: '', speed: 4, size: 42, mirror: false, cam: true }; } };
  const tpSave = (o) => { try { localStorage.setItem(TP_KEY, JSON.stringify(o)); } catch {} };
  let tp = null; // the prompter on this device: { o, stage, y, playing, rec, chunks, stream, ctrl (peer id), ... }
  let remote = null; // this device works another one's prompter: { peer, dlg, state }
  const pxPerSec = (o) => (8 + o.speed * 9) * (o.size / 42);
  function openPrompter() {
    const dlg = box('dlg-prompter', 'modal tp-dialog', t('Teleprompter'));
    const o = tpSaved();
    $('.s14-body', dlg).innerHTML = `
      <p class="muted small" data-k="about"></p>
      <textarea data-k="text" dir="auto"></textarea>
      <div class="s14-row"><label><span data-k="spl"></span><input type="range" min="1" max="10" step="1" data-k="speed"></label>
        <label><span data-k="szl"></span><input type="range" min="24" max="96" step="2" data-k="size"></label></div>
      <div class="s14-row"><label><input type="checkbox" data-k="cam"> <span data-k="caml"></span></label><label><input type="checkbox" data-k="mirror"> <span data-k="mirl"></span></label></div>
      <div class="s14-row"><label><span data-k="onl"></span><select data-k="on"></select></label></div>
      <p class="small muted" data-k="hint"></p>
      <div class="row s14-row"><button type="button" class="btn ghost" data-k="close"></button><button type="button" class="btn" data-k="start"></button></div>`;
    const k = (n) => $(`[data-k=${n}]`, dlg);
    k('about').textContent = t('Write or paste what you will say. It scrolls by itself over the camera, so you can read it while you record a video looking at the lens.');
    k('text').placeholder = t('Your script…');
    k('text').value = o.text;
    k('spl').textContent = t('Speed');
    k('szl').textContent = t('Text size');
    k('caml').textContent = t('Record a video with the camera');
    k('mirl').textContent = t('Mirror the text (for prompter glass)');
    k('onl').textContent = t('Show it on');
    k('close').textContent = t('Close');
    k('speed').value = o.speed;
    k('size').value = o.size;
    k('cam').checked = o.cam && !!navigator.mediaDevices?.getUserMedia && !!window.MediaRecorder;
    k('cam').disabled = !navigator.mediaDevices?.getUserMedia || !window.MediaRecorder;
    k('mirror').checked = o.mirror;
    deviceOptions(k('on'), '', t('This device'));
    const read = () => ({ text: k('text').value.slice(0, 50000), speed: Number(k('speed').value) || 4, size: Number(k('size').value) || 42, cam: k('cam').checked, mirror: k('mirror').checked });
    const paint = () => {
      const other = !!k('on').value;
      k('start').textContent = other ? t('Show it there') : t('Start');
      k('hint').textContent = other ? t('The phone asks its person first. Then you start, pause and change the speed from here, like a remote.') : t('Space pauses, arrow keys change the speed. Tap the text to pause.');
      k('start').disabled = !k('text').value.trim();
    };
    dlg.addEventListener('input', () => { tpSave(read()); paint(); });
    dlg.addEventListener('change', paint);
    dlg.addEventListener('click', (e) => {
      const act = e.target.closest('button')?.dataset.k;
      if (act === 'close') dlg.close();
      if (act !== 'start') return;
      const opts = read();
      tpSave(opts);
      const peer = peers.get(k('on').value);
      dlg.close();
      if (peer) return remoteOpen(peer, opts);
      stage(opts);
    });
    paint();
    dlg.showModal();
    stat('prompter');
    return dlg;
  }
  // The prompter itself, full screen. ctrl: the id of the device working it (remote)
  async function stage(o, ctrl = '') {
    if (tp) closeStage();
    style();
    const el = document.createElement('div');
    el.className = 'tp-stage' + (o.mirror ? ' tp-mirror' : '');
    el.setAttribute('role', 'dialog');
    el.setAttribute('aria-label', t('Teleprompter'));
    el.innerHTML = `<video playsinline muted autoplay hidden></video><div class="tp-text${o.cam ? '' : ' full'}"><div class="tp-roll"></div></div><div class="tp-mark"></div>
      <span class="tp-time" hidden></span><div class="tp-count" hidden></div>
      <div class="tp-bar">
        <button type="button" data-tp="slower" aria-label="">−</button>
        <button type="button" data-tp="play"></button>
        <button type="button" data-tp="faster" aria-label="">+</button>
        <button type="button" data-tp="top" aria-label="">⤒</button>
        <button type="button" data-tp="rec" class="rec" hidden></button>
        <button type="button" data-tp="close"></button>
      </div>`;
    const roll = $('.tp-roll', el);
    roll.textContent = o.text;
    roll.style.fontSize = `${o.size}px`;
    if (o.mirror) roll.style.transform = 'scaleX(-1)';
    $('[data-tp=slower]', el).setAttribute('aria-label', t('Slower'));
    $('[data-tp=faster]', el).setAttribute('aria-label', t('Faster'));
    $('[data-tp=top]', el).setAttribute('aria-label', t('Back to the start'));
    $('[data-tp=close]', el).textContent = t('Close');
    document.body.appendChild(el);
    tp = { o, el, roll, y: 0, playing: false, ctrl, last: 0, raf: 0 };
    keepAwake?.('prompter', true);
    if (o.cam) {
      try {
        tp.stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'user', width: { ideal: 1280 }, height: { ideal: 720 } }, audio: { echoCancellation: true, noiseSuppression: true } });
        if (!tp || tp.el !== el) { tp?.stream?.getTracks().forEach((x) => x.stop()); return; }
        const v = $('video', el);
        v.srcObject = tp.stream;
        v.hidden = false;
        v.play().catch(() => {});
        $('[data-tp=rec]', el).hidden = false;
      } catch { toast(t('The camera could not be opened. The script works without it.')); $('.tp-text', el).classList.add('full'); }
    }
    el.addEventListener('click', (e) => {
      const b = e.target.closest('[data-tp]');
      if (!b) { if (e.target.closest('.tp-text')) toggle(); return; }
      const a = b.dataset.tp;
      if (a === 'play') toggle();
      else if (a === 'slower' || a === 'faster') speed(a === 'faster' ? 1 : -1);
      else if (a === 'top') top();
      else if (a === 'rec') tp.rec ? stopRec() : countdown().then(startRec);
      else if (a === 'close') closeStage();
    });
    tp.keys = (e) => {
      if (!tp || e.target.closest?.('input,textarea,select')) return;
      if (e.key === ' ') { e.preventDefault(); toggle(); } else if (e.key === 'ArrowUp' || e.key === 'ArrowRight') { e.preventDefault(); speed(1); } else if (e.key === 'ArrowDown' || e.key === 'ArrowLeft') { e.preventDefault(); speed(-1); } else if (e.key === 'Escape') { e.preventDefault(); closeStage(); }
    };
    document.addEventListener('keydown', tp.keys, true);
    paintStage();
    tell();
  }
  function paintStage() {
    if (!tp) return;
    const play = $('[data-tp=play]', tp.el);
    play.textContent = tp.playing ? '❚❚' : '▶';
    play.setAttribute('aria-label', tp.playing ? t('Pause') : t('Scroll'));
    const rec = $('[data-tp=rec]', tp.el);
    rec.textContent = tp.rec ? t('Stop recording') : t('Record');
    const time = $('.tp-time', tp.el);
    time.hidden = !tp.rec;
    time.classList.toggle('rec', !!tp.rec);
  }
  const maxY = () => Math.max(0, tp.roll.scrollHeight - tp.roll.parentElement.clientHeight * 0.5);
  function frame(now) {
    if (!tp) return;
    if (tp.playing) {
      const dt = Math.min(0.1, (now - (tp.last || now)) / 1000);
      tp.y = Math.min(maxY(), tp.y + pxPerSec(tp.o) * dt);
      tp.roll.style.transform = `translateY(${-tp.y}px)${tp.o.mirror ? ' scaleX(-1)' : ''}`;
      if (tp.y >= maxY()) { tp.playing = false; paintStage(); tell(); }
      if (tp.rec) { const s = Math.round((Date.now() - tp.rec.at) / 1000); $('.tp-time', tp.el).textContent = `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; }
    }
    tp.last = now;
    if (now - (tp.told || 0) > 1000) tell();
    tp.raf = requestAnimationFrame(frame);
  }
  function toggle(on) {
    if (!tp) return;
    tp.playing = on == null ? !tp.playing : !!on;
    if (tp.playing && tp.y >= maxY()) top();
    tp.last = 0;
    cancelAnimationFrame(tp.raf);
    tp.raf = requestAnimationFrame(frame);
    paintStage();
    tell();
  }
  function speed(d, abs) {
    if (!tp) return;
    tp.o.speed = Math.max(1, Math.min(10, abs || tp.o.speed + d));
    toast(t('Speed {n}', { n: tp.o.speed }), 900);
    tpSave(tp.o);
    tell();
  }
  function top() {
    if (!tp) return;
    tp.y = 0;
    tp.roll.style.transform = tp.o.mirror ? 'scaleX(-1)' : '';
    tell();
  }
  // The device working this prompter hears how far it is, about once a second
  function tell() {
    if (!tp) return;
    tp.told = performance.now();
    const p = peers.get(tp.ctrl);
    if (p) sendTo(p, { t: 'x-tp', a: 'state', playing: tp.playing, pct: Math.round((tp.y / (maxY() || 1)) * 100), speed: tp.o.speed, rec: !!tp.rec });
  }
  function countdown() {
    return new Promise((resolve) => {
      const c = $('.tp-count', tp.el);
      let n = 3;
      c.hidden = false;
      c.textContent = n;
      const iv = setInterval(() => {
        n--;
        if (n <= 0 || !tp) { clearInterval(iv); c.hidden = true; resolve(); return; }
        c.textContent = n;
      }, 800);
    });
  }
  function startRec() {
    if (!tp?.stream || tp.rec) return;
    const TYPES = ['video/mp4;codecs=avc1,mp4a.40.2', 'video/mp4', 'video/webm;codecs=vp9,opus', 'video/webm'];
    const type = TYPES.find((m) => { try { return MediaRecorder.isTypeSupported(m); } catch { return false; } }) || '';
    let r;
    try { r = new MediaRecorder(tp.stream, type ? { mimeType: type } : {}); } catch { return toast(t('This browser can\'t record video here.')); }
    tp.rec = { r, chunks: [], at: Date.now(), type: (r.mimeType || type || 'video/webm').split(';')[0] };
    r.ondataavailable = (e) => { if (e.data.size) tp?.rec?.chunks.push(e.data); };
    r.start(1000);
    top();
    toggle(true);
    paintStage();
    stat('prompterrec');
  }
  function stopRec() {
    const rec = tp?.rec;
    if (!rec) return;
    tp.rec = null;
    toggle(false);
    rec.r.onstop = () => {
      const ext = /mp4/.test(rec.type) ? 'mp4' : 'webm';
      const file = new File(rec.chunks, `${t('Teleprompter')} ${new Date().toISOString().slice(0, 16).replace(/[T:]/g, '-')}.${ext}`, { type: rec.type });
      result(file);
    };
    try { rec.r.stop(); } catch {}
    paintStage();
  }
  // The recorded video: watch, save, send to a device (the one that worked the prompter first)
  function result(file) {
    const dlg = box('dlg-prompter-out', 'modal s14-dialog', t('Your video'));
    $('.s14-body', dlg).innerHTML = `<video controls playsinline style="width:100%;max-height:46dvh;border-radius:12px;background:#000"></video>
      <p class="small muted" data-k="n"></p>
      <div class="s14-row"><label><span data-k="tol"></span><select data-k="to"></select></label></div>
      <div class="row s14-row"><button type="button" class="btn ghost" data-k="close"></button><button type="button" class="btn ghost" data-k="save"></button><button type="button" class="btn" data-k="send"></button></div>`;
    const k = (n) => $(`[data-k=${n}]`, dlg);
    const url = URL.createObjectURL(file);
    $('video', dlg).src = url;
    k('n').textContent = `${file.name} · ${formatSize(file.size)}`;
    k('tol').textContent = t('Send to');
    k('close').textContent = t('Close');
    k('save').textContent = t('Save');
    k('send').textContent = t('Send');
    deviceOptions(k('to'), tp?.ctrl || '', t('Choose a device'));
    const paint = () => { k('send').disabled = !k('to').value; };
    dlg.addEventListener('change', paint);
    paint();
    dlg.addEventListener('close', () => setTimeout(() => URL.revokeObjectURL(url), 60000), { once: true });
    dlg.addEventListener('click', (e) => {
      const act = e.target.closest('button')?.dataset.k;
      if (act === 'close') dlg.close();
      else if (act === 'save') saveFile(file);
      else if (act === 'send') {
        const p = peers.get(k('to').value);
        if (!p) return toast(t('No device here yet'));
        dlg.close();
        p.sendFiles([file]);
      }
    });
    dlg.showModal();
  }
  function closeStage() {
    if (!tp) return;
    const was = tp;
    if (was.rec) stopRec();
    tp = null;
    cancelAnimationFrame(was.raf);
    document.removeEventListener('keydown', was.keys, true);
    setTimeout(() => was.stream?.getTracks().forEach((x) => x.stop()), 300);
    was.el.remove();
    keepAwake?.('prompter', false);
    const p = peers.get(was.ctrl);
    if (p) sendTo(p, { t: 'x-tp', a: 'state', closed: true });
  }
  // ---- Working another device's prompter ----
  function remoteOpen(peer, o) {
    const dlg = box('dlg-prompter-remote', 'modal s14-dialog', t('Teleprompter on {name}', { name: peer.info.name }));
    remote = { peer, dlg, o, state: null };
    $('.s14-body', dlg).innerHTML = `<p class="s14-state" data-k="state" role="status"></p><div class="tp-pos"><i></i></div>
      <div class="tp-remote">
        <button type="button" class="btn" data-k="go"></button>
        <button type="button" class="btn ghost" data-k="slower">−</button>
        <button type="button" class="btn ghost" data-k="faster">+</button>
        <button type="button" class="btn ghost" data-k="top"></button>
      </div>
      <div class="row s14-row"><button type="button" class="btn ghost" data-k="stop"></button><button type="button" class="btn ghost" data-k="close"></button></div>`;
    const k = (n) => $(`[data-k=${n}]`, dlg);
    k('top').textContent = t('Back to the start');
    k('stop').textContent = t('Close it there');
    k('close').textContent = t('Close');
    k('slower').setAttribute('aria-label', t('Slower'));
    k('faster').setAttribute('aria-label', t('Faster'));
    paintRemote(t('Waiting for {name} to allow it…', { name: peer.info.name }));
    sendTo(peer, { t: 'x-tp', a: 'open', o: { text: o.text, speed: o.speed, size: o.size, cam: o.cam, mirror: o.mirror }, name: me.name });
    dlg.addEventListener('click', (e) => {
      const act = e.target.closest('button')?.dataset.k;
      if (!act) return;
      if (act === 'close') return dlg.close();
      const st = remote?.state;
      if (act === 'go') sendTo(peer, { t: 'x-tp', a: st?.playing ? 'pause' : 'go' });
      else if (act === 'slower' || act === 'faster') sendTo(peer, { t: 'x-tp', a: 'speed', d: act === 'faster' ? 1 : -1 });
      else if (act === 'top') sendTo(peer, { t: 'x-tp', a: 'top' });
      else if (act === 'stop') { sendTo(peer, { t: 'x-tp', a: 'stop' }); dlg.close(); }
    });
    dlg.addEventListener('close', () => { if (remote?.dlg === dlg) remote = null; }, { once: true });
    dlg.showModal();
  }
  function paintRemote(msg) {
    if (!remote) return;
    const dlg = remote.dlg, st = remote.state;
    const k = (n) => $(`[data-k=${n}]`, dlg);
    if (msg != null) k('state').textContent = msg;
    k('go').textContent = st?.playing ? t('Pause') : t('Scroll');
    for (const b of dlg.querySelectorAll('.tp-remote button')) b.disabled = !st;
    $('.tp-pos i', dlg).style.width = `${st ? st.pct : 0}%`;
  }
  async function askOpen(peer, o, name) {
    const ok = await new Promise((resolve) => {
      const dlg = box('dlg-prompter-ask', 'modal s14-dialog', t('Teleprompter'));
      $('.s14-body', dlg).innerHTML = `<p data-k="q"></p><div class="row s14-row"><button type="button" class="btn ghost" data-k="no"></button><button type="button" class="btn" data-k="yes"></button></div>`;
      $('[data-k=q]', dlg).textContent = o.cam ? t('{name} wants to show a script on this phone and record you with its camera. Open the teleprompter?', { name }) : t('{name} wants to show a script on this device. Open the teleprompter?', { name });
      $('[data-k=no]', dlg).textContent = t('Not now');
      $('[data-k=yes]', dlg).textContent = t('Open');
      let answer = false;
      dlg.addEventListener('click', (e) => { const a = e.target.closest('button')?.dataset.k; if (a) { answer = a === 'yes'; dlg.close(); } });
      dlg.addEventListener('close', () => resolve(answer), { once: true });
      dlg.showModal();
      setTimeout(() => { if (dlg.open) dlg.close(); }, 60000);
    });
    if (!ok || !peers.get(peer.info.id)) return sendTo(peer, { t: 'x-tp', a: 'no' });
    sendTo(peer, { t: 'x-tp', a: 'ok' });
    stage(o, peer.info.id);
  }

  // ======================= Messages from other devices =======================
  function onMsg(peer, msg) {
    if (IS_TV && msg.t !== 'x-tp') return;
    if (msg.t === 'x-bar' && typeof msg.code === 'string' && msg.code) {
      if (!bar?.dlg?.open) {
        openBarcodes({ listOnly: !isPhone });
        toast(t('Barcodes from {name}', { name: peer.info.name }));
      }
      addCode(msg.code, String(msg.f || ''), peer.info.name);
      return;
    }
    if (msg.t !== 'x-tp') return;
    const a = msg.a;
    // On the device that shows the script
    if (a === 'open' && msg.o && typeof msg.o.text === 'string') {
      const o = { text: msg.o.text.slice(0, 50000), speed: Math.max(1, Math.min(10, Number(msg.o.speed) || 4)), size: Math.max(24, Math.min(96, Number(msg.o.size) || 42)), cam: !!msg.o.cam, mirror: !!msg.o.mirror };
      return askOpen(peer, o, peer.info.name);
    }
    if (tp && tp.ctrl === peer.info.id) {
      if (a === 'go') return toggle(true);
      if (a === 'pause') return toggle(false);
      if (a === 'speed') return speed(Math.sign(Number(msg.d) || 0));
      if (a === 'top') return top();
      if (a === 'stop') return closeStage();
    }
    // On the remote
    if (remote && remote.peer.info.id === peer.info.id) {
      if (a === 'no') return paintRemote(t('{name} didn\'t allow it', { name: peer.info.name }));
      if (a === 'ok') { remote.state = { playing: false, pct: 0 }; return paintRemote(t('Ready on {name}', { name: peer.info.name })); }
      if (a === 'state') {
        if (msg.closed) { remote.state = null; return paintRemote(t('Closed on {name}', { name: peer.info.name })); }
        remote.state = { playing: !!msg.playing, pct: Math.max(0, Math.min(100, Number(msg.pct) || 0)), rec: !!msg.rec };
        return paintRemote(remote.state.rec ? t('Recording on {name} · speed {n}', { name: peer.info.name, n: Number(msg.speed) || '' }) : t('Ready on {name} · speed {n}', { name: peer.info.name, n: Number(msg.speed) || '' }));
      }
    }
  }

  // ======================= LocalSend (OmniBeam app on a computer) =======================
  function openLocalSend() {
    const ls = window.OmniBeamApp?.localsend;
    if (!ls) return toast(t('LocalSend works in the OmniBeam app for Windows, Mac and Linux.'));
    const dlg = box('dlg-localsend', 'modal s14-dialog', t('LocalSend devices'));
    $('.s14-body', dlg).innerHTML = `<p class="muted small" data-k="about"></p>
      <label class="s14-row"><input type="checkbox" data-k="on"> <span data-k="onl"></span></label>
      <p class="small" data-k="state" role="status"></p>
      <ul class="ls-list"></ul>
      <div class="row s14-row"><button type="button" class="btn ghost" data-k="close"></button></div>`;
    const k = (n) => $(`[data-k=${n}]`, dlg);
    k('about').textContent = t('Phones and computers with the LocalSend app on this Wi-Fi can send files to this computer, and this computer can send files to them. Each transfer to this computer asks you first; files go to the OmniBeam folder in Downloads.');
    k('onl').textContent = t('Show this computer to LocalSend devices');
    k('close').textContent = t('Close');
    let timer = 0;
    const paint = async () => {
      const st = await ls.status().catch(() => null);
      if (!dlg.open) return;
      k('on').checked = !!st?.on;
      k('state').textContent = !st ? '' : !st.on ? t('Off') : st.why === 'port' ? t('LocalSend itself is running on this computer: close it, or this computer can only send.') : t('On as “{name}”', { name: st.alias || '' });
      const list = st?.devices || [];
      const ul = $('.ls-list', dlg);
      ul.replaceChildren(...list.map((d) => {
        const li = document.createElement('li');
        li.innerHTML = '<span><b></b><small></small></span><button type="button" class="btn small"></button>';
        $('b', li).textContent = d.alias;
        $('small', li).textContent = [d.deviceModel, d.deviceType].filter(Boolean).join(' · ');
        const b = $('button', li);
        b.textContent = t('Send files');
        b.onclick = async () => {
          b.disabled = true;
          k('state').textContent = t('Waiting for {name} to accept…', { name: d.alias });
          const r = await ls.send(d.fingerprint).catch(() => null);
          b.disabled = false;
          k('state').textContent = r?.ok ? t('Sent {n} files to {name}', { n: r.n, name: d.alias }) : r?.why === 'none' ? '' : r?.why === 'declined' ? t('{name} declined the files', { name: d.alias }) : t('Could not send to {name}', { name: d.alias });
          if (r?.ok) stat('localsendout');
        };
        return li;
      }));
      if (st?.on && !list.length) ul.innerHTML = `<li><span class="muted">${esc(t('Looking for LocalSend devices on this Wi-Fi…'))}</span></li>`;
    };
    k('on').addEventListener('change', async () => { await ls.set({ on: k('on').checked }).catch(() => {}); paint(); });
    dlg.addEventListener('click', (e) => { if (e.target.closest('[data-k=close]')) dlg.close(); });
    dlg.addEventListener('close', () => clearInterval(timer), { once: true });
    dlg.showModal();
    paint();
    timer = setInterval(paint, 3000);
    stat('localsend');
    return dlg;
  }

  window.Super14 = { onMsg, openBarcodes, addCode, readCodes, codes, openPrompter, stage, toggle, speed, top, closeStage, get tp() { return tp; }, get remote() { return remote; }, openLocalSend };
})();
