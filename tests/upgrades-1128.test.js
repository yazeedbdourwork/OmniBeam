// Six upgrades (2026-11-28): share links that open at a set time, a printable poster for request links, a Wi-Fi QR
// for guests, Share location in a chat (now or live), Send a contact (a card with Save contact), and Copy text from
// a received photo or PDF (read on the device with Tesseract, public/ocr/). And their words in all 20 languages.
const fs = require('fs');
const path = require('path');
const { test, expect } = require('@playwright/test');
const { openDevice, card, menu } = require('./helpers');

let devices = [];
test.afterEach(async () => {
  for (const d of devices) await d.close();
  devices = [];
});
const open = async (browser, name, opts = {}, ip = '') => {
  const d = await openDevice(browser, name, opts);
  devices.push(d);
  if (ip) await d.page.context().setExtraHTTPHeaders({ 'X-Forwarded-For': ip });
  return d;
};
const chatWith = (page, name) => page.evaluate((n) => openChat([...peers.values()].find((p) => p.info.name === n)), name);
// window.print in the poster tab (and the page) does nothing here, but says it was asked for
const noPrint = (page) => page.evaluate(() => {
  window.print = () => { window.__printed = 1; };
  const real = window.open;
  window.open = (...a) => { const w = real.apply(window, a); if (w) w.print = () => { w.__printed = 1; }; return w; };
});

test('a share link that opens at a set time: its page waits, then opens by itself', async ({ browser, request }) => {
  const a = await open(browser, 'Later Laptop', {}, '203.0.113.81');
  // The window: Opens at a set time shows a date box (tomorrow 9:00 to start with); a time in the past is refused
  await menu(a.page, 'btn-link');
  const dlg = a.page.locator('#dlg-link');
  await expect(a.page.locator('#link-opens-box')).toBeHidden();
  await dlg.locator('#link-later').check();
  await expect(a.page.locator('#link-opens-box')).toBeVisible();
  expect(await a.page.locator('#link-opens').inputValue()).toMatch(/T09:00$/);
  await a.page.locator('#link-opens').fill('2020-01-01T09:00');
  await dlg.locator('[data-act=pick]').click();
  await expect(a.page.locator('#toast')).toContainText('Pick a time in the future');
  // Two hours from now: the link is made, its summary and Your links say when it opens
  const at = await a.page.evaluate(() => { const d = new Date(Date.now() + 2 * 3600000); d.setSeconds(0, 0); return d.getTime(); });
  await a.page.locator('#link-opens').fill(await a.page.evaluate((x) => { const d = new Date(x - new Date(x).getTimezoneOffset() * 60000); return d.toISOString().slice(0, 16); }, at));
  const chooser = a.page.waitForEvent('filechooser');
  await dlg.locator('[data-act=pick]').click();
  await (await chooser).setFiles([{ name: 'surprise.txt', mimeType: 'text/plain', buffer: Buffer.from('Happy birthday!') }]);
  await expect(a.page.locator('#link-done')).toBeVisible({ timeout: 60000 });
  await expect(a.page.locator('#link-summary')).toContainText('Opens');
  const url = (await a.page.locator('#link-url').textContent()).replace(/^https?:\/\/[^/]+/, '');
  const id = url.slice(3, url.indexOf('#'));
  const saved = await a.page.evaluate(() => JSON.parse(localStorage.getItem('omnibeam-links')).pop());
  expect(Math.abs(saved.opens - at)).toBeLessThan(1000);
  // It then works for its time (1 day) from when it opens
  expect(saved.expires - saved.opens).toBe(24 * 3600000);
  // Before then: 425 with the time, nothing to download, no view counted
  const early = await request.get(`/api/drop/${id}`);
  expect(early.status()).toBe(425);
  expect((await early.json()).opens).toBe(saved.opens);
  expect((await request.get(`/api/drop/${id}/data`)).status()).toBe(425);
  // The page says when, and a countdown
  const page = await a.context.newPage();
  await page.goto(url);
  await expect(page.locator('#drop-status')).toContainText('These files open on');
  await expect(page.locator('#drop-status')).toContainText(/Opens in (1 h 5\d|2 h|1 h) ?/);
  await expect(page.locator('#drop-get')).toBeHidden();
  await page.close();

  // A link that opens in 12 s (the server's shortest): the page opens it by itself then
  const opens = Date.now() + 12000;
  const made = await a.page.evaluate(async (opens) => {
    const raw = crypto.getRandomValues(new Uint8Array(16));
    const key = await crypto.subtle.importKey('raw', raw, 'AES-GCM', false, ['encrypt']);
    const b64u = (buf) => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
    const iv = (n, meta) => { const v = new Uint8Array(12); v[0] = meta ? 1 : 0; new DataView(v.buffer).setUint32(8, n); return v; };
    const data = new TextEncoder().encode('opened on time');
    const meta = await crypto.subtle.encrypt({ name: 'AES-GCM', iv: iv(0, true) }, key, new TextEncoder().encode(JSON.stringify({ v: 1, files: [{ name: 'timed.txt', size: data.length, type: 'text/plain' }] })));
    const r = await (await fetch('/api/drop', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ size: data.length, hours: 1, max: 0, meta: b64u(meta), opens }) })).json();
    const part = await crypto.subtle.encrypt({ name: 'AES-GCM', iv: iv(0) }, key, data);
    const up = await fetch(`/api/drop/${r.id}/0`, { method: 'PUT', headers: { 'X-Drop-Token': r.token }, body: part });
    return { id: r.id, key: b64u(raw), opens: r.opens, up: up.status };
  }, opens);
  expect(made.opens).toBe(opens);
  const late = await a.context.newPage();
  await late.goto(`/d/${made.id}#${made.key}`);
  await expect(late.locator('#drop-status')).toContainText('These files open on');
  await expect(late.locator('#drop-files')).toContainText('timed.txt', { timeout: 30000 });
  await expect(late.locator('#drop-get')).toBeVisible();
  await late.close();
  expect(a.errors).toEqual([]);
});

test('request link poster, and the Wi-Fi QR for guests with its poster', async ({ browser }) => {
  const a = await open(browser, 'Poster Desk', {}, '203.0.113.82');
  await menu(a.page, 'btn-request');
  await a.page.fill('#req-ask', 'Homework for Monday');
  await a.page.locator('#dlg-asklink [data-act=make]').click();
  await expect(a.page.locator('#req-done')).toBeVisible();
  const url = await a.page.locator('#req-url').textContent();
  await noPrint(a.page);
  const tab = a.context.waitForEvent('page');
  await a.page.locator('#dlg-asklink [data-act=poster]').click();
  const poster = await tab;
  await expect(poster.locator('h1')).toHaveText('Homework for Monday');
  await expect(poster.locator('figcaption')).toHaveText('Scan to send me files');
  await expect(poster.locator('figure svg')).toHaveCount(1);
  await expect(poster.locator('.k')).toHaveText('Send me files');
  await expect.poll(() => poster.evaluate(() => window.__printed)).toBe(1);
  await poster.close();
  // The list of request links has Print poster too
  await expect(a.page.locator('#req-list [data-act=poster-one]')).toHaveCount(1);
  expect(url).toContain('/r/');
  await a.page.keyboard.press('Escape');

  // Wi-Fi QR: the standard WIFI: code with ; , : \ " escaped, and OmniBeam's address
  await menu(a.page, 'btn-wifi');
  const w = a.page.locator('#dlg-wifi');
  await expect(w).toBeVisible();
  await expect(w.locator('#wifi-code-net')).toContainText('Type the network name first.');
  await w.locator('#wifi-ssid').fill('Cafe;Net');
  await w.locator('#wifi-pass').fill('p:a,s"s\\1');
  await expect(w.locator('#wifi-code-net svg')).toHaveCount(1);
  await expect(w.locator('#wifi-code-app svg')).toHaveCount(1);
  expect(await a.page.evaluate(() => window.Wifi.wifiText({ ssid: 'Cafe;Net', pass: 'p:a,s"s\\1', sec: 'WPA', hidden: false }))).toBe('WIFI:T:WPA;S:Cafe\\;Net;P:p\\:a\\,s\\"s\\\\1;;');
  expect(await a.page.evaluate(() => window.Wifi.wifiText({ ssid: 'Open', pass: 'x', sec: 'nopass', hidden: true }))).toBe('WIFI:T:nopass;S:Open;H:true;;');
  // No password: the password box goes away
  await w.locator('#wifi-sec').selectOption('nopass');
  await expect(w.locator('#wifi-pass')).toBeHidden();
  await w.locator('#wifi-sec').selectOption('WPA');
  // Remember on this device keeps it for next time; untick forgets it
  await w.locator('#wifi-keep').check();
  expect(await a.page.evaluate(() => JSON.parse(localStorage.getItem('omnibeam-wifi')).ssid)).toBe('Cafe;Net');
  const tab2 = a.context.waitForEvent('page');
  await w.locator('[data-act=poster]').click();
  const wp = await tab2;
  await expect(wp.locator('h1')).toHaveText('Cafe;Net');
  await expect(wp.locator('figure svg')).toHaveCount(2);
  await expect(wp.locator('figcaption')).toHaveText(['1. Join the Wi-Fi', '2. Open OmniBeam']);
  await expect(wp.locator('.l')).toHaveText('Password: p:a,s"s\\1');
  await wp.close();
  await w.locator('#wifi-keep').uncheck();
  expect(await a.page.evaluate(() => localStorage.getItem('omnibeam-wifi'))).toBeNull();
  expect(a.errors).toEqual([]);
});

// OpenStreetMap's map pictures, answered here with one small PNG (other outside addresses stay blocked)
const TILE = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mN89+7dfwAJbAPvLlE0ZQAAAABJRU5ErkJggg==', 'base64');
const tiles = (c) => c.route(/^https:\/\/tile\.openstreetmap\.org\//, (r) => r.fulfill({ status: 200, contentType: 'image/png', body: TILE }));
test('share location in a chat: now, and live with updates and Stop sharing', async ({ browser }) => {
  test.setTimeout(120000);
  const geo = { latitude: 31.95386, longitude: 35.91057, accuracy: 20 };
  const a = await open(browser, 'Map Phone', { setup: async (c) => { await tiles(c); await c.grantPermissions(['geolocation']); await c.setGeolocation(geo); } });
  const b = await open(browser, 'Map Laptop', { setup: tiles });
  await card(a.page, b.name);
  await card(b.page, a.name);
  await chatWith(a.page, b.name);
  const chatA = a.page.locator('#dlg-chat');
  const chatB = b.page.locator('#dlg-chat');
  await chatA.locator('[data-act=head-more]').click();
  await chatA.locator('.chat-head-menu [data-act=loc]').click();
  const pick = a.page.locator('#dlg-chat-loc');
  await expect(pick.locator('.chat-pick-list button')).toHaveCount(4);
  await pick.locator('.chat-pick-list button').first().click();
  // B gets a map card: OpenStreetMap pictures, a pin, the place, Open in Maps
  const locB = chatB.locator('.bubble.in.loc');
  await expect(locB).toHaveCount(1);
  await expect(locB.locator('.loc-info b')).toHaveText('📍 My location');
  await expect(locB.locator('.loc-info small')).toHaveText('31.95386, 35.91057');
  expect(await locB.locator('.loc-map img').first().getAttribute('src')).toMatch(/^https:\/\/tile\.openstreetmap\.org\/15\/\d+\/\d+\.png$/);
  expect(await locB.locator('a.btn').getAttribute('href')).toContain('31.95386,35.91057');
  await expect(chatA.locator('.bubble.out.loc')).toHaveCount(1);

  // Live for 15 minutes: the card says until when; a new place moves it on both; Stop sharing ends it
  await chatA.locator('[data-act=head-more]').click();
  await chatA.locator('.chat-head-menu [data-act=loc]').click();
  await pick.locator('.chat-pick-list button').nth(1).click();
  const liveB = chatB.locator('.bubble.in.loc').nth(1);
  await expect(liveB.locator('.loc-info b')).toContainText('Live location until');
  await expect(liveB.locator('.loc-pin.live')).toHaveCount(1);
  await a.page.waitForTimeout(10500);
  await a.context.setGeolocation({ latitude: 31.96, longitude: 35.92, accuracy: 10 });
  await expect(liveB.locator('a.btn')).toHaveAttribute('href', /31\.96,35\.92/, { timeout: 30000 });
  await expect(liveB.locator('.loc-info small')).toContainText('Updated');
  const stop = chatA.locator('.bubble.out.loc .loc-stop');
  await expect(stop).toHaveCount(1);
  await stop.click();
  await expect(liveB.locator('.loc-info b')).toHaveText('📍 Live location ended');
  await expect(chatA.locator('.loc-stop')).toHaveCount(0);
  expect(a.errors).toEqual([]);
  expect(b.errors).toEqual([]);
});

test('send a contact: a card with Save contact that saves a vCard', async ({ browser }) => {
  const a = await open(browser, 'Card Phone');
  const b = await open(browser, 'Card Laptop');
  await card(a.page, b.name);
  await card(b.page, a.name);
  await chatWith(a.page, b.name);
  const chatA = a.page.locator('#dlg-chat');
  const chatB = b.page.locator('#dlg-chat');
  await chatA.locator('[data-act=head-more]').click();
  await chatA.locator('.chat-head-menu [data-act=contact]').click();
  const dlg = a.page.locator('#dlg-chat-contact');
  await dlg.locator('[data-act=yes]').click();
  await expect(a.page.locator('#toast')).toContainText('Type a name and a phone or email.');
  await dlg.locator('#vc-name').fill('Lina Haddad');
  await dlg.locator('#vc-tel').fill('+962 79 123 4567');
  await dlg.locator('#vc-email').fill('lina@example.com');
  await dlg.locator('#vc-org').fill('Sun; Co');
  await dlg.locator('[data-act=yes]').click();
  const vc = chatB.locator('.bubble.in.vcard');
  await expect(vc.locator('.vc-head b')).toHaveText('Lina Haddad');
  await expect(vc.locator('.vc-head small')).toHaveText('Sun; Co');
  await expect(vc.locator('a[href^="tel:"]')).toHaveAttribute('href', 'tel:+962791234567');
  await expect(vc.locator('a[href^="mailto:"]')).toHaveText('lina@example.com');
  const download = b.page.waitForEvent('download');
  await vc.locator('.chat-acts .btn').click();
  const d = await download;
  expect(d.suggestedFilename()).toBe('Lina Haddad.vcf');
  const text = fs.readFileSync(await d.path(), 'utf8');
  expect(text).toContain('BEGIN:VCARD\r\nVERSION:3.0\r\nFN:Lina Haddad\r\nN:Haddad;Lina;;;\r\nTEL;TYPE=CELL:+962 79 123 4567\r\nEMAIL:lina@example.com\r\nORG:Sun\\; Co\r\nEND:VCARD');
  // An older OmniBeam (or a notification) shows the same message as text
  const item = await b.page.evaluate(() => Messages.items.find((m) => m.text.startsWith('👤')).text);
  expect(item).toBe('👤 Lina Haddad\n📞 +962 79 123 4567\n✉️ lina@example.com\n🏢 Sun; Co');
  expect(a.errors).toEqual([]);
  expect(b.errors).toEqual([]);
});

test('copy text from a photo and from a PDF, read on this device', async ({ browser }) => {
  test.setTimeout(150000);
  const a = await open(browser, 'Reader Laptop');
  const ocrRequests = [];
  a.page.on('request', (r) => { if (r.url().includes('/ocr/')) ocrRequests.push(new URL(r.url()).pathname); });
  // A photo of a sign: big black words on white
  await a.page.evaluate(async () => {
    const c = document.createElement('canvas');
    c.width = 900;
    c.height = 260;
    const g = c.getContext('2d');
    g.fillStyle = '#fff';
    g.fillRect(0, 0, c.width, c.height);
    g.fillStyle = '#000';
    g.font = 'bold 72px sans-serif';
    g.fillText('HELLO OMNIBEAM', 40, 110);
    g.font = '56px sans-serif';
    g.fillText('Room 42 opens at 9', 40, 200);
    const blob = await new Promise((r) => c.toBlob(r, 'image/png'));
    await loadMedia();
    window.Media.preview({ name: 'sign.png', type: 'image/png', size: blob.size, blob });
  });
  const pv = a.page.locator('#dlg-preview');
  await expect(pv).toBeVisible();
  await pv.locator('[data-act=ocr]').click();
  const box = a.page.locator('#dlg-ocr');
  await expect(box).toBeVisible();
  await expect(box.locator('textarea')).toHaveValue(/HELLO OMNIBEAM[\s\S]*Room 42 opens at 9/, { timeout: 90000 });
  await expect(box.locator('select')).toHaveValue('en');
  expect(ocrRequests).toEqual(expect.arrayContaining(['/ocr/tesseract.min.js', '/ocr/worker.min.js', '/ocr/lang/eng.traineddata.gz']));
  expect(ocrRequests.some((p) => /\/ocr\/tesseract-core-(simd-)?lstm\.wasm\.js$/.test(p))).toBe(true);
  await box.locator('[data-act=close]').click();
  await pv.locator('[data-act=close]').click();
  // A PDF with its own text: that text, without reading pictures
  const { PDFDocument, StandardFonts } = require('../public/pdf-lib.js');
  const doc = await PDFDocument.create();
  const pg = doc.addPage([400, 200]);
  pg.drawText('Invoice 1128 total 35 JOD', { x: 30, y: 120, size: 18, font: await doc.embedFont(StandardFonts.Helvetica) });
  const pdf = Buffer.from(await doc.save()).toString('base64');
  await a.page.evaluate(async (b64) => {
    const blob = new Blob([Uint8Array.from(atob(b64), (c) => c.charCodeAt(0))], { type: 'application/pdf' });
    window.Media.preview({ name: 'invoice.pdf', type: 'application/pdf', size: blob.size, blob });
  }, pdf);
  await pv.locator('[data-act=ocr]').click();
  await expect(box.locator('textarea')).toHaveValue('Invoice 1128 total 35 JOD', { timeout: 60000 });
  expect(a.errors).toEqual([]);
});

test('the new words are in all 20 languages, and How to Use has the six new parts', async () => {
  const keys = JSON.parse(fs.readFileSync(path.join(__dirname, 'upgrades-1128.keys.json'), 'utf8'));
  const src = ['app.js', 'later-ui.js', 'index.html', 'parts/info.html', 'chat.js', 'drop.js', 'request.js', 'media.js', 'wifi.js', 'ocr.js']
    .map((f) => fs.readFileSync(path.join(__dirname, '..', 'public', f), 'utf8')).join('\n');
  for (const k of keys) expect(src.includes(k) || src.includes(k.replace(/'/g, "\\'")), `used: ${k}`).toBe(true);
  const LANGS = Object.keys(require('../public/i18n.js')).filter((c) => c !== 'en');
  expect(LANGS).toHaveLength(19);
  for (const code of LANGS) {
    const pack = require(`../public/lang/${code}.js`);
    for (const k of keys) {
      const v = pack.strings[k];
      expect(v, `${code}: ${k}`).toBeTruthy();
      expect((v.match(/\{\w+\}/g) || []).sort(), `${code}: ${k}`).toEqual((k.match(/\{\w+\}/g) || []).sort());
    }
  }
  for (const code of ['en', ...LANGS]) {
    const page = fs.readFileSync(path.join(__dirname, '..', 'public', 'pages', code, 'how-to-use.html'), 'utf8');
    for (const id of ['link-opens-later', 'request-poster', 'wifi-qr', 'chat-location', 'chat-contact', 'copy-text']) expect(page, `${code}: ${id}`).toContain(`<details id="${id}">`);
  }
  // The download page's own words
  const get = fs.readFileSync(path.join(__dirname, '..', 'public', 'get.js'), 'utf8');
  for (const code of LANGS) expect(get, code).toMatch(new RegExp(`\\n    "?${code}"?: \\{[^}]*These files open on \\{date\\}\\.`));
});
