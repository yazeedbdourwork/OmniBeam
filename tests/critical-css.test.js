// The home page's first-paint styles (public/critical.json, made by tools/critical-css.js) and the page-size work for
// SEO checkers (seositecheckup.com, 2026-12-04: HTML under 40 KB, under 1,500 elements, nothing render-blocking)
const { test, expect } = require('@playwright/test');
const { fingerprint } = require('../tools/critical-css.js');
const critical = require('../public/critical.json');
const { inMenu } = require('./helpers');

test('critical.json is up to date with style.css and index.html', () => {
  // When this fails: run `node tools/critical-css.js` and commit public/critical.json. (The site still works with
  // a stale file: the server then puts all of style.css in the page, as before.)
  expect(critical.fp, 'run: node tools/critical-css.js').toBe(fingerprint());
});

test('home page: first-paint styles inside, the full style.css after the footer, no comments, small', async ({ request }) => {
  for (const path of ['/', '/ar/']) {
    const html = await (await request.get(path)).text();
    const style = html.match(/<style>([\s\S]*?)<\/style>/)[1];
    expect(style.length, path).toBeLessThan(45000);
    const link = html.indexOf('<link rel="stylesheet" href="/style.css?v=');
    expect(link, path).toBeGreaterThan(html.indexOf('</footer>'));
    expect(html.slice(0, html.indexOf('</head>')), path).not.toContain('rel="stylesheet"');
    expect(html, path).not.toContain('<!--');
    expect(require('zlib').gzipSync(html, { level: 4 }).length, path).toBeLessThan(42000);
    expect((html.match(/<[a-z][a-z0-9-]*[\s>/]/gi) || []).length, path).toBeLessThan(1500);
  }
});

test('home page: dialogs get the full styles, the tour and album windows load when opened', async ({ page }) => {
  await page.goto('/');
  await expect(page.locator('#me-name')).not.toHaveText('…');
  // app.js runs only after style.css: a dialog style that is not in the first-paint part is there
  expect(await page.evaluate(() => [...document.styleSheets].some((s) => s.href && s.href.includes('/style.css')))).toBe(true);
  expect(await page.locator('#dlg-tour').count()).toBe(0);
  await page.locator('#btn-menu').click();
  await (await inMenu(page, '#menu-tour')).click();
  await expect(page.locator('#dlg-tour')).toBeVisible();
  // .tour { text-align: center } is only in the full style.css
  expect(await page.locator('#dlg-tour').evaluate((d) => getComputedStyle(d).textAlign)).toBe('center');
});
