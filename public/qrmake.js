// OmniBeam: Make a QR code (⋯ menu → Make a QR code, 2026-12-01). Loaded by app.js when first used.
// Type or paste anything (a web address, a phone number, a short text): its QR code shows at once, made in this
// browser (qrcode.js), and can be saved as a PNG picture, sent to a device that is here, copied or printed as a
// poster (app.js: printPoster). Nothing goes to the server. The last text is not kept.
// It uses app.js's helpers ($, t, toast, loadQr, escapeHtml, peers, printPoster…) directly.
'use strict';
(function () {
  const MAX = 900; // characters: more makes a code too dense for most phone cameras
  const STYLE = `
.qrmake-dialog { width: min(520px, 100vw); max-width: 100vw; max-height: 100dvh; }
@media (max-width: 600px) { .qrmake-dialog { width: 100vw; margin: 0; border-radius: 0; height: 100dvh; } }
.qm-text { width: 100%; min-height: 72px; padding: 10px 12px; border-radius: 12px; border: 1px solid rgba(127,127,127,.35); background: transparent; color: inherit; font: inherit; box-sizing: border-box; resize: vertical; unicode-bidi: plaintext; }
.qm-code { margin: 12px auto; padding: 12px; width: min(300px, 80vw); border-radius: 16px; background: #fff; color: #111; text-align: center; }
.qm-code svg { width: 100%; height: auto; display: block; }
.qm-code .qm-empty { display: flex; align-items: center; justify-content: center; aspect-ratio: 1; color: #666; font-size: 14px; padding: 8px; }
.qm-count { text-align: end; margin: 2px 0 0; }
.qm-send { display: flex; gap: 8px; flex-wrap: wrap; align-items: center; margin-top: 8px; }
.qm-send select { flex: 1 1 160px; padding: 9px 10px; border-radius: 12px; border: 1px solid rgba(127,127,127,.35); background: transparent; color: inherit; font: inherit; }
.qrmake-dialog .row { flex-wrap: wrap; }
`;
  let dlg = null;
  const esc = (s) => escapeHtml(String(s));
  const text = () => ($('.qm-text', dlg)?.value || '').trim().slice(0, MAX);
  function code(s) { const q = qrcode(0, s.length > 300 ? 'L' : 'M'); q.addData(s); q.make(); return q; }
  // The code as a PNG picture (white edge, black squares), about 1024 px
  async function png(s) {
    const q = code(s);
    const n = q.getModuleCount(), margin = 4;
    const cell = Math.max(4, Math.floor(1024 / (n + margin * 2)));
    const c = document.createElement('canvas');
    c.width = c.height = (n + margin * 2) * cell;
    const g = c.getContext('2d');
    g.fillStyle = '#fff';
    g.fillRect(0, 0, c.width, c.height);
    g.fillStyle = '#000';
    for (let r = 0; r < n; r++) for (let col = 0; col < n; col++) if (q.isDark(r, col)) g.fillRect((col + margin) * cell, (r + margin) * cell, cell, cell);
    const blob = await new Promise((res) => c.toBlob(res, 'image/png'));
    c.width = c.height = 0;
    const name = s.replace(/^https?:\/\/(www\.)?/i, '').replace(/[^\p{L}\p{N}]+/gu, ' ').trim().slice(0, 30) || 'code';
    return new File([blob], `QR ${name}.png`, { type: 'image/png' });
  }
  function paint() {
    const s = text();
    const box = $('.qm-code', dlg);
    box.innerHTML = s ? code(s).createSvgTag({ cellSize: 5, margin: 2, scalable: true }) : `<div class="qm-empty">${esc(t('Type or paste a link or some text.'))}</div>`;
    const svg = $('svg', box);
    if (svg) { svg.setAttribute('role', 'img'); svg.setAttribute('aria-label', t('QR code')); }
    $('.qm-count', dlg).textContent = `${$('.qm-text', dlg).value.length} / ${MAX}`;
    for (const a of ['save', 'send', 'copy', 'poster']) $(`[data-act=${a}]`, dlg).disabled = !s;
    const sel = $('.qm-send select', dlg);
    const list = [...peers.values()];
    const old = sel.value;
    sel.replaceChildren(...list.map((p) => Object.assign(document.createElement('option'), { value: p.info.id, textContent: p.info.name })));
    if (!list.length) sel.append(Object.assign(document.createElement('option'), { value: '', textContent: t('No device here yet') }));
    sel.value = list.some((p) => p.info.id === old) ? old : (list[0]?.info.id || '');
    if (!list.length) $('[data-act=send]', dlg).disabled = true;
  }
  function dialog() {
    if (dlg) return dlg;
    const st = document.createElement('style');
    st.textContent = STYLE;
    document.head.appendChild(st);
    dlg = document.createElement('dialog');
    dlg.id = 'dlg-qrmake';
    dlg.className = 'qrmake-dialog';
    dlg.setAttribute('aria-labelledby', 'qm-title');
    dlg.innerHTML = `<h3 id="qm-title">${esc(t('Make a QR code'))}</h3>
      <p class="muted small">${esc(t('Turn a link, a phone number or any text into a QR code that phones can scan.'))}</p>
      <textarea class="qm-text" maxlength="${MAX}" aria-label="${esc(t('Link or text'))}" placeholder="${esc(t('Link or text'))}" spellcheck="false" autocapitalize="none"></textarea>
      <p class="muted small qm-count"></p>
      <div class="qm-code"></div>
      <div class="row">
        <button type="button" class="btn ghost" data-act="copy">${esc(t('Copy picture'))}</button>
        <button type="button" class="btn ghost" data-act="poster">${esc(t('Print poster'))}</button>
        <button type="button" class="btn" data-act="save">${esc(t('Save on this device'))}</button>
      </div>
      <div class="qm-send"><select aria-label="${esc(t('Send to'))}"></select><button type="button" class="btn" data-act="send">${esc(t('Send'))}</button></div>
      <div class="row"><button type="button" class="btn ghost" data-act="close">${esc(t('Close'))}</button></div>`;
    document.body.appendChild(dlg);
    $('.qm-text', dlg).addEventListener('input', paint);
    dlg.addEventListener('click', async (e) => {
      const act = e.target.closest('button[data-act]')?.dataset.act;
      if (!act) return;
      if (act === 'close') return dlg.close();
      const s = text();
      if (!s) return;
      try {
        if (act === 'save') {
          const f = await png(s);
          const a = Object.assign(document.createElement('a'), { href: URL.createObjectURL(f), download: f.name });
          document.body.append(a);
          a.click();
          a.remove();
          setTimeout(() => URL.revokeObjectURL(a.href), 60000);
        } else if (act === 'send') {
          const p = peers.get($('.qm-send select', dlg).value);
          if (!p) return toast(t('No device here yet'));
          const f = await png(s);
          dlg.close();
          p.sendFiles([f]);
        } else if (act === 'copy') {
          const f = await png(s);
          if (!navigator.clipboard?.write || !window.ClipboardItem) throw new Error(t('Could not copy'));
          await navigator.clipboard.write([new ClipboardItem({ 'image/png': f })]);
          toast(t('Copied to clipboard'));
        } else if (act === 'poster') {
          await window.printPoster({ kicker: t('Scan me'), title: s.length > 60 ? s.slice(0, 57) + '…' : s, codes: [{ text: s, caption: '' }], lines: [], small: t("No app needed: point your phone's camera at the code.") });
        }
      } catch (err) {
        toast(err.message || t('Could not copy'));
      }
    });
    window.addEventListener('omnibeam-peer-left', () => { if (dlg.open) paint(); });
    return dlg;
  }
  async function open(initial = '') {
    try { await loadQr(); } catch (err) { return toast(err.message); }
    dialog();
    if (initial) $('.qm-text', dlg).value = String(initial).slice(0, MAX);
    paint();
    if (!dlg.open) dlg.showModal();
    $('.qm-text', dlg).focus();
  }
  window.QrMake = { open, png, MAX };
})();
