// Seven more upgrades (2026-11-30): Make a PDF smaller and Photo collage (File tools), locked (and hidden) chats,
// read ticks and Last seen kept private, Remind me on a chat message, Motion alert on a phone camera (webcam.js),
// and a calendar event card in the chat (chatmore.js). And their words in all 20 languages, and How to Use.
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const { test, expect } = require('@playwright/test');
const { openDevice, card, menu, settingsTab } = require('./helpers');

const ANDROID = 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36';
let devices = [];
test.afterEach(async () => {
  for (const d of devices) await d.close();
  devices = [];
});
const open = async (browser, name, opts = {}) => { const d = await openDevice(browser, name, opts); devices.push(d); return d; };
const chatWith = (page, name) => page.evaluate((n) => openChat([...peers.values()].find((p) => p.info.name === n)), name);
const paired = (name, secret = 'ef'.repeat(32)) => JSON.stringify([{ secret, name, at: Date.now(), seen: Date.now() }]);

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

test('File tools: Make a PDF smaller, and a Photo collage', async ({ browser }) => {
  test.setTimeout(120000);
  const a = await open(browser, 'Tools A');
  // A PDF with one big noisy picture (about 5 MB): its pages as pictures make it much smaller
  const before = await a.page.evaluate(async () => {
    await loadScript('/pdf-lib.js?v=1.17.1');
    const c = document.createElement('canvas');
    c.width = 1200; c.height = 1200;
    const g = c.getContext('2d');
    const img = g.createImageData(1200, 1200);
    for (let i = 0; i < img.data.length; i++) img.data[i] = i % 4 === 3 ? 255 : (Math.random() * 256) | 0;
    g.putImageData(img, 0, 0);
    const blob = await new Promise((r) => c.toBlob(r, 'image/png'));
    const doc = await PDFLib.PDFDocument.create();
    const pic = await doc.embedPng(new Uint8Array(await blob.arrayBuffer()));
    for (let i = 0; i < 2; i++) doc.addPage([400, 400]).drawImage(pic, { x: 0, y: 0, width: 400, height: 400 });
    const bytes = await doc.save();
    await loadFileTools();
    FileTools.open(null, 'small');
    FileTools.setSmall(new File([bytes], 'scan.pdf', { type: 'application/pdf' }));
    return bytes.length;
  });
  expect(before).toBeGreaterThan(2e6);
  const dlg = a.page.locator('#dlg-ftools');
  await expect(dlg.locator('[data-tab=small]')).toHaveText('Make a PDF smaller');
  await expect(dlg.locator('[data-tab=small]')).toHaveAttribute('aria-selected', 'true');
  await expect(dlg.locator('.ft-smname')).toContainText('scan.pdf');
  await dlg.locator('[data-act=shrink]').click();
  await expect(dlg.locator('.ft-state')).toHaveText(/^Done: \d+% smaller .*Its text can't be selected or searched any more\.$/, { timeout: 60000 });
  await expect(dlg.locator('[data-list=out] li .n')).toHaveText('scan (smaller).pdf');
  const after = await a.page.evaluate(async () => {
    const f = FileTools.results()[0];
    const doc = await PDFLib.PDFDocument.load(await f.arrayBuffer());
    return { size: f.size, pages: doc.getPageCount(), w: doc.getPage(0).getWidth() };
  });
  expect(after.pages).toBe(2);
  expect(after.w).toBe(400);
  expect(after.size).toBeLessThan(before / 3);

  // Photo collage: the layout, then four pictures in one square JPEG
  expect(await a.page.evaluate(() => [2, 3, 4, 5, 7, 9].map((n) => FileTools.clRows(n, 'sq')))).toEqual([[2], [1, 2], [2, 2], [2, 3], [2, 2, 3], [3, 3, 3]]);
  expect(await a.page.evaluate(() => FileTools.clRows(2, 'tall'))).toEqual([1, 1]);
  await dlg.locator('[data-cat=img]').click(); // (the Photos group, 2026-12-02)
  await dlg.locator('[data-tab=collage]').click();
  await expect(dlg.locator('[data-act=collage]')).toBeDisabled();
  const chooser = a.page.waitForEvent('filechooser');
  await dlg.locator('[data-act=add-cl]').click();
  await (await chooser).setFiles([
    { name: 'a.png', mimeType: 'image/png', buffer: png(300, 200, [220, 30, 30]) },
    { name: 'b.png', mimeType: 'image/png', buffer: png(200, 300, [30, 200, 30]) },
    { name: 'c.png', mimeType: 'image/png', buffer: png(250, 250, [30, 30, 220]) },
    { name: 'd.png', mimeType: 'image/png', buffer: png(400, 100, [230, 200, 20]) },
  ]);
  await expect(dlg.locator('[data-list=cl] li')).toHaveCount(4);
  await expect(dlg.locator('.ft-clprev')).toBeVisible();
  await dlg.locator('#ft-clgap').selectOption('black');
  await dlg.locator('[data-act=collage]').click();
  await expect(dlg.locator('.ft-state')).toHaveText('Done: one picture with 4 photos.', { timeout: 20000 });
  await expect(dlg.locator('[data-list=out] li .n')).toHaveText(/^Collage \d{4}-\d\d-\d\d \(4\)\.jpg$/);
  const px = await a.page.evaluate(async () => {
    const bmp = await createImageBitmap(FileTools.results()[0]);
    const c = document.createElement('canvas');
    c.width = bmp.width; c.height = bmp.height;
    const g = c.getContext('2d');
    g.drawImage(bmp, 0, 0);
    const at = (x, y) => [...g.getImageData(x, y, 1, 1).data.slice(0, 3)];
    // top left: red photo, top right: green, bottom left: blue, bottom right: yellow; the border is black
    return { w: bmp.width, h: bmp.height, tl: at(500, 500), tr: at(1500, 500), bl: at(500, 1500), br: at(1500, 1500), edge: at(3, 3) };
  });
  expect([px.w, px.h]).toEqual([2048, 2048]);
  const near = (got, want) => got.every((v, i) => Math.abs(v - want[i]) < 40);
  expect(near(px.tl, [220, 30, 30])).toBe(true);
  expect(near(px.tr, [30, 200, 30])).toBe(true);
  expect(near(px.bl, [30, 30, 220])).toBe(true);
  expect(near(px.br, [230, 200, 20])).toBe(true);
  expect(near(px.edge, [0, 0, 0])).toBe(true);
  expect(a.errors).toEqual([]);
});

test('a locked chat asks for its PIN, shows new messages without words, can be hidden, and the lock can be removed', async ({ browser }) => {
  test.setTimeout(120000);
  const a = await open(browser, 'Lock A');
  const b = await open(browser, 'Lock B');
  await card(a.page, b.name);
  await card(b.page, a.name);
  await chatWith(a.page, b.name);
  const chatA = a.page.locator('#dlg-chat');
  await chatA.locator('[data-act=head-more]').click();
  await expect(chatA.locator('.chat-head-menu [data-act=lock]')).toHaveText('Lock chat');
  await chatA.locator('.chat-head-menu [data-act=lock]').click();
  const lock = a.page.locator('#dlg-chatlock');
  await expect(lock.locator('#chatlock-title')).toHaveText('Lock this chat');
  await lock.locator('#chatlock-a').fill('1234');
  await lock.locator('#chatlock-b').fill('1243');
  await lock.locator('[data-act=yes]').click();
  await expect(lock.locator('.cl-msg')).toHaveText('The two PINs are not the same.');
  await lock.locator('#chatlock-b').fill('1234');
  await lock.locator('[data-act=yes]').click();
  await expect(lock).toBeHidden();
  await expect(a.page.locator('.toast').last()).toContainText('Chat locked');
  // Only the hash is kept
  const conf = await a.page.evaluate(() => localStorage.getItem('omnibeam-chatlock'));
  expect(conf).not.toContain('1234');
  await chatA.locator('[data-act=close]').click();
  await expect(chatA).toBeHidden();

  // A message comes: the chat doesn't open; the banner has no words
  await chatWith(b.page, a.name);
  const chatB = b.page.locator('#dlg-chat');
  await chatB.locator('textarea').fill('The secret plan');
  await chatB.locator('[data-act=send]').click();
  const banner = a.page.locator('#msg-banner');
  await expect(banner).toHaveClass(/show/, { timeout: 15000 });
  await expect(banner).toContainText('New message');
  await expect(banner).not.toContainText('secret');
  await expect(chatA).toBeHidden();
  // Opening it asks for the PIN: wrong, then right
  await banner.locator('.msg-banner-open').click();
  await expect(lock.locator('#chatlock-title')).toHaveText('This chat is locked');
  await lock.locator('#chatlock-a').fill('9999');
  await lock.locator('[data-act=yes]').click();
  await expect(lock.locator('.cl-msg')).toHaveText('Wrong PIN. Try again.');
  await expect(chatA).toBeHidden();
  await lock.locator('#chatlock-a').fill('1234');
  await lock.locator('[data-act=yes]').click();
  await expect(chatA).toBeVisible();
  await expect(chatA.locator('.bubble.in')).toContainText('The secret plan');

  // Hide it too: no banner and no number on the card
  await chatA.locator('[data-act=head-more]').click();
  await chatA.locator('.chat-head-menu [data-act=lock-hide]').click();
  await chatA.locator('[data-act=close]').click();
  await chatB.locator('textarea').fill('Second one');
  await chatB.locator('[data-act=send]').click();
  await expect.poll(() => a.page.evaluate(() => Messages.items.some((m) => m.text === 'Second one'))).toBe(true);
  await a.page.waitForTimeout(500);
  await expect(banner).not.toHaveClass(/show/);
  await expect((await card(a.page, b.name)).locator('.chat-badge')).toHaveCount(0);

  // Remove the lock (asks the PIN first): the chat opens by itself again
  await a.page.evaluate((n) => { openChat([...peers.values()].find((p) => p.info.name === n)); }, b.name);
  await lock.locator('#chatlock-a').fill('1234');
  await lock.locator('[data-act=yes]').click();
  await chatA.locator('[data-act=head-more]').click();
  await expect(chatA.locator('.chat-head-menu [data-act=lock]')).toHaveText('Remove chat lock');
  await chatA.locator('.chat-head-menu [data-act=lock]').click();
  await lock.locator('#chatlock-a').fill('1234');
  await lock.locator('[data-act=yes]').click();
  await expect(a.page.locator('.toast').last()).toContainText('Chat lock removed');
  expect(await a.page.evaluate(() => localStorage.getItem('omnibeam-chatlock'))).toBe(null);
  await chatA.locator('[data-act=close]').click();
  await chatB.locator('textarea').fill('Open again');
  await chatB.locator('[data-act=send]').click();
  await expect(chatA).toBeVisible({ timeout: 15000 });
  expect(a.errors.concat(b.errors)).toEqual([]);
});

test('read ticks and Last seen can be kept private (Settings > Privacy)', async ({ browser }) => {
  const a = await open(browser, 'Priv A', { storage: { 'omnibeam-paired': paired('Priv B') } });
  const b = await open(browser, 'Priv B', { storage: { 'omnibeam-paired': paired('Priv A') } });
  await expect.poll(() => b.page.evaluate(() => [...peers.values()].some((p) => p.pairSecret && p.info.name === 'Priv A'))).toBe(true);
  // A turns both off
  await menu(a.page, 'btn-settings');
  await settingsTab(a.page, 'privacy');
  await expect(a.page.locator('#priv-read')).toBeChecked();
  await a.page.locator('#priv-read').uncheck();
  await a.page.locator('#priv-seen').uncheck();
  expect(JSON.parse(await a.page.evaluate(() => localStorage.getItem('omnibeam-privacy')))).toEqual({ noRead: 1, noSeen: 1 });
  await a.page.keyboard.press('Escape');
  // B is told at once not to show A's Last seen
  await expect.poll(() => b.page.evaluate(() => loadPaired()[0].hs)).toBe(true);
  expect(await b.page.evaluate(() => lastSeenText(loadPaired()[0]))).toBe('');
  // B writes; A reads it (its chat opens), but B's ticks stay grey "arrived"
  await chatWith(b.page, a.name);
  const chatB = b.page.locator('#dlg-chat');
  await chatB.locator('textarea').fill('Did you read this?');
  await chatB.locator('[data-act=send]').click();
  const chatA = a.page.locator('#dlg-chat');
  await expect(chatA.locator('.bubble.in')).toContainText('Did you read this?', { timeout: 15000 });
  await expect(chatB.locator('.bubble.out .tick')).toHaveClass(/\bd\b/, { timeout: 15000 });
  await a.page.waitForTimeout(1500);
  await expect(chatB.locator('.bubble.out .tick')).not.toHaveClass(/\br\b/);
  // Turned on again: B sees read ticks and Last seen
  await a.page.evaluate(() => { Privacy.set('noRead', false); Privacy.set('noSeen', false); });
  await expect.poll(() => b.page.evaluate(() => loadPaired()[0].hs)).toBe(false);
  await a.page.locator('#dlg-chat [data-act=close]').click();
  await chatB.locator('textarea').fill('And this one?');
  await chatB.locator('[data-act=send]').click();
  await expect(chatB.locator('.bubble.out').last().locator('.tick')).toHaveClass(/\br\b/, { timeout: 15000 });
  expect(a.errors.concat(b.errors)).toEqual([]);
});

test('Remind me on a message: ⏰ next to it, then a reminder that opens the chat at that message', async ({ browser }) => {
  const a = await open(browser, 'Remind A');
  const b = await open(browser, 'Remind B');
  await card(a.page, b.name);
  await chatWith(b.page, a.name);
  const chatB = b.page.locator('#dlg-chat');
  await chatB.locator('textarea').fill('Call the dentist');
  await chatB.locator('[data-act=send]').click();
  const chatA = a.page.locator('#dlg-chat');
  const bubble = chatA.locator('.bubble.in').filter({ hasText: 'dentist' });
  await expect(bubble).toBeVisible({ timeout: 15000 });
  await bubble.click({ button: 'right' });
  const item = chatA.locator('.chat-menu [data-menu=remind]');
  await expect(item).toHaveText(/Remind me$/);
  await item.click();
  const pick = a.page.locator('#dlg-chat-remind');
  await expect(pick.locator('h3')).toHaveText('Remind me');
  await pick.locator('.chat-pick-list button').filter({ hasText: 'In 1 hour' }).click();
  await expect(bubble.locator('.msg-remind')).toHaveText('⏰');
  const r = await a.page.evaluate(() => Reminders.all());
  expect(r).toHaveLength(1);
  expect(r[0].text).toBe('Call the dentist');
  expect(Math.abs(r[0].at - Date.now() - 3600000)).toBeLessThan(10000);
  // Due now: the banner shows it; it opens the chat at the message
  await chatA.locator('[data-act=close]').click();
  await a.page.evaluate(() => { const l = Reminders.all(); l[0].at = Date.now() + 800; Reminders.save(l); Reminders.arm(); });
  const banner = a.page.locator('#remind-banner');
  await expect(banner).toHaveClass(/show/, { timeout: 10000 });
  await expect(banner).toContainText('Reminder:');
  await expect(banner).toContainText('Call the dentist');
  expect(await a.page.evaluate(() => Reminders.all().length)).toBe(0);
  await banner.locator('.msg-banner-open').click();
  await expect(chatA).toBeVisible();
  await expect(chatA.locator('.bubble.flash')).toContainText('dentist');
  await expect(bubble.locator('.msg-remind')).toHaveCount(0);
  expect(a.errors.concat(b.errors)).toEqual([]);
});

test('Send an event: a calendar card on both devices with Add to calendar (.ics) and Google Calendar', async ({ browser }) => {
  const a = await open(browser, 'Event A');
  const b = await open(browser, 'Event B');
  await card(a.page, b.name);
  await card(b.page, a.name);
  // The message format reads back the same, from another time zone too
  await a.page.evaluate(() => loadChat());
  const round = await a.page.evaluate(() => {
    const ev = ChatMore.eventOf('📅 Team dinner\n🕒 2026-12-05 18:30–20:00 (UTC+03:00)\n📍 Old Town');
    const all = ChatMore.eventOf('📅 Holiday\n🕒 2026-12-24');
    return { start: ev.start.toISOString(), end: ev.end.toISOString(), place: ev.place, title: ev.title, all: !all.start && all.day, bad: ChatMore.eventOf('📅 x\nhello'), ics: ChatMore.icsOf(ev), allIcs: ChatMore.icsOf(all) };
  });
  expect(round.start).toBe('2026-12-05T15:30:00.000Z');
  expect(round.end).toBe('2026-12-05T17:00:00.000Z');
  expect([round.title, round.place, round.all, round.bad]).toEqual(['Team dinner', 'Old Town', '2026-12-24', null]);
  expect(round.ics).toContain('DTSTART:20261205T153000Z');
  expect(round.ics).toContain('SUMMARY:Team dinner');
  expect(round.allIcs).toContain('DTSTART;VALUE=DATE:20261224');
  expect(round.allIcs).toContain('DTEND;VALUE=DATE:20261225');

  await chatWith(a.page, b.name);
  const chatA = a.page.locator('#dlg-chat');
  await chatA.locator('[data-act=head-more]').click();
  await chatA.locator('.chat-head-menu [data-act=event]').click();
  const dlg = a.page.locator('#dlg-chat-event');
  await expect(dlg.locator('h3')).toHaveText('Send an event');
  await dlg.locator('[data-act=yes]').click();
  await expect(dlg.locator('.ev-msg')).toHaveText('Write what it is.');
  await dlg.locator('#ev-title').fill('Birthday party');
  await dlg.locator('#ev-day').fill('2027-01-15');
  await dlg.locator('#ev-start').fill('19:00');
  await dlg.locator('#ev-end').fill('22:30');
  await dlg.locator('#ev-place').fill('Rainbow Street 12');
  await dlg.locator('[data-act=yes]').click();
  await expect(chatA.locator('.bubble.out.event .ev-title')).toHaveText('Birthday party', { timeout: 15000 });
  const chatB = b.page.locator('#dlg-chat');
  const evB = chatB.locator('.bubble.in.event');
  await expect(evB.locator('.ev-title')).toHaveText('Birthday party', { timeout: 15000 });
  await expect(evB.locator('.ev-when')).toContainText('2027');
  await expect(evB.locator('.ev-place')).toHaveText('📍 Rainbow Street 12');
  await expect(evB.locator('a.link-btn')).toHaveAttribute('href', /^https:\/\/calendar\.google\.com\/calendar\/render\?action=TEMPLATE&text=Birthday\+party&dates=20270115T\d{6}Z%2F20270115T\d{6}Z/);
  const dl = b.page.waitForEvent('download');
  await evB.locator('[data-ev=ics]').click();
  const d = await dl;
  expect(d.suggestedFilename()).toBe('Birthday party.ics');
  const ics = fs.readFileSync(await d.path(), 'utf8');
  expect(ics).toContain('BEGIN:VEVENT');
  expect(ics).toContain('SUMMARY:Birthday party');
  expect(ics).toContain('LOCATION:Rainbow Street 12');
  expect(a.errors.concat(b.errors)).toEqual([]);
});

test('Motion alert: the computer watches the phone camera, alerts and keeps snapshots', async ({ browser }) => {
  test.setTimeout(120000);
  const pc = await open(browser, 'Motion PC');
  const phone = await open(browser, 'Motion Phone', { userAgent: ANDROID });
  // The score: no change, small change, big change
  const s = await pc.page.evaluate(async () => {
    await loadScript('/webcam.js?v=3');
    const a = new Uint8Array(100).fill(50);
    const b = a.slice(); b[0] = 200;
    const c = a.map((v, i) => (i < 50 ? 220 : v));
    return [Webcam.motionScore(a, a), Webcam.motionScore(a, b), Webcam.motionScore(a, c)];
  });
  expect(s).toEqual([0, 0.01, 0.5]);
  // Phone -> computer camera (Chromium's fake camera has a moving picture)
  const c = await card(phone.page, pc.name);
  await c.hover();
  await c.locator('[data-act=more]').click();
  await phone.page.locator('#dlg-actions [data-act=webcam]').click();
  const cam = phone.page.locator('#dlg-webcam');
  await expect(cam).toBeVisible();
  await expect.poll(() => phone.page.evaluate(() => document.querySelector('#dlg-webcam video')?.videoWidth || 0)).toBeGreaterThan(0);
  await cam.locator('[data-act=start]').click();
  await pc.page.locator('#dlg-webcam-ask [data-act=yes]').click();
  const view = pc.page.locator('#dlg-webcam-view');
  await expect.poll(() => pc.page.evaluate(() => document.querySelector('#dlg-webcam-view video')?.videoWidth || 0), { timeout: 20000 }).toBeGreaterThan(0);
  const btn = view.locator('[data-act=motion]');
  await expect(btn).toContainText('Motion alert');
  await btn.click();
  await expect(btn).toHaveAttribute('aria-pressed', 'true');
  await expect(view.locator('.motion-box')).toBeVisible();
  await view.locator('.motion-sens').selectOption('high');
  // Something moves (the fake camera's picture changes): an alert and a snapshot
  await expect.poll(() => pc.page.evaluate(() => Webcam.motion()?.hits || 0), { timeout: 30000 }).toBeGreaterThan(0);
  await expect(view.locator('.motion-shots button')).toHaveCount(1, { timeout: 10000 });
  await expect(view.locator('.motion-state')).toContainText('Movement seen 1 times');
  const dl = pc.page.waitForEvent('download');
  await view.locator('.motion-shots button').first().click();
  expect((await dl).suggestedFilename()).toMatch(/^Motion \d{4}-\d\d-\d\d \d\d\.\d\d\.\d\d\.jpg$/);
  // Off: the snapshots stay to save
  await btn.click();
  await expect(btn).toHaveAttribute('aria-pressed', 'false');
  expect(await pc.page.evaluate(() => Webcam.motion())).toBe(null);
  await expect(view.locator('.motion-shots button')).toHaveCount(1);
  expect(pc.errors.concat(phone.errors)).toEqual([]);
});

test('the new words are in all 20 languages, and How to Use has the seven new features', () => {
  const keys = JSON.parse(fs.readFileSync(path.join(__dirname, 'upgrades-1130.keys.json'), 'utf8'));
  const src = ['app.js', 'later-ui.js', 'index.html', 'parts/info.html', 'chat.js', 'chatmore.js', 'ftools.js', 'webcam.js']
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
  const ids = ['pdf-smaller', 'photo-collage', 'chat-lock', 'read-privacy', 'remind-me', 'motion-alert', 'chat-event'];
  for (const code of ['en', ...LANGS]) {
    const page = fs.readFileSync(path.join(__dirname, '..', 'public', 'pages', code, 'how-to-use.html'), 'utf8');
    for (const id of ids) expect(page, `${code}: ${id}`).toContain(`<details id="${id}">`);
  }
});
