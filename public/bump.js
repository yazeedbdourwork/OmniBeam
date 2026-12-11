// OmniBeam: bump two phones to pair them and send (2026-12-11, asked for in LocalSend #3637), loaded by app.js
// when first used (⋯ menu, "Bump phones", on phones with a motion sensor).
//   - Both people open "Bump phones" and gently tap their phones together. Each phone feels the knock (the motion
//     sensor) and tells the server; two knocks at the same moment are matched (server.js onBump) and each phone gets a
//     new pairing code and the other phone's name.
//   - Each person says yes ("Bumped with Sara's iPhone. Pair with it?"); then they pair like with a typed code, and
//     the files picked with "Choose files to send" (if any) go to the other phone, which still asks to accept them.
//   - Already paired phones skip the question.
// It uses app.js's helpers ($, t, toast, peers, wsSend, joinCode…) directly.
'use strict';
(function () {
  const STRONG = 14; // m/s² without gravity: a deliberate tap, not walking with the phone
  const JUMP = 12; // m/s² change of the reading with gravity (phones that don't give it without)
  const STYLE = `
.bump-dialog { width: min(420px, 100vw); max-width: 100vw; text-align: center; }
.bump-big { font-size: 64px; line-height: 1; margin: 12px 0; }
.bump-dialog.feel .bump-big { animation: bump-knock .35s ease-out; }
@keyframes bump-knock { 30% { transform: translateX(-10px) rotate(-8deg); } 60% { transform: translateX(8px) rotate(6deg); } }
.bump-state { font-weight: 700; min-height: 1.4em; }
.bump-files { font-size: 13px; }
.bump-ask { display: flex; gap: 8px; justify-content: center; flex-wrap: wrap; margin: 10px 0; }
.bump-dialog .row { justify-content: center; }
`;
  let dlg = null;
  let files = [];
  let listening = false;
  let lastHit = 0;
  let prev = null;
  let waitTimer = 0;
  let pending = null; // { id, name, files, until }
  const esc = (v) => String(v).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

  function dialog() {
    if (dlg) return dlg;
    const s = document.createElement('style');
    s.textContent = STYLE;
    document.head.appendChild(s);
    dlg = document.createElement('dialog');
    dlg.id = 'dlg-bump';
    dlg.className = 'bump-dialog';
    dlg.innerHTML = `<h3>${esc(t('Bump phones'))}</h3>`
      + `<p class="muted small bump-how">${esc(t('Hold your phone firmly and tap it gently against the other phone. The other phone needs this window open too.'))}</p>`
      + '<div class="bump-big" aria-hidden="true">📱🤜📱</div>'
      + '<p class="bump-state" role="status" aria-live="polite"></p>'
      + '<div class="bump-ask" hidden><button type="button" class="btn small" data-act="yes"></button><button type="button" class="btn small ghost" data-act="no"></button></div>'
      + '<p class="muted bump-files"></p>'
      + `<div class="row"><button type="button" class="btn ghost small" data-act="files">${esc(t('Choose files to send'))}</button>`
      + `<button type="button" class="btn ghost small" data-act="close">${esc(t('Close'))}</button></div>`;
    document.body.appendChild(dlg);
    dlg.onclick = (e) => {
      const act = e.target.closest('[data-act]')?.dataset.act;
      if (act === 'close') dlg.close();
      if (act === 'files') pick();
      if (act === 'yes') yes();
      if (act === 'no') no();
    };
    dlg.addEventListener('close', stop);
    return dlg;
  }
  function state(text) { $('.bump-state', dialog()).textContent = text; }
  function paintFiles() {
    const size = files.reduce((s, f) => s + f.size, 0);
    $('.bump-files', dialog()).textContent = files.length
      ? t('After the bump: {files} go to the other phone.', { files: files.length === 1 ? files[0].name : t('{n} files · {size}', { n: files.length, size: formatSize(size) }) })
      : '';
  }
  function pick() {
    const input = document.createElement('input');
    input.type = 'file';
    input.multiple = true;
    input.onchange = () => { files = [...input.files]; paintFiles(); };
    input.click();
  }

  // Opened from a tap (the ⋯ menu): iPhones only give the motion sensor after asking, and only from a tap
  async function open(list) {
    files = Array.isArray(list) ? list : [];
    const d = dialog();
    $('.bump-ask', d).hidden = true;
    paintFiles();
    state('');
    if (!d.open) d.showModal();
    if (!window.DeviceMotionEvent) return state(t('This phone has no motion sensor OmniBeam can use. Pair with a code or QR code instead.'));
    if (typeof DeviceMotionEvent.requestPermission === 'function') {
      const ok = await DeviceMotionEvent.requestPermission().catch(() => 'denied');
      if (ok !== 'granted') return state(t('Allow Motion & Orientation access for OmniBeam to bump phones.'));
    }
    if (!listening) { addEventListener('devicemotion', onMotion); listening = true; }
    prev = null;
    state(t('Ready. Bump the phones together.'));
    wsSend({ type: 'stat', kind: 'bump' });
  }
  function stop() {
    if (listening) removeEventListener('devicemotion', onMotion);
    listening = false;
    clearTimeout(waitTimer);
  }
  function onMotion(e) {
    const a = e.acceleration;
    let strength = 0;
    if (a && a.x != null) strength = Math.hypot(a.x || 0, a.y || 0, a.z || 0);
    else {
      const g = e.accelerationIncludingGravity;
      if (!g || g.x == null) return;
      const m = Math.hypot(g.x || 0, g.y || 0, g.z || 0);
      strength = prev == null ? 0 : Math.abs(m - prev) * (STRONG / JUMP);
      prev = m;
    }
    if (strength >= STRONG) hit();
  }
  // A knock: told to the server, which looks for another phone that knocked at the same moment
  function hit() {
    const now = Date.now();
    if (now - lastHit < 1500 || !dlg?.open || !$('.bump-ask', dlg).hidden) return;
    lastHit = now;
    navigator.vibrate?.(40);
    dlg.classList.remove('feel');
    void dlg.offsetWidth;
    dlg.classList.add('feel');
    state(t('Looking for the other phone…'));
    wsSend({ type: 'bump' });
    clearTimeout(waitTimer);
    waitTimer = setTimeout(() => { if (dlg?.open && $('.bump-ask', dlg).hidden) state(t('No other phone bumped at the same moment. Try again.')); }, 2500);
  }

  // The server found the other phone: { code, id, name, first }
  function matched(msg) {
    clearTimeout(waitTimer);
    if (!dlg?.open || typeof msg.code !== 'string' || !/^\d{6}$/.test(msg.code)) return;
    const name = String(msg.name || t('Another device')).slice(0, 60);
    const known = peers.get(msg.id);
    pending = { id: String(msg.id || ''), name, code: msg.code, first: !!msg.first, files: files.slice(), until: Date.now() + 30000 };
    navigator.vibrate?.([30, 60, 30]);
    if (known?.pairSecret) return done(known);
    state(t('Bumped with {name}. Pair with it?', { name }));
    const ask = $('.bump-ask', dlg);
    $('[data-act=yes]', ask).textContent = files.length ? t('Pair and send') : t('Pair');
    $('[data-act=no]', ask).textContent = t('Not this one');
    ask.hidden = false;
  }
  function yes() {
    $('.bump-ask', dlg).hidden = true;
    if (!pending || pending.until < Date.now()) return state(t('That took too long. Bump again.'));
    state(t('Pairing with {name}…', { name: pending.name }));
    joinCode(pending.code, !pending.first);
    const p = pending;
    const check = setInterval(() => {
      if (pending !== p) return clearInterval(check);
      const peer = peers.get(p.id);
      if (peer?.pairSecret) { clearInterval(check); done(peer); }
      else if (Date.now() > p.until) { clearInterval(check); pending = null; wsSend({ type: 'leave-code' }); state(t('{name} didn\'t say yes. Bump again.', { name: p.name })); }
    }, 300);
  }
  function no() {
    $('.bump-ask', dlg).hidden = true;
    pending = null;
    state(t('Ready. Bump the phones together.'));
  }
  // Paired: the files go (the other phone still asks to accept them)
  function done(peer) {
    const p = pending;
    pending = null;
    $('.bump-ask', dlg).hidden = true;
    if (p?.files.length) {
      state(t('Sending to {name}…', { name: peer.info.name }));
      peer.sendFiles(p.files);
      files = [];
      paintFiles();
      setTimeout(() => { if (dlg?.open) dlg.close(); }, 1200);
    } else state(t('Paired with {name}. Tap its card to send files.', { name: peer.info.name }));
  }

  window.Bump = { open, matched, hit, active: () => !!dlg?.open };
})();
