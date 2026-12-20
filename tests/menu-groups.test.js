// The ⋯ menu in groups (2026-12-15): it had grown to over 40 items in one list, taller than a phone screen two
// times over. The most used items stay at the top; the rest are in four groups that open with a tap, one at a time.
const { test, expect } = require('@playwright/test');
const { openDevice, inMenu } = require('./helpers');

const PHONE_UA = 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1';
let devices = [];
test.afterEach(async () => {
  for (const d of devices) await d.close().catch(() => {});
  devices = [];
});

test('⋯ menu: a short list, groups open one at a time, every item still found', async ({ browser }) => {
  const a = await openDevice(browser, 'Menu Laptop');
  devices.push(a);
  const { page } = a;
  await page.locator('#btn-menu').click();
  const menu = page.locator('#menu');
  // Top items, then five group buttons (Chats and calls since 2026-12-20), all closed
  await expect(page.locator('#menu > .menu-item#btn-ftools')).toBeVisible();
  await expect(menu.locator('.menu-group')).toHaveText(['More ways to share', 'Chats and calls', 'Phone and computer', 'Tools', 'Help']);
  await expect(menu.locator('.menu-group[aria-expanded="true"]')).toHaveCount(0);
  await expect(page.locator('#menu-tour')).toBeHidden();
  await expect(page.locator('#menu-esign')).toBeHidden();
  // Every item of the old menu has a place: at the top or in a group, nothing left loose
  expect(await page.evaluate(() => [...document.querySelectorAll('#menu > .menu-item')].map((e) => e.id))).toEqual(
    ['btn-link', 'btn-request', 'btn-ftools', 'btn-qrscan', 'btn-notes', 'menu-tv', 'btn-settings', 'btn-theme', 'menu-lock']);
  for (const id of ['menu-mylink', 'menu-esign', 'menu-site', 'btn-wifi']) await expect(page.locator(`#menu-grp-share #${id}`)).toHaveCount(1);
  for (const id of ['btn-pbackup', 'btn-fsync', 'menu-lost', 'btn-record']) await expect(page.locator(`#menu-grp-devices #${id}`)).toHaveCount(1);
  for (const id of ['btn-qrmake', 'menu-ai', 'menu-speed', 'menu-check']) await expect(page.locator(`#menu-grp-tools #${id}`)).toHaveCount(1);
  // 2026-12-20: chats, calls and the vault have their own group
  for (const id of ['btn-chatsearch', 'menu-calls', 'menu-vault', 'menu-vmsg', 'btn-status']) await expect(page.locator(`#menu-grp-chats #${id}`)).toHaveCount(1);
  for (const id of ['menu-tour', 'menu-news', 'menu-invite']) await expect(page.locator(`#menu-grp-help #${id}`)).toHaveCount(1);
  // A tap opens a group (the menu stays open); another group closes the first
  await page.locator('#menu-g-help').click();
  await expect(menu).toBeVisible();
  await expect(page.locator('#menu-g-help')).toHaveAttribute('aria-expanded', 'true');
  await expect(page.locator('#menu-tour')).toBeVisible();
  await page.locator('#menu-g-share').click();
  await expect(page.locator('#menu-esign')).toBeVisible();
  await expect(page.locator('#menu-tour')).toBeHidden();
  // Arrow keys move over what is on screen only
  await page.locator('#menu-g-share').focus();
  await page.keyboard.press('ArrowDown');
  expect(await page.evaluate(() => document.activeElement.closest('#menu-grp-share') !== null)).toBe(true);
  // Closed and opened again: the groups are closed
  await page.keyboard.press('Escape');
  await expect(menu).toBeHidden();
  await page.locator('#btn-menu').click();
  await expect(page.locator('#menu-esign')).toBeHidden();
  // Search finds items inside closed groups, without the group buttons
  await page.locator('#menu-find').fill('website');
  await expect(page.locator('#menu-site')).toBeVisible();
  await expect(menu.locator('.menu-group:visible')).toHaveCount(0);
  await page.locator('#menu-find').fill('');
  await expect(page.locator('#menu-site')).toBeHidden();
  // An item in a group runs as before (and closes the menu)
  await (await inMenu(page, '#menu-check')).click();
  await expect(menu).toBeHidden();
  await expect(page.locator('#dlg-check')).toBeVisible();
  expect(a.errors).toEqual([]);
});

test('⋯ menu on a phone fits the screen without scrolling until a group is opened', async ({ browser }) => {
  const a = await openDevice(browser, 'Menu Phone', { userAgent: PHONE_UA, touch: true });
  devices.push(a);
  const { page } = a;
  await page.setViewportSize({ width: 390, height: 664 });
  await page.locator('#btn-menu').click();
  const fits = () => page.evaluate(() => { const m = document.getElementById('menu'); return m.scrollHeight <= m.clientHeight + 1; });
  expect(await fits()).toBe(true);
  // Phone-only items go to their group
  await expect(page.locator('#menu-grp-share #btn-bump')).toHaveCount(1);
  // The opened group is scrolled into view
  await page.locator('#menu-g-help').click();
  await expect(page.locator('#menu-tour')).toBeInViewport();
  expect(a.errors).toEqual([]);
});

test('⋯ menu groups are translated', async ({ browser }) => {
  const a = await openDevice(browser, 'Menu Arabic', { storage: { 'omnibeam-lang': 'ar' } });
  devices.push(a);
  await a.page.locator('#btn-menu').click();
  await expect(a.page.locator('#menu .menu-group')).toHaveText(['طرق أخرى للمشاركة', 'الدردشات والمكالمات', 'الهاتف والكمبيوتر', 'أدوات', 'مساعدة']);
  expect(a.errors).toEqual([]);
});
