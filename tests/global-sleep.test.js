// 2026-12-14 alert "Uncaught SyntaxError: Identifier 'sleep' has already been declared · Chrome 139 Windows · /app.js:1":
// something on that visitor's page (a browser add-on or user script) had made its own global sleep() before app.js
// ran, and a top-level `const sleep` in app.js then stops the whole file from running. app.js names its helper
// obSleep, so a page-wide sleep (or wait/delay) from someone else no longer breaks OmniBeam.
const { test, expect } = require('@playwright/test');
const { openDevice } = require('./helpers');

test('a global sleep() made by another script before app.js does not stop the app', async ({ browser }) => {
  const d = await openDevice(browser, 'Sleep Laptop', {
    setup: async (context) => {
      await context.addInitScript('function sleep(ms) { return new Promise((r) => setTimeout(r, ms)); } var delay = sleep; var wait = sleep;');
    },
  });
  expect(await d.page.evaluate(() => typeof $ === 'function' && typeof peers === 'object' && typeof obSleep === 'function')).toBe(true);
  expect(d.errors).toEqual([]);
  await d.close();
});
