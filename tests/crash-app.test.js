// Crash check in the OmniBeam app for Windows and Linux (report.js v13, 2026-12-10). The app (apps/windows, Electron
// 33 = Chrome 130) keeps its page in the tray and tells it that it is always on screen, and Windows ends the app
// without 'pagehide' when it shuts down, restarts or installs an update. The next start found the last page "on
// screen, never closed" and reported "Tab crashed: no transfer running, open 398 min, found in a new tab, memory 3 MB
// of 8 GB · Chrome 130 on Windows". There the new window no longer reports the last one; in a browser it still does.
// The crash reports are answered by the test (other tests count the server's crashes); the last test sends one
// script error to the local test server (port 3999), whose /api/stats now names the app.
const { test, expect } = require('@playwright/test');

const APP_UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.6723.137 Safari/537.36 OmniBeamApp/1.3.0 Windows';
const stats = (request) => request.get('/api/stats?days=2', { headers: { Authorization: 'Bearer test-stats-key' } }).then((r) => r.json());

// A page that is killed (the renderer dies at once, no 'pagehide'), then OmniBeam opened again in a new window
async function killAndReopen(browser, userAgent) {
  const context = await browser.newContext(userAgent ? { userAgent } : {});
  await context.addInitScript(() => localStorage.setItem('omnibeam-lang', 'en'));
  await context.route(/^https?:\/\/(?!localhost[:/])/, (r) => r.abort());
  const crashes = [];
  await context.route('**/api/report', (r) => { const n = JSON.parse(r.request().postData() || '{}'); if (n.k === 'crash') crashes.push(n); r.fulfill({ status: 204 }); });
  const a = await context.newPage();
  await a.goto('/?reports=on');
  await expect.poll(() => a.evaluate(() => JSON.parse(sessionStorage.getItem('omnibeam-alive') || 'null')?.ld)).toBe(true);
  const cdp = await context.newCDPSession(a);
  cdp.send('Page.crash').catch(() => {});
  await new Promise((r) => setTimeout(r, 1000));
  const b = await context.newPage();
  await b.goto('/?reports=on');
  await b.waitForTimeout(3000); // the check asks the earlier page on a BroadcastChannel for 1.5 s
  return { context, b, crashes };
}

test('Windows app: a window that ended without closing is not reported from the next start; a browser tab still is', async ({ browser }) => {
  const app = await killAndReopen(browser, APP_UA);
  try {
    expect(app.crashes.length).toBe(0);
    // Nothing is left behind for later windows either
    expect(await app.b.evaluate(() => localStorage.getItem('omnibeam-alive-tabs'))).toBeNull();
  } finally { await app.context.close(); }

  // The same in a browser: still a crash, found in the new tab
  const tab = await killAndReopen(browser);
  try {
    await expect.poll(() => tab.crashes.length, { timeout: 15000 }).toBe(1);
    expect(tab.crashes[0].d).toMatch(/^found in a new tab/);
  } finally { await tab.context.close(); }
});

test('problem reports from the OmniBeam app say so instead of looking like an old browser', async ({ request }) => {
  const res = await request.post('/api/report', {
    headers: { 'Content-Type': 'application/json', 'User-Agent': APP_UA, 'X-Forwarded-For': '203.0.113.77' },
    data: { k: 'js', m: 'TypeError: crash-app test', src: '/app.js', line: 5 },
  });
  expect(res.status()).toBe(204);
  const e = (await stats(request)).errors.find((x) => x.m === 'TypeError: crash-app test');
  expect(e).toMatchObject({ os: 'Windows', browser: 'OmniBeam app 1.3.0 (Chrome 130)' });
});
