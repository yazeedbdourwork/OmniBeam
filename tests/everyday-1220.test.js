// Everyday upgrades of 2026-12-20: the ten features used most, one level deeper. Sending shows the file going now and
// a list of all files; Accept has type badges and "Always accept"; Received and History let you tick several;
// pasting a picture into the chat or onto the main screen with several devices sends it; files can be dropped on the
// Share by link window; the link page viewer goes next / previous; the request upload page shows each file; a
// pairing code pasted with a space or inside a message still works.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { test, expect } = require('@playwright/test');
const { openDevice, card, makeFile, menu } = require('./helpers');

let devices = [];
test.afterEach(async () => {
  for (const d of devices) await d.close().catch(() => {});
  devices = [];
});
const open = async (...args) => { const d = await openDevice(...args); devices.push(d); return d; };
async function paired(browser, names, opts = {}) {
  const secret = crypto.randomBytes(32).toString('hex');
  const p = (name) => JSON.stringify([{ secret, name, at: Date.now(), seen: Date.now(), auto: false, trusted: false }]);
  const a = await open(browser, names[0], { ...opts, storage: { 'omnibeam-paired': p(names[1]), ...(opts.storageA || {}) } });
  const b = await open(browser, names[1], { ...opts, storage: { 'omnibeam-paired': p(names[0]) } });
  await expect((await card(a.page, names[1])).locator('.tag')).toHaveText('Paired');
  await expect((await card(b.page, names[0])).locator('.tag')).toHaveText('Paired');
  return { a, b };
}
async function pickFor(page, name, files) {
  const c = await card(page, name);
  const chooser = page.waitForEvent('filechooser');
  await c.hover();
  await c.locator('[data-act=files]').click();
  await (await chooser).setFiles(files);
}
// A real little PNG (a pasted screenshot)
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAIAAAD91JpzAAAAFklEQVR4nGP8z8DAwMDAxMDAwMDAAAANHQEDasKb6QAAAABJRU5ErkJggg==', 'base64');
async function pasteFiles(page, target, files) {
  await page.evaluate(({ target, files }) => {
    const dt = new DataTransfer();
    for (const f of files) dt.items.add(new File([Uint8Array.from(atob(f.b64), (c) => c.charCodeAt(0))], f.name, { type: f.type }));
    const el = target ? document.querySelector(target) : document.body;
    el.dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true }));
  }, { target, files: files.map((f) => ({ ...f, b64: f.buffer.toString('base64') })) });
}

test('sending: the card names the file going now; All files lists each one; Accept has type badges and Always accept', async ({ browser }) => {
  // Slow the sender down (Settings > Transfers > speed limit) so the transfer can be looked at while it goes
  const { a, b } = await paired(browser, ['Every Laptop', 'Every Phone'], { storageA: { 'omnibeam-speed-limit': String(1024 * 1024) } });
  await pickFor(a.page, 'Every Phone', [makeFile('notes.txt', 50000, 'text/plain'), makeFile('clip.mp4', 3 * 1024 * 1024, 'video/mp4'), makeFile('photo.jpg', 60000, 'image/jpeg')]);
  const ask = b.page.locator('#dlg-request');
  await expect(ask).toBeVisible();
  await expect(ask.locator('.ed-badge')).toHaveText(['TXT', 'MP4', 'JPG']);
  await expect(ask.locator('.ed-badge.ed-vid')).toHaveCount(1);
  const always = ask.locator('.req-always');
  await expect(always).toBeVisible();
  await expect(always).toContainText('Always accept from Every Laptop');
  await always.locator('input').check();
  await ask.locator('[data-act=accept]').click();
  // Sender: the file going now, and All files (3)
  const sc = await card(a.page, 'Every Phone');
  await expect(sc.locator('.xfer-file')).toHaveText('clip.mp4', { timeout: 20000 });
  await expect(sc.locator('.xfer-all')).toHaveText('All files (3)');
  await sc.locator('.xfer-all').click();
  const list = a.page.locator('#dlg-ed-files');
  await expect(list).toBeVisible();
  await expect(list.locator('li')).toHaveCount(3);
  await expect(list.locator('li').first()).toHaveClass('done');
  await expect(list.locator('li').nth(1)).toHaveClass('now');
  await expect(list.locator('li').nth(2)).toHaveClass('wait');
  // Done: every row ✓
  await expect(list.locator('li.done')).toHaveCount(3, { timeout: 30000 });
  await list.locator('[data-act=close]').click();
  await expect(b.page.locator('#dlg-received')).toBeVisible({ timeout: 30000 });
  // Always accept is now on for the sender's pairing
  const auto = await b.page.evaluate(() => JSON.parse(localStorage.getItem('omnibeam-paired'))[0].auto);
  expect(auto).toBe(true);
  expect(a.errors).toEqual([]);
  expect(b.errors).toEqual([]);
});

test('Received and History: tick several, then Save them as one ZIP, or Delete them', async ({ browser }) => {
  const a = await open(browser, 'Sel Laptop');
  const b = await open(browser, 'Sel Phone');
  await pickFor(a.page, 'Sel Phone', [makeFile('one.txt', 1000, 'text/plain'), makeFile('two.txt', 2000, 'text/plain'), makeFile('three.txt', 3000, 'text/plain')]);
  await b.page.locator('#dlg-request [data-act=accept]').click();
  const got = b.page.locator('#dlg-received');
  await expect(got).toBeVisible({ timeout: 30000 });
  await got.locator('[data-ed=sel]').click();
  await expect(got.locator('.ed-check')).toHaveCount(3);
  await got.locator('.ed-check').nth(0).check();
  await got.locator('.ed-check').nth(2).check();
  await expect(got.locator('.ed-selbar .cnt')).toHaveText('2 selected');
  const download = b.page.waitForEvent('download');
  await got.locator('[data-ed=save]').click();
  const d = await download;
  expect(d.suggestedFilename()).toMatch(/\.zip$/);
  const zip = fs.readFileSync(await d.path());
  expect(zip.includes(Buffer.from('one.txt'))).toBe(true);
  expect(zip.includes(Buffer.from('three.txt'))).toBe(true);
  expect(zip.includes(Buffer.from('two.txt'))).toBe(false);
  await got.locator('[data-act=close]').click();
  // History: tick two and delete them
  await b.page.locator('#btn-history').click();
  const h = b.page.locator('#dlg-history');
  await expect(h.locator('[data-pane=received] .received:not(.messages) > .item')).toHaveCount(3);
  await h.locator('[data-ed=sel]').click();
  await h.locator('.ed-check').nth(0).check();
  await h.locator('.ed-check').nth(1).check();
  await h.locator('[data-ed=del]').click();
  await expect(h.locator('[data-pane=received] .received:not(.messages) > .item')).toHaveCount(1);
  expect(a.errors).toEqual([]);
  expect(b.errors).toEqual([]);
});

test('paste: a picture pasted in the chat is sent; on the main screen with two devices you pick which one', async ({ browser }) => {
  const a = await open(browser, 'Paste Laptop');
  const b = await open(browser, 'Paste Phone');
  const c = await open(browser, 'Paste Tablet');
  await card(a.page, 'Paste Phone');
  await card(a.page, 'Paste Tablet');
  // Chat: two files pasted -> Send / Cancel with both, then sent
  const pc = await card(a.page, 'Paste Phone');
  await pc.hover();
  await pc.locator('[data-act=message]').click();
  await expect(a.page.locator('#dlg-chat')).toBeVisible();
  await pasteFiles(a.page, '#dlg-chat textarea', [{ name: 'image.png', type: 'image/png', buffer: PNG }, { name: 'list.txt', type: 'text/plain', buffer: Buffer.from('milk, eggs') }]);
  const conf = a.page.locator('#dlg-ed-paste');
  await expect(conf).toBeVisible();
  await expect(conf.locator('#ed-paste-title')).toHaveText('Send 2 pasted file(s) to Paste Phone?');
  await expect(conf.locator('img')).toHaveCount(1);
  await conf.locator('[data-act=yes]').click();
  const ask = b.page.locator('#dlg-request, #dlg-chat');
  await expect(ask.first()).toBeVisible({ timeout: 20000 });
  await expect(b.page.locator('body')).toContainText(/Pasted image \d{4}-\d\d-\d\d/, { timeout: 20000 });
  await a.page.keyboard.press('Escape');
  // Main screen, two devices: the device list opens, the text goes to the one picked
  await a.page.goto('/');
  await card(a.page, 'Paste Tablet');
  await card(a.page, 'Paste Phone');
  await a.page.evaluate(() => {
    const dt = new DataTransfer();
    dt.setData('text/plain', 'Hello from the clipboard');
    document.body.dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true }));
  });
  const choose = a.page.locator('#dlg-choose');
  await expect(choose).toBeVisible();
  await choose.getByText('Paste Tablet').click();
  await expect(c.page.locator('body')).toContainText('Hello from the clipboard', { timeout: 20000 });
  expect(a.errors).toEqual([]);
});

test('Share by link: files dropped on the window make the link; the link page viewer goes next and previous', async ({ browser }) => {
  const a = await open(browser, 'Drop Laptop');
  await menu(a.page, 'btn-link');
  const dlg = a.page.locator('#dlg-link');
  await expect(dlg).toBeVisible();
  const pics = [1, 2, 3].map((i) => ({ name: `pic${i}.png`, type: 'image/png', b64: PNG.toString('base64') }));
  await a.page.evaluate((pics) => {
    const dt = new DataTransfer();
    for (const f of pics) dt.items.add(new File([Uint8Array.from(atob(f.b64), (c) => c.charCodeAt(0))], f.name, { type: f.type }));
    const d = document.getElementById('dlg-link');
    d.dispatchEvent(new DragEvent('dragenter', { dataTransfer: dt, bubbles: true, cancelable: true }));
    if (!d.classList.contains('link-drag')) throw new Error('no drop mark');
    d.dispatchEvent(new DragEvent('drop', { dataTransfer: dt, bubbles: true, cancelable: true }));
  }, pics);
  await expect(a.page.locator('#link-url')).toContainText('/d/', { timeout: 30000 });
  const url = (await a.page.locator('#link-url').textContent()).trim();
  const g = await a.context.newPage();
  await g.goto(url);
  const first = g.locator('#drop-files li').first();
  await expect(first).toBeVisible({ timeout: 20000 });
  await g.locator('#drop-files li button:has-text("Preview"), #drop-files li .prev, #drop-files li [data-act=preview]').first().click();
  const view = g.locator('#drop-view');
  await expect(view).toBeVisible();
  await expect(view.locator('.dv-count')).toHaveText('1 / 3');
  await expect(view.locator('.dv-prev')).toBeDisabled();
  await view.locator('.dv-next').click();
  await expect(view.locator('.dv-count')).toHaveText('2 / 3');
  await expect(g.locator('#drop-view-name')).toHaveText('pic2.png');
  await g.keyboard.press('ArrowRight');
  await expect(view.locator('.dv-count')).toHaveText('3 / 3');
  await expect(view.locator('.dv-next')).toBeDisabled();
  await g.keyboard.press('ArrowLeft');
  await expect(g.locator('#drop-view-name')).toHaveText('pic2.png');
  expect(a.errors).toEqual([]);
});

test('request upload page: a row per file with its own progress, all ✓ after sending', async ({ browser }) => {
  const a = await open(browser, 'Req Laptop');
  await menu(a.page, 'btn-request');
  await a.page.locator('#dlg-asklink .btn:not(.ghost):visible').first().click();
  await expect(a.page.locator('#req-url')).toContainText('/r/', { timeout: 20000 });
  const url = (await a.page.locator('#req-url').textContent()).trim();
  const g = await a.context.newPage();
  await g.goto(url);
  await g.locator('#req-input').setInputFiles([makeFile('a.pdf', 120000, 'application/pdf'), makeFile('b.jpg', 80000, 'image/jpeg')]);
  await g.locator('#req-send').click();
  const rows = g.locator('#up-files li');
  await expect(rows).toHaveCount(2);
  await expect(g.locator('#up-files li.done')).toHaveCount(2, { timeout: 30000 });
  await expect(rows.first().locator('.st')).toContainText('✓');
  expect(a.errors).toEqual([]);
});

test('pairing code: only the digits of a pasted code are kept, so a space or words around it do not cut it off', async ({ browser }) => {
  const a = await open(browser, 'Code Laptop');
  await a.page.locator('#bar-pair, #btn-pair').first().click();
  const box = a.page.locator('#pair-code');
  await a.page.locator('#pair-tab-code').click().catch(() => {});
  await expect(box).toBeVisible();
  // No join yet: only the digits are kept, up to 6
  await box.evaluate((el) => { el.value = 'Your OmniBeam code is 123 45'; el.dispatchEvent(new Event('input')); });
  await expect(box).toHaveValue('12345');
  expect(await box.getAttribute('maxlength')).not.toBe('6');
});

test('the new words are in all 19 language packs', () => {
  const keys = JSON.parse(fs.readFileSync(path.join(__dirname, 'everyday-1220.keys.json'), 'utf8'));
  const src = ['later-ui.js', 'drop.js'].map((f) => fs.readFileSync(path.join(__dirname, '..', 'public', f), 'utf8')).join('\n');
  for (const k of keys) expect(src.includes(k) || src.includes(k.replace(/'/g, "\\'")), `used: ${k}`).toBe(true);
  const LANGS = Object.keys(require('../public/i18n.js')).filter((c) => c !== 'en');
  for (const code of LANGS) {
    const pack = require(`../public/lang/${code}.js`);
    for (const k of keys) expect(pack.strings[k], `${code}: ${k}`).toBeTruthy();
  }
});
