// Language and flag by the visitor's country (2026-11-28): the site stays in English and asks once, in the visitor's
// language, whether to switch ("Vuoi vedere OmniBeam in italiano?"). The language comes from a browser set to one of
// ours, else from the country (Cloudflare's /cdn-cgi/trace). The visitor's own choice wins, search engines and test
// tools are never asked, and the flag shows beside the language menu.
const { test, expect } = require('@playwright/test');
const { openDevice } = require('./helpers');

let devices = [];
test.afterEach(async () => {
  for (const d of devices) await d.close().catch(() => {});
  devices = [];
});

// A real visitor (not a test tool) in country `cc`; counts the country lookups
function visitor(cc, asked, fresh = true) {
  return async (context) => {
    await context.addInitScript((fresh) => {
      Object.defineProperty(Navigator.prototype, 'webdriver', { get: () => false });
      // A first visit: no language chosen yet (the tests' helper sets English); later loads keep what was picked
      if (fresh && window === top && !sessionStorage.getItem('t-fresh')) { sessionStorage.setItem('t-fresh', '1'); localStorage.removeItem('omnibeam-lang'); }
    }, fresh);
    await context.route('**/cdn-cgi/trace', (route) => {
      asked.n++;
      route.fulfill({ status: 200, contentType: 'text/plain', body: `fl=1\nh=omnibeam.site\nip=203.0.113.9\nloc=${cc}\ntls=TLSv1.3\n` });
    });
  };
}

test('first visit from Jordan stays English and asks in Arabic; Arabic is then kept', async ({ browser }) => {
  const asked = { n: 0 };
  const a = await openDevice(browser, 'JO Visitor', { setup: visitor('JO', asked) });
  devices.push(a);
  const page = a.page;
  const card = page.locator('#lang-offer');
  await expect(card).toBeVisible();
  await expect(page).toHaveURL(/:\d+\/$/);
  await expect(page.locator('html')).toHaveAttribute('lang', 'en');
  await expect(card).toHaveAttribute('dir', 'rtl');
  await expect(card.locator('p')).toHaveText('هل تريد استخدام OmniBeam باللغة العربية؟');
  await expect(card.locator('p img')).toHaveAttribute('src', '/flags/jo.svg');
  await expect(page.locator('#lang-flag img')).toHaveAttribute('src', '/flags/jo.svg');
  await expect.poll(() => page.locator('#lang-flag img').evaluate((i) => i.complete && i.naturalWidth > 0)).toBe(true);
  expect(asked.n).toBe(1);
  await card.locator('[data-lang=ar]').click();
  await expect(page).toHaveURL(/\/ar\/$/);
  await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
  await expect(page.locator('#lang-offer')).toHaveCount(0);
  await page.waitForLoadState('load');
  await page.goto('/');
  await expect(page).toHaveURL(/\/ar\/$/);
  expect(a.errors).toEqual([]);
});

test('"English" is remembered: no question on the next visit', async ({ browser }) => {
  const asked = { n: 0 };
  const a = await openDevice(browser, 'IT Visitor', { setup: visitor('IT', asked) });
  devices.push(a);
  const page = a.page;
  await expect(page.locator('#lang-offer p')).toHaveText('Vuoi vedere OmniBeam in italiano?');
  await page.locator('#lang-offer [data-lang=en]').click();
  await expect(page.locator('#lang-offer')).toHaveCount(0);
  expect(await page.evaluate(() => localStorage.getItem('omnibeam-lang'))).toBe('en');
  await page.reload();
  await expect(page.locator('#lang-flag img')).toHaveAttribute('src', '/flags/it.svg');
  await page.waitForTimeout(800);
  await expect(page.locator('#lang-offer')).toHaveCount(0);
  await expect(page.locator('html')).toHaveAttribute('lang', 'en');
  expect(a.errors).toEqual([]);
});

test('× hides the question for this visit only', async ({ browser }) => {
  const asked = { n: 0 };
  const a = await openDevice(browser, 'IN Visitor', { setup: visitor('IN', asked) });
  devices.push(a);
  const page = a.page;
  await expect(page.locator('#lang-offer [data-lang=hi]')).toHaveText('हिन्दी');
  await page.locator('#lang-offer .lang-offer-x').click();
  await expect(page.locator('#lang-offer')).toHaveCount(0);
  // Nothing chosen: only this visit is quiet
  expect(await page.evaluate(() => [localStorage.getItem('omnibeam-lang'), sessionStorage.getItem('omnibeam-lang-offer')])).toEqual([null, '1']);
  await page.reload();
  await expect(page.locator('#lang-flag img')).toHaveAttribute('src', '/flags/in.svg');
  await page.waitForTimeout(800);
  await expect(page.locator('#lang-offer')).toHaveCount(0);
  expect(a.errors).toEqual([]);
});

test('a chosen language wins over the country: no question', async ({ browser }) => {
  const asked = { n: 0 };
  const a = await openDevice(browser, 'Chosen EN', { storage: { 'omnibeam-lang': 'en' }, setup: visitor('FR', asked, false) });
  devices.push(a);
  await expect(a.page.locator('#lang-flag img')).toHaveAttribute('src', '/flags/fr.svg');
  await a.page.waitForTimeout(500);
  await expect(a.page.locator('#lang-offer')).toHaveCount(0);
  await expect(a.page).toHaveURL(/:\d+\/$/);
  expect(a.errors).toEqual([]);
});

test('a browser set to another language is asked about that language', async ({ browser }) => {
  const asked = { n: 0 };
  const a = await openDevice(browser, 'German Browser', {
    setup: async (context) => {
      await visitor('JP', asked)(context);
      await context.addInitScript(() => Object.defineProperty(Navigator.prototype, 'languages', { get: () => ['de-DE', 'en'] }));
    },
  });
  devices.push(a);
  await expect(a.page.locator('#lang-offer p')).toHaveText('OmniBeam auf Deutsch anzeigen?');
  await expect(a.page.locator('#lang-offer p img')).toHaveCount(0);
  await expect(a.page).toHaveURL(/:\d+\/$/);
  await expect(a.page.locator('#lang-flag')).toHaveAttribute('title', 'Japan');
  expect(a.errors).toEqual([]);
});

test('a country without its own language: English, its flag, no question', async ({ browser }) => {
  const asked = { n: 0 };
  const a = await openDevice(browser, 'US Visitor', { setup: visitor('US', asked) });
  devices.push(a);
  await expect(a.page.locator('#lang-flag img')).toHaveAttribute('src', '/flags/us.svg');
  await a.page.waitForTimeout(500);
  await expect(a.page.locator('#lang-offer')).toHaveCount(0);
  await expect(a.page).toHaveURL(/:\d+\/$/);
  expect(a.errors).toEqual([]);
});

test('test tools and search engines are not asked and do not look up the country', async ({ browser }) => {
  const asked = { n: 0 };
  const a = await openDevice(browser, 'Robot', {
    storage: { 'omnibeam-lang': null },
    setup: (context) => context.route('**/cdn-cgi/trace', (route) => { asked.n++; route.fulfill({ body: 'loc=JO\n' }); }),
  });
  devices.push(a);
  await a.page.waitForTimeout(1000);
  await expect(a.page).toHaveURL(/:\d+\/$/);
  await expect(a.page.locator('#lang-flag')).toHaveCount(0);
  await expect(a.page.locator('#lang-offer')).toHaveCount(0);
  expect(asked.n).toBe(0);
});

test('every country the language list names has a flag', async () => {
  const fs = require('fs');
  const src = fs.readFileSync(require.resolve('../public/i18n.js'), 'utf8');
  const codes = [...src.matchAll(/\b[a-z]{2}: '([A-Z]{2}(?: [A-Z]{2})*)'/g)].flatMap((m) => m[1].split(' '));
  expect(codes.length).toBeGreaterThan(80);
  for (const cc of codes) expect(fs.existsSync(require('path').join(__dirname, '..', 'public', 'flags', cc.toLowerCase() + '.svg')), cc).toBe(true);
});
