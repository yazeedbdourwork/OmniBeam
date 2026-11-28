// 2026-11-28: Theme "Time of day": dark from 19:00 to 7:00 on the device's clock, light the rest of the day, and it
// changes by itself while the page is open. A Light or Dark pick (Settings, or the button in the top bar) wins.
// Plus: the guide pages and their footer texts say 20 languages, not 15.
const fs = require('fs');
const path = require('path');
const { test, expect } = require('@playwright/test');
const { openDevice, menu } = require('./helpers');

let devices = [];
test.afterEach(async () => {
  for (const d of devices) await d.close();
  devices = [];
});

const at = (h, m = 0) => new Date(2026, 10, 28, h, m, 0);

test('Time of day: dark at night, light by day, switches by itself, and a Light/Dark pick wins', async ({ browser }) => {
  const d = await openDevice(browser, 'Clock PC', {
    storage: { 'omnibeam-theme': 'time' },
    setup: (context) => context.clock.install({ time: at(18, 58) }),
  });
  devices.push(d);
  const page = d.page;
  const html = page.locator('html');
  // Before app.js runs too (look.js, inside the page): light at 18:58
  await expect(html).toHaveAttribute('data-theme', 'light');
  await menu(page, 'btn-settings');
  const settings = page.locator('#dlg-settings');
  await expect(settings.locator('#theme-choice input[value="time"]')).toBeChecked();
  await expect(settings.locator('#theme-time-note')).toBeVisible();
  // 19:00 comes while the page is open: dark, and still "Time of day" in Settings
  await page.clock.fastForward('03:00');
  await expect(html).toHaveAttribute('data-theme', 'dark');
  await expect(settings.locator('#theme-choice input[value="time"]')).toBeChecked();
  // 7:00 the next morning: light again
  await page.clock.fastForward('12:00:00');
  await expect(html).toHaveAttribute('data-theme', 'light');
  // A Dark pick wins and stays dark all day
  await settings.locator('#theme-choice label', { hasText: 'Dark' }).click();
  await expect(html).toHaveAttribute('data-theme', 'dark');
  expect(await page.evaluate(() => localStorage.getItem('omnibeam-theme'))).toBe('dark');
  await page.clock.fastForward('02:00');
  await expect(html).toHaveAttribute('data-theme', 'dark');
  // Back to Time of day from Settings (it is daytime: light)
  await settings.locator('#theme-choice label', { hasText: 'Time of day' }).click();
  await expect(html).toHaveAttribute('data-theme', 'light');
  expect(await page.evaluate(() => localStorage.getItem('omnibeam-theme'))).toBe('time');
  await settings.locator('[data-close]').last().click();
  // The top bar button is a manual pick too
  await menu(page, 'btn-theme');
  await expect(html).toHaveAttribute('data-theme', 'dark');
  expect(await page.evaluate(() => localStorage.getItem('omnibeam-theme'))).toBe('dark');
  expect(d.errors).toEqual([]);
});

test('Time of day at night after a reload, and the new words in all 20 languages', async ({ browser }) => {
  const d = await openDevice(browser, 'Night PC', {
    storage: { 'omnibeam-theme': 'time' },
    setup: (context) => context.clock.install({ time: at(23, 30) }),
  });
  devices.push(d);
  await expect(d.page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await expect(d.page.locator('meta[name=theme-color]').first()).toHaveAttribute('content', '#2b2e38');
  const LANGS = require('../public/i18n.js');
  for (const code of Object.keys(LANGS).filter((c) => c !== 'en')) {
    const s = require(`../public/lang/${code}.js`).strings;
    expect(s['Time of day'], code).toBeTruthy();
    expect(s['Time of day: dark from 7 in the evening to 7 in the morning.'], code).toBeTruthy();
  }
  expect(d.errors).toEqual([]);
});

test('no guide page or page text still says 15 languages', async () => {
  const dir = path.join(__dirname, '..', 'public', 'pages');
  const old = /(?<![\d.])(15|١٥|۱۵)\s?(languages|langues|idiomas|dil|Sprachen|भाष|bahasa|язык|言語|种|개|lingue|زبان)|خمس عشرة لغة|الخمس عشرة|<td>15[,،]/;
  const files = [path.join(dir, 'ui.json')];
  for (const l of fs.readdirSync(dir)) if (fs.statSync(path.join(dir, l)).isDirectory()) for (const f of fs.readdirSync(path.join(dir, l))) files.push(path.join(dir, l, f));
  for (const f of files) expect(fs.readFileSync(f, 'utf8'), path.relative(dir, f)).not.toMatch(old);
  // The lists name all 20, the five newest too
  expect(fs.readFileSync(path.join(dir, 'fr', 'about.html'), 'utf8')).toContain('ourdou, persan, bengali, vietnamien, thaï et polonais');
  expect(fs.readFileSync(path.join(dir, 'ar', 'how-to-use.html'), 'utf8')).toContain('أو Polski');
});
