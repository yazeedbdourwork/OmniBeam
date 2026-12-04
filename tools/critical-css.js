#!/usr/bin/env node
// Makes public/critical.json ({ fp, css }): the part of style.css that the home page needs for its first paint (the top bar,
// the main area, fonts and colour variables). The server puts only this part inside the page and loads the full
// style.css with a <link> near the end of <body>, so the page is smaller and nothing blocks the first paint.
// Dialogs and the ⋯ menu use the full file (it has loaded long before anyone opens them: app.js only
// runs once it has).
//
//   node tools/critical-css.js
//
// Run it again whenever style.css or index.html changes (tests/critical-css.test.js says so). "fp" is a
// fingerprint of both files (style.css minified, as the upload zip ships it); when it doesn't match, the server
// ignores the file and puts the whole style.css in the page as before, so a stale file can never break the page.
// JSON, not .css: the upload zip minifies .css files, which would change them.
// Needs Playwright's Chromium (npx playwright install chromium); CHROMIUM_PATH picks another browser binary.
'use strict';
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const PUBLIC = path.join(__dirname, '..', 'public');
const OUT = path.join(PUBLIC, 'critical.json');

// The same minifier as server.js minifyCss
function minifyCss(css) {
  const keep = [];
  const out = String(css)
    .replace(/"(?:[^"\\\n]|\\.)*"|'(?:[^'\\\n]|\\.)*'|url\([^)]*\)/g, (m) => `\u0000${keep.push(m) - 1}\u0000`)
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/\s+/g, ' ')
    .replace(/\s*([{};,>])\s*/g, '$1')
    .replace(/:\s+/g, ':')
    .replace(/;}/g, '}')
    .trim();
  return out.replace(/\u0000(\d+)\u0000/g, (m, i) => keep[i]);
}

// The fingerprint the server compares (criticalCss there). style.css minified, so the readable file here and the
// minified one on the host give the same fingerprint.
function fingerprint(dir = PUBLIC) {
  return crypto.createHash('sha1').update(minifyCss(fs.readFileSync(path.join(dir, 'style.css'), 'utf8')))
    .update(fs.readFileSync(path.join(dir, 'index.html'))).digest('hex').slice(0, 16);
}

// Splits minified CSS into a tree: { prelude, body } for blocks (children for @media/@supports/@layer/@container),
// { text } for statements like @import
function parse(css) {
  let i = 0;
  const block = () => {
    const items = [];
    while (i < css.length && css[i] !== '}') {
      let start = i, depth = 0, quote = null;
      for (; i < css.length; i++) {
        const c = css[i];
        if (quote) { if (c === '\\') i++; else if (c === quote) quote = null; continue; }
        if (c === '"' || c === "'") quote = c;
        else if (c === '(') depth++;
        else if (c === ')') depth--;
        else if (!depth && (c === '{' || c === ';' || c === '}')) break;
      }
      const prelude = css.slice(start, i).trim();
      if (css[i] === ';') { i++; if (prelude) items.push({ text: prelude + ';' }); continue; }
      if (css[i] === '}' || i >= css.length) { if (prelude) items.push({ text: prelude }); break; }
      i++; // {
      if (/^@(media|supports|layer|container|document)\b/i.test(prelude)) {
        const children = block();
        i++; // }
        items.push({ prelude, children });
      } else {
        const bodyStart = i;
        let d = 0; quote = null;
        for (; i < css.length; i++) {
          const c = css[i];
          if (quote) { if (c === '\\') i++; else if (c === quote) quote = null; continue; }
          if (c === '"' || c === "'") quote = c;
          else if (c === '{') d++;
          else if (c === '}') { if (!d) break; d--; }
        }
        items.push({ prelude, body: css.slice(bodyStart, i) });
        i++; // }
      }
    }
    return items;
  };
  return block();
}

// Every selector of every style rule, in order (the browser says which ones the page uses)
function selectors(items, list = []) {
  for (const it of items) {
    if (it.children) selectors(it.children, list);
    else if (it.body !== undefined && !it.prelude.startsWith('@')) it.sel = list.push(it.prelude) - 1;
  }
  return list;
}

function build(items, used, keyframes) {
  let out = '';
  for (const it of items) {
    if (it.children) {
      const inner = build(it.children, used, keyframes);
      if (inner) out += `${it.prelude}{${inner}}`;
    } else if (it.text !== undefined) {
      if (/^@(charset|import)/i.test(it.text)) out += it.text;
    } else if (/^@font-face/i.test(it.prelude) || /^@property/i.test(it.prelude)) out += `${it.prelude}{${it.body}}`;
    else if (/^@(-webkit-)?keyframes\s+/i.test(it.prelude)) {
      const name = it.prelude.replace(/^@(-webkit-)?keyframes\s+/i, '').trim();
      if (keyframes.has(name)) out += `${it.prelude}{${it.body}}`;
    } else if (it.prelude.startsWith('@')) continue; // @page and the like: not needed for the first paint
    else if (used[it.sel]) out += `${it.prelude}{${it.body}}`;
  }
  return out;
}

async function main() {
  let chromium;
  try { ({ chromium } = require('@playwright/test')); } catch { ({ chromium } = require('playwright')); }
  const css = minifyCss(fs.readFileSync(path.join(PUBLIC, 'style.css'), 'utf8'));
  const tree = parse(css);
  const list = selectors(tree);
  // The page without its scripts (what is on screen before app.js runs), styles left out: only selectors are tested
  const html = fs.readFileSync(path.join(PUBLIC, 'index.html'), 'utf8')
    .replace(/<script\b[\s\S]*?<\/script>/g, '')
    .replace(/<link rel="stylesheet"[^>]*>/g, '')
    // The support links the server shows when SUPPORT_URL is set
    .replace(/(class="[^"]*\bsupport-(?:btn|link)\b[^"]*"[^>]*?) hidden>/g, '$1>')
    // The social media icons the server puts in the footer (socialLinks)
    .replace('<!--social-links-->', '<nav class="social-links"><a href="#"><svg viewBox="0 0 24 24"><path d="M0 0"/></svg></a></nav>');
  const browser = await chromium.launch(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {});
  const page = await browser.newPage();
  await page.route('**/*', (route) => route.abort());
  await page.setContent(html, { waitUntil: 'domcontentloaded' });
  const used = await page.evaluate((list) => {
    // Shown before app.js runs: everything except the dialogs and the ⋯ menu (the windows are below the full styles'
    // <link>, so the browser draws it only once style.css is there)
    const early = (el) => !el.closest('dialog, #menu');
    const test = (sel) => {
      const s = sel
        // Theme, style, text size, TV mode, right-to-left… are set on <html> or <body>: keep those rules whatever they are
        .replace(/(^|[\s>+~(,])(html|:root)((\[[^\]]*\])|(\.[\w-]+)|(:not\([^)]*\)))+/g, '$1$2')
        .replace(/(^|[\s>+~(,])body((\[[^\]]*\])|(\.[\w-]+)|(:not\([^)]*\)))+/g, '$1body')
        .replace(/::?(before|after|placeholder|selection|marker|backdrop|first-letter|first-line|file-selector-button|-webkit-[\w-]+|-moz-[\w-]+)(\([^)]*\))?/g, '')
        .replace(/:(hover|focus|focus-visible|focus-within|active|visited|target|checked|disabled|enabled|invalid|valid|placeholder-shown|autofill|-webkit-[\w-]+|-moz-[\w-]+)\b/g, '')
        // a combinator left with nothing after it (its pseudo-element was taken out): any element
        .replace(/([>+~(])\s*(?=\)|$)/g, '$1*')
        .trim();
      if (!s || s === '*') return true;
      try { return [...document.querySelectorAll(s)].some(early); } catch { return true; } // unknown to Chromium: keep it
    };
    return list.map((sel) => sel.split(/,(?![^(]*\))/).some(test));
  }, list);
  await browser.close();
  // Animations used by the kept rules
  const kept = build(tree, used, new Set());
  const keyframes = new Set();
  for (const m of kept.matchAll(/animation(?:-name)?:([^;}]+)/g)) for (const w of m[1].split(/[\s,]+/)) keyframes.add(w);
  const out = build(tree, used, keyframes);
  fs.writeFileSync(OUT, JSON.stringify({ about: 'Made by tools/critical-css.js from style.css and index.html. Do not edit.', fp: fingerprint(), css: out }) + '\n');
  console.log(`critical.json: ${out.length} bytes of CSS (style.css ${css.length}), ${used.filter(Boolean).length} of ${list.length} rules`);
}

module.exports = { fingerprint, minifyCss };
if (require.main === module) main().catch((err) => { console.error(err); process.exit(1); });
