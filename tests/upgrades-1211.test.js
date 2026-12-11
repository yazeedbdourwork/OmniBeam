// Six upgrades of 2026-12-11 (what people ask for in KDE Connect, Blip and LocalSend): live links with no size limit
// (live.js), Send to a person (the first of their devices to accept gets the files), a computer's sound on a phone
// (speaker.js), a phone as the mouse, keyboard and remote of a computer that runs the OmniBeam app (pcremote.js +
// apps/windows/pcinput.js), and a phone's notifications shown on a computer (the Android app's PhoneNotifs).
// And their words in all 20 languages, and How to Use.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { test, expect } = require('@playwright/test');
const { openDevice, card } = require('./helpers');

const ROOT = path.join(__dirname, '..');
const SHIM = fs.readFileSync(path.join(ROOT, 'apps/android/app/src/main/assets/omnibeam-app.js'), 'utf8');
const ANDROID_UA = 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36 OmniBeamApp/1.4.0';
const PHONE_UA = 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36';
const WINDOWS_UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36 OmniBeamApp/1.4.0 Windows';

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
  // (on a phone the card's More… is a long press: opened here as it does)
  await page.evaluate((n) => openActions([...peers.values()].find((p) => p.info.name === n)), name);
  const dlg = page.locator('#dlg-actions');
  await expect(dlg).toBeVisible();
  return dlg;
}
// A fake Windows app (preload.js): what the page asks of pcinput.js is recorded in window.__pc
const windowsApp = (context) => context.addInitScript(() => {
  window.__pc = [];
  window.OmniBeamApp = {
    platform: 'windows',
    show() {}, notify() {}, progress() {}, onNotif() {}, onAction() {}, onFiles() {},
    pc: async (cmd) => { window.__pc.push(cmd); return cmd.a === 'hi' ? { ok: true, mouse: true, keys: true } : { ok: true }; },
  };
});

test('a live link: the files go straight from the sender\'s open page to whoever opens it', async ({ browser }) => {
  const a = await open(browser, 'Live Laptop');
  // Too big for a link? The Share files by link window offers a live link
  await a.page.evaluate(() => document.querySelector('#btn-link').click());
  await expect(a.page.locator('#dlg-link .link-live')).toHaveText('Too big? Make a live link (no size limit)');
  await a.page.evaluate(() => document.querySelector('#dlg-link').close());
  const url = await a.page.evaluate(async () => {
    await window.loadLive();
    await window.Live.make([new File(['live link bytes '.repeat(1000)], 'big-video.mp4', { type: 'video/mp4' })]);
    return document.querySelector('#dlg-live .live-url').value;
  });
  expect(url).toMatch(/\/#live=[0-9a-f]{64}&n=/);
  const dlg = a.page.locator('#dlg-live');
  await expect(dlg).toBeVisible();
  await expect(dlg.locator('.live-what')).toHaveText('big-video.mp4 · 16 KB');
  await expect(dlg.locator('.live-who')).toHaveText('Nobody has opened it yet.');
  await expect(dlg.locator('.live-qr svg')).toBeVisible();
  // Leaving the page while it is on asks first
  expect(await a.page.evaluate(() => window.Live.active())).toBe(true);

  // Someone opens it
  const b = await open(browser, 'Live Phone', { path: url.replace(/^https?:\/\/[^/]+/, '') });
  const ask = b.page.locator('#dlg-request');
  await expect(ask).toBeVisible({ timeout: 20000 });
  await expect(ask).toContainText('big-video.mp4');
  await expect(dlg.locator('.live-who li')).toHaveText(/Live Phone\s*Waiting for them to accept…/);
  await ask.locator('[data-act=accept]').click();
  await expect(b.page.locator('#dlg-received')).toBeVisible({ timeout: 30000 });
  await expect(dlg.locator('.live-who li.ok')).toHaveText(/Live Phone\s*✓ Got the files/);
  // The link's address is taken off the page that opened it
  expect(await b.page.evaluate(() => location.hash)).toBe('');

  // Stop: the link ends
  await dlg.locator('[data-act=stop]').click();
  await expect(dlg).toBeHidden();
  expect(await a.page.evaluate(() => window.Live.active())).toBe(false);
  expect(a.errors).toEqual([]);
  expect(b.errors).toEqual([]);
});

test('send to a person: all of their devices are offered the files, the first to accept gets them', async ({ browser }) => {
  const ab = newSecret();
  const ac = newSecret();
  const a = await open(browser, 'Person Laptop', { storage: { 'omnibeam-paired': JSON.stringify([pairing(ab, 'Sara Phone'), pairing(ac, 'Sara Tablet')]) } });
  const b = await open(browser, 'Sara Phone', { storage: { 'omnibeam-paired': JSON.stringify([pairing(ab, 'Person Laptop')]) } });
  const c = await open(browser, 'Sara Tablet', { storage: { 'omnibeam-paired': JSON.stringify([pairing(ac, 'Person Laptop')]) } });
  // Whose device is this? (for each of the two)
  for (const name of ['Sara Phone', 'Sara Tablet']) {
    const dlg = await more(a.page, name);
    await expect(dlg.locator('[data-act=person-send]')).toBeHidden();
    await dlg.locator('[data-act=person-set]').click();
    const ask = a.page.locator('#dlg-person');
    await expect(ask).toBeVisible();
    await expect(ask.locator('h3')).toHaveText('Whose device is this?');
    await ask.locator('#person-name').fill('Sara');
    await ask.locator('[data-act=save]').click();
    await expect(ask).toBeHidden();
  }
  const dlg = await more(a.page, 'Sara Tablet');
  await expect(dlg.locator('[data-act=person-set]')).toHaveText("Sara's device (change)");
  const send = dlg.locator('[data-act=person-send]');
  await expect(send).toHaveText('Send to Sara (all their devices)');
  const chooser = a.page.waitForEvent('filechooser');
  await send.click();
  await (await chooser).setFiles([{ name: 'for-sara.txt', mimeType: 'text/plain', buffer: Buffer.from('hello Sara') }]);
  await expect(b.page.locator('#dlg-request')).toBeVisible({ timeout: 20000 });
  await expect(c.page.locator('#dlg-request')).toBeVisible({ timeout: 20000 });
  // The phone takes them: the tablet's offer goes away
  await b.page.locator('#dlg-request [data-act=accept]').click();
  await expect(b.page.locator('#dlg-received')).toBeVisible({ timeout: 30000 });
  await expect(c.page.locator('#dlg-request')).toBeHidden({ timeout: 10000 });
  expect(await c.page.evaluate(() => History.items.length)).toBe(0);
  expect(a.errors).toEqual([]);
});

// A shared screen's sound, made here: an oscillator (and a small picture, as a real share has one)
const FAKE_SHARE = () => {
  navigator.mediaDevices.getDisplayMedia = async () => {
    const ac = new AudioContext();
    const osc = ac.createOscillator();
    const dest = ac.createMediaStreamDestination();
    osc.connect(dest);
    osc.start();
    const c = Object.assign(document.createElement('canvas'), { width: 64, height: 48 });
    c.getContext('2d').fillRect(0, 0, 64, 48);
    return new MediaStream([...c.captureStream(5).getVideoTracks(), ...dest.stream.getAudioTracks()]);
  };
};

test("a computer's sound on a phone: from the computer, and asked for from the phone", async ({ browser }) => {
  const s = newSecret();
  const a = await open(browser, 'Sound Laptop', { storage: { 'omnibeam-paired': JSON.stringify([pairing(s, 'Sound Phone')]) }, setup: (ctx) => ctx.addInitScript(FAKE_SHARE) });
  const b = await open(browser, 'Sound Phone', { userAgent: PHONE_UA, touch: true, storage: { 'omnibeam-paired': JSON.stringify([pairing(s, 'Sound Laptop')]) } });
  let dlg = await more(a.page, 'Sound Phone');
  await expect(dlg.locator('[data-act=speaker]')).toHaveText('Play my sound on it');
  await dlg.locator('[data-act=speaker]').click();
  const ask = b.page.locator('#dlg-snd-ask');
  await expect(ask).toBeVisible({ timeout: 15000 });
  await expect(ask.locator('h3')).toHaveText("Play Sound Laptop's sound here?");
  await ask.locator('[data-act=yes]').click();
  await expect(b.page.locator('#snd-bar')).toContainText('Sound from Sound Laptop');
  await expect(a.page.locator('#snd-bar')).toContainText('Your sound plays on Sound Phone', { timeout: 20000 });
  await expect.poll(() => b.page.evaluate(() => document.querySelector('audio')?.srcObject?.getAudioTracks().length || 0), { timeout: 20000 }).toBe(1);
  // Stop on the phone: it ends on both
  await b.page.locator('#snd-bar [data-snd=stop]').click();
  await expect(b.page.locator('#snd-bar')).toBeHidden();
  await expect(a.page.locator('#snd-bar')).toBeHidden();

  // From the phone: the computer needs a tap on Start, then the phone plays it without asking again
  await b.page.keyboard.press('Escape');
  dlg = await more(b.page, 'Sound Laptop');
  await expect(dlg.locator('[data-act=speaker]')).toHaveText('Play its sound here');
  await dlg.locator('[data-act=speaker]').click();
  const want = a.page.locator('#dlg-snd-want');
  await expect(want).toBeVisible({ timeout: 15000 });
  await want.locator('[data-act=yes]').click();
  await expect(b.page.locator('#snd-bar')).toContainText('Sound from Sound Laptop', { timeout: 15000 });
  await expect(b.page.locator('#dlg-snd-ask')).toBeHidden();
  expect(a.errors).toEqual([]);
  expect(b.errors).toEqual([]);
});

test('a phone controls a computer that runs the OmniBeam app: allowed once there, then mouse, keys, sound and power', async ({ browser }) => {
  const s = newSecret();
  const a = await open(browser, 'Desk PC', { userAgent: WINDOWS_UA, storage: { 'omnibeam-paired': JSON.stringify([pairing(s, 'Remote Phone')]) }, setup: windowsApp });
  const b = await open(browser, 'Remote Phone', { userAgent: PHONE_UA, touch: true, storage: { 'omnibeam-paired': JSON.stringify([pairing(s, 'Desk PC')]) } });
  const dlg = await more(b.page, 'Desk PC');
  await expect(dlg.locator('[data-act=pc]')).toHaveText('Control this computer');
  await dlg.locator('[data-act=pc]').click();
  const pc = b.page.locator('#dlg-pc');
  await expect(pc.locator('#pc-title')).toHaveText('Control Desk PC');
  await expect(pc.locator('.pc-state')).toHaveText('Waiting for Desk PC to allow it…', { timeout: 15000 });
  // The computer is asked once
  const ask = a.page.locator('#dlg-pc-ask');
  await expect(ask).toBeVisible();
  await expect(ask.locator('h3')).toHaveText('Let Remote Phone control this computer?');
  await ask.locator('[data-act=yes]').click();
  await expect(pc.locator('.pc-state')).toBeHidden({ timeout: 15000 });
  await expect(a.page.locator('#pc-bar')).toContainText('Remote Phone can control this computer');
  // The touchpad: a move, then a tap (a click)
  const padBox = await pc.locator('.pc-pad').boundingBox();
  await b.page.mouse.move(padBox.x + 50, padBox.y + 50);
  await b.page.mouse.down();
  await b.page.mouse.move(padBox.x + 90, padBox.y + 70, { steps: 4 });
  await b.page.mouse.up();
  await b.page.mouse.click(padBox.x + 100, padBox.y + 100);
  await expect.poll(() => a.page.evaluate(() => window.__pc.map((c) => c.a))).toEqual(expect.arrayContaining(['hi', 'move', 'click']));
  const moved = await a.page.evaluate(() => window.__pc.filter((c) => c.a === 'move').reduce((s, c) => s + c.x, 0));
  expect(moved).toBeGreaterThan(40);
  // Keys: typed letters go as they are typed
  await pc.locator('[data-tab=keys]').click();
  await pc.locator('.pc-type').pressSequentially('hi');
  await pc.locator('[data-key=enter]').click();
  // Music and power
  await pc.locator('[data-tab=media]').click();
  await pc.locator('[data-media=play]').click();
  await pc.locator('[data-media=volup]').click();
  await pc.locator('[data-tab=power]').click();
  await pc.locator('[data-power=lock]').click();
  // Sleep needs a second tap
  await pc.locator('[data-power=sleep]').click();
  await expect(pc.locator('[data-power=sleep]')).toHaveText('Tap again to put it to sleep');
  await pc.locator('[data-power=sleep]').click();
  await expect.poll(() => a.page.evaluate(() => window.__pc.filter((c) => c.a !== 'move' && c.a !== 'click' && c.a !== 'hi'))).toEqual([
    { a: 'type', text: 'h' }, { a: 'type', text: 'i' }, { a: 'key', k: 'enter' }, { a: 'media', k: 'play' }, { a: 'media', k: 'volup' }, { a: 'power', k: 'lock' }, { a: 'power', k: 'sleep' },
  ]);
  // Stop on the computer: the phone is told, and must be allowed again
  await a.page.locator('#pc-bar [data-act=stop]').click();
  await expect(pc.locator('.pc-state')).toHaveText('Desk PC stopped the remote control');
  expect(await a.page.evaluate(() => window.PcRemote.allowed())).toEqual([]);
  const before = await a.page.evaluate(() => window.__pc.length);
  await pc.locator('[data-power=lock]').click();
  await b.page.waitForTimeout(500);
  expect(await a.page.evaluate(() => window.__pc.length)).toBe(before);
  expect(a.errors).toEqual([]);
  expect(b.errors).toEqual([]);
});

test('a computer without the app says what is needed', async ({ browser }) => {
  const s = newSecret();
  await open(browser, 'Plain PC', { storage: { 'omnibeam-paired': JSON.stringify([pairing(s, 'Plain Phone')]) } });
  const b = await open(browser, 'Plain Phone', { userAgent: PHONE_UA, touch: true, storage: { 'omnibeam-paired': JSON.stringify([pairing(s, 'Plain PC')]) } });
  const dlg = await more(b.page, 'Plain PC');
  await dlg.locator('[data-act=pc]').click();
  await expect(b.page.locator('#dlg-pc .pc-state')).toHaveText(/Plain PC needs the OmniBeam app for Windows or Linux/, { timeout: 15000 });
});

test("the Android app: this phone's notifications show on the chosen computer", async ({ browser }) => {
  const s = newSecret();
  const pc = await open(browser, 'Notif PC', { storage: { 'omnibeam-paired': JSON.stringify([pairing(s, 'Notif Phone')]) } });
  const a = await open(browser, 'Notif Phone', {
    userAgent: ANDROID_UA,
    touch: true,
    storage: { 'omnibeam-paired': JSON.stringify([pairing(s, 'Notif PC')]) },
    setup: async (context) => {
      await context.addInitScript(() => {
        window.__sent = [];
        window.OmniBeamNative = { postMessage(x) { window.__sent.push(JSON.parse(x)); } };
        window.__answer = (o) => window.OmniBeamNative.onmessage({ data: JSON.stringify(o) });
      });
      await context.addInitScript(SHIM);
    },
  });
  const { page } = a;
  await card(page, 'Notif PC');
  await page.evaluate(() => $('#btn-settings').onclick());
  await page.locator('#set-tab-apps').click();
  const sec = page.locator('#apps-pnotifs');
  await expect(sec).toBeVisible();
  await expect(sec.locator('.step')).toHaveText('Phone notifications on a computer');
  await expect(sec.locator('#apps-pnotifs-to option')).toHaveText(['Off', 'Notif PC']);
  await sec.locator('#apps-pnotifs-to').selectOption(s.slice(0, 16));
  expect(await page.evaluate(() => window.__sent.filter((m) => m.t === 'pnotifs').pop())).toEqual({ t: 'pnotifs', on: true, ask: true });
  // Notification access is still off: a button to turn it on
  await page.evaluate(() => window.__answer({ t: 'pnotifs-state', granted: false }));
  await expect(sec.locator('[data-act=access]')).toBeVisible();
  await page.evaluate(() => window.__answer({ t: 'pnotifs-state', granted: true }));
  await expect(sec.locator('[data-act=access]')).toBeHidden();
  await page.keyboard.press('Escape');
  // A notification of another app on the phone: on the computer
  await page.evaluate(() => window.__answer({ t: 'pnotif', app: 'WhatsApp', title: 'Sara', text: 'Are you coming?' }));
  await expect(pc.page.locator('#toast')).toContainText('📱 WhatsApp: Sara · Are you coming?', { timeout: 20000 });
  expect(pc.errors).toEqual([]);
});

test('the apps: pcinput.js only takes known commands, and the native parts match the page', async () => {
  const input = require('../apps/windows/pcinput.js');
  expect(await input.pc({ a: 'evil' })).toEqual({ ok: false });
  expect(await input.pc({ a: 'key', k: 'rm -rf' })).toEqual({ ok: false });
  expect(await input.pc({ a: 'power', k: 'shutdown' })).toEqual({ ok: false });
  expect(await input.pc(null)).toEqual({ ok: false });
  const hi = await input.pc({ a: 'hi' });
  expect(hi.ok).toBe(true);
  input.stop();
  // Every key and media button the phone shows is one pcinput.js knows
  const page = fs.readFileSync(path.join(ROOT, 'public/pcremote.js'), 'utf8');
  for (const k of [...page.matchAll(/data-key="(\w+)"/g)].map((m) => m[1]).concat(['enter', 'backspace', 'tab', 'esc', 'left', 'up', 'down', 'right', 'copy', 'paste', 'undo', 'alttab'])) expect(input.KEYS).toContain(k);
  for (const k of ['prev', 'play', 'next', 'voldown', 'mute', 'volup']) expect(input.MEDIA).toContain(k);
  const preload = fs.readFileSync(path.join(ROOT, 'apps/windows/preload.js'), 'utf8');
  expect(preload).toMatch(/pc: \(cmd\) => ipcRenderer\.invoke\('omnibeam-pc'/);
  const main = fs.readFileSync(path.join(ROOT, 'apps/windows/main.js'), 'utf8');
  expect(main).toMatch(/ipcMain\.handle\('omnibeam-pc'/);
  expect(JSON.parse(fs.readFileSync(path.join(ROOT, 'apps/windows/package.json'), 'utf8')).build.files).toContain('pcinput.js');
  const manifest = fs.readFileSync(path.join(ROOT, 'apps/android/app/src/main/AndroidManifest.xml'), 'utf8');
  expect(manifest).toContain('android:name=".PhoneNotifs"');
  expect(manifest).toContain('android.permission.BIND_NOTIFICATION_LISTENER_SERVICE');
  const bridge = fs.readFileSync(path.join(ROOT, 'apps/android/app/src/main/java/site/omnibeam/app/Bridge.java'), 'utf8');
  expect(bridge).toContain('case "pnotifs"');
  const version = JSON.parse(fs.readFileSync(path.join(ROOT, 'apps/version.json'), 'utf8'));
  expect(version.androidVersionCode).toBeGreaterThanOrEqual(6); // (1.4.0 brought these; later versions keep them)
});

test('the new words are in all 20 languages, and How to Use has the six new features', async ({ request }) => {
  const keys = JSON.parse(fs.readFileSync(path.join(__dirname, 'upgrades-1211.keys.json'), 'utf8'));
  const langs = fs.readdirSync(path.join(ROOT, 'public/lang')).filter((f) => f.endsWith('.js'));
  expect(langs.length).toBe(19);
  for (const f of langs) {
    const src = fs.readFileSync(path.join(ROOT, 'public/lang', f), 'utf8');
    for (const k of keys) expect(src, `${f}: ${k}`).toContain(JSON.stringify(k));
  }
  for (const id of ['live-link', 'send-to-person', 'phone-speaker', 'control-computer', 'phone-notifications']) {
    const html = await (await request.get('/how-to-use')).text();
    expect(html, id).toContain(`id="${id}"`);
  }
});
