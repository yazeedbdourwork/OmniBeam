// OmniBeam: Record my screen (⋯ menu → Record my screen, 2026-12-01). Loaded by app.js when first used.
// Records the screen, a window or a browser tab (the browser asks which), with the computer's sound where the
// browser gives it and the microphone if wanted, into a video file made in this browser (MediaRecorder: MP4 where
// the browser can, otherwise WebM). Stop from the window here, or with the browser's own "Stop sharing". Then the
// video plays here and can be sent to a device that is here or saved. Nothing goes to the server.
// Computers only: phone browsers can't record their screen. Up to MAX_MIN minutes.
// 2026-12-13, video messages: "Add my face" puts the camera in a round bubble in a corner of the video (drawn into a
// canvas with the screen, timed by a small worker so it keeps going while another window is in front); phones record
// the camera alone ("Video message" in the ⋯ menu). "Send as a link" makes a share link of it (drop.js) that works for
// 7 days, plays at the top of its page and takes comments; the link is deleted from the server after that.
// It uses app.js's helpers ($, t, toast, peers, formatDuration, formatSize, escapeHtml…) directly.
'use strict';
(function () {
  const MAX_MIN = 30;
  const STYLE = `
.record-dialog { width: min(560px, 100vw); max-width: 100vw; max-height: 100dvh; }
@media (max-width: 600px) { .record-dialog { width: 100vw; margin: 0; border-radius: 0; height: 100dvh; } }
.rec-checks { display: flex; flex-direction: column; gap: 6px; margin: 8px 0; }
.rec-checks label { display: flex; align-items: center; gap: 8px; cursor: pointer; }
.rec-checks label[hidden], .rec-preview[hidden] { display: none; }
.rec-preview { max-height: 30vh; }
.rec-checks input { width: 18px; height: 18px; accent-color: var(--accent, #5248e8); }
.rec-live { display: flex; align-items: center; justify-content: center; gap: 10px; margin: 18px 0; font-size: 22px; font-weight: 700; font-variant-numeric: tabular-nums; }
.rec-live[hidden], .rec-done[hidden], .rec-start[hidden] { display: none; }
.rec-dot { width: 14px; height: 14px; border-radius: 50%; background: #e5484d; animation: rec-blink 1s steps(2) infinite; }
@keyframes rec-blink { 50% { opacity: .2; } }
@media (prefers-reduced-motion: reduce) { .rec-dot { animation: none; } }
.rec-video { display: block; width: 100%; max-height: 46vh; border-radius: 12px; background: #000; margin: 6px 0; }
.rec-send { display: flex; gap: 8px; flex-wrap: wrap; align-items: center; margin-top: 8px; }
.rec-send select { flex: 1 1 160px; padding: 9px 10px; border-radius: 12px; border: 1px solid rgba(127,127,127,.35); background: transparent; color: inherit; font: inherit; }
.record-dialog .row { flex-wrap: wrap; }
`;
  let dlg = null;
  let rec = null;   // { mr, streams, chunks, started, timer, mime }
  let file = null;  // the finished video (File)
  let target = null;
  const esc = (s) => escapeHtml(String(s));
  const can = () => !!(navigator.mediaDevices?.getDisplayMedia && window.MediaRecorder);
  // Phones and tablets: a video message from the camera (no screen)
  const camOnly = () => !navigator.mediaDevices?.getDisplayMedia || /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent);
  const canMsg = () => !!(window.MediaRecorder && navigator.mediaDevices?.getUserMedia);
  let vmsg = false; // opened as "Video message"
  // Draws the screen and the face bubble into one canvas, about 30 times a second
  function composite(screen, cam) {
    const sv = Object.assign(document.createElement('video'), { muted: true, playsInline: true, srcObject: screen });
    const cv = Object.assign(document.createElement('video'), { muted: true, playsInline: true, srcObject: cam });
    sv.play().catch(() => {});
    cv.play().catch(() => {});
    const set = screen.getVideoTracks()[0].getSettings();
    const scale = Math.min(1, 1920 / (set.width || 1920));
    const c = document.createElement('canvas');
    c.width = Math.round((set.width || 1920) * scale / 2) * 2;
    c.height = Math.round((set.height || 1080) * scale / 2) * 2;
    const g = c.getContext('2d');
    // A worker's timer keeps ticking when this tab is in the background (the page's own timers slow down there)
    const worker = new Worker(URL.createObjectURL(new Blob(['setInterval(() => postMessage(0), 33)'], { type: 'text/javascript' })));
    const draw = () => {
      if (sv.videoWidth) {
        if (sv.videoWidth / sv.videoHeight !== c.width / c.height) { c.width = Math.round(sv.videoWidth * Math.min(1, 1920 / sv.videoWidth) / 2) * 2; c.height = Math.round(sv.videoHeight * Math.min(1, 1920 / sv.videoWidth) / 2) * 2; }
        g.drawImage(sv, 0, 0, c.width, c.height);
      }
      if (cv.videoWidth) {
        const d = Math.round(Math.min(c.width, c.height) * 0.26), m = Math.round(d * 0.12);
        const x = m, y = c.height - d - m;
        const side = Math.min(cv.videoWidth, cv.videoHeight);
        g.save();
        g.beginPath();
        g.arc(x + d / 2, y + d / 2, d / 2, 0, Math.PI * 2);
        g.closePath();
        g.clip();
        // The camera like a mirror, as people expect to see themselves
        g.translate(x + d, y);
        g.scale(-1, 1);
        g.drawImage(cv, (cv.videoWidth - side) / 2, (cv.videoHeight - side) / 2, side, side, 0, 0, d, d);
        g.restore();
        g.lineWidth = Math.max(3, d / 40);
        g.strokeStyle = 'rgba(255,255,255,.9)';
        g.beginPath();
        g.arc(x + d / 2, y + d / 2, d / 2, 0, Math.PI * 2);
        g.stroke();
      }
    };
    worker.onmessage = draw;
    draw();
    const out = c.captureStream(30);
    return { stream: out, stop() { worker.terminate(); sv.srcObject = cv.srcObject = null; out.getTracks().forEach((tr) => tr.stop()); } };
  }
  // MP4 plays everywhere (iPhone too); WebM where MP4 can't be written
  function pickMime() {
    for (const m of ['video/mp4;codecs=avc1,mp4a', 'video/mp4', 'video/webm;codecs=vp9,opus', 'video/webm;codecs=vp8,opus', 'video/webm']) {
      try { if (MediaRecorder.isTypeSupported(m)) return m; } catch {}
    }
    return '';
  }
  function clock() {
    if (!rec) return;
    const s = Math.floor((Date.now() - rec.started) / 1000);
    $('.rec-time', dlg).textContent = `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
    if (s >= MAX_MIN * 60) stop();
  }
  function show(state) {
    $('.rec-start', dlg).hidden = state !== 'start';
    $('.rec-live', dlg).hidden = state !== 'live';
    $('[data-act=stop]', dlg).hidden = state !== 'live';
    $('.rec-done', dlg).hidden = state !== 'done';
  }
  function paintSend() {
    const sel = $('.rec-send select', dlg);
    const list = [...peers.values()];
    if (target && peers.get(target.info.id) !== target) target = null;
    const old = sel.value;
    sel.replaceChildren(...list.map((p) => Object.assign(document.createElement('option'), { value: p.info.id, textContent: p.info.name })));
    if (!list.length) sel.append(Object.assign(document.createElement('option'), { value: '', textContent: t('No device here yet') }));
    sel.value = target ? target.info.id : list.some((p) => p.info.id === old) ? old : (list[0]?.info.id || '');
    $('[data-act=send]', dlg).disabled = !list.length;
  }
  async function start() {
    if (rec) return;
    const only = camOnly();
    if (only ? !canMsg() : !can()) return toast(t('This browser can\'t record the screen. Try Chrome, Edge or Firefox on a computer.'));
    const withMic = only || $('#rec-mic', dlg).checked;
    const withCam = only || $('#rec-cam', dlg).checked;
    let screen = null, mic = null, cam = null, mix = null;
    if (only) {
      // A phone: the front camera and the microphone, in one go
      try {
        cam = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'user', width: { ideal: 1280 }, height: { ideal: 720 } }, audio: { echoCancellation: true, noiseSuppression: true } });
      } catch (err) {
        return toast(t('Could not use the camera. Allow the camera for this site and try again.'));
      }
      mic = cam;
    } else {
      try {
        screen = await navigator.mediaDevices.getDisplayMedia({ video: { frameRate: { ideal: 30, max: 30 } }, audio: true });
      } catch (err) {
        if (err?.name !== 'NotAllowedError' && err?.name !== 'AbortError') toast(t('Could not start recording.'));
        return;
      }
      if (withCam) {
        try { cam = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'user', width: { ideal: 640 }, height: { ideal: 480 } } }); } catch { toast(t('No camera: recording without your face.')); }
      }
      if (withMic) {
        try { mic = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } }); } catch { toast(t('No microphone: recording without your voice.')); }
      }
      if (cam) {
        try { mix = composite(screen, cam); } catch { mix = null; }
      }
    }
    // The computer's sound and the microphone go into one sound track
    const tracks = only ? [...cam.getVideoTracks()] : mix ? [...mix.stream.getVideoTracks()] : [...screen.getVideoTracks()];
    const sounds = (only ? [mic] : [screen, mic]).filter((s) => s && s.getAudioTracks().length);
    let mixCtx = null;
    if (sounds.length === 1) tracks.push(sounds[0].getAudioTracks()[0]);
    else if (sounds.length > 1) {
      mixCtx = new AudioContext();
      const dest = mixCtx.createMediaStreamDestination();
      for (const s of sounds) mixCtx.createMediaStreamSource(s).connect(dest);
      tracks.push(dest.stream.getAudioTracks()[0]);
    }
    const mime = pickMime();
    let mr;
    try {
      mr = new MediaRecorder(new MediaStream(tracks), { ...(mime ? { mimeType: mime } : {}), videoBitsPerSecond: 4e6 });
    } catch {
      for (const s of [screen, mic, cam]) s?.getTracks().forEach((tr) => tr.stop());
      mix?.stop();
      return toast(t('Could not start recording.'));
    }
    rec = { mr, streams: [screen, mic, cam], mix, mixCtx, face: !!cam, chunks: [], started: Date.now(), mime: mr.mimeType || mime || 'video/webm' };
    mr.ondataavailable = (e) => { if (e.data?.size) rec?.chunks.push(e.data); };
    mr.onstop = finish;
    // The browser's own "Stop sharing" button ends the recording too
    (screen || cam).getVideoTracks()[0].addEventListener('ended', stop);
    // What is recorded, small, in the window (a phone sees itself)
    const live = $('.rec-preview', dlg);
    live.srcObject = only ? cam : mix ? mix.stream : null;
    live.hidden = !live.srcObject;
    if (live.srcObject) live.play().catch(() => {});
    mr.start(1000);
    rec.timer = setInterval(clock, 500);
    clock();
    show('live');
    wsSend({ type: 'stat', kind: 'record' });
  }
  function stop() {
    if (!rec || rec.mr.state === 'inactive') return;
    try { rec.mr.stop(); } catch { finish(); }
  }
  function finish() {
    if (!rec) return;
    const r = rec;
    rec = null;
    clearInterval(r.timer);
    for (const s of r.streams) s?.getTracks().forEach((tr) => tr.stop());
    r.mix?.stop();
    try { r.mixCtx?.close(); } catch {}
    const live = $('.rec-preview', dlg);
    live.srcObject = null;
    live.hidden = true;
    const type = r.mime.split(';')[0];
    const blob = new Blob(r.chunks, { type });
    if (!blob.size) { show('start'); return toast(t('Could not start recording.')); }
    const d = new Date();
    const pad = (n) => String(n).padStart(2, '0');
    file = new File([blob], `${r.face ? 'Video message' : 'Screen'} ${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}.${pad(d.getMinutes())}.${type === 'video/mp4' ? 'mp4' : 'webm'}`, { type });
    const v = $('.rec-video', dlg);
    if (v.src) URL.revokeObjectURL(v.src);
    v.src = URL.createObjectURL(file);
    $('.rec-info', dlg).textContent = `${file.name} · ${formatSize(file.size)} · ${formatDuration((Date.now() - r.started) / 1000)}`;
    paintSend();
    show('done');
    $('[data-act=vlink]', dlg).hidden = !window.OmniLink?.available();
    if (!dlg.open) dlg.showModal();
  }
  function dialog() {
    if (dlg) return dlg;
    const st = document.createElement('style');
    st.textContent = STYLE;
    document.head.appendChild(st);
    dlg = document.createElement('dialog');
    dlg.id = 'dlg-record';
    dlg.className = 'record-dialog';
    dlg.setAttribute('aria-labelledby', 'rec-title');
    dlg.innerHTML = `<h3 id="rec-title">${esc(t('Record my screen'))}</h3>
      <div class="rec-start">
        <p class="muted small">${esc(t('Make a video of your screen, a window or a tab, then send it to a device or save it. It is made on this computer: nothing is uploaded.'))}</p>
        <div class="rec-checks"><label class="rec-cam-row"><input type="checkbox" id="rec-cam"><span>${esc(t('Add my face (camera in a bubble)'))}</span></label><label class="rec-mic-row"><input type="checkbox" id="rec-mic"><span>${esc(t('Also record my voice (microphone)'))}</span></label></div>
        <p class="muted small">${esc(t('Up to {n} minutes. Stop here or with your browser\'s Stop sharing button.', { n: MAX_MIN }))}</p>
        <div class="row"><button type="button" class="btn ghost" data-act="close">${esc(t('Close'))}</button><button type="button" class="btn" data-act="start">${esc(t('Start recording'))}</button></div>
      </div>
      <video class="rec-video rec-preview" muted playsinline hidden></video>
      <div class="rec-live" hidden role="status"><span class="rec-dot" aria-hidden="true"></span><span>${esc(t('Recording'))}</span><span class="rec-time">00:00</span></div>
      <div class="row"><button type="button" class="btn" data-act="stop" hidden>${esc(t('Stop'))}</button></div>
      <div class="rec-done" hidden>
        <video class="rec-video" controls playsinline></video>
        <p class="small rec-info"></p>
        <div class="rec-send"><select aria-label="${esc(t('Send to'))}"></select><button type="button" class="btn" data-act="send">${esc(t('Send'))}</button><button type="button" class="btn ghost" data-act="save">${esc(t('Save on this device'))}</button></div>
        <div class="rec-send"><button type="button" class="btn" data-act="vlink" hidden>${esc(t('Send as a video message link'))}</button><span class="muted small">${esc(t('A link that works for 7 days, plays at once and takes comments.'))}</span></div>
        <div class="row"><button type="button" class="btn ghost" data-act="again">${esc(t('Record a new video'))}</button><button type="button" class="btn ghost" data-act="close">${esc(t('Close'))}</button></div>
      </div>`;
    document.body.appendChild(dlg);
    // Closing while it records keeps recording (the browser shows it is sharing); Stop is in the window
    dlg.addEventListener('click', (e) => {
      const act = e.target.closest('button[data-act]')?.dataset.act;
      if (act === 'close') dlg.close();
      else if (act === 'start') start();
      else if (act === 'stop') stop();
      else if (act === 'again') { file = null; show('start'); }
      else if (act === 'vlink' && file) {
        if (!window.OmniLink?.available()) return toast(t('Could not create the link. Try again.'));
        dlg.close();
        wsSend({ type: 'stat', kind: 'vmsg' });
        window.OmniLink.share([file], { vmsg: true, talk: true, hours: 168 });
      }
      else if (act === 'send') {
        const p = peers.get($('.rec-send select', dlg).value);
        if (!p) return toast(t('No device here yet'));
        if (!file) return;
        dlg.close();
        p.sendFiles([file]);
      } else if (act === 'save' && file) {
        const a = Object.assign(document.createElement('a'), { href: URL.createObjectURL(file), download: file.name });
        document.body.append(a);
        a.click();
        a.remove();
        setTimeout(() => URL.revokeObjectURL(a.href), 60000);
      }
    });
    window.addEventListener('omnibeam-peer-left', () => { if (dlg.open && file) paintSend(); });
    return dlg;
  }
  function open(peer = null, asMessage = false) {
    if (camOnly() ? !canMsg() : !can()) return toast(t('This browser can\'t record the screen. Try Chrome, Edge or Firefox on a computer.'));
    dialog();
    target = peer || target;
    vmsg = asMessage || camOnly();
    $('#rec-title', dlg).textContent = vmsg ? t('Video message') : t('Record my screen');
    $('.rec-cam-row', dlg).hidden = $('.rec-mic-row', dlg).hidden = camOnly();
    if (vmsg && !rec && !file) { $('#rec-cam', dlg).checked = true; $('#rec-mic', dlg).checked = true; }
    $('.rec-start p', dlg).textContent = camOnly() ? t('Record yourself with the camera, then send it as a link or to a device.')
      : t('Make a video of your screen, a window or a tab, then send it to a device or save it. It is made on this computer: nothing is uploaded.');
    if (!rec) show(file ? 'done' : 'start');
    if (file) paintSend();
    if (!dlg.open) dlg.showModal();
  }
  window.Record = { open, can, canMsg, camOnly, stop, recording: () => !!rec, result: () => file };
})();
