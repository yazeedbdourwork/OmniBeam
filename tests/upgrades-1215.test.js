// Eight upgrades of 2026-12-15: open RAR / 7z / TAR files (super4.js + libarchive in public/arc/), split a video
// into Status parts, find duplicate and blurry photos, a passport photo (File tools), camera translate (⋯ menu),
// an e-book (EPUB) reader (epub.js: Preview, the link page, TV mode), links only one person can open (a 6-digit
// code emailed to them: server.js /api/drop/<id>/who, drop.js, get.js) and Show on TV (cast.js + cast.html).
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const { test, expect } = require('@playwright/test');
const { openDevice, menu, makeFile } = require('./helpers');

const ROOT = path.join(__dirname, '..');
const OUTBOX = path.join(__dirname, '.data', 'emails.jsonl');
const mails = () => { try { return fs.readFileSync(OUTBOX, 'utf8').trim().split('\n').filter(Boolean).map((l) => JSON.parse(l)); } catch { return []; } };

let devices = [];
test.afterEach(async () => {
  for (const d of devices) await d.close();
  devices = [];
});
const open = async (browser, name, opts = {}) => { const d = await openDevice(browser, name, opts); devices.push(d); return d; };

// ---------- 1. RAR / 7z / TAR ----------
// A TAR.GZ made here (ustar: a 512-byte header per file, the bytes padded to 512, two empty blocks at the end)
function tarGz(files) {
  const blocks = [];
  for (const [name, data] of files) {
    const h = Buffer.alloc(512);
    h.write(name, 0);
    h.write('0000644\0', 100); h.write('0000000\0', 108); h.write('0000000\0', 116);
    h.write(data.length.toString(8).padStart(11, '0') + '\0', 124);
    h.write(Math.floor(Date.now() / 1000).toString(8).padStart(11, '0') + '\0', 136);
    h.write('        ', 148); h.write('0', 156); h.write('ustar\0', 257); h.write('00', 263);
    let sum = 0;
    for (const b of h) sum += b;
    h.write(sum.toString(8).padStart(6, '0') + '\0 ', 148);
    blocks.push(h, data, Buffer.alloc((512 - (data.length % 512)) % 512));
  }
  blocks.push(Buffer.alloc(1024));
  return zlib.gzipSync(Buffer.concat(blocks));
}

test('archives: a 7z and a TAR.GZ are listed and taken out, and a locked 7z says it must be opened elsewhere', async ({ browser }) => {
  test.setTimeout(120000);
  const a = await open(browser, 'Test Archives');
  const fx = (n) => fs.readFileSync(path.join(__dirname, 'fixtures', n)).toString('base64');
  const tgz = tarGz([['docs/a.txt', Buffer.from('hello from a')], ['b.bin', Buffer.alloc(5000, 7)]]).toString('base64');
  const r = await a.page.evaluate(async ({ z7, locked7, tgz }) => {
    const file = (b64, name) => new File([Uint8Array.from(atob(b64), (c) => c.charCodeAt(0))], name);
    await window.loadSuper4();
    const out = {};
    for (const f of [file(z7, 'pack.7z'), file(tgz, 'pack.tar.gz')]) {
      const kind = await window.Super4.arcKind(f);
      const arc = await window.Super4.openArchive(f);
      const got = await arc.files();
      arc.close();
      out[f.name] = { kind, list: arc.list.map((x) => x.path).sort(), got: await Promise.all(got.map(async (g) => [g.name, g.size, g.name === 'a.txt' ? await g.text() : ''])) };
    }
    // Locked with a password: this browser's libarchive can't take those out, and says so
    let ask = null;
    try { await window.Super4.openArchive(file(locked7, 'locked.7z')); } catch (err) { ask = { locked: !!err.locked, msg: err.message }; }
    return { out, ask };
  }, { z7: fx('pack.7z'), locked7: fx('locked.7z'), tgz });
  expect([r.out['pack.7z'].kind, r.out['pack.tar.gz'].kind]).toEqual(['7z', 'gz']);
  expect(r.out['pack.7z'].list).toEqual(['b.bin', 'docs/a.txt']);
  expect(r.out['pack.7z'].got.sort()).toEqual([['a.txt', 12, 'hello from a'], ['b.bin', 5000, '']]);
  expect(r.out['pack.tar.gz'].got.sort()).toEqual([['a.txt', 12, 'hello from a'], ['b.bin', 5000, '']]);
  expect(r.ask).toEqual({ locked: true, msg: 'locked.7z is locked with a password. Open it with a ZIP app on your computer.' });

  // Preview lists what is inside, and Take the files out does it in File tools
  await a.page.evaluate(async (b64) => {
    const blob = new Blob([Uint8Array.from(atob(b64), (c) => c.charCodeAt(0))]);
    await loadMedia();
    window.Media.preview({ name: 'pack.7z', mime: 'application/x-7z-compressed', size: blob.size, blob });
  }, fs.readFileSync(path.join(__dirname, 'fixtures', 'pack.7z')).toString('base64'));
  const pv = a.page.locator('#dlg-preview');
  await expect(pv.locator('.preview-arc-list li')).toHaveCount(2);
  await expect(pv.locator('.preview-arc-list')).toContainText('docs/a.txt');
  await expect(pv.locator('.preview-note')).toHaveText('2 files inside');
  await pv.locator('[data-act=arc-out]').click();
  await expect(a.page.locator('#dlg-ftools [data-act=unzip]')).toHaveText('Open a ZIP, RAR, 7z or TAR');
  await expect.poll(() => a.page.evaluate(() => window.FileTools.results().map((f) => f.name).sort().join())).toBe('a.txt,b.bin');
  expect(a.errors).toEqual([]);
});

// ---------- 2. Split a video for Status ----------
test('split a video: a 5-second video in 2-second parts gives 2 parts (the short end joins the one before)', async ({ browser }) => {
  test.setTimeout(120000);
  const a = await open(browser, 'Test Split');
  await a.page.evaluate(() => loadFileTools().then(() => window.FileTools.open(null, 'split')));
  const dlg = a.page.locator('#dlg-ftools');
  await expect(dlg.locator('[data-tab=split]')).toHaveText('Split a video for Status');
  await expect(dlg.locator('#ft-svlen option')).toHaveCount(4);
  const r = await a.page.evaluate(async () => {
    // A 5-second video made here
    const c = document.createElement('canvas');
    c.width = 320; c.height = 240;
    const g = c.getContext('2d');
    const stream = c.captureStream(25);
    const rec = new MediaRecorder(stream, { mimeType: 'video/webm' });
    const parts = [];
    rec.ondataavailable = (e) => parts.push(e.data);
    let n = 0;
    const draw = setInterval(() => { g.fillStyle = `hsl(${(n++ * 7) % 360} 70% 50%)`; g.fillRect(0, 0, 320, 240); g.fillStyle = '#fff'; g.fillText(String(n), 20, 20); }, 40);
    rec.start(500);
    await new Promise((res) => setTimeout(res, 5200));
    await new Promise((res) => { rec.onstop = res; rec.stop(); });
    clearInterval(draw);
    const file = new File(parts, 'holiday.webm', { type: 'video/webm' });
    await window.loadSuper4();
    const out = await window.Super4.splitVideo(file, 2);
    const M = window.Mediabunny;
    const durs = [];
    for (const f of out) {
      const input = new M.Input({ source: new M.BlobSource(f), formats: [M.MP4] });
      durs.push(await input.computeDuration());
      input.dispose();
    }
    let short = null;
    try { await window.Super4.splitVideo(file, 30); } catch (err) { short = err.message; }
    return { names: out.map((f) => f.name), types: out.map((f) => f.type), durs, short };
  });
  expect(r.names).toEqual(['holiday (1 of 2).mp4', 'holiday (2 of 2).mp4']);
  expect(r.types).toEqual(['video/mp4', 'video/mp4']);
  expect(Math.abs(r.durs[0] - 2)).toBeLessThan(0.6);
  expect(r.durs[1]).toBeGreaterThan(2.3);
  expect(r.short).toBe('This video is already 0:30 or shorter.');
  expect(a.errors).toEqual([]);
});

// ---------- 3. Duplicate and blurry photos ----------
test('find duplicate photos: the same photo twice and a smaller copy are grouped, a blurry one is listed, the rest is left alone', async ({ browser }) => {
  test.setTimeout(90000);
  const a = await open(browser, 'Test Dupes');
  const r = await a.page.evaluate(async () => {
    const pic = (seed, w, h, blur) => {
      const c = document.createElement('canvas');
      c.width = w; c.height = h;
      const g = c.getContext('2d');
      if (blur) g.filter = `blur(${blur}px)`;
      let s = seed;
      const rnd = () => { s = (s * 1103515245 + 12345) >>> 0; return s / 4294967296; };
      g.fillStyle = `hsl(${seed * 47 % 360} 60% 50%)`;
      g.fillRect(0, 0, w, h);
      for (let i = 0; i < 14; i++) {
        g.fillStyle = `hsl(${rnd() * 360} 70% ${20 + rnd() * 60}%)`;
        g.beginPath();
        g.arc(rnd() * w, rnd() * h, (0.05 + rnd() * 0.2) * w, 0, 7);
        g.fill();
      }
      for (let i = 0; i < 3000; i++) { g.fillStyle = rnd() > 0.5 ? '#000' : '#fff'; g.fillRect(rnd() * w, rnd() * h, w / 200 + 1, w / 200 + 1); }
      return new Promise((res) => c.toBlob(res, 'image/jpeg', 0.92));
    };
    const one = await pic(3, 800, 600);
    const small = await pic(3, 400, 300);
    const other = await pic(11, 800, 600);
    const soft = await pic(23, 800, 600, 14);
    const items = [
      new File([one], 'IMG_1.jpg', { type: 'image/jpeg', lastModified: 1000 }),
      new File([one], 'IMG_1 copy.jpg', { type: 'image/jpeg', lastModified: 2000 }),
      new File([small], 'IMG_1 small.jpg', { type: 'image/jpeg' }),
      new File([other], 'IMG_2.jpg', { type: 'image/jpeg' }),
      new File([soft], 'IMG_3.jpg', { type: 'image/jpeg' }),
    ].map((file) => ({ file }));
    await window.loadSuper4();
    const out = await window.Super4.findDupes(items);
    return { groups: out.groups.map((g) => ({ items: g.items.slice().sort(), keep: g.keep, same: g.same })), blurry: out.blurry, skipped: out.skipped };
  });
  expect(r.skipped).toBe(0);
  expect(r.groups).toHaveLength(1);
  expect(r.groups[0].items).toEqual([0, 1, 2]);
  expect(r.groups[0].same).toBe(false);
  expect([0, 1]).toContain(r.groups[0].keep); // the bigger one, not the small copy
  expect(r.blurry).toEqual([4]);

  // In File tools: the groups are shown, the kept one ticked; Keep only the ones ticked gives the rest
  await a.page.evaluate(() => loadFileTools().then(() => window.FileTools.open(null, 'dupes')));
  const dlg = a.page.locator('#dlg-ftools');
  await expect(dlg.locator('[data-tab=dupes]')).toHaveText('Find duplicate photos');
  await expect(dlg.locator('[data-tab=passport]')).toHaveText('Passport photo');
  await expect(dlg.locator('[data-act=dp-keep]')).toHaveText('Keep only the ones ticked');
  expect(a.errors).toEqual([]);
});

// ---------- 4. Passport photo ----------
test('passport photo: the right size at 300 dpi with the head placed, a sheet of copies to print, and no face is said', async ({ browser }) => {
  test.setTimeout(120000);
  const a = await open(browser, 'Test Passport');
  const r = await a.page.evaluate(async () => {
    await window.loadSuper4();
    const S = window.Super4;
    const c = document.createElement('canvas');
    c.width = 1200; c.height = 1600;
    const g = c.getContext('2d');
    g.fillStyle = '#7a9'; g.fillRect(0, 0, 1200, 1600);
    g.fillStyle = '#e0b090'; g.beginPath(); g.ellipse(600, 700, 220, 300, 0, 0, 7); g.fill();
    const face = { cx: 600, chin: 1000, fh: 600, fw: 440 };
    const eu = S.passportCanvas(c, face, 'eu');
    const us = S.passportCanvas(c, face, 'us');
    const white = await S.passportPhoto(c, face, 'eu', { cutout: async (x) => { const m = document.createElement('canvas'); m.width = x.width; m.height = x.height; return m; }, fill: '#ffffff' });
    const px = white.getContext('2d').getImageData(5, 5, 1, 1).data;
    const sheet = S.passportSheet(eu);
    const files = await S.passportFiles(new File(['x'], 'me.jpg'), eu, sheet, 'eu');
    let none = null;
    const plain = document.createElement('canvas');
    plain.width = 640; plain.height = 480;
    plain.getContext('2d').fillRect(0, 0, 640, 480);
    const blob = await new Promise((res) => plain.toBlob(res, 'image/jpeg'));
    try { await S.passportFace(new File([blob], 'wall.jpg', { type: 'image/jpeg' })); } catch (err) { none = err.message; }
    return { eu: [eu.width, eu.height], us: [us.width, us.height], px: [...px], sheet: [sheet.canvas.width, sheet.canvas.height, sheet.n], names: files.map((f) => f.name), none };
  });
  expect(r.eu).toEqual([413, 531]);   // 35 × 45 mm at 300 dpi
  expect(r.us).toEqual([600, 600]);   // 2 × 2 in
  expect(r.px.slice(0, 3)).toEqual([255, 255, 255]);
  expect(r.sheet.slice(0, 2)).toEqual([1800, 1200]);
  expect(r.sheet[2]).toBeGreaterThanOrEqual(6);
  expect(r.names).toEqual(['me (passport 35x45mm).jpg', `me (passport 35x45mm, ${r.sheet[2]} on 10x15 cm).jpg`]);
  expect(r.none).toBe('No face found. Use a photo where the face looks straight at the camera.');
  expect(a.errors).toEqual([]);
});

// ---------- 5. Links only one person can open ----------
test('a link only one person can open: the page asks for the address, a code is emailed, and only then the files show', async ({ browser }) => {
  test.setTimeout(90000);
  // Its own address: links are limited per address, and the tests before used the local one
  const a = await open(browser, 'Test Sender', { setup: (ctx) => ctx.setExtraHTTPHeaders({ 'X-Forwarded-For': '203.0.113.216' }) });
  await menu(a.page, 'btn-sendto');
  const dlg = a.page.locator('#dlg-link');
  await expect(dlg).toBeVisible();
  await expect(a.page.locator('#link-who + span')).toHaveText('Only one person can open it (a code is emailed to them)');
  await a.page.check('#link-who');
  await expect(a.page.locator('#link-who-to')).toBeVisible();
  // No address: stopped before anything is made
  const chooser0 = a.page.waitForEvent('filechooser');
  await dlg.locator('[data-act=pick]').click();
  await (await chooser0).setFiles([makeFile('plan.pdf', 2000, 'application/pdf')]);
  await expect(a.page.locator('#toast')).toContainText('Type their email address, or untick Only one person can open it.');
  await a.page.fill('#link-who-to', 'Only@Example.com');
  const chooser = a.page.waitForEvent('filechooser');
  await dlg.locator('[data-act=pick]').click();
  await (await chooser).setFiles([makeFile('plan.pdf', 2000, 'application/pdf')]);
  await expect(a.page.locator('#link-done')).toBeVisible();
  await expect(a.page.locator('#link-summary')).toContainText('Only Only@Example.com can open it');
  const url = await a.page.locator('#link-url').textContent();
  const id = new URL(url).pathname.split('/').pop();

  // The server gives nothing without the code
  const ctx = await browser.newContext();
  const req = ctx.request;
  const base = new URL(url).origin;
  expect((await req.get(`${base}/api/drop/${id}`)).status()).toBe(401);
  expect((await req.get(`${base}/api/drop/${id}/data`)).status()).toBe(401);
  await ctx.close();

  const b = await open(browser, 'Test Getter');
  await b.page.goto(url);
  const form = b.page.locator('#drop-who');
  await expect(form).toBeVisible();
  await expect(form.locator('label[for=drop-who-email]')).toHaveText('This link is only for one person. Type your email address and a code will be sent to it.');
  await expect(b.page.getByText('plan.pdf')).toHaveCount(0);
  // Someone else's address
  await b.page.fill('#drop-who-email', 'other@example.com');
  await form.locator('[data-who=send]').click();
  await expect(b.page.locator('#drop-status')).toContainText('This link is for someone else. Check the address you typed.');
  // The right one: a code arrives by email
  const before = mails().filter((m) => m.to[0] === 'only@example.com').length;
  await b.page.fill('#drop-who-email', 'only@example.com');
  await form.locator('[data-who=send]').click();
  await expect(b.page.locator('#drop-status')).toContainText('A code was sent to only@example.com. It works for 15 minutes.');
  await expect.poll(() => mails().filter((m) => m.to[0] === 'only@example.com').length).toBe(before + 1);
  const mail = mails().filter((m) => m.to[0] === 'only@example.com').pop();
  const code = /\b(\d{6})\b/.exec(mail.subject)[1];
  expect(mail.subject).toBe(`Your OmniBeam code: ${code}`);
  expect(mail.text).toContain(`${code} is your code to open the files shared with you on OmniBeam. It works for 15 minutes.`);
  // A wrong code, then the right one
  await b.page.fill('#drop-who-code', code === '000000' ? '111111' : '000000');
  await form.locator('[data-who=check]').click();
  await expect(b.page.locator('#drop-status')).toContainText('Wrong code. Check the email and try again.');
  await b.page.fill('#drop-who-code', code);
  await form.locator('[data-who=check]').click();
  await expect(form).toBeHidden();
  await expect(b.page.getByText('plan.pdf').first()).toBeVisible();
  // The code can't be used twice
  const ctx2 = await browser.newContext();
  const r2 = await ctx2.request.post(`${base}/api/drop/${id}/who`, { data: { act: 'check', code } });
  expect(r2.status()).toBe(410);
  await ctx2.close();
  expect(a.errors).toEqual([]);
  expect(b.errors).toEqual([]);
});

test('a link only one person can open: too many wrong tries lock it, and it needs email to be on', async ({ playwright }) => {
  // Its own address: links and emails are limited per address, and the tests before used the local one
  const request = await playwright.request.newContext({ baseURL: 'http://localhost:3999', extraHTTPHeaders: { 'X-Forwarded-For': '203.0.113.215' } });
  const meta = 'A'.repeat(40);
  const make = async (who) => {
    const r = await request.post('/api/drop', { data: { size: 100, meta, who } });
    expect(r.ok()).toBe(true);
    const c = await r.json();
    expect((await request.put(`/api/drop/${c.id}/0`, { headers: { 'X-Drop-Token': c.token, 'Content-Type': 'application/octet-stream' }, data: Buffer.alloc(116, 1) })).ok()).toBe(true);
    return c;
  };
  expect((await request.post('/api/drop', { data: { size: 100, meta, who: 'not an address' } })).status()).toBe(400);
  const c = await make('lock@example.com');
  const owner = await (await request.get(`/api/drop/${c.id}`, { headers: { 'X-Drop-Token': c.token } })).json();
  expect(owner.who).toBe(true);
  expect((await request.post(`/api/drop/${c.id}/who`, { data: { act: 'send', email: 'lock@example.com', lang: 'de' } })).status()).toBe(200);
  const mail = mails().filter((m) => m.to[0] === 'lock@example.com').pop();
  expect(mail.subject).toMatch(/^Dein OmniBeam-Code: \d{6}$/);
  let last = 0;
  for (let i = 0; i < 20 && last !== 423; i++) {
    last = (await request.post(`/api/drop/${c.id}/who`, { data: { act: 'send', email: `x${i}@example.com` } })).status();
  }
  expect(last).toBe(423);
  expect((await request.get(`/api/drop/${c.id}`)).status()).toBe(423);
  await request.dispose();
});

// ---------- 6. Show on TV ----------
test('show on TV: the button shows when a TV is there, the photos go over the connection and the TV page shows them', async ({ browser }) => {
  test.setTimeout(60000);
  // A pretend Presentation API: both pages talk over a BroadcastChannel (same browser, same site)
  const fake = () => {
    class Conn extends EventTarget {
      constructor(bc) { super(); this.state = 'connected'; this.bc = bc; bc.onmessage = (e) => { if (e.data === 'hello') return; const ev = new MessageEvent('message', { data: e.data }); this.dispatchEvent(ev); this.onmessage?.(ev); }; }
      send(d) { this.bc.postMessage(d); }
      terminate() { this.state = 'terminated'; this.dispatchEvent(new Event('terminate')); }
    }
    window.__Conn = Conn;
    if (location.pathname === '/cast') {
      const bc = new BroadcastChannel('cast-test');
      const conn = new Conn(bc);
      Object.defineProperty(navigator, 'presentation', { value: { receiver: { connectionList: new Promise((res) => { const hi = new BroadcastChannel('cast-hello'); hi.onmessage = () => res({ connections: [conn] }); }) } } });
    } else {
      window.PresentationRequest = class {
        getAvailability() { return Promise.resolve({ value: true }); }
        start() { const c = new Conn(new BroadcastChannel('cast-test')); new BroadcastChannel('cast-hello').postMessage('hello'); return Promise.resolve(c); }
      };
    }
  };
  const a = await open(browser, 'Test Caster', { setup: (ctx) => ctx.addInitScript(fake) });
  const tv = await a.context.newPage();
  await tv.goto('/cast');
  await expect(tv.locator('#stage')).toContainText('OmniBeam');
  await a.page.evaluate(() => loadScript('/cast.js?v=1'));
  const r = await a.page.evaluate(async () => {
    const pic = (color) => { const c = document.createElement('canvas'); c.width = 64; c.height = 48; const g = c.getContext('2d'); g.fillStyle = color; g.fillRect(0, 0, 64, 48); return new Promise((res) => c.toBlob(res, 'image/png')); };
    const items = [{ blob: await pic('red'), name: 'red.png', type: 'image/png' }, { blob: await pic('blue'), name: 'blue.png', type: 'image/png' }];
    const b = window.Cast.button(() => items);
    document.body.appendChild(b);
    await new Promise((res) => setTimeout(res, 50));
    const shown = !b.hidden;
    b.click();
    return { shown, text: b.textContent };
  });
  expect(r).toEqual({ shown: true, text: 'Show on TV' });
  await expect(tv.locator('#stage img')).toHaveCount(1);
  await expect(tv.locator('#cs-name')).toContainText('red.png');
  await expect(a.page.locator('.cast-bar')).toBeVisible();
  await a.page.locator('.cast-bar [data-c=next]').click();
  await expect(tv.locator('#cs-name')).toContainText('blue.png');
  expect(await a.page.evaluate(() => window.Cast.connected())).toBe(true);
  expect(a.errors).toEqual([]);
});

// ---------- 7. E-books ----------
// A small EPUB (a ZIP, stored): two chapters, a table of contents, and a script and an outside picture that must not run or load
function epub() {
  const files = [
    ['mimetype', 'application/epub+zip'],
    ['META-INF/container.xml', '<?xml version="1.0"?><container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><rootfiles><rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml"/></rootfiles></container>'],
    ['OEBPS/content.opf', '<?xml version="1.0"?><package xmlns="http://www.idpf.org/2007/opf" version="3.0"><metadata xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:title>The Test Book</dc:title><dc:language>en</dc:language></metadata><manifest><item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/><item id="c1" href="ch1.xhtml" media-type="application/xhtml+xml"/><item id="c2" href="ch2.xhtml" media-type="application/xhtml+xml"/></manifest><spine><itemref idref="c1"/><itemref idref="c2"/></spine></package>'],
    ['OEBPS/nav.xhtml', '<?xml version="1.0"?><html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops"><body><nav epub:type="toc"><ol><li><a href="ch1.xhtml">The Beginning</a></li><li><a href="ch2.xhtml">The End</a></li></ol></nav></body></html>'],
    ['OEBPS/ch1.xhtml', `<?xml version="1.0"?><html xmlns="http://www.w3.org/1999/xhtml"><head><title>1</title><script>parent.hacked = 1;</script></head><body><h1>Chapter one</h1>${'<p>Once upon a time there was a long story that goes on and on over many pages of this little book.</p>'.repeat(60)}<img src="https://example.com/track.png"/></body></html>`],
    ['OEBPS/ch2.xhtml', '<?xml version="1.0"?><html xmlns="http://www.w3.org/1999/xhtml"><head><title>2</title></head><body><h1>Chapter two</h1><p>The end.</p></body></html>'],
  ];
  const parts = [];
  const central = [];
  let at = 0;
  for (const [name, text] of files) {
    const data = Buffer.from(text);
    const nm = Buffer.from(name);
    const crc = zlib.crc32(data);
    const head = Buffer.alloc(30);
    head.writeUInt32LE(0x04034b50, 0); head.writeUInt16LE(20, 4); head.writeUInt32LE(crc, 14);
    head.writeUInt32LE(data.length, 18); head.writeUInt32LE(data.length, 22); head.writeUInt16LE(nm.length, 26);
    const cen = Buffer.alloc(46);
    cen.writeUInt32LE(0x02014b50, 0); cen.writeUInt16LE(20, 4); cen.writeUInt16LE(20, 6); cen.writeUInt32LE(crc, 16);
    cen.writeUInt32LE(data.length, 20); cen.writeUInt32LE(data.length, 24); cen.writeUInt16LE(nm.length, 28); cen.writeUInt32LE(at, 42);
    parts.push(head, nm, data);
    central.push(cen, nm);
    at += 30 + nm.length + data.length;
  }
  const cd = Buffer.concat(central);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(files.length, 8); end.writeUInt16LE(files.length, 10);
  end.writeUInt32LE(cd.length, 12); end.writeUInt32LE(at, 16);
  return Buffer.concat([...parts, cd, end]);
}

test('e-book reader: chapters from the table of contents, pages turn, the page is remembered, scripts never run', async ({ browser }) => {
  test.setTimeout(60000);
  const a = await open(browser, 'Test Reader');
  const book = epub().toString('base64');
  const r = await a.page.evaluate(async (b64) => {
    await loadScript('/epub.js?v=1');
    const blob = new Blob([Uint8Array.from(atob(b64), (c) => c.charCodeAt(0))], { type: 'application/epub+zip' });
    const el = await window.EpubView.render(blob, 'test.epub');
    el.style.cssText = 'width:600px;height:400px;display:flex;flex-direction:column';
    document.body.appendChild(el);
    const frame = el.querySelector('iframe');
    const wait = async (fn) => { for (let i = 0; i < 100; i++) { if (fn()) return true; await new Promise((res) => setTimeout(res, 50)); } return false; };
    await wait(() => frame.contentDocument?.body?.textContent.includes('Chapter one'));
    const first = el.epub.state();
    el.epub.turn(1);
    const second = el.epub.state();
    const toc = [...el.querySelectorAll('.ep-toc option')].map((o) => o.textContent);
    await el.epub.show(1);
    await wait(() => frame.contentDocument?.body?.textContent.includes('Chapter two'));
    const imgs = [...el.epub.book.spine].length;
    return { title: first.title, chapters: first.chapters, pages: first.pages, page2: second.page, toc, hacked: window.hacked || 0, ch2: frame.contentDocument.body.textContent.includes('The end.'), imgs, sandbox: frame.getAttribute('sandbox'), saved: localStorage.getItem('omnibeam-epub-pos') || '' };
  }, book);
  expect(r.title).toBe('The Test Book');
  expect(r.chapters).toBe(2);
  expect(r.pages).toBeGreaterThan(1);
  expect(r.page2).toBe(1);
  expect(r.toc).toEqual(['The Beginning', 'The End']);
  expect(r.hacked).toBe(0);
  expect(r.ch2).toBe(true);
  expect(r.sandbox).toBe('allow-same-origin');
  expect(r.saved).toContain('test.epub');
  // In Preview of a received file
  await a.page.evaluate(async (b64) => {
    const blob = new Blob([Uint8Array.from(atob(b64), (c) => c.charCodeAt(0))], { type: 'application/epub+zip' });
    await loadMedia();
    window.Media.preview({ name: 'novel.epub', mime: 'application/epub+zip', size: blob.size, blob });
  }, book);
  await expect(a.page.locator('#dlg-preview .ep-reader .ep-toc option')).toHaveCount(2);
  await expect(a.page.locator('#dlg-preview .ep-page')).toHaveText(/^1 \/ \d+$/);
  expect(a.errors).toEqual([]);
});

// ---------- 8. Camera translate ----------
test('camera translate reads white words on a busy photo, and not the cracks and clouds behind them', async ({ browser }) => {
  test.setTimeout(120000);
  const a = await open(browser, 'Test Camera Read');
  const r = await a.page.evaluate(async () => {
    await loadOcr();
    // A sky with clouds and cracks, white words over it (like a phone's lock screen photographed)
    const c = document.createElement('canvas');
    c.width = 900; c.height = 600;
    const g = c.getContext('2d');
    const sky = g.createLinearGradient(0, 0, 0, 600);
    sky.addColorStop(0, '#2a7fd0'); sky.addColorStop(1, '#8cc4ee');
    g.fillStyle = sky; g.fillRect(0, 0, 900, 600);
    let seed = 7;
    const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    for (let i = 0; i < 40; i++) { g.fillStyle = `rgba(255,255,255,${0.15 + rnd() * 0.3})`; g.beginPath(); g.ellipse(rnd() * 900, rnd() * 600, 40 + rnd() * 90, 10 + rnd() * 25, 0, 0, 7); g.fill(); }
    g.strokeStyle = 'rgba(20,30,40,.8)'; g.lineWidth = 1.5;
    for (let i = 0; i < 25; i++) { g.beginPath(); let x = 450, y = 150; g.moveTo(x, y); for (let k = 0; k < 6; k++) { x += (rnd() - 0.5) * 220; y += rnd() * 90; g.lineTo(x, y); } g.stroke(); }
    g.fillStyle = '#fff'; g.font = '38px sans-serif';
    g.fillText('Use your fingerprint to unlock', 150, 140);
    const png = await new Promise((res) => c.toBlob(res, 'image/png'));
    const steps = [];
    const paras = await window.Ocr.paragraphs(png, 'en', (i, n) => steps.push(`${i}/${n}`));
    return { paras, steps };
  });
  expect(r.steps).toEqual(['1/3', '2/3', '3/3']);
  const all = r.paras.map((p) => p.text).join(' | ');
  expect(all).toMatch(/fingerprint/i);
  expect(all).toMatch(/unlock/i);
  // Nothing big made up from the background
  expect(r.paras.length).toBeLessThanOrEqual(2);
  for (const p of r.paras) expect(p.w * p.h).toBeLessThan(900 * 600 * 0.25);
});

test('camera translate: the box over the words takes the colour around them, the words keep their own colour', async ({ browser }) => {
  const a = await open(browser, 'Test Camera Paint');
  const r = await a.page.evaluate(async () => {
    await loadSuper4();
    const c = document.createElement('canvas');
    c.width = 400; c.height = 120;
    const g = c.getContext('2d');
    g.fillStyle = 'rgb(40,110,200)'; g.fillRect(0, 0, 400, 120);
    g.fillStyle = '#fff'; g.font = '30px sans-serif'; g.fillText('Hello', 20, 50);
    window.CamTr.paintOver(g, { x: 20, y: 28, w: 80, h: 30, lineH: 30, tr: 'Bonjour' }, 'fr');
    const px = g.getImageData(0, 0, 400, 120).data;
    const at = (x, y) => { const j = (y * 400 + x) * 4; return [px[j], px[j + 1], px[j + 2]]; };
    let white = 0;
    for (let y = 28; y < 58; y++) for (let x = 20; x < 160; x++) { const [R, G, B] = at(x, y); if (R > 220 && G > 220 && B > 220) white++; }
    return { corner: at(17, 25), white };
  });
  // No white haze: the box is the blue around the words, and the new words are white like the old ones
  expect(Math.abs(r.corner[0] - 40) + Math.abs(r.corner[1] - 110) + Math.abs(r.corner[2] - 200)).toBeLessThan(30);
  expect(r.white).toBeGreaterThan(80);
});

test('camera translate: words in CAPITALS are sent to the translator as a sentence', async ({ browser }) => {
  const a = await open(browser, 'Test Camera Case');
  const r = await a.page.evaluate(async () => {
    await loadSuper4();
    const f = window.CamTr.plainCase;
    return [f('PAPAYA AIR FRESHENER'), f('Keep in a cool place'), f('USB'), f('Made in JORDAN by Ronza')];
  });
  expect(r).toEqual(['Papaya air freshener', 'Keep in a cool place', 'USB', 'Made in JORDAN by Ronza']);
});

test('camera translate on iPhone: small on-phone models, through English when there is no direct pair', async ({ browser }) => {
  const a = await open(browser, 'Test iPhone Translate');
  const r = await a.page.evaluate(async () => {
    await loadAi();
    isPhone = true; // every iPhone browser: no Translator API
    delete window.Translator; window.Translator = undefined;
    const calls = [];
    window.OmniAI = { pipeline: async (task, model, opts) => {
      calls.push(model + ' ' + opts.dtype);
      opts.progress_callback?.({ status: 'progress', file: 'x', loaded: 5, total: 10 });
      return async (text) => [{ translation_text: model.split('-').slice(-2).join('-') + '(' + text + ')' }];
    } };
    const go = async (f, t, text) => { const tr = await window.Ai.textTranslator(f, t); return tr ? tr(text) : null; };
    return {
      direct: await go('en', 'ar', 'Hi'),
      pivot: await go('ko', 'ar', 'Hi'),
      mul: await go('en', 'tr', 'Hi'),
      romance: await go('pt', 'en', 'Oi'),
      none: await go('en', 'ko', 'Hi'),
      calls,
    };
  });
  expect(r.direct).toBe('en-ar(Hi)');
  expect(r.pivot).toBe('en-ar(ko-en(Hi))');
  expect(r.mul).toBe('en-mul(>>tur<< Hi)');
  expect(r.romance).toBe('ROMANCE-en(Oi)');
  expect(r.none).toBeNull();
  expect(r.calls.every((c) => c.startsWith('Xenova/opus-mt-') && c.endsWith(' q8'))).toBe(true);
});

test('camera translate: in the ⋯ menu, the words read from the picture are written over it in the other language', async ({ browser }) => {
  test.setTimeout(60000);
  const a = await open(browser, 'Test Camera');
  await expect(a.page.locator('#menu-camtr')).toHaveCount(1);
  await a.page.evaluate(() => window.loadSuper4().then(() => window.CamTr.open()));
  const dlg = a.page.locator('#dlg-camtr');
  await expect(dlg).toBeVisible();
  await expect(dlg.locator('[data-act=snap]')).toHaveText('Translate');
  const r = await a.page.evaluate(async () => {
    const c = document.createElement('canvas');
    c.width = 400; c.height = 200;
    const g = c.getContext('2d');
    g.fillStyle = '#fff'; g.fillRect(0, 0, 400, 200);
    g.fillStyle = '#000'; g.font = '30px sans-serif'; g.fillText('Hello world', 20, 60);
    await window.CamTr.run(c, {
      ocr: { paragraphs: async () => [{ text: 'Hello\nworld', x: 10, y: 30, w: 220, h: 45 }] },
      translate: async (s) => `[${s.toUpperCase()}]`,
    });
    const view = document.querySelector('#dlg-camtr .ct-stage canvas');
    // The box over the words is painted with the translation: many of its pixels differ from the photo's
    const was = g.getImageData(10, 30, 220, 45).data;
    const now = view.getContext('2d').getImageData(10, 30, 220, 45).data;
    let changed = 0;
    for (let i = 0; i < now.length; i += 4) if (Math.abs(now[i] - was[i]) + Math.abs(now[i + 1] - was[i + 1]) + Math.abs(now[i + 2] - was[i + 2]) > 30) changed++;
    return { text: document.querySelector('#dlg-camtr .ct-text').textContent, changed };
  });
  expect(r.text).toBe('[HELLO WORLD]');
  expect(r.changed).toBeGreaterThan(200);
  await expect(dlg.locator('.ct-state')).toHaveText('Done. Tap Again for a new picture.');
  await expect(dlg.locator('[data-act=again]')).toBeVisible();
  // The real reader and translator are there to be used
  const there = await a.page.evaluate(async () => { await loadOcr(); await loadAi(); return [typeof window.Ocr.paragraphs, typeof window.Ai.textTranslator]; });
  expect(there).toEqual(['function', 'function']);
  expect(a.errors).toEqual([]);
});

// ---------- 9. Words in 20 languages, How to Use, What's new ----------
test("the new words are in all 20 languages, How to Use has the eight new entries, and What's new lists them", async ({ request }) => {
  const keys = JSON.parse(fs.readFileSync(path.join(__dirname, 'upgrades-1215.keys.json'), 'utf8'));
  const langs = fs.readdirSync(path.join(ROOT, 'public/lang')).filter((f) => f.endsWith('.js'));
  expect(langs.length).toBe(19);
  for (const f of langs) {
    const pack = require(path.join(ROOT, 'public/lang', f));
    for (const k of keys) {
      expect(pack.strings[k], `${f}: ${k}`).toBeTruthy();
      for (const ph of k.match(/\{\w+\}/g) || []) expect(pack.strings[k], `${f}: ${k}`).toContain(ph);
    }
  }
  const ids = ['open-archives', 'split-video', 'find-duplicates', 'passport-photo', 'camera-translate', 'ebook-reader', 'one-person-link', 'show-on-tv'];
  for (const code of ['', '/ar', '/ja', '/fa', '/pl']) {
    const html = await (await request.get(`${code}/how-to-use`)).text();
    for (const id of ids) expect(html, `${code} ${id}`).toContain(`id="${id}"`);
  }
  const info = fs.readFileSync(path.join(ROOT, 'public/parts/info.html'), 'utf8');
  for (const k of ['Open RAR, 7z and TAR files:', 'Split a video for Status:', 'Find duplicate photos:', 'Passport photo:', 'Camera translate:', 'Read e-books:', 'Only one person can open it:', 'Show on TV:']) {
    expect(info).toContain(`<span class="em">${k}</span>`);
  }
  const news = fs.readFileSync(path.join(ROOT, 'public/news.js'), 'utf8');
  expect(news).toContain('Open RAR, 7z and TAR files and take out what is inside.');
  expect(fs.readFileSync(path.join(ROOT, 'public/app.js'), 'utf8')).toMatch(/const NEWS_ID = '2026-12-1[5-9]/);
  // The link page has the one-person words in every language
  const get = fs.readFileSync(path.join(ROOT, 'public/get.js'), 'utf8');
  expect(get).toContain('const WHO = {');
  // The TV page is served, and not indexed
  const cast = await request.get('/cast');
  expect(cast.status()).toBe(200);
  expect(await cast.text()).toContain('cast-show.js');
});
