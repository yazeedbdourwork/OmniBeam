// The Android and Windows apps (apps/, 2026-12-02): they keep this page running in the background, so the site has
// download buttons for them, short /download/ addresses, and behaves a little differently inside them (IN_APP).
// The Android app's page script (apps/android/.../assets/omnibeam-app.js) is tried here against a fake app.
const fs = require('fs');
const path = require('path');
const { test, expect } = require('@playwright/test');
const { openDevice } = require('./helpers');

const ROOT = path.join(__dirname, '..');
const SHIM = fs.readFileSync(path.join(ROOT, 'apps/android/app/src/main/assets/omnibeam-app.js'), 'utf8');
const ANDROID_APP_UA = 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36 OmniBeamApp/1.1.0';

let devices = [];
test.afterEach(async () => {
  for (const d of devices) await d.close();
  devices = [];
});
const open = async (browser, name, opts = {}) => { const d = await openDevice(browser, name, opts); devices.push(d); return d; };

test('the /download/ addresses point at the apps-latest release and are never cached', async ({ request }) => {
  for (const [p, file] of [['/download/android', 'OmniBeam.apk'], ['/download/windows', 'OmniBeam-Setup.exe'], ['/download/version.json', 'version.json']]) {
    const res = await request.get(p, { maxRedirects: 0 });
    expect(res.status(), p).toBe(302);
    expect(res.headers().location).toBe(`https://github.com/yazeedbdourwork/OmniBeam/releases/download/apps-latest/${file}`);
    expect(res.headers()['cache-control']).toBe('no-store');
  }
});

test('Settings, Apps offers both apps in a browser; the footer link opens it on a computer', async ({ browser }) => {
  const a = await open(browser, 'Apps PC');
  await a.page.locator('#footer-android').click();
  const dlg = a.page.locator('#dlg-settings');
  await expect(dlg).toBeVisible();
  await expect(a.page.locator('#set-pane-apps')).toBeVisible();
  await expect(a.page.locator('#apps-android a[href="/download/android"]')).toHaveText('Download for Android (APK)');
  await expect(a.page.locator('#apps-windows a[href="/download/windows"]')).toHaveText('Download for Windows');
  expect(await a.page.evaluate(() => IN_APP)).toBe(false);
  expect(a.errors).toEqual([]);
});

test('inside the Android app: no download for itself, hidden is not away, files are saved and shares arrive through the app', async ({ browser }) => {
  const a = await open(browser, 'Apps Android', {
    userAgent: ANDROID_APP_UA,
    touch: true,
    setup: async (context) => {
      // A fake Android app: records what the page asks and answers like Bridge.java
      await context.addInitScript(() => {
        window.__sent = [];
        window.OmniBeamNative = {
          postMessage(s) {
            const m = JSON.parse(s);
            window.__sent.push(m);
            const answer = (o) => setTimeout(() => window.OmniBeamNative.onmessage({ data: JSON.stringify(o) }), 5);
            if (m.t === 'save-chunk') answer({ t: 'ack', id: m.id, ok: true });
            if (m.t === 'save-end') answer({ t: 'saved', id: m.id, ok: true });
          },
        };
      });
      await context.addInitScript(SHIM);
    },
  });
  const { page } = a;
  expect(await page.evaluate(() => IN_APP)).toBe(true);
  expect(await page.evaluate(() => window.OmniBeamApp.platform)).toBe('android');
  await expect(page.locator('#footer-android')).toBeHidden();
  await page.evaluate(() => $('#btn-settings').onclick()); // (on a phone it's in the bottom bar)
  await page.locator('#set-tab-apps').click();
  await expect(page.locator('#apps-android')).toBeHidden();
  await expect(page.locator('#apps-windows')).toBeVisible();
  await page.keyboard.press('Escape');
  // A phone page that is hidden in the app keeps running: not "screen off"
  expect(await page.evaluate(() => screenWasOff())).toBe(false);

  // Saving a file the page made (as when files arrive): to the app in pieces, each after the one before was written
  const size = 2 * 1024 * 1024 + 123;
  await page.evaluate((n) => {
    const bytes = new Uint8Array(n);
    for (let i = 0; i < n; i++) bytes[i] = i % 251;
    downloadBlob({ name: 'big.bin', blob: new Blob([bytes], { type: 'application/octet-stream' }) });
  }, size);
  await expect.poll(() => page.evaluate(() => window.__sent.some((m) => m.t === 'save-end')), { timeout: 15000 }).toBe(true);
  const saved = await page.evaluate(() => {
    const msgs = window.__sent.filter((m) => /^save-/.test(m.t));
    const bin = msgs.filter((m) => m.t === 'save-chunk').map((m) => atob(m.b64)).join('');
    let ok = true;
    for (let i = 0; i < bin.length; i++) if (bin.charCodeAt(i) !== i % 251) { ok = false; break; }
    return { first: msgs[0], chunks: msgs.filter((m) => m.t === 'save-chunk').length, length: bin.length, ok, last: msgs[msgs.length - 1].t };
  });
  expect(saved.first).toMatchObject({ t: 'save-start', name: 'big.bin', mime: 'application/octet-stream', size });
  expect(saved.chunks).toBe(3);
  expect(saved.length).toBe(size);
  expect(saved.ok).toBe(true);
  expect(saved.last).toBe('save-end');

  // A notification becomes the app's own; tapping it runs the page's click
  const note = await page.evaluate(() => {
    const n = new Notification('Hello', { body: 'From a test' });
    window.__clicked = false;
    n.onclick = () => { window.__clicked = true; };
    window.__omnibeamNotifClick(n._id);
    return { perm: Notification.permission, sent: window.__sent.find((m) => m.t === 'notify'), clicked: window.__clicked };
  });
  expect(note.perm).toBe('granted');
  expect(note.sent).toMatchObject({ t: 'notify', title: 'Hello', body: 'From a test' });
  expect(note.clicked).toBe(true);

  // Keeping the screen on during a transfer: WebView has no navigator.wakeLock, the app does it
  const screen = await page.evaluate(async () => {
    const lock = await navigator.wakeLock.request('screen');
    const on = window.__sent.filter((m) => m.t === 'screen').map((m) => m.on);
    await lock.release();
    return { on, after: window.__sent.filter((m) => m.t === 'screen').map((m) => m.on), released: lock.released };
  });
  expect(screen.on).toEqual([true]);
  expect(screen.after).toEqual([true, false]);
  expect(screen.released).toBe(true);

  // Files shared to the app from another app's Share menu: the banner says to tap a device
  await page.evaluate(() => {
    const send = (o) => window.OmniBeamNative.onmessage({ data: JSON.stringify(o) });
    send({ t: 'share-begin', n: 1, text: '' });
    send({ t: 'share-file', i: 0, name: 'photo.jpg', mime: 'image/jpeg' });
    send({ t: 'share-chunk', i: 0, b64: btoa('abc') });
    send({ t: 'share-end' });
  });
  await expect(page.locator('#share-banner')).toBeVisible();
  await expect(page.locator('#share-banner span')).toHaveText('Tap a device to send 1 shared file(s)');
  expect(await page.evaluate(() => window.__sent.filter((m) => m.t === 'share-ack').length)).toBe(1);
  expect(a.errors).toEqual([]);
});

test('the new words are in all 20 languages', () => {
  const keys = JSON.parse(fs.readFileSync(path.join(__dirname, 'apps.keys.json'), 'utf8'));
  const html = fs.readFileSync(path.join(ROOT, 'public', 'index.html'), 'utf8').replace(/\s+/g, ' ');
  for (const k of keys) expect(html.includes(k), `used: ${k}`).toBe(true);
  const LANGS = Object.keys(require('../public/i18n.js')).filter((c) => c !== 'en');
  expect(LANGS).toHaveLength(19);
  for (const code of LANGS) {
    const pack = require(`../public/lang/${code}.js`);
    for (const k of keys) expect(pack.strings[k], `${code}: ${k}`).toBeTruthy();
  }
});

test('the apps share one version, and the Android app keeps the id that assetlinks.json names', () => {
  const v = JSON.parse(fs.readFileSync(path.join(ROOT, 'apps', 'version.json'), 'utf8'));
  expect(v.version).toMatch(/^\d+\.\d+\.\d+$/);
  expect(Number.isInteger(v.androidVersionCode) && v.androidVersionCode >= 2).toBe(true);
  expect(require('../apps/windows/package.json').version).toBe(v.version);
  const gradle = fs.readFileSync(path.join(ROOT, 'apps/android/app/build.gradle'), 'utf8');
  const links = JSON.parse(fs.readFileSync(path.join(ROOT, 'public/.well-known/assetlinks.json'), 'utf8'));
  expect(gradle).toContain(`applicationId '${links[0].target.package_name}'`);
});
