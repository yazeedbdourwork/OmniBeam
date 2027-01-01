// SEO and GEO of 2026-12-21: 18 more File tools pages in 20 languages (PDF to Word, Video to MP3, Passport photo...),
// each opening its tool; the IndexNow key file that lets the deploy tell Bing and Yandex what changed; and the
// home page data and llms.txt naming the December features (and no longer the removed AI translate and subtitles)
const fs = require('fs');
const path = require('path');
const { test, expect } = require('@playwright/test');
const { openDevice } = require('./helpers');
const { TOOLS, MENU_TOOLS } = require('../tools/tool-pages.js');
const { KEY, urlsFor } = require('../tools/indexnow.js');

const ROOT = path.join(__dirname, '..');
const LANGS = fs.readdirSync(path.join(ROOT, 'public/pages')).filter((d) => fs.statSync(path.join(ROOT, 'public/pages', d)).isDirectory());
const NEW = ['pdf-to-word', 'pdf-to-excel', 'edit-pdf', 'unlock-pdf', 'add-page-numbers', 'redact-pdf', 'video-to-mp3', 'ringtone-maker',
  'vocal-remover', 'reverse-video', 'trim-video', 'compress-image', 'passport-photo', 'blur-face', 'magic-eraser', 'image-to-svg', 'colorize-photo', 'add-watermark'];

test('the 18 new tool pages exist in every language, open their tool and are on the hub and in the sitemap', async ({ request }) => {
  expect(LANGS.length).toBe(20);
  const sitemap = await (await request.get('/sitemap.xml')).text();
  for (const lang of LANGS) {
    const pre = lang === 'en' ? '' : `/${lang}`;
    const hub = await (await request.get(`${pre}/file-tools`)).text();
    for (const slug of NEW) {
      const res = await request.get(`${pre}/${slug}`);
      expect(res.status(), `${lang} ${slug}`).toBe(200);
      const html = await res.text();
      expect(html, `${lang} ${slug}`).toContain(`#tool=${TOOLS[slug]}"`);
      expect((html.match(/<h1>/g) || []).length).toBe(1);
      expect(hub, `${lang} hub ${slug}`).toContain(`${pre}/${slug}"`);
      expect(sitemap, `${lang} ${slug}`).toContain(`${pre}/${slug}<`);
    }
  }
});

test('every #tool= tab on a tool page opens that tool in File tools', async ({ browser }) => {
  const d = await openDevice(browser, 'Tool Pages Laptop', { path: '/#tool=pdfword' });
  try {
    const dlg = d.page.locator('#dlg-ftools');
    await expect(dlg).toBeVisible();
    for (const tab of [...new Set(Object.values(TOOLS))].filter((t) => !MENU_TOOLS.includes(t))) {
      await d.page.evaluate((t) => { document.querySelector('#dlg-ftools').close(); location.hash = `tool=${t}`; }, tab);
      await expect(dlg.locator(`[data-tab="${tab}"]`), tab).toHaveAttribute('aria-selected', 'true');
      await expect(dlg, tab).toBeVisible();
    }
  } finally { await d.close(); }
});

test('IndexNow: the key file is served, and changed files map to their pages', async ({ request }) => {
  const res = await request.get(`/${KEY}.txt`);
  expect(res.status()).toBe(200);
  expect((await res.text()).trim()).toBe(KEY);
  const S = 'https://omnibeam.site';
  const all = [`${S}/`, `${S}/de/`, `${S}/pdf-to-word`, `${S}/de/pdf-to-word`, `${S}/file-tools`];
  expect(urlsFor(['public/pages/de/pdf-to-word.html'], all).sort()).toEqual([`${S}/de/pdf-to-word`, `${S}/llms-full.txt`, `${S}/llms.txt`]);
  expect(urlsFor(['public/index.html'], all)).toEqual(expect.arrayContaining([`${S}/`, `${S}/de/`]));
  expect(urlsFor(['tests/a.test.js', 'README.md'], all)).toEqual([]);
});

test('home page data and llms.txt name the December features, not the removed ones', async ({ request }) => {
  const home = await (await request.get('/')).text();
  const graph = JSON.parse(home.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/)[1])['@graph'];
  const features = graph.find((n) => n['@type'] === 'WebApplication').featureList.join(' | ').toLowerCase();
  for (const w of ['pdf to word', 'magic eraser', 'mp3', 'virus check', 'call links', 'passport photo']) expect(features).toContain(w);
  expect(features).not.toMatch(/make subtitles|translate a file/i);
  const llms = await (await request.get('/llms.txt')).text();
  for (const w of ['PDF to Word', 'ringtone maker', 'call links', '/passport-photo']) expect(llms).toContain(w);
  expect(llms).not.toMatch(/translate a file|through the camera|make subtitles/i);
});
