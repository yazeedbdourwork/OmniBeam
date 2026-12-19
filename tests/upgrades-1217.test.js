// 2026-12-17: seven upgrades people ask for. On share link pages: a Virus check (the file's SHA-256 worked out on the
// device, looked up on VirusTotal by that fingerprint only), previews of camera RAW photos (the JPEG inside, turned
// the way the camera was held) and of 3D models (three.js), and Play all for links with songs (cover art, next,
// shuffle). In the app: a link upload that stopped carries on where it stopped when the same files are picked again,
// and File tools > Photos on a map. In event albums: Find me (a selfie, and only the photos with that face).
// Every link here is made from an address of its own (X-Forwarded-For), so the other link tests keep their limits.
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const crypto = require('crypto');
const { test, expect } = require('@playwright/test');
const { openDevice, menu } = require('./helpers');

const ROOT = path.join(__dirname, '..');
const FIX = path.join(__dirname, 'fixtures');
const PART = 4 * 1024 * 1024;
let devices = [];
test.afterEach(async () => {
  for (const d of devices) await d.close();
  devices = [];
});
const open = async (browser, name, ip, opts = {}) => {
  const d = await openDevice(browser, name, opts);
  devices.push(d);
  if (ip) await d.page.context().setExtraHTTPHeaders({ 'X-Forwarded-For': ip });
  return d;
};
const ivFor = (n, meta = false) => { const v = Buffer.alloc(12); v[0] = meta ? 1 : 0; v.writeUInt32BE(n, 8); return v; };
const seal = (key, iv, data) => {
  const c = crypto.createCipheriv('aes-128-gcm', key, iv);
  return Buffer.concat([c.update(data), c.final(), c.getAuthTag()]);
};
const unseal = (key, iv, buf) => {
  const d = crypto.createDecipheriv('aes-128-gcm', key, iv);
  d.setAuthTag(buf.subarray(buf.length - 16));
  return Buffer.concat([d.update(buf.subarray(0, buf.length - 16)), d.final()]);
};
// A link made the way drop.js makes one. files: [{ name, type, data }]
async function makeLink(request, ip, files) {
  const key = crypto.randomBytes(16);
  const all = Buffer.concat(files.map((f) => f.data));
  const meta = seal(key, ivFor(0, true), Buffer.from(JSON.stringify({ files: files.map((f) => ({ name: f.name, type: f.type, size: f.data.length })) }))).toString('base64url');
  const headers = { 'X-Forwarded-For': ip };
  const c = await (await request.post('/api/drop', { headers, data: { size: all.length, hours: 1, meta } })).json();
  for (let n = 0; n < Math.max(1, Math.ceil(all.length / PART)); n++) {
    const r = await request.put(`/api/drop/${c.id}/${n}`, { headers: { ...headers, 'X-Drop-Token': c.token, 'Content-Type': 'application/octet-stream' }, data: seal(key, ivFor(n), all.subarray(n * PART, (n + 1) * PART)) });
    expect(r.ok()).toBe(true);
  }
  return `/d/${c.id}#${key.toString('base64url')}`;
}
// The link's page in a browser of its own (nothing from outside this server)
async function linkPage(browser, url) {
  const context = await browser.newContext({ acceptDownloads: true });
  await context.addInitScript(() => localStorage.setItem('omnibeam-lang', 'en'));
  await context.route(/^https?:\/\/(?!localhost[:/])/, (route) => route.abort());
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  devices.push({ close: () => context.close() });
  await page.goto(url);
  return { page, errors };
}
// A small real PNG (w x h)
function png(w, h, [r, g, b]) {
  const tab = [];
  for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; tab[n] = c >>> 0; }
  const crc = (buf) => { let c = ~0; for (const x of buf) c = tab[(c ^ x) & 255] ^ (c >>> 8); return (~c) >>> 0; };
  const chunk = (type, data) => {
    const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
    const body = Buffer.concat([Buffer.from(type), data]);
    const sum = Buffer.alloc(4); sum.writeUInt32BE(crc(body));
    return Buffer.concat([len, body, sum]);
  };
  const head = Buffer.alloc(13); head.writeUInt32BE(w); head.writeUInt32BE(h, 4); head[8] = 8; head[9] = 2;
  const row = Buffer.concat([Buffer.from([0]), Buffer.from(Array.from({ length: w }, () => [r, g, b]).flat())]);
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', head), chunk('IDAT', zlib.deflateSync(Buffer.concat(Array.from({ length: h }, () => row)))), chunk('IEND', Buffer.alloc(0))]);
}
// A short WAV tone
function wav(seconds, hz) {
  const rate = 8000, n = Math.round(rate * seconds);
  const b = Buffer.alloc(44 + n * 2);
  b.write('RIFF', 0); b.writeUInt32LE(36 + n * 2, 4); b.write('WAVEfmt ', 8); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22);
  b.writeUInt32LE(rate, 24); b.writeUInt32LE(rate * 2, 28); b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34); b.write('data', 36); b.writeUInt32LE(n * 2, 40);
  for (let i = 0; i < n; i++) b.writeInt16LE(Math.round(Math.sin((2 * Math.PI * hz * i) / rate) * 8000), 44 + i * 2);
  return b;
}
// An ID3v2.3 tag with a cover picture (APIC)
function id3Cover(pic) {
  const body = Buffer.concat([Buffer.from([0]), Buffer.from('image/png\0'), Buffer.from([3, 0]), pic]);
  const frame = Buffer.concat([Buffer.from('APIC'), Buffer.from([body.length >>> 24, (body.length >> 16) & 255, (body.length >> 8) & 255, body.length & 255, 0, 0]), body]);
  const n = frame.length;
  return Buffer.concat([Buffer.from([0x49, 0x44, 0x33, 3, 0, 0, (n >> 21) & 127, (n >> 14) & 127, (n >> 7) & 127, n & 127]), frame]);
}
// A JPEG with a place saved (EXIF GPS), made from a JPEG without one
function withGps(jpeg, lat, lon) {
  const t = [];
  const u16 = (v) => { const b = Buffer.alloc(2); b.writeUInt16LE(v); return b; };
  const u32 = (v) => { const b = Buffer.alloc(4); b.writeUInt32LE(v); return b; };
  const entry = (tag, type, count, value) => Buffer.concat([u16(tag), u16(type), u32(count), value]);
  // header 8, IFD0 at 8: 1 entry (2 + 12 + 4 = 18) -> GPS IFD at 26: 4 entries (2 + 48 + 4 = 54) -> rationals at 80
  const dms = (v) => { const a = Math.abs(v); const d = Math.floor(a); const m = Math.floor((a - d) * 60); const s = Math.round(((a - d) * 60 - m) * 60 * 1000); return [d, 1, m, 1, s, 1000]; };
  const rats = Buffer.concat([...dms(lat), ...dms(lon)].map(u32));
  t.push(Buffer.from('II*\0'), u32(8), u16(1), entry(0x8825, 4, 1, u32(26)), u32(0));
  t.push(u16(4), entry(1, 2, 2, Buffer.from(lat < 0 ? 'S\0\0\0' : 'N\0\0\0', 'latin1')), entry(2, 5, 3, u32(80)),
    entry(3, 2, 2, Buffer.from(lon < 0 ? 'W\0\0\0' : 'E\0\0\0', 'latin1')), entry(4, 5, 3, u32(104)), u32(0), rats);
  const tiff = Buffer.concat(t);
  const app1 = Buffer.concat([Buffer.from('Exif\0\0', 'latin1'), tiff]);
  const len = Buffer.alloc(2); len.writeUInt16BE(app1.length + 2);
  return Buffer.concat([jpeg.subarray(0, 2), Buffer.from([0xff, 0xe1]), len, app1, jpeg.subarray(2)]);
}
// A JPEG made by the browser: w x h, left half red, right half blue
const jpegOf = async (page, w, h) => Buffer.from(await page.evaluate(async ([w, h]) => {
  const c = Object.assign(document.createElement('canvas'), { width: w, height: h });
  const g = c.getContext('2d');
  g.fillStyle = '#e02020'; g.fillRect(0, 0, w / 2, h);
  g.fillStyle = '#2040e0'; g.fillRect(w / 2, 0, w / 2, h);
  const b = new Uint8Array(await (await new Promise((r) => c.toBlob(r, 'image/jpeg', 0.9))).arrayBuffer());
  let s = '';
  for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode(...b.subarray(i, i + 0x8000));
  return btoa(s);
}, [w, h]), 'base64');

// ---------- 1. Virus check ----------
test('virus check: the link page works out each file\'s SHA-256 on the device and links to VirusTotal by that fingerprint only', async ({ browser, request, page }) => {
  const data = crypto.randomBytes(300000);
  const url = await makeLink(request, '203.0.113.171', [{ name: 'setup.exe', type: 'application/octet-stream', data }, { name: 'readme.txt', type: 'text/plain', data: Buffer.from('hello') }]);
  const { page: p, errors } = await linkPage(browser, url);
  const row = p.locator('#drop-files li').first();
  await expect(row.locator('.vt')).toHaveText(/Virus check/);
  await row.locator('.vt').click();
  const want = crypto.createHash('sha256').update(data).digest('hex');
  await expect(row.locator('.vt-hash')).toHaveText(want, { timeout: 20000 });
  await expect(row.locator('.vt-go')).toHaveAttribute('href', `https://www.virustotal.com/gui/file/${want}`);
  await expect(row.locator('.vt-note')).toContainText('never the file');
  // A second tap closes it, a third shows the same fingerprint again without fetching
  await row.locator('.vt').click();
  await expect(row.locator('.vt-box')).toHaveCount(0);
  await row.locator('.vt').click();
  await expect(row.locator('.vt-hash')).toHaveText(want);
  // The JS SHA-256 (used for files too big for the browser's own) gives the same answers
  const sums = await p.evaluate(async () => {
    const out = [];
    for (const n of [0, 1, 55, 56, 64, 1000, 70001]) {
      const b = new Uint8Array(n).map((_, i) => (i * 31 + 7) & 255);
      const h = window.Sha256.create();
      h.update(b.subarray(0, n >> 1)); h.update(b.subarray(n >> 1));
      out.push([n, h.digest(), window.Sha256.hex(b)]);
    }
    return out;
  });
  for (const [n, a, b] of sums) {
    const want2 = crypto.createHash('sha256').update(Buffer.from(Array.from({ length: n }, (_, i) => (i * 31 + 7) & 255))).digest('hex');
    expect(b, `${n} bytes`).toBe(want2);
    expect(a, `${n} bytes in two pieces`).toBe(want2);
  }
  expect(errors).toEqual([]);
});

// ---------- 2 + 3. RAW and 3D previews ----------
test('previews: a camera RAW shows the JPEG inside it, turned the way the camera was held; a 3D model can be turned', async ({ browser, request, page }) => {
  test.setTimeout(90000);
  // A RAW file: a TIFF block saying "turned 90°" (Orientation 6), then the camera's 320 x 200 JPEG preview
  const jpeg = await jpegOf(page, 320, 200);
  const tiff = Buffer.alloc(64);
  tiff.write('II*\0', 0, 'latin1'); tiff.writeUInt32LE(8, 4); tiff.writeUInt16LE(1, 8);
  tiff.writeUInt16LE(0x0112, 10); tiff.writeUInt16LE(3, 12); tiff.writeUInt32LE(1, 14); tiff.writeUInt16LE(6, 18);
  const raw = Buffer.concat([tiff, crypto.randomBytes(5000).map((x) => x & 0x7f), jpeg, crypto.randomBytes(3000).map((x) => x & 0x7f)]);
  // A 3D model: a pyramid of 4 triangles
  const v = [[0, 0, 0], [10, 0, 0], [0, 10, 0], [0, 0, 10]];
  const faces = [[0, 2, 1], [0, 1, 3], [0, 3, 2], [1, 2, 3]];
  const stl = 'solid p\n' + faces.map((f) => `facet normal 0 0 0\n outer loop\n${f.map((i) => `  vertex ${v[i].join(' ')}`).join('\n')}\n endloop\nendfacet`).join('\n') + '\nendsolid p\n';
  const url = await makeLink(request, '203.0.113.172', [{ name: 'DSC_0042.NEF', type: '', data: raw }, { name: 'bracket.stl', type: '', data: Buffer.from(stl) }]);
  const { page: p, errors } = await linkPage(browser, url);
  const rows = p.locator('#drop-files li');
  await rows.nth(0).locator('.pv', { hasText: 'Preview' }).click();
  const img = p.locator('#drop-view-body img.dv-raw');
  await expect(img).toBeVisible({ timeout: 20000 });
  await expect.poll(() => img.evaluate((i) => [i.naturalWidth, i.naturalHeight])).toEqual([200, 320]);
  // Turned clockwise: the red (left) half is now on top
  const top = await img.evaluate((i) => { const c = document.createElement('canvas'); c.width = 200; c.height = 320; const g = c.getContext('2d'); g.drawImage(i, 0, 0); return [...g.getImageData(100, 40, 1, 1).data.slice(0, 3), ...g.getImageData(100, 280, 1, 1).data.slice(0, 3)]; });
  expect(top[0]).toBeGreaterThan(150); expect(top[2]).toBeLessThan(100);
  expect(top[5]).toBeGreaterThan(150); expect(top[3]).toBeLessThan(100);
  await expect(p.locator('#drop-view-body .dv-note')).toContainText('Camera RAW photo');
  await p.locator('#drop-view-close').click();
  // The 3D model
  await rows.nth(1).locator('.pv', { hasText: 'Preview' }).click();
  const m = p.locator('#drop-view-body .m3d');
  await expect(m).toBeVisible({ timeout: 30000 });
  await expect(m).toContainText('4 triangles');
  await expect(m).toContainText('10 × 10 × 10');
  await expect(m.locator('button', { hasText: 'Turn by itself' })).toHaveAttribute('aria-pressed', 'true');
  await m.locator('button', { hasText: 'Turn by itself' }).click();
  await expect(m.locator('button', { hasText: 'Turn by itself' })).toHaveAttribute('aria-pressed', 'false');
  await expect(p.locator('#drop-view-body .dv-note')).toContainText('3D model');
  // The RAW finder leaves out the lossless JPEGs (the sensor data) and finds nothing in random bytes
  const found = await p.evaluate(() => {
    const b = new Uint8Array([0xff, 0xd8, 0xff, 0xc3, 0, 11, 8, 0, 200, 1, 64, 1, 1, 0x11, 0, 0xff, 0xda, 0, 8, 1, 1, 0, 0, 0, 0, 1, 2, 0xff, 0xd9]);
    return window.RawPreview.find(b).length;
  });
  expect(found).toBe(0);
  expect(errors).toEqual([]);
});

// ---------- 4. Play all ----------
test('play all: a link with songs plays them one after another, with the cover inside the song, next and shuffle', async ({ browser, request }) => {
  const cover = png(40, 40, [250, 180, 20]);
  const url = await makeLink(request, '203.0.113.173', [
    { name: '01 Alpha.mp3', type: 'audio/mpeg', data: Buffer.concat([id3Cover(cover), wav(0.4, 440)]) },
    { name: '02 Beta.wav', type: 'audio/wav', data: wav(0.4, 660) },
    { name: 'notes.txt', type: 'text/plain', data: Buffer.from('lyrics') },
    { name: '03 Gamma.wav', type: 'audio/wav', data: wav(0.4, 880) },
  ]);
  const { page: p, errors } = await linkPage(browser, url);
  const box = p.locator('#drop-play');
  await expect(box).toBeVisible();
  await expect(box.locator('.pl-list li')).toHaveCount(3);
  await expect(box.locator('[data-pl=play]')).toContainText('Play all (3 songs)');
  await box.locator('[data-pl=play]').click();
  await expect(box.locator('.pl-title')).toHaveText('01 Alpha');
  await expect(box.locator('.pl-pos')).toHaveText('Song 1 of 3');
  await expect(box.locator('.pl-cover img')).toBeVisible();
  await expect.poll(() => box.locator('.pl-cover img').evaluate((i) => i.naturalWidth)).toBe(40);
  await box.locator('[data-pl=next]').click();
  await expect(box.locator('.pl-title')).toHaveText('02 Beta');
  await expect(box.locator('.pl-cover img')).toHaveCount(0);
  // When a song ends, the next one plays
  await expect.poll(() => box.locator('audio').evaluate((a) => !!a.src)).toBe(true);
  await box.locator('audio').evaluate((a) => a.dispatchEvent(new Event('ended')));
  await expect(box.locator('.pl-title')).toHaveText('03 Gamma');
  await expect(box.locator('.pl-list li.on')).toHaveText('03 Gamma');
  // Shuffle keeps the one playing first
  await box.locator('[data-pl=shuffle]').click();
  await expect(box.locator('[data-pl=shuffle]')).toHaveAttribute('aria-pressed', 'true');
  await expect(box.locator('.pl-pos')).toHaveText(/Song \d of 3/);
  await box.locator('.pl-list li button').first().click();
  await expect(box.locator('.pl-title')).toHaveText('01 Alpha');
  expect(errors).toEqual([]);
});

// ---------- 5. Continue a stopped link upload ----------
test('a link upload that stopped carries on where it stopped when the same files are picked again', async ({ browser, request }) => {
  test.setTimeout(150000);
  const a = await open(browser, 'Resume Laptop', '203.0.113.174');
  const data = crypto.randomBytes(PART * 2 + 12345);
  const file = { name: 'holiday.mov', mimeType: 'video/quicktime', buffer: data };
  // The connection goes while part 1 is sent (every try)
  let sent1 = 0;
  const cut = /\/api\/drop\/[A-Za-z0-9_-]+\/1$/;
  await a.page.route(cut, (route) => { if (route.request().method() === 'PUT') { sent1++; return route.abort('internetdisconnected'); } return route.continue(); });
  await menu(a.page, 'btn-link');
  const dlg = a.page.locator('#dlg-link');
  await expect(dlg).toBeVisible();
  let chooser = a.page.waitForEvent('filechooser');
  await dlg.locator('[data-act=pick]').click();
  await (await chooser).setFiles(file);
  const box = dlg.locator('#link-resume');
  await expect(box).toBeVisible({ timeout: 60000 });
  await expect(box).toContainText('An upload stopped before it finished: holiday.mov');
  expect(sent1).toBeGreaterThan(1);
  // The server kept the link, with the parts it got
  const rec = await a.page.evaluate(() => JSON.parse(localStorage.getItem('omnibeam-link-resume')));
  expect(rec.orig[0]).toMatchObject({ n: 'holiday.mov', s: data.length });
  const state = await (await request.get(`/api/drop/${rec.id}`, { headers: { 'X-Drop-Token': rec.token } })).json();
  expect(state.complete).toBe(false);
  expect(state.parts).toBe(3);
  expect(state.have.sort()).toEqual([0, 2]);
  // Other files are refused
  await a.page.unroute(cut);
  const puts = [];
  a.page.on('request', (r) => { if (r.method() === 'PUT' && /\/api\/drop\//.test(r.url())) puts.push(r.url().split('/').pop()); });
  chooser = a.page.waitForEvent('filechooser');
  await box.locator('[data-act=resume]').click();
  await (await chooser).setFiles({ name: 'other.mov', mimeType: 'video/quicktime', buffer: crypto.randomBytes(1000) });
  await expect(a.page.locator('.toast').last()).toContainText('These aren\'t the same files. Pick: holiday.mov');
  // The same file again: only part 1 is sent, and the link opens to the same bytes
  chooser = a.page.waitForEvent('filechooser');
  await box.locator('[data-act=resume]').click();
  await (await chooser).setFiles(file);
  await expect(a.page.locator('#link-done')).toBeVisible({ timeout: 60000 });
  expect(puts).toEqual(['1']);
  const url = await a.page.locator('#link-url').textContent();
  expect(url).toContain(`/d/${rec.id}#`);
  expect(await a.page.evaluate(() => localStorage.getItem('omnibeam-link-resume'))).toBe(null);
  const key = Buffer.from(url.split('#')[1], 'base64url');
  const info = await (await request.get(`/api/drop/${rec.id}`)).json();
  const meta = JSON.parse(unseal(key, ivFor(0, true), Buffer.from(info.meta, 'base64url')).toString());
  expect(meta.files[0]).toMatchObject({ name: 'holiday.mov', size: data.length });
  const enc = Buffer.from(await (await request.get(`/api/drop/${rec.id}/data`)).body());
  const parts = [];
  for (let n = 0, at = 0; at < enc.length; n++) { const len = Math.min(info.part + 16, enc.length - at); parts.push(unseal(key, ivFor(n), enc.subarray(at, at + len))); at += len; }
  expect(Buffer.concat(parts).equals(data)).toBe(true);
  // Throw it away: a stopped one is deleted on the server
  await a.page.evaluate((r) => localStorage.setItem('omnibeam-link-resume', JSON.stringify({ ...r, at: Date.now() })), rec);
  await a.page.keyboard.press('Escape');
  await menu(a.page, 'btn-link');
  await expect(box).toBeVisible();
  await box.locator('[data-act=resume-drop]').click();
  await expect(box).toBeHidden();
  await expect.poll(async () => (await request.get(`/api/drop/${rec.id}`)).status()).toBe(404);
  expect(a.errors).toEqual([]);
});

// ---------- 6. Photos on a map ----------
test('photos on a map: the places saved in photos are read on the device and shown as pins', async ({ browser }) => {
  const a = await open(browser, 'Map Laptop');
  const plain = await jpegOf(a.page, 160, 120);
  const pics = [
    { name: 'amman1.jpg', mimeType: 'image/jpeg', buffer: withGps(plain, 31.9539, 35.9106) },
    { name: 'amman2.jpg', mimeType: 'image/jpeg', buffer: withGps(plain, 31.9541, 35.9110) },
    { name: 'rio.jpg', mimeType: 'image/jpeg', buffer: withGps(plain, -22.9068, -43.1729) },
    { name: 'noplace.jpg', mimeType: 'image/jpeg', buffer: plain },
  ];
  await menu(a.page, 'btn-ftools');
  const dlg = a.page.locator('#dlg-ftools');
  await dlg.locator('[data-cat=img]').click();
  await dlg.locator('[data-tab=map]').click();
  await expect(dlg.locator('[data-k=pm-about]')).toContainText('OpenStreetMap');
  const chooser = a.page.waitForEvent('filechooser');
  await dlg.locator('[data-s7=pick]').click();
  await (await chooser).setFiles(pics);
  const map = a.page.locator('#dlg-photomap');
  await expect(map).toBeVisible();
  await expect(map.locator('.pm-count')).toHaveText('3 of 4 photos have a place');
  await expect(dlg.locator('.pm-sum')).toHaveText('3 of 4 photos have a place');
  // The south and west signs are kept
  const rio = await a.page.evaluate(async (b64) => {
    const bytes = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
    return window.Super7.placeOf(new File([bytes], 'rio.jpg', { type: 'image/jpeg' }));
  }, pics[2].buffer.toString('base64'));
  expect(rio.lat).toBeCloseTo(-22.9068, 3);
  expect(rio.lon).toBeCloseTo(-43.1729, 3);
  // Amman's two photos are one pin with "2"; zooming in far enough keeps them together (a few metres apart)
  await expect(map.locator('.pm-pin')).toHaveCount(2);
  await expect(map.locator('.pm-pin b')).toHaveText('2');
  await expect(map.locator('.pm-pin[aria-label="2 photos here"]')).toHaveCount(1);
  // A pin shows its photos; the big view links to the place on OpenStreetMap
  await map.locator('.pm-pin[aria-label="rio.jpg"]').click();
  await expect(map.locator('.pm-strip [role=listitem], .pm-strip > *')).toHaveCount(1);
  await map.locator('.pm-strip > *').first().click();
  await expect(map.locator('.pm-big')).toBeVisible();
  await expect(map.locator('.pm-big a[href*="openstreetmap.org"]')).toHaveCount(1);
  // Map pictures come from OpenStreetMap's tile server only
  const tiles = await map.locator('.pm-tiles img').evaluateAll((l) => l.map((i) => i.getAttribute('src')));
  expect(tiles.length).toBeGreaterThan(0);
  for (const s of tiles) expect(s).toMatch(/^https:\/\/tile\.openstreetmap\.org\/\d+\/\d+\/\d+\.png$/);
  expect(a.errors).toEqual([]);
});

// ---------- 7. Find me in the event album ----------
test('find me: a guest\'s selfie shows only the album photos with that face, all on the device', async ({ browser }) => {
  test.setTimeout(180000);
  const host = await open(browser, 'Album Host');
  await menu(host.page, 'btn-album');
  const dlg = host.page.locator('#dlg-album');
  await host.page.fill('#album-name', 'Team day');
  await dlg.locator('[data-act=make]').click();
  await expect(dlg.locator('#album-done')).toBeVisible();
  const url = (await dlg.locator('#album-url').textContent()).replace(/^https?:\/\/[^/]+/, '');
  const context = await browser.newContext();
  devices.push({ close: () => context.close() });
  await context.addInitScript(() => localStorage.setItem('omnibeam-lang', 'en'));
  await context.route(/^https?:\/\/(?!localhost[:/])/, (route) => route.abort());
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  // What leaves the page while Find me looks: only the album's own encrypted pictures and the two face models
  const asked = [];
  page.on('request', (r) => asked.push(r.method() + ' ' + new URL(r.url()).pathname));
  await page.goto(url);
  await expect(page.locator('#ev-findme')).toHaveCount(0); // nothing to look in yet
  await page.setInputFiles('#ev-input', ['fm-obama.jpg', 'fm-biden.jpg', 'fm-two.jpg'].map((f) => path.join(FIX, f)));
  await expect(page.locator('#ev-grid li img')).toHaveCount(3, { timeout: 30000 });
  await expect(page.locator('#ev-findme')).toHaveText(/Find me/);
  await page.locator('#ev-findme').click();
  const panel = page.locator('#ev-findme-box');
  await expect(panel).toBeVisible();
  await expect(panel.locator('.fm-about')).toContainText('nothing is uploaded');
  const since = asked.length;
  await panel.locator('input[data-fm=photo]').setInputFiles(path.join(FIX, 'portrait.jpg'));
  await expect(panel.locator('.fm-state')).toHaveText('You are in 2 photos.', { timeout: 120000 });
  await expect(page.locator('#ev-grid li:visible')).toHaveCount(2);
  const shown = await page.locator('#ev-grid li:visible').evaluateAll((l) => l.map((li) => li.dataset.n));
  expect(shown).toHaveLength(2);
  for (const r of asked.slice(since)) expect(r).toMatch(/^GET (\/bg\/|\/api\/album\/[^/]+(\/\d+\/(thumb|full))?$)/);
  // Show all photos brings them back
  await panel.locator('[data-fm=all]').click();
  await expect(page.locator('#ev-grid li:visible')).toHaveCount(3);
  await expect(panel).toBeHidden();
  // A photo without a face
  await page.locator('#ev-findme').click();
  await panel.locator('input[data-fm=photo]').setInputFiles({ name: 'wall.png', mimeType: 'image/png', buffer: png(300, 300, [200, 200, 200]) });
  await expect(panel.locator('.fm-state')).toContainText('No face was found', { timeout: 60000 });
  expect(errors).toEqual([]);
});

// ---------- Words ----------
test('the new words are in all 19 languages; the link page, album and Find me have their own', async () => {
  const keys = JSON.parse(fs.readFileSync(path.join(__dirname, 'upgrades-1217.keys.json'), 'utf8'));
  const langs = fs.readdirSync(path.join(ROOT, 'public/lang')).filter((f) => f.endsWith('.js'));
  expect(langs.length).toBe(19);
  for (const f of langs) {
    const pack = require(path.join(ROOT, 'public/lang', f));
    for (const k of keys) {
      expect(pack.strings[k], `${f}: ${k}`).toBeTruthy();
      for (const ph of k.match(/\{\w+\}/g) || []) expect(pack.strings[k], `${f}: ${k}`).toContain(ph);
    }
  }
  const codes = langs.map((f) => f.replace('.js', ''));
  const get = fs.readFileSync(path.join(ROOT, 'public/get.js'), 'utf8');
  const fm = fs.readFileSync(path.join(ROOT, 'public/findme.js'), 'utf8');
  for (const word of ['Virus check', 'Check on VirusTotal', 'Shuffle', 'Song {i} of {n}', 'Turn by itself']) {
    expect(get.split(`"${word}"`).length - 1, word).toBeGreaterThanOrEqual(codes.length);
  }
  for (const word of ['Take a selfie', 'You are in {n} photos.', 'Show all photos']) {
    expect(fm.split(`'${word}'`).length - 1, word).toBeGreaterThanOrEqual(codes.length);
  }
  // How to Use: the tips (translated), the full guide in every language, What's new
  const info = fs.readFileSync(path.join(ROOT, 'public/parts/info.html'), 'utf8');
  const tips = ['Continue a stopped link upload:', 'Virus check on a link:', 'Play all songs on a link:', 'Find me in an event album:', 'Preview camera RAW photos:', 'Preview 3D models:', 'Photos on a map:'];
  const ar = require(path.join(ROOT, 'public/lang/ar.js')).strings;
  for (const tip of tips) {
    expect(info).toContain(`<span class="em">${tip}</span>`);
    expect(ar[tip], tip).toBeTruthy();
  }
  for (const code of [...codes, 'en']) {
    const page = fs.readFileSync(path.join(ROOT, 'public/pages', code, 'how-to-use.html'), 'utf8');
    for (const id of ['continue-link-upload', 'virus-check', 'play-all-songs', 'find-me-album', 'raw-preview', 'model-3d-preview', 'photo-map']) {
      expect(page.split(`<details id="${id}">`).length - 1, `${code}: ${id}`).toBe(1);
    }
  }
  const news = fs.readFileSync(path.join(ROOT, 'public/news.js'), 'utf8');
  for (const tip of tips.filter((x) => x !== 'Preview 3D models:')) expect(news).toContain(`how: "${tip}"`);
});
