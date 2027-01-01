// 2026-12-21: four File tools (super12.js): HEIC to JPG (and any photo made smaller), File hash checker, My IP and
// WebRTC test, Clean up text (JSON, links without tracking, plain text), which also opens from Clipboard history and
// a received message; their search pages in 20 languages.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { test, expect } = require('@playwright/test');
const { openDevice } = require('./helpers');
const { TOOLS } = require('../tools/tool-pages.js');

const ROOT = path.join(__dirname, '..');
// The same tiny iPhone photo (HEIC) as upgrades-1219b
const HEIC = fs.readFileSync(path.join(__dirname, 'upgrades-1219b.test.js'), 'utf8').match(/const HEIC = '([^']+)'/)[1];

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
async function tool(page, tab) {
  await page.evaluate((t) => loadFileTools().then(() => FileTools.openTab(t)), tab);
  const dlg = page.locator('#dlg-ftools');
  await expect(dlg.locator(`[data-tab=${tab}]`)).toHaveAttribute('aria-selected', 'true');
  await expect(dlg.locator(`[data-pane=${tab}] [data-s12]`).first()).toBeVisible();
  return dlg;
}
async function choose(page, button, files) {
  const chooser = page.waitForEvent('filechooser');
  await button.click();
  await (await chooser).setFiles(files);
}

test('HEIC to JPG: iPhone photos and other photos become smaller JPGs, many at once', async ({ browser }) => {
  test.setTimeout(150000);
  const a = await open(browser, 'Heic Laptop');
  const { page } = a;
  const dlg = await tool(page, 'heic');
  await expect(dlg.locator('[data-tab=heic]')).toHaveText('HEIC to JPG');
  await expect(dlg.locator('[data-cat=img]')).toHaveAttribute('aria-pressed', 'true');
  const big = await page.evaluate(async () => {
    const c = Object.assign(document.createElement('canvas'), { width: 1600, height: 1200 });
    const g = c.getContext('2d');
    for (let i = 0; i < 400; i++) { g.fillStyle = `hsl(${i * 37 % 360},70%,50%)`; g.fillRect((i * 97) % 1600, (i * 53) % 1200, 120, 90); }
    const b = await new Promise((r) => c.toBlob(r, 'image/png'));
    return [...new Uint8Array(await b.arrayBuffer())];
  });
  const pane = dlg.locator('[data-pane=heic]');
  await choose(page, pane.locator('[data-s12=pick]'), [
    { name: 'IMG_0001.HEIC', mimeType: 'image/heic', buffer: Buffer.from(HEIC, 'base64') },
    { name: 'drawing.png', mimeType: 'image/png', buffer: Buffer.from(big) },
  ]);
  await expect(pane.locator('[data-k=n]')).toContainText('2 photos', { timeout: 60000 });
  await pane.locator('[data-s12=max]').selectOption('1280');
  await pane.locator('[data-s12=go]').click();
  const out = dlg.locator('[data-list=out] li');
  await expect(out).toHaveCount(2, { timeout: 60000 });
  await expect(out.locator('.n')).toHaveText(['IMG_0001.jpg', 'drawing.jpg']);
  await expect(out.nth(0).locator('small')).toContainText('HEIC');
  await expect(out.nth(1).locator('small')).toContainText('1280×960');
  expect(await page.evaluate(() => window.Super12.panes.heic.pics.length)).toBe(2);
  // Best + same size keeps the JPG made from the HEIC photo as it is
  const kept = await page.evaluate(async () => {
    const f = new File([new Uint8Array([255, 216, 255])], 'x.jpg', { type: 'image/jpeg' });
    f.heicSize = 5000;
    const out = await window.Super12.toJpg(f, 0.92, 0);
    return out === f && /HEIC/.test(out.note);
  });
  expect(kept).toBe(true);
  expect(a.errors).toEqual([]);
});

test('File hash checker: MD5, SHA-1, SHA-256 and SHA-512 are right, a pasted hash is checked, a .sha256 list is made', async ({ browser }) => {
  test.setTimeout(120000);
  const a = await open(browser, 'Hash Laptop');
  const { page } = a;
  // The hashes against Node's own, for an empty file, a short one and one that goes over the 4 MB pieces
  const big = crypto.randomBytes(9 * 1024 * 1024 + 13);
  const want = (buf) => Object.fromEntries(['md5', 'sha1', 'sha256', 'sha512'].map((h, i) => [['MD5', 'SHA-1', 'SHA-256', 'SHA-512'][i], crypto.createHash(h).update(buf).digest('hex')]));
  await tool(page, 'hash');
  for (const buf of [Buffer.alloc(0), Buffer.from('abc'), Buffer.from('x'.repeat(55)), Buffer.from('y'.repeat(64)), big]) {
    const got = await page.evaluate(async (b64) => {
      const bin = atob(b64);
      const u = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i);
      return window.Super12.hashFile(new File([u], 'f.bin'));
    }, buf.toString('base64'));
    expect(got, `${buf.length} bytes`).toEqual(want(buf));
  }
  const dlg = page.locator('#dlg-ftools');
  const pane = dlg.locator('[data-pane=hash]');
  const iso = Buffer.from('pretend this is an ISO image\n'.repeat(1000));
  await choose(page, pane.locator('[data-s12=pick]'), [{ name: 'linux.iso', mimeType: 'application/octet-stream', buffer: iso }]);
  const sha = crypto.createHash('sha256').update(iso).digest('hex');
  await expect(pane.locator('.s12-h[data-algo="SHA-256"] code')).toHaveText(sha);
  // Pasted with the name of the algorithm and in capitals: still matches
  await pane.locator('[data-k=want]').fill(`SHA256: ${sha.toUpperCase()}`);
  await expect(pane.locator('[data-k=verdict]')).toHaveText('✓ It matches (SHA-256): linux.iso is complete and not changed.');
  await expect(pane.locator('.s12-h.ok')).toHaveCount(1);
  await pane.locator('[data-k=want]').fill(crypto.createHash('md5').update('other').digest('hex'));
  await expect(pane.locator('[data-k=verdict]')).toContainText('It does not match (MD5)');
  await pane.locator('[data-k=want]').fill('hello');
  await expect(pane.locator('[data-k=verdict]')).toContainText("doesn't look like");
  await pane.locator('[data-s12=list]').click();
  await expect(dlg.locator('[data-list=out] li .n')).toHaveText('linux.iso.sha256');
  // Two files and no pasted hash: same or different
  await pane.locator('[data-k=want]').fill('');
  await choose(page, pane.locator('[data-s12=pick]'), [
    { name: 'a.txt', mimeType: 'text/plain', buffer: Buffer.from('same') },
    { name: 'b.txt', mimeType: 'text/plain', buffer: Buffer.from('same') },
  ]);
  await expect(pane.locator('[data-k=verdict]')).toHaveText('✓ The files are the same.');
  expect(a.errors).toEqual([]);
});

test('My IP and WebRTC test: the address websites see, the WebRTC rows, and a leak when WebRTC shows another address', async ({ browser }) => {
  const a = await open(browser, 'Ip Laptop');
  const { page } = a;
  // The test server is on this computer, so it sees no public address: as if it saw this one
  await expect.poll(() => page.evaluate(() => typeof ws === 'object' && ws?.readyState === 1)).toBe(true);
  const ip = '203.0.113.5';
  await page.evaluate((x) => { myPublicIp = x; }, ip);
  const dlg = await tool(page, 'myip');
  const pane = dlg.locator('[data-pane=myip]');
  await expect(pane.locator('[data-k=ip]')).toHaveText(ip);
  await expect(pane.locator('[data-k=kind]')).toHaveText(/IPv[46]/);
  await expect(pane.locator('[data-k=rows] li').first()).not.toHaveText('Testing WebRTC…', { timeout: 15000 });
  const rows = await page.evaluate(() => {
    const j = window.Super12.panes.myip.judge;
    const c = (address, type) => ({ address, type });
    return {
      leak: j('203.0.113.5', [c('192.168.1.20', 'host'), c('198.51.100.7', 'srflx'), c('1.2.3.4', 'relay')]),
      same: j('203.0.113.5', [c('abc.local', 'host'), c('203.0.113.5', 'srflx')]),
      off: j('203.0.113.5', null),
    };
  });
  expect(rows.leak.map((r) => r.title)).toEqual(['Websites can see your local address', 'WebRTC leak: a different address shows', 'Direct connections work (UDP)', 'TURN server available']);
  expect(rows.leak[1].detail).toContain('198.51.100.7');
  expect(rows.same.map((r) => r.state)).toEqual(['ok', 'ok', 'ok']);
  expect(rows.same[1].title).toBe('WebRTC shows the same address (no leak)');
  expect(rows.off[0].state).toBe('bad');
  // Full connection check opens the existing window
  await pane.locator('[data-s12=full]').click();
  await expect(page.locator('#dlg-check')).toBeVisible();
  expect(a.errors).toEqual([]);
});

test('Clean up text: one tap formats JSON, takes tracking out of links and makes plain text; Undo; the other buttons', async ({ browser }) => {
  const a = await open(browser, 'Text Laptop');
  const { page } = a;
  const dlg = await tool(page, 'txclean');
  const pane = dlg.locator('[data-pane=txclean]');
  const box = pane.locator('[data-k=box]');
  await box.fill('{"a":1,"b":[true,null]}');
  await pane.locator('[data-s12=auto]').click();
  await expect(box).toHaveValue('{\n  "a": 1,\n  "b": [\n    true,\n    null\n  ]\n}');
  await pane.locator('[data-s12=mini]').click();
  await expect(box).toHaveValue('{"a":1,"b":[true,null]}');
  await pane.locator('[data-s12=undo]').click();
  await expect(box).toHaveValue(/"a": 1/);
  await box.fill('{"a":1,}');
  await pane.locator('[data-s12=json]').click();
  await expect(dlg.locator('.ft-state')).toContainText('Not valid JSON');
  await box.fill('Look\u00a0at   this\u200b: https://shop.example.com/item?id=7&utm_source=news&fbclid=XYZ.\n\n\n\n“Nice” — right…  ');
  await pane.locator('[data-s12=auto]').click();
  await expect(box).toHaveValue('Look at this: https://shop.example.com/item?id=7.\n\n"Nice" - right...');
  await expect(dlg.locator('.ft-state')).toHaveText('Done: links cleaned and text tidied.');
  const links = await page.evaluate(() => {
    const c = window.Super12.cleanLink;
    return [
      c('https://www.google.com/url?q=https://example.org/page?utm_medium=x%26ref%3D1&sa=D'),
      c('https://l.facebook.com/l.php?u=https%3A%2F%2Fexample.org%2Fa%3Fgclid%3D1%26k%3D2&h=AT0'),
      c('https://www.youtube.com/watch?v=abc&feature=share&si=123'),
      c('https://www.amazon.com/dp/B000/ref=sr_1_1?keywords=x&qid=1&th=1'),
      c('https://example.org/keep?q=1#section'),
      window.Super12.joinLines('This line was\nbroken by a PDF and con-\ntinues here.\n\nNew paragraph.'),
    ];
  });
  expect(links).toEqual(['https://example.org/page?ref=1', 'https://example.org/a?k=2', 'https://www.youtube.com/watch?v=abc',
    'https://www.amazon.com/dp/B000', 'https://example.org/keep?q=1#section', 'This line was broken by a PDF and continues here.\n\nNew paragraph.']);
  await box.fill('a b&c');
  await pane.locator('[data-s12=enc]').click();
  await expect(box).toHaveValue('a%20b%26c');
  await pane.locator('[data-s12=dec]').click();
  await expect(box).toHaveValue('a b&c');
  await pane.locator('[data-s12=file]').click();
  await expect(dlg.locator('[data-list=out] li .n')).toHaveText(/\.txt$/);
  await expect(pane.locator('[data-k=count]')).toHaveText('5 characters · 2 words · 1 lines');
  expect(a.errors).toEqual([]);
});

test('Clean up from Clipboard history and from a received message opens the text cleaner with that text', async ({ browser }) => {
  const a = await open(browser, 'Clip Laptop', { storage: { 'omnibeam-clips': JSON.stringify([{ id: 'c1', text: 'https://x.example/?utm_campaign=z&p=1', who: 'Phone', dir: 'in', at: Date.now() }]) } });
  const { page } = a;
  await page.evaluate(() => loadLaterUi());
  await page.evaluate(() => { openHistory.tab = 'clips'; openHistory(); });
  await page.locator('[data-clip-clean=c1]').click();
  const pane = page.locator('#dlg-ftools [data-pane=txclean]');
  await expect(pane.locator('[data-k=box]')).toHaveValue('https://x.example/?utm_campaign=z&p=1');
  await pane.locator('[data-s12=auto]').click();
  await expect(pane.locator('[data-k=box]')).toHaveValue('https://x.example/?p=1');
  await page.evaluate(() => document.querySelector('#dlg-ftools').close());
  // A message from another device
  await page.evaluate(() => showText({ info: { name: 'Phone' } }, '{"x":[1,2]}'));
  const msg = page.locator('#dlg-text');
  await expect(msg.locator('[data-act=clean]')).toHaveText('Clean up');
  await msg.locator('[data-act=clean]').click();
  await expect(msg).toBeHidden();
  await expect(pane.locator('[data-k=box]')).toHaveValue('{"x":[1,2]}');
  expect(a.errors).toEqual([]);
});

test('the four tools are in ⋯ search and their groups, and have their own search pages in every language', async ({ browser, request }) => {
  const a = await open(browser, 'Find Laptop');
  const { page } = a;
  await page.evaluate(() => loadFileTools().then(() => FileTools.open(null, 'zip')));
  const dlg = page.locator('#dlg-ftools');
  await expect(dlg.locator('.ft-tabs button:visible')).toHaveText(['ZIP files', 'Lock with a password', 'Password maker', 'Rename files', 'Compare two files', 'File hash checker', 'Clean up text', 'Word counter', 'My IP and WebRTC test', 'CSV and Excel', 'Barcode maker', 'Move contacts', 'WhatsApp chat viewer', 'Business card to contact']);
  expect(await page.evaluate(() => FIND_TOOLS.heic + '|' + FIND_TOOLS.hash + '|' + FIND_TOOLS.myip + '|' + FIND_TOOLS.txclean)).toBe('HEIC to JPG|File hash checker|My IP and WebRTC test|Clean up text');
  const LANGS = fs.readdirSync(path.join(ROOT, 'public/pages')).filter((d) => fs.statSync(path.join(ROOT, 'public/pages', d)).isDirectory());
  expect(LANGS.length).toBe(20);
  const sitemap = await (await request.get('/sitemap.xml')).text();
  for (const lang of LANGS) {
    const pre = lang === 'en' ? '' : `/${lang}`;
    for (const slug of ['heic-to-jpg', 'hash-checker', 'what-is-my-ip', 'json-formatter']) {
      const res = await request.get(`${pre}/${slug}`);
      expect(res.status(), `${lang} ${slug}`).toBe(200);
      expect(await res.text()).toContain(`#tool=${TOOLS[slug]}"`);
      expect(sitemap, `${lang} ${slug}`).toContain(`${pre}/${slug}<`);
    }
  }
  // The IP page has no "send the result" part (nothing is made)
  const ipPage = await (await request.get('/what-is-my-ip')).text();
  expect(ipPage).not.toContain('Send the result');
  expect(a.errors).toEqual([]);
});

test('the new words are in all 19 language packs, How to Use and What\'s new', async ({ request }) => {
  const keys = JSON.parse(fs.readFileSync(path.join(__dirname, 'tools-1221.keys.json'), 'utf8'));
  const src = ['super12.js', 'ftools.js', 'later-ui.js', 'news.js', 'parts/info.html'].map((f) => fs.readFileSync(path.join(ROOT, 'public', f), 'utf8')).join('\n');
  for (const k of keys) expect(src.includes(k) || src.includes(k.replace(/'/g, "\\'")), `used: ${k}`).toBe(true);
  const LANGS = Object.keys(require('../public/i18n.js')).filter((c) => c !== 'en');
  expect(LANGS.length).toBe(19);
  for (const code of LANGS) {
    const pack = require(`../public/lang/${code}.js`);
    for (const k of keys) {
      expect(pack.strings[k], `${code}: ${k}`).toBeTruthy();
      for (const ph of k.match(/\{\w+\}/g) || []) expect(pack.strings[k], `${code}: ${k}`).toContain(ph);
    }
  }
  const v = fs.readFileSync(path.join(ROOT, 'public/app.js'), 'utf8').match(/info-dialogs\?lang=\$\{[^}]+\}&v=(\d+)/)[1];
  const info = await (await request.get(`/info-dialogs?lang=en&v=${v}`)).text();
  expect(info).toContain('Photo, hash, IP and text tools:');
});
