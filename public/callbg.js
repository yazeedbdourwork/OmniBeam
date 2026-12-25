// OmniBeam: a blurred or changed background in video calls (2026-12-22), loaded by call.js and gcall.js the first
// time the Background button is used in a call (or when a call starts with a background chosen before).
//   - MediaPipe's selfie segmenter (public/mp/: @mediapipe/tasks-vision 1.5.0, Apache-2.0, and its 250 KB model) finds
//     the person in the camera's picture about 15 times a second, on the graphics chip where it can (else the CPU).
//   - Each camera frame is drawn again on a canvas: the background blurred (made small and large again: fast on every
//     phone), a plain colour or a photo chosen from this device, and the person on top with soft edges. The canvas's
//     own video track takes the camera's place in the call (replaceTrack on every connection, and in the call's
//     stream), so muting the camera, switching cameras and sharing the screen keep working.
//   - All on this device: the camera's picture is never sent anywhere else, only the finished picture goes to the
//     call (encrypted by WebRTC). The choice is kept for the next call (localStorage omnibeam-call-bg).
// Uses app.js's helpers ($, t, toast, loadScript) directly.
'use strict';
(function () {
  const VER = '1.5.0';
  const FILES = { wasmLoaderPath: `/mp/vision_wasm_internal.js?v=${VER}`, wasmBinaryPath: `/mp/vision_wasm_internal.wasm?v=${VER}` };
  const MODEL = '/mp/selfie_segmenter.tflite?v=1';
  const KEY = 'omnibeam-call-bg';
  const MODES = ['off', 'blur', 'blur2', 'colour', 'photo'];
  const COLOUR = '#2c3e66';
  const can = () => typeof HTMLCanvasElement.prototype.captureStream === 'function' && typeof WebAssembly === 'object';
  const saved = () => { try { const o = JSON.parse(localStorage.getItem(KEY)); return o && MODES.includes(o.mode) ? o : { mode: 'off' }; } catch { return { mode: 'off' }; } };
  const save = (o) => { try { localStorage.setItem(KEY, JSON.stringify(o)); } catch { try { localStorage.setItem(KEY, JSON.stringify({ mode: o.mode === 'photo' ? 'blur' : o.mode })); } catch {} } };

  let segP = null;
  // cpu: skip the graphics chip (some phones make a GPU segmenter that never finds anyone: see make())
  function segmenter(cpu = false) {
    if (cpu) segP = null;
    segP ||= (async () => {
      await loadScript(`/mp/vision_bundle.js?v=${VER}`);
      const V = window.Vision;
      let last;
      for (const delegate of cpu ? ['CPU'] : ['GPU', 'CPU']) {
        try {
          return await V.ImageSegmenter.createFromOptions(FILES, {
            baseOptions: { modelAssetPath: MODEL, delegate }, runningMode: 'VIDEO', outputCategoryMask: false, outputConfidenceMasks: true,
          });
        } catch (err) { last = err; }
      }
      throw last;
    })();
    segP.catch(() => { segP = null; });
    return segP;
  }
  const image = (src) => new Promise((resolve) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = src;
  });

  // An effect on one camera track: { track (the finished picture), raw (the camera), mode(o), flip(), stop() }
  async function make(raw) {
    let seg = await segmenter();
    const video = Object.assign(document.createElement('video'), { muted: true, playsInline: true, autoplay: true });
    video.setAttribute('playsinline', '');
    video.setAttribute('aria-hidden', 'true');
    // In the page but out of sight: iPhone Safari gives no frames of a video that isn't in the page (the call then
    // sent a frozen or black picture)
    video.style.cssText = 'position:fixed;left:0;top:0;width:2px;height:2px;opacity:0;pointer-events:none;z-index:-1';
    document.body.appendChild(video);
    video.srcObject = new MediaStream([raw]);
    await video.play().catch(() => {});
    const out = document.createElement('canvas');
    const g = out.getContext('2d');
    const small = document.createElement('canvas'); // what the segmenter reads (256 wide)
    const sg = small.getContext('2d', { willReadFrequently: true });
    const mask = document.createElement('canvas');
    const mg = mask.getContext('2d');
    const blur1 = document.createElement('canvas'), blur2 = document.createElement('canvas');
    const person = document.createElement('canvas');
    const pg = person.getContext('2d');
    const fx = { raw, video, mode: 'blur', photo: null, stopped: false, frames: 0, masks: 0, cpu: false };
    let lastSeg = 0, timer = 0, maskData = null, segFrom = 0, segErrs = 0;
    const size = () => {
      const w = video.videoWidth || 640, h = video.videoHeight || 480;
      if (out.width !== w || out.height !== h) {
        out.width = person.width = w; out.height = person.height = h;
        small.width = 256; small.height = Math.max(64, Math.round(256 * h / w));
      }
      return [w, h];
    };
    function segment(now) {
      sg.drawImage(video, 0, 0, small.width, small.height);
      try {
        seg.segmentForVideo(small, now, (res) => {
          const m = res.confidenceMasks?.[0];
          if (!m) return;
          const f = m.getAsFloat32Array();
          if (mask.width !== m.width || mask.height !== m.height) { mask.width = m.width; mask.height = m.height; maskData = null; }
          maskData ||= mg.createImageData(m.width, m.height);
          const d = maskData.data;
          for (let i = 0, j = 3; i < f.length; i++, j += 4) d[j] = f[i] < 0.15 ? 0 : f[i] > 0.85 ? 255 : (f[i] - 0.15) * 364;
          mg.putImageData(maskData, 0, 0);
          fx.masks++;
        });
      } catch (err) { segErrs++; if (segErrs < 3) console.warn('callbg', err); }
      // No outline after 2.5 s (a phone's graphics chip that answers with nothing, or keeps failing): once on the
      // CPU instead. Until there is an outline the camera's own picture is shown, never only the background.
      segFrom ||= now;
      if (!fx.masks && !fx.cpu && (now - segFrom > 2500 || segErrs > 5)) {
        fx.cpu = true;
        segmenter(true).then((s2) => { seg = s2; segErrs = 0; }).catch(() => {});
      }
    }
    function background(w, h) {
      g.globalCompositeOperation = 'copy';
      if (fx.mode === 'colour') { g.fillStyle = fx.colour || COLOUR; g.fillRect(0, 0, w, h); return; }
      if (fx.mode === 'photo' && fx.photo) {
        const k = Math.max(w / fx.photo.width, h / fx.photo.height);
        const pw = fx.photo.width * k, ph = fx.photo.height * k;
        g.drawImage(fx.photo, (w - pw) / 2, (h - ph) / 2, pw, ph);
        return;
      }
      // Blur: the picture made very small, then large again in two steps (soft, and fast everywhere)
      const div = fx.mode === 'blur2' ? 40 : 22;
      blur1.width = Math.max(4, Math.round(w / div)); blur1.height = Math.max(4, Math.round(h / div));
      blur2.width = blur1.width * 3; blur2.height = blur1.height * 3;
      const b1 = blur1.getContext('2d'), b2 = blur2.getContext('2d');
      b1.imageSmoothingQuality = b2.imageSmoothingQuality = 'high';
      b1.drawImage(video, 0, 0, blur1.width, blur1.height);
      b2.drawImage(blur1, 0, 0, blur2.width, blur2.height);
      g.imageSmoothingQuality = 'high';
      g.drawImage(blur2, 0, 0, w, h);
    }
    function frame() {
      if (fx.stopped) return;
      if (video.readyState >= 2) {
        const [w, h] = size();
        const now = performance.now();
        if (now - lastSeg > 66) { lastSeg = now; segment(now); }
        if (!fx.masks) {
          // No outline of the person yet: the camera as it is (better than a call with only the background)
          g.globalCompositeOperation = 'copy';
          g.drawImage(video, 0, 0, w, h);
        } else background(w, h);
        if (fx.masks) {
          pg.globalCompositeOperation = 'copy';
          pg.drawImage(video, 0, 0, w, h);
          pg.globalCompositeOperation = 'destination-in';
          pg.imageSmoothingQuality = 'high';
          pg.drawImage(mask, 0, 0, w, h);
          g.globalCompositeOperation = 'source-over';
          g.drawImage(person, 0, 0);
        }
        fx.frames++;
      }
      next();
    }
    // Every new camera frame where the browser says when (requestVideoFrameCallback), else about 30 times a second
    const next = () => {
      if (fx.stopped) return;
      if (video.requestVideoFrameCallback && !document.hidden) video.requestVideoFrameCallback(() => frame());
      else timer = setTimeout(frame, 33);
    };
    frame();
    fx.track = out.captureStream(30).getVideoTracks()[0];
    fx.canvas = out;
    fx.set = async (o) => {
      fx.mode = o.mode;
      fx.colour = o.colour || COLOUR;
      fx.photo = o.mode === 'photo' && o.photo ? await image(o.photo) : null;
      if (o.mode === 'photo' && !fx.photo) fx.mode = 'blur';
    };
    // Front or back camera (phones): only the camera under the effect changes
    fx.flip = async () => {
      const back = (fx.raw.getSettings().facingMode || 'user') === 'user';
      const fresh = (await navigator.mediaDevices.getUserMedia({ video: { facingMode: back ? 'environment' : 'user' } })).getVideoTracks()[0];
      fresh.enabled = fx.raw.enabled;
      const old = fx.raw;
      fx.raw = fresh;
      video.srcObject = new MediaStream([fresh]);
      video.play().catch(() => {});
      old.stop();
      return back;
    };
    // all: the camera too (the call ended); without it the camera goes back into the call
    fx.stop = (all) => {
      fx.stopped = true;
      clearTimeout(timer);
      fx.track.stop();
      if (all) fx.raw.stop();
      video.srcObject = null;
      video.remove();
    };
    return fx;
  }

  // Puts the track `to` where `from` is: in the call's stream and on every connection's sender
  function swap(h, pcs, from, to) {
    to.enabled = from.enabled;
    h.local.removeTrack(from);
    h.local.addTrack(to);
    for (const pc of pcs()) for (const s of pc.getSenders()) if (s.track === from) s.replaceTrack(to).catch(() => {});
  }
  // h: the call ({ local: MediaStream, fx }); pcs(): its RTCPeerConnections; o: { mode, colour, photo }
  async function set(h, pcs, o, keep = true) {
    const cam = h.local?.getVideoTracks()[0];
    if (!cam) return false;
    if (o.mode === 'off') {
      if (h.fx) { const fx = h.fx; h.fx = null; swap(h, pcs, fx.track, fx.raw); fx.stop(); }
    } else {
      if (!h.fx) {
        const fx = await make(cam);
        if (h.local.getVideoTracks()[0] !== cam) { fx.stop(); return false; } // the call ended or changed meanwhile
        await fx.set(o);
        h.fx = fx;
        swap(h, pcs, cam, fx.track);
      } else await h.fx.set(o);
    }
    if (keep) save(o);
    try { wsSend({ type: 'stat', kind: 'callbg' }); } catch {}
    return true;
  }
  // At the start of a call: the background chosen last time, if any
  function restore(h, pcs) {
    const o = saved();
    if (o.mode === 'off' || !can()) return Promise.resolve(false);
    return set(h, pcs, o, false).catch(() => false);
  }
  // A photo from this device as the background: made 960 px wide at most, kept for next time
  function pickPhoto() {
    return new Promise((resolve) => {
      const input = Object.assign(document.createElement('input'), { type: 'file', accept: 'image/*' });
      // In the page: some phone browsers never say which photo was picked from a file box that isn't
      input.style.display = 'none';
      document.body.appendChild(input);
      input.onchange = async () => {
        const f = input.files[0];
        input.remove();
        if (!f) return resolve(null);
        try {
          let bmp;
          try { bmp = await createImageBitmap(f, { imageOrientation: 'from-image' }); } catch {
            // Safari (older) and some photo types: through an <img> instead
            const url = URL.createObjectURL(f);
            bmp = await image(url);
            URL.revokeObjectURL(url);
            if (!bmp) throw new Error('photo');
          }
          const k = Math.min(1, 960 / Math.max(bmp.width, bmp.height));
          const c = Object.assign(document.createElement('canvas'), { width: Math.round(bmp.width * k), height: Math.round(bmp.height * k) });
          c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height);
          resolve(c.toDataURL('image/jpeg', 0.82));
        } catch { toast(t('This picture could not be opened.')); resolve(null); }
      };
      // Closed without a photo (where the browser says so)
      input.addEventListener('cancel', () => { input.remove(); resolve(null); });
      input.click();
    });
  }

  const STYLE = `
.cbg-menu { position: absolute; z-index: 5; left: 50%; bottom: 96px; transform: translateX(-50%); display: flex; flex-direction: column; gap: 4px; padding: 8px; min-width: 220px;
  border-radius: 16px; background: rgba(20,22,30,.96); color: #fff; box-shadow: 0 8px 30px rgba(0,0,0,.5); }
.cbg-menu button { display: flex; align-items: center; gap: 10px; border: 0; background: transparent; color: inherit; font: inherit; font-size: 15px; text-align: start; padding: 10px 12px; border-radius: 10px; cursor: pointer; }
.cbg-menu button:hover, .cbg-menu button:focus-visible { background: rgba(255,255,255,.1); }
.cbg-menu button[aria-checked=true]::after { content: "✓"; margin-inline-start: auto; color: #8ab4ff; font-weight: 700; }
.cbg-menu .sw { width: 18px; height: 18px; border-radius: 50%; flex: none; box-shadow: inset 0 0 0 2px rgba(255,255,255,.5); }
.cbg-menu p { margin: 4px 12px; font-size: 13px; opacity: .8; }
`;
  let styled = false;
  // The Background menu over the call window; done() after a choice (the button's state is painted again)
  function menu(host, h, pcs, done = () => {}) {
    if (!styled) { styled = true; document.head.appendChild(Object.assign(document.createElement('style'), { textContent: STYLE })); }
    host.querySelector('.cbg-menu')?.remove();
    const now = h.fx ? h.fx.mode : 'off';
    const box = document.createElement('div');
    box.className = 'cbg-menu';
    box.setAttribute('role', 'menu');
    const items = [['off', 'No effect', ''], ['blur', 'Blur the background', ''], ['blur2', 'Blur it more', ''], ['colour', 'Plain colour', COLOUR], ['photo', 'Your photo…', '']];
    for (const [mode, label, sw] of items) {
      const b = document.createElement('button');
      b.type = 'button';
      b.setAttribute('role', 'menuitemradio');
      b.setAttribute('aria-checked', String(mode === now));
      b.dataset.bg = mode;
      if (sw) b.appendChild(Object.assign(document.createElement('span'), { className: 'sw' })).style.background = sw;
      b.append(t(label));
      box.appendChild(b);
    }
    const note = document.createElement('p');
    note.hidden = true;
    box.appendChild(note);
    const close = () => { box.remove(); document.removeEventListener('pointerdown', away, true); };
    const away = (e) => { if (!box.contains(e.target) && !e.target.closest?.('[data-act=bg]')) close(); };
    document.addEventListener('pointerdown', away, true);
    box.addEventListener('keydown', (e) => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close(); } });
    box.addEventListener('click', async (e) => {
      const b = e.target.closest('[data-bg]');
      if (!b) return;
      const o = { mode: b.dataset.bg };
      if (o.mode === 'photo') {
        o.photo = await pickPhoto() || saved().photo;
        if (!o.photo) return;
      }
      note.hidden = false;
      note.textContent = o.mode === 'off' ? '' : t('Getting the background ready…');
      try {
        await set(h, pcs, o);
        close();
        done(h.fx ? h.fx.mode : 'off');
      } catch (err) {
        console.warn('callbg', err);
        note.textContent = t('This browser can\'t change the background. Chrome, Edge and Safari can.');
      }
    });
    host.appendChild(box);
    box.querySelector('[aria-checked=true]')?.focus();
    return box;
  }
  const ICON = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM4 21c0-4 3.6-7 8-7s8 3 8 7M2 6V3h3M19 3h3v3M2 18v3h3M22 18v3h-3"/></svg>';
  window.CallBg = { can, set, restore, menu, saved, make, ICON };
})();
