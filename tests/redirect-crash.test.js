// Crash check and the language redirect (report.js v9, 2026-11-28): a first visit from Italy goes from / to /it/ as
// soon as Cloudflare says where it is, often before the English page finished loading. Safari sends no 'pagehide'
// for a page that goes elsewhere before its 'load' event, so the Italian page found the English page's last note
// "on screen, never closed" and reported a tab crash ("Tab crashed: no transfer running · Safari 27 on iOS · v119").
// A page that never finished loading is no longer counted; a loaded page that stops without closing still is.
// Chromium sends 'pagehide' there, so the tests put the last note of the earlier page back in the tab themselves, the
// way Safari leaves it. /api/report is answered by the test (nothing reaches the server's error log).
const { test, expect } = require('@playwright/test');

const IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1';
const alive = (page) => page.evaluate(() => sessionStorage.getItem('omnibeam-alive'));

async function iphone(browser) {
  const context = await browser.newContext({ userAgent: IPHONE, viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
  await context.addInitScript(() => {
    localStorage.setItem('omnibeam-lang', 'en');
    // The earlier page's last note, as Safari leaves it when that page stops without 'pagehide'
    const n = sessionStorage.getItem('t-left');
    if (n) { sessionStorage.removeItem('t-left'); sessionStorage.setItem('omnibeam-alive', JSON.stringify(Object.assign(JSON.parse(n), { seen: Date.now() }))); }
  });
  await context.route(/^https?:\/\/(?!localhost[:/])/, (r) => r.abort());
  const reports = [];
  await context.route('**/api/report', (r) => { reports.push(JSON.parse(r.request().postData() || '{}')); r.fulfill({ status: 204 }); });
  const page = await context.newPage();
  return { context, page, crashes: () => reports.filter((r) => r.k === 'crash').length };
}
// The page is loaded again in the same tab with `note` as the last thing the earlier page wrote
async function again(page, note) {
  await page.evaluate((n) => sessionStorage.setItem('t-left', n), note);
  await page.reload();
  await expect.poll(() => alive(page).then((n) => n && JSON.parse(n).ld)).toBe(true);
  await page.waitForTimeout(2500); // the crash check asks the earlier page on a BroadcastChannel for 1.5 s
}

test('iPhone: a page that went elsewhere before it finished loading (the language move) is not a crash', async ({ browser }) => {
  const { context, page, crashes } = await iphone(browser);
  try {
    // The page's last script comes late (a slow phone network): the note written while it is still loading
    let hold = true;
    await context.route('**/share.js*', async (r) => { while (hold) await new Promise((ok) => setTimeout(ok, 100)); r.continue().catch(() => {}); });
    await page.goto('/?reports=on', { waitUntil: 'commit' });
    await expect.poll(() => alive(page)).toBeTruthy();
    const note = await alive(page);
    expect(await page.evaluate(() => document.readyState)).not.toBe('complete');
    expect(JSON.parse(note)).toMatchObject({ state: 'visible', ld: false });
    hold = false;
    await page.waitForLoadState('load');
    await again(page, note);
    expect(crashes()).toBe(0);
  } finally { await context.close(); }
});

test('iPhone: a loaded page that stops without closing is still reported as a crash', async ({ browser }) => {
  const { context, page, crashes } = await iphone(browser);
  try {
    await page.goto('/?reports=on');
    await expect.poll(() => alive(page).then((n) => n && JSON.parse(n).ld)).toBe(true);
    const note = await alive(page);
    expect(JSON.parse(note).state).toBe('visible');
    await again(page, note);
    expect(crashes()).toBe(1);
  } finally { await context.close(); }
});

// 2026-11-29: a tab still on v120 reloaded itself to the new version (the server's "hello" after a deploy) right after
// the ⋯ menu was tapped, and the new page reported the old one as crashed. app.js says it is leaving before it reloads.
test('iPhone: a page that reloads itself for a new version of the site is not a crash', async ({ browser }) => {
  const { context, page, crashes } = await iphone(browser);
  try {
    await page.goto('/?reports=on');
    await expect.poll(() => alive(page).then((n) => n && JSON.parse(n).ld)).toBe(true);
    await page.locator('#btn-menu').click();
    await page.evaluate(() => window.omniLeaving());
    const note = await alive(page);
    expect(JSON.parse(note).state).toBe('closed');
    await again(page, note);
    expect(crashes()).toBe(0);
  } finally { await context.close(); }
});
