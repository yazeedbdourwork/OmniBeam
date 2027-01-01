// Three upgrades of 2026-12-15 (second list): a secret note that can be read once (super5.js OnceNote + the reader's
// page onetime.js + server.js /api/once), ID card copy (super5.js IdCopy + File tools, Photos) and files already in
// the folder received files are saved in are skipped (app.js Dups.findAll + savefolder.js has + the computer app's
// OmniBeamApp.have).
const fs = require('fs');
const path = require('path');
const { test, expect } = require('@playwright/test');
const { openDevice, card, menu, makeFile } = require('./helpers');

const ROOT = path.join(__dirname, '..');
let devices = [];
test.afterEach(async () => {
  for (const d of devices) await d.close();
  devices = [];
});
const open = async (browser, name, opts = {}) => { const d = await openDevice(browser, name, opts); devices.push(d); return d; };
// Each test that makes notes comes from its own address (30 notes an hour per network)
let ip = 40;
const fromIp = () => `10.77.0.${ip++}`;

// ---------- 1. Secret notes ----------
test('secret note: made in the ⋯ menu, a link preview does not use it up, it opens once, then it is gone and the sender sees it was read', async ({ browser }) => {
  const addr = fromIp();
  const a = await open(browser, 'Note Maker', { setup: (c) => c.setExtraHTTPHeaders({ 'X-Forwarded-For': addr }) });
  await menu(a.page, 'menu-once');
  const dlg = a.page.locator('#dlg-once');
  await expect(dlg).toBeVisible();
  await expect(dlg.locator('[data-act=make]')).toBeDisabled();
  await dlg.locator('#on-text').fill('Wi-Fi password: hunter2 ✓\nسلام');
  await dlg.locator('#on-from').fill('Sam');
  await dlg.locator('#on-hours').selectOption('24');
  await dlg.locator('[data-act=make]').click();
  const link = dlg.locator('.on-link');
  await expect(link).toContainText('/n/');
  const url = await link.textContent();
  const id = url.match(/\/n\/([A-Za-z0-9_-]+)#/)[1];
  // The text is gone from the box and isn't kept on this device: only the id, token and state
  await expect(dlg.locator('#on-text')).toHaveValue('');
  const kept = await a.page.evaluate(() => localStorage.getItem('omnibeam-once'));
  expect(kept).not.toContain('hunter2');
  expect(kept).not.toContain(url.split('#')[1]);
  await expect(dlg.locator('.on-list li')).toHaveCount(1);
  await expect(dlg.locator('.on-list li')).toContainText('Not read yet');

  // A chat app's preview opens the page (and may ask the server): the note is still there
  const ctx = await browser.newContext();
  const r = await ctx.newPage();
  await r.goto(url.replace(/^https?:\/\/[^/]+/, ''));
  await expect(r.locator('#on-show')).toBeVisible();
  await expect(r.locator('#on-status')).toContainText('It can be read only once');
  const st = await (await r.request.get(`/api/once/${id}`)).json();
  expect(st.state).toBe('');
  expect(st.expires - Date.now()).toBeGreaterThan(23 * 3600000);
  expect(st.expires - Date.now()).toBeLessThan(25 * 3600000);
  // Opened: the text, who it is from, Copy; the key is taken out of the address
  await r.locator('#on-show').click();
  await expect(r.locator('#on-text')).toHaveText('Wi-Fi password: hunter2 ✓\nسلام');
  await expect(r.locator('#on-status')).toHaveText('From Sam:');
  await expect(r.locator('#on-copy')).toBeVisible();
  expect(new URL(r.url()).hash).toBe('');
  // Again (a fresh visit): already read, and the server has nothing left to send
  await r.goto('about:blank');
  await r.goto(url.replace(/^https?:\/\/[^/]+/, ''));
  await expect(r.locator('#on-status')).toContainText('This note was already read');
  await expect(r.locator('#on-show')).toBeHidden();
  const again = await r.request.post(`/api/once/${id}/open`);
  expect(again.status()).toBe(410);
  expect(fs.existsSync(path.join(__dirname, '.data', 'once', `${id}.bin`))).toBe(false);
  await ctx.close();

  // The sender's device finds out
  await a.page.evaluate(() => window.OnceNote.check());
  await expect(dlg.locator('.on-list li')).toContainText('✓ Read');
  await expect(a.page.locator('#toast')).toContainText('Your secret note was read');
  expect(a.errors).toEqual([]);
});

test('secret note: the sender can delete it first, a wrong token can not, a missing key says so, and the limits hold', async ({ browser, request }) => {
  const addr = fromIp();
  const a = await open(browser, 'Note Deleter', { setup: (c) => c.setExtraHTTPHeaders({ 'X-Forwarded-For': addr }) });
  const made = await a.page.evaluate(async () => { await loadSuper5(); return window.OnceNote.create('delete me', '', 1); });
  expect(made.expires - Date.now()).toBeLessThan(3700000);
  const wrong = await request.delete(`/api/once/${made.id}`, { headers: { 'X-Once-Token': '0'.repeat(32) } });
  expect(wrong.status()).toBe(403);
  expect((await request.get(`/api/once/${made.id}`)).status()).toBe(200);
  await a.page.evaluate(async () => { window.OnceNote.open(); });
  await a.page.locator('#dlg-once .on-list li button').click();
  await expect(a.page.locator('#dlg-once .on-list li')).toHaveCount(0);
  expect((await request.get(`/api/once/${made.id}`)).status()).toBe(404);
  // Its page now says it doesn't exist
  const page = await (await browser.newContext()).newPage();
  await page.goto(`/n/${made.id}#${made.url.split('#')[1]}`);
  await expect(page.locator('#on-status')).toHaveText("This note doesn't exist or has expired.");
  // A link without its key
  await page.goto(`/n/${made.id}`);
  await expect(page.locator('#on-status')).toContainText('the link may be incomplete');
  await page.context().close();
  // Too long here, and too big for the server
  const err = await a.page.evaluate(() => window.OnceNote.create('x'.repeat(10001)).then(() => '', (e) => e.message));
  expect(err).toBe('The note is too long (up to 10,000 characters).');
  const big = await request.post('/api/once', { headers: { 'Content-Type': 'application/octet-stream', 'X-Forwarded-For': fromIp() }, data: Buffer.alloc(70000, 1) });
  expect(big.status()).toBe(413);
  // The page is served (not indexed), and the service worker leaves it to the network
  const html = await request.get('/n/abcdefgh12345');
  expect(html.status()).toBe(200);
  expect(html.headers()['x-robots-tag']).toContain('noindex');
  expect(fs.readFileSync(path.join(ROOT, 'service-worker.js'), 'utf8')).toContain('|n\\/|');
  expect(a.errors).toEqual([]);
});

// ---------- 2. ID card copy ----------
// A photo of a card on a dark table, a little turned and in perspective: [top left, top right, bottom right, bottom left]
const CORNERS = [[260, 200], [940, 240], [905, 660], [225, 612]];
async function cardPhoto(page, corners = CORNERS, name = 'card.png', w = 1200, h = 900) {
  return page.evaluateHandle(async ({ corners, name, w, h }) => {
    const c = Object.assign(document.createElement('canvas'), { width: w, height: h });
    const g = c.getContext('2d');
    g.fillStyle = '#3b3531';
    g.fillRect(0, 0, w, h);
    for (let i = 0; i < 400; i++) { g.fillStyle = `rgba(${80 + (i % 40)},60,50,.25)`; g.fillRect((i * 97) % w, (i * 53) % h, 18, 6); }
    g.fillStyle = '#e9e4d6';
    g.beginPath();
    corners.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y)));
    g.closePath();
    g.fill();
    // Writing and a photo on the card (dark patches inside it)
    const [tl, tr, br, bl] = corners;
    const at = (u, v) => [tl[0] + (tr[0] - tl[0]) * u + (bl[0] - tl[0]) * v + (br[0] - tr[0] - bl[0] + tl[0]) * u * v, tl[1] + (tr[1] - tl[1]) * u + (bl[1] - tl[1]) * v + (br[1] - tr[1] - bl[1] + tl[1]) * u * v];
    g.fillStyle = '#2a3550';
    for (const [u, v] of [[0.08, 0.25], [0.08, 0.45], [0.08, 0.65]]) { const [x, y] = at(u, v); g.fillRect(x, y, 260, 14); }
    const [px, py] = at(0.68, 0.22);
    g.fillRect(px, py, 140, 170);
    const blob = await new Promise((r) => c.toBlob(r, 'image/png'));
    return new File([blob], name, { type: 'image/png' });
  }, { corners, name, w, h });
}

test('ID card copy: the corners are found, the card is straightened to its real size, and both sides go on one A4 page as a PDF and a picture', async ({ browser }) => {
  test.setTimeout(120000);
  const a = await open(browser, 'ID Copier');
  await a.page.evaluate(() => loadSuper5());
  const photo = await cardPhoto(a.page);
  const side = await a.page.evaluate(async (f) => {
    const s = await window.IdCopy.loadSide(f);
    return { found: s.found, quad: s.quad, w: s.src.width };
  }, photo);
  expect(side.found).toBe(true);
  side.quad.forEach((p, i) => {
    expect(Math.abs(p.x - CORNERS[i][0]), `corner ${i} x`).toBeLessThan(14);
    expect(Math.abs(p.y - CORNERS[i][1]), `corner ${i} y`).toBeLessThan(14);
  });
  // Standing up in the photo: laid down, the long side on top
  const tall = await cardPhoto(a.page, [[400, 120], [760, 140], [740, 800], [380, 780]], 'tall.png');
  const lay = await a.page.evaluate(async (f) => {
    const s = await window.IdCopy.loadSide(f);
    const c = window.IdCopy.cardSide(s, 'card');
    return { found: s.found, w: c.width, h: c.height };
  }, tall);
  expect(lay).toEqual({ found: true, w: 1011, h: 638 });
  // Nothing to find (a plain photo): a card-shaped box in the middle to drag
  const plain = await a.page.evaluate(async () => {
    const c = Object.assign(document.createElement('canvas'), { width: 800, height: 600 });
    const g = c.getContext('2d');
    g.fillStyle = '#888';
    g.fillRect(0, 0, 800, 600);
    const f = new File([await new Promise((r) => c.toBlob(r, 'image/png'))], 'plain.png', { type: 'image/png' });
    const s = await window.IdCopy.loadSide(f);
    return { found: s.found, quad: s.quad.map((p) => [Math.round(p.x), Math.round(p.y)]) };
  });
  expect(plain.found).toBe(false);
  expect(plain.quad).toEqual([[80, 98], [720, 98], [720, 502], [80, 502]]);

  // In File tools, Photos: both sides, the page made
  await menu(a.page, 'btn-ftools');
  const dlg = a.page.locator('#dlg-ftools');
  await dlg.locator('[data-cat=img]').click();
  await dlg.locator('[data-tab=idcopy]').click();
  await expect(dlg.locator('[data-k=ic-about]')).toContainText('Copy an ID card');
  await expect(dlg.locator('[data-act=idcopy]')).toBeDisabled();
  const files = [path.join(__dirname, '.results', 'idfront.png'), path.join(__dirname, '.results', 'idback.png')];
  fs.mkdirSync(path.dirname(files[0]), { recursive: true });
  const png = await a.page.evaluate(async (f) => btoa(String.fromCharCode(...new Uint8Array(await f.arrayBuffer()))), photo);
  for (const f of files) fs.writeFileSync(f, Buffer.from(png, 'base64'));
  for (const [i, side2] of ['front', 'back'].entries()) {
    const chooser = a.page.waitForEvent('filechooser');
    await dlg.locator(`[data-act=ic-pick][data-side=${side2}]`).click();
    await (await chooser).setFiles(files[i]);
    await expect(dlg.locator(`.ft-icside[data-side=${side2}] .ft-iced`)).toBeVisible();
  }
  await expect(dlg.locator('.ft-state')).toHaveText('Check the corners, then tap Make the copy.');
  await expect(dlg.locator('[data-k=ic-drag]')).toBeVisible();
  // Dragging a corner moves it
  const ed = dlg.locator('.ft-icside[data-side=front] .ft-iced');
  const before = await a.page.evaluate(() => window.FileTools.idSides().front.quad[0]);
  await ed.scrollIntoViewIfNeeded();
  const box = await ed.boundingBox();
  const k = box.width / 1200;
  await a.page.mouse.move(box.x + before.x * k, box.y + before.y * k);
  await a.page.mouse.down();
  await a.page.mouse.move(box.x + (before.x - 30) * k, box.y + (before.y - 20) * k, { steps: 4 });
  await a.page.mouse.up();
  const after = await a.page.evaluate(() => window.FileTools.idSides().front.quad[0]);
  expect(after.x).toBeLessThan(before.x - 20);
  // Back to where it was, then the copy: A4, real size, grey
  await a.page.evaluate((p) => { window.FileTools.idSides().front.quad[0] = p; }, before);
  await dlg.locator('#ft-ictone').selectOption('grey');
  await dlg.locator('[data-act=idcopy]').click();
  await expect(dlg.locator('.ft-state')).toHaveText('Done: both sides on one page, as a PDF and a picture.');
  const out = await a.page.evaluate(async () => {
    const [pdf, jpg] = window.FileTools.results();
    await loadScript('/pdf-lib.js?v=1.17.1');
    const doc = await PDFLib.PDFDocument.load(await pdf.arrayBuffer());
    const size = doc.getPage(0).getSize();
    const img = await createImageBitmap(jpg);
    const c = Object.assign(document.createElement('canvas'), { width: img.width, height: img.height });
    const g = c.getContext('2d');
    g.drawImage(img, 0, 0);
    const px = (x, y) => [...g.getImageData(x, y, 1, 1).data.slice(0, 3)];
    // Real size: 85.6 mm = 1011 px wide, from 30 mm (354 px) down; the back 15 mm (177 px) under the front
    return { names: [pdf.name, jpg.name], pages: doc.getPageCount(), size: [Math.round(size.width), Math.round(size.height)], w: img.width, h: img.height,
      margin: px(200, 1000), front: px(1290, 354 + 160), back: px(1290, 354 + 638 + 177 + 160), below: px(1290, 354 + 2 * 638 + 177 + 100) };
  });
  expect(out.names).toEqual(['ID card copy.pdf', 'ID card copy.jpg']);
  expect(out.pages).toBe(1);
  expect(out.size).toEqual([595, 842]);
  expect([out.w, out.h]).toEqual([2480, 3508]);
  expect(Math.min(...out.margin)).toBeGreaterThan(245);
  // The card's light colour, in grey (all three the same, give or take the JPEG)
  for (const p of [out.front, out.back]) {
    expect(p[0]).toBeGreaterThan(200);
    expect(p[0]).toBeLessThan(245);
    expect(Math.max(...p) - Math.min(...p)).toBeLessThan(8);
  }
  expect(Math.min(...out.below)).toBeGreaterThan(245);
  // Bigger, on Letter, only the front
  await dlg.locator('[data-act=ic-x]').click();
  await dlg.locator('#ft-icpaper').selectOption('letter');
  await dlg.locator('#ft-icsize').selectOption('big');
  await dlg.locator('[data-act=idcopy]').click();
  await expect(dlg.locator('.ft-state')).toHaveText('Done: the card on one page, as a PDF and a picture.');
  const big = await a.page.evaluate(async () => {
    const img = await createImageBitmap(window.FileTools.results()[1]);
    const c = Object.assign(document.createElement('canvas'), { width: img.width, height: img.height });
    c.getContext('2d').drawImage(img, 0, 0);
    // As wide as the page less 15 mm each side (185.9 mm): 2196 px, in the middle of the 2550 px wide page
    const row = c.getContext('2d').getImageData(0, img.height / 2, img.width, 1).data;
    let first = -1, last = -1;
    for (let x = 0; x < img.width; x++) if (row[x * 4] < 245) { if (first < 0) first = x; last = x; }
    return { w: img.width, h: img.height, cardW: last - first };
  });
  expect([big.w, big.h]).toEqual([2550, 3300]);
  expect(Math.abs(big.cardW - 2196)).toBeLessThan(12);
  expect(a.errors).toEqual([]);
});

// ---------- 3. Files already in the folder ----------
test('files already in the save folder are skipped (same name and size, in their own folders), and the computer app is asked too', async ({ browser }) => {
  const a = await open(browser, 'Folder Phone');
  const b = await open(browser, 'Folder Laptop');
  const one = makeFile('one.bin', 12000);
  const two = makeFile('two.bin', 9000);
  // B saves received files into a folder (the browser's own private folder stands in for one picked on the disk),
  // which already has one.bin (same size), album/two.bin (other size) and two.bin at the top
  await b.page.evaluate(async ({ one }) => {
    const root = await navigator.storage.getDirectory();
    const put = async (dir, name, bytes) => { const w = await (await dir.getFileHandle(name, { create: true })).createWritable(); await w.write(bytes); await w.close(); };
    await put(root, 'one.bin', Uint8Array.from(atob(one), (c) => c.charCodeAt(0)));
    await put(await root.getDirectoryHandle('album', { create: true }), 'two.bin', new Uint8Array(10));
    await new Promise((resolve, reject) => {
      const r = indexedDB.open('omnibeam-savefolder', 1);
      r.onupgradeneeded = () => r.result.createObjectStore('h');
      r.onsuccess = () => { const tx = r.result.transaction('h', 'readwrite'); tx.objectStore('h').put(root, 'dir'); tx.oncomplete = () => { r.result.close(); resolve(); }; tx.onerror = () => reject(tx.error); };
      r.onerror = () => reject(r.error);
    });
    localStorage.setItem('omnibeam-savefolder', JSON.stringify({ on: 1, name: 'Received' }));
  }, { one: one.buffer.toString('base64') });
  expect(await b.page.evaluate(() => SaveFolder.on())).toBe(true);
  // Straight from the code: in the folder, by path, only when the size is the same
  const found = await b.page.evaluate(() => Dups.findAll([
    { name: 'one.bin', size: 12000 }, { name: 'album/two.bin', size: 9000 }, { name: 'album/two.bin', size: 10 }, { name: 'missing/one.bin', size: 12000 }, { name: 'one.bin', size: 5 },
  ]));
  expect(found).toEqual([0, 2]);
  // A real transfer: one.bin is marked and skipped, two.bin arrives in the folder, no "one (2).bin"
  const c = await card(a.page, b.name);
  const chooser = a.page.waitForEvent('filechooser');
  await c.hover();
  await c.locator('[data-act=files]').click();
  await (await chooser).setFiles([one, two]);
  const ask = b.page.locator('#dlg-request');
  await expect(ask).toBeVisible();
  await expect(ask.locator('.file-list')).toContainText('one.bin (already here)');
  await expect(ask.locator('.req-dups')).toContainText('Skip 1 file(s) you already have');
  // Every toast shown from here (the "Skipped" one is replaced by "Saved … into" as soon as the small file is saved,
  // which can be before it is looked at)
  await b.page.evaluate(() => {
    window.__toasts = [];
    const el = document.getElementById('toast');
    new MutationObserver(() => window.__toasts.push(el.textContent)).observe(el, { childList: true, characterData: true, subtree: true });
  });
  await ask.locator('[data-act=accept]').click();
  await expect.poll(() => b.page.evaluate(() => window.__toasts.join('|'))).toContain('Skipped 1 file(s) you already have');
  await expect.poll(() => b.page.evaluate(async () => {
    const names = [];
    // ("received" is where OmniBeam itself keeps files while they arrive)
    for await (const [name] of (await navigator.storage.getDirectory()).entries()) if (name !== 'received') names.push(name);
    return names.sort();
  }), { timeout: 30000 }).toEqual(['album', 'one.bin', 'two.bin']);
  // The computer app (no folder chosen): asked about the files by name and size
  const app = await b.page.evaluate(async () => {
    localStorage.removeItem('omnibeam-savefolder');
    let asked = null;
    window.OmniBeamApp = { have: async (o) => { asked = o; return { ok: true, have: [1, 7, -1] }; } };
    const got = await Dups.findAll([{ name: 'a.jpg', size: 10 }, { name: 'b.jpg', size: 20 }]);
    delete window.OmniBeamApp;
    return { got, asked };
  });
  expect(app).toEqual({ got: [1], asked: { files: [{ name: 'a.jpg', size: 10 }, { name: 'b.jpg', size: 20 }] } });
  expect(a.errors).toEqual([]);
  expect(b.errors).toEqual([]);
});

test('the computer app answers which files are already in Downloads\\OmniBeam', async () => {
  const main = fs.readFileSync(path.join(ROOT, 'apps/windows/main.js'), 'utf8');
  expect(main).toContain("ipcMain.handle('omnibeam-have'");
  expect(fs.readFileSync(path.join(ROOT, 'apps/windows/preload.js'), 'utf8')).toContain("have: (o) => ipcRenderer.invoke('omnibeam-have'");
  // haveFiles itself, with a made-up Downloads folder
  const os = require('os');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ob-have-'));
  fs.mkdirSync(path.join(dir, 'OmniBeam'));
  fs.writeFileSync(path.join(dir, 'OmniBeam', 'a.jpg'), Buffer.alloc(10));
  fs.writeFileSync(path.join(dir, 'OmniBeam', 'b.jpg'), Buffer.alloc(5));
  const src = main.slice(main.indexOf('function haveFiles'), main.indexOf('function downloads()'));
  // eslint-disable-next-line no-new-func
  const haveFiles = new Function('fs', 'path', 'saveDir', `${src}; return haveFiles;`)(fs, path, () => path.join(dir, 'OmniBeam'));
  expect(haveFiles({ files: [{ name: 'a.jpg', size: 10 }, { name: 'b.jpg', size: 10 }, { name: 'x/a.jpg', size: 10 }, { name: '../a.jpg', size: 10 }, { name: 'c.jpg', size: 3 }] }))
    .toEqual({ ok: true, have: [0] });
});

test("the new words are in all 20 languages, How to Use has the new entries, and What's new lists them", async ({ request }) => {
  const keys = JSON.parse(fs.readFileSync(path.join(__dirname, 'upgrades-1215b.keys.json'), 'utf8'));
  const langs = fs.readdirSync(path.join(ROOT, 'public/lang')).filter((f) => f.endsWith('.js'));
  expect(langs.length).toBe(19);
  for (const f of langs) {
    const pack = require(path.join(ROOT, 'public/lang', f));
    for (const k of keys) {
      expect(pack.strings[k], `${f}: ${k}`).toBeTruthy();
      for (const ph of k.match(/\{\w+\}/g) || []) expect(pack.strings[k], `${f}: ${k}`).toContain(ph);
    }
  }
  for (const code of ['', '/ar', '/ja', '/fa', '/pl']) {
    const html = await (await request.get(`${code}/how-to-use`)).text();
    for (const id of ['secret-note', 'id-card-copy', 'skip-dups']) expect(html, `${code} ${id}`).toContain(`id="${id}"`);
  }
  const en = await (await request.get('/how-to-use')).text();
  expect(en).toContain('Sending a folder again then only sends what is new.');
  const info = fs.readFileSync(path.join(ROOT, 'public/parts/info.html'), 'utf8');
  for (const k of ['Secret note:', 'ID card copy:', 'Skip files you already have:']) expect(info).toContain(`<span class="em">${k}</span>`);
  const news = fs.readFileSync(path.join(ROOT, 'public/news.js'), 'utf8');
  expect(news).toContain('Send a password or a secret as a link that can be read only once.');
  expect((fs.readFileSync(path.join(ROOT, 'public/app.js'), 'utf8').match(/const NEWS_ID = '([\w-]+)'/) || [])[1] >= '2026-12-15b').toBe(true); // a later NEWS_ID is fine (dates compare as text) // a later list moves it on
});
