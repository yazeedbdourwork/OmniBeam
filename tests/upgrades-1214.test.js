// Seven upgrades of 2026-12-14: the hidden place (GPS) comes out of photos and videos before they are sent
// (nogps.js, Settings > Privacy), play a video or song from a shared folder without copying it (browse.js,
// service-worker.js /stream/), blur faces and number plates, sharpen and enlarge a photo, clean up the sound
// (super3.js with the models in public/bg/, File tools tabs and Auto blur in the photo editor), send with no
// internet by QR codes (super3.js QrBeam) and take a photo with a paired phone's camera (super3.js RemoteCam).
// The browsers use Chromium's fake camera.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { test, expect } = require('@playwright/test');
const { openDevice, card, menu, settingsTab, sendAndReceive } = require('./helpers');

const ROOT = path.join(__dirname, '..');
const ANDROID = 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36';

let devices = [];
test.afterEach(async () => {
  for (const d of devices) await d.close();
  devices = [];
});
const open = async (browser, name, opts = {}) => { const d = await openDevice(browser, name, opts); devices.push(d); return d; };
const pairing = (secret, name) => JSON.stringify([{ secret, name, at: Date.now(), seen: Date.now(), auto: false, trusted: true }]);

// A JPEG with an EXIF GPS part (latitude 51° 30' N), as phones write it. The picture itself is a few bytes only.
function gpsJpeg() {
  const le16 = (n) => { const b = Buffer.alloc(2); b.writeUInt16LE(n); return b; };
  const le32 = (n) => { const b = Buffer.alloc(4); b.writeUInt32LE(n); return b; };
  const entry = (tag, type, count, value) => Buffer.concat([le16(tag), le16(type), le32(count), value]);
  // TIFF: header (8), IFD0 with 1 entry (2 + 12 + 4) at 8, GPS IFD at 26 with 2 entries (2 + 24 + 4), rationals at 56
  const tiff = Buffer.concat([
    Buffer.from('II'), le16(42), le32(8),
    le16(1), entry(0x8825, 4, 1, le32(26)), le32(0),
    le16(2), entry(1, 2, 2, Buffer.from('N\0\0\0')), entry(2, 5, 3, le32(56)), le32(0),
    le32(51), le32(1), le32(30), le32(1), le32(0), le32(1),
  ]);
  const app1 = Buffer.concat([Buffer.from('Exif\0\0'), tiff]);
  const seg = Buffer.concat([Buffer.from([0xff, 0xe1]), Buffer.from([(app1.length + 2) >> 8, (app1.length + 2) & 255]), app1]);
  return Buffer.concat([Buffer.from([0xff, 0xd8]), seg, Buffer.from([0xff, 0xda, 0, 2]), crypto.randomBytes(200), Buffer.from([0xff, 0xd9])]);
}

// ---------- 1. The hidden place comes out of photos before they are sent ----------
test('photo location: a sent photo arrives without its GPS place, and Settings can keep it', async ({ browser }) => {
  const a = await open(browser, 'Test Sender');
  const b = await open(browser, 'Test Getter');
  const jpg = gpsJpeg();
  expect(jpg.includes(Buffer.from('N\0\0\0'))).toBe(true);
  const got = await sendAndReceive(a, b, [{ name: 'beach.jpg', mimeType: 'image/jpeg', buffer: jpg }]);
  expect(got.name).toBe('beach.jpg');
  expect(got.buf.length).toBe(jpg.length); // same size, the picture untouched
  expect(got.buf.subarray(-202).equals(jpg.subarray(-202))).toBe(true);
  expect(got.buf.includes(Buffer.from('N\0\0\0'))).toBe(false); // the place is gone
  // In Settings, Privacy (on by default); turned off, the photo goes as it is
  await menu(a.page, 'btn-settings');
  await settingsTab(a.page, 'privacy');
  const box = a.page.locator('#nogps-on');
  await expect(box).toBeChecked();
  await expect(a.page.locator('#set-nogps')).toContainText('Remove the place from photos and videos before sending');
  await box.uncheck();
  expect(await a.page.evaluate(() => localStorage.getItem('omnibeam-nogps'))).toBe('0');
  await a.page.keyboard.press('Escape');
  const kept = await sendAndReceive(a, b, [{ name: 'harbour.jpg', mimeType: 'image/jpeg', buffer: jpg }]);
  expect(kept.buf.equals(jpg)).toBe(true);
  // A file that isn't a photo or video is never changed
  const same = await a.page.evaluate(async (bytes) => {
    await loadScript('/nogps.js?v=1');
    const f = new File([new Uint8Array(bytes)], 'notes.txt', { type: 'text/plain' });
    return (await window.NoGps.clean(f)) === f;
  }, [...jpg]);
  expect(same).toBe(true);
  expect(a.errors).toEqual([]);
});

// ---------- 2. Play from a shared folder ----------
function fakeFolderWithSong() {
  // A 30-second WAV tone, made here
  const rate = 8000, n = rate * 30;
  const buf = new ArrayBuffer(44 + n * 2);
  const v = new DataView(buf);
  const str = (o, s) => [...s].forEach((c, i) => v.setUint8(o + i, c.charCodeAt(0)));
  str(0, 'RIFF'); v.setUint32(4, 36 + n * 2, true); str(8, 'WAVE'); str(12, 'fmt ');
  v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true); v.setUint32(24, rate, true);
  v.setUint32(28, rate * 2, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true); str(36, 'data'); v.setUint32(40, n * 2, true);
  for (let i = 0; i < n; i++) v.setInt16(44 + i * 2, Math.round(Math.sin(i / 8) * 8000), true);
  const files = { 'song.wav': new File([buf], 'song.wav', { type: 'audio/wav' }), 'notes.txt': new File(['hi'], 'notes.txt', { type: 'text/plain' }) };
  const dir = {
    kind: 'directory', name: 'Music',
    async *entries() { for (const [k, f] of Object.entries(files)) yield [k, { kind: 'file', name: k, async getFile() { return f; } }]; },
    async getDirectoryHandle() { throw new DOMException('no', 'NotFoundError'); },
    async getFileHandle(k) { if (!files[k]) throw new DOMException('no', 'NotFoundError'); return { kind: 'file', name: k, async getFile() { return files[k]; } }; },
    async queryPermission() { return 'granted'; },
    async requestPermission() { return 'granted'; },
  };
  window.showDirectoryPicker = async () => dir;
}

test('play from a shared folder: the phone plays a song from the computer without copying it, and the computer is told', async ({ browser }) => {
  const secret = crypto.randomBytes(32).toString('hex');
  const pc = await open(browser, 'Test Laptop', { storage: { 'omnibeam-paired': pairing(secret, 'Test Phone') } });
  await pc.page.evaluate(fakeFolderWithSong);
  const phone = await open(browser, 'Test Phone', { storage: { 'omnibeam-paired': pairing(secret, 'Test Laptop') } });
  await menu(pc.page, 'btn-fshare');
  const share = pc.page.locator('#dlg-fshare');
  await share.locator('[data-act=pick]').click();
  await expect(share.locator('.fs-state')).toHaveText('Sharing: Music');
  await share.locator('[data-act=close]').click();

  const laptop = await card(phone.page, 'Test Laptop');
  await laptop.hover();
  await laptop.locator('[data-act=more]').click();
  await phone.page.locator('#dlg-actions [data-act=browse]').click();
  const look = phone.page.locator('#dlg-browse');
  await expect(look.locator('.fs-list li')).toHaveCount(2);
  // ▶ only next to the song
  await expect(look.locator('.fs-play')).toHaveCount(1);
  await look.locator('.fs-play').click();
  const player = phone.page.locator('#dlg-play');
  await expect(player).toBeVisible();
  await expect(player.locator('#play-title')).toHaveText('song.wav');
  await expect(player.locator('[data-k=play-state]')).toContainText('Test Laptop');
  await expect.poll(() => phone.page.evaluate(() => document.querySelector('#dlg-play video').duration || 0), { timeout: 30000 }).toBeGreaterThan(25);
  await expect(pc.page.locator('#toast')).toContainText('Test Phone is playing song.wav from your shared folder');
  // Nothing was received as a file
  await expect(phone.page.locator('#dlg-received')).toBeHidden();
  // The place is kept for next time
  await phone.page.evaluate(() => { const v = document.querySelector('#dlg-play video'); v.currentTime = 15; });
  await player.locator('[data-act=play-close]').click();
  expect(await phone.page.evaluate(() => localStorage.getItem('omnibeam-playpos'))).toContain('song.wav');
  expect(phone.errors).toEqual([]);
  expect(pc.errors).toEqual([]);
});

test('play from a shared folder: the service worker answers byte ranges from the page', async ({ page }) => {
  await page.goto('/');
  await page.evaluate(() => navigator.serviceWorker.ready);
  await page.reload();
  await expect.poll(() => page.evaluate(() => !!navigator.serviceWorker.controller)).toBe(true);
  const r = await page.evaluate(async () => {
    const data = new TextEncoder().encode('0123456789abcdefghij');
    navigator.serviceWorker.addEventListener('message', (e) => {
      if (e.data?.t !== 'omni-stream' || e.data.sid !== 'abcd1234') return;
      const { s, e: end } = e.data;
      const last = Math.min(end, data.length - 1);
      e.ports[0].postMessage({ ok: true, s, size: data.length, type: 'text/plain', buf: data.slice(s, last + 1).buffer });
    });
    const res = await fetch('/stream/abcd1234/test.txt', { headers: { Range: 'bytes=5-9' } });
    return { status: res.status, range: res.headers.get('content-range'), text: await res.text() };
  });
  // (the page side of this is browse.js; this checks the worker's part on its own)
  if (r.status !== 206) console.log('stream answer', r);
  expect(r.status).toBe(206);
  expect(r.range).toBe('bytes 5-9/20');
  expect(r.text).toBe('56789');
});

// ---------- 3. Blur faces, sharpen, clean up the sound ----------
test('file tools: blur faces and number plates, sharpen and enlarge, clean up the sound all run on this device', async ({ browser }) => {
  test.setTimeout(180000);
  const a = await open(browser, 'Test Tools');
  await a.page.evaluate(() => loadFileTools().then(() => window.FileTools.open(null, 'faces')));
  const dlg = a.page.locator('#dlg-ftools');
  await expect(dlg.locator('[data-tab=faces]')).toHaveText('Blur faces and number plates');
  await expect(dlg.locator('[data-tab=faces]')).toHaveAttribute('aria-selected', 'true');
  await expect(dlg.locator('[data-tab=sharp]')).toHaveText('Sharpen and enlarge a photo');
  await expect(dlg.locator('#ft-fcface')).toBeChecked();
  await expect(dlg.locator('#ft-fcplate')).toBeChecked();

  const r = await a.page.evaluate(async () => {
    await window.loadSuper3();
    const S = window.Super3;
    // A plain picture: the face and plate models load and run, and find nothing
    const c = document.createElement('canvas');
    c.width = 640; c.height = 480;
    const g = c.getContext('2d');
    const grad = g.createLinearGradient(0, 0, 640, 480);
    grad.addColorStop(0, '#3a6'); grad.addColorStop(1, '#68c');
    g.fillStyle = grad; g.fillRect(0, 0, 640, 480);
    const areas = await S.findAreas(c);
    // Blurring a box changes those pixels only
    for (let i = 0; i < 400; i++) { g.fillStyle = i % 2 ? '#000' : '#fff'; g.fillRect((i * 37) % 640, (i * 53) % 480, 9, 9); }
    const before = g.getImageData(100, 100, 120, 80).data.slice();
    const outside = g.getImageData(400, 300, 40, 40).data.slice();
    S.pixelate(g, { x: 100, y: 100, w: 120, h: 80 }, 640, 480);
    const after = g.getImageData(100, 100, 120, 80).data;
    let changed = 0;
    for (let i = 0; i < after.length; i++) if (after[i] !== before[i]) changed++;
    const same = g.getImageData(400, 300, 40, 40).data.every((v, i) => v === outside[i]);
    // Blur them: a file comes back, named so
    const blob = await new Promise((res) => c.toBlob(res, 'image/jpeg', 0.9));
    const blurred = await S.blurFiles([new File([blob], 'street.jpg', { type: 'image/jpeg' })]);
    // Sharpen and enlarge: 4× wider and taller
    const s = document.createElement('canvas');
    s.width = 48; s.height = 32;
    s.getContext('2d').drawImage(c, 0, 0, 48, 32);
    const small = await new Promise((res) => s.toBlob(res, 'image/png'));
    const big = await S.sharpen(new File([small], 'small.png', { type: 'image/png' }));
    const bmp = await createImageBitmap(big);
    return { areas: areas.length, changed, same, blurred: blurred.files.map((f) => f.name), found: blurred.found, big: [bmp.width, bmp.height], bigName: big.name };
  });
  expect(r.areas).toBe(0);
  expect(r.changed).toBeGreaterThan(1000);
  expect(r.same).toBe(true);
  expect(r.blurred).toEqual(['street (blurred).jpg']);
  expect(r.found).toBe(0);
  expect(r.big).toEqual([192, 128]);
  expect(r.bigName).toMatch(/small \(sharper\)\.(png|jpg)/);

  // Clean up the sound: steady noise is turned down, the length stays the same
  const s = await a.page.evaluate(async () => {
    const rate = 48000, n = rate * 3;
    const noise = new Float32Array(n);
    let seed = 7;
    for (let i = 0; i < n; i++) { seed = (seed * 1103515245 + 12345) >>> 0; noise[i] = ((seed / 4294967296) - 0.5) * 0.2; }
    const clean = await window.Super3.denoise(noise);
    const energy = (x, from) => { let e = 0; for (let i = from; i < x.length; i++) e += x[i] * x[i]; return e; };
    // The file version (a WAV in, a sound file out)
    const buf = new ArrayBuffer(44 + n * 2);
    const v = new DataView(buf);
    const str = (o, t) => [...t].forEach((ch, i) => v.setUint8(o + i, ch.charCodeAt(0)));
    str(0, 'RIFF'); v.setUint32(4, 36 + n * 2, true); str(8, 'WAVE'); str(12, 'fmt ');
    v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true); v.setUint32(24, rate, true);
    v.setUint32(28, rate * 2, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true); str(36, 'data'); v.setUint32(40, n * 2, true);
    for (let i = 0; i < n; i++) v.setInt16(44 + i * 2, Math.round(noise[i] * 32767), true);
    const out = await window.Super3.cleanSound(new File([buf], 'voice.wav', { type: 'audio/wav' }));
    const dec = await new AudioContext().decodeAudioData(await out.arrayBuffer());
    return { len: clean.length, before: energy(noise, rate), after: energy(clean, rate), name: out.name, dur: dec.duration };
  });
  expect(s.len).toBe(48000 * 3);
  expect(s.after).toBeLessThan(s.before / 4);
  expect(s.name).toMatch(/^voice \(clean sound\)\.(m4a|wav)$/);
  expect(Math.abs(s.dur - 3)).toBeLessThan(0.2);
  expect(a.errors).toEqual([]);
});

test('photo editor: Auto blur is next to Blur', async () => {
  const code = fs.readFileSync(path.join(ROOT, 'public/edit.js'), 'utf8');
  expect(code).toContain("tool('auto', 'Auto blur')");
  expect(code).toContain('Super3.findAreas');
});

// ---------- 4. Send with no internet: QR codes ----------
test('send with no internet: the codes shown can be read back into the same text, and a wrong set is refused', async ({ browser }) => {
  const a = await open(browser, 'Test QR');
  await menu(a.page, 'menu-qrbeam');
  const dlg = a.page.locator('#dlg-qrbeam');
  await expect(dlg).toBeVisible();
  await expect(dlg.locator('#qb-title')).toHaveText('Send with no internet (QR codes)');
  const text = 'Wi-Fi password: ' + 'correct horse battery staple '.repeat(30);
  await dlg.locator('[data-k=text]').fill(text);
  await dlg.locator('[data-act=show]').click();
  await expect(dlg.locator('.qb-show')).toBeVisible();
  await expect(dlg.locator('[data-k=sending]')).toContainText('Code ');
  // Read every code off the screen with the same reader the camera uses, until all are in
  const back = await a.page.evaluate(async () => {
    await loadScript('/jsqr.js?v=1.4.0');
    const cv = document.querySelector('#dlg-qrbeam .qb-show canvas');
    const col = window.QrBeam.collector();
    const t0 = Date.now();
    while (!col.done() && Date.now() - t0 < 30000) {
      const g = cv.getContext('2d');
      const img = g.getImageData(0, 0, cv.width, cv.height);
      const code = window.jsQR(img.data, img.width, img.height);
      if (code) col.add(code.data);
      await new Promise((r) => setTimeout(r, 60));
    }
    const { meta, bytes } = await col.result();
    // A code from another send is not mixed in; a broken set is refused
    const other = await window.QrBeam.frames({ k: 't' }, new TextEncoder().encode('other words '.repeat(200)));
    const bad = window.QrBeam.collector();
    // One letter in the middle of one code is read wrong
    other.forEach((f, i) => bad.add(i === 2 ? f.slice(0, -20) + (f.at(-20) === 'A' ? 'B' : 'A') + f.slice(-19) : f));
    let refused = '';
    try { await bad.result(); } catch (e) { refused = e.message; }
    return { n: col.n, meta, text: new TextDecoder().decode(bytes), refused };
  });
  expect(back.n).toBeGreaterThan(1);
  expect(back.text).toBe(text);
  expect(back.refused).toBe('The codes did not add up. Try again.');
  // Receive: the camera opens
  await dlg.locator('[data-tab=get]').click();
  await expect(dlg.locator('[data-pane=get]')).toBeVisible();
  await expect.poll(() => a.page.evaluate(() => document.querySelector('#dlg-qrbeam .qb-cam video').videoWidth || 0), { timeout: 20000 }).toBeGreaterThan(0);
  await dlg.locator('[data-act=close]').click();
  expect(a.errors).toEqual([]);
});

// ---------- 5. Take a photo with a paired phone's camera ----------
test("phone camera: the computer asks, the phone allows, a full photo arrives on the computer and a copy stays", async ({ browser }) => {
  const secret = crypto.randomBytes(32).toString('hex');
  const pc = await open(browser, 'Test Laptop', { storage: { 'omnibeam-paired': pairing(secret, 'Test Phone') } });
  const phone = await open(browser, 'Test Phone', { userAgent: ANDROID, storage: { 'omnibeam-paired': pairing(secret, 'Test Laptop') } });
  const c = await card(pc.page, 'Test Phone');
  await c.hover();
  await c.locator('[data-act=more]').click();
  const btn = pc.page.locator('#dlg-actions [data-act=rcam]');
  await expect(btn).toBeVisible();
  await expect(btn).toHaveText('Take a photo with its camera');
  await btn.click();
  const view = pc.page.locator('#dlg-rcam');
  await expect(view.locator('#rc-title')).toHaveText('Camera of Test Phone');
  await expect(view.locator('[data-k=state]')).toContainText('Asking Test Phone');

  const ask = phone.page.locator('#dlg-rcam-ask');
  await expect(ask).toContainText('Test Laptop wants to take photos');
  await ask.locator('[data-act=yes]').click();
  await expect(phone.page.locator('#dlg-rcam-cam')).toBeVisible();
  await expect(view.locator('[data-act=shoot]')).toBeEnabled({ timeout: 20000 });
  // Live pictures come through
  await expect.poll(() => pc.page.evaluate(() => (document.querySelector('#dlg-rcam .rc-view img').getAttribute('src') || '').slice(0, 23)), { timeout: 20000 }).toBe('data:image/jpeg;base64,');
  await view.locator('[data-act=shoot]').click();
  // It arrives without asking: this computer asked for it
  const got = pc.page.locator('#dlg-received');
  await expect(got).toBeVisible({ timeout: 30000 });
  await expect(pc.page.locator('#dlg-request')).toBeHidden();
  await expect(got).toContainText('.jpg');
  await expect(phone.page.locator('#dlg-rcam-cam .rc-shots img')).toHaveCount(1);
  // The computer closes: the phone's camera stops
  await got.locator('[data-act=close]').click().catch(() => {});
  await view.locator('[data-act=close]').click();
  await expect(phone.page.locator('#dlg-rcam-cam')).toBeHidden();
  expect(pc.errors).toEqual([]);
  expect(phone.errors).toEqual([]);
});

test('phone camera: saying no is shown, and a photo nobody asked for still needs Accept', async ({ browser }) => {
  const secret = crypto.randomBytes(32).toString('hex');
  const pc = await open(browser, 'Test Laptop', { storage: { 'omnibeam-paired': pairing(secret, 'Test Phone') } });
  const phone = await open(browser, 'Test Phone', { userAgent: ANDROID, storage: { 'omnibeam-paired': pairing(secret, 'Test Laptop') } });
  await card(pc.page, 'Test Phone');
  await pc.page.evaluate(() => window.loadSuper3().then(() => window.RemoteCam.open([...peers.values()].find((p) => p.info.name === 'Test Phone'))));
  await phone.page.locator('#dlg-rcam-ask [data-act=no]').click();
  await expect(pc.page.locator('#dlg-rcam [data-k=state]')).toHaveText('Test Phone said no.');
  await expect(pc.page.locator('#dlg-rcam [data-act=shoot]')).toBeDisabled();
  expect(await pc.page.evaluate(() => window.RemoteCam.wanted('x', 'f'.repeat(32)))).toBe(false);
});

// ---------- 6. Words in 20 languages, How to Use, What's new ----------
test("the new words are in all 20 languages, How to Use has the seven new entries, and What's new lists them", async ({ request }) => {
  const keys = JSON.parse(fs.readFileSync(path.join(__dirname, 'upgrades-1214.keys.json'), 'utf8'));
  const langs = fs.readdirSync(path.join(ROOT, 'public/lang')).filter((f) => f.endsWith('.js'));
  expect(langs.length).toBe(19);
  for (const f of langs) {
    const pack = require(path.join(ROOT, 'public/lang', f));
    for (const k of keys) {
      expect(pack.strings[k], `${f}: ${k}`).toBeTruthy();
      for (const ph of k.match(/\{\w+\}/g) || []) expect(pack.strings[k], `${f}: ${k}`).toContain(ph);
    }
  }
  const ids = ['photo-place', 'play-from-folder', 'blur-faces', 'sharpen-photo', 'clean-sound', 'qr-send', 'phone-camera'];
  for (const code of ['', '/ar', '/ja', '/fa', '/pl']) {
    const html = await (await request.get(`${code}/how-to-use`)).text();
    for (const id of ids) expect(html, `${code} ${id}`).toContain(`id="${id}"`);
  }
  const info = fs.readFileSync(path.join(ROOT, 'public/parts/info.html'), 'utf8');
  for (const k of ['Photo location:', 'Play from a shared folder:', 'Blur faces and number plates:', 'Sharpen and enlarge a photo:', 'Clean up the sound:', 'Send with no internet:', 'Take a photo with another phone:']) {
    expect(info).toContain(`<span class="em">${k}</span>`);
  }
  const news = fs.readFileSync(path.join(ROOT, 'public/news.js'), 'utf8');
  expect(news).toContain('no longer give away where they were taken');
  expect((fs.readFileSync(path.join(ROOT, 'public/app.js'), 'utf8').match(/const NEWS_ID = '([\w-]+)'/) || [])[1] >= '2026-12-14').toBe(true); // a later NEWS_ID is fine (dates compare as text)
});
