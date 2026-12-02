// "Unhandled: Error: Could not connect to device" (Safari on iPhone, 2026-12-02): when starting a direct connection
// failed early (createOffer / setLocalDescription threw), the 8-second "opened" wait was left with no one waiting
// for it, and its rejection became an unhandled error report. The send still went through the server.
const { test, expect } = require('@playwright/test');
const { openDevice, card } = require('./helpers');

let devices = [];
test.afterEach(async () => {
  for (const d of devices) await d.close();
  devices = [];
});
const open = async (browser, name, opts = {}) => { const d = await openDevice(browser, name, opts); devices.push(d); return d; };

test('a direct connection that fails at once falls back to the server with no unhandled error', async ({ browser }) => {
  const a = await open(browser, 'Fail Early', {
    setup: (context) => context.addInitScript(() => {
      RTCPeerConnection.prototype.createOffer = () => Promise.reject(new DOMException('The object is in an invalid state.', 'InvalidStateError'));
    }),
  });
  const b = await open(browser, 'Fail Other');
  await card(a.page, b.name);
  const unhandled = [];
  a.page.on('pageerror', (e) => unhandled.push(e.message));
  await a.page.evaluate(() => { window.__unhandled = []; addEventListener('unhandledrejection', (e) => window.__unhandled.push(String(e.reason && e.reason.message))); });
  await a.page.evaluate((n) => [...peers.values()].find((p) => p.info.name === n).connect(), b.name);
  expect(await a.page.evaluate((n) => [...peers.values()].find((p) => p.info.name === n).useRelay, b.name)).toBe(true);
  // Past the 8-second wait for the channel to open
  await a.page.waitForTimeout(9500);
  expect(await a.page.evaluate(() => window.__unhandled)).toEqual([]);
  expect(unhandled).toEqual([]);
});
