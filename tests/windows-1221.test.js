// 2026-12-21 tidy: the Notes window closes from a Close button at the bottom (like every other window), and the
// Connection check fits a 720 px tall screen; on a phone its list scrolls while its buttons stay in view.
const { test, expect } = require('@playwright/test');

async function open(browser, viewport) {
  const context = await browser.newContext({ viewport });
  await context.addInitScript(() => {
    for (const [k, v] of [['omnibeam-name', 'Tidy'], ['omnibeam-lang', 'en'], ['omnibeam-tour', 'done'], ['omnibeam-news', '9999'], ['omnibeam-rights', '1']]) localStorage.setItem(k, v);
  });
  await context.route(/^https?:\/\/(?!localhost[:/])/, (route) => route.abort());
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('/');
  await page.waitForFunction(() => typeof loadNotes === 'function');
  return { page, context, errors };
}

test('Notes: no × at the top, Close at the bottom closes it', async ({ browser }) => {
  const { page, context, errors } = await open(browser, { width: 1280, height: 720 });
  await page.evaluate(() => document.getElementById('btn-notes').click());
  const dlg = page.locator('#dlg-notes');
  await expect(dlg).toBeVisible();
  await expect(dlg.locator('.nt-head [data-act=close]')).toHaveCount(0);
  const close = dlg.locator('.nt-bar [data-act=close]');
  await expect(close).toHaveText('Close');
  const box = await close.boundingBox();
  const d = await dlg.boundingBox();
  expect(box.y + box.height).toBeGreaterThan(d.y + d.height - 70);
  await close.click();
  await expect(dlg).toBeHidden();
  expect(errors).toEqual([]);
  await context.close();
});

for (const viewport of [{ width: 1280, height: 720 }, { width: 390, height: 700 }]) {
  test(`Connection check: buttons in view at ${viewport.width}x${viewport.height}`, async ({ browser }) => {
    const { page, context, errors } = await open(browser, viewport);
    await page.evaluate(() => document.getElementById('menu-check').click());
    const dlg = page.locator('#dlg-check');
    await expect(dlg.locator('.check-list li').first()).not.toHaveClass(/check-run/, { timeout: 20000 });
    await page.waitForTimeout(500);
    const r = await page.evaluate(() => {
      const d = document.getElementById('dlg-check');
      d.scrollTop = 0;
      const b = d.querySelector('.row [data-act=close]').getBoundingClientRect();
      const top = d.querySelector('.h3').getBoundingClientRect();
      return { bottom: b.bottom, vh: innerHeight, top: top.top, dlgBottom: d.getBoundingClientRect().bottom };
    });
    // The buttons stay at the bottom of the window (sticky) and the window inside the screen, with the title in
    // view. How long the list is depends on the network (mDNS, UDP, TURN rows and tips differ between this
    // computer and the GitHub runner), so a long list may scroll under the buttons: that is fine.
    expect(r.bottom).toBeLessThanOrEqual(r.vh);
    expect(r.dlgBottom).toBeLessThanOrEqual(r.vh);
    expect(r.top).toBeGreaterThanOrEqual(0);
    await dlg.locator('[data-act=close]').click();
    await expect(dlg).toBeHidden();
    expect(errors).toEqual([]);
    await context.close();
  });
}
