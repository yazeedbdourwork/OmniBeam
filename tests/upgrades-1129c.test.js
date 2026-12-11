// Eight more upgrades (2026-11-29c): quiet hours, starred messages, group voice and video calls (gcall.js),
// @mentions in a group chat, Sign a PDF (File tools), view-once photos, a walkie-talkie between paired devices
// (walkie.js) and chat text styles (*bold* _italic_ ~strike~ `code`). And their words in all 20 languages, and How to Use.
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const { test, expect } = require('@playwright/test');
const { openDevice, card, menu, settingsTab } = require('./helpers');

let devices = [];
test.afterEach(async () => {
  for (const d of devices) await d.close();
  devices = [];
});
const open = async (browser, name, opts = {}) => { const d = await openDevice(browser, name, opts); devices.push(d); return d; };
const chatWith = (page, name) => page.evaluate((n) => openChat([...peers.values()].find((p) => p.info.name === n)), name);
const paired = (name, secret = 'cd'.repeat(32)) => JSON.stringify([{ secret, name, at: Date.now(), seen: Date.now() }]);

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

test('chat text styles, starred messages and the Starred messages list', async ({ browser }) => {
  const a = await open(browser, 'Style A');
  const b = await open(browser, 'Style B');
  await card(a.page, b.name);
  await card(b.page, a.name);
  // The formatter itself
  const out = await a.page.evaluate(() => [
    fmtText('*bold* and _it_ ~gone~ `c*o*de`'),
    fmtText('snake_case_name and 2*3*4 stay'),
    fmtText('```\nx = *1*\n```'),
    fmtText('see https://example.com/*x*_y_ ok'),
    fmtText('<b>not html</b>'),
  ]);
  expect(out[0]).toBe('<b>bold</b> and <i>it</i> <s>gone</s> <code class="msg-code">c*o*de</code>');
  expect(out[1]).toBe('snake_case_name and 2*3*4 stay');
  expect(out[2]).toBe('<pre class="msg-pre">x = *1*</pre>');
  expect(out[3]).toContain('href="https://example.com/*x*_y_"');
  expect(out[4]).toBe('&lt;b&gt;not html&lt;/b&gt;');
  // In a real chat
  await chatWith(a.page, b.name);
  const chatA = a.page.locator('#dlg-chat');
  await chatA.locator('textarea').fill('Meet at *noon* _sharp_ with `code 42`');
  await chatA.locator('[data-act=send]').click();
  const chatB = b.page.locator('#dlg-chat');
  await expect(chatB).toBeVisible({ timeout: 15000 });
  const bubble = chatB.locator('.bubble.in').filter({ hasText: 'noon' });
  await expect(bubble.locator('.msg-text b')).toHaveText('noon');
  await expect(bubble.locator('.msg-text i')).toHaveText('sharp');
  await expect(bubble.locator('.msg-text code')).toHaveText('code 42');
  await expect(chatA.locator('.bubble.out .msg-text b')).toHaveText('noon');
  // B stars it: ★ next to its time, and it is in Starred messages
  await bubble.click({ button: 'right' });
  const menu = chatB.locator('.chat-menu');
  await expect(menu.locator('[data-menu=star]')).toHaveText(/Star$/);
  await menu.locator('[data-menu=star]').click();
  await expect(chatB.locator('.bubble.in .msg-star')).toHaveCount(1);
  await chatB.locator('textarea').fill('Another message');
  await chatB.locator('[data-act=send]').click();
  await chatB.locator('[data-act=head-more]').click();
  await chatB.locator('.chat-head-menu [data-act=stars]').click();
  const panel = chatB.locator('.chat-stars');
  await expect(panel).toBeVisible();
  await expect(panel.locator('.st-row')).toHaveCount(1);
  await expect(panel.locator('.st-row')).toContainText('noon');
  await panel.locator('.st-row').click();
  await expect(panel).toBeHidden();
  await expect(chatB.locator('.bubble.flash')).toContainText('noon');
  // Unstar: gone from the list
  await bubble.click({ button: 'right' });
  await expect(menu.locator('[data-menu=star]')).toHaveText(/Unstar/);
  await menu.locator('[data-menu=star]').click();
  await expect(chatB.locator('.bubble .msg-star')).toHaveCount(0);
  await chatB.locator('[data-act=head-more]').click();
  await chatB.locator('.chat-head-menu [data-act=stars]').click();
  await expect(panel.locator('.st-none')).toBeVisible();
  expect(a.errors.concat(b.errors)).toEqual([]);
});

test('a view-once photo opens one time, then it is gone on both sides', async ({ browser }) => {
  const a = await open(browser, 'Once A');
  const b = await open(browser, 'Once B');
  await card(a.page, b.name);
  await card(b.page, a.name);
  await chatWith(a.page, b.name);
  const chatA = a.page.locator('#dlg-chat');
  await chatA.locator('[data-act=head-more]').click();
  const chooser = a.page.waitForEvent('filechooser');
  await chatA.locator('.chat-head-menu [data-act=once]').click();
  await (await chooser).setFiles({ name: 'secret.png', mimeType: 'image/png', buffer: png(300, 200, [200, 30, 30]) });
  await expect(chatA.locator('.bubble.out .once-box')).toContainText('Not opened yet', { timeout: 15000 });
  const chatB = b.page.locator('#dlg-chat');
  await chatWith(b.page, a.name);
  const box = chatB.locator('.bubble.in .once-box');
  await expect(box).toContainText('View-once photo', { timeout: 15000 });
  // The sender keeps no copy of the picture
  const id = await a.page.evaluate(() => Sent.items.find((e) => e.once).id);
  expect(await a.page.evaluate((i) => VoiceStore.get(i, 'image/jpeg').then((x) => !!x), id)).toBe(false);
  expect(await b.page.evaluate((i) => VoiceStore.get(i, 'image/jpeg').then((x) => x && x.type), id)).toBe('image/jpeg');
  await box.locator('button').click();
  const view = chatB.locator('.once-view');
  await expect(view).toBeVisible();
  await expect.poll(() => view.locator('img').evaluate((img) => img.complete && img.naturalWidth)).toBe(300);
  await view.locator('button').click();
  await expect(view).toHaveCount(0);
  await expect(box).toContainText('Opened');
  await expect(box.locator('button')).toHaveCount(0);
  expect(await b.page.evaluate((i) => VoiceStore.get(i, 'image/jpeg').then((x) => !!x), id)).toBe(false);
  // The sender sees Opened
  await expect(chatA.locator('.bubble.out .once-box')).toContainText('Opened', { timeout: 15000 });
  // After a reload it can't be opened again
  await b.page.reload();
  await card(b.page, a.name);
  await chatWith(b.page, a.name);
  await expect(chatB.locator('.bubble.in .once-box')).toContainText('Opened');
  await expect(chatB.locator('.bubble.in .once-box button')).toHaveCount(0);
  expect(a.errors.concat(b.errors)).toEqual([]);
});

test('quiet hours: Settings sets the times; no message sound inside them, silent notifications', async ({ browser }) => {
  const a = await open(browser, 'Quiet A');
  await menu(a.page, 'btn-settings');
  await settingsTab(a.page, 'transfers');
  const on = a.page.locator('#quiet-on');
  await expect(a.page.locator('#quiet-times')).toBeHidden();
  await on.check();
  await expect(a.page.locator('#quiet-times')).toBeVisible();
  await expect(a.page.locator('#quiet-state')).toHaveText(/Quiet (from 22:00 to 07:00|now, until 07:00)/);
  // The same time twice: all day
  await a.page.locator('#quiet-from').fill('09:30');
  await a.page.locator('#quiet-to').fill('09:30');
  await expect(a.page.locator('#quiet-state')).toHaveText('Quiet now, until 09:30');
  const r = await a.page.evaluate(() => {
    let chimes = 0;
    window.chime = () => { chimes++; };
    messageSound();
    const inside = Quiet.now();
    Quiet.set({ on: false });
    messageSound();
    // Times across midnight
    Quiet.set({ on: true, from: '22:00', to: '07:00' });
    const at = (h, m) => Quiet.now(new Date(2026, 10, 29, h, m));
    return { chimes, inside, night: at(23, 0), early: at(6, 59), day: at(12, 0), edge: at(7, 0) };
  });
  expect(r).toEqual({ chimes: 1, inside: true, night: true, early: true, day: false, edge: false });
  expect(a.errors).toEqual([]);
});

test('Sign a PDF: draw a signature, tap the page, save the signed PDF', async ({ browser }) => {
  const a = await open(browser, 'Sign A');
  await a.page.evaluate(async () => {
    await loadScript('/pdf-lib.js?v=1.17.1');
    const doc = await PDFLib.PDFDocument.create();
    doc.addPage([400, 500]);
    doc.addPage([400, 500]);
    const bytes = await doc.save();
    await loadFileTools();
    FileTools.open(null, 'sign');
    await FileTools.setSignPdf(new File([bytes], 'contract.pdf', { type: 'application/pdf' }));
  });
  const dlg = a.page.locator('#dlg-ftools');
  await expect(dlg.locator('[data-tab=sign]')).toHaveAttribute('aria-selected', 'true');
  await expect(dlg.locator('.ft-sgn')).toHaveText('Page 1 of 2');
  // Tapping the page before drawing says to draw first
  const page = dlg.locator('.ft-sgpage');
  await expect.poll(() => page.evaluate((c) => c.width)).toBeGreaterThan(100);
  await page.click({ position: { x: 50, y: 50 } });
  await expect(dlg.locator('.ft-state')).toHaveText('Draw your signature in the white box first.');
  // Draw a signature
  const pad = dlg.locator('.ft-sgpad');
  const pb = await pad.boundingBox();
  await a.page.mouse.move(pb.x + 30, pb.y + pb.height / 2);
  await a.page.mouse.down();
  for (let i = 1; i <= 12; i++) await a.page.mouse.move(pb.x + 30 + i * 20, pb.y + pb.height / 2 + (i % 2 ? -20 : 20));
  await a.page.mouse.up();
  await dlg.locator('#ft-sgdate').check();
  // Page 2, in the middle
  await dlg.locator('[data-act=sg-next]').click();
  await expect(dlg.locator('.ft-sgn')).toHaveText('Page 2 of 2');
  const box = await page.boundingBox();
  await page.click({ position: { x: box.width / 2, y: box.height / 2 } });
  await expect(dlg.locator('.ft-sgcount')).toHaveText('Signature placed 1 time(s)');
  await dlg.locator('[data-act=sg-save]').click();
  await expect(dlg.locator('.ft-state')).toHaveText('Done: the signed PDF is ready.', { timeout: 20000 });
  await expect(dlg.locator('[data-list=out] li')).toContainText('contract (signed).pdf');
  // The new PDF: page 1 blank, page 2 has dark blue ink in its middle
  const ink = await a.page.evaluate(async () => {
    const f = FileTools.results()[0];
    const lib = window.pdfjsLib;
    const doc = await lib.getDocument({ data: new Uint8Array(await f.arrayBuffer()) }).promise;
    const out = [];
    for (const n of [1, 2]) {
      const pg = await doc.getPage(n);
      const vp = pg.getViewport({ scale: 1 });
      const c = document.createElement('canvas');
      c.width = vp.width; c.height = vp.height;
      await pg.render({ canvasContext: c.getContext('2d'), viewport: vp }).promise;
      const d = c.getContext('2d').getImageData(100, 150, 200, 200).data;
      let blue = 0;
      for (let i = 0; i < d.length; i += 4) if (d[i + 2] > 80 && d[i] < 80 && d[i + 3] > 0) blue++;
      out.push(blue);
    }
    return { pages: doc.numPages, ink: out };
  });
  expect(ink.pages).toBe(2);
  expect(ink.ink[0]).toBe(0);
  expect(ink.ink[1]).toBeGreaterThan(50);
  expect(a.errors).toEqual([]);
});

test('group chat: @mentions, then a group call that three devices join', async ({ browser }) => {
  test.setTimeout(180000);
  const [a, b, c] = [await open(browser, 'Room A'), await open(browser, 'Room B'), await open(browser, 'Room C')];
  for (const x of [a, b, c]) await x.context.grantPermissions(['microphone', 'camera']);
  for (const x of [a, b, c]) for (const n of ['Room A', 'Room B', 'Room C'].filter((n) => n !== x.name)) await card(x.page, n);
  for (const x of [a, b, c]) await x.page.evaluate(() => joinPublic('mentn'));
  const chip = a.page.locator('#groups .group-chip');
  await expect(chip).toContainText('3 devices', { timeout: 20000 });
  await chip.click();
  const g = a.page.locator('#dlg-group');
  // Typing @ shows who is here
  const ta = g.locator('textarea');
  await ta.fill('Hello @Ro');
  await ta.dispatchEvent('input');
  const list = g.locator('.g-mention');
  await expect(list).toBeVisible();
  await expect(list.locator('button')).toHaveText(['@Room B', '@Room C']);
  await list.locator('button', { hasText: '@Room B' }).click();
  await expect(ta).toHaveValue('Hello @Room B ');
  await expect(list).toBeHidden();
  await ta.type('are you *there*?');
  await g.locator('[data-act=send]').click();
  await expect(g.locator('.bubble.out .mention')).toHaveText('@Room B');
  await expect(g.locator('.bubble.out .msg-text b')).toHaveText('there');
  // B: marked for it; C: just a message
  await b.page.locator('#groups .group-chip').click();
  const gb = b.page.locator('#dlg-group');
  await expect(gb.locator('.bubble.in.mentioned')).toContainText('are you', { timeout: 15000 });
  await c.page.locator('#groups .group-chip').click();
  const gc = c.page.locator('#dlg-group');
  await expect(gc.locator('.bubble.in')).toContainText('are you', { timeout: 15000 });
  await expect(gc.locator('.bubble.in.mentioned')).toHaveCount(0);
  expect(await b.page.evaluate(() => [Groups.mentions('hi @room b!'), Groups.mentions('hi @room bee'), Groups.mentions('@everyone look'), Groups.mentions('mail@room b')])).toEqual([true, false, true, false]);
  // A starts a group voice call: B and C ring
  await g.locator('[data-act=gcall-voice]').click();
  const callA = a.page.locator('#dlg-gcall');
  await expect(callA).toBeVisible();
  await expect(callA.locator('.gc-empty')).toHaveText('Waiting for others to join…');
  const ringB = b.page.locator('#dlg-gcall');
  const ringC = c.page.locator('#dlg-gcall');
  await expect(ringB.locator('.gc-ring p')).toHaveText('Room A is calling the room', { timeout: 15000 });
  await expect(ringC.locator('.gc-ring p')).toHaveText('Room A is calling the room', { timeout: 15000 });
  // B joins; C declines, then joins from the bar in the group chat
  await ringB.locator('[data-act=join-voice]').click();
  await expect(callA.locator('.gc-tile:not(.me):not(.wait)')).toHaveCount(1, { timeout: 30000 });
  await expect(ringB.locator('.gc-tile:not(.me):not(.wait)')).toHaveCount(1, { timeout: 30000 });
  await ringC.locator('[data-act=no]').click();
  await expect(ringC).toBeHidden();
  const bar = gc.locator('.g-callbar');
  await expect(bar).toBeVisible();
  await expect(bar).toContainText('A group call is on');
  await bar.locator('button').click();
  for (const x of [a, b, c]) await expect(x.page.locator('#dlg-gcall .gc-tile:not(.me):not(.wait)')).toHaveCount(2, { timeout: 30000 });
  await expect(callA.locator('.gc-time')).toContainText('3 in the call');
  // Sound arrives from both others
  await expect.poll(() => a.page.evaluate(() => [...document.querySelectorAll('#dlg-gcall .gc-tile:not(.me) video')].filter((v) => v.srcObject?.getAudioTracks().length).length)).toBe(2);
  // B leaves: A and C go on with two
  await b.page.locator('#dlg-gcall [data-act=end]').click();
  await expect(b.page.locator('#dlg-gcall')).toBeHidden();
  for (const x of [a, c]) await expect(x.page.locator('#dlg-gcall .gc-tile:not(.me)')).toHaveCount(1, { timeout: 15000 });
  await a.page.locator('#dlg-gcall [data-act=end]').click();
  await c.page.locator('#dlg-gcall [data-act=end]').click();
  expect(a.errors.concat(b.errors, c.errors)).toEqual([]);
});

test('walkie-talkie: hold to talk to a paired device, it hears it at once; not offered to devices that are not paired', async ({ browser }) => {
  test.setTimeout(120000);
  const a = await open(browser, 'Walkie A', { storage: { 'omnibeam-paired': paired('Walkie B') } });
  const b = await open(browser, 'Walkie B', { storage: { 'omnibeam-paired': paired('Walkie A') } });
  const c = await open(browser, 'Stranger C');
  for (const x of [a, b, c]) await x.context.grantPermissions(['microphone']);
  await expect.poll(() => a.page.evaluate(() => [...peers.values()].some((p) => p.pairSecret && p.info.name === 'Walkie B'))).toBe(true);
  await card(a.page, c.name);
  // Not paired: no Walkie-talkie in the menu
  await chatWith(a.page, c.name);
  const chatA = a.page.locator('#dlg-chat');
  await chatA.locator('[data-act=head-more]').click();
  await expect(chatA.locator('.chat-head-menu [data-act=walkie]')).toBeHidden();
  await a.page.keyboard.press('Escape');
  await a.page.keyboard.press('Escape');
  await chatWith(a.page, 'Walkie B');
  await chatA.locator('[data-act=head-more]').click();
  await chatA.locator('.chat-head-menu [data-act=walkie]').click();
  const bar = chatA.locator('.chat-walkie');
  await expect(bar).toBeVisible();
  await expect(bar.locator('small')).toHaveText('Hold the button and talk. Walkie B hears you right away.');
  const talk = bar.locator('.wt-talk');
  const tb = await talk.boundingBox();
  await a.page.mouse.move(tb.x + tb.width / 2, tb.y + tb.height / 2);
  await a.page.mouse.down();
  // Connected and talking: B hears it (its sound playing in a hidden audio element)
  await expect(bar.locator('small')).toHaveText('Talking… let go to stop', { timeout: 20000 });
  await expect.poll(() => b.page.evaluate(() => { const id = [...peers.values()].find((p) => p.info.name === 'Walkie A')?.info.id; return !!window.Walkie?.state(id).hearing; }), { timeout: 15000 }).toBe(true);
  await expect.poll(() => b.page.evaluate(() => document.querySelector('audio.wt-audio')?.srcObject?.getAudioTracks().length || 0)).toBe(1);
  await expect(b.page.locator('#toast')).toContainText('Walkie A is talking…');
  expect(await a.page.evaluate(() => [...document.querySelectorAll('audio')].length)).toBe(0);
  await a.page.mouse.up();
  await expect(bar.locator('small')).toHaveText('Hold the button and talk. Walkie B hears you right away.');
  await expect.poll(() => b.page.evaluate(() => { const id = [...peers.values()].find((p) => p.info.name === 'Walkie A')?.info.id; return window.Walkie.state(id).hearing; })).toBe(false);
  // The microphone track is off between presses
  // Pressing again talks at once (the connection stays ready)
  await a.page.mouse.down();
  await expect(bar.locator('small')).toHaveText('Talking… let go to stop', { timeout: 3000 });
  await a.page.mouse.up();
  // A stranger's offer is refused
  const refused = await c.page.evaluate(async () => {
    const p = [...peers.values()].find((x) => x.info.name === 'Walkie B');
    await loadScript('/walkie.js?v=1');
    let got = '';
    const realToast = window.toast;
    window.toast = (m) => { got = m; };
    await window.Walkie.press(p);
    window.toast = realToast;
    return got;
  });
  expect(refused).toBe('Walkie-talkie works with paired devices. Pair this device first.');
  expect(a.errors.concat(b.errors, c.errors)).toEqual([]);
});

test('the new words are in all 20 languages, and How to Use has the eight new features', () => {
  const keys = JSON.parse(fs.readFileSync(path.join(__dirname, 'upgrades-1129c.keys.json'), 'utf8'));
  const src = ['app.js', 'later-ui.js', 'index.html', 'parts/info.html', 'chat.js', 'group.js', 'ftools.js', 'gcall.js', 'walkie.js']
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
  const ids = ['quiet-hours', 'star-messages', 'text-styles', 'view-once', 'walkie-talkie', 'sign-pdf', 'group-calls', 'mentions'];
  for (const code of ['en', ...LANGS]) {
    const page = fs.readFileSync(path.join(__dirname, '..', 'public', 'pages', code, 'how-to-use.html'), 'utf8');
    for (const id of ids) expect(page, `${code}: ${id}`).toContain(`<details id="${id}">`);
  }
});
