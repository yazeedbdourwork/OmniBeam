// 2026-12-16 "I want to upload my profile picture": Your device (name and picture) has Upload a photo. The photo is
// moved and zoomed in a circle, made a small square JPEG in the browser and shown on this device's card on other
// devices (and in chats and calls), like the emoji pictures. The server passes on only a small JPEG/WebP data: URL.
const fs = require('fs');
const path = require('path');
const { test, expect } = require('@playwright/test');
const { openDevice, card } = require('./helpers');

const ROOT = path.join(__dirname, '..');
const PORTRAIT = path.join(__dirname, 'fixtures', 'portrait.jpg');
let devices = [];
test.afterEach(async () => {
  for (const d of devices) await d.close();
  devices = [];
});
const open = async (browser, name, opts) => { const d = await openDevice(browser, name, opts); devices.push(d); return d; };
// A picture shows (the page's rules let a data: picture load) and is the photo
const shown = (img) => img.evaluate((el) => el.complete && el.naturalWidth > 0 && el.src.startsWith('data:image/jpeg;base64,'));

test('upload a photo, move and zoom it, and other devices see it on the card', async ({ browser }) => {
  const a = await open(browser, 'Photo Phone', { touch: true });
  const b = await open(browser, 'Photo Watcher');
  await card(b.page, 'Photo Phone');
  await a.page.locator('#me-rename').click();
  const dlg = a.page.locator('#dlg-me');
  await expect(dlg).toBeVisible();

  // Back: nothing changes
  let chooser = a.page.waitForEvent('filechooser');
  await dlg.locator('.avatar-add').click();
  await (await chooser).setFiles(PORTRAIT);
  await expect(dlg.locator('.me-crop canvas')).toBeVisible();
  await expect(dlg.locator('#avatar-pick')).toBeHidden();
  await dlg.locator('[data-crop=back]').click();
  await expect(dlg.locator('.me-crop')).toHaveCount(0);
  await expect(dlg.locator('[data-avatar=photo]')).toHaveCount(0);

  // Use this photo, after zooming in and dragging
  chooser = a.page.waitForEvent('filechooser');
  await dlg.locator('.avatar-add').click();
  await (await chooser).setFiles(PORTRAIT);
  const canvas = dlg.locator('.me-crop canvas');
  await expect(canvas).toBeVisible();
  await dlg.locator('.me-crop-zoom input').fill('2');
  const box = await canvas.boundingBox();
  await a.page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await a.page.mouse.down();
  await a.page.mouse.move(box.x + box.width / 2 + 40, box.y + box.height / 2 + 20, { steps: 4 });
  await a.page.mouse.up();
  await canvas.press('ArrowLeft');
  await dlg.locator('[data-crop=use]').click();
  const tile = dlg.locator('.avatar-opt[data-avatar=photo]');
  await expect(tile).toHaveAttribute('aria-checked', 'true');
  expect(await shown(tile.locator('img.av-photo'))).toBe(true);
  await dlg.locator('[data-act=save]').click();

  const mine = a.page.locator('#me-avatar img.av-photo');
  await expect(mine).toBeVisible();
  expect(await shown(mine)).toBe(true);
  const saved = await a.page.evaluate(() => localStorage.getItem('omnibeam-avatar'));
  expect(saved.length).toBeLessThanOrEqual(15500);
  expect(saved.length).toBeGreaterThan(1500);
  // A real picture of 144 x 144 (not a blank)
  const px = await a.page.evaluate(async (src) => {
    const img = new Image();
    img.src = src;
    await img.decode();
    const c = document.createElement('canvas');
    c.width = c.height = img.naturalWidth;
    const g = c.getContext('2d');
    g.drawImage(img, 0, 0);
    const d = g.getImageData(0, 0, c.width, c.height).data;
    let min = 255, max = 0;
    for (let i = 0; i < d.length; i += 4) { min = Math.min(min, d[i]); max = Math.max(max, d[i]); }
    return { w: img.naturalWidth, h: img.naturalHeight, range: max - min };
  }, saved);
  expect(px).toMatchObject({ w: 144, h: 144 });
  expect(px.range).toBeGreaterThan(60);

  // The other device's card shows the same photo
  const onB = (await card(b.page, 'Photo Phone')).locator('.avatar img.av-photo');
  await expect(onB).toBeVisible();
  expect(await onB.getAttribute('src')).toBe(saved);
  expect(await shown(onB)).toBe(true);

  // Kept after a reload, and sent with the first hello
  await a.page.reload();
  await expect(a.page.locator('#me-avatar img.av-photo')).toBeVisible();
  await expect((await card(b.page, 'Photo Phone')).locator('.avatar img.av-photo')).toBeVisible();

  // Opened again: the photo is there and chosen; an emoji instead works as before
  await a.page.locator('#me-rename').click();
  await expect(dlg.locator('.avatar-opt[data-avatar=photo]')).toHaveAttribute('aria-checked', 'true');
  await dlg.locator('.avatar-opt[data-avatar="🦊"]').click();
  await dlg.locator('[data-act=save]').click();
  await expect((await card(b.page, 'Photo Phone')).locator('.avatar .emoji')).toHaveText('🦊');
  expect(a.errors).toEqual([]);
  expect(b.errors).toEqual([]);
});

test('a file that is not a picture says so, and the server passes on only small JPEG/WebP photos', async ({ browser }) => {
  const a = await open(browser, 'Bad Photo PC');
  const b = await open(browser, 'Bad Photo Watcher');
  await card(b.page, 'Bad Photo PC');
  await a.page.locator('#me-rename').click();
  const dlg = a.page.locator('#dlg-me');
  const chooser = a.page.waitForEvent('filechooser');
  await dlg.locator('.avatar-add').click();
  await (await chooser).setFiles({ name: 'notes.jpg', mimeType: 'image/jpeg', buffer: Buffer.from('not a picture at all') });
  await expect(a.page.locator('.toast').filter({ hasText: 'could not be opened' })).toBeVisible();
  await expect(dlg.locator('.me-crop')).toHaveCount(0);
  await dlg.locator('[data-close]').click();

  // Sent straight to the server: an SVG, a JPEG with something after it, and one too big are all dropped
  const bad = [
    'data:image/svg+xml;base64,PHN2Zz48L3N2Zz4=',
    'data:image/jpeg;base64,AAAA" onerror="alert(1)',
    'data:image/jpeg;base64,' + 'A'.repeat(20000),
    'https://example.com/me.jpg',
  ];
  for (const avatar of bad) {
    await a.page.evaluate((avatar) => wsSend({ type: 'rename', avatar }), avatar);
    await b.page.waitForTimeout(300);
    const c = await card(b.page, 'Bad Photo PC');
    await expect(c.locator('.avatar img')).toHaveCount(0);
    await expect(c.locator('.avatar svg')).toBeVisible();
  }
  // A good one goes through
  const good = await a.page.evaluate(() => {
    const c = document.createElement('canvas');
    c.width = c.height = 32;
    const g = c.getContext('2d');
    g.fillStyle = '#c33';
    g.fillRect(0, 0, 32, 32);
    return c.toDataURL('image/jpeg', 0.8);
  });
  await a.page.evaluate((avatar) => wsSend({ type: 'rename', avatar }), good);
  await expect((await card(b.page, 'Bad Photo PC')).locator('.avatar img.av-photo')).toHaveAttribute('src', good);
  // And the page itself never shows a bad one, even from an old saved pairing
  expect(await a.page.evaluate((list) => list.map((x) => avatarHtml(x, 'Windows')).some((h) => h.includes('<img')), bad)).toBe(false);
});

test('the photo words are in all 20 languages', async () => {
  const keys = JSON.parse(fs.readFileSync(path.join(__dirname, 'profile-photo.keys.json'), 'utf8'));
  const langs = fs.readdirSync(path.join(ROOT, 'public/lang')).filter((f) => f.endsWith('.js'));
  expect(langs.length).toBe(19);
  for (const f of langs) {
    const pack = require(path.join(ROOT, 'public/lang', f));
    for (const k of keys) expect(pack.strings[k], `${f}: ${k}`).toBeTruthy();
  }
  // Every word the name and picture window shows is translated
  const ar = require(path.join(ROOT, 'public/lang/ar.js'));
  const src = fs.readFileSync(path.join(ROOT, 'public/later-ui.js'), 'utf8');
  const from = src.indexOf('const PHOTO_PX');
  const part = src.slice(from, src.indexOf('\nfunction ', src.indexOf('function openMeDialog') + 10));
  expect(part).toContain('Upload a photo');
  for (const m of part.matchAll(/\bt\('((?:\\'|[^'])+)'/g)) expect(ar.strings[m[1].replace(/\\'/g, '\'')], m[1]).toBeTruthy();
});
