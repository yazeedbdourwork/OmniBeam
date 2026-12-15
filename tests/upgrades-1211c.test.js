// Seven upgrades of 2026-12-11 (third list, growth and speed): each file tool as its own search page in 20
// languages (/merge-pdf, /remove-background... and the /file-tools hub) that opens the tool straight away
// (#tool=), pages for the phone and computer features (Phone Link and KDE Connect alternatives, phone as a mouse),
// the Mac app (/download/mac, Settings, apps.yml), a "What's new" card for people who used OmniBeam before, a search
// box at the top of the ⋯ menu, and a faster first load (the less used windows moved to later-ui.js).
const fs = require('fs');
const path = require('path');
const { test, expect } = require('@playwright/test');
const { openDevice, menu, settingsTab } = require('./helpers');

const ROOT = path.join(__dirname, '..');
const LANGS = fs.readdirSync(path.join(ROOT, 'public/pages')).filter((d) => fs.statSync(path.join(ROOT, 'public/pages', d)).isDirectory());
const TOOLS = { 'merge-pdf': 'pdf', 'compress-pdf': 'small', 'split-pdf': 'pages', 'sign-pdf': 'sign', 'jpg-to-pdf': 'topdf', 'pdf-to-jpg': 'topics', 'remove-background': 'bg', 'resize-image': 'pic', 'video-to-gif': 'gif', 'compress-video': 'fit' };
const FEATURES = ['phone-link-alternative', 'kde-connect-alternative', 'use-phone-as-mouse'];

let devices = [];
test.afterEach(async () => {
  for (const d of devices) await d.close();
  devices = [];
});
const open = async (browser, name, opts = {}) => { const d = await openDevice(browser, name, opts); devices.push(d); return d; };

test('every file tool has its own page in all 20 languages, with a button that opens the tool', async ({ request }) => {
  expect(LANGS.length).toBe(20);
  for (const lang of LANGS) {
    const pre = lang === 'en' ? '' : `/${lang}`;
    for (const [slug, tab] of Object.entries(TOOLS)) {
      const res = await request.get(`${pre}/${slug}`);
      expect(res.status(), `${lang} ${slug}`).toBe(200);
      const html = await res.text();
      expect(html, `${lang} ${slug}`).toContain(`#tool=${tab}"`);
      expect(html).toContain('"@type":"HowTo"');
    }
    const hub = await (await request.get(`${pre}/file-tools`)).text();
    for (const slug of Object.keys(TOOLS)) expect(hub, `${lang} hub ${slug}`).toContain(`href="${pre}/${slug}"`);
    for (const slug of FEATURES) expect((await request.get(`${pre}/${slug}`)).status(), `${lang} ${slug}`).toBe(200);
  }
  const de = await (await request.get('/de/merge-pdf')).text();
  expect(de).toContain('PDF-Dateien zu einer zusammenfügen');
  const sitemap = await (await request.get('/sitemap.xml')).text();
  for (const slug of [...Object.keys(TOOLS), ...FEATURES, 'file-tools']) expect(sitemap, slug).toContain(`/${slug}<`);
  const llms = await (await request.get('/llms.txt')).text();
  expect(llms).toContain('/remove-background');
  expect(llms).toContain('/download/mac');
});

test('a #tool= link opens File tools on that tool, and the address is tidied', async ({ browser }) => {
  const a = await open(browser, 'Tool Link Laptop', { path: '/#tool=sign' });
  const dlg = a.page.locator('#dlg-ftools');
  await expect(dlg).toBeVisible();
  await expect(dlg.locator('[data-tab="sign"]')).toHaveAttribute('aria-selected', 'true');
  expect(await a.page.evaluate(() => location.hash)).toBe('');
  // An unknown tool does nothing
  await a.page.evaluate(() => { document.querySelector('#dlg-ftools').close(); location.hash = 'tool=nope'; });
  await a.page.waitForTimeout(500);
  await expect(dlg).toBeHidden();
});

test('the ⋯ menu has a search box: menu items, file tools and How to Use', async ({ browser }) => {
  const a = await open(browser, 'Find Laptop');
  await a.page.locator('#btn-menu').click();
  const box = a.page.locator('#menu-find');
  await expect(box).toBeVisible();
  await box.fill('pdf');
  const hit = a.page.locator('#menu .find-hit[data-tool="sign"]');
  await expect(hit).toBeVisible();
  await expect(a.page.locator('#menu .find-hit[data-how="pdf"]')).toBeVisible();
  // Items that don't match are hidden
  await expect(a.page.locator('#menu-tour')).toBeHidden();
  await hit.click();
  await expect(a.page.locator('#dlg-ftools [data-tab="sign"]')).toHaveAttribute('aria-selected', 'true');
  await a.page.evaluate(() => document.querySelector('#dlg-ftools').close());
  // Opened again, the box is empty and every item is back
  await a.page.locator('#btn-menu').click();
  await expect(box).toHaveValue('');
  await expect(a.page.locator('#menu-g-help')).toBeVisible();
  await expect(a.page.locator('#menu-tour')).not.toHaveClass(/find-miss/);
  await box.fill('mouse');
  await a.page.locator('#menu .find-hit[data-how="mouse"]').click();
  await expect(a.page.locator('#dlg-how')).toBeVisible();
  await expect(a.page.locator('#dlg-how .how-search')).toHaveValue('mouse');
});

// The newest release's date (app.js NEWS_ID moves with each release)
const NEWS_ID = fs.readFileSync(path.join(ROOT, 'public/app.js'), 'utf8').match(/const NEWS_ID = '([^']+)'/)[1];
test("What's new: shown once to someone who used OmniBeam before, never to a first visit", async ({ browser }) => {
  const old = await open(browser, 'News Old', { storage: { 'omnibeam-news': null, 'omnibeam-history': '[]' } });
  const card = old.page.locator('#news-card');
  await expect(card).toBeVisible({ timeout: 15000 });
  await expect(card.locator('.news-list li')).toHaveCount((fs.readFileSync(path.join(ROOT, 'public/news.js'), 'utf8').match(/\{ text: /g) || []).length);
  await card.locator('.news-ok').click();
  await expect(card).toBeHidden();
  expect(await old.page.evaluate(() => localStorage.getItem('omnibeam-news'))).toBe(NEWS_ID);
  // From the ⋯ menu at any time
  await menu(old.page, 'menu-news');
  await expect(card).toBeVisible();

  const fresh = await open(browser, 'News New', { storage: { 'omnibeam-news': null } });
  await fresh.page.waitForTimeout(6000);
  await expect(fresh.page.locator('#news-card')).toBeHidden();
  expect(await fresh.page.evaluate(() => localStorage.getItem('omnibeam-news'))).toBe(NEWS_ID);
});

test('faster first load: the less used windows come from later-ui.js, loaded after the page', async ({ browser }) => {
  const app = fs.readFileSync(path.join(ROOT, 'public/app.js'), 'utf8');
  const later = fs.readFileSync(path.join(ROOT, 'public/later-ui.js'), 'utf8');
  expect(app.length).toBeLessThan(500 * 1024);
  for (const f of ['openHistory', 'askAccept', 'showReceived', 'openActions', 'openMeDialog', 'exportHistory']) {
    expect(app, f).toMatch(new RegExp(`function ${f}\\(\\.\\.\\.args\\) \\{ return laterUi\\('${f}'`));
    expect(later, f).toContain(`function ${f}(`);
  }
  expect(app).toContain("'/later-ui.js?v=");
  const a = await open(browser, 'Later Laptop');
  // Warmed while idle, and a window from it opens
  await expect.poll(() => a.page.evaluate(() => !!window.LaterUi), { timeout: 15000 }).toBe(true);
  await a.page.locator('#btn-history').click();
  await expect(a.page.locator('#dlg-history')).toBeVisible();
});

test('the Mac app: a download link, a Settings entry and a build in the apps workflow', async ({ browser, request }) => {
  const res = await request.get('/download/mac', { maxRedirects: 0 });
  expect(res.status()).toBe(302);
  expect(res.headers().location).toMatch(/OmniBeam\.dmg$/);
  const a = await open(browser, 'Mac Settings');
  await menu(a.page, 'btn-settings');
  await settingsTab(a.page, 'apps');
  await expect(a.page.locator('#apps-mac')).toBeVisible();
  await expect(a.page.locator('#apps-mac a[href="/download/mac"]')).toBeVisible();
  const yml = fs.readFileSync(path.join(ROOT, '.github/workflows/apps.yml'), 'utf8');
  expect(yml).toContain('macos-latest');
  expect(yml).toContain('OmniBeam.dmg');
  const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'apps/windows/package.json'), 'utf8'));
  expect(pkg.build.mac.target[0].target || pkg.build.mac.target).toBeTruthy();
  const input = require('../apps/windows/pcinput.js');
  expect(typeof input.stop).toBe('function');
});

test('the new words are in all 20 languages, and How to Use has the three new entries', async ({ request }) => {
  const keys = JSON.parse(fs.readFileSync(path.join(__dirname, 'upgrades-1211c.keys.json'), 'utf8'));
  const langs = fs.readdirSync(path.join(ROOT, 'public/lang')).filter((f) => f.endsWith('.js'));
  expect(langs.length).toBe(19);
  const code = ['app.js', 'later-ui.js', 'news.js'].map((f) => fs.readFileSync(path.join(ROOT, 'public', f), 'utf8')).join('\n');
  // (What's new items, ending with a full stop, are replaced with each release: only their words must stay)
  for (const k of keys.filter((k) => !k.endsWith(':') && !k.endsWith('.') && k.length < 60)) expect(code, k).toContain(k.includes('“') ? k.split('“')[0] : k);
  for (const f of langs) {
    const pack = require(path.join(ROOT, 'public/lang', f));
    for (const k of keys) expect(pack.strings[k], `${f}: ${k}`).toBeTruthy();
  }
  const html = await (await request.get('/how-to-use')).text();
  for (const id of ['find-feature', 'whats-new', 'mac-app']) expect(html, id).toContain(`id="${id}"`);
});
