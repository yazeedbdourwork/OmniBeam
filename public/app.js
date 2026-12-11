// OmniBeam client: peer discovery via WebSocket, file/text transfer via WebRTC data channels.
'use strict';

// Replaced at startup by /config.json (which can include a TURN server)
let RTC_CONFIG = { iceServers: [{ urls: 'stun:stun.l.google.com:19302' }, { urls: 'stun:stun1.l.google.com:19302' }] };
let RELAY_ENABLED = true; // server relay fallback (from /config.json)
// Direct WebRTC chunks stay at 64 KB: larger messages break transfers to iPhone/Safari and were not faster.
// Server-relay chunks can be bigger (fewer requests per MB).
const MIN_CHUNK = 64 * 1024;
const MAX_CHUNK = 64 * 1024;
const RELAY_CHUNK = 256 * 1024;
// iPhone/iPad (every browser there) and Safari on a Mac
const IS_WEBKIT = /AppleWebKit/.test(navigator.userAgent) && !/Chrome\/|Chromium\//.test(navigator.userAgent);
// Files are read from disk in blocks, one block ahead of sending. Safari is slow per read, so it reads bigger ones.
const READ_BLOCK = (IS_WEBKIT ? 4 : 1) * 1024 * 1024;
// Data waiting in the direct channel's send buffer. Browsers close the channel above 16 MB, so it stays at 8 MB;
// sending tops it up when it drops below the low mark (Safari earlier, so its buffer never runs dry).
const MAX_BUFFERED = 8 * 1024 * 1024;
const LOW_BUFFERED = IS_WEBKIT ? 6 * 1024 * 1024 : MAX_BUFFERED / 2;
const RELAY_MAX_BUFFERED = 2 * 1024 * 1024;
const RTC_TIMEOUT = 8000; // how long to try a direct connection before falling back to the relay
const DIRECT_RETRY_AFTER = 10 * 60 * 1000; // after a failed direct attempt, go straight to the relay for this long
// A direct connection can work but crawl (router loopback, poor internet route): below this speed after
// SLOW_DIRECT_AFTER, the receiver moves the transfer to the server relay
const SLOW_DIRECT_RATE = 200 * 1024;
const SLOW_DIRECT_AFTER = 5000;
// Speed test (Connection check): send random data for a few seconds and see what arrives. Through the server it
// stops sooner and sends less, since that uses the hosting's bandwidth.
const SPEED_SECONDS = 6;
const SPEED_MAX_BYTES = 300 * 1024 * 1024;
const SPEED_RELAY_SECONDS = 4;
const SPEED_RELAY_MAX_BYTES = 24 * 1024 * 1024;
// Big-file mode: files from BIG_MIN up are checked piece by piece while they arrive. The receiver keeps each piece
// (BIG_SEG, 16 MB) in memory until the sender's CRC-32 of it matches, then saves it; a piece that doesn't match is
// thrown away and only that piece is sent again. So a 10 GB video never has to be sent twice because a few bytes
// went wrong, and a resume after a drop starts at the last checked piece. (Both values can be lowered for the
// tests: localStorage omnibeam-big-min / omnibeam-big-seg.)
const testNumber = (key) => { try { return Number(localStorage.getItem(key)) || 0; } catch { return 0; } };
const BIG_MIN = testNumber('omnibeam-big-min') || 1024 * 1024 * 1024;
const BIG_SEG = testNumber('omnibeam-big-seg') || 16 * 1024 * 1024;
const BIG_REDO_MAX = 6; // pieces of one file that may be sent again before the transfer gives up
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
// Problem notes for the owner's stats page (report.js); does nothing if that script didn't load
const report = (kind, message, extra) => { try { window.omniReport?.(kind, message, extra); } catch {} };
// A transfer that shows no progress for this long (with the page on screen) is reported as stuck
const STUCK_MS = testNumber('omnibeam-stuck-ms') || 30000;
// Heartbeat during direct transfers: both devices send a tiny {t:'hb'} over the data channel every HB_EVERY. If
// nothing at all arrives from the other device for HB_STALL (file data counts too), the link went silent without
// closing (a Wi-Fi that hangs, a router that drops the route): the browser's own check can take 30 s or more to
// notice. The transfer then moves to the server and continues from where it got to, like for a dropped link.
// Armed only once the other device sent a heartbeat on this channel, so older versions never trigger it.
const HB_EVERY = testNumber('omnibeam-hb-every') || 5000;
const HB_STALL = testNumber('omnibeam-hb-stall') || 15000;
// TV mode (omnibeam.site/tv): the server marks the page with class="tv". Receive-only, a big QR code, and received
// photos and videos play as a full-screen slideshow (see the TV section near the end).
const IS_TV = document.documentElement.classList.contains('tv');
// The app's address without /tv, for links other devices open (pairing, rooms)
const appPath = () => location.pathname.replace(/tv\/?$/, '');

const $ = (s, el = document) => el.querySelector(s);
// Translation lookup (see i18n.js). Falls back to the English text when no translation is loaded.
const t = (text, vars) => {
  let out = (window.I18N && window.I18N.lookup(text)) || text;
  if (vars) for (const [k, v] of Object.entries(vars)) out = out.split(`{${k}}`).join(v);
  return out;
};
const peersEl = $('#peers');
const fileInput = $('#file-input');

let me = { id: null, name: null };
let ws = null;
const peers = new Map(); // id -> Peer
let pairedCode = null;
const PUBLIC_KEY = 'omnibeam-public-room';
let publicRoom = null; // current room code (lowercase), confirmed by the server
let wantedPublicRoom = (() => { try { return localStorage.getItem(PUBLIC_KEY); } catch { return null; } })();
// Hash of the room's password, if it has one (the password itself is never stored or sent)
const PUBLIC_PASS_KEY = 'omnibeam-public-pass';
let wantedPublicPass = (() => { try { return localStorage.getItem(PUBLIC_PASS_KEY); } catch { return null; } })();
let publicLocked = false;

// ---------- Accessibility ----------
// Screen readers announce a dialog by its title: link each dialog to its first heading
document.querySelectorAll('dialog').forEach((dlg, i) => {
  if (dlg.hasAttribute('aria-labelledby') || dlg.hasAttribute('aria-label')) return;
  const h = dlg.querySelector('h1, h2, h3, [role=heading]');
  if (!h) return;
  h.id = h.id || `dlg-title-${i}`;
  dlg.setAttribute('aria-labelledby', h.id);
});
// Long texts that scroll inside a dialog: reachable with the keyboard so they can be scrolled with the arrow keys
document.querySelectorAll('dialog .text-body').forEach((el) => { el.tabIndex = 0; });

// ---------- Helpers ----------
// Scripts loaded only when needed, so phones download and run less on the first visit: more.js (connection check,
// speed test, shrinking, HEIC to JPG, ZIP, iPhone Shortcut setup) and qrcode.js (QR codes)
const scriptLoads = new Map();
function loadScript(src) {
  if (!scriptLoads.has(src)) {
    scriptLoads.set(src, new Promise((resolve, reject) => {
      // One more try after 2 s before giving up: a dropped request (Wi-Fi blip, a hiccup between Cloudflare and the
      // server) shouldn't leave e.g. the start card's QR code empty or raise an admin alert (2026-11-30: one
      // "Script did not load: /qrcode.js" on Chrome Windows, the file itself was fine). report.js leaves these
      // scripts (data-later) to this function, which reports only when both tries fail.
      let tries = 0;
      const add = () => {
        const el = document.createElement('script');
        el.src = src;
        el.dataset.later = '1';
        el.onload = resolve;
        el.onerror = () => {
          el.remove();
          if (++tries < 2) { setTimeout(add, 2000); return; }
          scriptLoads.delete(src); // try again next time
          const file = src.split('?')[0];
          try { window.omniReport?.('js', 'Script did not load: ' + file + ' (tried twice)', { src: file }); } catch {}
          reject(new Error(t('Could not load this part of OmniBeam. Check the internet connection and try again.')));
        };
        document.head.appendChild(el);
      };
      add();
    }));
  }
  return scriptLoads.get(src);
}
const loadMore = () => loadScript('/more.js?v=9');
const loadQr = () => loadScript('/qrcode.js?v=1');
// Auto-send a folder (Settings): loaded when Settings opens, or at the start when it is turned on
const loadAutoSend = () => loadScript('/autosend.js?v=1');
window.loadQr = loadQr; // for drop.js
// A poster to print (Request files, Wi-Fi QR for guests; the event album has its own, event.js): one or two big QR
// codes with a title and short lines, in a new tab that opens the print window (Save as PDF works too). Where the
// browser blocks the tab, a hidden frame of this page prints it. codes: [{ text, caption }]
async function printPoster({ kicker = '', title = '', codes = [], lines = [], small = '' }) {
  await loadQr();
  const esc = escapeHtml;
  const svg = (text) => { const q = qrcode(0, 'M'); q.addData(text); q.make(); return q.createSvgTag({ cellSize: 8, margin: 2, scalable: true }); };
  const root = document.documentElement;
  const html = `<!doctype html><html lang="${esc(root.lang || 'en')}" dir="${esc(root.dir || 'ltr')}"><head><meta charset="utf-8">`
    + `<meta name="viewport" content="width=device-width, initial-scale=1"><title>${esc(title || kicker)} | OmniBeam</title><style>`
    + '@page { margin: 14mm; } body { font-family: system-ui, -apple-system, "Segoe UI", Roboto, sans-serif; color: #111; background: #fff; text-align: center; margin: 0; padding: 16px; }'
    + '.k { margin: 6px 0 0; font-weight: 700; letter-spacing: .1em; text-transform: uppercase; color: #555; } h1 { font-size: 30pt; margin: 6px 0 16px; overflow-wrap: anywhere; }'
    + '.codes { display: flex; justify-content: center; gap: 8mm; flex-wrap: wrap; } figure { margin: 0; flex: 1 1 0; min-width: 60mm; max-width: 120mm; } figure svg { width: 100%; height: auto; }'
    + 'figcaption { font-size: 19pt; font-weight: 800; margin-top: 2px; } .l { font-size: 15pt; margin: 10px 0 0; overflow-wrap: anywhere; } .s { font-size: 12pt; color: #333; margin: 16px 0 4px; }'
    + '.b { font-weight: 700; color: #5248e8; } .p { margin: 18px auto 0; padding: 10px 26px; border: 0; border-radius: 999px; background: #5248e8; color: #fff; font: inherit; font-weight: 700; cursor: pointer; }'
    + '@media print { .p { display: none; } body { padding: 0; } }</style></head><body>'
    + (kicker ? `<p class="k">${esc(kicker)}</p>` : '') + (title ? `<h1>${esc(title)}</h1>` : '')
    + `<div class="codes">${codes.map((c) => `<figure>${svg(c.text)}${c.caption ? `<figcaption>${esc(c.caption)}</figcaption>` : ''}</figure>`).join('')}</div>`
    + lines.filter(Boolean).map((l) => `<p class="l">${esc(l)}</p>`).join('') + (small ? `<p class="s">${esc(small)}</p>` : '')
    + `<p class="b">omnibeam.site</p><button type="button" class="p">${esc(t('Print poster'))}</button></body></html>`;
  let w = null;
  try { w = window.open('', '_blank'); } catch {}
  if (w && w.document) {
    w.document.open();
    w.document.write(html);
    w.document.close();
    w.document.querySelector('.p').onclick = () => w.print();
    setTimeout(() => { try { w.focus(); w.print(); } catch {} }, 300);
    return;
  }
  const frame = document.createElement('iframe');
  frame.setAttribute('aria-hidden', 'true');
  frame.tabIndex = -1;
  frame.style.cssText = 'position:fixed;right:0;bottom:0;width:1px;height:1px;border:0;opacity:0';
  document.body.appendChild(frame);
  frame.contentDocument.open();
  frame.contentDocument.write(html);
  frame.contentDocument.close();
  setTimeout(() => { frame.contentWindow.focus(); frame.contentWindow.print(); }, 300);
  setTimeout(() => frame.remove(), 120000);
}
window.printPoster = printPoster;
// A function from more.js, loaded on first use
const more = (name) => async (...args) => {
  try {
    await loadMore();
  } catch (err) {
    toast(err.message);
    throw err;
  }
  return window.More[name](...args);
};
// media.js: taking a photo, voice notes, sharing a screen, secret notes and previews of received files
const loadMedia = () => loadScript('/media.js?v=7');
// Copy text from a photo or scan (ocr.js, Tesseract in public/ocr/): from a picture's or PDF's preview (media.js)
const loadOcr = () => loadScript('/ocr.js?v=3');
// webcam.js: a phone as a webcam or microphone for a computer
const webcam = (name) => async (...args) => {
  try {
    await loadScript('/webcam.js?v=3');
  } catch (err) {
    toast(err.message);
    throw err;
  }
  return window.Webcam[name](...args);
};
// call.js: voice and video calls between two devices; edit.js: crop, rotate, draw on and blur a photo before sending
const lazyModule = (src, global) => (name) => async (...args) => {
  try {
    await loadScript(src);
  } catch (err) {
    toast(err.message);
    throw err;
  }
  return window[global][name](...args);
};
const calls = lazyModule('/call.js?v=1', 'Calls');
const groupCalls = lazyModule('/gcall.js?v=1', 'GroupCalls'); // Group calls (2026-11-29)
const walkie = lazyModule('/walkie.js?v=1', 'Walkie'); // Walkie-talkie (2026-11-29)
let gcallQueue = Promise.resolve(), wtQueue = Promise.resolve();
const photoEdit = lazyModule('/edit.js?v=1', 'PhotoEdit');
const media = (name) => async (...args) => {
  try {
    await loadMedia();
  } catch (err) {
    toast(err.message);
    throw err;
  }
  return window.Media[name](...args);
};
function deviceName() {
  const ua = navigator.userAgent;
  const os = /Android/.test(ua) ? 'Android' : /iPhone|iPad|iPod/.test(ua) ? 'iOS'
    : /Windows/.test(ua) ? 'Windows' : /Mac OS X/.test(ua) ? 'macOS' : /Linux/.test(ua) ? 'Linux' : 'Device';
  const browser = /Edg\//.test(ua) ? 'Edge' : /OPR\//.test(ua) ? 'Opera' : /Firefox\//.test(ua) ? 'Firefox'
    : /Chrome\//.test(ua) ? 'Chrome' : /Safari\//.test(ua) ? 'Safari' : 'Browser';
  return `${os} ${browser}`;
}
function deviceType(device) {
  return /Android|iOS/.test(device) ? 'mobile' : 'desktop';
}
function colorFor(str) {
  let h = 0;
  for (const c of str) h = (h * 31 + c.charCodeAt(0)) % 360;
  // Soft pastel gradient avatars to match the clay look
  return `linear-gradient(145deg, hsl(${h} 75% 72%), hsl(${(h + 30) % 360} 65% 60%))`;
}
const ICONS = {
  desktop: '<svg viewBox="0 0 24 24"><rect x="3" y="4" width="18" height="12" rx="2"/><path d="M8 20h8M12 16v4"/></svg>',
  mobile: '<svg viewBox="0 0 24 24"><rect x="7" y="2" width="10" height="20" rx="2"/><path d="M11 18h2"/></svg>',
};
// Pictures a device can show instead of its device icon (Settings > Change name and picture). The server only
// passes on these, so a name card can't carry anything else.
const AVATARS = ['😀', '😎', '🤓', '🥳', '🤖', '👻', '👽', '🐱', '🐶', '🦊', '🐼', '🐨', '🦁', '🐯', '🐸', '🐵', '🐧', '🦉', '🐙', '🦄',
  '🐝', '🌵', '🌻', '🍀', '🍉', '🍕', '⭐', '🔥', '⚡', '🌈', '🎧', '🎮', '🎸', '🚀', '🏠', '💼', '🎨', '📷', '⚽', '💻'];
// Extra pictures for supporters (Settings -> Supporter); the server passes them on only for a checked code
const SUPPORTER_AVATARS = ['🦋', '🐳', '🦖', '🐲', '🦩', '🦚', '🌸', '🌙', '💎', '👑', '🎃', '🧸', '🍩', '🧁', '🏆', '🛸', '🪐', '🎯', '🧩', '🌊'];
// ---------- Supporter perks (Settings -> Supporter, codes made on /stats, see Supporter codes in server.js) ----------
// A code from the owner, after a donation, unlocks: the ♥ on this device's card (the server checks the code before it
// shows it to others), four colour themes and extra pictures. Nothing else is locked: OmniBeam is free for everyone.
// The accepted code is kept on this device, so the perks also work offline; a code the server says was taken back
// turns them off.
const SUPPORTER_LS = 'omnibeam-supporter';
const COLOR_KEY = 'omnibeam-color';
const SUPPORTER_COLORS = ['ocean', 'forest', 'sunset', 'rose'];
function applyColor(c) {
  if (SUPPORTER_COLORS.includes(c)) document.documentElement.dataset.color = c;
  else delete document.documentElement.dataset.color;
}
const Supporter = {
  saved() {
    try { const v = JSON.parse(localStorage.getItem(SUPPORTER_LS)); return v && typeof v.code === 'string' ? v : null; } catch { return null; }
  },
  on() { return !!this.saved(); },
  code() { return this.saved()?.code || ''; },
  color() {
    if (!this.on()) return '';
    try { const c = localStorage.getItem(COLOR_KEY) || ''; return SUPPORTER_COLORS.includes(c) ? c : ''; } catch { return ''; }
  },
  setColor(c) {
    try { if (c) localStorage.setItem(COLOR_KEY, c); else localStorage.removeItem(COLOR_KEY); } catch {}
    this.apply();
  },
  // Checks the code with the server (/api/supporter, a few tries per network), then keeps it. true / false.
  async unlock(code) {
    code = String(code || '').trim().toUpperCase();
    const r = await fetch('/api/supporter', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ code }), cache: 'no-store' });
    if (r.status === 429) throw new Error(t('Too many attempts. Wait a few minutes and try again.'));
    if (!r.ok) throw new Error(t('Could not check the code. Check the internet connection and try again.'));
    const res = await r.json().catch(() => ({}));
    if (!res.ok) return false;
    try { localStorage.setItem(SUPPORTER_LS, JSON.stringify({ code, at: Date.now() })); } catch {}
    wsSend({ type: 'supporter', code });
    this.apply();
    return true;
  },
  remove() {
    const hadExtra = SUPPORTER_AVATARS.includes((() => { try { return localStorage.getItem(AVATAR_KEY); } catch { return ''; } })());
    try { localStorage.removeItem(SUPPORTER_LS); localStorage.removeItem(COLOR_KEY); } catch {}
    if (hadExtra) { try { localStorage.removeItem(AVATAR_KEY); } catch {} wsSend({ type: 'rename', avatar: '' }); }
    wsSend({ type: 'supporter', code: '' });
    this.apply();
  },
  // What the server said about the code when this device connected (off: supporter codes aren't set up there)
  onServer(msg) {
    if (msg.off || msg.ok || !this.on()) return;
    try { localStorage.removeItem(SUPPORTER_LS); localStorage.removeItem(COLOR_KEY); } catch {}
    this.apply();
    toast(t('This supporter code no longer works, so the supporter perks are off on this device.'), 6000);
  },
  apply() {
    applyColor(this.color());
    const on = this.on();
    const off = document.getElementById('supporter-off');
    if (!off) return;
    off.hidden = on;
    $('#supporter-on').hidden = !on;
    const now = this.color();
    for (const b of document.querySelectorAll('#supporter-colors [data-color]')) b.setAttribute('aria-pressed', String(b.dataset.color === now));
    const mine = $('#me-supporter');
    if (mine) mine.hidden = !on;
    if (typeof showMyAvatar === 'function' && me) showMyAvatar();
  },
};
try { applyColor(Supporter.color()); } catch {}
window.addEventListener('storage', (e) => { if (e.key === SUPPORTER_LS || e.key === COLOR_KEY) Supporter.apply(); });
const avatarHtml = (avatar, device) => (AVATARS.includes(avatar) || SUPPORTER_AVATARS.includes(avatar) ? `<span class="emoji">${avatar}</span>` : ICONS[deviceType(device || '')]);
function formatDuration(sec) {
  if (!isFinite(sec) || sec < 0) return '';
  sec = Math.ceil(sec);
  if (sec < 60) return `${sec}s`;
  if (sec < 3600) return `${Math.floor(sec / 60)}m ${String(sec % 60).padStart(2, '0')}s`;
  return `${Math.floor(sec / 3600)}h ${String(Math.floor(sec / 60) % 60).padStart(2, '0')}m`;
}
function formatSize(n) {
  if (n < 1024) return n + ' B';
  const u = ['KB', 'MB', 'GB', 'TB'];
  let i = -1;
  do { n /= 1024; i++; } while (n >= 1024 && i < u.length - 1);
  return n.toFixed(n < 10 ? 1 : 0) + ' ' + u[i];
}
function escapeHtml(s) {
  return s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}
function linkify(text) {
  return escapeHtml(text).replace(/https?:\/\/[^\s<]+/g, (u) => `<a href="${u}" target="_blank" rel="noopener noreferrer">${u}</a>`);
}
// Chat text styles (2026-11-29, like WhatsApp): *bold*, _italic_, ~strike~, `code` and ```a block of code```, in the
// chat with one device and the group chat. The marks stay in the message itself, so older versions, notifications
// and the history show them as typed. Links are left as links; nothing inside `code` is styled.
const FMT_RE = [
  [/(^|[\s(\[{;>])\*(?=\S)([^*\n]*?\S)\*(?=$|[\s.,!?:;)\]}&<])/g, 'b'],
  [/(^|[\s(\[{;>])_(?=\S)([^_\n]*?\S)_(?=$|[\s.,!?:;)\]}&<])/g, 'i'],
  [/(^|[\s(\[{;>])~(?=\S)([^~\n]*?\S)~(?=$|[\s.,!?:;)\]}&<])/g, 's'],
];
function fmtInline(text) {
  // Plain words (no links): escaped, then styled
  let h = escapeHtml(text);
  for (const [re, tag] of FMT_RE) h = h.replace(re, (m, pre, inner) => `${pre}<${tag}>${inner}</${tag}>`);
  return h;
}
function fmtPlain(text) {
  const out = [];
  const re = /https?:\/\/[^\s<]+/g;
  let at = 0, m;
  while ((m = re.exec(text))) {
    out.push(fmtInline(text.slice(at, m.index)));
    const u = escapeHtml(m[0]);
    out.push(`<a href="${u}" target="_blank" rel="noopener noreferrer">${u}</a>`);
    at = m.index + m[0].length;
  }
  out.push(fmtInline(text.slice(at)));
  return out.join('');
}
function fmtText(text) {
  text = String(text ?? '');
  if (!/[*_~`]/.test(text)) return linkify(text);
  const out = [];
  // ```block``` first, then `code`: their insides are shown exactly as typed
  const re = /```\n?([\s\S]+?)\n?```|`([^`\n]+)`/g;
  let at = 0, m;
  while ((m = re.exec(text))) {
    out.push(fmtPlain(text.slice(at, m.index)));
    out.push(m[1] !== undefined ? `<pre class="msg-pre">${escapeHtml(m[1])}</pre>` : `<code class="msg-code">${escapeHtml(m[2])}</code>`);
    at = m.index + m[0].length;
  }
  out.push(fmtPlain(text.slice(at)));
  return out.join('');
}
// A message that is only a web address (what the Chrome extension, the share menu or a copied link sends): the other
// device offers to open it with one tap (banner, chat bubble, notification), or opens it by itself (Settings ->
// Open links, from paired devices only). null for anything else.
function linkOnly(text) {
  const s = String(text || '').trim();
  if (s.length > 4000 || !/^https?:\/\/\S+$/i.test(s)) return null;
  try {
    const u = new URL(s);
    return u.protocol === 'http:' || u.protocol === 'https:' ? u.href : null;
  } catch { return null; }
}
const OPEN_LINKS_KEY = 'omnibeam-open-links';
let openLinksAuto = (() => { try { return localStorage.getItem(OPEN_LINKS_KEY) === 'on'; } catch { return false; } })();
// Opens a link in a new tab, without giving it this page (window.open after a tap, or by itself when allowed)
function openLink(url) {
  const w = window.open(url, '_blank');
  if (!w) return false;
  try { w.opener = null; } catch {}
  wsSend({ type: 'stat', kind: 'link' });
  return true;
}
let toastTimer;
function toast(msg, ms = 3000) {
  const el = $('#toast');
  el.textContent = msg;
  el.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove('show'), ms);
}
// Said by screen readers without moving the focus (#sr-live): a device arrived or left, a transfer finished.
// Not in the first seconds after the page opens, when every device on the network shows up at once.
const pageOpenedAt = Date.now();
let announceTimer;
function announce(msg) {
  const el = document.getElementById('sr-live');
  if (!el || Date.now() - pageOpenedAt < 4000) return;
  // Emptied first, so the same words twice in a row are still read out
  el.textContent = '';
  clearTimeout(announceTimer);
  announceTimer = setTimeout(() => { el.textContent = msg; }, 60);
}
const randomHex = (bytes) => [...crypto.getRandomValues(new Uint8Array(bytes))].map((b) => b.toString(16).padStart(2, '0')).join('');
async function sha256Hex(text) {
  const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return [...new Uint8Array(hash)].map((b) => b.toString(16).padStart(2, '0')).join('');
}
// opts.chat: the thread key of a message (tapping the notification opens that chat)
// opts.always: also while the page is on screen (a message whose chat isn't showing)
// opts.actions: buttons on the notification (sw.js does what they say): 'reply' (type a quick reply right there where
// the browser allows it, else it opens the chat ready to type), 'open' (the chat), 'link' (open the link that was
// sent), 'save' (save the files that just arrived), 'stop' (stop Ring my device). Android and computers show them;
// iPhone and iPad show none. While App lock is on, only Open chat and Stop (no text goes out of a locked OmniBeam).
const NOTIF_ACTIONS = {
  reply: () => ({ action: 'reply', type: 'text', title: t('Reply'), placeholder: t('Type a reply…') }),
  open: () => ({ action: 'open', title: t('Open chat') }),
  link: () => ({ action: 'link', title: t('Open link') }),
  save: () => ({ action: 'save', title: t('Save') }),
  stop: () => ({ action: 'stop', title: t('Stop') }),
};
function notify(title, body, opts = {}) {
  if ((!document.hidden && !opts.always) || !('Notification' in window) || Notification.permission !== 'granted') return;
  // Quiet hours: shown, but silently (calls and Ring my device are sticky and still make their sound)
  const hush = !opts.sticky && Quiet.now();
  const locked = typeof AppLock !== 'undefined' && AppLock.locked;
  if (locked) body = t('Open OmniBeam to see it.'); // App lock: no message text
  // A locked chat (ChatLock): no words; a hidden one: nothing at all (calls and Ring still ring)
  // A muted chat (Mute): no notification (calls and Ring still ring)
  if (opts.chat && !opts.sticky && typeof Mute !== 'undefined' && Mute.on(opts.chat)) return;
  if (opts.chat && typeof ChatLock !== 'undefined' && ChatLock.guards(opts.chat)) {
    if (ChatLock.isHidden(opts.chat) && !opts.sticky) return;
    if (!opts.sticky) { body = t('New message'); opts = { ...opts, actions: (opts.actions || []).filter((a) => a === 'open' || a === 'stop') }; }
  }
  const data = opts.chat ? { chat: opts.chat, url: '/?chat=' + encodeURIComponent(opts.chat), ...(opts.link ? { link: opts.link } : {}) } : undefined;
  const max = Math.max(0, Number(window.Notification?.maxActions) || 2);
  const actions = (opts.actions || []).filter((a) => NOTIF_ACTIONS[a] && (!locked || a === 'open' || a === 'stop')).slice(0, max).map((a) => NOTIF_ACTIONS[a]());
  // Through the service worker where there is one: Android and installed apps don't allow new Notification()
  const show = () => {
    try {
      const n = new Notification(title, { body, icon: '/icon-192.png', tag: opts.chat || undefined, ...(hush ? { silent: true } : {}) });
      if (data) n.onclick = () => { window.OmniBeamApp?.show?.(); window.focus(); n.close(); if (data.link) openLink(data.link); else openChatByKey(data.chat); };
      else if (IN_APP) n.onclick = () => { window.OmniBeamApp?.show?.(); window.focus(); n.close(); };
    } catch {}
  };
  // The apps show it as their own notification, with the same buttons (Android: Bridge.java, Windows: main.js); a
  // pressed button comes back to AppBridge.act (2026-12-04)
  if (IN_APP && window.OmniBeamApp?.notify) {
    const own = (opts.actions || []).filter((a) => NOTIF_ACTIONS[a] && (!locked || a === 'open' || a === 'stop')).slice(0, 3).map((a) => NOTIF_ACTIONS[a]());
    try {
      window.OmniBeamApp.notify({ title: String(title), body: String(body || ''), tag: opts.chat || '', data: data || null, silent: !!hush, sticky: !!opts.sticky,
        actions: own.map((a) => ({ action: a.action, title: a.title, reply: a.type === 'text', placeholder: a.placeholder || '' })) });
      return;
    } catch {}
  }
  // The apps show the page's own notifications (Android through omnibeam-app.js, Windows by itself)
  if (navigator.serviceWorker?.controller && !IN_APP) {
    navigator.serviceWorker.ready.then((reg) => reg.showNotification(title, { body, icon: '/icon-192.png', badge: '/icon-192.png', data, ...(actions.length ? { actions } : {}), ...(opts.chat ? { tag: opts.chat, renotify: true, vibrate: hush ? [] : opts.vibrate || [70] } : {}), ...(opts.sticky ? { requireInteraction: true } : {}), ...(hush ? { silent: true } : {}) })).catch(show);
  } else show();
}
// ---------- Send progress on a smartwatch ----------
// A watch (Wear OS, Galaxy Watch, Apple Watch…) shows the notifications of the phone it is paired with. So while a
// phone sends files or uploads a share link, it shows the progress as a notification (updated every 10%, silently),
// replaced at the end by "Sent to …" (which buzzes), or by what went wrong. Phones only, whether OmniBeam is on screen
// or not, when notifications are allowed. Settings, Transfers, "Smartwatch" turns it off (localStorage omnibeam-watch-notes).
// iPhone shows notifications of websites only in OmniBeam added to the Home Screen.
const WATCH_KEY = 'omnibeam-watch-notes';
const WatchNotes = {
  shown: new Map(), // tag -> { step, at } of the progress notification on screen
  supported: () => isPhone && 'Notification' in window && 'serviceWorker' in navigator,
  wanted() { try { return localStorage.getItem(WATCH_KEY) !== 'off'; } catch { return true; } },
  on() { return this.supported() && this.wanted() && Notification.permission === 'granted'; },
  set(on) {
    try { localStorage.setItem(WATCH_KEY, on ? 'on' : 'off'); } catch {}
    if (on && Notification.permission === 'default') Notification.requestPermission().then(() => this.ui());
    this.ui();
  },
  ui() {
    const box = document.getElementById('watch-notes');
    if (!box) return;
    $('#watch-section').hidden = !this.supported();
    box.checked = this.wanted();
    const blocked = this.supported() && Notification.permission === 'denied';
    $('#watch-note').textContent = blocked ? t('Notifications are blocked for this site. Allow them in the browser\'s site settings, then try again.')
      : isIOS && !isStandalone() ? t('On iPhone and iPad this works in OmniBeam added to the Home Screen (iOS 16.4 or later).') : '';
    $('#watch-note').hidden = !$('#watch-note').textContent;
  },
  show(tag, title, body, loud) {
    if (typeof AppLock !== 'undefined' && AppLock.locked) body = t('Open OmniBeam to see it.');
    navigator.serviceWorker.getRegistration().then((reg) => reg && reg.showNotification(title, {
      body, tag, icon: '/icon-192.png', badge: '/icon-192.png', data: { url: '/' }, silent: !loud, renotify: !!loud, ...(loud ? { vibrate: [90, 60, 90] } : {}),
    })).catch(() => {});
  },
  // frac 0…1; a new notification only at each 10% (and at least 3 s apart), so the watch isn't flooded
  progress(tag, title, frac, body) {
    if (!this.on()) return;
    const step = Math.min(9, Math.floor(frac * 10));
    const last = this.shown.get(tag);
    if (last && (last.step === step || Date.now() - last.at < 3000)) return;
    this.shown.set(tag, { step, at: Date.now() });
    this.show(tag, title, `${Math.floor(frac * 100)}% · ${body}`, false);
  },
  done(tag, title, body) {
    this.shown.delete(tag);
    if (this.on()) this.show(tag, title, body, true);
  },
  // Stopped early: says so only where a progress notification was showing
  stopped(tag, title, body) {
    if (this.shown.has(tag)) this.done(tag, title, body);
  },
};
window.WatchNotes = WatchNotes;

// The device of a thread key (chatKey), if it is here now
function peerOfKey(key) {
  if (typeof key !== 'string' || !/^[pn]:/.test(key)) return null;
  const val = key.slice(2);
  const here = [...peers.values()];
  return (key[0] === 'p' ? here.find((p) => p.pairSecret?.startsWith(val)) : here.find((p) => p.info.name === val)) || null;
}
// A quick reply typed in a message's notification (sw.js): to the device if it is here, else, for a paired device,
// it waits for it like a message typed in the chat of an offline device. A device that isn't paired and has left
// can't get it: a notification says so.
function replyFromNotification(key, text) {
  text = String(text || '').trim().slice(0, 20000);
  if (!text || AppLock.locked || typeof key !== 'string' || !/^[pn]:/.test(key)) return false;
  wsSend({ type: 'stat', kind: 'nreply' });
  const peer = peerOfKey(key);
  if (peer) {
    peer.sendText(text);
    // Seen in the background too: the reply went
    if (document.hidden) notify(t('Reply sent to {name}', { name: peer.info.name }), text.slice(0, 100), { always: true });
    else toast(t('Reply sent to {name}', { name: peer.info.name }));
    return true;
  }
  const pairing = key[0] === 'p' ? loadPaired().find((p) => p.secret.startsWith(key.slice(2))) : null;
  if (!pairing) {
    const name = key.slice(2);
    toast(t('Your reply wasn\'t sent: {name} isn\'t here anymore.', { name }), 6000);
    notify(t('Your reply wasn\'t sent: {name} isn\'t here anymore.', { name }), text.slice(0, 100), { always: true });
    return false;
  }
  const w = waiting.get(pairing.secret);
  sendWhenOnline(pairing, w ? w.files : [], w?.text ? w.text + '\n\n' + text : text);
  toast(t('The message goes as soon as {name} opens OmniBeam.', { name: pairing.name }));
  return true;
}
// A reply typed in a notification while no OmniBeam was open (sw.js kept it): sent once the devices had a moment to
// show up. Only a recent one (10 minutes), so an old reply never goes out by surprise.
async function loadNotifReply() {
  try {
    const db = await new Promise((resolve, reject) => {
      const r = indexedDB.open('omnibeam-share', 1);
      r.onupgradeneeded = () => r.result.createObjectStore('shared');
      r.onsuccess = () => resolve(r.result);
      r.onerror = () => reject(r.error);
    });
    const item = await new Promise((resolve, reject) => {
      const tx = db.transaction('shared', 'readwrite');
      const st = tx.objectStore('shared');
      const g = st.get('reply');
      st.delete('reply');
      tx.oncomplete = () => resolve(g.result);
      tx.onerror = () => reject(tx.error);
    });
    db.close();
    if (!item || typeof item.text !== 'string' || !(Date.now() - item.at < 600000)) return;
    const send = () => {
      if (AppLock.locked) return setTimeout(send, 1000); // waits for the PIN
      replyFromNotification(item.chat, item.text);
    };
    // The device has a few seconds to show up (else a paired one gets it as soon as it does)
    let tries = 0;
    const wait = () => (peerOfKey(item.chat) || ++tries > 16 ? send() : setTimeout(wait, 500));
    setTimeout(wait, 1000);
  } catch {}
}
// The files that arrived last, per device, for Save on their notification (this page's memory only)
const lastReceived = new Map(); // thread key -> files
// Short two-note chime when something arrives (Web Audio, no sound file needed). Browsers only allow sound
// after the user has interacted with the page, so the audio context is created on the first tap/click.
let audioCtx = null;
const unlockAudio = () => {
  try {
    audioCtx = audioCtx || new (window.AudioContext || window.webkitAudioContext)();
    if (audioCtx.state === 'suspended') audioCtx.resume();
  } catch {}
};
document.addEventListener('pointerdown', unlockAudio, { passive: true });
document.addEventListener('keydown', unlockAudio);
function chime() {
  if (!audioCtx || audioCtx.state !== 'running') return;
  try {
    const t0 = audioCtx.currentTime;
    [880, 1318.5].forEach((freq, i) => {
      const start = t0 + i * 0.13;
      const osc = audioCtx.createOscillator();
      const gain = audioCtx.createGain();
      osc.type = 'sine';
      osc.frequency.value = freq;
      gain.gain.setValueAtTime(0.0001, start);
      gain.gain.exponentialRampToValueAtTime(0.18, start + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, start + 0.4);
      osc.connect(gain).connect(audioCtx.destination);
      osc.start(start);
      osc.stop(start + 0.45);
    });
  } catch {}
}

// Message sound: the chime (and a short buzz on phones that can) for every message and file that arrives from
// another device, never for what this device sends. On by default; Settings -> Message sound, or the speaker button
// in the chat, turns it off.
const MSG_SOUND_KEY = 'omnibeam-msg-sound';
let msgSound = (() => { try { return localStorage.getItem(MSG_SOUND_KEY) !== 'off'; } catch { return true; } })();
function setMsgSound(on) {
  msgSound = !!on;
  try { localStorage.setItem(MSG_SOUND_KEY, msgSound ? 'on' : 'off'); } catch {}
  const box = document.getElementById('msg-sound');
  if (box) box.checked = msgSound;
  window.Chat?.refresh?.();
}
function messageSound(peer) {
  if (Quiet.now()) return; // Quiet hours: no sound, no buzz
  if (peer?.info && typeof Mute !== 'undefined' && Mute.on(chatKey(chatWho(peer)))) return; // a muted chat
  if (msgSound) chime();
  try { if (msgSound && document.visibilityState === 'visible') navigator.vibrate?.(70); } catch {}
}
// Quiet hours (2026-11-29, Settings -> Message sound): between two times of day (e.g. 22:00 to 07:00, across
// midnight too) messages and files still arrive, but with no sound, no buzz and silent notifications. Calls and
// Ring my device still ring, so a lost phone can be found. localStorage omnibeam-quiet: { on, from, to } ("HH:MM").
const QUIET_KEY = 'omnibeam-quiet';
var Quiet = { // (var: notify and messageSound are above)
  get() {
    let q = null;
    try { q = JSON.parse(localStorage.getItem(QUIET_KEY)); } catch {}
    const ok = (x) => typeof x === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(x);
    return { on: !!q?.on, from: ok(q?.from) ? q.from : '22:00', to: ok(q?.to) ? q.to : '07:00' };
  },
  set(part) {
    const q = { ...this.get(), ...part };
    try { localStorage.setItem(QUIET_KEY, JSON.stringify(q)); } catch {}
    this.ui();
  },
  mins: (hm) => Number(hm.slice(0, 2)) * 60 + Number(hm.slice(3, 5)),
  // Now inside the quiet time?
  now(date = new Date()) {
    const q = this.get();
    if (!q.on) return false;
    const m = date.getHours() * 60 + date.getMinutes();
    const a = this.mins(q.from), b = this.mins(q.to);
    if (a === b) return true; // the same time twice: the whole day
    return a < b ? m >= a && m < b : m >= a || m < b;
  },
  ui() {
    const box = document.getElementById('quiet-on');
    if (!box) return;
    const q = this.get();
    box.checked = q.on;
    $('#quiet-from').value = q.from;
    $('#quiet-to').value = q.to;
    $('#quiet-times').hidden = !q.on;
    $('#quiet-state').textContent = q.on ? (this.now() ? t('Quiet now, until {time}', { time: q.to }) : t('Quiet from {from} to {to}', { from: q.from, to: q.to })) : '';
  },
};
window.Quiet = Quiet;

// Ring my device: another device asked this one to ring, to find it (a phone under a cushion). A loud beep that
// repeats, a buzz on phones, a window with Stop, and a notification, for 5 seconds (then the device that rang is
// asked whether to ring again, see RingAgain). It rings even with the
// message sound off (that's the point), but it can't get past a phone's own silent switch. Browsers only allow sound
// on a page that was tapped once, so the other device is told whether the sound could play (ring-ok).
const Ringer = {
  peer: null,
  timer: 0,
  beeps: 0,
  last: new Map(), // device id -> when it last rang this one (one ring per 3 s, and not while it still rings)
  start(peer) {
    const now = Date.now();
    if (this.peer === peer || now - (this.last.get(peer.info.id) || 0) < 3000) return peer.sendJson({ t: 'ring-busy' });
    this.last.set(peer.info.id, now);
    this.stop(null, false);
    this.peer = peer;
    unlockAudio();
    const sound = !!audioCtx && audioCtx.state === 'running';
    peer.sendJson({ t: 'ring-ok', sound });
    const name = peer.info.name;
    let dlg = document.getElementById('dlg-ring');
    if (!dlg) {
      dlg = document.createElement('dialog');
      dlg.id = 'dlg-ring';
      dlg.className = 'ring-dialog';
      dlg.setAttribute('aria-labelledby', 'ring-title');
      dlg.innerHTML = '<div class="ring-bell" aria-hidden="true"><svg viewBox="0 0 24 24"><path d="M18 8a6 6 0 0 0-12 0c0 7-3 9-3 9h18s-3-2-3-9M13.73 21a2 2 0 0 1-3.46 0"/></svg></div>'
        + '<h3 id="ring-title"></h3><p class="muted"></p><div class="row"><button type="button" class="btn" data-act="stop"></button></div>';
      dlg.onclick = (e) => { if (e.target.closest('[data-act=stop]')) this.stop(this.peer, true); };
      dlg.oncancel = (e) => { e.preventDefault(); this.stop(this.peer, true); };
      document.body.appendChild(dlg);
    }
    $('h3', dlg).textContent = t('{name} is ringing this device', { name });
    $('p', dlg).textContent = t('Found it? Tap Stop.');
    $('[data-act=stop]', dlg).textContent = t('Stop');
    if (!dlg.open) dlg.showModal();
    notify(t('{name} is ringing this device', { name }), t('Found it? Tap Stop.'), { chat: chatKey(chatWho(peer)), always: true, sticky: true, vibrate: [500, 200, 500, 200, 500], actions: ['stop'] });
    this.beeps = 0;
    const beep = () => {
      if (++this.beeps > RING_BEEPS) return this.stop(this.peer, false, true);
      try { navigator.vibrate?.([400, 150, 400]); } catch {}
      if (!audioCtx || audioCtx.state !== 'running') return;
      try {
        const t0 = audioCtx.currentTime;
        [0, 0.18, 0.36].forEach((at, i) => {
          const osc = audioCtx.createOscillator();
          const gain = audioCtx.createGain();
          osc.type = 'square';
          osc.frequency.value = i === 1 ? 1568 : 1175;
          gain.gain.setValueAtTime(0.0001, t0 + at);
          gain.gain.exponentialRampToValueAtTime(0.35, t0 + at + 0.01);
          gain.gain.exponentialRampToValueAtTime(0.0001, t0 + at + 0.16);
          osc.connect(gain).connect(audioCtx.destination);
          osc.start(t0 + at);
          osc.stop(t0 + at + 0.17);
        });
      } catch {}
    };
    beep();
    this.timer = setInterval(beep, 1000);
  },
  // tell: Stop was tapped here, so the device that rang hears it was found
  // done: the 5 seconds are over, so the device that rang is asked whether to ring again
  stop(peer, tell, done) {
    if (peer && this.peer && peer !== this.peer) return;
    clearInterval(this.timer);
    this.timer = 0;
    try { navigator.vibrate?.(0); } catch {}
    const was = this.peer;
    this.peer = null;
    const dlg = document.getElementById('dlg-ring');
    if (dlg?.open) dlg.close();
    if (was) {
      // The sticky notification of the ring goes too
      const tag = chatKey(chatWho(was));
      navigator.serviceWorker?.getRegistration?.().then((reg) => reg?.getNotifications?.({ tag })).then((list) => {
        for (const n of list || []) if (n.title === t('{name} is ringing this device', { name: was.info.name })) n.close();
      }).catch(() => {});
    }
    if (was && peers.get(was.info.id) === was) {
      if (tell) was.sendJson({ t: 'ring-found' });
      else if (done) was.sendJson({ t: 'ring-done' });
    }
  },
};
// A ring lasts 5 beeps, one a second
const RING_BEEPS = 5;
// The device that rang: the ring is over (5 seconds) and nobody tapped Stop, so ask whether to ring it again
const RingAgain = {
  peer: null,
  show(peer) {
    this.peer = peer;
    let dlg = document.getElementById('dlg-ring-again');
    if (!dlg) {
      dlg = document.createElement('dialog');
      dlg.id = 'dlg-ring-again';
      dlg.className = 'ring-dialog';
      dlg.setAttribute('aria-labelledby', 'ring-again-title');
      dlg.innerHTML = '<div class="ring-bell still" aria-hidden="true"><svg viewBox="0 0 24 24"><path d="M18 8a6 6 0 0 0-12 0c0 7-3 9-3 9h18s-3-2-3-9M13.73 21a2 2 0 0 1-3.46 0"/></svg></div>'
        + '<h3 id="ring-again-title"></h3><p class="muted"></p><div class="row"><button type="button" class="btn ghost" data-act="close"></button><button type="button" class="btn" data-act="again"></button></div>';
      dlg.onclick = (e) => {
        const b = e.target.closest('[data-act]');
        if (!b) return;
        dlg.close();
        if (b.dataset.act === 'again' && this.peer) ringDevice(this.peer);
      };
      document.body.appendChild(dlg);
    }
    $('h3', dlg).textContent = t('{name} rang for 5 seconds', { name: peer.info.name });
    $('p', dlg).textContent = t("Didn't find it? Ring it again.");
    $('[data-act=close]', dlg).textContent = t('Close');
    $('[data-act=again]', dlg).textContent = t('Ring again');
    if (!dlg.open) dlg.showModal();
    $('[data-act=again]', dlg).focus();
  },
  hide(peer) {
    const dlg = document.getElementById('dlg-ring-again');
    if (dlg?.open && (!peer || this.peer === peer)) dlg.close();
  },
};
// Ring a device from its card, its chat or the list of actions. A paired device that is offline gets a notification
// (if it has them on) and rings as soon as it opens OmniBeam in the next 2 minutes.
const RING_WAIT = 120000;
const ringWaiting = new Map(); // pairing secret -> when it was asked
function ringDevice(x) {
  if (x?.info) {
    if (peers.get(x.info.id) !== x) return toast(t('{name} is no longer available', { name: x.info.name }));
    x.warmUp?.();
    return x.ring();
  }
  const here = x?.secret && [...peers.values()].find((p) => p.pairSecret === x.secret);
  if (here) return here.ring();
  if (!x?.secret) return;
  ringWaiting.set(x.secret, Date.now());
  wsSend({ type: 'push-wake', secret: x.secret, ring: true });
  toast(t('{name} is offline. It rings as soon as it opens OmniBeam in the next 2 minutes.', { name: x.name }), 5000);
}
function ringIfWaiting(peer) {
  const at = peer.pairSecret && ringWaiting.get(peer.pairSecret);
  if (!at) return;
  ringWaiting.delete(peer.pairSecret);
  if (Date.now() - at < RING_WAIT) peer.ring();
}

// Keep the screen on while a transfer runs (phones otherwise lock and the transfer pauses), and warn before
// the tab is closed in the middle of one
let wakeLock = null;
let wakeLockAsking = false;
// null: not needed yet; false: this browser can't or won't keep the screen on with the Wake Lock API (older iPhones,
// and iPhone home-screen apps before iOS 18.4), so a tiny video keeps it on instead (see KeepAwakeVideo)
let wakeLockOk = null;
// iPhone and iPad (every browser there)
const isIOS = /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
// iOS 18.4 -> 1804 (0 if unknown)
const iosVersion = (() => {
  const m = /OS (\d+)_(\d+)/.exec(navigator.userAgent) || /Version\/(\d+)\.(\d+)/.exec(navigator.userAgent);
  return isIOS && m ? Number(m[1]) * 100 + Number(m[2]) : 0;
})();
// An iPhone home-screen app before iOS 18.4 gets a wake lock that does nothing
const wakeLockBroken = () => isIOS && iosVersion > 0 && iosVersion < 1804
  && (navigator.standalone === true || matchMedia('(display-mode: standalone)').matches);
// Where the Wake Lock API is missing or does nothing, a tiny black video (1 KB, made for this: 16×16 pixels, 2 s)
// playing muted in a loop keeps the screen on, as any playing video does. On iPhones it plays as well as the wake
// lock, which Safari doesn't always keep. It must be in the page (a video that isn't in the page doesn't keep an
// iPhone awake): 1 pixel in a corner, nearly see-through, never in the way. Phones may only start it from a tap, so
// a tap readies it (see the pointerdown listener) and it plays only while something needs the screen on.
const KEEP_AWAKE_MP4 = 'data:video/mp4;base64,AAAAIGZ0eXBpc29tAAACAGlzb21pc28yYXZjMW1wNDEAAAK4bW9vdgAAAGxtdmhkAAAAAAAAAAAAAAAAAAAD6AAAB9AAAQAAAQAAAAAAAAAAAAAAAAEAAAAAAAAAAAAAAAAAAAABAAAAAAAAAAAAAAAAAABAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAgAAAkR0cmFrAAAAXHRraGQAAAADAAAAAAAAAAAAAAABAAAAAAAAB9AAAAAAAAAAAAAAAAAAAAAAAAEAAAAAAAAAAAAAAAAAAAABAAAAAAAAAAAAAAAAAABAAAAAABAAAAAQAAAAAAHgbWRpYQAAACBtZGhkAAAAAAAAAAAAAAAAAAAD6AAAB9BVxAAAAAAALWhkbHIAAAAAAAAAAHZpZGUAAAAAAAAAAAAAAABWaWRlb0hhbmRsZXIAAAABi21pbmYAAAAUdm1oZAAAAAEAAAAAAAAAAAAAACRkaW5mAAAAHGRyZWYAAAAAAAAAAQAAAAx1cmwgAAAAAQAAAUtzdGJsAAAAg3N0c2QAAAAAAAAAAQAAAHNhdmMxAAAAAAAAAAEAAAAAAAAAAAAAAAAAAAAAABAAEABIAAAASAAAAAAAAAABAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAGP//AAAAHWF2Y0MBQsAK/+EABmdCwAraeQEABGjOPIAAAAAYc3R0cwAAAAAAAAABAAAAFAAAAGQAAAAUc3RzcwAAAAAAAAABAAAAAQAAABxzdHNjAAAAAAAAAAEAAAABAAAAFAAAAAEAAABkc3RzegAAAAAAAAAAAAAAFAAAAYoAAAAIAAAACAAAAAgAAAAIAAAACAAAAAgAAAAIAAAACAAAAAgAAAAIAAAACAAAAAgAAAAIAAAACAAAAAgAAAAIAAAACAAAAAgAAAAIAAAAFHN0Y28AAAAAAAAAAQAAAuAAAAIqbWRhdAAAAYZliISg0BAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBCAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgIAAAAAEQZoilAAAAARBmkKUAAAABEGaYpQAAAAEQZqClAAAAARBmqKUAAAABEGawpQAAAAEQZrilAAAAARBmwKUAAAABEGbIpQAAAAEQZtClAAAAARBm2KUAAAABEGbgpQAAAAEQZuilAAAAARBm8KUAAAABEGb4pQAAAAEQZoClAAAAARBmiKUAAAABEGaQpQAAAAEQZpilA==';
const KeepAwakeVideo = {
  el: null,
  element() {
    if (!this.el) {
      const v = document.createElement('video');
      v.muted = true;
      v.loop = true;
      v.playsInline = true;
      for (const a of ['muted', 'playsinline', 'loop']) v.setAttribute(a, '');
      v.setAttribute('aria-hidden', 'true');
      v.tabIndex = -1;
      v.className = 'keep-awake';
      v.style.cssText = 'position:fixed;left:0;bottom:0;width:1px;height:1px;opacity:.01;pointer-events:none;z-index:-1';
      v.src = KEEP_AWAKE_MP4;
      this.el = v;
    }
    return this.el;
  },
  start() {
    const v = this.element();
    if (!v.isConnected) document.body.appendChild(v);
    if (v.paused) v.play().catch(() => {});
  },
  stop() {
    if (this.el && !this.el.paused) this.el.pause();
  },
  get playing() { return !!this.el && !this.el.paused; },
  // In a tap: play it once so that it may be started later without one
  ready() {
    if (this.readied) return;
    this.readied = true;
    const v = this.element();
    if (!v.isConnected) document.body.appendChild(v);
    v.play().then(() => { if (!needAwake()) v.pause(); }, () => { this.readied = false; });
  },
};
const needsVideo = () => isIOS || wakeLockOk === false || wakeLockBroken() || !navigator.wakeLock;
const transferActive = () => [...peers.values()].some((p) => p.busy);
window.omniBusy = transferActive; // for the crash check in report.js
// Other work that must not stop when the screen turns off: a link upload, sharing or watching a screen, a voice
// note being recorded. keepAwake('link', true) while it runs, keepAwake('link', false) when it ends.
const awakeHolds = new Set();
function keepAwake(what, on) {
  if (on) awakeHolds.add(what); else awakeHolds.delete(what);
  updateWakeLock();
}
window.keepAwake = keepAwake; // for drop.js and media.js
const needAwake = () => transferActive() || awakeHolds.size > 0;
async function updateWakeLock() {
  const need = needAwake();
  BgAudio.update(need);
  if (!need) KeepAwakeVideo.stop();
  else if (document.visibilityState === 'visible' && isPhone && needsVideo()) KeepAwakeVideo.start();
  if (need && wakeLockBroken()) wakeLockOk = false;
  else if (need && !wakeLock && !wakeLockAsking && document.visibilityState === 'visible') {
    if (!navigator.wakeLock) {
      wakeLockOk = false;
    } else {
      wakeLockAsking = true;
      try {
        const lock = await navigator.wakeLock.request('screen');
        wakeLock = lock;
        wakeLockOk = true;
        lock.addEventListener('release', () => {
          if (wakeLock === lock) wakeLock = null;
          // Let go by the phone itself (e.g. battery saver) while the page is in front: ask again
          setTimeout(updateWakeLock, 1000);
        });
      } catch {
        wakeLockOk = false;
      } finally {
        wakeLockAsking = false;
      }
      if (wakeLock && !needAwake()) return updateWakeLock(); // the transfer ended while we asked
      if (!wakeLock && needAwake() && isPhone) KeepAwakeVideo.start();
    }
  } else if (!need && wakeLock) {
    const lock = wakeLock;
    wakeLock = null;
    try { await lock.release(); } catch {}
  }
  updateScreenHints();
}
// Some browsers only allow it after a tap: try again on the next one. The video and the experimental sound are
// readied in a tap too (a phone may refuse to start them later otherwise).
document.addEventListener('pointerdown', () => {
  if (wakeLockOk === false && navigator.wakeLock && !wakeLockBroken()) updateWakeLock();
  if (isPhone && needsVideo()) {
    KeepAwakeVideo.ready();
    if (needAwake()) KeepAwakeVideo.start();
  }
  BgAudio.ready();
}, { passive: true });
// A wake lock that was refused or let go (battery saver, a moment in the background) is asked for again every few
// seconds while something still needs the screen on, not only on the next tap
setInterval(() => {
  if (needAwake() && !wakeLock && !wakeLockAsking && document.visibilityState === 'visible') updateWakeLock();
}, 5000);

// ---------- Keep going with the screen off (iPhone, experimental) ----------
// Settings → "Keep transfers going with the screen off". Safari lets a page run on while it plays sound, even with the
// screen off, so a near-silent sound plays in a loop during transfers, shown on the lock screen as "OmniBeam ·
// Sending 3 file(s)". Off by default: it pauses music that is playing, and iOS may still stop the page.
const BG_AUDIO_KEY = 'omnibeam-bg-audio';
const BgAudio = {
  on: (() => { try { return localStorage.getItem(BG_AUDIO_KEY) === 'on'; } catch { return false; } })(),
  el: null,
  element() {
    if (!this.el) {
      // 1 s of very quiet noise (16-bit WAV, 8 kHz), made here: a sound that is all zeros may not count as playing
      const rate = 8000;
      const v = new DataView(new ArrayBuffer(44 + rate * 2));
      const str = (at, s) => [...s].forEach((c, i) => v.setUint8(at + i, c.charCodeAt(0)));
      str(0, 'RIFF'); v.setUint32(4, 36 + rate * 2, true); str(8, 'WAVEfmt ');
      v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true); v.setUint32(24, rate, true);
      v.setUint32(28, rate * 2, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true);
      str(36, 'data'); v.setUint32(40, rate * 2, true);
      for (let i = 0; i < rate; i++) v.setInt16(44 + i * 2, Math.floor(Math.random() * 3) - 1, true);
      this.el = new Audio(URL.createObjectURL(new Blob([v.buffer], { type: 'audio/wav' })));
      this.el.loop = true;
    }
    return this.el;
  },
  get playing() { return !!this.el && !this.el.paused; },
  // In a tap: Safari only lets sound start from one, and a sound started once may be started again later
  ready() {
    if (!this.on || this.readied) return;
    this.readied = true;
    const a = this.element();
    a.play().then(() => { if (!needAwake()) a.pause(); }, () => { this.readied = false; });
  },
  update(need) {
    if (!this.on || !need) {
      if (this.playing) this.el.pause();
      try { if (navigator.mediaSession?.metadata?.artist === 'OmniBeam') navigator.mediaSession.metadata = null; } catch {}
      return;
    }
    let n = 0;
    let sending = false;
    for (const p of peers.values()) {
      if (p.sending && p.job?.files) { n += p.job.files.length; sending = true; } else if (p.incoming) n += p.incoming.count;
    }
    const what = sending ? t('Sending {n} file(s)', { n }) : t('Receiving {n} file(s)', { n: n || 1 });
    try {
      navigator.mediaSession.metadata = new MediaMetadata({ title: `OmniBeam · ${what}`, artist: 'OmniBeam',
        artwork: [{ src: '/icon-512.png', sizes: '512x512', type: 'image/png' }] });
    } catch {}
    const a = this.element();
    if (a.paused) a.play().catch(() => {});
  },
  set(on) {
    this.on = on;
    try { localStorage.setItem(BG_AUDIO_KEY, on ? 'on' : 'off'); } catch {}
    if (on) this.ready(); else this.update(false);
    updateScreenHints();
  },
};

// ---------- Screen off (phones) ----------
// iPhones pause a web page completely as soon as the screen turns off or another app is opened (Android does
// the same a little later): its connections freeze and break, and no website can keep running then. So the
// card on a phone says to keep the screen on, the other device is told why the transfer stopped, and when the
// phone is back its connection is checked at once so the transfer continues (see AutoResume) within seconds.
let isPhone = /Android|iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
// The page stops at once when it is hidden (every browser on iPhone and iPad), rather than a while later (Android).
// The other device then pauses the transfer right away instead of sending into a connection that is about to die.
let freezesHidden = isIOS;
// The OmniBeam app for Android or Windows (apps/): it keeps this page running when it is closed or the screen is off,
// so hidden here does not mean away or asleep. The apps add "OmniBeamApp/<version>" to the user agent, and
// window.OmniBeamApp (show: bring the window back, keepOnline: ask Android to let it run in the background).
const IN_APP = /OmniBeamApp\//.test(navigator.userAgent);
let hiddenAt = 0;
let wokeAt = 0;
// The page was paused (or is now) because the screen turned off: explains a transfer that stopped
const screenWasOff = () => isPhone && !IN_APP && (document.hidden || Date.now() - wokeAt < 20000);
// What the devices say when a transfer paused because a screen turned off (see Peer.pause)
const PAUSED_SELF = 'The transfer paused because the screen turned off. It continues by itself in a moment (keep this page open).';
const PAUSED_OTHER = 'Paused: the screen of {name} turned off. It continues by itself when {name} is back.';
function updateScreenHints() {
  for (const p of peers.values()) {
    const el = $('.xfer-hint', p.el);
    if (!el) continue;
    const show = isPhone && p.busy;
    const unsure = wakeLockOk === false && !KeepAwakeVideo.playing;
    el.hidden = !show;
    el.textContent = !show ? ''
      : isIOS && BgAudio.on ? t('Trying to keep going with the screen off (experimental). If it stops, it continues when you are back.')
      : isIOS ? t('Keep the screen on until this finishes. If it turns off, it continues when you are back (or try the screen-off option in Settings).')
      : unsure ? t('Your phone may turn the screen off: tap it now and then until this finishes')
      : t('Keep OmniBeam open and the screen on until this finishes');
    el.classList.toggle('warn', unsure);
  }
}
let visibleSince = Date.now(); // for the stuck check: timers pause while the page is hidden
document.addEventListener('visibilitychange', () => {
  if (!document.hidden) visibleSince = Date.now();
  if (document.hidden) {
    hiddenAt = Date.now();
    if (!isPhone || IN_APP) return;
    Outgoing.screenOff();
    for (const p of peers.values()) {
      // Not sending or receiving: just say this page is away now, so its chat doesn't show "Online now" (see Presence)
      if (!p.busy) { wsSend({ type: 'signal', to: p.info.id, data: { away: true } }); continue; }
      // What arrived so far is saved now: a page in the background may be thrown away
      p.saveSoFar();
      // Tell the other side while we still can (the phone gives the page a moment before pausing it). Not while the
      // experimental sound may keep this page running.
      if (!BgAudio.playing) wsSend({ type: 'signal', to: p.info.id, data: { asleep: true, ...(freezesHidden ? { freeze: true } : {}) } });
    }
  } else if (hiddenAt && Date.now() - hiddenAt > 3000) {
    wake();
  }
});
// The screen is back on (or OmniBeam is in front again) after a while: check the connection to the server at once,
// then tell the other devices, so a paused transfer continues within seconds, in both directions
const WAKE_STALL_MS = 4000;
function wake() {
  if (Date.now() - wokeAt < 2000) return;
  const away = Date.now() - hiddenAt;
  wokeAt = Date.now();
  // A phone's transfer that was still going here when the page stopped: if nothing moves within a few seconds, its
  // connection died meanwhile. Pause it cleanly, so it continues by itself like the others. (Not at the end, while
  // the receiver saves.)
  for (const p of peers.values()) {
    if (!isPhone || away < 10000 || !p.busy || !p.prog || !(p.job?.send || p.incoming)) continue;
    if (Math.max(p.prog.done, p.prog.acked || 0) >= p.prog.total) continue;
    const prog = p.prog;
    const mark = `${prog.done}|${prog.acked}`;
    setTimeout(() => {
      if (peers.get(p.info.id) === p && p.busy && p.prog === prog && `${prog.done}|${prog.acked}` === mark) p.pause(t(PAUSED_SELF));
    }, WAKE_STALL_MS);
  }
  for (const name of new Set([...AutoResume.jobs.values()].map((e) => e.name).concat(Interrupted.load().map((e) => e.name)))) {
    for (const p of peers.values()) if (p.info.name === name && !p.busy) p.showWaiting(t('Resuming…'));
  }
  const held = [...AutoResume.held];
  AutoResume.held.clear();
  checkSocketAlive(() => {
    for (const p of peers.values()) wsSend({ type: 'signal', to: p.info.id, data: { awake: true } });
    for (const [from, tag] of held) if (peers.has(from)) AutoResume.onOffer(from, tag).catch(() => {});
    AutoResume.offerAll();
  });
}
// After the page was paused, the connection to the server often looks open but is dead, and the browser can
// take half a minute to notice. Ask the server for an answer; none within 2.5 s: reconnect right away. (A new
// connection makes every device show up again, and paused transfers continue from there.)
// alive: called when the server answered
function checkSocketAlive(alive) {
  const sock = ws;
  if (!sock || sock.readyState !== WebSocket.OPEN) return ensureConnected();
  const asked = Date.now();
  sock.onPong = () => { sock.onPong = null; alive?.(); };
  wsSend({ type: 'ping' });
  setTimeout(() => {
    if (ws !== sock || sock.readyState !== WebSocket.OPEN || sock.pongAt >= asked) return;
    const onclose = sock.onclose;
    sock.onclose = sock.onmessage = sock.onPong = null;
    try { sock.close(); } catch {}
    onclose?.call(sock, {});
    clearTimeout(reconnectTimer);
    connectSocket();
  }, 2500);
}
document.addEventListener('visibilitychange', updateWakeLock);
window.addEventListener('beforeunload', (e) => {
  // Files waiting for an offline device, or to continue an interrupted send, only exist in this page
  if (!transferActive() && !waiting.size && !AutoResume.size && !window.Live?.active()) return;
  e.preventDefault();
  e.returnValue = '';
});

function wsSend(msg) {
  if (ws && ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify(msg));
}

// ---------- End-to-end encryption for the server relay ----------
// Direct WebRTC connections are always encrypted by the browsers (DTLS). When a transfer has to go through
// the server instead, the two devices agree on a key with ECDH (only public keys pass through the server) and
// encrypt every message with AES-GCM, so the server only forwards data it can't read. Each message is bound
// to its direction and position, so data can't be replayed, reordered or swapped between devices either.
const bufToB64 = (buf) => {
  const u = new Uint8Array(buf);
  let s = '';
  for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode(...u.subarray(i, i + 0x8000));
  return btoa(s);
};
const E2E = {
  keys: null, // this tab's ECDH key pair (new on every page load)
  pub: null,  // its public key, base64
  ready: null,
  init() {
    if (!this.ready) {
      this.ready = (async () => {
        if (!crypto.subtle) throw new Error('Secure connection failed');
        this.keys = await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, false, ['deriveBits']);
        this.pub = bufToB64(await crypto.subtle.exportKey('raw', this.keys.publicKey));
      })();
    }
    return this.ready;
  },
  // Both devices get the same AES key from their own private key and the other's public key
  async derive(theirPub, idA, idB) {
    await this.init();
    const pub = await crypto.subtle.importKey('raw', b64ToBuffer(theirPub), { name: 'ECDH', namedCurve: 'P-256' }, false, []);
    const bits = await crypto.subtle.deriveBits({ name: 'ECDH', public: pub }, this.keys.privateKey, 256);
    const hkdf = await crypto.subtle.importKey('raw', bits, 'HKDF', false, ['deriveKey']);
    const enc = new TextEncoder();
    return crypto.subtle.deriveKey(
      { name: 'HKDF', hash: 'SHA-256', salt: enc.encode([idA, idB].sort().join('|')), info: enc.encode('omnibeam-relay-v1') },
      hkdf, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
  },
  // -> [12-byte IV][ciphertext + tag]
  async seal(key, data, label) {
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: new TextEncoder().encode(label) }, key, data));
    const out = new Uint8Array(12 + ct.length);
    out.set(iv);
    out.set(ct, 12);
    return out;
  },
  open(key, data, label) {
    const u = new Uint8Array(data);
    return crypto.subtle.decrypt({ name: 'AES-GCM', iv: u.subarray(0, 12), additionalData: new TextEncoder().encode(label) }, key, u.subarray(12));
  },
};

// ---------- Peer connection ----------
class Peer {
  constructor(info) {
    this.info = info;
    this.pc = null;
    this.dc = null;
    this.signalQueue = Promise.resolve();
    this.openWaiters = [];
    this._busy = false;
    this.queue = []; // file selections waiting for the current transfer to finish
    this.acceptWaiter = null;
    this.incoming = null; // receive state
    this.el = this.render();
  }

  // --- UI ---
  render() {
    // The whole card can be clicked; for the keyboard and screen readers the avatar is its main button, next to
    // the hover action buttons (buttons can't be inside other buttons)
    const el = document.createElement('div');
    el.className = 'peer';
    el.setAttribute('role', 'group');
    el.setAttribute('aria-label', this.info.name);
    el.innerHTML = `
      <button type="button" class="avatar-wrap peer-main">
        <div class="avatar" style="background:${colorFor(this.info.name)}" aria-hidden="true">${avatarHtml(this.info.avatar, this.info.device)}</div>
        <svg class="progress" viewBox="0 0 92 92" aria-hidden="true"><circle cx="46" cy="46" r="44"/></svg>
      </button>
      <div class="name"></div>
      <div class="device"></div>
      <div class="status"></div>
      <div class="xfer" hidden>
        <div class="xfer-bar" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="0"><span></span></div>
        <div class="xfer-meta"><b class="xfer-pct"></b><span class="xfer-speed"></span></div>
        <div class="xfer-sub"></div>
        <div class="xfer-route"></div>
        <div class="xfer-hint" hidden></div>
      </div>
      <div class="peer-actions">
        <button type="button" data-act="files">
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M21.44 11.05l-9.19 9.19a6 6 0 0 1-8.49-8.49l9.19-9.19a4 4 0 0 1 5.66 5.66l-9.2 9.19a2 2 0 0 1-2.83-2.83l8.49-8.48"/></svg>
          ${t('Send files')}
        </button>
        <button type="button" data-act="message">
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/></svg>
          ${t('Send message')}
        </button>
        ${CAN_PICK_FOLDER ? `<button type="button" data-act="folder">
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2z"/></svg>
          ${t('Send folder')}
        </button>` : ''}
        <button type="button" data-act="pair-near" hidden>
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M10 13a5 5 0 0 0 7.5.5l3-3a5 5 0 0 0-7-7l-1.7 1.7M14 11a5 5 0 0 0-7.5-.5l-3 3a5 5 0 0 0 7 7l1.7-1.7"/></svg>
          ${t('Pair')}
        </button>
        <button type="button" data-act="more">
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12h.01M12 12h.01M19 12h.01"/></svg>
          ${t('More…')}
        </button>
      </div>
      <button type="button" class="peer-more-btn" data-act="menu">
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12h.01M12 12h.01M19 12h.01"/></svg>
      </button>
      <button type="button" class="xfer-cancel" data-act="cancel" title="${t('Cancel transfer')}" aria-label="${t('Cancel transfer')}">
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M18 6 6 18M6 6l12 12"/></svg>
      </button>
      <button type="button" class="xfer-pause" data-act="pause" aria-pressed="false" title="${t('Pause')}" aria-label="${t('Pause')}">
        <svg viewBox="0 0 24 24" aria-hidden="true"><path class="ps" d="M9 6v12M15 6v12"/><path class="pl" d="m8 5 11 7-11 7z"/></svg>
      </button>`;
    $('.name', el).textContent = this.info.name;
    $('.device', el).textContent = this.info.device;
    $('.peer-main', el).setAttribute('aria-label', t('Send to {name}', { name: this.info.name }));
    const moreLabel = t('More options for {name}', { name: this.info.name });
    $('.peer-more-btn', el).setAttribute('aria-label', moreLabel);
    $('.peer-more-btn', el).title = moreLabel;
    $('.xfer-bar', el).setAttribute('aria-label', t('Transfer with {name}', { name: this.info.name }));
    this.paintSupporter(el);
    this.markTab(el); // this.el isn't set yet: the constructor assigns it when render() returns

    const pickFiles = () => { this.warmUp(); pickAndSend(fileInput, [this]); };
    // A long press on a phone opens the list of everything that can be sent (message, photo, voice note…).
    // The ⋯ button in the corner opens the same list with one tap, since few people know to long-press.
    let pressTimer, touching = false, longPressed = false;
    const longPress = () => {
      clearTimeout(pressTimer);
      if (longPressed) return;
      longPressed = true;
      navigator.vibrate?.(15);
      openActions(this);
    };
    el.addEventListener('touchstart', (e) => {
      touching = true; longPressed = false;
      clearTimeout(pressTimer);
      if (e.target.closest('[data-act]')) return; // a button is a plain tap
      pressTimer = setTimeout(longPress, 550);
    }, { passive: true });
    const endTouch = () => { touching = false; clearTimeout(pressTimer); };
    // Lifting the finger after a long press must not also "click" (the list just opened would close)
    el.addEventListener('touchend', (e) => {
      endTouch();
      if (!longPressed) return;
      if (e.cancelable) e.preventDefault();
      setTimeout(() => { longPressed = false; }, 400);
    });
    el.addEventListener('touchcancel', endTouch);
    el.addEventListener('touchmove', () => clearTimeout(pressTimer), { passive: true });
    // Clicking the card sends files; the hover buttons pick files, a folder or a message explicitly
    el.addEventListener('click', (e) => {
      // The finger lifted after a long press: the list is open, don't also pick files
      if (longPressed) { longPressed = false; e.preventDefault(); return; }
      const act = e.target.closest('[data-act]')?.dataset.act;
      if (act === 'cancel') this.cancelTransfer();
      else if (act === 'pause') this.setPaused(!this.paused);
      else if (act === 'message') { this.warmUp(); openChat(this); }
      else if (act === 'folder') { this.warmUp(); pickAndSend(folderInput, [this]); }
      else if (act === 'more' || act === 'menu') openActions(this);
      else if (act === 'chat') openChat(this);
      else if (act === 'pair-near') NearPair.ask(this);
      else if (act === 'tv-remote') openTvRemote(this);
      else if (shared) sendShared(this);
      else pickFiles();
    });
    // Right-click opens the chat; on a phone the browser's long-press menu is replaced by the list above
    el.addEventListener('contextmenu', (e) => {
      e.preventDefault();
      if (touching) { if (!e.target.closest('[data-act]')) longPress(); }
      else openChat(this);
    });

    el.addEventListener('dragover', (e) => { e.preventDefault(); el.classList.add('drag'); });
    el.addEventListener('dragleave', () => el.classList.remove('drag'));
    el.addEventListener('drop', async (e) => {
      e.preventDefault();
      el.classList.remove('drag');
      const text = e.dataTransfer.getData('text');
      const files = await filesFromDrop(e.dataTransfer);
      if (files.length) this.sendFiles(files);
      else if (text) this.sendText(text);
    });
    return el;
  }
  // A ♥ on the card of a device whose supporter code the server checked (see Supporter)
  paintSupporter(el = this.el) {
    let tag = el.querySelector('.supporter-tag');
    if (!this.info.supporter) { tag?.remove(); return; }
    if (tag) return;
    tag = document.createElement('span');
    tag.className = 'supporter-tag';
    tag.textContent = '♥';
    tag.title = t('Supporter');
    tag.setAttribute('aria-label', t('Supporter'));
    tag.setAttribute('role', 'img');
    el.appendChild(tag);
  }
  // While busy the card shows a cancel button. When the transfer ends, the next queued send starts.
  get busy() { return this._busy; }
  set busy(v) {
    this._busy = v;
    // From the moment a send or receive starts, not only once bytes move: getting photos ready, making videos
    // smaller and waiting for the other device to accept can take minutes, and a phone that locks then stops it
    setTimeout(updateWakeLock, 0);
    if (this.el) this.el.classList.toggle('busy', v);
    if (v) this.showWaiting('');
    if (!v && this.queue.length) {
      setTimeout(() => { if (!this._busy && this.queue.length && peers.get(this.info.id) === this) this.sendFiles(this.queue.shift()); }, 300);
    }
  }
  cancelTransfer() {
    if (!this.busy) return;
    this.pauseWake?.();
    this.queue = [];
    if (this.asking) this.asking(false);
    this.abort('Transfer cancelled');
  }
  // Pause and resume a send (2026-12-01): the ⏸ button on the card, on either device. The sender stops putting
  // pieces on the wire until it is pressed again; heartbeats keep going, so neither side thinks the connection
  // dropped. Both cards show Paused. fromOther: the other device pressed it ({t:'pause', on}).
  setPaused(on, fromOther = false) {
    on = !!on && !!this.prog;
    if (on === !!this.paused) return;
    this.paused = on;
    if (!on) { this.pauseWake?.(); this.pauseWake = null; if (this.incoming) this.incoming.directSince = null; }
    if (this.prog) { this.prog.samples = [[performance.now(), this.prog.acked ?? this.prog.done]]; this.prog.movedAt = 0; }
    if (!fromOther) { try { this.sendJson({ t: 'pause', on: on ? 1 : 0 }); } catch {} }
    if (this.el) {
      this.el.classList.toggle('paused', on);
      const b = $('.xfer-pause', this.el);
      b.setAttribute('aria-pressed', String(on));
      b.title = t(on ? 'Resume' : 'Pause');
      b.setAttribute('aria-label', b.title);
    }
    this.renderProgress();
    announce(t(on ? 'Paused' : 'Resumed'));
    if (fromOther) toast(t(on ? '{name} paused the transfer' : '{name} resumed the transfer', { name: this.info.name }));
  }
  waitUnpaused() {
    if (!this.paused) return Promise.resolve();
    return new Promise((resolve) => { const prev = this.pauseWake; this.pauseWake = () => { prev?.(); resolve(); }; });
  }
  setProgress(p) {
    const c = $('.progress circle', this.el);
    c.style.strokeDashoffset = 276.5 * (1 - Math.max(0, Math.min(1, p)));
  }
  setStatus(s) {
    $('.status', this.el).textContent = s ? t(s) : '';
  }
  // A paused transfer between the two: the card says so ("Paused: …", "Resuming…") until it continues, or for ms
  showWaiting(text, ms = RESUME_WINDOW) {
    clearTimeout(this.waitingTimer);
    if (!text && !this.el.classList.contains('waiting')) return;
    this.el.classList.toggle('waiting', !!text);
    if (!this.busy) this.setStatus(text);
    if (text) this.waitingTimer = setTimeout(() => this.showWaiting(''), ms);
  }

  // --- Progress bar (sending and receiving) ---
  startProgress(total, sending) {
    this.endProgress();
    clearTimeout(this.hideTimer);
    const now = performance.now();
    this.prog = { total: total || 1, done: 0, sending, samples: [[now, 0]] };
    this.el.classList.add('xferring');
    $('.xfer', this.el).hidden = false;
    this.hbTickAt = 0;
    this.paused = false;
    this.el.classList.remove('paused');
    this.renderProgress();
    // Redraw on a timer instead of on every chunk: cheaper, and keeps updating while the send buffer drains
    this.progTimer = setInterval(() => this.renderProgress(), 250);
    updateWakeLock();
  }
  addProgress(bytes) {
    if (this.prog) this.prog.done += bytes;
  }
  sendHeartbeat() {
    this.hbSentAt = Date.now();
    try { if (this.direct) this.dc.send('{"t":"hb"}'); } catch {}
  }
  // Runs with the progress timer (every 250 ms) while a transfer is going
  heartbeat() {
    if (!this.direct || !this.busy || !this.prog) return;
    const now = Date.now();
    // The first tick, or the timer ran late (this page was paused): count from now, not from before the pause
    if (!this.hbTickAt || now - this.hbTickAt > HB_EVERY) this.dcRxAt = Math.max(this.dcRxAt || 0, now);
    this.hbTickAt = now;
    if (now - (this.hbSentAt || 0) >= HB_EVERY) this.sendHeartbeat();
    if (!this.hbArmed || now - this.dcRxAt < HB_STALL) return;
    // Its screen turned off: that has its own pause and resume
    if (this.asleepAt && now - this.asleepAt < 10 * 60000) return;
    const secs = Math.round((now - this.dcRxAt) / 1000);
    console.info(`Nothing from ${this.info.name} for ${secs} s; continuing via server`);
    report('direct', 'Direct connection went silent, switched to the server', { d: `silent ${secs} s`, r: this.routeKind, same: !!this.info.sameNet });
    this.hbArmed = false;
    this.directFailedAt = Date.now(); // the next sends go straight to the server for a while too
    this.onDirectLost('No answer from the other device');
  }
  renderProgress() {
    const p = this.prog;
    if (!p) return;
    this.heartbeat();
    let done = p.done;
    if (p.sending) {
      // Show what the receiver says it has, so both bars match. (Older versions don't report it: estimate
      // from what left the send buffer instead.)
      if (p.acked != null) done = p.acked;
      else done -= this.direct ? this.dc.bufferedAmount : (ws ? ws.bufferedAmount : 0) + (this.txPending || 0);
    } else if (this.incoming && p.reported !== p.done) {
      p.reported = p.done;
      try { this.sendJson({ t: 'progress', got: p.done }); } catch {}
    }
    if (this.incoming && !this.paused) this.checkSlowDirect();
    done = Math.max(0, Math.min(p.total, done));
    if (!this.paused) this.checkStuck(p, done);
    const now = performance.now();
    // Speed over the last ~3 seconds: reacts to changes without jumping around
    p.samples.push([now, done]);
    while (p.samples.length > 2 && now - p.samples[0][0] > 3000) p.samples.shift();
    const [t0, b0] = p.samples[0];
    const speed = now - t0 >= 500 ? (done - b0) / ((now - t0) / 1000) : 0;
    const frac = done / p.total;
    this.setProgress(frac);
    $('.xfer-bar span', this.el).style.width = `${(frac * 100).toFixed(1)}%`;
    $('.xfer-bar', this.el).setAttribute('aria-valuenow', String(Math.floor(frac * 100)));
    $('.xfer-pct', this.el).textContent = `${Math.floor(frac * 100)}%`;
    $('.xfer-speed', this.el).textContent = speed > 0 ? `${formatSize(speed)}/s` : '';
    const left = speed > 0 && done < p.total ? formatDuration((p.total - done) / speed) : '';
    $('.xfer-sub', this.el).textContent = this.paused ? `${t('Paused')} · ${formatSize(done)} / ${formatSize(p.total)}`
      : `${formatSize(done)} / ${formatSize(p.total)}${left ? ` · ${t('{time} left', { time: left })}` : ''}`;
    if (this.paused) $('.xfer-speed', this.el).textContent = '';
    if (p.sending) WatchNotes.progress('ob-send-' + this.info.id, t('Sending to {name}', { name: this.info.name }), frac, $('.xfer-sub', this.el).textContent);
    const route = this.direct ? this.route
      : this.useRelay ? `${t('OmniBeam server')} · ${t('end-to-end encrypted')}` + (this.directFailInfo ? ` (${t('direct failed')}: ${this.directFailInfo})` : '')
      : null;
    $('.xfer-route', this.el).textContent = route ? `${t('Route')}: ${route}` : '';
  }
  // Nothing moved for STUCK_MS while this page was on screen: report it once per transfer (for /stats and the
  // owner's Telegram). Not while the other device said its screen turned off, and not at 100% (saving).
  checkStuck(p, done) {
    const now = Date.now();
    if (p.lastDone !== done || !p.movedAt) { p.lastDone = done; p.movedAt = now; return; }
    if (p.stuckSent || done >= p.total || document.hidden || now - visibleSince < STUCK_MS) return;
    if (this.asleepAt && now - this.asleepAt < 10 * 60000) return;
    if (now - p.movedAt < STUCK_MS) return;
    p.stuckSent = true;
    report('stuck', 'No progress for 30 seconds', {
      r: this.useRelay ? 'relay' : this.direct ? this.routeKind || 'internet' : 'none',
      role: p.sending ? 'send' : 'receive', same: !!this.info.sameNet, size: p.total,
      pct: Math.floor((done / (p.total || 1)) * 100), secs: Math.round((now - p.movedAt) / 1000),
      d: this.directFailInfo || undefined,
    });
  }
  // completed: show a full bar for a moment before hiding it
  endProgress(completed = false) {
    clearInterval(this.progTimer);
    if (this.paused) { this.paused = false; this.pauseWake?.(); this.pauseWake = null; this.el?.classList.remove('paused'); }
    const p = this.prog;
    this.prog = null;
    if (completed && p) {
      this.setProgress(1);
      $('.xfer-bar span', this.el).style.width = '100%';
      $('.xfer-bar', this.el).setAttribute('aria-valuenow', '100');
      announce(t(p.sending ? 'Sent to {name}' : 'Received from {name}', { name: this.info.name }));
      $('.xfer-pct', this.el).textContent = '100%';
      $('.xfer-speed', this.el).textContent = '';
      $('.xfer-sub', this.el).textContent = `${formatSize(p.total)} · ${t('Done')}`;
      clearTimeout(this.hideTimer);
      this.hideTimer = setTimeout(() => { if (!this.prog) this.hideProgress(); }, 1500);
      return;
    }
    this.hideProgress();
  }
  hideProgress() {
    setTimeout(updateWakeLock, 0);
    this.el.classList.remove('xferring');
    $('.xfer', this.el).hidden = true;
    this.setProgress(0);
  }

  // --- WebRTC setup ---
  createPc() {
    this.closePc();
    const pc = new RTCPeerConnection(RTC_CONFIG);
    this.pc = pc;
    pc.onicecandidate = (e) => {
      if (e.candidate) wsSend({ type: 'signal', to: this.info.id, data: { candidate: e.candidate } });
    };
    pc.onconnectionstatechange = () => {
      if (pc !== this.pc) return;
      if (pc.connectionState === 'failed') this.failOpenWaiters();
      if (['failed', 'closed'].includes(pc.connectionState)) this.onDirectLost('Connection lost');
    };
    pc.ondatachannel = (e) => this.setupChannel(e.channel);
    return pc;
  }
  closePc() {
    if (this.dc) { this.dc.onclose = null; this.dc.close(); }
    if (this.pc) this.pc.close();
    this.pc = null;
    this.dc = null;
  }
  setupChannel(dc) {
    this.dc = dc;
    dc.binaryType = 'arraybuffer';
    dc.bufferedAmountLowThreshold = LOW_BUFFERED;
    this.hbArmed = false; // until the other device's first heartbeat on this channel
    dc.onopen = () => {
      this.directFailInfo = null;
      this.detectRoute();
      this.openWaiters.forEach((w) => w.resolve());
      this.openWaiters = [];
      Fav.mark(this);
    };
    // Ignore messages still queued on a channel we already dropped (we may have resumed via the server)
    dc.onmessage = (e) => {
      if (this.dc !== dc) return;
      this.dcRxAt = Date.now();
      // Answer from here too, not only from the timer: a page in the background can have its timers slowed down
      if (this.busy && this.dcRxAt - (this.hbSentAt || 0) >= HB_EVERY) this.sendHeartbeat();
      this.onData(e.data);
    };
    dc.onclose = () => {
      if (this.dc === dc) this.onDirectLost('Connection closed');
      Fav.mark(this);
    };
  }
  // The direct connection dropped (phones switching networks, flaky Wi-Fi, VPNs...). During a transfer, carry on
  // through the server relay from where the receiver got to instead of failing. The receiver picks the resume
  // point because only it knows what actually arrived; the sender pauses until it hears back.
  onDirectLost(reason) {
    // A WebRTC attempt that never carried this transfer (it's already going through the server) can fail
    // later on its own, e.g. on iPhones ~30 s after the sender gave up on it. That must not restart anything.
    const wasCarrying = !this.useRelay;
    this.closePc();
    if (!this.busy || !wasCarrying) return;
    if (!RELAY_ENABLED || !ws || ws.readyState !== WebSocket.OPEN) return this.abort(reason, true, true);
    console.info(`Direct connection to ${this.info.name} dropped (${reason}); continuing via server`);
    if (this.incoming) this.sendResumePoint();
    else {
      this.setStatus('Reconnecting via server…');
      wsSend({ type: 'signal', to: this.info.id, data: { resumeAsk: true } });
    }
  }
  // Receiver: tell the sender where to continue, over the server
  sendResumePoint(slow = false) {
    const inc = this.incoming;
    // Only once per transfer: a second resume point could race with data already relayed
    if (!inc || inc.resumed) return;
    inc.resumed = true;
    this.closePc();
    this.useRelay = true;
    const c = inc.current;
    // Big-file mode: what isn't checked yet is thrown away, so it continues at the start of that piece
    if (c?.seg) {
      if (this.prog) this.prog.done -= c.got - c.segStart;
      Object.assign(c, { got: c.segStart, segBuf: [], segCrc: 0xffffffff });
      inc.discard = 0;
    }
    const point = c
      ? { file: inc.index - 1, offset: c.got, header: false }
      : { file: inc.index, offset: 0, header: true };
    if (slow) point.slow = true;
    wsSend({ type: 'signal', to: this.info.id, data: { resume: point } });
    this.setStatus('Receiving via server…');
  }
  // Receiver: once per transfer, if the direct connection is much slower than the server would be, continue
  // via the server (same resume as for a dropped connection) and use the server for the next sends too
  checkSlowDirect() {
    const inc = this.incoming;
    if (!inc.current || inc.resumed || inc.speedChecked || !this.direct) return;
    if (!RELAY_ENABLED || !ws || ws.readyState !== WebSocket.OPEN) return;
    const now = performance.now();
    if (!inc.directSince) { inc.directSince = { at: now, done: this.prog.done }; return; }
    if (now - inc.directSince.at < SLOW_DIRECT_AFTER) return;
    inc.speedChecked = true;
    const rate = (this.prog.done - inc.directSince.done) / ((now - inc.directSince.at) / 1000);
    const left = this.prog.total - this.prog.done;
    if (rate >= SLOW_DIRECT_RATE || left < rate * 5) return;
    console.info(`Direct connection to ${this.info.name} is slow (${formatSize(rate)}/s); continuing via server`);
    this.directFailedAt = Date.now();
    this.directFailInfo = `${formatSize(rate)}/s`;
    report('direct', 'Direct connection too slow, switched to the server', { d: this.directFailInfo, r: this.routeKind, same: !!this.info.sameNet });
    this.sendResumePoint(true);
  }
  // Sender: the receiver said where to continue
  onResume(point) {
    // Only valid while sending over the direct channel; once on the relay, a resume would duplicate data
    if (!this.busy || !this.sending || !point || this.useRelay) return;
    this.closePc();
    this.useRelay = true;
    if (point.slow) this.directFailedAt = Date.now(); // the next sends go straight to the server too
    this.resumePoint = { file: Number(point.file) || 0, offset: Number(point.offset) || 0, header: point.header !== false };
    this.sendGen++;
    if (this.resumeWaiter) this.resumeWaiter('resume');
  }

  // Short description of what ICE tried, shown when a direct connection fails, e.g.
  // "you: host-mDNS, srflx-v4 · them: host-mDNS · checks: 2 failed"
  async iceSummary() {
    const pc = this.pc;
    if (!pc) return '';
    try {
      const stats = await pc.getStats();
      const kinds = (type) => {
        const set = new Set();
        stats.forEach((r) => {
          if (r.type !== type) return;
          const a = r.address || r.ip || '';
          set.add(`${r.candidateType}${a.endsWith('.local') ? '-mDNS' : a.includes(':') ? '-v6' : a ? '-v4' : ''}`);
        });
        return [...set].join(', ') || 'none';
      };
      const states = {};
      stats.forEach((r) => { if (r.type === 'candidate-pair') states[r.state] = (states[r.state] || 0) + 1; });
      const checks = Object.entries(states).map(([k, v]) => `${v} ${k}`).join(', ') || 'none';
      return `you: ${kinds('local-candidate')} · them: ${kinds('remote-candidate')} · checks: ${checks}`;
    } catch {
      return '';
    }
  }

  // Which network path WebRTC picked: same network, across the internet, or through a TURN relay server.
  // Shown under the progress bar so slow transfers can be explained.
  async detectRoute() {
    const pc = this.pc;
    this.route = null;
    if (!pc) return;
    try {
      // Wait briefly: the selected pair is sometimes reported a moment after the channel opens
      for (let i = 0; i < 10 && pc === this.pc; i++) {
        const stats = await pc.getStats();
        let pair = null;
        stats.forEach((r) => {
          if (r.type === 'transport' && r.selectedCandidatePairId) pair = stats.get(r.selectedCandidatePairId);
        });
        if (!pair) stats.forEach((r) => { if (r.type === 'candidate-pair' && r.nominated && r.state === 'succeeded') pair = r; });
        if (pair) {
          const local = stats.get(pair.localCandidateId) || {};
          const remote = stats.get(pair.remoteCandidateId) || {};
          const types = [local.candidateType, remote.candidateType];
          this.routeKind = types.includes('relay') ? 'turn' : types.every((t) => t === 'host') ? 'lan' : 'internet';
          // Same Wi-Fi but not "host" to "host": the data leaves through the router and comes back (slow on many
          // routers). Usually the browser hid its local address; the ⚡ button fixes that.
          const viaRouter = this.routeKind === 'internet' && this.info.sameNet;
          if (viaRouter) noteIndirect();
          const kind = { turn: 'TURN relay', lan: 'same network', internet: viaRouter ? 'via router' : 'internet' }[this.routeKind];
          const proto = (local.relayProtocol || local.protocol || '').toUpperCase();
          const rtt = pair.currentRoundTripTime != null ? ` · ${Math.round(pair.currentRoundTripTime * 1000)} ms` : '';
          this.route = `${t(kind)}${proto ? ' ' + proto : ''}${rtt}`;
          console.info(`Route to ${this.info.name}: ${this.route}`, { local, remote, pair });
          return;
        }
        await sleep(300);
      }
    } catch (err) {
      console.warn('Could not read connection stats', err);
    }
  }

  // --- Transport: direct WebRTC data channel when possible, otherwise relayed through the server ---
  get direct() {
    return !!(this.dc && this.dc.readyState === 'open');
  }
  get relayed() {
    return !this.direct && this.useRelay;
  }
  // Largest message size both browsers accept on this connection, capped at MAX_CHUNK
  get chunkSize() {
    if (!this.direct) return RELAY_CHUNK;
    const max = this.pc && this.pc.sctp && this.pc.sctp.maxMessageSize;
    return max > 0 ? Math.max(MIN_CHUNK, Math.min(MAX_CHUNK, max)) : MIN_CHUNK;
  }
  // One attempt at a time: a warm-up started when the card was tapped and the send that follows share it
  connect() {
    if (!this.connecting) this.connecting = this.connectOnce().finally(() => { this.connecting = null; });
    return this.connecting;
  }
  async connectOnce() {
    if (this.direct) return;
    // After a failed direct attempt, keep using the relay for a while (no new 8 s wait on every send). Otherwise,
    // including after a transfer that dropped and finished via the server, try a direct connection first again.
    const recentFail = Date.now() - (this.directFailedAt || 0) < DIRECT_RETRY_AFTER;
    if (this.useRelay && recentFail && ws && ws.readyState === WebSocket.OPEN) return;
    this.useRelay = false;
    try {
      await this.connectRtc();
    } catch (err) {
      if (!RELAY_ENABLED) throw err;
      console.info(`Direct connection to ${this.info.name} failed (${err.message}); using server relay`);
      this.closePc();
      this.directFailedAt = Date.now();
      if (this.info.sameNet) noteIndirect();
      this.useRelay = true;
      // The ICE summary can arrive a moment after the failure
      setTimeout(() => report('direct', 'Direct connection failed, using the server', { d: this.directFailInfo || err.message, same: !!this.info.sameNet }), 1000);
      this.e2eKey().catch(() => {}); // swap relay keys now, not when the first chunk goes out
    }
  }
  // Start connecting as soon as the user taps a device, so it happens while they pick files or type
  warmUp() {
    if (this.busy || this.direct || peers.get(this.info.id) !== this) return;
    this.connect().catch(() => {});
  }
  // ICE gave up before the channel opened: fall back now instead of waiting out RTC_TIMEOUT
  failOpenWaiters() {
    if (!this.openWaiters.length) return;
    const waiters = this.openWaiters;
    this.openWaiters = [];
    this.iceSummary().then((info) => { this.directFailInfo = info; }, () => {});
    waiters.forEach((w) => w.reject(new Error('Could not connect to device')));
  }
  sendRaw(data) {
    if (this.direct) return this.dc.send(data);
    if (!this.useRelay || !ws || ws.readyState !== WebSocket.OPEN) throw new Error('Connection lost');
    // Through the server: encrypted first. Encryption is asynchronous, so messages queue up in order.
    const binary = typeof data !== 'string';
    const size = binary ? data.byteLength : data.length;
    const to = this.info.id;
    this.txPending = (this.txPending || 0) + size;
    this.txChain = (this.txChain || Promise.resolve())
      .then(async () => {
        const st = await this.e2eKey();
        const sealed = await E2E.seal(st.key, binary ? data : new TextEncoder().encode(data), `${me.id}>${to}:${st.tx++}:${binary ? 'b' : 't'}`);
        if (!ws || ws.readyState !== WebSocket.OPEN) return;
        if (!binary) return wsSend({ type: 'relay', to, data: 'E1:' + bufToB64(sealed) });
        // Binary relay frame: [36-byte target id][encrypted chunk]
        const out = new Uint8Array(36 + sealed.length);
        for (let i = 0; i < 36; i++) out[i] = to.charCodeAt(i);
        out.set(sealed, 36);
        ws.send(out.buffer);
      })
      .catch((err) => {
        console.warn('Relay send failed', err);
        if (this.busy) this.abort(err.message || 'Connection lost', true, true);
      })
      .finally(() => { this.txPending -= size; });
  }
  // From the server relay: decrypt in arrival order. Anything not encrypted with our key is dropped.
  onRelay(data, binary = false) {
    this.useRelay = true;
    const from = this.info.id;
    this.rxChain = (this.rxChain || Promise.resolve())
      .then(async () => {
        if (!binary && !String(data).startsWith('E1:')) return;
        const st = await this.e2eKey();
        const plain = await E2E.open(st.key, binary ? data : b64ToBuffer(String(data).slice(3)), `${from}>${me.id}:${st.rx++}:${binary ? 'b' : 't'}`);
        if (binary) this.onChunk(plain);
        else this.onData(new TextDecoder().decode(plain));
      })
      .catch((err) => {
        console.warn('Could not decrypt relayed data', err);
        if (this.busy) this.abort('Secure connection failed', true, true);
      });
  }

  // --- End-to-end key for the relay (see E2E) ---
  // Resolves to { key, tx, rx } (tx/rx count messages each way). Asks the other device for its public key
  // the first time; it answers with its own.
  e2eKey() {
    if (!this.e2e) {
      let timer;
      const pending = new Promise((resolve, reject) => {
        this.e2eDone = (st) => { clearTimeout(timer); resolve(st); };
        timer = setTimeout(() => reject(new Error('Secure connection failed')), 15000);
        E2E.init().then(() => wsSend({ type: 'signal', to: this.info.id, data: { e2e: E2E.pub } }), reject);
      });
      pending.catch(() => { if (this.e2e === pending) { this.e2e = null; this.e2eDone = null; } });
      this.e2e = pending;
    }
    return this.e2e;
  }
  onE2E(data) {
    const pub = data.e2e;
    if (typeof pub !== 'string' || pub.length > 200) return;
    if (!data.reply) E2E.init().then(() => wsSend({ type: 'signal', to: this.info.id, data: { e2e: E2E.pub, reply: true } }), () => {});
    if (pub === this.theirPub) return; // both sides asked at once: we already have this key
    this.theirPub = pub;
    const st = E2E.derive(pub, me.id, this.info.id).then((key) => ({ key, tx: 0, rx: 0 }));
    st.catch(() => {});
    if (this.e2eDone) { st.then(this.e2eDone, () => {}); this.e2eDone = null; }
    this.e2e = st;
  }

  // Ensure an open data channel, initiating the connection if needed
  async connectRtc() {
    if (this.direct) return;
    if (typeof RTCPeerConnection === 'undefined') throw new Error('WebRTC not available');
    const opened = new Promise((resolve, reject) => {
      const waiter = { resolve, reject };
      this.openWaiters.push(waiter);
      setTimeout(async () => {
        if (!this.openWaiters.includes(waiter)) return;
        this.openWaiters = this.openWaiters.filter((w) => w !== waiter);
        this.directFailInfo = await this.iceSummary();
        console.info(`Direct connection to ${this.info.name} failed: ${this.directFailInfo}`);
        reject(new Error('Could not connect to device'));
      }, RTC_TIMEOUT);
    });
    // Nobody waits for it when starting the connection below throws first (Safari can, in createOffer or
    // setLocalDescription): its later "Could not connect" must not become an unhandled error. Callers that do wait
    // still get the rejection, since they get this same promise.
    opened.catch(() => {});
    if (!this.dc || this.dc.readyState === 'closed') {
      const pc = this.createPc();
      this.setupChannel(pc.createDataChannel('omnibeam', { ordered: true }));
      const offer = await pc.createOffer();
      await pc.setLocalDescription(offer);
      wsSend({ type: 'signal', to: this.info.id, data: { sdp: pc.localDescription } });
    }
    return opened;
  }
  onSignal(data) {
    // Process signals strictly in order so candidates never arrive before the remote description
    this.signalQueue = this.signalQueue.then(async () => {
      try {
        if (data.sdp) {
          if (data.sdp.type === 'offer') {
            const pc = this.createPc();
            await pc.setRemoteDescription(data.sdp);
            const answer = await pc.createAnswer();
            await pc.setLocalDescription(answer);
            wsSend({ type: 'signal', to: this.info.id, data: { sdp: pc.localDescription } });
          } else if (this.pc) {
            await this.pc.setRemoteDescription(data.sdp);
          }
        } else if (data.candidate && this.pc) {
          await this.pc.addIceCandidate(data.candidate);
        }
      } catch (err) {
        console.warn('Signal error', err);
      }
    });
  }

  sendJson(obj) {
    this.sendRaw(JSON.stringify(obj));
  }
  async waitForBuffer() {
    if (!this.direct) {
      while (ws && ws.readyState === WebSocket.OPEN && ws.bufferedAmount + (this.txPending || 0) > RELAY_MAX_BUFFERED) await sleep(30);
      return;
    }
    if (this.dc.bufferedAmount < MAX_BUFFERED) return;
    await new Promise((resolve) => {
      const dc = this.dc;
      // Safari can be late with the event: also look every 50 ms
      const timer = setInterval(() => { if (dc.readyState !== 'open' || dc.bufferedAmount <= LOW_BUFFERED) done(); }, 50);
      const done = () => { clearInterval(timer); dc.removeEventListener('bufferedamountlow', done); dc.removeEventListener('close', done); resolve(); };
      dc.addEventListener('bufferedamountlow', done);
      dc.addEventListener('close', done);
    });
  }

  // --- Sending ---
  // opts.re: the message this one answers ({ id, text, mine } as this device sees it; the chat view's Reply).
  // opts.fwd: a message forwarded from another chat (the chat view's Forward).
  // The id lets the other device tell this one when it arrived and was read (the ticks), and react to it.
  async sendText(text, opts = {}) {
    try {
      this.setStatus('Connecting…');
      await this.connect();
      const id = randomHex(8);
      const re = opts.re && opts.re.id ? { id: String(opts.re.id).slice(0, 24), text: String(opts.re.text || '').slice(0, 160), mine: !!opts.re.mine } : null;
      const fwd = opts.fwd ? 1 : 0; // passed on from another chat (Forward): shown as "Forwarded" on both sides
      // To the other device, "mine" means its own message: flipped here
      this.sendJson({ t: 'text', text, id, ...(re ? { re: { id: re.id, text: re.text, mine: !re.mine } } : {}), ...(fwd ? { fwd } : {}), ...(opts.auto ? { auto: 1 } : {}) });
      this.setStatus('');
      if (!chatShowing(this) && !opts.auto) toast(t('Message sent to {name}', { name: this.info.name }));
      Sent.add(this, { text, id, re, fwd }, 'ok');
      this.reportStat({ kind: 'text', bytes: 0, files: 0 });
    } catch (err) {
      this.setStatus('');
      toast(t(err.message));
    }
  }

  // A secret note: shown once on the other device, never kept in its history or notifications (see media.js)
  async sendSecret(text) {
    try {
      this.setStatus('Connecting…');
      await this.connect();
      this.sendJson({ t: 'secret', text });
      this.setStatus('');
      toast(t('Secret note sent to {name}', { name: this.info.name }));
      this.reportStat({ kind: 'secret', bytes: 0, files: 0 });
    } catch (err) {
      this.setStatus('');
      toast(t(err.message));
    }
  }

  // Ring this device (to find it): it beeps loudly, vibrates and shows a Stop button for 5 seconds
  async ring() {
    try {
      this.setStatus('Connecting…');
      await this.connect();
      this.sendJson({ t: 'ring' });
      this.setStatus('');
      toast(t('Ringing {name}…', { name: this.info.name }));
      wsSend({ type: 'stat', kind: 'ring' });
    } catch (err) {
      this.setStatus('');
      toast(t(err.message));
    }
  }

  // Tell the server's daily totals how a finished send went (numbers only; see the stats page)
  reportStat(info) {
    const route = this.useRelay || !this.direct ? 'relay' : this.routeKind || 'internet';
    this.lastRoute = route;
    wsSend({ type: 'stat', route, peer: this.info.id, ...info });
    window.dispatchEvent(new Event('omnibeam-sent')); // install.js offers to install the app after a send
  }

  // A send that stopped before the end, for the success rate on the stats page (numbers only).
  // why: cancel (someone pressed Stop), lost (connection or the other device went away), error (anything else)
  reportFail(why) {
    const route = this.useRelay ? 'relay' : this.direct ? this.routeKind || 'internet' : 'none';
    wsSend({ type: 'stat', kind: 'fail', why, route, peer: this.info.id, bytes: 0, files: 0 });
  }

  // opts.xid: continue an interrupted transfer (see AutoResume); the receiver accepts it without asking again.
  // opts.fps: the files' fingerprints when they were first sent (picked again after a reload, see Outgoing)
  async sendFiles(files, opts = {}) {
    // The first time files are sent from this device, the person confirms they may share them (confirmRights).
    // Not asked again for: a transfer that continues by itself (xid), files the other device asked for (want: a
    // shared folder or a photo backup, set up by hand on this device) and a synced folder.
    if (!opts.xid && !opts.want && !opts.sync && !rightsOk() && !(await confirmRights())) return;
    // On mobile data (Android), big files wait for a yes, or for Wi-Fi (see MobileData)
    if (!opts.xid && !opts.want && !opts.sync && !opts.mobileOk && MobileData.asks(files)) {
      const answer = await MobileData.ask(this, files);
      if (answer === 'wait') return MobileData.wait(this, files, opts);
      if (answer !== 'send') return;
    }
    if (this.busy) {
      this.queue.push(files);
      toast(t('Queued: will send to {name} after the current transfer', { name: this.info.name }));
      return;
    }
    this.busy = true;
    this.cancelled = false;
    const original = files; // before HEIC conversion and shrinking: what Send again sends
    // Each send owns the peer's transfer state until it ends or is aborted. A cancelled send can still be
    // waking up from an await when the next one starts: it must neither carry on nor tidy up the new one.
    const job = { send: true, list: original }; // (a speed test has a job too); list: shown in the chat while it goes
    this.job = job;
    const gone = () => this.cancelled || this.job !== job;
    // The Sent list, and lastSendResult (read by sync.js and photo backup); a synced folder's files aren't listed
    const log = (result) => { this.lastSendResult = result; if (!opts.sync) Sent.add(this, original, result, job.xid, result === 'failed' ? job.reason : '', !opts.want); };
    try {
      // Files the other device asked for (Browse files) go as they are
      if (!opts.want) {
        files = await convertHeic(files, this.info.device);
        if (shrinkMode !== 'off') this.connect().catch(() => {}); // connect while shrinking
        files = await shrinkFiles(files, this, gone);
      }
      if (gone()) return;
      this.setStatus(opts.xid ? 'Resuming…' : 'Connecting…');
      await this.connect();
      if (!opts.xid) this.setStatus('Waiting…');
      const [proofs, fps] = await Promise.all([pairProofs(me.id, this.info.id, this.info),
        opts.fps?.length === files.length ? opts.fps : fingerprints(files)]);
      if (gone()) return;
      // A random id for this transfer: lets it continue by itself if the connection drops (see AutoResume)
      job.xid = opts.xid || randomHex(16);
      job.files = files;
      this.acceptHave = null;
      // Small pictures of the first photos, shown in "Accept files?" there (not for files it asked for itself)
      const thumbs = opts.want || opts.sync || opts.xid ? [] : await requestThumbs(files);
      if (gone()) return;
      const accepted = await new Promise((resolve) => {
        this.acceptWaiter = resolve;
        this.sendJson({ t: 'request', files: files.map((f, i) => ({ name: pathOf(f), size: f.size, mime: f.type, fp: fps[i] })), proofs, xid: job.xid, ...(opts.want ? { want: opts.want } : {}), ...(opts.present ? { present: 1 } : {}), ...(thumbs.length ? { thumbs } : {}) });
      });
      this.acceptWaiter = null;
      if (accepted && !gone()) opts.onAccept?.(this); // (live links and Send to a person follow who took the files)
      if (!accepted) {
        if (!gone()) {
          toast(this.declineWhy === 'space' ? t('{name} does not have enough free space for this.', { name: this.info.name }) : t('{name} declined', { name: this.info.name }));
          log('declined');
          job.logged = true;
        }
        return;
      }
      // Noted in case this page is thrown away before the end (see Outgoing)
      Outgoing.add(this, job.xid, files, fps);
      // File check sums are worked out from the blocks read for sending (see sumBlock)
      job.sums = files.map(() => ({ pos: 0, crc: 0xffffffff, done: false }));
      await loadMore().catch(() => {});
      if (gone()) return;
      // Big-file mode, if the receiver takes part (it said its piece size) and the CRC code is here
      job.segSize = this.acceptSeg && window.More ? this.acceptSeg : 0;
      const big = job.segSize ? files.filter((f) => f.size >= BIG_MIN).length : 0;
      if (big) toast(t('Big-file mode: every {size} is checked as it arrives, and only a bad piece is sent again.', { size: formatSize(job.segSize) }), 5000);
      // The receiver may already have some of these files, or the start of one, from an interrupted transfer
      const have = files.map((f, i) => Math.max(0, Math.min(f.size, Number(this.acceptHave?.[i]) || 0)));
      const skipped = have.reduce((s, n) => s + n, 0);
      if (skipped && !opts.xid) toast(t('Continuing where the last transfer stopped'));
      const total = files.reduce((s, f) => s + f.size, 0);
      this.sending = true;
      this.sendGen = (this.sendGen || 0) + 1;
      this.resumePoint = null;
      this.startProgress(total, true);
      this.prog.done = this.prog.acked = skipped;
      this.prog.samples = [[performance.now(), skipped]];
      let from = { file: 0, offset: 0, header: true };
      for (;;) {
        const gen = this.sendGen;
        if (await this.sendFrom(files, from, gen, have)) {
          if (!job.sumsRest) job.sumsRest = this.sendChecksums(files, job);
          // Wait for the receiver to confirm it got everything (or to ask us to resend the end via the server)
          job.allSent = true;
          const res = await new Promise((resolve) => { this.acceptWaiter = resolve; this.resumeWaiter = resolve; });
          job.allSent = false;
          this.acceptWaiter = this.resumeWaiter = null;
          if (res === false || gone()) return;
          if (res === true) break;
        } else if (!this.resumePoint) {
          if (gone()) return;
          // The direct connection dropped: wait for the receiver to say where to continue
          this.setStatus('Reconnecting via server…');
          await new Promise((resolve) => { this.resumeWaiter = resolve; setTimeout(resolve, 10000); });
          this.resumeWaiter = null;
          if (gone()) return;
          // No answer (its screen may be off): keep the files, and the transfer continues when it's back
          if (!this.resumePoint) {
            const asleep = Date.now() - (this.asleepAt || 0) < RESUME_WINDOW;
            this.abort(t(asleep ? PAUSED_OTHER : 'Connection lost. The transfer continues by itself when {name} is back (keep this page open).', { name: this.info.name }), true, true, '', asleep);
            return;
          }
        }
        from = this.resumePoint;
        this.resumePoint = null;
        // Progress goes back to what the receiver actually has
        this.prog.done = this.prog.acked = files.slice(0, from.file).reduce((s, f) => s + f.size, 0) + from.offset;
        this.prog.samples = [[performance.now(), this.prog.done]];
      }
      this.endProgress(true);
      toast(t(files.length > 1 ? 'Sent {n} files to {name}' : 'Sent 1 file to {name}', { n: files.length, name: this.info.name }));
      job.ok = true;
      WatchNotes.done('ob-send-' + this.info.id, '✓ ' + t('Sent to {name}', { name: this.info.name }),
        `${files.length > 1 ? t('{n} files', { n: files.length }) : files[0].name} · ${formatSize(total)}`);
      this.reportStat({ bytes: total - skipped, files: files.length, ...(opts.xid ? { resumed: 1 } : {}) });
      if (big) wsSend({ type: 'stat', kind: 'bigfile' });
      log('ok');
      job.logged = true;
      AskAfterSend.sent();
    } catch (err) {
      if (!gone()) {
        job.reason = t(err.message || String(err));
        toast(job.reason);
        this.reportProblem(err.message);
        this.reportFail(/connection lost/i.test(err.message) ? 'lost' : 'error');
        log('failed');
        job.logged = true;
      }
    } finally {
      // The watch: paused (it continues by itself later) or not sent
      if (!job.ok) {
        WatchNotes.stopped('ob-send-' + this.info.id, t(job.kept ? 'Paused: sending to {name}' : 'Not sent to {name}', { name: this.info.name }),
          job.kept ? t('It continues by itself when both devices are back.') : job.reason || t(this.cancelled ? 'Cancelled' : 'Not finished'));
      }
      // Stopped with ✕ (here or on the other device) or the connection went away: still in the Sent list
      if (!job.logged && job.xid) log(this.cancelled && !job.kept && (!job.why || job.why === 'cancel') ? 'cancelled' : 'failed');
      // Not to be continued any more (otherwise AutoResume continues it)
      if (job.xid && !job.kept) Outgoing.remove(job.xid);
      // After an abort, abort() has already reset everything (and a newer send may be running)
      if (this.job === job) {
        this.job = null;
        this.acceptWaiter = this.resumeWaiter = null;
        this.sending = false;
        this.busy = false;
        this.setStatus('');
        if (this.prog) this.endProgress();
      }
    }
  }

  // Send files[from.file] onwards, starting at byte from.offset. Returns true once everything (and 'done') is
  // sent, false if interrupted: the connection dropped or the receiver asked to resume from another point.
  // have: bytes of each file the receiver already has.
  async sendFrom(files, from, gen, have = []) {
    const stale = () => this.cancelled || gen !== this.sendGen;
    try {
      const chunkSize = this.chunkSize;
      for (let i = from.file; i < files.length; i++) {
        const file = files[i];
        const first = i === from.file;
        this.setStatus(files.length > 1
          ? t(this.relayed ? 'Sending via server {i} of {n}…' : 'Sending {i} of {n}…', { i: i + 1, n: files.length })
          : this.relayed ? 'Sending via server…' : 'Sending…');
        if (stale()) return false;
        let offset = Math.min(Math.max(first ? from.offset : 0, have[i] || 0), file.size);
        // Big-file mode: pieces of segSize, each followed by {t:'seg'} with its CRC-32 (null for a piece that starts
        // in the middle, after an older resume: the receiver then checks the whole file at the end instead)
        const segSize = this.job?.segSize && file.size >= BIG_MIN ? this.job.segSize : 0;
        const seg = segSize ? { end: Math.min(file.size, (Math.floor(offset / segSize) + 1) * segSize), crc: 0xffffffff, partial: offset % segSize !== 0 } : null;
        if (!first || from.header) {
          this.sendJson({ t: 'file', name: pathOf(file), size: file.size, mime: file.type, offset, ...(seg ? { seg: segSize } : {}), ...(first && from.redo ? { redo: from.redo } : {}) });
        }
        // Read the next block from disk while the current one is being sent
        let next = offset < file.size ? file.slice(offset, offset + READ_BLOCK).arrayBuffer() : null;
        while (offset < file.size) {
          const block = await next;
          const nextOffset = offset + block.byteLength;
          next = nextOffset < file.size ? file.slice(nextOffset, nextOffset + READ_BLOCK).arrayBuffer() : null;
          this.sumBlock(i, offset, block);
          for (let pos = 0; pos < block.byteLength;) {
            await this.waitForBuffer();
            if (this.paused) await this.waitUnpaused();
            if (stale()) return false;
            // A chunk never crosses the end of a piece
            const end = Math.min(pos + chunkSize, block.byteLength, seg ? seg.end - offset : Infinity);
            const chunk = block.slice(pos, end);
            this.sendRaw(chunk);
            this.addProgress(chunk.byteLength);
            if (SpeedLimit.rate) await SpeedLimit.take(chunk.byteLength);
            pos = end;
            if (seg) {
              if (!seg.partial) seg.crc = More.crc32Update(seg.crc, new Uint8Array(chunk));
              if (offset + pos === seg.end) {
                this.sendJson({ t: 'seg', i, end: seg.end, crc: seg.partial ? null : More.crc32Final(seg.crc) });
                Object.assign(seg, { end: Math.min(file.size, seg.end + segSize), crc: 0xffffffff, partial: false });
              }
            }
          }
          offset = nextOffset;
        }
        this.sendSum(i, file.size);
      }
      if (stale()) return false;
      this.sendJson({ t: 'done' });
      this.setStatus('Finishing…');
      return true;
    } catch (err) {
      // sendRaw throws when the direct channel is gone and the relay isn't in use yet: wait for a resume point
      if (this.cancelled || this.direct || this.useRelay) throw err;
      return false;
    }
  }

  // "File intact" check: a CRC-32 of each whole file, sent once ready. The receiver works out the same from what
  // it saved (including any part kept from an interrupted transfer) and compares. The sender works it out from
  // the blocks it reads for sending, so the file isn't read twice.
  sumBlock(i, offset, block) {
    const s = this.job?.sums?.[i];
    if (!s || s.done || !window.More || offset > s.pos || offset + block.byteLength <= s.pos) return;
    s.crc = More.crc32Update(s.crc, new Uint8Array(block, s.pos - offset));
    s.pos = offset + block.byteLength;
  }
  sendSum(i, size) {
    const job = this.job;
    const s = job?.sums?.[i];
    if (!s || s.done || s.pos !== size || !window.More) return;
    s.done = true;
    this.sendJson({ t: 'sum', xid: job.xid, i, crc: More.crc32Final(s.crc) });
  }
  // Files not read from the start while sending (the receiver already had them or their start) are read again
  // once the sending is done. Runs in the background; a lost connection just means no check this time.
  async sendChecksums(files, job) {
    try {
      await loadMore();
      for (const [i, file] of files.entries()) {
        if (job.sums[i].done) continue;
        const crc = await More.crc32(file);
        if (this.cancelled || peers.get(this.info.id) !== this) return;
        job.sums[i].done = true;
        this.sendJson({ t: 'sum', xid: job.xid, i, crc });
      }
    } catch (err) {
      console.info('File check not sent', err.message || err);
    }
  }

  // A transfer failed: note how (route, direction, size), for the stats page
  reportProblem(message) {
    report('transfer', message, {
      r: this.useRelay ? 'relay' : this.direct ? this.routeKind || 'internet' : 'none',
      role: this.incoming ? 'receive' : 'send',
      same: !!this.info.sameNet,
      size: this.prog?.total,
      d: this.directFailInfo || undefined,
    });
  }

  // Stop the current transfer. Unless the other device told us to stop, tell it too (through the server,
  // since the data channel may be the thing that broke) so neither side keeps showing progress.
  // keep: the transfer broke rather than being cancelled, so the receiver keeps what arrived (see Partials)
  // why: how the stats page counts it if this device was sending (see reportFail); worked out from reason/keep if not given
  // pause: a screen turned off. Not a problem, so not reported as one; the other device is told, so it can say why.
  abort(reason, notifyPeer = true, keep = false, why = '', pause = false) {
    if (this.busy && this.job?.send) {
      // Remembered for the Sent list: only a real Stop reads "Cancelled", a problem reads "Not finished"
      this.job.why = why || (reason === 'Transfer cancelled' ? 'cancel' : keep ? 'lost' : 'error');
      if (reason) this.job.reason = t(reason); // shown under "Not finished" in the chat and the Sent list
      this.reportFail(this.job.why);
    }
    if (notifyPeer && this.busy) wsSend({ type: 'signal', to: this.info.id, data: { abort: reason, keep, ...(pause ? { pause: true } : {}) } });
    if (notifyPeer && this.busy && reason !== 'Transfer cancelled' && !pause) this.reportProblem(reason);
    // The connection broke (not a cancel): both sides remember the transfer, so it continues by itself when
    // the two devices see each other again
    if (keep && this.job) this.job.kept = true;
    if (keep && this.sending && this.job?.xid) AutoResume.remember(this, this.job, this.prog?.acked || 0);
    if (this.incoming?.xid) {
      if (keep) Interrupted.add(this.incoming.xid, this.info.name);
      else Interrupted.take(this.incoming.xid);
    }
    this.cancelled = true;
    if (reason) toast(t(reason), pause ? 6000 : 3000);
    // Stop the send loop and release whatever it is waiting for
    this.job = null;
    this.sendGen = (this.sendGen || 0) + 1;
    this.sending = false;
    if (this.acceptWaiter) this.acceptWaiter(false);
    if (this.resumeWaiter) this.resumeWaiter(false);
    this.acceptWaiter = this.resumeWaiter = null;
    for (const w of ['pongWaiter', 'speedReady', 'speedResult']) this[w]?.(null); // a speed test
    if (this.incoming) {
      const inc = this.incoming;
      if (keep && Store.kind !== 'memory') {
        // Let the writes already queued finish, then save the open file so far (a resume waits for this)
        inc.keep = true;
        Store.settle(inc.chain.then(async () => {
          if (inc.current?.sink) await inc.current.sink.save().catch(() => {});
          if (!inc.sync) for (const f of inc.files) if (f.id && f.blob) History.add(f, this.info.name, this.pairSecret);
        }));
      } else {
        // Throw away a partly written file
        inc.chain.then(() => {
          Partials.forget([...inc.files.map((f) => f.id), inc.current?.sink?.id].filter(Boolean));
          if (inc.current?.sink) inc.current.sink.discard();
        });
        inc.files.forEach((f) => f.id && Store.remove(f.id));
      }
    }
    this.incoming = null;
    this.endSpeedTest();
    this.busy = false;
    this.setStatus('');
    this.endProgress();
    if (keep && pause) this.showWaiting(t(screenWasOff() ? 'Resuming…' : PAUSED_OTHER, { name: this.info.name }));
  }
  // A screen turned off (the other device's, or this one's): stop now, keeping what arrived, so that the transfer
  // continues by itself (AutoResume) from where it stopped as soon as both devices are back
  pause(reason) {
    if (!this.busy || !(this.job?.send || this.incoming)) return;
    this.abort(reason, true, true, 'lost', true);
  }
  // Receiver: save what arrived so far now (a phone may throw the page away while it's in the background)
  saveSoFar() {
    const inc = this.incoming;
    if (!inc || inc.current?.seg) return;
    if (inc.xid) Interrupted.add(inc.xid, this.info.name);
    this.queueStore(async () => { await inc.current?.sink?.save(); });
  }

  // --- Receiving ---
  onData(data) {
    if (typeof data !== 'string') return this.onChunk(data);
    let msg;
    try { msg = JSON.parse(data); } catch { return; }
    switch (msg.t) {
      case 'text': {
        const mid = typeof msg.id === 'string' && /^[0-9a-f]{4,24}$/.test(msg.id) ? msg.id : '';
        const re = msg.re && typeof msg.re.id === 'string' ? { id: msg.re.id.slice(0, 24), text: String(msg.re.text || '').slice(0, 160), mine: !!msg.re.mine } : null;
        Messages.add(String(msg.text), this.info.name, this.pairSecret, { id: mid, re, fwd: msg.fwd === 1 });
        // Arrived (the second grey tick on the sender); read too when its chat is on screen here
        if (mid) chatTell(this, { t: 'ack', ids: [mid] });
        window.Chat?.typing?.(this, false);
        if (IS_TV && window.Tv) { window.Tv.note(this, String(msg.text)); break; } // big on the TV screen (tv.js)
        const lockKey = chatKey(chatWho(this));
        if (!ChatLock.isHidden(lockKey) || !ChatLock.guards(lockKey)) messageSound(this);
        AutoReply.maybe(this, msg);
        if (chatShowing(this)) break;
        const link = !ChatLock.guards(lockKey) && linkOnly(msg.text);
        if (link) linkArrived(this, link);
        else messageArrived(this, String(msg.text));
        break;
      }
      // The chat view (chat.js): ticks, "typing…" and reactions. Older versions of OmniBeam ignore these.
      case 'ack':
      case 'seen':
        if (Array.isArray(msg.ids)) Sent.mark(msg.ids.slice(0, 200).map(String), msg.t === 'seen' ? 'r' : 'd');
        break;
      case 'typing':
        window.Chat?.typing?.(this, msg.on !== false);
        break;
      // The other device cleared its chat with this one and asks to delete it here too (asks the person first)
      case 'clear-ask':
        askClearChat(this);
        break;
      case 'clear-done':
        toast(t('{name} deleted the chat too', { name: this.info.name }), 4000);
        break;
      case 'clear-kept':
        toast(t('{name} kept the chat on that device', { name: this.info.name }), 4000);
        break;
      // Disappearing messages: the other device set the timer of this chat (see Vanish)
      case 'vanish':
        Vanish.set(chatWho(this), Number(msg.ms) || 0, false);
        toast(Number(msg.ms) > 0 ? t('{name} set messages in this chat to disappear after {time}', { name: this.info.name, time: Vanish.label(Number(msg.ms)) })
          : t('{name} turned off disappearing messages', { name: this.info.name }), 5000);
        break;
      // Share location (chat.js): a live share's new place, or its end
      case 'loc':
        if (typeof msg.id === 'string' && /^[0-9a-f]{8,16}$/.test(msg.id)) {
          const lat = Number(msg.lat), lon = Number(msg.lon);
          if (msg.stop) LiveLoc.set(msg.id, { end: 1 });
          else if (Number.isFinite(lat) && Number.isFinite(lon) && Math.abs(lat) <= 90 && Math.abs(lon) <= 180) {
            LiveLoc.set(msg.id, { lat, lon, acc: Math.min(100000, Math.max(0, Number(msg.acc) || 0)), at: Date.now(), until: Math.min(Date.now() + 8.5 * 3600000, Number(msg.until) || 0), end: 0 });
          }
          if (chatShowing(this)) window.Chat?.refresh?.();
        }
        break;
      // Polls (chatplus.js): the other device's vote, or a vote in a group chat
      case 'vote':
        if (typeof msg.id === 'string') { Polls.set(msg.id.slice(0, 24), 'them', msg.v); if (chatShowing(this)) window.Chat?.refresh?.(); }
        break;
      case 'gvote':
        if (typeof msg.g === 'string' && typeof msg.id === 'string' && Groups.mine.has(msg.g) && this.groups?.has(msg.g)) {
          Polls.set(msg.id.slice(0, 24), this.info.name, msg.v);
          window.Group?.refresh?.();
        }
        break;
      // Watch together (watch.js): play, pause and jump at the same time on both devices
      case 'wt':
        if (typeof msg.a === 'string' && !IS_TV) loadWatch().then(() => window.Watch.onMsg(this, msg)).catch(() => {});
        break;
      // A message this device received was changed by its sender (chat.js: Edit)
      case 'edit':
        if (typeof msg.id === 'string' && /^[0-9a-f]{4,24}$/.test(msg.id) && typeof msg.text === 'string' && msg.text.trim()) {
          Messages.edit(msg.id, msg.text, this.info.name, this.pairSecret);
        }
        break;
      case 'opened': // a view-once photo sent from here was opened there
        if (typeof msg.id === 'string' && /^[0-9a-f]{8,24}$/.test(msg.id)) Sent.onceOpened(msg.id, this.pairSecret, this.info.name);
        break;
      case 'react':
        if (typeof msg.id === 'string') Reactions.set(msg.id.slice(0, 24), 'them', typeof msg.e === 'string' ? msg.e.slice(0, 16) : '');
        break;
      case 'ring':
        Ringer.start(this);
        break;
      // TV mode (tv.js): a phone works the TV's slideshow; the TV tells phones it is a TV and what it shows
      case 'tv-cmd':
        if (IS_TV) window.Tv?.command(this, msg);
        break;
      case 'tv-hi':
      case 'tv-state':
        if (!IS_TV) onTvState(this, msg.state);
        break;
      case 'ring-ok':
        toast(msg.sound ? t('{name} is ringing', { name: this.info.name })
          : t('{name} shows the ring on screen, but its browser blocked the sound. Tap OmniBeam on it once, then ring again.', { name: this.info.name }), msg.sound ? 3000 : 6000);
        break;
      case 'ring-busy':
        toast(t('You just rang {name}. Wait a few seconds and try again.', { name: this.info.name }));
        break;
      case 'ring-stop':
        Ringer.stop(this, false);
        break;
      case 'ring-done':
        RingAgain.show(this);
        break;
      case 'ring-found':
        RingAgain.hide(this);
        toast(t('{name} was found and stopped ringing', { name: this.info.name }));
        break;
      case 'secret':
        chime();
        notify(t('Secret note from {name}', { name: this.info.name }), t('Open OmniBeam to read it. It is shown once.'));
        media('showSecret')(this.info.name, String(msg.text)).catch(() => {});
        break;
      case 'clip':
        onClip(this, msg);
        break;
      // Group chat of a room (group.js): a message to everyone in it
      case 'gtext':
        if (typeof msg.g === 'string' && typeof msg.text === 'string' && msg.text.trim()) {
          Groups.arrived(this, msg.g, { id: typeof msg.id === 'string' ? msg.id.slice(0, 24) : randomHex(8), text: msg.text.slice(0, 5000) });
        }
        break;
      // Notes and to-dos (notes.js): only with a paired device
      case 'nt-hi':
      case 'nt-put':
      case 'nt-want':
        if (this.pairSecret && !IS_TV) loadNotes().then(() => window.Notes.onMsg(this, msg)).catch(() => {});
        break;
      // A phone as the remote of this screen's slides and videos (remote.js)
      case 'rc':
        loadRemote().then(() => window.Remote.onCmd(this, msg)).catch(() => {});
        break;
      case 'rc-state':
        window.Remote?.onState(this, msg.state);
        break;
      // A phone as the mouse, keyboard and remote of a computer that runs the OmniBeam app (pcremote.js)
      case 'pc':
      case 'pc-ok':
      case 'pc-no':
        if (!IS_TV) loadPcRemote().then(() => window.PcRemote.onCmd(this, msg)).catch(() => {});
        break;
      // A paired phone used from a computer (phone.js): its music, sound, calls and screen
      case 'ph':
      case 'ph-ok':
      case 'ph-no':
      case 'pcall':
        if (!IS_TV) loadPhone().then(() => window.Phone.onCmd(this, msg)).catch(() => {});
        break;
      // A phone's notifications shown here (the Android app, PhoneNotifs)
      case 'pn':
        PhoneNotifs.arrived(this, msg);
        break;
      // A voice message or a copied picture, in pieces (see sendBlobNote)
      case 'bl':
        BlobIn.start(this, msg);
        break;
      case 'blp':
        BlobIn.part(this, msg);
        break;
      case 'ping':
        this.sendJson({ t: 'pong' });
        break;
      case 'hb':
        this.hbArmed = true;
        break;
      // The other device paused or resumed the transfer (the ⏸ button on its card)
      case 'pause':
        this.setPaused(msg.on === 1, true);
        break;
      // A status for 24 hours from a paired device (status.js)
      case 'st-put':
      case 'st-del':
      case 'st-seen':
        if (this.pairSecret && !IS_TV) loadStatus().then(() => window.Status.onMsg(this, msg)).catch(() => {});
        break;
      // Share a folder / Browse files (browse.js)
      case 'fs-ls':
      case 'fs-get':
      case 'fs-dir':
      case 'fs-no':
        loadBrowse().then(() => window.Browse.onMsg(this, msg)).catch(() => {});
        break;
      // Sync a folder between two computers (sync.js)
      case 'sy-ls':
      case 'sy-list':
      case 'sy-get':
      case 'sy-done':
      case 'sy-poke':
      case 'sy-no':
      case 'sy-busy':
        loadSync().then(() => window.Sync.onMsg(this, msg)).catch(() => {});
        break;
      // Safety code (safety.js): the other device asks to show the code here too
      case 'sf-show':
        loadSafety().then(() => window.Safety.onMsg(this, msg)).catch(() => {});
        break;
      // Shared whiteboard (board.js)
      case 'wb':
        if (typeof msg.a === 'string') loadBoard().then(() => window.Board.onMsg(this, msg)).catch(() => {});
        break;
      // Photo backup that skips repeats (pbackup.js)
      case 'bk-check':
      case 'bk-need':
      case 'bk-no':
      case 'bk-hi':
      case 'bk-state':
        loadPBackup().then(() => window.PhotoBackup.onMsg(this, msg)).catch(() => {});
        break;
      case 'pong':
        if (this.pongWaiter) this.pongWaiter();
        break;
      case 'speed':
      case 'speed-ready':
      case 'speed-busy':
      case 'speed-end':
      case 'speed-result':
        this.onSpeed(msg);
        break;
      case 'request': {
        // The sender continues the transfer this device is still receiving (it paused, and we didn't hear): keep
        // what arrived and take the rest
        if (this.busy && this.incoming?.xid && this.incoming.xid === msg.xid) this.abort('', false, true, '', true);
        if (this.busy || !Array.isArray(msg.files)) { this.sendJson({ t: 'decline' }); break; }
        msg.files = msg.files.map((f) => ({
          name: safePath(f.name), size: Math.max(0, Number(f.size) || 0), mime: String(f.mime || ''),
          fp: /^[0-9a-f]{32}$/.test(f.fp) ? f.fp : null,
        }));
        // Small pictures of its photos for "Accept files?" (see requestThumbs): JPEG data only, a few KB each
        if (Array.isArray(msg.thumbs)) {
          for (const th of msg.thumbs.slice(0, THUMB_MAX)) {
            const i = Number(th && th.i);
            if (Number.isInteger(i) && msg.files[i] && typeof th.d === 'string' && th.d.length < 16000 && /^data:image\/jpeg;base64,[A-Za-z0-9+/]+={0,2}$/.test(th.d)) msg.files[i].thumb = th.d;
          }
        }
        const xid = /^[0-9a-f]{32}$/.test(msg.xid) ? msg.xid : null;
        // The rest of a transfer this device already accepted, after the connection dropped: no need to ask again
        const resuming = Interrupted.take(xid);
        // Files for a synced folder this computer asked for (sync.js): saved into the folder, not shown
        const syncWant = !resuming && window.Sync?.wanted(this.info.id, msg.want) ? msg.want : null;
        // The video or song of Watch together that this device agreed to (watch.js): shown in the player, not saved
        const watchWant = !resuming && window.Watch?.wanted(this.info.id, msg.want, msg.files) ? msg.want : null;
        (async () => {
          // Files this device asked for itself (Browse files): no need to ask again
          // Photos this computer said it doesn't have yet (Photo backup): saved into the backup folder
          const backup = (!resuming && window.PhotoBackup?.wanted(this.info.id, msg.want, msg.files)) || null;
          const asked = !resuming && (!!syncWant || !!watchWant || !!backup || !!window.Browse?.wanted(this.info.id, msg.want));
          const auto = resuming || asked || (await autoAcceptFrom(this.info.id, msg.proofs));
          if (resuming) toast(t('Continuing the transfer from {name}', { name: this.info.name }));
          else if (auto && !syncWant && !watchWant) toast(t('Receiving from {name} (auto-accept)', { name: this.info.name }));
          // A TV with a PIN takes files only from phones that paired with the PIN
          // Files this device already has (same name and size in Received files): skipped if asked (see Dups)
          const dups = resuming || asked || IS_TV ? [] : Dups.find(msg.files);
          // On mobile data, big files are asked about even from a device that is auto-accepted (see MobileData)
          const mobileBig = !resuming && !asked && MobileData.asks(msg.files);
          const ok = (auto && !mobileBig) || (IS_TV && tvPin() ? (toast(t('{name} is not paired with this TV. Scan the QR code and type the PIN first.', { name: this.info.name }), 6000), false) : await askAccept(this, msg.files, dups));
          if (!ok) return this.sendJson({ t: 'decline' });
          const skipDups = dups.length && (typeof this.acceptSkip === 'boolean' ? this.acceptSkip : Dups.on()) ? dups : [];
          this.acceptSkip = null;
          // Files taken off in "Accept files?" (tick boxes): skipped the same way, nothing of them is sent
          const notPicked = (Array.isArray(this.acceptPick) ? this.acceptPick : []).filter((i) => Number.isInteger(i) && msg.files[i] && !skipDups.includes(i));
          this.acceptPick = null;
          if (notPicked.length) wsSend({ type: 'stat', kind: 'pickfiles' });
          // Big transfers: is there room for it? (The browser's own estimate; it errs on the low side.)
          const need = msg.files.reduce((s, f) => s + f.size, 0);
          if (need >= BIG_MIN) {
            if (Store.kind === 'memory') toast(t('This browser keeps received files in memory, so a transfer this big may not fit. Chrome, Edge or Firefox store it on disk.'), 8000);
            const est = await navigator.storage?.estimate?.().catch(() => null);
            if (est && est.quota && est.quota - (est.usage || 0) < need) {
              toast(t('Not enough free space for this transfer ({free} free). Free up some space and ask for it again.', { free: formatSize(Math.max(0, est.quota - (est.usage || 0))) }), 8000);
              return this.sendJson({ t: 'decline', why: 'space' });
            }
          }
          if (!window.More) await loadMore().catch(() => {});
          // Files we already have all or part of from an interrupted transfer: ask only for the rest (once what
          // was being saved when it stopped is saved)
          const resume = {};
          const have = {};
          await Store.ready; // a page that just opened (thrown away while its screen was off) may still be starting it
          await Store.settled;
          if (Store.kind !== 'memory') {
            for (const [i, f] of msg.files.entries()) {
              const p = Partials.find(f.fp);
              if (!p || p.size !== f.size) continue;
              const got = await Store.size(p.id);
              if (got > 0 && got <= f.size) { resume[i] = { id: p.id, got }; have[i] = got; }
            }
          }
          // A file it already has: the sender is told it has all of it, so only its name goes by (nothing is saved)
          for (const i of skipDups.concat(notPicked)) { resume[i] = { got: msg.files[i].size, dup: true }; have[i] = msg.files[i].size; }
          if (skipDups.length) toast(t('Skipped {n} file(s) you already have', { n: skipDups.length }), 5000);
          const total = msg.files.reduce((s, f) => s + f.size, 0);
          const skipped = Object.values(have).reduce((s, n) => s + n, 0);
          if (skipped) console.info(`Continuing a transfer from ${this.info.name}: ${formatSize(skipped)} already here`);
          // chain: every storage step of this transfer runs in order (creating files, writing chunks, closing)
          this.incoming = { total, count: msg.files.length, index: 0, files: [], current: null, chain: Promise.resolve(), req: msg.files, resume, xid, backup, sync: syncWant, watch: watchWant, present: msg.present === 1 };
          this.check = xid ? { xid, sums: {}, files: null } : null;
          // Noted at once, not only when it breaks: if this page is thrown away (a phone's screen turned off), the
          // sender can still continue it here after a reload
          if (xid) Interrupted.add(xid, this.info.name);
          this.busy = true;
          this.setStatus(this.relayed ? 'Receiving via server…' : 'Receiving…');
          this.startProgress(total, false);
          this.prog.done = skipped;
          this.prog.samples = [[performance.now(), skipped]];
          // (files skipped as already here aren't a continued transfer: their own message was shown)
          if (skipped && !resuming && Object.values(resume).some((r) => r.got && !r.dup)) toast(t('Continuing where the last transfer stopped'));
          // seg: this device checks big files piece by piece (big-file mode), with pieces of this size
          this.sendJson({ t: 'accept', have, ...(window.More ? { seg: BIG_SEG } : {}) });
        })().catch((err) => console.warn('Request failed', err));
        if (syncWant || watchWant) break;
        chime();
        notify(t('{name} wants to send you files', { name: this.info.name }), msg.files.slice(0, 10).map((f) => f.name).join(', '));
        break;
      }
      case 'progress':
        if (this.prog && this.prog.sending) this.prog.acked = Number(msg.got) || 0;
        break;
      case 'sum':
        if (this.check && msg.xid === this.check.xid && Number.isInteger(msg.i)) {
          this.check.sums[msg.i] = Number(msg.crc) >>> 0;
          this.checkIntact();
        }
        break;
      case 'accept':
        this.acceptHave = msg.have && typeof msg.have === 'object' ? msg.have : null;
        // Big-file mode: the receiver's piece size (older versions send none: then no piece checks)
        this.acceptSeg = Number.isInteger(msg.seg) && msg.seg >= 256 * 1024 && msg.seg <= 64 * 1024 * 1024 && msg.seg % 65536 === 0 ? msg.seg : 0;
      // falls through
      case 'decline':
        if (msg.t === 'decline') this.declineWhy = msg.why === 'space' ? 'space' : '';
      case 'received':
        if (this.acceptWaiter) this.acceptWaiter(msg.t !== 'decline');
        break;
      case 'seg':
        this.onSeg(msg);
        break;
      case 'redo':
        // Receiver: a piece didn't match its check; send it again from its start
        if (this.sending && this.job?.segSize && Number.isInteger(msg.n) && Number.isInteger(msg.file) && Number(msg.offset) >= 0) {
          this.resumePoint = { file: msg.file, offset: Number(msg.offset), header: true, redo: msg.n };
          this.sendGen++;
          if (this.resumeWaiter) this.resumeWaiter('resume');
        }
        break;
      case 'file': {
        const inc = this.incoming;
        if (!inc) return;
        // Waiting for a piece to be sent again: everything up to its new start is from before and is skipped
        if (inc.discard) {
          const c = inc.current;
          if (msg.redo !== inc.discard || !c) return;
          inc.discard = 0;
          if ((Number(msg.offset) || 0) !== c.got) return this.abort('Could not continue the interrupted transfer');
          return;
        }
        const i = inc.index++;
        if (inc.count > 1) {
          this.setStatus(t(this.relayed ? 'Receiving via server {i} of {n}…' : 'Receiving {i} of {n}…', { i: inc.index, n: inc.count }));
        }
        const prev = inc.resume?.[i];
        const c = { name: safePath(msg.name), size: Math.max(0, Number(msg.size) || 0), mime: String(msg.mime || ''), chunks: [], got: prev ? prev.got : 0, sink: null };
        // The sender must continue exactly where our saved part ends
        if ((Number(msg.offset) || 0) !== c.got) return this.abort('Could not continue the interrupted transfer');
        // Big-file mode: pieces are held here until their check matches (see onSeg)
        if (msg.seg === BIG_SEG && window.More) Object.assign(c, { seg: BIG_SEG, segStart: c.got, segBuf: [], segCrc: 0xffffffff, segAll: c.got % BIG_SEG === 0, redos: 0 });
        inc.current = c;
        const fp = inc.req?.[i]?.fp;
        if (prev?.dup) c.dup = true; // skipped: this device already has it
        else this.queueStore(async () => {
          c.sink = await Store.create(prev?.id);
          if (c.sink && fp) Partials.add({ fp, id: c.sink.id, size: c.size });
        });
        if (c.got >= c.size) this.finishFile();
        break;
      }
      case 'done': {
        const inc = this.incoming;
        if (!inc || inc.discard) return;
        this.setStatus('Saving…');
        // Finish writing everything to storage first
        inc.chain.then(async () => {
          if (this.incoming !== inc) return;
          this.sendJson({ t: 'received' });
          this.receivedAt = Date.now(); // (if this 'received' gets lost with the direct link, see resumeAsk)
          Partials.forget(inc.files.map((f) => f.id).filter(Boolean));
          if (inc.xid) Interrupted.take(inc.xid);
          if (inc.sync) {
            // Into the synced folder (sync.js), not into History
            window.Sync.received(this, inc.files, inc.sync).catch((err) => console.warn('Folder sync', err));
            if (this.check?.xid === inc.xid) this.check = null;
          } else if (inc.watch && window.Watch) {
            // Watch together (watch.js): straight into the player
            window.Watch.received(this, inc.files, inc.watch);
            if (this.check?.xid === inc.xid) this.check = null;
          } else {
            // Photo backup: written into the backup folder; only what couldn't be is shown like any received file.
            // The browser's own copies go once the intact check has read them.
            let shown = inc.files.filter((f) => !f.dup);
            if (inc.backup && window.PhotoBackup) {
              shown = await window.PhotoBackup.store(this, inc.files, inc.backup).catch(() => inc.files);
              const done = inc.files.filter((f) => !shown.includes(f));
              setTimeout(() => done.forEach((f) => f.id && Store.remove(f.id)), 60000);
            }
            if (this.incoming !== inc) return;
            // Save to a folder (savefolder.js): written into the folder chosen in Settings, sorted by type if asked
            const saved = shown.length && !inc.present && SaveFolder.on() ? await SaveFolder.save(this, shown).catch(() => null) : null;
            if (this.incoming !== inc) return;
            if (shown.length) {
              // Slides sent from a phone's remote (remote.js): shown as slides at once
              if (inc.present && shown.some((f) => ['pdf', 'image'].includes(previewKind(f)))) loadRemote().then(() => window.Remote.present(shown, this), () => showReceived(this, shown));
              else if (saved && saved.all) messageSound(this);
              else if (!chatShowing(this)) showReceived(this, shown);
              else messageSound(this);
              shown.forEach((f) => History.add(f, this.info.name, this.pairSecret));
            }
            if (this.check && this.check.xid === inc.xid) this.verifyFiles(this.check, inc.files);
          }
          this.incoming = null;
          this.busy = false;
          this.setStatus('');
          this.endProgress(true);
        });
        break;
      }
    }
  }
  onChunk(buf) {
    if (this.speedRx) return this.speedChunk(buf);
    const inc = this.incoming;
    if (!inc || !inc.current || inc.discard) return;
    const c = inc.current;
    if (c.seg) {
      // Big-file mode: held until the piece's check arrives
      c.segBuf.push(buf);
      c.segCrc = More.crc32Update(c.segCrc, new Uint8Array(buf));
      c.got += buf.byteLength;
      this.addProgress(buf.byteLength);
      if (c.got - c.segStart > 2 * c.seg) this.abort('Transfer failed'); // a sender that never sends the checks
      return;
    }
    this.queueStore(async () => { if (c.sink) await c.sink.write(buf); else c.chunks.push(buf); });
    c.got += buf.byteLength;
    this.addProgress(buf.byteLength);
    if (inc.current.got >= inc.current.size) this.finishFile();
  }
  // Big-file mode: the sender's check of the piece that just ended. Matches: save it (and finish the file after its
  // last piece). Doesn't match: throw it away and ask for that piece again.
  onSeg(msg) {
    const inc = this.incoming;
    const c = inc?.current;
    if (!c || !c.seg || inc.discard) return;
    const ok = Number(msg.end) === c.got && (msg.crc === null ? (c.segAll = false, true) : (Number(msg.crc) >>> 0) === More.crc32Final(c.segCrc));
    if (!ok) {
      c.redos++;
      report('transfer', 'Big-file piece failed its check, sent again', { r: this.lastRoute || (this.useRelay ? 'relay' : this.routeKind), n: c.redos });
      if (c.redos > BIG_REDO_MAX) return this.abort(t('{file} did not arrive intact. Ask {name} to send it again.', { file: c.name, name: this.info.name }));
      if (this.prog) this.prog.done -= c.got - c.segStart;
      Object.assign(c, { got: c.segStart, segBuf: [], segCrc: 0xffffffff });
      inc.discard = (inc.redoN = (inc.redoN || 0) + 1);
      console.info(`A piece of ${c.name} at ${c.segStart} failed its check; asking for it again`);
      return this.sendJson({ t: 'redo', file: inc.index - 1, offset: c.segStart, n: inc.discard });
    }
    const bufs = c.segBuf;
    Object.assign(c, { segBuf: [], segCrc: 0xffffffff, segStart: c.got });
    this.queueStore(async () => { for (const b of bufs) { if (c.sink) await c.sink.write(b); else c.chunks.push(b); } });
    if (c.got >= c.size) this.finishFile();
  }
  finishFile() {
    const inc = this.incoming;
    const c = inc.current;
    inc.current = null;
    const entry = { name: c.name, size: c.size, mime: c.mime, blob: null, id: null, segOk: !!(c.seg && c.segAll) };
    inc.files.push(entry);
    // Skipped (already here): nothing to save or check
    if (c.dup) { entry.dup = true; entry.segOk = true; return; }
    this.queueStore(async () => {
      const type = c.mime || 'application/octet-stream';
      if (c.sink) {
        entry.id = c.sink.id;
        entry.blob = new Blob([await c.sink.finish()], { type }); // backed by disk, not memory
      } else {
        entry.blob = new Blob(c.chunks, { type });
        c.chunks = [];
      }
    });
  }
  // "File intact" check (see sendChecksums): work out each saved file's CRC-32, then compare with the sender's
  async verifyFiles(check, files) {
    check.files = files;
    try {
      await loadMore();
      for (const f of files) {
        if (this.check !== check) return;
        // Checked piece by piece already (big-file mode): no need to read it all again
        f.crc = f.segOk ? 0 : f.blob ? await More.crc32(f.blob) : null;
      }
    } catch (err) {
      console.info('Could not check the received files', err.message || err);
      return;
    }
    this.checkIntact();
    // An older sender sends no checksums: then there's nothing to compare, and no badge
    setTimeout(() => { if (this.check === check) this.check = null; }, 120000);
  }
  checkIntact() {
    const check = this.check;
    // A file checked piece by piece (big-file mode) needs no whole-file sum: it may have been lost when the transfer
    // switched to the server midway, and then the badge would never show
    if (!check || !check.files || check.files.some((f, i) => f.crc === undefined || (!f.segOk && !(i in check.sums)))) return;
    this.check = null;
    const bad = [];
    check.files.forEach((f, i) => {
      f.intact = f.segOk || f.crc === check.sums[i];
      if (!f.intact) bad.push(f);
      showIntact(f);
    });
    if (bad.length) {
      toast(t('{file} did not arrive intact. Ask {name} to send it again.', { file: bad[0].name, name: this.info.name }), 8000);
      report('transfer', 'Received file failed the intact check', { r: this.lastRoute || (this.useRelay ? 'relay' : this.routeKind), n: bad.length });
    }
  }

  // Run a storage step after the previous ones of this transfer; a failure (e.g. storage full) stops it
  queueStore(step) {
    const inc = this.incoming;
    if (!inc) return;
    inc.chain = inc.chain.then(() => (this.incoming === inc || inc.keep ? step() : undefined)).catch((err) => {
      if (this.incoming === inc) this.abort(t('Could not save the file') + ` (${err.message || err})`);
    });
  }

  // --- Clipboard sync (see onClip) ---
  async sendClip(text) {
    try {
      await this.connect();
      const proofs = await pairProofs(me.id, this.info.id);
      if (peers.get(this.info.id) === this) this.sendJson({ t: 'clip', text, proofs });
    } catch (err) {
      console.info(`Clipboard not sent to ${this.info.name}: ${err.message}`);
    }
  }
  // A copied picture (a screenshot): in pieces inside the chat connection, with the pairing proof like text
  async sendClipImage(blob) {
    try {
      const proofs = await pairProofs(me.id, this.info.id);
      if (peers.get(this.info.id) === this) await this.sendBlobNote('clip', blob, { proofs });
    } catch (err) {
      console.info(`Clipboard picture not sent to ${this.info.name}: ${err.message}`);
    }
  }

  // --- Small files inside chat notes (voice messages, copied pictures) ---
  // {t:'bl', k, id, n, size, mime, …} then n × {t:'blp', id, i, d (base64)}: no request to accept, no progress
  // bar, they arrive like a message (see BlobIn). Big files still go the usual way.
  async sendBlobNote(kind, blob, meta = {}) {
    await this.connect();
    const id = meta.id || randomHex(8);
    const buf = new Uint8Array(await blob.arrayBuffer());
    const n = Math.max(1, Math.ceil(buf.length / BLOB_PART));
    this.sendJson({ ...meta, t: 'bl', k: kind, id, n, size: buf.length, mime: blob.type || '' });
    for (let i = 0; i < n; i++) {
      await this.waitForBuffer();
      if (peers.get(this.info.id) !== this) throw new Error('Connection lost');
      this.sendJson({ t: 'blp', id, i, d: bytesToB64(buf.subarray(i * BLOB_PART, (i + 1) * BLOB_PART)) });
    }
    return id;
  }
  // A voice message in the chat (voice.js records it). opts.g: the group chat it belongs to (group.js)
  async sendVoice(blob, ms, opts = {}) {
    const id = opts.id || randomHex(8);
    try {
      if (!opts.g) this.setStatus('Connecting…');
      const tx = typeof opts.tx === 'string' ? opts.tx.trim().slice(0, VOICE_TX_MAX) : '';
      await this.sendBlobNote('vm', blob, { id, ms: Math.round(ms), ...(opts.g ? { g: opts.g } : {}), ...(tx ? { tx } : {}) });
      if (opts.g) return true;
      this.setStatus('');
      await VoiceStore.put(id, blob); // this device's copy, to play it back in the chat
      Sent.add(this, { text: voiceLabel(ms), id, voice: { ms: Math.round(ms), mime: blob.type, ...(tx ? { tx } : {}) } }, 'ok');
      if (!chatShowing(this)) toast(t('Message sent to {name}', { name: this.info.name }));
      wsSend({ type: 'stat', kind: 'voice' });
      return true;
    } catch (err) {
      if (!opts.g) { this.setStatus(''); toast(t(err.message)); }
      return false;
    }
  }

  // --- Speed test ---
  // Measures what really arrives on the other device over the route a transfer would take now (direct, TURN or
  // the server), plus the round trip time. Resolves to { rate (bytes/s), ping (ms), route }.
  async speedTest() {
    if (this.busy) throw new Error('Transfer in progress…');
    this.busy = true;
    this.cancelled = false;
    const job = {};
    this.job = job;
    const gone = () => this.cancelled || this.job !== job;
    const answer = (name, ms) => new Promise((resolve, reject) => {
      const timer = setTimeout(() => { this[name] = null; reject(new Error('The other device did not answer')); }, ms);
      this[name] = (v) => { clearTimeout(timer); this[name] = null; resolve(v); };
    });
    try {
      this.setStatus('Connecting…');
      await this.connect();
      this.setStatus('Testing speed…');
      let ping = Infinity;
      for (let i = 0; i < 3; i++) {
        const at = performance.now();
        const pong = answer('pongWaiter', 5000);
        this.sendJson({ t: 'ping' });
        await pong;
        ping = Math.min(ping, performance.now() - at);
      }
      if (gone()) throw new Error('Transfer cancelled');
      const relay = this.relayed;
      const seconds = relay ? SPEED_RELAY_SECONDS : SPEED_SECONDS;
      const max = relay ? SPEED_RELAY_MAX_BYTES : SPEED_MAX_BYTES;
      const ready = answer('speedReady', 10000);
      this.sendJson({ t: 'speed' });
      const ok = await ready;
      if (gone()) throw new Error('Transfer cancelled');
      if (!ok) throw new Error('The other device is busy');
      // Random data, so nothing along the way can compress it
      const chunk = new Uint8Array(this.chunkSize);
      for (let i = 0; i < chunk.length; i += 65536) crypto.getRandomValues(chunk.subarray(i, i + 65536));
      const result = answer('speedResult', (seconds + 30) * 1000);
      const start = performance.now();
      let sent = 0;
      while (sent < max && performance.now() - start < seconds * 1000) {
        await this.waitForBuffer();
        if (gone()) throw new Error('Transfer cancelled');
        this.sendRaw(chunk.buffer);
        sent += chunk.length;
        this.setProgress((performance.now() - start) / (seconds * 1000));
      }
      this.sendJson({ t: 'speed-end' });
      this.setStatus('Finishing…');
      const r = await result;
      if (gone()) throw new Error('Transfer cancelled');
      const ms = Math.max(1, Number(r.ms) || 0);
      const route = this.relayed ? 'relay' : this.routeKind || 'internet';
      this.lastRoute = route;
      return { rate: ((Number(r.got) || 0) / ms) * 1000, ping: Math.round(ping), route };
    } finally {
      if (this.job === job) {
        this.job = null;
        this.speedReady = this.speedResult = this.pongWaiter = null;
        this.busy = false;
        this.setStatus('');
        this.setProgress(0);
        this.endProgress();
      }
    }
  }
  // Receiving side of the speed test (and the sender's answers)
  onSpeed(msg) {
    if (msg.t === 'speed-ready' || msg.t === 'speed-busy') return this.speedReady?.(msg.t === 'speed-ready');
    if (msg.t === 'speed-result') return this.speedResult?.(msg);
    if (msg.t === 'speed') {
      if (this.busy) return this.sendJson({ t: 'speed-busy' });
      this.busy = true;
      this.speedRx = { got: 0, first: 0, last: 0, firstSize: 0 };
      this.setStatus('Testing speed…');
      // The sender gone quiet: give up
      this.speedRxTimer = setTimeout(() => this.endSpeedTest(), 60000);
      return this.sendJson({ t: 'speed-ready' });
    }
    if (msg.t === 'speed-end' && this.speedRx) {
      const rx = this.speedRx;
      // Time from the first piece to the last, so the first one's size doesn't count
      this.sendJson({ t: 'speed-result', got: rx.got - rx.firstSize, ms: rx.last - rx.first });
      this.endSpeedTest();
      this.busy = false;
      this.setStatus('');
    }
  }
  speedChunk(buf) {
    const rx = this.speedRx;
    const now = performance.now();
    if (!rx.first) { rx.first = now; rx.firstSize = buf.byteLength; }
    rx.last = now;
    rx.got += buf.byteLength;
  }
  endSpeedTest() {
    if (!this.speedRx) return;
    clearTimeout(this.speedRxTimer);
    this.speedRx = null;
    if (!this.job) { this.busy = false; this.setStatus(''); }
  }

  // Another OmniBeam tab open in this same browser: say so, since it has the same device name
  markTab(el = this.el) {
    const device = el && $('.device', el);
    if (device && otherTabs.has(this.info.id)) device.textContent = `${this.info.device} · ${t('other tab in this browser')}`;
  }

  // Trusted / paired badge on the card
  markTrusted() {
    Presence.card(this);
    const pair = this.pairSecret && loadPaired().find((p) => p.secret === this.pairSecret);
    this.el.classList.toggle('trusted', !!pair?.trusted);
    this.el.classList.toggle('fav', !!pair?.fav);
    // A device met through a team room shows the team's name
    const teams = pair ? [] : Teams.shared(this.info).map((x) => x.name);
    // Found on the same Wi‑Fi, with no pairing or team: Nearby
    const nearby = !pair && !teams.length && !!this.info.sameNet;
    let tag = $('.tag', this.el);
    if (!pair && !teams.length && !nearby) { tag?.remove(); $('.pair-chip', this.el)?.remove(); const pb = $('.peer-actions [data-act=pair-near]', this.el); if (pb) pb.hidden = true; return; }
    if (!tag) {
      tag = document.createElement('span');
      tag.className = 'tag';
      ($('.presence', this.el) || $('.status', this.el)).before(tag);
    }
    tag.textContent = pair ? (pair.fav ? '★ ' : '') + (pair.trusted ? t('Trusted') : t('Paired')) : nearby ? t('Nearby') : teams.join(' · ');
    tag.classList.toggle('team-tag', !pair && !nearby);
    tag.classList.toggle('nearby-tag', nearby);
    if (nearby) tag.title = t('On the same Wi‑Fi as this device'); else tag.removeAttribute('title');
    // Nearby: a Pair button next to the tag (NearPair), so it is found on any network from now on
    let chip = $('.pair-chip', this.el);
    if (nearby && crypto.subtle) {
      if (!chip) {
        chip = document.createElement('button');
        chip.type = 'button';
        chip.className = 'pair-chip';
        chip.dataset.act = 'pair-near';
        tag.after(chip);
      }
      chip.textContent = '+ ' + t('Pair');
      chip.setAttribute('aria-label', t('Pair with {name}', { name: this.info.name }));
      chip.title = chip.getAttribute('aria-label');
    } else chip?.remove();
    const pb = $('.peer-actions [data-act=pair-near]', this.el);
    if (pb) pb.hidden = !(nearby && crypto.subtle);
  }

  destroy() {
    // The other device went away (page reloaded or closed, lost its connection) in the middle of a transfer
    if (this.asking) this.asking(false);
    if (this.busy) {
      // A screen that turned off (this one's, or the other device's) is not a problem
      const asleep = Date.now() - (this.asleepAt || 0) < RESUME_WINDOW;
      if (!screenWasOff() && !asleep) this.reportProblem('The other device went away during the transfer');
      this.abort(t(screenWasOff() ? PAUSED_SELF
        : asleep ? PAUSED_OTHER
        : this.sending
        ? 'Connection lost. The transfer continues by itself when {name} is back (keep this page open).'
        : 'Transfer interrupted. Send the same files again to continue where it stopped.', { name: this.info.name }), false, true, '', screenWasOff() || asleep);
    }
    this.endProgress();
    this.closePc();
    this.el.remove();
  }
}

// ---------- HEIC photos ----------
// iPhone photos are often HEIC, which Windows and Android browsers can't show. When sending to one of those
// from a browser that can read HEIC (Safari), send a JPG copy instead. Other browsers send the file as is.
const isHeic = (f) => /\.(heic|heif)$/i.test(f.name) || /^image\/hei[cf]/.test(f.type);
// The conversion itself is in more.js
async function convertHeic(files, receiverDevice) {
  if (/iOS|macOS/.test(receiverDevice) || !files.some(isHeic)) return files;
  await loadMore();
  return More.convertHeic(files, receiverDevice);
}

// ---------- Shrink photos and videos before sending (optional, see Settings) ----------
// "Original / Smaller" (Settings, the More… window and the chat view): Smaller scales big photos down to 2048 px
// on the longest side and saves them as JPG (quality 0.82), the right way up. GIFs, PNGs with transparent parts,
// photos already under 500 KB and HEIC photos this browser can't read are sent as they are. With "photos and
// videos", videos are also re-recorded at 720p (only where the browser can record MP4, e.g. Chrome, Edge, Safari:
// they play silently in the background for as long as the video lasts). Smaller results only: anything that
// wouldn't shrink by much is sent as it is. The originals on this device are never changed. Default: Original.
const SHRINK_KEY = 'omnibeam-shrink';
let shrinkMode = (() => { try { return localStorage.getItem(SHRINK_KEY) || 'off'; } catch { return 'off'; } })(); // off | photos | all | small
const SHRINK_MODES = ['off', 'photos', 'all', 'small'];
if (!SHRINK_MODES.includes(shrinkMode)) shrinkMode = 'off';
// One choice for every place that shows it; remembered on this device
function setShrink(mode) {
  shrinkMode = SHRINK_MODES.includes(mode) ? mode : 'off';
  try { localStorage.setItem(SHRINK_KEY, shrinkMode); } catch {}
  updateShrinkUi();
}
function updateShrinkUi() {
  for (const r of document.querySelectorAll('input[name=shrink]')) r.checked = r.value === shrinkMode;
  // The notes about what isn't shrunk only matter once smaller photos are chosen
  const notes = document.getElementById('shrink-notes');
  if (notes) notes.hidden = shrinkMode === 'off';
  for (const b of document.querySelectorAll('[data-shrink]')) b.setAttribute('aria-pressed', String((b.dataset.shrink === 'off') === (shrinkMode === 'off')));
}
window.addEventListener('storage', (e) => { if (e.key === SHRINK_KEY) { shrinkMode = SHRINK_MODES.includes(e.newValue) ? e.newValue : 'off'; updateShrinkUi(); } });
const VIDEO_TYPE = typeof MediaRecorder === 'undefined' || !HTMLCanvasElement.prototype.captureStream ? null
  : ['video/mp4;codecs=avc1.42E01F,mp4a.40.2', 'video/mp4;codecs=avc1,mp4a', 'video/mp4'].find((m) => { try { return MediaRecorder.isTypeSupported(m); } catch { return false; } }) || null;
// WebCodecs: videos can be made smaller much faster than they play (see shrinkVideoFast in more.js)
const FAST_VIDEO = typeof VideoEncoder === 'function' && typeof VideoDecoder === 'function' && typeof AudioEncoder === 'function';
// Photos that can be made smaller (not GIFs: they may move; PNGs only without transparent parts, checked in more.js)
const isPhoto = (f) => /^image\/(jpeg|webp|png|hei[cf])$/.test(f.type) || /\.(jpe?g|webp|png|heic|heif)$/i.test(f.name);
const isVideo = (f) => /^video\//.test(f.type) || /\.(mp4|mov|m4v|webm|mkv)$/i.test(f.name);
// The shrinking itself is in more.js
const wantShrink = (f) => isPhoto(f) || ((shrinkMode === 'all' || shrinkMode === 'small') && isVideo(f) && !!(VIDEO_TYPE || FAST_VIDEO));
async function shrinkFiles(files, peer, gone) {
  if (shrinkMode === 'off' || !files.some(wantShrink)) return files;
  await loadMore();
  return More.shrinkFiles(files, peer, gone);
}

// ---------- Received-file storage ----------
// Incoming files are written to disk as they arrive, so large transfers don't have to fit in the phone's
// memory and received files survive a reload. Uses the browser's private file storage (OPFS) where pages can
// write to it (Chrome, Edge, Firefox), otherwise IndexedDB (e.g. Safari on iPhone), otherwise memory.
const IDB_BATCH = 4 * 1024 * 1024; // IndexedDB: collect this much before each write
const OPFS_SEGMENT = 8 * 1024 * 1024; // OPFS: save to disk after this much of a file (a page thrown away loses less)
const Store = {
  kind: 'memory', // 'opfs' | 'idb' | 'memory'
  dir: null,
  db: null,
  ready: null,
  // Saves of interrupted transfers still running: a resume waits for them, so it starts exactly where they end
  settled: Promise.resolve(),
  settle(promise) {
    this.settled = Promise.all([this.settled, promise.catch(() => {})]);
  },
  init() {
    this.ready = (async () => {
      if (await this.initOpfs()) this.kind = 'opfs';
      else if (await this.initIdb()) this.kind = 'idb';
      if (this.kind !== 'memory') navigator.storage?.persist?.().catch(() => {});
      console.info(`Received files are stored in: ${this.kind}`);
    })();
    return this.ready;
  },
  async initOpfs() {
    try {
      if (!navigator.storage?.getDirectory) return false;
      const root = await navigator.storage.getDirectory();
      const dir = await root.getDirectoryHandle('received', { create: true });
      // Some browsers have the storage but can't write to it from a page: check once
      const probe = await dir.getFileHandle('.probe', { create: true });
      if (typeof probe.createWritable !== 'function') return false;
      const w = await probe.createWritable();
      await w.write(new Uint8Array([1]));
      await w.close();
      await dir.removeEntry('.probe');
      this.dir = dir;
      return true;
    } catch {
      return false;
    }
  },
  initIdb() {
    return new Promise((resolve) => {
      try {
        const req = indexedDB.open('omnibeam', 1);
        req.onupgradeneeded = () => req.result.createObjectStore('chunks'); // key: [fileId, seq] -> Blob
        req.onsuccess = () => { this.db = req.result; resolve(true); };
        req.onerror = () => resolve(false);
      } catch {
        resolve(false);
      }
    });
  },
  idb(mode, fn) {
    return new Promise((resolve, reject) => {
      const tx = this.db.transaction('chunks', mode);
      const result = fn(tx.objectStore('chunks'));
      tx.oncomplete = () => resolve(result && 'result' in result ? result.result : undefined);
      tx.onerror = tx.onabort = () => reject(tx.error || new Error('storage error'));
    });
  },
  idRange: (id) => IDBKeyRange.bound([id, 0], [id, Infinity]),
  // OPFS keeps a file as segments ("id", "id.1", "id.2"…), each saved to disk once full. A page that is closed
  // mid-transfer then still has everything up to the last full segment, so the transfer can continue later.
  segName: (id, n) => (n ? `${id}.${n}` : id),
  async segments(id) {
    const out = [];
    for (let n = 0; ; n++) {
      try { out.push(await (await this.dir.getFileHandle(this.segName(id, n))).getFile()); } catch { return out; }
    }
  },
  // Returns a sink { id, write(buf), save(), finish() -> Blob, discard() }, or null to keep the file in memory.
  // With an id, adds to that stored file (continuing an interrupted transfer).
  async create(existing) {
    await this.ready;
    const id = existing || `${Date.now()}-${randomSecret().slice(0, 12)}`;
    if (this.kind === 'opfs') {
      let n = existing ? (await this.segments(id)).length : 0;
      let w = null;
      let written = 0;
      // Saves the open segment and starts the next one on the next write
      const save = async () => {
        if (!w) return;
        const cur = w;
        w = null;
        await cur.close();
        n++;
      };
      return {
        id,
        write: async (buf) => {
          if (!w) {
            w = await (await this.dir.getFileHandle(this.segName(id, n), { create: true })).createWritable();
            written = 0;
          }
          await w.write(buf);
          written += buf.byteLength;
          if (written >= OPFS_SEGMENT) await save();
        },
        save,
        finish: async () => { await save(); return new Blob(await this.segments(id)); },
        discard: () => { w?.abort?.().catch(() => {}); w = null; Store.remove(id); },
      };
    }
    if (this.kind === 'idb') {
      let pending = [];
      let pendingBytes = 0;
      let seq = 0;
      if (existing) {
        const keys = await this.idb('readonly', (st) => st.getAllKeys(this.idRange(id)));
        seq = keys.length ? Math.max(...keys.map((k) => k[1])) + 1 : 0;
      }
      const flush = async () => {
        if (!pending.length) return;
        const blob = new Blob(pending);
        pending = [];
        pendingBytes = 0;
        const key = [id, seq++];
        await this.idb('readwrite', (st) => st.put(blob, key));
      };
      return {
        id,
        write: async (buf) => {
          pending.push(buf);
          pendingBytes += buf.byteLength;
          if (pendingBytes >= IDB_BATCH) await flush();
        },
        save: flush,
        finish: async () => { await flush(); return Store.get(id); },
        discard: () => { pending = []; Store.remove(id); },
      };
    }
    return null;
  },
  async get(id) {
    await this.ready;
    try {
      if (this.kind === 'opfs') {
        const parts = await this.segments(id);
        return parts.length ? (parts.length === 1 ? parts[0] : new Blob(parts)) : null;
      }
      if (this.kind === 'idb') {
        const parts = await this.idb('readonly', (st) => st.getAll(this.idRange(id)));
        return parts && parts.length ? new Blob(parts) : null;
      }
    } catch {}
    return null;
  },
  // Bytes saved so far for a file (0 if none)
  async size(id) {
    const blob = await this.get(id);
    return blob ? blob.size : 0;
  },
  async remove(id) {
    await this.ready;
    try {
      if (this.kind === 'opfs') {
        const n = (await this.segments(id)).length;
        for (let i = 0; i < Math.max(n, 1); i++) await this.dir.removeEntry(this.segName(id, i)).catch(() => {});
      }
      if (this.kind === 'idb') await this.idb('readwrite', (st) => st.delete(this.idRange(id)));
    } catch {}
  },
  async list() {
    await this.ready;
    const ids = new Set();
    try {
      if (this.kind === 'opfs') for await (const name of this.dir.keys()) ids.add(name.replace(/\.\d+$/, ''));
      if (this.kind === 'idb') (await this.idb('readonly', (st) => st.getAllKeys())).forEach((k) => ids.add(k[0]));
    } catch {}
    return [...ids];
  },
};

// ---------- Interrupted transfers ----------
// Files (or parts of files) received in a transfer that didn't finish: the sender's page was reloaded or
// closed, the connection dropped, or this page was reloaded. When the same files are sent again (from any
// device), only the missing part is sent. Files are recognised by a fingerprint of their name, size, date
// and first and last bytes. Kept for a day.
const PARTIALS_KEY = 'omnibeam-partials';
const Partials = {
  load() {
    try { return JSON.parse(localStorage.getItem(PARTIALS_KEY)) || []; } catch { return []; }
  },
  save(list) {
    try { localStorage.setItem(PARTIALS_KEY, JSON.stringify(list)); } catch {}
  },
  add(entry) {
    this.save([...this.load().filter((p) => p.fp !== entry.fp && p.id !== entry.id), { ...entry, at: Date.now() }]);
  },
  find: (fp) => (fp ? Partials.load().find((p) => p.fp === fp) : null),
  forget(ids) {
    const set = new Set(ids);
    this.save(this.load().filter((p) => !set.has(p.id)));
  },
  // Drop old ones and their data
  cleanup() {
    const dayAgo = Date.now() - 864e5;
    const list = this.load();
    list.filter((p) => !(p.at >= dayAgo)).forEach((p) => { if (!History.stored().some((f) => f.id === p.id)) Store.remove(p.id); });
    this.save(list.filter((p) => p.at >= dayAgo));
  },
};
// ---------- Transfers that continue by themselves ----------
// When the connection breaks mid-transfer (phone switches from Wi-Fi to mobile data, router restarts, the
// server restarts), each device gets a new id when it reconnects. The sender keeps the files (this page only)
// and, whenever a device shows up within RESUME_WINDOW, asks it with a tag made from the transfer's secret id
// (xid). Only the device that received part of that transfer knows the xid, so only it can answer with the right
// proof; the sender then sends the same files again and Partials makes that start where it stopped.
const RESUME_WINDOW = 30 * 60 * 1000;
const INTERRUPTED_KEY = 'omnibeam-interrupted';
// Receiver: xids of transfers it accepted that broke off
const Interrupted = {
  load() {
    try { return (JSON.parse(localStorage.getItem(INTERRUPTED_KEY)) || []).filter((e) => Date.now() - e.at < RESUME_WINDOW); } catch { return []; }
  },
  save(list) {
    try { localStorage.setItem(INTERRUPTED_KEY, JSON.stringify(list.slice(-20))); } catch {}
  },
  add(xid, name) {
    this.save([...this.load().filter((e) => e.xid !== xid), { xid, name, at: Date.now() }]);
  },
  // true (and forgotten) if xid is a transfer this device was receiving when it broke off
  take(xid) {
    const list = this.load();
    if (!xid || !list.some((e) => e.xid === xid)) return false;
    this.save(list.filter((e) => e.xid !== xid));
    return true;
  },
};
// Sender: xid -> { files, name, at, tries, acked, tag, nextAt, wait }
const AutoResume = {
  jobs: new Map(),
  timer: null,
  get size() { return this.jobs.size; },
  // acked: bytes the receiver had confirmed, so files that fully arrived aren't sent again to another device
  remember(peer, job, acked = 0) {
    const old = this.jobs.get(job.xid);
    // A transfer may pause many times (each time a phone's screen turns off): only breaks without progress since
    // the last one count towards giving up
    const tries = old && acked <= (old.acked || 0) ? old.tries + 1 : 1;
    if (tries > 5) {
      this.jobs.delete(job.xid);
      Outgoing.remove(job.xid);
      return;
    }
    let doneFiles = 0;
    for (let sum = 0; doneFiles < job.files.length && (sum += job.files[doneFiles].size) <= acked; doneFiles++);
    doneFiles = Math.max(old?.doneFiles || 0, Math.min(doneFiles, job.files.length - 1));
    const entry = { files: job.files, name: peer.info.name, at: Date.now(), tries, doneFiles, acked: Math.max(acked, old?.acked || 0),
      peerId: peer.info.id, secret: peer.pairSecret || old?.secret || null, handoff: old?.handoff, nextAt: Date.now() + 1000, wait: 1000,
      directFailedAt: Math.max(peer.directFailedAt || 0, old?.directFailedAt || 0) };
    this.jobs.set(job.xid, entry);
    sha256Hex(`omnibeam-resume:${job.xid}`).then((tag) => { entry.tag = tag; });
    if (!this.timer) this.timer = setInterval(() => this.tick(), 500);
    // Still gone after a few seconds: offer to send the rest to another paired device that's online
    setTimeout(() => Handoff.check(), HANDOFF_DELAY);
  },
  // Ask every device here now and then (after 1, 2, 4, 8… seconds, then every 30 s), not only devices that show up
  // anew: the receiver may be back with the same id (only its screen was off), or appear before the sender noticed
  // its old connection was gone
  tick() {
    const now = Date.now();
    // An iPhone page that is hidden stops any moment: it asks again when it's back (see wake)
    const later = freezesHidden && document.hidden;
    for (const [xid, e] of this.jobs) {
      if (now - e.at > RESUME_WINDOW) {
        this.jobs.delete(xid);
        Outgoing.remove(xid);
        continue;
      }
      if (now < e.nextAt || later) continue;
      e.wait = Math.min(e.wait * 2, 30000);
      e.nextAt = now + e.wait;
      for (const p of peers.values()) this.offerOne(p, xid, e).catch(() => {});
    }
    if (!this.jobs.size) { clearInterval(this.timer); this.timer = null; }
  },
  // This page is back (the screen was off): ask everyone again now, and soon after
  offerAll() {
    for (const e of this.jobs.values()) { e.wait = 1000; e.nextAt = 0; }
    this.tick();
  },
  // A device (re)appeared or says it's back: ask whether it's the one we were sending to
  async offer(peer) {
    if (freezesHidden && document.hidden) return;
    for (const [xid, e] of this.jobs) await this.offerOne(peer, xid, e);
  },
  async offerOne(peer, xid, e) {
    if (Date.now() - e.at > RESUME_WINDOW) return;
    e.tag = e.tag || (await sha256Hex(`omnibeam-resume:${xid}`));
    wsSend({ type: 'signal', to: peer.info.id, data: { resumeOffer: e.tag } });
  },
  // Receiver side of offer()
  held: new Map(), // offers that came while this iPhone page was hidden: answered when it's back (see wake)
  async onOffer(from, tag) {
    if (typeof tag !== 'string' || !/^[0-9a-f]{64}$/.test(tag)) return;
    // Not while an iPhone page is hidden: it would stop again any moment
    if (freezesHidden && document.hidden) { this.held.set(from, tag); return; }
    for (const { xid } of Interrupted.load()) {
      if ((await sha256Hex(`omnibeam-resume:${xid}`)) !== tag) continue;
      const peer = peers.get(from);
      // Still receiving it here (the sender paused, and we didn't hear): the request that follows takes over
      if (peer && !peer.busy) peer.showWaiting(t('Resuming…'), 20000);
      // The proof includes our id, so it can't be replayed by another device
      wsSend({ type: 'signal', to: from, data: { resumeYes: await sha256Hex(`omnibeam-resume-yes:${xid}:${me.id}`), tag } });
      return;
    }
  },
  async onYes(from, data) {
    const peer = peers.get(from);
    if (!peer || typeof data.resumeYes !== 'string') return;
    for (const [xid, e] of this.jobs) {
      if (e.tag !== data.tag || (await sha256Hex(`omnibeam-resume-yes:${xid}:${from}`)) !== data.resumeYes) continue;
      if (!this.jobs.has(xid)) return; // both answers raced
      this.jobs.delete(xid);
      Handoff.hide(xid);
      toast(t('Back online: continuing the transfer to {name}', { name: peer.info.name }));
      // It went through the server because a direct connection failed: start there again, without a new 8 s try
      if (Date.now() - e.directFailedAt < DIRECT_RETRY_AFTER && !peer.direct) {
        peer.directFailedAt = Math.max(peer.directFailedAt || 0, e.directFailedAt);
        peer.useRelay = true;
      }
      peer.sendFiles(e.files, { xid });
      return;
    }
  },
};

// ---------- A send cut off by a reload ----------
// A phone can throw away a page in the background (Safari often does, while the screen is off), and the files being
// sent go with it: a web page can't open them again by itself. So what is being sent is noted here; when the page is
// opened again it says what happened, and picking the same files continues where it stopped (the receiver kept
// what arrived, see Partials, and takes the rest without asking because the transfer's id is the same).
const OUTGOING_KEY = 'omnibeam-outgoing';
const Outgoing = {
  mine: new Set(), // xids this page has the files of
  load() {
    try {
      return (JSON.parse(localStorage.getItem(OUTGOING_KEY)) || []).filter((e) => /^[0-9a-f]{32}$/.test(e?.xid || '') && Date.now() - e.at < 2 * 3600e3);
    } catch { return []; }
  },
  save(list) {
    try { localStorage.setItem(OUTGOING_KEY, JSON.stringify(list.slice(-5))); } catch {}
  },
  async add(peer, xid, files, fps) {
    this.mine.add(xid);
    if (files.length > 500) return;
    const undated = await fingerprints(files, false);
    if (!this.mine.has(xid)) return; // already finished
    const entry = { xid, to: peer.info.name, pair: peer.pairSecret?.slice(0, 16), at: Date.now(), beat: Date.now(), tab: tabKey,
      files: files.map((f, i) => ({ name: pathOf(f), size: f.size, fp: fps[i], any: undated[i] })), n: files.length };
    this.save([...this.load().filter((e) => e.xid !== xid), entry]);
    // Now and then: this page is still alive and has the files (another tab must not offer to pick them again)
    if (!this.timer) {
      this.timer = setInterval(() => {
        if (!this.mine.size) { clearInterval(this.timer); this.timer = null; return; }
        this.save(this.load().map((e) => (this.mine.has(e.xid) ? { ...e, beat: Date.now() } : e)));
      }, 5000);
    }
  },
  remove(xid) {
    this.mine.delete(xid);
    if (this.load().some((e) => e.xid === xid)) this.save(this.load().filter((e) => e.xid !== xid));
  },
  // The screen turns off: if the page doesn't come back, it was because of that
  screenOff() {
    if (this.mine.size) this.save(this.load().map((e) => (this.mine.has(e.xid) ? { ...e, off: true, beat: Date.now() } : e)));
  },
  // Sends of an earlier copy of this page: this same tab reloaded, or one that nobody keeps alive any more
  orphans() {
    return this.load().filter((e) => !this.mine.has(e.xid) && (e.tab === tabKey || Date.now() - e.beat > 15000));
  },
  // The banner at the top of the list of devices, for the newest one
  show() {
    const e = this.orphans().pop();
    let el = $('#resume-banner');
    if (!e) {
      el?.remove();
      // Kept alive a moment ago: by another tab, or by this page's earlier copy just before it went. Look again later.
      const recent = this.load().filter((x) => !this.mine.has(x.xid)).map((x) => x.beat);
      if (recent.length) setTimeout(() => this.show(), Math.max(1000, 16000 - (Date.now() - Math.max(...recent))));
      return;
    }
    if (!el) {
      el = document.createElement('div');
      el.id = 'resume-banner';
      el.className = 'resume-banner';
      el.setAttribute('role', 'status');
      el.innerHTML = `<p></p><div class="row"><button type="button" class="btn small" data-act="repick">${t('Pick the files again')}</button>
        <button type="button" class="link-btn" data-act="dismiss">${t('Not now')}</button></div>`;
      peersEl.before(el);
    }
    const what = e.n > 1 ? `${e.files[0].name} (+${e.n - 1})` : e.files[0]?.name || '';
    $('p', el).textContent = t(e.off ? 'The transfer to {name} stopped when the screen turned off. Pick the same files again to continue where it stopped.'
      : 'The transfer to {name} stopped before it finished. Pick the same files again to continue where it stopped.', { name: e.to }) + (what ? ` (${what})` : '');
    $('[data-act=dismiss]', el).onclick = () => { this.remove(e.xid); this.show(); };
    $('[data-act=repick]', el).onclick = () => this.repick(e);
  },
  repick(e) {
    const peer = [...peers.values()].find((p) => e.pair && p.pairSecret?.startsWith(e.pair)) || [...peers.values()].find((p) => p.info.name === e.to);
    if (!peer) return toast(t('{name} is not online any more', { name: e.to }));
    peer.warmUp();
    fileInput.onchange = async () => {
      const files = [...fileInput.files];
      fileInput.value = '';
      if (!files.length) return;
      const fps = await fingerprints(files, false);
      // The same files (in any order): the same transfer, which the receiver continues without asking
      const order = e.files.map((f) => (f.any ? fps.indexOf(f.any) : -1));
      const same = files.length === e.n && e.files.length === e.n && order.every((i) => i >= 0) && new Set(order).size === order.length;
      this.remove(e.xid);
      this.show();
      if (peers.get(peer.info.id) !== peer) return toast(t('{name} is not online any more', { name: e.to }));
      peer.sendFiles(same ? order.map((i) => files[i]) : files, same ? { xid: e.xid, fps: e.files.map((f) => f.fp) } : {});
    };
    fileInput.click();
  },
};

// ---------- Card at the bottom: a question with a few buttons ----------
// Used for "send the rest to another device" (Handoff) and the rating / share ask after sends (AskAfterSend).
// Only one at a time; a newer one replaces an older one. buttons: [{ label, href?, primary?, onClick }]
const Nudge = {
  owner: null,
  show(owner, title, text, buttons, onClose) {
    const el = $('#nudge');
    this.owner = owner;
    this.onClose = onClose || null;
    $('#nudge-text').innerHTML = `<b>${escapeHtml(title)}</b>${text ? `<span>${escapeHtml(text)}</span>` : ''}`;
    const box = $('.nudge-btns', el);
    box.innerHTML = '';
    for (const b of buttons) {
      const btn = document.createElement(b.href ? 'a' : 'button');
      btn.className = b.link ? 'link-btn' : `btn small${b.primary ? '' : ' ghost'}${b.href ? ' btn-a' : ''}`;
      if (b.href) Object.assign(btn, { href: b.href, target: '_blank', rel: 'noopener' });
      else btn.type = 'button';
      btn.textContent = b.label;
      if (b.act) btn.dataset.act = b.act;
      btn.onclick = (e) => { if (b.onClick?.(e) !== false) this.hide(owner); };
      box.appendChild(btn);
    }
    $('.nudge-x', el).onclick = () => { this.onClose?.(); this.hide(owner); };
    el.hidden = false;
  },
  hide(owner) {
    if (owner && this.owner !== owner) return;
    $('#nudge').hidden = true;
    this.owner = null;
    this.onClose = null;
  },
};

// The device a send was going to went away in the middle (closed, out of battery, out of range). If it doesn't
// come back within a few seconds and another paired device is online, offer to send the rest of the files there.
// Files that fully arrived on the first device are left out; the one in the middle is sent from its start.
// If the first device comes back first, the transfer continues there by itself as before (AutoResume).
const HANDOFF_DELAY = 6000;
const Handoff = {
  candidates(e) {
    return [...peers.values()].filter((p) => p.pairSecret && p.info.id !== e.peerId && p.pairSecret !== e.secret);
  },
  check() {
    if (String(Nudge.owner).startsWith('handoff:')) return; // already asking about one
    for (const [xid, e] of AutoResume.jobs) {
      if (e.handoff || Date.now() - e.at < HANDOFF_DELAY - 500 || Date.now() - e.at > RESUME_WINDOW) continue;
      if (peers.has(e.peerId)) continue; // still here: AutoResume is on it
      const others = this.candidates(e).slice(0, 3);
      if (!others.length) continue;
      e.handoff = 'offered';
      const rest = e.files.slice(e.doneFiles);
      const restSize = rest.reduce((s, f) => s + f.size, 0);
      Nudge.show(`handoff:${xid}`,
        t('{name} went offline before the transfer finished', { name: e.name }),
        t('Send the rest ({n} file(s), {size}) to another of your devices? It also continues by itself if {name} comes back.', { n: rest.length, size: formatSize(restSize), name: e.name }),
        [...others.map((p, i) => ({ label: t('Send to {name}', { name: p.info.name }), primary: i === 0, onClick: () => this.go(xid, p) })),
          { label: t('Wait for {name}', { name: e.name }), link: true }]);
      return;
    }
  },
  go(xid, peer) {
    const e = AutoResume.jobs.get(xid);
    if (!e) return toast(t('That transfer already continued by itself'));
    if (peers.get(peer.info.id) !== peer) return toast(t('{name} is not online any more', { name: peer.info.name }));
    AutoResume.jobs.delete(xid);
    Outgoing.remove(xid);
    const rest = e.files.slice(e.doneFiles);
    toast(t('Sending the rest to {name}', { name: peer.info.name }));
    wsSend({ type: 'stat', kind: 'handoff' });
    peer.sendFiles(rest);
  },
  hide(xid) { Nudge.hide(`handoff:${xid}`); },
};

// After sends that went well, now and then ask for a rating (where there's a store page: the Windows app, or
// Chrome with the extension) or to tell a friend (a link that shows up as "friend" in the visitor sources).
// From the 3rd successful send, at most every 21 days, and never within 14 days of the "Worked well?" card
// under received files; off after "Not now" three times, or once they rated or shared.
const ASK_KEY = 'omnibeam-ask';
const FRIEND_URL = () => `${location.origin}${document.documentElement.lang && document.documentElement.lang !== 'en' ? `/${document.documentElement.lang}/` : '/'}?utm_source=friend`;
// Where this device can rate OmniBeam: { href, store: true for the Windows Store app } or null
function rateTarget() {
  const ua = navigator.userAgent;
  const standalone = matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
  const phone = isIOS || /Android/.test(ua);
  const chromium = /Chrome\//.test(ua) && !/OPR\/|SamsungBrowser/.test(ua);
  if (standalone && /Windows/.test(ua) && !phone) return { href: RATE_WINDOWS_WEB, store: true };
  if (extensionHere && chromium && !phone) return { href: RATE_CHROME, store: false };
  return null;
}
// Opens the review form in the Microsoft Store app; its web page if the Store doesn't open (focus never leaves here)
function openWindowsReview(e) {
  e?.preventDefault();
  let left = false;
  const away = () => { left = true; };
  window.addEventListener('blur', away, { once: true });
  location.href = RATE_WINDOWS_STORE;
  setTimeout(() => {
    window.removeEventListener('blur', away);
    if (!left && !document.hidden) window.open(RATE_WINDOWS_WEB, '_blank', 'noopener');
  }, 1500);
}
async function tellFriend() {
  const url = FRIEND_URL();
  const text = t('I send files between my phone and computer with OmniBeam. Free, nothing to install:');
  if (navigator.share && matchMedia('(pointer: coarse)').matches) navigator.share({ title: 'OmniBeam', text, url }).catch(() => {});
  else {
    try { await navigator.clipboard.writeText(`${text} ${url}`); toast(t('Link copied')); } catch { toast(url); }
  }
}
const AskAfterSend = {
  load() { try { return JSON.parse(localStorage.getItem(ASK_KEY) || '{}') || {}; } catch { return {}; } },
  save(st) { try { localStorage.setItem(ASK_KEY, JSON.stringify(st)); } catch {} },
  sent() {
    const st = this.load();
    st.n = (st.n || 0) + 1;
    this.save(st);
    let loopAt = 0;
    try { loopAt = (JSON.parse(localStorage.getItem(LOOP_KEY) || '{}') || {}).at || 0; } catch {}
    if (st.n < 3 || st.done || (st.no || 0) >= 3 || Date.now() - (st.at || 0) < 21 * 864e5 || Date.now() - loopAt < 14 * 864e5) return;
    // A moment after the "Sent" message, so it doesn't feel like part of it; not in the middle of something else
    setTimeout(() => {
      if (Nudge.owner || transferActive()) return; // next time
      const now = this.load();
      now.at = Date.now();
      this.save(now);
      this.show();
    }, 1500);
  },
  show() {
    const stat = (act) => wsSend({ type: 'stat', kind: 'ask', act });
    const done = () => { const st = this.load(); st.done = true; this.save(st); };
    const rate = rateTarget();
    const buttons = [];
    if (rate) {
      buttons.push({ label: t('Rate OmniBeam'), href: rate.href, primary: true, act: 'rate',
        onClick: (e) => { stat('rate'); done(); if (rate.store) openWindowsReview(e); } });
    }
    buttons.push({ label: t('Tell a friend'), primary: !rate, act: 'share', onClick: () => { stat('share'); done(); tellFriend(); } });
    buttons.push({ label: t('Not now'), link: true, act: 'no', onClick: () => { const st = this.load(); st.no = (st.no || 0) + 1; this.save(st); stat('no'); } });
    Nudge.show('ask', t('Sent! Glad it worked.'),
      rate ? t('OmniBeam is free and made by one person. A quick rating helps others find it.')
        : t('OmniBeam is free and made by one person. Telling a friend helps others find it.'),
      buttons, () => { const st = this.load(); st.no = (st.no || 0) + 1; this.save(st); stat('no'); });
    stat('shown');
  },
};

// Identifies a file across page reloads (the sender has to pick it again, so it's a new File object)
// dated: false leaves out the file's date, which changes when the same file is picked again on an iPhone (the photo
// picker makes a new copy each time): used to recognise files picked again after a reload (see Outgoing)
async function fingerprint(file, dated = true) {
  const enc = new TextEncoder();
  const parts = [enc.encode(`${pathOf(file)}|${file.size}|${dated ? file.lastModified || 0 : 'any'}|`)];
  if (file.size > 0) parts.push(await file.slice(0, 8192).arrayBuffer());
  if (file.size > 8192) parts.push(await file.slice(-8192).arrayBuffer());
  const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', await new Blob(parts).arrayBuffer()));
  return [...hash.slice(0, 16)].map((b) => b.toString(16).padStart(2, '0')).join('');
}
async function fingerprints(files, dated = true) {
  if (!crypto.subtle || files.length > 2000) return files.map(() => null);
  try {
    return await Promise.all(files.map((f) => fingerprint(f, dated)));
  } catch {
    return files.map(() => null);
  }
}

// ---------- Received-files history ----------
// Files received recently, so they can be saved again later. Files kept on disk survive a reload
// (for as long as Keep history says); files kept in memory only last until the page is closed.
const HISTORY_KEY = 'omnibeam-history';
// Keep history (Settings > Privacy): how long received files, messages, the Sent list and clipboard history stay
// on this device before they are deleted by themselves. 7 days unless changed. Pinned notes stay until unpinned.
const KEEP_KEY = 'omnibeam-keep';
const KEEP_TIMES = { '1h': 36e5, '1d': 864e5, '7d': 7 * 864e5, '30d': 30 * 864e5 };
const keepChoice = () => { try { const k = localStorage.getItem(KEEP_KEY); return k in KEEP_TIMES ? k : '7d'; } catch { return '7d'; } };
const keepMs = () => KEEP_TIMES[keepChoice()];
const keepCutoff = () => Date.now() - keepMs();
// "1 hour", "7 days"… for the notes in the History window and the chat view
const keepText = () => ({ '1h': t('1 hour'), '1d': t('1 day'), '7d': t('7 days'), '30d': t('30 days') })[keepChoice()];
const History = {
  items: [], // { id?, name, size, mime, from, at, blob? }
  onChange: null, // set while the history dialog is open
  stored() {
    try { return JSON.parse(localStorage.getItem(HISTORY_KEY)) || []; } catch { return []; }
  },
  // Re-read the list other tabs may have changed, keeping this tab's memory-only files and loaded blobs
  sync() {
    const blobs = new Map(this.items.filter((f) => f.id && f.blob).map((f) => [f.id, f.blob]));
    const stored = this.stored().filter((f) => f.id).map((f) => (blobs.has(f.id) ? { ...f, blob: blobs.get(f.id) } : f));
    this.items = [...this.items.filter((f) => !f.id), ...stored].sort((a, b) => b.at - a.at);
  },
  load() {
    this.items = this.stored();
    const cutoff = keepCutoff();
    const old = this.items.filter((f) => f.at < cutoff);
    old.forEach((f) => f.id && Store.remove(f.id));
    this.items = this.items.filter((f) => f.at >= cutoff && f.id);
    this.save();
    // Remove stored files the history no longer knows about (e.g. a transfer interrupted by closing the tab).
    // Only ones older than a day: newer ones may still be arriving in another tab. Ids start with the time.
    const dayAgo = Date.now() - 864e5;
    Partials.cleanup();
    Store.list().then((ids) => ids.forEach((id) => {
      if (parseInt(id, 10) < dayAgo && !this.stored().some((f) => f.id === id) && !Partials.load().some((p) => p.id === id)) Store.remove(id);
    }));
    this.updateButton();
  },
  save() {
    try { localStorage.setItem(HISTORY_KEY, JSON.stringify(this.items.filter((f) => f.id).map(({ blob, ...f }) => f))); } catch {}
  },
  // Delete what is older than Keep history allows, while the page stays open (memory-only files too)
  prune() {
    this.sync();
    const cutoff = keepCutoff();
    const old = this.items.filter((f) => f.at < cutoff);
    if (!old.length) return false;
    old.forEach((f) => f.id && Store.remove(f.id));
    this.items = this.items.filter((f) => f.at >= cutoff);
    this.save();
    this.updateButton();
    return true;
  },
  // pair: the pairing secret of the device it came from, if any (the chat view finds a device's files by it)
  add(file, from, pair) {
    this.sync();
    if (file.id) this.items = this.items.filter((f) => f.id !== file.id); // an interrupted file that has now arrived in full
    this.items.unshift({ id: file.id, name: file.name, size: file.size, mime: file.mime, from, at: Date.now(), blob: file.blob, ...(pair ? { pair: pair.slice(0, 16) } : {}) });
    if (pair) Archive.wake(pair);
    this.save();
    this.updateButton();
    chatChanged();
  },
  remove(item) {
    this.sync();
    this.items = this.items.filter((f) => f !== item && !(item.id && f.id === item.id));
    if (item.id) Store.remove(item.id);
    this.save();
    this.updateButton();
  },
  async blobOf(item) {
    if (item.blob) return item.blob;
    const file = item.id && (await Store.get(item.id));
    return file ? new Blob([file], { type: item.mime || 'application/octet-stream' }) : null;
  },
  updateButton() {
    const btn = $('#btn-history');
    if (btn) btn.classList.toggle('has-items', this.items.length + Messages.items.length > 0);
  },
};

// ---------- Received messages ----------
// The last messages received, kept on this device like received files (Keep history)
const MESSAGES_KEY = 'omnibeam-messages';
const MAX_MESSAGES = 100;
const Messages = {
  items: [], // { text, from, at }, newest first
  load() {
    try { this.items = JSON.parse(localStorage.getItem(MESSAGES_KEY)) || []; } catch { this.items = []; }
    const cutoff = keepCutoff();
    this.items = this.items.filter((m) => m && typeof m.text === 'string' && m.at >= cutoff);
  },
  save() {
    try { localStorage.setItem(MESSAGES_KEY, JSON.stringify(this.items)); } catch {}
    History.updateButton();
    chatChanged();
  },
  // extra.id: the sender's id of the message (for ticks and reactions); without one (older versions, the clipboard)
  // a local id, never sent back. extra.re: the message it answers.
  add(text, from, pair, extra = {}) {
    this.load();
    const id = extra.id || 'l' + randomHex(6);
    this.items.unshift({ text: text.slice(0, 20000), from, at: Date.now(), id, ...(extra.id ? {} : { loc: 1 }), ...(extra.re ? { re: extra.re } : {}), ...(extra.fwd ? { fwd: 1 } : {}), ...(extra.voice ? { voice: extra.voice } : {}), ...(extra.once ? { once: extra.once } : {}), ...(pair ? { pair: pair.slice(0, 16) } : {}) });
    this.items = this.items.slice(0, MAX_MESSAGES);
    this.save();
    if (pair && !extra.auto) Archive.wake(pair);
    History.onChange?.();
  },
  remove(m) {
    this.load();
    this.items = this.items.filter((x) => !(x.at === m.at && x.text === m.text));
    this.save();
  },
  // The sender changed a message it sent (chat.js: Edit): the new words, marked edited. Only a message from that
  // device (same pairing, or the same name without one), never one of another device with the same id.
  edit(id, text, from, pair) {
    this.load();
    const m = this.items.find((x) => x.id === id && !x.loc && (pair ? x.pair === pair.slice(0, 16) : x.from === from && !x.pair));
    if (!m || m.voice) return false;
    m.text = text.slice(0, 20000);
    m.ed = 1;
    this.save();
    return true;
  },
  // A view-once photo was opened here: its picture is deleted, the message says Opened
  onceSeen(id) {
    this.load();
    const m = this.items.find((x) => x.id === id && x.once);
    if (!m) return;
    m.once = { ...m.once, seen: Date.now() };
    this.save();
  },
  // The chat told the sender these were read: noted quietly (no new drawing of the chat)
  markSeen(ids) {
    this.load();
    for (const m of this.items) if (ids.includes(m.id)) m.rd = 1;
    try { localStorage.setItem(MESSAGES_KEY, JSON.stringify(this.items)); } catch {}
  },
  clear() {
    this.items = [];
    this.save();
  },
};

// ---------- Sent files ----------
// What this device sent recently (Keep history), for the Sent tab of the history: Send again, and the export.
// Kept here: the names and sizes, which device, when, and how it went (and the text of messages). The files
// themselves stay in this page's memory only; after the page is closed, Send again asks to choose them again.
const SENT_KEY = 'omnibeam-sent';
const MAX_SENT = 200;
const sentFiles = new Map(); // entry id -> the File objects (this page only)
// Copies of what was sent (up to 50 MB a send, 300 MB in all, the oldest go first), so Send again still works after
// the page is closed: kept in this browser only (IndexedDB omnibeam-sent), for as long as Keep history says, and
// deleted with their entry (Delete, Clear all). Not for files another device asked for (shared folder, photo backup).
const SentStore = {
  ONE: 50 * 1048576,
  ALL: 300 * 1048576,
  dbp: null,
  open() {
    if (!this.dbp) {
      this.dbp = new Promise((resolve, reject) => {
        if (!window.indexedDB) return reject(new Error('No IndexedDB'));
        const r = indexedDB.open('omnibeam-sent', 1);
        r.onupgradeneeded = () => r.result.createObjectStore('f');
        r.onsuccess = () => resolve(r.result);
        r.onerror = () => reject(r.error);
      });
      this.dbp.catch(() => {});
    }
    return this.dbp;
  },
  async run(mode, fn) {
    const db = await this.open();
    return new Promise((resolve, reject) => {
      const tx = db.transaction('f', mode);
      const req = fn(tx.objectStore('f'));
      tx.oncomplete = () => resolve(req?.result);
      tx.onerror = tx.onabort = () => reject(tx.error);
    });
  },
  // Room for this one: the oldest kept entries are let go first
  async put(entry, files) {
    if (!entry.bytes || entry.bytes > this.ONE) return;
    try {
      let total = entry.bytes;
      const drop = [];
      for (const e of Sent.items) {
        if (!e.kept || e.id === entry.id) continue;
        if (total + e.bytes > this.ALL) drop.push(e); else total += e.bytes;
      }
      const rec = files.map((f) => ({ name: f.name, path: pathOf(f), type: f.type, lm: f.lastModified, blob: f }));
      await this.run('readwrite', (st) => { for (const e of drop) st.delete(e.id); return st.put(rec, entry.id); });
      Sent.load();
      for (const e of Sent.items) { if (e.id === entry.id) e.kept = 1; if (drop.some((d) => d.id === e.id)) delete e.kept; }
      Sent.save();
    } catch {}
  },
  async get(id) {
    try {
      const rec = await this.run('readonly', (st) => st.get(id));
      if (!Array.isArray(rec) || !rec.length) return null;
      return rec.map((r) => {
        const f = new File([r.blob], r.name, { type: r.type || '', lastModified: r.lm || Date.now() });
        if (r.path && r.path !== r.name) f.relPath = r.path;
        return f;
      });
    } catch { return null; }
  },
  del(ids) { if (ids.length) this.run('readwrite', (st) => { ids.forEach((id) => st.delete(id)); }).catch(() => {}); },
  // Copies whose entry is gone (older than Keep history, deleted in another tab)
  async tidy() {
    try {
      const keys = await this.run('readonly', (st) => st.getAllKeys());
      const have = new Set(Sent.items.map((e) => e.id));
      this.del((keys || []).filter((k) => !have.has(k)));
    } catch {}
  },
};
// The files of a Sent entry: from this visit, or the copy kept on this device; null when they must be chosen again
async function sentFilesOf(e) {
  return sentFiles.get(e.id) || (e.kept ? await SentStore.get(e.id) : null);
}
const Sent = {
  items: [], // { id, at, to, device, pair?, files: [{ name, size }], n, bytes, result, xid?, text? }, newest first
  load() {
    try { this.items = JSON.parse(localStorage.getItem(SENT_KEY)) || []; } catch { this.items = []; }
    const cutoff = keepCutoff();
    this.items = this.items.filter((e) => e && e.id && e.at >= cutoff);
  },
  save() {
    try { localStorage.setItem(SENT_KEY, JSON.stringify(this.items.slice(0, MAX_SENT))); } catch {}
    History.onChange?.();
    chatChanged();
  },
  // files: the File objects sent, or { text } for a message. result: ok, declined, failed or cancelled.
  // xid: a transfer that continued by itself after a drop updates its first entry instead of adding one.
  // why: what went wrong, for a result of failed (shown under "Not finished")
  // keep: false for files another device asked for (no copy is kept for Send again)
  add(peer, files, result, xid, why, keep = true) {
    if (files.text === undefined) peer.lastSendResult = result; // for Auto-send a folder
    this.load();
    const old = xid && this.items.find((e) => e.xid === xid);
    if (old) {
      old.result = result;
      if (why) old.why = String(why).slice(0, 200); else delete old.why;
      old.at = Date.now();
      this.save();
      return;
    }
    const entry = { id: randomHex(8), at: Date.now(), to: peer.info.name, device: peer.info.device, result };
    if (why) entry.why = String(why).slice(0, 200);
    if (peer.pairSecret) entry.pair = peer.pairSecret.slice(0, 16);
    if (files.text !== undefined) {
      entry.text = String(files.text).slice(0, 5000);
      if (files.id) entry.id = files.id;
      if (files.re) entry.re = files.re;
      if (files.fwd) entry.fwd = 1;
      if (files.voice) entry.voice = files.voice;
      if (files.once) entry.once = files.once;
    } else {
      entry.files = files.slice(0, 50).map((f) => ({ name: pathOf(f), size: f.size }));
      entry.n = files.length;
      entry.bytes = files.reduce((s, f) => s + f.size, 0);
      if (xid) entry.xid = xid;
      sentFiles.set(entry.id, files);
    }
    this.items.unshift(entry);
    this.save();
    if (keep && entry.files && window.indexedDB) SentStore.put(entry, files);
  },
  // A message this device sent, changed afterwards (chat.js: Edit)
  edit(id, text) {
    this.load();
    const e = this.items.find((x) => x.id === id && x.text !== undefined);
    if (!e) return;
    e.text = String(text).slice(0, 5000);
    e.ed = 1;
    this.save();
  },
  remove(id) {
    this.load();
    this.items = this.items.filter((e) => e.id !== id);
    sentFiles.delete(id);
    SentStore.del([id]);
    this.save();
  },
  // The other device opened a view-once photo this device sent
  onceOpened(id, pair, name) {
    this.load();
    const e = this.items.find((x) => x.id === id && x.once && (pair ? x.pair === pair.slice(0, 16) : x.to === name));
    if (!e || e.once.seen) return;
    e.once = { ...e.once, seen: Date.now() };
    this.save();
  },
  // The ticks of sent messages: st 'd' arrived, 'r' read (never back from read to arrived)
  mark(ids, st) {
    this.load();
    let changed = false;
    for (const e of this.items) {
      if (e.text === undefined || !ids.includes(e.id) || e.st === 'r' || e.st === st) continue;
      e.st = st;
      changed = true;
    }
    if (changed) this.save();
  },
  clear() {
    SentStore.del(this.items.filter((e) => e.kept).map((e) => e.id));
    this.items = [];
    sentFiles.clear();
    this.save();
  },
};
setTimeout(() => { try { if (window.indexedDB && localStorage.getItem(SENT_KEY)) { Sent.load(); SentStore.tidy(); } } catch {} }, 8000);
window.addEventListener('storage', (e) => { if (e.key === SENT_KEY) History.onChange?.(); });

// ---------- Reactions to chat messages: { message id: { me: '❤️', them: '👍' } }, on this device ----------
const REACT_KEY = 'omnibeam-reactions';
const Reactions = {
  all() { try { return JSON.parse(localStorage.getItem(REACT_KEY)) || {}; } catch { return {}; } },
  of(id) { return (id && this.all()[id]) || null; },
  set(id, side, emoji) {
    const all = this.all();
    const r = all[id] || {};
    if (emoji) r[side] = emoji; else delete r[side];
    if (r.me || r.them) all[id] = r; else delete all[id];
    // Only the newest 500 messages keep their reactions
    const keys = Object.keys(all);
    for (const k of keys.slice(0, Math.max(0, keys.length - 500))) delete all[k];
    try { localStorage.setItem(REACT_KEY, JSON.stringify(all)); } catch {}
    chatChanged();
  },
};
// A small chat note to a device (ticks, typing): only over a connection that is already open, never opening one
// Live location in a chat (chat.js: Share location): the newest place of each live share, by its id, kept on this
// device for a day. { lat, lon, acc, at, until, end, mine }
const LiveLoc = {
  KEY: 'omnibeam-liveloc',
  all() { try { return JSON.parse(localStorage.getItem(this.KEY) || '{}') || {}; } catch { return {}; } },
  get(id) { return this.all()[id] || null; },
  set(id, v) {
    const all = this.all();
    all[id] = { ...(all[id] || {}), ...v, at: v.at || (all[id] || {}).at || Date.now() };
    const now = Date.now();
    for (const [k, x] of Object.entries(all)) if (now - (x.at || 0) > 86400000) delete all[k];
    try { localStorage.setItem(this.KEY, JSON.stringify(all)); } catch {}
  },
};
// Polls in a chat (chatplus.js): the votes of each poll, by the poll message's id: { me, by: { who: option }, at },
// kept on this device for the newest 300 polls. who: 'them' in a chat with one device, the sender's name in a group.
const POLL_MAX = 6;
const Polls = {
  KEY: 'omnibeam-polls',
  all() { try { return JSON.parse(localStorage.getItem(this.KEY) || '{}') || {}; } catch { return {}; } },
  of(id) { const p = this.all()[id]; return p ? { me: p.me ?? -1, by: p.by || {} } : { me: -1, by: {} }; },
  set(id, who, v) {
    if (typeof id !== 'string' || !/^[0-9a-f]{4,24}$/.test(id)) return;
    const all = this.all();
    const p = all[id] || { me: -1, by: {} };
    p.by = p.by || {};
    const n = Number(v);
    const val = Number.isInteger(n) && n >= 0 && n < POLL_MAX ? n : -1;
    if (who === 'me') p.me = val;
    else if (val < 0) delete p.by[String(who).slice(0, 60)];
    else p.by[String(who).slice(0, 60)] = val;
    p.at = Date.now();
    all[id] = p;
    const keys = Object.keys(all).sort((a, b) => (all[b].at || 0) - (all[a].at || 0));
    for (const k of keys.slice(300)) delete all[k];
    try { localStorage.setItem(this.KEY, JSON.stringify(all)); } catch {}
  },
};
function chatTell(peer, obj) {
  try { if (peer && (peer.direct || peer.relayed)) { peer.sendJson(obj); return true; } } catch {}
  return false;
}

// ---------- Small files inside chat notes: voice messages and copied pictures (Peer.sendBlobNote) ----------
const BLOB_PART = 45000; // bytes per piece (60 KB of base64: one data channel message on every browser)
const BLOB_MAX = { vm: 6 * 1024 * 1024, clip: 12 * 1024 * 1024, once: 8 * 1024 * 1024, st: 3 * 1024 * 1024 };
function bytesToB64(u8) {
  let s = '';
  for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode.apply(null, u8.subarray(i, i + 0x8000));
  return btoa(s);
}
const BlobIn = {
  open: new Map(), // peer id + ':' + note id -> { peer, meta, parts, got, at }
  start(peer, msg) {
    const max = BLOB_MAX[msg.k];
    const id = typeof msg.id === 'string' && /^[0-9a-f]{8,24}$/.test(msg.id) ? msg.id : '';
    const size = Number(msg.size) || 0;
    const n = Number(msg.n) || 0;
    if (!max || !id || size <= 0 || size > max || n !== Math.max(1, Math.ceil(size / BLOB_PART))) return;
    // Pieces of notes that never finished (the connection dropped) are let go after two minutes
    for (const [k, v] of this.open) if (Date.now() - v.at > 120000) this.open.delete(k);
    if (this.open.size > 20) return;
    this.open.set(`${peer.info.id}:${id}`, { peer, meta: { ...msg, id, size, n }, parts: new Array(n), got: 0, at: Date.now() });
  },
  part(peer, msg) {
    const key = `${peer.info.id}:${msg.id}`;
    const e = this.open.get(key);
    const i = Number(msg.i);
    if (!e || !Number.isInteger(i) || i < 0 || i >= e.meta.n || e.parts[i] || typeof msg.d !== 'string') return;
    try { e.parts[i] = new Uint8Array(b64ToBuffer(msg.d)); } catch { this.open.delete(key); return; }
    e.got++;
    e.at = Date.now();
    if (e.got < e.meta.n) return;
    this.open.delete(key);
    const blob = new Blob(e.parts, { type: String(e.meta.mime || '').slice(0, 80) });
    if (blob.size !== e.meta.size) return;
    if (e.meta.k === 'vm') onVoice(peer, blob, e.meta).catch((err) => console.warn('Voice message', err));
    if (e.meta.k === 'clip') onClipImage(peer, blob, e.meta).catch((err) => console.warn('Clipboard picture', err));
    if (e.meta.k === 'once') onOncePhoto(peer, blob, e.meta).catch((err) => console.warn('View-once photo', err));
    if (e.meta.k === 'st' && !IS_TV) loadStatus().then(() => window.Status.onPhoto(peer, blob, e.meta)).catch((err) => console.warn('Status photo', err));
  },
};
// The text a voice message has wherever only text is shown (the history, notifications, a banner)
const voiceLabel = (ms) => `🎤 ${t('Voice note')} (${formatDuration((Number(ms) || 0) / 1000) || '0s'})`;
// The sound of voice messages, on this device (ids start with v, so the clean-up of received files leaves them)
const VoiceStore = {
  mem: new Map(),
  key: (id) => 'v' + id,
  async put(id, blob) {
    try {
      const sink = await Store.create(this.key(id));
      if (sink) {
        await sink.write(new Uint8Array(await blob.arrayBuffer()));
        await sink.finish();
        return;
      }
    } catch {}
    this.mem.set(id, blob);
  },
  async get(id, mime) {
    if (this.mem.has(id)) return this.mem.get(id);
    const b = await Store.get(this.key(id));
    return b ? new Blob([b], { type: mime || b.type || 'audio/webm' }) : null;
  },
  remove(id) { this.mem.delete(id); Store.remove(this.key(id)); },
  // Sounds no chat has any more (cleared, deleted, older than Keep history): removed a few seconds after opening
  async prune() {
    Messages.load();
    Sent.load();
    const keep = new Set([...Messages.items, ...Sent.items].filter((m) => m.voice || (m.once && !m.once.seen)).map((m) => this.key(m.id)));
    try { for (const g of Object.values(JSON.parse(localStorage.getItem('omnibeam-groups')) || {})) for (const m of g.items || []) if (m.voice) keep.add(this.key(m.id)); } catch { return; }
    for (const id of await Store.list()) if (/^v[0-9a-f]{8,24}$/.test(id) && !keep.has(id)) Store.remove(id);
  },
};
setTimeout(() => { if (!IS_TV) VoiceStore.prune().catch(() => {}); }, 8000);
// Voice message to text (voice.js): the words the sender's browser heard while recording, sent with the sound
const VOICE_TX_MAX = 3000;
async function onVoice(peer, blob, meta) {
  const ms = Math.max(0, Math.min(10 * 60000, Number(meta.ms) || 0));
  const tx = typeof meta.tx === 'string' ? meta.tx.replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, ' ').trim().slice(0, VOICE_TX_MAX) : '';
  const vx = tx ? { tx } : {};
  if (meta.g) { // a group chat's (group.js)
    if (typeof meta.g !== 'string' || !Groups.mine.has(meta.g) || !peer.groups?.has(meta.g)) return;
    if (Groups.items(meta.g).some((m) => m.id === meta.id)) return;
    await VoiceStore.put(meta.id, blob);
    return Groups.arrived(peer, meta.g, { id: meta.id, text: voiceLabel(ms), voice: { ms, mime: blob.type, ...vx } });
  }
  if (Messages.items.some((m) => m.id === meta.id && m.voice)) return;
  await VoiceStore.put(meta.id, blob);
  const label = voiceLabel(ms);
  Messages.add(label, peer.info.name, peer.pairSecret, { id: meta.id, voice: { ms, mime: blob.type, ...vx } });
  chatTell(peer, { t: 'ack', ids: [meta.id] });
  if (IS_TV) return;
  window.Chat?.typing?.(peer, false);
  messageSound(peer);
  if (!chatShowing(peer)) messageArrived(peer, label);
}

// View-once photo (2026-11-29, chat.js: ⋮ -> View-once photo): a picture that can be opened one time. It comes like a
// voice message (BlobIn), is kept on this device only until it is opened, and then deleted; the sender keeps no copy,
// only a line "View-once photo" that says Opened once the other device tells it ({t:'opened', id}).
const onceLabel = () => '📷 ' + t('View-once photo');
async function onOncePhoto(peer, blob, meta) {
  if (!/^image\/(jpeg|png|webp)$/.test(blob.type) || Messages.items.some((m) => m.id === meta.id)) return;
  await VoiceStore.put(meta.id, blob);
  const label = onceLabel();
  Messages.add(label, peer.info.name, peer.pairSecret, { id: meta.id, once: { mime: blob.type } });
  chatTell(peer, { t: 'ack', ids: [meta.id] });
  if (IS_TV) return;
  messageSound(peer);
  if (!chatShowing(peer)) messageArrived(peer, label);
}

// The thread of a chat key (chatKey below): { pair, name }
function keyWho(key) {
  if (key[0] === 'p') {
    const pair = key.slice(2);
    return { pair, name: loadPaired().find((p) => p.secret.startsWith(pair))?.name || '' };
  }
  return { pair: '', name: key.slice(2) };
}

// ---------- Disappearing messages: { chat key: ms } on this device ----------
// Set for one chat (the chat's ⋮ menu): its messages and files older than that are deleted from this device, now
// and every minute. Setting it tells the other device (if it is here), which sets the same time for its side.
const VANISH_KEY = 'omnibeam-vanish';
const VANISH_TIMES = [0, 3600000, 86400000, 7 * 86400000, 90 * 86400000];
const Vanish = {
  all() { try { return JSON.parse(localStorage.getItem(VANISH_KEY)) || {}; } catch { return {}; } },
  of(who) { return (who && this.all()[chatKey(who)]) || 0; },
  label(ms) {
    if (ms >= 86400000) return ms === 86400000 ? t('24 hours') : t('{n} days', { n: Math.round(ms / 86400000) });
    return t('1 hour');
  },
  // tell: also tell the other device (not when it was the other device that set it)
  set(who, ms, tell = true) {
    if (!who) return;
    ms = VANISH_TIMES.includes(ms) ? ms : 0;
    const all = this.all();
    if (ms) all[chatKey(who)] = ms; else delete all[chatKey(who)];
    try { localStorage.setItem(VANISH_KEY, JSON.stringify(all)); } catch {}
    if (tell) {
      const peer = who.peer && peers.get(who.peer.info.id) === who.peer ? who.peer : peerOfKey(chatKey(who));
      if (peer) peer.connect().then(() => peer.sendJson({ t: 'vanish', ms })).catch(() => {});
      if (ms) wsSend({ type: 'stat', kind: 'clean' });
    }
    this.sweep();
    chatChanged();
  },
  sweep() {
    const all = Object.entries(this.all());
    if (!all.length) return;
    const now = Date.now();
    Messages.load();
    Sent.load();
    let msgs = false, sent = false;
    for (const [key, ms] of all) {
      const who = keyWho(key);
      const old = (x, field) => x.at < now - ms && chatMine(who, x, field);
      const m = Messages.items.length;
      Messages.items = Messages.items.filter((x) => !old(x, 'from'));
      msgs ||= Messages.items.length !== m;
      const n = Sent.items.length;
      Sent.items = Sent.items.filter((x) => { const gone = old(x, 'to'); if (gone) { sentFiles.delete(x.id); if (x.kept) SentStore.del([x.id]); } return !gone; });
      sent ||= Sent.items.length !== n;
      for (const f of History.items.filter((x) => old(x, 'from'))) History.remove(f);
    }
    if (msgs) Messages.save();
    if (sent) Sent.save();
  },
};
setInterval(() => Vanish.sweep(), 60000);

// ---------- Send later: messages (and files, while this page stays open) sent at a chosen time ----------
// [{ id, key (chat key), text, at, n (files) }] on this device; the files themselves in laterFiles (this page only).
// At the time, the message goes to the device if it is here, or waits for a paired device like any message typed
// while it is offline. OmniBeam must be open on this device then.
const LATER_KEY = 'omnibeam-later';
const laterFiles = new Map();
const Later = {
  all() { try { return (JSON.parse(localStorage.getItem(LATER_KEY)) || []).filter((x) => x && x.id && x.key); } catch { return []; } },
  save(list) { try { localStorage.setItem(LATER_KEY, JSON.stringify(list.slice(0, 100))); } catch {} chatChanged(); },
  of(who) { const key = chatKey(who); return this.all().filter((x) => x.key === key && (x.text || laterFiles.has(x.id))).sort((a, b) => a.at - b.at); },
  add(who, at, text, files = []) {
    const id = randomHex(6);
    if (files.length) laterFiles.set(id, files);
    this.save([...this.all(), { id, key: chatKey(who), text: String(text || '').slice(0, 20000), at, ...(files.length ? { n: files.length } : {}) }]);
    this.arm();
    return id;
  },
  remove(id) { laterFiles.delete(id); this.save(this.all().filter((x) => x.id !== id)); },
  // Send it now (its time came, or Send now in the chat): false when the device can't be reached yet
  go(item) {
    const files = laterFiles.get(item.id) || [];
    if (!item.text && !files.length) { this.remove(item.id); return true; }
    const peer = peerOfKey(item.key);
    if (peer) {
      this.remove(item.id);
      if (files.length) peer.sendFiles(files).then(() => item.text && peer.sendText(item.text));
      else peer.sendText(item.text);
      return true;
    }
    const pairing = item.key[0] === 'p' && loadPaired().find((p) => p.secret.startsWith(item.key.slice(2)));
    if (!pairing) return false;
    this.remove(item.id);
    const w = waiting.get(pairing.secret);
    sendWhenOnline(pairing, [...(w ? w.files : []), ...files], [w?.text, item.text].filter(Boolean).join('\n\n'));
    return true;
  },
  timer: 0,
  arm() {
    clearTimeout(this.timer);
    const list = this.all();
    if (!list.length) return;
    const next = Math.min(...list.map((x) => x.at));
    this.timer = setTimeout(() => this.tick(), Math.max(1000, Math.min(next - Date.now(), 30000)));
  },
  tick() {
    for (const item of this.all()) {
      if (item.at > Date.now()) continue;
      // Files only stay while this page is open: after a reload a scheduled file can't go
      if (item.n && !laterFiles.has(item.id) && !item.text) { this.remove(item.id); continue; }
      this.go(item);
    }
    this.arm();
  },
};
window.addEventListener('storage', (e) => { if (e.key === LATER_KEY) { Later.arm(); chatChanged(); } else if (e.key === VANISH_KEY) chatChanged(); });

// ---------- Chat view: everything sent to and received from one device, in time order (chat.js) ----------
// Made from the history above (received files, received messages, the Sent list), nothing else is kept and nothing
// goes to the server. A paired device is found by its pairing (the first 16 characters of the secret, so its
// thread survives a new name); any other device by its name. The view itself is in chat.js, loaded when opened;
// here: which items belong to a device, and the unread count on its card (received since the chat was last open).
const CHAT_READ_KEY = 'omnibeam-chat-read';
// chatplus.js: polls, stickers and Export chat (2026-11-29), loaded with the chat (and the group chat)
const loadChat = () => Promise.all([loadScript('/chat.js?v=23'), loadScript('/chatplus.js?v=1'), loadScript('/chatmore.js?v=1')]).then(() => {});
// voice.js: recording and playing voice messages in a chat (loaded with the chat)
const loadVoice = () => loadScript('/voice.js?v=2');
// The chat with this device is open and on screen: its messages, files and requests show up there, not in windows
const chatShowing = (peer) => document.visibilityState === 'visible' && !!window.Chat?.showing?.(peer);
// { pair, name }: the thread of a Peer, or of a remembered pairing ({ secret, name })
function chatWho(x) {
  if (!x) return null;
  if (x.info) return { pair: x.pairSecret ? x.pairSecret.slice(0, 16) : '', name: x.info.name, peer: x };
  if (typeof x.pair === 'string' && !x.secret) return x; // already a thread (e.g. from the banner of a device that left)
  return { pair: x.secret ? x.secret.slice(0, 16) : '', name: x.name || '' };
}
const chatKey = (who) => (who.pair ? 'p:' + who.pair : 'n:' + who.name);
// An item of the history is this device's: same pairing, or (when it has none) the same name. A paired device's
// old items from before it was paired match its saved name too.
function chatMine(who, item, nameField) {
  if (item.pair) return !!who.pair && item.pair === who.pair;
  if (!who.pair) return item[nameField] === who.name;
  const saved = loadPaired().find((p) => p.secret.startsWith(who.pair));
  return item[nameField] === who.name || (!!saved && item[nameField] === saved.name);
}
function chatItems(who) {
  Messages.load();
  Sent.load();
  return [
    ...History.items.filter((f) => chatMine(who, f, 'from')).map((f) => ({ kind: 'file', dir: 'in', at: f.at, item: f })),
    ...Messages.items.filter((m) => chatMine(who, m, 'from')).map((m) => ({ kind: 'text', dir: 'in', at: m.at, item: m })),
    ...Sent.items.filter((e) => chatMine(who, e, 'to')).map((e) => ({ kind: e.text !== undefined ? 'text' : 'file', dir: 'out', at: e.at, item: e })),
  ].sort((a, b) => a.at - b.at);
}
function chatRead() {
  try { return JSON.parse(localStorage.getItem(CHAT_READ_KEY)) || {}; } catch { return {}; }
}
function markChatRead(who) {
  const read = chatRead();
  read[chatKey(who)] = Date.now();
  Unread.set(chatKey(who), false);
  // Keep the list short: only the 50 most recent threads
  const keep = Object.entries(read).sort((a, b) => b[1] - a[1]).slice(0, 50);
  try { localStorage.setItem(CHAT_READ_KEY, JSON.stringify(Object.fromEntries(keep))); } catch {}
  updateChatBadges();
}
function chatUnread(who) {
  const since = chatRead()[chatKey(who)] || 0;
  const recent = (m) => m.at > since && chatMine(who, m, 'from');
  return History.items.filter(recent).length + Messages.items.filter(recent).length;
}
// The small number on a device's card (and on the greyed card of a paired device that is offline)
function updateChatBadges() {
  if (typeof peers === 'undefined' || !peersEl) return;
  const paint = (el, who) => {
    if (!el || !who) return;
    const n = ChatLock.isHidden(chatKey(who)) && ChatLock.guards(chatKey(who)) ? 0 : chatUnread(who);
    const marked = !n && Unread.has(chatKey(who));
    let badge = el.querySelector(':scope > .chat-badge');
    if (!n && !marked) { badge?.remove(); return; }
    if (!badge) {
      badge = document.createElement('button');
      badge.type = 'button';
      badge.className = 'chat-badge';
      badge.dataset.act = 'chat';
      el.appendChild(badge);
    }
    badge.classList.toggle('marked', marked);
    badge.textContent = marked ? '' : n > 99 ? '99+' : String(n);
    badge.setAttribute('aria-label', marked ? t('Marked as unread: the chat with {name}', { name: who.name }) : t('{n} new in the chat with {name}', { n, name: who.name }));
    badge.title = badge.getAttribute('aria-label');
  };
  for (const p of peers.values()) paint(p.el, chatWho(p));
  Nicknames.paint();
  for (const el of peersEl.querySelectorAll('.peer.offline')) {
    const pair = loadPaired().find((x) => x.secret.startsWith(el.dataset.pair));
    if (pair) paint(el, chatWho(pair));
  }
}
let chatTimer = 0;
// Something was added to the history: the badges, and the chat view if it is open
// Is the other device's page really running? A sleeping laptop, or a phone with OmniBeam in the background, can still
// look online to the server for a long time. The chat asks it now and then (a small note through the server) and it
// answers within seconds; a phone that goes to the background says so itself ({away}). p.answering: true, false
// (no answer: asleep or in the background) or undefined (not asked yet).
const Presence = {
  waiting: new Map(), // probe id -> { from, done }
  ask(p, ms = 6000) {
    if (!p) return Promise.resolve(false);
    const id = randomHex(6);
    return new Promise((resolve) => {
      const done = (ok) => {
        clearTimeout(timer);
        this.waiting.delete(id);
        this.set(p, ok);
        resolve(ok);
      };
      const timer = setTimeout(() => done(false), ms);
      this.waiting.set(id, { from: p.info.id, done });
      wsSend({ type: 'signal', to: p.info.id, data: { probe: id } });
    });
  },
  ack(from, id) {
    const w = this.waiting.get(id);
    if (w && w.from === from) w.done(true);
  },
  set(p, on) {
    if (!p || p.answering === on) return;
    p.answering = on;
    this.card(p);
    chatChanged();
  },
  // On its card too: a green "Online now" or an amber "Not answering". Asked a moment after the card shows up.
  card(p) {
    if (!p?.el) return;
    let el = $('.presence', p.el);
    if (!el) {
      el = document.createElement('span');
      el.className = 'presence';
      $('.status', p.el).before(el);
    }
    const away = p.answering === false;
    el.classList.toggle('away', away);
    el.textContent = away ? t('Not answering') : t('Online now');
    if (!p.probed) {
      p.probed = true;
      setTimeout(() => { if (peers.get(p.info.id) === p && !document.hidden) this.ask(p); }, 1500);
    }
  },
};
// Every device on the screen is asked again every 30 s while this page is in front (not during a transfer: its
// progress says enough)
setInterval(() => {
  if (document.hidden) return;
  for (const p of peers.values()) if (!p.busy && p.el) Presence.ask(p);
}, 30000);
function chatChanged() {
  clearTimeout(chatTimer);
  chatTimer = setTimeout(() => {
    updateChatBadges();
    window.Chat?.refresh();
  }, 50);
}
window.addEventListener('storage', (e) => { if ([HISTORY_KEY, MESSAGES_KEY, SENT_KEY, CHAT_READ_KEY, REACT_KEY].includes(e.key)) { if (e.key === HISTORY_KEY) History.sync(); chatChanged(); } });
// The chat view is the one place to write and read messages: every "Send message" opens it (draft: text to put
// in its box, e.g. Send again of a message from the history)
async function openChat(x, draft) {
  const who = chatWho(x);
  if (!who) return;
  hideMessageBanner();
  if (!(await ChatLock.gate(chatKey(who)))) return; // a locked chat: its PIN first
  try {
    await Promise.all([loadChat(), loadVoice().catch(() => {})]);
  } catch (err) {
    return toast(err.message);
  }
  wsSend({ type: 'stat', kind: 'chat' });
  window.Chat.open(who, draft);
}
// The chat of a thread key (chatKey above), e.g. from a notification: the device if it is here, else its pairing
// focus: put the cursor in its typing box (Reply on a notification that can't take typing)
async function openChatByKey(key, focus) {
  if (typeof key !== 'string' || !/^[pn]:/.test(key)) return;
  const val = key.slice(2);
  const peer = peerOfKey(key);
  if (peer) await openChat(peer);
  else if (key[0] === 'p') { const pairing = loadPaired().find((p) => p.secret.startsWith(val)); if (pairing) await openChat(pairing); else return; }
  else await openChat({ name: val });
  if (focus) document.querySelector('#dlg-chat[open] .chat-compose textarea')?.focus();
}
// A message arrived while its chat isn't open: a small banner at the top, "Name: the first words · Open", that opens
// the chat (no window over the page). The card's number counts it; a notification too when the page is hidden.
let bannerTimer = 0;
function hideMessageBanner() {
  clearTimeout(bannerTimer);
  const el = document.getElementById('msg-banner');
  if (el) el.classList.remove('show');
}
// link: the message is only a web address; the banner then opens it (and its last button opens the chat)
function messageBanner(peer, text, link) {
  const who = chatWho(peer);
  const flat = (link ? linkLabel(link) : text).replace(/\s+/g, ' ').trim();
  const short = flat.length > 60 ? flat.slice(0, 60).trimEnd() + '…' : flat;
  let el = document.getElementById('msg-banner');
  if (!el) {
    el = document.createElement('div');
    el.id = 'msg-banner';
    el.className = 'msg-banner';
    el.setAttribute('role', 'status');
    el.innerHTML = '<button type="button" class="msg-banner-open"><b></b> <span class="msg-banner-text"></span> <span class="msg-banner-act"></span></button>'
      + '<button type="button" class="msg-banner-always" hidden></button>'
      + '<button type="button" class="msg-banner-chat" hidden></button>'
      + '<button type="button" class="msg-banner-x"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M18 6 6 18M6 6l12 12"/></svg></button>';
    $('.msg-banner-x', el).onclick = hideMessageBanner;
  }
  // Inside the window that is open (if any), so it shows above it and can be tapped
  const host = [...document.querySelectorAll('dialog[open]')].pop() || document.body;
  if (el.parentNode !== host) host.appendChild(el);
  $('b', el).textContent = peer.info.name + ':';
  $('.msg-banner-text', el).textContent = short;
  $('.msg-banner-act', el).textContent = '· ' + t(link ? 'Open link' : 'Open chat');
  $('.msg-banner-x', el).setAttribute('aria-label', t('Close'));
  const toChat = () => { hideMessageBanner(); openChat(peers.get(peer.info.id) === peer ? peer : who); };
  el.classList.toggle('is-link', !!link);
  $('.msg-banner-open', el).onclick = link ? () => { hideMessageBanner(); if (!openLink(link)) toChat(); } : toChat;
  // A link from a paired device that didn't open by itself: Always open (opens this one, and the next ones by themselves)
  const always = $('.msg-banner-always', el);
  always.hidden = !link || !peer.pairSecret || openLinksAuto || linksFrom(peer) || IS_TV;
  always.textContent = t('Always open');
  always.title = t('Open links from {name} by themselves from now on', { name: peer.info.name });
  always.onclick = () => { hideMessageBanner(); setLinksFrom(peer, true); openLink(link); };
  const chatBtn = $('.msg-banner-chat', el);
  chatBtn.hidden = !link;
  chatBtn.textContent = t('Chat');
  chatBtn.onclick = toChat;
  el.classList.add('show');
  clearTimeout(bannerTimer);
  bannerTimer = setTimeout(hideMessageBanner, link ? 20000 : 9000);
}
// The video of a YouTube link (youtube.com/watch?v=, youtu.be/, /shorts/, /live/, m. and music.), else ''
function youTubeId(u) {
  const host = u.host.replace(/^(www|m|music)\./, '');
  const ok = (id) => (/^[\w-]{6,20}$/.test(id || '') ? id : '');
  if (host === 'youtu.be') return ok(u.pathname.slice(1));
  if (host !== 'youtube.com' && host !== 'youtube-nocookie.com') return '';
  if (u.pathname === '/watch') return ok(u.searchParams.get('v'));
  const m = u.pathname.match(/^\/(shorts|live|embed)\/([^/?#]+)/);
  return m ? ok(m[2]) : '';
}
// A link shown short: the site and the start of the path (example.com/watch?v=…)
function linkLabel(url) {
  try {
    const u = new URL(url);
    if (youTubeId(u)) return '▶ ' + t('YouTube video') + (u.searchParams.get('t') ? ` (${u.searchParams.get('t')})` : '');
    const rest = (u.pathname === '/' ? '' : u.pathname) + u.search;
    return u.host.replace(/^www\./, '') + (rest.length > 40 ? rest.slice(0, 40) + '…' : rest);
  } catch { return url; }
}
// The person is in the middle of something: a window is open (another chat, an accept prompt, Settings, Scan…), a file
// picker is open, or they are typing somewhere. Then a new message must not take over the screen.
let pickingFiles = 0;
document.addEventListener('click', (e) => { if (e.target?.matches?.('input[type=file]')) pickingFiles = Date.now(); }, true);
for (const ev of ['change', 'cancel']) document.addEventListener(ev, (e) => { if (e.target?.matches?.('input[type=file]')) pickingFiles = 0; }, true);
addEventListener('focus', () => { if (pickingFiles) setTimeout(() => { pickingFiles = 0; }, 1000); });
function userBusy() {
  if (document.querySelector('dialog[open]')) return true;
  if (pickingFiles && Date.now() - pickingFiles < 120000) return true;
  const a = document.activeElement;
  const typing = a && (a.tagName === 'TEXTAREA' || (a.tagName === 'INPUT' && !['checkbox', 'radio', 'button', 'file', 'range'].includes(a.type)) || a.isContentEditable);
  return !!typing && !!(a.value || a.textContent);
}
// A message from a device whose chat isn't on screen: its chat opens by itself (also while the page is hidden, so it
// is there when the person comes back), unless they are busy: then the banner. A notification whenever the chat
// can't be seen (page hidden, or the banner instead of the chat).
function messageArrived(peer, text) {
  // A locked chat never opens by itself, and shows no words (a hidden one shows nothing)
  const key = chatKey(chatWho(peer));
  // A muted chat (Mute): no pop-up, banner or notification; the small number on its card still shows
  if (Mute.on(key)) return window.Chat?.refresh?.();
  if (ChatLock.guards(key)) {
    if (ChatLock.isHidden(key)) return;
    notify(t('Message from {name}', { name: peer.info.name }), '', { chat: key, always: true, actions: ['open'] });
    return messageBanner(peer, '🔒 ' + t('New message'));
  }
  const busy = userBusy();
  if (document.visibilityState !== 'visible' || busy) {
    notify(t('Message from {name}', { name: peer.info.name }), text.slice(0, 100), { chat: chatKey(chatWho(peer)), always: true, actions: ['reply', 'open'] });
  }
  if (busy) return messageBanner(peer, text);
  openChat(peer);
}
// Links from this paired device open by themselves (Always open on the banner, or More… on its card), even with
// Settings -> Open links off. Kept with the pairing (links: true).
function linksFrom(peer) {
  return !!(peer?.pairSecret && loadPaired().find((p) => p.secret === peer.pairSecret)?.links);
}
function setLinksFrom(peer, on) {
  if (!peer?.pairSecret) return;
  updatePairing(peer.pairSecret, { links: !!on });
  toast(on ? t('Links from {name} now open by themselves', { name: peer.info.name }) : t('Links from {name} wait for a tap again', { name: peer.info.name }), 4000);
}
// Send a link (More… on a device): type or paste a web address; the other device opens it (by itself where it
// allows that, else with one tap). It goes as a normal message, so older versions show it with Open link too.
function openSendLink(peer) {
  let dlg = document.getElementById('dlg-send-link');
  if (!dlg) {
    dlg = document.createElement('dialog');
    dlg.id = 'dlg-send-link';
    dlg.className = 'info-dialog send-link-dialog';
    dlg.setAttribute('aria-labelledby', 'send-link-title');
    dlg.innerHTML = `<div role="heading" aria-level="3" class="h3" id="send-link-title"></div>
      <p class="muted small send-link-note"></p>
      <input type="url" class="send-link-url" inputmode="url" autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="https://">
      <p class="muted small send-link-err" role="alert" hidden></p>
      <div class="row">
        <button type="button" class="btn ghost" data-act="paste" hidden></button>
        <button type="button" class="btn ghost" data-act="close"></button>
        <button type="button" class="btn" data-act="send"></button>
      </div>`;
    document.body.appendChild(dlg);
  }
  const input = $('.send-link-url', dlg);
  const err = $('.send-link-err', dlg);
  $('#send-link-title', dlg).textContent = t('Open a link on {name}', { name: peer.info.name });
  $('.send-link-note', dlg).textContent = t('Paste a web page or YouTube link. It opens on {name} by itself if it allows that, or with one tap.', { name: peer.info.name });
  input.setAttribute('aria-label', t('Web address'));
  $('[data-act=paste]', dlg).textContent = t('Paste');
  $('[data-act=paste]', dlg).hidden = !navigator.clipboard?.readText;
  $('[data-act=close]', dlg).textContent = t('Cancel');
  $('[data-act=send]', dlg).textContent = t('Send link');
  input.value = '';
  err.hidden = true;
  const clean = (v) => {
    v = String(v || '').trim();
    if (v && !/^[a-z][a-z0-9+.-]*:/i.test(v) && /^[^\s/]+\.[^\s]{2,}/.test(v)) v = 'https://' + v; // example.com/page
    return linkOnly(v);
  };
  const send = () => {
    const url = clean(input.value);
    if (!url) { err.textContent = t('That is not a web address. It should look like https://example.com'); err.hidden = false; input.focus(); return; }
    if (peers.get(peer.info.id) !== peer) { dlg.close(); return toast(t('{name} is no longer available', { name: peer.info.name })); }
    dlg.close();
    peer.sendText(url);
    toast(t('Link sent to {name}', { name: peer.info.name }));
  };
  input.onkeydown = (e) => { if (e.key === 'Enter') { e.preventDefault(); send(); } };
  input.oninput = () => { err.hidden = true; };
  dlg.onclick = (e) => {
    const act = e.target.closest('[data-act]')?.dataset.act;
    if (act === 'close') dlg.close();
    if (act === 'send') send();
    if (act === 'paste') navigator.clipboard.readText().then((v) => { input.value = String(v || '').trim().slice(0, 4000); input.focus(); }, () => toast(t('Could not paste. Long-press the box and choose Paste.')));
  };
  dlg.showModal();
  setTimeout(() => input.focus(), 50);
}
// A message that is only a link, while its chat isn't on screen: opened by itself when Settings -> Open links allows it
// (paired devices only, page on screen, the browser lets the page open tabs), else the banner "Name: example.com ·
// Open link" (one tap opens it), and a notification whose tap opens it when the page is hidden. Never the chat
// window over the page: the link is in the chat anyway, with an Open link button.
function linkArrived(peer, link) {
  const name = peer.info.name;
  if ((openLinksAuto || linksFrom(peer)) && !AppLock.locked && peer.pairSecret && document.visibilityState === 'visible' && !userBusy()) {
    if (openLink(link)) return toast(t('Opened a link from {name}', { name }));
    toast(t('Your browser blocked opening the link by itself. Allow pop-ups for {host} to open links right away.', { host: location.host }), 7000);
  }
  if (document.visibilityState !== 'visible') {
    notify(t('Link from {name}', { name }), linkLabel(link), { chat: chatKey(chatWho(peer)), always: true, link, actions: ['link', 'reply'] });
  }
  messageBanner(peer, link, link);
}
// Clear chat (chat view): the messages and file entries with that device go from this device's history only (nothing
// is sent to the other device). For 6 seconds Undo brings them back; then received files are deleted from storage.
function clearChat(who) {
  History.sync();
  Messages.load();
  Sent.load();
  const files = History.items.filter((f) => chatMine(who, f, 'from'));
  const msgs = Messages.items.filter((m) => chatMine(who, m, 'from'));
  const sent = Sent.items.filter((e) => chatMine(who, e, 'to'));
  if (!files.length && !msgs.length && !sent.length) return false;
  History.items = History.items.filter((f) => !files.includes(f));
  History.save();
  History.updateButton();
  Messages.items = Messages.items.filter((m) => !msgs.includes(m));
  Messages.save();
  Sent.items = Sent.items.filter((e) => !sent.includes(e));
  Sent.save();
  History.onChange?.();
  let undone = false;
  const forget = setTimeout(() => { if (!undone) { files.forEach((f) => f.id && Store.remove(f.id)); SentStore.del(sent.filter((e) => e.kept).map((e) => e.id)); } }, 6500);
  undoToast(t('Chat with {name} cleared', { name: who.name }), () => {
    undone = true;
    clearTimeout(forget);
    const back = (list, add) => [...list, ...add].sort((a, b) => b.at - a.at);
    History.sync();
    History.items = back(History.items, files);
    History.save();
    History.updateButton();
    Messages.load();
    Messages.items = back(Messages.items, msgs);
    Messages.save();
    Sent.load();
    Sent.items = back(Sent.items, sent);
    Sent.save();
    History.onChange?.();
  });
  return true;
}
// "Also delete it on {name}" (Clear chat in chat.js): the device here now is asked right away; a paired one that is
// offline is asked when it next opens OmniBeam (while this page is open, within a day)
const clearWaiting = new Map(); // pairing secret -> when it was asked
async function askOtherToClear(x) {
  const name = x.info ? x.info.name : x.name;
  const peer = x.info ? x : [...peers.values()].find((p) => p.pairSecret === x.secret);
  if (peer) {
    try {
      await peer.connect();
      peer.sendJson({ t: 'clear-ask' });
      toast(t('Asked {name} to delete this chat too', { name }), 4000);
    } catch { toast(t('{name} is no longer available', { name })); }
    return;
  }
  if (!x.secret) return;
  clearWaiting.set(x.secret, Date.now());
  toast(t('{name} is offline. It is asked as soon as it opens OmniBeam (keep this page open).', { name }), 5000);
}
function clearAskIfWaiting(peer) {
  const at = peer.pairSecret && clearWaiting.get(peer.pairSecret);
  if (!at) return;
  clearWaiting.delete(peer.pairSecret);
  if (Date.now() - at < 864e5) setTimeout(() => { try { peer.sendJson({ t: 'clear-ask' }); } catch {} }, 1500);
}
// Asked by the other device: "Name cleared your chat and asks to delete it here too" with Keep it / Delete here.
// Nothing here is deleted without that tap (and Delete here has the usual Undo).
function askClearChat(peer) {
  const who = chatWho(peer);
  if (!chatItems(who).length) return peer.sendJson({ t: 'clear-done' }); // nothing here to delete
  let dlg = document.getElementById('dlg-clear-ask');
  if (!dlg) {
    dlg = document.createElement('dialog');
    dlg.id = 'dlg-clear-ask';
    dlg.setAttribute('aria-labelledby', 'clear-ask-title');
    dlg.innerHTML = '<h3 id="clear-ask-title"></h3><p class="muted"></p><div class="row"><button type="button" class="btn ghost" data-act="keep"></button><button type="button" class="btn danger" data-act="delete"></button></div>';
    document.body.appendChild(dlg);
  }
  const name = peer.info.name;
  $('h3', dlg).textContent = t('{name} cleared your chat', { name });
  $('p', dlg).textContent = t('{name} deleted your chat on that device and asks you to delete it on this device too. Messages and file entries with {name} are removed from this device only.', { name });
  $('[data-act=keep]', dlg).textContent = t('Keep it');
  $('[data-act=delete]', dlg).textContent = t('Delete here');
  const answer = (del) => {
    if (dlg.open) dlg.close();
    dlg.onclick = dlg.oncancel = null;
    if (del) clearChat(who);
    try { if (peers.get(peer.info.id) === peer) peer.sendJson({ t: del ? 'clear-done' : 'clear-kept' }); } catch {}
  };
  dlg.onclick = (e) => {
    const act = e.target.closest('[data-act]')?.dataset.act;
    if (act) answer(act === 'delete');
  };
  dlg.oncancel = () => answer(false);
  if (!dlg.open) dlg.showModal();
  $('[data-act=keep]', dlg).focus();
  messageSound();
  if (document.visibilityState !== 'visible') notify(t('{name} cleared your chat', { name }), t('Delete here'), { chat: chatKey(who), always: true });
}
// A message at the bottom with an Undo button, for 6 seconds (inside the open window, so it can be tapped)
let undoTimer = 0;
function undoToast(text, undo) {
  let el = document.getElementById('undo-toast');
  if (!el) {
    el = document.createElement('div');
    el.id = 'undo-toast';
    el.className = 'undo-toast';
    el.setAttribute('role', 'status');
    el.innerHTML = '<span></span><button type="button"></button>';
  }
  const host = [...document.querySelectorAll('dialog[open]')].pop() || document.body;
  if (el.parentNode !== host) host.appendChild(el);
  $('span', el).textContent = text;
  const btn = $('button', el);
  btn.textContent = t('Undo');
  btn.onclick = () => { clearTimeout(undoTimer); el.classList.remove('show'); undo(); };
  el.classList.add('show');
  clearTimeout(undoTimer);
  undoTimer = setTimeout(() => el.classList.remove('show'), 6000);
}
// A tapped notification of a message opens its chat (the service worker passes it on, or ?chat= in a new tab)
// The buttons on a notification (sw.js): open a chat, send a quick reply, save the files that arrived, stop ringing
navigator.serviceWorker?.addEventListener('message', (e) => {
  const m = e.data || {};
  if (m.type === 'open-chat') openChatByKey(m.chat, !!m.focus);
  else if (m.type === 'notif-reply') {
    e.ports?.[0]?.postMessage('ok'); // sw.js: the reply arrived here (else it brings this tab to the front)
    replyFromNotification(m.chat, m.text);
  }
  else if (m.type === 'ring-stop') Ringer.stop(null, true);
  else if (m.type === 'save-files') {
    const files = lastReceived.get(m.chat);
    if (!files || AppLock.locked) return;
    saveAllFiles(files).then(() => { const dlg = $('#dlg-received'); if (dlg?.open) dlg.close(); }, (err) => toast(err.message));
  }
});
// Scan to PDF (scan.js), loaded when first used
const loadScan = () => loadScript('/scan.js?v=2');
async function openScan(peer) {
  try {
    await loadScan();
  } catch (err) {
    return toast(err.message);
  }
  window.Scan.open(peer);
}
// The "Photos: Original / Smaller" buttons (More… window, chat view): the same choice as in Settings
document.addEventListener('click', (e) => {
  const b = e.target.closest('[data-shrink]');
  if (!b) return;
  setShrink(b.dataset.shrink === 'off' ? 'off' : shrinkMode === 'all' || shrinkMode === 'small' ? shrinkMode : 'photos');
  toast(shrinkMode === 'off' ? t('Photos are sent in their original size') : t('Photos are made smaller before sending (up to 2048 px)'));
});

// A received file from the history, sent on to a device chosen from those here
async function forwardReceived(f, gone) {
  const peer = await chooseDevice();
  if (!peer || peers.get(peer.info.id) !== peer) return;
  const blob = await History.blobOf(f);
  if (!blob) { toast(t('This file is no longer available')); return gone?.(); }
  $('#dlg-history').close();
  wsSend({ type: 'stat', kind: 'again' });
  peer.sendFiles([new File([blob], f.name.split('/').pop(), { type: blob.type || f.mime || '' })]);
}
// Send again: to the same device if it's here (a paired device is recognised even with a new name), otherwise
// to one picked from the devices here. Files from this visit go straight away; after a reload they're chosen again.
async function sendAgain(entry) {
  const here = [...peers.values()];
  const named = here.filter((p) => p.info.name === entry.to);
  let peer = here.find((p) => entry.pair && p.pairSecret?.startsWith(entry.pair)) || (named.length === 1 ? named[0] : null);
  if (!peer) peer = await chooseDevice();
  if (!peer || peers.get(peer.info.id) !== peer) return;
  $('#dlg-history').close();
  wsSend({ type: 'stat', kind: 'again' });
  if (entry.text !== undefined) return openChat(peer, entry.text);
  const files = await sentFilesOf(entry);
  if (files) return peer.sendFiles(files);
  toast(t('Choose the same files again: they are only kept while this page is open'), 5000);
  pickAndSend(fileInput, [peer]);
}
// A list of the devices here to choose from; resolves to the chosen Peer, or null
function chooseDevice() {
  const dlg = $('#dlg-choose');
  const list = $('.choose-list', dlg);
  list.innerHTML = '';
  $('.empty-choose', dlg).hidden = peers.size > 0;
  return new Promise((resolve) => {
    let chosen = null;
    for (const p of peers.values()) {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'choose-item';
      b.innerHTML = `<span class="avatar" aria-hidden="true">${avatarHtml(p.info.avatar, p.info.device)}</span><span><b></b><small class="muted"></small></span>`;
      $('.avatar', b).style.background = colorFor(p.info.name);
      $('b', b).textContent = p.info.name;
      $('small', b).textContent = p.info.device;
      b.onclick = () => { chosen = p; dlg.close(); };
      list.appendChild(b);
    }
    dlg.onclose = () => resolve(chosen);
    dlg.showModal();
  });
}

// ---------- Export the history ----------
// A spreadsheet (CSV, opens in Excel, Numbers and Google Sheets) of everything sent and received in the last
// days Keep history allows: one row per file or message. Made on this device; nothing is uploaded.
function exportHistory() {
  History.sync();
  Messages.load();
  Sent.load();
  const pad = (n) => String(n).padStart(2, '0');
  const when = (at) => { const d = new Date(at); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`; };
  const results = { ok: t('Sent'), declined: t('Declined'), failed: t('Not finished'), cancelled: t('Cancelled') };
  const rows = [];
  for (const e of Sent.items) {
    if (e.text !== undefined) rows.push([e.at, t('Sent'), e.to, t('Message'), e.text, '', results[e.result] || '']);
    else {
      for (const f of e.files || []) rows.push([e.at, t('Sent'), e.to, t('File'), f.name, f.size, results[e.result] || '']);
      if ((e.n || 0) > (e.files || []).length) rows.push([e.at, t('Sent'), e.to, t('File'), t('… and {n} more', { n: e.n - e.files.length }), '', results[e.result] || '']);
    }
  }
  for (const f of History.items) rows.push([f.at, t('Received'), f.from, t('File'), f.name, f.size, t('Received')]);
  for (const m of Messages.items) rows.push([m.at, t('Received'), m.from, t('Message'), m.text, '', t('Received')]);
  if (!rows.length) return toast(t('Nothing to export yet'));
  rows.sort((a, b) => b[0] - a[0]);
  // Quoted cells; a leading = + - @ is made plain text, so a spreadsheet never runs a file name as a formula
  const cell = (v) => {
    let s = String(v ?? '');
    if (/^[=+\-@\t\r]/.test(s)) s = "'" + s;
    return /[",\n\r;]/.test(s) || s !== s.trim() ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const head = [t('Date'), t('Direction'), t('Device'), t('Type'), t('Name or text'), t('Size (bytes)'), t('Result')];
  const csv = [head, ...rows.map((r) => [when(r[0]), ...r.slice(1)])].map((r) => r.map(cell).join(',')).join('\r\n');
  const d = new Date();
  // The byte order mark lets Excel read accents and Arabic, Hindi… correctly
  downloadBlob({ name: `omnibeam-history-${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}.csv`,
    blob: new Blob(['﻿' + csv], { type: 'text/csv;charset=utf-8' }) });
  toast(t('History exported: {n} rows', { n: rows.length }));
  wsSend({ type: 'stat', kind: 'export' });
}

// ---------- Gallery ----------
// The photos and videos among received files: a grid of thumbnails in the history (and Gallery in the received
// dialog), each one full size in the viewer (arrows, arrow keys or a swipe for the next one), and Save all:
// into Photos on iPhone and iPad, as one ZIP elsewhere. Files kept on disk are only read when they come into view.
const isMediaFile = (f) => !!mediaType(f);
const Gallery = {
  urls: [],
  urlOf(blob) {
    const url = URL.createObjectURL(blob);
    this.urls.push(url);
    return url;
  },
  // Thumbnails for items: [{ name, mime, size, blob?, load?() }]. Returns the items it shows.
  render(box, items) {
    this.observer?.disconnect();
    box.innerHTML = '';
    const media = items.filter(isMediaFile);
    const fill = async (btn, f) => {
      const blob = f.blob || (f.load && (await f.load()));
      if (!blob) { btn.classList.add('gone'); return; }
      f.blob = blob;
      const video = /^video\//.test(mediaType(f));
      const el = document.createElement(video ? 'video' : 'img');
      if (video) { el.muted = true; el.preload = 'metadata'; el.playsInline = true; el.src = this.urlOf(blob) + '#t=0.1'; }
      else { el.alt = ''; el.decoding = 'async'; el.src = this.urlOf(blob); }
      // A photo this browser can't show (HEIC outside Safari): its name instead
      el.onerror = () => { el.remove(); btn.classList.add('no-preview'); };
      btn.prepend(el);
    };
    this.observer = 'IntersectionObserver' in window ? new IntersectionObserver((entries) => {
      for (const e of entries) {
        if (!e.isIntersecting) continue;
        this.observer.unobserve(e.target);
        fill(e.target, e.target._item).catch(() => {});
      }
    }, { root: box.closest('dialog'), rootMargin: '200px' }) : null;
    media.forEach((f, i) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'thumb';
      btn.title = f.name;
      btn.innerHTML = `<span class="thumb-name"></span>${/^video\//.test(mediaType(f)) ? '<span class="play" aria-hidden="true">▶</span>' : ''}`;
      $('.thumb-name', btn).textContent = f.name.split('/').pop();
      btn.setAttribute('aria-label', f.name);
      btn._item = f;
      btn.onclick = () => this.view(media, i);
      box.appendChild(btn);
      if (this.observer) this.observer.observe(btn);
      else fill(btn, f).catch(() => {});
    });
    // On iPhone the share sheet must open straight from the tap, so the files are read before Save all is tapped
    if (isIOS) media.slice(0, 60).forEach((f) => { if (!f.blob && f.load) f.load().then((b) => { if (b) f.blob = b; }).catch(() => {}); });
    return media;
  },
  clear() {
    this.observer?.disconnect();
    this.urls.forEach((u) => URL.revokeObjectURL(u));
    this.urls = [];
  },
  // Full size, one at a time
  async view(items, at) {
    const dlg = $('#dlg-viewer');
    const stage = $('.viewer-stage', dlg);
    let i = at;
    let url = null;
    const show = async () => {
      const f = items[i];
      stage.querySelector('video')?.pause();
      stage.innerHTML = '';
      if (url) { URL.revokeObjectURL(url); url = null; }
      $('.viewer-name', dlg).textContent = `${f.name.split('/').pop()} · ${i + 1} / ${items.length}`;
      $('[data-act=prev]', dlg).disabled = i === 0;
      $('[data-act=next]', dlg).disabled = i === items.length - 1;
      const blob = f.blob || (f.load && (await f.load()));
      if (items[i] !== f) return; // moved on meanwhile
      if (!blob) { stage.textContent = t('This file is no longer available'); return; }
      f.blob = blob;
      url = URL.createObjectURL(blob);
      const video = /^video\//.test(mediaType(f));
      const el = document.createElement(video ? 'video' : 'img');
      if (video) { el.controls = true; el.playsInline = true; el.autoplay = true; }
      else el.alt = f.name;
      el.onerror = () => { stage.textContent = t('This browser can\'t show this file. Save it to open it.'); };
      el.src = url;
      stage.appendChild(el);
      const save = $('[data-act=save]', dlg);
      save.textContent = canSaveToPhotos([{ ...f, blob }]) ? t('Save to Photos') : t('Save');
    };
    const go = (d) => { const n = i + d; if (n >= 0 && n < items.length) { i = n; show(); } };
    dlg.onclick = (e) => {
      const act = e.target.closest('[data-act]')?.dataset.act;
      if (act === 'prev') go(-1);
      if (act === 'next') go(1);
      if (act === 'close') dlg.close();
      if (act === 'save') {
        const f = items[i];
        if (!f.blob) return;
        if (canSaveToPhotos([f])) saveToPhotos([f]);
        else downloadBlob(f);
      }
    };
    // Right-to-left languages: the next one is on the left
    const rtl = document.documentElement.dir === 'rtl';
    dlg.onkeydown = (e) => {
      if (e.key === 'ArrowRight') go(rtl ? -1 : 1);
      if (e.key === 'ArrowLeft') go(rtl ? 1 : -1);
    };
    let x0 = null;
    stage.onpointerdown = (e) => { x0 = e.clientX; };
    stage.onpointerup = (e) => {
      if (x0 === null) return;
      const dx = e.clientX - x0;
      x0 = null;
      if (Math.abs(dx) > 50) go((dx < 0) !== rtl ? 1 : -1);
    };
    dlg.onclose = () => { stage.querySelector('video')?.pause(); stage.innerHTML = ''; if (url) URL.revokeObjectURL(url); url = null; };
    if (!dlg.open) dlg.showModal();
    await show();
  },
};

// Save all of these files: into Photos on iPhone and iPad when they're all photos and videos, as one ZIP when
// there are several (phones often block or bury many downloads), else one download each
async function saveAllFiles(files, btn) {
  if (canSaveToPhotos(files)) return saveToPhotos(files);
  const asZip = files.length > 1 || files.some((f) => f.name.includes('/'));
  if (asZip && files.reduce((s, f) => s + f.size, 0) < 0xffffffff) {
    const label = btn?.textContent;
    if (btn) { btn.disabled = true; btn.textContent = t('Preparing ZIP…'); }
    try {
      await loadMore();
      downloadBlob({ name: More.zipName(files), blob: await More.makeZip(files) });
    } catch (err) {
      toast(t('Could not create the ZIP') + ` (${err.message})`);
      files.forEach((f, i) => setTimeout(() => downloadBlob(f), i * 300));
    }
    if (btn) { btn.disabled = false; btn.textContent = label; }
  } else {
    files.forEach((f, i) => setTimeout(() => downloadBlob(f), i * 300));
  }
}

// "Save to gallery as an album" (phones). The album is named after the folder that was sent, else the sender
// and the date. Android with folder access (Chrome): pick Pictures once, a folder with the album's name is made in it
// and every photo and video written there, so the gallery shows it as an album. iPhone and iPad: Photos through
// the share sheet, about 20 at a time (more is too big for one share), the button saying "Save next". Else: one
// download each, which the gallery shows in its Download album.
function albumName(files) {
  const top = (files.find((f) => f.name.includes('/'))?.name || '').split('/')[0];
  return safePath(top || `OmniBeam ${new Date().toISOString().slice(0, 10)}`).replace(/\//g, ' ');
}
async function saveAlbum(files, btn) {
  const total = files.length;
  const progress = (n) => { btn.textContent = t('Saving {n} of {total}…', { n, total }); };
  if (isIOS && navigator.canShare) {
    const BATCH = 20;
    let at = btn.albumAt || 0;
    const batch = files.slice(at, at + BATCH);
    try {
      await navigator.share({ files: batch.map(toShareFile) });
    } catch (err) {
      if (err.name !== 'AbortError') toast(t('Could not open the Photos menu, so it was saved to Files instead'));
      if (err.name === 'AbortError') return;
      batch.forEach((f, i) => setTimeout(() => downloadBlob(f), i * 300));
    }
    at += batch.length;
    btn.albumAt = at < total ? at : 0;
    btn.textContent = at < total ? t('Save next ({n} of {total} saved)', { n: at, total }) : t('Saved to Photos');
    if (at >= total) toast(t('In Photos, select them and tap Add to Album to keep them together.'), 6000);
    return;
  }
  if (window.showDirectoryPicker) {
    let dir;
    try {
      const root = await window.showDirectoryPicker({ id: 'omnibeam-album', mode: 'readwrite', startIn: 'pictures' });
      dir = await root.getDirectoryHandle(albumName(files), { create: true });
    } catch (err) {
      if (err.name === 'AbortError') return;
      dir = null;
    }
    if (dir) {
      btn.disabled = true;
      let n = 0;
      try {
        for (const f of files) {
          progress(n + 1);
          const name = safePath(f.name).split('/').pop();
          const out = await (await dir.getFileHandle(name, { create: true })).createWritable();
          await out.write(f.blob);
          await out.close();
          n++;
        }
        btn.textContent = t('Saved to the album {name}', { name: dir.name });
        toast(t('Saved to the album {name}', { name: dir.name }));
      } catch (err) {
        btn.disabled = false;
        btn.textContent = t('Save to gallery as an album');
        toast(t('Could not save') + ` (${err.message})`);
      }
      return;
    }
  }
  files.forEach((f, i) => setTimeout(() => downloadBlob({ name: safePath(f.name).split('/').pop(), blob: f.blob }), i * 400));
  btn.textContent = t('Saved to Downloads');
}

// ---------- Folders ----------
// A file sent from a folder carries its path inside it ("Holiday/day 1/photo.jpg"); the receiver gets a ZIP
// with the same folders.
const folderInput = document.createElement('input');
folderInput.type = 'file';
folderInput.multiple = true;
folderInput.hidden = true;
folderInput.setAttribute('aria-label', t('Send folder'));
const CAN_PICK_FOLDER = 'webkitdirectory' in folderInput && !/Android|iPhone|iPad|iPod/i.test(navigator.userAgent);
folderInput.webkitdirectory = true;
document.body.appendChild(folderInput);
const pathOf = (f) => f.relPath || f.webkitRelativePath || f.name;
// Names from another device: keep the folders, never anything that could leave them ("..", "/", "C:")
function safePath(name) {
  const parts = String(name || '').split(/[\\/]+/)
    .map((p) => p.replace(/[\x00-\x1f\x7f<>:"|?*]/g, '_').trim())
    .filter((p) => p && p !== '.' && p !== '..')
    .slice(-20);
  return parts.join('/').slice(0, 500) || 'file';
}
// Dropped files and folders. Folders are read recursively (empty ones are skipped).
async function filesFromDrop(dt) {
  // Entries must be taken during the drop event: the list empties once the event is over
  const entries = [...(dt.items || [])].map((i) => i.kind === 'file' && i.webkitGetAsEntry?.()).filter(Boolean);
  const plain = [...dt.files];
  if (!entries.some((e) => e.isDirectory)) return plain;
  const out = [];
  const walk = async (entry, path) => {
    if (entry.isFile) {
      const file = await new Promise((resolve, reject) => entry.file(resolve, reject));
      file.relPath = path + file.name;
      out.push(file);
    } else if (entry.isDirectory) {
      const reader = entry.createReader();
      for (;;) {
        const batch = await new Promise((resolve, reject) => reader.readEntries(resolve, reject));
        if (!batch.length) break;
        for (const child of batch) await walk(child, `${path}${entry.name}/`);
      }
    }
  };
  try {
    for (const e of entries) await walk(e, '');
  } catch (err) {
    toast(t('Could not read the folder') + ` (${err.message || err})`);
  }
  return out;
}
// Pick files (or a folder) and send them to these devices
function pickAndSend(input, targets) {
  input.onchange = () => {
    const files = [...input.files];
    input.value = '';
    if (!files.length) return;
    for (const p of targets) if (peers.get(p.info.id) === p) p.sendFiles(files);
  };
  input.click();
}

// ---------- Auto-accept from remembered devices ----------
// When sending, a device proves which pairings it has with an HMAC of both device ids under each pairing
// secret. Only the two paired devices know the secret (the server never sees it), so the proof can't be faked.
async function pairProof(secret, from, to) {
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const sig = new Uint8Array(await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(`omnibeam-auto:${from}>${to}`)));
  return [...sig.slice(0, 16)].map((b) => b.toString(16).padStart(2, '0')).join('');
}
// info: the receiving device, when sending files: also proves the team rooms shared with it (for teams whose
// devices accept files from each other without asking)
async function pairProofs(from, to, info) {
  if (!crypto.subtle || !from || !to) return [];
  try {
    const secrets = [...loadPaired(), ...(info ? Teams.shared(info) : [])].map((p) => p.secret);
    return await Promise.all(secrets.map((secret) => pairProof(secret, from, to)));
  } catch {
    return [];
  }
}
async function autoAcceptFrom(from, proofs) {
  if (!Array.isArray(proofs) || !proofs.length || !crypto.subtle) return false;
  // TV mode takes files from every paired device: pairing needs the QR code on the TV screen
  const auto = [...loadPaired(), ...Teams.list()].filter((p) => p.auto || IS_TV);
  for (const p of auto) {
    try {
      if (proofs.includes(await pairProof(p.secret, from, me.id))) return true;
    } catch {}
  }
  return false;
}

// ---------- Copy a received image ----------
const CAN_COPY_IMAGE = !!(window.ClipboardItem && navigator.clipboard?.write);
async function toPng(blob) {
  if (blob.type === 'image/png') return blob;
  const bmp = await createImageBitmap(blob);
  const canvas = document.createElement('canvas');
  canvas.width = bmp.width;
  canvas.height = bmp.height;
  canvas.getContext('2d').drawImage(bmp, 0, 0);
  return new Promise((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('convert'))), 'image/png'));
}
function copyImage(blob) {
  // Safari needs the clipboard write to start right away, with the image as a promise
  navigator.clipboard.write([new ClipboardItem({ 'image/png': toPng(blob) })])
    .then(() => toast(t('Image copied')), () => toast(t('Could not copy')));
}

// ---------- Clipboard sync ----------
// With Clipboard sync on (Settings) on both devices, text copied on one lands on the other's clipboard. Only
// paired devices take part, and each message proves the pairing (pairProof), so nobody else on the network can
// receive it or push text onto this clipboard. Browsers only let a page read the clipboard while it's in front:
// Chrome and Edge (once allowed) are checked every couple of seconds then, so anything copied anywhere is sent;
// other browsers send what is copied on this page, and the Paste button in the message box sends the rest.
// Writing to the clipboard also needs the page in front (and a tap on iPhone), else the text is shown to copy.
const CLIP_KEY = 'omnibeam-clip';
const CLIP_MAX = 100000;
const CLIP_EVERY = 1500;
let clipSync = (() => { try { return localStorage.getItem(CLIP_KEY) === 'on'; } catch { return false; } })();
let lastClip = null; // the last text sent or received, so it isn't sent twice (or back where it came from)
let clipReadable = false; // allowed to read the clipboard without asking each time (Chrome, Edge)
let pendingClip = null; // arrived while the page was in the background: copied once it's in front again
let clipPerm = 'unsupported'; // Chrome's clipboard-read permission: granted, denied, prompt (or unsupported: Safari, Firefox)
let clipDeniedTold = false;

// Clipboard history: the last CLIPS_MAX texts sent or received by Clipboard sync, newest first, in the History
// window (Clipboard tab) with Copy and Send again. Kept only on this device (localStorage); Settings can turn it off.
const CLIPS_KEY = 'omnibeam-clips';
const CLIPS_OFF_KEY = 'omnibeam-clips-off';
const CLIPS_MAX = 20;
const ClipHistory = {
  items: [],
  get on() { try { return localStorage.getItem(CLIPS_OFF_KEY) !== '1'; } catch { return true; } },
  set on(v) {
    try { if (v) localStorage.removeItem(CLIPS_OFF_KEY); else localStorage.setItem(CLIPS_OFF_KEY, '1'); } catch {}
    if (!v) this.clear();
  },
  load() {
    const cutoff = keepCutoff();
    try { this.items = JSON.parse(localStorage.getItem(CLIPS_KEY) || '[]').filter((c) => c && typeof c.text === 'string' && !(c.at < cutoff)).slice(0, CLIPS_MAX); } catch { this.items = []; }
    return this.items;
  },
  save() {
    try { localStorage.setItem(CLIPS_KEY, JSON.stringify(this.items)); } catch {}
    this.onChange?.();
  },
  // dir: 'in' (from who) or 'out' (to who)
  add(text, dir, who) {
    if (!this.on || !text.trim()) return;
    this.load();
    // The same text again moves to the top instead of being listed twice
    this.items = [{ id: randomHex(8), text: text.slice(0, CLIP_MAX), dir, who: String(who || '').slice(0, 120), at: Date.now() },
      ...this.items.filter((c) => c.text !== text)].slice(0, CLIPS_MAX);
    this.save();
  },
  remove(id) { this.load(); this.items = this.items.filter((c) => c.id !== id); this.save(); },
  clear() { this.items = []; try { localStorage.removeItem(CLIPS_KEY); } catch {} this.onChange?.(); },
};
// Send again from the history: to every paired device online now, even with sync off here (a device with sync
// off shows it as a message)
function resendClip(text) {
  const targets = [...peers.values()].filter((p) => p.pairSecret);
  if (!targets.length) return toast(loadPaired().length ? t('Not sent: no paired device is online right now.') : t('Not sent: pair your devices first (link button at the top).'));
  lastClip = text;
  for (const p of targets) p.sendClip(text);
  ClipHistory.add(text, 'out', targets.map((p) => p.info.name).join(', '));
  wsSend({ type: 'stat', kind: 'cliphist' });
  toast(t(targets.length > 1 ? 'Clipboard sent to {n} devices' : 'Clipboard sent to {name}', { n: targets.length, name: targets[0].info.name }));
}

function sendClip(text, force) {
  if (!clipSync || typeof text !== 'string' || !text.trim() || text.length > CLIP_MAX || (text === lastClip && !force)) return;
  lastClip = text;
  const targets = [...peers.values()].filter((p) => p.pairSecret);
  for (const p of targets) p.sendClip(text);
  if (targets.length) ClipHistory.add(text, 'out', targets.map((p) => p.info.name).join(', '));
  // Say why nothing happened, so a copy never just vanishes
  if (!targets.length) return toast(loadPaired().length ? t('Not sent: no paired device is online right now.') : t('Not sent: pair your devices first (link button at the top).'));
  toast(t(targets.length > 1 ? 'Clipboard sent to {n} devices' : 'Clipboard sent to {name}', { n: targets.length, name: targets[0].info.name }));
}
async function readClip(first) {
  if (!clipSync || !navigator.clipboard?.readText || !document.hasFocus()) return;
  if (!first && !clipReadable) {
    if (clipPerm === 'denied' && !clipDeniedTold) {
      clipDeniedTold = true;
      toast(t('This browser blocked clipboard access, so only text copied on this page is sent. See Settings.'));
    }
    return;
  }
  try {
    const text = await navigator.clipboard.readText();
    // What was already on the clipboard when sync started isn't news: only later copies are sent
    if (first) lastClip = text;
    else sendClip(text);
    // No text: maybe a picture (a screenshot), where the browser lets OmniBeam look at it
    if (!text && clipReadable) {
      const img = await readClipImage();
      if (img) {
        const sig = await clipSig(img);
        if (first) lastClipSig = sig;
        else if (sig !== lastClipSig) { lastClipSig = sig; sendClipImage(img); }
      }
    }
  } catch {}
}
// ---------- Pictures in Clipboard sync ----------
// A picture on the clipboard (a screenshot, a copied photo) goes to the paired devices too: Chrome and Edge once
// clipboard access is allowed (looked at like text, while OmniBeam is in front), other browsers with Send my
// clipboard now. It arrives in pieces inside the encrypted connection, with the pairing proof (sendClipImage) and
// is put on that device's clipboard; where the browser needs a tap for that (iPhone), it shows with Copy and Save.
let lastClipSig = null; // the last picture sent or received (size and a hash of its start), so it isn't sent twice
async function clipSig(blob) {
  const head = new Uint8Array(await blob.slice(0, 65536).arrayBuffer());
  const hash = await crypto.subtle.digest('SHA-256', head);
  return blob.size + ':' + [...new Uint8Array(hash).slice(0, 8)].map((b) => b.toString(16).padStart(2, '0')).join('');
}
// The picture on the clipboard, if that is what is on it (a copied text with a picture counts as text)
async function readClipImage() {
  if (!navigator.clipboard?.read) return null;
  try {
    for (const item of await navigator.clipboard.read()) {
      if (item.types.includes('text/plain')) return null;
      const type = item.types.find((x) => /^image\//.test(x));
      if (type) return await item.getType(type);
    }
  } catch {}
  return null;
}
function sendClipImage(blob, force) {
  if (!clipSync && !force) return;
  if (blob.size > BLOB_MAX.clip) return toast(t('Not sent: the picture is bigger than {size}. Send it as a file instead.', { size: formatSize(BLOB_MAX.clip) }));
  const targets = [...peers.values()].filter((p) => p.pairSecret);
  if (!targets.length) return toast(loadPaired().length ? t('Not sent: no paired device is online right now.') : t('Not sent: pair your devices first (link button at the top).'));
  for (const p of targets) p.sendClipImage(blob);
  wsSend({ type: 'stat', kind: 'clipimg' });
  toast(t(targets.length > 1 ? 'Clipboard sent to {n} devices' : 'Clipboard sent to {name}', { n: targets.length, name: targets[0].info.name }));
}
async function writeClipImage(blob) {
  if (document.hidden || !CAN_COPY_IMAGE) return false;
  try {
    await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob.type === 'image/png' ? blob : await toPng(blob) })]);
    return true;
  } catch { return false; }
}
async function onClipImage(peer, blob, meta) {
  if (!/^image\//.test(blob.type)) return;
  const pair = clipSync && (await matchPairing(peer.info.id, [].concat(meta.proofs || []).slice(0, 60)));
  if (!pair) return console.info(`Clipboard picture from ${peer.info.name} ignored: Clipboard sync is off here, or not paired`);
  lastClipSig = await clipSig(blob);
  if (await writeClipImage(blob)) return toast(t('Clipboard from {name} copied', { name: peer.info.name }));
  pendingClip = { peer, blob };
  if (document.hidden) notify(t('Clipboard from {name}', { name: peer.info.name }), '🖼️');
  else showClipImage(peer, blob);
}
// Where the browser needs a tap to put a picture on the clipboard (iPhone): the picture with Copy and Save
function showClipImage(peer, blob) {
  let dlg = document.getElementById('dlg-clip-img');
  if (!dlg) {
    dlg = document.createElement('dialog');
    dlg.id = 'dlg-clip-img';
    dlg.setAttribute('aria-labelledby', 'clip-img-title');
    dlg.innerHTML = '<h3 id="clip-img-title"></h3><img class="clip-img" alt="" style="display:block;max-width:100%;max-height:60vh;margin:10px auto;border-radius:12px"><div class="row"><button type="button" class="btn ghost" data-act="close"></button>'
      + '<button type="button" class="btn ghost" data-act="save"></button><button type="button" class="btn" data-act="copy"></button></div>';
    document.body.appendChild(dlg);
  }
  $('h3', dlg).textContent = t('Clipboard from {name}', { name: peer.info.name });
  const img = $('img', dlg);
  if (img.src) URL.revokeObjectURL(img.src);
  img.src = URL.createObjectURL(blob);
  $('[data-act=close]', dlg).textContent = t('Close');
  $('[data-act=save]', dlg).textContent = canSaveToPhotos([{ name: 'clipboard.png', mime: blob.type, blob }]) ? t('Save to Photos') : t('Save');
  $('[data-act=copy]', dlg).textContent = t('Copy');
  $('[data-act=copy]', dlg).hidden = !CAN_COPY_IMAGE;
  dlg.onclick = (e) => {
    const act = e.target.closest('[data-act]')?.dataset.act;
    if (!act) return;
    const name = `${t('Clipboard')} ${new Date().toISOString().slice(0, 19).replace(/[T:]/g, '-')}.${(blob.type.split('/')[1] || 'png').replace('jpeg', 'jpg')}`;
    if (act === 'copy') copyImage(blob);
    if (act === 'save') {
      const f = { name, mime: blob.type, blob };
      if (canSaveToPhotos([f])) saveToPhotos([f]); else downloadBlob(f);
    }
    dlg.close();
  };
  if (!dlg.open) dlg.showModal();
}
async function watchClipPermission() {
  try {
    const st = await navigator.permissions.query({ name: 'clipboard-read' });
    clipPerm = st.state;
    clipReadable = st.state === 'granted';
    st.onchange = () => { clipPerm = st.state; clipReadable = st.state === 'granted'; updateClipUi(); };
  } catch {}
  updateClipUi();
}
async function writeClip(text) {
  if (!navigator.clipboard?.writeText || document.hidden) return false;
  try { await navigator.clipboard.writeText(text); return true; } catch { return false; }
}
async function onClip(peer, msg) {
  const text = String(msg.text || '').slice(0, CLIP_MAX);
  if (!text.trim()) return;
  const pair = clipSync && (await matchPairing(peer.info.id, [].concat(msg.proofs || []).slice(0, 60)));
  if (!pair) {
    // Sync is off here, or the sender isn't paired with us: just show it, like any message
    Messages.add(text, peer.info.name, peer.pairSecret);
    messageSound(peer);
    if (!chatShowing(peer)) messageArrived(peer, text);
    return;
  }
  lastClip = text;
  ClipHistory.add(text, 'in', peer.info.name);
  if (await writeClip(text)) return toast(t('Clipboard from {name} copied', { name: peer.info.name }));
  pendingClip = { peer, text };
  if (document.hidden) notify(t('Clipboard from {name}', { name: peer.info.name }), text.slice(0, 100));
  else showText(peer, text); // iPhone: one tap on Copy
}
// Back in front: copy what arrived meanwhile, and send what was copied elsewhere meanwhile
async function onClipFocus() {
  if (!clipSync) return;
  if (pendingClip && !document.hidden) {
    const { peer, text, blob } = pendingClip;
    pendingClip = null;
    if (blob) {
      if (await writeClipImage(blob)) toast(t('Clipboard from {name} copied', { name: peer.info.name }));
      else showClipImage(peer, blob);
    } else if (await writeClip(text)) toast(t('Clipboard from {name} copied', { name: peer.info.name }));
    else showText(peer, text);
  }
  readClip(false);
}
window.addEventListener('focus', onClipFocus);
document.addEventListener('visibilitychange', () => { if (!document.hidden) setTimeout(onClipFocus, 200); });
setInterval(() => { if (clipSync && !document.hidden) readClip(false); }, CLIP_EVERY);
// Copied on this page (works in every browser, no permission needed)
for (const type of ['copy', 'cut']) {
  document.addEventListener(type, () => setTimeout(() => {
    const el = document.activeElement;
    const text = el && typeof el.selectionStart === 'number' && el.value
      ? el.value.slice(el.selectionStart, el.selectionEnd) : String(document.getSelection() || '');
    sendClip(text);
  }, 0));
}
function updateClipUi() {
  const box = $('#clip-sync');
  if (!box) return;
  box.checked = clipSync;
  const paired = loadPaired().length;
  $('#clip-note').textContent = !paired ? t('Pair your devices first (link button at the top). Clipboard sync only works between paired devices.')
    : clipReadable ? t('This browser sends anything you copy while OmniBeam is the open tab.') + (navigator.clipboard?.read ? ' ' + t('Pictures you copy, like a screenshot, are sent too.') : '')
      : t('This browser only shows OmniBeam what you copy on this page. To send other text, tap Send my clipboard now.');
  // What sync would do right now: who gets it, and whether this browser lets OmniBeam read the clipboard
  const online = [...peers.values()].filter((p) => p.pairSecret).map((p) => p.info.name);
  const lines = [online.length ? t('Paired and online: {names}', { names: online.join(', ') }) : t('No paired device is online right now.')];
  if (clipSync) {
    lines.push(clipPerm === 'granted' ? t('Clipboard access: allowed.')
      : clipPerm === 'denied' ? t('Clipboard access: blocked. Click the icon at the left of the address bar, set Clipboard to Allow, then reload.')
        : clipPerm === 'prompt' ? t('Clipboard access: not allowed yet. Tap Send my clipboard now and choose Allow.')
          : t('This browser only lets OmniBeam read the clipboard when you tap a button.'));
  }
  $('#clip-status').textContent = lines.join(' ');
  $('#clip-now').hidden = !clipSync || !navigator.clipboard?.readText;
  $('#clip-history').checked = ClipHistory.on;
}
// Send my clipboard now: a tap lets every browser read the clipboard (iPhone shows a Paste bubble)
async function sendClipNow() {
  let text;
  // Text or a picture: one look at the clipboard (iPhone shows its Paste bubble once), where the browser can
  try {
    if (navigator.clipboard?.read && window.ClipboardItem) {
      for (const item of await navigator.clipboard.read()) {
        if (item.types.includes('text/plain')) { text = await (await item.getType('text/plain')).text(); break; }
        const type = item.types.find((x) => /^image\//.test(x));
        if (type) {
          const img = await item.getType(type);
          lastClipSig = await clipSig(img);
          watchClipPermission();
          return sendClipImage(img, true);
        }
      }
    }
  } catch {}
  if (text === undefined) {
    try { text = await navigator.clipboard.readText(); } catch { return toast(t('Could not read the clipboard')); }
  }
  watchClipPermission();
  if (!text?.trim()) return toast(t('Your clipboard is empty'));
  sendClip(text, true);
}
async function setClipSync(on) {
  clipSync = on;
  try { localStorage.setItem(CLIP_KEY, on ? 'on' : 'off'); } catch {}
  if (on) {
    await readClip(true); // asks for permission in Chrome and Edge (this runs from the tap)
    await watchClipPermission();
    toast(t('Clipboard sync is on. Turn it on on your other device too.'));
  }
  updateClipUi();
}
if (clipSync) { watchClipPermission(); setTimeout(() => readClip(true), 1000); }

// History: what arrived (files and messages), the photos and videos among them as a gallery, and what this
// device sent (with Send again). Opens on the tab used last.
const HISTORY_TAB_KEY = 'omnibeam-history-tab';
function openHistory() {
  const dlg = $('#dlg-history');
  const box = $('.received:not(.messages):not(.sent-list)', dlg);
  const msgBox = $('.messages', dlg);
  const sentBox = $('.sent-list', dlg);
  const clipBox = $('.clip-list', dlg);
  const galleryBox = $('.gallery', dlg);
  let tab = 'received';
  try { tab = localStorage.getItem(HISTORY_TAB_KEY) || 'received'; } catch {}
  if (!['received', 'gallery', 'sent', 'clips'].includes(tab)) tab = 'received';
  if (openHistory.tab) { tab = openHistory.tab; openHistory.tab = ''; }
  let galleryItems = [];
  let galleryCounted = false;
  // Search: names of files, devices and the words of messages, on the tab that is open (case and accents ignored)
  const search = $('.history-search input', dlg);
  search.value = '';
  let words = [];
  const fold = (x) => String(x || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  const hit = (...parts) => { const all = fold(parts.flat().join(' ')); return words.every((w) => all.includes(w)); };
  let shownCount = 0;
  const when = (at) => new Date(at).toLocaleString([], { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
  const renderReceived = () => {
    box.innerHTML = '';
    msgBox.innerHTML = '';
    Messages.load();
    $('.empty-history', dlg).hidden = History.items.length + Messages.items.length > 0;
    $('.messages-title', dlg).hidden = Messages.items.length === 0;
    const msgs = Messages.items.filter((m) => hit(m.text, m.from));
    const recv = History.items.filter((f) => hit(f.name, f.from, PhotoText.of(f)));
    shownCount = msgs.length + recv.length;
    $('.messages-title', dlg).hidden = msgs.length === 0;
    for (const m of msgs) {
      const item = document.createElement('div');
      item.className = 'item message';
      const info = document.createElement('div');
      info.className = 'info';
      info.innerHTML = '<div class="msg-text"></div><div class="muted"></div>';
      info.children[0].innerHTML = linkify(m.text);
      info.children[1].textContent = `${t('from {name}', { name: m.from })} · ${when(m.at)}`;
      const copy = document.createElement('button');
      copy.className = 'btn small';
      copy.textContent = t('Copy');
      copy.onclick = () => navigator.clipboard.writeText(m.text).then(() => toast(t('Copied to clipboard')), () => toast(t('Could not copy')));
      const del = document.createElement('button');
      del.className = 'btn ghost small';
      del.textContent = t('Delete');
      del.onclick = () => { Messages.remove(m); render(); };
      // Messages are read and answered in the chat of the device: the row (or its Chat button) opens it
      const chat = document.createElement('button');
      chat.className = 'btn small';
      chat.textContent = t('Chat');
      chat.dataset.chat = m.pair ? 'p:' + m.pair : 'n:' + m.from;
      const toChat = () => { dlg.close(); openChatByKey(chat.dataset.chat); };
      chat.onclick = toChat;
      info.classList.add('msg-open');
      info.onclick = (e) => { if (!e.target.closest('a')) toChat(); };
      item.append(info, chat, copy, del);
      msgBox.appendChild(item);
    }
    for (const f of recv) {
      const item = document.createElement('div');
      item.className = 'item';
      const info = document.createElement('div');
      info.className = 'info';
      info.innerHTML = '<div></div><div class="muted"></div>';
      info.children[0].textContent = f.name;
      info.children[1].textContent = `${formatSize(f.size)} · ${t('from {name}', { name: f.from })} · ${when(f.at)}`;
      item.appendChild(info);
      const save = saveButton(f, () => History.blobOf(f).then((blob) => {
        if (blob) return blob;
        toast(t('This file is no longer available')); History.remove(f); render();
        return null;
      }));
      const del = document.createElement('button');
      del.className = 'btn ghost small';
      del.textContent = t('Delete');
      del.onclick = () => { History.remove(f); render(); };
      if (previewKind(f)) item.append(previewButton(f, () => History.blobOf(f).then((blob) => {
        if (blob) return blob;
        toast(t('This file is no longer available')); History.remove(f); render();
        return null;
      })));
      // Send it on to a device here (or back)
      const fwd = document.createElement('button');
      fwd.className = 'btn ghost small';
      fwd.dataset.fwd = f.id || '';
      fwd.textContent = t('Send to…');
      fwd.onclick = () => forwardReceived(f, () => { History.remove(f); render(); });
      item.append(save, fwd, del);
      box.appendChild(item);
    }
  };
  const renderGallery = () => {
    Gallery.clear();
    const items = History.items.filter((f) => hit(f.name, f.from, PhotoText.of(f))).map((f) => ({ name: f.name, mime: f.mime, size: f.size, blob: f.blob, load: () => History.blobOf(f) }));
    galleryItems = Gallery.render(galleryBox, items);
    if (!galleryCounted && galleryItems.length) { galleryCounted = true; wsSend({ type: 'stat', kind: 'gallery' }); }
    $('.empty-gallery', dlg).hidden = galleryItems.length > 0 || words.length > 0;
    shownCount = galleryItems.length;
  };
  const results = { ok: '✓ ' + t('Sent'), declined: t('Declined'), failed: t('Not finished'), cancelled: t('Cancelled') };
  const renderSent = () => {
    Sent.load();
    sentBox.innerHTML = '';
    $('.empty-sent', dlg).hidden = Sent.items.length > 0;
    const list = Sent.items.filter((e) => hit(e.text, e.to, (e.files || []).map((f) => f.name)));
    shownCount = list.length;
    for (const e of list) {
      const item = document.createElement('div');
      item.className = 'item sent ' + (e.result || '');
      const info = document.createElement('div');
      info.className = 'info';
      info.innerHTML = `<div${e.text !== undefined ? ' class="msg-text"' : ''}></div><div class="muted"></div>`;
      const files = e.files || [];
      info.children[0].textContent = e.text !== undefined ? e.text
        : files.length === 1 && e.n === 1 ? files[0].name
        : t('{n} files', { n: e.n }) + ': ' + files.slice(0, 3).map((f) => f.name.split('/').pop()).join(', ') + (e.n > 3 ? '…' : '');
      info.children[1].textContent = [e.text !== undefined ? t('Message') : formatSize(e.bytes || 0), t('to {name}', { name: e.to }), when(e.at), results[e.result] || '', e.result === 'failed' && e.why ? e.why : '']
        .filter(Boolean).join(' · ');
      const again = document.createElement('button');
      again.className = 'btn small';
      again.dataset.again = e.id;
      again.textContent = t('Send again');
      again.title = e.text !== undefined || sentFiles.has(e.id) || e.kept ? '' : t('You will choose the files again');
      again.onclick = () => sendAgain(e);
      const del = document.createElement('button');
      del.className = 'btn ghost small';
      del.textContent = t('Delete');
      del.onclick = () => { Sent.remove(e.id); };
      item.append(info, again, del);
      sentBox.appendChild(item);
    }
  };
  const renderClips = () => {
    ClipHistory.load();
    clipBox.innerHTML = '';
    $('.empty-clips', dlg).hidden = ClipHistory.items.length > 0;
    const clips = ClipHistory.items.filter((c) => hit(c.text, c.who));
    shownCount = clips.length;
    for (const c of clips) {
      const item = document.createElement('div');
      item.className = 'item message clip ' + c.dir;
      const info = document.createElement('div');
      info.className = 'info';
      info.innerHTML = '<div class="msg-text"></div><div class="muted"></div>';
      info.children[0].textContent = c.text.length > 400 ? c.text.slice(0, 400) + '…' : c.text;
      info.children[1].textContent = `${c.dir === 'in' ? '↓ ' + t('from {name}', { name: c.who }) : '↑ ' + t('to {name}', { name: c.who })} · ${when(c.at)}`;
      const copy = document.createElement('button');
      copy.className = 'btn small ghost';
      copy.textContent = t('Copy');
      copy.onclick = () => navigator.clipboard.writeText(c.text).then(() => { lastClip = c.text; toast(t('Copied to clipboard')); }, () => toast(t('Could not copy')));
      const again = document.createElement('button');
      again.className = 'btn small';
      again.dataset.clipAgain = c.id;
      again.textContent = t('Send again');
      again.onclick = () => resendClip(c.text);
      const del = document.createElement('button');
      del.className = 'btn ghost small';
      del.textContent = t('Delete');
      del.onclick = () => ClipHistory.remove(c.id);
      item.append(info, copy, again, del);
      clipBox.appendChild(item);
    }
  };
  const render = () => {
    for (const b of dlg.querySelectorAll('[data-tab]')) b.setAttribute('aria-selected', String(b.dataset.tab === tab));
    for (const pane of dlg.querySelectorAll('[data-pane]')) pane.hidden = pane.dataset.pane !== tab;
    if (tab === 'received') renderReceived();
    if (tab === 'gallery') renderGallery();
    if (tab === 'sent') renderSent();
    if (tab === 'clips') renderClips();
    const count = tab === 'sent' ? Sent.items.length : tab === 'gallery' ? galleryItems.length : tab === 'clips' ? ClipHistory.items.length : History.items.length + Messages.items.length;
    $('.history-note', dlg).textContent = tab === 'clips'
      ? (ClipHistory.on ? t('The last {n} texts sent or received with Clipboard sync, kept only on this device.', { n: CLIPS_MAX }) : t('Clipboard history is off (Settings).'))
      : tab === 'sent'
      ? (window.indexedDB ? t('Kept on this device for {time}, with the files themselves up to 50 MB a send, so Send again works after a reload.', { time: keepText() })
        : t('Names and sizes are kept for {time}. The files themselves only while this page is open.', { time: keepText() }))
      : Store.kind === 'memory'
      ? t('This browser can\'t store files, so this list is cleared when you close or reload the page.')
      : t('Files are kept on this device for {time}.', { time: keepText() });
    $('[data-act=clear]', dlg).hidden = tab === 'gallery' || count === 0;
    // The search box once there is something to search; "No matches" when nothing fits the words
    const anything = History.items.length + Messages.items.length + Sent.items.length + ClipHistory.items.length > 0;
    $('.history-search', dlg).hidden = !anything && !words.length;
    // Search the words in photos too (2026-12-10): offered on Received and Gallery while some photos aren't read yet
    // (made here, not in index.html: the home page keeps under 1500 tags)
    let pw = $('.photo-words', dlg);
    if (!pw) {
      pw = document.createElement('p');
      pw.className = 'photo-words';
      pw.hidden = true;
      pw.innerHTML = '<button type="button" class="btn ghost small" data-act="photo-words"></button> <span class="muted small photo-words-state" role="status"></span>';
      $('.history-none', dlg).after(pw);
    }
    const unread = (tab === 'received' || tab === 'gallery') && PhotoText.able() ? PhotoText.unread(History.items).length : 0;
    pw.hidden = !PhotoText.busy && (!unread || (tab !== 'received' && tab !== 'gallery'));
    if (!PhotoText.busy) $('button', pw).textContent = t('Search the words in {n} photos too', { n: unread });
    $('button', pw).hidden = PhotoText.busy;
    const none = $('.history-none', dlg);
    none.hidden = !words.length || shownCount > 0 || (tab !== 'gallery' && count === 0);
    none.textContent = t('Nothing matches “{q}”', { q: search.value.trim() });
    $('[data-act=gallery-save]', dlg).hidden = tab !== 'gallery' || galleryItems.length === 0;
    $('[data-act=gallery-save]', dlg).textContent = canSaveToPhotos(galleryItems.filter((f) => f.blob)) && galleryItems.every((f) => f.blob)
      ? t('Save all to Photos') : t('Save all');
    Sent.load();
    $('[data-act=export]', dlg).hidden = History.items.length + Messages.items.length + Sent.items.length === 0;
  };
  search.oninput = () => {
    words = fold(search.value).split(/\s+/).filter(Boolean);
    render();
  };
  search.onkeydown = (e) => { if (e.key === 'Escape' && search.value) { e.preventDefault(); e.stopPropagation(); search.value = ''; search.oninput(); } };
  render();
  History.onChange = () => { if (tab !== 'gallery') render(); };
  ClipHistory.onChange = () => { if (tab === 'clips') render(); };
  dlg.onclose = () => { History.onChange = ClipHistory.onChange = null; Gallery.clear(); };
  dlg.onclick = async (e) => {
    if (e.target.closest('[data-act=photo-words]')) {
      const state = $('.photo-words-state', dlg);
      const n = await PhotoText.readAll((done, all) => { state.textContent = done < all ? t('Reading the words in photos… {n} of {all}', { n: done + 1, all }) : ''; render(); });
      state.textContent = n ? '✓ ' + t('Done. You can now search the words in {n} photos.', { n }) : '';
      render();
      return;
    }
    const tabBtn = e.target.closest('[data-tab]');
    if (tabBtn) {
      tab = tabBtn.dataset.tab;
      try { localStorage.setItem(HISTORY_TAB_KEY, tab); } catch {}
      render();
      return;
    }
    const act = e.target.dataset?.act;
    if (act === 'close') dlg.close();
    if (act === 'export') exportHistory();
    if (act === 'clear') {
      if (tab === 'sent') Sent.clear();
      else if (tab === 'clips') ClipHistory.clear();
      else { [...History.items].forEach((f) => History.remove(f)); Messages.clear(); }
      render();
    }
    if (act === 'gallery-save') {
      const btn = e.target;
      // Photos and videos still on disk are read first (they're already read on iPhone, see Gallery.render)
      if (!isIOS) await Promise.all(galleryItems.map(async (f) => { if (!f.blob) f.blob = await f.load(); }));
      const files = galleryItems.filter((f) => f.blob);
      if (files.length) saveAllFiles(files, btn);
    }
  };
  // Arrow keys move between the tabs
  dlg.querySelector('.tabs').onkeydown = (e) => {
    if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return;
    const tabs = [...dlg.querySelectorAll('[data-tab]')];
    const next = tabs[(tabs.indexOf(document.activeElement) + ((e.key === 'ArrowRight') !== (document.documentElement.dir === 'rtl') ? 1 : tabs.length - 1)) % tabs.length];
    next?.focus();
    next?.click();
  };
  dlg.showModal();
}

// ---------- Dialogs ----------
// "Accept files?" with pictures (2026-11-29): the sender makes small pictures of the first photos (96 px JPEG, a few
// KB each) and sends them with its question, so the person sees what they are before accepting. Waits 1.5 s at
// most; older versions of OmniBeam ignore them.
const THUMB_MAX = 6;
async function thumbOf(f) {
  const bmp = await createImageBitmap(f, { imageOrientation: 'from-image' });
  const k = Math.min(1, 96 / Math.max(bmp.width, bmp.height));
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(bmp.width * k));
  c.height = Math.max(1, Math.round(bmp.height * k));
  const g = c.getContext('2d');
  g.fillStyle = '#fff';
  g.fillRect(0, 0, c.width, c.height);
  g.drawImage(bmp, 0, 0, c.width, c.height);
  bmp.close?.();
  const d = c.toDataURL('image/jpeg', 0.6);
  return d.length < 16000 ? d : '';
}
async function requestThumbs(files) {
  const out = [];
  if (typeof createImageBitmap !== 'function') return out;
  const pics = files.map((f, i) => [f, i]).filter(([f]) => /^image\/(jpeg|png|gif|webp|avif|bmp)$/.test(f.type || '') && f.size <= 40 * 1048576).slice(0, THUMB_MAX);
  if (!pics.length) return out;
  const work = (async () => {
    for (const [f, i] of pics) {
      try { const d = await thumbOf(f); if (d) out.push({ i, d }); } catch {}
    }
  })();
  await Promise.race([work, sleep(1500)]);
  return out.slice();
}
// The row of small pictures above a list of files (the Accept window, and the question in a chat)
function thumbStrip(box, files) {
  box.innerHTML = '';
  for (const f of files) {
    if (!f.thumb) continue;
    const img = document.createElement('img');
    img.src = f.thumb;
    img.alt = f.name.split('/').pop();
    img.title = img.alt;
    box.appendChild(img);
  }
  box.hidden = !box.children.length;
  return box;
}
// ---------- Files this device already has (2026-11-29) ----------
// A file that arrives again with the same name and size as one in Received files (the last days, see Keep history)
// is skipped when Settings -> Transfers -> Skip files I already have is on (the default), or when the person leaves
// the tick in "Accept files?". The sender is told this device has all of it (accept.have), so it isn't sent again.
const Dups = {
  KEY: 'omnibeam-skip-dups',
  on() { try { return localStorage.getItem(this.KEY) !== '0'; } catch { return true; } },
  set(on) { try { localStorage.setItem(this.KEY, on ? '1' : '0'); } catch {} },
  find(files) {
    if (!Array.isArray(files) || !files.length) return [];
    History.sync();
    const have = new Set(History.items.filter((h) => h.size > 0).map((h) => `${h.size}|${h.name}`));
    const out = [];
    files.forEach((f, i) => { if (f && f.size > 0 && have.has(`${f.size}|${safePath(String(f.name || ''))}`)) out.push(i); });
    return out;
  },
};
$('#skip-dups').checked = Dups.on();
$('#skip-dups').onchange = (e) => Dups.set(e.target.checked);
// ---------- Sending speed limit (2026-12-09) ----------
// Settings -> Transfers -> Sending speed: at most this many bytes a second leave this device, for all transfers
// together, so a big one doesn't take the whole Wi-Fi. A token bucket: each chunk sent books its time; when the
// booked time runs ahead of the clock, the sending loop waits that long (bursts of up to 250 ms are let through).
const SpeedLimit = {
  KEY: 'omnibeam-speed-limit',
  rate: 0, // bytes a second, 0 = no limit
  due: 0,
  load() { try { this.rate = Math.max(0, Number(localStorage.getItem(this.KEY)) || 0); } catch { this.rate = 0; } },
  set(rate) {
    this.rate = Math.max(0, Number(rate) || 0);
    this.due = 0;
    try { if (this.rate) localStorage.setItem(this.KEY, String(this.rate)); else localStorage.removeItem(this.KEY); } catch {}
  },
  async take(bytes) {
    if (!this.rate) return;
    const now = performance.now();
    this.due = Math.max(this.due, now - 250) + (bytes / this.rate) * 1000;
    const wait = this.due - now;
    if (wait > 4) await sleep(wait);
  },
};
SpeedLimit.load();
$('#speed-limit').value = String(SpeedLimit.rate);
if ($('#speed-limit').value !== String(SpeedLimit.rate)) $('#speed-limit').value = '0';
$('#speed-limit').onchange = (e) => { SpeedLimit.set(e.target.value); toast(SpeedLimit.rate ? t('Sending is limited to {speed}', { speed: `${formatSize(SpeedLimit.rate)}/s` }) : t('Sending speed: no limit')); };
// ---------- Mobile data (2026-12-09) ----------
// Android's Chrome tells a page whether it is on mobile data (navigator.connection.type 'cellular'); iPhones and
// computers don't, so nothing changes there. On mobile data, sending or receiving more than 20 MB asks first
// (Settings -> Transfers -> Mobile data). Wait for Wi-Fi keeps the files here and sends them by itself once the
// phone is on Wi-Fi again (only while this page stays open).
const MobileData = {
  KEY: 'omnibeam-mobile-ask',
  BIG: 20 * 1000 * 1000,
  waiting: [], // [{ id, files, opts }]
  known() { return typeof navigator.connection?.type === 'string'; },
  on() { try { return localStorage.getItem(this.KEY) !== '0'; } catch { return true; } },
  set(on) { try { if (on) localStorage.removeItem(this.KEY); else localStorage.setItem(this.KEY, '0'); } catch {} },
  now() { return navigator.connection?.type === 'cellular'; },
  total(files) { return (files || []).reduce((s, f) => s + (Number(f?.size) || 0), 0); },
  asks(files) { return this.on() && this.now() && this.total(files) > this.BIG; },
  ask(peer, files) {
    let dlg = $('#dlg-mobile');
    if (!dlg) {
      dlg = document.createElement('dialog');
      dlg.id = 'dlg-mobile';
      dlg.setAttribute('aria-labelledby', 'mobile-title');
      dlg.innerHTML = `<h3 id="mobile-title"></h3><p class="mobile-text"></p>
        <div class="row"><button type="button" class="btn ghost" data-act="cancel"></button><button type="button" class="btn ghost" data-act="wait"></button><button type="button" class="btn" data-act="send"></button></div>`;
      document.body.append(dlg);
    }
    $('#mobile-title', dlg).textContent = '📶 ' + t('You are on mobile data');
    $('.mobile-text', dlg).textContent = t('Sending {size} to {name} uses your mobile data.', { size: formatSize(this.total(files)), name: peer.info.name });
    $('[data-act=cancel]', dlg).textContent = t('Cancel');
    $('[data-act=wait]', dlg).textContent = t('Wait for Wi-Fi');
    $('[data-act=send]', dlg).textContent = t('Send now');
    return new Promise((resolve) => {
      const done = (a) => { dlg.onclick = dlg.oncancel = null; if (dlg.open) dlg.close(); resolve(a); };
      dlg.onclick = (e) => { const a = e.target.closest('[data-act]')?.dataset.act; if (a) done(a); };
      dlg.oncancel = () => done('cancel');
      dlg.showModal();
    });
  },
  wait(peer, files, opts = {}) {
    this.waiting.push({ id: peer.info.id, name: peer.info.name, files, opts });
    toast(t('Waiting for Wi-Fi: the files go to {name} as soon as this phone is on Wi-Fi. Keep this page open.', { name: peer.info.name }), 6000);
    this.listen();
  },
  listen() {
    const c = navigator.connection;
    if (!c || this.listening) return;
    this.listening = true;
    c.addEventListener('change', () => this.check());
  },
  check() {
    if (this.now() || !this.waiting.length) return;
    const list = this.waiting.splice(0);
    for (const w of list) {
      const p = peers.get(w.id) || [...peers.values()].find((x) => x.info.name === w.name);
      if (!p) { toast(t('{name} is not here any more, so the files waiting for Wi-Fi were not sent.', { name: w.name }), 6000); continue; }
      toast(t('On Wi-Fi now: sending to {name}', { name: p.info.name }));
      p.sendFiles(w.files, { ...w.opts, mobileOk: true });
    }
  },
};
$('#mobiledata-section').hidden = !MobileData.known();
$('#mobiledata-ask').checked = MobileData.on();
$('#mobiledata-ask').onchange = (e) => MobileData.set(e.target.checked);
// dups: the indexes of files this device already has (see Dups); the window offers to skip them
function askAccept(peer, files, dups = []) {
  peer.acceptSkip = null;
  peer.acceptPick = null;
  if (chatShowing(peer) && window.Chat.ask) return window.Chat.ask(peer, files);
  const dlg = $('#dlg-request');
  $('.who', dlg).textContent = peer.info.name;
  thumbStrip($('.req-thumbs', dlg), files);
  const list = $('.file-list', dlg);
  list.innerHTML = '';
  const shown = files.length > 60 ? files.slice(0, 50) : files;
  const rows = shown.map((f, i) => [f.name + (dups.includes(i) ? ` (${t('already here')})` : ''), formatSize(f.size)]);
  const dupBox = $('.req-dups', dlg);
  dupBox.hidden = !dups.length;
  if (dups.length) {
    $('span', dupBox).textContent = t('Skip {n} file(s) you already have (same name and size)', { n: dups.length });
    $('#req-skip').checked = Dups.on();
  }
  if (shown.length < files.length) {
    rows.push([t('… and {n} more', { n: files.length - shown.length }), formatSize(files.slice(shown.length).reduce((s, f) => s + f.size, 0))]);
  }
  if (files.length > 1) rows.push([t('{n} files in total', { n: files.length }), formatSize(files.reduce((s, f) => s + f.size, 0))]);
  const mob = $('.req-mobile', dlg);
  mob.hidden = !MobileData.asks(files);
  if (!mob.hidden) mob.textContent = '📶 ' + t('You are on mobile data: accepting uses {size} of it.', { size: formatSize(MobileData.total(files)) });
  // Pick which files to take (2026-12-11, as LocalSend and Quick Share do): a tick box on each file when there are a
  // few; the ones taken off are skipped like files this device already has (the sender sends only the rest)
  const pickable = files.length > 1 && shown.length === files.length;
  const acceptBtn = $('[data-act=accept]', dlg);
  acceptBtn.disabled = false;
  rows.forEach(([name, size], i) => {
    const li = document.createElement('li');
    li.innerHTML = '<span></span><span></span>';
    if (pickable && i < files.length) {
      li.innerHTML = '<label class="req-pick-row"><input type="checkbox" class="req-pick" checked> <span></span></label><span></span>';
      li.querySelector('.req-pick').dataset.i = i;
      li.querySelector('label span').textContent = name;
    } else li.children[0].textContent = name;
    li.lastElementChild.textContent = size;
    if (pickable && i === files.length) li.className = 'req-pick-total';
    list.appendChild(li);
  });
  if (pickable) {
    if (!document.getElementById('req-pick-style')) {
      const st = document.createElement('style');
      st.id = 'req-pick-style';
      st.textContent = '.req-pick-row{display:flex;align-items:center;gap:8px;min-width:0;overflow:hidden;font-weight:700;cursor:pointer}.req-pick-row span{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.req-pick{flex:none;width:18px;height:18px;margin:0}.file-list li.off .req-pick-row span{opacity:.5;text-decoration:line-through}';
      document.head.appendChild(st);
    }
    list.onchange = () => {
      const picks = [...list.querySelectorAll('.req-pick')];
      const on = picks.filter((b) => b.checked).map((b) => Number(b.dataset.i));
      picks.forEach((b) => b.closest('li').classList.toggle('off', !b.checked));
      const total = list.querySelector('.req-pick-total');
      const size = formatSize(on.reduce((s, i) => s + files[i].size, 0));
      if (total) {
        total.firstElementChild.textContent = on.length === files.length ? t('{n} files in total', { n: files.length }) : t('{n} of {total} files picked', { n: on.length, total: files.length });
        total.lastElementChild.textContent = size;
      }
      acceptBtn.disabled = !on.length;
      acceptBtn.title = on.length ? '' : t('Pick at least one file');
    };
  } else list.onchange = null;
  return new Promise((resolve) => {
    // The sender can cancel while we're still asking
    const finish = (ok) => {
      peer.asking = null;
      if (dups.length) peer.acceptSkip = $('#req-skip').checked;
      peer.acceptPick = pickable ? [...list.querySelectorAll('.req-pick')].filter((b) => !b.checked).map((b) => Number(b.dataset.i)) : null;
      if (peer.acceptPick && !peer.acceptPick.length) peer.acceptPick = null;
      if (dlg.open) dlg.close();
      resolve(ok);
    };
    peer.asking = finish;
    dlg.onclick = (e) => {
      const act = e.target.dataset?.act;
      if (act) finish(act === 'accept');
    };
    dlg.oncancel = () => finish(false);
    dlg.showModal();
  });
}

function downloadBlob(file) {
  const url = URL.createObjectURL(file.blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = file.name.split('/').pop(); // a file from a folder: just its own name
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60000);
}

// iPhone and iPad: Safari puts every download in the Files app, never in Photos, and a web page can't write to
// Photos itself. The share sheet can: it offers "Save Image" / "Save Video" (and still "Save to Files"), so
// received photos and videos are handed to it instead of downloaded. Must run straight from a tap.
const MEDIA_TYPES = { jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', gif: 'image/gif', webp: 'image/webp',
  heic: 'image/heic', heif: 'image/heif', avif: 'image/avif', mp4: 'video/mp4', mov: 'video/quicktime', m4v: 'video/x-m4v' };
const mediaType = (f) => (/^(image|video)\//.test(f.mime || '') ? f.mime : MEDIA_TYPES[(f.name.match(/\.(\w+)$/) || [])[1]?.toLowerCase()]);
const toShareFile = (f) => new File([f.blob], f.name.split('/').pop(), { type: mediaType(f) });
// What a received file can be previewed as before saving it (the preview itself is in media.js)
const TEXT_EXT = /\.(txt|log|md|markdown|csv|tsv|json|xml|ya?ml|toml|ini|cfg|conf|env|properties|js|mjs|cjs|ts|tsx|jsx|py|rb|go|rs|java|kt|kts|c|h|cc|cpp|hpp|cs|php|swift|sh|bash|zsh|ps1|bat|cmd|sql|html?|css|scss|less|vue|svelte|lua|r|dart|pl|gradle|dockerfile|gitignore|srt|vtt)$/i;
function previewKind(f) {
  const mime = f.mime || f.type || '';
  const name = f.name || '';
  if (/^image\/(jpeg|png|gif|webp|avif|bmp|svg\+xml)$/.test(mime) || /\.(jpe?g|png|gif|webp|avif|bmp)$/i.test(name)) return 'image';
  if (/^video\//.test(mime) || /\.(mp4|m4v|mov|webm)$/i.test(name)) return 'video';
  if (/^audio\//.test(mime) || /\.(mp3|m4a|aac|wav|ogg|oga|opus|flac)$/i.test(name)) return 'audio';
  if (mime === 'application/pdf' || /\.pdf$/i.test(name)) return 'pdf';
  // Word and Excel (office.js reads them here)
  if ((/\.(docx|xlsx)$/i.test(name) || /wordprocessingml\.document|spreadsheetml\.sheet/.test(mime)) && typeof DecompressionStream === 'function') return 'office';
  if (/^text\//.test(mime) || /^application\/(json|xml|javascript|x-sh|sql|x-yaml|toml)/.test(mime) || TEXT_EXT.test(name) || /(^|\/)(Dockerfile|Makefile|\.env[\w.]*)$/.test(name)) return 'text';
  return '';
}
// ---------- Subtitles (2026-12-10) ----------
// A video plays with the .srt or .vtt file of the same name that came with it ("film.srt", "film.en.srt"): in
// Preview, in the Received window and in TV mode. SRT is turned into WebVTT (what browsers play) on the device.
const Subs = {
  base: (n) => String(n || '').split('/').pop().replace(/\.[^.]+$/, '').toLowerCase(),
  is: (n) => /\.(srt|vtt)$/i.test(n || ''),
  code: (n) => (/\.([a-z]{2,3})\.(srt|vtt)$/i.exec(n || '') || [])[1]?.toLowerCase() || '',
  // The subtitle files for video f among list (items with name, and blob or id), the page's language first
  find(f, list) {
    const b = this.base(f.name);
    const lang = document.documentElement.lang || 'en';
    return list.filter((x) => x && x !== f && this.is(x.name) && (x.size || 0) <= 2 * 1048576 && (this.base(x.name) === b || this.base(x.name).startsWith(b + '.')))
      .sort((x, y) => (this.code(y.name) === lang) - (this.code(x.name) === lang));
  },
  vtt(bytes) {
    const lang = document.documentElement.lang || 'en';
    let text;
    try { text = new TextDecoder('utf-8', { fatal: true }).decode(bytes); } catch {
      text = new TextDecoder(['ar', 'fa', 'ur'].includes(lang) ? 'windows-1256' : lang === 'ru' ? 'windows-1251' : 'windows-1252').decode(bytes);
    }
    text = text.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
    return /^WEBVTT/.test(text) ? text : 'WEBVTT\n\n' + text.replace(/(\d{1,2}:\d{2}:\d{2}),(\d{3})/g, '$1.$2');
  },
  // Add the tracks to a <video>; list defaults to the received files. Returns how many were added.
  async attach(video, f, list = History.items) {
    const subs = this.find(f, list);
    for (const [n, s] of subs.entries()) {
      const blob = s.blob || (await History.blobOf(s));
      if (!blob) continue;
      const url = URL.createObjectURL(new Blob([this.vtt(new Uint8Array(await blob.arrayBuffer()))], { type: 'text/vtt' }));
      const code = this.code(s.name);
      const track = Object.assign(document.createElement('track'), { kind: 'subtitles', src: url, label: code ? code.toUpperCase() : t('Subtitles'), srclang: code || document.documentElement.lang || 'en' });
      if (!n) {
        track.default = true;
        track.addEventListener('load', () => { track.track.mode = 'showing'; });
      }
      video.appendChild(track);
    }
    return subs.length;
  },
};
window.Subs = Subs;

// ---------- Find photos by the words in them (2026-12-10) ----------
// The words in received photos (screenshots, receipts, notes) are read on this device (ocr.js) when asked, and kept
// here (folded to lower case, at most 1500 letters a photo) so the history search finds them.
const PhotoText = {
  KEY: 'omnibeam-photo-text',
  busy: false,
  map: null,
  fold: (x) => String(x || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/\s+/g, ' ').trim().slice(0, 1500),
  all() {
    if (!this.map) { try { this.map = JSON.parse(localStorage.getItem(this.KEY)) || {}; } catch { this.map = {}; } }
    return this.map;
  },
  of(f) { return (f && f.id && this.all()[f.id]) || ''; },
  able: () => typeof WebAssembly === 'object' && !IS_TV,
  photo: (f) => !!f.id && (f.size || 0) <= 20 * 1048576 && (/^image\/(jpeg|png|webp|bmp|gif)$/.test(f.mime || '') || /\.(jpe?g|png|webp|bmp|gif)$/i.test(f.name || '')),
  unread(items) { const m = this.all(); return items.filter((f) => this.photo(f) && !(f.id in m)); },
  save() {
    const m = this.all();
    const ids = new Set(History.items.map((f) => f.id).filter(Boolean));
    for (const k of Object.keys(m)) if (!ids.has(k)) delete m[k];
    try { localStorage.setItem(this.KEY, JSON.stringify(m)); } catch {}
  },
  // Read the photos not read yet; onStep(done, all) after each. Returns how many were read.
  async readAll(onStep = () => {}) {
    if (this.busy) return 0;
    this.busy = true;
    const list = this.unread(History.items);
    try {
      await loadOcr();
      for (const [n, f] of list.entries()) {
        onStep(n, list.length);
        let text = null;
        try {
          const blob = await History.blobOf(f);
          if (blob) text = await window.Ocr.read(blob);
        } catch {}
        // A photo that couldn't be opened or read is tried again next time
        if (text != null) this.all()[f.id] = this.fold(text);
        if (n % 5 === 4) this.save();
      }
      onStep(list.length, list.length);
      return list.length;
    } finally {
      this.busy = false;
      this.save();
    }
  },
};
window.PhotoText = PhotoText;

function previewButton(f, load) {
  const btn = document.createElement('button');
  btn.className = 'btn ghost small';
  btn.textContent = t('Preview');
  btn.onclick = () => media('preview')(f, load).catch(() => {});
  return btn;
}
function canSaveToPhotos(files) {
  if (!isIOS || !navigator.canShare || !files.length || !files.every(mediaType)) return false;
  try { return navigator.canShare({ files: files.map(toShareFile) }); } catch { return false; }
}
function saveToPhotos(files) {
  navigator.share({ files: files.map(toShareFile) }).catch((err) => {
    if (err.name === 'AbortError') return; // the menu was closed
    toast(t('Could not open the Photos menu, so it was saved to Files instead'));
    files.forEach((f, i) => setTimeout(() => downloadBlob(f), i * 300));
  });
}
// The Save button of one received file: "Save to Photos" for photos and videos on iPhone and iPad.
// A file from the saved history is read from storage first (on iPhone right away, so the tap can open the menu).
function saveButton(f, loadBlob) {
  const btn = document.createElement('button');
  btn.className = 'btn small';
  const photos = isIOS && !!navigator.canShare && !!mediaType(f) && (!f.blob || canSaveToPhotos([f]));
  btn.textContent = photos ? t('Save to Photos') : t('Save');
  let blob = f.blob;
  const load = () => blob || (blob = loadBlob().then((b) => (blob = b)));
  if (photos && !blob) load();
  btn.onclick = async () => {
    const b = blob instanceof Blob ? blob : await load();
    if (!b) return;
    if (photos) saveToPhotos([{ name: f.name, mime: f.mime, blob: b }]);
    else downloadBlob({ name: f.name, blob: b });
  };
  return btn;
}

// Size line of a received file, with the result of the "file intact" check once there is one
const intactEls = new WeakMap();
function showIntact(f) {
  const el = intactEls.get(f);
  if (!el) return;
  el.textContent = formatSize(f.size);
  el.classList.toggle('intact', f.intact === true);
  el.classList.toggle('damaged', f.intact === false);
  if (f.intact === true) el.textContent += ` · ✓ ${t('Intact')}`;
  if (f.intact === false) el.textContent += ` · ⚠ ${t('Damaged: ask for it again')}`;
  el.title = f.intact === true ? t('Checked: every byte matches the original') : '';
}
function showReceived(peer, files) {
  if (IS_TV) {
    if (window.Tv) return window.Tv.received(peer, files);
    return void loadTv().then(() => window.Tv.received(peer, files), () => {});
  }
  const dlg = $('#dlg-received');
  $('.who', dlg).textContent = peer.info.name;
  const box = $('.received', dlg);
  box.innerHTML = '';
  for (const f of files) {
    const item = document.createElement('div');
    item.className = 'item';
    const kind = (f.mime || '').split('/')[0];
    if (kind === 'image') {
      const img = document.createElement('img');
      img.src = URL.createObjectURL(f.blob);
      img.alt = '';
      item.appendChild(img);
    } else if (kind === 'video' || kind === 'audio') {
      // Play received videos and audio right in the dialog
      const media = document.createElement(kind);
      media.controls = true;
      media.preload = 'metadata';
      media.playsInline = true;
      media.src = URL.createObjectURL(f.blob);
      media.className = 'preview-media';
      item.classList.add('has-media');
      item.appendChild(media);      if (kind === 'video') Subs.attach(media, f, [...files, ...History.items]).catch(() => {});
    }
    const info = document.createElement('div');
    info.className = 'info';
    info.innerHTML = '<div></div><div class="muted"></div>';
    info.children[0].textContent = f.name;
    intactEls.set(f, info.children[1]);
    showIntact(f);
    item.appendChild(info);
    if (['pdf', 'text', 'office'].includes(previewKind(f))) item.appendChild(previewButton(f));
    // A PDF on a computer: show it as slides (a phone can be the remote)
    if (previewKind(f) === 'pdf' && !isPhone) {
      const pres = document.createElement('button');
      pres.className = 'btn ghost small';
      pres.textContent = t('Present');
      pres.onclick = () => { dlg.close(); loadRemote().then(() => window.Remote.present([f], peer), (err) => toast(err.message)); };
      item.appendChild(pres);
    }
    if (kind === 'image' && CAN_COPY_IMAGE) {
      const copy = document.createElement('button');
      copy.className = 'btn ghost small';
      copy.textContent = t('Copy');
      copy.onclick = () => copyImage(f.blob);
      item.appendChild(copy);
    }
    item.appendChild(saveButton(f));
    box.appendChild(item);
  }
  // iPhone and iPad: photos and videos go to Photos through the share sheet (see saveToPhotos)
  const toPhotos = canSaveToPhotos(files);
  const anyPhotos = toPhotos || files.some((f) => canSaveToPhotos([f]));
  let hint = $('.photos-hint', dlg);
  if (!hint) {
    hint = document.createElement('p');
    hint.className = 'muted photos-hint';
    box.after(hint);
  }
  hint.hidden = !anyPhotos;
  hint.textContent = t('In the menu that opens, tap “Save Image” or “Save Video” to put it in Photos.');
  const saveAll = $('[data-act=save-all]', dlg);
  const asZip = !toPhotos && (files.length > 1 || files.some((f) => f.name.includes('/')));
  saveAll.textContent = toPhotos ? (files.length > 1 ? t('Save all to Photos') : t('Save to Photos'))
    : asZip ? t('Save all as ZIP') : t('Save');
  // Several photos or videos: see them one by one, full size
  const media = files.filter(isMediaFile);
  $('[data-act=gallery]', dlg).hidden = media.length < 2;
  // A phone getting several photos and videos (or a folder of them): straight into its gallery, as one album
  const albumBtn = $('[data-act=album-save]', dlg);
  albumBtn.hidden = !isPhone || media.length < 2;
  albumBtn.disabled = false;
  albumBtn.textContent = t('Save to gallery as an album');
  albumBtn.onclick = () => saveAlbum(media, albumBtn);
  // Save to a folder is on, but the browser wants a tap to let OmniBeam write there again: "Save to {folder}"
  const folderBtn = $('[data-act=folder-save]', dlg);
  folderBtn.hidden = !SaveFolder.on();
  folderBtn.disabled = false;
  if (!folderBtn.hidden) folderBtn.textContent = t('Save to {folder}', { folder: SaveFolder.name() });
  folderBtn.onclick = () => SaveFolder.saveNow(peer, files).then((r) => { if (r && r.all) dlg.close(); }, (err) => toast(err.message));
  dlg.onclick = async (e) => {
    const act = e.target.dataset?.act;
    if (act === 'close') { dlg.querySelectorAll('video, audio').forEach((m) => m.pause()); dlg.close(); }
    if (act === 'gallery') { dlg.querySelectorAll('video, audio').forEach((m) => m.pause()); Gallery.view(media, 0); }
    if (act === 'save-all') {
      await saveAllFiles(files, saveAll);
      dlg.querySelectorAll('video, audio').forEach((m) => m.pause());
      dlg.close();
    }
  };
  showLoop(dlg);
  if (!dlg.open) dlg.showModal();
  chime();
  // Save on the notification saves these (the newest ones from this device)
  const key = chatKey(chatWho(peer));
  lastReceived.set(key, files);
  notify(t('Received files from {name}', { name: peer.info.name }), files.map((f) => f.name).join(', '), { chat: key, actions: ['save', 'open'], always: WatchNotes.on() });
}

// "Worked well? Tell a friend" card in the received-files dialog: from the second time files arrive, then at most
// every 14 days, never after "Not now" three times. Offers the app that fits this device (Windows app, Chrome
// extension, or installing the site on a phone) unless OmniBeam already runs as an installed app.
const LOOP_KEY = 'omnibeam-loop';
const RATE_WINDOWS_STORE = 'ms-windows-store://review/?ProductId=9PLR2PMX3SQZ';
const RATE_WINDOWS_WEB = 'https://apps.microsoft.com/detail/9PLR2PMX3SQZ';
const RATE_CHROME = 'https://chromewebstore.google.com/detail/dgcknmaoidknhocfgdoglmmpophmilki/reviews';
function showLoop(dlg) {
  const box = $('.loop', dlg);
  // The GitHub star note takes this card's place the one time it shows
  if (showStar(dlg)) { box.hidden = true; return; }
  let st = {};
  try { st = JSON.parse(localStorage.getItem(LOOP_KEY) || '{}') || {}; } catch {}
  st.n = (st.n || 0) + 1;
  const save = () => { try { localStorage.setItem(LOOP_KEY, JSON.stringify(st)); } catch {} };
  const show = st.n >= 2 && (st.no || 0) < 3 && Date.now() - (st.at || 0) > 14 * 86400000;
  box.hidden = !show;
  if (show) st.at = Date.now();
  save();
  if (!show) return;
  const ua = navigator.userAgent;
  const standalone = matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
  const phone = isIOS || /Android/.test(ua);
  const chromium = /Chrome\//.test(ua) && !/OPR\/|SamsungBrowser/.test(ua);
  const storeApp = standalone && /Windows/.test(ua) && !phone;
  $('[data-app=windows]', box).hidden = standalone || phone || IN_APP || !/Windows/.test(ua);
  $('[data-app=chrome]', box).hidden = phone || !chromium || extensionHere || /Windows/.test(ua) && !standalone;
  // Android: the app (stays online in the background) rather than adding the site to the home screen
  const android = /Android/.test(ua) && !IN_APP && !standalone;
  $('[data-app=android]', box).hidden = !android;
  $('[data-act=install]', box).hidden = standalone || !phone || android || IN_APP;
  // "Rate OmniBeam" only where there's a store page to rate it on: the Windows app (Microsoft Store), or Chrome
  // with the OmniBeam extension (Chrome Web Store)
  const rate = $('[data-app=rate]', box);
  rate.href = storeApp ? RATE_WINDOWS_WEB : RATE_CHROME;
  rate.hidden = !storeApp && !(extensionHere && chromium && !phone);
  box.onclick = async (e) => {
    if (storeApp && e.target.closest('[data-app=rate]')) return openWindowsReview(e);
    const act = e.target.closest('[data-act]')?.dataset.act;
    if (act === 'tell') tellFriend();
    if (act === 'install') window.dispatchEvent(new Event('omnibeam-install'));
    if (act === 'loop-no') { st.no = (st.no || 0) + 1; save(); box.hidden = true; }
  };
}

// "OmniBeam is free and open source. A star on GitHub helps…" in the received-files dialog: once per device, the
// third time files arrive. Either button (or showing it once) means it never comes back. TV mode has its own page.
const STAR_KEY = 'omnibeam-star';
function showStar(dlg) {
  const box = $('.star-note', dlg);
  if (!box) return false;
  let st = {};
  try { st = JSON.parse(localStorage.getItem(STAR_KEY) || '{}') || {}; } catch {}
  if (st.done) { box.hidden = true; return false; }
  st.n = (st.n || 0) + 1;
  const show = st.n >= 3;
  if (show) st.done = 1;
  try { localStorage.setItem(STAR_KEY, JSON.stringify(st)); } catch {}
  box.hidden = !show;
  box.onclick = (e) => {
    const act = e.target.closest('[data-act]')?.dataset.act;
    if (act === 'star' || act === 'star-no') box.hidden = true;
  };
  return show;
}

// ---------- Share menu (Android, when OmniBeam is installed as an app) ----------
// sw.js receives the shared files and opens /?share=1; the next tapped device gets them.
let shared = null; // { files, text }
async function loadShared() {
  if (!/[?&]share=1/.test(location.search)) return;
  history.replaceState(null, '', location.pathname + location.hash);
  try {
    const db = await new Promise((resolve, reject) => {
      const r = indexedDB.open('omnibeam-share', 1);
      r.onupgradeneeded = () => r.result.createObjectStore('shared');
      r.onsuccess = () => resolve(r.result);
      r.onerror = () => reject(r.error);
    });
    const item = await new Promise((resolve, reject) => {
      const tx = db.transaction('shared', 'readwrite');
      const st = tx.objectStore('shared');
      const g = st.get('pending');
      st.delete('pending');
      tx.oncomplete = () => resolve(g.result);
      tx.onerror = () => reject(tx.error);
    });
    db.close();
    if (item && (item.files?.length || item.text)) setShared({ files: item.files || [], text: item.text || '' });
  } catch (err) {
    console.warn('Could not read shared files', err);
  }
}
function setShared(item) {
  shared = item;
  const banner = $('#share-banner');
  banner.hidden = !item;
  if (!item) return;
  $('span', banner).textContent = item.ring ? t('Tap a device to ring it')
    : item.files.length ? t('Tap a device to send {n} shared file(s)', { n: item.files.length })
    : t('Tap a device to send the shared text');
}
// The apps hand over files and text to send (apps/android omnibeam-app.js, apps/windows preload.js): from another
// app's Share menu, File Explorer, a tile, a keyboard shortcut… With `to` (a paired device's id, from the Android
// widget, or '@shots' for a new screenshot) they go straight to that device; else the next tapped device gets them.
window.omnibeamShared = (files, text, to) => {
  files = files || [];
  text = text || '';
  if (to === '@shots') { AppBridge.sendTo(AppBridge.shotsTo(), files, text); return; }
  if (to && AppBridge.sendTo(to, files, text)) return;
  if (files.length || text) setShared({ files, text });
};
function sendShared(peer) {
  // "Ring a device" from the app icon: this is the one
  if (shared.ring) { setShared(null); return ringDevice(peer); }
  if (peer.busy) return toast(t('Transfer in progress…'));
  const { files, text } = shared;
  setShared(null);
  // Text shared together with files (e.g. a caption) goes as a message after the files
  if (files.length) peer.sendFiles(files).then(() => text && peer.sendText(text));
  else if (text) peer.sendText(text);
}

// ---------- Send to a person (2026-12-11) ----------
// A paired device can be marked as someone's ("Whose device is this?" in More…; kept in its pairing, on this device
// only). "Send to all of Sara's devices" then offers the files to every one of them that is here; the first one to
// tap Accept gets them, and the offer goes away on the others.
const People = {
  of(peer) { return (peer?.pairSecret && loadPaired().find((p) => p.secret === peer.pairSecret)?.person) || ''; },
  names() { return [...new Set(loadPaired().map((p) => p.person).filter(Boolean))].sort(); },
  // The devices of this person that are here now
  online(name) {
    const mine = new Set(loadPaired().filter((p) => p.person === name).map((p) => p.secret));
    return [...peers.values()].filter((p) => p.pairSecret && mine.has(p.pairSecret));
  },
  count(name) { return loadPaired().filter((p) => p.person === name).length; },
  set(peer, name) {
    name = String(name || '').replace(/\s+/g, ' ').trim().slice(0, 40);
    updatePairing(peer.pairSecret, { person: name || undefined });
    toast(name ? t('{device} is now one of {person}\'s devices', { device: peer.info.name, person: name }) : t('{device} is no longer marked as anyone\'s', { device: peer.info.name }));
  },
  // A small window: type the name (or pick one already used)
  ask(peer) {
    let dlg = document.getElementById('dlg-person');
    if (!dlg) {
      dlg = document.createElement('dialog');
      dlg.id = 'dlg-person';
      dlg.className = 'small-dialog';
      dlg.innerHTML = `<form method="dialog"><h3 class="person-title"></h3><p class="muted person-about"></p>
        <label class="field"><span class="person-label"></span><input type="text" id="person-name" maxlength="40" list="person-list" autocomplete="off"></label>
        <datalist id="person-list"></datalist>
        <div class="row"><button type="button" class="btn ghost" data-act="cancel"></button><button type="button" class="btn ghost" data-act="clear"></button><button type="submit" class="btn" data-act="save"></button></div></form>`;
      document.body.appendChild(dlg);
    }
    $('.person-title', dlg).textContent = t('Whose device is this?');
    $('.person-about', dlg).textContent = t('Then you can send to the person: all of their devices that are here are offered the files, and the first one to accept gets them.');
    $('.person-label', dlg).textContent = t('Name of the person');
    $('[data-act=cancel]', dlg).textContent = t('Cancel');
    $('[data-act=clear]', dlg).textContent = t('Remove');
    $('[data-act=save]', dlg).textContent = t('Save');
    const input = $('#person-name', dlg);
    input.placeholder = t('For example: Sara');
    input.value = this.of(peer);
    $('[data-act=clear]', dlg).hidden = !input.value;
    const list = $('#person-list', dlg);
    list.innerHTML = '';
    for (const n of this.names()) list.appendChild(new Option(n));
    dlg.onclick = (e) => {
      const act = e.target.closest('[data-act]')?.dataset.act;
      if (act === 'cancel') dlg.close();
      if (act === 'clear') { this.set(peer, ''); dlg.close(); }
    };
    $('form', dlg).onsubmit = (e) => {
      e.preventDefault();
      if (!input.value.trim()) return input.focus();
      this.set(peer, input.value);
      dlg.close();
    };
    dlg.showModal();
    input.focus();
  },
  pick(name) {
    const input = document.createElement('input');
    input.type = 'file';
    input.multiple = true;
    input.onchange = () => { const files = [...input.files]; if (files.length) this.send(name, files); };
    input.click();
  },
  async send(name, files) {
    const list = this.online(name);
    if (!list.length) return toast(t('None of {person}\'s devices are here right now', { person: name }));
    if (!(await confirmRights())) return;
    wsSend({ type: 'stat', kind: 'person' });
    if (list.length === 1) return list[0].sendFiles(files);
    let taken = null;
    toast(t('Offered to {n} of {person}\'s devices. The first to accept gets the files.', { n: list.length, person: name }), 5000);
    for (const peer of list) {
      peer.sendFiles(files, {
        onAccept: (p) => {
          if (taken) return;
          taken = p;
          toast(t('{device} took the files for {person}', { device: p.info.name, person: name }), 4000);
          // The offer goes away on the others (still waiting for an answer)
          for (const o of list) if (o !== p && o.busy && o.acceptWaiter && !o.sending) o.abort('Transfer cancelled');
        },
      });
    }
  },
};
window.People = People;
// More… buttons that are made here, not in index.html (the home page keeps under 1500 tags): Control this computer,
// its sound on a phone, whose device this is, and Send to that person
function moreButtons(dlg) {
  const grid = $('.action-grid', dlg);
  if ($('[data-act=pc]', grid)) return;
  const ICONS = {
    pc: 'M2 4h20v12H2zM8 20h8M12 16v4M9 9l2 2 4-4',
    speaker: 'M11 5 6 9H2v6h4l5 4zM15.5 8.5a5 5 0 0 1 0 7M19 5a10 10 0 0 1 0 14',
    'person-set': 'M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM4 21a8 8 0 0 1 16 0',
    'person-send': 'M9 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM2 21a7 7 0 0 1 14 0M17 8l4 4-4 4M21 12h-6',
    phone: 'M7 2h10v20H7zM11 18h2M10 8l4 2-4 2z',
  };
  const after = $('[data-act=webcam]', grid);
  let at = after;
  for (const [act, d] of Object.entries(ICONS)) {
    const b = document.createElement('button');
    b.type = 'button';
    b.dataset.act = act;
    b.hidden = true;
    b.innerHTML = `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${d}"/></svg><span></span>`;
    at.after(b);
    at = b;
  }
}

// Everything that can be sent to a device, from the card's ⋯ or "More…" button or a long press on a phone
function openActions(peer) {
  const dlg = $('#dlg-actions');
  $('.who', dlg).textContent = peer.info.name;
  $('[data-act=folder]', dlg).hidden = !CAN_PICK_FOLDER;
  $('[data-act=voice]', dlg).hidden = !window.MediaRecorder || !navigator.mediaDevices?.getUserMedia;
  // Phones and tablets can't share their screen from a browser; they can still watch one
  $('[data-act=screen]', dlg).hidden = !navigator.mediaDevices?.getDisplayMedia || isPhone;
  // A phone as a webcam or mic: on the phone ("Be its webcam or mic"), or on a computer for a phone's card
  const camBtn = $('[data-act=webcam]', dlg);
  camBtn.hidden = !window.RTCPeerConnection || (isPhone ? !navigator.mediaDevices?.getUserMedia : deviceType(peer.info.device) !== 'mobile');
  $('span', camBtn).textContent = isPhone ? t('Be its webcam or mic') : t('Use as webcam or mic');
  // Looking in a folder another device shares: only between paired devices
  $('[data-act=browse]', dlg).hidden = !peer.pairSecret;
  $('[data-act=pbackup]', dlg).hidden = !peer.pairSecret || !window.crypto?.subtle;
  // Send a link that opens there; and, for a paired device, whether its links open here by themselves
  $('[data-act=link]', dlg).hidden = peer.isTv || IS_TV;
  const linksBtn = $('[data-act=links]', dlg);
  linksBtn.hidden = !peer.pairSecret || IS_TV || openLinksAuto;
  $('span', linksBtn).textContent = linksFrom(peer) ? t('Stop opening its links') : t('Open its links by themselves');
  // Favorite: paired devices only
  const favBtn = $('[data-act=fav]', dlg);
  favBtn.hidden = !peer.pairSecret || IS_TV;
  $('span', favBtn).textContent = Fav.has(peer) ? t('Remove from favorites') : t('Add to favorites');
  favBtn.classList.toggle('on', Fav.has(peer));
  $('[data-act=safety]', dlg).hidden = !window.crypto?.subtle || IS_TV;
  $('[data-act=board]', dlg).hidden = peer.isTv || IS_TV || !window.PointerEvent;
  $('[data-act=watch]', dlg).hidden = peer.isTv || IS_TV;
  $('[data-act=tv-remote]', dlg).hidden = !peer.isTv;
  // The remote of a computer's slides and videos (a TV has its own remote above)
  $('[data-act=remote]', dlg).hidden = peer.isTv || IS_TV || deviceType(peer.info.device) === 'mobile';
  // 2026-12-11: control a computer (its OmniBeam app does it), its sound on a phone, Send to a person
  moreButtons(dlg);
  const desktop = !peer.isTv && deviceType(peer.info.device) !== 'mobile';
  const pcBtn = $('[data-act=pc]', dlg);
  pcBtn.hidden = IS_TV || !desktop || !peer.pairSecret;
  $('span', pcBtn).textContent = t('Control this computer');
  const sndBtn = $('[data-act=speaker]', dlg);
  sndBtn.hidden = IS_TV || peer.isTv || !window.RTCPeerConnection || (isPhone ? !desktop : (desktop || !navigator.mediaDevices?.getDisplayMedia));
  $('span', sndBtn).textContent = isPhone ? t('Play its sound here') : t('Play my sound on it');
  const who = People.of(peer);
  const setBtn = $('[data-act=person-set]', dlg);
  setBtn.hidden = IS_TV || !peer.pairSecret;
  $('span', setBtn).textContent = who ? t('{person}\'s device (change)', { person: who }) : t('Whose device is this?');
  // 2026-12-11 (second list): a paired phone's music, sound, calls and screen, used from this computer (phone.js)
  const phoneBtn = $('[data-act=phone]', dlg);
  phoneBtn.hidden = IS_TV || isPhone || peer.isTv || !peer.pairSecret || deviceType(peer.info.device) !== 'mobile';
  $('span', phoneBtn).textContent = t('Use this phone from here');
  const sendBtn = $('[data-act=person-send]', dlg);
  sendBtn.hidden = IS_TV || !who || People.count(who) < 2;
  $('span', sendBtn).textContent = t('Send to {person} (all their devices)', { person: who });
  updateShrinkUi();
  dlg.onclick = (e) => {
    const act = e.target.closest('[data-act]')?.dataset.act;
    if (!act) return;
    dlg.close();
    if (peers.get(peer.info.id) !== peer) return toast(t('{name} is no longer available', { name: peer.info.name }));
    peer.warmUp();
    if (act === 'files') pickAndSend(fileInput, [peer]);
    else if (act === 'folder') pickAndSend(folderInput, [peer]);
    else if (act === 'message') openChat(peer);
    else if (act === 'photo') media('snapPhoto')(peer);
    else if (act === 'voice') media('recordVoice')(peer);
    else if (act === 'screen') media('shareScreen')(peer);
    else if (act === 'webcam') webcam(isPhone ? 'sendCamera' : 'useAsWebcam')(peer);
    else if (act === 'secret') media('secretNote')(peer);
    else if (act === 'speed') checkSpeedWith(peer.info.id);
    else if (act === 'scan') openScan(peer);
    else if (act === 'ring') ringDevice(peer);
    else if (act === 'browse') loadBrowse().then(() => window.Browse.look(peer), (err) => toast(err.message));
    else if (act === 'pbackup') loadPBackup().then(() => window.PhotoBackup.look(peer), (err) => toast(err.message));
    else if (act === 'tv-remote') openTvRemote(peer);
    else if (act === 'remote') loadRemote().then(() => window.Remote.open(peer), (err) => toast(err.message));
    else if (act === 'safety') loadSafety().then(() => window.Safety.open(peer), (err) => toast(err.message));
    else if (act === 'board') loadBoard().then(() => window.Board.open(peer), (err) => toast(err.message));
    else if (act === 'watch') loadWatch().then(() => window.Watch.start(peer), (err) => toast(err.message));
    else if (act === 'link') openSendLink(peer);
    else if (act === 'links') setLinksFrom(peer, !linksFrom(peer));
    else if (act === 'fav') { if (peer.pairSecret) Fav.set(peer.pairSecret, !Fav.has(peer)); }
    else if (act === 'ftools') loadFileTools().then(() => window.FileTools.open(peer), (err) => toast(err.message));
    else if (act === 'pc') loadPcRemote().then(() => window.PcRemote.open(peer), (err) => toast(err.message));
    else if (act === 'speaker') loadSpeaker().then(() => (isPhone ? window.Speaker.ask(peer) : window.Speaker.start(peer)), (err) => toast(err.message));
    else if (act === 'phone') loadPhone().then(() => window.Phone.open(peer), (err) => toast(err.message));
    else if (act === 'person-set') People.ask(peer);
    else if (act === 'person-send') People.pick(People.of(peer));
  };
  if (!dlg.open) dlg.showModal();
}

// A TV in TV mode said so (tv.js): its card gets a Remote button, and the remote (if open) shows what the TV shows
function onTvState(peer, state) {
  if (!peer.isTv) {
    peer.isTv = true;
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'tv-remote-chip';
    btn.dataset.act = 'tv-remote';
    btn.textContent = `📺 ${t('Remote')}`;
    btn.setAttribute('aria-label', t('TV remote · {name}', { name: peer.info.name }));
    peer.el.querySelector('.status').before(btn);
  }
  if (state && typeof state === 'object') {
    peer.tvState = state;
    window.TvRemote?.state(peer, state);
  }
}
function openTvRemote(peer) {
  loadTv().then(() => window.TvRemote.open(peer), (err) => toast(err.message));
}

function showText(peer, text) {
  const dlg = $('#dlg-text');
  $('.who', dlg).textContent = peer.info.name;
  $('.text-body', dlg).innerHTML = linkify(text);
  dlg.onclick = async (e) => {
    const act = e.target.dataset?.act;
    if (act === 'close') dlg.close();
    if (act === 'copy') {
      try {
        await navigator.clipboard.writeText(text);
        toast(t('Copied to clipboard'));
      } catch {
        toast(t('Could not copy'));
      }
      dlg.close();
    }
  };
  if (!dlg.open) dlg.showModal();
}

// Screen sharing (media.js): its messages are handled one after the other, once media.js has loaded
let screenQueue = Promise.resolve();
function onScreenSignal(from, data) {
  if (!data || typeof data !== 'object') return;
  screenQueue = screenQueue.then(() => media('onScreenSignal')(from, data)).catch(() => {});
}
// Phone as a webcam or mic (webcam.js), in the same way
let camQueue = Promise.resolve();
let sndQueue = Promise.resolve(); // a computer's sound on a phone (speaker.js), its signals one after the other
function onCamSignal(from, data) {
  if (!data || typeof data !== 'object') return;
  camQueue = camQueue.then(() => webcam('onSignal')(from, data)).catch(() => {});
}

// Voice and video calls (call.js), in the same way
let callQueue = Promise.resolve();
function onCallSignal(from, data) {
  if (!data || typeof data !== 'object' || IS_TV) return;
  callQueue = callQueue.then(() => calls('onSignal')(from, data)).catch(() => {});
}

// Pairing with a 6-digit code
const pairDlg = $('#dlg-pair');
// The pairing window shows one part at a time: Scan (QR), Code (6 digits), Rooms (public and team rooms) and
// Devices (only when some are remembered). It opens on the part used last, or on Code while a code is active.
const PAIR_TAB_KEY = 'omnibeam-pair-tab';
const PairTabs = {
  names: ['scan', 'code', 'rooms', 'devices'],
  now: 'scan',
  visible() { return this.names.filter((n) => !$(`#pair-tab-${n}`).hidden); },
  show(name, { save = false, focus = false } = {}) {
    if (!this.visible().includes(name)) name = 'scan';
    this.now = name;
    for (const n of this.names) {
      const on = n === name;
      const tab = $(`#pair-tab-${n}`);
      tab.setAttribute('aria-selected', String(on));
      tab.tabIndex = on ? 0 : -1;
      $(`#pair-pane-${n}`).hidden = !on;
    }
    if (focus) $(`#pair-tab-${name}`).focus();
    if (save) { try { localStorage.setItem(PAIR_TAB_KEY, name); } catch {} }
  },
  // Devices tab only while there are remembered devices
  refresh() {
    $('#pair-tab-devices').hidden = $('#paired-section').hidden;
    if (!this.visible().includes(this.now)) this.show('scan');
  },
  opening() {
    this.refresh();
    let last = '';
    try { last = localStorage.getItem(PAIR_TAB_KEY) || ''; } catch {}
    this.show(pairedCode ? 'code' : (this.names.includes(last) ? last : 'scan'));
  },
};
$('.pair-tabs').onclick = (e) => {
  const tab = e.target.closest('[data-pair-tab]');
  if (tab) PairTabs.show(tab.dataset.pairTab, { save: true });
};
$('.pair-tabs').onkeydown = (e) => {
  const keys = { ArrowRight: 1, ArrowLeft: -1, Home: 'first', End: 'last' };
  if (!(e.key in keys)) return;
  e.preventDefault();
  const list = PairTabs.visible();
  let i = list.indexOf(PairTabs.now);
  const k = keys[e.key];
  if (k === 'first') i = 0;
  else if (k === 'last') i = list.length - 1;
  else i = (i + (document.documentElement.dir === 'rtl' ? -k : k) + list.length) % list.length;
  PairTabs.show(list[i], { save: true, focus: true });
};
const pairInput = $('#pair-code');
function updatePairUi() {
  $('#btn-pair').classList.toggle('active', !!pairedCode);
  $('#pair-active').hidden = !pairedCode;
  $('#pair-idle').hidden = !!pairedCode;
  $('#pair-leave').hidden = !pairedCode;
  $('#pair-show').textContent = pairedCode ? pairedCode.replace(/(\d{3})(\d{3})/, '$1 $2') : '';
  $('#pair-link').textContent = pairedCode ? pairLink(pairedCode) : '';
  renderPairQr();
  renderPairedList();
  updatePublicUi();
  Teams.render();
  PairTabs.refresh();
}

// ---------- Several tabs in one browser ----------
// Tabs tell each other their ids (privately, never via the server) so a tab can label the others,
// and keep the received-files history in step.
const otherTabs = new Set();
const tabChannel = 'BroadcastChannel' in window ? new BroadcastChannel('omnibeam-tabs') : null;
if (tabChannel) {
  tabChannel.onmessage = ({ data }) => {
    if (!data?.id || data.id === me.id) return;
    otherTabs.add(data.id);
    // Another OmniBeam tab of this browser is this same device: no card for it (an iPhone keeps old Safari
    // tabs running, and seeing yourself as a device, "Paired" and "Online now", is confusing)
    if (peers.has(data.id)) removePeer(data.id, true);
    if (data.ask && me.id) tabChannel.postMessage({ id: me.id });
  };
}
window.addEventListener('storage', (e) => {
  if (e.key !== HISTORY_KEY) return;
  History.sync();
  History.updateButton();
  History.onChange?.();
});

// ---------- Device name (rename) ----------
const NAME_KEY = 'omnibeam-name';
function customName() {
  let name = '';
  try { name = localStorage.getItem(NAME_KEY) || ''; } catch {}
  return name || (IS_TV ? 'TV' : ''); // TV mode: "TV" unless it was given a name
}
// The name and picture other devices see. The picture is one of AVATARS, or the device icon.
const AVATAR_KEY = 'omnibeam-avatar';
function customAvatar() {
  try { const a = localStorage.getItem(AVATAR_KEY) || ''; return AVATARS.includes(a) || (Supporter.on() && SUPPORTER_AVATARS.includes(a)) ? a : ''; } catch { return ''; }
}
function showMyAvatar() {
  for (const el of [$('#me-avatar'), $('#set-avatar')]) el.innerHTML = avatarHtml(customAvatar(), deviceName());
  $('#set-name').textContent = me.name || '';
}
function openMeDialog() {
  const dlg = $('#dlg-me');
  const input = $('#me-name-input');
  input.value = me.name || customName();
  let pick = customAvatar();
  const box = $('#avatar-pick');
  box.innerHTML = '';
  for (const a of ['', ...AVATARS, ...(Supporter.on() ? SUPPORTER_AVATARS : [])]) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'avatar-opt';
    b.setAttribute('role', 'radio');
    b.setAttribute('aria-checked', String(a === pick));
    b.setAttribute('aria-label', a || t('Device icon'));
    b.dataset.avatar = a;
    b.innerHTML = avatarHtml(a, deviceName());
    b.onclick = () => {
      pick = a;
      for (const x of box.children) x.setAttribute('aria-checked', String(x === b));
    };
    box.appendChild(b);
  }
  input.onkeydown = (e) => { if (e.key === 'Enter') $('[data-act=save]', dlg).click(); };
  dlg.onclick = (e) => {
    const act = e.target.closest('[data-act]')?.dataset.act;
    if (act === 'random') { input.value = ''; input.focus(); }
    if (act !== 'save') return;
    const clean = input.value.replace(/[\x00-\x1f<>]/g, '').trim().slice(0, 40);
    try {
      if (clean) localStorage.setItem(NAME_KEY, clean); else localStorage.removeItem(NAME_KEY);
      if (pick) localStorage.setItem(AVATAR_KEY, pick); else localStorage.removeItem(AVATAR_KEY);
    } catch {}
    // An empty name: the server picks a new random one
    wsSend(clean ? { type: 'rename', name: clean, avatar: pick } : { type: 'rename', random: true, avatar: pick });
    showMyAvatar();
    dlg.close();
    toast(t('Saved. Other devices now see the new name and picture.'));
  };
  // Phones: no keyboard straight away (it covered half the pictures), so the chosen picture gets the focus
  // instead of the name box; tap the name to type
  const touch = matchMedia('(pointer: coarse)').matches;
  const chosen = box.querySelector('[aria-checked="true"]') || box.firstElementChild;
  if (touch && chosen) chosen.autofocus = true;
  dlg.showModal();
  if (!touch) input.select();
  // Keyboard open (iPhone): the dialog ends above it, so the pictures scroll and Cancel / Save stay in sight
  const vv = window.visualViewport;
  if (vv) {
    const fit = () => {
      const top = dlg.getBoundingClientRect().top;
      const room = vv.height + vv.offsetTop - top - 12;
      const short = room < innerHeight - top - 40;
      dlg.classList.toggle('vv', short);
      if (short) dlg.style.setProperty('--vv-max', Math.max(220, room) + 'px');
    };
    vv.addEventListener('resize', fit);
    dlg.addEventListener('close', () => { vv.removeEventListener('resize', fit); dlg.classList.remove('vv'); }, { once: true });
    fit();
  }
}
$('#me-rename').onclick = openMeDialog;
// The tab shows this device's name, but only once someone uses the page (or switches tabs, or opens the installed
// app): search engines and SEO checkers run the page without touching it, so they keep the page's real title
const IS_BOT = /bot|crawl|spider|slurp|lighthouse|inspectiontool/i.test(navigator.userAgent);
let tabName = '';
let tabTitleOn = false;
function setTabTitle(name) {
  tabName = name;
  if (tabTitleOn && !IS_BOT) document.title = `OmniBeam · ${name}`;
}
function tabTitleNow() {
  if (tabTitleOn) return;
  tabTitleOn = true;
  for (const e of ['pointerdown', 'keydown']) removeEventListener(e, tabTitleNow, true);
  if (tabName) setTabTitle(tabName);
}
for (const e of ['pointerdown', 'keydown']) addEventListener(e, tabTitleNow, true);
document.addEventListener('visibilitychange', () => { if (document.hidden) tabTitleNow(); });
if (window.matchMedia?.('(display-mode: standalone)').matches || navigator.standalone === true) tabTitleOn = true;
// This device's avatar colour goes in a style sheet instead of a style="" attribute (SEO checkers flag those)
const avatarSheet = (() => {
  try {
    const sheet = new CSSStyleSheet();
    document.adoptedStyleSheets = [...document.adoptedStyleSheets, sheet];
    return sheet;
  } catch { return null; }
})();
function paintMyAvatar(name) {
  if (avatarSheet) avatarSheet.replaceSync(`#me-avatar { background: ${colorFor(name)}; }`);
  else $('#me-avatar').style.background = colorFor(name);
}
function setMyName(name) {
  me.name = name;
  $('#me-name').textContent = name;
  $('#set-name').textContent = name;
  paintMyAvatar(name);
  setTabTitle(name);
}

// ---------- Remembered pairings (like PairDrop: a long random secret per device pair) ----------
const PAIRED_KEY = 'omnibeam-paired';
function loadPaired() {
  try { return JSON.parse(localStorage.getItem(PAIRED_KEY)) || []; } catch { return []; }
}
function savePaired(list) {
  try { localStorage.setItem(PAIRED_KEY, JSON.stringify(list)); } catch {}
}
function rememberPairing(secret, name) {
  const old = loadPaired().find((p) => p.secret === secret);
  const list = loadPaired().filter((p) => p.secret !== secret);
  list.push({ secret, name, at: Date.now(), seen: Date.now(), auto: !!old?.auto, trusted: !!old?.trusted });
  savePaired(list);
  wsSend({ type: 'join-secrets', secrets: [secret] });
  renderPairedList();
  // Tell the devices already in view which pairing they share with us
  for (const p of peers.values()) sendPairHello(p);
  sendPushSub();
}
function forgetPairing(secret) {
  // Tell the other device too, if it's here, so it forgets this pairing as well
  for (const p of peers.values()) {
    if (p.pairSecret !== secret) continue;
    pairProof(secret, me.id, p.info.id).then((proof) => wsSend({ type: 'signal', to: p.info.id, data: { pairForget: proof } }), () => {});
    p.pairSecret = null;
    p.markTrusted();
  }
  savePaired(loadPaired().filter((p) => p.secret !== secret));
  wsSend({ type: 'leave-secret', secret });
  waiting.delete(secret);
  renderPairedList();
  renderOffline();
  sendPushSub();
}
function updatePairing(secret, change) {
  savePaired(loadPaired().map((x) => (x.secret === secret ? { ...x, ...change } : x)));
}
function renderPairedList() {
  const list = loadPaired();
  const box = $('#paired-list');
  $('#paired-section').hidden = list.length === 0;
  // The Devices tab of the pairing window (PairTabs) only while there are some; the last one forgotten -> Scan
  $('#pair-tab-devices').hidden = list.length === 0;
  if (!list.length && !$('#pair-pane-devices').hidden) $('#pair-tab-scan').click();
  box.innerHTML = '';
  const online = new Set([...peers.values()].map((p) => p.pairSecret).filter(Boolean));
  for (const p of list) {
    const row = document.createElement('div');
    row.className = 'paired-row';
    row.innerHTML = `<i class="dot" aria-hidden="true"></i><span class="paired-name" dir="auto"></span>`
      + `<label class="auto-toggle" title="${t('Your own device: always shown here, files accepted without asking')}"><input type="checkbox" data-k="trusted"> ${t('Trusted')}</label>`
      + `<label class="auto-toggle" title="${t('Accept files from this device without asking')}"><input type="checkbox" data-k="auto"> ${t('Auto-accept')}</label>`
      + `<span class="paired-acts"><button type="button" class="btn ghost small fav-star" data-fav aria-pressed="false">☆</button><button class="btn ghost small" data-chat>${t('Chat')}</button>`
      + `<button class="btn ghost small" data-forget>${t('Forget')}</button></span>`;
    $('.paired-name', row).textContent = p.name;
    const isOn = online.has(p.secret);
    $('.dot', row).classList.toggle('on', isOn);
    row.title = isOn ? t('Online now') : lastSeenText(p);
    const trusted = $('[data-k=trusted]', row);
    const auto = $('[data-k=auto]', row);
    trusted.checked = !!p.trusted;
    auto.checked = !!p.auto || !!p.trusted;
    auto.disabled = !!p.trusted;
    trusted.onchange = () => {
      updatePairing(p.secret, trusted.checked ? { trusted: true, auto: true } : { trusted: false });
      // Ask the browser to keep this site's data (pairings) even when space runs low
      if (trusted.checked) navigator.storage?.persist?.().catch(() => {});
      renderPairedList();
      renderOffline();
      for (const peer of peers.values()) peer.markTrusted();
    };
    auto.onchange = () => updatePairing(p.secret, { auto: auto.checked });
    $('[data-forget]', row).onclick = () => forgetPairing(p.secret);
    const star = $('[data-fav]', row);
    star.textContent = p.fav ? '★' : '☆';
    star.setAttribute('aria-pressed', String(!!p.fav));
    star.title = p.fav ? t('Remove from favorites') : t('Add to favorites');
    star.setAttribute('aria-label', star.title);
    star.onclick = () => Fav.set(p.secret, !p.fav);
    $('[data-chat]', row).onclick = () => { $('#dlg-pair')?.close?.(); openChat(p); };
    box.appendChild(row);
  }
}
function timeAgo(at) {
  const s = Math.max(0, (Date.now() - at) / 1000);
  if (s < 90) return t('just now');
  if (s < 3600) return t('{n} min ago', { n: Math.round(s / 60) });
  if (s < 86400 * 2) return t('{n} h ago', { n: Math.round(s / 3600) });
  return t('{n} days ago', { n: Math.round(s / 86400) });
}

// ---------- Trusted devices ----------
// Paired devices find each other on any network through their pairing secret's room on the server. When two of
// them meet, each proves which pairing they share (pairProof, so neither the server nor anyone else can fake
// it): that keeps the saved name up to date, marks the card, and for devices marked Trusted ("my own phone")
// shows a greyed card while they're offline, so they're always in the same place.
async function sendPairHello(peer) {
  const list = loadPaired();
  if (!list.length || !me.id) return;
  const proofs = await pairProofs(me.id, peer.info.id);
  // push: this device can be woken with a notification, so it stays on the other device's screen while it's closed
  if (proofs.length && peers.get(peer.info.id) === peer) wsSend({ type: 'signal', to: peer.info.id, data: { pairHello: proofs, push: pushOn(), ...(Privacy.noSeen ? { hs: 1 } : {}) } });
}
async function matchPairing(from, proofs) {
  if (!Array.isArray(proofs) || !crypto.subtle) return null;
  for (const p of loadPaired()) {
    try {
      if (proofs.includes(await pairProof(p.secret, from, me.id))) return p;
    } catch {}
  }
  return null;
}
async function onPairHello(from, proofs, data = {}) {
  proofs = [].concat(proofs).slice(0, 60);
  const pair = await matchPairing(from, proofs);
  const peer = peers.get(from);
  if (!pair || !peer) return;
  peer.pairSecret = pair.secret;
  updatePairing(pair.secret, { name: peer.info.name, device: peer.info.device, avatar: peer.info.avatar, seen: Date.now(), push: data.push === true, hs: data.hs === 1 });
  peer.markTrusted();
  renderPairedList();
  renderOffline(); // (updates the chat badges too: the card is now known by its pairing)
  sendWaiting(peer);
  Fav.meet(peer); // a favorite connects by itself
  // Notes and to-dos: compare with this paired device (only when this device has some; else it asks when it has)
  if (notesUsed() && !IS_TV) setTimeout(() => { if (peers.get(peer.info.id) === peer) loadNotes().then(() => window.Notes.hello(peer), () => {}); }, 1500);
  // My status (status.js): a paired device that comes along gets it
  if (statusUsed() && !IS_TV) setTimeout(() => { if (peers.get(peer.info.id) === peer) loadStatus().then(() => window.Status.hello(peer), () => {}); }, 2000);
  // Automatic photo backup from this phone to this computer
  if (pbkAuto() && !IS_TV) setTimeout(() => { if (peers.get(peer.info.id) === peer) loadPBackup().then(() => window.PhotoBackup.autoHere(peer), () => {}); }, 4000);
}
async function onPairForget(from, proof) {
  const pair = await matchPairing(from, [proof]);
  if (!pair) return;
  savePaired(loadPaired().filter((p) => p.secret !== pair.secret));
  wsSend({ type: 'leave-secret', secret: pair.secret });
  const peer = peers.get(from);
  if (peer) { peer.pairSecret = null; peer.markTrusted(); }
  renderPairedList();
  renderOffline();
  toast(t('{name} removed the pairing', { name: pair.name }));
}
// ---------- Favorite devices ----------
// A paired device marked as a favorite (Add to favorites in its More… window, or ☆ in the list of paired devices)
// comes first in the list, keeps a greyed card while it is offline (like a Trusted one), and connects by itself
// whenever both are open: the direct connection is made as soon as they meet, and made again if it drops, so files
// and messages start right away. Only one side starts it (the one whose id sorts first, the other one only if they
// are still not connected a few seconds later), so two offers never cross. Kept with the pairing (fav: true).
const Fav = {
  timer: null,
  tries: new Map(), // peer id -> { n, next }: a little longer to wait after each attempt that didn't connect
  greeted: new WeakSet(),
  of(peer) { return peer?.pairSecret ? loadPaired().find((p) => p.secret === peer.pairSecret) : null; },
  has(peer) { return !!this.of(peer)?.fav; },
  set(secret, on) {
    updatePairing(secret, { fav: !!on });
    renderPairedList();
    renderOffline();
    for (const p of peers.values()) {
      if (p.pairSecret !== secret) continue;
      p.markTrusted();
      if (on) this.meet(p, true); else this.mark(p);
    }
    const name = loadPaired().find((p) => p.secret === secret)?.name || '';
    toast(on ? t('{name} is a favorite: it connects by itself whenever both are open', { name }) : t('{name} is no longer a favorite', { name }), 4000);
  },
  // Favorites first: before the first online card that isn't one
  place(peer) {
    if (!this.has(peer) || !peer.el.isConnected) return;
    const first = [...peersEl.querySelectorAll('.peer:not(.offline)')].find((el) => el === peer.el || !el.classList.contains('fav'));
    if (first && first !== peer.el) peersEl.insertBefore(peer.el, first);
  },
  meet(peer, now = false) {
    if (!this.has(peer) || IS_TV) return;
    this.place(peer);
    this.mark(peer);
    const first = String(me.id) < String(peer.info.id);
    setTimeout(() => this.link(peer), now ? 300 : first ? 800 : 4500);
    if (!this.timer) this.timer = setInterval(() => this.tick(), 10000);
  },
  link(peer) {
    if (peers.get(peer.info.id) !== peer || !this.has(peer) || peer.busy || peer.direct || peer.connecting) return;
    if (peer.pc && ['new', 'connecting'].includes(peer.pc.connectionState)) return; // the other side is connecting us
    const tr = this.tries.get(peer.info.id) || { n: 0, next: 0 };
    if (Date.now() < tr.next) return;
    tr.n++;
    tr.next = Date.now() + Math.min(10 * 60000, 15000 * 2 ** tr.n);
    this.tries.set(peer.info.id, tr);
    peer.connect().catch(() => {}).finally(() => {
      if (peer.direct) this.tries.delete(peer.info.id);
      this.mark(peer);
    });
  },
  // The green dot on the card: connected and ready (straight to each other, or through the server)
  mark(peer) {
    const fav = this.has(peer);
    const ready = fav && (peer.direct || peer.relayed);
    peer.el.classList.toggle('fav', fav);
    peer.el.classList.toggle('linked', ready);
    if (ready && !this.greeted.has(peer)) {
      this.greeted.add(peer);
      if (document.visibilityState === 'visible') announce(t('{name} is connected and ready', { name: peer.info.name }));
    }
  },
  tick() {
    const favs = [...peers.values()].filter((p) => this.has(p));
    if (!favs.length) { clearInterval(this.timer); this.timer = null; return; }
    for (const p of favs) { this.mark(p); if (!p.direct && !p.relayed) this.link(p); }
  },
};
// Greyed cards for trusted devices that aren't online. Shown a moment after connecting, so devices that are
// online have time to say hello first.
let offlineReady = false;
function renderOffline() {
  const online = new Set([...peers.values()].map((p) => p.pairSecret).filter(Boolean));
  const want = offlineReady && ws && ws.readyState === WebSocket.OPEN
    ? loadPaired().filter((p) => (p.trusted || p.fav || p.push || waiting.has(p.secret)) && !online.has(p.secret) && (waiting.has(p.secret) || !Archive.has(p.secret))) : [];
  const keep = new Set(want.map((p) => p.secret.slice(0, 16)));
  for (const el of peersEl.querySelectorAll('.peer.offline')) if (!keep.has(el.dataset.pair)) el.remove();
  for (const p of want) {
    let el = peersEl.querySelector(`.peer.offline[data-pair="${p.secret.slice(0, 16)}"]`);
    if (!el) {
      el = document.createElement('div');
      el.className = 'peer offline';
      el.dataset.pair = p.secret.slice(0, 16);
      el.tabIndex = 0;
      el.setAttribute('role', 'button');
      el.innerHTML = `<div class="avatar-wrap"><div class="avatar">${ICONS[deviceType(p.device || '')]}</div></div><div class="name"></div><div class="device"></div><span class="tag"></span><div class="status"></div>`;
      // Choose files now: they wait here, the device gets a notification (if it has them on), and they go
      // as soon as it opens OmniBeam
      const pick = () => {
        const secret = p.secret;
        fileInput.onchange = () => {
          const files = [...fileInput.files];
          fileInput.value = '';
          const pair = loadPaired().find((x) => x.secret === secret);
          if (files.length && pair) sendWhenOnline(pair, files);
        };
        fileInput.click();
      };
      el.onclick = (e) => {
        const pair = loadPaired().find((x) => x.secret === p.secret);
        if (e.target.closest('.chat-badge')) { if (pair) openChat(pair); return; }
        if (shared?.ring && pair) { setShared(null); ringDevice(pair); return; }
        pick();
      };
      el.onkeydown = (e) => { if (e.target === el && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); pick(); } };
      el.title = t('{name} is offline. Choose files: they go as soon as it opens OmniBeam.', { name: p.name });
      // Favorites first among the offline cards too
      if (p.fav) peersEl.insertBefore(el, peersEl.querySelector('.peer.offline')); else peersEl.appendChild(el);
    }
    el.classList.toggle('fav', !!p.fav);
    $('.name', el).textContent = Nicknames.of(p.secret, p.name);
    $('.avatar', el).style.background = colorFor(p.name);
    $('.avatar', el).innerHTML = avatarHtml(p.avatar, p.device);
    $('.device', el).textContent = p.seen ? `${t('Offline')} · ${timeAgo(p.seen)}` : t('Offline');
    $('.tag', el).textContent = (p.fav ? '★ ' : '') + (p.trusted ? t('Trusted') : t('Paired'));
    const w = waiting.get(p.secret);
    $('.status', el).textContent = w ? t('{n} file(s) waiting to send', { n: w.files.length }) : '';
    el.classList.toggle('waiting', !!w);
  }
  updateChatBadges();
  updateSendAll();
}
// QR code for one-tap pairing (see startQrPair): scan it with the other device's camera to pair
// The same code is in the "Ready to beam" card on computers (#empty-qr, see EmptyCard).
function renderPairQr() {
  const boxes = [$('#pair-qr'), $('#empty-qr')];
  for (const box of boxes) box.innerHTML = '';
  if (!qrPair) { if (IS_TV) window.Tv?.drawQr(); return; }
  if (typeof qrcode !== 'function') { loadQr().then(renderPairQr, () => {}); return; }
  try {
    const qr = qrcode(0, 'M');
    qr.addData(qrPairLink());
    qr.make();
    const svg = qr.createSvgTag({ cellSize: 4, margin: 2, scalable: true });
    for (const box of boxes) box.innerHTML = svg;
  } catch {}
  if (IS_TV) window.Tv?.drawQr();
}
function randomSecret() {
  const b = new Uint8Array(32);
  crypto.getRandomValues(b);
  return [...b].map((x) => x.toString(16).padStart(2, '0')).join('');
}
function pairLink(code) {
  return `${location.origin}${appPath()}#pair=${code}`;
}
let createdCode = false;   // this device created the current code (it hands out the secret)
let finishingPair = false; // suppress the "left" toast when a code is swapped for a secret
const codePartners = new Set(); // devices met through the current pairing code
function onCodePartner(id) {
  codePartners.add(id);
  if (createdCode) return offerSecret(id);
  // Both devices typed the same code (e.g. 123456), so neither created it: after a moment, if the partner hasn't
  // handed us a secret, the device with the lower ID does it, so exactly one side does
  setTimeout(() => { if (codePartners.has(id) && !pendingSecrets.has(id) && me.id && me.id < id) offerSecret(id); }, 1500);
}
function offerSecret(id) {
  const secret = randomSecret();
  wsSend({ type: 'signal', to: id, data: { pairSecret: secret, name: me.name } });
  const waitForPeer = () => peers.get(id) ? peers.get(id).info.name : t('Paired device');
  // Remember after the partner confirms, so both sides switch rooms together
  pendingSecrets.set(id, { secret, name: waitForPeer() });
}
const pendingSecrets = new Map(); // partner id -> secret we offered
function onPairSignal(from, data) {
  const peerName = peers.get(from)?.info.name || data.name || t('Paired device');
  // Only accept pairing messages from a device we actually met through our pairing code
  if (!codePartners.has(from)) return;
  if (data.pairSecret && /^[0-9a-f]{64}$/.test(data.pairSecret)) {
    rememberPairing(data.pairSecret, peerName);
    wsSend({ type: 'signal', to: from, data: { pairSaved: true } });
    finishPairing(peerName);
  } else if (data.pairSaved && pendingSecrets.has(from)) {
    const { secret } = pendingSecrets.get(from);
    pendingSecrets.delete(from);
    rememberPairing(secret, peerName);
    finishPairing(peerName);
  }
}
function finishPairing(peerName) {
  codePartners.clear();
  finishingPair = true;
  createdCode = false;
  wsSend({ type: 'leave-code' });
  if (pairDlg.open) pairDlg.close();
  toast(t('Paired with {name} – you\'ll find each other automatically from now on', { name: peerName }));
}
let joiningTypedCode = false; // true when the user typed someone else's code (vs. created one)
let pendingCode = null; // code to join as soon as the socket (re)connects
function joinCode(code, typed = false) {
  joiningTypedCode = typed;
  createdCode = !typed;
  if (!ws || ws.readyState !== WebSocket.OPEN) {
    pendingCode = code;
    toast(t('Connecting to the server… the code will be used automatically'));
    ensureConnected();
    return;
  }
  wsSend({ type: 'join-code', code });
}
$('#btn-pair').onclick = () => {
  pairInput.value = '';
  startQrPair();
  updatePairUi();
  PairTabs.opening();
  pairDlg.showModal();
  if (!pairedCode) pairInput.blur();
};
pairInput.oninput = () => {
  pairInput.value = pairInput.value.replace(/\D/g, '').slice(0, 6);
  if (pairInput.value.length === 6) joinCode(pairInput.value, true);
};
pairInput.onkeydown = (e) => {
  if (e.key === 'Enter') e.target.closest('dialog').querySelector('[data-act=join]').click();
};
pairDlg.onclick = (e) => {
  const act = e.target.dataset?.act;
  if (act === 'close') pairDlg.close();
  if (act === 'create') {
    const arr = new Uint32Array(1);
    crypto.getRandomValues(arr);
    joinCode(String(arr[0] % 1000000).padStart(6, '0'));
  }
  if (act === 'join') {
    if (pairInput.value.length !== 6) return toast(t('Enter the 6-digit code from the other device'));
    joinCode(pairInput.value, true);
  }
  if (act === 'leave') wsSend({ type: 'leave-code' });
  if (act === 'public-create') joinPublic(randomRoomCode(), $('#public-pass').value);
  if (act === 'public-join') joinPublic($('#public-code').value, $('#public-pass').value);
  if (act === 'public-leave') wsSend({ type: 'leave-public' });
  if (act === 'team-create') Teams.create($('#team-name').value);
  if (act === 'public-share' && publicRoom) {
    const url = publicLink(publicRoom);
    if (navigator.share) navigator.share({ title: t('Join my OmniBeam room'), url }).catch(() => {});
    else navigator.clipboard?.writeText(url).then(() => toast(publicLocked ? t('Link copied. Send the password separately: it is not in the link.') : t('Link copied')), () => toast(url));
  }
  if (act === 'copy-link' && pairedCode) {
    const url = pairLink(pairedCode);
    if (navigator.share) navigator.share({ title: t('Pair with OmniBeam'), url }).catch(() => {});
    else navigator.clipboard?.writeText(url).then(() => toast(t('Link copied')), () => toast(url));
  }
};

// Theme: Automatic (follows the system's light or dark mode), Light, Dark or Time of day (dark from 19:00 to 7:00 on
// this device's clock, checked every minute). Chosen in Settings; the ⋯ menu and the top bar button switch between
// light and dark, and that pick wins over Time of day. Other open tabs follow.
const themeKey = 'omnibeam-theme';
const nightNow = () => { const h = new Date().getHours(); return h >= 19 || h < 7; };
let themeTimer = 0;
// The browser's bar colour (theme-color) for each, in the classic look and in Liquid Glass
const THEME_BAR = { light: '#e6e9f0', dark: '#2b2e38' };
const GLASS_BAR = { light: '#eef1f8', dark: '#12152a' };
function applyTheme(theme) {
  clearInterval(themeTimer);
  if (theme === 'time') {
    themeTimer = setInterval(() => {
      const want = nightNow() ? 'dark' : 'light';
      if (document.documentElement.dataset.theme !== want) { applyTheme('time'); updateThemeUi(); }
    }, 60000);
    theme = nightNow() ? 'dark' : 'light';
  }
  theme = ['light', 'dark'].includes(theme) ? theme : '';
  if (theme) document.documentElement.dataset.theme = theme;
  else delete document.documentElement.dataset.theme;
  paintBar();
}
const savedTheme = () => { try { return localStorage.getItem(themeKey) || ''; } catch { return ''; } };
// Each theme-color tag is for the system's light or dark mode (its media); a chosen theme wins over the system's
function paintBar() {
  const bar = document.documentElement.dataset.look === 'glass' ? GLASS_BAR : THEME_BAR;
  const theme = document.documentElement.dataset.theme;
  for (const m of document.querySelectorAll('meta[name=theme-color]')) {
    const mode = theme || (/dark/.test(m.media) ? 'dark' : 'light');
    m.content = bar[mode];
  }
}
// Style: Classic (the soft raised look) or Liquid Glass (frosted see-through panels, style.css). Works with every
// theme; look.js puts the saved one on the page before it is drawn.
const lookKey = 'omnibeam-look';
function applyLook(look) {
  if (look === 'glass') document.documentElement.dataset.look = 'glass';
  else delete document.documentElement.dataset.look;
  paintBar();
}
function setLook(look) {
  applyLook(look);
  try { if (look === 'glass') localStorage.setItem(lookKey, 'glass'); else localStorage.removeItem(lookKey); } catch {}
  updateThemeUi();
}
try { applyLook(localStorage.getItem(lookKey)); } catch {}
try { applyTheme(localStorage.getItem(themeKey)); } catch {}
const isDarkTheme = () => (document.documentElement.dataset.theme
  ? document.documentElement.dataset.theme === 'dark'
  : matchMedia('(prefers-color-scheme: dark)').matches);
function setTheme(theme) {
  applyTheme(theme);
  try { if (theme) localStorage.setItem(themeKey, theme); else localStorage.removeItem(themeKey); } catch {}
  updateThemeUi();
}
function updateThemeUi() {
  const saved = savedTheme();
  const now = saved === 'time' ? 'time' : document.documentElement.dataset.theme || '';
  for (const r of document.querySelectorAll('#theme-choice input')) r.checked = r.value === now;
  if (typeof updateBarTheme === 'function' && $('#bar-theme')) updateBarTheme();
  const look = document.documentElement.dataset.look || '';
  for (const r of document.querySelectorAll('#look-choice input')) r.checked = r.value === look;
}
$('#btn-theme').onclick = () => setTheme(isDarkTheme() ? 'light' : 'dark');
// The Light/Dark button in the top bar: a sun while dark (press for light), a moon while light
function updateBarTheme() {
  const dark = isDarkTheme();
  const b = $('#bar-theme');
  b.classList.toggle('is-dark', dark);
  const label = t(dark ? 'Light mode' : 'Dark mode');
  b.title = label;
  b.setAttribute('aria-label', label);
}
$('#bar-theme').onclick = () => { setTheme(isDarkTheme() ? 'light' : 'dark'); updateBarTheme(); };
matchMedia('(prefers-color-scheme: dark)').addEventListener?.('change', updateBarTheme);
updateBarTheme();

// Phones: the footer links, copyright and badges move to the end of the scrolling page, so only the "This device"
// card stays pinned at the bottom. Left in the pinned footer they took half a phone screen and hid the Pair button.
const footMeta = $('.footer-meta'), footHome = footMeta?.parentNode, pageFoot = document.createElement('footer');
pageFoot.className = 'page-foot';
const phoneFoot = matchMedia('(max-width: 600px), (max-height: 520px)');
const placeFooter = () => {
  if (!footMeta) return;
  if (phoneFoot.matches) { if (!pageFoot.isConnected) $('#main').append(pageFoot); pageFoot.append(footMeta); }
  else if (footMeta.parentNode !== footHome) { footHome.append(footMeta); pageFoot.remove(); }
};
placeFooter();
phoneFoot.addEventListener?.('change', placeFooter);
$('#theme-choice').onchange = (e) => setTheme(e.target.value);
$('#look-choice').onchange = (e) => setLook(e.target.value);

// Text size (Normal, Large, Largest) and Contrast (Automatic, Normal, High), in Settings -> This device. They put
// data-text and data-contrast on <html> (style.css: "Easier to read"); look.js does the same before the page is drawn.
// Contrast Automatic follows the device's own "increase contrast" setting (prefers-contrast: more).
const Access = {
  textKey: 'omnibeam-text',
  contrastKey: 'omnibeam-contrast',
  moreQuery: matchMedia('(prefers-contrast: more)'),
  saved(key) { try { return localStorage.getItem(key) || ''; } catch { return ''; } },
  apply() {
    const d = document.documentElement;
    const text = this.saved(this.textKey);
    if (text === 'large' || text === 'xl') d.dataset.text = text; else delete d.dataset.text;
    const contrast = this.saved(this.contrastKey);
    if (contrast === 'more' || (!contrast && this.moreQuery.matches)) d.dataset.contrast = 'more'; else delete d.dataset.contrast;
    for (const r of document.querySelectorAll('#text-choice input')) r.checked = r.value === (['large', 'xl'].includes(text) ? text : '');
    for (const r of document.querySelectorAll('#contrast-choice input')) r.checked = r.value === (['more', 'normal'].includes(contrast) ? contrast : '');
  },
  set(key, value) {
    try { if (value) localStorage.setItem(key, value); else localStorage.removeItem(key); } catch {}
    this.apply();
  },
};
Access.apply();
$('#text-choice').onchange = (e) => Access.set(Access.textKey, e.target.value);
$('#contrast-choice').onchange = (e) => Access.set(Access.contrastKey, e.target.value);
Access.moreQuery.addEventListener?.('change', () => Access.apply());
window.addEventListener('storage', (e) => {
  if (e.key === themeKey) { applyTheme(e.newValue); updateThemeUi(); }
  if (e.key === lookKey) { applyLook(e.newValue); updateThemeUi(); }
  if (e.key === Access.textKey || e.key === Access.contrastKey) Access.apply();
});

// ---------- Menu (the ⋯ button at the top) ----------
// The top bar keeps what most visits need (pairing and received files); everything else is in this menu.
// Each item has its own click handler; any click (on an item or outside the menu) then closes it.
const menuBtn = $('#btn-menu');
const menuEl = $('#menu');
const menuItems = () => [...menuEl.querySelectorAll('.menu-item:not([hidden])')];
function setMenu(open) {
  menuEl.hidden = !open;
  menuBtn.setAttribute('aria-expanded', String(open));
  menuBtn.classList.toggle('active', open);
  if (!open) return;
  $('#btn-theme span').textContent = t(isDarkTheme() ? 'Light mode' : 'Dark mode');
  menuItems()[0]?.focus({ preventScroll: true });
}
menuBtn.onclick = (e) => {
  e.stopPropagation();
  setMenu(menuEl.hidden);
};
document.addEventListener('click', (e) => {
  if (!menuEl.hidden && (!menuEl.contains(e.target) || e.target.closest('.menu-item'))) setMenu(false);
});
menuEl.addEventListener('keydown', (e) => {
  const items = menuItems();
  const at = items.indexOf(document.activeElement);
  if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
    e.preventDefault();
    items[(at + (e.key === 'ArrowDown' ? 1 : items.length - 1)) % items.length]?.focus();
  }
  if (e.key === 'Escape' || e.key === 'Tab') {
    setMenu(false);
    if (e.key === 'Escape') menuBtn.focus();
  }
});
$('#menu-speed').onclick = () => checkSpeedWith(peers.size === 1 ? [...peers.keys()][0] : null);
$('#menu-check').onclick = () => runConnectionCheck();
$('#menu-tour').onclick = () => openTour();
// Invite a friend: a picture with a QR code to share or save (invite.js, loaded on first use)
const loadInvite = () => loadScript('/invite.js?v=1');
async function openInvite() {
  try {
    await Promise.all([loadInvite(), loadQr()]);
  } catch (err) {
    return toast(err.message);
  }
  wsSend({ type: 'stat', kind: 'invite' });
  window.Invite.open(FRIEND_URL().replace('utm_source=friend', 'utm_source=invite'));
}
$('#menu-invite').onclick = () => openInvite();
// Event photo album (album.js) and Share a folder / Browse files (browse.js), loaded on first use
// (its window comes with the Help windows, parts/info.html, so the home page itself is smaller)
const loadAlbum = () => loadInfoDialogs().then(() => loadScript('/album.js?v=1'));
const loadBrowse = () => loadScript('/browse.js?v=2');
// live.js: live links, files straight from this open page with no size limit (2026-12-11)
const loadLive = () => loadScript('/live.js?v=1');
// pcremote.js: a phone as the mouse, keyboard and remote of a computer that runs the OmniBeam app (2026-12-11)
const loadPcRemote = () => loadScript('/pcremote.js?v=1');
// speaker.js: a computer's sound played on a phone (2026-12-11)
const loadSpeaker = () => loadScript('/speaker.js?v=1');
// bump.js: bump two phones to pair and send (2026-12-11, second list)
const loadBump = () => loadScript('/bump.js?v=1');
// phone.js: a paired Android phone's screen, music, switches and calls on a computer (2026-12-11, second list)
const loadPhone = () => loadScript('/phone.js?v=1');
window.loadBump = loadBump;
window.loadPhone = loadPhone;
window.loadLive = loadLive;
const loadSync = () => loadScript('/sync.js?v=1');
const loadPBackup = () => loadScript('/pbackup.js?v=4');
// Safety code (safety.js), shared whiteboard (board.js) and file tools: PDF merge, picture resize (ftools.js)
const loadSafety = () => loadScript('/safety.js?v=1');
const loadBoard = () => loadScript('/board.js?v=3');
const loadFileTools = () => loadScript('/ftools.js?v=10');
let albumCfg = null;
$('#btn-album').onclick = () => loadAlbum().then(() => window.Album.open(albumCfg), (err) => toast(err.message));
$('#btn-fshare').hidden = isPhone || !(typeof window.showDirectoryPicker === 'function' || CAN_PICK_FOLDER);
$('#btn-fshare').onclick = () => loadBrowse().then(() => window.Browse.open(), (err) => toast(err.message));
// Sync a folder between two computers: Chrome and Edge on a computer (it needs to write to the folder)
$('#btn-fsync').hidden = isPhone || typeof window.showDirectoryPicker !== 'function';
$('#btn-fsync').onclick = () => loadSync().then(() => window.Sync.open(), (err) => toast(err.message));
try { if (JSON.parse(localStorage.getItem('omnibeam-fsync') || 'null')?.on) setTimeout(() => loadSync().then(() => window.Sync.restore()).catch(() => {}), 1500); } catch {}
// A folder shared before: pick it up again (Chrome and Edge keep it)
try { if (localStorage.getItem('omnibeam-fshare')) setTimeout(() => loadBrowse().then(() => window.Browse.restore()).catch(() => {}), 1500); } catch {}
// Photo backup (pbackup.js): on computers; picked up again at the start when it was set up before
$('#btn-present').hidden = isPhone || IS_TV;
$('#btn-present').onclick = () => loadRemote().then(() => window.Remote.pick(), (err) => toast(err.message));
$('#btn-notes').hidden = IS_TV;
$('#btn-notes').onclick = () => openNotes();
$('#btn-pbackup').hidden = isPhone || !window.crypto?.subtle;
$('#btn-pbackup').onclick = () => loadPBackup().then(() => window.PhotoBackup.open(), (err) => toast(err.message));
try { if (localStorage.getItem('omnibeam-pbackup')) setTimeout(() => loadPBackup().then(() => window.PhotoBackup.restore()).catch(() => {}), 1500); } catch {}
// The phone backs up new photos by itself (pbackup.js): looks again whenever its computer shows up
const pbkAuto = () => { try { return !!localStorage.getItem('omnibeam-pbk-auto'); } catch { return false; } };
if (pbkAuto() && !IS_TV) setTimeout(() => loadPBackup().then(() => window.PhotoBackup.autoStart()).catch(() => {}), 2500);
// Wi-Fi QR for guests (wifi.js): join the Wi-Fi in one scan, then open OmniBeam
const loadWifi = () => loadScript('/wifi.js?v=1');
// Save received files to a folder (savefolder.js): Chrome and Edge on computers. Settings, Transfers, Save to a folder.
// While it is on, what arrives is written straight into that folder (into Pictures, Videos, Music, Documents and
// Other if asked) and the Received files window stays closed; if the browser wants a tap first, the window opens
// with "Save to {folder}".
const SAVEFOLDER_KEY = 'omnibeam-savefolder';
const loadSaveFolder = () => loadScript('/savefolder.js?v=1');
const SaveFolder = {
  can: () => typeof window.showDirectoryPicker === 'function' && !isPhone && !IS_TV,
  st() { try { return JSON.parse(localStorage.getItem(SAVEFOLDER_KEY) || 'null') || {}; } catch { return {}; } },
  on() { return this.can() && !!this.st().on; },
  name() { return this.st().name || t('the folder'); },
  save: (peer, files) => loadSaveFolder().then(() => window.SaveFolderUi.save(peer, files, false)),
  saveNow: (peer, files) => loadSaveFolder().then(() => window.SaveFolderUi.save(peer, files, true)),
};
$('#savefolder-section').hidden = !SaveFolder.can();
if (SaveFolder.can()) {
  $('#savefolder-pick').onclick = () => loadSaveFolder().then(() => window.SaveFolderUi.pick(), (err) => toast(err.message));
  $('#savefolder-off').onclick = () => loadSaveFolder().then(() => window.SaveFolderUi.off(), (err) => toast(err.message));
  $('#savefolder-sort').onchange = (e) => loadSaveFolder().then(() => window.SaveFolderUi.setSort(e.target.checked), (err) => toast(err.message));
  $('#savefolder-sort').checked = !!SaveFolder.st().sort;
  $('#savefolder-off').hidden = !SaveFolder.on();
  $('#savefolder-state').textContent = SaveFolder.on() ? t('On: received files go into {folder}.', { folder: SaveFolder.name() }) : t('Off: received files open in the Received files window.');
}
// Watch together (watch.js): the same video or song on two devices, played, paused and moved at the same time
const loadWatch = () => loadScript('/watch.js?v=1');
$('#btn-wifi').hidden = IS_TV;
$('#btn-wifi').onclick = () => loadWifi().then(() => window.Wifi.open(), (err) => toast(err.message));
$('#btn-ftools').hidden = IS_TV;
$('#btn-ftools').onclick = () => loadFileTools().then(() => window.FileTools.open(), (err) => toast(err.message));
// Scan a QR code inside OmniBeam (qrscan.js): pairing codes pair at once; links, Wi-Fi and text can be used or sent
const loadQrScan = () => loadScript('/qrscan.js?v=1');
const openQrScan = () => loadQrScan().then(() => window.QrScan.open(), (err) => toast(err.message));
{
  const cam = !IS_TV && !!navigator.mediaDevices?.getUserMedia;
  $('#btn-qrscan').hidden = !cam;
  $('#pair-scan-cam').hidden = !cam;
  $('#btn-qrscan').onclick = openQrScan;
  // Bump phones (2026-12-11): made here, not in index.html (the home page keeps under 1500 tags)
  if (!document.getElementById('btn-bump')) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'menu-item';
    b.setAttribute('role', 'menuitem');
    b.id = 'btn-bump';
    b.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 6h7v14H3zM14 4h7v14h-7zM10.5 9l3-2M10.5 13h3M10.5 17l3 2"/></svg><span></span>';
    b.lastChild.textContent = t('Bump phones');
    $('#btn-qrscan').after(b);
    b.onclick = () => { loadBump().then(() => window.Bump.open(), (err) => toast(err.message)); };
  }
  $('#btn-bump').hidden = !isPhone || IS_TV || !('DeviceMotionEvent' in window);
  $('#pair-scan-cam').onclick = () => { if (pairDlg.open) pairDlg.close(); openQrScan(); };
}
if ($('#share-card')) $('#share-card').onclick = () => openInvite();

// ---------- Signaling ----------
function addPeer(info) {
  if (peers.has(info.id) || otherTabs.has(info.id)) return;
  const p = new Peer(info);
  peers.set(info.id, p);
  announce(t('{name} is here', { name: info.name }));
  peersEl.insertBefore(p.el, peersEl.querySelector('.peer.offline')); // online devices first
  p.markTrusted();
  if (pairDlg.open) Teams.render();
  updateSendAll();
  if (AutoResume.size) AutoResume.offer(p).catch(() => {});
  if (AutoResume.size) setTimeout(() => Handoff.check(), 2500); // once its pairing is known
  if ([...AutoResume.jobs.values()].some((e) => e.name === info.name)) p.showWaiting(t('Resuming…'), 20000);
  // Back from a screen that was off, with a new connection: the other device continues what it was sending us
  if (Date.now() - wokeAt < 30000) wsSend({ type: 'signal', to: info.id, data: { awake: true } });
  sendPairHello(p).catch(() => {});
  sendQrHello(p).catch(() => {});
  if (Groups?.mine.size) Groups.tell(p).catch(() => {});
  tellExtension();
  updateChatBadges();
  window.Live?.seen(p); // a live link this page sends, or one opened here (live.js)
}
// "Send to all my devices": every device here, and the paired ones that are offline (their greyed cards), when
// there are two or more. It opens a short list (untick any) with Files and Message. Files dropped on the button go
// to all of them at once.
function sendAllTargets() {
  const online = [...peers.values()];
  const here = new Set(online.map((p) => p.pairSecret).filter(Boolean));
  const shown = new Set([...peersEl.querySelectorAll('.peer.offline')].map((el) => el.dataset.pair));
  const offline = loadPaired().filter((p) => !here.has(p.secret) && shown.has(p.secret.slice(0, 16)));
  return [...online.map((peer) => ({ peer, name: peer.info.name })), ...offline.map((pair) => ({ pair, name: pair.name }))];
}
function updateSendAll() {
  const btn = document.getElementById('btn-send-all');
  if (!btn || !peersEl) return;
  const n = sendAllTargets().length;
  btn.hidden = n < 2;
  if (n >= 2) {
    const label = t('Send to all my devices ({n})', { n });
    if ($('span', btn)) $('span', btn).textContent = label; else btn.textContent = label;
  }
}
// Files (or a message) to every chosen device: now to those here, as soon as they open OmniBeam to the others
function sendToAll(targets, files, text) {
  let now = 0, later = 0;
  for (const x of targets) {
    if (x.peer) {
      if (peers.get(x.peer.info.id) !== x.peer) continue;
      now++;
      if (files.length) x.peer.sendFiles(files).then(() => text && x.peer.sendText(text));
      else if (text) x.peer.sendText(text);
    } else if (x.pair) {
      const pair = loadPaired().find((p) => p.secret === x.pair.secret);
      if (!pair) continue;
      later++;
      const w = waiting.get(pair.secret);
      const joinText = (a, b) => (a && b ? a + '\n\n' + b : a || b || '');
      sendWhenOnline(pair, [...(w ? w.files : []), ...files], joinText(w?.text, text));
    }
  }
  wsSend({ type: 'stat', kind: 'sendall', n: now + later });
  if (later) toast(now ? t('Sending to {n} device(s) now; {m} more get it as soon as they open OmniBeam.', { n: now, m: later })
    : t('{m} device(s) get it as soon as they open OmniBeam. Keep this page open.', { m: later }), 5000);
}
function openSendAll(dropped) {
  const all = sendAllTargets();
  if (all.length < 2) return;
  if (dropped?.length) return sendToAll(all, dropped, '');
  const dlg = $('#dlg-send-all');
  const list = $('.send-all-list', dlg);
  list.innerHTML = '';
  all.forEach((x, i) => {
    const row = document.createElement('label');
    row.className = 'send-all-row';
    row.innerHTML = '<input type="checkbox" checked> <span class="send-all-name"></span> <small class="muted"></small>';
    $('input', row).dataset.i = i;
    $('.send-all-name', row).textContent = x.name;
    $('small', row).textContent = x.peer ? t('Online now') : t('Offline');
    list.appendChild(row);
  });
  const ta = $('textarea', dlg);
  ta.value = '';
  const chosen = () => [...list.querySelectorAll('input:checked')].map((el) => all[Number(el.dataset.i)]);
  const paint = () => {
    const n = chosen().length;
    for (const b of dlg.querySelectorAll('[data-act=files], [data-act=message]')) b.disabled = !n;
  };
  list.onchange = paint;
  paint();
  dlg.onclick = (e) => {
    const act = e.target.closest('[data-act]')?.dataset.act;
    if (act === 'close') dlg.close();
    else if (act === 'files') {
      const targets = chosen();
      for (const x of targets) x.peer?.warmUp();
      fileInput.onchange = () => {
        const files = [...fileInput.files];
        fileInput.value = '';
        if (files.length) { dlg.close(); sendToAll(targets, files, ''); }
      };
      fileInput.click();
    } else if (act === 'message') {
      const text = ta.value.trim();
      if (!text) { ta.focus(); return toast(t('Write a message first')); }
      dlg.close();
      sendToAll(chosen(), [], text);
    }
  };
  if (!dlg.open) dlg.showModal();
}
function removePeer(id, quiet = false) {
  const p = peers.get(id);
  if (!p) return;
  p.destroy();
  peers.delete(id);
  if (!quiet) announce(t('{name} left', { name: p.info.name }));
  window.Speaker?.gone(id);
  window.PcRemote?.gone(id);
  if (p.groups?.size) { Groups?.paint(); window.Group?.refresh?.(); }
  window.dispatchEvent(new CustomEvent('omnibeam-peer-left', { detail: id })); // ends screen sharing (media.js) and webcam (webcam.js) with it
  updateSendAll();
  tellExtension();
  if (p.pairSecret && !quiet) {
    updatePairing(p.pairSecret, { seen: Date.now() });
    renderPairedList();
  }
  renderOffline();
}

let socketFailures = 0;
let myPublicIp = null;   // this device's public address as the server sees it (for the connection check)
let myNetworkId = null;
// Nearby: devices on the same Wi‑Fi (the same public address, as the server sees it) find each other with no code
// or QR, and their cards say Nearby. Settings → Privacy can hide this device from them; pairing, teams and rooms
// still work. Kept as omnibeam-nearby = 'off'.
const Nearby = {
  KEY: 'omnibeam-nearby',
  on: (() => { try { return localStorage.getItem('omnibeam-nearby') !== 'off'; } catch { return true; } })(),
  set(on) {
    this.on = !!on;
    try { if (this.on) localStorage.removeItem(this.KEY); else localStorage.setItem(this.KEY, 'off'); } catch {}
    wsSend({ type: 'nearby', on: this.on });
    this.paintMe();
    toast(this.on ? t('Devices on this Wi‑Fi can see this device again') : t('Hidden from devices on this Wi‑Fi. Paired devices still connect.'), 4000);
  },
  paintMe() {
    const el = document.getElementById('me-network');
    if (!el) return;
    el.textContent = !this.on ? ` · ${t('Hidden from Nearby')}`
      : myNetworkId ? ` · ${t('ID')} ${myNetworkId}` : ` · ${t('use Pair to connect')}`;
  },
};
let build = null; // frontend version reported by the server on connect
const PAGE_BUILD = document.querySelector('meta[name="omnibeam-build"]')?.content || null; // version this page was built from
let reconnectTimer = null;
let connectTimer = null;

// ---------- HTTP long-polling fallback ----------
// Antivirus web scanning (e.g. Kaspersky) and some proxies break WebSockets while normal HTTPS works.
// PollTransport offers the same interface as a WebSocket, so the rest of the app doesn't care which is used.
function b64ToBuffer(b64) {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out.buffer;
}
class PollTransport {
  constructor() {
    this.readyState = WebSocket.CONNECTING;
    this.bufferedAmount = 0;
    this.binaryType = 'arraybuffer';
    this.sid = null;
    this.sendChain = Promise.resolve();
    this.start();
  }
  async start() {
    try {
      const r = await fetch('/poll/open', { method: 'POST', cache: 'no-store' });
      if (!r.ok) throw new Error('open failed');
      this.sid = (await r.json()).sid;
      if (this.readyState !== WebSocket.CONNECTING) return;
      this.readyState = WebSocket.OPEN;
      this.onopen?.();
      this.receiveLoop();
    } catch {
      this.fail();
    }
  }
  async receiveLoop() {
    while (this.readyState === WebSocket.OPEN) {
      try {
        const r = await fetch(`/poll/recv?sid=${this.sid}`, { cache: 'no-store' });
        if (!r.ok) throw new Error('recv failed');
        for (const m of await r.json()) {
          if (this.readyState !== WebSocket.OPEN) return;
          this.onmessage?.({ data: typeof m === 'string' ? m : b64ToBuffer(m.b) });
        }
      } catch {
        return this.fail();
      }
    }
  }
  send(data) {
    if (this.readyState !== WebSocket.OPEN) return;
    const binary = typeof data !== 'string';
    const size = binary ? data.byteLength : data.length;
    this.bufferedAmount += size;
    // Requests are chained so messages arrive in order
    this.sendChain = this.sendChain
      .then(() => fetch(`/poll/${binary ? 'bin' : 'send'}?sid=${this.sid}`, {
        method: 'POST',
        body: data,
        headers: { 'Content-Type': binary ? 'application/octet-stream' : 'text/plain' },
      }))
      .then((r) => { if (!r.ok) throw new Error('send failed'); })
      .catch(() => this.fail())
      .finally(() => { this.bufferedAmount -= size; });
  }
  fail() {
    if (this.readyState === WebSocket.CLOSED) return;
    this.readyState = WebSocket.CLOSED;
    this.onclose?.({});
  }
  close() {
    if (this.sid && this.readyState !== WebSocket.CLOSED) navigator.sendBeacon?.(`/poll/close?sid=${this.sid}`);
    this.fail(); // like WebSocket.close(): fires onclose (callers that don't want it clear onclose first)
  }
}

// Use polling once WebSockets have failed twice without ever connecting (remembered for this tab)
const POLL_KEY = 'omnibeam-transport';
let usePolling = /[?&]transport=poll/.test(location.search);
try { if (Number(localStorage.getItem(POLL_KEY)) > Date.now()) usePolling = true; } catch {}
let wsFailsBeforeOpen = 0;

// A random key for this tab, kept across reconnects and reloads (sessionStorage is per tab). The server uses it
// to drop this tab's previous connection at once, so it never shows up here as another device.
const TAB_KEY = 'omnibeam-tab';
function newTabKey() {
  const b = new Uint8Array(16);
  crypto.getRandomValues(b);
  const key = [...b].map((x) => x.toString(16).padStart(2, '0')).join('');
  try { sessionStorage.setItem(TAB_KEY, key); } catch {}
  return key;
}
let tabKey = null;
try { tabKey = sessionStorage.getItem(TAB_KEY); } catch {}
if (!/^[0-9a-f]{32}$/.test(tabKey || '')) tabKey = newTabKey();

function connectSocket() {
  clearTimeout(reconnectTimer);
  if (ws && (ws.readyState === WebSocket.OPEN || ws.readyState === WebSocket.CONNECTING)) return;
  const proto = location.protocol === 'https:' ? 'wss' : 'ws';
  const sock = usePolling ? new PollTransport() : new WebSocket(`${proto}://${location.host}/ws`);
  sock.everOpened = false;
  ws = sock;
  ws.binaryType = 'arraybuffer';
  // Some proxies leave a failed handshake hanging; give up and retry
  clearTimeout(connectTimer);
  connectTimer = setTimeout(() => { if (sock.readyState === WebSocket.CONNECTING) sock.close(); }, 8000);
  ws.onopen = () => {
    clearTimeout(connectTimer);
    sock.everOpened = true;
    if (!usePolling) wsFailsBeforeOpen = 0;
    socketFailures = 0;
    setOffline(false);
    wsSend({ type: 'intro', device: deviceName(), name: customName(), avatar: customAvatar() || undefined, tab: tabKey, supporter: Supporter.code() || undefined, nearby: Nearby.on ? undefined : false });
    const secrets = loadPaired().map((p) => p.secret);
    for (const q of [qrPair, qrScan]) if (q && q.until > Date.now()) secrets.push(q.secret);
    if (secrets.length) wsSend({ type: 'join-secrets', secrets });
    sendPushSub();
    const code = pendingCode || pairedCode;
    pendingCode = null;
    if (code) wsSend({ type: 'join-code', code });
    if (wantedPublicRoom) wsSend({ type: 'join-public', code: wantedPublicRoom, pass: wantedPublicPass || undefined });
    Teams.join();
    window.dispatchEvent(new Event('omnibeam-ws-open')); // request.js: which request links to watch
    setTimeout(() => { if (ws === sock && sock.readyState === WebSocket.OPEN) { offlineReady = true; renderOffline(); } }, 2500);
  };
  ws.onmessage = (e) => {
    if (e.data instanceof ArrayBuffer) {
      // Relayed file chunk: [36-byte sender id][chunk]
      const from = String.fromCharCode(...new Uint8Array(e.data, 0, 36));
      const peer = peers.get(from);
      if (peer) peer.onRelay(e.data.slice(36), true);
      return;
    }
    const msg = JSON.parse(e.data);
    switch (msg.type) {
      case 'hello': {
        // The site was updated while this tab was open (the server restarts on deploy): load the new version
        if (build && msg.build && msg.build !== build && ![...peers.values()].some((p) => p.busy) && !AutoResume.size) {
          window.omniLeaving?.();
          location.reload();
          return;
        }
        // This page came from the copy saved on the device (offline or a very slow network) and the site has been
        // updated since: load the new version once (sw.js always asks the network first)
        if (!build && msg.build && PAGE_BUILD && msg.build !== PAGE_BUILD && !sessionStorage.getItem('omnibeam-build-' + msg.build)) {
          try { sessionStorage.setItem('omnibeam-build-' + msg.build, '1'); } catch {}
          navigator.serviceWorker?.getRegistration().then((r) => r?.update()).catch(() => {}).finally(() => { window.omniLeaving?.(); location.reload(); });
          return;
        }
        build = msg.build || build;
        me = { id: msg.id, name: msg.name };
        myPublicIp = msg.ip || null;
        myNetworkId = msg.networkId || null;
        tabChannel?.postMessage({ id: me.id, ask: true });
        $('#me-name').textContent = me.name;
        const av = $('#me-avatar');
        paintMyAvatar(me.name);
        av.innerHTML = avatarHtml(customAvatar(), deviceName());
        showMyAvatar();
        setTabTitle(me.name);
        Nearby.paintMe();
        break;
      }
      case 'pong':
        sock.pongAt = Date.now();
        sock.onPong?.();
        break;
      case 'request-files':
        // Files arrived on a request link this device made (request.js picks them up)
        window.dispatchEvent(new CustomEvent('omnibeam-request-files', { detail: { id: msg.id } }));
        break;
      case 'peers':
        msg.peers.forEach(addPeer);
        break;
      case 'peer-joined':
        addPeer(msg.peer);
        if (pairedCode && pairDlg.open) {
          pairDlg.close();
          toast(t('{name} connected', { name: msg.peer.name }));
        }
        break;
      case 'name':
        setMyName(msg.name);
        break;
      case 'supporter':
        Supporter.onServer(msg);
        break;
      case 'replaced':
        // Another tab connected with this tab's key (a duplicated tab copies sessionStorage): take a new one
        tabKey = newTabKey();
        break;
      case 'peer-updated': {
        const p = peers.get(msg.peer.id);
        if (p) {
          p.info.name = msg.peer.name;
          p.info.avatar = msg.peer.avatar;
          p.info.teams = msg.peer.teams;
          p.info.live = msg.peer.live;
          p.info.supporter = msg.peer.supporter;
          p.paintSupporter();
          $('.name', p.el).textContent = Nicknames.of(p.pairSecret, msg.peer.name);
          $('.avatar', p.el).style.background = colorFor(msg.peer.name);
          $('.avatar', p.el).innerHTML = avatarHtml(msg.peer.avatar, p.info.device);
          p.markTrusted();
          window.Live?.seen(p);
          p.el.setAttribute('aria-label', msg.peer.name);
          $('.peer-main', p.el).setAttribute('aria-label', t('Send to {name}', { name: msg.peer.name }));
        }
        if (p?.pairSecret) { updatePairing(p.pairSecret, { name: msg.peer.name, avatar: msg.peer.avatar }); renderPairedList(); }
        if (p && pairDlg.open) Teams.render();
        tellExtension();
        break;
      }
      case 'peer-left':
        removePeer(msg.id);
        if (pairDlg.open) Teams.render();
        break;
      case 'team-error':
        toast(msg.reason === 'full' ? t('That team room is full') : t('Too many team rooms on this device'));
        break;
      case 'signal':
        if (msg.data && (msg.data.pairSecret || msg.data.pairSaved)) onPairSignal(msg.from, msg.data);
        else if (msg.data && msg.data.pairHello) onPairHello(msg.from, msg.data.pairHello, msg.data);
        else if (msg.data && typeof msg.data.qrPair === 'string') onQrPair(msg.from, msg.data.qrPair);
        else if (msg.data && typeof msg.data.qrOk === 'string') onQrOk(msg.from, msg.data);
        else if (msg.data && typeof msg.data.nearPair === 'string') NearPair.onAsk(msg.from, msg.data.nearPair);
        else if (msg.data && typeof msg.data.nearOk === 'string') NearPair.onOk(msg.from, msg.data);
        else if (msg.data && typeof msg.data.nearNo === 'string') NearPair.onNo(msg.from, msg.data.nearNo);
        else if (msg.data && typeof msg.data.pairForget === 'string') onPairForget(msg.from, msg.data.pairForget);
        else if (msg.data && msg.data.screen) onScreenSignal(msg.from, msg.data.screen);
        else if (msg.data && msg.data.cam) onCamSignal(msg.from, msg.data.cam);
        else if (msg.data && msg.data.snd && typeof msg.data.snd === 'object' && !IS_TV) { const f = msg.from, d = msg.data.snd; sndQueue = sndQueue.then(() => loadSpeaker().then(() => window.Speaker.onSignal(f, d))).catch(() => {}); }
        else if (msg.data && msg.data.call) onCallSignal(msg.from, msg.data.call);
        else if (msg.data && msg.data.gcall && typeof msg.data.gcall === 'object' && !IS_TV) { const f = msg.from, d = msg.data.gcall; gcallQueue = gcallQueue.then(() => groupCalls('onSignal')(f, d)).catch(() => {}); }
        else if (msg.data && msg.data.wt && typeof msg.data.wt === 'object' && !IS_TV) { const f = msg.from, d = msg.data.wt; wtQueue = wtQueue.then(() => walkie('onSignal')(f, d)).catch(() => {}); }
        else if (msg.data && Array.isArray(msg.data.grp)) Groups.onSignal(msg.from, msg.data).catch(() => {});
        else if (msg.data && msg.data.e2e) peers.get(msg.from)?.onE2E(msg.data);
        else if (msg.data && msg.data.resume) peers.get(msg.from)?.onResume(msg.data.resume);
        else if (msg.data && msg.data.resumeOffer) AutoResume.onOffer(msg.from, msg.data.resumeOffer).catch(() => {});
        else if (msg.data && msg.data.resumeYes) AutoResume.onYes(msg.from, msg.data).catch(() => {});
        else if (msg.data && typeof msg.data.probe === 'string') wsSend({ type: 'signal', to: msg.from, data: { probeAck: msg.data.probe.slice(0, 20) } });
        else if (msg.data && typeof msg.data.probeAck === 'string') Presence.ack(msg.from, msg.data.probeAck);
        else if (msg.data && msg.data.away) Presence.set(peers.get(msg.from), false);
        else if (msg.data && msg.data.asleep) {
          const p = peers.get(msg.from);
          if (p) p.asleepAt = Date.now();
          Presence.set(p, false);
          // An iPhone's page stops at once: pause cleanly now rather than send into a connection that's about to die
          if (p && p.busy && msg.data.freeze && (p.job?.send || p.incoming)) p.pause(t(PAUSED_OTHER, { name: p.info.name }));
          else if (p && p.busy) toast(t('The screen of {name} turned off, which pauses the transfer. It continues by itself when {name} is back.', { name: p.info.name }), 6000);
        }
        else if (msg.data && msg.data.awake) {
          // Its screen is back on: continue what we were sending to it
          const p = peers.get(msg.from);
          Presence.set(p, true);
          if (p) {
            p.asleepAt = 0;
            if ([...AutoResume.jobs.values()].some((e) => e.name === p.info.name)) p.showWaiting(t('Resuming…'), 20000);
            AutoResume.offer(p).catch(() => {});
          }
        }
        else if (msg.data && msg.data.resumeAsk) {
          const p = peers.get(msg.from);
          if (p && p.incoming) p.sendResumePoint();
          // It already has everything: its 'received' was lost with the direct link, so say it again via the server
          else if (p && Date.now() - (p.receivedAt || 0) < 120000) wsSend({ type: 'signal', to: p.info.id, data: { received: true } });
        }
        else if (msg.data && msg.data.received) {
          const p = peers.get(msg.from);
          if (p && p.job?.allSent && p.acceptWaiter) p.acceptWaiter(true);
        }
        else if (msg.data && msg.data.abort) {
          const p = peers.get(msg.from);
          if (p && p.asking) { p.asking(false); toast(t('{name} cancelled', { name: p.info.name })); }
          // Paused because a screen turned off: no error, it continues by itself
          else if (p && p.busy && msg.data.pause && msg.data.keep) p.abort(t(screenWasOff() ? PAUSED_SELF : PAUSED_OTHER, { name: p.info.name }), false, true, 'lost', true);
          else if (p && p.busy) p.abort(t('Transfer stopped on {name}', { name: p.info.name }) + `: ${t(String(msg.data.abort).slice(0, 80))}`, false, !!msg.data.keep,
            msg.data.abort === 'Transfer cancelled' ? 'cancel' : '');
        }
        else peers.get(msg.from)?.onSignal(msg.data);
        break;
      case 'code-partner':
        onCodePartner(msg.id);
        break;
      // Bump phones (bump.js): another phone knocked at the same moment
      case 'bump-match':
        window.Bump?.matched(msg);
        break;
      case 'push-result':
        onPushResult(msg);
        break;
        break;
      case 'relay':
        peers.get(msg.from)?.onRelay(msg.data);
        break;
      case 'joined-code':
        pairedCode = msg.code;
        updatePairUi();
        if (joiningTypedCode) {
          // The server sends the peer list before this message, so we know if anyone was waiting
          joiningTypedCode = false;
          pairDlg.close();
          toast(peers.size ? t('Paired! Tap the device to send files') : t('Code {code} joined – waiting for the other device', { code: msg.code }));
        } else {
          toast(t('Pairing code {code} active', { code: msg.code }));
        }
        break;
      case 'joined-public':
        publicRoom = msg.code;
        wantedPublicRoom = msg.code;
        publicLocked = !!msg.locked;
        if (!publicLocked) wantedPublicPass = null;
        try {
          localStorage.setItem(PUBLIC_KEY, msg.code);
          if (wantedPublicPass) localStorage.setItem(PUBLIC_PASS_KEY, wantedPublicPass);
          else localStorage.removeItem(PUBLIC_PASS_KEY);
        } catch {}
        $('#public-pass').value = '';
        updatePublicUi();
        toast(t('You are in public room {code}', { code: msg.code.toUpperCase() }));
        break;
      case 'left-public':
        publicRoom = wantedPublicRoom = wantedPublicPass = null;
        publicLocked = false;
        try { localStorage.removeItem(PUBLIC_KEY); localStorage.removeItem(PUBLIC_PASS_KEY); } catch {}
        updatePublicUi();
        toast(t('You left the public room'));
        break;
      case 'public-error':
        wantedPublicRoom = publicRoom;
        if (msg.reason === 'password' || msg.reason === 'wrong-password') {
          // Ask for the password: open the room section with the code filled in
          wantedPublicPass = null;
          try { localStorage.removeItem(PUBLIC_KEY); localStorage.removeItem(PUBLIC_PASS_KEY); } catch {}
          if (!pairDlg.open) { PairTabs.refresh(); pairDlg.showModal(); }
          PairTabs.show('rooms');
          $('#public-code').value = String(msg.code || '').toUpperCase();
          $('#public-pass').focus();
          toast(msg.reason === 'password' ? t('This room needs a password') : t('Wrong password'));
          break;
        }
        toast(msg.reason === 'full' ? t('That public room is full') : t('Too many attempts. Wait a few minutes and try again.'));
        break;
      case 'code-error':
        joiningTypedCode = false;
        toast(t(msg.reason));
        break;
      case 'left-code':
        pairedCode = null;
        updatePairUi();
        if (!finishingPair) toast(t('Stopped pairing'));
        finishingPair = false;
        break;
    }
  };
  ws.onclose = (e) => {
    if (e?.code === 4001) tabKey = newTabKey(); // a duplicated tab: the server kept the other one under this key
    if (ws !== sock) return;
    clearTimeout(connectTimer);
    // Server restarts, network changes, phone sleeping: reset and reconnect quickly
    offlineReady = false;
    for (const id of [...peers.keys()]) removePeer(id);
    publicRoom = null; // the server forgets rooms on disconnect; rejoined on reconnect
    socketFailures++;
    if (!usePolling && !sock.everOpened && ++wsFailsBeforeOpen >= 2) {
      console.info('WebSocket blocked (antivirus or proxy?) – switching to HTTPS polling');
      usePolling = true;
      report('socket', 'WebSocket blocked, switched to HTTPS polling');
      try { localStorage.setItem(POLL_KEY, String(Date.now() + 24 * 3600 * 1000)); } catch {}
    }
    setOffline(true);
    const delay = [500, 1000, 2000, 3000, 5000][Math.min(socketFailures - 1, 4)];
    reconnectTimer = setTimeout(connectSocket, delay);
  };
}

function ensureConnected() {
  if (!ws || ws.readyState === WebSocket.CLOSED || ws.readyState === WebSocket.CLOSING) {
    socketFailures = 0;
    connectSocket();
  }
}

function setOffline(off) {
  $('#me-scope').textContent = off
    ? t('Connecting…')
    : pairedCode ? t('Pairing with code {code}', { code: pairedCode })
    : publicRoom ? t('In public room {code}', { code: publicRoom.toUpperCase() })
    : t('Visible on this network');
}

// ---------- Team rooms ----------
// A fixed link for a family or an office (omnibeam.site/#team=<secret>&n=<name>). A device that opens it once keeps
// the team and joins it every time OmniBeam opens, on any network, so the team's devices always see each other:
// no codes, no pairing again. The secret only travels in the link (after #, which browsers never send to the
// server); the server gets a hash of it as the room's name. Anyone with the link can join, like a house key, so
// a device only accepts a team's files without asking when that's turned on for the team on that device.
const TEAMS_KEY = 'omnibeam-teams';
const MAX_TEAMS = 5;
const cleanTeamName = (n) => String(n || '').replace(/[\x00-\x1f<>]/g, '').trim().slice(0, 30);
const Teams = {
  list() {
    try {
      return (JSON.parse(localStorage.getItem(TEAMS_KEY)) || []).filter((x) => /^[0-9a-f]{64}$/.test(x?.secret || '') && /^[0-9a-f]{64}$/.test(x?.id || ''));
    } catch { return []; }
  },
  save(list) { try { localStorage.setItem(TEAMS_KEY, JSON.stringify(list)); } catch {} Groups?.refresh(); },
  update(secret, change) { this.save(this.list().map((x) => (x.secret === secret ? { ...x, ...change } : x))); },
  link: (team) => `${location.origin}/#team=${team.secret}&n=${encodeURIComponent(team.name)}`,
  // Teams this device shares with another one (the server lists the rooms they're both in)
  shared(info) {
    const ids = new Set([].concat(info?.teams || []));
    return ids.size ? this.list().filter((x) => ids.has(x.id.slice(0, 16))) : [];
  },
  join(list = this.list()) {
    if (list.length && ws && ws.readyState === WebSocket.OPEN) wsSend({ type: 'join-team', ids: list.map((x) => x.id) });
  },
  async add(secret, name) {
    const list = this.list();
    const old = list.find((x) => x.secret === secret);
    if (old) { this.join([old]); toast(t('You are in the team room {name}', { name: old.name })); return old; }
    if (list.length >= MAX_TEAMS) { toast(t('You can be in up to {n} team rooms. Leave one first.', { n: MAX_TEAMS }), 5000); return null; }
    const team = { secret, id: await sha256Hex(`omnibeam-team:${secret}`), name: cleanTeamName(name) || t('Team'), at: Date.now(), auto: false };
    this.save([...list, team]);
    this.join([team]);
    this.render();
    // Keep this site's data (the team) even when the device runs low on space
    navigator.storage?.persist?.().catch(() => {});
    return team;
  },
  async create(name) {
    name = cleanTeamName(name);
    if (!name) { $('#team-name').focus(); return toast(t('Give the team room a name, like Family or Office')); }
    const team = await this.add(randomSecret(), name);
    if (!team) return;
    $('#team-name').value = '';
    wsSend({ type: 'stat', kind: 'team' });
    toast(t('Team room {name} created. Share its link with your devices.', { name: team.name }), 5000);
    this.share(team);
  },
  leave(secret) {
    const team = this.list().find((x) => x.secret === secret);
    if (!team) return;
    this.save(this.list().filter((x) => x.secret !== secret));
    wsSend({ type: 'leave-team', id: team.id });
    this.render();
    toast(t('You left the team room {name}', { name: team.name }));
  },
  share(team) {
    const url = this.link(team);
    if (navigator.share) navigator.share({ title: t('Join our OmniBeam team room {name}', { name: team.name }), url }).catch(() => {});
    else navigator.clipboard?.writeText(url).then(() => toast(t('Link copied. Open it once on each device of the team.'), 5000), () => toast(url));
  },
  qrOpen: null, // the team whose QR code is showing
  render() {
    const box = $('#team-list');
    if (!box) return;
    const list = this.list();
    box.innerHTML = '';
    $('.team-new').hidden = list.length >= MAX_TEAMS;
    for (const team of list) {
      const here = [...peers.values()].filter((p) => this.shared(p.info).some((x) => x.secret === team.secret));
      const row = document.createElement('div');
      row.className = 'paired-row team-row';
      row.innerHTML = `<div class="team-top"><i class="dot" aria-hidden="true"></i><span class="team-name"></span><small class="muted team-here"></small></div>`
        + `<div class="team-btns"><button class="btn small" data-team="share">${t('Share link')}</button>`
        + `<button class="btn ghost small" data-team="qr">${t('QR code')}</button>`
        + `<button class="btn ghost small" data-team="leave">${t('Leave')}</button>`
        + `<label class="auto-toggle" title="${t('Accept files from this team without asking')}"><input type="checkbox" data-k="auto"> ${t('Auto-accept')}</label></div>`;
      $('.team-name', row).textContent = team.name;
      $('.team-here', row).textContent = here.length ? t('{n} here now', { n: here.length }) : t('nobody else here now');
      $('.dot', row).classList.toggle('on', here.length > 0);
      const auto = $('[data-k=auto]', row);
      auto.checked = !!team.auto;
      auto.onchange = () => this.update(team.secret, { auto: auto.checked });
      row.onclick = (e) => {
        const act = e.target.closest('[data-team]')?.dataset.team;
        if (act === 'share') this.share(team);
        if (act === 'leave') { if (confirm(t('Leave the team room {name}? Open its link again to come back.', { name: team.name }))) this.leave(team.secret); }
        if (act === 'qr') { this.qrOpen = this.qrOpen === team.secret ? null : team.secret; this.render(); }
      };
      box.appendChild(row);
      if (this.qrOpen === team.secret) {
        const qrBox = document.createElement('div');
        qrBox.className = 'pair-qr team-qr';
        qrBox.setAttribute('role', 'img');
        qrBox.setAttribute('aria-label', t('QR code of the team room link'));
        box.appendChild(qrBox);
        const draw = () => {
          try {
            const qr = qrcode(0, 'M');
            qr.addData(this.link(team));
            qr.make();
            qrBox.innerHTML = qr.createSvgTag({ cellSize: 4, margin: 2, scalable: true });
          } catch {}
        };
        if (typeof qrcode === 'function') draw(); else loadQr().then(draw, () => {});
      }
    }
  },
};
$('#team-name').onkeydown = (e) => { if (e.key === 'Enter') Teams.create(e.target.value); };
window.addEventListener('storage', (e) => { if (e.key === TEAMS_KEY && pairDlg.open) Teams.render(); });

// ---------- Public rooms ----------
// A 5-letter code anyone can join, from any network, and stay in (remembered across visits) until leaving.
// password (optional): creating a room sets it; joining a room that has one needs it
async function joinPublic(code, password = '') {
  code = String(code || '').toLowerCase().replace(/[^a-z]/g, '').slice(0, 5);
  if (code.length !== 5) return toast(t('A public room code has 5 letters'));
  const pass = password ? await roomPassHash(code, password) : null;
  wantedPublicRoom = code;
  wantedPublicPass = pass;
  wsSend({ type: 'join-public', code, pass: pass || undefined });
}
async function roomPassHash(code, password) {
  const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`omnibeam-room:${code}:${password}`));
  return [...new Uint8Array(hash)].map((b) => b.toString(16).padStart(2, '0')).join('');
}
function randomRoomCode() {
  const letters = 'abcdefghjkmnpqrstuvwxyz'; // no i, l, o: easy to read out loud
  const b = new Uint8Array(5);
  crypto.getRandomValues(b);
  return [...b].map((x) => letters[x % letters.length]).join('');
}
function publicLink(code) {
  return `${location.origin}${appPath()}#room=${code}`;
}
function updatePublicUi() {
  $('#public-idle').hidden = !!publicRoom;
  $('#public-active').hidden = !publicRoom;
  $('#public-show').textContent = publicRoom ? publicRoom.toUpperCase() : '';
  $('#public-lock').hidden = !publicRoom || !publicLocked;
  setOffline(!ws || ws.readyState !== WebSocket.OPEN);
  Groups?.refresh();
}

// ---------- Group chat of a room (group.js) ----------
// Everyone in the same public room, or in the same team room, can write to all of them at once, once there are
// three devices or more. Who is in which room: each device tells the others a proof for each of its rooms
// (made from the room's code or team secret and both devices' ids, signal {grp}), which only a device that knows
// the room can check; nobody can claim a room it isn't in, and the server learns nothing new. The messages
// themselves go to each member over its own encrypted connection ({t:'gtext'} and voice messages with g). Kept on
// this device (Keep history), like a chat with one device. Only the devices in the room right now get them.
const GROUPS_KEY = 'omnibeam-groups';
const GROUP_MAX = 200; // messages kept per group
const loadGroup = () => loadScript('/group.js?v=3');
var Groups = { // (var: updatePublicUi and Teams may run before this line)
  mine: new Map(), // group id -> { name, secret }
  timer: 0,
  refresh() {
    clearTimeout(this.timer);
    this.timer = setTimeout(() => this.update().catch(() => {}), 300);
  },
  async update() {
    const next = new Map();
    if (publicRoom) next.set('g' + (await sha256Hex('omnibeam-group:room:' + publicRoom)).slice(0, 16), { name: t('Room {code}', { code: publicRoom.toUpperCase() }), secret: 'room:' + publicRoom });
    for (const team of Teams.list()) next.set('g' + (await sha256Hex('omnibeam-group:team:' + team.secret)).slice(0, 16), { name: team.name, secret: 'team:' + team.secret });
    const changed = [...next.keys()].join() !== [...this.mine.keys()].join();
    this.mine = next;
    if (changed) for (const p of peers.values()) this.tell(p);
    this.paint();
  },
  proof: (secret, from, to) => sha256Hex(`omnibeam-group:${secret}:${from}:${to}`).then((h) => h.slice(0, 32)),
  async tell(p, answer = false) {
    if (IS_TV || !me.id || !p) return;
    p.grpTold = true;
    const proofs = await Promise.all([...this.mine.values()].map((g) => this.proof(g.secret, me.id, p.info.id)));
    wsSend({ type: 'signal', to: p.info.id, data: { grp: proofs, ...(answer ? { grpAns: 1 } : {}) } });
  },
  async onSignal(from, data) {
    const p = peers.get(from);
    if (!p || IS_TV) return;
    const got = new Set([].concat(data.grp).filter((x) => typeof x === 'string').slice(0, 20));
    p.groups = new Set();
    for (const [id, g] of this.mine) if (got.has(await this.proof(g.secret, from, me.id))) p.groups.add(id);
    // Always answered (an answer isn't), so both sides know each other's rooms whoever joined first
    if (!data.grpAns) this.tell(p, true);
    this.paint();
    window.Group?.refresh?.();
  },
  members(gid) { return [...peers.values()].filter((p) => p.groups?.has(gid)); },
  // ---- Messages, kept on this device ----
  all() { try { return JSON.parse(localStorage.getItem(GROUPS_KEY)) || {}; } catch { return {}; } },
  save(all) {
    try { localStorage.setItem(GROUPS_KEY, JSON.stringify(all)); } catch {}
    this.paint();
    window.Group?.refresh?.();
  },
  items(gid) {
    const cutoff = keepCutoff();
    return (this.all()[gid]?.items || []).filter((m) => m.at >= cutoff);
  },
  add(gid, item) {
    const all = this.all();
    const g = all[gid] || (all[gid] = { items: [], read: 0 });
    if (item.id && g.items.some((m) => m.id === item.id)) return false;
    g.name = this.mine.get(gid)?.name || g.name;
    g.items.push(item);
    const cutoff = keepCutoff();
    g.items = g.items.filter((m) => m.at >= cutoff).slice(-GROUP_MAX);
    this.save(all);
    return true;
  },
  read(gid) {
    if (!this.unread(gid)) return;
    const all = this.all();
    all[gid].read = Date.now();
    try { localStorage.setItem(GROUPS_KEY, JSON.stringify(all)); } catch {}
    this.paint();
  },
  unread(gid) {
    const g = this.all()[gid];
    return g ? g.items.filter((m) => !m.mine && m.at > (g.read || 0) && m.at >= keepCutoff()).length : 0;
  },
  // A message (or a voice message) from a member of a group this device is in
  arrived(peer, gid, item) {
    if (!this.mine.has(gid) || !peer.groups?.has(gid)) return;
    // @mentions (2026-11-29): @this device's name, or @everyone
    const at = !item.voice && this.mentions(item.text);
    if (!this.add(gid, { ...item, from: peer.info.name, at: Date.now(), ...(at ? { men: 1 } : {}) })) return;
    if (window.Group?.showing?.(gid)) { this.read(gid); return messageSound(); }
    messageSound();
    const title = at ? t('{name} mentioned you in {group}', { name: peer.info.name, group: this.mine.get(gid).name }) : `${peer.info.name} · ${this.mine.get(gid).name}`;
    if (document.hidden || at) notify(title, item.text.slice(0, 100), at ? { always: true } : {});
    if (!document.hidden) toast(`${title}: ${item.text.slice(0, 80)}`, at ? 7000 : 4000);
  },
  // Does this text mention this device (@its name, any case, not part of a longer word) or @everyone?
  mentions(text) {
    const s = String(text || '').toLowerCase();
    const names = [me.name, customName()].filter(Boolean).map((n) => '@' + String(n).toLowerCase());
    if (/(^|\s)@(everyone|all)(?![\p{L}\p{N}_])/u.test(s)) return true;
    return names.some((n) => {
      let i = s.indexOf(n);
      while (i >= 0) {
        const before = i ? s[i - 1] : ' ';
        const after = s.slice(i + n.length, i + n.length + 1);
        if (/\s|[(\[]/.test(before) && !/[\p{L}\p{N}_]/u.test(after)) return true;
        i = s.indexOf(n, i + 1);
      }
      return false;
    });
  },
  // The bar above the devices: one button per group with three devices or more (this one included)
  paint() {
    if (!peersEl || IS_TV) return;
    let bar = document.getElementById('groups');
    const list = [...this.mine].filter(([gid]) => this.members(gid).length >= 2);
    if (!list.length) { bar?.remove(); return; }
    if (!bar) {
      bar = document.createElement('div');
      bar.id = 'groups';
      bar.className = 'groups-bar';
      bar.onclick = (e) => {
        const gid = e.target.closest('[data-group]')?.dataset.group;
        if (gid) openGroup(gid);
      };
      peersEl.before(bar);
    }
    bar.innerHTML = '';
    for (const [gid, g] of list) {
      const n = this.members(gid).length + 1;
      const unread = this.unread(gid);
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'group-chip';
      b.dataset.group = gid;
      b.innerHTML = '<span class="gi" aria-hidden="true">👥</span><span class="gt"><b></b><small></small></span>';
      $('b', b).textContent = t('Group chat') + ' · ' + g.name;
      $('small', b).textContent = t('{n} devices', { n });
      if (unread) {
        const badge = document.createElement('span');
        badge.className = 'chat-badge';
        badge.textContent = unread > 99 ? '99+' : String(unread);
        b.appendChild(badge);
      }
      b.setAttribute('aria-label', `${t('Group chat')} · ${g.name} · ${t('{n} devices', { n })}` + (unread ? ` · ${unread}` : ''));
      bar.appendChild(b);
    }
  },
};
Groups.refresh();
async function openGroup(gid) {
  try {
    await Promise.all([loadGroup(), loadChat(), loadVoice().catch(() => {})]); // (chat.js: its look)
  } catch (err) {
    return toast(err.message);
  }
  wsSend({ type: 'stat', kind: 'chat' });
  window.Group.open(gid);
}
window.addEventListener('storage', (e) => { if (e.key === GROUPS_KEY) { Groups.paint(); window.Group?.refresh?.(); } });

// ---------- Notes and to-dos (notes.js) ----------
// Notes and to-do lists kept on this device and synced with its paired devices whenever both are online (each
// change goes to them at once; on meeting, they compare and swap what changed). Nothing is kept on the server.
const NOTES_KEY = 'omnibeam-notes';
const loadNotes = () => loadScript('/notes.js?v=1');
// remote.js: slides (a PDF or photos) on this screen, and a phone as their remote
const loadRemote = () => loadScript('/remote.js?v=1');
const notesUsed = () => { try { return !!localStorage.getItem(NOTES_KEY); } catch { return false; } };
function openNotes() {
  loadNotes().then(() => window.Notes.open(), (err) => toast(err.message));
}

// Phones drop sockets when locked or in the background: reconnect as soon as we're back
document.addEventListener('visibilitychange', () => { if (!document.hidden) ensureConnected(); });
window.addEventListener('online', ensureConnected);
window.addEventListener('pageshow', (e) => { if (e.persisted) ensureConnected(); });

// Leave cleanly so other devices remove us right away
window.addEventListener('pagehide', () => {
  if (ws) { ws.onclose = null; ws.close(); ws = null; }
  for (const id of [...peers.keys()]) removePeer(id);
});

// Paste anywhere -> send to the only peer if there's exactly one
document.addEventListener('paste', (e) => {
  if (document.querySelector('dialog[open]') || peers.size !== 1) return;
  const peer = [...peers.values()][0];
  const files = [...(e.clipboardData?.files || [])];
  if (files.length) peer.sendFiles(files);
  else {
    const text = e.clipboardData?.getData('text');
    if (text) peer.sendText(text);
  }
});

// ---------- Keyboard shortcuts (2026-11-29): ? shows them all ----------
// Single keys work on the main screen while no window is open and nothing is being typed in; ? works everywhere
// (except while typing). The list also has the keys of the chat, the whiteboard (board.js) and slides (remote.js).
const MAC = /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent);
const SHORTCUT_KEYS = {
  p: '#btn-pair', h: '#btn-history', s: '#btn-settings', l: '#btn-link', r: '#btn-request', f: '#btn-ftools', n: '#btn-notes', q: '#btn-qrscan', t: '#btn-theme',
};
const onlineCards = () => [...$('#peers').querySelectorAll('.peer:not(.offline)')].filter((el) => !el.hidden && el.offsetParent !== null)
  .map((el) => [...peers.values()].find((p) => p.el === el)).filter(Boolean);
function openShortcuts() {
  let dlg = $('#dlg-keys');
  if (!dlg) {
    dlg = document.createElement('dialog');
    dlg.id = 'dlg-keys';
    dlg.className = 'keys-dialog';
    dlg.setAttribute('aria-labelledby', 'keys-title');
    document.body.appendChild(dlg);
    dlg.addEventListener('click', (e) => { if (e.target === dlg || e.target.closest('[data-act=close]')) dlg.close(); });
  }
  const mod = MAC ? '⌘' : 'Ctrl';
  const k = (...keys) => keys.map((x) => `<kbd>${escapeHtml(x)}</kbd>`).join(' + ');
  const groups = [
    [t('Main screen'), [
      [k('?'), t('Show these shortcuts')],
      [k('1') + ' … ' + k('9'), t('Send files to the 1st … 9th device')],
      [k('Shift', '1') + ' … ' + k('9'), t('Open the chat with the 1st … 9th device')],
      [k(mod, 'V'), t('Send what you copied to the only device here')],
      [k('P'), t('Pair a device')],
      [k('H'), t('Received files and history')],
      [k('L'), t('Share files by link')],
      [k('R'), t('Request files')],
      [k('F'), t('File tools')],
      [k('N'), t('Notes and to-dos')],
      [k('Q'), t('Scan a QR code')],
      [k('T'), t('Change the theme')],
      [k('S'), t('Settings')],
      [k('Esc'), t('Close the window')],
    ]],
    [t('Chat'), [
      [k('Enter'), t('Send the message')],
      [k('Shift', 'Enter'), t('New line')],
      [k('↑'), t('Edit your last message (in an empty box)')],
      [k('Esc'), t('Stop editing or close the chat')],
    ]],
    [t('Whiteboard'), [
      [k(mod, 'Z'), t('Undo')],
      [k(mod, 'Y'), t('Redo')],
      [k(mod, '+') + ' / ' + k(mod, '−'), t('Zoom in / out')],
      [k(mod, '0'), t('Fit the board')],
    ]],
    [t('Slides'), [
      [k('→') + ' / ' + k('Space'), t('Next slide')],
      [k('←'), t('Previous slide')],
      [k('B'), t('Black screen')],
      [k('F'), t('Full screen')],
      [k('Esc'), t('Stop the slides')],
    ]],
  ];
  dlg.innerHTML = `<h3 id="keys-title">${escapeHtml(t('Keyboard shortcuts'))}</h3>`
    + groups.map(([title, rows]) => `<h4>${escapeHtml(title)}</h4><dl class="keys-list">${rows.map(([keys, what]) => `<dt>${keys}</dt><dd>${escapeHtml(what)}</dd>`).join('')}</dl>`).join('')
    + `<div class="row"><button type="button" class="btn" data-act="close">${escapeHtml(t('Close'))}</button></div>`;
  if (!dlg.open) dlg.showModal();
}
document.addEventListener('keydown', (e) => {
  if (e.defaultPrevented || e.isComposing || e.ctrlKey || e.metaKey || e.altKey || IS_TV) return;
  if (e.target?.closest?.('input, textarea, select, [contenteditable], .wb-text')) return;
  if (e.key === '?') {
    if ($('#dlg-keys')?.open || $('#dlg-present')?.open) return;
    e.preventDefault();
    return openShortcuts();
  }
  if (document.querySelector('dialog[open]') || !menuEl.hidden || $('#dlg-lock')?.open) return;
  const digit = /^Digit([1-9])$/.exec(e.code || '');
  if (digit) {
    const p = onlineCards()[Number(digit[1]) - 1];
    if (!p) return;
    e.preventDefault();
    if (e.shiftKey) openChat(p);
    else pickAndSend(fileInput, [p]);
    return;
  }
  if (e.shiftKey) return;
  const sel = SHORTCUT_KEYS[e.key.toLowerCase()];
  const btn = sel && $(sel);
  if (!btn || btn.hidden || btn.disabled) return;
  e.preventDefault();
  btn.click();
});

// Ask for notification permission on first interaction
document.addEventListener('click', () => {
  if ('Notification' in window && Notification.permission === 'default') Notification.requestPermission();
}, { once: true });

// ---------- Fast Wi-Fi mode (iPhone / iPad) ----------
// Safari hides the device's local network address from WebRTC unless the page has been allowed to use the
// microphone or camera. Without it, two devices on the same Wi-Fi can only reach each other through the
// router's public address, which many home routers don't allow, so transfers fall back to the server.
// Allowing the microphone once lets Safari share the local address. Nothing is recorded: the microphone
// stream is stopped immediately.
let fastWifi = false;
async function enableFastWifi(ask) {
  if (fastWifi || !navigator.mediaDevices?.getUserMedia) return fastWifi;
  if (!ask) {
    // On page load only when already allowed, so nobody gets a prompt they didn't ask for
    try {
      const st = await navigator.permissions?.query({ name: 'microphone' });
      if (!st || st.state !== 'granted') return false;
    } catch {
      return false;
    }
    // Chrome, Edge and Firefox share the local address as soon as the permission is granted; only Safari needs
    // the microphone to have been opened on this page
    if (!isIOS && !/^((?!Chrome|Android).)*Safari/.test(navigator.userAgent)) {
      fastWifi = true;
      updateFastButton();
      return true;
    }
  }
  try {
    const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    stream.getTracks().forEach((t) => t.stop());
    fastWifi = true;
    // Earlier connection attempts were made without the local address: let the next send try direct again
    for (const p of peers.values()) {
      if (p.busy || p.direct) continue;
      p.closePc();
      p.directFailedAt = 0;
      p.useRelay = false;
    }
  } catch {}
  updateFastButton();
  return fastWifi;
}
// The button is always offered on iPhone/iPad (Safari needs it for any direct local connection), and on other
// devices once a transfer to a device on the same Wi-Fi didn't go directly
let sameNetIndirect = false;
function noteIndirect() {
  if (sameNetIndirect) return;
  sameNetIndirect = true;
  updateFastButton();
}
function updateFastButton() {
  $('#btn-fast').hidden = fastWifi || !navigator.mediaDevices?.getUserMedia || !(isIOS || sameNetIndirect);
}
// A sudden "wants to use your microphone" on a file-sharing site is alarming: first a small window says why, and
// only "Continue" opens the browser's question. Resolves to true when fast Wi-Fi is on.
function askFastWifi() {
  const dlg = $('#dlg-fast');
  return new Promise((resolve) => {
    dlg.onclick = async (e) => {
      const act = e.target.closest('[data-act]')?.dataset.act;
      if (!act) return;
      dlg.onclose = null;
      dlg.close();
      if (act !== 'go') return resolve(false);
      const on = await enableFastWifi(true);
      toast(on ? t('Fast Wi-Fi transfers are on') : t('Microphone access was not allowed, so transfers may go through the server'));
      resolve(on);
    };
    dlg.onclose = () => resolve(false);
    dlg.showModal();
  });
}
window.askFastWifi = askFastWifi;

// ---------- "I have the legal right to share this" ----------
// Asked once per device: before the first send to a device (Peer.sendFiles), the first link (drop.js), the first
// shared folder (browse.js). Ticked once, it is remembered in this browser and not asked again.
const RIGHTS_KEY = 'omnibeam-rights';
function rightsOk() {
  try { return localStorage.getItem(RIGHTS_KEY) === '1'; } catch { return false; }
}
function setRights(on) {
  try { if (on) localStorage.setItem(RIGHTS_KEY, '1'); else localStorage.removeItem(RIGHTS_KEY); } catch {}
}
// The box wasn't ticked: show where it is (a short nudge) and move the focus there
function needRights(box) {
  box.classList.remove('need');
  void box.offsetWidth; // (so the nudge plays again)
  box.classList.add('need');
  box.querySelector('input').focus();
  toast(t('Tick the box first to confirm you may share it.'));
}
// Resolves true once the box is ticked and Continue pressed (at once if it was ticked before), false on Cancel.
// Sends that start together (Send to all) share one question.
let rightsAsk = null;
function confirmRights() {
  if (rightsOk()) return Promise.resolve(true);
  if (rightsAsk) return rightsAsk;
  const dlg = $('#dlg-rights');
  const box = $('#rights-box', dlg);
  const check = $('input', box);
  check.checked = false;
  box.classList.remove('need');
  rightsAsk = new Promise((resolve) => {
    const done = (ok) => {
      dlg.onclick = dlg.onclose = null;
      if (dlg.open) dlg.close();
      rightsAsk = null;
      if (ok) setRights(true);
      resolve(ok);
    };
    dlg.onclick = (e) => {
      const act = e.target.closest('[data-act]')?.dataset.act;
      if (act === 'no') done(false);
      else if (act === 'go') { if (check.checked) done(true); else needRights(box); }
    };
    dlg.onclose = () => done(false);
    dlg.showModal();
  });
  return rightsAsk;
}
Object.assign(window, { rightsOk, setRights, needRights, confirmRights });
$('#btn-fast').onclick = () => askFastWifi();
updateFastButton();
enableFastWifi(false);

// ---------- Connection check ----------
// Opened from the network ID next to this device's name, and the speed test from a device card, Settings or the
// menu. Both are in more.js.
const runConnectionCheck = more('runConnectionCheck');
const checkSpeedWith = more('checkSpeedWith');
$('#me-network').onclick = () => runConnectionCheck();

// ---------- One-tap pairing with a QR code ----------
// The pairing dialog shows a QR code whose link holds a one-time secret (after #, so it is never sent to the server
// as part of an address). The phone's camera opens the link; OmniBeam there joins the secret's room and proves it
// has the secret. This device answers with its own proof and a new pairing secret, which both save, and the
// one-time secret is dropped: each QR code pairs one device, within 10 minutes, and an old link pairs nobody.
const QR_PAIR_MS = 10 * 60 * 1000;
let qrPair = null; // the QR code this device shows: { secret, until }
let qrScan = null; // a QR code scanned to open this page: { secret, name, until }
function startQrPair() {
  if (qrPair && qrPair.until > Date.now() + 60000) return renderPairQr();
  if (qrPair) wsSend({ type: 'leave-secret', secret: qrPair.secret });
  qrPair = { secret: randomSecret(), until: Date.now() + QR_PAIR_MS, pin: IS_TV ? tvPin() : '', bad: 0 };
  wsSend({ type: 'join-secrets', secrets: [qrPair.secret] });
  renderPairQr();
}
function qrPairLink() {
  return `${location.origin}${appPath()}#qr=${qrPair.secret}&n=${encodeURIComponent((me.name || customName() || deviceName()).slice(0, 40))}${qrPair.pin ? '&p=1' : ''}`;
}
setInterval(() => {
  if (qrPair && qrPair.until < Date.now() && !loadPaired().some((p) => p.secret === qrPair.secret)) {
    wsSend({ type: 'leave-secret', secret: qrPair.secret });
    qrPair = null;
    renderPairQr();
  }
}, 60000);
// Like pairProof, for a different message, so a proof made for one can't be used as the other
// With a PIN (TV mode), the PIN is part of the key: the QR code alone can't pair, and the PIN never travels.
async function qrProof(secret, from, to, what, pin) {
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(pin ? `${secret}|${pin}` : secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const sig = new Uint8Array(await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(`omnibeam-qr-${what}:${from}>${to}`)));
  return [...sig.slice(0, 16)].map((b) => b.toString(16).padStart(2, '0')).join('');
}
// On the phone: prove to the devices here that we scanned their code
async function sendQrHello(peer) {
  if (!qrScan || qrScan.until < Date.now() || !me.id || !crypto.subtle) return;
  const proof = await qrProof(qrScan.secret, me.id, peer.info.id, 'scan', qrScan.pin);
  if (peers.get(peer.info.id) === peer) wsSend({ type: 'signal', to: peer.info.id, data: { qrPair: proof, name: me.name } });
}
// On the device showing the code: the phone proved it scanned it
async function onQrPair(from, proof) {
  if (!qrPair || qrPair.until < Date.now() || typeof proof !== 'string' || !crypto.subtle) return;
  if (proof !== await qrProof(qrPair.secret, from, me.id, 'scan', qrPair.pin)) {
    // A wrong PIN: after 5 tries the code is replaced, so it can't be guessed
    if (qrPair.pin && ++qrPair.bad >= 5) {
      wsSend({ type: 'leave-secret', secret: qrPair.secret });
      qrPair = null;
      renderPairQr();
    }
    return;
  }
  const name = peers.get(from)?.info.name || t('Paired device');
  const once = qrPair.secret;
  const pin = qrPair.pin;
  qrPair = null;
  const secret = randomSecret();
  wsSend({ type: 'signal', to: from, data: { qrOk: await qrProof(once, me.id, from, 'ok', pin), newSecret: secret, name: me.name } });
  wsSend({ type: 'leave-secret', secret: once });
  rememberPairing(secret, name);
  renderPairQr();
  if (pairDlg.open) pairDlg.close();
  toast(t('Paired with {name} – you\'ll find each other automatically from now on', { name }));
}
// On the phone: the device that showed the code proved it did, and sent the pairing secret to keep
async function onQrOk(from, data) {
  if (!qrScan || !crypto.subtle || !peers.get(from) || typeof data.qrOk !== 'string' || !/^[0-9a-f]{64}$/.test(data.newSecret || '')) return;
  const name = peers.get(from).info.name || t('Paired device'); // read before the wait: the other device may drop off meanwhile
  if (data.qrOk !== await qrProof(qrScan.secret, from, me.id, 'ok', qrScan.pin)) return;
  if (!qrScan) return; // pairing ended (timed out or cancelled) while the check ran
  const once = qrScan.secret;
  qrScan = null;
  wsSend({ type: 'leave-secret', secret: once });
  rememberPairing(data.newSecret, name);
  toast(t('Paired with {name} – you\'ll find each other automatically from now on', { name }));
}
// ---------- Pair with a device on the same Wi‑Fi (2026-12-02) ----------
// The Pair button on a Nearby card asks that device. It shows who asks and a 4-digit code that this device shows too
// (made from both devices and a one-time number, so both can check they are the right pair), and pairs only when
// someone there taps Pair. That device makes the pairing secret and sends it back, as in QR pairing. While one ask
// is on screen others wait, and after No that device's asks are ignored for a minute.
var NearPair = {
  out: new Map(),    // device id -> { nonce, at }: asks this device sent
  noUntil: new Map(), // device id -> until when its asks are ignored (it was told No)
  open: null,        // the ask on screen: { from, nonce }
  async code(asker, asked, nonce) {
    const h = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`omnibeam-near:${asker}>${asked}:${nonce}`)));
    return String(new DataView(h.buffer).getUint32(0) % 10000).padStart(4, '0');
  },
  async ask(peer) {
    if (!peer || peer.pairSecret || !me.id || !crypto.subtle) return;
    const nonce = randomSecret().slice(0, 16);
    this.out.set(peer.info.id, { nonce, at: Date.now() });
    const code = await this.code(me.id, peer.info.id, nonce);
    wsSend({ type: 'signal', to: peer.info.id, data: { nearPair: nonce, name: me.name } });
    toast(t('Asked {name} to pair. Check that it shows the code {code}, then tap Pair there.', { name: peer.info.name, code }), 10000);
  },
  async onAsk(from, nonce) {
    const peer = peers.get(from);
    if (!peer || peer.pairSecret || !/^[0-9a-f]{16}$/.test(nonce) || !crypto.subtle || this.open) return;
    if ((this.noUntil.get(from) || 0) > Date.now()) return;
    const code = await this.code(from, me.id, nonce);
    this.open = { from, nonce };
    let d = document.getElementById('dlg-nearpair');
    if (!d) {
      d = document.createElement('dialog');
      d.id = 'dlg-nearpair';
      d.setAttribute('aria-labelledby', 'nearpair-title');
      d.innerHTML = '<h3 id="nearpair-title"></h3><p></p><p class="small muted np-check"></p><p class="np-code" aria-live="polite"></p><div class="row"><button type="button" class="btn ghost" data-act="no"></button><button type="button" class="btn" data-act="yes"></button></div>';
      document.body.appendChild(d);
    }
    const name = peer.info.name;
    $('h3', d).textContent = t('Pair with {name}?', { name });
    $('p', d).textContent = t('{name} is on the same Wi‑Fi and wants to pair with this device. Paired devices find each other from now on, also on other networks. Pair only with your own devices or people you know.', { name });
    $('.np-check', d).textContent = t('Check that {name} shows the same code:', { name });
    $('.np-code', d).textContent = code;
    $('[data-act=no]', d).textContent = t('Not now');
    $('[data-act=yes]', d).textContent = t('Pair');
    const done = (yes) => {
      if (!this.open || this.open.nonce !== nonce) return;
      this.open = null;
      if (d.open) d.close();
      const p = peers.get(from);
      if (!yes) {
        this.noUntil.set(from, Date.now() + 60000);
        if (p) wsSend({ type: 'signal', to: from, data: { nearNo: nonce } });
        return;
      }
      if (!p) return toast(t('{name} is not here any more.', { name }));
      const secret = randomSecret();
      wsSend({ type: 'signal', to: from, data: { nearOk: nonce, newSecret: secret, name: me.name } });
      rememberPairing(secret, p.info.name);
      toast(t('Paired with {name} – you\'ll find each other automatically from now on', { name: p.info.name }));
    };
    d.onclick = (e) => { const a = e.target.closest('[data-act]')?.dataset.act; if (a) done(a === 'yes'); };
    d.oncancel = () => done(false);
    d.onclose = () => done(false);
    d.showModal();
    // Unanswered for 2 minutes: the ask ends
    setTimeout(() => { if (this.open?.nonce === nonce) { this.open = null; d.onclose = null; if (d.open) d.close(); } }, 120000);
  },
  onOk(from, data) {
    const o = this.out.get(from);
    if (!o || o.nonce !== data.nearOk || Date.now() - o.at > 130000 || !/^[0-9a-f]{64}$/.test(data.newSecret || '')) return;
    this.out.delete(from);
    const name = peers.get(from)?.info.name || t('Paired device');
    rememberPairing(data.newSecret, name);
    toast(t('Paired with {name} – you\'ll find each other automatically from now on', { name }));
  },
  onNo(from, nonce) {
    const o = this.out.get(from);
    if (!o || o.nonce !== nonce) return;
    this.out.delete(from);
    toast(t('{name} didn\'t pair this time.', { name: peers.get(from)?.info.name || t('the other device') }));
  },
};
function scanFromLink(secret, name, needPin) {
  let pin = '';
  if (needPin) {
    pin = (prompt(t('{name} has a PIN. Type the PIN to pair:', { name: name || t('the other device') })) || '').trim();
    if (!pin) return;
  }
  qrScan = { secret, name, pin, until: Date.now() + QR_PAIR_MS };
  toast(t('Pairing with {name}…', { name: name || t('the other device') }));
  if (ws && ws.readyState === WebSocket.OPEN) {
    wsSend({ type: 'join-secrets', secrets: [secret] });
    for (const p of peers.values()) sendQrHello(p);
  }
  setTimeout(() => {
    if (qrScan?.secret !== secret) return;
    qrScan = null;
    wsSend({ type: 'leave-secret', secret });
    toast(pin ? t('Could not pair. Check the PIN and scan the QR code again.') : t('Could not pair. Keep OmniBeam open on the other device and scan its QR code again.'));
  }, pin ? 12000 : 20000);
}

// ---------- TV mode (omnibeam.site/tv) ----------
// For a smart TV's browser: no sending, just a big QR code. A phone scans it with its camera, which opens OmniBeam
// there and pairs it with the TV (the one-tap QR pairing above); then the phone taps the TV and picks photos.
// Phones on the same Wi-Fi see the TV without scanning. Paired devices' files are accepted by themselves. Photos and
// videos play as a slideshow, with a photo wall, music and messages on screen, and a phone can be the remote (tv.js).
const TV_PIN_KEY = 'omnibeam-tv-pin';
function tvPin() { try { return localStorage.getItem(TV_PIN_KEY) || ''; } catch { return ''; } }
// The TV screen itself is in tv.js (the TV page loads it after this script; see server.js tvPage)
const loadTv = () => loadScript('/tv.js?v=6');

// ---------- Quick tour ----------
// Three short steps: open it on the other device, pair if it doesn't show up, tap to send. Opened from the ⋯ menu
// ("Show the quick tour"). It no longer opens by itself on a first visit (2026-11-22): the "Ready to beam" card says
// the same, and a tour plus the cookie banner on top of the app was too much before anyone had seen it.
const TOUR_KEY = 'omnibeam-tour';
// The tour window comes with the Help windows (parts/info.html, loadInfoDialogs) the first time it is opened, so
// the home page itself is smaller (SEO checkers' 40 KB page limit and 1,500 elements, 2026-12-04)
let tourDlg = null;
let tourStep = 0;
function showTourStep(n) {
  tourStep = n;
  const steps = tourDlg.querySelectorAll('.tour-step');
  steps.forEach((s, i) => { s.hidden = i !== n; });
  tourDlg.querySelectorAll('.tour-dots i').forEach((d, i) => d.classList.toggle('on', i === n));
  $('[data-tour=back]', tourDlg).hidden = n === 0;
  $('[data-tour=skip]', tourDlg).hidden = n === steps.length - 1;
  $('[data-tour=next]', tourDlg).textContent = n === steps.length - 1 ? t('Start') : t('Next');
}
function setupTour() {
  tourDlg = $('#dlg-tour');
  tourDlg.onclose = () => { try { localStorage.setItem(TOUR_KEY, 'done'); } catch {} };
  tourDlg.onclick = (e) => {
    const act = e.target.closest('[data-tour]')?.dataset.tour;
    const last = tourDlg.querySelectorAll('.tour-step').length - 1;
    if (act === 'next') { if (tourStep < last) showTourStep(tourStep + 1); else tourDlg.close(); }
    if (act === 'back' && tourStep > 0) showTourStep(tourStep - 1);
    if (act === 'skip') tourDlg.close();
    if (act === 'pair') { tourDlg.close(); $('#btn-pair').click(); }
  };
}
function openTour() {
  loadInfoDialogs().then(() => {
    if (!tourDlg) setupTour();
    showTourStep(0);
    if (!tourDlg.open) tourDlg.showModal();
  }, (err) => toast(err.message));
}
$('#tour-open').onclick = () => { $('#dlg-settings').close(); openTour(); };

// ---------- Notifications while OmniBeam is closed (web push) ----------
// With notifications on, a paired device that wants to send files while OmniBeam is closed here wakes this device
// with a notification (through the server and the browser's push service), and so do files from the iPhone
// Shortcut. Tapping the notification opens OmniBeam and the files arrive. On iPhone and iPad this only works
// in OmniBeam added to the Home Screen (iOS 16.4 or later): Safari tabs can't get notifications.
const PUSH_KEY = 'omnibeam-push';
let pushPublicKey = null; // the server's key, from /config.json
const pushSupported = () => 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
const isStandalone = () => window.matchMedia?.('(display-mode: standalone)').matches || navigator.standalone === true;
const pushOn = () => { try { return localStorage.getItem(PUSH_KEY) === 'on' && Notification.permission === 'granted'; } catch { return false; } };
const b64uBytes = (s) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));
// Was this subscription made with another server key (after the keys were changed, or moving servers)?
const oldPushKey = (sub) => {
  const key = sub?.options?.applicationServerKey;
  return !!(key && btoa(String.fromCharCode(...new Uint8Array(key))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '') !== pushPublicKey);
};
async function sendPushSub() {
  if (!pushPublicKey || !pushSupported() || !pushOn() || !ws || ws.readyState !== WebSocket.OPEN) return;
  try {
    const reg = await navigator.serviceWorker.ready;
    let sub = await reg.pushManager.getSubscription();
    // The server's key changed: drop the old subscription (the old key can't reach this device any more) and make
    // a new one without asking (notifications are already allowed). If the browser won't, they show as off.
    if (sub && oldPushKey(sub)) {
      await sub.unsubscribe();
      try {
        sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64uBytes(pushPublicKey) });
      } catch {
        try { localStorage.setItem(PUSH_KEY, 'off'); } catch {}
        updatePushUi();
        return;
      }
    }
    if (sub) wsSend({ type: 'push-sub', sub: sub.toJSON(), secrets: loadPaired().map((p) => p.secret), requests: window.requestLinksForPush?.() || [], links: window.shareLinksForPush?.() || [], lang: window.I18N?.lang || 'en' });
  } catch {}
}
async function enablePush() {
  if (isIOS && !isStandalone()) return updatePushUi(t('On iPhone and iPad, first add OmniBeam to the Home Screen: tap Share, then Add to Home Screen. Open it from there and turn notifications on.'));
  if (!pushSupported() || !pushPublicKey) return updatePushUi(t('This browser can\'t show notifications while OmniBeam is closed.'));
  // Asked right away, while the tap still counts (Safari only asks after a tap)
  const perm = await Notification.requestPermission();
  if (perm !== 'granted') return updatePushUi(t('Notifications are blocked for this site. Allow them in the browser\'s site settings, then try again.'));
  try {
    const reg = await navigator.serviceWorker.register('/sw.js');
    await navigator.serviceWorker.ready;
    let sub = await reg.pushManager.getSubscription();
    // Made with an older server key (e.g. after moving servers): make a new one
    if (sub && oldPushKey(sub)) {
      await sub.unsubscribe();
      sub = null;
    }
    if (!sub) sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64uBytes(pushPublicKey) });
    try { localStorage.setItem(PUSH_KEY, 'on'); } catch {}
    await sendPushSub();
    for (const p of peers.values()) sendPairHello(p); // tell paired devices: they can wake this one now
    updatePushUi();
    toast(t('Notifications are on'));
  } catch (err) {
    updatePushUi(t('Could not turn notifications on') + ` (${err.message})`);
  }
}
async function disablePush() {
  try { localStorage.setItem(PUSH_KEY, 'off'); } catch {}
  wsSend({ type: 'push-unsub' });
  try { await (await (await navigator.serviceWorker.ready).pushManager.getSubscription())?.unsubscribe(); } catch {}
  for (const p of peers.values()) sendPairHello(p);
  updatePushUi();
}
function updatePushUi(note) {
  const on = pushOn();
  $('#push-on').hidden = on;
  $('#push-off').hidden = !on;
  $('#push-state').textContent = on ? t('On: paired devices can wake this one.') : '';
  $('#push-note').textContent = note || (isIOS && !isStandalone() ? t('On iPhone and iPad this works in OmniBeam added to the Home Screen (iOS 16.4 or later).') : '');
}
$('#push-on').onclick = enablePush;
$('#push-off').onclick = disablePush;

// Sending to a paired device that's offline: keep the files here, wake it with a notification, and send them
// as soon as it shows up (the page must stay open until then)
const waiting = new Map(); // pairing secret -> { files, text }
function sendWhenOnline(pair, files, text = '') {
  waiting.set(pair.secret, { files, text });
  wsSend({ type: 'push-wake', secret: pair.secret, files: files.length });
  renderOffline();
}
function onPushResult(msg) {
  const pair = loadPaired().find((p) => p.secret === msg.secret);
  if (pair && msg.ring) {
    if (msg.online || !ringWaiting.has(msg.secret)) return;
    if (msg.limited) return toast(t('Too many attempts. Wait a few minutes and try again.'));
    return toast(msg.sent ? t('{name} got a notification. It rings as soon as it opens OmniBeam.', { name: pair.name })
      : t('{name} is offline and has no notifications on. It rings if it opens OmniBeam in the next 2 minutes.', { name: pair.name }), 6000);
  }
  if (!pair || !waiting.has(msg.secret)) return;
  if (msg.online) return; // it's here after all: the files go when it says hello
  if (msg.limited) return toast(t('Too many attempts. Wait a few minutes and try again.'));
  toast(msg.sent
    ? t('{name} got a notification. Keep this page open: the files go as soon as it opens OmniBeam.', { name: pair.name })
    : t('{name} is offline and has no notifications on. Keep this page open: the files go when it opens OmniBeam.', { name: pair.name }));
}
function sendWaiting(peer) {
  ringIfWaiting(peer);
  clearAskIfWaiting(peer);
  const w = peer.pairSecret && waiting.get(peer.pairSecret);
  if (!w) return;
  waiting.delete(peer.pairSecret);
  renderOffline();
  if (w.files.length) peer.sendFiles(w.files).then(() => w.text && peer.sendText(w.text));
  else if (w.text) peer.sendText(w.text);
}

// The iPhone Shortcut was removed (2026-11-03). Forget an inbox link an older version saved.
try { localStorage.removeItem('omnibeam-inbox'); } catch {}

// ---------- Chrome extension (tools/omnibeam-chrome) ----------
// The extension's helper script on this page hands over what to send (the page, a link, selected text or an image)
// and is told which devices are here, for its right-click menu and its toolbar button. They talk through
// window.postMessage on this page; nothing else can reach it.
let extensionHere = false;
function tellExtension() {
  if (!extensionHere) return;
  const list = [...peers.values()].map((p) => ({ id: p.info.id, name: p.info.name, device: p.info.device }));
  window.postMessage({ omnibeamPage: 'peers', peers: list }, location.origin);
}
window.addEventListener('message', (e) => {
  const d = e.data;
  if (e.source !== window || e.origin !== location.origin || !d || typeof d.omnibeamExt !== 'string') return;
  if (d.omnibeamExt === 'hello') {
    extensionHere = true;
    tellExtension();
  } else if (d.omnibeamExt === 'send') {
    const item = d.item || {};
    const files = [];
    if (item.file && typeof item.file.base64 === 'string') {
      const bytes = Uint8Array.from(atob(item.file.base64), (c) => c.charCodeAt(0));
      files.push(new File([bytes], safePath(String(item.file.name || 'image')), { type: String(item.file.type || '') }));
    }
    const text = typeof item.text === 'string' ? item.text.slice(0, 100000) : '';
    if (!files.length && !text) return;
    const peer = d.to && peers.get(d.to);
    if (peer) {
      if (files.length) peer.sendFiles(files).then(() => text && peer.sendText(text));
      else peer.sendText(text);
    } else {
      setShared({ files, text });
      window.focus();
    }
  }
});

// Pairing links: omnibeam.site/#pair=123456 joins that code (on load, or if the page is already open)
function joinCodeFromLink() {
  // A live link (live.js): files straight from the sender's open page
  const liveLink = location.hash.match(/live=([0-9a-f]{64})(?:&n=([^&]*))?/);
  if (liveLink) {
    history.replaceState(null, '', location.pathname + location.search);
    let what = '';
    try { what = decodeURIComponent(liveLink[2] || '').slice(0, 120); } catch {}
    loadLive().then(() => window.Live.open(liveLink[1], what), (err) => toast(err.message));
    return;
  }
  const team = location.hash.match(/team=([0-9a-f]{64})(?:&n=([^&]*))?/);
  if (team) {
    history.replaceState(null, '', location.pathname + location.search);
    let name = '';
    try { name = decodeURIComponent(team[2] || ''); } catch {}
    const known = Teams.list().some((x) => x.secret === team[1]);
    Teams.add(team[1], name).then((tm) => { if (tm && !known) toast(t('You joined the team room {name}. Its devices will always show up here.', { name: tm.name }), 6000); });
    return;
  }
  const room = (location.hash.match(/room=([a-z]{5})/i) || [])[1];
  if (room) {
    history.replaceState(null, '', location.pathname + location.search);
    if (ws && ws.readyState === WebSocket.OPEN) joinPublic(room);
    else if (wantedPublicRoom !== room.toLowerCase()) {
      wantedPublicRoom = room.toLowerCase();
      wantedPublicPass = null;
    }
    return;
  }
  const qr = location.hash.match(/qr=([0-9a-f]{64})(?:&n=([^&]*))?(&p=1)?/);
  if (qr) {
    history.replaceState(null, '', location.pathname + location.search);
    let name = '';
    try { name = decodeURIComponent(qr[2] || '').slice(0, 40); } catch {}
    if (!loadPaired().some((p) => p.secret === qr[1])) scanFromLink(qr[1], name, !!qr[3]);
    return;
  }
  const code = (location.hash.match(/pair=(\d{6})/) || [])[1];
  if (!code) return;
  history.replaceState(null, '', location.pathname + location.search);
  joinCode(code, true);
}
window.addEventListener('hashchange', joinCodeFromLink);
if (/(room=[a-z]{5}|qr=[0-9a-f]{64}|team=[0-9a-f]{64}|live=[0-9a-f]{64})/i.test(location.hash)) joinCodeFromLink();
// Opened from a notification: nothing to do but be here (the waiting device sends once it sees this one)
if (/[?&]wake=1/.test(location.search)) history.replaceState(null, '', location.pathname + location.hash);
// Opened from the notification of a message (no OmniBeam tab was open): its chat, once the devices had a moment to show up
{
  const chatKeyFromLink = new URLSearchParams(location.search).get('chat');
  if (chatKeyFromLink) {
    const focus = /[?&]reply=1/.test(location.search);
    history.replaceState(null, '', location.pathname + location.hash);
    setTimeout(() => openChatByKey(chatKeyFromLink, focus), 1500);
  }
  loadNotifReply();
}
$('#public-code').onkeydown = (e) => { if (e.key === 'Enter') joinPublic(e.target.value, $('#public-pass').value); };
$('#public-pass').onkeydown = (e) => { if (e.key === 'Enter') joinPublic($('#public-code').value, e.target.value); };
const linkCode = (location.hash.match(/pair=(\d{6})/) || [])[1];
if (linkCode) {
  history.replaceState(null, '', location.pathname + location.search);
  pendingCode = linkCode;
  joiningTypedCode = true;
  createdCode = false;
}
renderPairedList();
$('#share-banner button').onclick = () => setShared(null);
loadShared();
if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => navigator.serviceWorker.register('/sw.js').catch(() => {}));
}
Store.init().then(() => History.load());
try { if (JSON.parse(localStorage.getItem('omnibeam-autosend') || '{}').on) setTimeout(() => loadAutoSend().catch(() => {}), 1500); } catch {}
$('#btn-history').onclick = openHistory;

// Settings shows one group at a time: Device, Transfers, Clipboard, Privacy, Apps. It opens on the group used last.
const SET_TAB_KEY = 'omnibeam-settings-tab';
const SetTabs = {
  names: ['device', 'transfers', 'clipboard', 'privacy', 'apps'],
  now: 'device',
  show(name, { save = false, focus = false } = {}) {
    if (!this.names.includes(name)) name = 'device';
    this.now = name;
    for (const n of this.names) {
      const on = n === name;
      const tab = $(`#set-tab-${n}`);
      tab.setAttribute('aria-selected', String(on));
      tab.tabIndex = on ? 0 : -1;
      $(`#set-pane-${n}`).hidden = !on;
    }
    const body = $('#dlg-settings .set-body');
    if (body) body.scrollTop = 0;
    if (focus) $(`#set-tab-${name}`).focus();
    if (save) { try { localStorage.setItem(SET_TAB_KEY, name); } catch {} }
  },
  opening() {
    let last = '';
    try { last = localStorage.getItem(SET_TAB_KEY) || ''; } catch {}
    this.show(last);
  },
};
$('.set-tabs').onclick = (e) => {
  const tab = e.target.closest('[data-set-tab]');
  if (tab) SetTabs.show(tab.dataset.setTab, { save: true });
};
$('.set-tabs').onkeydown = (e) => {
  const keys = { ArrowRight: 1, ArrowLeft: -1, Home: 'first', End: 'last' };
  if (!(e.key in keys)) return;
  e.preventDefault();
  const list = SetTabs.names;
  let i = list.indexOf(SetTabs.now);
  const k = keys[e.key];
  if (k === 'first') i = 0;
  else if (k === 'last') i = list.length - 1;
  else i = (i + (document.documentElement.dir === 'rtl' ? -k : k) + list.length) % list.length;
  SetTabs.show(list[i], { save: true, focus: true });
};

// ---------- App lock (Settings > Privacy) ----------
// An optional PIN (4–8 digits) to open OmniBeam on this device, and optionally fingerprint, face or Windows Hello
// (a passkey made on this device, WebAuthn). Locks when the page opens and again after it was left for a while
// (Lock again). look.js hides the page before it is drawn; the lock screen is a modal <dialog> kept on top of any
// other window that opens while locked (an incoming file waits behind it). Files keep arriving while locked;
// notifications then don't show the message text. Only a salted PBKDF2 hash of the PIN is kept (localStorage
// omnibeam-lock): it keeps people out of OmniBeam on a shared device, it doesn't encrypt what's stored here.
// Forgot your PIN: the lock is removed together with the history, chats and remembered devices on this device.
const LOCK_KEY = 'omnibeam-lock';
const LOCK_TRIES_KEY = 'omnibeam-lock-tries';
const b64u = (bytes) => btoa(String.fromCharCode(...new Uint8Array(bytes))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const unb64u = (s) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));
const AppLock = {
  locked: false,
  hiddenAt: 0,
  bioOk: null, // can this device unlock with fingerprint/face (null: not known yet)
  verifying: null, // resolve() of a PIN check for Change PIN / Turn off
  get conf() { try { return JSON.parse(localStorage.getItem(LOCK_KEY)) || null; } catch { return null; } },
  set conf(c) {
    try { if (c) localStorage.setItem(LOCK_KEY, JSON.stringify(c)); else localStorage.removeItem(LOCK_KEY); } catch {}
    this.updateUi();
  },
  get on() { return !!this.conf?.hash; },
  async hash(pin, salt, iter) {
    const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(pin), 'PBKDF2', false, ['deriveBits']);
    const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: unb64u(salt), iterations: iter }, key, 256);
    return b64u(bits);
  },
  async check(pin) {
    const c = this.conf;
    if (!c) return true;
    return (await this.hash(pin, c.salt, c.iter)) === c.hash;
  },
  async setPin(pin) {
    const salt = b64u(crypto.getRandomValues(new Uint8Array(16)));
    const iter = 200000;
    const old = this.conf || {};
    this.conf = { ...old, salt, iter, hash: await this.hash(pin, salt, iter), after: old.after ?? 5 };
  },
  // Wrong PINs: after 5, wait 30 s, then twice as long after each further wrong one (at most an hour)
  tries() { try { return JSON.parse(localStorage.getItem(LOCK_TRIES_KEY)) || { n: 0, until: 0 }; } catch { return { n: 0, until: 0 }; } },
  setTries(v) { try { if (v) localStorage.setItem(LOCK_TRIES_KEY, JSON.stringify(v)); else localStorage.removeItem(LOCK_TRIES_KEY); } catch {} },
  waitLeft() { return Math.max(0, Math.ceil((this.tries().until - Date.now()) / 1000)); },
  dlg: () => $('#dlg-lock'),
  // Show the lock screen. verify: only check the PIN (Change PIN, Turn off), with Cancel, resolves true/false.
  lock({ verify = false } = {}) {
    const dlg = this.dlg();
    if (!dlg || !this.on) return Promise.resolve(true);
    if (!verify) {
      this.locked = true;
      document.documentElement.dataset.locked = '1';
    }
    $('#lock-title').textContent = verify ? t('Type your PIN') : t('OmniBeam is locked');
    $('#lock-sub').textContent = verify ? t('To change the app lock, type your PIN first.') : t('Type your PIN to open it.');
    $('#lock-cancel').hidden = !verify;
    $('#lock-forgot').hidden = verify;
    $('#lock-bio').hidden = !(this.conf.bio && window.PublicKeyCredential);
    $('#lock-pin').value = '';
    this.showWait();
    this.raise();
    $('#lock-pin').focus();
    if (verify) return new Promise((resolve) => { this.verifying = resolve; });
    return Promise.resolve(true);
  },
  // Keep the lock screen above everything (a window opened while locked goes behind it, still hidden)
  raise() {
    const dlg = this.dlg();
    if (!dlg) return;
    if (dlg.open) dlg.close();
    dlg.showModal();
  },
  unlock() {
    this.locked = false;
    this.setTries(null);
    const v = this.verifying;
    this.verifying = null;
    delete document.documentElement.dataset.locked;
    if (this.dlg()?.open) this.dlg().close();
    if (v) v(true);
  },
  showWait() {
    const left = this.waitLeft();
    $('#lock-msg').textContent = left ? t('Too many wrong PINs. Try again in {n} s.', { n: left }) : '';
    $('#lock-go').disabled = !!left;
    clearTimeout(this.waitTimer);
    if (left) this.waitTimer = setTimeout(() => this.showWait(), 1000);
  },
  async submit() {
    const pin = $('#lock-pin').value.trim();
    if (this.waitLeft()) return this.showWait();
    if (!/^\d{4,8}$/.test(pin)) { $('#lock-msg').textContent = t('The PIN is 4 to 8 digits.'); return; }
    if (this.checking) return; // one check at a time, so every wrong PIN is counted
    this.checking = true;
    let ok = false;
    try { ok = await this.check(pin); } finally { this.checking = false; }
    if (ok) return this.unlock();
    const tr = this.tries();
    tr.n = (tr.n || 0) + 1;
    if (tr.n >= 5) tr.until = Date.now() + Math.min(36e5, 30000 * 2 ** (tr.n - 5));
    this.setTries(tr);
    $('#lock-pin').value = '';
    if (tr.until > Date.now()) this.showWait();
    else $('#lock-msg').textContent = t('Wrong PIN. Try again.');
  },
  // Fingerprint, face or Windows Hello: a passkey made for this site on this device (it never leaves the device)
  async bioAvailable() {
    try { return !!window.PublicKeyCredential && await PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable(); } catch { return false; }
  },
  async bioCreate() {
    const cred = await navigator.credentials.create({ publicKey: {
      challenge: crypto.getRandomValues(new Uint8Array(32)),
      rp: { name: 'OmniBeam', id: location.hostname },
      user: { id: crypto.getRandomValues(new Uint8Array(16)), name: 'OmniBeam app lock', displayName: me.name || 'OmniBeam' },
      pubKeyCredParams: [{ type: 'public-key', alg: -7 }, { type: 'public-key', alg: -257 }],
      authenticatorSelection: { authenticatorAttachment: 'platform', userVerification: 'required', residentKey: 'discouraged' },
      timeout: 60000, attestation: 'none',
    } });
    if (!cred) throw new Error('no passkey');
    this.conf = { ...this.conf, bio: b64u(cred.rawId) };
  },
  async bioUnlock() {
    const c = this.conf;
    if (!c?.bio) return;
    try {
      const a = await navigator.credentials.get({ publicKey: {
        challenge: crypto.getRandomValues(new Uint8Array(32)), rpId: location.hostname, timeout: 60000,
        allowCredentials: [{ type: 'public-key', id: unb64u(c.bio) }], userVerification: 'required',
      } });
      // The device checked the fingerprint/face/PIN itself: flag "user verified" in the authenticator data
      const flags = a && new Uint8Array(a.response.authenticatorData)[32];
      if (flags & 0x04) this.unlock();
      else $('#lock-msg').textContent = t('That didn\'t work. Type your PIN instead.');
    } catch {
      $('#lock-msg').textContent = t('That didn\'t work. Type your PIN instead.');
    }
  },
  // Forgot your PIN: remove the lock and everything private OmniBeam keeps on this device, then start fresh
  async forgot() {
    if (!confirm(t('Remove the lock? This also deletes the history, chats, clipboard history, pinned notes and remembered devices on this device.'))) return;
    for (const k of [LOCK_KEY, LOCK_TRIES_KEY, HISTORY_KEY, MESSAGES_KEY, SENT_KEY, CLIPS_KEY, CHAT_READ_KEY, PAIRED_KEY,
      'omnibeam-pins', 'omnibeam-links', 'omnibeam-requests', 'omnibeam-inbox', 'omnibeam-partials', 'omnibeam-interrupted', 'omnibeam-outgoing']) {
      try { localStorage.removeItem(k); } catch {}
    }
    try { for (const id of await Store.list()) await Store.remove(id); } catch {}
    location.reload();
  },
  // Settings > Privacy
  updateUi() {
    const on = this.on, c = this.conf;
    if (!$('#lock-state')) return;
    $('#lock-state').textContent = on ? (c.bio ? t('On: PIN, fingerprint or face') : t('On: PIN')) : t('Off');
    $('#lock-on').hidden = on;
    $('#lock-now').hidden = $('#lock-change').hidden = $('#lock-off').hidden = $('#lock-more').hidden = !on;
    $('#menu-lock').hidden = !on;
    if (on) $('#lock-after').value = String(c.after ?? 5);
    $('#lock-bio-on').checked = !!c?.bio;
    // Fingerprint/face: always in view, greyed out with the reason until it can be used (bioOk: null until known)
    const none = this.bioOk === false;
    const note = none ? 'lock-bio-none' : on ? '' : 'lock-bio-note';
    $('#lock-bio-on').disabled = !on || this.bioOk !== true;
    $('#lock-bio-note').hidden = note !== 'lock-bio-note';
    $('#lock-bio-none').hidden = note !== 'lock-bio-none';
    if (note) $('#lock-bio-on').setAttribute('aria-describedby', note);
    else $('#lock-bio-on').removeAttribute('aria-describedby');
  },
  // Choose a PIN (Turn on, Change PIN): resolves true once saved
  choosePin() {
    const dlg = $('#dlg-lockset');
    $('#lockset-a').value = $('#lockset-b').value = '';
    $('#lockset-msg').textContent = '';
    dlg.showModal();
    $('#lockset-a').focus();
    return new Promise((resolve) => {
      $('#lockset-save').onclick = async () => {
        const a = $('#lockset-a').value.trim(), b = $('#lockset-b').value.trim();
        if (!/^\d{4,8}$/.test(a)) { $('#lockset-msg').textContent = t('The PIN is 4 to 8 digits.'); return; }
        if (a !== b) { $('#lockset-msg').textContent = t('The two PINs are not the same.'); return; }
        await this.setPin(a);
        dlg.close();
        resolve(true);
      };
      dlg.onclose = () => resolve(false);
    });
  },
};
if ($('#dlg-lock')) {
  $('#lock-form').onsubmit = (e) => { e.preventDefault(); AppLock.submit(); };
  $('#lock-bio').onclick = () => AppLock.bioUnlock();
  $('#lock-forgot').onclick = () => AppLock.forgot();
  $('#lock-cancel').onclick = () => {
    const v = AppLock.verifying;
    AppLock.verifying = null;
    AppLock.dlg().close();
    if (v) v(false);
  };
  // Escape doesn't open a locked OmniBeam: the lock screen comes straight back
  $('#dlg-lock').addEventListener('cancel', (e) => { if (AppLock.locked) e.preventDefault(); else $('#lock-cancel').click(); });
  $('#dlg-lock').addEventListener('close', () => { if (AppLock.locked && !AppLock.dlg().open) setTimeout(() => AppLock.locked && !AppLock.dlg().open && AppLock.raise(), 0); });
  // Any other window opening while locked: put the lock screen back on top
  new MutationObserver((records) => {
    if (AppLock.locked && records.some((r) => r.target !== AppLock.dlg() && r.target.open)) AppLock.raise();
  }).observe(document.body, { subtree: true, attributes: true, attributeFilter: ['open'] });
  // Lock again after the page was left for a while (0 = right away; -1 = only when it opens)
  document.addEventListener('visibilitychange', () => {
    if (!AppLock.on || AppLock.locked) return;
    const after = AppLock.conf.after ?? 5;
    if (document.visibilityState === 'hidden') { AppLock.hiddenAt = Date.now(); if (after === 0) AppLock.lock(); return; }
    if (after > 0 && AppLock.hiddenAt && Date.now() - AppLock.hiddenAt >= after * 60000) AppLock.lock();
  });
  // The lock turned off (or the PIN changed) in another tab
  window.addEventListener('storage', (e) => {
    if (e.key !== LOCK_KEY) return;
    AppLock.updateUi();
    if (!AppLock.on && AppLock.locked) AppLock.unlock();
  });
  $('#lock-on').onclick = async () => {
    if (await AppLock.choosePin()) {
      toast(t('App lock is on. OmniBeam asks for the PIN when it opens.'), 4000);
      wsSend({ type: 'stat', kind: 'lock' });
    }
  };
  $('#lock-change').onclick = async () => {
    if (!(await AppLock.lock({ verify: true }))) return;
    if (await AppLock.choosePin()) toast(t('New PIN saved'));
  };
  $('#lock-off').onclick = async () => {
    if (!(await AppLock.lock({ verify: true }))) return;
    AppLock.conf = null;
    AppLock.setTries(null);
    toast(t('App lock is off'));
  };
  const lockNow = () => { $('#dlg-settings').open && $('#dlg-settings').close(); AppLock.lock(); };
  $('#lock-now').onclick = lockNow;
  $('#menu-lock').onclick = lockNow;
  $('#lock-after').onchange = (e) => { AppLock.conf = { ...AppLock.conf, after: Number(e.target.value) }; };
  $('#lock-bio-on').onchange = async (e) => {
    if (!e.target.checked) { const c = AppLock.conf; delete c.bio; AppLock.conf = c; return; }
    try { await AppLock.bioCreate(); toast(t('Fingerprint or face unlock is on')); }
    catch { e.target.checked = false; toast(t('This device didn\'t set up fingerprint or face unlock.')); }
  };
  AppLock.bioAvailable().then((ok) => { AppLock.bioOk = ok; AppLock.updateUi(); });
  AppLock.updateUi();
  if (AppLock.on) AppLock.lock();
  else delete document.documentElement.dataset.locked;
}

// Keep history (Settings > Privacy): what's older than the chosen time is deleted, now and every few minutes
function pruneHistory() {
  History.prune();
  const n = Messages.items.length;
  Messages.load();
  if (Messages.items.length !== n) Messages.save();
  const s = Sent.items.length;
  Sent.load();
  if (Sent.items.length !== s) Sent.save();
  const c = ClipHistory.items.length;
  ClipHistory.load();
  if (ClipHistory.items.length !== c) ClipHistory.save();
}
function updateKeepUi() {
  const k = keepChoice();
  for (const r of document.querySelectorAll('input[name=keep]')) r.checked = r.value === k;
}
$('#keep-choice').onchange = (e) => {
  try { localStorage.setItem(KEEP_KEY, e.target.value); } catch {}
  pruneHistory();
  History.onChange?.();
  if (e.target.value === '1h' || e.target.value === '1d') wsSend({ type: 'stat', kind: 'clean' });
};
window.addEventListener('storage', (e) => { if (e.key === KEEP_KEY) updateKeepUi(); });
setInterval(pruneHistory, 5 * 60 * 1000);
updateKeepUi();

// Settings: shrinking photos and videos before sending
$('#btn-settings').onclick = () => {
  const dlg = $('#dlg-settings');
  SetTabs.opening();
  // Settings, Apps: no download button for the app this already is
  $('#apps-android').hidden = IN_APP && /Android/.test(navigator.userAgent);
  // The desktop apps say which one they are after their version: "OmniBeamApp/1.3.0 Windows" or "… Linux"
  $('#apps-windows').hidden = IN_APP && /OmniBeamApp\/\S+ Windows/.test(navigator.userAgent);
  $('#apps-linux').hidden = IN_APP && /OmniBeamApp\/\S+ Linux/.test(navigator.userAgent);
  AppBridge.shotsUi();
  updateShrinkUi();
  updateKeepUi();
  AppLock.updateUi();
  $('#shrink-video-fast').hidden = !FAST_VIDEO;
  $('#shrink-video-note').hidden = FAST_VIDEO || !VIDEO_TYPE;
  $('#shrink-video-none').hidden = !!(VIDEO_TYPE || FAST_VIDEO);
  updateClipUi();
  updatePushUi();
  updateThemeUi();
  Supporter.apply();
  $('#bg-audio').checked = BgAudio.on;
  $('#bg-audio-section').hidden = !isIOS;
  showMyAvatar();
  loadAutoSend().then(() => window.AutoSend?.render(), () => {});
  dlg.showModal();
};
$('#set-me').onclick = () => { $('#dlg-settings').close(); openMeDialog(); };
// Move to a new phone (backup.js): save one encrypted backup file, or open one made on the old phone
const loadBackup = () => loadScript('/backup.js?v=2');
$('#backup-save').onclick = () => loadBackup().then(() => window.Backup.save(), (err) => toast(err.message));
$('#backup-open').onclick = () => $('#backup-file').click();
$('#backup-file').onchange = (e) => {
  const file = e.target.files[0];
  e.target.value = '';
  if (file) loadBackup().then(() => window.Backup.open(file), (err) => toast(err.message));
};
// Settings -> Supporter
$('#supporter-unlock').onclick = async () => {
  const input = $('#supporter-code');
  const msg = $('#supporter-msg');
  if (!input.value.trim()) return input.focus();
  const btn = $('#supporter-unlock');
  btn.disabled = true;
  msg.textContent = t('Checking…');
  try {
    const ok = await Supporter.unlock(input.value);
    msg.textContent = ok ? '' : t('This code doesn\'t work. Check it and try again, or ask for a new one.');
    if (ok) { input.value = ''; toast(t('Thank you for supporting OmniBeam! ♥ The supporter perks are on.'), 5000); }
  } catch (err) {
    msg.textContent = err.message;
  } finally {
    btn.disabled = false;
  }
};
$('#supporter-code').onkeydown = (e) => { if (e.key === 'Enter') $('#supporter-unlock').click(); };
$('#supporter-colors').onclick = (e) => { const b = e.target.closest('[data-color]'); if (b) Supporter.setColor(b.dataset.color); };
$('#supporter-remove').onclick = () => { Supporter.remove(); toast(t('The supporter code was removed from this device.')); };
$('#clip-sync').onchange = (e) => setClipSync(e.target.checked);
$('#clip-now').onclick = sendClipNow;
$('#clip-history').onchange = (e) => { ClipHistory.on = e.target.checked; toast(e.target.checked ? t('Clipboard history is on') : t('Clipboard history is off and cleared')); };
$('#clip-history-open').onclick = () => { $('#dlg-settings').close(); openHistory.tab = 'clips'; openHistory(); };
$('#bg-audio').onchange = (e) => BgAudio.set(e.target.checked);
$('#speed-open').onclick = () => {
  $('#dlg-settings').close();
  checkSpeedWith(peers.size === 1 ? [...peers.keys()][0] : null);
};
$('#shrink-choice').onchange = (e) => setShrink(e.target.value);
$('#open-links').checked = openLinksAuto;
$('#open-links').onchange = (e) => {
  openLinksAuto = e.target.checked;
  try { localStorage.setItem(OPEN_LINKS_KEY, openLinksAuto ? 'on' : 'off'); } catch {}
  toast(openLinksAuto ? t('Links from your paired devices open by themselves') : t('Links show an Open link button'));
};
$('#msg-sound').checked = msgSound;
WatchNotes.ui();
$('#watch-notes').onchange = (e) => WatchNotes.set(e.target.checked);
$('#nearby-on').checked = Nearby.on;
$('#nearby-on').onchange = (e) => Nearby.set(e.target.checked);
$('#msg-sound').onchange = (e) => { setMsgSound(e.target.checked); if (e.target.checked) { unlockAudio(); chime(); } };
$('#quiet-on').onchange = (e) => Quiet.set({ on: e.target.checked });
for (const k of ['from', 'to']) $('#quiet-' + k).onchange = (e) => { if (/^\d\d:\d\d$/.test(e.target.value)) Quiet.set({ [k]: e.target.value }); else Quiet.ui(); };
Quiet.ui();
setInterval(() => Quiet.ui(), 60000);
Messages.load();
setTimeout(() => { Vanish.sweep(); Later.arm(); }, 1500);
// ---------- Seven more upgrades (2026-11-30): privacy of read ticks and Last seen, locked chats, reminders ----------
// Read ticks and Last seen (Settings > Privacy): localStorage omnibeam-privacy { noRead, noSeen }.
//   noRead: this device no longer tells others when it has read their messages (no blue ✓✓ there; the grey ✓✓
//   "arrived" still goes). noSeen: paired devices are told (pair hello, hs: 1) not to show when this device was last
//   on: they show "Offline" instead of "Last seen …". "Online now" stays, so they know a message can go.
var PRIVACY_KEY = 'omnibeam-privacy';
var Privacy = {
  get conf() { try { return JSON.parse(localStorage.getItem(PRIVACY_KEY)) || {}; } catch { return {}; } },
  get noRead() { return !!this.conf.noRead; },
  get noSeen() { return !!this.conf.noSeen; },
  set(k, v) {
    const c = this.conf;
    if (v) c[k] = 1; else delete c[k];
    try { localStorage.setItem(PRIVACY_KEY, JSON.stringify(c)); } catch {}
    // Paired devices here now hear about Last seen at once
    if (k === 'noSeen') for (const p of peers.values()) if (p.pairSecret) sendPairHello(p);
    this.ui();
  },
  ui() {
    const r = document.getElementById('priv-read'), s = document.getElementById('priv-seen');
    if (r) r.checked = !this.noRead;
    if (s) s.checked = !this.noSeen;
  },
};
// "Last seen …" of a paired device, unless it asked to hide it ('' then)
function lastSeenText(pairing) {
  return pairing?.seen && !pairing.hs ? t('Last seen {time}', { time: timeAgo(pairing.seen) }) : '';
}

// Locked chats (chat ⋮ -> Lock chat): opening that chat asks for the chat PIN (4–8 digits, the same for every locked
// chat on this device) or fingerprint / face / Windows Hello (a passkey made on this device). Its new messages never
// open the chat by themselves, and notifications and the banner say "New message" without the words. "Hide it too"
// also leaves out the banner, the notification, the sound and the number on the card. The chat stays open until it
// is closed or OmniBeam goes to the background. Only a salted PBKDF2 hash of the PIN is kept (localStorage
// omnibeam-chatlock { salt, iter, hash, bio, keys: { chatKey: { hide } } }). Forgot the PIN: the locked chats are
// cleared on this device and the lock removed. Like App lock, it keeps people out; it doesn't encrypt.
var CHATLOCK_KEY = 'omnibeam-chatlock';
var ChatLock = {
  open: new Set(), // chat keys opened with the PIN until the chat closes
  get conf() { try { return JSON.parse(localStorage.getItem(CHATLOCK_KEY)) || null; } catch { return null; } },
  set conf(c) { try { if (c) localStorage.setItem(CHATLOCK_KEY, JSON.stringify(c)); else localStorage.removeItem(CHATLOCK_KEY); } catch {} },
  keys() { const c = this.conf; return (c && c.hash && c.keys) || {}; },
  isLocked(key) { return typeof key === 'string' && !!this.keys()[key]; },
  isHidden(key) { return !!this.keys()[key]?.hide; },
  // Locked and not opened with the PIN right now
  guards(key) { return this.isLocked(key) && !this.open.has(key); },
  async lock(key, hide) {
    let c = this.conf;
    if (!c?.hash) {
      const pin = await this.dialog('set', key, hide);
      if (!pin) return false;
      c = this.conf;
    } else {
      c.keys = { ...(c.keys || {}), [key]: { hide: !!hide } };
      this.conf = c;
    }
    this.open.add(key);
    chatChanged();
    return true;
  },
  setHide(key, hide) {
    const c = this.conf;
    if (!c?.keys?.[key]) return;
    c.keys[key] = { hide: !!hide };
    this.conf = c;
    chatChanged();
  },
  async unlockForGood(key) {
    if (!(await this.dialog('ask', key))) return false;
    const c = this.conf;
    if (c?.keys) delete c.keys[key];
    this.conf = c && Object.keys(c.keys || {}).length ? c : null;
    chatChanged();
    return true;
  },
  // Before a chat opens: true when it may open now
  async gate(key) {
    if (!this.guards(key)) return true;
    const ok = await this.dialog('ask', key);
    if (ok) this.open.add(key);
    return ok;
  },
  async check(pin) {
    const c = this.conf;
    return !!c?.hash && (await AppLock.hash(pin, c.salt, c.iter)) === c.hash;
  },
  // mode 'set': choose the PIN (twice) and lock `key`; 'ask': type it (or fingerprint). Resolves true/false.
  dialog(mode, key, hide) {
    let dlg = document.getElementById('dlg-chatlock');
    if (!dlg) {
      dlg = document.createElement('dialog');
      dlg.id = 'dlg-chatlock';
      dlg.className = 'lock-dialog';
      dlg.setAttribute('aria-labelledby', 'chatlock-title');
      dlg.innerHTML = '<form class="lock-box" autocomplete="off" novalidate>'
        + '<svg class="lock-icon" viewBox="0 0 24 24" aria-hidden="true"><rect x="4" y="11" width="16" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/></svg>'
        + '<div role="heading" aria-level="3" class="h3" id="chatlock-title"></div><p class="muted cl-sub"></p>'
        + '<input id="chatlock-a" class="pass-input lock-input" type="password" inputmode="numeric" pattern="[0-9]*" maxlength="8" autocomplete="off">'
        + '<input id="chatlock-b" class="pass-input lock-input" type="password" inputmode="numeric" pattern="[0-9]*" maxlength="8" autocomplete="off">'
        + '<div class="choice cl-hide"><label><input type="checkbox" id="chatlock-hide"> <span></span></label></div>'
        + '<div class="choice cl-bio"><label><input type="checkbox" id="chatlock-bio"> <span></span></label></div>'
        + '<p class="small lock-msg cl-msg" role="alert"></p>'
        + '<div class="row lock-row"><button type="button" class="btn ghost" data-act="no"></button><button type="submit" class="btn" data-act="yes"></button></div>'
        + '<p class="center"><button type="button" class="btn ghost small" data-act="bio"></button></p>'
        + '<p class="center"><button type="button" class="link-btn small" data-act="forgot"></button></p></form>';
      document.body.appendChild(dlg);
    }
    const set = mode === 'set';
    const c = this.conf;
    const name = key[0] === 'p' ? loadPaired().find((p) => p.secret.startsWith(key.slice(2)))?.name || '' : key.slice(2);
    $('#chatlock-title', dlg).textContent = set ? t('Lock this chat') : t('This chat is locked');
    $('.cl-sub', dlg).textContent = set ? t('Choose a chat PIN (4 to 8 digits). It opens every chat you lock on this device.') : t('Type the chat PIN to open the chat with {name}.', { name });
    for (const [id, label] of [['#chatlock-a', set ? t('New PIN') : t('Chat PIN')], ['#chatlock-b', t('Type it again')]]) {
      $(id, dlg).placeholder = label;
      $(id, dlg).setAttribute('aria-label', label);
    }
    $('#chatlock-b', dlg).hidden = !set;
    $('.cl-hide', dlg).hidden = !set;
    $('.cl-hide span', dlg).textContent = t('Hide it too: no pop-up, sound or number for its new messages');
    $('#chatlock-hide', dlg).checked = !!hide;
    $('.cl-bio span', dlg).textContent = t('Also open with fingerprint, face or Windows Hello');
    $('#chatlock-bio', dlg).checked = false;
    $('.cl-bio', dlg).hidden = true;
    if (set) AppLock.bioAvailable().then((ok) => { $('.cl-bio', dlg).hidden = !ok; });
    $('[data-act=bio]', dlg).textContent = t('Use fingerprint or face');
    $('[data-act=bio]', dlg).parentElement.hidden = set || !(c?.bio && window.PublicKeyCredential);
    $('[data-act=forgot]', dlg).textContent = t('Forgot the PIN?');
    $('[data-act=forgot]', dlg).parentElement.hidden = set;
    $('[data-act=no]', dlg).textContent = t('Cancel');
    $('[data-act=yes]', dlg).textContent = set ? t('Lock chat') : t('Open');
    $('.cl-msg', dlg).textContent = '';
    $('#chatlock-a', dlg).value = $('#chatlock-b', dlg).value = '';
    return new Promise((resolve) => {
      let done = false;
      const finish = (v) => { if (done) return; done = true; if (dlg.open) dlg.close(); resolve(v); };
      const msg = (s) => { $('.cl-msg', dlg).textContent = s; };
      dlg.onclose = () => finish(false);
      dlg.onclick = async (e) => {
        const act = e.target.closest('[data-act]')?.dataset.act;
        if (act === 'no') finish(false);
        else if (act === 'bio') { if (await this.bioCheck()) finish(true); else msg(t('That didn\'t work. Type your PIN instead.')); }
        else if (act === 'forgot') {
          if (!confirm(t('Remove the chat lock? The locked chats are cleared on this device.'))) return;
          this.forgot();
          finish(false);
        }
      };
      $('form', dlg).onsubmit = async (e) => {
        e.preventDefault();
        const a = $('#chatlock-a', dlg).value.trim();
        if (!/^\d{4,8}$/.test(a)) return msg(t('The PIN is 4 to 8 digits.'));
        if (set) {
          if (a !== $('#chatlock-b', dlg).value.trim()) return msg(t('The two PINs are not the same.'));
          const salt = b64u(crypto.getRandomValues(new Uint8Array(16)));
          const iter = 200000;
          const conf = { salt, iter, hash: await AppLock.hash(a, salt, iter), keys: { [key]: { hide: !!$('#chatlock-hide', dlg).checked } } };
          this.conf = conf;
          if ($('#chatlock-bio', dlg).checked) { try { await this.bioCreate(); } catch {} }
          return finish(true);
        }
        if (this.waitLeft()) return msg(t('Too many wrong PINs. Try again in {n} s.', { n: this.waitLeft() }));
        if (await this.check(a)) { this.tries = { n: 0, until: 0 }; return finish(true); }
        const tr = this.tries;
        tr.n++;
        if (tr.n >= 5) tr.until = Date.now() + Math.min(36e5, 30000 * 2 ** (tr.n - 5));
        $('#chatlock-a', dlg).value = '';
        msg(this.waitLeft() ? t('Too many wrong PINs. Try again in {n} s.', { n: this.waitLeft() }) : t('Wrong PIN. Try again.'));
      };
      dlg.showModal();
      $('#chatlock-a', dlg).focus();
    });
  },
  tries: { n: 0, until: 0 },
  waitLeft() { return Math.max(0, Math.ceil((this.tries.until - Date.now()) / 1000)); },
  async bioCreate() {
    const cred = await navigator.credentials.create({ publicKey: {
      challenge: crypto.getRandomValues(new Uint8Array(32)),
      rp: { name: 'OmniBeam', id: location.hostname },
      user: { id: crypto.getRandomValues(new Uint8Array(16)), name: 'OmniBeam chat lock', displayName: me.name || 'OmniBeam' },
      pubKeyCredParams: [{ type: 'public-key', alg: -7 }, { type: 'public-key', alg: -257 }],
      authenticatorSelection: { authenticatorAttachment: 'platform', userVerification: 'required', residentKey: 'discouraged' },
      timeout: 60000, attestation: 'none',
    } });
    if (!cred) return;
    this.conf = { ...this.conf, bio: b64u(cred.rawId) };
  },
  async bioCheck() {
    const c = this.conf;
    if (!c?.bio) return false;
    try {
      const a = await navigator.credentials.get({ publicKey: {
        challenge: crypto.getRandomValues(new Uint8Array(32)), rpId: location.hostname, timeout: 60000,
        allowCredentials: [{ type: 'public-key', id: unb64u(c.bio) }], userVerification: 'required',
      } });
      return !!(a && new Uint8Array(a.response.authenticatorData)[32] & 0x04);
    } catch { return false; }
  },
  // Forgot the PIN: the locked chats' messages and files are deleted here, then the lock is gone
  forgot() {
    for (const key of Object.keys(this.keys())) {
      const who = key[0] === 'p' ? { pair: key.slice(2), name: loadPaired().find((p) => p.secret.startsWith(key.slice(2)))?.name || '' } : { pair: '', name: key.slice(2) };
      for (const x of chatItems(who)) {
        try {
          if (x.dir === 'out') Sent.remove(x.item.id);
          else if (x.kind === 'text') Messages.remove(x.item);
          else History.remove(x.item);
        } catch {}
      }
    }
    this.conf = null;
    this.open.clear();
    chatChanged();
    toast(t('The chat lock is removed and the locked chats are cleared.'), 5000);
  },
};
// A locked chat closes again when its window closes or OmniBeam goes to the background
document.addEventListener('close', (e) => { if (e.target?.id === 'dlg-chat') ChatLock.open.clear(); }, true);
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState !== 'hidden' || !ChatLock.open.size) return;
  const dlg = document.getElementById('dlg-chat');
  const locked = [...ChatLock.open].some((k) => ChatLock.isLocked(k));
  ChatLock.open.clear();
  if (locked && dlg?.open) dlg.close();
});

// Remind me (a message's menu in a chat): at the time chosen, a notification and a banner with the message, which
// open the chat at that message. While OmniBeam is open, or as soon as it opens again (when a reminder was missed).
// localStorage omnibeam-remind: [{ id, key, mid, text, at }]
var REMIND_KEY = 'omnibeam-remind';
var Reminders = {
  all() { try { const l = JSON.parse(localStorage.getItem(REMIND_KEY)); return Array.isArray(l) ? l : []; } catch { return []; } },
  save(l) { try { if (l.length) localStorage.setItem(REMIND_KEY, JSON.stringify(l.slice(-200))); else localStorage.removeItem(REMIND_KEY); } catch {} },
  of(mid) { return mid ? this.all().find((r) => r.mid === mid) || null : null; },
  add(key, mid, text, at) {
    const l = this.all().filter((r) => r.mid !== mid);
    l.push({ id: randomHex(6), key, mid, text: String(text || '').slice(0, 300), at });
    this.save(l);
    this.arm();
  },
  remove(mid) { this.save(this.all().filter((r) => r.mid !== mid)); this.arm(); },
  timer: 0,
  arm() {
    clearTimeout(this.timer);
    const l = this.all();
    if (!l.length) return;
    const next = Math.min(...l.map((r) => r.at));
    // At most a minute at a time (a sleeping computer's timers wake late)
    this.timer = setTimeout(() => this.tick(), Math.max(200, Math.min(60000, next - Date.now())));
  },
  tick() {
    const now = Date.now();
    const l = this.all();
    const due = l.filter((r) => r.at <= now + 500);
    if (due.length) {
      this.save(l.filter((r) => r.at > now + 500));
      for (const r of due) this.fire(r);
    }
    this.arm();
  },
  fire(r) {
    const late = Date.now() - r.at > 5 * 60000;
    const body = ChatLock.isLocked(r.key) ? t('New message') : r.text;
    notify('⏰ ' + t('Reminder'), body, { chat: r.key, always: true, sticky: !late, actions: ['open'] });
    if (!Quiet.now()) chime();
    let el = document.getElementById('remind-banner');
    if (!el) {
      el = document.createElement('div');
      el.id = 'remind-banner';
      el.className = 'msg-banner remind-banner';
      el.setAttribute('role', 'alert');
      el.innerHTML = '<button type="button" class="msg-banner-open"><b></b> <span class="msg-banner-text"></span> <span class="msg-banner-act"></span></button>'
        + '<button type="button" class="msg-banner-x"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M18 6 6 18M6 6l12 12"/></svg></button>';
    }
    const host = [...document.querySelectorAll('dialog[open]')].pop() || document.body;
    if (el.parentNode !== host) host.appendChild(el);
    $('b', el).textContent = '⏰ ' + (late ? t('Missed reminder') : t('Reminder')) + ':';
    const flat = body.replace(/\s+/g, ' ').trim();
    $('.msg-banner-text', el).textContent = flat.length > 60 ? flat.slice(0, 60).trimEnd() + '…' : flat;
    $('.msg-banner-act', el).textContent = '· ' + t('Open chat');
    $('.msg-banner-x', el).setAttribute('aria-label', t('Close'));
    $('.msg-banner-x', el).onclick = () => el.classList.remove('show');
    $('.msg-banner-open', el).onclick = async () => {
      el.classList.remove('show');
      await openChatByKey(r.key);
      if (document.querySelector('#dlg-chat[open]')) window.Chat?.jumpTo?.(r.mid);
    };
    el.classList.add('show');
  },
};
setTimeout(() => Reminders.tick(), 2000);
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') Reminders.tick(); });
Privacy.ui();
$('#priv-read').onchange = (e) => Privacy.set('noRead', !e.target.checked);
$('#priv-seen').onchange = (e) => Privacy.set('noSeen', !e.target.checked);
$('#btn-send-all').onclick = () => {
  for (const p of peers.values()) p.warmUp();
  openSendAll();
};
$('#btn-send-all').ondragover = (e) => { e.preventDefault(); e.currentTarget.classList.add('drag'); };
$('#btn-send-all').ondragleave = (e) => e.currentTarget.classList.remove('drag');
$('#btn-send-all').ondrop = async (e) => {
  e.preventDefault();
  e.currentTarget.classList.remove('drag');
  const files = await filesFromDrop(e.dataTransfer);
  if (files.length) openSendAll(files);
};
window.addEventListener('storage', (e) => { if (e.key === MESSAGES_KEY) { Messages.load(); History.updateButton(); History.onChange?.(); } });
$('#site-host').textContent = location.host;
// Language menu: each language in its own name
if (window.I18N) {
  const sel = $('#btn-lang');
  // index.html already lists the languages (so the footer doesn't change size when this runs)
  if (!sel.options.length) {
    for (const [code, name] of Object.entries(I18N.languages)) {
      const opt = new Option(name, code, false, code === I18N.lang);
      opt.lang = code;
      sel.appendChild(opt);
    }
  }
  sel.value = I18N.lang;
  sel.onchange = () => I18N.set(sel.value);
} else $('#btn-lang').hidden = true;
$('#btn-pair-empty').onclick = () => $('#btn-pair').click();
// ---------- Four more for chats and sends (2026-12-01): mute a chat, auto-reply, saved replies, status ----------
// Mute one chat: no sound, pop-up, banner or notification for its new messages (the number on its card still
// counts them). For 8 hours, a week or always. localStorage omnibeam-mute: { chat key: until (ms, 0 = always) }.
// Calls and Ring my device still ring.
const MUTE_KEY = 'omnibeam-mute';
var Mute = { // (var: notify and messageSound are above)
  all() {
    let m = null;
    try { m = JSON.parse(localStorage.getItem(MUTE_KEY)); } catch {}
    return m && typeof m === 'object' ? m : {};
  },
  until(key) {
    const u = this.all()[key];
    if (u === 0) return 0;
    return typeof u === 'number' && u > Date.now() ? u : null;
  },
  on(key) { return this.until(key) !== null; },
  set(key, ms) { // ms: how long (0 = always); null takes it off
    const m = this.all();
    for (const [k, u] of Object.entries(m)) if (u !== 0 && !(u > Date.now())) delete m[k];
    if (ms === null) delete m[key]; else m[key] = ms === 0 ? 0 : Date.now() + ms;
    try { if (Object.keys(m).length) localStorage.setItem(MUTE_KEY, JSON.stringify(m)); else localStorage.removeItem(MUTE_KEY); } catch {}
    window.Chat?.refresh?.();
  },
  label(key) {
    const u = this.until(key);
    if (u === null) return '';
    if (u === 0) return t('Muted');
    return t('Muted until {time}', { time: new Date(u).toLocaleString(window.I18N?.lang || undefined, { weekday: 'short', hour: '2-digit', minute: '2-digit' }) });
  },
};

// Auto-reply (Settings, Transfers): while it is on, a message from another device gets the text set here as an
// answer, at most once an hour for each device, and not while that chat is open on screen here. The answer goes
// with auto: 1, so an auto-reply is never answered by another one. localStorage omnibeam-autoreply: { on, text }.
const AUTOREPLY_KEY = 'omnibeam-autoreply';
const AUTOREPLY_MAX = 300;
const AUTOREPLY_EVERY = 3600 * 1000;
var AutoReply = {
  sentAt: new Map(), // chat key -> when the last auto-reply went
  get() {
    let a = null;
    try { a = JSON.parse(localStorage.getItem(AUTOREPLY_KEY)); } catch {}
    return { on: !!a?.on, text: typeof a?.text === 'string' ? a.text.slice(0, AUTOREPLY_MAX) : '' };
  },
  set(patch) {
    const a = { ...this.get(), ...patch };
    a.text = String(a.text || '').slice(0, AUTOREPLY_MAX);
    if (a.on && !a.text.trim()) a.text = t('I can\'t answer right now. I\'ll get back to you soon.');
    try { if (a.on || a.text) localStorage.setItem(AUTOREPLY_KEY, JSON.stringify(a)); else localStorage.removeItem(AUTOREPLY_KEY); } catch {}
    this.sentAt.clear();
    this.ui();
  },
  ui() {
    const box = document.getElementById('autoreply-on');
    if (!box) return;
    const a = this.get();
    box.checked = a.on;
    const ta = document.getElementById('autoreply-text');
    if (ta && document.activeElement !== ta) ta.value = a.text || t('I can\'t answer right now. I\'ll get back to you soon.');
    document.getElementById('autoreply-box').hidden = !a.on;
  },
  maybe(peer, msg) {
    const a = this.get();
    if (!a.on || !a.text.trim() || msg.auto === 1 || IS_TV) return;
    if (chatShowing(peer) && document.visibilityState === 'visible') return; // the person is right here
    const key = chatKey(chatWho(peer));
    if (Date.now() - (this.sentAt.get(key) || 0) < AUTOREPLY_EVERY) return;
    this.sentAt.set(key, Date.now());
    setTimeout(() => { if (peers.get(peer.info.id) === peer) peer.sendText('🤖 ' + a.text.trim(), { auto: true }); }, 800);
  },
};
$('#autoreply-on').onchange = (e) => AutoReply.set({ on: e.target.checked });
$('#autoreply-text').onchange = (e) => AutoReply.set({ text: e.target.value });
AutoReply.ui();

// Saved replies (chat.js: the ⚡ button by the message box): short messages kept on this device to send with
// one tap. localStorage omnibeam-replies: [text, …], up to 20. A few to start with, in this device's language.
const REPLIES_KEY = 'omnibeam-replies';
const SavedReplies = {
  MAX: 20,
  TEXT_MAX: 500,
  all() {
    try {
      const r = JSON.parse(localStorage.getItem(REPLIES_KEY));
      if (Array.isArray(r)) return r.filter((x) => typeof x === 'string' && x.trim()).slice(0, this.MAX);
    } catch {}
    return [t('On my way!'), t('I\'ll call you later.'), t('Thanks!'), t('Can we talk later?')];
  },
  save(list) { try { localStorage.setItem(REPLIES_KEY, JSON.stringify(list.slice(0, this.MAX))); } catch {} },
  add(text) {
    text = String(text || '').trim().slice(0, this.TEXT_MAX);
    if (!text) return false;
    const list = this.all().filter((x) => x !== text);
    if (list.length >= this.MAX) { toast(t('Up to {n} saved replies.', { n: this.MAX })); return false; }
    list.push(text);
    this.save(list);
    return true;
  },
  remove(i) { const list = this.all(); list.splice(i, 1); this.save(list); },
};

// Status for 24 hours (status.js): ⋯ menu → My status, and the strip above the devices
const STATUS_KEY = 'omnibeam-status';
const loadStatus = () => loadScript('/status.js?v=1');
const statusUsed = () => { try { return !!localStorage.getItem(STATUS_KEY); } catch { return false; } };
$('#btn-status').hidden = IS_TV;
$('#btn-status').onclick = () => loadStatus().then(() => window.Status.open(), (err) => toast(err.message));
if (statusUsed() && !IS_TV) setTimeout(() => loadStatus().catch(() => {}), 1500);

// Record my screen (record.js) and Make a QR code (qrmake.js), in the ⋯ menu. Recording needs a computer browser.
const loadRecord = () => loadScript('/record.js?v=1');
const loadQrMake = () => loadScript('/qrmake.js?v=1');
$('#btn-record').hidden = IS_TV || !navigator.mediaDevices?.getDisplayMedia || !window.MediaRecorder || /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent);
$('#btn-record').onclick = () => loadRecord().then(() => window.Record.open(), (err) => toast(err.message));
$('#btn-qrmake').hidden = IS_TV;
$('#btn-qrmake').onclick = () => loadQrMake().then(() => window.QrMake.open(), (err) => toast(err.message));

// ---------- Search all chats and Archived chats (2026-12-01, chats.js) ----------
// Archive a chat (chat ⋮ → Archive chat, paired devices): its greyed card leaves the list of devices while that
// device is offline. Nothing is deleted; a new message or file from it brings it back. ⋯ menu → Archived chats lists
// them. localStorage omnibeam-archive: { pairing (16 characters): when }.
const ARCHIVE_KEY = 'omnibeam-archive';
const loadChats = () => loadScript('/chats.js?v=1');
var Archive = { // (var: Messages.add and History.add are above)
  all() {
    let a = null;
    try { a = JSON.parse(localStorage.getItem(ARCHIVE_KEY)); } catch {}
    return a && typeof a === 'object' ? a : {};
  },
  has(pair) { return !!pair && !!this.all()[String(pair).slice(0, 16)]; },
  set(pair, on) {
    if (!pair) return;
    const a = this.all();
    const k = String(pair).slice(0, 16);
    if (on) a[k] = Date.now(); else delete a[k];
    try { if (Object.keys(a).length) localStorage.setItem(ARCHIVE_KEY, JSON.stringify(a)); else localStorage.removeItem(ARCHIVE_KEY); } catch {}
    this.ui();
    renderOffline();
    window.Chat?.refresh?.();
  },
  // A new message or file from an archived chat brings it back
  wake(pair) { if (this.has(pair)) { this.set(pair, false); } },
  list() {
    const a = this.all();
    const paired = loadPaired();
    return Object.entries(a).map(([pair, at]) => ({ pair, at, name: paired.find((p) => p.secret.startsWith(pair))?.name }))
      .filter((x) => x.name).sort((x, y) => y.at - x.at);
  },
  ui() { const b = document.getElementById('btn-archived'); if (b) b.hidden = !this.list().length; },
};
Archive.ui();
$('#btn-chatsearch').onclick = () => loadChats().then(() => window.Chats.search(), (err) => toast(err.message));
$('#btn-archived').onclick = () => loadChats().then(() => window.Chats.archived(), (err) => toast(err.message));

// ---------- Drafts, Mark as unread and Nicknames (2026-12-01, third list) ----------
// Drafts: what was typed in a chat and not sent stays in its box, also after closing the chat or the page.
// localStorage omnibeam-drafts: { chat key: text } (up to 50 chats, 5000 characters each).
const DRAFTS_KEY = 'omnibeam-drafts';
var Drafts = {
  all() { try { const d = JSON.parse(localStorage.getItem(DRAFTS_KEY)); return d && typeof d === 'object' ? d : {}; } catch { return {}; } },
  get(key) { const v = this.all()[key]; return typeof v === 'string' ? v : ''; },
  set(key, text) {
    const d = this.all();
    text = String(text || '').slice(0, 5000);
    if (text.trim()) { delete d[key]; d[key] = text; } else delete d[key];
    const keys = Object.keys(d);
    for (const k of keys.slice(0, Math.max(0, keys.length - 50))) delete d[k];
    try { if (Object.keys(d).length) localStorage.setItem(DRAFTS_KEY, JSON.stringify(d)); else localStorage.removeItem(DRAFTS_KEY); } catch {}
  },
};
// Mark as unread (chat ⋮): a dot on the device's card until the chat is opened again. localStorage omnibeam-unread:
// { chat key: when }.
const UNREAD_KEY = 'omnibeam-unread';
var Unread = {
  all() { try { const d = JSON.parse(localStorage.getItem(UNREAD_KEY)); return d && typeof d === 'object' ? d : {}; } catch { return {}; } },
  has(key) { return !!this.all()[key]; },
  set(key, on) {
    const d = this.all();
    if (!!d[key] === !!on) return;
    if (on) d[key] = Date.now(); else delete d[key];
    try { if (Object.keys(d).length) localStorage.setItem(UNREAD_KEY, JSON.stringify(d)); else localStorage.removeItem(UNREAD_KEY); } catch {}
    if (on) updateChatBadges();
  },
};
// Nicknames (chat ⋮ → Nickname): your own name for a paired device ("Mom's phone"), shown on its card and in its
// chat on this device only; its real name is in the card's tooltip. localStorage omnibeam-nicknames: { pairing: name }.
const NICK_KEY = 'omnibeam-nicknames';
const NICK_MAX = 40;
var Nicknames = {
  all() { try { const d = JSON.parse(localStorage.getItem(NICK_KEY)); return d && typeof d === 'object' ? d : {}; } catch { return {}; } },
  get(pair) { const v = pair && this.all()[String(pair).slice(0, 16)]; return typeof v === 'string' ? v : ''; },
  of(pair, name) { return this.get(pair) || name; },
  set(pair, nick) {
    if (!pair) return;
    const d = this.all();
    nick = String(nick || '').replace(/\s+/g, ' ').trim().slice(0, NICK_MAX);
    if (nick) d[String(pair).slice(0, 16)] = nick; else delete d[String(pair).slice(0, 16)];
    try { if (Object.keys(d).length) localStorage.setItem(NICK_KEY, JSON.stringify(d)); else localStorage.removeItem(NICK_KEY); } catch {}
    this.paint();
    window.Chat?.refresh?.();
  },
  // Cards: the nickname instead of the name, the real name in the tooltip
  paint() {
    if (typeof peers === 'undefined' || !peersEl) return;
    const d = this.all();
    const one = (el, pair, real) => {
      const n = el && $('.name', el);
      if (!n) return;
      const nick = pair && d[pair.slice(0, 16)];
      if (nick) { if (n.textContent !== nick) n.textContent = nick; n.title = real; el.classList.add('nicked'); }
      else if (el.classList.contains('nicked')) { n.textContent = real; n.removeAttribute('title'); el.classList.remove('nicked'); }
    };
    for (const p of peers.values()) one(p.el, p.pairSecret, p.info.name);
    for (const el of peersEl.querySelectorAll('.peer.offline')) {
      const pair = loadPaired().find((x) => x.secret.startsWith(el.dataset.pair));
      if (pair) one(el, pair.secret, pair.name);
    }
  },
};

// ---------- "Ready to beam" card (shown while no other device is here) ----------
// Computers: the pairing QR is right in the card (style.css shows its box on wide screens with a mouse), so a phone
// connects with one scan. The code is the one the Pair dialog shows, renewed before its 10 minutes run out.
// Everyone: after 20 s with nobody here, "Not showing up?" takes the place of the two hints and says why.
// Phones: the Pair dialog's QR says to scan it with the other device, and how to pair with a computer instead.
const EmptyCard = {
  since: 0,
  tick() {
    const card = $('#empty');
    const shown = !IS_TV && card && card.offsetParent !== null && !$('#peers').children.length;
    if (!shown) { this.since = 0; card?.classList.remove('needs-help'); $('#empty-help').hidden = true; return; }
    if (!this.since) this.since = Date.now();
    const help = Date.now() - this.since >= 20000;
    card.classList.toggle('needs-help', help);
    $('#empty-help').hidden = !help;
    const qrBox = $('#empty-qr-box');
    if (qrBox && getComputedStyle(qrBox).display !== 'none' && (!qrPair || qrPair.until < Date.now() + 60000)) startQrPair();
  },
};
setInterval(() => EmptyCard.tick(), 2000);
setTimeout(() => EmptyCard.tick(), 300);
if (isPhone) {
  for (const el of document.querySelectorAll('#pair-qr-section .qr-for-phone')) el.hidden = false;
  for (const el of document.querySelectorAll('#pair-qr-section .qr-for-pc')) el.hidden = true;
}
// ---------- No pinch zoom on phones ----------
// style.css keeps pinch-zoom and double-tap zoom out of the page's touch-action. iPhone Safari also zooms with its
// own pinch gesture events (and ignores user-scalable=no), so those are stopped here.
for (const type of ['gesturestart', 'gesturechange', 'gestureend']) document.addEventListener(type, (e) => e.preventDefault(), { passive: false });
// ---------- Intro video ----------
// The video tour of every feature, one per language (public/media/intro-<lang>.mp4: English voice, with the titles
// and subtitles in the page's language). It is wide only, so phones held upright play it across the screen too.
// It starts with sound: browsers allow that because the tap that opened it counts. Closing the window stops it.
const introDlg = $('#dlg-intro');
const introVideo = $('#intro-video');
document.addEventListener('click', (e) => {
  if (!e.target.closest('[data-open="dlg-intro"]') || e.ctrlKey || e.metaKey || e.shiftKey) return;
  const name = `intro-${(window.I18N && I18N.lang) || 'en'}`;
  if (!introVideo.src.includes(`/${name}.mp4`)) {
    introVideo.poster = `/media/${name}.webp?v=4`;
    introVideo.src = `/media/${name}.mp4?v=4`;
  }
  introVideo.currentTime = 0;
  introVideo.play().catch(() => {});
});
// A language whose video isn't on the server (missing, or blocked): play the English one instead of a dead player.
introVideo.addEventListener('error', () => {
  const m = /\/media\/intro-([a-z]+)\.mp4/.exec(introVideo.src);
  if (!m || m[1] === 'en') return;
  introVideo.poster = '/media/intro-en.webp?v=4';
  introVideo.src = '/media/intro-en.mp4?v=4';
  if (introDlg.open) introVideo.play().catch(() => {});
});
introDlg.addEventListener('close', () => introVideo.pause());
// The same video on the home page (the learn section): a poster until it is pressed, so no video byte is fetched
// before. Then it plays in the same 16:9 box (nothing moves), with subtitles when the server found a file for them.
document.addEventListener('click', (e) => {
  const link = e.target.closest('.intro-play');
  if (!link || e.ctrlKey || e.metaKey || e.shiftKey || e.button) return;
  e.preventDefault();
  const video = document.createElement('video');
  video.className = 'intro-inline';
  video.controls = true;
  video.playsInline = true;
  video.poster = link.querySelector('img')?.currentSrc || '';
  video.setAttribute('aria-labelledby', 'intro-title');
  if (link.dataset.captions) {
    const track = Object.assign(document.createElement('track'), { kind: 'captions', src: link.dataset.captions, srclang: (window.I18N && I18N.lang) || 'en', default: true });
    track.label = link.dataset.captionsLabel || 'Subtitles';
    video.appendChild(track);
  }
  video.src = link.href;
  link.replaceWith(video);
  video.play().catch(() => {});
  video.focus();
});
// Footer links open their dialog (the links themselves go to the full pages, for search engines and new tabs),
// and [data-close] buttons close the dialog they're in. Done here, not in onclick="", which the site's
// Content Security Policy blocks.
// Help, Terms, Privacy and About aren't in the page at first (less to load on every visit): they come from the
// server, already translated, the first time one of them is opened.
const INFO_DIALOGS = ['dlg-how', 'dlg-terms', 'dlg-privacy', 'dlg-about'];
let infoLoad = null;
function loadInfoDialogs() {
  infoLoad ||= fetch(`/info-dialogs?lang=${(window.I18N && I18N.lang) || 'en'}&v=27`)
    .then((r) => { if (!r.ok) throw new Error(); return r.text(); })
    .then((html) => {
      const tpl = document.createElement('template');
      tpl.innerHTML = html;
      tpl.content.querySelectorAll('dialog').forEach((dlg, i) => {
        const h = dlg.querySelector('h1, h2, h3, [role=heading]');
        if (h && !dlg.hasAttribute('aria-labelledby')) { h.id = h.id || `dlg-info-title-${i}`; dlg.setAttribute('aria-labelledby', h.id); }
      });
      tpl.content.querySelectorAll('.text-body').forEach((el) => { el.tabIndex = 0; });
      // "Cookie settings" in Privacy, when the statistics banner is on (consent.js)
      tpl.content.querySelectorAll('[data-cookie-settings]').forEach((el) => {
        if (!window.OBConsent) return;
        el.hidden = false;
        el.addEventListener('click', () => window.OBConsent.show());
      });
      document.body.appendChild(tpl.content);
    })
    .catch(() => {
      infoLoad = null;
      throw new Error(t('Could not load this part of OmniBeam. Check the internet connection and try again.'));
    });
  return infoLoad;
}
window.loadInfoDialogs = loadInfoDialogs;
document.addEventListener('click', (e) => {
  const open = e.target.closest('[data-open]');
  if (open && !e.ctrlKey && !e.metaKey && !e.shiftKey) {
    e.preventDefault();
    const id = open.dataset.open;
    if (!document.getElementById(id) && INFO_DIALOGS.includes(id)) {
      loadInfoDialogs().then(() => document.getElementById(id)?.showModal(), (err) => toast(err.message));
    } else document.getElementById(id)?.showModal();
  }
  const close = e.target.closest('[data-close]');
  if (close) close.closest('dialog')?.close();
});
// Search in the How to Use window: only the tips with every typed word stay, and their topics open. An empty box
// shows all topics again, closed.
const howFold = (s) => s.toLocaleLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
document.addEventListener('input', (e) => {
  const box = e.target.closest?.('#dlg-how .how-search');
  if (!box) return;
  const dlg = box.closest('dialog');
  const words = howFold(box.value).split(/\s+/).filter(Boolean);
  let found = 0;
  dlg.querySelectorAll('.how-group').forEach((group) => {
    let n = 0;
    group.querySelectorAll('li').forEach((li) => {
      const text = howFold(li.textContent);
      const hit = words.every((w) => text.includes(w));
      li.hidden = !hit;
      if (hit) n++;
    });
    group.hidden = !n;
    group.open = words.length > 0 && n > 0;
    group.querySelector('summary small').textContent = n; // how many tips of this topic are shown
    found += n;
  });
  dlg.querySelector('.how-none').hidden = found > 0;
});

// Connect to the server right away; the ICE settings arrive in parallel (devices take a moment to show up anyway)
// ---------- Support OmniBeam ----------
// A link to the owner's donation page (SUPPORT_URL in server.js), in the ⋯ menu and the footer. After a few
// successful sends, one short thank-you note mentions it, once.
const SUPPORT_NUDGE_KEY = 'omnibeam-support-nudge';
const SUPPORT_NUDGE_AFTER = 5;
function showSupport(url) {
  if (!/^https:\/\//.test(url || '')) return;
  for (const el of [$('#btn-support'), $('#menu-support'), $('#footer-support')]) { el.href = url; el.hidden = false; }
  document.querySelectorAll('.support-link').forEach((el) => { el.hidden = false; });
  window.addEventListener('omnibeam-sent', () => {
    let n = 0;
    try { n = Number(localStorage.getItem(SUPPORT_NUDGE_KEY)) || 0; } catch { return; }
    if (n < 0) return; // already shown
    n++;
    try { localStorage.setItem(SUPPORT_NUDGE_KEY, String(n >= SUPPORT_NUDGE_AFTER ? -1 : n)); } catch {}
    if (n >= SUPPORT_NUDGE_AFTER) setTimeout(() => toast(t('Enjoying OmniBeam? It\'s free with no ads. You can support it from the ⋯ menu ♥'), 7000), 3500);
  });
}

$('#menu-tv').href = appPath() + 'tv'; // TV mode in this page's language
$('#bar-tv').setAttribute('href', $('#menu-tv').getAttribute('href'));
$('#bar-settings').onclick = () => $('#btn-settings').onclick();
// Footer, Android app: downloads it on an Android phone; elsewhere opens Settings, Apps, which says what it is
{
  const link = $('#footer-android');
  if (link) {
    if (IN_APP) { link.hidden = true; if (link.nextElementSibling?.classList.contains('dot-sep')) link.nextElementSibling.hidden = true; }
    link.onclick = (e) => {
      if (/Android/.test(navigator.userAgent)) return;
      e.preventDefault();
      $('#btn-settings').onclick();
      SetTabs.show('apps');
    };
  }
}
// ---------- The Android and Windows apps (2026-12-04) ----------
// What the apps ask of the page (apps/android .../assets/omnibeam-app.js, apps/windows preload.js):
//  - act: a button pressed in the app's own notification (Reply with the typed text, Open chat, Open link, Save, Stop)
//  - action: a shortcut on the app icon or a tile: 'qr' (Scan a QR code), 'ring' (Ring a device)
//  - files to send come through window.omnibeamShared (above)
// And what the page tells them, when they ask for it: the paired devices and which are online (the Android home-screen
// widget), how far a transfer is (the Windows taskbar button), and where new screenshots go (Android, Settings, Apps).
const SHOTS_KEY = 'omnibeam-shots';
// ---------- This phone's notifications on a computer (2026-12-11, the Android app) ----------
// Settings, Apps, "Show this phone's notifications on": a paired device. The app (PhoneNotifs.java) hands over each
// new notification of the phone's other apps once Notification access is on; it goes to that device over the
// encrypted connection ({t:'pn', app, title, text}) and shows there as a notification. Nothing is kept on the way.
const PNOTIFS_KEY = 'omnibeam-pnotifs';
const PhoneNotifs = {
  to() {
    try { const id = localStorage.getItem(PNOTIFS_KEY) || ''; return loadPaired().some((p) => p.secret.slice(0, 16) === id) ? id : ''; } catch { return ''; }
  },
  // The phone: one notification from the app
  forward(n) {
    const id = this.to();
    if (!id || !n || AppLock.locked) return;
    const pair = loadPaired().find((p) => p.secret.slice(0, 16) === id);
    const peer = pair && [...peers.values()].find((p) => p.pairSecret === pair.secret);
    if (!peer) return; // (not here: it isn't kept for later, an old notification is no use)
    const clip = (v, n2) => String(v || '').slice(0, n2);
    peer.connect().then(() => peer.sendJson({ t: 'pn', app: clip(n.app, 60), title: clip(n.title, 120), text: clip(n.text, 600) })).catch(() => {});
  },
  // The computer: shown as a notification, from a paired device only
  arrived(peer, msg) {
    if (!peer.pairSecret || IS_TV) return;
    const app = String(msg.app || '').slice(0, 60);
    const title = String(msg.title || '').slice(0, 120);
    const text = String(msg.text || '').slice(0, 600);
    if (!title && !text) return;
    const head = `📱 ${app ? app + ': ' : ''}${title || peer.info.name}`;
    notify(head, text);
    if (!document.hidden) toast(`${head}${text ? ' · ' + text.slice(0, 120) : ''}`, 5000);
  },
  // Settings, Apps (in the Android app only); made here, not in index.html (the home page keeps under 1500 tags)
  ui(app) {
    const shots = document.getElementById('apps-shots');
    if (!shots || !app?.phoneNotifs) return;
    let sec = document.getElementById('apps-pnotifs');
    if (!sec) {
      sec = document.createElement('section');
      sec.className = 'set-sec';
      sec.id = 'apps-pnotifs';
      sec.innerHTML = '<p class="step step-b"></p><p class="muted small" data-k="about"></p><label class="field"><span></span><select id="apps-pnotifs-to"></select></label><p class="muted small" data-k="access" hidden></p><button type="button" class="btn small ghost" data-act="access" hidden></button>';
      shots.after(sec);
      $('[data-act=access]', sec).onclick = () => app.phoneNotifs(!!this.to(), true);
      app.onPhoneNotifState?.((granted) => {
        const on = !!this.to();
        $('[data-k=access]', sec).hidden = !on || granted;
        $('[data-act=access]', sec).hidden = !on || granted;
      });
    }
    $('.step', sec).textContent = t('Phone notifications on a computer');
    $('[data-k=about]', sec).textContent = t('New notifications from this phone\'s apps (messages, calls, reminders) also show on the device you choose, while both are online. Android asks you to turn on Notification access for OmniBeam.');
    $('label span', sec).textContent = t('Show them on');
    $('[data-k=access]', sec).textContent = t('Notification access is off for OmniBeam, so nothing is sent yet.');
    $('[data-act=access]', sec).textContent = t('Turn on Notification access');
    const sel = $('#apps-pnotifs-to', sec);
    sel.innerHTML = '';
    sel.add(new Option(t('Off'), ''));
    for (const p of loadPaired()) sel.add(new Option(Nicknames.of(p.secret, p.name), p.secret.slice(0, 16)));
    sel.value = this.to();
    sel.onchange = () => {
      try { if (sel.value) localStorage.setItem(PNOTIFS_KEY, sel.value); else localStorage.removeItem(PNOTIFS_KEY); } catch {}
      if (sel.value) wsSend({ type: 'stat', kind: 'pnotifs' });
      app.phoneNotifs(!!sel.value, !!sel.value);
    };
  },
};
window.PhoneNotifs = PhoneNotifs;
const AppBridge = {
  app: IN_APP ? window.OmniBeamApp || null : null,
  act({ act = '', data = null, text = '' } = {}) {
    const chat = typeof data?.chat === 'string' ? data.chat : '';
    const link = typeof data?.link === 'string' && /^https?:\/\//i.test(data.link) ? data.link : '';
    if (act === 'stop') return Ringer.stop(null, true);
    if (act === 'save') {
      const files = lastReceived.get(chat);
      if (!files || AppLock.locked) return;
      return saveAllFiles(files).then(() => { const dlg = $('#dlg-received'); if (dlg?.open) dlg.close(); }, (err) => toast(err.message));
    }
    if (act === 'reply' && text && chat && replyFromNotification(chat, text)) return;
    this.app?.show?.();
    if (link && (act === '' || act === 'link')) return openLink(link);
    if (chat) openChatByKey(chat, act === 'reply');
  },
  action(name) {
    this.app?.show?.();
    if (name === 'qr') return openQrScan();
    if (name === 'ring') {
      const all = sendAllTargets();
      if (!all.length) return toast(t('Pair a device first'));
      if (all.length === 1) return ringDevice(all[0].peer || all[0].pair);
      setShared({ files: [], text: '', ring: true });
    }
  },
  // Files (and text) straight to a paired device: now if it's here, else as soon as it opens OmniBeam
  sendTo(id, files, text = '') {
    const pair = id && loadPaired().find((p) => p.secret.slice(0, 16) === id);
    if (!pair || (!files.length && !text)) return false;
    const peer = [...peers.values()].find((p) => p.pairSecret === pair.secret);
    sendToAll([peer ? { peer } : { pair }], files, text);
    if (peer) toast(t('Sending to {name}', { name: Nicknames.of(pair.secret, peer.info.name) }));
    return true;
  },
  devices() {
    const here = new Map([...peers.values()].filter((p) => p.pairSecret).map((p) => [p.pairSecret, p]));
    return loadPaired().map((p) => {
      const peer = here.get(p.secret);
      return { id: p.secret.slice(0, 16), name: Nicknames.of(p.secret, peer?.info.name || p.name), online: !!peer, kind: peer ? deviceType(peer.info.device) : '' };
    }).sort((a, b) => b.online - a.online).slice(0, 8);
  },
  progress() {
    let done = 0, total = 0;
    for (const p of peers.values()) if (p.prog && p.busy) { total += p.prog.total; done += Math.min(p.prog.total, p.prog.acked ?? p.prog.done); }
    return total ? Math.floor((done / total) * 100) / 100 : -1;
  },
  shotsTo() {
    try { const id = localStorage.getItem(SHOTS_KEY) || ''; return loadPaired().some((p) => p.secret.slice(0, 16) === id) ? id : ''; } catch { return ''; }
  },
  // Settings, Apps, New screenshots (in the Android app only)
  shotsUi() {
    PhoneNotifs.ui(this.app);
    window.Phone?.settingsUi();
    const sec = document.getElementById('apps-shots');
    if (!sec) return;
    sec.hidden = !this.app?.screenshots;
    if (sec.hidden) return;
    const sel = $('#apps-shots-to');
    const now = this.shotsTo();
    sel.innerHTML = '';
    sel.add(new Option(t('Off'), ''));
    for (const p of loadPaired()) sel.add(new Option(Nicknames.of(p.secret, p.name), p.secret.slice(0, 16)));
    sel.value = now;
    sel.onchange = () => {
      try { if (sel.value) localStorage.setItem(SHOTS_KEY, sel.value); else localStorage.removeItem(SHOTS_KEY); } catch {}
      this.app.screenshots(!!sel.value, true);
    };
  },
  start() {
    const app = this.app;
    if (!app) return;
    app.onNotif?.((m) => this.act(m || {}));
    app.onAction?.((name) => this.action(name));
    app.onFiles?.((list, text, to) => window.omnibeamShared((list || []).map((f) => new File([f.data], f.name || 'file', { type: f.type || '' })), text, to));
    app.screenshots?.(!!this.shotsTo(), false);
    app.onPhoneNotif?.((n) => PhoneNotifs.forward(n));
    app.phoneNotifs?.(!!PhoneNotifs.to(), false);
    // A computer can use this phone's music, sound, calls and screen (phone.js, 2026-12-11): listens for the app's
    // calls and screen pictures from the start
    if (app.phone) loadPhone().catch(() => {});
    // What changed, told every few seconds (cheap: only when it differs)
    let lastDevices = '', lastProg = -1;
    setInterval(() => {
      if (app.devices) {
        const d = JSON.stringify(this.devices());
        if (d !== lastDevices) { lastDevices = d; app.devices(JSON.parse(d)); }
      }
      if (app.progress) {
        const v = this.progress();
        if (v !== lastProg) { lastProg = v; app.progress(v); }
      }
    }, 1000);
  },
};
window.AppBridge = AppBridge;
AppBridge.start();
// tv.js normally comes with the TV page; if the TV's browser couldn't get it, try again until it can
if (IS_TV) addEventListener('load', function tvRetry() { if (!window.Tv) loadTv().catch(() => setTimeout(tvRetry, 5000)); });
connectSocket();
Outgoing.show();
fetch('/config.json', { cache: 'no-store' })
  .then((r) => r.json())
  .then((cfg) => {
    if (cfg.iceServers?.length) RTC_CONFIG = { iceServers: cfg.iceServers };
    pushPublicKey = cfg.push || null;
    $('#push-section').hidden = !pushPublicKey;
    sendPushSub();
    RELAY_ENABLED = cfg.relay !== false;
    showSupport(cfg.support);
    $('#supporter-section').hidden = !cfg.supporter && !Supporter.on();
    albumCfg = cfg.album || null;
    $('#btn-album').hidden = !albumCfg || !window.crypto?.subtle;
    // For drop.js (share by link) and request.js. Kept too: either may run after this answer came (2026-12-10: the
    // Share by link item stayed hidden when drop.js was still downloading)
    window.omnibeamConfig = cfg;
    window.dispatchEvent(new CustomEvent('omnibeam-config', { detail: cfg }));
  })
  .catch(() => {});
