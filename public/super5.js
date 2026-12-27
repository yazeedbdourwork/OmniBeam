// OmniBeam: two of the 2026-12-15 (second list) upgrades, loaded by app.js / ftools.js the first time one is used.
//   - Secret note (OnceNote, ⋯ menu): a short text (a password, a code, an address…) sent as a link that can be read
//     only once. It is encrypted here (AES-GCM, a new key per note, the key only after # in the /n/<id># link) and
//     kept on the OmniBeam server until it is read (then deleted) or expires. The reader's page is onetime.js. The
//     text and the key are not kept on this device: only the note's id, its token (to delete it) and its state, so
//     this device can say when it was read (a notification too, when they are on).
//   - ID card copy (IdCopy, File tools, Photos): photos of the front and the back of an ID card, a driving licence or
//     a bank card (or a passport page); the card's corners are found, it is straightened to its real shape, and both
//     sides are put on one A4 or Letter page at their real size (or bigger), as a PDF and a picture to print or send.
//     Nothing of the card leaves this device.
// It uses app.js's helpers ($, t, toast, escapeHtml, formatSize, wsSend, notify, loadScript…) directly.
'use strict';
(function () {
  const stat = (kind, n) => { try { wsSend({ type: 'stat', kind, ...(n ? { n } : {}) }); } catch {} };
  const esc = (s) => escapeHtml(String(s));
  const canvasOf = (w, h) => Object.assign(document.createElement('canvas'), { width: w, height: h });

  // ======================= Secret notes =======================
  const ONCE_KEY = 'omnibeam-once';
  const ONCE_MAX = 10000; // characters
  const b64u = (bytes) => btoa(String.fromCharCode(...new Uint8Array(bytes))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  const onceLoad = () => { try { return (JSON.parse(localStorage.getItem(ONCE_KEY)) || []).filter((l) => l && l.id && l.expires > Date.now() - 7 * 86400000); } catch { return []; } };
  const onceSave = (list) => { try { localStorage.setItem(ONCE_KEY, JSON.stringify(list.slice(-50))); } catch {} };
  const onceUpdate = (id, patch) => onceSave(onceLoad().map((l) => (l.id === id ? { ...l, ...patch } : l)));
  const when = (at) => new Date(at).toLocaleString([], { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
  let onceDlg = null;

  // A new note: { url, id, token, expires }. The text is encrypted here and forgotten.
  async function onceCreate(text, from, hours) {
    text = String(text || '');
    if (!text.trim()) throw new Error(t('Write the note first'));
    if (text.length > ONCE_MAX) throw new Error(t('The note is too long (up to {n} characters).', { n: ONCE_MAX.toLocaleString() }));
    const raw = crypto.getRandomValues(new Uint8Array(16));
    const key = await crypto.subtle.importKey('raw', raw, 'AES-GCM', false, ['encrypt']);
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const plain = new TextEncoder().encode(JSON.stringify({ text, from: String(from || '').slice(0, 80) }));
    const ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, plain));
    const body = new Uint8Array(12 + ct.length);
    body.set(iv);
    body.set(ct, 12);
    const r = await fetch('/api/once', { method: 'POST', headers: { 'Content-Type': 'application/octet-stream', 'X-Once-Hours': String(hours || 168) }, body });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) {
      throw new Error(j.error === 'too-many' ? t('Too many links from your network today. Try again later.')
        : j.error === 'full' ? t('Link storage is full right now. Try again later, or send directly to a device.')
        : j.error === 'too-large' ? t('The note is too long (up to {n} characters).', { n: ONCE_MAX.toLocaleString() })
        : t('Could not create the link. Try again.'));
    }
    const note = { id: j.id, token: j.token, made: Date.now(), expires: j.expires, state: '' };
    onceSave([...onceLoad(), note]);
    window.sendPushSub?.(); // the server learns this device wants to hear when it is read
    return { ...note, url: `${location.origin}/n/${j.id}#${b64u(raw)}` };
  }
  // Look at the notes not read yet: returns the ones read since the last look
  async function onceCheck() {
    const fresh = [];
    for (const l of onceLoad()) {
      if (l.state) continue;
      try {
        const r = await fetch(`/api/once/${l.id}`, { cache: 'no-store' });
        if (r.status === 404) { onceUpdate(l.id, { state: 'gone' }); continue; }
        if (!r.ok) continue;
        const j = await r.json();
        if (j.state === 'read') { onceUpdate(l.id, { state: 'read', at: j.at || Date.now() }); fresh.push(l); }
      } catch {}
    }
    if (fresh.length) {
      notify(t('Your secret note was read'), t('It is now deleted from the server.'));
      toast(t('Your secret note was read'), 6000);
    }
    if (onceDlg?.open) onceRender();
    return fresh;
  }
  async function onceRemove(l) {
    try { await fetch(`/api/once/${l.id}`, { method: 'DELETE', headers: { 'X-Once-Token': l.token } }); } catch {}
    onceSave(onceLoad().filter((x) => x.id !== l.id));
    onceRender();
  }
  const onceWaiting = () => onceLoad().filter((l) => !l.state && l.expires > Date.now());

  function onceRender() {
    if (!onceDlg) return;
    const list = onceLoad().reverse();
    const box = $('.on-list', onceDlg);
    box.textContent = '';
    $('.on-none', onceDlg).hidden = list.length > 0;
    for (const l of list) {
      const li = document.createElement('li');
      li.innerHTML = '<span class="on-what"></span><span class="on-btns"></span>';
      const what = $('.on-what', li);
      const gone = l.state === 'gone' || (!l.state && l.expires <= Date.now());
      if (l.state === 'read') {
        what.className = 'on-what ok';
        what.textContent = '✓ ' + t('Read {date}', { date: when(l.at || l.made) }) + ` · ${t('made {date}', { date: when(l.made) })}`;
      } else if (gone) what.textContent = `${t('Deleted, nobody read it')} · ${t('made {date}', { date: when(l.made) })}`;
      else what.textContent = `${t('Not read yet')} · ${t('made {date}', { date: when(l.made) })} · ${t('until {date}', { date: when(l.expires) })}`;
      const del = document.createElement('button');
      del.type = 'button';
      del.className = 'btn small ghost';
      del.textContent = gone || l.state ? t('Remove from the list') : t('Delete it now');
      del.onclick = () => onceRemove(l);
      $('.on-btns', li).appendChild(del);
      box.appendChild(li);
    }
  }
  function onceDialog() {
    if (onceDlg) return onceDlg;
    const st = document.createElement('style');
    st.textContent = `
.once-dialog { width: min(560px, 100vw); max-width: 100vw; max-height: 100dvh; }
@media (max-width: 600px) { .once-dialog { width: 100vw; margin: 0; border-radius: 0; height: 100dvh; } }
.once-dialog .row { flex-wrap: wrap; }
.on-form { display: flex; flex-direction: column; gap: 8px; margin: 8px 0; }
.on-form textarea, .on-form input, .on-form select { padding: 10px 12px; border-radius: 12px; border: 1px solid rgba(127,127,127,.35); background: transparent; color: inherit; font: inherit; }
.on-form label { font-size: 13px; display: flex; flex-direction: column; gap: 4px; }
.on-count { font-size: 12px; text-align: end; margin-top: -4px; }
.on-link { word-break: break-all; padding: 8px 10px; border-radius: 10px; background: rgba(127,127,127,.12); font-size: 14px; user-select: all; }
.on-list { list-style: none; padding: 0; margin: 8px 0; display: flex; flex-direction: column; gap: 8px; }
.on-list li { padding: 10px 12px; border-radius: 12px; background: rgba(127,127,127,.1); display: flex; gap: 8px; align-items: center; justify-content: space-between; flex-wrap: wrap; font-size: 14px; }
.on-list .ok { color: var(--ok, #0b6b40); font-weight: 600; }
.on-new[hidden], .on-done[hidden] { display: none; }`;
    document.head.appendChild(st);
    onceDlg = document.createElement('dialog');
    onceDlg.id = 'dlg-once';
    onceDlg.className = 'once-dialog';
    onceDlg.setAttribute('aria-labelledby', 'on-title');
    onceDlg.innerHTML = `<h3 id="on-title">${esc(t('Secret note'))}</h3>
      <div class="on-new">
        <p class="muted small">${esc(t('Send a password, a code or anything private as a link that works once: when it is read, it is deleted. It is encrypted on this device; the key is only in the link.'))}</p>
        <div class="on-form">
          <textarea id="on-text" rows="5" maxlength="${ONCE_MAX}" dir="auto" autocomplete="off" spellcheck="false" placeholder="${esc(t('Write the note'))}" aria-label="${esc(t('Write the note'))}"></textarea>
          <span class="muted on-count"></span>
          <div class="row"><button type="button" class="btn ghost small" data-act="pw">🎲 ${esc(t('Make a strong password'))}</button></div>
          <input type="text" id="on-from" maxlength="80" autocomplete="name" placeholder="${esc(t('Your name (they see it)'))}" aria-label="${esc(t('Your name (they see it)'))}">
          <label>${esc(t('If nobody reads it, delete it after'))}
            <select id="on-hours"><option value="1">${esc(t('1 hour'))}</option><option value="24">${esc(t('1 day'))}</option><option value="168" selected>${esc(t('7 days'))}</option><option value="720">${esc(t('30 days'))}</option></select>
          </label>
        </div>
        <div class="row"><button type="button" class="btn" data-act="make" disabled>${esc(t('Make the secret link'))}</button></div>
      </div>
      <div class="on-done" hidden>
        <p>${esc(t('Copy the link now: it is not kept on this device. You will see here when it is read.'))}</p>
        <p class="on-link"></p>
        <div class="row"><button type="button" class="btn" data-act="copy">${esc(t('Copy link'))}</button><button type="button" class="btn ghost" data-act="share" hidden>${esc(t('Share'))}</button><button type="button" class="btn ghost" data-act="mail">${esc(t('Email'))}</button><button type="button" class="btn ghost" data-act="another">${esc(t('Write another note'))}</button></div>
      </div>
      <p class="small on-state" role="status"></p>
      <h4>${esc(t('Your secret notes'))}</h4>
      <p class="muted small on-none">${esc(t('None yet.'))}</p>
      <ul class="on-list"></ul>
      <div class="row"><button type="button" class="btn ghost" data-act="close">${esc(t('Close'))}</button></div>`;
    document.body.appendChild(onceDlg);
    try { $('#on-from', onceDlg).value = localStorage.getItem('omnibeam-name') || ''; } catch {}
    const text = $('#on-text', onceDlg);
    const count = () => {
      $('.on-count', onceDlg).textContent = text.value.length > ONCE_MAX * 0.8 ? `${text.value.length.toLocaleString()} / ${ONCE_MAX.toLocaleString()}` : '';
      $('[data-act=make]', onceDlg).disabled = !text.value.trim();
    };
    text.oninput = count;
    let made = null;
    let busy = false;
    const show = (view) => {
      $('.on-new', onceDlg).hidden = view !== 'new';
      $('.on-done', onceDlg).hidden = view !== 'done';
    };
    const copy = async (s) => { try { await navigator.clipboard.writeText(s); toast(t('Link copied')); } catch { toast(t('Could not copy')); } };
    onceDlg.addEventListener('close', () => {
      // The link (with its key) is forgotten when the window closes
      made = null;
      $('.on-link', onceDlg).textContent = '';
      show('new');
    });
    onceDlg.addEventListener('click', async (e) => {
      const act = e.target.closest('button[data-act]')?.dataset.act;
      if (act === 'close') onceDlg.close();
      else if (act === 'make' && !busy) {
        busy = true;
        $('[data-act=make]', onceDlg).disabled = true;
        $('.on-state', onceDlg).textContent = t('Encrypting and uploading…');
        try {
          made = await onceCreate(text.value, $('#on-from', onceDlg).value.trim(), Number($('#on-hours', onceDlg).value));
          text.value = '';
          count();
          $('.on-link', onceDlg).textContent = made.url;
          $('[data-act=share]', onceDlg).hidden = !navigator.share;
          $('.on-state', onceDlg).textContent = '';
          show('done');
          onceRender();
        } catch (err) {
          $('.on-state', onceDlg).textContent = err.message || t('Could not create the link. Try again.');
        } finally {
          busy = false;
          count();
        }
      } else if (act === 'copy' && made) copy(made.url);
      else if (act === 'share' && made) navigator.share({ title: t('A secret note for you'), url: made.url }).catch(() => {});
      else if (act === 'mail' && made) location.href = `mailto:?subject=${encodeURIComponent(t('A secret note for you'))}&body=${encodeURIComponent(made.url)}`;
      else if (act === 'pw') {
        // 2026-12-27: a strong password from the Password maker (super17.js), added to what is written
        loadScript('/super17.js?v=1').then(() => {
          const pw = window.Super17.password({ len: 16 }).text;
          text.value = text.value.trim() ? `${text.value.replace(/\s+$/, '')}\n${pw}` : pw;
          count();
          text.focus();
        }, (err) => toast(err.message));
      } else if (act === 'another') { made = null; $('.on-link', onceDlg).textContent = ''; show('new'); text.focus(); }
    });
    return onceDlg;
  }
  // text: written in already (Password maker → Send as a secret note)
  function onceOpen(text) {
    if (!window.crypto?.subtle) return toast(t('This browser can\'t do this. Try Chrome, Edge, Firefox or Safari.'));
    onceDialog();
    if (typeof text === 'string' && text) {
      const ta = $('#on-text', onceDlg);
      ta.value = text.slice(0, ONCE_MAX);
      ta.dispatchEvent(new Event('input'));
    }
    onceRender();
    if (!onceDlg.open) onceDlg.showModal();
    onceCheck().catch(() => {});
  }
  window.OnceNote = { open: onceOpen, create: onceCreate, check: onceCheck, list: onceLoad, waiting: onceWaiting };

  // ======================= ID card copy =======================
  // Card sizes in mm (ISO/IEC 7810 ID-1 for ID cards, driving licences and bank cards; ID-3 for a passport page)
  const CARDS = {
    card: { w: 85.6, h: 53.98, r: 3.18 },
    passport: { w: 125, h: 88, r: 3.18 },
  };
  const PAPER = { a4: { w: 210, h: 297 }, letter: { w: 215.9, h: 279.4 } };
  const DPI = 300;
  const mmPx = (mm) => Math.round((mm / 25.4) * DPI);
  const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);

  // A photo, made at most `max` pixels on its long side (big phone photos are slow to straighten otherwise)
  async function decodeMax(file, max = 2400) {
    let bmp = null;
    try { bmp = await createImageBitmap(file, { imageOrientation: 'from-image' }); } catch {}
    if (!bmp) {
      const url = URL.createObjectURL(file);
      try {
        const img = new Image();
        img.src = url;
        await img.decode();
        bmp = img;
      } catch { return null; } finally { setTimeout(() => URL.revokeObjectURL(url), 1000); }
    }
    const w = bmp.width || bmp.naturalWidth, h = bmp.height || bmp.naturalHeight;
    const k = Math.min(1, max / Math.max(w, h));
    const c = canvasOf(Math.max(1, Math.round(w * k)), Math.max(1, Math.round(h * k)));
    const g = c.getContext('2d');
    g.imageSmoothingQuality = 'high';
    g.drawImage(bmp, 0, 0, c.width, c.height);
    bmp.close?.();
    return c;
  }

  // The four corners [top left, top right, bottom right, bottom left] of the card in the picture, or null.
  // The picture is made small and grey, split into light and dark (Otsu), and the biggest light or dark patch that
  // doesn't touch the edges of the photo is taken as the card; its corners are its farthest points on the diagonals.
  function findCard(src) {
    const W0 = src.width, H0 = src.height;
    const k = Math.min(1, 320 / Math.max(W0, H0));
    const w = Math.max(8, Math.round(W0 * k)), h = Math.max(8, Math.round(H0 * k));
    const c = canvasOf(w, h);
    const g = c.getContext('2d', { willReadFrequently: true });
    g.filter = 'blur(1.5px)';
    g.drawImage(src, 0, 0, w, h);
    g.filter = 'none';
    const px = g.getImageData(0, 0, w, h).data;
    const grey = new Uint8Array(w * h);
    const hist = new Uint32Array(256);
    for (let i = 0; i < w * h; i++) {
      const v = (px[i * 4] * 77 + px[i * 4 + 1] * 150 + px[i * 4 + 2] * 29) >> 8;
      grey[i] = v;
      hist[v]++;
    }
    // Otsu's threshold
    let sum = 0;
    for (let i = 0; i < 256; i++) sum += i * hist[i];
    let sumB = 0, wB = 0, best = 0, th = 128;
    for (let i = 0; i < 256; i++) {
      wB += hist[i];
      if (!wB) continue;
      const wF = w * h - wB;
      if (!wF) break;
      sumB += i * hist[i];
      const mB = sumB / wB, mF = (sum - sumB) / wF;
      const between = wB * wF * (mB - mF) * (mB - mF);
      if (between > best) { best = between; th = i; }
    }
    let pick = null;
    const label = new Int32Array(w * h).fill(-1);
    const stack = new Int32Array(w * h);
    let n = 0;
    for (const light of [true, false]) {
      label.fill(-1);
      for (let s = 0; s < w * h; s++) {
        if (label[s] !== -1 || (grey[s] > th) !== light) continue;
        // One patch: its size, whether it touches the edges, and its corners
        let top = 0, area = 0, edges = 0;
        let tl = s, tr = s, br = s, bl = s;
        const at = (i) => [i % w, (i / w) | 0];
        stack[top++] = s;
        label[s] = n;
        const touch = [0, 0, 0, 0];
        while (top) {
          const i = stack[--top];
          area++;
          const x = i % w, y = (i / w) | 0;
          if (x === 0) touch[0] = 1;
          if (y === 0) touch[1] = 1;
          if (x === w - 1) touch[2] = 1;
          if (y === h - 1) touch[3] = 1;
          const [tlx, tly] = at(tl), [trx, try_] = at(tr), [brx, bry] = at(br), [blx, bly] = at(bl);
          if (x + y < tlx + tly) tl = i;
          if (x + y > brx + bry) br = i;
          if (x - y > trx - try_) tr = i;
          if (x - y < blx - bly) bl = i;
          for (const j of [x > 0 ? i - 1 : -1, x < w - 1 ? i + 1 : -1, y > 0 ? i - w : -1, y < h - 1 ? i + w : -1]) {
            if (j >= 0 && label[j] === -1 && (grey[j] > th) === light) { label[j] = n; stack[top++] = j; }
          }
        }
        n++;
        edges = touch[0] + touch[1] + touch[2] + touch[3];
        const share = area / (w * h);
        if (share < 0.06 || share > 0.92 || edges > 1) continue;
        const quad = [tl, tr, br, bl].map((i) => ({ x: (i % w) + 0.5, y: ((i / w) | 0) + 0.5 }));
        // A card fills most of the shape its corners make (not a long thin line, not a blob)
        const qa = Math.abs(quad.reduce((s2, p, i) => { const q = quad[(i + 1) % 4]; return s2 + p.x * q.y - q.x * p.y; }, 0)) / 2;
        if (!(qa > 0) || area / qa < 0.8 || area / qa > 1.15) continue;
        const sides = [dist(quad[0], quad[1]), dist(quad[1], quad[2]), dist(quad[2], quad[3]), dist(quad[3], quad[0])];
        if (Math.min(...sides) < Math.max(...sides) * 0.25) continue;
        const score = area * (edges ? 0.6 : 1);
        if (!pick || score > pick.score) pick = { score, quad };
      }
    }
    if (!pick) return null;
    return pick.quad.map((p) => ({ x: p.x / k, y: p.y / k }));
  }
  // Corners where none were found: a card-shaped box in the middle of the photo
  function guessCard(src) {
    const W = src.width, H = src.height;
    let w = W * 0.8, h = w / 1.586;
    if (h > H * 0.8) { h = H * 0.8; w = h * 1.586; }
    const x = (W - w) / 2, y = (H - h) / 2;
    return [{ x, y }, { x: x + w, y }, { x: x + w, y: y + h }, { x, y: y + h }];
  }
  // The long side first: a card photographed standing up is laid down
  function landscape(quad) {
    const a = dist(quad[0], quad[1]) + dist(quad[2], quad[3]);
    const b = dist(quad[1], quad[2]) + dist(quad[3], quad[0]);
    return b > a * 1.05 ? [quad[3], quad[0], quad[1], quad[2]] : quad;
  }
  // Turn a quarter: the next corner becomes the top left
  const turn = (quad) => [quad[1], quad[2], quad[3], quad[0]];

  // The homography that takes (u, v) in a w × h rectangle to the four points (8 numbers, the last one is 1)
  function homography(w, h, q) {
    const from = [[0, 0], [w, 0], [w, h], [0, h]];
    const A = [], B = [];
    for (let i = 0; i < 4; i++) {
      const [u, v] = from[i], { x, y } = q[i];
      A.push([u, v, 1, 0, 0, 0, -u * x, -v * x]); B.push(x);
      A.push([0, 0, 0, u, v, 1, -u * y, -v * y]); B.push(y);
    }
    // Gaussian elimination with partial pivoting
    for (let c = 0; c < 8; c++) {
      let p = c;
      for (let r = c + 1; r < 8; r++) if (Math.abs(A[r][c]) > Math.abs(A[p][c])) p = r;
      [A[c], A[p]] = [A[p], A[c]];
      [B[c], B[p]] = [B[p], B[c]];
      if (Math.abs(A[c][c]) < 1e-12) return null;
      for (let r = c + 1; r < 8; r++) {
        const f = A[r][c] / A[c][c];
        for (let k = c; k < 8; k++) A[r][k] -= f * A[c][k];
        B[r] -= f * B[c];
      }
    }
    const x = new Array(8);
    for (let r = 7; r >= 0; r--) {
      let s = B[r];
      for (let k = r + 1; k < 8; k++) s -= A[r][k] * x[k];
      x[r] = s / A[r][r];
    }
    return x;
  }
  // The card straightened: a W × H canvas, each point read from the photo (bilinear)
  function straighten(src, quad, W, H) {
    const m = homography(W, H, quad);
    if (!m) throw new Error(t('Drag the corners onto the card first.'));
    const sw = src.width, sh = src.height;
    const sp = src.getContext('2d', { willReadFrequently: true }).getImageData(0, 0, sw, sh).data;
    const out = canvasOf(W, H);
    const g = out.getContext('2d');
    const img = g.createImageData(W, H);
    const d = img.data;
    for (let v = 0; v < H; v++) {
      for (let u = 0; u < W; u++) {
        const z = m[6] * (u + 0.5) + m[7] * (v + 0.5) + 1;
        let x = (m[0] * (u + 0.5) + m[1] * (v + 0.5) + m[2]) / z - 0.5;
        let y = (m[3] * (u + 0.5) + m[4] * (v + 0.5) + m[5]) / z - 0.5;
        x = Math.max(0, Math.min(sw - 1.001, x));
        y = Math.max(0, Math.min(sh - 1.001, y));
        const x0 = x | 0, y0 = y | 0, fx = x - x0, fy = y - y0;
        const i00 = (y0 * sw + x0) * 4, i10 = i00 + 4, i01 = i00 + sw * 4, i11 = i01 + 4;
        const o = (v * W + u) * 4;
        for (let c = 0; c < 3; c++) {
          d[o + c] = (sp[i00 + c] * (1 - fx) + sp[i10 + c] * fx) * (1 - fy) + (sp[i01 + c] * (1 - fx) + sp[i11 + c] * fx) * fy;
        }
        d[o + 3] = 255;
      }
    }
    g.putImageData(img, 0, 0);
    return out;
  }
  // Grey, or black and white like a photocopy (the darkest and lightest parts stretched)
  function tone(c, kind) {
    if (kind !== 'grey' && kind !== 'bw') return c;
    const g = c.getContext('2d', { willReadFrequently: true });
    const img = g.getImageData(0, 0, c.width, c.height);
    const d = img.data;
    for (let i = 0; i < d.length; i += 4) {
      let v = (d[i] * 77 + d[i + 1] * 150 + d[i + 2] * 29) >> 8;
      if (kind === 'bw') v = Math.max(0, Math.min(255, ((v - 70) * 255) / 120));
      d[i] = d[i + 1] = d[i + 2] = v;
    }
    g.putImageData(img, 0, 0);
    return c;
  }
  function rounded(g, x, y, w, h, r) {
    g.beginPath();
    g.moveTo(x + r, y);
    g.arcTo(x + w, y, x + w, y + h, r);
    g.arcTo(x + w, y + h, x, y + h, r);
    g.arcTo(x, y + h, x, y, r);
    g.arcTo(x, y, x + w, y, r);
    g.closePath();
  }
  // One side straightened to its card size, landscape or portrait as its corners are: a canvas at 300 dpi
  function cardSide(side, card) {
    const c = CARDS[card] || CARDS.card;
    const q = side.quad;
    const wide = dist(q[0], q[1]) + dist(q[2], q[3]) >= dist(q[1], q[2]) + dist(q[3], q[0]);
    const W = mmPx(wide ? c.w : c.h), H = mmPx(wide ? c.h : c.w);
    return straighten(side.src, q, W, H);
  }
  // The page: front above back, in the middle, at their real size or as big as the page's width allows
  function makePage(sides, opts = {}) {
    const paper = PAPER[opts.paper] || PAPER.a4;
    const card = CARDS[opts.card] || CARDS.card;
    const PW = mmPx(paper.w), PH = mmPx(paper.h);
    const page = canvasOf(PW, PH);
    const g = page.getContext('2d');
    g.fillStyle = '#fff';
    g.fillRect(0, 0, PW, PH);
    const cards = sides.filter(Boolean).map((s) => tone(cardSide(s, opts.card), opts.tone));
    const gap = mmPx(15);
    let k = 1;
    if (opts.size === 'big') {
      const maxW = mmPx(paper.w - 30);
      const maxH = (PH - mmPx(40) - gap * (cards.length - 1)) / cards.length;
      k = Math.min(...cards.map((c) => Math.min(maxW / c.width, maxH / c.height)));
    }
    const hs = cards.map((c) => c.height * k);
    let y = opts.size === 'big' ? (PH - hs.reduce((a, b) => a + b, 0) - gap * (cards.length - 1)) / 2 : mmPx(30);
    const r = mmPx(card.r) * k;
    for (const c of cards) {
      const w = c.width * k, h = c.height * k, x = (PW - w) / 2;
      g.save();
      rounded(g, x, y, w, h, r);
      g.clip();
      g.imageSmoothingQuality = 'high';
      g.drawImage(c, x, y, w, h);
      g.restore();
      g.strokeStyle = '#d0d0d0';
      g.lineWidth = 2;
      rounded(g, x, y, w, h, r);
      g.stroke();
      y += h + gap;
      c.width = c.height = 0;
    }
    return page;
  }
  const toBlob = (c, type, q) => new Promise((resolve, reject) => c.toBlob((b) => (b ? resolve(b) : reject(new Error(t('This browser can\'t do that here')))), type, q));
  // The page as a PDF (the paper's size) and as a JPEG picture
  async function pageFiles(page, opts = {}) {
    const paper = PAPER[opts.paper] || PAPER.a4;
    const jpg = await toBlob(page, 'image/jpeg', 0.9);
    if (!window.PDFLib) await loadScript('/pdf-lib.js?v=1.17.1');
    const pdf = await window.PDFLib.PDFDocument.create();
    const img = await pdf.embedJpg(new Uint8Array(await jpg.arrayBuffer()));
    const pw = (paper.w / 25.4) * 72, ph = (paper.h / 25.4) * 72;
    pdf.addPage([pw, ph]).drawImage(img, { x: 0, y: 0, width: pw, height: ph });
    pdf.setTitle(t('ID card copy'));
    pdf.setProducer('OmniBeam');
    const bytes = await pdf.save();
    // A plain name in the page's language (a phone photo's own name, IMG_1234, says nothing)
    const base = String(t('ID card copy')).replace(/[\\/:*?"<>|]+/g, ' ').trim() || 'ID card copy';
    const a = new File([bytes], `${base}.pdf`, { type: 'application/pdf' });
    const b = new File([jpg], `${base}.jpg`, { type: 'image/jpeg' });
    stat('ftidcopy');
    return [a, b];
  }

  // The photo with the four corners to drag. canvas: where it is drawn; side: { src, quad }; onMove after a drag
  function editor(canvas, side, onMove) {
    const src = side.src;
    const box = Math.min(560, (canvas.parentElement?.clientWidth || 560));
    const k = Math.min(box / src.width, (window.innerHeight * 0.42) / src.height, 1);
    canvas.width = Math.max(1, Math.round(src.width * k));
    canvas.height = Math.max(1, Math.round(src.height * k));
    canvas.style.touchAction = 'none';
    const g = canvas.getContext('2d');
    let drag = -1;
    const draw = () => {
      const q = side.quad.map((p) => ({ x: p.x * k, y: p.y * k }));
      g.clearRect(0, 0, canvas.width, canvas.height);
      g.drawImage(src, 0, 0, canvas.width, canvas.height);
      // Darker outside the card
      g.save();
      g.beginPath();
      g.rect(0, 0, canvas.width, canvas.height);
      g.moveTo(q[0].x, q[0].y);
      for (const p of [q[3], q[2], q[1]]) g.lineTo(p.x, p.y);
      g.closePath();
      g.fillStyle = 'rgba(0,0,0,.45)';
      g.fill('evenodd');
      g.restore();
      g.strokeStyle = '#2e9e5b';
      g.lineWidth = 2;
      g.beginPath();
      q.forEach((p, i) => (i ? g.lineTo(p.x, p.y) : g.moveTo(p.x, p.y)));
      g.closePath();
      g.stroke();
      // The top edge is thicker: that side ends up on top
      g.lineWidth = 5;
      g.beginPath();
      g.moveTo(q[0].x, q[0].y);
      g.lineTo(q[1].x, q[1].y);
      g.stroke();
      for (const p of q) {
        g.beginPath();
        g.arc(p.x, p.y, 9, 0, Math.PI * 2);
        g.fillStyle = 'rgba(255,255,255,.9)';
        g.fill();
        g.lineWidth = 3;
        g.stroke();
      }
    };
    const pos = (e) => {
      const r = canvas.getBoundingClientRect();
      return { x: ((e.clientX - r.left) * canvas.width) / r.width / k, y: ((e.clientY - r.top) * canvas.height) / r.height / k };
    };
    canvas.onpointerdown = (e) => {
      const p = pos(e);
      const r = canvas.getBoundingClientRect();
      const reach = (44 * canvas.width) / r.width / k;
      let best = -1, bd = Infinity;
      side.quad.forEach((q, i) => { const d0 = dist(q, p); if (d0 < bd) { bd = d0; best = i; } });
      if (bd > reach) return;
      drag = best;
      canvas.setPointerCapture?.(e.pointerId);
      e.preventDefault();
    };
    canvas.onpointermove = (e) => {
      if (drag < 0) return;
      const p = pos(e);
      side.quad[drag] = { x: Math.max(0, Math.min(src.width, p.x)), y: Math.max(0, Math.min(src.height, p.y)) };
      draw();
    };
    canvas.onpointerup = canvas.onpointercancel = () => {
      if (drag < 0) return;
      drag = -1;
      onMove?.();
    };
    draw();
    return { draw };
  }
  // A side from a photo: { file, src, quad, found }
  async function loadSide(file) {
    const src = await decodeMax(file);
    if (!src) throw Object.assign(new Error(t('This picture could not be opened in this browser.')), { mine: 1 });
    const q = findCard(src);
    return { file, src, quad: landscape(q || guessCard(src)), found: !!q };
  }
  window.IdCopy = { CARDS, PAPER, findCard, guessCard, landscape, turn, homography, straighten, cardSide, makePage, pageFiles, editor, loadSide, decodeMax };
})();
