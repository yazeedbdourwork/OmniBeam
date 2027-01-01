// Makes the File tools pages (/merge-pdf, /compress-pdf…, listed on /file-tools) and the pages about using a phone
// and a computer together (/phone-link-alternative, /kde-connect-alternative, /use-phone-as-mouse), in every
// language, from the texts in tools/page-texts/<lang>.json (2026-12-11). Run it after changing those texts:
//   node tools/tool-pages.js
// It writes public/pages/<lang>/<slug>.html and the File tools hub's words into public/pages/ui.json. Each tool page
// has a button that opens OmniBeam with that tool (/#tool=<tab>, openToolFromLink in app.js).
'use strict';
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const PAGES = path.join(ROOT, 'public', 'pages');
const UPDATED = '2026-12-11';
// slug -> File tools tab (ftools.js CATS)
const TOOLS = {
  'merge-pdf': 'pdf', 'compress-pdf': 'small', 'split-pdf': 'pages', 'sign-pdf': 'sign', 'jpg-to-pdf': 'topdf', 'pdf-to-jpg': 'topics',
  'remove-background': 'bg', 'resize-image': 'pic', 'video-to-gif': 'gif', 'compress-video': 'fit',
  // 2026-12-21: the most searched tools added since (PDF to Word, MP3, passport photo...), each its own page
  'pdf-to-word': 'pdfword', 'pdf-to-excel': 'pdfxls', 'edit-pdf': 'pdfedit', 'unlock-pdf': 'pdflock', 'add-page-numbers': 'pnum',
  'redact-pdf': 'redact', 'video-to-mp3': 'mp3', 'ringtone-maker': 'ring', 'vocal-remover': 'karaoke', 'reverse-video': 'rev',
  'trim-video': 'vid', 'compress-image': 'kb', 'passport-photo': 'passport', 'blur-face': 'faces', 'magic-eraser': 'erase',
  'image-to-svg': 'svg', 'colorize-photo': 'colour', 'add-watermark': 'mark',
  // 2026-12-21: HEIC to JPG, File hash checker, My IP and WebRTC test, Clean up text (super12.js)
  'heic-to-jpg': 'heic', 'hash-checker': 'hash', 'what-is-my-ip': 'myip', 'json-formatter': 'txclean',
  // 2026-12-22: Change sound format, Join sounds, Mark up a picture (super13.js)
  'audio-converter': 'sconv', 'merge-audio': 'sjoin', 'annotate-image': 'markup',
  // 2027-01-01: the seven new tools (super18.js) and five earlier ones that had no page yet
  'meme-generator': 'meme', 'signature-generator': 'sig', 'extract-images-from-pdf': 'pdfimg', 'exif-viewer': 'exif',
  'barcode-generator': 'barcode', 'voice-recorder': 'rec', 'word-counter': 'words',
  'password-generator': 'pass', 'invoice-generator': 'invoice', 'resume-builder': 'cv', 'video-converter': 'vconv', 'favicon-generator': 'favicon',
  // 2027-01-02: the 2027-01-01 b tools (super19.js) and the form and quiz (forms.js, quiz.js: not File tools, see MENU_TOOLS)
  'certificate-maker': 'cert', 'youtube-thumbnail-maker': 'thumb', 'invitation-maker': 'invite', 'rsvp-form': 'form', 'quiz-maker': 'quiz',
};
// Tools opened from the ⋯ menu, not from File tools (openToolFromLink in app.js knows them)
const MENU_TOOLS = ['form', 'quiz'];
// Every tool page got its own steps, uses, "Good to know" and second question on this day (page-texts tools.<slug>:
// step2, step3, uses, more, q2, a2; priv and send ('' = none) may replace the shared ones too)
const TEXTS_UPDATED = '2026-12-24';
// Pages first written later than that (their own date)
const ADDED = {};
for (const slug of Object.keys(TOOLS).slice(35)) ADDED[slug] = '2027-01-01';
for (const slug of ['certificate-maker', 'youtube-thumbnail-maker', 'invitation-maker', 'rsvp-form', 'quiz-maker']) ADDED[slug] = '2027-01-02';
// Tools of the same kind link to each other at the end of a page (2026-12-24): before, every tool page listed the same
// first eight tools, and with the shared texts that made the pages so alike that Google folded them together
// ("Duplicate, Google chose different canonical than user")
const FAMILIES = [
  ['merge-pdf', 'compress-pdf', 'split-pdf', 'sign-pdf', 'jpg-to-pdf', 'pdf-to-jpg', 'pdf-to-word', 'pdf-to-excel', 'edit-pdf', 'unlock-pdf', 'add-page-numbers', 'redact-pdf', 'extract-images-from-pdf', 'signature-generator'],
  ['remove-background', 'resize-image', 'compress-image', 'passport-photo', 'blur-face', 'magic-eraser', 'image-to-svg', 'colorize-photo', 'add-watermark', 'heic-to-jpg', 'annotate-image', 'meme-generator', 'exif-viewer', 'favicon-generator', 'youtube-thumbnail-maker'],
  ['video-to-gif', 'compress-video', 'trim-video', 'reverse-video', 'video-to-mp3', 'video-converter'],
  ['audio-converter', 'merge-audio', 'video-to-mp3', 'ringtone-maker', 'vocal-remover', 'voice-recorder'],
  ['hash-checker', 'what-is-my-ip', 'json-formatter', 'word-counter', 'password-generator', 'barcode-generator'],
  ['invoice-generator', 'resume-builder', 'signature-generator', 'barcode-generator', 'word-counter', 'certificate-maker'],
  ['rsvp-form', 'invitation-maker', 'quiz-maker', 'certificate-maker', 'youtube-thumbnail-maker'],
];
const RELATED_MAX = 8;
function relatedTools(slug) {
  const out = [];
  const add = (s) => { if (s !== slug && !out.includes(s) && out.length < RELATED_MAX) out.push(s); };
  const own = FAMILIES.filter((f) => f.includes(slug));
  // Its own kind first, starting after itself so neighbouring pages don't all show the same few
  for (const f of own) { const i = f.indexOf(slug); [...f.slice(i + 1), ...f.slice(0, i)].slice(0, 6).forEach(add); }
  // Then one or two of every other kind
  for (let round = 0; out.length < RELATED_MAX && round < 3; round++) {
    for (const f of FAMILIES) if (!own.includes(f)) add(f[(Object.keys(TOOLS).indexOf(slug) + round) % f.length]);
  }
  return out;
}
const FEATURES = ['phone-link-alternative', 'kde-connect-alternative', 'use-phone-as-mouse'];
const UI_KEYS = ['file-tools', 'file-toolsTitle', 'file-toolsDescription', 'file-toolsHeading', 'file-toolsLead', 'file-toolsOutro', 'moreTools'];

const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const fill = (s, vars) => String(s).replace(/\{(\w+)\}/g, (m, k) => (k in vars ? vars[k] : m));
// Search results show about 60-65 characters of a title and 155-165 of a description; longer ones are cut off and
// SEO checkers flag them (2026-12-16). A title that is too long falls back to a shorter form; a description loses
// whole sentences from its end (never below 70 characters), and only then is cut at a word.
const TITLE_MAX = 65;
const DESC_MAX = 160;
const len = (s) => [...String(s)].length;
function fitTitle(...tries) {
  for (const t of tries) if (t && len(t) <= TITLE_MAX) return t;
  const t = tries[0];
  // The part before the last ", " or " : " that fits ("Phone Link Alternative for Android and iPhone, Free in the Browser")
  for (const sep of [', ', ' : ', ': ', ' – ', ' - ', '، ', '，', '、']) {
    const i = t.lastIndexOf(sep, TITLE_MAX);
    if (i >= 25) return t.slice(0, i).trim();
  }
  return [...t].slice(0, TITLE_MAX - 1).join('').replace(/\s+\S*$/, '') + '…';
}
function fitDesc(...tries) {
  for (const t of tries) if (len(String(t).trim()) <= DESC_MAX) return String(t).trim();
  let d = String(tries[0]).trim();
  const parts = d.match(/[^.!?。！？।۔]+[.!?。！？।۔]+\s*/g) || [d];
  while (parts.length > 1 && len(parts.join('').trim()) > DESC_MAX && len(parts.slice(0, -1).join('').trim()) >= 70) parts.pop();
  const out = parts.join('').trim();
  if (len(out) <= DESC_MAX) return out;
  return [...out].slice(0, DESC_MAX - 1).join('').replace(/[\s,;:،]+\S*$/, '') + '…';
}
const head = (o) => `<!--\ntitle: ${o.title}\ndescription: ${o.description}\nshort: ${o.short}\nkind: ${o.kind}\norder: ${o.order}\nupdated: ${o.updated || UPDATED}\n${o.related ? `related: ${o.related.join(',')}\n` : ''}-->\n`;

function toolPage(lang, d, slug, order) {
  const g = d.tool;
  const t = d.tools[slug];
  const home = lang === 'en' ? '/' : `/${lang}/`;
  const v = { name: t.name };
  // A tool that isn't all on the device (the form, the quiz: 2027-01-02) has its own title, description end and
  // privacy heading instead of "Nothing Uploaded"
  const title = t.title ? fitTitle(t.title, `${t.h1} | OmniBeam`, `${t.name} | OmniBeam`)
    : fitTitle(fill(g.title, { h1: t.h1, name: t.name }), fill(g.title, { h1: t.name, name: t.name }), `${t.h1} | OmniBeam`, `${t.name} | OmniBeam`);
  const tail = t.descTail || g.descTail;
  return head({ title, description: fitDesc(`${t.lead} ${tail}`, `${t.lead} ${tail.split(/\s*[:：]/)[0].replace(/[.。।۔]$/, '')}${(tail.trim().match(/[.。।۔]$/) || ['.'])[0]}`), short: t.name, kind: 'tool', order, updated: ADDED[slug] || TEXTS_UPDATED, related: relatedTools(slug) })
    + `<h1>${esc(t.h1)}</h1>
<p class="lead">${esc(t.lead)} ${esc(t.leadTail || g.leadTail)}</p>
<p class="cta"><a class="open-app" href="${home}#tool=${TOOLS[slug]}">${esc(fill(g.open, v))}</a></p>

<h2>${esc(g.howHeading)}</h2>
<ol>
<li>${esc(fill(g.step1, v))}</li>
<li>${esc(t.step2 || g.step2)}</li>
<li>${esc(t.step3 || g.step3)}</li>
</ol>

<h2>${esc(g.usesHeading)}</h2>
<ul>
${t.uses.map((u) => `<li>${esc(u)}</li>`).join('\n')}
</ul>

<h2>${esc(g.moreHeading)}</h2>
<p>${esc(t.more)}</p>

<h2>${esc(t.privHeading || g.privHeading)}</h2>
<p>${esc(fill(t.priv || g.priv, v))}</p>

${t.send === '' ? '' : `<h2>${esc(g.sendHeading)}</h2>
<p>${esc(t.send || g.send)}</p>
`}<section class="qa">
<h2>${esc(g.qa)}</h2>
<h3>${esc(fill(g.q1, v))}</h3>
<p>${esc(g.a1)}</p>
<h3>${esc(t.q2 || g.q2)}</h3>
<p>${esc(t.a2 || g.a2)}</p>
<h3>${esc(g.q3)}</h3>
<p>${esc(g.a3)}</p>
</section>
`;
}

function featurePage(lang, d, slug, order) {
  const f = d.features[slug];
  const g = d.feature;
  return head({ title: fitTitle(f.title), description: fitDesc(f.description), short: f.short, kind: 'guide', order })
    + `<h1>${esc(f.h1)}</h1>
<p class="lead">${esc(f.lead)}</p>

<h2>${esc(g.what)}</h2>
<ul>
${f.items.map((i) => `<li>${esc(i)}</li>`).join('\n')}
</ul>

<h2>${esc(g.how)}</h2>
<ol>
${f.steps.map((i) => `<li>${esc(i)}</li>`).join('\n')}
</ol>

<h2>${esc(f.vsHeading)}</h2>
<p>${esc(f.vs)}</p>
<section class="qa">
<h2>${esc(d.tool.qa)}</h2>
<h3>${esc(f.q)}</h3>
<p>${esc(f.a)}</p>
</section>
`;
}

function main() {
  const ui = JSON.parse(fs.readFileSync(path.join(PAGES, 'ui.json'), 'utf8'));
  const langs = fs.readdirSync(path.join(__dirname, 'page-texts')).filter((f) => f.endsWith('.json')).map((f) => f.slice(0, -5));
  let n = 0;
  for (const lang of langs) {
    const d = JSON.parse(fs.readFileSync(path.join(__dirname, 'page-texts', `${lang}.json`), 'utf8'));
    Object.keys(TOOLS).forEach((slug, i) => { fs.writeFileSync(path.join(PAGES, lang, `${slug}.html`), toolPage(lang, d, slug, i + 1)); n++; });
    FEATURES.forEach((slug, i) => { fs.writeFileSync(path.join(PAGES, lang, `${slug}.html`), featurePage(lang, d, slug, 60 + i)); n++; });
    for (const k of UI_KEYS) {
      if (!d.ui[k]) throw new Error(`${lang}: ui.${k} missing`);
      ui[lang][k] = k === 'file-toolsTitle' ? fitTitle(d.ui[k]) : k === 'file-toolsDescription' ? fitDesc(d.ui[k]) : d.ui[k];
    }
  }
  // ui.json keeps one line per language, as before
  fs.writeFileSync(path.join(PAGES, 'ui.json'), `{\n${Object.keys(ui).map((l) => `  ${JSON.stringify(l)}: ${JSON.stringify(ui[l])}`).join(',\n')}\n}\n`);
  console.log(`${n} pages in ${langs.length} languages`);
}
if (require.main === module) main();
module.exports = { TOOLS, MENU_TOOLS, FEATURES, UI_KEYS, fitTitle, fitDesc, relatedTools };
