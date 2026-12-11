// Nine more upgrades (2026-12-01): pause and resume a send, mute one chat, auto-reply, saved replies, Photos to PDF,
// PDF to pictures and Watermark (File tools), Record my screen (record.js), a 24-hour status (status.js) and Make a
// QR code (qrmake.js). And their words in all 20 languages, and How to Use.
const fs = require('fs');
const os = require('os');
const path = require('path');
const zlib = require('zlib');
const crypto = require('crypto');
const { test, expect } = require('@playwright/test');
const { openDevice, card, menu, settingsTab } = require('./helpers');

let devices = [];
test.afterEach(async () => {
  for (const d of devices) await d.close();
  devices = [];
});
const open = async (browser, name, opts = {}) => { const d = await openDevice(browser, name, opts); devices.push(d); return d; };
const chatWith = (page, name) => page.evaluate((n) => openChat([...peers.values()].find((p) => p.info.name === n)), name);
const paired = (name, secret = 'ab'.repeat(32)) => JSON.stringify([{ secret, name, at: Date.now(), seen: Date.now() }]);

// A small PNG picture (w × h, one colour), made here
function png(w, h, [r, g, b]) {
  const crcTab = [];
  for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; crcTab[n] = c >>> 0; }
  const crc = (buf) => { let c = ~0; for (const x of buf) c = crcTab[(c ^ x) & 255] ^ (c >>> 8); return (~c) >>> 0; };
  const chunk = (type, data) => {
    const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
    const td = Buffer.concat([Buffer.from(type), data]);
    const c = Buffer.alloc(4); c.writeUInt32BE(crc(td));
    return Buffer.concat([len, td, c]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 2;
  const row = Buffer.alloc(1 + w * 3);
  for (let x = 0; x < w; x++) { row[1 + x * 3] = r; row[2 + x * 3] = g; row[3 + x * 3] = b; }
  const raw = Buffer.concat(Array.from({ length: h }, () => row));
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}

test('File tools: Photos to PDF, PDF to pictures and Watermark', async ({ browser }) => {
  test.setTimeout(120000);
  const a = await open(browser, 'Tools A');
  const pics = [png(800, 600, [200, 30, 30]), png(400, 900, [30, 30, 200])].map((b) => b.toString('base64'));
  await a.page.evaluate(async (pics) => {
    await loadFileTools();
    FileTools.open(null, 'topdf');
    const files = pics.map((b, i) => new File([Uint8Array.from(atob(b), (c) => c.charCodeAt(0))], `p${i + 1}.png`, { type: 'image/png' }));
    FileTools.setToPdf(files);
  }, pics);
  const dlg = a.page.locator('#dlg-ftools');
  await expect(dlg.locator('[data-tab=topdf]')).toHaveText('Photos to PDF');
  await expect(dlg.locator('[data-tab=topdf]')).toHaveAttribute('aria-selected', 'true');
  await expect(dlg.locator('[data-list=tp] li')).toHaveCount(2);
  await dlg.locator('[data-act=topdf]').click();
  await expect(dlg.locator('.ft-state')).toHaveText('Done: one PDF with 2 pages.', { timeout: 30000 });
  const pdf = await a.page.evaluate(async () => {
    const f = FileTools.results()[0];
    const doc = await PDFLib.PDFDocument.load(await f.arrayBuffer());
    const p = doc.getPages().map((pg) => [Math.round(pg.getWidth()), Math.round(pg.getHeight())]);
    return { name: f.name, pages: p, b64: btoa(String.fromCharCode(...new Uint8Array(await f.arrayBuffer()))) };
  });
  expect(pdf.name).toMatch(/^Photos \d{4}-\d\d-\d\d \(2\)\.pdf$/);
  // A4 turned to match each photo: wide, then tall
  expect(pdf.pages).toEqual([[842, 595], [595, 842]]);

  // PDF to pictures: that PDF's two pages, as JPEGs
  await a.page.evaluate(async (b64) => {
    FileTools.open(null, 'topics');
    FileTools.setToPics(new File([Uint8Array.from(atob(b64), (c) => c.charCodeAt(0))], 'photos.pdf', { type: 'application/pdf' }));
  }, pdf.b64);
  await expect(dlg.locator('.ft-tiname')).toContainText('photos.pdf');
  await dlg.locator('[data-act=topics]').click();
  await expect(dlg.locator('.ft-state')).toHaveText('Done: 2 pictures.', { timeout: 30000 });
  await expect(dlg.locator('[data-list=out] li .n')).toHaveText(['photos - page 1.jpg', 'photos - page 2.jpg']);
  const firstPage = await a.page.evaluate(async () => {
    const bmp = await createImageBitmap(FileTools.results()[0]);
    const c = document.createElement('canvas');
    c.width = bmp.width; c.height = bmp.height;
    const g = c.getContext('2d');
    g.drawImage(bmp, 0, 0);
    return { w: bmp.width, h: bmp.height, mid: [...g.getImageData(bmp.width / 2, bmp.height / 2, 1, 1).data.slice(0, 3)], type: FileTools.results()[0].type };
  });
  expect(firstPage.type).toBe('image/jpeg');
  expect(firstPage.w).toBeGreaterThan(firstPage.h); // the wide page
  expect(firstPage.mid[0]).toBeGreaterThan(150); // the red photo
  expect(firstPage.mid[2]).toBeLessThan(90);

  // Watermark: white text in the bottom corner of a dark photo
  await a.page.evaluate(async (b) => {
    FileTools.open(null, 'mark');
    FileTools.setMark([new File([Uint8Array.from(atob(b), (c) => c.charCodeAt(0))], 'dark.png', { type: 'image/png' })], '© OMNIBEAM TEST', 'br');
  }, png(1000, 700, [20, 20, 20]).toString('base64'));
  await expect(dlg.locator('.ft-wmprev')).toBeVisible();
  await dlg.locator('[data-act=mark]').click();
  await expect(dlg.locator('.ft-state')).toHaveText('Done: 1 pictures.', { timeout: 30000 });
  await expect(dlg.locator('[data-list=out] li .n')).toHaveText('dark (watermark).jpg');
  const light = await a.page.evaluate(async () => {
    const bmp = await createImageBitmap(FileTools.results()[0]);
    const c = document.createElement('canvas');
    c.width = bmp.width; c.height = bmp.height;
    const g = c.getContext('2d');
    g.drawImage(bmp, 0, 0);
    const bright = (x0, y0, w, h) => { const d = g.getImageData(x0, y0, w, h).data; let n = 0; for (let i = 0; i < d.length; i += 4) if (d[i] > 90) n++; return n; };
    return { corner: bright(bmp.width - 420, bmp.height - 90, 400, 80), top: bright(0, 0, 400, 80) };
  });
  expect(light.corner).toBeGreaterThan(200);
  expect(light.top).toBe(0);
  expect(a.errors).toEqual([]);
});

test('pause and resume a send: both cards say Paused, nothing moves, then it finishes', async ({ browser }) => {
  test.setTimeout(150000);
  const a = await open(browser, 'Pause A');
  const b = await open(browser, 'Pause B');
  const file = path.join(os.tmpdir(), `omnibeam-pause-${process.pid}.bin`);
  fs.writeFileSync(file, crypto.randomBytes(120 * 1024 * 1024));
  try {
    const target = await card(a.page, b.name);
    await card(b.page, a.name);
    const chooser = a.page.waitForEvent('filechooser');
    await target.hover();
    await target.locator('[data-act=files]').click();
    await (await chooser).setFiles(file);
    const ask = b.page.locator('#dlg-request');
    await expect(ask).toBeVisible();
    // Pause as soon as the first bytes arrive
    const paused = a.page.evaluate((n) => new Promise((resolve) => {
      const p = [...peers.values()].find((x) => x.info.name === n);
      const tick = setInterval(() => { if (p.prog && p.prog.done > 0) { clearInterval(tick); p.setPaused(true); resolve(p.prog.done); } }, 5);
    }), b.name);
    await ask.locator('[data-act=accept]').click();
    await paused;
    const aCard = await card(a.page, b.name);
    const bCard = await card(b.page, a.name);
    await expect(aCard).toHaveClass(/paused/);
    await expect(aCard.locator('.xfer-sub')).toContainText('Paused');
    await expect(bCard).toHaveClass(/paused/);
    await expect(bCard.locator('.xfer-sub')).toContainText('Paused');
    await expect(bCard.locator('.xfer-pause')).toHaveAttribute('aria-pressed', 'true');
    // What was on the way arrives, then nothing more
    await b.page.waitForTimeout(1500);
    const got = () => b.page.evaluate((n) => [...peers.values()].find((x) => x.info.name === n).prog?.done, a.name);
    const before = await got();
    await b.page.waitForTimeout(2500);
    expect(await got()).toBe(before);
    expect(before).toBeLessThan(120 * 1024 * 1024);
    // B presses it again: the send goes on and finishes
    await bCard.locator('.xfer-pause').click();
    await expect(aCard).not.toHaveClass(/paused/);
    await expect(b.page.locator('#dlg-received')).toBeVisible({ timeout: 90000 });
  } finally {
    fs.rmSync(file, { force: true });
  }
  expect(a.errors.concat(b.errors)).toEqual([]);
});

test('mute one chat: no pop-up or banner, the number still shows; then unmute', async ({ browser }) => {
  const a = await open(browser, 'Mute A');
  const b = await open(browser, 'Mute B');
  await card(a.page, b.name);
  await card(b.page, a.name);
  await chatWith(a.page, b.name);
  const chatA = a.page.locator('#dlg-chat');
  await chatA.locator('[data-act=head-more]').click();
  await expect(chatA.locator('.chat-head-menu [data-act=mute]')).toHaveText('Mute this chat');
  await chatA.locator('.chat-head-menu [data-act=mute]').click();
  const pick = a.page.locator('#dlg-chat-mute');
  await expect(pick.locator('.chat-pick-list button')).toHaveText(['For 8 hours', 'For a week', 'Always']);
  await pick.locator('.chat-pick-list button', { hasText: 'For 8 hours' }).click();
  await expect(chatA.locator('.chat-state')).toContainText('🔕');
  await chatA.locator('[data-act=close]').click();
  await expect(chatA).toBeHidden();

  await chatWith(b.page, a.name);
  const chatB = b.page.locator('#dlg-chat');
  await chatB.locator('textarea').fill('Quiet one');
  await chatB.locator('[data-act=send]').click();
  await expect.poll(() => a.page.evaluate(() => Messages.items.some((m) => m.text === 'Quiet one'))).toBe(true);
  await a.page.waitForTimeout(600);
  await expect(a.page.locator('#msg-banner.show')).toHaveCount(0);
  await expect(chatA).toBeHidden();
  await expect((await card(a.page, b.name)).locator('.chat-badge')).toHaveText('1');

  // Unmute: the next one opens the chat by itself again
  await chatWith(a.page, b.name);
  await chatA.locator('[data-act=head-more]').click();
  await expect(chatA.locator('.chat-head-menu [data-act=mute]')).toContainText('Unmute');
  await chatA.locator('.chat-head-menu [data-act=mute]').click();
  await expect(a.page.locator('.toast').last()).toContainText('Chat unmuted');
  expect(await a.page.evaluate(() => localStorage.getItem('omnibeam-mute'))).toBe(null);
  await chatA.locator('[data-act=close]').click();
  await chatB.locator('textarea').fill('Loud one');
  await chatB.locator('[data-act=send]').click();
  await expect(chatA).toBeVisible({ timeout: 15000 });
  expect(a.errors.concat(b.errors)).toEqual([]);
});

test('auto-reply answers once an hour, never another auto-reply; saved replies send with one tap', async ({ browser }) => {
  const a = await open(browser, 'Auto A');
  const b = await open(browser, 'Auto B');
  await card(a.page, b.name);
  await card(b.page, a.name);
  await menu(a.page, 'btn-settings');
  await settingsTab(a.page, 'transfers');
  await a.page.locator('#autoreply-on').check();
  await expect(a.page.locator('#autoreply-text')).toBeVisible();
  await a.page.locator('#autoreply-text').fill('Driving, back soon');
  await a.page.locator('#autoreply-text').blur();
  expect(JSON.parse(await a.page.evaluate(() => localStorage.getItem('omnibeam-autoreply')))).toEqual({ on: true, text: 'Driving, back soon' });
  await a.page.keyboard.press('Escape');

  await chatWith(b.page, a.name);
  const chatB = b.page.locator('#dlg-chat');
  await chatB.locator('textarea').fill('Where are you?');
  await chatB.locator('[data-act=send]').click();
  await expect(chatB.locator('.bubble.in')).toHaveText(/🤖 Driving, back soon/, { timeout: 15000 });
  await chatB.locator('textarea').fill('Hello?');
  await chatB.locator('[data-act=send]').click();
  await expect.poll(() => a.page.evaluate(() => Messages.items.some((m) => m.text === 'Hello?'))).toBe(true);
  await b.page.waitForTimeout(1500);
  await expect(chatB.locator('.bubble.in')).toHaveCount(1);

  // Saved replies: the four to start with, add one, send it with a tap
  await chatB.locator('[data-act=replies]').click();
  const box = chatB.locator('.chat-replies');
  await expect(box.locator('.sr-use')).toHaveText(['On my way!', "I'll call you later.", 'Thanks!', 'Can we talk later?']);
  await box.locator('.sr-add input').fill('See you at 5');
  await box.locator('[data-sradd]').click();
  await expect(box.locator('.sr-use')).toHaveCount(5);
  await box.locator('.sr-use', { hasText: 'See you at 5' }).click();
  await expect(box).toBeHidden();
  await expect.poll(() => a.page.evaluate(() => Messages.items.some((m) => m.text === 'See you at 5'))).toBe(true);
  // Remove one
  await chatB.locator('[data-act=replies]').click();
  await box.locator('.sr-x').first().click();
  await expect(box.locator('.sr-use')).toHaveCount(4);
  expect(a.errors.concat(b.errors)).toEqual([]);
});

test('a 24-hour status reaches paired devices, shows Seen by, and can be deleted', async ({ browser }) => {
  const a = await open(browser, 'Status A', { storage: { 'omnibeam-paired': paired('Status B') } });
  const b = await open(browser, 'Status B', { storage: { 'omnibeam-paired': paired('Status A') } });
  await expect.poll(() => b.page.evaluate(() => [...peers.values()].some((p) => p.pairSecret && p.info.name === 'Status A'))).toBe(true);
  await expect.poll(() => a.page.evaluate(() => [...peers.values()].some((p) => p.pairSecret && p.info.name === 'Status B'))).toBe(true);
  await expect(a.page.locator('#status-strip')).toBeHidden();
  await menu(a.page, 'btn-status');
  const dlg = a.page.locator('#dlg-status');
  await expect(dlg.locator('#st-title')).toHaveText('My status');
  await dlg.locator('.st-text').fill('Gone fishing 🎣');
  await dlg.locator('[data-bg="#12a150"]').click();
  await dlg.locator('[data-act=post]').click();
  await expect(dlg.locator('.st-mine')).toBeVisible();
  await expect(dlg.locator('.st-seen')).toHaveText('Not seen yet');
  await expect(a.page.locator('#status-strip [data-st=mine]')).toBeVisible();

  // B: a round button with a ring; opening it shows the text, then A sees "Seen by"
  const bubble = b.page.locator('#status-strip .st-bubble.unseen');
  await expect(bubble).toBeVisible({ timeout: 15000 });
  await expect(bubble.locator('.st-name')).toHaveText('Status A');
  await bubble.click();
  const view = b.page.locator('#dlg-status-view');
  await expect(view.locator('.st-vbody p')).toHaveText('Gone fishing 🎣');
  await expect(view.locator('.st-vhead b')).toHaveText('Status A');
  await view.click();
  await expect(view).toBeHidden();
  await expect(b.page.locator('#status-strip .st-bubble.unseen')).toHaveCount(0);
  await expect(dlg.locator('.st-seen')).toHaveText('Seen by Status B', { timeout: 15000 });

  // Older than a day: gone
  const old = await b.page.evaluate(() => { const s = JSON.parse(localStorage.getItem('omnibeam-status')); for (const o of Object.values(s.others)) o.at -= 25 * 3600 * 1000; localStorage.setItem('omnibeam-status', JSON.stringify(s)); Status.paint(); return Object.keys(Status.all().others).length; });
  expect(old).toBe(0);
  await expect(b.page.locator('#status-strip')).toBeHidden();

  // Delete: gone on A (and B is told)
  await dlg.locator('[data-act=del]').click();
  await expect(a.page.locator('.toast').last()).toContainText('Status deleted');
  await expect(a.page.locator('#status-strip')).toBeHidden();
  expect(await a.page.evaluate(() => localStorage.getItem('omnibeam-status'))).toBe(null);
  expect(a.errors.concat(b.errors)).toEqual([]);
});

test('Make a QR code: the code reads back as the text, and saves as a PNG', async ({ browser }) => {
  const a = await open(browser, 'QR A');
  await menu(a.page, 'btn-qrmake');
  const dlg = a.page.locator('#dlg-qrmake');
  await expect(dlg.locator('#qm-title')).toHaveText('Make a QR code');
  await expect(dlg.locator('[data-act=save]')).toBeDisabled();
  await dlg.locator('.qm-text').fill('https://omnibeam.site/how-to-use');
  await expect(dlg.locator('.qm-code svg')).toBeVisible();
  const download = a.page.waitForEvent('download');
  await dlg.locator('[data-act=save]').click();
  const d = await download;
  expect(d.suggestedFilename()).toBe('QR omnibeam site how to use.png');
  const b64 = fs.readFileSync(await d.path()).toString('base64');
  const read = await a.page.evaluate(async (b) => {
    await loadScript('/jsqr.js?v=1');
    const bmp = await createImageBitmap(new Blob([Uint8Array.from(atob(b), (c) => c.charCodeAt(0))], { type: 'image/png' }));
    const c = document.createElement('canvas');
    c.width = bmp.width; c.height = bmp.height;
    const g = c.getContext('2d');
    g.drawImage(bmp, 0, 0);
    const img = g.getImageData(0, 0, c.width, c.height);
    return jsQR(img.data, img.width, img.height)?.data;
  }, b64);
  expect(read).toBe('https://omnibeam.site/how-to-use');
  expect(a.errors).toEqual([]);
});

test('Record my screen: in the ⋯ menu on a computer, records and offers the video', async ({ browser }) => {
  const a = await open(browser, 'Rec A');
  await menu(a.page, 'btn-record');
  const dlg = a.page.locator('#dlg-record');
  await expect(dlg.locator('#rec-title')).toHaveText('Record my screen');
  await dlg.locator('[data-act=start]').click();
  // The test browser picks a fake screen by itself where it can
  const started = await a.page.waitForFunction(() => window.Record?.recording(), null, { timeout: 5000 }).then(() => true, () => false);
  console.log(started ? 'Screen recording started' : 'Screen recording could not start in this browser: checked the dialog only');
  if (started) {
    await expect(dlg.locator('.rec-live')).toBeVisible();
    await a.page.waitForTimeout(1500);
    await dlg.locator('[data-act=stop]').click();
    await expect(dlg.locator('.rec-done')).toBeVisible({ timeout: 10000 });
    const f = await a.page.evaluate(() => { const r = Record.result(); return { name: r.name, size: r.size, type: r.type }; });
    expect(f.name).toMatch(/^Screen \d{4}-\d\d-\d\d \d\d\.\d\d\.(mp4|webm)$/);
    expect(f.size).toBeGreaterThan(0);
  }
  // Phones don't have it
  const phone = await open(browser, 'Rec phone', { userAgent: 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36' });
  expect(await phone.page.locator('#btn-record').isHidden()).toBe(true);
  expect(a.errors.concat(phone.errors)).toEqual([]);
});

test('the new words are in all 20 languages, and How to Use has the nine new features', () => {
  const keys = JSON.parse(fs.readFileSync(path.join(__dirname, 'upgrades-1201.keys.json'), 'utf8'));
  const src = ['app.js', 'later-ui.js', 'index.html', 'parts/info.html', 'chat.js', 'ftools.js', 'status.js', 'record.js', 'qrmake.js']
    .map((f) => fs.readFileSync(path.join(__dirname, '..', 'public', f), 'utf8')).join('\n');
  const unesc = (s) => s.replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>');
  for (const k of keys) expect(src.includes(k) || src.includes(k.replace(/'/g, "\\'")) || unesc(src).includes(k), `used: ${k}`).toBe(true);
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
  const ids = ['pause-send', 'mute-chat', 'auto-reply', 'saved-replies', 'photos-to-pdf', 'pdf-to-pictures', 'watermark', 'record-screen', 'my-status', 'make-qr'];
  for (const code of ['en', ...LANGS]) {
    const page = fs.readFileSync(path.join(__dirname, '..', 'public', 'pages', code, 'how-to-use.html'), 'utf8');
    for (const id of ids) expect(page, `${code}: ${id}`).toContain(`<details id="${id}">`);
  }
});
