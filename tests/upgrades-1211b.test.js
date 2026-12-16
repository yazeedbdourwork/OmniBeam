// Seven upgrades of 2026-12-11 (second list, what people ask for in KDE Connect, LocalSend and Phone Link): tick
// which files to take in "Accept files?", bump two phones to pair and send (bump.js + server.js onBump), a typed
// message on a request link (put.js, request.js), and a phone used from a paired computer (phone.js + the Android
// app's PhoneCtl, ScreenCast, OmniTouch): its music, sound and Do Not Disturb, its calls (and the computer's music
// paused while it rings), and its screen, seen and used with taps. And their words in all 20 languages, and How to Use.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { test, expect } = require('@playwright/test');
const { openDevice, card, makeFile, menu, inMenu } = require('./helpers');

const ROOT = path.join(__dirname, '..');
const SHIM = fs.readFileSync(path.join(ROOT, 'apps/android/app/src/main/assets/omnibeam-app.js'), 'utf8');
const ANDROID_UA = 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36 OmniBeamApp/1.5.0';
const PHONE_UA = 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36';

let devices = [];
test.afterEach(async () => {
  for (const d of devices) await d.close();
  devices = [];
});
const open = async (browser, name, opts = {}) => { const d = await openDevice(browser, name, opts); devices.push(d); return d; };
const pairing = (secret, name) => ({ secret, name, at: Date.now(), seen: Date.now(), auto: false, trusted: false });
const newSecret = () => crypto.randomBytes(32).toString('hex');
async function more(page, name) {
  await card(page, name);
  await page.evaluate((n) => openActions([...peers.values()].find((p) => p.info.name === n)), name);
  const dlg = page.locator('#dlg-actions');
  await expect(dlg).toBeVisible();
  return dlg;
}
// The Android app (a fake of its native side): what the page asks of PhoneCtl is kept in window.__sent and answered
// like the phone would
const androidApp = (context) => Promise.all([
  context.addInitScript(() => {
    window.__sent = [];
    window.__state = { access: true, music: { title: 'Blue Song', artist: 'The Band', playing: true, app: 'Spotify' }, ring: 'normal', dnd: false, vol: 40, screen: true, touch: true };
    window.__answer = (o) => window.OmniBeamNative.onmessage({ data: JSON.stringify(o) });
    window.OmniBeamNative = {
      postMessage(x) {
        const m = JSON.parse(x);
        window.__sent.push(m);
        if (m.t !== 'phone') return;
        const c = m.cmd || {};
        if (c.a === 'ring') window.__state.ring = c.k;
        if (c.a === 'dnd') window.__state.dnd = !!c.on;
        setTimeout(() => window.__answer({ t: 'phone-res', id: m.id, res: c.a === 'state' ? window.__state : { ok: true } }), 0);
      },
    };
  }),
  context.addInitScript(SHIM),
]);
const phoneCmds = (page, a) => page.evaluate((a) => window.__sent.filter((m) => m.t === 'phone' && (!a || m.cmd.a === a)).map((m) => m.cmd), a);

test('Accept files?: tick which files to take, and only those come', async ({ browser }) => {
  const a = await open(browser, 'Pick Laptop');
  const b = await open(browser, 'Pick Phone');
  const target = await card(a.page, 'Pick Phone');
  const chooser = a.page.waitForEvent('filechooser');
  await target.hover();
  await target.locator('[data-act=files]').click();
  await (await chooser).setFiles([makeFile('one.bin', 1000), makeFile('two.bin', 2000), makeFile('three.bin', 3000)]);
  const ask = b.page.locator('#dlg-request');
  await expect(ask).toBeVisible();
  const boxes = ask.locator('.req-pick');
  await expect(boxes).toHaveCount(3);
  await expect(ask.locator('.req-pick-total')).toContainText('3 files in total');
  // None ticked: Accept can't be pressed
  for (let i = 0; i < 3; i++) await boxes.nth(i).uncheck();
  await expect(ask.locator('[data-act=accept]')).toBeDisabled();
  await expect(ask.locator('[data-act=accept]')).toHaveAttribute('title', 'Pick at least one file');
  await boxes.nth(0).check();
  await boxes.nth(2).check();
  await expect(ask.locator('.req-pick-total')).toContainText('2 of 3 files picked');
  await expect(ask.locator('[data-act=accept]')).toBeEnabled();
  await ask.locator('[data-act=accept]').click();
  const got = b.page.locator('#dlg-received');
  await expect(got).toBeVisible({ timeout: 30000 });
  await expect.poll(() => b.page.evaluate(() => History.items.map((f) => f.name).sort())).toEqual(['one.bin', 'three.bin']);
  expect(a.errors).toEqual([]);
  expect(b.errors).toEqual([]);
});

test('bump phones: two knocks at the same moment pair them, and the picked files go', async ({ browser }) => {
  // (Chrome asks for the motion sensor like Safari does now: allowed here as a phone allows it)
  const sensors = (context) => context.grantPermissions(['accelerometer', 'gyroscope']);
  const a = await open(browser, 'Bump Phone A', { userAgent: PHONE_UA, touch: true, setup: sensors });
  const b = await open(browser, 'Bump Phone B', { userAgent: PHONE_UA, touch: true, setup: sensors });
  await card(a.page, 'Bump Phone B');
  // In the ⋯ menu on phones
  await a.page.locator('#btn-menu').click();
  await expect(await inMenu(a.page, '#menu #btn-bump')).toBeVisible();
  await a.page.locator('#menu #btn-bump').click();
  await expect(a.page.locator('#dlg-bump .bump-state')).toHaveText('Ready. Bump the phones together.', { timeout: 15000 });
  await a.page.evaluate(() => window.Bump.open([new File(['bumped bytes'], 'bump.txt', { type: 'text/plain' })]));
  await expect(a.page.locator('#dlg-bump .bump-files')).toHaveText('After the bump: bump.txt go to the other phone.');
  await b.page.evaluate(async () => { await window.loadBump(); await window.Bump.open(); });
  await expect(b.page.locator('#dlg-bump .bump-state')).toHaveText('Ready. Bump the phones together.');
  // The knock (the motion sensor), on both
  await a.page.evaluate(() => window.Bump.hit());
  await b.page.evaluate(() => window.Bump.hit());
  await expect(a.page.locator('#dlg-bump .bump-state')).toHaveText('Bumped with Bump Phone B. Pair with it?');
  await expect(b.page.locator('#dlg-bump .bump-state')).toHaveText('Bumped with Bump Phone A. Pair with it?');
  await expect(a.page.locator('#dlg-bump [data-act=yes]')).toHaveText('Pair and send');
  await b.page.locator('#dlg-bump [data-act=yes]').click();
  await a.page.locator('#dlg-bump [data-act=yes]').click();
  await expect(b.page.locator('#dlg-bump .bump-state')).toHaveText('Paired with Bump Phone A. Tap its card to send files.', { timeout: 30000 });
  // The files picked before the bump: Phone B still asks to accept them
  const ask = b.page.locator('#dlg-request');
  await expect(ask).toBeVisible({ timeout: 30000 });
  await expect(ask).toContainText('bump.txt');
  expect(await a.page.evaluate(() => JSON.parse(localStorage.getItem('omnibeam-paired')).map((p) => p.name))).toContain('Bump Phone B');
  expect(a.errors).toEqual([]);
  expect(b.errors).toEqual([]);
});

test('a request link takes a typed message, alone or with files', async ({ browser }) => {
  const a = await open(browser, 'Msg Laptop');
  await menu(a.page, 'btn-request');
  const dlg = a.page.locator('#dlg-asklink');
  await expect(dlg).toBeVisible();
  await dlg.locator('[data-act=make]').click();
  await expect(a.page.locator('#req-done')).toBeVisible();
  const url = await a.page.locator('#req-url').textContent();
  await a.page.locator('#dlg-asklink [data-act=close]').click();

  const ctx = await browser.newContext();
  devices.push({ close: () => ctx.close() });
  await ctx.route(/^https?:\/\/(?!localhost[:/])/, (route) => route.abort());
  const v = await ctx.newPage();
  const errors = [];
  v.on('pageerror', (e) => errors.push(e.message));
  await v.goto(url);
  await expect(v.locator('#req-title')).toHaveText('Send files to Msg Laptop');
  await expect(v.locator('.req-msg-field span')).toHaveText('A message (optional)');
  await expect(v.locator('#req-send')).toBeHidden();
  // A message alone
  await v.fill('#req-from', 'Sara');
  await v.fill('#req-msg', 'The address is 12 Rainbow St.');
  await expect(v.locator('#req-send')).toHaveText('Send message');
  await v.locator('#req-send').click();
  await expect(v.locator('#drop-status')).toHaveText('Sent ✓ Msg Laptop gets your message on their device.');
  const text = a.page.locator('#dlg-text');
  await expect(text).toBeVisible({ timeout: 30000 });
  await expect(text.locator('.who')).toHaveText('Sara (request link)');
  await expect(text.locator('.text-body')).toHaveText('The address is 12 Rainbow St.');
  await text.locator('[data-act=close]').click();
  // With files: the files arrive and the message shows on top
  await v.locator('#req-more').click().catch(() => {});
  await v.setInputFiles('#req-input', [makeFile('plan.pdf', 4000, 'application/pdf')]);
  await v.fill('#req-msg', 'Page 3 changed');
  await v.locator('#req-send').click();
  await expect(v.locator('#drop-status')).toHaveText('Sent ✓ Msg Laptop gets the files on their device.');
  await expect(a.page.locator('#dlg-received')).toBeVisible({ timeout: 30000 });
  await expect(text).toBeVisible();
  await expect(text.locator('.text-body')).toHaveText('Page 3 changed');
  expect(a.errors).toEqual([]);
  expect(errors).toEqual([]);
});

test('a phone used from the computer: music, sound, Do Not Disturb and calls', async ({ browser }) => {
  const s = newSecret();
  const pc = await open(browser, 'Desk PC', { storage: { 'omnibeam-paired': JSON.stringify([pairing(s, 'Call Phone')]) } });
  const ph = await open(browser, 'Call Phone', { userAgent: ANDROID_UA, touch: true, storage: { 'omnibeam-paired': JSON.stringify([pairing(s, 'Desk PC')]) }, setup: androidApp });
  const dlg = await more(pc.page, 'Call Phone');
  await expect(dlg.locator('[data-act=phone]')).toHaveText(/Use this phone from here/);
  await dlg.locator('[data-act=phone]').click();
  const panel = pc.page.locator('#dlg-phone');
  await expect(panel.locator('.ph-title')).toHaveText('Call Phone from here');
  await expect(panel.locator('.ph-state')).toHaveText('Waiting for Call Phone to allow it…', { timeout: 20000 });
  // The phone asks once
  const ask = ph.page.locator('#dlg-ph-ask');
  await expect(ask).toBeVisible();
  await expect(ask.locator('h3')).toHaveText('Let Desk PC use this phone?');
  await ask.locator('[data-act=yes]').click();
  await expect(panel.locator('.ph-song')).toHaveText('▶ Blue Song · The Band (Spotify)');
  await expect(panel.locator('.ph-vol')).toHaveText('40%');
  await expect(panel.locator('[data-ring=normal]')).toHaveAttribute('aria-pressed', 'true');
  // Buttons on the computer: done on the phone
  await panel.locator('[data-m=next]').click();
  await expect.poll(() => phoneCmds(ph.page, 'media')).toEqual([{ a: 'media', k: 'next' }]);
  await panel.locator('[data-ring=silent]').click();
  await expect(panel.locator('[data-ring=silent]')).toHaveAttribute('aria-pressed', 'true');
  await panel.locator('[data-a=dnd]').click();
  await expect(panel.locator('[data-a=dnd]')).toHaveAttribute('aria-pressed', 'true');
  await panel.locator('[data-vol="1"]').click();
  await expect.poll(() => phoneCmds(ph.page, 'vol')).toEqual([{ a: 'vol', d: 1 }]);
  // Settings, Apps on the phone: the computer is listed with Remove
  expect(await ph.page.evaluate(() => JSON.parse(localStorage.getItem('omnibeam-ph-allow')))).toEqual([s.slice(0, 16)]);
  // Calls: shown on this computer
  await panel.locator('[data-c=show]').check();
  await expect.poll(async () => (await phoneCmds(ph.page, 'calls')).pop()).toEqual({ a: 'calls', on: true });
  await expect(panel.locator('[data-c=pause]')).toBeChecked();
  await pc.page.evaluate(() => { window.__paused = 0; HTMLMediaElement.prototype.pause = function () { window.__paused++; }; const v = document.createElement('audio'); Object.defineProperty(v, 'paused', { get: () => false }); v.id = 'test-music'; document.body.appendChild(v); });
  await ph.page.evaluate(() => window.__answer({ t: 'pcall', who: 'Mom', state: 'ring' }));
  await expect(pc.page.locator('#toast')).toContainText('📞 Mom is calling Call Phone', { timeout: 20000 });
  await expect.poll(() => pc.page.evaluate(() => window.__paused)).toBeGreaterThan(0);
  expect(pc.errors).toEqual([]);
  expect(ph.errors).toEqual([]);
});

test("a phone's screen on the computer: seen without asking again, and Back and taps reach the phone", async ({ browser }) => {
  const s = newSecret();
  const pc = await open(browser, 'Screen PC', { storage: { 'omnibeam-paired': JSON.stringify([pairing(s, 'Screen Phone')]) } });
  const ph = await open(browser, 'Screen Phone', {
    userAgent: ANDROID_UA, touch: true, setup: androidApp,
    storage: { 'omnibeam-paired': JSON.stringify([pairing(s, 'Screen PC')]), 'omnibeam-ph-allow': JSON.stringify([s.slice(0, 16)]) },
  });
  const dlg = await more(pc.page, 'Screen Phone');
  await dlg.locator('[data-act=phone]').click();
  const panel = pc.page.locator('#dlg-phone');
  await expect(panel.locator('[data-a=screen]')).toBeEnabled({ timeout: 20000 });
  await panel.locator('[data-a=screen]').click();
  await expect(panel.locator('.ph-state')).toHaveText('Look at the phone: tap Start now there to show its screen.');
  await expect.poll(() => phoneCmds(ph.page, 'screen-start')).toEqual([{ a: 'screen-start', who: 'Screen PC' }]);
  // The phone said Start now (MediaProjection): its pictures come
  await ph.page.evaluate(() => {
    window.__answer({ t: 'scr-state', on: true });
    const c = document.createElement('canvas');
    c.width = 90; c.height = 160;
    const g = c.getContext('2d');
    g.fillStyle = '#3a7'; g.fillRect(0, 0, 90, 160);
    const b64 = c.toDataURL('image/jpeg').split(',')[1];
    window.__frames = setInterval(() => window.__answer({ t: 'scr-frame', b64, w: 90, h: 160 }), 150);
  });
  const view = pc.page.locator('#dlg-screen');
  await expect(view).toBeVisible({ timeout: 30000 });
  await expect(view.locator('.ph-keys [data-k]')).toHaveText(['◀ Back', '⬤ Home', '▢ Recent apps']);
  await expect.poll(() => pc.page.evaluate(() => document.querySelector('#dlg-screen video').videoWidth), { timeout: 30000 }).toBeGreaterThan(0);
  await view.locator('.ph-keys [data-k=back]').click();
  await expect.poll(() => phoneCmds(ph.page, 'key')).toEqual([{ a: 'key', k: 'back' }]);
  const box = await view.locator('video').boundingBox();
  await pc.page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
  await expect.poll(() => phoneCmds(ph.page, 'tap')).toHaveLength(1);
  const tap = (await phoneCmds(ph.page, 'tap'))[0];
  expect(Math.abs(tap.x - 0.5)).toBeLessThan(0.05);
  expect(Math.abs(tap.y - 0.5)).toBeLessThan(0.05);
  await ph.page.evaluate(() => clearInterval(window.__frames));
  expect(pc.errors).toEqual([]);
  expect(ph.errors).toEqual([]);
});

test('a phone without the Android app: the computer says it needs it', async ({ browser }) => {
  const s = newSecret();
  const pc = await open(browser, 'Plain Desk', { storage: { 'omnibeam-paired': JSON.stringify([pairing(s, 'Plain Mobile')]) } });
  await open(browser, 'Plain Mobile', { userAgent: PHONE_UA, touch: true, storage: { 'omnibeam-paired': JSON.stringify([pairing(s, 'Plain Desk')]) } });
  const dlg = await more(pc.page, 'Plain Mobile');
  await dlg.locator('[data-act=phone]').click();
  await expect(pc.page.locator('#dlg-phone .ph-state')).toHaveText(/Plain Mobile needs the OmniBeam app for Android/, { timeout: 20000 });
  expect(pc.errors).toEqual([]);
});

test('the apps: the native parts for a phone used from a computer are there', async () => {
  const manifest = fs.readFileSync(path.join(ROOT, 'apps/android/app/src/main/AndroidManifest.xml'), 'utf8');
  for (const s of ['android:name=".ScreenCast"', 'android:name=".OmniTouch"', 'android.permission.BIND_ACCESSIBILITY_SERVICE', 'FOREGROUND_SERVICE_MEDIA_PROJECTION', 'android:foregroundServiceType="mediaProjection"', 'ACCESS_NOTIFICATION_POLICY']) expect(manifest, s).toContain(s);
  expect(manifest).not.toContain('READ_PHONE_STATE');
  expect(manifest).not.toContain('SMS');
  const xml = fs.readFileSync(path.join(ROOT, 'apps/android/app/src/main/res/xml/omnitouch.xml'), 'utf8');
  expect(xml).toContain('android:canPerformGestures="true"');
  const java = (f) => fs.readFileSync(path.join(ROOT, 'apps/android/app/src/main/java/site/omnibeam/app', f), 'utf8');
  expect(java('Bridge.java')).toContain('case "phone"');
  for (const a of ['"state"', '"media"', '"dnd"', '"ring"', '"vol"', '"screen-start"', '"tap"', '"swipe"', '"key"']) expect(java('PhoneCtl.java'), a).toContain(a);
  expect(java('OmniTouch.java')).toContain('dispatchGesture');
  expect(java('ScreenCast.java')).toContain('createVirtualDisplay');
  const input = require('../apps/windows/pcinput.js');
  expect(input.MEDIA).toEqual(expect.arrayContaining(['pause', 'resume']));
  const version = JSON.parse(fs.readFileSync(path.join(ROOT, 'apps/version.json'), 'utf8'));
  expect(version.version).toMatch(/^1\.([5-9]|\d{2,})\./); // 1.5.0 brought these; later versions keep them
  expect(version.androidVersionCode).toBeGreaterThanOrEqual(7);
});

test('the new words are in all 20 languages, and How to Use has the five new entries', async ({ request }) => {
  const keys = JSON.parse(fs.readFileSync(path.join(__dirname, 'upgrades-1211b.keys.json'), 'utf8'));
  const langs = fs.readdirSync(path.join(ROOT, 'public/lang')).filter((f) => f.endsWith('.js'));
  expect(langs.length).toBe(19);
  for (const f of langs) {
    const pack = require(path.join(ROOT, 'public/lang', f));
    for (const k of keys) expect(pack.strings[k], `${f}: ${k}`).toBeTruthy();
  }
  const html = await (await request.get('/how-to-use')).text();
  for (const id of ['pick-files', 'bump-phones', 'request-message', 'use-phone', 'phone-screen']) expect(html, id).toContain(`id="${id}"`);
});
