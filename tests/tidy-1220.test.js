// Tidy of 2026-12-20: the ⋯ menu gets a "Chats and calls" group and "Watch the full video" sits in Help (it fell to the
// end of Tools: the menu looked up its id and found the video window itself first); the More… window on a device
// card shows its buttons in four titled groups; text boxes in windows look the same everywhere.
const fs = require('fs');
const path = require('path');
const { test, expect } = require('@playwright/test');
const { openDevice, card } = require('./helpers');

let devices = [];
test.afterEach(async () => {
  for (const d of devices) await d.close().catch(() => {});
  devices = [];
});
const open = async (...args) => { const d = await openDevice(...args); devices.push(d); return d; };

test('⋯ menu: Chats and calls group, the full video under Help, no item left over in Tools', async ({ browser }) => {
  const a = await open(browser, 'Tidy Laptop');
  const { page } = a;
  await page.locator('#btn-menu').click();
  await expect(page.locator('#menu-g-chats')).toBeVisible();
  const ids = ['#menu-g-share', '#menu-g-chats', '#menu-g-devices', '#menu-g-tools', '#menu-g-help'];
  const order = await page.evaluate((ids) => ids.map((s) => [...document.querySelectorAll('#menu .menu-group')].indexOf(document.querySelector(s))), ids);
  expect(order).toEqual([0, 1, 2, 3, 4]);
  for (const id of ['btn-chatsearch', 'menu-calls', 'menu-vmsg', 'btn-status', 'menu-vault']) await expect(page.locator(`#menu-grp-chats #${id}`)).toHaveCount(1);
  await expect(page.locator('#menu-grp-help .menu-item[data-open="dlg-intro"]')).toHaveCount(1);
  await expect(page.locator('#menu-grp-tools .menu-item[data-open="dlg-intro"]')).toHaveCount(0);
  // Tools holds only tools
  const tools = await page.locator('#menu-grp-tools .menu-item').evaluateAll((els) => els.map((e) => e.id));
  expect(tools).toEqual(['menu-quiz', 'btn-qrmake', 'menu-barcode', 'menu-ai', 'menu-speed', 'menu-check']); // 2026-12-22: Barcode scanner; 2027-01-01 b: Live quiz
  // The video still opens from Help
  await page.locator('#menu-g-chats').click();
  await page.locator('#menu-grp-chats #menu-calls').click();
  await expect(page.locator('#dlg-s10-calls')).toBeVisible();
  expect(a.errors).toEqual([]);
});

test('More… window: buttons in titled groups, Files first, empty groups have no title', async ({ browser }) => {
  const a = await open(browser, 'Tidy Desk');
  await open(browser, 'Tidy Phone', { touch: true });
  const c = await card(a.page, 'Tidy Phone');
  await c.hover();
  await c.locator('[data-act=more]').click();
  const dlg = a.page.locator('#dlg-actions');
  await expect(dlg).toBeVisible();
  const heads = dlg.locator('.act-head:not([hidden])');
  await expect(heads.first()).toHaveText(/send/i);
  const shown = await dlg.locator('.action-grid > *').evaluateAll((els) => els.filter((e) => !e.hidden).map((e) => e.dataset.act || '#' + e.textContent.trim()));
  expect(shown[0]).toBe('#Send');
  expect(shown[1]).toBe('files');
  expect(shown.indexOf('#Talk and share')).toBeLessThan(shown.indexOf('message'));
  expect(shown.indexOf('#Device')).toBeLessThan(shown.indexOf('ring'));
  // Every title that shows has at least one button after it before the next title
  for (let i = 0; i < shown.length; i++) if (shown[i].startsWith('#')) expect(shown[i + 1] && !shown[i + 1].startsWith('#')).toBe(true);
  // Buttons still work: Chat opens the chat
  await dlg.locator('[data-act=message]').click();
  await expect(a.page.locator('#dlg-chat')).toBeVisible();
  // A second open doesn't add the titles again
  await a.page.keyboard.press('Escape');
  await c.hover();
  await c.locator('[data-act=more]').click();
  await expect(dlg.locator('.act-head')).toHaveCount(4);
  expect(a.errors).toEqual([]);
});

test('text boxes inside windows get the OmniBeam look', async ({ browser }) => {
  const a = await open(browser, 'Tidy Brand');
  await a.page.locator('#btn-menu').click();
  await a.page.locator('#menu-g-share').click();
  await a.page.locator('#menu-mylink').click();
  const box = a.page.locator('dialog[open] input[type=text], dialog[open] input:not([type])').first();
  await expect(box).toBeVisible();
  const look = await box.evaluate((el) => { const s = getComputedStyle(el); return { radius: parseFloat(s.borderTopLeftRadius), border: s.borderTopStyle, shadow: s.boxShadow }; });
  expect(look.radius).toBeGreaterThanOrEqual(10);
  expect(look.shadow).toContain('inset');
  expect(a.errors).toEqual([]);
});

test('Ctrl+K opens the feature search; it is listed in the keyboard shortcuts', async ({ browser }) => {
  const a = await open(browser, 'Tidy Keys');
  await a.page.locator('body').click({ position: { x: 5, y: 5 } });
  await a.page.keyboard.press('Control+k');
  await expect(a.page.locator('#menu')).toBeVisible();
  await expect(a.page.locator('#menu-find')).toBeFocused();
  await a.page.keyboard.type('qr');
  await expect(a.page.locator('#btn-qrscan')).toBeVisible();
  await a.page.keyboard.press('Escape');
  await a.page.locator('body').click({ position: { x: 5, y: 5 } });
  await a.page.keyboard.press('Shift+Slash');
  await expect(a.page.locator('#dlg-keys')).toContainText('Search features');
  expect(a.errors).toEqual([]);
});

test('new words are in all 19 language packs', () => {
  const keys = JSON.parse(fs.readFileSync(path.join(__dirname, 'tidy-1220.keys.json'), 'utf8'));
  const src = ['app.js', 'later-ui.js'].map((f) => fs.readFileSync(path.join(__dirname, '..', 'public', f), 'utf8')).join('\n');
  for (const k of keys) expect(src.includes(`'${k}'`), `used: ${k}`).toBe(true);
  const LANGS = Object.keys(require('../public/i18n.js')).filter((c) => c !== 'en');
  expect(LANGS).toHaveLength(19);
  for (const code of LANGS) {
    const pack = require(`../public/lang/${code}.js`);
    for (const k of keys) expect(pack.strings[k], `${code}: ${k}`).toBeTruthy();
  }
});
