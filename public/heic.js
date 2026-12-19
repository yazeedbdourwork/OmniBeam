'use strict';
// OmniBeam: iPhone photos (HEIC) as JPG on any browser (2026-12-19). Used by Preview (media.js) and by every photo
// File tool (ftools.js pick), so a HEIC photo from an iPhone opens and edits on Windows, Android and Linux too.
// Safari reads HEIC itself; other browsers get the photo turned into a JPG by heic2any.js (libheif, 1.3 MB, loaded
// only then) in the hidden sandboxed frame /heic-frame.html that TV mode already uses (heic2any needs eval, which
// this page's CSP doesn't allow). Nothing is uploaded.
(function () {
  const isHeic = (f) => /\.(heic|heif)$/i.test(f?.name || '') || /^image\/hei[cf]/.test(f?.type || '');
  // Safari (and any browser that can): draw it and save a JPG
  async function native(blob) {
    let bmp;
    try { bmp = await createImageBitmap(blob, { imageOrientation: 'from-image' }); } catch { return null; }
    const c = Object.assign(document.createElement('canvas'), { width: bmp.width, height: bmp.height });
    c.getContext('2d').drawImage(bmp, 0, 0);
    bmp.close?.();
    const out = await new Promise((r) => c.toBlob(r, 'image/jpeg', 0.92));
    c.width = c.height = 0;
    return out;
  }
  // The frame: made on the first photo and kept; each photo gets an answer within 60 s
  let ready = null;
  const waits = new Map();
  let next = 1;
  function frame() {
    if (!ready) {
      ready = new Promise((resolve, reject) => {
        const f = document.createElement('iframe');
        f.hidden = true;
        f.setAttribute('sandbox', 'allow-scripts');
        f.setAttribute('aria-hidden', 'true');
        f.src = '/heic-frame.html?v=1';
        const fail = setTimeout(() => { ready = null; f.remove(); reject(new Error('heic frame')); }, 30000);
        addEventListener('message', (e) => {
          if (e.source !== f.contentWindow || !e.data) return;
          if (e.data.heicReady) { clearTimeout(fail); resolve(f); }
          const w = waits.get(e.data.id);
          if (w) { waits.delete(e.data.id); w(e.data); }
        });
        document.body.appendChild(f);
      });
    }
    return ready;
  }
  let queue = Promise.resolve();
  function byFrame(blob) {
    // One photo at a time: libheif uses a lot of memory
    const job = queue.then(async () => {
      const f = await frame();
      const id = next++;
      return new Promise((resolve, reject) => {
        const timer = setTimeout(() => { waits.delete(id); reject(new Error('heic timeout')); }, 60000);
        waits.set(id, (d) => { clearTimeout(timer); d.jpg instanceof Blob ? resolve(d.jpg) : reject(new Error(d.error || 'heic')); });
        f.contentWindow.postMessage({ id, blob }, '*');
      });
    });
    queue = job.catch(() => {});
    return job;
  }
  // A JPG File for a HEIC photo, or null when it can't be read here
  async function toJpg(file) {
    const blob = (await native(file)) || (await byFrame(file).catch(() => null));
    if (!blob) return null;
    return new File([blob], String(file.name || 'photo').replace(/\.(heic|heif)$/i, '') + '.jpg', { type: 'image/jpeg', lastModified: file.lastModified || Date.now() });
  }
  // The same list with HEIC photos as JPG (ones that can't be read stay as they are)
  async function fixList(files) {
    const out = [];
    for (const f of files) out.push(isHeic(f) ? (await toJpg(f)) || f : f);
    return out;
  }
  window.HeicJpg = { isHeic, toJpg, fixList };
})();
