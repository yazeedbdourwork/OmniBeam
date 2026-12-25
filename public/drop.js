// OmniBeam: share files by link (in the ⋯ menu at the top).
// The files are encrypted here with a new random AES-GCM key, uploaded to the server in parts, and the link is
// omnibeam.site/d/<id>#<key>. Browsers never send the part after # to a server, so the server only ever has
// data it can't read. The download page (drop.html + get.js) decrypts it in the receiver's browser.
// Format: part n of the files (one after the other, 4 MB each) is encrypted with IV [0,0,0,0,0,0,0,0,n (4 bytes)];
// the list of names and sizes is encrypted with IV [1,0,…,0].
// Options: how long the link works (up to the server's limit), when it opens (Opens at a set time: until then its
// page only says when; it then works for the chosen time from that moment), how many downloads it allows, a PIN or password (any
// 4 to 32 characters, see pinProof), whether chat apps may show the file name and a small picture (linkPreview),
// and an email address or phone number to send it to: an email is sent by the server when it has a Resend key
// (see emailByServer), otherwise the mail or messages app opens with the link written in. "Your links" shows how many times each link was downloaded.
// A whole folder can be shared too (its files keep their places in it: the download page saves them as one ZIP with
// the same folders). "Notify me when someone downloads my links": a notification from the server (web push, also
// while OmniBeam is closed) and, while this page is open, a message here.
// 2026-12-10: a message from the sender and a cover (the first photo) on the link's page, both inside the encrypted
// meta; "Let people comment and approve" (comments are encrypted on the page with the link's key, the sender reads
// them under Your links); "View only" (previews on the page, no Download button: the server gives no whole
// download); and Keep longer under Your links.
// 2026-12-11: "Too big? Make a live link" (live.js), also used by itself for files over the link limit.
'use strict';
(function () {
  const btn = $('#btn-link');
  const btnTo = $('#btn-sendto');
  const dlg = $('#dlg-link');
  const input = $('#link-input');
  const folderInput = $('#link-folder-input');
  // iPhones and iPads can't choose a folder in a browser
  if (isIOS || !('webkitdirectory' in folderInput)) $('#link-folder-btn').remove();
  const LINKS_KEY = 'omnibeam-links';
  let cfg = null;
  let job = null; // the upload in progress: { cancelled, id, token }

  function onConfig(e) {
    cfg = e.detail.drop || null;
    btn.hidden = btnTo.hidden = !cfg || !window.crypto?.subtle;
    if (!cfg) return;
    // Big links (2026-12-25): over bigFrom MB a link is kept for bigHours at most
    $('#link-limit').textContent = cfg.bigFrom && cfg.maxMb > cfg.bigFrom
      ? t('Up to {size} per link (over {from}: kept for {hours} hours).', { size: formatSize(cfg.maxMb * 1048576), from: formatSize(cfg.bigFrom * 1048576), hours: cfg.bigHours })
      : t('Up to {size} per link.', { size: formatSize(cfg.maxMb * 1048576) });
    for (const o of $('#link-hours').options) o.disabled = o.hidden = Number(o.value) > cfg.maxHours;
    if ($('#link-hours').selectedOptions[0]?.disabled) $('#link-hours').value = '24';
    $('#link-to-note').hidden = !cfg.email;
  }
  window.addEventListener('omnibeam-config', onConfig);
  // The config may have come before this file ran (app.js keeps it); used once the whole file has run
  if (window.omnibeamConfig) Promise.resolve().then(() => onConfig({ detail: window.omnibeamConfig }));

  const b64u = (buf) => {
    let s = '';
    for (const b of new Uint8Array(buf)) s += String.fromCharCode(b);
    return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  };
  const ivFor = (n, meta = false) => {
    const v = new Uint8Array(12);
    v[0] = meta ? 1 : 0;
    new DataView(v.buffer).setUint32(8, n);
    return v;
  };

  // What the receiver's page sends instead of the PIN: made from the PIN and the key in the link, so the server
  // (which never sees the key) can't work out the PIN from it
  async function pinProof(pin, keyB64) {
    return b64u(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`omnibeam-pin:${pin}:${keyB64}`)));
  }
  const PIN_RE = /^[^\n]{4,32}$/;
  // Text messages only on phones (a computer usually has no messages app): computers get email only
  const PHONE_DEVICE = isIOS || /Android/i.test(navigator.userAgent);
  if (!PHONE_DEVICE) {
    $('#link-sms').remove();
    $('#btn-sendto span').textContent = t('Send by email');
    $('#link-to').placeholder = t('Email address');
    $('#link-to').type = 'email';
  } else {
    $('#link-to').inputMode = 'text';
    $('#link-to').autocomplete = 'off';
  }
  const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
  const PHONE_RE = /^\+?[\d\s().-]{6,20}$/;
  // "Send to": an email address or a phone number (null if empty, false if it's neither)
  function recipient(text) {
    const v = text.trim();
    if (!v) return null;
    if (EMAIL_RE.test(v)) return { kind: 'email', to: v };
    if (PHONE_DEVICE && PHONE_RE.test(v) && v.replace(/\D/g, '').length >= 6) return { kind: 'phone', to: v.replace(/[\s().-]/g, '') };
    return false;
  }
  // The message with the link, for an email or a text message. Never the PIN: that goes another way.
  function message(l) {
    if (l.note) {
      const lines = [t('{name} sent you a secret note with OmniBeam. It opens once:', { name: me?.name || 'Someone' }), l.url];
      if (l.pin) lines.push(t('You also need a PIN to open it. I will tell you the PIN separately.'));
      return { subject: t('A secret note for you'), body: lines.join('\n') };
    }
    const lines = [t('{name} sent you files with OmniBeam:', { name: me?.name || 'Someone' }), l.url, '',
      `${l.names} · ${formatSize(l.size)}`, ...(l.opens > Date.now() ? [t('Opens {date}', { date: whenText(l.opens) })] : []),
      t('The link works until {date}.', { date: whenText(l.expires) })];
    if (l.pin) lines.push(t('You also need a PIN to open it. I will tell you the PIN separately.'));
    return { subject: t('Files for you: {names}', { names: l.names }), body: lines.join('\n') };
  }
  function mailtoUrl(l, to = '') {
    const m = message(l);
    return `mailto:${encodeURIComponent(to).replace(/%40/g, '@')}?subject=${encodeURIComponent(m.subject)}&body=${encodeURIComponent(m.body)}`;
  }
  function smsUrl(l, to = '') {
    // iPhone uses sms:NUMBER&body=, everything else sms:NUMBER?body=
    return `sms:${to}${isIOS ? '&' : '?'}body=${encodeURIComponent(message(l).body)}`;
  }
  // With email on the server (RESEND_API_KEY set there), an email address in "Send to" gets the link by email from
  // no-reply@omnibeam.site right away. If that fails (daily limit, no connection), the mail-app button is shown.
  async function emailByServer(l, to, key) {
    const status = $('#link-email-status');
    status.hidden = false;
    status.className = 'small link-email-status';
    status.textContent = t('Sending the email to {to}…', { to });
    let tz = '';
    try { tz = Intl.DateTimeFormat().resolvedOptions().timeZone || ''; } catch {}
    try {
      const r = await fetch(`/api/drop/${l.id}/email`, {
        method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Drop-Token': l.token },
        body: JSON.stringify({ to, key, lang: document.documentElement.lang || 'en', name: me?.name || '', names: l.names, tz }),
      });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw Object.assign(new Error('send'), { limit: j.error === 'limit' });
      status.classList.add('ok');
      status.textContent = '✓ ' + t('Email sent to {to}. If it does not arrive in a few minutes, check the spam folder.', { to });
      $('#link-send-to').hidden = true;
      sentStat();
      return true;
    } catch (err) {
      status.classList.add('bad');
      status.textContent = (err.limit ? t('Daily email limit reached.') : t('The email could not be sent.')) + ' ' + t('Use the button below to send it from your mail app.');
      $('#link-send-to').hidden = false;
      return false;
    }
  }
  // Fill in the email / text buttons on the "link ready" screen
  function setSendButtons(l) {
    $('#link-email-status').hidden = true;
    $('#link-email').href = mailtoUrl(l);
    const text = message(l).body;
    $('#link-wa').href = `https://wa.me/?text=${encodeURIComponent(text)}`;
    $('#link-tg').href = `https://t.me/share/url?url=${encodeURIComponent(l.url)}&text=${encodeURIComponent(text.replace(l.url, '').replace(/\n\n+/g, '\n').trim())}`;
    if ($('#link-sms')) $('#link-sms').href = smsUrl(l);
    const big = $('#link-send-to');
    big.hidden = !l.to;
    if (l.to) {
      big.href = l.to.kind === 'email' ? mailtoUrl(l, l.to.to) : smsUrl(l, l.to.to);
      big.textContent = l.to.kind === 'email' ? t('Email it to {to}', { to: l.to.to }) : t('Text it to {to}', { to: l.to.to });
    }
  }
  const sentStat = () => wsSend?.({ type: 'stat', kind: 'sendto' });

  // Links this device created, so they can be copied again or deleted early
  function loadLinks() {
    try {
      return JSON.parse(localStorage.getItem(LINKS_KEY) || '[]').filter((l) => l.expires > Date.now());
    } catch { return []; }
  }
  function saveLinks(list) {
    try { localStorage.setItem(LINKS_KEY, JSON.stringify(list)); } catch {}
  }
  const whenText = (at) => new Date(at).toLocaleString(document.documentElement.lang || undefined, { dateStyle: 'medium', timeStyle: 'short' });
  const opensText = (l) => (l.opens > Date.now() ? ' · ' + t('Opens {date}', { date: whenText(l.opens) }) : '');
  // Opens at a set time: the box shows a date and time, tomorrow at 9:00 to start with, never in the past
  const localValue = (at) => { const d = new Date(at - new Date(at).getTimezoneOffset() * 60000); return d.toISOString().slice(0, 16); };
  $('#link-later').addEventListener('change', () => {
    const box = $('#link-opens');
    $('#link-opens-box').hidden = !$('#link-later').checked;
    box.min = localValue(Date.now() + 60000);
    if (!box.value || new Date(box.value).getTime() < Date.now()) {
      const d = new Date();
      d.setDate(d.getDate() + 1);
      d.setHours(9, 0, 0, 0);
      box.value = localValue(d.getTime());
    }
    if ($('#link-later').checked) box.focus();
  });
  function timeLeft(ms) {
    const h = Math.round(ms / 3600000);
    return h >= 1 ? t('{n} h left', { n: h }) : t('{n} min left', { n: Math.max(1, Math.round(ms / 60000)) });
  }
  function renderLinks() {
    const list = loadLinks();
    saveLinks(list);
    $('#link-mine').hidden = !list.length;
    $('#link-notify').checked = notifyOn();
    const box = $('#link-list');
    box.innerHTML = '';
    for (const l of list.slice().reverse()) {
      const item = document.createElement('div');
      item.className = 'item';
      item.innerHTML = `<div class="meta"><div class="fname"></div><div class="fsize"></div></div>
        <button class="btn small ghost" data-act="copy-one">${escapeHtml(t('Copy link'))}</button>
        ${l.talk ? `<button class="btn small ghost" data-act="talk-one" aria-expanded="false">${escapeHtml(t('Comments'))}</button>` : ''}
        ${l.note ? '' : `<button class="btn small ghost" data-act="keep-one" aria-expanded="false">${escapeHtml(t('Keep longer'))}</button>`}
        ${l.note ? '' : `<button class="btn small ghost" data-act="manage-one" aria-expanded="false">${escapeHtml(t('Manage'))}</button>`}
        <button class="btn small ghost" data-act="delete-one">${escapeHtml(t('Delete'))}</button>`;
      $('.fname', item).textContent = l.names;
      $('.fsize', item).textContent = `${formatSize(l.size)} · ${timeLeft(l.expires - Date.now())}${opensText(l)} · ${l.view ? t('View only') : downloadsText(l)} · ${t('Views: {n}', { n: l.views || 0 })}${l.pin ? ' · ' + t('PIN') : ''}${l.who ? ' · 🔐 ' + l.who : ''}`
        + (l.talk ? ` · 💬 ${t('Comments: {n}', { n: l.comments || 0 })}${l.approved ? ' · ✓ ' + t('Approved: {n}', { n: l.approved }) : ''}` : '')
        + (l.alert ? ` · ✉ ${t('Email on download')}` : '');
      if (l.paused) $('.fsize', item).insertAdjacentHTML('beforeend', ` · <span class="locked">⏸ ${escapeHtml(t('Paused'))}</span>`);
      if (l.locked) $('.fsize', item).insertAdjacentHTML('beforeend', ` · <span class="locked">${escapeHtml(t('Locked: too many wrong PINs'))}</span>`);
      item.querySelector('[data-act="copy-one"]').onclick = () => copy(l.url);
      item.querySelector('[data-act="delete-one"]').onclick = () => removeLink(l);
      const talkBtn = item.querySelector('[data-act="talk-one"]');
      if (talkBtn) talkBtn.onclick = () => toggleTalk(item, l, talkBtn);
      const keepBtn = item.querySelector('[data-act="keep-one"]');
      if (keepBtn) keepBtn.onclick = () => toggleKeep(item, l, keepBtn);
      // Manage (2026-12-19, linkmore.js): change the files, download log, pause, change the PIN
      const manBtn = item.querySelector('[data-act="manage-one"]');
      if (manBtn) manBtn.onclick = () => loadLinkMore().then(() => window.LinkMore.toggle(item, l, manBtn), () => toast(t('Something went wrong. Try again.')));
      box.appendChild(item);
      if (manBtn && window.LinkMore?.isOpen(l.id)) window.LinkMore.toggle(item, l, manBtn, true);
      if (openTalk.has(l.id)) toggleTalk(item, l, talkBtn, true);
      if (openKeep.has(l.id) && keepBtn) toggleKeep(item, l, keepBtn);
    }
  }
  let linkMore = null;
  const loadLinkMore = () => linkMore || (linkMore = new Promise((resolve, reject) => {
    const s = Object.assign(document.createElement('script'), { src: '/linkmore.js?v=2', onload: resolve, onerror: () => { linkMore = null; reject(new Error('load')); } });
    document.head.append(s);
  }));
  // ---- Keep longer (2026-12-10): 1, 7 or 30 more days from now (as far as the server allows) ----
  const openKeep = new Set(); // links whose Keep longer buttons are shown (kept open when the list is drawn again)
  function toggleKeep(item, l, btn) {
    let box = $('.link-keep', item);
    if (box) { box.remove(); openKeep.delete(l.id); btn.setAttribute('aria-expanded', 'false'); return; }
    openKeep.add(l.id);
    box = document.createElement('div');
    box.className = 'link-keep';
    for (const [hours, label] of [[24, '1 day'], [168, '7 days'], [720, '30 days']]) {
      if (cfg && hours > cfg.maxHours) continue;
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'btn small';
      b.dataset.hours = String(hours);
      b.textContent = t(label);
      b.onclick = () => keepLonger(l, hours);
      box.appendChild(b);
    }
    item.appendChild(box);
    btn.setAttribute('aria-expanded', 'true');
  }
  async function keepLonger(l, hours) {
    try {
      const r = await fetch(`/api/drop/${l.id}/extend`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Drop-Token': l.token }, body: JSON.stringify({ hours }) });
      const j = await r.json().catch(() => ({}));
      if (!r.ok || !j.expires) throw new Error();
      saveLinks(loadLinks().map((x) => (x.id === l.id ? { ...x, expires: j.expires } : x)));
      openKeep.delete(l.id);
      toast(t('The link now works until {date}.', { date: whenText(j.expires) }));
      renderLinks();
    } catch {
      toast(t('Something went wrong. Try again.'));
    }
  }

  // ---- Comments and approvals on a link (2026-12-10), read here with the key in the link ----
  const fromB64u = (x) => Uint8Array.from(atob(x.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));
  const openTalk = new Set(); // links whose comments are shown (kept open when the list is drawn again)
  const clock = (sec) => {
    const s = Math.max(0, Math.floor(sec));
    const h = Math.floor(s / 3600);
    const mm = String(Math.floor((s % 3600) / 60));
    const ss = String(s % 60).padStart(2, '0');
    return h ? `${h}:${mm.padStart(2, '0')}:${ss}` : `${mm}:${ss}`;
  };
  async function readComments(l) {
    const r = await fetch(`/api/drop/${l.id}/c`, { cache: 'no-store', headers: { 'X-Drop-Token': l.token } });
    if (!r.ok) throw new Error('comments');
    const { list = [] } = await r.json();
    const key = await crypto.subtle.importKey('raw', fromB64u(l.url.split('#')[1] || ''), 'AES-GCM', false, ['decrypt']);
    const out = [];
    for (const item of list) {
      try {
        const bytes = fromB64u(item.c);
        const plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: bytes.subarray(0, 12) }, key, bytes.subarray(12));
        out.push({ ...JSON.parse(new TextDecoder().decode(plain)), at: item.at });
      } catch {} // not made with this link's key: skipped
    }
    return out;
  }
  // One comment as text: "Name approved these files." or the comment with which file and when in a video
  function talkLine(c, names) {
    const name = String(c.n || '').slice(0, 40) || t('Someone');
    const file = Number.isInteger(c.f) && c.f >= 0 && names?.[c.f] ? String(names[c.f]).split('/').pop() : '';
    if (c.ok) return { head: file ? t('{name} approved {file}.', { name, file }) : t('{name} approved these files.', { name }), text: String(c.x || '').slice(0, 1000), ok: true };
    const where = [file ? t('on {file}', { file }) : '', typeof c.s === 'number' && c.s >= 0 ? t('at {time}', { time: clock(c.s) }) : ''].filter(Boolean).join(' ');
    return { head: name + (where ? ` · ${where}` : ''), text: String(c.x || '').slice(0, 1000), ok: false };
  }
  async function toggleTalk(item, l, btn, keep) {
    let box = $('.link-talk', item);
    if (box && !keep) { box.remove(); openTalk.delete(l.id); btn?.setAttribute('aria-expanded', 'false'); return; }
    if (!box) {
      box = document.createElement('div');
      box.className = 'link-talk';
      item.appendChild(box);
    }
    openTalk.add(l.id);
    btn?.setAttribute('aria-expanded', 'true');
    try {
      const list = await readComments(l);
      box.innerHTML = '';
      if (!list.length) {
        box.innerHTML = `<p class="muted small">${escapeHtml(t('No comments yet.'))}</p>`;
        return;
      }
      for (const c of list) {
        const line = talkLine(c, l.files);
        const p = document.createElement('div');
        p.className = 'talk-item' + (line.ok ? ' ok' : '');
        p.innerHTML = '<b></b> <span class="muted small"></span><div class="talk-text"></div>';
        p.querySelector('b').textContent = (line.ok ? '✓ ' : '') + line.head;
        p.querySelector('.muted').textContent = whenText(c.at);
        p.querySelector('.talk-text').textContent = line.text;
        box.appendChild(p);
      }
    } catch {
      box.innerHTML = `<p class="muted small">${escapeHtml(t('Something went wrong. Try again.'))}</p>`;
    }
  }
  window.LinkTalk = { talkLine, clock, readComments }; // for tests

  function downloadsText(l) {
    const n = l.downloads || 0;
    const max = l.max || (l.once ? 1 : 0);
    if (max) return t('{n} of {max} downloads', { n, max });
    return n === 1 ? t('1 download') : t('{n} downloads', { n });
  }
  async function removeLink(l) {
    try {
      const r = await fetch(`/api/drop/${l.id}`, { method: 'DELETE', headers: { 'X-Drop-Token': l.token } });
      if (!r.ok && r.status !== 404) throw new Error();
      saveLinks(loadLinks().filter((x) => x.id !== l.id));
      toast(t('Link deleted'));
      if (!$('#link-done').hidden && $('#link-url').textContent === l.url) show('new');
      renderLinks();
    } catch {
      toast(t('Could not delete the link. Try again.'));
    }
  }
  async function copy(url) {
    try { await navigator.clipboard.writeText(url); } catch {
      const el = Object.assign(document.createElement('input'), { value: url });
      document.body.append(el);
      el.select();
      document.execCommand('copy');
      el.remove();
    }
    toast(t('Link copied'));
  }
  function show(view) {
    $('#link-new').hidden = view !== 'new';
    $('#link-progress').hidden = view !== 'progress';
    $('#link-done').hidden = view !== 'done';
  }
  function setBar(frac, text) {
    $('.link-bar span', dlg).style.width = `${(frac * 100).toFixed(1)}%`;
    if (text) $('#link-status').textContent = text;
  }

  // How many times each link was downloaded; drop links that are gone (all downloads used, deleted on another
  // device, or the server was cleaned up)
  async function pruneLinks() {
    const list = loadLinks();
    const gone = [];
    const info = new Map();
    await Promise.all(list.map((l) => fetch(`/api/drop/${l.id}`, { cache: 'no-store', headers: { 'X-Drop-Token': l.token } })
      .then(async (r) => {
        if (r.status === 404) gone.push(l.id);
        else if (r.ok) info.set(l.id, await r.json());
      }, () => {})));
    if (!gone.length && !info.size) return;
    saveLinks(loadLinks().filter((l) => !gone.includes(l.id)).map((l) => {
      const i = info.get(l.id);
      return i ? { ...l, downloads: i.downloads, views: i.views, max: i.max, locked: i.locked, paused: !!i.paused, pin: !!i.pin, ...(i.expires ? { expires: i.expires } : {}),
        ...(i.talk ? { comments: i.comments || 0, approved: i.approved || 0 } : {}) } : l;
    }));
    renderLinks();
  }
  let pruneTimer = 0;

  // ---- Notify me when someone downloads my links ----
  const NOTIFY_KEY = 'omnibeam-link-notify';
  const ALERT_KEY = 'omnibeam-link-alert-to'; // my email address for "Email me when someone downloads it"
  const notifyOn = () => { try { return localStorage.getItem(NOTIFY_KEY) !== '0'; } catch { return true; } };
  // For app.js (sendPushSub): the links the server may send a notification about
  window.shareLinksForPush = () => (notifyOn() ? loadLinks().filter((l) => !l.note).slice(-20).map((l) => ({ id: l.id, token: l.token })) : []);
  $('#link-notify').addEventListener('change', (e) => {
    try { localStorage.setItem(NOTIFY_KEY, e.target.checked ? '1' : '0'); } catch {}
    // Notifications while OmniBeam is closed need them turned on (asked now, while the tap counts)
    if (e.target.checked && typeof pushOn === 'function' && !pushOn() && typeof enablePush === 'function') enablePush();
    else window.sendPushSub?.();
    toast(e.target.checked ? t('You get a notification when someone downloads one of your links') : t('No notifications about downloads'));
  });
  // While this page is open: a message when a link was downloaded since the last look (every minute)
  // 2026-12-12: in the OmniBeam apps (always running, but no web push there) also while the window is hidden or
  // closed to the tray, as a notification
  async function watchDownloads() {
    const inApp = typeof IN_APP !== 'undefined' && IN_APP;
    if ((document.hidden && !inApp) || !notifyOn() || !loadLinks().length || dlg.open) return;
    const before = new Map(loadLinks().map((l) => [l.id, l.downloads || 0]));
    const talkBefore = new Map(loadLinks().map((l) => [l.id, l.comments || 0]));
    await pruneLinks();
    for (const l of loadLinks()) {
      const was = before.get(l.id);
      if (was != null && (l.downloads || 0) > was) {
        toast(t('Someone downloaded {name}', { name: l.names }), 6000);
        if (inApp && (document.hidden || !document.hasFocus()) && typeof notify === 'function') notify(t('Someone downloaded your share link'), l.names);
      }
      const said = talkBefore.get(l.id);
      if (said != null && (l.comments || 0) > said) toast(t('New comment on {name}', { name: l.names }), 6000);
    }
  }
  setInterval(watchDownloads, 60000);
  // A notification about a download was tapped: show the links
  if (/[?&]links=1/.test(location.search)) setTimeout(() => { if (cfg) open(false); }, 1500);

  // "I have the legal right to share this": in this window until it is ticked once on this device (see confirmRights
  // in app.js); unticking it again before the link is made takes it back
  const rights = $('#link-rights');
  $('input', rights).addEventListener('change', (e) => { window.setRights(e.target.checked); rights.classList.remove('need'); });
  function open(focusTo) {
    addOptions();
    if (!job) show('new');
    paintResume();
    rights.hidden = window.rightsOk();
    if (!rights.hidden) $('input', rights).checked = false;
    renderLinks();
    pruneLinks();
    dlg.showModal();
    // Download counts change while the dialog is open
    clearInterval(pruneTimer);
    pruneTimer = setInterval(() => { if (dlg.open) pruneLinks(); else clearInterval(pruneTimer); }, 15000);
    if (focusTo && !job) $('#link-to').focus();
  }
  btn.onclick = () => open(false);
  btnTo.onclick = () => open(true);
  $('#link-pin').addEventListener('input', (e) => {
    e.target.value = e.target.value.slice(0, 32);
    $('#link-pin-note').hidden = !e.target.value;
    // A link with a PIN shows nothing in chat previews
    $('#link-pub-box').hidden = !!e.target.value;
  });
  // "Show the name in chat previews": remembered on this device
  try { $('#link-pub').checked = localStorage.getItem('omnibeam-link-pub') === '1'; } catch {}
  $('#link-pub').addEventListener('change', (e) => { try { localStorage.setItem('omnibeam-link-pub', e.target.checked ? '1' : '0'); } catch {} });
  $('#link-to').addEventListener('input', (e) => { e.target.removeAttribute('aria-invalid'); });
  // The message, cover, comments and View only options (2026-12-10) are made here the first time the window opens,
  // not in index.html: the home page keeps under 1500 tags (seositecheckup)
  function addOptions() {
    if ($('#link-msg')) return;
    const msg = document.createElement('label');
    msg.className = 'field';
    msg.innerHTML = '<span></span><textarea id="link-msg" rows="2" maxlength="1000"></textarea>';
    $('span', msg).textContent = t('Message (optional)');
    $('textarea', msg).placeholder = t('For example: Here are the photos from Saturday');
    $('#link-to-note').after(msg);
    const pub = $('#link-pub-box');
    for (const [id, text] of [['link-cover', 'Show the first photo as a cover on the link\'s page'],
      ['link-talk', 'Let people comment on the files and approve them'],
      ['link-view', 'View only: people can look at the files but get no Download button']]) {
      const label = document.createElement('label');
      label.className = 'rights-check link-pub';
      label.innerHTML = `<input type="checkbox" id="${id}"><span></span>`;
      $('span', label).textContent = t(text);
      pub.before(label);
    }
    // Live link (2026-12-11, live.js): no size limit, sent straight from this page while it stays open
    if (window.RTCPeerConnection) {
      const live = document.createElement('button');
      live.type = 'button';
      live.className = 'btn ghost small link-live';
      live.dataset.act = 'live';
      live.textContent = t('Too big? Make a live link (no size limit)');
      $('#link-limit').after(live);
      live.onclick = () => { dlg.close(); window.loadLive().then(() => window.Live.pick(), (err) => toast(err.message)); };
    }
    // Email me when someone downloads it (2026-12-12): with email on the server, to my own address (remembered)
    if (cfg?.email) {
      const label = document.createElement('label');
      label.className = 'rights-check link-pub';
      label.innerHTML = '<input type="checkbox" id="link-alert"><span></span>';
      $('span', label).textContent = t('Email me when someone downloads it');
      pub.before(label);
      const box = Object.assign(document.createElement('input'), { id: 'link-alert-to', type: 'email', autocomplete: 'email', hidden: true, maxLength: 254, dir: 'ltr' });
      box.className = 'link-alert-to';
      box.placeholder = t('Your email address');
      box.setAttribute('aria-label', t('Your email address'));
      try { box.value = localStorage.getItem(ALERT_KEY) || ''; } catch {}
      pub.before(box);
      $('#link-alert').addEventListener('change', (e) => { box.hidden = !e.target.checked; if (e.target.checked && !box.value) box.focus(); });
    }
    // Only one person can open it (2026-12-15): their email gets a 6-digit code the link's page asks for
    if (cfg?.email) {
      const label = document.createElement('label');
      label.className = 'rights-check link-pub';
      label.innerHTML = '<input type="checkbox" id="link-who"><span></span>';
      $('span', label).textContent = t('Only one person can open it (a code is emailed to them)');
      pub.before(label);
      const box = Object.assign(document.createElement('input'), { id: 'link-who-to', type: 'email', autocomplete: 'email', hidden: true, maxLength: 254, dir: 'ltr' });
      box.className = 'link-alert-to';
      box.placeholder = t('Their email address');
      box.setAttribute('aria-label', t('Their email address'));
      pub.before(box);
      $('#link-who').addEventListener('change', (e) => {
        box.hidden = !e.target.checked;
        // The address typed in "Send to" is the likely one
        const to = recipient($('#link-to').value);
        if (e.target.checked && !box.value && to?.kind === 'email') box.value = to.to;
        if (e.target.checked && !box.value) box.focus();
        $('#link-pub-box').hidden = e.target.checked || !!$('#link-pin').value;
      });
    }
    const note = Object.assign(document.createElement('p'), { id: 'link-view-note', className: 'muted small', hidden: true });
    note.textContent = t('Photos, videos, music and documents can be looked at on the page. This stops the easy way to save them, not screenshots.');
    pub.before(note);
    // View only: nothing is downloaded, so a download limit doesn't apply
    $('#link-view').addEventListener('change', (e) => {
      $('#link-view-note').hidden = !e.target.checked;
      $('#link-max').disabled = e.target.checked;
    });
  }
  for (const id of ['#link-email', '#link-sms', '#link-send-to', '#link-wa', '#link-tg']) $(id)?.addEventListener('click', sentStat);
  // Check the options before files are taken (the file picker, or files dropped or pasted on this window)
  function optionsOk() {
    const to = recipient($('#link-to').value);
    if (to === false) {
      $('#link-to').setAttribute('aria-invalid', 'true');
      $('#link-to').focus();
      toast(PHONE_DEVICE ? t('Type an email address or a phone number, or leave it empty.') : t('Type an email address, or leave it empty.'));
      return false;
    }
    const pin = $('#link-pin').value;
    if (pin && !PIN_RE.test(pin)) { $('#link-pin').focus(); toast(t('The PIN or password needs 4 to 32 characters.')); return false; }
    if ($('#link-later').checked && !(new Date($('#link-opens').value).getTime() > Date.now() + 60000)) { $('#link-opens').focus(); toast(t('Pick a time in the future')); return false; }
    if (!window.rightsOk()) { window.needRights(rights); return false; }
    return true;
  }
  // 2026-12-20: files dragged onto this window, or pasted (Ctrl+V) while it shows the options, make the link the
  // same way as Choose files; the window shows "Drop files here to make a link" while something is dragged over
  const canTake = () => dlg.open && !job && !$('#link-new').hidden;
  let dragDepth = 0;
  const dragMark = (on) => {
    dlg.classList.toggle('link-drag', on);
    dlg.dataset.dropText = t('Drop files here to make a link');
  };
  dlg.addEventListener('dragenter', (e) => { if (!canTake() || !e.dataTransfer?.types?.includes('Files')) return; e.preventDefault(); dragDepth++; dragMark(true); });
  dlg.addEventListener('dragover', (e) => { if (canTake() && e.dataTransfer?.types?.includes('Files')) e.preventDefault(); });
  dlg.addEventListener('dragleave', () => { dragDepth = Math.max(0, dragDepth - 1); if (!dragDepth) dragMark(false); });
  dlg.addEventListener('drop', async (e) => {
    dragDepth = 0;
    dragMark(false);
    if (!canTake()) return;
    e.preventDefault();
    const files = window.filesFromDrop ? await window.filesFromDrop(e.dataTransfer) : [...(e.dataTransfer?.files || [])];
    if (files.length && optionsOk()) upload(files);
  });
  dlg.addEventListener('paste', (e) => {
    const files = [...(e.clipboardData?.files || [])];
    if (!files.length || !canTake()) return;
    e.preventDefault();
    if (optionsOk()) upload(files);
  });
  dlg.addEventListener('click', (e) => {
    const act = e.target.closest('[data-act]')?.dataset.act;
    if (act === 'close') dlg.close();
    else if (act === 'pick' || act === 'pick-folder') {
      if (optionsOk()) (act === 'pick-folder' ? folderInput : input).click();
    }
    else if (act === 'note-open') {
      // A secret note: text instead of files, on a link that opens once (get.js shows it and it's gone)
      const box = $('#link-note');
      box.hidden = !box.hidden;
      e.target.setAttribute('aria-expanded', String(!box.hidden));
      if (!box.hidden) $('#link-note-text').focus();
    }
    else if (act === 'note-make') {
      const to = recipient($('#link-to').value);
      if (to === false) {
        $('#link-to').setAttribute('aria-invalid', 'true');
        $('#link-to').focus();
        return toast(PHONE_DEVICE ? t('Type an email address or a phone number, or leave it empty.') : t('Type an email address, or leave it empty.'));
      }
      const pin = $('#link-pin').value;
      if (pin && !PIN_RE.test(pin)) { $('#link-pin').focus(); return toast(t('The PIN or password needs 4 to 32 characters.')); }
      const text = $('#link-note-text').value;
      if (!text.trim()) return $('#link-note-text').focus();
      if (!window.rightsOk()) return window.needRights(rights);
      upload([new File([text], 'secret-note.txt', { type: 'text/plain' })], { note: true });
    }
    else if (act === 'cancel' && job) job.cancelled = true;
    else if (act === 'copy') copy($('#link-url').textContent);
    else if (act === 'share') {
      const url = $('#link-url').textContent;
      const l = loadLinks().find((x) => x.url === url);
      const text = l ? message(l).body.replace(url, '').replace(/\n\n+/g, '\n').trim() : '';
      if (navigator.share) navigator.share({ title: 'OmniBeam', text, url }).catch(() => {});
      else copy(url);
    }
  });
  input.onchange = () => {
    const files = [...input.files];
    input.value = '';
    if (files.length) upload(files);
  };
  folderInput.onchange = () => {
    const files = [...folderInput.files].filter((f) => !/(^|\/)(\.DS_Store|Thumbs\.db|desktop\.ini)$/i.test(f.webkitRelativePath || f.name));
    folderInput.value = '';
    if (!files.length) return toast(t('This folder is empty.'));
    if (files.length > 1000) return toast(t('Too many files in this folder (up to {n}).', { n: 1000 }));
    upload(files, { folder: (files[0].webkitRelativePath || '').split('/')[0] || t('Folder') });
  };
  // Scan to PDF (scan.js) and the chat view hand their files to a new link with the options set in this window
  // 2026-12-13: a video message (record.js) comes with its own options: { vmsg, talk, hours, msg }
  window.OmniLink = { available: () => !btn.hidden && !!window.crypto?.subtle, share(files, opts = {}) { open(false); upload(files, opts); } };

  // One part by PUT, with how many bytes went so far (onSent). XMLHttpRequest, not fetch: only it tells upload progress,
  // so the bar moves smoothly on a slow line instead of jumping once per part
  const STALL_MS = window.omnibeamStallMs || 20000;
  function sendPart(url, token, body, onSent) {
    return new Promise((resolve, reject) => {
      const x = new XMLHttpRequest();
      x.open('PUT', url);
      x.setRequestHeader('X-Drop-Token', token);
      x.setRequestHeader('Content-Type', 'application/octet-stream');
      // A part that stops moving (a lost connection the browser doesn't notice, a hiccup on the way to the server)
      // is given up after STALL_MS without progress and sent again, instead of freezing the bar for minutes
      let timer = 0;
      const watch = (ms) => { clearTimeout(timer); timer = setTimeout(() => x.abort(), ms); };
      x.upload.onprogress = (e) => { watch(STALL_MS); onSent(e.loaded); };
      x.upload.onload = () => watch(STALL_MS * 2); // all sent: the server writes it and answers
      x.onload = () => {
        clearTimeout(timer);
        let j = {};
        try { j = JSON.parse(x.responseText); } catch {}
        resolve({ status: x.status, json: j });
      };
      x.onerror = x.ontimeout = x.onabort = () => { clearTimeout(timer); reject(new TypeError('network')); };
      watch(STALL_MS);
      x.send(body);
    });
  }
  async function put(url, token, body, onSent = () => {}) {
    // A few tries per part: phones switch networks, and shared hosting has hiccups. 409: that part is still
    // arriving from a try that seemed lost; asking again later answers OK once it's there
    for (let attempt = 0; ; attempt++) {
      try {
        const r = await sendPart(url, token, body, onSent);
        if (r.status >= 200 && r.status < 300) return r.json;
        if (r.status < 500 && r.status !== 409) throw Object.assign(new Error('rejected'), { fatal: true });
      } catch (err) {
        if (err.fatal || attempt >= 6) throw err;
      }
      onSent(0);
      await obSleep(1000 * Math.min(attempt + 1, 5));
    }
  }
  // Encrypt and upload all parts, UP_PARALLEL at a time. One at a time left the line idle while each part went
  // through Cloudflare to the server and back (about half the time); a few at once keeps it busy.
  // onProgress(bytes sent, all bytes); stop() true: give up (Cancel)
  const UP_PARALLEL = 4;
  // have: the parts already on the server (an upload continued after it stopped, see Resume): not sent again
  async function uploadParts(all, size, part, key, base, token, onProgress, stop, have = []) {
    const parts = Math.max(1, Math.ceil(size / part));
    const total = size + parts * 16;
    const sent = new Array(parts).fill(0);
    const done = new Set(have);
    for (const n of done) sent[n] = Math.min(part, size - n * part) + 16;
    let sum = sent.reduce((a, b) => a + b, 0);
    const todo = [...Array(parts).keys()].filter((n) => !done.has(n));
    let next = 0;
    let failed = false;
    const worker = async () => {
      while (next < todo.length && !failed) {
        if (stop()) throw new Error('cancelled');
        const n = todo[next++];
        const plain = await all.slice(n * part, Math.min(size, (n + 1) * part)).arrayBuffer();
        const sealed = await crypto.subtle.encrypt({ name: 'AES-GCM', iv: ivFor(n) }, key, plain);
        const mark = (b) => {
          sum += b - sent[n];
          sent[n] = b;
          onProgress(Math.min(sum, total), total);
        };
        await put(`${base}/${n}`, token, sealed, mark);
        mark(sealed.byteLength);
      }
    };
    await Promise.all(Array.from({ length: Math.min(UP_PARALLEL, todo.length) }, () => worker().catch((err) => { failed = true; throw err; })));
  }

  // ---- Continue an upload that stopped (2026-12-17): the connection went, the page was closed or reloaded ----
  // The link is kept (the server keeps an unfinished one 12 hours after its last part) with what is needed to go on:
  // its id, token and key, and each file's name, size and date to know the same files when they are picked again.
  // Only the parts that aren't on the server yet are sent then. One at a time (the newest).
  const RESUME_KEY = 'omnibeam-link-resume';
  const loadResume = () => { try { const r = JSON.parse(localStorage.getItem(RESUME_KEY)); return r && r.id && r.key ? r : null; } catch { return null; } };
  const saveResume = (r) => { try { if (r) localStorage.setItem(RESUME_KEY, JSON.stringify(r)); else localStorage.removeItem(RESUME_KEY); } catch {} };
  const fileSig = (f) => ({ n: (f.relPath || f.webkitRelativePath || f.name).slice(0, 200), s: f.size, m: f.lastModified || 0 });
  function paintResume() {
    const r = loadResume();
    let box = $('#link-resume');
    if (!r || r.at < Date.now() - 12 * 3600 * 1000) {
      if (r) saveResume(null);
      if (box) box.hidden = true;
      return;
    }
    if (!box) {
      box = document.createElement('div');
      box.id = 'link-resume';
      box.className = 'link-resume';
      box.style.cssText = 'border:1px solid var(--line, rgba(128,128,128,.35));border-radius:12px;padding:10px 12px;margin:0 0 12px';
      box.innerHTML = '<p><b></b> <span class="muted small"></span></p><div class="row"><button type="button" class="btn small" data-act="resume"></button>'
        + '<button type="button" class="btn ghost small" data-act="resume-drop"></button></div>';
      $('#link-new').prepend(box);
      $('[data-act=resume]', box).onclick = () => {
        const r2 = loadResume();
        if (!r2) return paintResume();
        const pickIn = Object.assign(document.createElement('input'), { type: 'file', multiple: true });
        if (r2.folder && 'webkitdirectory' in pickIn) pickIn.webkitdirectory = true;
        pickIn.onchange = () => { const fs = [...pickIn.files]; pickIn.remove(); if (fs.length) resume(fs); };
        pickIn.click();
      };
      $('[data-act=resume-drop]', box).onclick = () => {
        const r2 = loadResume();
        if (r2) fetch(`/api/drop/${r2.id}`, { method: 'DELETE', headers: { 'X-Drop-Token': r2.token } }).catch(() => {});
        saveResume(null);
        paintResume();
      };
    }
    box.hidden = false;
    $('b', box).textContent = '⏸ ' + t('An upload stopped before it finished: {name}', { name: r.names });
    $('span', box).textContent = `${Math.floor((r.pct || 0) * 100)}% · ${formatSize(r.size)} · ${t('Pick the same files again to continue where it stopped.')}`;
    $('[data-act=resume]', box).textContent = t('Continue the upload');
    $('[data-act=resume-drop]', box).textContent = t('Throw it away');
  }
  async function resume(picked) {
    const r = loadResume();
    if (!r || job || !cfg) return;
    // The same files in the same order: matched by name (and place in the folder), size and date
    const byKey = new Map(picked.map((f) => { const g = fileSig(f); return [`${g.n}|${g.s}|${g.m}`, f]; }));
    const byName = new Map(picked.map((f) => { const g = fileSig(f); return [`${g.n.split('/').pop()}|${g.s}`, f]; }));
    const files = r.orig.map((o) => byKey.get(`${o.n}|${o.s}|${o.m}`) || byName.get(`${o.n.split('/').pop()}|${o.s}`));
    if (files.some((f) => !f)) return toast(t('These aren\'t the same files. Pick: {name}', { name: r.names }), 7000);
    const current = job = { cancelled: false, id: r.id, token: r.token, keep: true };
    window.keepAwake?.('link', true);
    show('progress');
    setBar(r.pct || 0, t('Encrypting and uploading…'));
    try {
      const ready = await window.stripPlaces(files); // the same bytes as the first time (nogps.js keeps the size)
      const size = ready.reduce((s, f) => s + f.size, 0);
      if (size !== r.size) throw Object.assign(new Error(t('These aren\'t the same files. Pick: {name}', { name: r.names })), { mine: true });
      const res = await fetch(`/api/drop/${r.id}`, { cache: 'no-store', headers: { 'X-Drop-Token': r.token } });
      if (res.status === 404 || res.status === 403) {
        saveResume(null);
        throw Object.assign(new Error(t('The stopped upload is no longer on the server. Make a new link.')), { mine: true, gone: true });
      }
      if (!res.ok) throw new TypeError('network');
      const state = await res.json();
      const key = await crypto.subtle.importKey('raw', fromB64u(r.key), 'AES-GCM', false, ['encrypt']);
      wsSend?.({ type: 'stat', kind: 'linkresume' });
      if (!state.complete) await uploadParts(new Blob(ready), size, r.part, key, `/api/drop/${r.id}`, r.token, progressOf(r, size), () => current.cancelled, state.have || []);
      saveResume(null);
      await finishLink({ ...r.link, created: { id: r.id, token: r.token, expires: r.link.expires, opens: r.link.opens || 0 }, raw: fromB64u(r.key), size });
    } catch (err) {
      failed(err, current, r.size);
    } finally {
      job = null;
      window.keepAwake?.('link', false);
    }
  }
  // The progress bar (at most 5 updates a second), also kept with the stopped upload to show how far it got
  function progressOf(rec, size) {
    let shown = 0;
    let kept = 0;
    return (done, total) => {
      const now = Date.now();
      if (now - shown < 200 && done < total) return;
      shown = now;
      const frac = done / total;
      setBar(frac, `${t('Encrypting and uploading…')} ${Math.floor(frac * 100)}% · ${formatSize(Math.min(done, size))} / ${formatSize(size)}`);
      window.WatchNotes?.progress('ob-link', t('Uploading a share link'), frac, `${formatSize(Math.min(done, size))} / ${formatSize(size)}`);
      if (rec && now - kept > 2000) { kept = now; const r = loadResume(); if (r && r.id === rec.id) saveResume({ ...r, pct: frac, at: now }); }
    };
  }
  // An upload that didn't finish: kept to continue later if the connection went; thrown away if cancelled or refused
  function failed(err, current, size) {
    const keep = current.id && err.message !== 'cancelled' && (err instanceof TypeError || err.message === 'network') && loadResume()?.id === current.id;
    if (current.id && !keep && !err.gone) {
      fetch(`/api/drop/${current.id}`, { method: 'DELETE', headers: { 'X-Drop-Token': current.token } }).catch(() => {});
      if (loadResume()?.id === current.id) saveResume(null);
    }
    show('new');
    paintResume();
    if (err.message === 'cancelled') window.WatchNotes?.shown.delete('ob-link');
    else window.WatchNotes?.stopped('ob-link', t('Upload failed. Check the connection and try again.'), '');
    if (err.message !== 'cancelled' && !err.mine) window.omniReport?.('link', 'Upload failed: ' + (err.message || err.name), { size });
    if (err.message === 'cancelled') return;
    if (keep) toast(t('The upload stopped. Pick the same files again to continue where it stopped.'), 7000);
    else toast(err.message === 'rejected' || err instanceof TypeError ? t('Upload failed. Check the connection and try again.') : err.message);
  }

  // What chat apps show when the link is pasted, if the sender ticked it: the name and size, and a small JPEG of the
  // first photo. Only these are readable by the server (the files stay encrypted).
  async function linkPreview(files, size, folder) {
    const title = folder ? `📁 ${folder} (${t('{n} files', { n: files.length })}, ${formatSize(size)})`.slice(0, 120) : `${files.length > 1 ? t('{name} and {n} more', { name: files[0].name, n: files.length - 1 }) : files[0].name} (${formatSize(size)})`.slice(0, 120);
    let thumb = '';
    const photo = files.find((f) => /^image\/(jpeg|png|webp|gif)$/.test(f.type) && f.size < 40 * 1048576);
    if (photo) {
      try {
        const url = URL.createObjectURL(photo);
        const img = await new Promise((resolve, reject) => { const i = new Image(); i.onload = () => resolve(i); i.onerror = reject; i.src = url; });
        URL.revokeObjectURL(url);
        for (const [side, q] of [[600, 0.75], [400, 0.6]]) {
          const k = Math.min(1, side / Math.max(img.naturalWidth, img.naturalHeight));
          const c = Object.assign(document.createElement('canvas'), { width: Math.max(1, Math.round(img.naturalWidth * k)), height: Math.max(1, Math.round(img.naturalHeight * k)) });
          c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
          const data = c.toDataURL('image/jpeg', q).split(',')[1] || '';
          if (data.length <= 130000) { thumb = data; break; }
        }
      } catch {}
    }
    return { title, ...(thumb ? { thumb } : {}) };
  }

  // localStorage omnibeam-brand { on, n (name), c (#colour), l (logo data URL), b (background data URL) }
  function brandMeta() {
    try {
      const b = JSON.parse(localStorage.getItem('omnibeam-brand'));
      if (!b || !b.on) return null;
      const out = {};
      if (typeof b.n === 'string' && b.n.trim()) out.n = b.n.trim().slice(0, 60);
      if (/^#[0-9a-f]{6}$/i.test(b.c || '')) out.c = b.c;
      if (typeof b.l === 'string' && b.l.startsWith('data:image/')) out.l = b.l;
      if (typeof b.b === 'string' && b.b.startsWith('data:image/jpeg')) out.b = b.b;
      return Object.keys(out).length ? out : null;
    } catch { return null; }
  }
  // The cover on the link's page (2026-12-10): the first photo, at most 1200 px, as a JPEG inside the encrypted meta
  async function coverOf(files) {
    const photo = files.find((f) => /^image\/(jpeg|png|webp|gif)$/.test(f.type) && f.size < 40 * 1048576);
    if (!photo) return '';
    try {
      const url = URL.createObjectURL(photo);
      const img = await new Promise((resolve, reject) => { const i = new Image(); i.onload = () => resolve(i); i.onerror = reject; i.src = url; });
      URL.revokeObjectURL(url);
      for (const [side, q] of [[1200, 0.8], [900, 0.7], [600, 0.6]]) {
        const k = Math.min(1, side / Math.max(img.naturalWidth, img.naturalHeight));
        const c = Object.assign(document.createElement('canvas'), { width: Math.max(1, Math.round(img.naturalWidth * k)), height: Math.max(1, Math.round(img.naturalHeight * k)) });
        c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
        const data = c.toDataURL('image/jpeg', q).split(',')[1] || '';
        if (data.length <= 200000) return data;
      }
    } catch {}
    return '';
  }

  // The link is uploaded (also after continuing a stopped upload): saved under Your links, and the link, QR code and
  // ways to send it are shown. c: { created, raw, size, names, once, max, pin, pinText, note, view, talk, who,
  // metaFiles, to, alertTo }
  async function finishLink(c) {
    const { created, raw, size, names, once, max, pin, pinText, note, view, talk, who, to } = c;
    const url = `${location.origin}/d/${created.id}#${b64u(raw)}`;
    const link = { id: created.id, token: created.token, url, names, size, expires: created.expires, once, max, downloads: 0, pin: !!pin, note: !!note, ...(created.opens ? { opens: created.opens } : {}),
      ...(view ? { view: true } : {}), ...(talk ? { talk: true, comments: 0, approved: 0, files: c.metaFiles || [] } : {}), ...(who ? { who } : {}) };
    saveLinks([...loadLinks().filter((l) => l.id !== link.id), link]);
    // The Chrome extension's Gmail button (2026-12-16 b) waits for this to put the link in the email
    window.dispatchEvent(new CustomEvent('omnibeam-link', { detail: { url, names, size, expires: created.expires } }));
    window.WatchNotes?.done('ob-link', '✓ ' + t('Share link ready'), `${names} · ${formatSize(size)}`);
    if (notifyOn()) window.sendPushSub?.(); // the server learns this link may send download notifications
    $('#link-url').textContent = url;
    $('#link-summary').textContent = `${names} · ${formatSize(size)} · ${timeLeft(created.expires - Date.now())}${opensText(link)}${max ? ' · ' + (max === 1 ? t('one download') : t('{max} downloads', { max })) : ''}${view ? ' · ' + t('View only') : ''}${pin ? ' · ' + t('PIN') + (pinText ? ' ' + pinText : '') : ''}${who ? ' · ' + t('Only {email} can open it', { email: who }) : ''}`;
    setSendButtons({ ...link, to: to || null });
    if (to?.kind === 'email' && cfg.email) {
      $('#link-send-to').hidden = true;
      emailByServer(link, to.to, b64u(raw));
    }
    // Email me when it's downloaded: my address is told to the server with this link (and remembered here)
    const alertTo = c.alertTo || '';
    if (alertTo && cfg.email && !note) {
      try { localStorage.setItem(ALERT_KEY, alertTo); } catch {}
      fetch(`/api/drop/${created.id}/alert`, {
        method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Drop-Token': created.token },
        body: JSON.stringify({ to: alertTo, lang: document.documentElement.lang || 'en', names }),
      }).then((r) => {
        if (!r.ok) throw new Error('alert');
        saveLinks(loadLinks().map((x) => (x.id === created.id ? { ...x, alert: true } : x)));
        renderLinks();
      }).catch(() => toast(t('Could not turn on the download email for this link.')));
    }
    // Clear the PIN, recipient and note for the next link
    $('#link-note-text').value = '';
    $('#link-note').hidden = true;
    $('[data-act=note-open]', dlg).setAttribute('aria-expanded', 'false');
    $('#link-pin').value = '';
    $('#link-pin-note').hidden = true;
    $('#link-pub-box').hidden = false;
    $('#link-later').checked = false;
    $('#link-opens-box').hidden = true;
    $('#link-to').value = '';
    addOptions();
    $('#link-msg').value = '';
    $('#link-view').checked = $('#link-talk').checked = false;
    if ($('#link-who')) { $('#link-who').checked = false; $('#link-who-to').hidden = true; $('#link-who-to').value = ''; }
    if ($('#link-alert')) { $('#link-alert').checked = false; $('#link-alert-to').hidden = true; }
    $('#link-view-note').hidden = true;
    $('#link-max').disabled = false;
    const qrBox = $('#link-qr');
    qrBox.innerHTML = '';
    try {
      await window.loadQr(); // qrcode.js, loaded on first use (app.js)
      const qr = qrcode(0, 'M');
      qr.addData(url);
      qr.make();
      qrBox.innerHTML = qr.createSvgTag({ cellSize: 4, margin: 2, scalable: true });
    } catch {}
    show('done');
    renderLinks();
  }

  // opts.note: a secret note (one file with the text): the link opens once, whatever "Downloads allowed" says.
  // opts.folder: the name of a folder chosen whole (the files' names then keep their place in it: "Trip/day 1/a.jpg")
  async function upload(files, opts = {}) {
    if (!cfg || job) return;
    const size = files.reduce((s, f) => s + f.size, 0);
    if (!size) return toast(t('These files are empty.'));
    // Too big for a link: a live link instead (live.js), sent straight from this page with no size limit
    if (size > cfg.maxMb * 1048576) {
      if (opts.note || !window.RTCPeerConnection) return toast(t('Too large: a link can hold up to {size}. Send it directly to a device instead.', { size: formatSize(cfg.maxMb * 1048576) }));
      toast(t('Too large for a link (up to {size}), so this is a live link: no size limit, sent straight from this page.', { size: formatSize(cfg.maxMb * 1048576) }), 7000);
      if (dlg.open) dlg.close();
      return window.loadLive().then(() => window.Live.make(files), (err) => toast(err.message));
    }
    // Opens at a set time (only from this window, not for secret notes)
    const later = !opts.note && $('#link-later').checked && dlg.open;
    const opens = later ? new Date($('#link-opens').value).getTime() : 0;
    if (later && !(opens > Date.now() + 60000)) { $('#link-opens').focus(); return toast(t('Pick a time in the future')); }
    // (Scan to PDF and the chat view come here without the window's box: they ask in their own small window)
    if (!(await window.confirmRights()) || job) return;
    const current = job = { cancelled: false };
    window.keepAwake?.('link', true); // a phone that locks its screen would stop the upload
    show('progress');
    setBar(0, t('Encrypting and uploading…'));
    try {
      // The hidden place (GPS) comes out of photos and videos first (nogps.js, Settings > Privacy; on by default):
      // below, after the files' signatures are noted for Resume
      const raw = crypto.getRandomValues(new Uint8Array(16));
      const key = await crypto.subtle.importKey('raw', raw, 'AES-GCM', false, ['encrypt']);
      const nameOf = (f) => (opts.folder && (f.relPath || f.webkitRelativePath) ? f.relPath || f.webkitRelativePath : f.name).slice(0, 200);
      // From this window only (Scan to PDF and the chat view hand over files without these options)
      const fromWindow = !opts.note && dlg.open;
      const msg = (fromWindow ? $('#link-msg').value.replace(/\r\n?/g, '\n').trim().slice(0, 1000) : '') || String(opts.msg || '').slice(0, 1000);
      const cover = fromWindow && $('#link-cover').checked ? await coverOf(files) : '';
      // The person's brand (2026-12-13, ⋯ menu > Your brand, super2.js): on all their links while it is on
      const brand = brandMeta();
      if (brand && !opts.note) wsSend?.({ type: 'stat', kind: 'brand' });
      const view = fromWindow && $('#link-view').checked;
      const talk = (fromWindow && $('#link-talk').checked) || opts.talk === true;
      const orig = files.map(fileSig); // before the place is taken out: what the files are when picked again
      files = await window.stripPlaces(files);
      const meta = { v: 1, files: files.map((f) => ({ name: nameOf(f), size: f.size, type: f.type || '' })), ...(opts.note ? { note: 1 } : {}), ...(opts.folder ? { folder: String(opts.folder).slice(0, 120) } : {}),
        ...(msg ? { msg } : {}), ...(cover ? { cover } : {}), ...(opts.vmsg ? { vmsg: 1 } : {}), ...(brand && !opts.note ? { brand } : {}) };
      const encMeta = await crypto.subtle.encrypt({ name: 'AES-GCM', iv: ivFor(0, true) }, key, new TextEncoder().encode(JSON.stringify(meta)));
      if (b64u(encMeta).length > 600000) throw new Error(t('Too many files in this folder (up to {n}).', { n: 1000 }));
      let hours = Number(opts.hours) || Number($('#link-hours').value) || 24;
      if (cfg.bigFrom && size > cfg.bigFrom * 1048576 && hours > cfg.bigHours) {
        hours = cfg.bigHours;
        toast(t('Files over {from} are kept for {hours} hours.', { from: formatSize(cfg.bigFrom * 1048576), hours: cfg.bigHours }), 6000);
      }
      const max = opts.note ? 1 : view ? 0 : Number($('#link-max').value) || 0;
      const once = max === 1;
      const pinText = $('#link-pin').value;
      const pin = PIN_RE.test(pinText) ? await pinProof(pinText, b64u(raw)) : '';
      const to = recipient($('#link-to').value) || null;
      const whoOn = fromWindow && !!$('#link-who')?.checked;
      const who = whoOn ? $('#link-who-to').value.trim() : '';
      if (whoOn && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(who)) { $('#link-who-to').focus(); throw new Error(t('Type their email address, or untick Only one person can open it.')); }
      const pub = !opts.note && !pin && !who && $('#link-pub').checked ? await linkPreview(files, size, opts.folder) : undefined;
      const r = await fetch('/api/drop', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ size, hours, max, once, pin, meta: b64u(encMeta), note: !!opts.note, pub, ...(opens ? { opens } : {}), ...(view ? { view } : {}), ...(talk ? { talk } : {}), ...(who ? { who } : {}) }),
      });
      const created = await r.json().catch(() => ({}));
      if (!r.ok) {
        throw new Error(created.error === 'too-many' ? t('Too many links from your network today. Try again later.')
          : created.error === 'full' ? t('Link storage is full right now. Try again later, or send directly to a device.')
          : created.error === 'too-large' ? t('Too large: a link can hold up to {size}. Send it directly to a device instead.', { size: formatSize(cfg.maxMb * 1048576) })
          : t('Could not create the link. Try again.'));
      }
      Object.assign(current, { id: created.id, token: created.token });
      const names = opts.note ? `🔒 ${t('Secret note')}` : opts.folder ? `📁 ${opts.folder} (${t('{n} files', { n: files.length })})` : files.length > 1 ? t('{name} and {n} more', { name: files[0].name, n: files.length - 1 }) : files[0].name;
      const alertTo = $('#link-alert')?.checked ? $('#link-alert-to').value.trim() : '';
      const done = { names, once, max, pin: !!pin, pinText, note: !!opts.note, view, talk, who, metaFiles: meta.files.slice(0, 100).map((f) => f.name), expires: created.expires, opens: created.opens || 0 };
      // Kept until the upload is done, to continue it if it stops (not for secret notes: they are tiny)
      const rec = opts.note ? null : { id: created.id, token: created.token, key: b64u(raw), part: created.part, size, names, orig, folder: opts.folder ? 1 : 0, at: Date.now(), pct: 0,
        link: { ...done, pinText: '' } };
      if (rec) saveResume(rec);
      await uploadParts(new Blob(files), size, created.part, key, `/api/drop/${created.id}`, created.token, progressOf(rec, size), () => current.cancelled);
      if (rec) saveResume(null);
      await finishLink({ ...done, created, raw, size, to, alertTo });
    } catch (err) {
      failed(err, current, size);
    } finally {
      job = null;
      window.keepAwake?.('link', false);
    }
  }
  // For linkmore.js (Manage under Your links, 2026-12-19)
  window.DropApi = { uploadParts, ivFor, b64u, fromB64u, pinProof, PIN_RE, loadLinks, saveLinks, renderLinks, whenText, downloadsText,
    cfg: () => cfg, busy: () => !!job, confirmRights: () => window.confirmRights() };
})();
