// 2026-12-25 (second list): six more File tools (super16.js: Video converter, Invoice maker, Favicon and app
// icons, Colour picker, Speed and pitch of a song, PDF to Markdown) and bigger share links (up to 2 GB, kept for
// a day at most when over 500 MB).
const fs = require('fs');
const path = require('path');
const { test, expect } = require('@playwright/test');
const { openDevice, menu } = require('./helpers');

const ROOT = path.join(__dirname, '..');
const RESULTS = path.join(__dirname, '.results');
let devices = [];
test.afterEach(async () => {
  for (const d of devices) await d.close();
  devices = [];
});
const open = async (browser, name) => {
  const d = await openDevice(browser, name);
  devices.push(d);
  d.errors = [];
  d.page.on('pageerror', (e) => d.errors.push(e.message));
  return d;
};
const ftools = async (page, cat, tab) => {
  await menu(page, 'btn-ftools');
  const dlg = page.locator('#dlg-ftools');
  await dlg.locator(`[data-cat=${cat}]`).click();
  await dlg.locator(`[data-tab=${tab}]`).click();
  await expect(dlg.locator(`[data-pane=${tab}] [data-s16=go]`)).toBeVisible();
  return dlg;
};
const pickWith = async (page, button, files) => {
  const [chooser] = await Promise.all([page.waitForEvent('filechooser'), button.click()]);
  await chooser.setFiles(files);
};
const save = (name, b64) => { fs.mkdirSync(RESULTS, { recursive: true }); const f = path.join(RESULTS, name); fs.writeFileSync(f, Buffer.from(b64, 'base64')); return f; };
const B64 = `const b64 = (b) => { let s = ''; for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode(...b.subarray(i, i + 0x8000)); return btoa(s); };`;
// A mono WAV tone
const wav = (page, name, secs, hz, amp = 0.5) => page.evaluate(`(() => { ${B64}
  const rate = 44100, n = Math.round(${secs} * rate);
  const v = new DataView(new ArrayBuffer(44 + n * 2));
  const str = (o, s) => { for (let i = 0; i < s.length; i++) v.setUint8(o + i, s.charCodeAt(i)); };
  str(0, 'RIFF'); v.setUint32(4, 36 + n * 2, true); str(8, 'WAVE'); str(12, 'fmt '); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true);
  v.setUint32(24, rate, true); v.setUint32(28, rate * 2, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true); str(36, 'data'); v.setUint32(40, n * 2, true);
  for (let i = 0; i < n; i++) v.setInt16(44 + i * 2, ${amp} * Math.sin(2 * Math.PI * ${hz} * i / rate) * 0x7fff, true);
  return b64(new Uint8Array(v.buffer));
})()`).then((s) => save(name, s));
// A picture drawn in the page
const picture = (page, name, w, h, draw) => page.evaluate(`(async () => { ${B64}
  const c = Object.assign(document.createElement('canvas'), { width: ${w}, height: ${h} });
  const g = c.getContext('2d');
  (${draw})(g, ${w}, ${h});
  const b = await new Promise((r) => c.toBlob(r, 'image/png'));
  return b64(new Uint8Array(await b.arrayBuffer()));
})()`).then((s) => save(name, s));
// A short WebM (VP8 + Opus): a white square on green with a tone
const clip = (page, name, secs) => page.evaluate(async (secs) => {
  const c = Object.assign(document.createElement('canvas'), { width: 320, height: 240 });
  const g = c.getContext('2d');
  const ac = new AudioContext();
  const osc = ac.createOscillator();
  const dst = ac.createMediaStreamDestination();
  osc.connect(dst);
  osc.start();
  const stream = new MediaStream([...c.captureStream(30).getVideoTracks(), ...dst.stream.getAudioTracks()]);
  const rec = new MediaRecorder(stream, { mimeType: 'video/webm;codecs=vp8,opus' });
  const parts = [];
  rec.ondataavailable = (e) => parts.push(e.data);
  const start = performance.now();
  rec.start(100);
  await new Promise((resolve) => {
    const draw = () => {
      const s = (performance.now() - start) / 1000;
      g.fillStyle = '#3a6'; g.fillRect(0, 0, 320, 240);
      g.fillStyle = '#fff'; g.fillRect(140 + s * 20, 100, 40, 40);
      if (s < secs) requestAnimationFrame(draw); else resolve();
    };
    draw();
  });
  rec.stop();
  await new Promise((r) => { rec.onstop = r; });
  ac.close();
  const b = new Uint8Array(await new Blob(parts, { type: 'video/webm' }).arrayBuffer());
  let s = '';
  for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode(...b.subarray(i, i + 0x8000));
  return btoa(s);
}, secs).then((s) => save(name, s));

test('the new tools sit in their groups with their names and icons', async ({ browser }) => {
  const a = await open(browser, 'Tools2 Laptop');
  await menu(a.page, 'btn-ftools');
  const dlg = a.page.locator('#dlg-ftools');
  const where = { vconv: 'av', pitch: 'av', invoice: 'pdf', pdfmd: 'pdf', favicon: 'img', palette: 'img' };
  const names = { vconv: 'Video converter', pitch: 'Speed and pitch of a song', invoice: 'Invoice maker', pdfmd: 'PDF to Markdown', favicon: 'Favicon and app icons', palette: 'Colour picker' };
  for (const [tab, cat] of Object.entries(where)) {
    await dlg.locator(`[data-cat=${cat}]`).click();
    const b = dlg.locator(`[data-tab=${tab}]`);
    await expect(b).toBeVisible();
    await expect(b).toHaveText(names[tab]);
    expect(await b.getAttribute('data-ic')).toBeTruthy();
  }
  await dlg.locator('[data-cat=pdf]').click();
  await expect(dlg.locator('.ft-sub:visible')).toHaveText(['Edit and sign', 'Smaller and safer', 'Convert', 'Create']);
  expect(a.errors).toEqual([]);
});

test('Video converter: a WebM becomes an H.264 MP4 that plays everywhere', async ({ browser }) => {
  test.setTimeout(120000);
  const a = await open(browser, 'Convert Laptop');
  const webm = await clip(a.page, 's16-clip.webm', 2);
  const dlg = await ftools(a.page, 'av', 'vconv');
  const pane = dlg.locator('[data-pane=vconv]');
  await pickWith(a.page, pane.locator('[data-s16=pick]'), webm);
  await expect(pane.locator('[data-k=n]')).toContainText('s16-clip.webm');
  await pane.locator('[data-s16=go]').click();
  await expect(dlg.locator('.ft-state')).toHaveText('Done: s16-clip.mp4', { timeout: 90000 });
  const got = await a.page.evaluate(async () => {
    const f = FileTools.results()[0];
    const M = window.Mediabunny;
    const input = new M.Input({ source: new M.BlobSource(f), formats: [M.MP4] });
    const v = await input.getPrimaryVideoTrack();
    const au = await input.getPrimaryAudioTrack();
    return { type: f.type, v: v?.codec, a: au?.codec, dur: await input.computeDuration(), w: v?.displayWidth };
  });
  expect(got.type).toBe('video/mp4');
  expect(got.v).toBe('avc');
  expect(['aac', 'opus']).toContain(got.a); // Chromium without AAC: Opus in the MP4, never no sound
  expect(got.w).toBe(320);
  expect(got.dur).toBeGreaterThan(1.2);
  expect(a.errors).toEqual([]);
});

test('Invoice maker: a one-page PDF with the right total, the next number kept for next time, Arabic too', async ({ browser }) => {
  test.setTimeout(90000);
  const a = await open(browser, 'Invoice Laptop');
  const logo = await picture(a.page, 's16-logo.png', 300, 120, '(g, w, h) => { g.fillStyle = "#e33"; g.fillRect(0, 0, w, h); }');
  const dlg = await ftools(a.page, 'pdf', 'invoice');
  const pane = dlg.locator('[data-pane=invoice]');
  await pickWith(a.page, pane.locator('[data-s16=pick]'), logo);
  await expect(pane.locator('[data-k=logo]')).toHaveText('Logo added');
  await pane.locator('[data-f=from]').fill('Yaz Shop\nAmman');
  await pane.locator('[data-f=to]').fill('Sara\nIrbid');
  await pane.locator('[data-f=number]').fill('2026-007');
  await pane.locator('[data-f=currency]').fill('USD');
  const rows = pane.locator('.s16-items tr');
  await rows.nth(0).locator('[data-i=desc]').fill('Design');
  await rows.nth(0).locator('[data-i=qty]').fill('2');
  await rows.nth(0).locator('[data-i=price]').fill('10');
  await rows.nth(1).locator('[data-i=desc]').fill('Printing');
  await rows.nth(1).locator('[data-i=qty]').fill('1');
  await rows.nth(1).locator('[data-i=price]').fill('5.5');
  await pane.locator('[data-s16=row]').click();
  await rows.nth(2).locator('[data-i=desc]').fill('طباعة بطاقات');
  await rows.nth(2).locator('[data-i=qty]').fill('1');
  await rows.nth(2).locator('[data-i=price]').fill('4.5');
  await pane.locator('[data-f=tax]').fill('10');
  await pane.locator('[data-f=discount]').fill('5');
  // (2×10 + 5.5 + 4.5 − 5) × 1.1 = 27.50
  await expect(pane.locator('[data-k=total]')).toHaveText('Total: $27.50');
  await pane.locator('[data-s16=go]').click();
  await expect(dlg.locator('.ft-state')).toHaveText('Done: Invoice 2026-007.pdf', { timeout: 60000 });
  const pages = await a.page.evaluate(async () => {
    const { PDFDocument } = window.PDFLib;
    const doc = await PDFDocument.load(await FileTools.results()[0].arrayBuffer());
    return doc.getPages().map((p) => [Math.round(p.getWidth()), Math.round(p.getHeight())]);
  });
  expect(pages).toEqual([[595, 842]]);
  const kept = await a.page.evaluate(() => JSON.parse(localStorage.getItem('omnibeam-invoice')));
  expect(kept.next).toBe('2026-008');
  expect(kept.from).toBe('Yaz Shop\nAmman');
  expect(kept.logo).toMatch(/^data:image\//);
  // The drawn page: the logo top left, the title in colour
  const px = await a.page.evaluate(() => {
    const d = window.Super16.panes.invoice.data();
    const { canvas } = window.Super16.drawInvoice(d, 1000);
    const g = canvas.getContext('2d');
    return [...g.getImageData(80, 70, 1, 1).data];
  });
  expect(px[0]).toBeGreaterThan(200);
  expect(px[1]).toBeLessThan(80);
  expect(a.errors).toEqual([]);
});

test('Favicon and app icons: one picture as favicon.ico, the PNG sizes and a manifest in a ZIP', async ({ browser }) => {
  test.setTimeout(90000);
  const a = await open(browser, 'Icon Laptop');
  const pic = await picture(a.page, 's16-logo-wide.png', 600, 400, '(g, w, h) => { g.fillStyle = "#2a6"; g.fillRect(0, 0, w, h); g.fillStyle = "#fff"; g.fillRect(250, 150, 100, 100); }');
  const dlg = await ftools(a.page, 'img', 'favicon');
  const pane = dlg.locator('[data-pane=favicon]');
  await pickWith(a.page, pane.locator('[data-s16=pick]'), pic);
  await expect(pane.locator('.s16-icons canvas')).toHaveCount(4);
  await pane.locator('[data-s16=name]').fill('My shop');
  await pane.locator('[data-s16=round]').selectOption('0.5');
  await pane.locator('[data-s16=go]').click();
  await expect(dlg.locator('[data-list=out] li .n')).toHaveText(['My shop icons.zip', 'favicon.ico', 'My shop 512.png'], { timeout: 60000 });
  const got = await a.page.evaluate(async () => {
    const [zip, ico, png] = FileTools.results();
    const v = new DataView(await ico.arrayBuffer());
    const b = await createImageBitmap(png);
    const c = Object.assign(document.createElement('canvas'), { width: 512, height: 512 });
    const g = c.getContext('2d');
    g.drawImage(b, 0, 0);
    const corner = g.getImageData(2, 2, 1, 1).data[3]; // a circle: the corner is see-through
    const mid = [...g.getImageData(256, 256, 1, 1).data];
    const text = new TextDecoder().decode(new Uint8Array(await zip.arrayBuffer()));
    return { type: v.getUint16(2, true), n: v.getUint16(4, true), first: v.getUint8(6), size: [b.width, b.height], corner, mid,
      names: ['favicon.ico', 'favicon-16x16.png', 'favicon-32x32.png', 'apple-touch-icon.png', 'android-chrome-192x192.png', 'android-chrome-512x512.png', 'maskable-512x512.png', 'site.webmanifest', 'paste-in-head.html'].filter((n) => text.includes(n)),
      manifest: text.includes('"purpose": "maskable"') && text.includes('"name": "My shop"') };
  });
  expect(got.type).toBe(1);
  expect(got.n).toBe(3);
  expect(got.first).toBe(16);
  expect(got.size).toEqual([512, 512]);
  expect(got.corner).toBe(0);
  expect(got.mid.slice(0, 3)).toEqual([255, 255, 255]);
  expect(got.names.length).toBe(9);
  expect(got.manifest).toBe(true);
  expect(a.errors).toEqual([]);
});

test('Colour picker: the main colours of a photo, a tapped colour, the palette as a picture', async ({ browser }) => {
  test.setTimeout(60000);
  const a = await open(browser, 'Colour Laptop');
  const pic = await picture(a.page, 's16-flag.png', 400, 300, '(g, w, h) => { g.fillStyle = "#d62828"; g.fillRect(0, 0, w / 2, h); g.fillStyle = "#1d4ed8"; g.fillRect(w / 2, 0, w / 2, h * 2 / 3); g.fillStyle = "#ffd60a"; g.fillRect(w / 2, h * 2 / 3, w / 2, h / 3); }');
  const dlg = await ftools(a.page, 'img', 'palette');
  const pane = dlg.locator('[data-pane=palette]');
  await pickWith(a.page, pane.locator('[data-s16=pick]'), pic);
  await expect(pane.locator('.s16-sw button')).toHaveCount(3);
  await expect(pane.locator('.s16-sw button').first()).toHaveText('#D62828');
  expect(await pane.locator('.s16-sw button').allTextContents()).toEqual(['#D62828', '#1D4ED8', '#FFD60A']);
  // Tap the blue part
  await pane.locator('.s16-stage canvas').scrollIntoViewIfNeeded();
  const c = await pane.locator('.s16-stage canvas').boundingBox();
  await a.page.mouse.click(c.x + c.width * 0.75, c.y + c.height * 0.25);
  await expect(pane.locator('[data-s16=chex]')).toHaveText('#1D4ED8');
  await expect(pane.locator('[data-s16=crgb]')).toHaveText('rgb(29, 78, 216)');
  await pane.locator('[data-s16=go]').click();
  await expect(dlg.locator('[data-list=out] li .n')).toHaveText('s16-flag palette.png', { timeout: 30000 });
  expect(await a.page.evaluate(() => window.Super16.cssOf(window.Super16.panes.palette.colors()))).toContain('--colour-1: #d62828;');
  expect(a.errors).toEqual([]);
});

test('Speed and pitch of a song: twice as fast at the same pitch; a higher key at the same length', async ({ browser }) => {
  test.setTimeout(120000);
  const a = await open(browser, 'Pitch Laptop');
  const tone = await wav(a.page, 's16-tone.wav', 3, 440);
  const dlg = await ftools(a.page, 'av', 'pitch');
  const pane = dlg.locator('[data-pane=pitch]');
  await pickWith(a.page, pane.locator('[data-s16=pick]'), tone);
  await expect(pane.locator('[data-s16=go]')).toBeDisabled(); // 1× and 0: nothing to change
  await pane.locator('[data-s16=speed]').selectOption('2');
  await pane.locator('[data-s16=go]').click();
  await expect(dlg.locator('[data-list=out] li .n')).toHaveText('s16-tone (2×).mp3', { timeout: 90000 });
  // The length and the pitch (zero crossings a second) of the result
  const measure = () => a.page.evaluate(async () => {
    const S = await loadScript('/super11.js?v=2').then(() => window.Super11);
    const buf = await S.soundOf(FileTools.results()[0]);
    const d = buf.getChannelData(0);
    const from = Math.floor(buf.sampleRate * 0.3), to = Math.floor(d.length - buf.sampleRate * 0.3);
    let z = 0;
    for (let i = from + 1; i < to; i++) if (d[i - 1] < 0 && d[i] >= 0) z++;
    return { dur: buf.duration, hz: z / ((to - from) / buf.sampleRate) };
  });
  let m = await measure();
  expect(Math.abs(m.dur - 1.5)).toBeLessThan(0.15);
  expect(Math.abs(m.hz - 440)).toBeLessThan(15);
  await pane.locator('[data-s16=speed]').selectOption('1');
  await pane.locator('[data-s16=semis]').selectOption('5');
  await pane.locator('[data-s16=go]').click();
  await expect(dlg.locator('[data-list=out] li .n')).toHaveText('s16-tone (+5).mp3', { timeout: 90000 });
  m = await measure();
  expect(Math.abs(m.dur - 3)).toBeLessThan(0.15);
  expect(Math.abs(m.hz - 440 * 2 ** (5 / 12))).toBeLessThan(20);
  expect(a.errors).toEqual([]);
});

test('PDF to Markdown: headings, paragraphs, a list and a table come out as Markdown', async ({ browser }) => {
  test.setTimeout(90000);
  const a = await open(browser, 'Md Laptop');
  const pdf = save('s16-report.pdf', await a.page.evaluate(async () => {
    await loadScript('/pdf-lib.js?v=1.17.1');
    const { PDFDocument, StandardFonts } = window.PDFLib;
    const doc = await PDFDocument.create();
    const f = await doc.embedFont(StandardFonts.Helvetica);
    for (let n = 1; n <= 3; n++) {
      const p = doc.addPage([595, 842]);
      const t = (s, x, y, size = 11) => p.drawText(s, { x, y, size, font: f });
      if (n === 1) {
        t('Quarterly report', 60, 760, 24);
        t('This is the first line of a paragraph that goes on', 60, 720);
        t('and ends on the second line.', 60, 706);
        t('Results', 60, 670, 16);
        t('• Sales went up', 60, 645);
        t('• Costs went down', 60, 630);
        t('Name', 60, 595); t('Units', 260, 595); t('Price', 420, 595);
        t('Tea', 60, 580); t('12', 260, 580); t('3.50', 420, 580);
        t('Coffee', 60, 565); t('8', 260, 565); t('4.00', 420, 565);
      } else t(`Page text number ${n}.`, 60, 760);
      t(`Page ${n} of 3`, 280, 30, 9);
    }
    const b = await doc.save();
    let s = '';
    for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode(...b.subarray(i, i + 0x8000));
    return btoa(s);
  }));
  const dlg = await ftools(a.page, 'pdf', 'pdfmd');
  const pane = dlg.locator('[data-pane=pdfmd]');
  await pickWith(a.page, pane.locator('[data-s16=pick]'), pdf);
  await pane.locator('[data-s16=go]').click();
  await expect(dlg.locator('.ft-state')).toHaveText('Done: s16-report.md', { timeout: 60000 });
  const md = await a.page.evaluate(() => FileTools.results()[0].text());
  expect(md).toContain('# Quarterly report\n');
  expect(md).toContain('## Results\n');
  expect(md).toContain('This is the first line of a paragraph that goes on and ends on the second line.');
  expect(md).toContain('- Sales went up\n- Costs went down\n');
  expect(md).toContain('| Name | Units | Price |\n| --- | --- | --- |\n| Tea | 12 | 3.50 |\n| Coffee | 8 | 4.00 |');
  expect(md).toContain('Page text number 3.');
  expect(md).not.toContain('of 3'); // page numbers left out
  await expect(pane.locator('.s16-pre')).toContainText('# Quarterly report');
  expect(a.errors).toEqual([]);
});

test('Bigger links: up to 2 GB, kept for a day at most when over 500 MB', async ({ browser, request }) => {
  const cfg = await (await request.get('/config.json')).json();
  expect(cfg.drop.maxMb).toBe(2048);
  expect(cfg.drop.bigFrom).toBe(500);
  expect(cfg.drop.bigHours).toBe(24);
  // Over 500 MB: asked for 7 days, kept for 24 hours
  const meta = 'A'.repeat(40);
  // A network of its own: the full run makes many links from localhost (20 an hour per network)
  const headers = { 'X-Forwarded-For': '203.0.113.125' };
  const r = await request.post('/api/drop', { data: { size: 600 * 1048576, hours: 168, max: 0, meta }, headers });
  expect(r.status()).toBe(200);
  const made = await r.json();
  const hours = (made.expires - Date.now()) / 3600000;
  expect(hours).toBeGreaterThan(23.5);
  expect(hours).toBeLessThan(24.5);
  await request.delete(`/api/drop/${made.id}`, { headers: { ...headers, 'X-Drop-Token': made.token } });
  // Under 500 MB: 7 days as asked
  const r2 = await request.post('/api/drop', { data: { size: 10 * 1048576, hours: 168, max: 0, meta }, headers });
  const small = await r2.json();
  expect((small.expires - Date.now()) / 3600000).toBeGreaterThan(167);
  await request.delete(`/api/drop/${small.id}`, { headers: { ...headers, 'X-Drop-Token': small.token } });
  // Over 2 GB: too large
  const r3 = await request.post('/api/drop', { data: { size: 2049 * 1048576, hours: 24, max: 0, meta }, headers });
  expect(r3.status()).toBe(413);
  expect((await r3.json()).maxMb).toBe(2048);
  // The link window says so
  const a = await open(browser, 'Big Laptop');
  await expect.poll(() => a.page.evaluate(() => document.querySelector('#link-limit')?.textContent)).toBe('Up to 2.0 GB per link (over 500 MB: kept for 24 hours).');
  expect(a.errors).toEqual([]);
});

test('the new words are in all 19 language packs, How to Use and What\'s new', async ({ request }) => {
  const keys = JSON.parse(fs.readFileSync(path.join(__dirname, 'upgrades-1225b.keys.json'), 'utf8'));
  const src = ['super16.js', 'ftools.js', 'drop.js', 'news.js', 'parts/info.html'].map((f) => fs.readFileSync(path.join(ROOT, 'public', f), 'utf8')).join('\n');
  for (const k of keys) expect(src.includes(k) || src.includes(k.replace(/'/g, "\\'")), `used: ${k}`).toBe(true);
  const LANGS = Object.keys(require('../public/i18n.js')).filter((c) => c !== 'en');
  expect(LANGS.length).toBe(19);
  for (const code of LANGS) {
    const pack = require(`../public/lang/${code}.js`);
    for (const k of keys) {
      expect(pack.strings[k], `${code}: ${k}`).toBeTruthy();
      for (const ph of k.match(/\{\w+\}/g) || []) expect(pack.strings[k], `${code}: ${k}`).toContain(ph);
    }
  }
  const v = fs.readFileSync(path.join(ROOT, 'public/app.js'), 'utf8').match(/info-dialogs\?lang=\$\{[^}]+\}&v=(\d+)/)[1];
  const info = await (await request.get(`/info-dialogs?lang=en&v=${v}`)).text();
  for (const tip of ['Video converter:', 'Invoice maker:', 'Favicon and app icons:', 'Colour picker:', 'Speed and pitch of a song:', 'PDF to Markdown:', 'Bigger links:']) expect(info).toContain(tip);
});
