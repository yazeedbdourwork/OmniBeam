// 2026-12-19 (second ask): "Make subtitles" taken out at Yazeed's ask (it said "No sound could be read" for iPhone
// videos), the sound of iPhone videos now read for the AI tools that stay (Subtitles on the video, Meeting notes,
// voice messages as text), and iPhone photos (HEIC) opening in Preview, on link pages and in every photo File tool
// on any browser (heic.js: JPG made on the device).
const fs = require('fs');
const path = require('path');
const { test, expect } = require('@playwright/test');
const { openDevice, menu } = require('./helpers');

const ROOT = path.join(__dirname, '..');
const FIX = path.join(__dirname, 'fixtures');
// A 64x48 iPhone-style photo (HEIC): Chromium can't show it (the same one as tests/tv-upgrades)
const HEIC = 'AAAAHGZ0eXBoZWljAAAAAG1pZjFoZWljbWlhZgAAAX1tZXRhAAAAAAAAACFoZGxyAAAAAAAAAABwaWN0AAAAAAAAAAAAAAAAAAAAACJpbG9jAAAAAERAAAEAAQAAAAABoQABAAAAAAAAAB4AAAAjaWluZgAAAAAAAQAAABVpbmZlAgAAAAABAABodmMxAAAAAA5waXRtAAAAAAABAAAA/WlwcnAAAADdaXBjbwAAAHZodmNDAQNwAAAAkAAAAAAAHvAA/P34+AAADwNgAAEAGEABDAH//wNwAAADAJAAAAMAAAMAHroCQGEAAQAqQgEBA3AAAAMAkAAAAwAAAwAeoCCBBZbq5Ka5uAhoMCAAAAMDIAAAAwAhYgABAAZEAcFzwIkAAAATY29scm5jbHgAAQANAAaAAAAAFGlzcGUAAAAAAAAAQAAAAEAAAAAoY2xhcAAAAEAAAAABAAAAMAAAAAEAAAAAAAAAAv////AAAAACAAAAEHBpeGkAAAAAAwgICAAAABhpcG1hAAAAAAAAAAEAAQWBAgMFhAAAACZtZGF0AAAAGigBrwngOSMkv//6Mb//+EaeQ/a5hrVjqdz8';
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
const heicHandle = (page, name = 'IMG_0001.HEIC') => page.evaluateHandle(([b64, name]) => {
  const bin = atob(b64);
  const u = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i);
  return new File([u], name, { type: 'image/heic' });
}, [HEIC, name]);

test('Make subtitles is gone from the ⋯ menu and How to Use; the AI subtitles stay for the tools that use them', async ({ browser }) => {
  const a = await open(browser, 'Laptop');
  const { page } = a;
  await expect(page.locator('#menu-subs')).toHaveCount(0);
  await expect(page.locator('#menu-ai')).toBeAttached();
  const r = await page.evaluate(async () => { await loadAi(); return { open: typeof window.Ai.openSubs, subs: typeof window.Ai.subtitles }; });
  expect(r).toEqual({ open: 'undefined', subs: 'function' });
  for (const code of ['en', 'ar', 'fr']) {
    const html = fs.readFileSync(path.join(ROOT, 'public/pages', code, 'how-to-use.html'), 'utf8');
    expect(html).not.toContain('id="make-subtitles"');
  }
  expect(fs.readFileSync(path.join(ROOT, 'public/parts/info.html'), 'utf8')).not.toContain('Make subtitles:');
  expect(a.errors).toEqual([]);
});

test('the sound of a video is read even when the browser can\'t decode it directly (iPhone Safari and .mov)', async ({ browser }) => {
  const a = await open(browser, 'Laptop');
  const { page } = a;
  const mov = fs.readFileSync(path.join(FIX, 'sound-1219.mov')).toString('base64');
  const r = await page.evaluate(async (b64) => {
    await loadAi();
    const bin = atob(b64);
    const u = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i);
    const f = new File([u], 'clip.mov', { type: 'video/quicktime' });
    // What iPhone Safari does with a video's sound
    const real = AudioContext.prototype.decodeAudioData;
    AudioContext.prototype.decodeAudioData = () => Promise.reject(new DOMException('Decoding failed', 'EncodingError'));
    try {
      const pcm = await window.Ai.audioOf(f);
      let peak = 0;
      for (let i = 0; i < pcm.length; i++) peak = Math.max(peak, Math.abs(pcm[i]));
      return { secs: pcm.length / 16000, peak };
    } finally { AudioContext.prototype.decodeAudioData = real; }
  }, mov);
  expect(r.secs).toBeGreaterThan(1.8);
  expect(r.secs).toBeLessThan(2.3);
  expect(r.peak).toBeGreaterThan(0.1);
  expect(a.errors).toEqual([]);
});

test('an iPhone photo (HEIC) shows in Preview on Chromium and goes into a photo tool as a JPG', async ({ browser }) => {
  test.setTimeout(120000);
  const a = await open(browser, 'Laptop');
  const { page } = a;
  expect(await page.evaluate(() => previewKind({ name: 'IMG_0001.HEIC', type: '' }))).toBe('heic');
  await page.evaluate(async (f) => {
    await loadMedia();
    window.Media.preview({ name: f.name, size: f.size, mime: f.type, blob: f });
  }, await heicHandle(page));
  const pv = page.locator('#dlg-preview');
  await expect(pv.locator('.preview-stage img')).toBeVisible({ timeout: 60000 });
  expect(await pv.locator('.preview-stage img').evaluate((img) => img.naturalWidth)).toBe(64);
  await expect(pv.locator('.preview-note')).toHaveText('iPhone photo (HEIC). Edit with File tools saves it as a JPG.');
  // heic2any (needs eval) stays in its sandboxed frame
  expect(await page.evaluate(() => typeof heic2any)).toBe('undefined');
  // Edit with File tools -> Resize pictures gets a JPG
  await pv.locator('[data-act=ftedit]').click();
  const dlg = page.locator('#dlg-ftools');
  await expect(dlg.locator('.ft-held span')).toContainText('IMG_0001.HEIC');
  await dlg.locator('[data-tab=pic]').click();
  await expect(dlg.locator('[data-list=pic] li .n')).toHaveText('IMG_0001.jpg', { timeout: 60000 });
  await dlg.locator('[data-act=resize]').click();
  await expect(dlg.locator('[data-list=out] li')).toHaveCount(1);
  expect(a.errors).toEqual([]);
});

test('a share link page can turn an iPhone photo into a JPG too (its rules allow the HEIC frame)', async ({ browser }) => {
  test.setTimeout(120000);
  const a = await open(browser, 'Laptop');
  const { page } = a;
  await page.goto('/d/abcdefgh#k');
  await page.addScriptTag({ url: '/heic.js?v=1' });
  const w = await page.evaluate(async (f) => {
    const jpg = await window.HeicJpg.toJpg(f);
    if (!jpg) return 0;
    const bmp = await createImageBitmap(jpg);
    return bmp.width;
  }, await heicHandle(page));
  expect(w).toBe(64);
  // get.js shows HEIC photos as 'heic' (not 'photo', which has no preview)
  expect(fs.readFileSync(path.join(ROOT, 'public/get.js'), 'utf8')).toContain("return 'heic';");
});

test('the new words are in all 19 languages, How to Use has the iPhone photos tip everywhere, and What\'s new lists it', async () => {
  const keys = JSON.parse(fs.readFileSync(path.join(__dirname, 'upgrades-1219b.keys.json'), 'utf8'));
  const langs = fs.readdirSync(path.join(ROOT, 'public/lang')).filter((f) => f.endsWith('.js'));
  expect(langs.length).toBe(19);
  for (const f of langs) {
    const pack = require(path.join(ROOT, 'public/lang', f));
    for (const k of keys) {
      expect(pack.strings[k], `${f}: ${k}`).toBeTruthy();
      for (const ph of k.match(/\{\w+\}/g) || []) expect(pack.strings[k], `${f}: ${k}`).toContain(ph);
    }
  }
  const info = fs.readFileSync(path.join(ROOT, 'public/parts/info.html'), 'utf8');
  expect(info).toContain('<span class="em">iPhone photos everywhere:</span>');
  for (const code of [...langs.map((f) => f.replace('.js', '')), 'en']) {
    const page = fs.readFileSync(path.join(ROOT, 'public/pages', code, 'how-to-use.html'), 'utf8');
    expect(page.split('<details id="iphone-photos">').length - 1, code).toBe(1);
  }
  expect(fs.readFileSync(path.join(ROOT, 'public/news.js'), 'utf8')).toContain('how: "iPhone photos everywhere:"');
});
