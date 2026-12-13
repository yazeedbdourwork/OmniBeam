// A script that doesn't load (2026-11-25: an iPhone reported "Can't find variable: $" in drop.js:1 because app.js
// never arrived): report.js reports the missing file instead of the errors that follow, and loads the page again once
const { test, expect } = require('@playwright/test');
const { openDevice } = require('./helpers');

test('app.js fails to load once: one report names it, no "$" errors, and the page loads again and works', async ({ browser }) => {
  const reports = [];
  let blocked = 0;
  let loads = 0; // times the page itself was loaded
  const d = await openDevice(browser, 'Test Phone', {
    path: '/?reports=on', // (report.js stays off for headless browsers unless asked)
    setup: async (context) => {
      await context.route(/\/api\/report/, (route) => { reports.push(JSON.parse(route.request().postData() || '{}')); route.fulfill({ status: 204, body: '' }); });
      await context.route(/\/app\.js\?v=/, (route) => (blocked++ === 0 ? route.abort() : route.fallback()));
      context.on('request', (r) => { if (r.resourceType() === 'document' && new URL(r.url()).pathname === '/') loads++; });
    },
  });
  // openDevice waited for the name: the page came back by itself, once, and app.js runs. (Only the first request
  // for app.js was blocked; the browser asks for it two or three times in all, depending on whether the script
  // tag reuses the preload, so the page loads are counted, not the requests.)
  expect(loads).toBe(2);
  expect(blocked).toBeGreaterThanOrEqual(2);
  expect(await d.page.evaluate(() => typeof $ === 'function' && typeof peers === 'object')).toBe(true);
  await expect.poll(() => reports.filter((r) => r.m === 'Script did not load: /app.js').length).toBe(1);
  expect(reports.filter((r) => /\$|find variable|not defined/.test(r.m))).toEqual([]);
  await d.close();
});

// 2026-11-30: "Script did not load: /qrcode.js" alert on Chrome Windows while the file was fine. Scripts loaded when
// needed get one more try after 2 s: a single dropped request is not reported and the start card still gets its QR
// code; only two failures in a row are reported, once, with "(tried twice)".
test('qrcode.js fails once: tried again, QR code shown, nothing reported', async ({ browser }) => {
  const reports = [];
  let asked = 0;
  const d = await openDevice(browser, 'QR Retry Laptop', {
    path: '/?reports=on',
    setup: async (context) => {
      await context.route(/\/api\/report/, (route) => { reports.push(JSON.parse(route.request().postData() || '{}')); route.fulfill({ status: 204, body: '' }); });
      await context.route(/\/qrcode\.js\?v=/, (route) => (asked++ === 0 ? route.abort() : route.fallback()));
    },
  });
  await expect(d.page.locator('#empty-qr svg')).toBeVisible({ timeout: 15000 });
  expect(asked).toBeGreaterThanOrEqual(2);
  await d.page.waitForTimeout(500);
  expect(reports.filter((r) => /qrcode/.test(r.m || ''))).toEqual([]);
  await d.close();
});

test('qrcode.js fails twice: one report saying so, and later script errors are still reported', async ({ browser }) => {
  const reports = [];
  const d = await openDevice(browser, 'QR Fail Laptop', {
    path: '/?reports=on',
    setup: async (context) => {
      await context.route(/\/api\/report/, (route) => { reports.push(JSON.parse(route.request().postData() || '{}')); route.fulfill({ status: 204, body: '' }); });
      await context.route(/\/qrcode\.js\?v=/, (route) => route.abort());
    },
  });
  await expect.poll(() => reports.filter((r) => r.m === 'Script did not load: /qrcode.js (tried twice)').length, { timeout: 15000 }).toBe(1);
  expect(reports.filter((r) => r.m === 'Script did not load: /qrcode.js')).toEqual([]);
  await d.page.evaluate(() => dispatchEvent(new ErrorEvent('error', { message: 'Test error after qrcode', filename: `${location.origin}/app.js`, lineno: 1 })));
  await expect.poll(() => reports.filter((r) => r.m === 'Test error after qrcode').length).toBe(1);
  await d.close();
});

// 2026-12-11: "Script did not load: /drop.js" in the Windows app, and Share by link was missing until the app was
// opened again. Page scripts other than app.js / get.js / i18n.js get one more try after 2 s, reported only if that fails.
test('drop.js fails once: tried again, Share by link works, nothing reported', async ({ browser }) => {
  const reports = [];
  let asked = 0;
  const d = await openDevice(browser, 'Drop Retry Laptop', {
    path: '/?reports=on',
    setup: async (context) => {
      await context.route(/\/api\/report/, (route) => { reports.push(JSON.parse(route.request().postData() || '{}')); route.fulfill({ status: 204, body: '' }); });
      await context.route(/\/drop\.js\?v=/, (route) => (asked++ === 0 ? route.abort() : route.fallback()));
    },
  });
  await expect.poll(() => d.page.evaluate(() => typeof window.OmniLink?.share), { timeout: 15000 }).toBe('function');
  expect(asked).toBeGreaterThanOrEqual(2);
  await d.page.waitForTimeout(500);
  expect(reports.filter((r) => /drop\.js/.test(r.m || ''))).toEqual([]);
  await d.close();
});

test('drop.js fails twice: one report saying so', async ({ browser }) => {
  const reports = [];
  const d = await openDevice(browser, 'Drop Fail Laptop', {
    path: '/?reports=on',
    setup: async (context) => {
      await context.route(/\/api\/report/, (route) => { reports.push(JSON.parse(route.request().postData() || '{}')); route.fulfill({ status: 204, body: '' }); });
      await context.route(/\/drop\.js\?v=/, (route) => route.abort());
    },
  });
  await expect.poll(() => reports.filter((r) => r.m === 'Script did not load: /drop.js (tried twice)').length, { timeout: 15000 }).toBe(1);
  expect(reports.filter((r) => r.m === 'Script did not load: /drop.js')).toEqual([]);
  await d.close();
});
