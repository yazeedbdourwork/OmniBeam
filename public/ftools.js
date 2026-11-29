// OmniBeam: light file tools before sending (⋯ menu → File tools, or More… on a device → File tools).
// Loaded by app.js when first used. Everything happens in this browser: no file is uploaded anywhere.
//   - Merge PDFs: choose two or more PDFs, put them in order, get one PDF (pdf-lib, public/pdf-lib.js, MIT).
//   - Resize pictures: make photos smaller (longest side 3840 / 2560 / 1920 / 1280 / 800 px) as JPEG, WebP or the
//     same kind, with the quality you pick. The picture's rotation is kept; location and camera details are left out.
//   - Trim a video (2026-11-29): cut off the start and the end, with the video on screen to find the moments;
//     Mediabunny (public/mediabunny.js) writes the part kept as MP4, in this browser (Chrome, Edge, Safari 26+).
//   - PDF pages (2026-11-29): one PDF's pages as small pictures (PDF.js, public/pdfjs/): turn, move or take out
//     pages, then save it as a new PDF, or split it into one PDF per page (pdf-lib).
//   - Video to GIF or sound (2026-11-29): a part of a video (up to 20 s) as an animated GIF (made here: each frame
//     read from the video, its own 256 colours, LZW, see gifEncode), or only its sound as M4A (Mediabunny, the
//     sound copied as it is).
// The results can be sent to a device that is here (or the device it was opened from) or saved on this device.
// It uses app.js's helpers ($, t, toast, peers, formatSize…) directly.
'use strict';
(function () {
  const PDFLIB = '/pdf-lib.js?v=1.17.1';
  const PDFJS = '/pdfjs/pdf.min.js?v=3.11.174';
  const PDF_WORKER = '/pdfjs/pdf.worker.min.js?v=3.11.174';
  const GIF_MAX_S = 20;
  const GIF_FPS = 10;
  const MAX_PAGES = 500;
  const MAX_FILES = 100;
  const STYLE = `
.ftools-dialog { width: min(560px, 100vw); max-width: 100vw; max-height: 100dvh; }
@media (max-width: 600px) { .ftools-dialog { width: 100vw; margin: 0; border-radius: 0; height: 100dvh; } }
.ft-tabs { display: flex; flex-wrap: wrap; gap: 6px; margin: 4px 0 12px; }
.ft-tabs button { flex: 1 1 auto; padding: 9px 10px; border-radius: 12px; border: 1px solid rgba(127,127,127,.35); background: transparent; color: inherit; font: inherit; font-weight: 600; cursor: pointer; }
.ft-tabs button[aria-selected="true"] { background: var(--accent, #5248e8); color: #fff; border-color: transparent; }
.ft-pane[hidden] { display: none; }
.ft-list { list-style: none; margin: 8px 0; padding: 0; display: flex; flex-direction: column; gap: 6px; max-height: 38vh; overflow-y: auto; }
.ft-list li { display: flex; align-items: center; gap: 8px; padding: 8px 10px; border-radius: 12px; background: rgba(127,127,127,.1); }
.ft-list li .n { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; unicode-bidi: plaintext; }
.ft-list li small { opacity: .7; white-space: nowrap; }
.ft-list li button { border: 0; background: none; color: inherit; cursor: pointer; width: 32px; height: 32px; border-radius: 50%; font-size: 16px; }
.ft-list li button:hover { background: rgba(127,127,127,.18); }
.ft-list li button:disabled { opacity: .25; cursor: default; }
.ft-opts { display: grid; grid-template-columns: auto 1fr; gap: 8px 12px; align-items: center; margin: 8px 0; }
.ft-opts select, .ft-opts input[type=range] { width: 100%; }
.ft-opts select { padding: 7px 10px; border-radius: 10px; border: 1px solid rgba(127,127,127,.35); background: transparent; color: inherit; font: inherit; }
.ft-state { min-height: 1.4em; margin: 8px 0; }
.ft-out[hidden] { display: none; }
.ft-out h4 { margin: 12px 0 4px; }
.ft-send { display: flex; gap: 8px; flex-wrap: wrap; align-items: center; margin-top: 8px; }
.ft-send select { flex: 1 1 160px; padding: 9px 10px; border-radius: 12px; border: 1px solid rgba(127,127,127,.35); background: transparent; color: inherit; font: inherit; }
.ftools-dialog .row { flex-wrap: wrap; }
.ft-vid, .ft-gvid { display: block; width: 100%; max-height: 40vh; border-radius: 12px; background: #000; margin: 6px 0; }
.ft-cut { display: grid; grid-template-columns: auto 1fr auto; gap: 8px 10px; align-items: center; margin: 6px 0; }
.ft-cut input[type=number] { width: 100%; min-width: 0; padding: 7px 10px; border-radius: 10px; border: 1px solid rgba(127,127,127,.35); background: transparent; color: inherit; font: inherit; }
.ft-cut .btn { white-space: nowrap; }
.ft-len, .ft-glen { font-variant-numeric: tabular-nums; }
.ft-pages { display: grid; grid-template-columns: repeat(auto-fill, minmax(104px, 1fr)); gap: 8px; margin: 8px 0; max-height: 42vh; overflow-y: auto; }
.ft-pg { display: flex; flex-direction: column; align-items: center; gap: 4px; padding: 6px; border-radius: 12px; background: rgba(127,127,127,.1); }
.ft-pg .pv { width: 88px; height: 110px; display: flex; align-items: center; justify-content: center; overflow: hidden; }
.ft-pg .pv canvas, .ft-pg .pv span { max-width: 88px; max-height: 110px; background: #fff; box-shadow: 0 1px 3px rgba(0,0,0,.25); transition: transform .2s; }
.ft-pg .pv span { width: 70px; height: 96px; display: flex; align-items: center; justify-content: center; color: #555; font-weight: 700; }
.ft-pg small { opacity: .75; }
.ft-pg .acts { display: flex; gap: 2px; }
.ft-pg .acts button { border: 0; background: none; color: inherit; cursor: pointer; width: 26px; height: 26px; border-radius: 50%; font-size: 14px; padding: 0; }
.ft-pg .acts button:hover { background: rgba(127,127,127,.2); }
.ft-pg .acts button:disabled { opacity: .25; cursor: default; }
`;
  let styled = false;
  let dlg = null;
  let tab = 'pdf';
  let pdfs = [];       // File[] in the order chosen
  let pics = [];       // File[]
  let vid = null;      // the video to trim: { file, url, dur }
  let results = [];    // File[] made here
  let target = null;   // the device it was opened from (More…)
  let busy = false;

  const size = (n) => (typeof formatSize === 'function' ? formatSize(n) : `${Math.round(n / 1024)} KB`);
  const isPdf = (f) => f.type === 'application/pdf' || /\.pdf$/i.test(f.name);
  const isPic = (f) => /^image\/(jpeg|png|webp|gif|bmp|avif)$/.test(f.type) || /\.(jpe?g|png|webp|gif|bmp|avif)$/i.test(f.name);
  const baseName = (n) => String(n).replace(/\.[^.]+$/, '') || 'file';

  function addStyle() {
    if (styled) return;
    styled = true;
    const s = document.createElement('style');
    s.textContent = STYLE;
    document.head.appendChild(s);
  }
  function dialog() {
    if (dlg) return dlg;
    addStyle();
    dlg = document.createElement('dialog');
    dlg.id = 'dlg-ftools';
    dlg.className = 'ftools-dialog';
    dlg.setAttribute('aria-labelledby', 'ft-title');
    dlg.innerHTML = `<h3 id="ft-title"></h3>
      <p class="muted small" data-k="about"></p>
      <div class="ft-tabs" role="tablist">
        <button type="button" role="tab" data-tab="pdf" aria-selected="true"></button>
        <button type="button" role="tab" data-tab="pic" aria-selected="false"></button>
        <button type="button" role="tab" data-tab="vid" aria-selected="false"></button>
        <button type="button" role="tab" data-tab="pages" aria-selected="false"></button>
        <button type="button" role="tab" data-tab="gif" aria-selected="false"></button>
      </div>
      <div class="ft-pane" data-pane="pdf">
        <p class="muted small" data-k="pdf-about"></p>
        <ul class="ft-list" data-list="pdf"></ul>
        <div class="row"><button type="button" class="btn ghost" data-act="add-pdf"></button><button type="button" class="btn" data-act="merge"></button></div>
      </div>
      <div class="ft-pane" data-pane="pic" hidden>
        <p class="muted small" data-k="pic-about"></p>
        <ul class="ft-list" data-list="pic"></ul>
        <div class="ft-opts">
          <label for="ft-max"></label>
          <select id="ft-max"><option value="3840">3840 px (4K)</option><option value="2560">2560 px</option><option value="1920" selected>1920 px (Full HD)</option><option value="1280">1280 px</option><option value="800">800 px</option></select>
          <label for="ft-fmt"></label>
          <select id="ft-fmt"><option value="same"></option><option value="image/jpeg">JPEG</option><option value="image/webp">WebP</option><option value="image/png">PNG</option></select>
          <label for="ft-q"></label>
          <input id="ft-q" type="range" min="50" max="95" step="5" value="85">
        </div>
        <div class="row"><button type="button" class="btn ghost" data-act="add-pic"></button><button type="button" class="btn" data-act="resize"></button></div>
      </div>
      <div class="ft-pane" data-pane="vid" hidden>
        <p class="muted small" data-k="vid-about"></p>
        <div class="ft-vbox" hidden>
          <video class="ft-vid" controls playsinline preload="metadata"></video>
          <div class="ft-cut">
            <label for="ft-start"></label><input id="ft-start" type="number" min="0" step="0.1" value="0"><button type="button" class="btn ghost small" data-act="set-start"></button>
            <label for="ft-end"></label><input id="ft-end" type="number" min="0" step="0.1" value="0"><button type="button" class="btn ghost small" data-act="set-end"></button>
          </div>
          <p class="small ft-len"></p>
        </div>
        <div class="row"><button type="button" class="btn ghost" data-act="add-vid"></button><button type="button" class="btn" data-act="trim"></button></div>
      </div>
      <div class="ft-pane" data-pane="pages" hidden>
        <p class="muted small" data-k="pages-about"></p>
        <p class="small ft-pgname" hidden></p>
        <div class="ft-pages"></div>
        <div class="row"><button type="button" class="btn ghost" data-act="add-pages"></button><button type="button" class="btn" data-act="pg-save"></button><button type="button" class="btn ghost" data-act="pg-split"></button></div>
      </div>
      <div class="ft-pane" data-pane="gif" hidden>
        <p class="muted small" data-k="gif-about"></p>
        <div class="ft-gbox" hidden>
          <video class="ft-gvid" controls playsinline preload="auto" muted></video>
          <div class="ft-cut">
            <label for="ft-gstart"></label><input id="ft-gstart" type="number" min="0" step="0.1" value="0"><button type="button" class="btn ghost small" data-act="gset-start"></button>
            <label for="ft-gend"></label><input id="ft-gend" type="number" min="0" step="0.1" value="0"><button type="button" class="btn ghost small" data-act="gset-end"></button>
          </div>
          <div class="ft-opts">
            <label for="ft-gmake"></label>
            <select id="ft-gmake"><option value="gif"></option><option value="snd"></option></select>
            <label for="ft-gw"></label>
            <select id="ft-gw"><option value="320">320 px</option><option value="480" selected>480 px</option><option value="640">640 px</option></select>
          </div>
          <p class="small ft-glen"></p>
        </div>
        <div class="row"><button type="button" class="btn ghost" data-act="add-gif"></button><button type="button" class="btn" data-act="gif-go"></button></div>
      </div>
      <p class="ft-state" role="status" aria-live="polite"></p>
      <div class="ft-out" hidden>
        <h4></h4>
        <ul class="ft-list" data-list="out"></ul>
        <div class="ft-send"><select aria-label=""></select><button type="button" class="btn" data-act="send"></button><button type="button" class="btn ghost" data-act="save"></button></div>
      </div>
      <div class="row"><button type="button" class="btn ghost" data-act="close"></button></div>`;
    $('#ft-title', dlg).textContent = t('File tools');
    $('[data-k=about]', dlg).textContent = t('Get files ready before you send them. Everything happens on this device: nothing is uploaded.');
    $('[data-tab=pdf]', dlg).textContent = t('Merge PDFs');
    $('[data-tab=pic]', dlg).textContent = t('Resize pictures');
    $('[data-tab=vid]', dlg).textContent = t('Trim a video');
    $('[data-tab=pages]', dlg).textContent = t('PDF pages');
    $('[data-tab=gif]', dlg).textContent = t('Video to GIF or sound');
    $('[data-k=pages-about]', dlg).textContent = t('Choose a PDF to turn, move or take out pages, then save it as a new PDF or split it into one PDF per page.');
    $('[data-act=add-pages]', dlg).textContent = t('Choose a PDF');
    $('[data-act=pg-save]', dlg).textContent = t('Save as a new PDF');
    $('[data-act=pg-split]', dlg).textContent = t('Split into pages');
    $('[data-k=gif-about]', dlg).textContent = t('Turn a part of a video (up to 20 seconds) into an animated GIF, or keep only its sound.');
    $('[data-act=add-gif]', dlg).textContent = t('Choose a video');
    $('[data-act=gif-go]', dlg).textContent = t('Make it');
    $('label[for=ft-gstart]', dlg).textContent = t('Start (seconds)');
    $('label[for=ft-gend]', dlg).textContent = t('End (seconds)');
    $('[data-act=gset-start]', dlg).textContent = t('Start here');
    $('[data-act=gset-end]', dlg).textContent = t('End here');
    $('label[for=ft-gmake]', dlg).textContent = t('Make');
    $('#ft-gmake option[value=gif]', dlg).textContent = t('Animated GIF');
    $('#ft-gmake option[value=snd]', dlg).textContent = t('Sound only (M4A)');
    $('label[for=ft-gw]', dlg).textContent = t('Width');
    for (const id of ['#ft-gstart', '#ft-gend', '#ft-gmake']) $(id, dlg).oninput = () => paintGif();
    $('[data-k=vid-about]', dlg).textContent = t('Keep only the part you need: play the video, then set where it starts and ends.');
    $('[data-act=add-vid]', dlg).textContent = t('Choose a video');
    $('[data-act=trim]', dlg).textContent = t('Trim');
    $('label[for=ft-start]', dlg).textContent = t('Start (seconds)');
    $('label[for=ft-end]', dlg).textContent = t('End (seconds)');
    $('[data-act=set-start]', dlg).textContent = t('Start here');
    $('[data-act=set-end]', dlg).textContent = t('End here');
    for (const id of ['#ft-start', '#ft-end']) $(id, dlg).oninput = () => paintCut();
    $('[data-k=pdf-about]', dlg).textContent = t('Choose two or more PDFs and put them in the order you want. They become one PDF.');
    $('[data-k=pic-about]', dlg).textContent = t('Make photos smaller to send them faster. Location and camera details are left out.');
    $('[data-act=add-pdf]', dlg).textContent = t('Choose PDFs');
    $('[data-act=merge]', dlg).textContent = t('Merge into one PDF');
    $('[data-act=add-pic]', dlg).textContent = t('Choose pictures');
    $('[data-act=resize]', dlg).textContent = t('Resize');
    $('label[for=ft-max]', dlg).textContent = t('Longest side');
    $('label[for=ft-fmt]', dlg).textContent = t('Format');
    $('#ft-fmt option[value=same]', dlg).textContent = t('Same as now');
    $('label[for=ft-q]', dlg).textContent = t('Quality');
    $('.ft-out h4', dlg).textContent = t('Ready');
    $('.ft-send select', dlg).setAttribute('aria-label', t('Send to'));
    $('[data-act=send]', dlg).textContent = t('Send');
    $('[data-act=save]', dlg).textContent = t('Save on this device');
    $('[data-act=close]', dlg).textContent = t('Close');
    dlg.addEventListener('click', (e) => {
      const b = e.target.closest('button');
      if (!b) return;
      if (b.dataset.tab) return showTab(b.dataset.tab);
      const act = b.dataset.act;
      const row = b.closest('li');
      if (row && act) return rowAct(row, act);
      if (act === 'close') dlg.close();
      else if (act === 'add-pdf') pick('application/pdf,.pdf', (fs) => { pdfs = pdfs.concat(fs.filter(isPdf)).slice(0, MAX_FILES); paint(); });
      else if (act === 'add-pic') pick('image/*', (fs) => { pics = pics.concat(fs.filter(isPic)).slice(0, MAX_FILES); paint(); });
      else if (act === 'add-vid') pick('video/*', (fs) => setVideo(fs.find((f) => /^video\//.test(f.type) || /\.(mp4|m4v|mov|webm|mkv)$/i.test(f.name))));
      else if (act === 'add-gif') pick('video/*', (fs) => setGifVideo(fs.find((f) => /^video\//.test(f.type) || /\.(mp4|m4v|mov|webm|mkv)$/i.test(f.name))));
      else if (act === 'add-pages') pick('application/pdf,.pdf', (fs) => setPagesPdf(fs.find(isPdf)));
      else if (act === 'gset-start' || act === 'gset-end') {
        const v = $('.ft-gvid', dlg);
        $(act === 'gset-start' ? '#ft-gstart' : '#ft-gend', dlg).value = (Math.round(v.currentTime * 10) / 10).toFixed(1);
        paintGif();
      } else if (act === 'gif-go') makeGif();
      else if (act === 'pg-save') savePages(false);
      else if (act === 'pg-split') savePages(true);
      else if (b.dataset.pg) pageAct(Number(b.dataset.i), b.dataset.pg);
      else if (act === 'set-start' || act === 'set-end') {
        const v = $('.ft-vid', dlg);
        $(act === 'set-start' ? '#ft-start' : '#ft-end', dlg).value = (Math.round(v.currentTime * 10) / 10).toFixed(1);
        paintCut();
      } else if (act === 'trim') trim();
      else if (act === 'merge') merge();
      else if (act === 'resize') resize();
      else if (act === 'send') sendOut();
      else if (act === 'save') saveOut();
    });
    document.body.append(dlg);
    return dlg;
  }
  function showTab(name) {
    tab = name;
    for (const b of dlg.querySelectorAll('[data-tab]')) b.setAttribute('aria-selected', String(b.dataset.tab === name));
    for (const p of dlg.querySelectorAll('[data-pane]')) p.hidden = p.dataset.pane !== name;
    say('');
  }
  function say(text) { $('.ft-state', dlg).textContent = text; }
  function pick(accept, done) {
    const input = Object.assign(document.createElement('input'), { type: 'file', multiple: true, accept });
    input.onchange = () => { done([...input.files]); input.remove(); };
    input.click();
  }
  function row(f, i, n, moves) {
    const li = document.createElement('li');
    li.dataset.i = i;
    li.innerHTML = '<span class="n"></span><small></small>' + (moves
      ? `<button type="button" data-act="up" ${i ? '' : 'disabled'}>↑</button><button type="button" data-act="down" ${i < n - 1 ? '' : 'disabled'}>↓</button>` : '')
      + '<button type="button" data-act="x">✕</button>';
    $('.n', li).textContent = f.name;
    $('small', li).textContent = f.note || size(f.size);
    if (moves) {
      $('[data-act=up]', li).setAttribute('aria-label', t('Move up'));
      $('[data-act=down]', li).setAttribute('aria-label', t('Move down'));
    }
    $('[data-act=x]', li).setAttribute('aria-label', t('Remove'));
    return li;
  }
  function paint() {
    const lp = $('[data-list=pdf]', dlg), li = $('[data-list=pic]', dlg), lo = $('[data-list=out]', dlg);
    lp.replaceChildren(...pdfs.map((f, i) => row(f, i, pdfs.length, true)));
    li.replaceChildren(...pics.map((f, i) => row(f, i, pics.length, false)));
    lo.replaceChildren(...results.map((f, i) => row(f, i, results.length, false)));
    $('[data-act=merge]', dlg).disabled = busy || pdfs.length < 2;
    $('[data-act=resize]', dlg).disabled = busy || !pics.length;
    paintCut();
    paintGif();
    paintPages();
    $('.ft-out', dlg).hidden = !results.length;
    // Devices to send to: the one it was opened from first, then the others here
    const sel = $('.ft-send select', dlg);
    const list = [...peers.values()];
    if (target && peers.get(target.info.id) !== target) target = null;
    const old = sel.value;
    sel.replaceChildren(...list.map((p) => Object.assign(document.createElement('option'), { value: p.info.id, textContent: p.info.name })));
    if (!list.length) sel.append(Object.assign(document.createElement('option'), { value: '', textContent: t('No device here yet') }));
    sel.value = target ? target.info.id : list.some((p) => p.info.id === old) ? old : (list[0]?.info.id || '');
    $('[data-act=send]', dlg).disabled = !list.length;
  }
  function rowAct(li, act) {
    const i = Number(li.dataset.i);
    const list = li.parentElement.dataset.list;
    const arr = list === 'pdf' ? pdfs : list === 'pic' ? pics : results;
    if (act === 'x') arr.splice(i, 1);
    else if (act === 'up' && i > 0) [arr[i - 1], arr[i]] = [arr[i], arr[i - 1]];
    else if (act === 'down' && i < arr.length - 1) [arr[i + 1], arr[i]] = [arr[i], arr[i + 1]];
    paint();
  }

  // ---- Merge PDFs ----
  async function merge() {
    if (busy || pdfs.length < 2) return;
    busy = true;
    paint();
    say(t('Merging {n} PDFs…', { n: pdfs.length }));
    try {
      await loadScript(PDFLIB);
      const { PDFDocument } = window.PDFLib;
      const out = await PDFDocument.create();
      let pages = 0;
      for (const f of pdfs) {
        let src;
        try {
          src = await PDFDocument.load(await f.arrayBuffer(), { ignoreEncryption: false });
        } catch (err) {
          throw new Error(/encrypt/i.test(err?.message || '') ? t('{name} is locked with a password. Open it, save a copy without the password, and try again.', { name: f.name })
            : t('{name} could not be read as a PDF.', { name: f.name }));
        }
        const copied = await out.copyPages(src, src.getPageIndices());
        for (const p of copied) out.addPage(p);
        pages += copied.length;
      }
      out.setProducer('OmniBeam (pdf-lib)');
      const bytes = await out.save();
      const file = new File([bytes], `${baseName(pdfs[0].name)} (merged).pdf`, { type: 'application/pdf' });
      file.note = t('{n} pages', { n: pages }) + ' · ' + size(file.size);
      results = [file];
      say(t('Done: one PDF with {n} pages.', { n: pages }));
      wsSend({ type: 'stat', kind: 'ftpdf', n: pdfs.length });
    } catch (err) {
      say(err.message || t('Something went wrong. Try again.'));
    } finally {
      busy = false;
      paint();
    }
  }

  // ---- Resize pictures ----
  async function resizeOne(f, max, fmt, q) {
    const bmp = await createImageBitmap(f, { imageOrientation: 'from-image' });
    const k = Math.min(1, max / Math.max(bmp.width, bmp.height));
    const w = Math.max(1, Math.round(bmp.width * k)), h = Math.max(1, Math.round(bmp.height * k));
    const c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    const g = c.getContext('2d');
    let type = fmt === 'same' ? (/^image\/(png|webp)$/.test(f.type) ? f.type : 'image/jpeg') : fmt;
    if (type === 'image/jpeg') { g.fillStyle = '#fff'; g.fillRect(0, 0, w, h); }
    g.imageSmoothingQuality = 'high';
    g.drawImage(bmp, 0, 0, w, h);
    bmp.close?.();
    let blob = await new Promise((r) => c.toBlob(r, type, q));
    // A browser without WebP writing gives PNG back: say JPEG instead
    if (!blob || blob.type !== type) { type = 'image/jpeg'; blob = await new Promise((r) => c.toBlob(r, type, q)); }
    if (!blob) throw new Error('toBlob');
    const ext = type === 'image/png' ? 'png' : type === 'image/webp' ? 'webp' : 'jpg';
    const out = new File([blob], `${baseName(f.name)} (${w}x${h}).${ext}`, { type });
    out.note = `${size(f.size)} → ${size(out.size)}`;
    return out;
  }
  async function resize() {
    if (busy || !pics.length) return;
    busy = true;
    paint();
    const max = Number($('#ft-max', dlg).value) || 1920;
    const fmt = $('#ft-fmt', dlg).value;
    const q = (Number($('#ft-q', dlg).value) || 85) / 100;
    const out = [];
    let failed = 0;
    try {
      for (let i = 0; i < pics.length; i++) {
        say(t('Resizing {i} of {n}…', { i: i + 1, n: pics.length }));
        try { out.push(await resizeOne(pics[i], max, fmt, q)); } catch { failed++; }
      }
      results = out;
      const before = pics.reduce((s, f) => s + f.size, 0), after = out.reduce((s, f) => s + f.size, 0);
      say(failed ? t('{n} pictures ready. {bad} could not be opened in this browser.', { n: out.length, bad: failed })
        : t('{n} pictures ready: {before} → {after}.', { n: out.length, before: size(before), after: size(after) }));
      wsSend({ type: 'stat', kind: 'ftimg', n: out.length });
    } finally {
      busy = false;
      paint();
    }
  }

  // ---- Trim a video ----
  function setVideo(f) {
    if (!f) return toast(t('Choose a video'));
    if (vid) URL.revokeObjectURL(vid.url);
    vid = { file: f, url: URL.createObjectURL(f), dur: 0 };
    const v = $('.ft-vid', dlg);
    const ready = () => {
      if (!vid) return;
      vid.dur = isFinite(v.duration) ? v.duration : 0;
      $('#ft-start', dlg).value = '0.0';
      $('#ft-end', dlg).value = vid.dur.toFixed(1);
      for (const id of ['#ft-start', '#ft-end']) $(id, dlg).max = String(vid.dur);
      paintCut();
    };
    v.onloadedmetadata = () => {
      if (isFinite(v.duration)) return ready();
      // A recording (MediaRecorder WebM) has no length written in it: jumping far ahead makes the browser find it
      v.ondurationchange = () => {
        if (!isFinite(v.duration)) return;
        v.ondurationchange = null;
        v.currentTime = 0;
        ready();
      };
      v.currentTime = 1e9;
    };
    v.onerror = () => say(t('This browser can\'t play this video, so it can\'t trim it here.'));
    v.src = vid.url;
    $('.ft-vbox', dlg).hidden = false;
    say('');
    paintCut();
  }
  function cut() {
    const s = Math.max(0, Number($('#ft-start', dlg).value) || 0);
    const e = Math.min(vid?.dur || Infinity, Number($('#ft-end', dlg).value) || 0);
    return { s, e };
  }
  function paintCut() {
    const btn = $('[data-act=trim]', dlg);
    if (!vid || !vid.dur) { btn.disabled = true; $('.ft-len', dlg).textContent = ''; return; }
    const { s, e } = cut();
    const ok = e - s >= 0.5;
    btn.disabled = busy || !ok;
    $('.ft-len', dlg).textContent = ok ? t('Keeps {len} of {all}', { len: clock(e - s), all: clock(vid.dur) }) : t('The end must be after the start.');
  }
  const clock = (sec) => {
    const x = Math.max(0, Math.round(sec));
    const h = Math.floor(x / 3600), m = Math.floor((x % 3600) / 60), s = x % 60;
    return (h ? `${h}:${String(m).padStart(2, '0')}` : String(m)) + ':' + String(s).padStart(2, '0');
  };
  async function trim() {
    if (busy || !vid) return;
    const { s, e } = cut();
    if (e - s < 0.5) return;
    busy = true;
    paint();
    say(t('Trimming… {pct}%', { pct: 0 }));
    $('.ft-vid', dlg).pause();
    let input = null;
    try {
      await loadScript('/mediabunny.js?v=1.63.0');
      const M = window.Mediabunny;
      if (!M || !window.VideoEncoder) throw Object.assign(new Error(t('This browser can\'t trim videos. Chrome, Edge and Safari can.')), { mine: 1 });
      input = new M.Input({ source: new M.BlobSource(vid.file), formats: [M.MP4, M.QTFF, M.WEBM, M.MATROSKA] });
      const output = new M.Output({ format: new M.Mp4OutputFormat({ fastStart: 'in-memory' }), target: new M.BufferTarget() });
      const conv = await M.Conversion.init({ input, output, showWarnings: false, tracks: 'primary', trim: { start: s, end: e } });
      if (!conv.isValid || conv.discardedTracks.some((d) => d.track.type === 'video')) throw Object.assign(new Error(t('This browser can\'t trim this video. Chrome, Edge and Safari can.')), { mine: 1 });
      conv.onProgress = (p) => say(t('Trimming… {pct}%', { pct: Math.round(p * 100) }));
      await conv.execute();
      const buf = output.target.buffer;
      if (!buf || !buf.byteLength) throw Object.assign(new Error(t('Something went wrong. Try again.')), { mine: 1 });
      const file = new File([buf], `${baseName(vid.file.name)} (trimmed).mp4`, { type: 'video/mp4' });
      file.note = clock(e - s) + ' · ' + size(file.size);
      results = [file];
      say(t('Done: {len} kept, {size}.', { len: clock(e - s), size: size(file.size) }));
    } catch (err) {
      if (!err?.mine) console.warn('Trim', err);
      say(err?.mine ? err.message : t('This browser can\'t trim this video. Chrome, Edge and Safari can.'));
    } finally {
      try { input && input.dispose(); } catch {}
      busy = false;
      paint();
    }
  }

  // ---- PDF pages: turn, move, take out; save as a new PDF or split into pages ----
  // pg: { file, bytes, pages: [{ n (page number in the file, from 0), rot (added turn: 0/90/180/270), thumb? }], gen }
  let pg = null;
  let pdfjsReady = null;
  function loadPdfJs() {
    if (!pdfjsReady) {
      pdfjsReady = loadScript(PDFJS).then(() => {
        const lib = window.pdfjsLib;
        if (!lib) throw new Error('PDF.js');
        lib.GlobalWorkerOptions.workerSrc = PDF_WORKER;
        return lib;
      });
      pdfjsReady.catch(() => { pdfjsReady = null; });
    }
    return pdfjsReady;
  }
  async function setPagesPdf(f) {
    if (!f) return toast(t('Choose a PDF'));
    if (busy) return;
    busy = true;
    say(t('Opening {name}…', { name: f.name }));
    const gen = (pg?.gen || 0) + 1;
    try {
      await loadScript(PDFLIB);
      const bytes = new Uint8Array(await f.arrayBuffer());
      let doc;
      try {
        doc = await window.PDFLib.PDFDocument.load(bytes);
      } catch (err) {
        throw new Error(/encrypt/i.test(err?.message || '') ? t('{name} is locked with a password. Open it, save a copy without the password, and try again.', { name: f.name })
          : t('{name} could not be read as a PDF.', { name: f.name }));
      }
      const n = doc.getPageCount();
      if (n > MAX_PAGES) throw new Error(t('This PDF has {n} pages. Up to {max} can be changed here.', { n, max: MAX_PAGES }));
      pg = { file: f, bytes, pages: Array.from({ length: n }, (_, i) => ({ n: i, rot: 0 })), gen };
      say(t('{n} pages', { n }));
      busy = false;
      paint();
      thumbsFor(pg);
    } catch (err) {
      say(err.message || t('Something went wrong. Try again.'));
    } finally {
      busy = false;
      paint();
    }
  }
  // Small pictures of the pages, a few at a time (PDF.js); without PDF.js the page numbers are shown
  async function thumbsFor(p) {
    let doc;
    try {
      const lib = await loadPdfJs();
      doc = await lib.getDocument({ data: p.bytes.slice(), isEvalSupported: false }).promise;
      for (const page of p.pages.slice()) {
        if (pg !== p || !dlg.open) break;
        const pdfPage = await doc.getPage(page.n + 1);
        const vp0 = pdfPage.getViewport({ scale: 1 });
        const vp = pdfPage.getViewport({ scale: Math.min(88 / vp0.width, 110 / vp0.height) * (window.devicePixelRatio > 1 ? 2 : 1) });
        const c = document.createElement('canvas');
        c.width = Math.ceil(vp.width);
        c.height = Math.ceil(vp.height);
        await pdfPage.render({ canvasContext: c.getContext('2d'), viewport: vp }).promise;
        for (const x of p.pages) if (x.n === page.n) x.thumb = c;
        paintPages();
      }
    } catch (err) {
      console.info('PDF pages: no small pictures', err?.message || err);
    } finally {
      try { doc && doc.destroy(); } catch {}
    }
  }
  function paintPages() {
    const box = $('.ft-pages', dlg);
    const name = $('.ft-pgname', dlg);
    $('[data-act=pg-save]', dlg).disabled = busy || !pg || !pg.pages.length;
    $('[data-act=pg-split]', dlg).disabled = busy || !pg || pg.pages.length < 2;
    name.hidden = !pg;
    if (!pg) { box.replaceChildren(); return; }
    name.textContent = `${pg.file.name} · ${t('{n} pages', { n: pg.pages.length })}`;
    const tiles = pg.pages.map((p, i) => {
      const el = document.createElement('div');
      el.className = 'ft-pg';
      el.innerHTML = `<div class="pv"></div><small></small><div class="acts">
        <button type="button" data-pg="left" data-i="${i}" ${i ? '' : 'disabled'}>←</button>
        <button type="button" data-pg="rot" data-i="${i}">↻</button>
        <button type="button" data-pg="right" data-i="${i}" ${i < pg.pages.length - 1 ? '' : 'disabled'}>→</button>
        <button type="button" data-pg="x" data-i="${i}">✕</button></div>`;
      const pv = $('.pv', el);
      let pic;
      if (p.thumb) {
        pic = document.createElement('canvas');
        pic.width = p.thumb.width;
        pic.height = p.thumb.height;
        pic.getContext('2d').drawImage(p.thumb, 0, 0);
      } else {
        pic = document.createElement('span');
        pic.textContent = String(p.n + 1);
      }
      pic.style.transform = p.rot ? `rotate(${p.rot}deg)` : '';
      pv.appendChild(pic);
      $('small', el).textContent = t('Page {n}', { n: p.n + 1 });
      const lab = (k, text) => $(`[data-pg=${k}]`, el).setAttribute('aria-label', `${text} (${t('Page {n}', { n: p.n + 1 })})`);
      lab('left', t('Move back'));
      lab('right', t('Move on'));
      lab('rot', t('Turn'));
      lab('x', t('Take out'));
      return el;
    });
    box.replaceChildren(...tiles);
  }
  function pageAct(i, act) {
    if (!pg || busy || !pg.pages[i]) return;
    const a = pg.pages;
    if (act === 'rot') a[i].rot = (a[i].rot + 90) % 360;
    else if (act === 'x') a.splice(i, 1);
    else if (act === 'left' && i > 0) [a[i - 1], a[i]] = [a[i], a[i - 1]];
    else if (act === 'right' && i < a.length - 1) [a[i + 1], a[i]] = [a[i], a[i + 1]];
    paint();
  }
  async function savePages(split) {
    if (!pg || busy || !pg.pages.length) return;
    busy = true;
    paint();
    say(t('Making the PDF…'));
    try {
      await loadScript(PDFLIB);
      const { PDFDocument, degrees } = window.PDFLib;
      const src = await PDFDocument.load(pg.bytes);
      const base = baseName(pg.file.name);
      const make = async (list) => {
        const out = await PDFDocument.create();
        const copied = await out.copyPages(src, list.map((p) => p.n));
        copied.forEach((page, k) => {
          const turn = list[k].rot;
          if (turn) page.setRotation(degrees(((page.getRotation().angle || 0) + turn) % 360));
          out.addPage(page);
        });
        out.setProducer('OmniBeam (pdf-lib)');
        return out.save();
      };
      if (split) {
        const out = [];
        for (const [k, p] of pg.pages.entries()) {
          say(t('Splitting… {i} of {n}', { i: k + 1, n: pg.pages.length }));
          const f = new File([await make([p])], `${base} - ${t('Page {n}', { n: p.n + 1 })}.pdf`, { type: 'application/pdf' });
          f.note = size(f.size);
          out.push(f);
        }
        results = out;
        say(t('Done: {n} PDFs, one per page.', { n: out.length }));
      } else {
        const f = new File([await make(pg.pages)], `${base} (edited).pdf`, { type: 'application/pdf' });
        f.note = t('{n} pages', { n: pg.pages.length }) + ' · ' + size(f.size);
        results = [f];
        say(t('Done: one PDF with {n} pages.', { n: pg.pages.length }));
      }
    } catch (err) {
      console.warn('PDF pages', err);
      say(t('Something went wrong. Try again.'));
    } finally {
      busy = false;
      paint();
    }
  }

  // ---- Video to GIF or sound ----
  let gv = null; // { file, url, dur }
  function setGifVideo(f) {
    if (!f) return toast(t('Choose a video'));
    if (gv) URL.revokeObjectURL(gv.url);
    gv = { file: f, url: URL.createObjectURL(f), dur: 0 };
    const v = $('.ft-gvid', dlg);
    const ready = () => {
      if (!gv) return;
      gv.dur = isFinite(v.duration) ? v.duration : 0;
      $('#ft-gstart', dlg).value = '0.0';
      $('#ft-gend', dlg).value = Math.min(gv.dur, 5).toFixed(1);
      for (const id of ['#ft-gstart', '#ft-gend']) $(id, dlg).max = String(gv.dur);
      paintGif();
    };
    v.onloadedmetadata = () => {
      if (isFinite(v.duration)) return ready();
      v.ondurationchange = () => {
        if (!isFinite(v.duration)) return;
        v.ondurationchange = null;
        v.currentTime = 0;
        ready();
      };
      v.currentTime = 1e9;
    };
    v.onerror = () => say(t('This browser can\'t play this video.'));
    v.src = gv.url;
    $('.ft-gbox', dlg).hidden = false;
    say('');
    paintGif();
  }
  function gcut() {
    const s = Math.max(0, Number($('#ft-gstart', dlg).value) || 0);
    const e = Math.min(gv?.dur || Infinity, Number($('#ft-gend', dlg).value) || 0);
    return { s, e };
  }
  function paintGif() {
    const btn = $('[data-act=gif-go]', dlg);
    const gif = $('#ft-gmake', dlg).value === 'gif';
    $('#ft-gw', dlg).disabled = !gif;
    if (!gv || !gv.dur) { btn.disabled = true; $('.ft-glen', dlg).textContent = ''; return; }
    const { s, e } = gcut();
    const len = e - s;
    const ok = len >= 0.3 && (!gif || len <= GIF_MAX_S + 0.05);
    btn.disabled = busy || !ok;
    $('.ft-glen', dlg).textContent = len < 0.3 ? t('The end must be after the start.')
      : gif && len > GIF_MAX_S + 0.05 ? t('A GIF can be up to {n} seconds. Choose a shorter part.', { n: GIF_MAX_S })
      : t('Keeps {len} of {all}', { len: clock(len), all: clock(gv.dur) });
  }
  function seek(v, time) {
    return new Promise((resolve) => {
      const done = () => { clearTimeout(tm); v.removeEventListener('seeked', done); resolve(); };
      const tm = setTimeout(done, 3000);
      v.addEventListener('seeked', done);
      v.currentTime = time;
    });
  }
  async function makeGif() {
    if (busy || !gv) return;
    const { s, e } = gcut();
    if (e - s < 0.3) return;
    if ($('#ft-gmake', dlg).value === 'snd') return makeSound(s, e);
    if (e - s > GIF_MAX_S + 0.05) return;
    busy = true;
    paint();
    const v = $('.ft-gvid', dlg);
    v.pause();
    try {
      const want = Number($('#ft-gw', dlg).value) || 480;
      const w = Math.min(want, v.videoWidth || want) & ~1 || want;
      const h = Math.max(2, Math.round((v.videoHeight || w * 9 / 16) * (w / (v.videoWidth || w))));
      const c = document.createElement('canvas');
      c.width = w;
      c.height = h;
      const g = c.getContext('2d', { willReadFrequently: true });
      const frames = Math.max(1, Math.round((e - s) * GIF_FPS));
      const gif = gifStart(w, h);
      for (let k = 0; k < frames; k++) {
        if (!dlg.open) throw Object.assign(new Error('closed'), { quiet: 1 });
        say(t('Making the GIF… {pct}%', { pct: Math.round((k / frames) * 100) }));
        await seek(v, Math.min(e - 0.01, s + k / GIF_FPS));
        g.drawImage(v, 0, 0, w, h);
        gifFrame(gif, g.getImageData(0, 0, w, h).data, Math.round(100 / GIF_FPS));
        if (k % 4 === 3) await new Promise((r) => setTimeout(r, 0)); // let the page breathe
      }
      const blob = gifEnd(gif);
      const file = new File([blob], `${baseName(gv.file.name)}.gif`, { type: 'image/gif' });
      file.note = `${w}x${h} · ${clock(e - s)} · ${size(file.size)}`;
      results = [file];
      say(t('Done: a GIF of {len}, {size}.', { len: clock(e - s), size: size(file.size) }));
    } catch (err) {
      if (!err?.quiet) { console.warn('GIF', err); say(t('This browser can\'t make a GIF from this video.')); }
    } finally {
      busy = false;
      paint();
    }
  }
  async function makeSound(s, e) {
    busy = true;
    paint();
    say(t('Taking out the sound… {pct}%', { pct: 0 }));
    $('.ft-gvid', dlg).pause();
    let input = null;
    try {
      await loadScript('/mediabunny.js?v=1.63.0');
      const M = window.Mediabunny;
      if (!M) throw Object.assign(new Error(t('This browser can\'t do that here')), { mine: 1 });
      input = new M.Input({ source: new M.BlobSource(gv.file), formats: [M.MP4, M.QTFF, M.WEBM, M.MATROSKA] });
      if (!(await input.getPrimaryAudioTrack())) throw Object.assign(new Error(t('This video has no sound.')), { mine: 1 });
      const output = new M.Output({ format: new M.Mp4OutputFormat({ fastStart: 'in-memory' }), target: new M.BufferTarget() });
      const whole = s <= 0.05 && e >= gv.dur - 0.05;
      const conv = await M.Conversion.init({ input, output, showWarnings: false, video: { discard: true }, ...(whole ? {} : { trim: { start: s, end: e } }) });
      if (!conv.isValid || !conv.utilizedTracks.some((tr) => tr.type === 'audio')) throw Object.assign(new Error(t('This browser can\'t take the sound out of this video.')), { mine: 1 });
      conv.onProgress = (p) => say(t('Taking out the sound… {pct}%', { pct: Math.round(p * 100) }));
      await conv.execute();
      const buf = output.target.buffer;
      if (!buf || !buf.byteLength) throw Object.assign(new Error(t('Something went wrong. Try again.')), { mine: 1 });
      const file = new File([buf], `${baseName(gv.file.name)}.m4a`, { type: 'audio/mp4' });
      file.note = clock(e - s) + ' · ' + size(file.size);
      results = [file];
      say(t('Done: the sound of {len}, {size}.', { len: clock(e - s), size: size(file.size) }));
    } catch (err) {
      if (!err?.mine) console.warn('Sound only', err);
      say(err?.mine ? err.message : t('This browser can\'t take the sound out of this video.'));
    } finally {
      try { input && input.dispose(); } catch {}
      busy = false;
      paint();
    }
  }

  // ---- A small GIF writer: each frame with its own 256 colours (the most used ones), LZW compressed ----
  function gifStart(w, h) {
    const head = [0x47, 0x49, 0x46, 0x38, 0x39, 0x61, w & 255, w >> 8, h & 255, h >> 8, 0x70, 0, 0,
      // Plays forever (NETSCAPE2.0 loop)
      0x21, 0xff, 0x0b, ...'NETSCAPE2.0'.split('').map((ch) => ch.charCodeAt(0)), 3, 1, 0, 0, 0];
    return { w, h, parts: [new Uint8Array(head)], bins: new Int32Array(32768), sum: new Float64Array(32768 * 3), near: new Int16Array(32768) };
  }
  // The frame's colours: the 256 most used of 32768 (5 bits each of red, green, blue), each the average of the real
  // colours that fell in it; every pixel then gets the nearest of them
  function gifFrame(gif, px, delay) {
    const { w, h, bins, sum, near } = gif;
    bins.fill(0);
    sum.fill(0);
    const n = w * h;
    const key = new Uint16Array(n);
    for (let i = 0, p = 0; i < n; i++, p += 4) {
      const r = px[p], g = px[p + 1], b = px[p + 2];
      const k = ((r >> 3) << 10) | ((g >> 3) << 5) | (b >> 3);
      key[i] = k;
      bins[k]++;
      sum[k * 3] += r; sum[k * 3 + 1] += g; sum[k * 3 + 2] += b;
    }
    const used = [];
    for (let k = 0; k < 32768; k++) if (bins[k]) used.push(k);
    used.sort((a, b) => bins[b] - bins[a]);
    const top = used.slice(0, 256);
    const pal = new Uint8Array(768);
    top.forEach((k, j) => { const c = bins[k]; pal[j * 3] = sum[k * 3] / c; pal[j * 3 + 1] = sum[k * 3 + 1] / c; pal[j * 3 + 2] = sum[k * 3 + 2] / c; });
    near.fill(-1);
    top.forEach((k, j) => { near[k] = j; });
    const m = top.length;
    const idx = new Uint8Array(n);
    for (let i = 0; i < n; i++) {
      const k = key[i];
      let j = near[k];
      if (j < 0) {
        const r = ((k >> 10) << 3) | 4, g = (((k >> 5) & 31) << 3) | 4, b = ((k & 31) << 3) | 4;
        let best = 0, bd = Infinity;
        for (let q = 0; q < m; q++) {
          const dr = pal[q * 3] - r, dg = pal[q * 3 + 1] - g, db = pal[q * 3 + 2] - b;
          const d = dr * dr * 3 + dg * dg * 4 + db * db * 2;
          if (d < bd) { bd = d; best = q; }
        }
        near[k] = j = best;
      }
      idx[i] = j;
    }
    const lzw = gifLzw(idx, 8);
    const out = [0x21, 0xf9, 4, 0x04, delay & 255, delay >> 8, 0, 0, // graphic control: keep the frame, the delay
      0x2c, 0, 0, 0, 0, w & 255, w >> 8, h & 255, h >> 8, 0x87]; // the image, with its own 256 colours
    gif.parts.push(new Uint8Array(out), pal, new Uint8Array([8]));
    for (let i = 0; i < lzw.length; i += 255) {
      const len = Math.min(255, lzw.length - i);
      const blk = new Uint8Array(len + 1);
      blk[0] = len;
      blk.set(lzw.subarray(i, i + len), 1);
      gif.parts.push(blk);
    }
    gif.parts.push(new Uint8Array([0]));
  }
  // GIF's LZW (variable code size 9 to 12 bits, a clear code when the table is full)
  function gifLzw(idx, min) {
    const clear = 1 << min, eoi = clear + 1;
    let size = min + 1, next = eoi + 1;
    const out = new Uint8Array(idx.length * 2 + 1024);
    let o = 0, cur = 0, bits = 0;
    const emit = (code) => {
      cur |= code << bits;
      bits += size;
      while (bits >= 8) { out[o++] = cur & 255; cur >>>= 8; bits -= 8; }
    };
    let dict = new Map();
    emit(clear);
    let prefix = idx[0];
    for (let i = 1; i < idx.length; i++) {
      const k = idx[i];
      const key = (prefix << 8) | k;
      const v = dict.get(key);
      if (v !== undefined) { prefix = v; continue; }
      emit(prefix);
      if (next === 4096) {
        emit(clear);
        dict = new Map();
        size = min + 1;
        next = eoi + 1;
      } else {
        if (next >= 1 << size) size++;
        dict.set(key, next++);
      }
      prefix = k;
    }
    emit(prefix);
    emit(eoi);
    if (bits > 0) out[o++] = cur & 255;
    return out.subarray(0, o);
  }
  function gifEnd(gif) {
    gif.parts.push(new Uint8Array([0x3b]));
    return new Blob(gif.parts, { type: 'image/gif' });
  }

  // ---- What was made ----
  function sendOut() {
    const id = $('.ft-send select', dlg).value;
    const p = peers.get(id);
    if (!p) return toast(t('No device here yet'));
    if (!results.length) return;
    const files = results.slice();
    dlg.close();
    p.sendFiles(files);
  }
  function saveOut() {
    results.forEach((f, i) => setTimeout(() => {
      const a = document.createElement('a');
      a.href = URL.createObjectURL(f);
      a.download = f.name;
      document.body.append(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(a.href), 60000);
    }, i * 300));
  }

  function open(peer = null, which = null) {
    dialog();
    target = peer || null;
    if (which) showTab(which);
    say('');
    paint();
    if (!dlg.open) dlg.showModal();
  }
  window.addEventListener('omnibeam-peer-left', () => { if (dlg?.open) paint(); });

  window.FileTools = { open, merge, resize, gifLzw, setPagesPdf, setGifVideo, add: (kind, files) => { if (kind === 'pdf') pdfs = pdfs.concat(files); else pics = pics.concat(files); paint(); }, results: () => results };
})();
