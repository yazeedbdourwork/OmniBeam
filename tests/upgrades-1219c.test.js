// 2026-12-19 (c): share links managed after they are made (change files with the same address, download log,
// pause, change the PIN), Save to Photos on a link page on iPhone, event albums (hearts, approve photos first, keep
// longer, a slideshow for a TV, a video of the album) and next / previous in Preview. And their words in 20 languages.
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const { test, expect } = require('@playwright/test');
const { openDevice, menu } = require('./helpers');

const ROOT = path.join(__dirname, '..');
const LANGS = 'ar bn de es fa fr hi id it ja ko pl pt ru th tr ur vi zh'.split(' ');
let devices = [];
test.afterEach(async () => {
  for (const d of devices) await d.close();
  devices = [];
});
const open = async (browser, name, ip, opts = {}) => {
  const d = await openDevice(browser, name, opts);
  devices.push(d);
  if (ip) await d.page.context().setExtraHTTPHeaders({ 'X-Forwarded-For': ip });
  return d;
};
const BLOBS = () => {
  const make = URL.createObjectURL;
  window.__blobs = new Map();
  URL.createObjectURL = (b) => { const u = make(b); window.__blobs.set(u, b); return u; };
};
// A page of its own (no OmniBeam device): the person who opens a link or an album
const visitor = async (browser, ip, opts = {}) => {
  const context = await browser.newContext({ acceptDownloads: true, ...(opts.userAgent ? { userAgent: opts.userAgent } : {}) });
  await context.addInitScript(BLOBS);
  await context.addInitScript(() => localStorage.setItem('omnibeam-lang', 'en'));
  if (opts.init) await context.addInitScript(opts.init);
  await context.route(/^https?:\/\/(?!localhost[:/])/, (route) => route.abort());
  if (ip) await context.setExtraHTTPHeaders({ 'X-Forwarded-For': ip });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  devices.push({ close: () => context.close() });
  return { page, errors, context };
};
function png(w, h, rgb = [40, 120, 200]) {
  const tab = [];
  for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; tab[n] = c >>> 0; }
  const crc = (b) => { let c = ~0; for (const x of b) c = tab[(c ^ x) & 255] ^ (c >>> 8); return (~c) >>> 0; };
  const chunk = (type, data) => {
    const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
    const body = Buffer.concat([Buffer.from(type), data]);
    const sum = Buffer.alloc(4); sum.writeUInt32BE(crc(body));
    return Buffer.concat([len, body, sum]);
  };
  const raw = Buffer.alloc((w * 3 + 1) * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const o = y * (w * 3 + 1) + 1 + x * 3; raw[o] = rgb[0]; raw[o + 1] = (rgb[1] + y) & 255; raw[o + 2] = rgb[2]; }
  const head = Buffer.alloc(13); head.writeUInt32BE(w); head.writeUInt32BE(h, 4); head[8] = 8; head[9] = 2;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', head), chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}
async function makeLink(page, files) {
  await page.evaluate(() => { const d = document.querySelector('#dlg-link'); if (d.open) d.close(); });
  await menu(page, 'btn-link');
  const dlg = page.locator('#dlg-link');
  await expect(dlg).toBeVisible();
  const chooser = page.waitForEvent('filechooser');
  await dlg.locator('[data-act=pick]').click();
  await (await chooser).setFiles(files);
  await expect(page.locator('#link-done')).toBeVisible({ timeout: 60000 });
  return (await page.locator('#link-url').textContent()).replace(/^https?:\/\/[^/]+/, '');
}
const txt = (name, text) => ({ name, mimeType: 'text/plain', buffer: Buffer.from(text) });
// The text of the file a link page saved (its Save link holds a blob made by the page)
const savedText = (page, name) => page.locator('#drop-files li').filter({ hasText: name }).locator('a.save').evaluate((a) => window.__blobs.get(a.href).text());

test('Manage a link: download log, change files with the same address, pause, change the PIN', async ({ browser }) => {
  const a = await open(browser, 'Manage Laptop', '203.0.113.191');
  const url = await makeLink(a.page, [txt('a.txt', 'first file'), txt('b.txt', 'second file')]);
  const id = url.split('/')[2].split('#')[0];
  const item = a.page.locator('#link-list .item').first();
  await item.locator('[data-act=manage-one]').click();
  const box = item.locator('.link-manage');
  await box.locator('[data-m=log]').click();
  await expect(box).toContainText('No downloads yet.');

  // Someone downloads it: the log has it, with the device
  const v = await visitor(browser, '198.51.100.191');
  await v.page.goto(url);
  await expect(v.page.locator('#drop-files li')).toHaveCount(2);
  await v.page.locator('#drop-get').click();
  await expect(v.page.locator('#drop-zip')).toBeVisible();
  await a.page.locator('#link-list .item').first().locator('.link-manage [data-m=log]').click();
  await expect(a.page.locator('#link-list .link-log li')).toHaveCount(1);
  await expect(a.page.locator('#link-list .link-log li')).toContainText('Linux');

  // Change files: take a.txt out, add c.txt. The same address then has b.txt and c.txt
  const man = a.page.locator('#link-list .item').first().locator('.link-manage');
  await man.locator('[data-m=files]').click();
  await expect(man.locator('.link-files li')).toHaveCount(2);
  await man.locator('.link-files li').filter({ hasText: 'a.txt' }).locator('input').uncheck();
  await man.locator('.link-add').setInputFiles([txt('c.txt', 'a new third file')]);
  await expect(man.locator('.link-files li')).toHaveCount(3);
  await man.locator('[data-f=save]').click();
  await expect(a.page.locator('#toast, .toast').filter({ hasText: 'the same link now has these files' })).toBeVisible({ timeout: 30000 });
  await expect(a.page.locator('#link-list .item .fname').first()).toContainText('b.txt and 1 more');
  const v2 = await visitor(browser, '198.51.100.192');
  await v2.page.goto(url);
  await expect(v2.page.locator('#drop-files li')).toHaveCount(2);
  await expect(v2.page.locator('#drop-files')).toContainText('c.txt');
  await expect(v2.page.locator('#drop-files')).not.toContainText('a.txt');
  await v2.page.locator('#drop-get').click();
  await expect(v2.page.locator('#drop-zip')).toBeVisible();
  expect(await savedText(v2.page, 'b.txt')).toBe('second file');
  expect(await savedText(v2.page, 'c.txt')).toBe('a new third file');
  // Its downloads were kept (one before the change, one now)
  const info = await a.page.evaluate(async (id) => {
    const l = JSON.parse(localStorage.getItem('omnibeam-links')).find((x) => x.id === id);
    return (await fetch(`/api/drop/${id}`, { headers: { 'X-Drop-Token': l.token } })).json();
  }, id);
  expect(info.downloads).toBe(2);
  expect(info.log).toHaveLength(2);

  // Pause: the page says so, then it works again
  await man.locator('[data-m=pause]').click();
  await expect(a.page.locator('#link-list .item').first().locator('.fsize')).toContainText('Paused');
  const v3 = await visitor(browser, '198.51.100.193');
  await v3.page.goto(url);
  await expect(v3.page.locator('#drop-status')).toContainText('paused this link');
  await a.page.locator('#link-list .item').first().locator('[data-m=pause]').click();
  await expect(a.page.locator('#link-list .item').first().locator('.fsize')).not.toContainText('Paused');
  await v3.page.reload();
  await expect(v3.page.locator('#drop-files li')).toHaveCount(2);

  // A new PIN: the page asks for it
  await a.page.locator('#link-list .item').first().locator('[data-m=pin]').click();
  await a.page.locator('#link-list .link-newpin').fill('sun-2026');
  await a.page.locator('#link-list [data-p=set]').click();
  await expect(a.page.locator('#link-list .item').first().locator('.fsize')).toContainText('PIN');
  await v3.page.reload();
  await expect(v3.page.locator('#drop-pin-input')).toBeVisible();
  expect(a.errors).toEqual([]);
  expect(v2.errors).toEqual([]);
});

test('Save to Photos on a link page on iPhone: photos and videos go to the share sheet', async ({ browser }) => {
  const a = await open(browser, 'Photos Laptop', '203.0.113.192');
  const url = await makeLink(a.page, [{ name: 'sea.png', mimeType: 'image/png', buffer: png(120, 80) }, txt('notes.txt', 'hello')]);
  const v = await visitor(browser, '198.51.100.194', {
    userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1',
    init: () => {
      navigator.canShare = () => true;
      navigator.share = async (d) => { window.__shared = (d.files || []).map((f) => f.name); };
    },
  });
  await v.page.goto(url);
  await v.page.locator('#drop-get').click();
  await expect(v.page.locator('#drop-photos')).toBeVisible();
  await expect(v.page.locator('#drop-photos')).toHaveText('Save to Photos');
  await v.page.locator('#drop-photos').click();
  await expect.poll(() => v.page.evaluate(() => window.__shared)).toEqual(['sea.png']);
  await expect(v.page.locator('#drop-status')).toContainText('Saved to Photos');
  expect(v.errors).toEqual([]);
});

test('event album: hearts, approve photos first, keep longer, slideshow and a video of the album', async ({ browser }) => {
  const host = await open(browser, 'Album Laptop', '203.0.113.193');
  await menu(host.page, 'btn-album');
  const dlg = host.page.locator('#dlg-album');
  await host.page.fill('#album-name', 'Party');
  await dlg.locator('[data-act=make]').click();
  await expect(dlg.locator('#album-done')).toBeVisible();
  const url = (await dlg.locator('#album-url').textContent()).replace(/^https?:\/\/[^/]+/, '');
  const saved = await host.page.evaluate(() => JSON.parse(localStorage.getItem('omnibeam-albums'))[0]);
  const hp = await host.context.newPage();
  await hp.goto(`${url.split('#')[0]}#${url.split('#')[1]}.${saved.token}`);
  await expect(hp.locator('#ev-host')).toBeVisible();

  const g1 = await visitor(browser, '198.51.100.195');
  await g1.page.goto(url);
  await g1.page.fill('#ev-from', 'Lina');
  await g1.page.setInputFiles('#ev-input', [{ name: 'red.png', mimeType: 'image/png', buffer: png(64, 48, [220, 30, 30]) }]);
  await expect(g1.page.locator('#ev-grid li img')).toHaveCount(1);
  // A heart
  await g1.page.locator('#ev-grid li button').first().click();
  await g1.page.locator('#ev-view [data-act=heart]').click();
  await expect(g1.page.locator('#ev-view [data-act=heart]')).toHaveAttribute('aria-pressed', 'true');
  await g1.page.locator('#ev-view [data-act=close]').click();
  await expect(g1.page.locator('#ev-grid li .hearts')).toHaveText('♥ 1');
  await expect(hp.locator('#ev-grid li .hearts')).toHaveText('♥ 1', { timeout: 15000 });

  // Approve first: a new photo waits, hidden from the other guests, until the host lets it in
  await hp.locator('#ev-approve').check();
  await g1.page.setInputFiles('#ev-input', [{ name: 'blue.png', mimeType: 'image/png', buffer: png(40, 40, [30, 30, 220]) }]);
  await expect(g1.page.locator('#ev-status')).toContainText('once the host lets them in');
  const g2 = await visitor(browser, '198.51.100.196');
  await g2.page.goto(url);
  await expect(g2.page.locator('#ev-grid li')).toHaveCount(1);
  await expect(hp.locator('#ev-grid li .wait-tag')).toHaveCount(1, { timeout: 15000 });
  await expect(hp.locator('.ev-wait')).toContainText('1 photos wait for you');
  await hp.locator('#ev-grid li.wait button').click();
  await hp.locator('#ev-view [data-act=ok]').click();
  await hp.locator('#ev-view [data-act=close]').click();
  await expect(hp.locator('#ev-grid li .wait-tag')).toHaveCount(0);
  await expect(g2.page.locator('#ev-grid li')).toHaveCount(2, { timeout: 15000 });

  // Keep longer
  await hp.locator('#ev-keep').click();
  await hp.locator('.ev-keep [data-days="30"]').click();
  await expect(hp.locator('#ev-status')).toContainText('The album now stays until');

  // Slideshow, with the QR code to add photos
  await g2.page.locator('#ev-show').click();
  await expect(g2.page.locator('.ev-show .ev-show-pic.on')).toBeVisible();
  await expect(g2.page.locator('.ev-show-qr svg')).toBeVisible();
  await g2.page.keyboard.press('Escape');
  await expect(g2.page.locator('.ev-show')).toHaveCount(0);

  // A video of the album (where this browser can make videos)
  const canMake = await g2.page.evaluate(() => typeof VideoEncoder === 'function');
  if (canMake) {
    const dl = g2.page.waitForEvent('download', { timeout: 60000 });
    await g2.page.locator('#ev-video').click();
    const d = await dl;
    expect(d.suggestedFilename()).toBe('Party.mp4');
    expect(fs.statSync(await d.path()).size).toBeGreaterThan(1000);
  }
  expect(g1.errors).toEqual([]);
  expect(g2.errors).toEqual([]);
});

test('Preview: next and previous file of the same list, with the arrows and the keys', async ({ browser }) => {
  const a = await open(browser, 'Preview Laptop');
  await a.page.evaluate(() => {
    const ul = document.createElement('ul');
    ul.id = 'pv-test';
    for (const [name, text] of [['one.txt', 'first'], ['two.txt', 'second'], ['three.txt', 'third']]) {
      const li = document.createElement('li');
      li.append(previewButton({ name, size: text.length, mime: 'text/plain', blob: new Blob([text], { type: 'text/plain' }) }));
      ul.append(li);
    }
    document.body.append(ul);
  });
  await a.page.locator('#pv-test li button').first().click();
  const dlg = a.page.locator('#dlg-preview');
  await expect(dlg.locator('.preview-name')).toHaveText('one.txt');
  await expect(dlg.locator('.preview-nav')).toContainText('1 / 3');
  await expect(dlg.locator('[data-nav="-1"]')).toBeDisabled();
  await dlg.locator('[data-nav="1"]').click();
  await expect(dlg.locator('.preview-name')).toHaveText('two.txt');
  await expect(dlg.locator('.preview-stage')).toContainText('second');
  await a.page.keyboard.press('ArrowRight');
  await expect(dlg.locator('.preview-name')).toHaveText('three.txt');
  await expect(dlg.locator('[data-nav="1"]')).toBeDisabled();
  await a.page.keyboard.press('ArrowLeft');
  await expect(dlg.locator('.preview-name')).toHaveText('two.txt');
  expect(a.errors).toEqual([]);
});

test('the new words are in all 19 language packs, the link and album pages, How to Use and What\'s new', async () => {
  const keys = JSON.parse(fs.readFileSync(path.join(__dirname, 'upgrades-1219c.keys.json'), 'utf8'));
  for (const code of LANGS) {
    const pack = require(path.join(ROOT, 'public/lang', `${code}.js`));
    for (const k of keys) expect(pack.strings[k], `${code}: ${k}`).toBeTruthy();
  }
  const get = fs.readFileSync(path.join(ROOT, 'public/get.js'), 'utf8');
  const ev = fs.readFileSync(path.join(ROOT, 'public/event2.js'), 'utf8');
  for (const code of LANGS) {
    expect(get).toMatch(new RegExp(`\\n    ${code}: \\{"The sender paused this link for now`));
    expect(ev).toMatch(new RegExp(`\\n    ${code}: \\{"Heart"`));
  }
  for (const code of ['en', ...LANGS]) {
    const page = fs.readFileSync(path.join(ROOT, 'public/pages', code, 'how-to-use.html'), 'utf8');
    for (const id of ['manage-link', 'link-save-photos', 'album-slideshow', 'album-hearts', 'preview-next']) {
      expect(page.split(`<details id="${id}">`).length - 1, `${code} ${id}`).toBe(1);
    }
  }
  const info = fs.readFileSync(path.join(ROOT, 'public/parts/info.html'), 'utf8');
  expect(info).toContain('<span class="em">Manage a link:</span>');
  expect(fs.readFileSync(path.join(ROOT, 'public/news.js'), 'utf8')).toContain('how: "Manage a link:"');
});
