// 2026-12-16 (second list): the folder website's made page (previews, title, search, big view, ZIP; PDFs open in the
// browser and videos can be asked for in pieces), Crop a video (tall or square, super6.js), the Chrome extension's
// Gmail button (a link made in a small OmniBeam window goes into the email), one-line upload with curl (/up/),
// and Send text by sound (sound.js).
const fs = require('fs');
const path = require('path');
const http = require('http');
const crypto = require('crypto');
const { test, expect, chromium } = require('@playwright/test');
const { openDevice, menu } = require('./helpers');

const ROOT = path.join(__dirname, '..');
let devices = [];
test.afterEach(async () => {
  for (const d of devices) await d.close();
  devices = [];
});
const open = async (browser, name, opts = {}) => { const d = await openDevice(browser, name, opts); devices.push(d); return d; };
// A share link's file, read the way the download page does (AES-GCM, the key after #)
async function readLink(request, url) {
  const m = /\/d\/([A-Za-z0-9_-]+)#([A-Za-z0-9_-]+)$/.exec(url);
  const key = Buffer.from(m[2], 'base64url');
  const iv = (n, meta) => { const v = Buffer.alloc(12); v[0] = meta ? 1 : 0; v.writeUInt32BE(n, 8); return v; };
  const unseal = (buf, n, meta) => {
    const d = crypto.createDecipheriv('aes-128-gcm', key, iv(n, meta));
    d.setAuthTag(buf.subarray(buf.length - 16));
    return Buffer.concat([d.update(buf.subarray(0, buf.length - 16)), d.final()]);
  };
  const info = await (await request.get(`/api/drop/${m[1]}`)).json();
  const meta = JSON.parse(unseal(Buffer.from(info.meta, 'base64url'), 0, true).toString());
  const enc = Buffer.from(await (await request.get(`/api/drop/${m[1]}/data`)).body());
  const parts = [];
  for (let n = 0, at = 0; at < enc.length; n++) {
    const len = Math.min(info.part + 16, enc.length - at);
    parts.push(unseal(enc.subarray(at, at + len), n));
    at += len;
  }
  return { meta, data: Buffer.concat(parts), info };
}

// ---------- 1. Folder website: a page with previews ----------
test('folder website: the made page has a title, previews, search, a big view and one ZIP; PDFs open, videos come in pieces', async ({ browser, request }) => {
  test.setTimeout(120000);
  const a = await open(browser, 'Site Maker');
  const made = await a.page.evaluate(async () => {
    await loadScript('/site.js?v=2');
    const mk = (p, body, type) => { const f = new File([body], p.split('/').pop(), { type }); Object.defineProperty(f, 'webkitRelativePath', { value: p }); return f; };
    // A big photo (more than 150 KB, so a small copy is made), a PDF, a text and a sound
    const c = Object.assign(document.createElement('canvas'), { width: 1400, height: 1000 });
    const g = c.getContext('2d');
    const img = g.createImageData(1400, 1000);
    for (let i = 0; i < img.data.length; i++) img.data[i] = (i * 2654435761) >>> 24;
    g.putImageData(img, 0, 0);
    const photo = await new Promise((r) => c.toBlob(r, 'image/jpeg', 0.95));
    await loadScript('/pdf-lib.js?v=1.17.1');
    const doc = await PDFLib.PDFDocument.create();
    doc.addPage([300, 400]); doc.addPage([300, 400]);
    const pdf = await doc.save();
    const steps = [];
    const site = await window.Site.prepare([
      mk('June/beach.jpg', photo, 'image/jpeg'),
      mk('June/docs/plan.pdf', pdf, 'application/pdf'),
      mk('June/notes.txt', 'Bring the big umbrella\nand snacks', 'text/plain'),
    ], { onStep: (i, n) => steps.push(`${i}/${n}`) });
    const named = window.Site.retitle(site, 'Holiday pictures', 'From our June trip');
    const item = await window.Site.publish(named, 1);
    return { made: site.made, steps, paths: named.files.map((x) => x.p), photoSize: photo.size, item };
  });
  expect(made.made).toBe(true);
  expect(made.steps).toEqual(['1/3', '2/3', '3/3']);
  expect(made.photoSize).toBeGreaterThan(150 * 1024);
  expect(made.paths).toEqual(expect.arrayContaining(['index.html', 'beach.jpg', 'docs/plan.pdf', 'notes.txt', '_previews/1.jpg', '_previews/2.jpg', 'June.zip']));
  const base = made.item.url.replace(/^https?:\/\/[^/]+/, '');
  // The page itself stays in the sandbox
  const home = await request.get(base);
  expect(home.headers()['content-security-policy']).toContain('sandbox');
  expect(home.headers()['content-security-policy']).toMatch(/img-src 'self' http:\/\/localhost:\d+ /);
  // The sandboxed page has no site of its own ("null"), so its files must not be same-origin only
  expect((await request.get(`${base}beach.jpg`)).headers()['cross-origin-resource-policy']).toBe('cross-origin');
  const html = await home.text();
  expect(html).toContain('<title>Holiday pictures</title>');
  expect(html).toContain('From our June trip');
  expect(html).not.toMatch(/inset:/);
  // A PDF opens in the browser's own viewer: no sandbox for it
  const pdf = await request.get(`${base}docs/plan.pdf`);
  expect(pdf.headers()['content-type']).toBe('application/pdf');
  expect(pdf.headers()['content-security-policy']).toBeUndefined();
  expect(pdf.headers()['x-content-type-options']).toBe('nosniff');
  // Pieces (iPhone Safari asks for videos like this)
  const part = await request.get(`${base}beach.jpg`, { headers: { Range: 'bytes=10-19' } });
  expect(part.status()).toBe(206);
  expect(part.headers()['content-range']).toBe(`bytes 10-19/${made.photoSize}`);
  expect((await part.body()).length).toBe(10);
  expect((await request.get(`${base}beach.jpg`, { headers: { Range: 'bytes=-5' } })).status()).toBe(206);
  expect((await request.get(`${base}beach.jpg`, { headers: { Range: `bytes=${made.photoSize + 5}-` } })).status()).toBe(416);
  // HTML pages are never cut in pieces (the note is added to them)
  expect((await request.get(base, { headers: { Range: 'bytes=0-9' } })).status()).toBe(200);
  const zip = await request.get(`${base}June.zip`);
  expect(zip.headers()['content-type']).toBe('application/zip');
  expect((await zip.body()).subarray(0, 2).toString()).toBe('PK');

  // In a browser: cards with previews, by folder; search; the photo big
  // (a fresh browser window: the test helpers' start-up scripts would use localStorage, which the sandbox refuses)
  const other = await browser.newContext();
  devices.push({ close: () => other.close() });
  const p = await other.newPage();
  const errors = [];
  p.on('pageerror', (e) => errors.push(e.message));
  await p.goto(made.item.url.replace(/^https?:\/\/[^/]+/, new URL(a.page.url()).origin));
  await expect(p.locator('h1')).toHaveText('Holiday pictures');
  await expect(p.locator('.c')).toHaveCount(3);
  await expect(p.locator('h2')).toHaveText(['Files', 'docs']);
  await expect(p.locator('.c .th img')).toHaveCount(2); // the photo's and the PDF's small pictures
  // …and they really load (2026-12-16: on an iPhone they stayed grey)
  await expect.poll(() => p.locator('.c .th img').evaluateAll((l) => l.map((i) => i.complete && i.naturalWidth > 0))).toEqual([true, true]);
  await expect(p.locator('.c .th .tag')).toHaveText('2 pages');
  await expect(p.locator('.c .th pre')).toContainText('Bring the big umbrella');
  await expect(p.locator('.zipbox a')).toHaveAttribute('href', 'June.zip');
  await expect(p.locator('.count')).toHaveText('3 files');
  await p.locator('.q').fill('plan');
  await expect(p.locator('.c')).toHaveCount(1);
  await p.locator('.q').fill('zzz');
  await expect(p.locator('.none')).toBeVisible();
  await p.locator('.q').fill('');
  await p.locator('.c .th').first().click();
  await expect(p.locator('.lb.on img')).toHaveAttribute('src', 'beach.jpg');
  await p.keyboard.press('Escape');
  await expect(p.locator('.lb.on')).toHaveCount(0);
  // The phone's Back closes the photo and stays on the site (2026-12-16: "no way to return to the homepage")
  const siteUrl = p.url();
  await p.locator('.c .th').first().click();
  await expect(p.locator('.lb.on')).toHaveCount(1);
  await p.goBack();
  await expect(p.locator('.lb.on')).toHaveCount(0);
  expect(p.url()).toBe(siteUrl);
  await expect(p.locator('h1')).toHaveText('Holiday pictures');
  // The ✕ closes it too
  await p.locator('.c .th').first().click();
  await p.locator('.lb .x').click();
  await expect(p.locator('.lb.on')).toHaveCount(0);
  // A PDF opens in the same tab, so Back returns to the site
  await p.locator('.q').fill('plan');
  await expect(p.locator('.acts a', { hasText: 'Open' })).not.toHaveAttribute('target', /./);
  // (headless Chrome in CI downloads PDFs instead of showing them, so the PDF is stood in for by a page here)
  await p.route(/plan\.pdf$/, (r) => r.fulfill({ contentType: 'text/html', body: '<p>the PDF</p>' }));
  await p.locator('.c .th').first().click();
  await p.waitForURL(/plan\.pdf$/);
  await p.goBack();
  await expect(p.locator('h1')).toHaveText('Holiday pictures');
  expect(errors).toEqual([]);
  await p.close();
  // The window: a title box for a made page
  await a.page.evaluate(() => window.Site.open());
  const dlg = a.page.locator('#dlg-site');
  await expect(dlg.locator('.st-page')).toBeHidden();
  await a.page.evaluate((l) => fetch(`/api/site/${l.id}`, { method: 'DELETE', headers: { 'X-Site-Token': l.token } }), made.item);
  expect(a.errors).toEqual([]);
});

// ---------- 2. Crop a video ----------
const makeVideo = (page, { w, h, secs }) => page.evaluate(async ({ w, h, secs }) => {
  const c = Object.assign(document.createElement('canvas'), { width: w, height: h });
  const g = c.getContext('2d');
  const rec = new MediaRecorder(c.captureStream(30), { mimeType: 'video/webm;codecs=vp8' });
  const parts = [];
  rec.ondataavailable = (e) => parts.push(e.data);
  const done = new Promise((r) => { rec.onstop = r; });
  rec.start(200);
  const t0 = performance.now();
  await new Promise((resolve) => {
    const draw = () => {
      const t = performance.now() - t0;
      g.fillStyle = '#c33'; g.fillRect(0, 0, w / 2, h);
      g.fillStyle = '#33c'; g.fillRect(w / 2, 0, w / 2, h);
      if (t < secs * 1000) requestAnimationFrame(draw); else resolve();
    };
    draw();
  });
  rec.stop();
  await done;
  return btoa(String.fromCharCode(...new Uint8Array(await new Blob(parts).arrayBuffer())));
}, { w, h, secs });

test('crop a video: tall 9:16 or square, the part chosen with the slider', async ({ browser }) => {
  test.setTimeout(180000);
  const a = await open(browser, 'Video Maker');
  // The box kept, worked out
  const boxes = await a.page.evaluate(async () => {
    await window.loadSuper6();
    const b = window.Super6.cropBox;
    return [b(1920, 1080, 'v', 0.5), b(1920, 1080, 'sq', 0), b(1080, 1920, 'w', 1), b(1280, 720, 'p45', 1)];
  });
  expect(boxes[0]).toEqual({ left: 656, top: 0, width: 608, height: 1080 });
  expect(boxes[1]).toEqual({ left: 0, top: 0, width: 1080, height: 1080 });
  expect(boxes[2]).toEqual({ left: 0, top: 1312, width: 1080, height: 608 });
  expect(boxes[3]).toEqual({ left: 704, top: 0, width: 576, height: 720 });
  const v = await makeVideo(a.page, { w: 640, h: 360, secs: 2 });
  await menu(a.page, 'btn-ftools');
  const dlg = a.page.locator('#dlg-ftools');
  await dlg.locator('[data-cat=av]').click();
  await expect(dlg.locator('[data-tab=vcrop]')).toHaveText('Crop a video (tall or square)');
  await dlg.locator('[data-tab=vcrop]').click();
  await expect(dlg.locator('[data-s6=vcrop]')).toBeDisabled();
  await a.page.evaluate(async (x) => (await FileTools.s6('vcrop')).set(new File([Uint8Array.from(atob(x), (c) => c.charCodeAt(0))], 'wide.webm', { type: 'video/webm' })), v);
  await expect(dlg.locator('.ft-vcname')).toContainText('wide.webm');
  await expect(dlg.locator('.ft-vccanvas')).toBeVisible();
  // Keep the right (blue) side
  await dlg.locator('#ft-vcpos').fill('100');
  await dlg.locator('[data-s6=vcrop]').click();
  await expect(dlg.locator('.ft-state')).toContainText('Done:', { timeout: 90000 });
  const out = await a.page.evaluate(async () => {
    const f = FileTools.results()[0];
    const M = window.Mediabunny;
    const input = new M.Input({ source: new M.BlobSource(f), formats: [M.MP4] });
    const vt = await input.getPrimaryVideoTrack();
    const c = Object.assign(document.createElement('canvas'), { width: vt.displayWidth, height: vt.displayHeight });
    const g = c.getContext('2d');
    for await (const smp of new M.VideoSampleSink(vt).samples()) { smp.drawWithFit(g, { fit: 'fill' }); smp.close(); break; }
    const px = g.getImageData(Math.floor(c.width / 2), Math.floor(c.height / 2), 1, 1).data;
    return { name: f.name, w: vt.displayWidth, h: vt.displayHeight, px: [...px].slice(0, 3) };
  });
  expect(out.name).toBe('wide (9x16).mp4');
  expect([out.w, out.h]).toEqual([202, 360]);
  expect(out.px[2]).toBeGreaterThan(150); // blue
  expect(out.px[0]).toBeLessThan(100);
  // Square
  await dlg.locator('#ft-vcshape').selectOption('sq');
  await dlg.locator('[data-s6=vcrop]').click();
  await expect(dlg.locator('.ft-state')).toContainText('Done:', { timeout: 90000 });
  expect(await a.page.evaluate(() => FileTools.results()[0].name)).toBe('wide (square).mp4');
  expect(a.errors).toEqual([]);
});

// ---------- 3. Gmail button (Chrome extension 1.1.0) ----------
test('Chrome extension in Gmail: the OmniBeam link button puts a new share link into the email', async ({}, testInfo) => {
  test.setTimeout(90000);
  const ext = path.join(ROOT, 'tools', 'omnibeam-chrome');
  const manifest = JSON.parse(fs.readFileSync(path.join(ext, 'manifest.json'), 'utf8'));
  expect(manifest.version).toBe('1.1.0');
  expect(manifest.host_permissions).toContain('https://mail.google.com/*');
  const base = testInfo.project.use.baseURL;
  const ctx = await chromium.launchPersistentContext('', {
    channel: 'chromium', headless: true,
    args: [`--disable-extensions-except=${ext}`, `--load-extension=${ext}`],
  });
  devices.push({ close: () => ctx.close() });
  let [sw] = ctx.serviceWorkers();
  if (!sw) sw = await ctx.waitForEvent('serviceworker');
  await sw.evaluate((site) => chrome.storage.sync.set({ site }), base);
  await ctx.addInitScript(() => {
    if (location.hostname !== 'mail.google.com') {
      localStorage.setItem('omnibeam-name', 'Chrome Laptop');
      localStorage.setItem('omnibeam-lang', 'en');
      localStorage.setItem('omnibeam-tour', 'done');
      localStorage.setItem('omnibeam-rights', '1');
    }
  });
  // Its own network address: late in the full suite, 127.0.0.1 has used up the links one network may make in an hour
  await ctx.setExtraHTTPHeaders({ 'X-Forwarded-For': '203.0.113.81' });
  await ctx.route(/^https?:\/\/(?!localhost[:/])/, (route) => route.abort());
  // A stand-in for Gmail's window for writing an email
  await ctx.route('https://mail.google.com/**', (route) => route.fulfill({ contentType: 'text/html', body: `<!doctype html><html><body>
    <div class="compose"><table><tr><td><div role="button" data-tooltip="Send">Send</div></td><td><div command="Files" role="button">Attach</div></td></tr></table>
    <div contenteditable="true" g_editable="true" role="textbox" aria-multiline="true" id="mail">Hi Sam,<br>here it is:<br></div></div></body></html>` }));
  const gmail = await ctx.newPage();
  await gmail.goto('https://mail.google.com/mail/u/0/#inbox?compose=new');
  const btn = gmail.locator('td.omnibeam-gm-td .omnibeam-gm');
  await expect(btn).toHaveText('OmniBeam link');
  const popupWait = ctx.waitForEvent('page');
  await btn.click();
  const popup = await popupWait;
  await popup.waitForLoadState();
  expect(popup.url()).toContain('/?links=1&attach=gmail');
  await expect(popup.locator('#dlg-link')).toBeVisible({ timeout: 15000 });
  await popup.waitForFunction(() => window.OmniLink?.available());
  await popup.evaluate(() => window.OmniLink.share([new File(['big report body'], 'report.pdf', { type: 'application/pdf' })]));
  const link = gmail.locator('#mail a[href*="/d/"]');
  await expect(link).toHaveText('report.pdf (15 B)', { timeout: 30000 });
  await expect(gmail.locator('#mail')).toContainText('link works until');
  await expect(gmail.locator('#mail')).toContainText('here it is:');
  await expect.poll(() => popup.isClosed(), { timeout: 10000 }).toBe(true);
});

// ---------- 4. curl -T file https://omnibeam.site/up/ ----------
test('curl upload: a file PUT to /up/<name> becomes a normal share link, also from a pipe; limits and help', async ({ request, page }, testInfo) => {
  const help = await request.get('/up/');
  expect(await help.text()).toContain('curl -T report.pdf');
  const body = crypto.randomBytes(5 * 1048576 + 123); // two parts
  const r = await request.put('/up/My%20report.pdf?hours=3&max=2', { data: body, headers: { 'X-Forwarded-For': '203.0.113.71' } });
  expect(r.status()).toBe(200);
  const text = await r.text();
  const url = text.split('\n')[0];
  expect(url).toMatch(/\/d\/[A-Za-z0-9_-]+#[A-Za-z0-9_-]{22}$/);
  expect(text).toContain('My report.pdf');
  expect(text).toContain('2 downloads');
  const got = await readLink(request, url.replace(/^https?:\/\/[^/]+/, ''));
  expect(got.meta.files).toEqual([{ name: 'My report.pdf', size: body.length, type: 'application/pdf' }]);
  expect(got.data.equals(body)).toBe(true);
  expect(got.info.max).toBe(2);
  expect(got.info.expires - Date.now()).toBeLessThan(3 * 3600 * 1000 + 60000);
  // The download page opens it like any link
  await page.goto(url.replace(/^https?:\/\/[^/]+/, testInfo.project.use.baseURL));
  await expect(page.locator('body')).toContainText('My report.pdf', { timeout: 15000 });
  // Deleting with the token from the answer
  const token = /X-Drop-Token: ([0-9a-f]{32})/.exec(text)[1];
  const id = /\/d\/([^#]+)/.exec(url)[1];
  expect((await request.delete(`/api/drop/${id}`, { headers: { 'X-Drop-Token': token } })).ok()).toBe(true);
  // From a pipe (no size given)
  const u = new URL(testInfo.project.use.baseURL);
  const piped = await new Promise((resolve, reject) => {
    const req = http.request({ host: u.hostname, port: u.port, path: '/up/notes.txt', method: 'PUT', headers: { 'Transfer-Encoding': 'chunked', 'X-Forwarded-For': '203.0.113.72' } }, (res) => {
      let s = ''; res.on('data', (c) => { s += c; }); res.on('end', () => resolve({ status: res.statusCode, text: s }));
    });
    req.on('error', reject);
    req.write('first line\n');
    req.end('second line\n');
  });
  expect(piped.status).toBe(200);
  const p2 = await readLink(request, piped.text.split('\n')[0].replace(/^https?:\/\/[^/]+/, ''));
  expect(p2.data.toString()).toBe('first line\nsecond line\n');
  expect(p2.meta.files[0]).toEqual({ name: 'notes.txt', size: 23, type: 'text/plain' });
  // No name, nothing in it, too big
  expect((await request.put('/up/', { data: 'x', headers: { 'X-Forwarded-For': '203.0.113.73' } })).status()).toBe(400);
  expect((await request.put('/up/empty.txt', { data: '', headers: { 'X-Forwarded-For': '203.0.113.73' } })).status()).toBe(400);
  const big = await request.put('/up/huge.bin', { headers: { 'Content-Length': String(96 * 1048576), 'X-Forwarded-For': '203.0.113.73' }, data: '', failOnStatusCode: false }).catch(() => null);
  if (big) expect([400, 413]).toContain(big.status());
});

// ---------- 5. Send text by sound ----------
test('send text by sound: the tones are read back through noise and echo; the window plays and listens', async ({ browser }) => {
  test.setTimeout(90000);
  const a = await open(browser, 'Sound Phone');
  const res = await a.page.evaluate(async () => {
    await loadScript('/sound.js?v=1');
    const S = window.SoundBeam;
    const text = 'Wi-Fi: Home-5G pass Zx9!q2 مرحبا https://omnibeam.site';
    let seed = 5;
    const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
    const out = [];
    for (const [rate, gain, noise, echo] of [[48000, 1, 0, 0], [44100, 0.2, 0.05, 0.5], [48000, 0.1, 0.08, 0.4]]) {
      const tones = S.encode(text, rate);
      const pad = Math.round(0.6 * rate);
      const s = new Float32Array(tones.length + 2 * pad);
      for (let i = 0; i < tones.length; i++) s[pad + i] = tones[i] * gain;
      const o = Float32Array.from(s);
      for (const [dt, k] of [[0.025, echo], [0.07, echo / 2]]) { const d = Math.round(dt * rate); for (let i = d; i < s.length; i++) o[i] += k * s[i - d]; }
      for (let i = 0; i < o.length; i++) o[i] += (rnd() * 2 - 1) * noise;
      const r = S.decode(o, rate);
      // Half of it: still coming
      const half = S.decode(o.subarray(0, pad + Math.round(tones.length / 2)), rate);
      out.push({ texts: r.texts.map((x) => x.text), waiting: half.wait >= 0 && !half.texts.length });
    }
    // A wrongly heard text is never shown
    const bad = S.encode('secret 1234', 48000);
    const at = Math.round((0.4 + 0.08 * 6) * 48000);
    for (let i = at; i < at + 3000; i++) bad[i] = Math.sin(i * 2 * Math.PI * 3750 / 48000);
    const wrong = S.decode(bad, 48000);
    let tooLong = '';
    try { S.encode('x'.repeat(121), 48000); } catch (e) { tooLong = e.message; }
    return { out, wrong: { texts: wrong.texts.length, bad: wrong.bad }, tooLong, secs: S.seconds('hello') };
  });
  for (const r of res.out) {
    expect(r.texts).toEqual(['Wi-Fi: Home-5G pass Zx9!q2 مرحبا https://omnibeam.site']);
    expect(r.waiting).toBe(true);
  }
  expect(res.wrong).toEqual({ texts: 0, bad: 1 });
  expect(res.tooLong).toBe('Too long: up to 120 letters.');
  expect(res.secs).toBeLessThan(2.5);
  // The window, from the ⋯ menu
  await menu(a.page, 'menu-sound');
  const dlg = a.page.locator('#dlg-sound');
  await expect(dlg).toBeVisible();
  await expect(dlg.locator('[data-act=snd-play]')).toBeDisabled();
  await dlg.locator('#snd-text').fill('door code 4411');
  await expect(dlg.locator('.snd-count')).toHaveText('14 of 120');
  await dlg.locator('[data-act=snd-play]').click();
  await expect(dlg.locator('.snd-state')).toContainText('Playing… about');
  await expect(dlg.locator('[data-act=snd-play]')).toHaveText('Stop');
  await dlg.locator('[data-act=snd-play]').click();
  await expect(dlg.locator('[data-act=snd-play]')).toHaveText('Play the sound');
  await dlg.locator('[data-tab=listen]').click();
  await expect(dlg.locator('[data-act=snd-listen]')).toHaveText('Start listening');
  await expect(dlg.locator('#snd-text')).toBeHidden();
  await dlg.locator('[data-act=close]').click();
  expect(a.errors).toEqual([]);
});

// ---------- Words, How to Use, What's new ----------
test("the new words are in all 20 languages, How to Use and What's new list the new things", async ({ request }) => {
  const keys = JSON.parse(fs.readFileSync(path.join(__dirname, 'upgrades-1216b.keys.json'), 'utf8'));
  const langs = fs.readdirSync(path.join(ROOT, 'public/lang')).filter((f) => f.endsWith('.js'));
  expect(langs.length).toBe(19);
  for (const f of langs) {
    const pack = require(path.join(ROOT, 'public/lang', f));
    for (const k of keys) {
      expect(pack.strings[k], `${f}: ${k}`).toBeTruthy();
      for (const ph of k.match(/\{\w+\}/g) || []) expect(pack.strings[k], `${f}: ${k}`).toContain(ph);
    }
  }
  // Every word sound.js and site.js show is translated
  const ar = require(path.join(ROOT, 'public/lang/ar.js'));
  for (const file of ['public/sound.js', 'public/site.js']) {
    for (const m of fs.readFileSync(path.join(ROOT, file), 'utf8').matchAll(/\bt\('((?:\\'|[^'])+)'/g)) {
      const k = m[1].replace(/\\'/g, '\'');
      expect(ar.strings[k], `${file}: ${k}`).toBeTruthy();
    }
  }
  const ids = ['crop-video', 'gmail-link', 'share-from-terminal', 'send-text-by-sound'];
  for (const code of ['', '/ar', '/ja', '/fa', '/pl', '/zh']) {
    const html = await (await request.get(`${code}/how-to-use`)).text();
    for (const id of ids) expect(html, `${code} ${id}`).toContain(`id="${id}"`);
  }
  const info = fs.readFileSync(path.join(ROOT, 'public/parts/info.html'), 'utf8');
  for (const k of ['Crop a video:', 'OmniBeam link in Gmail:', 'Share from a terminal:', 'Send text by sound:']) expect(info).toContain(`<span class="em">${k}</span>`);
  const news = fs.readFileSync(path.join(ROOT, 'public/news.js'), 'utf8');
  expect(news).toContain('Share a file from a terminal with one curl command.');
  expect((fs.readFileSync(path.join(ROOT, 'public/app.js'), 'utf8').match(/const NEWS_ID = '([\w-]+)'/) || [])[1] >= '2026-12-16b').toBe(true); // a later NEWS_ID is fine (dates compare as text) // a later list moves it on
  // The extension's words in its five languages
  for (const l of ['en', 'ar', 'es', 'fr', 'tr']) {
    const m = JSON.parse(fs.readFileSync(path.join(ROOT, 'tools/omnibeam-chrome/_locales', l, 'messages.json'), 'utf8'));
    for (const k of ['gmailBtn', 'gmailTip', 'gmailUntil']) expect(m[k]?.message, `${l} ${k}`).toBeTruthy();
    expect(m.gmailUntil.message).toContain('{date}');
  }
});
