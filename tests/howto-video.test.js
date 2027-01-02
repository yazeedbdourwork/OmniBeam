// How to Use: every feature has its own short video (public/media/how/<feature>.mp4: the real app doing it, English
// voice) under that feature's title, with captions in the page's language from public/media/how/cc-<lang>.json. A
// picture until pressed (no video bytes before), then it plays in place. The AMP copy keeps only the picture as a link
// (no <video>, no script). The in-app How to Use window has a ▶ button on the tips that have a video.
const fs = require('fs');
const path = require('path');
const { test, expect } = require('@playwright/test');

const PAGES = path.join(__dirname, '..', 'public', 'pages');
const MEDIA = path.join(__dirname, '..', 'public', 'media', 'how');
const LANGS = fs.readdirSync(PAGES).filter((d) => /^[a-z]{2}$/.test(d));

test('every feature on every How to Use page has its video, the files exist and the captions are there', () => {
  expect(LANGS.length).toBe(20);
  const en = fs.readFileSync(path.join(PAGES, 'en', 'how-to-use.html'), 'utf8');
  const features = [...new Set([...en.matchAll(/<details id="([a-z0-9-]+)">/g)].map((m) => m[1]))];
  expect(features.length).toBeGreaterThan(300);
  for (const code of LANGS) {
    const p = fs.readFileSync(path.join(PAGES, code, 'how-to-use.html'), 'utf8');
    const cc = JSON.parse(fs.readFileSync(path.join(MEDIA, `cc-${code}.json`), 'utf8'));
    for (const f of features) {
      const block = p.match(new RegExp(`<details id="${f}">\\s*<summary>[\\s\\S]*?</summary>\\s*(<a class="howto-video"[^>]*>)`));
      expect(block, `${code} ${f}`).toBeTruthy();
      expect(block[1]).toBe(`<a class="howto-video" href="/media/how/${f}.mp4?v=1" data-f="${f}">`);
      expect(cc[f] && cc[f].length, `${code} ${f} captions`).toBeGreaterThan(0);
    }
    expect(p, code).toContain('<script src="/howto-video.js?v=2" defer></script>');
    expect(p, code).not.toContain('/media/f-');
  }
  for (const f of features) for (const ext of ['mp4', 'webp']) expect(fs.existsSync(path.join(MEDIA, `${f}.${ext}`)), `${f}.${ext}`).toBe(true);
});

test('a feature video is a picture until pressed, then plays in place with captions in the page language', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const mp4 = [];
  page.on('request', (r) => { if (/\.mp4/.test(r.url())) mp4.push(r.url()); });
  await page.goto('/fr/how-to-use');
  const album = page.locator('#event-album');
  await album.locator('summary').click();
  const link = album.locator('a.howto-video');
  await expect(link).toHaveAttribute('href', '/media/how/event-album.mp4?v=1');
  await expect(link.locator('img')).toBeVisible();
  expect(mp4).toEqual([]);
  await link.click();
  const video = album.locator('.howto-video video');
  await expect(video).toBeVisible();
  await expect(video).toHaveAttribute('src', /\/media\/how\/event-album\.mp4\?v=1$/);
  await expect.poll(() => mp4.length).toBeGreaterThan(0);
  await expect.poll(() => video.evaluate((v) => (v.textTracks[0] ? `${v.textTracks[0].language}:${v.textTracks[0].mode}:${v.textTracks[0].cues.length > 0}` : ''))).toBe('fr:showing:true');
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  const range = await page.request.get('/media/how/event-album.mp4?v=1', { headers: { Range: 'bytes=0-99' } });
  expect(range.status()).toBe(206);
  const amp = await (await page.request.get('/amp/fr/how-to-use')).text();
  expect(amp).toContain('/media/how/event-album.webp');
  expect(amp).not.toContain('<video');
  expect(amp).not.toContain('howto-video.js');
});

test('the in-app How to Use window plays a tip\'s video under it', async ({ page }) => {
  await page.addInitScript(() => { try { localStorage.setItem('omnibeam-tour', 'done'); localStorage.setItem('omnibeam-rights', '1'); localStorage.setItem('omnibeam-news', '9999'); } catch {} });
  await page.goto('/ar/');
  await page.waitForFunction(() => typeof window.loadInfoDialogs === 'function');
  await page.evaluate(() => window.loadInfoDialogs().then(() => document.getElementById('dlg-how').showModal()));
  const dlg = page.locator('#dlg-how');
  await expect(dlg).toBeVisible();
  expect(await dlg.locator('.how-play').count()).toBeGreaterThan(250);
  await dlg.locator('.how-group').first().locator('summary').click();
  const play = dlg.locator('.how-play[data-f="nearby"]');
  await expect(play).toHaveAttribute('aria-label', /.+/);
  await play.click();
  const video = dlg.locator('.howto-video video');
  await expect(video).toBeVisible();
  await expect(video).toHaveAttribute('src', '/media/how/nearby.mp4?v=1');
  await expect.poll(() => video.evaluate((v) => (v.textTracks[0] ? v.textTracks[0].language : ''))).toBe('ar');
});
