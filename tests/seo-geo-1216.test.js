// SEO and GEO check of 2026-12-16: every page in the sitemap has a title and description that fit in search results,
// list pages carry an ItemList, the home page's data names all four apps, and llms.txt covers the newer features
const { test, expect } = require('@playwright/test');

const ld = (html) => JSON.parse(html.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/)[1])['@graph'];
const decode = (s) => s.replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');

test('every sitemap page: title up to 65 characters, description up to 165', async ({ request }) => {
  test.setTimeout(5 * 60 * 1000);
  const sitemap = await (await request.get('/sitemap.xml')).text();
  const urls = [...sitemap.matchAll(/<loc>https?:\/\/[^/]+(\/[^<]*)<\/loc>/g)].map((m) => m[1]);
  expect(urls.length).toBeGreaterThan(1000);
  const bad = [];
  for (let i = 0; i < urls.length; i += 8) {
    await Promise.all(urls.slice(i, i + 8).map(async (u) => {
      const html = await (await request.get(u)).text();
      const title = [...decode((html.match(/<title>([^<]*)<\/title>/) || [])[1] || '')];
      const desc = [...decode((html.match(/<meta name="description" content="([^"]*)"/) || [])[1] || '')];
      if (!title.length || title.length > 65) bad.push(`${u} title ${title.length}`);
      if (desc.length < 20 || desc.length > 165) bad.push(`${u} description ${desc.length}`);
    }));
  }
  expect(bad).toEqual([]);
});

test('list pages are a CollectionPage with an ItemList of what they list', async ({ request }) => {
  for (const [p, first] of [['/file-tools', '/merge-pdf'], ['/de/file-tools', '/de/merge-pdf'], ['/guides', null], ['/compare', null]]) {
    const graph = ld(await (await request.get(p)).text());
    expect(graph[0]['@type'], p).toBe('CollectionPage');
    const list = graph.find((n) => n['@type'] === 'ItemList');
    expect(list.numberOfItems, p).toBeGreaterThan(3);
    expect(list.itemListElement.length).toBe(list.numberOfItems);
    if (first) expect(list.itemListElement[0].url, p).toMatch(new RegExp(`${first}$`));
  }
});

test('home page data names the Android, Windows, Linux and Mac apps and the newer features', async ({ request }) => {
  const graph = ld(await (await request.get('/')).text());
  const apps = graph.filter((n) => /^OmniBeam for /.test(n.name || '')).map((n) => n.operatingSystem);
  expect(apps).toEqual(expect.arrayContaining(['Android', 'Windows', 'Linux', 'macOS']));
  const features = graph.find((n) => n['@type'] === 'WebApplication').featureList.join(' ');
  for (const w of ['On-device AI', 'Sign a PDF by link', 'RAR', 'Secret notes']) expect(features).toContain(w);
});

test('llms.txt key facts cover the newer features', async ({ request }) => {
  const llms = await (await request.get('/llms.txt')).text();
  for (const w of ['Phone and computer together', 'On-device AI', 'only one email address', 'secret notes', 'Wake-on-LAN']) expect(llms).toContain(w);
});
