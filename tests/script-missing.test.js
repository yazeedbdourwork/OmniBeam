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

// 2026-12-23: the admin Problems list had "Identifier 'sleep' has already been declared" and "$ is not defined" once
// each: one visit where app.js could not run (an add-on's global name clashed with an old copy of app.js), and then
// drop.js failed on app.js's missing $. report.js now reports only the first: the error that stopped app.js.
test('app.js stops on a SyntaxError: that error is reported once, the "$ is not defined" after it is not', async ({ browser }) => {
  const reports = [];
  const context = await browser.newContext();
  await context.route(/^https?:\/\/(?!localhost[:/])/, (route) => route.abort());
  await context.route(/\/api\/report/, (route) => { reports.push(JSON.parse(route.request().postData() || '{}')); route.fulfill({ status: 204, body: '' }); });
  // app.js can't run: a name it declares at the top is declared twice (as when an add-on had made it first)
  await context.route(/\/app\.js\?v=/, async (route) => {
    const r = await route.fetch();
    route.fulfill({ response: r, body: 'let obSleep = 1;\n' + (await r.text()) });
  });
  const page = await context.newPage();
  await page.goto('/?reports=on');
  await expect.poll(() => reports.filter((r) => /already been declared/.test(r.m || '')).length).toBe(1);
  await page.waitForTimeout(1500);
  expect(reports.filter((r) => /\$|find variable|not defined/.test(r.m || ''))).toEqual([]);
  await context.close();
});

// 2026-12-23: 18 of 107 problem reports were "WebSocket blocked, switched to HTTPS polling". A page with no network,
// or one a phone left in the background, also fails to open its WebSocket twice, and that is not a block. The page
// now switches to polling (and reports it) only when the site answers over HTTPS while the WebSocket can't connect.
// window.__wsDown: the page's WebSockets fail at once (a path the server turns away).
const wsDown = () => {
  const RealWS = window.WebSocket;
  window.WebSocket = function (url, p) { return new RealWS(window.__wsDown ? location.origin.replace(/^http/, 'ws') + '/no-server' : url, p); };
  window.WebSocket.prototype = RealWS.prototype;
  Object.assign(window.WebSocket, { CONNECTING: 0, OPEN: 1, CLOSING: 2, CLOSED: 3 });
};

test('WebSocket fails while the site is unreachable too: no "blocked" report, no switch to polling', async ({ browser }) => {
  const reports = [];
  let siteDown = false;
  const d = await openDevice(browser, 'Offline Laptop', {
    path: '/?reports=on',
    setup: async (context) => {
      await context.route(/\/api\/report/, (route) => { reports.push(JSON.parse(route.request().postData() || '{}')); route.fulfill({ status: 204, body: '' }); });
      await context.route(/\/(config\.json|poll\/)/, (route) => (siteDown ? route.abort() : route.fallback()));
      await context.addInitScript(wsDown);
    },
  });
  siteDown = true;
  await d.page.evaluate(() => { window.__wsDown = true; ws.close(); });
  await d.page.waitForTimeout(6000); // several tries
  expect(reports.filter((r) => r.k === 'socket')).toEqual([]);
  expect(await d.page.evaluate(() => usePolling || localStorage.getItem('omnibeam-transport'))).toBeFalsy();
  // The site comes back: the WebSocket connects again as before
  siteDown = false;
  await d.page.evaluate(() => { window.__wsDown = false; });
  await expect.poll(() => d.page.evaluate(() => ws.readyState === 1 && !usePolling), { timeout: 15000 }).toBe(true);
  await d.close();
});

test('WebSocket blocked while HTTPS works: reported once and switched to polling', async ({ browser }) => {
  const reports = [];
  const d = await openDevice(browser, 'Proxy Laptop', {
    path: '/?reports=on',
    setup: async (context) => {
      await context.route(/\/api\/report/, (route) => { reports.push(JSON.parse(route.request().postData() || '{}')); route.fulfill({ status: 204, body: '' }); });
      await context.addInitScript(wsDown);
    },
  });
  await d.page.evaluate(() => { window.__wsDown = true; ws.close(); });
  await expect.poll(() => reports.filter((r) => r.k === 'socket').length, { timeout: 15000 }).toBe(1);
  await expect.poll(() => d.page.evaluate(() => usePolling && ws.readyState === 1), { timeout: 15000 }).toBe(true);
  // End the polling session on the server too: closing the browser alone leaves this device listed for a while,
  // and the next test file (self-tab) would see it as another device
  await d.page.evaluate(() => { ws.onclose = null; ws.close(); });
  await d.page.waitForTimeout(500);
  await d.close();
});
