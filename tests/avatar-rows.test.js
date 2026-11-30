// The "Picture" grid in Your device (name and picture): every row of pictures shows in full. It used to be a
// scroll box of 38% of the screen that cut the last row in half on iPhones. Now the whole dialog scrolls when
// the screen is short (keyboard open) and Cancel / Save stay pinned at its bottom.
// With SHOTS=dir set, it also saves phone screenshots (for the pull request).
const { test, expect, devices } = require('@playwright/test');
const path = require('path');

const sizes = [
  ['iPhone SE', 375, 667],
  ['iPhone 13', 390, 844],
  ['iPhone 15 Pro Max', 430, 932],
];

async function open(browser, w, h, storage = {}) {
  const context = await browser.newContext({ viewport: { width: w, height: h }, isMobile: true, hasTouch: true,
    deviceScaleFactor: process.env.SHOTS ? 2 : 1, userAgent: devices['iPhone 13'].userAgent });
  await context.addInitScript((storage) => {
    localStorage.setItem('omnibeam-name', 'Test Phone');
    localStorage.setItem('omnibeam-tour', 'done');
    localStorage.setItem('omnibeam-lang', 'en');
    for (const [k, v] of Object.entries(storage)) localStorage.setItem(k, v);
  }, storage);
  await context.route(/^https?:\/\/(?!localhost[:/])/, (route) => route.abort());
  const page = await context.newPage();
  await page.goto('/');
  await page.locator('#me-rename').click();
  const dlg = page.locator('#dlg-me');
  await expect(dlg).toBeVisible();
  await page.waitForTimeout(400); // the opening animation
  return { context, page, dlg };
}

// Each picture lies wholly inside the grid, and the grid itself doesn't scroll or clip
async function rowsWhole(page) {
  return page.evaluate(() => {
    const box = document.getElementById('avatar-pick');
    const b = box.getBoundingClientRect();
    const bad = [...box.children].filter((o) => { const r = o.getBoundingClientRect(); return r.top < b.top || r.bottom > b.bottom + 0.5; }).length;
    return { bad, scrolls: box.scrollHeight > box.clientHeight + 1, count: box.children.length };
  });
}

for (const [name, w, h] of sizes) {
  test(`Picture grid shows every row in full on ${name}`, async ({ browser }) => {
    const { context, page, dlg } = await open(browser, w, h);
    // Phones: no keyboard straight away
    expect(await page.evaluate(() => document.activeElement?.id)).not.toBe('me-name-input');
    const r = await rowsWhole(page);
    expect(r.count).toBeGreaterThan(30);
    expect(r.bad).toBe(0);
    expect(r.scrolls).toBe(false);
    // Save is on screen (scrolling the dialog if needed)
    const save = dlg.locator('[data-act=save]');
    await save.scrollIntoViewIfNeeded();
    const sb = await save.boundingBox();
    expect(sb.y + sb.height).toBeLessThanOrEqual(h);
    if (process.env.SHOTS) await page.screenshot({ path: path.join(process.env.SHOTS, `avatar-${w}.png`) });

    // Keyboard open: the screen left is about half. The pictures scroll, the last row can be reached in full,
    // and Cancel / Save stay in sight at the bottom of the dialog
    await page.locator('#me-name-input').tap();
    await page.setViewportSize({ width: w, height: Math.round(h * 0.5) });
    await page.waitForTimeout(300);
    const after = await page.evaluate(() => {
      const d = document.getElementById('dlg-me');
      d.scrollTop = d.scrollHeight;
      const last = document.getElementById('avatar-pick').lastElementChild.getBoundingClientRect();
      const row = d.querySelector('.row').getBoundingClientRect();
      const dr = d.getBoundingClientRect();
      return { lastBottom: last.bottom, rowTop: row.top, rowBottom: row.bottom, dlgBottom: dr.bottom, vh: innerHeight };
    });
    expect(after.dlgBottom).toBeLessThanOrEqual(after.vh);
    expect(after.rowBottom).toBeLessThanOrEqual(after.dlgBottom + 0.5);
    expect(after.lastBottom).toBeLessThanOrEqual(after.rowTop + 0.5); // last row not under the buttons
    await page.evaluate(() => { document.getElementById('dlg-me').scrollTop = 0; });
    const row = await dlg.locator('.row').boundingBox();
    expect(row.y + row.height).toBeLessThanOrEqual(after.vh); // buttons pinned, still in sight at the top
    if (process.env.SHOTS) {
      await page.evaluate(() => { document.getElementById('dlg-me').scrollTop = 1e6; });
      await page.screenshot({ path: path.join(process.env.SHOTS, `avatar-${w}-keyboard.png`) });
    }
    await context.close();
  });
}

test('Picture grid in dark glass and Arabic keeps whole rows', async ({ browser }) => {
  for (const storage of [{ 'omnibeam-theme': 'dark', 'omnibeam-look': 'glass' }, { 'omnibeam-lang': 'ar', 'omnibeam-look': 'glass' }]) {
    const { context, page } = await open(browser, 390, 844, storage);
    const r = await rowsWhole(page);
    expect(r.bad).toBe(0);
    expect(r.scrolls).toBe(false);
    if (process.env.SHOTS) await page.screenshot({ path: path.join(process.env.SHOTS, `avatar-${storage['omnibeam-lang'] || 'dark'}.png`) });
    await context.close();
  }
});
