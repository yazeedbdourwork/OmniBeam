// OmniBeam: Wi-Fi QR for guests (⋯ menu → Wi-Fi QR for guests). Loaded by app.js when first used.
// Two QR codes side by side: the first joins a phone to the Wi-Fi in one scan (the standard WIFI: code that the
// iPhone and Android cameras understand), the second opens OmniBeam. On the same Wi-Fi, guests' phones and this
// device then find each other by themselves (Nearby), so they can send files with nothing to pair. Print poster
// puts both on one page to put up (app.js: printPoster). Nothing goes to the server: the codes are made here. The
// network name and password are kept on this device only when "Remember on this device" is ticked.
// It uses app.js's helpers ($, t, toast, loadQr, escapeHtml…) directly.
'use strict';
(function () {
  const KEY = 'omnibeam-wifi';
  const STYLE = `
.wifi-dialog { width: min(600px, 100vw); max-width: 100vw; max-height: 100dvh; }
@media (max-width: 600px) { .wifi-dialog { width: 100vw; margin: 0; border-radius: 0; height: 100dvh; } }
.wifi-form { display: grid; grid-template-columns: auto 1fr; gap: 8px 12px; align-items: center; margin: 10px 0; }
.wifi-form input[type=text], .wifi-form select { width: 100%; min-width: 0; padding: 8px 12px; border-radius: 12px; border: 1px solid rgba(127,127,127,.35); background: transparent; color: inherit; font: inherit; }
.wifi-form label { font-weight: 600; }
.wifi-checks { display: flex; flex-wrap: wrap; gap: 6px 18px; margin: 4px 0 8px; }
.wifi-checks label { display: flex; align-items: center; gap: 8px; cursor: pointer; }
.wifi-checks input { width: 18px; height: 18px; accent-color: var(--accent, #5248e8); }
.wifi-codes { display: grid; grid-template-columns: 1fr 1fr; gap: 12px; margin: 10px 0; }
.wifi-codes figure { margin: 0; padding: 10px; border-radius: 16px; background: #fff; color: #111; text-align: center; }
.wifi-codes figure svg { width: 100%; height: auto; display: block; }
.wifi-codes figcaption { font-weight: 700; margin-top: 4px; }
.wifi-codes .wifi-empty { display: flex; align-items: center; justify-content: center; aspect-ratio: 1; color: #666; font-size: 14px; padding: 8px; }
.wifi-dialog .row { flex-wrap: wrap; }
`;
  let dlg = null;
  const esc = (s) => escapeHtml(String(s));
  // WIFI:T:WPA;S:<name>;P:<password>;H:true;; with \ ; , : and " escaped (the format phone cameras read)
  const quote = (x) => String(x).replace(/([\\;,:"])/g, '\\$1');
  function wifiText({ ssid, pass, sec, hidden }) {
    const open = sec === 'nopass';
    return `WIFI:T:${open ? 'nopass' : sec};S:${quote(ssid)};${open ? '' : `P:${quote(pass)};`}${hidden ? 'H:true;' : ''};`;
  }
  // OmniBeam's address, in this page's language
  const siteUrl = () => {
    const lang = document.documentElement.lang || 'en';
    return `${location.origin}/${lang !== 'en' && /^[a-z]{2}$/.test(lang) ? lang + '/' : ''}`;
  };
  const saved = () => { try { return JSON.parse(localStorage.getItem(KEY) || 'null'); } catch { return null; } };
  const svgOf = (text, cell = 5) => { const q = qrcode(0, 'M'); q.addData(text); q.make(); return q.createSvgTag({ cellSize: cell, margin: 2, scalable: true }); };
  function values() {
    return {
      ssid: $('#wifi-ssid', dlg).value.trim().slice(0, 32),
      pass: $('#wifi-pass', dlg).value.slice(0, 63),
      sec: $('#wifi-sec', dlg).value,
      hidden: $('#wifi-hidden', dlg).checked,
    };
  }
  function paint() {
    const v = values();
    $('#wifi-pass', dlg).disabled = v.sec === 'nopass';
    $('#wifi-pass-row', dlg).hidden = $('#wifi-pass', dlg).hidden = v.sec === 'nopass';
    $('#wifi-code-net', dlg).innerHTML = v.ssid ? svgOf(wifiText(v)) : `<div class="wifi-empty">${esc(t('Type the network name first.'))}</div>`;
    $('#wifi-code-net', dlg).insertAdjacentHTML('beforeend', `<figcaption>${esc(t('1. Join the Wi-Fi'))}</figcaption>`);
    $('#wifi-code-app', dlg).innerHTML = svgOf(siteUrl()) + `<figcaption>${esc(t('2. Open OmniBeam'))}</figcaption>`;
    remember();
  }
  function remember() {
    try {
      if ($('#wifi-keep', dlg).checked) localStorage.setItem(KEY, JSON.stringify({ ...values(), keep: 1 }));
      else localStorage.removeItem(KEY);
    } catch {}
  }
  function dialog() {
    if (dlg) return dlg;
    const s = document.createElement('style');
    s.textContent = STYLE;
    document.head.appendChild(s);
    dlg = document.createElement('dialog');
    dlg.id = 'dlg-wifi';
    dlg.className = 'wifi-dialog';
    dlg.setAttribute('aria-labelledby', 'wifi-title');
    dlg.innerHTML = `<h3 id="wifi-title">${esc(t('Wi-Fi QR for guests'))}</h3>
      <p class="muted small">${esc(t('Guests scan the first code to join your Wi-Fi, then the second to open OmniBeam. On the same Wi-Fi, their phones and this device find each other by themselves.'))}</p>
      <div class="wifi-form">
        <label for="wifi-ssid">${esc(t('Network name'))}</label><input type="text" id="wifi-ssid" maxlength="32" autocomplete="off" autocapitalize="none" spellcheck="false">
        <label for="wifi-sec">${esc(t('Security'))}</label><select id="wifi-sec"><option value="WPA">WPA / WPA2 / WPA3</option><option value="WEP">WEP</option><option value="nopass">${esc(t('No password'))}</option></select>
        <label for="wifi-pass" id="wifi-pass-row">${esc(t('Password'))}</label><input type="text" id="wifi-pass" maxlength="63" autocomplete="off" autocapitalize="none" autocorrect="off" spellcheck="false">
      </div>
      <div class="wifi-checks">
        <label><input type="checkbox" id="wifi-hidden"><span>${esc(t('Hidden network'))}</span></label>
        <label><input type="checkbox" id="wifi-keep"><span>${esc(t('Remember on this device'))}</span></label>
      </div>
      <div class="wifi-codes"><figure id="wifi-code-net"></figure><figure id="wifi-code-app"></figure></div>
      <div class="row">
        <button type="button" class="btn ghost" data-act="close">${esc(t('Close'))}</button>
        <button type="button" class="btn" data-act="poster">${esc(t('Print poster'))}</button>
      </div>`;
    document.body.appendChild(dlg);
    dlg.addEventListener('input', paint);
    dlg.addEventListener('change', paint);
    dlg.addEventListener('click', (e) => {
      const act = e.target.closest('[data-act]')?.dataset.act;
      if (act === 'close') dlg.close();
      if (act === 'poster') poster();
    });
    return dlg;
  }
  function poster() {
    const v = values();
    if (!v.ssid) { $('#wifi-ssid', dlg).focus(); return toast(t('Type the network name first.')); }
    window.printPoster({
      kicker: t('Guest Wi-Fi'),
      title: v.ssid,
      codes: [{ text: wifiText(v), caption: t('1. Join the Wi-Fi') }, { text: siteUrl(), caption: t('2. Open OmniBeam') }],
      lines: [v.sec !== 'nopass' && v.pass ? t('Password: {pw}', { pw: v.pass }) : ''],
      small: t("No app needed: point your phone's camera at the code."),
    }).catch((err) => toast(err.message));
  }
  async function open() {
    try { await loadQr(); } catch (err) { return toast(err.message); }
    dialog();
    const s = saved();
    if (s) {
      $('#wifi-ssid', dlg).value = s.ssid || '';
      $('#wifi-pass', dlg).value = s.pass || '';
      $('#wifi-sec', dlg).value = ['WPA', 'WEP', 'nopass'].includes(s.sec) ? s.sec : 'WPA';
      $('#wifi-hidden', dlg).checked = !!s.hidden;
      $('#wifi-keep', dlg).checked = true;
    }
    paint();
    if (!dlg.open) dlg.showModal();
    if (!s) $('#wifi-ssid', dlg).focus();
  }
  window.Wifi = { open, wifiText };
})();
