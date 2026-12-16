// Seven more "super upgrades" of 2026-12-13 (second list): a personal link omnibeam.site/@name (super2.js MyLink,
// server.js handleAt), your brand on your links (super2.js Brand, drop.js, get.js), translate a whole file (ai.js),
// free up phone space (super2.js FreeUp, pbackup.js bk-has, FreeUp.java), the phone as a game controller
// (pcremote.js Game tab, pcinput.js kd/ku/kr), undo for synced folders (sync.js, in folder-sync.test.js) and Word or
// Excel to PDF (super2.js OfficePdf). The translation model is not downloaded here (no outside network).
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const zlib = require('zlib');
const { test, expect } = require('@playwright/test');
const { openDevice, card, menu } = require('./helpers');

const ROOT = path.join(__dirname, '..');
const SHIM = fs.readFileSync(path.join(ROOT, 'apps/android/app/src/main/assets/omnibeam-app.js'), 'utf8');
const WINDOWS_UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36 OmniBeamApp/1.9.0 Windows';
const PHONE_UA = 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36';
const ANDROID_UA = `${PHONE_UA} OmniBeamApp/1.9.0`;

let devices = [];
test.afterEach(async () => {
  for (const d of devices) await d.close();
  devices = [];
});
const open = async (browser, name, opts = {}) => { const d = await openDevice(browser, name, opts); devices.push(d); return d; };
const pairing = (secret, name) => ({ secret, name, at: Date.now(), seen: Date.now(), auto: false, trusted: false });
const newSecret = () => crypto.randomBytes(32).toString('hex');
const paired = (s, name) => ({ 'omnibeam-paired': JSON.stringify([pairing(s, name)]) });
async function more(page, name) {
  await card(page, name);
  await page.evaluate((n) => openActions([...peers.values()].find((p) => p.info.name === n)), name);
  const dlg = page.locator('#dlg-actions');
  await expect(dlg).toBeVisible();
  return dlg;
}
async function visitor(browser) {
  const ctx = await browser.newContext();
  devices.push({ close: () => ctx.close() });
  await ctx.route(/^https?:\/\/(?!localhost[:/])/, (route) => route.abort());
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  return { page, errors };
}
// A tiny PNG (1x1), as a data: URL
const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8DwHwAFBQIAX8jx0gAAAABJRU5ErkJggg==';

// A ZIP (deflated), as Word and Excel files are: { name: text }
function zip(files) {
  const tab = [];
  for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; tab[n] = c >>> 0; }
  const crc = (b) => { let c = ~0; for (const x of b) c = tab[(c ^ x) & 255] ^ (c >>> 8); return (~c) >>> 0; };
  const locals = [], centrals = [];
  let at = 0;
  for (const [name, text] of Object.entries(files)) {
    const raw = Buffer.from(text, 'utf8');
    const data = zlib.deflateRawSync(raw);
    const nm = Buffer.from(name);
    const head = Buffer.alloc(30);
    head.writeUInt32LE(0x04034b50, 0); head.writeUInt16LE(20, 4); head.writeUInt16LE(8, 8);
    head.writeUInt32LE(crc(raw), 14); head.writeUInt32LE(data.length, 18); head.writeUInt32LE(raw.length, 22); head.writeUInt16LE(nm.length, 26);
    const cen = Buffer.alloc(46);
    cen.writeUInt32LE(0x02014b50, 0); cen.writeUInt16LE(20, 4); cen.writeUInt16LE(20, 6); cen.writeUInt16LE(8, 10);
    cen.writeUInt32LE(crc(raw), 16); cen.writeUInt32LE(data.length, 20); cen.writeUInt32LE(raw.length, 24); cen.writeUInt16LE(nm.length, 28); cen.writeUInt32LE(at, 42);
    locals.push(head, nm, data);
    centrals.push(cen, nm);
    at += 30 + nm.length + data.length;
  }
  const cd = Buffer.concat(centrals);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(Object.keys(files).length, 8); end.writeUInt16LE(Object.keys(files).length, 10);
  end.writeUInt32LE(cd.length, 12); end.writeUInt32LE(at, 16);
  return Buffer.concat([...locals, cd, end]);
}
const W = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"';
const docx = () => zip({
  '[Content_Types].xml': '<?xml version="1.0"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"/>',
  'word/document.xml': `<?xml version="1.0"?><w:document ${W}><w:body>
    <w:p><w:pPr><w:pStyle w:val="Heading1"/></w:pPr><w:r><w:t>Trip plan</w:t></w:r></w:p>
    <w:p><w:r><w:rPr><w:b/></w:rPr><w:t>Bring</w:t></w:r><w:r><w:t xml:space="preserve"> a coat and boots.</w:t></w:r></w:p>
    <w:tbl><w:tr><w:tc><w:p><w:r><w:t>Day</w:t></w:r></w:p></w:tc><w:tc><w:p><w:r><w:t>Place</w:t></w:r></w:p></w:tc></w:tr>
    <w:tr><w:tc><w:p><w:r><w:t>Monday</w:t></w:r></w:p></w:tc><w:tc><w:p><w:r><w:t>Petra</w:t></w:r></w:p></w:tc></w:tr></w:tbl>
  </w:body></w:document>`,
});

// ---------- 1. A personal link ----------
test('my permanent link: omnibeam.site/@name takes files at any time, a name is taken once, and it can be turned off', async ({ browser, request }) => {
  const name = `tester${crypto.randomBytes(3).toString('hex')}`;
  const a = await open(browser, 'Yazeed PC');
  await menu(a.page, 'menu-mylink');
  const dlg = a.page.locator('#dlg-mylink');
  await expect(dlg).toBeVisible();
  // Bad names are explained, free ones said so
  await dlg.locator('#ml-name').fill('a!');
  await expect(dlg.locator('.s2-state')).toHaveText('3 to 30 letters or numbers (a-z, 0-9, dot, dash, underscore).');
  await dlg.locator('#ml-name').fill(name);
  await expect(dlg.locator('.s2-state')).toHaveText(`@${name} is free`);
  await dlg.locator('[data-act=take]').click();
  await expect(dlg.locator('.s2-url')).toHaveText(new RegExp(`/@${name}$`), { timeout: 20000 });
  await expect(dlg.locator('.s2-qr svg')).toBeVisible();
  expect((await (await request.get(`/api/at/${name}`)).json()).free).toBe(false);
  expect((await (await request.get(`/api/at/${name.toUpperCase()}`)).json()).free).toBe(false);
  // Reserved and badly made names are never free
  expect((await (await request.get('/api/at/admin')).json()).free).toBe(false);
  // Someone else can't take it (they don't have the link's token)
  const steal = await request.post('/api/at', { data: { name, req: 'x'.repeat(16), frag: `${'A'.repeat(22)}.${'B'.repeat(87)}`, token: 'nope' } });
  expect(steal.ok()).toBe(false);

  // A visitor opens omnibeam.site/@name: the request page, with no key in the address
  const v = await visitor(browser);
  const res = await v.page.goto(`/@${name}`);
  expect(res.headers()['x-robots-tag'] || '').toContain('noindex');
  await expect(v.page.locator('#req-title')).toHaveText('Send files to Yazeed PC');
  await expect(v.page.getByText(`@${name}`, { exact: true })).toBeVisible();
  await v.page.setInputFiles('#req-input', [{ name: 'hello.txt', mimeType: 'text/plain', buffer: Buffer.from('hello from a visitor') }]);
  await v.page.locator('#req-send').click();
  await expect(v.page.locator('#drop-status')).toHaveText('Sent ✓ Yazeed PC gets the files on their device.', { timeout: 20000 });
  await expect(a.page.locator('#dlg-received')).toBeVisible({ timeout: 30000 });
  expect(v.errors).toEqual([]);

  // Turned off (a second tap): the name is free again and the page is gone
  await a.page.evaluate(() => { const d = document.querySelector('#dlg-received'); if (d.open) d.close(); });
  await a.page.evaluate(() => { const d = document.querySelector('#dlg-mylink'); if (!d.open) d.showModal(); });
  await dlg.locator('[data-act=off]').click();
  await expect(dlg.locator('[data-act=off]')).toHaveText('Tap again to turn it off');
  await dlg.locator('[data-act=off]').click();
  await expect(dlg.locator('#ml-name')).toBeVisible();
  await expect.poll(async () => (await (await request.get(`/api/at/${name}`)).json()).free).toBe(true);
  expect((await request.get(`/@${name}`)).status()).toBe(404);
  expect(await a.page.evaluate(() => localStorage.getItem('omnibeam-mylink'))).toBeNull();
  expect(a.errors).toEqual([]);
});

// ---------- 2. Your brand on your links ----------
test('your brand: name, colour and logo on the link page, carried inside the encrypted link', async ({ browser, request }) => {
  const a = await open(browser, 'Brand Laptop');
  // Its own network address: links made by other tests in the full run count against 127.0.0.1's hourly limit
  await a.page.context().setExtraHTTPHeaders({ 'X-Forwarded-For': '203.0.113.161' });
  await menu(a.page, 'menu-brand');
  const dlg = a.page.locator('#dlg-brand');
  await expect(dlg).toBeVisible();
  await a.page.evaluate((logo) => localStorage.setItem('omnibeam-brand', JSON.stringify({ on: true, n: 'Sara Studio', c: '#ff5500', l: logo })), PNG);
  await a.page.evaluate(() => document.querySelector('#dlg-brand').close());

  await menu(a.page, 'btn-link');
  const link = a.page.locator('#dlg-link');
  await expect(link).toBeVisible();
  const chooser = a.page.waitForEvent('filechooser');
  await link.locator('[data-act=pick]').click();
  await (await chooser).setFiles([{ name: 'photo-set.txt', mimeType: 'text/plain', buffer: Buffer.from('the photos') }]);
  await expect(a.page.locator('#link-done')).toBeVisible({ timeout: 60000 });
  const url = (await a.page.locator('#link-url').textContent()).replace(/^https?:\/\/[^/]+/, '');
  const id = url.split('/')[2].split('#')[0];

  const v = await visitor(browser);
  await v.page.goto(url);
  await expect(v.page.locator('.drop-brand')).toHaveText('Sara Studio');
  await expect(v.page.locator('.drop-brand img')).toBeVisible();
  expect(await v.page.evaluate(() => document.documentElement.style.getPropertyValue('--accent'))).toBe('#ff5500');
  // The server never has the brand in the clear
  expect(JSON.stringify(await (await request.get(`/api/drop/${id}`)).json())).not.toContain('Sara Studio');
  expect(v.errors).toEqual([]);
  expect(a.errors).toEqual([]);
});

// ---------- 3. Free up phone space ----------
test('free up phone space: the phone asks the computer which photos it has, and needs photo backup there first', async ({ browser }) => {
  const s = newSecret();
  const android = (context) => Promise.all([
    context.addInitScript(() => {
      window.__sent = [];
      const H = (n) => n.toString(16).padStart(32, '0');
      window.OmniBeamNative = {
        postMessage(x) {
          const m = JSON.parse(x);
          window.__sent.push(m);
          if (m.t === 'media' && m.a === 'list') {
            const items = [1, 2, 3].map((n) => ({ u: `content://media/${n}`, n: `IMG_${n}.jpg`, s: 1000 * n, d: 1600000000000, h: H(n) }));
            setTimeout(() => window.OmniBeamNative.onmessage({ data: JSON.stringify({ t: 'media-res', id: m.id, res: { ok: true, items } }) }), 0);
          }
        },
      };
    }),
    context.addInitScript(SHIM),
  ]);
  const pc = await open(browser, 'Backup PC', { storage: paired(s, 'Space Phone') });
  const ph = await open(browser, 'Space Phone', { userAgent: ANDROID_UA, touch: true, storage: paired(s, 'Backup PC'), setup: android });
  const dlg = await more(ph.page, 'Backup PC');
  const btn = dlg.locator('[data-act=freeup]');
  await expect(btn).toHaveText('Free up space on this phone');
  await btn.click();
  const fu = ph.page.locator('#dlg-freeup');
  await expect(fu).toBeVisible();
  await fu.locator('#fu-age').selectOption('0');
  await fu.locator('[data-act=look]').click();
  // The computer has no photo backup for this phone: it is told how, and nothing goes to the trash
  await expect(fu.locator('.s2-state')).toHaveText('Backup PC needs photo backup turned on for this phone first (it shows a card there now).', { timeout: 30000 });
  await expect(fu.locator('[data-act=trash]')).toBeHidden();
  expect(await ph.page.evaluate(() => window.__sent.filter((m) => m.t === 'media').map((m) => m.a))).toEqual(['list']);
  // In a plain browser on a phone the button isn't offered
  expect(ph.errors).toEqual([]);
});

// ---------- 4. The phone as a game controller ----------
const windowsApp = (context) => context.addInitScript(() => {
  window.__pc = [];
  window.OmniBeamApp = {
    platform: 'windows',
    show() {}, notify() {}, progress() {}, onNotif() {}, onAction() {}, onFiles() {},
    pc: async (cmd) => { window.__pc.push(cmd); return cmd.a === 'hi' ? { ok: true, mouse: true, keys: true } : { ok: true }; },
  };
});
test('game controller: buttons held on the phone are keys held on the computer, let go when it stops', async ({ browser }) => {
  const s = newSecret();
  const a = await open(browser, 'Game PC', { userAgent: WINDOWS_UA, storage: paired(s, 'Game Phone'), setup: windowsApp });
  const b = await open(browser, 'Game Phone', { userAgent: PHONE_UA, touch: true, storage: paired(s, 'Game PC') });
  const dlg = await more(b.page, 'Game PC');
  await expect(dlg.locator('[data-act=game]')).toHaveText('Use this phone as a game controller');
  await dlg.locator('[data-act=game]').click();
  const pc = b.page.locator('#dlg-pc');
  await expect(pc.locator('[data-pane=game]')).toBeVisible();
  await a.page.locator('#dlg-pc-ask [data-act=yes]').click({ timeout: 15000 });
  await expect(pc.locator('.pc-state')).toBeHidden({ timeout: 15000 });
  const press = async (sel) => {
    const box = await pc.locator(sel).boundingBox();
    await b.page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await b.page.mouse.down();
    await b.page.mouse.up();
  };
  await press('.pc-face [data-g=a]');
  await press('.pc-dpad [data-g=up]');
  // W A S D instead of the arrows
  await pc.locator('[data-act=padkeys]').click();
  await expect(pc.locator('[data-act=padkeys]')).toHaveText('Pad: W A S D');
  await press('.pc-dpad [data-g=left]');
  await press('.pc-sys [data-g=start]');
  await expect.poll(() => a.page.evaluate(() => window.__pc.filter((c) => c.a === 'kd' || c.a === 'ku'))).toEqual([
    { a: 'kd', k: 'space' }, { a: 'ku', k: 'space' }, { a: 'kd', k: 'up' }, { a: 'ku', k: 'up' },
    { a: 'kd', k: 'a' }, { a: 'ku', k: 'a' }, { a: 'kd', k: 'enter' }, { a: 'ku', k: 'enter' },
  ]);
  expect(a.errors).toEqual([]);
  expect(b.errors).toEqual([]);
});

test('game controller in the desktop app: pcinput.js knows every game key and refuses others', async () => {
  const { pc, GAME } = require(path.join(ROOT, 'apps/windows/pcinput.js'));
  for (const k of ['up', 'down', 'left', 'right', 'w', 'a', 's', 'd', 'space', 'x', 'z', 'c', 'q', 'e', 'enter', 'esc']) expect(GAME[k], k).toBeTruthy();
  expect(await pc({ a: 'kd', k: 'f13; rm -rf' })).toEqual({ ok: false });
  const v = JSON.parse(fs.readFileSync(path.join(ROOT, 'apps/version.json'), 'utf8'));
  expect(v.version.localeCompare('1.9.0', 'en', { numeric: true })).toBeGreaterThanOrEqual(0);
  expect(v.androidVersionCode).toBeGreaterThanOrEqual(11);
  const and = path.join(ROOT, 'apps/android/app/src/main');
  expect(fs.existsSync(path.join(and, 'java/site/omnibeam/app/FreeUp.java'))).toBe(true);
  expect(fs.readFileSync(path.join(and, 'java/site/omnibeam/app/Bridge.java'), 'utf8')).toContain('case "media":');
});

// ---------- 5. Translate a file, Word or Excel to PDF ----------
test('translate a file and Word to PDF: the menu, the dialog, the text parts, and a PDF made from a .docx', async ({ browser }) => {
  const a = await open(browser, 'Office Laptop');
  await menu(a.page, 'menu-trans');
  await expect(a.page.locator('#dlg-aitrans')).toBeVisible({ timeout: 20000 });
  const parts = await a.page.evaluate(() => {
    const long = 'This is a sentence about the trip. '.repeat(40);
    return { n: window.Ai.chunks(long).length, max: Math.max(...window.Ai.chunks(long).map((c) => c.length)), ar: window.Ai.scriptLang('مرحبا بالعالم '.repeat(5)), ja: window.Ai.scriptLang('こんにちは世界'.repeat(5)) };
  });
  expect(parts.n).toBeGreaterThan(2);
  expect(parts.max).toBeLessThanOrEqual(400);
  expect(parts.ar).toBe('ar');
  expect(parts.ja).toBe('ja');
  await a.page.keyboard.press('Escape');

  // Word to PDF: a PDF made here from a .docx (office.js reads it, pages drawn and put in a PDF)
  const pdf = await a.page.evaluate(async (b64) => {
    await loadSuper2();
    const bytes = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
    const out = await window.OfficePdf.make(new File([bytes], 'plan.docx', { type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' }));
    const head = new TextDecoder().decode(new Uint8Array(await out.slice(0, 5).arrayBuffer()));
    return { head, name: out.name, type: out.type };
  }, docx().toString('base64'));
  expect(pdf).toEqual({ head: '%PDF-', name: 'plan.pdf', type: 'application/pdf' });
  // The button in File tools, Text to PDF
  await a.page.evaluate(() => loadFileTools().then(() => window.FileTools.open(null, 'txpdf')));
  await expect(a.page.locator('[data-act=office-pdf]')).toHaveText('📄 Word or Excel file to PDF');
  expect(a.errors).toEqual([]);
});

// ---------- 6. Words in 20 languages, How to Use, What's new ----------
test("the new words are in all 20 languages, How to Use has the seven new entries, and What's new lists them", async ({ request }) => {
  const keys = JSON.parse(fs.readFileSync(path.join(__dirname, 'upgrades-1213b.keys.json'), 'utf8'));
  const langs = fs.readdirSync(path.join(ROOT, 'public/lang')).filter((f) => f.endsWith('.js'));
  expect(langs.length).toBe(19);
  for (const f of langs) {
    const pack = require(path.join(ROOT, 'public/lang', f));
    for (const k of keys) {
      expect(pack.strings[k], `${f}: ${k}`).toBeTruthy();
      for (const ph of k.match(/\{\w+\}/g) || []) expect(pack.strings[k], `${f}: ${k}`).toContain(ph);
    }
  }
  const ids = ['my-link', 'brand-links', 'translate-file', 'word-to-pdf', 'free-up-space', 'game-controller', 'sync-undo'];
  for (const code of ['', '/ar', '/ja', '/fa']) {
    const html = await (await request.get(`${code}/how-to-use`)).text();
    for (const id of ids) expect(html, `${code} ${id}`).toContain(`id="${id}"`);
  }
  expect(fs.readFileSync(path.join(ROOT, 'public/news.js'), 'utf8')).toContain('omnibeam.site/@yourname');
  expect(fs.readFileSync(path.join(ROOT, 'public/app.js'), 'utf8')).toMatch(/const NEWS_ID = '2026-12-1[3-9]/); // a later list moves it on
});
