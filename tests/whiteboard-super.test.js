// Whiteboard "super upgrade" (2026-12-25, board.js v4): Select (move, resize, recolour, duplicate, delete anyone's
// item, Undo of those), sticky notes, triangle / diamond with Fill and Dashed, the eraser for whole lines, stamps,
// "Show everyone this page", all pages as one PDF, pasted text, the tool keys. And the words in all 20 languages.
const fs = require('fs');
const path = require('path');
const { test, expect } = require('@playwright/test');
const { openDevice, card } = require('./helpers');

let devices = [];
test.afterEach(async () => {
  for (const d of devices) await d.close();
  devices = [];
});
const open = async (browser, name) => { const d = await openDevice(browser, name); devices.push(d); return d; };
async function more(page, name, act) {
  const c = await card(page, name);
  await c.hover();
  await c.locator('[data-act=more]').click();
  await page.locator(`#dlg-actions [data-act=${act}]`).click();
}
async function at(page, x, y) {
  const box = await page.locator('#dlg-board .wb-paper').boundingBox();
  return [box.x + (x / 1600) * box.width, box.y + (y / 1000) * box.height];
}
async function drag(page, a, b, steps = 8) {
  await page.mouse.move(...(await at(page, ...a)));
  await page.mouse.down();
  await page.mouse.move(...(await at(page, ...b)), { steps });
  await page.mouse.up();
}
async function tap(page, x, y) { await page.mouse.click(...(await at(page, x, y))); }
async function startBoard(a, b) {
  await more(a.page, b.name, 'board');
  const ask = b.page.locator('#dlg-board-ask');
  await expect(ask).toBeVisible({ timeout: 20000 });
  await ask.locator('[data-act=yes]').click();
  await expect(a.page.locator('#dlg-board .wb-who')).toHaveText(`${b.name} is here`);
}
const items = (page) => page.evaluate(() => (window.Board ? window.Board.strokes().map(({ me, ...x }) => x) : []));

test('select: move, resize, recolour, duplicate and delete, also what the other drew, with Undo', async ({ browser }) => {
  const a = await open(browser, 'Sel Laptop');
  const b = await open(browser, 'Sel Phone');
  await startBoard(a, b);
  const q = (s) => a.page.locator(`#dlg-board ${s}`);
  // B draws a rectangle; A moves it
  await b.page.locator('#dlg-board [data-tool=rect]').click();
  await drag(b.page, [200, 200], [400, 400]);
  await expect.poll(async () => (await items(a.page)).length).toBe(1);
  await q('[data-tool=select]').click();
  await drag(a.page, [200, 300], [700, 600]);
  await expect.poll(async () => (await items(b.page))[0]?.p[0]).toBeGreaterThan(650);
  expect(await a.page.evaluate(() => window.Board.selected().length)).toBe(1);
  await expect(q('.wb-selbar')).toBeVisible();
  // Bigger by its corner (bottom right of the box)
  const before = (await items(a.page))[0].p;
  await drag(a.page, [before[2] + 8, before[3] + 8], [before[2] + 208, before[3] + 208]);
  await expect.poll(async () => { const p = (await items(b.page))[0].p; return p[2] - p[0]; }).toBeGreaterThan(300);
  // A colour while selected changes it
  await q('.sw').nth(1).click();
  await expect.poll(async () => (await items(b.page))[0].c).toBe('#e5383b');
  // Duplicate, then delete the copy with the key
  await q('.wb-selbar [data-act=dup]').click();
  await expect.poll(async () => (await items(b.page)).length).toBe(2);
  await a.page.keyboard.press('Delete');
  await expect.poll(async () => (await items(b.page)).length).toBe(1);
  // Undo: the copy comes back; again: no copy; again: the colour; again: the size; again: back where B drew it
  await a.page.keyboard.press('Control+z');
  await expect.poll(async () => (await items(b.page)).length).toBe(2);
  await a.page.keyboard.press('Control+z');
  await expect.poll(async () => (await items(b.page)).length).toBe(1);
  await a.page.keyboard.press('Control+z');
  await expect.poll(async () => (await items(b.page))[0].c).toBe('#111111');
  await a.page.keyboard.press('Control+z');
  await a.page.keyboard.press('Control+z');
  await expect.poll(async () => (await items(b.page))[0].p[0]).toBeLessThan(260);
  await a.page.keyboard.press('Control+y');
  await expect.poll(async () => (await items(b.page))[0].p[0]).toBeGreaterThan(650);
  // A box over an empty part selects several; Delete takes them away
  await a.page.keyboard.press('p');
  await drag(a.page, [1200, 100], [1400, 150]);
  await a.page.keyboard.press('v');
  await drag(a.page, [5, 5], [1595, 995]);
  expect(await a.page.evaluate(() => window.Board.selected().length)).toBe(2);
  await a.page.keyboard.press('Delete');
  await expect.poll(async () => (await items(b.page)).length).toBe(0);
  expect(a.errors).toEqual([]);
  expect(b.errors).toEqual([]);
});

test('sticky notes, shapes with Fill and Dashed, stamps, whole-line eraser, pasted text', async ({ browser }) => {
  const a = await open(browser, 'Note Laptop');
  const b = await open(browser, 'Note Phone');
  await startBoard(a, b);
  const q = (s) => a.page.locator(`#dlg-board ${s}`);
  // A sticky note, typed in
  await q('.sw').nth(2).click();
  await a.page.keyboard.press('n');
  await tap(a.page, 400, 300);
  await expect(q('.wb-note-edit')).toBeFocused();
  await a.page.keyboard.type('Buy milk');
  await a.page.keyboard.press('Escape');
  await expect.poll(async () => (await items(b.page)).find((x) => x.k === 'n')?.x).toBe('Buy milk');
  const note = (await items(b.page)).find((x) => x.k === 'n');
  expect(note.c).toBe('#90caf9');
  // B edits it: tap with the note tool
  await b.page.locator('#dlg-board [data-tool=note]').click();
  await tap(b.page, 400, 300);
  await expect(b.page.locator('#dlg-board .wb-note-edit')).toBeFocused();
  await b.page.keyboard.press('End');
  await b.page.keyboard.type(' and eggs');
  await b.page.keyboard.press('Escape');
  await expect.poll(async () => (await items(a.page)).find((x) => x.k === 'n')?.x).toBe('Buy milk and eggs');
  // The board stays open after Escape in the note
  await expect(a.page.locator('#dlg-board')).toBeVisible();
  // A filled, dashed triangle and a diamond
  await q('[data-act=fill]').click();
  await q('[data-act=dash]').click();
  await q('[data-tool=tri]').click();
  await drag(a.page, [800, 200], [1000, 400]);
  await q('[data-tool=dia]').click();
  await drag(a.page, [1100, 200], [1300, 400]);
  await expect.poll(async () => (await items(b.page)).filter((x) => x.k === 'g' || x.k === 'd').length).toBe(2);
  const tri = (await items(b.page)).find((x) => x.k === 'g');
  expect(tri.f).toBe(1);
  expect(tri.ds).toBe(1);
  await q('[data-act=fill]').click();
  await q('[data-act=dash]').click();
  // Inside a filled triangle it is drawn on the other screen too
  const px = await b.page.evaluate(() => window.Board.pixel(900, 350));
  expect(px[3]).toBeGreaterThan(30);
  // A stamp
  await q('[data-tool=stamp]').click();
  await expect(q('.wb-stamps')).toBeVisible();
  await q('[data-stamp="⭐"]').click();
  await tap(a.page, 300, 800);
  await expect.poll(async () => (await items(b.page)).some((x) => x.k === 't' && x.x === '⭐')).toBe(true);
  // A pen line, then the whole-line eraser takes it away at once; Undo brings it back
  await q('[data-tool=pen]').click();
  await drag(a.page, [600, 700], [1000, 700]);
  await expect.poll(async () => (await items(b.page)).filter((x) => !x.k).length).toBe(1);
  await a.page.keyboard.press('x');
  await drag(a.page, [800, 650], [800, 750]);
  await expect.poll(async () => (await items(b.page)).filter((x) => !x.k).length).toBe(0);
  await a.page.keyboard.press('Control+z');
  await expect.poll(async () => (await items(b.page)).filter((x) => !x.k).length).toBe(1);
  // Pasted words become text
  await a.page.evaluate(() => {
    const dt = new DataTransfer();
    dt.setData('text/plain', 'Pasted words');
    document.querySelector('#dlg-board').dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true }));
  });
  await expect.poll(async () => (await items(b.page)).some((x) => x.k === 't' && x.x === 'Pasted words')).toBe(true);
  if (process.env.WB_SHOTS) {
    await a.page.keyboard.press('v');
    await tap(a.page, 400, 300);
    await a.page.screenshot({ path: path.join(process.env.WB_SHOTS, 'board-laptop.png') });
    await b.page.screenshot({ path: path.join(process.env.WB_SHOTS, 'board-other.png') });
  }
  expect(a.errors).toEqual([]);
  expect(b.errors).toEqual([]);
});

test('Show everyone this page, dotted paper and Save all pages as PDF', async ({ browser }) => {
  const a = await open(browser, 'Page Laptop');
  const b = await open(browser, 'Page Phone');
  await startBoard(a, b);
  const q = (s) => a.page.locator(`#dlg-board ${s}`);
  await q('[data-act=addpage]').click();
  await q('.wb-bg').selectOption('dots');
  await expect.poll(() => b.page.evaluate(() => window.Board.pages().length)).toBe(2);
  expect(await b.page.evaluate(() => window.Board.page())).toBe(0);
  await q('[data-act=follow]').click();
  await expect.poll(() => b.page.evaluate(() => window.Board.page())).toBe(1);
  await expect(b.page.locator('#dlg-board .wb-paper')).toHaveAttribute('data-bg', 'dots');
  await q('[data-tool=circle]').click();
  await drag(a.page, [300, 300], [600, 600]);
  const [dl] = await Promise.all([a.page.waitForEvent('download'), q('[data-act=pdf]').click()]);
  expect(dl.suggestedFilename()).toMatch(/^OmniBeam whiteboard .*\.pdf$/);
  const bytes = fs.readFileSync(await dl.path());
  expect(bytes.slice(0, 5).toString()).toBe('%PDF-');
  // (one page in the PDF for each board page)
  expect(await a.page.evaluate(async (b64) => (await window.PDFLib.PDFDocument.load(Uint8Array.from(atob(b64), (c) => c.charCodeAt(0)))).getPageCount(), bytes.toString('base64'))).toBe(2);
  expect(a.errors).toEqual([]);
});

test('the new whiteboard words are in all 20 languages, and How to Use explains them', async () => {
  const keys = JSON.parse(fs.readFileSync(path.join(__dirname, 'whiteboard-super.keys.json'), 'utf8'));
  const src = ['board.js', 'later-ui.js'].map((f) => fs.readFileSync(path.join(__dirname, '..', 'public', f), 'utf8')).join('\n');
  for (const k of keys) expect(src.includes(k), `used: ${k}`).toBe(true);
  const LANGS = Object.keys(require('../public/i18n.js')).filter((c) => c !== 'en');
  expect(LANGS).toHaveLength(19);
  for (const code of LANGS) {
    const pack = require(`../public/lang/${code}.js`);
    for (const k of keys) {
      expect(pack.strings[k], `${code}: ${k}`).toBeTruthy();
      expect((pack.strings[k].match(/\{\w+\}/g) || []).sort(), `${code}: ${k}`).toEqual((k.match(/\{\w+\}/g) || []).sort());
    }
  }
  for (const code of ['en', ...LANGS]) {
    const page = fs.readFileSync(path.join(__dirname, '..', 'public', 'pages', code, 'how-to-use.html'), 'utf8');
    expect(page, code).toContain('<details id="whiteboard-select">');
  }
  expect(fs.readFileSync(path.join(__dirname, '..', 'public', 'parts', 'info.html'), 'utf8')).toContain('Select, sticky notes and more on the whiteboard');
});
