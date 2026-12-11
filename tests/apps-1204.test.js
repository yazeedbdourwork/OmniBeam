// Nine upgrades for the Android and Windows apps (2026-12-04): notification buttons in the apps, the Android
// quick-settings tiles, home-screen widget, icon shortcuts and new screenshots, the Windows taskbar list, File Explorer
// "Send with OmniBeam", files dropped on the desktop icon, taskbar progress, keyboard shortcuts, and the Microsoft Store
// package. The page's side (app.js AppBridge) is tried here against a fake Android app (its real page script,
// apps/android/.../omnibeam-app.js) and a fake Windows app (the calls apps/windows/preload.js gives); the native side
// is built by .github/workflows/apps.yml and checked here for what must match the page.
const fs = require('fs');
const path = require('path');
const { test, expect } = require('@playwright/test');
const { openDevice } = require('./helpers');

const ROOT = path.join(__dirname, '..');
const APPS = path.join(ROOT, 'apps');
const SHIM = fs.readFileSync(path.join(APPS, 'android/app/src/main/assets/omnibeam-app.js'), 'utf8');
const ANDROID_UA = 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36 OmniBeamApp/1.2.0';
const WINDOWS_UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36 OmniBeamApp/1.2.0 Windows';
const SECRET = 'ab'.repeat(32);
const PAIR_ID = SECRET.slice(0, 16);
const PAIRED = JSON.stringify([{ secret: SECRET, name: 'My PC', at: 1, seen: 1 }]);

let devices = [];
test.afterEach(async () => {
  for (const d of devices) await d.close();
  devices = [];
});
const open = async (browser, name, opts = {}) => { const d = await openDevice(browser, name, opts); devices.push(d); return d; };

// A fake Android app: records what the page asks (window.__sent) and lets the test answer like Bridge.java (__answer)
const android = (browser, storage = {}) => open(browser, 'Apps Phone', {
  userAgent: ANDROID_UA,
  touch: true,
  storage: { 'omnibeam-paired': PAIRED, ...storage },
  setup: async (context) => {
    await context.addInitScript(() => {
      window.__sent = [];
      window.OmniBeamNative = { postMessage(s) { window.__sent.push(JSON.parse(s)); } };
      window.__answer = (o) => window.OmniBeamNative.onmessage({ data: JSON.stringify(o) });
    });
    await context.addInitScript(SHIM);
  },
});
// What app.js did, recorded instead of done
const spy = (page) => page.evaluate(() => {
  window.__calls = [];
  const rec = (name) => (...args) => { window.__calls.push([name, ...args.map((a) => (a && a.info ? 'peer:' + a.info.name : a && a.secret ? 'pair:' + a.name : Array.isArray(a) ? a.length : a))]); };
  window.replyFromNotification = (...a) => { rec('reply')(...a); return true; };
  window.openChatByKey = rec('open-chat');
  window.ringDevice = rec('ring');
  window.sendToAll = (targets, files, text) => rec('send')(targets.map((x) => (x.peer ? 'peer:' + x.peer.info.name : 'pair:' + x.pair.name)).join(','), files.map((f) => f.name).join(','), text);
  Ringer.stop = rec('stop');
});

test('Android app: notifications keep their buttons, and a pressed one is done by the page', async ({ browser }) => {
  const a = await android(browser);
  const { page } = a;
  // app.js listens: the app is told it may hand over what waited (a button pressed while the page was loading)
  await expect.poll(() => page.evaluate(() => window.__sent.some((m) => m.t === 'ready'))).toBe(true);
  await spy(page);
  const sent = await page.evaluate(() => {
    notify('Message from My PC', 'hi there', { chat: 'p:abababab', always: true, actions: ['reply', 'open'] });
    return window.__sent.filter((m) => m.t === 'notify').pop();
  });
  expect(sent).toMatchObject({ title: 'Message from My PC', body: 'hi there', tag: 'p:abababab', silent: false, sticky: false });
  expect(sent.actions).toEqual([
    { action: 'reply', title: 'Reply', reply: true, placeholder: 'Type a reply…' },
    { action: 'open', title: 'Open chat', reply: false, placeholder: '' },
  ]);
  expect(JSON.parse(sent.data)).toMatchObject({ chat: 'p:abababab' });

  // Reply typed in the notification: sent from the page, nothing opens
  await page.evaluate((id) => window.__answer({ t: 'notif-act', id, act: 'reply', text: 'on my way', data: '' }), sent.id);
  // A button of a notification shown before the page started again: the app gives its data back
  await page.evaluate(() => window.__answer({ t: 'notif-act', id: 999, act: 'open', text: '', data: JSON.stringify({ chat: 'p:cdcdcdcd' }) }));
  // Stop ringing
  await page.evaluate(() => window.__answer({ t: 'notif-act', id: 998, act: 'stop', text: '', data: '' }));
  expect(await page.evaluate(() => window.__calls)).toEqual([['reply', 'p:abababab', 'on my way'], ['open-chat', 'p:cdcdcdcd', false], ['stop', null, true]]);

  // App lock on: no text out of OmniBeam, and only Open chat / Stop
  const locked = await page.evaluate(() => {
    AppLock.locked = true;
    notify('Message from My PC', 'secret', { chat: 'p:abababab', always: true, actions: ['reply', 'open'] });
    AppLock.locked = false;
    return window.__sent.filter((m) => m.t === 'notify').pop();
  });
  expect(locked.body).toBe('Open OmniBeam to see it.');
  expect(locked.actions.map((x) => x.action)).toEqual(['open']);
  expect(a.errors).toEqual([]);
});

test('Android app: the widget gets the paired devices; the widget, a tile and new screenshots send files', async ({ browser }) => {
  const a = await android(browser, { 'omnibeam-shots': PAIR_ID });
  const { page } = a;
  // The paired devices for the home-screen widget, and whether new screenshots are on (told at the start)
  await expect.poll(() => page.evaluate(() => window.__sent.filter((m) => m.t === 'devices').pop()?.list), { timeout: 10000 })
    .toEqual([{ id: PAIR_ID, name: 'My PC', online: false, kind: '' }]);
  expect(await page.evaluate(() => window.__sent.find((m) => m.t === 'shots'))).toEqual({ t: 'shots', on: true, ask: false });
  await spy(page);
  const share = (to, name) => page.evaluate(({ to, name }) => {
    window.__answer({ t: 'share-begin', n: 1, text: '', to });
    window.__answer({ t: 'share-file', i: 0, name, mime: 'image/png' });
    window.__answer({ t: 'share-chunk', i: 0, b64: btoa('png') });
    window.__answer({ t: 'share-end' });
  }, { to, name });
  // A device tapped on the widget: straight to it (it's offline: it gets them when it opens OmniBeam)
  await share(PAIR_ID, 'from-widget.png');
  // A new screenshot: to the device chosen in Settings
  await share('@shots', 'Screenshot_1.png');
  await expect.poll(() => page.evaluate(() => window.__calls)).toEqual([['send', 'pair:My PC', 'from-widget.png', ''], ['send', 'pair:My PC', 'Screenshot_1.png', '']]);
  await expect(page.locator('#share-banner')).toBeHidden();
  // The Send tile / Send files shortcut (no device): the next tapped device gets them
  await share('', 'from-tile.png');
  await expect(page.locator('#share-banner span')).toHaveText('Tap a device to send 1 shared file(s)');
  await page.locator('#share-banner button').click();

  // Screenshots turned off on this side: a screenshot that still arrives goes nowhere
  await page.evaluate(() => localStorage.removeItem('omnibeam-shots'));
  await share('@shots', 'Screenshot_2.png');
  await page.waitForTimeout(500);
  expect(await page.evaluate(() => window.__calls.length)).toBe(2);
  await expect(page.locator('#share-banner')).toBeHidden();
  expect(a.errors).toEqual([]);
});

test('Android app: Settings, Apps, New screenshots picks the device; Ring a device from the icon', async ({ browser }) => {
  const a = await android(browser);
  const { page } = a;
  await page.evaluate(() => $('#btn-settings').onclick());
  await page.locator('#set-tab-apps').click();
  await expect(page.locator('#apps-shots')).toBeVisible();
  await expect(page.locator('#apps-shots-to option')).toHaveText(['Off', 'My PC']);
  await page.locator('#apps-shots-to').selectOption(PAIR_ID);
  expect(await page.evaluate(() => localStorage.getItem('omnibeam-shots'))).toBe(PAIR_ID);
  expect(await page.evaluate(() => window.__sent.filter((m) => m.t === 'shots').pop())).toEqual({ t: 'shots', on: true, ask: true });
  await page.locator('#apps-shots-to').selectOption('');
  expect(await page.evaluate(() => window.__sent.filter((m) => m.t === 'shots').pop())).toEqual({ t: 'shots', on: false, ask: true });
  await page.keyboard.press('Escape');

  // Ring a device (app icon shortcut): with one device it rings that one; with more, the next one tapped
  await spy(page);
  await page.evaluate(() => { window.sendAllTargets = () => [{ pair: { secret: 'x'.repeat(64), name: 'My PC' } }]; });
  await page.evaluate(() => window.__answer({ t: 'action', name: 'ring' }));
  expect(await page.evaluate(() => window.__calls)).toEqual([['ring', 'pair:My PC']]);
  await page.evaluate(() => { window.sendAllTargets = () => [{ pair: { secret: 'x', name: 'A' } }, { pair: { secret: 'y', name: 'B' } }]; });
  await page.evaluate(() => window.__answer({ t: 'action', name: 'ring' }));
  await expect(page.locator('#share-banner span')).toHaveText('Tap a device to ring it');
  await page.evaluate(() => sendShared({ info: { name: 'Laptop', id: 'z' }, busy: true }));
  expect(await page.evaluate(() => window.__calls.pop())).toEqual(['ring', 'peer:Laptop']);
  await expect(page.locator('#share-banner')).toBeHidden();
  expect(a.errors).toEqual([]);
});

test('Windows app: notifications with buttons, files from File Explorer or a screenshot, taskbar progress', async ({ browser }) => {
  const a = await open(browser, 'Apps Windows', {
    userAgent: WINDOWS_UA,
    storage: { 'omnibeam-paired': PAIRED },
    setup: async (context) => {
      // Electron allows notifications for omnibeam.site (main.js permissions)
      await context.grantPermissions(['notifications']);
      await context.addInitScript(() => {
        // The headless browser in CI says 'denied' even after grantPermissions (passes locally, failed every deploy
        // since #141): say 'granted' like Electron, as the other notification tests do
        Object.defineProperty(Notification, 'permission', { configurable: true, get: () => 'granted' });
        // Like preload.js: what the page asks goes to main.js (here: recorded)
        window.__win = { sent: [], on: {} };
        window.OmniBeamApp = {
          platform: 'windows',
          show: () => window.__win.sent.push(['show']),
          notify: (o) => window.__win.sent.push(['notify', o]),
          progress: (v) => window.__win.sent.push(['progress', v]),
          onNotif: (fn) => { window.__win.on.notif = fn; },
          onAction: (fn) => { window.__win.on.action = fn; },
          onFiles: (fn) => { window.__win.on.files = fn; },
        };
      });
    },
  });
  const { page } = a;
  expect(await page.evaluate(() => Object.keys(window.__win.on).sort())).toEqual(['action', 'files', 'notif']);
  // The Windows app has no screenshots setting (Android only)
  await page.evaluate(() => $('#btn-settings').onclick());
  await page.locator('#set-tab-apps').click();
  await expect(page.locator('#apps-shots')).toBeHidden();
  await page.keyboard.press('Escape');

  const note = await page.evaluate(() => {
    notify('Received files from My PC', 'a.pdf', { chat: 'p:abababab', always: true, actions: ['save', 'open'] });
    return window.__win.sent.find((x) => x[0] === 'notify')[1];
  });
  expect(note).toMatchObject({ title: 'Received files from My PC', body: 'a.pdf', data: { chat: 'p:abababab' } });
  expect(note.actions.map((x) => x.action)).toEqual(['save', 'open']);
  // Reply on Windows opens the chat with the typing box ready (no text comes with it)
  await spy(page);
  await page.evaluate(() => window.__win.on.notif({ act: 'reply', data: { chat: 'p:abababab' }, text: '' }));
  expect(await page.evaluate(() => window.__calls)).toEqual([['open-chat', 'p:abababab', true]]);

  // Files from File Explorer, Send to, the desktop icon or a screenshot: the next tapped device gets them
  await page.evaluate(() => window.__win.on.files([
    { name: 'report.pdf', type: 'application/pdf', data: new Uint8Array([37, 80, 68, 70]) },
    { name: 'Screenshot 2026-12-04 12.00.00.png', type: 'image/png', data: new Uint8Array([137, 80, 78, 71]) },
  ], '', ''));
  await expect(page.locator('#share-banner span')).toHaveText('Tap a device to send 2 shared file(s)');
  const got = await page.evaluate(() => ({ names: shared.files.map((f) => f.name), size: shared.files[0].size, type: shared.files[1].type }));
  expect(got).toEqual({ names: ['report.pdf', 'Screenshot 2026-12-04 12.00.00.png'], size: 4, type: 'image/png' });
  // What was copied, as text
  await page.evaluate(() => window.__win.on.files([], 'copied words', ''));
  await expect(page.locator('#share-banner span')).toHaveText('Tap a device to send the shared text');

  // Taskbar progress: how far the transfers are (none: -1, not told again)
  const prog = await page.evaluate(async () => {
    const fake = { info: { id: 'fake-1', name: 'Fake' }, busy: true, prog: { total: 1000, done: 400, acked: 250 } };
    peers.set('fake-1', fake);
    const during = AppBridge.progress();
    peers.delete('fake-1');
    await new Promise((r) => setTimeout(r, 1300));
    return { during, after: AppBridge.progress(), told: window.__win.sent.filter((x) => x[0] === 'progress').map((x) => x[1]) };
  });
  expect(prog.during).toBe(0.25);
  expect(prog.after).toBe(-1);
  expect(prog.told.every((v) => v === -1 || (v >= 0 && v <= 1))).toBe(true);
  expect(a.errors).toEqual([]);
});

test('in a browser nothing changes: notifications as before, no screenshots setting', async ({ browser }) => {
  const a = await open(browser, 'Apps Browser');
  const { page } = a;
  expect(await page.evaluate(() => AppBridge.app)).toBe(null);
  await page.evaluate(() => $('#btn-settings').onclick());
  await page.locator('#set-tab-apps').click();
  await expect(page.locator('#apps-shots')).toBeHidden();
  expect(a.errors).toEqual([]);
});

test('the native apps match the page: shortcuts, tiles, widget, notification buttons, Store package', () => {
  const read = (p) => fs.readFileSync(path.join(APPS, p), 'utf8');
  const manifest = read('android/app/src/main/AndroidManifest.xml');
  const main = read('android/app/src/main/java/site/omnibeam/app/MainActivity.java');
  // Every icon shortcut opens an action MainActivity knows
  const shortcuts = read('android/app/src/main/res/xml/shortcuts.xml');
  const actions = [...shortcuts.matchAll(/android:action="([^"]+)"/g)].map((m) => m[1]);
  expect(actions).toEqual(['site.omnibeam.app.SEND_PICK', 'site.omnibeam.app.QR', 'site.omnibeam.app.RING']);
  for (const act of actions) expect(main.includes(`"${act}"`), act).toBe(true);
  for (const name of ['.NotifReceiver', '.DevicesWidget', '.OnlineTile', '.SendTile', 'android.app.shortcuts', 'BIND_QUICK_SETTINGS_TILE', 'READ_MEDIA_IMAGES']) {
    expect(manifest.includes(name), name).toBe(true);
  }
  // Each string the new parts use exists in English and Arabic
  const en = read('android/app/src/main/res/values/strings.xml');
  const ar = read('android/app/src/main/res/values-ar/strings.xml');
  const used = new Set([...(manifest + shortcuts + read('android/app/src/main/res/layout/widget_devices.xml') + read('android/app/src/main/res/xml/widget_devices_info.xml')).matchAll(/@string\/(\w+)/g)].map((m) => m[1]));
  for (const k of ['widget_hint', 'widget_empty', 'widget_off']) used.add(k);
  for (const k of used) {
    expect(en.includes(`name="${k}"`), `en ${k}`).toBe(true);
    expect(ar.includes(`name="${k}"`), `ar ${k}`).toBe(true);
  }
  // The page script answers every message the app sends it
  for (const t of ['notif-act', 'action', 'share-begin']) expect(SHIM.includes(`'${t}'`), t).toBe(true);
  const bridge = read('android/app/src/main/java/site/omnibeam/app/Bridge.java');
  for (const t of ['ready', 'devices', 'shots', 'notify']) expect(bridge.includes(`case "${t}"`), t).toBe(true);

  // Windows: the installer adds Send with OmniBeam; the taskbar list's switches are the ones main.js handles
  const pkg = JSON.parse(read('windows/package.json'));
  expect(pkg.build.nsis.include).toBe('build/installer.nsh');
  expect(pkg.build.protocols[0].schemes).toEqual(['omnibeam']);
  expect(pkg.build.appx).toMatchObject({ applicationId: 'OmniBeam', addAutoLaunchExtension: true });
  const nsh = read('windows/build/installer.nsh');
  expect(nsh).toContain('Send with OmniBeam');
  expect(nsh).toContain('--send-files');
  for (const f of ['StoreLogo.png', 'Square44x44Logo.png', 'Square150x150Logo.png', 'Wide310x150Logo.png']) expect(fs.existsSync(path.join(APPS, 'windows/build/appx', f)), f).toBe(true);
  const winMain = read('windows/main.js');
  for (const sw of ['--send', '--screenshot', '--clipboard', '--qr', '--ring', '--send-files']) expect(winMain.includes(`'${sw}'`), sw).toBe(true);
  const preload = read('windows/preload.js');
  for (const fn of ['notify', 'progress', 'onNotif', 'onAction', 'onFiles']) expect(preload.includes(`${fn}:`), fn).toBe(true);
  // One version for both, raised for this release
  const v = JSON.parse(read('version.json'));
  expect(pkg.version).toBe(v.version);
  expect(v.androidVersionCode).toBeGreaterThanOrEqual(5);
});

test('the new words are in all 20 languages', () => {
  const keys = JSON.parse(fs.readFileSync(path.join(__dirname, 'apps-1204.keys.json'), 'utf8'));
  const sources = (fs.readFileSync(path.join(ROOT, 'public', 'index.html'), 'utf8') + fs.readFileSync(path.join(ROOT, 'public', 'app.js'), 'utf8') + fs.readFileSync(path.join(ROOT, 'public', 'later-ui.js'), 'utf8')).replace(/\s+/g, ' ');
  for (const k of keys) expect(sources.includes(k), `used: ${k}`).toBe(true);
  const LANGS = Object.keys(require('../public/i18n.js')).filter((c) => c !== 'en');
  expect(LANGS).toHaveLength(19);
  for (const code of LANGS) {
    const pack = require(`../public/lang/${code}.js`);
    for (const k of keys) expect(pack.strings[k], `${code}: ${k}`).toBeTruthy();
  }
});
