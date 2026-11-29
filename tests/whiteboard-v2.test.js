// Whiteboard upgrades (2026-11-29, board.js v2): shapes, text, pictures, Redo (and Ctrl+Z / Ctrl+Y), any colour and
// a highlighter, backgrounds, the others' pointers and a laser, zoom and move, pages, Send as picture, the board kept
// on the device, and more than two devices on one board. And their words in all 20 languages, and How to Use.
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const { test, expect } = require('@playwright/test');
const { openDevice, card } = require('./helpers');

let devices = [];
test.afterEach(async () => {
  for (const d of devices) await d.close();
  devices = [];
});
const open = async (browser, name, opts = {}) => { const d = await openDevice(browser, name, opts); devices.push(d); return d; };
const SHOTS = process.env.WB_SHOTS;
async function more(page, name, act) {
  const c = await card(page, name);
  await c.hover();
  await c.locator('[data-act=more]').click();
  await page.locator(`#dlg-actions [data-act=${act}]`).click();
}
function png(w, h) {
  const tab = [];
  for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; tab[n] = c >>> 0; }
  const crc = (b) => { let c = ~0; for (const x of b) c = tab[(c ^ x) & 255] ^ (c >>> 8); return (~c) >>> 0; };
  const chunk = (type, data) => {
    const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
    const body = Buffer.concat([Buffer.from(type), data]);
    const sum = Buffer.alloc(4); sum.writeUInt32BE(crc(body));
    return Buffer.concat([len, body, sum]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 2;
  const raw = Buffer.alloc((w * 3 + 1) * h);
  // Noisy colours (a big picture: sent in several parts)
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const o = y * (w * 3 + 1) + 1 + x * 3; raw[o] = (x * 7 + y * 13) % 256; raw[o + 1] = (x * y) % 256; raw[o + 2] = 40; }
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}
// Drag on the board from one board point to another (1600 × 1000 points)
async function drag(page, [x1, y1], [x2, y2], steps = 8) {
  const box = await page.locator('#dlg-board .wb-paper').boundingBox();
  const at = (x, y) => [box.x + (x / 1600) * box.width, box.y + (y / 1000) * box.height];
  await page.mouse.move(...at(x1, y1));
  await page.mouse.down();
  await page.mouse.move(...at(x2, y2), { steps });
  await page.mouse.up();
}
async function startBoard(a, b) {
  await more(a.page, b.name, 'board');
  const ask = b.page.locator('#dlg-board-ask');
  await expect(ask).toBeVisible({ timeout: 20000 });
  await ask.locator('[data-act=yes]').click();
  await expect(a.page.locator('#dlg-board .wb-who')).toHaveText(`${b.name} is here`);
}
// (none yet while board.js is still loading, e.g. just after the page was loaded again)
const items = (page) => page.evaluate(() => (window.Board ? window.Board.strokes().map(({ me, ...x }) => x) : []));

test('shapes, text, highlighter, any colour, Redo and the keys, on both devices', async ({ browser }) => {
  const a = await open(browser, 'Shape Laptop');
  const b = await open(browser, 'Shape Phone');
  await startBoard(a, b);
  const q = (s) => a.page.locator(`#dlg-board ${s}`);
  // A blue rectangle, a green arrow, a circle and a straight line
  await q('.sw').nth(2).click();
  await q('[data-tool=rect]').click();
  await drag(a.page, [200, 200], [600, 500]);
  await q('.sw').nth(3).click();
  await q('[data-tool=arrow]').click();
  await drag(a.page, [700, 300], [1100, 300]);
  await q('[data-tool=circle]').click();
  await drag(a.page, [1200, 600], [1400, 800]);
  await q('[data-tool=line]').click();
  await drag(a.page, [100, 900], [500, 900]);
  await expect.poll(async () => (await items(b.page)).map((x) => x.k).join()).toBe('r,a,o,l');
  const got = await items(b.page);
  expect(got[0].c).toBe('#1e6ff2');
  expect(got[1].c).toBe('#1a9a4b');
  expect(Math.abs(got[0].p[0] - 200)).toBeLessThan(15);
  expect(Math.abs(got[0].p[3] - 500)).toBeLessThan(15);
  // The rectangle's edge is blue on the phone; inside it is still white
  const edge = await b.page.evaluate(() => window.Board.pixel(200, 350));
  expect(edge[2]).toBeGreaterThan(180);
  expect(edge[0]).toBeLessThan(120);
  expect((await b.page.evaluate(() => window.Board.pixel(400, 350)))[3]).toBe(0);
  // Text: tap, type, Enter
  await q('[data-tool=text]').click();
  const box = await q('.wb-paper').boundingBox();
  await a.page.mouse.click(box.x + box.width * 0.5, box.y + box.height * 0.1);
  await expect(q('.wb-text')).toBeFocused();
  await a.page.keyboard.type('Hello board');
  await a.page.keyboard.press('Enter');
  await expect.poll(async () => (await items(b.page)).find((x) => x.k === 't')?.x).toBe('Hello board');
  // Highlighter, in a colour of your own
  await a.page.evaluate(() => { const i = $('#dlg-board .wb-pick'); i.value = '#ffee00'; i.dispatchEvent(new Event('input', { bubbles: true })); });
  await q('[data-tool=hl]').click();
  await drag(a.page, [200, 700], [900, 700]);
  await expect.poll(async () => (await items(b.page)).filter((x) => x.h).length).toBe(1);
  expect((await items(b.page)).find((x) => x.h).c).toBe('#ffee00');
  // See-through: the pixel is not full yellow
  const hl = await b.page.evaluate(() => window.Board.pixel(500, 700));
  expect(hl[3]).toBeGreaterThan(40);
  expect(hl[3]).toBeLessThan(140);
  // Undo, Redo and the keys
  await q('[data-act=undo]').click();
  await expect.poll(async () => (await items(b.page)).length).toBe(5);
  await q('[data-act=redo]').click();
  await expect.poll(async () => (await items(b.page)).length).toBe(6);
  await a.page.keyboard.press('Control+z');
  await a.page.keyboard.press('Control+z');
  await expect.poll(async () => (await items(b.page)).length).toBe(4);
  await a.page.keyboard.press('Control+y');
  await expect.poll(async () => (await items(b.page)).length).toBe(5);
  await a.page.keyboard.press('Control+Shift+z');
  await expect.poll(async () => (await items(b.page)).length).toBe(6);
  await expect(q('[data-act=redo]')).toBeDisabled();
  if (SHOTS) await a.page.screenshot({ path: path.join(SHOTS, 'shapes-laptop.png') });
  if (SHOTS) await b.page.screenshot({ path: path.join(SHOTS, 'shapes-phone.png') });
  expect([...a.errors, ...b.errors]).toEqual([]);
});

test('a picture on the board, pages with their own background, Save and Send as picture', async ({ browser }) => {
  const a = await open(browser, 'Page Laptop');
  const b = await open(browser, 'Page Phone');
  await startBoard(a, b);
  const q = (s) => a.page.locator(`#dlg-board ${s}`);
  // A picture (big enough to go in several parts)
  const chooser = a.page.waitForEvent('filechooser');
  await q('[data-act=picture]').click();
  await (await chooser).setFiles([{ name: 'photo.png', mimeType: 'image/png', buffer: png(900, 600) }]);
  await expect.poll(async () => (await items(b.page)).filter((x) => x.k === 'i').length).toBe(1);
  const pic = (await items(b.page)).find((x) => x.k === 'i');
  await expect.poll(() => b.page.evaluate((id) => window.Board.hasImage(id), pic.id)).toBe(true);
  expect(pic.p[2]).toBeGreaterThan(300);
  // Drawn on the phone (not the grey box of a picture still on its way)
  const px = await b.page.evaluate(([x, y]) => window.Board.pixel(x, y), [pic.p[0] + 30, pic.p[1] + 30]);
  expect(px[3]).toBe(255);
  // Grid background
  await q('.wb-bg').selectOption('grid');
  await expect.poll(() => b.page.evaluate(() => window.Board.pages()[0].bg)).toBe('grid');
  await expect(b.page.locator('#dlg-board .wb-paper')).toHaveAttribute('data-bg', 'grid');
  // A second page, a chalkboard; black ink shows white on it
  await q('[data-act=addpage]').click();
  await expect(q('.wb-pages output')).toHaveText('Page 2 of 2');
  await q('.wb-bg').selectOption('chalk');
  await expect.poll(() => b.page.evaluate(() => window.Board.pages().map((x) => x.bg).join())).toBe('grid,chalk');
  await expect(b.page.locator('#dlg-board .wb-pages output')).toHaveText('Page 1 of 2');
  await drag(a.page, [300, 500], [1300, 500]);
  const line = await a.page.evaluate(() => window.Board.strokes().at(-1));
  expect(line.pg).toBe((await a.page.evaluate(() => window.Board.pages()))[1].id);
  expect((await a.page.evaluate(() => window.Board.pixel(800, 500)))[0]).toBeGreaterThan(220);
  // The phone's own page did not change; on page 2 it sees the line
  expect(await b.page.evaluate(() => window.Board.page())).toBe(0);
  await b.page.locator('#dlg-board [data-act=next]').click();
  await expect.poll(() => b.page.evaluate(() => window.Board.pixel(800, 500)[0])).toBeGreaterThan(220);
  // Clear empties only this page
  await q('[data-act=clear]').click();
  await a.page.locator('.wb-confirm [data-v="1"]').click();
  await expect.poll(async () => (await items(b.page)).length).toBe(1);
  if (SHOTS) await a.page.screenshot({ path: path.join(SHOTS, 'chalk-laptop.png') });
  await q('[data-act=prev]').click();
  if (SHOTS) await a.page.screenshot({ path: path.join(SHOTS, 'picture-laptop.png') });
  // Save picture: this page, as a PNG of the whole board
  const dl = a.page.waitForEvent('download');
  await q('[data-act=save]').click();
  expect((await dl).suggestedFilename()).toMatch(/^OmniBeam whiteboard .+ \(1\)\.png$/);
  // Send as picture: the phone is asked to take the PNG
  await q('[data-act=send]').click();
  await expect(a.page.locator('#toast')).toContainText('Sent the whiteboard to Page Phone');
  const ask = b.page.locator('#dlg-request');
  await expect(ask).toBeVisible({ timeout: 20000 });
  await expect(ask).toContainText('OmniBeam whiteboard');
  expect([...a.errors, ...b.errors]).toEqual([]);
});

test('zoom and move; the other device sees where you point, and the laser', async ({ browser }) => {
  const a = await open(browser, 'Zoom Laptop');
  const b = await open(browser, 'Zoom Phone');
  await startBoard(a, b);
  const q = (s) => a.page.locator(`#dlg-board ${s}`);
  await expect(q('.wb-zoom output')).toHaveText('100%');
  const before = await q('.wb-paper').boundingBox();
  await q('[data-act=zin]').click();
  await expect(q('.wb-zoom output')).toHaveText('140%');
  const after = await q('.wb-paper').boundingBox();
  expect(after.width / before.width).toBeCloseTo(1.4, 1);
  // Ctrl + wheel zooms more, the wheel moves
  const st = await q('.wb-stage').boundingBox();
  await a.page.mouse.move(st.x + st.width / 2, st.y + st.height / 2);
  await a.page.keyboard.down('Control');
  await a.page.mouse.wheel(0, -200);
  await a.page.keyboard.up('Control');
  await expect.poll(async () => (await a.page.evaluate(() => window.Board.view().z))).toBeGreaterThan(1.6);
  const v1 = await a.page.evaluate(() => window.Board.view());
  await a.page.mouse.wheel(0, 120);
  await expect.poll(async () => (await a.page.evaluate(() => window.Board.view().oy))).toBeLessThan(v1.oy);
  // Move tool: dragging moves the board, it does not draw
  await q('[data-tool=hand]').click();
  const v2 = await a.page.evaluate(() => window.Board.view());
  await a.page.mouse.move(st.x + 300, st.y + 200);
  await a.page.mouse.down();
  await a.page.mouse.move(st.x + 400, st.y + 260, { steps: 5 });
  await a.page.mouse.up();
  expect((await a.page.evaluate(() => window.Board.view())).ox).toBeGreaterThan(v2.ox);
  expect(await a.page.evaluate(() => window.Board.strokes().length)).toBe(0);
  // A line drawn zoomed in lands in the right place of the board
  await q('[data-tool=pen]').click();
  await q('[data-act=zfit]').click();
  await expect(q('.wb-zoom output')).toHaveText('100%');
  await q('[data-act=zin]').click();
  await q('[data-act=zin]').click();
  const v = await a.page.evaluate(() => window.Board.view());
  // board point (800, 500) on this screen
  const sx = st.x + v.ox + 800 * v.s, sy = st.y + v.oy + 500 * v.s;
  await a.page.mouse.move(sx, sy);
  await a.page.mouse.down();
  await a.page.mouse.move(sx + 60, sy, { steps: 4 });
  await a.page.mouse.up();
  await expect.poll(async () => (await items(b.page)).length).toBe(1);
  const l = (await items(b.page))[0];
  expect(Math.abs(l.p[0] - 800)).toBeLessThan(4);
  expect(Math.abs(l.p[1] - 500)).toBeLessThan(4);
  // Pointing: the phone shows the laptop's pointer with its name
  await a.page.mouse.move(sx + 10, sy + 10);
  await a.page.mouse.move(sx + 30, sy + 30, { steps: 3 });
  const ptr = b.page.locator('#dlg-board .wb-ptr');
  await expect(ptr).toBeVisible();
  await expect(ptr).toContainText('Zoom Laptop');
  // The laser: a trail on the phone that goes away by itself
  await q('[data-tool=laser]').click();
  await a.page.mouse.move(sx, sy);
  await a.page.mouse.down();
  await a.page.mouse.move(sx + 100, sy + 40, { steps: 6 });
  await expect.poll(() => b.page.evaluate(() => {
    const c = $('#dlg-board canvas.wb-over');
    const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data;
    let n = 0;
    for (let i = 3; i < d.length; i += 4) if (d[i] > 0) n++;
    return n;
  }), { timeout: 5000 }).toBeGreaterThan(50);
  await a.page.mouse.up();
  // (the laser draws nothing that stays)
  expect((await items(b.page)).length).toBe(1);
  if (SHOTS) await b.page.screenshot({ path: path.join(SHOTS, 'pointer-phone.png') });
  expect([...a.errors, ...b.errors]).toEqual([]);
});

test('the board is kept on the device and comes back; New board empties it for both', async ({ browser }) => {
  const a = await open(browser, 'Keep Laptop');
  const b = await open(browser, 'Keep Phone');
  await startBoard(a, b);
  const q = (s) => a.page.locator(`#dlg-board ${s}`);
  await drag(a.page, [200, 300], [900, 300]);
  await q('[data-act=addpage]').click();
  await drag(a.page, [200, 600], [900, 600]);
  await expect.poll(async () => (await items(b.page)).length).toBe(2);
  await q('[data-act=close]').click();
  await b.page.locator('#dlg-board [data-act=close]').click();
  // Opened again later: the drawing is there, on both pages
  await a.page.waitForTimeout(500);
  await more(a.page, b.name, 'board');
  await expect(q('#wb-title')).toHaveText('Whiteboard with Keep Phone');
  expect((await items(a.page)).length).toBe(2);
  expect((await a.page.evaluate(() => window.Board.pages())).length).toBe(2);
  // (after the page is loaded again too)
  await q('[data-act=close]').click();
  await a.page.reload();
  await expect(a.page.locator('#me-name')).toHaveText(a.name);
  await more(a.page, b.name, 'board');
  await expect(q('#wb-title')).toHaveText('Whiteboard with Keep Phone');
  await expect.poll(async () => (await items(a.page)).length).toBe(2);
  const ask = b.page.locator('#dlg-board-ask');
  await expect(ask).toBeVisible({ timeout: 20000 });
  await ask.locator('[data-act=yes]').click();
  await expect(a.page.locator('#dlg-board .wb-who')).toHaveText('Keep Phone is here');
  // New board: empty for both, one page
  await q('[data-act=new]').click();
  await a.page.locator('.wb-confirm [data-v="1"]').click();
  await expect.poll(async () => (await items(b.page)).length).toBe(0);
  await expect(b.page.locator('#toast')).toContainText('Keep Laptop started a new board');
  expect((await b.page.evaluate(() => window.Board.pages())).length).toBe(1);
  expect([...a.errors, ...b.errors]).toEqual([]);
});

test('three devices on one board: the one who started adds another; everyone sees everything', async ({ browser }) => {
  const a = await open(browser, 'Group Laptop');
  const b = await open(browser, 'Group Phone');
  const c = await open(browser, 'Group Tablet');
  await card(a.page, c.name);
  await startBoard(a, b);
  await drag(a.page, [200, 300], [900, 300]);
  // Add a device
  await a.page.locator('#dlg-board [data-act=invite]').click();
  const list = a.page.locator('.wb-confirm .wb-list');
  await expect(list).toContainText('Group Tablet');
  await list.locator('button', { hasText: 'Group Tablet' }).click();
  const ask = c.page.locator('#dlg-board-ask');
  await expect(ask).toBeVisible({ timeout: 20000 });
  await ask.locator('[data-act=yes]').click();
  await expect(a.page.locator('#dlg-board .wb-who')).toHaveText('With Group Phone, Group Tablet');
  await expect(b.page.locator('#dlg-board .wb-who')).toHaveText('With Group Laptop, Group Tablet');
  await expect(c.page.locator('#dlg-board .wb-who')).toHaveText('With Group Laptop, Group Phone');
  await expect(a.page.locator('#dlg-board #wb-title')).toHaveText('Whiteboard with Group Phone, Group Tablet');
  // The newcomer gets what was there already
  await expect.poll(async () => (await items(c.page)).length).toBe(1);
  // The phone's line reaches the tablet (through the laptop), and the tablet's reaches the phone
  await drag(b.page, [200, 500], [900, 500]);
  await expect.poll(async () => (await items(c.page)).length).toBe(2);
  await c.page.locator('#dlg-board [data-tool=rect]').click();
  await drag(c.page, [1000, 600], [1400, 900]);
  await expect.poll(async () => (await items(b.page)).map((x) => x.k || 's').join()).toBe('s,s,r');
  // Only the one who started can add devices
  await expect(b.page.locator('#dlg-board [data-act=invite]')).toBeHidden();
  // The phone's pointer shows on the tablet with the phone's name
  const bb = await b.page.locator('#dlg-board .wb-paper').boundingBox();
  await b.page.mouse.move(bb.x + 100, bb.y + 100);
  await b.page.mouse.move(bb.x + 140, bb.y + 120, { steps: 3 });
  await expect(c.page.locator('#dlg-board .wb-ptr', { hasText: 'Group Phone' })).toBeVisible();
  // Undo on the tablet goes away on the phone too
  await c.page.keyboard.press('Control+z');
  await expect.poll(async () => (await items(b.page)).length).toBe(2);
  // The tablet leaves: the others are told
  await c.page.locator('#dlg-board [data-act=close]').click();
  await expect(a.page.locator('#dlg-board .wb-who')).toHaveText('Group Phone is here');
  await expect(b.page.locator('#dlg-board .wb-who')).toHaveText('Group Laptop is here');
  if (SHOTS) await a.page.screenshot({ path: path.join(SHOTS, 'group-laptop.png') });
  expect([...a.errors, ...b.errors, ...c.errors]).toEqual([]);
});

test('on a phone: the tools fit, two fingers zoom', async ({ browser }) => {
  const a = await open(browser, 'Small Laptop');
  const ctx = await browser.newContext({ viewport: { width: 390, height: 780 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2, userAgent: 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Mobile Safari/537.36' });
  await ctx.addInitScript(() => { localStorage.setItem('omnibeam-name', 'Small Phone'); localStorage.setItem('omnibeam-lang', 'en'); localStorage.setItem('omnibeam-tour', 'done'); localStorage.setItem('omnibeam-rights', '1'); });
  await ctx.route(/^https?:\/\/(?!localhost[:/])/, (route) => route.abort());
  const page = await ctx.newPage();
  devices.push({ close: () => ctx.close() });
  await page.goto('/');
  await card(page, 'Small Laptop');
  await page.evaluate(() => loadBoard().then(() => window.Board.open([...peers.values()].find((p) => p.info.name === 'Small Laptop'))));
  await expect(page.locator('#dlg-board')).toBeVisible();
  // Nothing sticks out sideways
  expect(await page.evaluate(() => document.querySelector('#dlg-board').scrollWidth <= innerWidth + 1)).toBe(true);
  const paper = await page.locator('#dlg-board .wb-paper').boundingBox();
  expect(paper.width).toBeGreaterThan(300);
  // Pinch with two fingers (pointer events, as a touch screen sends them)
  await page.evaluate(() => {
    const c = $('#dlg-board canvas.wb-ink');
    const r = c.getBoundingClientRect();
    const cx = r.left + r.width / 2, cy = r.top + r.height / 2;
    const ev = (type, id, x) => c.dispatchEvent(new PointerEvent(type, { pointerId: id, clientX: x, clientY: cy, bubbles: true, pointerType: 'touch', isPrimary: id === 1 }));
    ev('pointerdown', 1, cx - 20); ev('pointerdown', 2, cx + 20);
    for (let i = 1; i <= 5; i++) { ev('pointermove', 1, cx - 20 - i * 12); ev('pointermove', 2, cx + 20 + i * 12); }
    ev('pointerup', 1, cx - 80); ev('pointerup', 2, cx + 80);
  });
  expect((await page.evaluate(() => window.Board.view())).z).toBeGreaterThan(2);
  expect(await page.evaluate(() => window.Board.strokes().length)).toBe(0);
  if (SHOTS) await page.screenshot({ path: path.join(SHOTS, 'phone.png') });
  expect(a.errors).toEqual([]);
});

test('the new words are in all 20 languages, and How to Use has the whiteboard parts', async () => {
  const keys = JSON.parse(fs.readFileSync(path.join(__dirname, 'whiteboard-v2.keys.json'), 'utf8'));
  const src = ['board.js', 'parts/info.html'].map((f) => fs.readFileSync(path.join(__dirname, '..', 'public', f), 'utf8')).join('\n');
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
    for (const id of ['whiteboard', 'whiteboard-tools', 'whiteboard-pages', 'whiteboard-group']) expect(page, `${code}: ${id}`).toContain(`<details id="${id}">`);
  }
});
