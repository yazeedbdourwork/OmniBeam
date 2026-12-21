// Tells Bing, Yandex, Seznam, Naver and the other IndexNow search engines which pages changed, so they crawl them
// within minutes instead of days (2026-12-21). Run by the deploy (.github/workflows/deploy.yml) after the new build
// is live:
//   node tools/indexnow.js [changed.txt]
// changed.txt lists the files changed since the last deploy (one per line). Without it (the first deploy, or
// "Send everything") every page in the live sitemap is sent. The key file public/<KEY>.txt proves the site is ours.
// Never fails the deploy: a refused or unreachable IndexNow only prints a warning.
'use strict';
const fs = require('fs');
const path = require('path');

const SITE = 'https://omnibeam.site';
const KEY = 'd1f38c61d56a429eb46dcb090ef145d7';
const MAX = 10000; // IndexNow's limit for one request

// Which live addresses a changed file stands for. A change to the home page, its texts or server.js (which builds
// every page's head, JSON-LD and llms.txt) counts as a change to the home pages; a guide or tool page file
// (public/pages/<lang>/<slug>.html) is that page.
function urlsFor(files, all) {
  const out = new Set();
  const homes = all.filter((u) => /^https:\/\/omnibeam\.site\/([a-z]{2}\/)?$/.test(u));
  for (const f of files) {
    if (/^public\/(index\.html|lang\/|style\.css)|^server\.js$/.test(f)) homes.forEach((u) => out.add(u));
    const m = f.match(/^public\/pages\/([a-z]{2})\/([a-z0-9-]+)\.html$/);
    if (m) {
      const url = `${SITE}${m[1] === 'en' ? '' : `/${m[1]}`}/${m[2]}`;
      if (all.includes(url)) out.add(url);
    }
    if (f === 'public/pages/ui.json') all.filter((u) => /\/(file-tools|guides|compare|blog)$/.test(u)).forEach((u) => out.add(u));
  }
  if (out.size) [`${SITE}/llms.txt`, `${SITE}/llms-full.txt`].forEach((u) => out.add(u));
  return [...out];
}

async function main() {
  const listFile = process.argv[2];
  const sitemap = await (await fetch(`${SITE}/sitemap.xml`)).text();
  const all = [...sitemap.matchAll(/<loc>([^<]+)<\/loc>/g)].map(([, u]) => u);
  const files = listFile && fs.existsSync(listFile) ? fs.readFileSync(listFile, 'utf8').split('\n').map((s) => s.trim()).filter(Boolean) : null;
  const urls = (files ? urlsFor(files, all) : all).slice(0, MAX);
  if (!urls.length) { console.log('IndexNow: no page changed, nothing to send.'); return; }
  const res = await fetch('https://api.indexnow.org/indexnow', {
    method: 'POST', headers: { 'Content-Type': 'application/json; charset=utf-8' },
    body: JSON.stringify({ host: 'omnibeam.site', key: KEY, keyLocation: `${SITE}/${KEY}.txt`, urlList: urls }),
  });
  // 200 and 202 both mean accepted
  if (res.ok) console.log(`IndexNow: sent ${urls.length} address${urls.length === 1 ? '' : 'es'} (HTTP ${res.status}).`);
  else console.log(`::warning::IndexNow answered HTTP ${res.status}: ${(await res.text()).slice(0, 300)}`);
}
if (require.main === module) main().catch((e) => console.log(`::warning::IndexNow failed: ${e.message}`));
module.exports = { KEY, urlsFor };
// The key file must exist, or every engine refuses the list
if (!fs.existsSync(path.join(__dirname, '..', 'public', `${KEY}.txt`))) throw new Error(`public/${KEY}.txt is missing`);
