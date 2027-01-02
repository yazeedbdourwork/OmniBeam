// In-app browser errors (2026-12-06: "Can't find variable: zaloJSV2" at /:1 from Zalo on an iPhone): code that an
// app's built-in browser runs in the page is not ours. report.js (v12) doesn't send it and the server drops it from
// older copies, while real script errors in our files still reach /stats.
const { test, expect } = require('@playwright/test');
const { openDevice } = require('./helpers');

test('errors from in-app browser scripts are skipped, ours are still reported', async ({ browser }) => {
  const reports = [];
  const d = await openDevice(browser, 'Zalo Phone', {
    path: '/?reports=on', // (report.js stays off for headless browsers unless asked)
    setup: async (context) => {
      await context.route(/\/api\/report/, (route) => { reports.push(JSON.parse(route.request().postData() || '{}')); route.fulfill({ status: 204, body: '' }); });
    },
  });
  await d.page.evaluate(() => {
    const fire = (message, file, lineno) => dispatchEvent(new ErrorEvent('error', { message, filename: location.origin + file, lineno }));
    fire("ReferenceError: Can't find variable: zaloJSV2", '/', 1);
    fire("ReferenceError: Can't find variable: _AutofillCallbackHandler", '/app.js', 5);
    fire('TypeError: WeixinJSBridge.invoke is not a function', '/app.js', 9);
    fire("ReferenceError: Can't find variable: someAppThing", '/it/', 1);
    fire('Real error in our code', '/app.js', 42);
    const ev = new Event('unhandledrejection');
    ev.reason = new Error('zaloJSV2 is not defined');
    dispatchEvent(ev);
  });
  await expect.poll(() => reports.filter((r) => r.m === 'Real error in our code').length).toBe(1);
  await d.page.waitForTimeout(500);
  expect(reports.filter((r) => /zalo|Autofill|Weixin|someAppThing/.test(r.m || ''))).toEqual([]);
  await d.close();
});

test('the server drops in-app browser errors from older pages and keeps real ones', async ({ request }) => {
  const send = (data) => request.post('/api/report', { headers: { 'Content-Type': 'application/json', 'X-Forwarded-For': '203.0.113.77' }, data });
  expect((await send({ k: 'js', m: "ReferenceError: Can't find variable: zaloJSV2", src: '/', line: 1, v: '140' })).status()).toBe(204);
  expect((await send({ k: 'js', m: "ReferenceError: Can't find variable: fooBridge", src: '/d/', line: 1, v: '140' })).status()).toBe(204);
  expect((await send({ k: 'js', m: 'Real server-side test error 7731', src: '/app.js', line: 3, v: '140' })).status()).toBe(204);
  const s = await request.get('/api/stats', { headers: { Authorization: 'Bearer test-stats-key' } });
  const text = await s.text();
  expect(text).toContain('Real server-side test error 7731');
  expect(text).not.toContain('zaloJSV2');
  expect(text).not.toContain('fooBridge');
});

// 2026-12-30: "Unhandled: Error: Ma…" on Chrome for iOS with no file: a rejection now names the file of our code
// that made it, and one whose stack has only frames from scripts that are not this site's is skipped.
test('unhandled rejections say which of our files made them, others are skipped', async ({ browser }) => {
  const reports = [];
  const d = await openDevice(browser, 'Rejection Phone', {
    path: '/?reports=on',
    setup: async (context) => {
      await context.route(/\/api\/report/, (route) => { reports.push(JSON.parse(route.request().postData() || '{}')); route.fulfill({ status: 204, body: '' }); });
    },
  });
  await d.page.evaluate(() => {
    const reject = (reason) => { const ev = new Event('unhandledrejection'); ev.reason = reason; dispatchEvent(ev); };
    const e1 = new Error('Made by the browser 5521');
    e1.stack = 'extract@user-script:3:120\nrun@user-script:9:4';
    reject(e1);
    const e2 = new Error('Made by an add-on 5522');
    e2.stack = 'Error: Made by an add-on 5522\n    at x (chrome-extension://abc/content.js:4:10)';
    reject(e2);
    const e3 = new Error('Ours with a file 5523');
    e3.stack = 'go@' + location.origin + '/app.js?v=183:77:15\nasync*@' + location.origin + '/app.js?v=183:1:3';
    reject(e3);
    const e4 = new Error('No stack 5524');
    e4.stack = '';
    reject(e4);
  });
  await expect.poll(() => reports.filter((r) => /552[34]/.test(r.m || '')).length).toBe(2);
  await d.page.waitForTimeout(500);
  expect(reports.filter((r) => /552[12]/.test(r.m || ''))).toEqual([]);
  const ours = reports.find((r) => /5523/.test(r.m));
  expect(ours.src).toBe('/app.js?v=183');
  expect(ours.line).toBe(77);
  expect(ours.d).toMatch(/^r17 · Error · stack: go@/);
  expect(reports.find((r) => /5524/.test(r.m)).d).toBe('r17 · Error · no stack');
  await d.close();
});
