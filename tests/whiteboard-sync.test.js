// Whiteboard sync (2026-11-30, board.js v3). What Yazeed saw: sometimes the drawing stopped showing on the other
// device, the other device showed "… left", and a device already on the board got a new "wants to draw with you"
// invite on top of the drawing. Causes: a message was thrown away when the connection between the two devices had
// dropped for a moment (a phone's screen off, Wi-Fi changing), and a device that reconnected to OmniBeam (a new
// device card) or opened the board again was treated as a stranger.
const fs = require('fs');
const path = require('path');
const { test, expect } = require('@playwright/test');
const { openDevice, card } = require('./helpers');

let devices = [];
test.afterEach(async () => { for (const d of devices) await d.close(); devices = []; });
const open = async (browser, name) => { const d = await openDevice(browser, name); devices.push(d); return d; };
async function more(page, name, act) {
  const c = await card(page, name);
  await c.hover();
  await c.locator('[data-act=more]').click();
  await page.locator(`#dlg-actions [data-act=${act}]`).click();
}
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
const count = (page) => page.evaluate(() => (window.Board ? window.Board.strokes().length : -1));

test('drawing still reaches the other device after the direct connection dropped', async ({ browser }) => {
  const a = await open(browser, 'Sync Laptop');
  const b = await open(browser, 'Sync Phone');
  await startBoard(a, b);
  await drag(a.page, [100, 100], [400, 400]);
  await expect.poll(() => count(b.page)).toBe(1);
  // The connection between the two drops while nobody sends anything (as when a phone's screen goes off)
  await a.page.evaluate((name) => { const p = [...peers.values()].find((x) => x.info.name === name); p.closePc(); p.useRelay = false; }, b.name);
  await b.page.evaluate((name) => { const p = [...peers.values()].find((x) => x.info.name === name); p.closePc(); p.useRelay = false; }, a.name);
  await drag(a.page, [500, 100], [800, 400]);
  await drag(b.page, [100, 600], [400, 900]);
  await expect.poll(() => count(b.page)).toBe(3);
  await expect.poll(() => count(a.page)).toBe(3);
  // Clear and New board after that reach the other device too, and nobody "left"
  await a.page.locator('#dlg-board [data-act=clear]').click();
  await a.page.locator('.wb-confirm [data-v="1"]').click();
  await expect.poll(() => count(b.page)).toBe(0);
  await drag(b.page, [100, 600], [400, 900]);
  await expect.poll(() => count(a.page)).toBe(1);
  await b.page.locator('#dlg-board [data-act=new]').click();
  await b.page.locator('.wb-confirm [data-v="1"]').click();
  await expect.poll(() => count(a.page)).toBe(0);
  await expect(a.page.locator('#dlg-board .wb-who')).toHaveText(`${b.name} is here`);
  await expect(b.page.locator('#dlg-board .wb-who')).toHaveText(`${a.name} is here`);
  expect([...a.errors, ...b.errors]).toEqual([]);
});

test('a device that reconnected to OmniBeam comes back on the board by itself', async ({ browser }) => {
  const a = await open(browser, 'Back Laptop');
  const b = await open(browser, 'Back Phone');
  await startBoard(a, b);
  await drag(a.page, [100, 100], [400, 400]);
  await expect.poll(() => count(b.page)).toBe(1);
  // The phone loses its connection to OmniBeam for a moment (screen off, Wi-Fi to mobile data) and reconnects
  await b.page.evaluate(() => ws.close());
  await expect(a.page.locator('#dlg-board .wb-who')).toHaveText(`${b.name} is here`, { timeout: 30000 });
  await expect(b.page.locator('#dlg-board .wb-who')).toHaveText(`${a.name} is here`, { timeout: 30000 });
  await expect(a.page.locator('#dlg-board-ask')).toBeHidden();
  await expect(b.page.locator('#dlg-board-ask')).toBeHidden();
  // And they keep drawing together, both ways
  await drag(a.page, [500, 100], [800, 400]);
  await drag(b.page, [100, 600], [400, 900]);
  await expect.poll(() => count(b.page)).toBe(3);
  await expect.poll(() => count(a.page)).toBe(3);
  expect([...a.errors, ...b.errors]).toEqual([]);
});

test('closing the board and opening it again: no new invite on the device still drawing', async ({ browser }) => {
  const a = await open(browser, 'Again Laptop');
  const b = await open(browser, 'Again Phone');
  await startBoard(a, b);
  await drag(b.page, [100, 100], [400, 400]);
  await expect.poll(() => count(a.page)).toBe(1);
  await a.page.locator('#dlg-board [data-act=close]').click();
  await expect(b.page.locator('#dlg-board .wb-who')).toHaveText(`${a.name} closed the whiteboard`);
  await more(a.page, b.name, 'board');
  await expect(a.page.locator('#dlg-board .wb-who')).toHaveText(`${b.name} is here`);
  await expect(b.page.locator('#dlg-board .wb-who')).toHaveText(`${a.name} is here`);
  await expect(b.page.locator('#dlg-board-ask')).toBeHidden();
  await drag(a.page, [500, 100], [800, 400]);
  await drag(b.page, [100, 600], [400, 900]);
  await expect.poll(() => count(b.page)).toBe(3);
  await expect.poll(() => count(a.page)).toBe(3);
  expect([...a.errors, ...b.errors]).toEqual([]);
});

test('the new words are in all 20 languages', async () => {
  for (const f of fs.readdirSync(path.join(__dirname, '..', 'public', 'lang'))) {
    expect(fs.readFileSync(path.join(__dirname, '..', 'public', 'lang', f), 'utf8'), f).toContain('"Waiting for {name} to come back…"');
  }
});
