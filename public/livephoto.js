// OmniBeam: Live Photos stay live (2027-01-02, what people ask LocalSend for: issues 1052, 2947, 2703). Loaded by
// media.js when Preview shows a photo.
//   - An iPhone Live Photo is two files with one name: the photo (IMG_1234.HEIC or .JPG) and a short video
//     (IMG_1234.MOV). When both arrived, the photo's Preview gets a LIVE button: hold it (or the photo) to play it.
//     On iPhone and iPad "Save as Live Photo" gives both to the share sheet together, so Photos keeps them as one.
//   - An Android motion photo (Google, Samsung…) is one JPEG with its video inside, after the picture (XMP
//     MicroVideoOffset, or the Container directory's MotionPhoto length, or Samsung's MotionPhoto_Data). It plays the
//     same way, and "Save the moving part" saves that video as an .mp4 (an iPhone can't play a motion photo by itself).
// Nothing is changed in the files; everything happens on this device. Uses app.js's helpers (t, esc, toast, History,
// downloadBlob, saveToPhotos, canSaveToPhotos, isIOS, wsSend) directly.
'use strict';
(function () {
  const MAX = 80 * 1024 * 1024;
  const base = (name) => String(name || '').split('/').pop().replace(/\.[^.]+$/, '').toLowerCase();
  const isVideo = (name) => /\.(mov|mp4|m4v|qt)$/i.test(name || '');
  const isPhotoName = (name) => /\.(jpe?g|hei[cf])$/i.test(name || '');

  function find(bytes, pat, from = 0) {
    const n = pat.length;
    outer: for (let i = from; i <= bytes.length - n; i++) {
      for (let j = 0; j < n; j++) if (bytes[i + j] !== pat[j]) continue outer;
      return i;
    }
    return -1;
  }
  const ascii = (s) => Array.from(s, (c) => c.charCodeAt(0));
  const FTYP = ascii('ftyp');
  const isMp4At = (bytes, start) => start >= 0 && start + 12 <= bytes.length && find(bytes.subarray(start + 4, start + 8), FTYP) === 0;

  // The video inside an Android motion photo (a JPEG), or null
  async function embedded(blob, name) {
    if (!blob || blob.size < 4096 || blob.size > MAX) return null;
    const head = new Uint8Array(await blob.slice(0, 2).arrayBuffer());
    if (head[0] !== 0xff || head[1] !== 0xd8) return null; // not a JPEG
    const bytes = new Uint8Array(await blob.arrayBuffer());
    const xmp = new TextDecoder('latin1').decode(bytes.subarray(0, Math.min(bytes.length, 512 * 1024)));
    const starts = [];
    const off = xmp.match(/MicroVideoOffset\s*=\s*["']?(\d+)/) || xmp.match(/<GCamera:MicroVideoOffset>(\d+)</);
    if (off) starts.push(bytes.length - Number(off[1]));
    // Motion Photo format 1.0: the last item of the Container directory is the video, with its length
    const items = [...xmp.matchAll(/Item:Semantic\s*=\s*["']MotionPhoto["'][^>]*?Item:Length\s*=\s*["'](\d+)/g), ...xmp.matchAll(/Item:Length\s*=\s*["'](\d+)["'][^>]*?Item:Semantic\s*=\s*["']MotionPhoto/g)];
    for (const m of items) starts.push(bytes.length - Number(m[1]));
    // Samsung: the video follows a "MotionPhoto_Data" mark near the end
    const sam = find(bytes, ascii('MotionPhoto_Data'), Math.max(0, bytes.length - MAX));
    if (sam > 0) { const f = find(bytes, FTYP, sam); if (f > 0) starts.push(f - 4); }
    // Marked as a motion photo but no place given: the first MP4 after the picture
    if (!starts.length && /MotionPhoto\s*=\s*["']?1|MicroVideo\s*=\s*["']?1|<GCamera:MotionPhoto>1|<GCamera:MicroVideo>1/.test(xmp)) {
      const eoi = find(bytes, [0xff, 0xd9], 2);
      const f = eoi > 0 ? find(bytes, FTYP, eoi) : -1;
      if (f > 0) starts.push(f - 4);
    }
    for (const s of starts) {
      if (s > 2 && s < bytes.length - 64 && isMp4At(bytes, s)) {
        return new File([blob.slice(s)], `${String(name || 'motion').split('/').pop().replace(/\.[^.]+$/, '')}.mp4`, { type: 'video/mp4' });
      }
    }
    return null;
  }

  // The short video of an iPhone Live Photo: a file with the same name that came from the same device at about the
  // same time (Received files). { item, load } or null.
  function companion(f) {
    if (!isPhotoName(f.name) || typeof History === 'undefined') return null;
    const b = base(f.name);
    const me = (History.items || []).find((h) => h === f || (h.id && h.id === f.id) || (h.name === f.name && h.size === f.size)) || f;
    const near = (h) => !me.at || !h.at || Math.abs(h.at - me.at) < 30 * 60 * 1000;
    const same = (h) => (!me.from || !h.from || h.from === me.from) && (!me.pair || !h.pair || h.pair === me.pair);
    const v = (History.items || []).find((h) => h !== me && isVideo(h.name) && base(h.name) === b && near(h) && same(h) && (h.size || 0) < MAX);
    return v ? { item: v, load: () => History.blobOf(v) } : null;
  }

  const STYLE = `
.lp-wrap { position: relative; display: inline-block; max-width: 100%; }
.lp-wrap > img, .lp-wrap > video { display: block; max-width: 100%; max-height: 70vh; margin: 0 auto; }
.lp-wrap > video { position: absolute; top: 0; left: 0; width: 100%; height: 100%; object-fit: contain; background: transparent; opacity: 0; transition: opacity .15s; pointer-events: none; }
.lp-wrap.playing > video { opacity: 1; }
.lp-badge { position: absolute; top: 10px; left: 10px; display: inline-flex; align-items: center; gap: 6px; padding: 4px 10px; border-radius: 999px; border: 0;
  background: rgba(0,0,0,.55); color: #fff; font: 600 12px/1.4 system-ui, sans-serif; letter-spacing: .08em; cursor: pointer; user-select: none; -webkit-user-select: none; touch-action: none; }
.lp-badge::before { content: ''; width: 12px; height: 12px; border-radius: 50%; border: 2px dotted #fff; box-sizing: border-box; }
.lp-wrap.playing .lp-badge::before { border-style: solid; }
`;
  function addStyle() {
    if (document.getElementById('lp-style')) return;
    const s = document.createElement('style');
    s.id = 'lp-style';
    s.textContent = STYLE;
    document.head.appendChild(s);
  }

  // Preview of a photo: a LIVE button when it has a moving part. o = { stage, f, blob, saveBox, note, dlg }
  async function attach(o) {
    const { stage, f, blob, saveBox, note, dlg } = o;
    const pair = companion(f);
    let video = null;
    if (!pair) video = await embedded(blob, f.name).catch(() => null);
    if (!pair && !video) return false;
    if (pair) video = await pair.load().catch(() => null);
    if (!video || !dlg.open || !stage.isConnected) return false;
    const img = stage.querySelector('img');
    if (!img) return false;
    addStyle();
    const wrap = document.createElement('div');
    wrap.className = 'lp-wrap';
    img.replaceWith(wrap);
    wrap.appendChild(img);
    const vurl = URL.createObjectURL(video);
    const v = document.createElement('video');
    v.muted = true;
    v.playsInline = true;
    v.preload = 'auto';
    v.src = vurl;
    wrap.appendChild(v);
    const badge = document.createElement('button');
    badge.type = 'button';
    badge.className = 'lp-badge';
    badge.textContent = 'LIVE';
    badge.setAttribute('aria-label', t('Play the Live Photo'));
    wrap.appendChild(badge);
    let told = false;
    const play = () => {
      wrap.classList.add('playing');
      v.muted = false;
      v.currentTime = 0;
      v.play().catch(() => { v.muted = true; v.play().catch(() => {}); });
      if (!told) { told = true; wsSend({ type: 'stat', kind: 'livephoto' }); }
    };
    const stop = () => { wrap.classList.remove('playing'); v.pause(); };
    v.onended = stop;
    // Hold the button or the photo to play it (like Photos on iPhone); a tap on the button plays it once
    let held = 0;
    const down = (e) => { if (e.button > 0) return; held = Date.now(); play(); };
    const up = () => { if (held && Date.now() - held > 350) stop(); held = 0; };
    for (const el of [badge, img]) {
      el.addEventListener('pointerdown', down);
      el.addEventListener('pointerup', up);
      el.addEventListener('pointercancel', up);
      el.addEventListener('contextmenu', (e) => e.preventDefault());
    }
    img.addEventListener('pointerleave', up);
    if (!matchMedia('(hover: none)').matches) {
      wrap.addEventListener('mouseenter', () => { if (!held) play(); });
      wrap.addEventListener('mouseleave', () => { if (!held) stop(); });
    }
    dlg.addEventListener('close', () => { v.pause(); URL.revokeObjectURL(vurl); }, { once: true });
    note.hidden = false;
    note.textContent = pair ? t('Live Photo: hold LIVE or the photo to play it.') : t('Motion photo: hold LIVE or the photo to play it.');
    // Save buttons: both parts to Photos as one Live Photo (iPhone, iPad), or the moving part as a video
    const photos = pair && typeof canSaveToPhotos === 'function' && isIOS;
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'btn ghost';
    btn.dataset.act = 'livesave';
    btn.textContent = photos ? t('Save as Live Photo') : t('Save the moving part');
    btn.onclick = () => {
      wsSend({ type: 'stat', kind: 'livephoto' });
      const vname = pair ? pair.item.name.split('/').pop() : video.name;
      if (photos) {
        const files = [{ name: f.name, mime: f.mime || blob.type, blob }, { name: vname, mime: pair.item.mime || video.type || 'video/quicktime', blob: video }];
        if (canSaveToPhotos(files)) return saveToPhotos(files);
      }
      downloadBlob({ name: vname, blob: video });
    };
    saveBox.prepend(btn);
    return true;
  }

  window.LivePhoto = { attach, embedded, companion };
})();
