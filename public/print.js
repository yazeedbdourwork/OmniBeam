// OmniBeam: print from a phone on a computer's printer (2026-12-13). Loaded by app.js when first used.
//  - On the phone (More… on a paired computer's card, "Print on this computer"): pick PDFs, photos or text files;
//    they are sent with the "print" mark (sendFiles opts.print -> request print: 1).
//  - On the computer: when they arrive, a small window asks "Print?" with the printer (the OmniBeam app lists them)
//    and how many copies; "Always print from this phone" prints the next ones by themselves. The OmniBeam desktop app
//    prints with its own printing (main.js omnibeam-print, the pages as pictures); a browser opens its print window.
// Only between paired devices. It uses app.js's helpers ($, t, toast, escapeHtml, peers, wsSend, notify…) directly.
'use strict';
(function () {
  const ALLOW_KEY = 'omnibeam-print-allow';
  const ACCEPT = 'application/pdf,.pdf,image/*,.txt,.md,.csv,text/plain';
  const MAX_PAGES = 60;
  const STYLE = `
.print-dialog { width: min(480px, 100vw); max-width: 100vw; }
.print-dialog ul { margin: 6px 0; padding-left: 20px; overflow-wrap: anywhere; }
.print-dialog .pr-opts { display: flex; gap: 8px; flex-wrap: wrap; align-items: center; margin: 8px 0; }
.print-dialog select, .print-dialog input[type=number] { padding: 8px 10px; border-radius: 12px; border: 1px solid rgba(127,127,127,.35); background: transparent; color: inherit; font: inherit; }
.print-dialog input[type=number] { width: 70px; }
.print-dialog label { display: flex; gap: 6px; align-items: center; }
.print-dialog .row { flex-wrap: wrap; }
.print-dialog [hidden] { display: none; }
`;
  let dlg = null;
  const esc = (s) => escapeHtml(String(s));
  // Sent once the link to that device is up (it may still be connecting)
  const tx = (peer, o) => peer.connect().then(() => peer.sendJson(o)).catch(() => {});
  const isPdf = (f) => f.type === 'application/pdf' || /\.pdf$/i.test(f.name || '');
  const isPic = (f) => /^image\//.test(f.type || '') || /\.(jpe?g|png|gif|webp|bmp|avif)$/i.test(f.name || '');
  const isText = (f) => /^text\//.test(f.type || '') || /\.(txt|md|csv|log)$/i.test(f.name || '');
  const printable = (f) => isPdf(f) || isPic(f) || isText(f);
  const allowList = () => { try { return JSON.parse(localStorage.getItem(ALLOW_KEY)) || []; } catch { return []; } };
  const allowKey = (peer) => (peer.pairSecret || '').slice(0, 16);
  const allowed = (peer) => !!peer.pairSecret && allowList().includes(allowKey(peer));
  function setAllowed(peer, on) {
    const list = allowList().filter((k) => k !== allowKey(peer));
    if (on && peer.pairSecret) list.push(allowKey(peer));
    try { localStorage.setItem(ALLOW_KEY, JSON.stringify(list.slice(-50))); } catch {}
  }
  const app = () => !!window.OmniBeamApp?.print;

  // ---- The phone: pick and send ----
  function send(peer) {
    if (!peer.pairSecret) return toast(t('Pair with {name} first: printing works between paired devices.', { name: peer.info.name }));
    const input = Object.assign(document.createElement('input'), { type: 'file', multiple: true, accept: ACCEPT });
    input.onchange = () => {
      const files = [...input.files];
      if (!files.length) return;
      const ok = files.filter(printable);
      if (ok.length < files.length) toast(t('Only PDFs, photos and text files can be printed. The others were left out.'), 5000);
      if (!ok.length) return;
      if (peers.get(peer.info.id) !== peer) return toast(t('{name} is no longer available', { name: peer.info.name }));
      wsSend({ type: 'stat', kind: 'printpc' });
      toast(t('Sending to {name} to print…', { name: peer.info.name }));
      peer.sendFiles(ok, { print: true });
    };
    input.click();
  }

  // ---- The computer: the pages of a file, as pictures (for the app) ----
  async function pagesOf(f, onStep) {
    if (isPic(f)) return [await new Promise((resolve, reject) => { const r = new FileReader(); r.onload = () => resolve(r.result); r.onerror = reject; r.readAsDataURL(f); })];
    if (!isPdf(f)) return null;
    await loadScript('/pdfjs/pdf.min.js?v=3.11.174');
    window.pdfjsLib.GlobalWorkerOptions.workerSrc = '/pdfjs/pdf.worker.min.js?v=3.11.174';
    const pdf = await window.pdfjsLib.getDocument({ data: new Uint8Array(await f.arrayBuffer()), isEvalSupported: false }).promise;
    const out = [];
    const n = Math.min(pdf.numPages, MAX_PAGES);
    for (let i = 1; i <= n; i++) {
      onStep?.(i, n);
      const page = await pdf.getPage(i);
      const vp = page.getViewport({ scale: 2 }); // about 144 dpi
      const c = document.createElement('canvas');
      c.width = Math.ceil(vp.width);
      c.height = Math.ceil(vp.height);
      const g = c.getContext('2d');
      g.fillStyle = '#fff';
      g.fillRect(0, 0, c.width, c.height);
      await page.render({ canvasContext: g, viewport: vp }).promise;
      out.push(c.toDataURL('image/jpeg', 0.9));
    }
    return out;
  }
  // A browser: its own print window, from a hidden frame of this page
  function printHere(f) {
    const url = URL.createObjectURL(f);
    const fr = document.createElement('iframe');
    fr.className = 'print-frame';
    fr.setAttribute('aria-hidden', 'true');
    fr.tabIndex = -1;
    Object.assign(fr.style, { position: 'fixed', right: '0', bottom: '0', width: '0', height: '0', border: '0' });
    const go = () => {
      try { fr.contentWindow.focus(); fr.contentWindow.print(); } catch { window.open(url, '_blank', 'noopener'); }
      setTimeout(() => { fr.remove(); URL.revokeObjectURL(url); }, 60000);
    };
    if (isPdf(f)) {
      fr.onload = () => setTimeout(go, 400);
      fr.src = url;
      document.body.appendChild(fr);
      return;
    }
    document.body.appendChild(fr);
    const d = fr.contentDocument;
    d.title = f.name;
    d.body.style.margin = '0';
    if (isPic(f)) {
      const img = d.createElement('img');
      Object.assign(img.style, { display: 'block', maxWidth: '100%', maxHeight: '100vh', margin: '0 auto' });
      img.onload = go;
      img.src = url;
      d.body.appendChild(img);
    } else {
      f.text().then((text) => {
        const pre = d.createElement('pre');
        Object.assign(pre.style, { whiteSpace: 'pre-wrap', wordBreak: 'break-word', font: '11pt/1.45 ui-monospace, Menlo, Consolas, monospace', margin: '0', unicodeBidi: 'plaintext' });
        pre.textContent = text;
        d.body.appendChild(pre);
        go();
      });
    }
  }
  // Print these files: with the app's own printing when it is there, else the browser's print window (one by one)
  async function printFiles(files, opts = {}) {
    if (!app()) {
      for (const f of files) printHere(f);
      return true;
    }
    let done = 0;
    for (const f of files) {
      const pages = isText(f) ? null : await pagesOf(f);
      const text = isText(f) ? (await f.text()).slice(0, 500000) : '';
      const r = await window.OmniBeamApp.print({ name: f.name, pages: pages || [], text, printer: opts.printer || '', copies: Math.min(20, Math.max(1, opts.copies || 1)), silent: !!opts.silent });
      if (r && r.ok) done++;
    }
    return done === files.length;
  }
  function dialog() {
    if (dlg) return dlg;
    const st = document.createElement('style');
    st.textContent = STYLE;
    document.head.appendChild(st);
    dlg = document.createElement('dialog');
    dlg.id = 'dlg-print';
    dlg.className = 'print-dialog';
    dlg.setAttribute('aria-labelledby', 'pr-title');
    dlg.innerHTML = `<h3 id="pr-title"></h3><ul class="pr-files"></ul>
      <div class="pr-opts"><select class="pr-printer" aria-label="${esc(t('Printer'))}" hidden></select><label>${esc(t('Copies'))} <input type="number" class="pr-copies" min="1" max="20" value="1"></label></div>
      <label class="pr-always"><input type="checkbox"> <span></span></label>
      <p class="small pr-state" role="status"></p>
      <div class="row"><button type="button" class="btn ghost" data-act="no">${esc(t('Not now'))}</button><button type="button" class="btn" data-act="print">${esc(t('Print'))}</button></div>`;
    document.body.appendChild(dlg);
    return dlg;
  }
  // Files from a phone with the print mark have arrived here
  async function received(peer, files) {
    // (received files are { name, mime, blob }: made into File objects here)
    const list = files.map((f) => (f instanceof Blob ? f : f && f.blob ? new File([f.blob], f.name || 'file', { type: f.mime || f.blob.type || '' }) : null)).filter((f) => f && printable(f));
    if (!list.length) return;
    if (allowed(peer) && app()) {
      notify(t('Printing from {name}', { name: peer.info.name }), list.map((f) => f.name).join(', '));
      const ok = await printFiles(list, { silent: true }).catch(() => false);
      tx(peer, { t: 'prt-done', ok: !!ok, n: list.length });
      return;
    }
    dialog();
    $('#pr-title', dlg).textContent = t('{name} wants to print', { name: peer.info.name });
    $('.pr-files', dlg).innerHTML = list.map((f) => `<li>${esc(f.name)}</li>`).join('');
    $('.pr-always span', dlg).textContent = t('Always print from {name} without asking', { name: peer.info.name });
    $('.pr-always', dlg).hidden = !app() || !peer.pairSecret;
    $('.pr-always input', dlg).checked = false;
    $('.pr-state', dlg).textContent = '';
    const sel = $('.pr-printer', dlg);
    sel.hidden = true;
    if (app()) {
      try {
        const r = await window.OmniBeamApp.print({ a: 'printers' });
        const ps = (r && r.list) || [];
        sel.replaceChildren(...ps.map((p) => Object.assign(document.createElement('option'), { value: p.name, textContent: p.label || p.name, selected: !!p.default })));
        sel.hidden = !ps.length;
      } catch {}
    }
    notify(t('{name} wants to print', { name: peer.info.name }), list.map((f) => f.name).join(', '));
    dlg.onclick = async (e) => {
      const act = e.target.closest('button[data-act]')?.dataset.act;
      if (act === 'no') { dlg.close(); tx(peer, { t: 'prt-done', ok: false, no: true }); }
      if (act !== 'print') return;
      if ($('.pr-always input', dlg).checked) setAllowed(peer, true);
      $('.pr-state', dlg).textContent = t('Printing…');
      const ok = await printFiles(list, { printer: sel.hidden ? '' : sel.value, copies: Number($('.pr-copies', dlg).value) || 1, silent: app() }).catch(() => false);
      dlg.close();
      tx(peer, { t: 'prt-done', ok: !!ok, n: list.length });
      if (app()) toast(ok ? t('Sent to the printer') : t('Could not print. Check the printer and try again.'));
    };
    if (!dlg.open) dlg.showModal();
  }
  function onMsg(peer, msg) {
    if (msg.t === 'prt-done') {
      toast(msg.ok ? t('{name} is printing it', { name: peer.info.name }) : msg.no ? t('{name} did not print it', { name: peer.info.name }) : t('{name} could not print it', { name: peer.info.name }), 5000);
    }
  }
  window.Print = { send, received, onMsg, printFiles, pagesOf, allowed, setAllowed, printable };
})();
