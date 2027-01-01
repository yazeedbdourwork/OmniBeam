// 2027-01-02: what people ask for in similar apps (LocalSend, KDE Connect): Live Photos stay live (livephoto.js),
// photos keep their own date (EXIF date sent with the file; the apps set it on the saved file), texts and pictures
// that arrive can go straight to the clipboard, a drop bubble and "Send with OmniBeam" in Mac, Linux and Store apps,
// the phone's recent calls on the computer, and search pages for the forms, quiz and 01-01 tools.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { test, expect } = require('@playwright/test');
const { openDevice, card } = require('./helpers');
const { TOOLS } = require('../tools/tool-pages.js');

const ROOT = path.join(__dirname, '..');
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');
let devices = [];
test.afterEach(async () => {
  for (const d of devices) await d.close();
  devices = [];
});
const open = async (browser, name, opts = {}) => {
  const d = await openDevice(browser, name, opts);
  devices.push(d);
  d.errors = [];
  d.page.on('pageerror', (e) => d.errors.push(e.message));
  return d;
};
async function pairedDevices(browser, extra = {}) {
  const secret = crypto.randomBytes(32).toString('hex');
  const paired = (name) => JSON.stringify([{ secret, name, at: Date.now(), seen: Date.now(), auto: false, trusted: true }]);
  const a = await open(browser, 'Date Laptop', { clipboard: true, storage: { 'omnibeam-paired': paired('Date Phone') } });
  const b = await open(browser, 'Date Phone', { clipboard: true, storage: { 'omnibeam-paired': paired('Date Laptop'), ...extra } });
  await card(a.page, 'Date Phone');
  await card(b.page, 'Date Laptop');
  return { a, b };
}

// A small JPEG with an EXIF date taken (2019:07:04 10:30:00), in the little-endian TIFF layout phones write
function exifJpeg(extra = Buffer.alloc(0)) {
  const tiff = Buffer.alloc(8 + 2 + 12 + 4 + 2 + 12 + 4 + 20);
  tiff.write('II', 0); tiff.writeUInt16LE(42, 2); tiff.writeUInt32LE(8, 4);
  tiff.writeUInt16LE(1, 8); // IFD0: one entry, the Exif IFD
  tiff.writeUInt16LE(0x8769, 10); tiff.writeUInt16LE(4, 12); tiff.writeUInt32LE(1, 14); tiff.writeUInt32LE(26, 18);
  tiff.writeUInt16LE(1, 26); // Exif IFD: DateTimeOriginal
  tiff.writeUInt16LE(0x9003, 28); tiff.writeUInt16LE(2, 30); tiff.writeUInt32LE(20, 32); tiff.writeUInt32LE(44, 36);
  tiff.write('2019:07:04 10:30:00\0', 44, 'latin1');
  const app1 = Buffer.concat([Buffer.from('Exif\0\0', 'latin1'), tiff]);
  const len = Buffer.alloc(2); len.writeUInt16BE(app1.length + 2);
  return Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe1]), len, app1, crypto.randomBytes(6000), Buffer.from([0xff, 0xd9]), extra]);
}

test('photo dates: the EXIF date is read, sent with the file, and kept in Received files', async ({ browser }) => {
  const { a, b } = await pairedDevices(browser);
  const jpg = exifJpeg();
  const got = await a.page.evaluate(async (bytes) => {
    const f = new File([new Uint8Array(bytes)], 'IMG_0001.JPG', { type: 'image/jpeg' });
    const fresh = new File(['x'], 'a.txt', { lastModified: Date.now() - 1000 });
    const old = new File(['x'], 'b.txt', { lastModified: new Date(2020, 0, 2).getTime() });
    return { exif: await fileDate(f), want: new Date(2019, 6, 4, 10, 30, 0).getTime(), fresh: await fileDate(fresh), old: await fileDate(old), bad: okDate(-5), future: okDate(Date.now() + 9e9) };
  }, [...jpg]);
  expect(got.exif).toBe(got.want);
  expect(got.fresh).toBe(0); // the time a phone's picker gives is not the photo's date
  expect(got.old).toBe(new Date(2020, 0, 2).getTime());
  expect(got.bad).toBe(0);
  expect(got.future).toBe(0);

  const target = await card(a.page, 'Date Phone');
  const chooser = a.page.waitForEvent('filechooser');
  await target.hover();
  await target.locator('[data-act=files]').click();
  await (await chooser).setFiles([{ name: 'IMG_0001.JPG', mimeType: 'image/jpeg', buffer: jpg }]);
  const ask = b.page.locator('#dlg-request');
  await expect(ask).toBeVisible();
  await ask.locator('[data-act=accept]').click();
  await expect.poll(() => b.page.evaluate(() => History.items.find((h) => h.name === 'IMG_0001.JPG')?.lm || 0), { timeout: 30000 }).toBe(got.want);
  expect(a.errors).toEqual([]);
  expect(b.errors).toEqual([]);
});

test('texts from a paired device go straight to the clipboard when the setting is on', async ({ browser }) => {
  const { a, b } = await pairedDevices(browser);
  const cb = b.page.locator('#auto-copy');
  await expect(cb).toHaveCount(1);
  expect(await cb.isChecked()).toBe(false);
  await b.page.evaluate(() => { const c = document.getElementById('auto-copy'); c.checked = true; c.onchange(); });
  expect(await b.page.evaluate(() => localStorage.getItem('omnibeam-auto-copy'))).toBe('1');
  await b.page.bringToFront();
  await a.page.evaluate(() => { const p = [...peers.values()].find((x) => x.info.name === 'Date Phone'); return p.connect().then(() => p.sendJson({ t: 'text', text: 'straight to the clipboard 42' })); });
  await expect(b.page.locator('#toast')).toContainText('Copied what Date Laptop sent', { timeout: 15000 });
  await expect.poll(() => b.page.evaluate(() => navigator.clipboard.readText().catch(() => ''))).toBe('straight to the clipboard 42');
  expect(b.errors).toEqual([]);
});

test('Live Photos: the video inside an Android motion photo is found, and an iPhone photo finds its video', async ({ browser }) => {
  const a = await open(browser, 'Live');
  const mp4 = Buffer.concat([Buffer.from([0, 0, 0, 0x18]), Buffer.from('ftypmp42', 'latin1'), Buffer.alloc(12), crypto.randomBytes(3000)]);
  const motion = exifJpeg(mp4);
  const xmp = Buffer.from(`<x:xmpmeta GCamera:MotionPhoto="1" GCamera:MicroVideoOffset="${mp4.length}"/>`, 'latin1');
  const withXmp = Buffer.concat([motion.subarray(0, 2), Buffer.from([0xff, 0xe1, 0, xmp.length + 2]), xmp, motion.subarray(2)]);
  const out = await a.page.evaluate(async ([m, x, plain]) => {
    await loadScript('/livephoto.js?v=1');
    const L = window.LivePhoto;
    const v1 = await L.embedded(new Blob([new Uint8Array(x)], { type: 'image/jpeg' }), 'PXL_20260101.MP.jpg');
    const v0 = await L.embedded(new Blob([new Uint8Array(plain)], { type: 'image/jpeg' }), 'plain.jpg');
    const at = Date.now();
    History.items.unshift({ name: 'IMG_7.MOV', size: 900, at, from: 'Phone' }, { name: 'IMG_7.HEIC', size: 800, at, from: 'Phone' }, { name: 'IMG_8.HEIC', size: 800, at, from: 'Phone' });
    const pair = L.companion(History.items[1]);
    const none = L.companion(History.items[2]);
    History.items.splice(0, 3);
    return { v1: v1 && { name: v1.name, size: v1.size, type: v1.type }, v0, pair: pair?.item.name, none };
  }, [[...motion], [...withXmp], [...exifJpeg()]]);
  expect(out.v1).toEqual({ name: 'PXL_20260101.MP.mp4', size: mp4.length, type: 'video/mp4' });
  expect(out.v0).toBeNull();
  expect(out.pair).toBe('IMG_7.MOV');
  expect(out.none).toBeNull();
  expect(a.errors).toEqual([]);
});

test('search pages: forms, quiz and the 01-01 tools in 20 languages, and their links open them', async ({ browser }) => {
  for (const slug of ['rsvp-form', 'quiz-maker', 'certificate-maker', 'youtube-thumbnail-maker', 'invitation-maker']) {
    expect(TOOLS[slug], slug).toBeTruthy();
    for (const code of ['en', 'ar', 'bn', 'de', 'es', 'fa', 'fr', 'hi', 'id', 'it', 'ja', 'ko', 'pl', 'pt', 'ru', 'th', 'tr', 'ur', 'vi', 'zh']) {
      const html = read(`public/pages/${code}/${slug}.html`);
      expect(html, `${code} ${slug}`).toContain(`#tool=${TOOLS[slug]}"`);
    }
  }
  const a = await open(browser, 'Links', { path: '/#tool=form' });
  await expect(a.page.locator('#dlg-forms')).toBeVisible({ timeout: 15000 });
  const b = await open(browser, 'Links 2', { path: '/#tool=quiz' });
  await expect(b.page.locator('#dlg-quiz')).toBeVisible({ timeout: 15000 });
  expect(a.errors).toEqual([]);
  expect(b.errors).toEqual([]);
});

test('apps 1.12.0: drop bubble, right-click sending on Mac, Linux and the Store app, dates, recent calls', async () => {
  const ver = JSON.parse(read('apps/version.json'));
  expect(ver.version).toBe('1.12.0');
  expect(ver.androidVersionCode).toBe(15);
  const pkg = JSON.parse(read('apps/windows/package.json'));
  expect(pkg.version).toBe('1.12.0');
  for (const f of ['bubble.html', 'bubble.js', 'bubble-preload.js']) { expect(pkg.build.files).toContain(f); expect(fs.existsSync(path.join(ROOT, 'apps/windows', f))).toBe(true); }
  expect(JSON.stringify(pkg.build.mac.extendInfo.CFBundleDocumentTypes)).toContain('public.data');
  expect(pkg.build.appx.customExtensionsPath).toBe('build/appx-extensions.xml');
  expect(read('apps/windows/build/appx-extensions.xml')).toContain('windows.fileTypeAssociation');
  const main = read('apps/windows/main.js');
  for (const s of ['function bubbleOn', 'function fileMenus', "'nautilus', 'scripts'", "'kio', 'servicemenus'", "'nemo', 'actions'", "'omnibeam-dated'", "'omnibeam-copy'", 'utimesSync']) expect(main, s).toContain(s);
  const pre = read('apps/windows/preload.js');
  expect(pre).toContain('dated');
  expect(pre).toContain('copy');
  const android = 'apps/android/app/src/main/';
  expect(read(android + 'AndroidManifest.xml')).toContain('android.permission.READ_CALL_LOG');
  expect(read(android + 'java/site/omnibeam/app/PhoneCtl.java')).toContain('CallLog');
  expect(read(android + 'java/site/omnibeam/app/Bridge.java')).toContain('DATE_TAKEN');
  expect(read('public/phone.js')).toContain("'ph-log'");
});

test('the new words in 20 languages, How to Use, What\'s new', async () => {
  const keys = JSON.parse(fs.readFileSync(path.join(__dirname, 'upgrades-0102.keys.json'), 'utf8'));
  for (const code of ['ar', 'bn', 'de', 'es', 'fa', 'fr', 'hi', 'id', 'it', 'ja', 'ko', 'pl', 'pt', 'ru', 'th', 'tr', 'ur', 'vi', 'zh']) {
    const pack = read(`public/lang/${code}.js`);
    for (const k of keys) expect(pack, `${code}: ${k}`).toContain(JSON.stringify(k) + ':');
  }
  const info = read('public/parts/info.html');
  for (const tip of ['Live Photos:', 'Photos keep their date:', 'Copy what arrives:', 'Send from the file manager:', 'Drop bubble:', 'Recent calls from your phone:']) expect(info).toContain(tip);
  for (const code of ['en', 'ar', 'bn', 'de', 'es', 'fa', 'fr', 'hi', 'id', 'it', 'ja', 'ko', 'pl', 'pt', 'ru', 'th', 'tr', 'ur', 'vi', 'zh']) {
    const page = read(`public/pages/${code}/how-to-use.html`);
    for (const id of ['live-photos', 'photo-dates', 'auto-copy', 'file-manager-send', 'drop-bubble', 'phone-recent-calls']) expect(page, `${code} ${id}`).toContain(`<details id="${id}">`);
  }
  expect(read('public/news.js')).toContain('how: "Live Photos:"');
});
