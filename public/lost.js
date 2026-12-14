// OmniBeam: find my lost phone (2026-12-13). Loaded by app.js when first used (⋯ menu "Find my phone", More… on a
// paired phone's card, or a paired device asking this phone).
//  - On a computer (or another phone): the paired phones, with the last place each one told (a small OpenStreetMap
//    map, when and how exactly, its battery) and, when it is online: "Locate it now" and "Ring it and show a message"
//    ("This phone is lost. Please call 079…"). The last places are kept on this device (omnibeam-lastplace).
//  - On the phone: a paired device's ring shows the message over the whole screen with a loud alarm until someone
//    taps "Found it" (the Android app also shows it over the lock screen, LostPhone.java). Its place is told only if
//    "Let my paired devices find this phone" is on (Settings, Privacy; asks for the location once); then it also
//    tells its place now and then by itself (when it comes online, at most every 20 minutes), so the last place is
//    known even when it is offline later. Only paired devices can ask. Nothing goes through the server but the
//    usual encrypted messages between the devices.
// It uses app.js's helpers ($, t, toast, escapeHtml, peers, loadPaired, wsSend, notify, IN_APP…) directly.
'use strict';
(function () {
  const PLACES_KEY = 'omnibeam-lastplace';
  const ON_KEY = 'omnibeam-findme';
  const SHARED_KEY = 'omnibeam-findme-at';
  const STYLE = `
.lost-dialog { width: min(560px, 100vw); max-width: 100vw; max-height: 100dvh; }
@media (max-width: 600px) { .lost-dialog { width: 100vw; margin: 0; border-radius: 0; height: 100dvh; } }
.lost-dialog .row { flex-wrap: wrap; }
.lost-list { list-style: none; padding: 0; margin: 8px 0; display: flex; flex-direction: column; gap: 10px; }
.lost-list > li { padding: 10px 12px; border-radius: 14px; background: rgba(127,127,127,.1); display: flex; flex-direction: column; gap: 8px; }
.lost-name { font-weight: 700; }
.lost-btns { display: flex; gap: 6px; flex-wrap: wrap; }
.lost-msg { width: 100%; box-sizing: border-box; padding: 9px 11px; border-radius: 12px; border: 1px solid rgba(127,127,127,.35); background: transparent; color: inherit; font: inherit; }
.lost-map { position: relative; height: 180px; border-radius: 12px; overflow: hidden; background: #dfe3ea; cursor: pointer; }
.lost-map img { position: absolute; width: 256px; height: 256px; max-width: none; }
.lost-pin { position: absolute; left: 50%; top: 50%; width: 18px; height: 18px; margin: -9px 0 0 -9px; border-radius: 50%; background: #e5484d; border: 3px solid #fff; box-shadow: 0 1px 6px rgba(0,0,0,.4); }
.lost-acc { position: absolute; left: 50%; top: 50%; border-radius: 50%; background: rgba(229,72,77,.15); border: 1px solid rgba(229,72,77,.5); transform: translate(-50%, -50%); }
.lost-attr { position: absolute; right: 4px; bottom: 2px; font-size: 10px; background: rgba(255,255,255,.75); color: #333; padding: 0 4px; border-radius: 4px; }
.lost-screen { position: fixed; left: 0; top: 0; right: 0; bottom: 0; z-index: 2147483000; background: #b3261e; color: #fff; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 22px; padding: 24px; text-align: center; }
.lost-screen h2 { font-size: 30px; margin: 0; }
.lost-screen p { font-size: 22px; margin: 0; max-width: 640px; white-space: pre-wrap; unicode-bidi: plaintext; overflow-wrap: anywhere; }
.lost-screen button { font: 700 20px/1 inherit; padding: 16px 28px; border-radius: 999px; border: 0; background: #fff; color: #b3261e; cursor: pointer; }
`;
  let styled = false;
  const style = () => {
    if (styled) return;
    styled = true;
    const st = document.createElement('style');
    st.textContent = STYLE;
    document.head.appendChild(st);
  };
  const esc = (s) => escapeHtml(String(s));
  // Sent once the link to that device is up (it may still be connecting)
  const tx = (peer, o) => peer.connect().then(() => peer.sendJson(o)).catch(() => {});
  const keyOf = (secret) => String(secret || '').slice(0, 16);
  const places = () => { try { return JSON.parse(localStorage.getItem(PLACES_KEY)) || {}; } catch { return {}; } };
  const isOn = () => { try { return localStorage.getItem(ON_KEY) === '1'; } catch { return false; } };
  const phoneOf = (p) => deviceType(p.info?.device || p.device) === 'mobile';
  const when = (at) => new Date(at).toLocaleString([], { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
  // Google Maps (2026-12-14, Yazeed): opens the Google Maps app on phones that have it, else maps.google.com
  const mapsUrl = (lat, lon) => `https://www.google.com/maps/search/?api=1&query=${lat.toFixed(6)},${lon.toFixed(6)}`;

  // ---- The phone: where it is ----
  function battery() { return navigator.getBattery ? navigator.getBattery().then((b) => Math.round(b.level * 100), () => null) : Promise.resolve(null); }
  async function place(ask) {
    // The Android app: its own location (works with the screen off too)
    if (IN_APP && window.OmniBeamNative && window.OmniBeamApp?.where) {
      const r = await window.OmniBeamApp.where().catch(() => null);
      if (r && r.ok) return { lat: r.lat, lon: r.lon, acc: r.acc, at: r.at || Date.now() };
    }
    if (!navigator.geolocation) return null;
    if (!ask && navigator.permissions?.query) {
      const p = await navigator.permissions.query({ name: 'geolocation' }).catch(() => null);
      if (p && p.state !== 'granted') return null;
    }
    // The real place (2026-12-14): the first answer is often a rough one from Wi-Fi or the mobile network, so it
    // keeps listening to the GPS for up to 15 s and tells the most exact one (done at once when within 20 m)
    return new Promise((resolve) => {
      let best = null;
      let id = null;
      let over = false;
      const end = () => {
        if (over) return;
        over = true;
        clearTimeout(timer);
        if (id != null) try { navigator.geolocation.clearWatch(id); } catch {}
        resolve(best);
      };
      const timer = setTimeout(end, 15000);
      try {
        id = navigator.geolocation.watchPosition((pos) => {
          const p = { lat: pos.coords.latitude, lon: pos.coords.longitude, acc: pos.coords.accuracy, at: pos.timestamp || Date.now() };
          if (!best || !(p.acc >= best.acc)) best = p;
          if (best.acc <= 20) end();
        }, () => end(), { enableHighAccuracy: true, timeout: 15000, maximumAge: 0 });
      } catch { end(); }
    });
  }
  async function tell(peer, asking = false) {
    if (!isOn() || !peer.pairSecret) return tx(peer, { t: 'lost-at', off: 1 });
    const p = await place(asking);
    if (!p) return tx(peer, { t: 'lost-at', none: 1 });
    tx(peer, { t: 'lost-at', lat: p.lat, lon: p.lon, acc: p.acc, at: p.at, batt: await battery() });
    try { localStorage.setItem(SHARED_KEY, String(Date.now())); } catch {}
    refine(peer, p.acc, 0);
  }
  // A rough place (2026-12-14: ±400 m on an Honor, indoors the GPS needs longer than 15 s for its first fix): told
  // at once, then it keeps trying twice more and tells each more exact place, so the map gets better by itself
  let refining = 0;
  function refine(peer, acc, n) {
    if (!(acc > 30) || n >= 2 || (n === 0 && refining > Date.now())) return;
    refining = Date.now() + 40000;
    setTimeout(async () => {
      if (peers.get(peer.info.id) !== peer || !isOn()) return;
      const p = await place(true);
      if (p && p.acc < acc * 0.8) tx(peer, { t: 'lost-at', lat: p.lat, lon: p.lon, acc: p.acc, at: p.at, batt: await battery() });
      refine(peer, p && p.acc < acc ? p.acc : acc, n + 1);
    }, 500);
  }
  // The phone came online with a paired device here: tells its place by itself, at most every 20 minutes
  function hello(peer) {
    if (!isOn() || !peer.pairSecret || !isPhone) return;
    let last = 0;
    try { last = Number(localStorage.getItem(SHARED_KEY)) || 0; } catch {}
    if (Date.now() - last < 20 * 60000 && !peer.lostAsked) return;
    peer.lostAsked = true;
    setTimeout(() => { if (peers.get(peer.info.id) === peer) tell(peer).catch(() => {}); }, 3000);
  }
  function setOn(on) {
    try { localStorage.setItem(ON_KEY, on ? '1' : '0'); } catch {}
    if (on) {
      place(true).then((p) => {
        if (!p) toast(t('Allow the location for OmniBeam so your paired devices can find this phone.'), 6000);
        else { toast(t('Your paired devices can now find this phone.')); for (const peer of peers.values()) if (peer.pairSecret) tell(peer).catch(() => {}); }
      });
    }
  }

  // ---- The phone: the alarm and the message over the whole screen ----
  let alarm = null;
  function ring(peer, text) {
    style();
    stopRing();
    const box = document.createElement('div');
    box.className = 'lost-screen';
    box.setAttribute('role', 'alertdialog');
    box.setAttribute('aria-labelledby', 'lost-h');
    box.innerHTML = `<h2 id="lost-h">${esc(t('This phone is lost'))}</h2><p></p><button type="button">${esc(t('Found it: stop'))}</button>`;
    $('p', box).textContent = text || t('Please give it back to its owner.');
    document.body.appendChild(box);
    $('button', box).onclick = () => { stopRing(); tx(peer, { t: 'lost-found' }); };
    $('button', box).focus();
    // A loud two-tone alarm (Web Audio), for up to 2 minutes. The Android app rings with the phone's own alarm instead.
    const native = IN_APP && !!window.OmniBeamApp?.lost;
    let ctx = null;
    let osc = null;
    let gain = null;
    if (!native) try {
      unlockAudio();
      ctx = audioCtx && audioCtx.state === 'running' ? audioCtx : new (window.AudioContext || window.webkitAudioContext)();
      ctx.resume?.();
      gain = ctx.createGain();
      gain.gain.value = 0.9;
      gain.connect(ctx.destination);
      osc = ctx.createOscillator();
      osc.type = 'square';
      osc.connect(gain);
      const t0 = ctx.currentTime;
      for (let i = 0; i < 240; i++) osc.frequency.setValueAtTime(i % 2 ? 880 : 1320, t0 + i * 0.5);
      osc.start();
      osc.stop(t0 + 120);
    } catch {}
    try { navigator.vibrate?.([800, 300, 800, 300, 800, 300, 800, 300, 800]); } catch {}
    const timer = setTimeout(stopRing, 120000);
    alarm = { box, ctx, osc, gain, timer, peer };
    if (IN_APP && window.OmniBeamApp?.lost) window.OmniBeamApp.lost({ text: text || '', from: peer.info.name }).catch(() => {});
    notify(t('This phone is lost'), text || t('Please give it back to its owner.'), { always: true });
    tx(peer, { t: 'lost-ringing', sound: native || (!!ctx && ctx.state === 'running') });
  }
  function stopRing() {
    if (!alarm) return;
    clearTimeout(alarm.timer);
    try { alarm.osc?.stop(); } catch {}
    try { alarm.gain?.disconnect(); } catch {}
    // Only an audio context made here is closed: app.js's own one stays for chimes and Ring device
    try { if (alarm.ctx && alarm.ctx !== audioCtx) alarm.ctx.close(); } catch {}
    alarm.box.remove();
    alarm = null;
    try { navigator.vibrate?.(0); } catch {}
    if (IN_APP && window.OmniBeamApp?.lost) window.OmniBeamApp.lost({ stop: true }).catch(() => {});
  }

  // ---- Messages between the devices ----
  function onMsg(peer, msg) {
    if (!peer.pairSecret) return; // paired devices only
    if (msg.t === 'lost') {
      // Asked by a paired device: the location may be asked for (iPhone Safari forgets the answer after a while)
      if (msg.a === 'where') tell(peer, true).catch(() => tx(peer, { t: 'lost-at', none: 1 }));
      else if (msg.a === 'ring') { ring(peer, typeof msg.text === 'string' ? msg.text.slice(0, 300) : ''); tell(peer, true).catch(() => {}); }
      else if (msg.a === 'stop') stopRing();
    } else if (msg.t === 'lost-at') {
      done(peer);
      if (msg.off) return say(peer, t('{name} has "Let my paired devices find this phone" turned off, so it doesn\'t tell its place.', { name: peer.info.name }));
      if (msg.none) return say(peer, t('{name} could not find its place right now (location off or not allowed).', { name: peer.info.name }));
      const lat = Number(msg.lat), lon = Number(msg.lon);
      if (!(Math.abs(lat) <= 90 && Math.abs(lon) <= 180)) return;
      const all = places();
      all[keyOf(peer.pairSecret)] = { lat, lon, acc: Math.min(1e5, Math.max(0, Number(msg.acc) || 0)), at: Math.min(Date.now(), Number(msg.at) || Date.now()), batt: Number.isFinite(msg.batt) ? msg.batt : null, name: peer.info.name };
      try { localStorage.setItem(PLACES_KEY, JSON.stringify(all)); } catch {}
      if (dlg?.open) render();
    } else if (msg.t === 'lost-ringing') {
      toast(msg.sound ? t('{name} is ringing and shows your message', { name: peer.info.name }) : t('{name} shows your message (its sound may be blocked)', { name: peer.info.name }), 5000);
    } else if (msg.t === 'lost-found') {
      toast(t('{name} was found and stopped ringing', { name: peer.info.name }), 6000);
      notify(t('{name} was found and stopped ringing', { name: peer.info.name }), '');
    }
  }
  const notes = new Map();
  const waits = new Map();
  // "Asking…" until the phone answers; no answer in 30 s (OmniBeam closed there, Safari in the background, the
  // phone locked) says so instead of "Asking…" for ever
  function ask(peer, send = true) {
    const k = keyOf(peer.pairSecret);
    notes.set(k, t('Asking…'));
    clearTimeout(waits.get(k));
    waits.set(k, setTimeout(() => {
      waits.delete(k);
      if (notes.get(k) !== t('Asking…')) return;
      notes.set(k, t('No answer from {name}. Open OmniBeam on it and try again.', { name: peer.info.name }));
      if (dlg?.open) render();
    }, 30000));
    if (dlg?.open) render();
    if (send) tx(peer, { t: 'lost', a: 'where' });
  }
  function done(peer) {
    const k = keyOf(peer.pairSecret);
    clearTimeout(waits.get(k));
    waits.delete(k);
    notes.delete(k);
  }
  function say(peer, text) { notes.set(keyOf(peer.pairSecret), text); if (dlg?.open) render(); else toast(text, 6000); }

  // ---- The window on the other device ----
  let dlg = null;
  function mapBox(lat, lon, acc) {
    const Z = 16;
    const n = 2 ** Z;
    const x = ((lon + 180) / 360) * n * 256;
    const r = (lat * Math.PI) / 180;
    const y = ((1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2) * n * 256;
    const box = document.createElement('div');
    box.className = 'lost-map';
    for (let tx = Math.floor((x - 300) / 256); tx <= Math.floor((x + 300) / 256); tx++) {
      for (let ty = Math.floor((y - 100) / 256); ty <= Math.floor((y + 100) / 256); ty++) {
        if (ty < 0 || ty >= n) continue;
        const img = document.createElement('img');
        img.alt = '';
        img.decoding = 'async';
        img.src = `https://tile.openstreetmap.org/${Z}/${((tx % n) + n) % n}/${ty}.png`;
        img.style.left = `calc(50% + ${Math.round(tx * 256 - x)}px)`;
        img.style.top = `calc(50% + ${Math.round(ty * 256 - y)}px)`;
        img.onerror = () => img.remove();
        box.appendChild(img);
      }
    }
    // How exact: metres to pixels at this zoom and latitude
    const mpp = (156543.03392 * Math.cos(r)) / n;
    const d = Math.min(400, Math.max(0, (2 * (acc || 0)) / mpp));
    if (d > 20) box.insertAdjacentHTML('beforeend', `<span class="lost-acc" style="width:${Math.round(d)}px;height:${Math.round(d)}px"></span>`);
    box.insertAdjacentHTML('beforeend', '<span class="lost-pin" aria-hidden="true"></span><span class="lost-attr">© OpenStreetMap</span>');
    box.setAttribute('role', 'link');
    box.setAttribute('aria-label', t('Open in Maps'));
    box.tabIndex = 0;
    box.onclick = () => window.open(mapsUrl(lat, lon), '_blank', 'noopener');
    return box;
  }
  function render() {
    const list = $('.lost-list', dlg);
    list.textContent = '';
    const here = new Map([...peers.values()].filter((p) => p.pairSecret).map((p) => [keyOf(p.pairSecret), p]));
    const all = places();
    const phones = loadPaired().filter((p) => phoneOf(p) || all[keyOf(p.secret)] || (here.get(keyOf(p.secret)) && phoneOf(here.get(keyOf(p.secret)))));
    $('.lost-none', dlg).hidden = phones.length > 0;
    for (const p of phones) {
      const k = keyOf(p.secret);
      const peer = here.get(k);
      const pl = all[k];
      const li = document.createElement('li');
      li.innerHTML = '<span class="lost-name"></span><span class="small lost-what"></span>';
      $('.lost-name', li).textContent = `${peer ? '🟢' : '⚪'} ${peer ? peer.info.name : p.name}`;
      const what = $('.lost-what', li);
      what.textContent = pl ? `${t('Last place: {time}', { time: when(pl.at) })}${pl.acc ? ` · ±${Math.round(pl.acc)} m` : ''}${pl.batt != null ? ` · 🔋 ${pl.batt}%` : ''}`
        : t('No place known yet.');
      if (notes.has(k)) what.textContent += ' · ' + notes.get(k);
      if (pl) {
        li.appendChild(mapBox(pl.lat, pl.lon, pl.acc));
        const gm = document.createElement('a');
        gm.className = 'btn small ghost';
        gm.href = mapsUrl(pl.lat, pl.lon);
        gm.target = '_blank';
        gm.rel = 'noopener';
        gm.textContent = t('Open in Maps');
        li.appendChild(gm);
      }
      if (peer) {
        const msg = document.createElement('input');
        msg.type = 'text';
        msg.className = 'lost-msg';
        msg.maxLength = 300;
        msg.placeholder = t('Message on its screen, like: Please call 079 123 4567');
        msg.setAttribute('aria-label', t('Message on its screen'));
        try { msg.value = localStorage.getItem('omnibeam-lost-text') || ''; } catch {}
        // Kept as it is typed: an answer from the phone draws this list again
        msg.oninput = () => { try { localStorage.setItem('omnibeam-lost-text', msg.value); } catch {} };
        const btns = document.createElement('span');
        btns.className = 'lost-btns';
        const add = (label, fn, ghost) => {
          const b = document.createElement('button');
          b.type = 'button';
          b.className = `btn small${ghost ? ' ghost' : ''}`;
          b.textContent = label;
          b.onclick = fn;
          btns.appendChild(b);
        };
        add(t('Locate it now'), () => { ask(peer); wsSend({ type: 'stat', kind: 'lostphone' }); });
        add(t('Ring it and show the message'), () => {
          try { localStorage.setItem('omnibeam-lost-text', msg.value.trim()); } catch {}
          tx(peer, { t: 'lost', a: 'ring', text: msg.value.trim().slice(0, 300) });
          ask(peer, false); // a ringing phone tells its place too
          wsSend({ type: 'stat', kind: 'lostphone' });
        }, true);
        add(t('Stop ringing'), () => tx(peer, { t: 'lost', a: 'stop' }), true);
        li.append(msg, btns);
      } else {
        const off = document.createElement('span');
        off.className = 'muted small';
        off.textContent = t('Offline now. When it comes online, open this window again to ring it or see where it is.');
        li.appendChild(off);
      }
      list.appendChild(li);
    }
  }
  function open(peer = null) {
    style();
    if (!dlg) {
      dlg = document.createElement('dialog');
      dlg.id = 'dlg-lost';
      dlg.className = 'lost-dialog';
      dlg.setAttribute('aria-labelledby', 'lost-title');
      dlg.innerHTML = `<h3 id="lost-title">${esc(t('Find my phone'))}</h3>
        <p class="muted small">${esc(t('Your paired phones, with the last place each one told. When one is online, ring it loudly and show a message on its screen. To be found, a phone needs "Let my paired devices find this phone" on (Settings, Privacy), best with the OmniBeam Android app.'))}</p>
        <p class="muted small lost-none">${esc(t('No paired phones yet. Pair your phone first (Pair button).'))}</p>
        <ul class="lost-list"></ul>
        <div class="row"><button type="button" class="btn ghost" data-act="close">${esc(t('Close'))}</button></div>`;
      document.body.appendChild(dlg);
      dlg.addEventListener('click', (e) => { if (e.target.closest('[data-act=close]')) dlg.close(); });
      window.addEventListener('omnibeam-peer-left', () => { if (dlg.open) render(); });
    }
    render();
    if (!dlg.open) dlg.showModal();
    // Online phones are asked where they are as the window opens
    for (const p of peers.values()) if (p.pairSecret && phoneOf(p) && (!peer || p === peer)) ask(p);
  }
  // "Found it" tapped on the Android app's own screen (LostPhone.java, over the lock screen)
  window.addEventListener('omnibeam-lost-found', () => {
    const peer = alarm?.peer;
    stopRing();
    if (peer && peers.get(peer.info.id) === peer) tx(peer, { t: 'lost-found' });
  });
  window.Lost = { open, onMsg, hello, setOn, isOn, ring, stopRing, place };
})();
