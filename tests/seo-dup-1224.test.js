// 2026-12-24: Search Console said "Duplicate, Google chose different canonical than user" for tool pages. They were the
// same template with only the tool name changed (~80% the same words) and all ended with the same "More free tools"
// list. Each tool page now has its own steps, uses, tips and questions (tools/page-texts) and links to tools of its own
// kind. These checks keep new tool pages from sliding back into near copies of each other.
const fs = require('fs');
const path = require('path');
const { test, expect } = require('@playwright/test');
const { TOOLS, relatedTools } = require('../tools/tool-pages.js');

const ROOT = path.join(__dirname, '..');
const PAGES = path.join(ROOT, 'public/pages');
const LANGS = fs.readdirSync(PAGES).filter((d) => fs.statSync(path.join(PAGES, d)).isDirectory());

function toolPages(lang) {
  const out = {};
  for (const f of fs.readdirSync(path.join(PAGES, lang))) {
    const s = fs.readFileSync(path.join(PAGES, lang, f), 'utf8');
    if (/^kind: tool$/m.test(s)) out[f.replace(/\.html$/, '')] = s;
  }
  return out;
}

// Share of 8-character pieces two texts have in common (Jaccard), on the visible text of the page body
function pieces(html) {
  const t = html.replace(/^<!--[\s\S]*?-->/, '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').toLowerCase();
  const set = new Set();
  for (let i = 0; i + 8 <= t.length; i += 3) set.add(t.slice(i, i + 8));
  return set;
}
function similar(a, b) {
  let both = 0;
  for (const x of a) if (b.has(x)) both++;
  return both / (a.size + b.size - both);
}

test('tool pages in each language are not near copies of each other', () => {
  expect(LANGS.length).toBe(20);
  for (const lang of LANGS) {
    const pages = toolPages(lang);
    const slugs = Object.keys(pages);
    expect(slugs.length, lang).toBe(Object.keys(TOOLS).length);
    const sets = Object.fromEntries(slugs.map((s) => [s, pieces(pages[s])]));
    for (let i = 0; i < slugs.length; i++) {
      for (let j = i + 1; j < slugs.length; j++) {
        const v = similar(sets[slugs[i]], sets[slugs[j]]);
        expect(v, `${lang}: ${slugs[i]} and ${slugs[j]} are ${Math.round(v * 100)}% the same`).toBeLessThan(0.5);
      }
    }
  }
});

test('every tool page has its own uses and tips, and links to tools of its own kind', async ({ request }) => {
  for (const lang of LANGS) {
    const pages = toolPages(lang);
    for (const [slug, s] of Object.entries(pages)) {
      expect(s, `${lang} ${slug}`).toMatch(/<h2>[^<]+<\/h2>\n<ul>\n<li>[^<]+<\/li>\n<li>[^<]+<\/li>\n<li>[^<]+<\/li>\n<\/ul>/);
      expect(s, `${lang} ${slug}`).toContain(`related: ${relatedTools(slug).join(',')}`);
    }
  }
  const lists = new Set();
  for (const slug of ['merge-pdf', 'trim-video', 'passport-photo', 'merge-audio']) {
    const html = await (await request.get(`/${slug}`)).text();
    const list = html.slice(html.lastIndexOf('<ul class="guide-list">'));
    const links = [...list.matchAll(/<a href="\/([^"]+)"/g)].map((m) => m[1]).slice(0, 8);
    expect(links, slug).toEqual(relatedTools(slug).slice(0, 8));
    lists.add(links.join());
  }
  expect(lists.size).toBe(4);
});
