// OmniBeam for Android: runs in omnibeam.site before the page's own scripts (Web.java adds it), and connects the
// page to the app through window.OmniBeamNative (Bridge.java):
//  - Notification: the page's `new Notification(...)` becomes an Android notification; tapping it opens the app
//    and runs the page's onclick
//  - Saving: a file the page saves (an <a download> with a blob: or data: address, as app.js downloadBlob does)
//    is written to Downloads/OmniBeam in pieces of 768 KB, each after the app wrote the one before
//  - Share menu: files and text shared to OmniBeam from another app are handed to app.js (window.omnibeamShared),
//    also files picked from the quick-settings tile, the home-screen widget (to one device) and new screenshots
//  - window.OmniBeamApp (app.js AppBridge, 2026-12-04): notifications with buttons (Reply typed right in it, Save,
//    Stop…), shortcuts on the app icon (Scan a QR code, Ring a device), the paired devices for the home-screen widget,
//    whether new screenshots are sent, and (2026-12-11) this phone's notifications shown on a computer, and its music,
//    sound, calls and screen used from a paired computer (phone.js: OmniBeamApp.phone)
// Plain old JavaScript on purpose: it also runs on old Android WebViews.
(function () {
  if (window.top !== window || window.__omnibeamApp) return;
  var nat = window.OmniBeamNative;
  if (!nat || !nat.postMessage) return;
  window.__omnibeamApp = true;
  var send = function (o) { nat.postMessage(JSON.stringify(o)); };
  var seq = 0;
  var acks = {};
  var share = null;
  var shown = {};

  nat.onmessage = function (e) {
    var m;
    try { m = JSON.parse(e.data); } catch (x) { return; }
    if (m.t === 'ack' && acks[m.id]) acks[m.id](m.ok);
    else if (m.t === 'saved' && acks['s' + m.id]) acks['s' + m.id](m.ok);
    else if (m.t === 'share-begin') share = { n: m.n, text: m.text || '', to: m.to || '', files: [] };
    else if (m.t === 'notif-act') notifAct(m.id, m.act || '', m.text || '', m.data);
    else if (m.t === 'action') { if (onAction) onAction(m.name); }
    else if (m.t === 'pnotif') { if (onPhoneNotif) onPhoneNotif({ app: m.app || '', title: m.title || '', text: m.text || '' }); }
    else if (m.t === 'pnotifs-state') { pnGranted = !!m.granted; if (onPnState) onPnState(pnGranted); }
    else if (m.t === 'phone-res' && acks['p' + m.id]) acks['p' + m.id](m.res || {});
    else if (m.t === 'scr-frame') { if (onFrame) onFrame(m.b64 || '', m.w || 0, m.h || 0); }
    else if (m.t === 'scr-state') { if (onScrState) onScrState(!!m.on, m.why || ''); }
    else if (m.t === 'pcall') { if (onCall) onCall({ who: m.who || '', state: m.state || '' }); }
    else if (m.t === 'share-file' && share) share.files[m.i] = { name: m.name, mime: m.mime, parts: [] };
    else if (m.t === 'share-chunk' && share && share.files[m.i]) {
      share.files[m.i].parts.push(bytes(m.b64));
      send({ t: 'share-ack' });
    } else if (m.t === 'share-end' && share) {
      var files = [];
      for (var i = 0; i < share.files.length; i++) {
        var f = share.files[i];
        if (f) files.push(new File(f.parts, f.name || 'file', { type: f.mime || '' }));
      }
      handOver(files, share.text, share.to);
      share = null;
    }
  };
  var bytes = function (b64) {
    var s = atob(b64);
    var a = new Uint8Array(s.length);
    for (var i = 0; i < s.length; i++) a[i] = s.charCodeAt(i);
    return a;
  };

  // ---------- Notifications ----------
  function AppNotification(title, opts) {
    opts = opts || {};
    this.title = String(title);
    this.body = String(opts.body || '');
    this.tag = opts.tag || '';
    this.data = opts.data;
    this.onclick = null;
    this.onclose = null;
    this._id = ++seq;
    shown[this._id] = this;
    send({ t: 'notify', id: this._id, title: this.title, body: this.body, silent: !!opts.silent, sticky: !!opts.requireInteraction });
  }
  AppNotification.prototype.close = function () { send({ t: 'unnotify', id: this._id }); delete shown[this._id]; };
  AppNotification.prototype.addEventListener = function (type, fn) { if (type === 'click') this._click = fn; };
  AppNotification.permission = 'granted';
  AppNotification.maxActions = 0;
  AppNotification.requestPermission = function (cb) { if (cb) cb('granted'); return Promise.resolve('granted'); };
  try { Object.defineProperty(window, 'Notification', { value: AppNotification, configurable: true, writable: true }); } catch (e) {}
  window.__omnibeamNotifClick = function (id) {
    if (notes[id]) return notifAct(id, '', '');
    var n = shown[id];
    if (!n) return;
    delete shown[id];
    var ev = { target: n, preventDefault: function () {} };
    try { if (n.onclick) n.onclick(ev); if (n._click) n._click(ev); } catch (e) {}
  };

  // The page's own notifications with buttons (app.js notify -> OmniBeamApp.notify): a pressed button, a reply typed
  // in it or a tap comes back here (Bridge.java) and goes to app.js (AppBridge.act)
  var notes = {};
  var onNotif = null;
  var onAction = null;
  var onPhoneNotif = null;
  var onPnState = null;
  var pnGranted = null;
  var onFrame = null;
  var onScrState = null;
  var onCall = null;
  function notifAct(id, act, text, fromApp) {
    var data = notes[id];
    // The page was started again since it was shown (the app keeps what it needs)
    if (data === undefined && typeof fromApp === 'string') { try { data = fromApp ? JSON.parse(fromApp) : null; } catch (e) { data = null; } }
    if (data === undefined) return;
    if (act !== 'reply' || text) delete notes[id];
    if (onNotif) onNotif({ act: act, data: data, text: text });
  }
  function appNotify(o) {
    var id = ++seq;
    notes[id] = o.data || null;
    var acts = [];
    for (var i = 0; i < (o.actions || []).length && i < 3; i++) {
      var a = o.actions[i];
      acts.push({ action: String(a.action), title: String(a.title), reply: !!a.reply, placeholder: String(a.placeholder || '') });
    }
    send({ t: 'notify', id: id, title: String(o.title || 'OmniBeam'), body: String(o.body || ''), tag: String(o.tag || ''), silent: !!o.silent, sticky: !!o.sticky, actions: acts, data: o.data ? JSON.stringify(o.data) : '' });
  }

  // ---------- Saving files ----------
  var queue = Promise.resolve();
  var CHUNK = 768 * 1024;
  function piece(blob) {
    return new Promise(function (resolve, reject) {
      var r = new FileReader();
      r.onload = function () { var s = r.result; resolve(s.slice(s.indexOf(',') + 1)); };
      r.onerror = function () { reject(r.error); };
      r.readAsDataURL(blob);
    });
  }
  function write(blob, name) {
    var id = ++seq;
    var off = 0;
    send({ t: 'save-start', id: id, name: name, mime: blob.type || '', size: blob.size });
    var next = function () {
      if (off >= blob.size) {
        return new Promise(function (resolve) {
          acks['s' + id] = function () { delete acks['s' + id]; resolve(); };
          send({ t: 'save-end', id: id });
        });
      }
      var part = blob.slice(off, off + CHUNK);
      off += CHUNK;
      return piece(part).then(function (b64) {
        return new Promise(function (resolve, reject) {
          acks[id] = function (ok) { delete acks[id]; if (ok) resolve(); else reject(new Error('could not save')); };
          send({ t: 'save-chunk', id: id, b64: b64 });
        });
      }).then(next);
    };
    return next().catch(function (e) { delete acks[id]; send({ t: 'save-end', id: id }); console.warn('OmniBeam app: saving failed', e); });
  }
  // Every blob: address the page makes, so a download of one can be read without fetching it
  var blobs = {};
  var make = URL.createObjectURL;
  var revoke = URL.revokeObjectURL;
  URL.createObjectURL = function (obj) {
    var url = make.apply(URL, arguments);
    if (obj instanceof Blob) blobs[url] = obj;
    return url;
  };
  URL.revokeObjectURL = function (url) {
    delete blobs[url];
    return revoke.apply(URL, arguments);
  };
  function fromDataUrl(href) {
    var m = /^data:([^;,]*)(;base64)?,(.*)$/.exec(href);
    if (!m) return null;
    var raw = m[2] ? atob(m[3]) : decodeURIComponent(m[3]);
    var a = new Uint8Array(raw.length);
    for (var i = 0; i < raw.length; i++) a[i] = raw.charCodeAt(i) & 255;
    return new Blob([a], { type: m[1] || '' });
  }
  function grab(a) {
    var href = a.href || '';
    if (!a.hasAttribute('download') || !/^(blob:|data:)/.test(href)) return false;
    var name = a.getAttribute('download') || 'file';
    // Taken at once (the page may let go of a blob: address soon), written one file after the other. Not with
    // fetch(): the site's Content Security Policy doesn't allow fetching blob: addresses.
    var blob = /^blob:/.test(href) ? blobs[href] : fromDataUrl(href);
    if (!blob) return false;
    var got = Promise.resolve(blob);
    queue = queue.then(function () { return got.then(function (b) { return write(b, name); }); }).catch(function (e) { console.warn('OmniBeam app: could not read the file', e); });
    return true;
  }
  var click = HTMLAnchorElement.prototype.click;
  HTMLAnchorElement.prototype.click = function () {
    if (grab(this)) return;
    return click.apply(this, arguments);
  };
  document.addEventListener('click', function (e) {
    var a = e.target && e.target.closest ? e.target.closest('a[download]') : null;
    if (a && grab(a)) { e.preventDefault(); e.stopImmediatePropagation(); }
  }, true);

  // ---------- Share menu ----------
  var pending = null;
  function handOver(files, text, to) {
    pending = { files: files, text: text, to: to || '' };
    var tries = 0;
    (function give() {
      if (typeof window.omnibeamShared === 'function') { window.omnibeamShared(pending.files, pending.text, pending.to || undefined); pending = null; return; }
      if (++tries < 100) setTimeout(give, 200);
    })();
  }
  window.__omnibeamShareReady = function () { send({ t: 'share-get' }); };
  window.addEventListener('DOMContentLoaded', function () { send({ t: 'share-get' }); });

  // ---------- Keeping the screen on (the page asks while a transfer runs; WebView has no navigator.wakeLock) ----------
  var screenLocks = 0;
  function Sentinel() { this.released = false; this.type = 'screen'; this.onrelease = null; this._fns = []; }
  Sentinel.prototype.release = function () {
    if (this.released) return Promise.resolve();
    this.released = true;
    if (--screenLocks <= 0) { screenLocks = 0; send({ t: 'screen', on: false }); }
    var ev = { type: 'release', target: this };
    try { if (this.onrelease) this.onrelease(ev); for (var i = 0; i < this._fns.length; i++) this._fns[i](ev); } catch (e) {}
    return Promise.resolve();
  };
  Sentinel.prototype.addEventListener = function (type, fn) { if (type === 'release') this._fns.push(fn); };
  Sentinel.prototype.removeEventListener = function (type, fn) { this._fns = this._fns.filter(function (f) { return f !== fn; }); };
  try {
    Object.defineProperty(navigator, 'wakeLock', { configurable: true, value: {
      request: function () { screenLocks++; send({ t: 'screen', on: true }); return Promise.resolve(new Sentinel()); },
    } });
  } catch (e) {}

  window.OmniBeamApp = {
    platform: 'android',
    keepOnline: function () { send({ t: 'battery' }); },
    notify: appNotify,
    // app.js says what to do with notification buttons and icon shortcuts; then the app hands over what waited
    onNotif: function (fn) { onNotif = fn; send({ t: 'ready' }); },
    onAction: function (fn) { onAction = fn; send({ t: 'ready' }); },
    // The paired devices, for the home-screen widget: [{ id, name, online, kind }]
    devices: function (list) { send({ t: 'devices', list: list }); },
    // New screenshots go to a paired device (Settings, Apps): ask = it was just turned on, so ask for the photos permission
    screenshots: function (on, ask) { send({ t: 'shots', on: !!on, ask: !!ask }); },
    // This phone's notifications go to a computer (Settings, Apps, 2026-12-11): ask = open Notification access if it
    // isn't on; onPhoneNotifState hears whether it is
    phoneNotifs: function (on, ask) { send({ t: 'pnotifs', on: !!on, ask: !!ask }); },
    onPhoneNotif: function (fn) { onPhoneNotif = fn; send({ t: 'ready' }); },
    onPhoneNotifState: function (fn) { onPnState = fn; if (pnGranted !== null) fn(pnGranted); },
    // A paired computer uses this phone (phone.js, 2026-12-11): one command ({ a: 'state' | 'media' | 'dnd' | 'ring'
    // | 'vol' | 'access' | 'touch' | 'calls' | 'screen-start' | 'screen-stop' | 'tap' | 'swipe' | 'key', ... }),
    // answered by PhoneCtl.java
    phone: function (cmd) {
      return new Promise(function (resolve) {
        var id = ++seq;
        var timer = setTimeout(function () { delete acks['p' + id]; resolve({ ok: false, why: 'timeout' }); }, 10000);
        acks['p' + id] = function (res) { clearTimeout(timer); delete acks['p' + id]; resolve(res); };
        send({ t: 'phone', id: id, cmd: cmd });
      });
    },
    // The screen, while it is shared: pictures (JPEG, base64) and whether it is on
    onScreenFrame: function (fn) { onFrame = fn; },
    onScreenState: function (fn) { onScrState = fn; },
    // A call on this phone (who, ring | talk | end), from Notification access
    onPhoneCall: function (fn) { onCall = fn; send({ t: 'ready' }); }
  };
  window.__omnibeamPoke = function () { if (onNotif || onAction) send({ t: 'ready' }); };
})();
