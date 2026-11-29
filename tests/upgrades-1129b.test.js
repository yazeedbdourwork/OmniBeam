// Eight more upgrades (2026-11-29b): edit a sent message, a QR scanner in OmniBeam, PDF pages (turn, move, take out,
// split), Video to GIF or sound, skip files you already have, a keyboard shortcuts list (?), Word and Excel
// previews (share link page and received files), and share links from the Telegram bot (/link).
// And their words in all 20 languages, and How to Use.
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const http = require('http');
const crypto = require('crypto');
const { test, expect } = require('@playwright/test');
const { openDevice, card, menu, settingsTab, makeFile } = require('./helpers');

let devices = [];
test.afterEach(async () => {
  for (const d of devices) await d.close();
  devices = [];
});
const open = async (browser, name, opts = {}) => { const d = await openDevice(browser, name, opts); devices.push(d); return d; };
const chatWith = (page, name) => page.evaluate((n) => openChat([...peers.values()].find((p) => p.info.name === n)), name);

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
const S = 'xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"';
const xlsx = () => zip({
  '[Content_Types].xml': '<?xml version="1.0"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"/>',
  'xl/workbook.xml': `<?xml version="1.0"?><workbook ${S}><sheets><sheet name="Budget" sheetId="1" r:id="rId1"/><sheet name="Notes" sheetId="2" r:id="rId2"/></sheets></workbook>`,
  'xl/_rels/workbook.xml.rels': '<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="worksheet" Target="worksheets/sheet2.xml"/></Relationships>',
  'xl/sharedStrings.xml': `<?xml version="1.0"?><sst ${S}><si><t>Item</t></si><si><t>Cost</t></si><si><t>Hotel</t></si><si><t>Later</t></si></sst>`,
  'xl/worksheets/sheet1.xml': `<?xml version="1.0"?><worksheet ${S}><sheetData><row r="1"><c r="A1" t="s"><v>0</v></c><c r="B1" t="s"><v>1</v></c></row><row r="2"><c r="A2" t="s"><v>2</v></c><c r="B2"><v>240</v></c></row></sheetData></worksheet>`,
  'xl/worksheets/sheet2.xml': `<?xml version="1.0"?><worksheet ${S}><sheetData><row r="1"><c r="A1" t="s"><v>3</v></c></row></sheetData></worksheet>`,
});

test('edit a sent message: the new words on both devices, marked edited', async ({ browser }) => {
  const a = await open(browser, 'Edit Phone');
  const b = await open(browser, 'Edit Laptop');
  await card(a.page, b.name);
  await card(b.page, a.name);
  await chatWith(b.page, a.name);
  await chatWith(a.page, b.name);
  const chatA = a.page.locator('#dlg-chat');
  const chatB = b.page.locator('#dlg-chat');
  await chatA.locator('textarea').fill('see you at 5');
  await chatA.locator('[data-act=send]').click();
  await expect(chatB.locator('.bubble.in .msg-text')).toHaveText('see you at 5');
  // Not on the other device's message
  await chatB.locator('.bubble.in').click({ button: 'right' });
  await expect(chatB.locator('.chat-menu [data-menu=edit]')).toBeHidden();
  await b.page.keyboard.press('Escape');
  // From the menu on your own message
  await chatA.locator('.bubble.out').click({ button: 'right' });
  await chatA.locator('.chat-menu [data-menu=edit]').click();
  await expect(chatA.locator('.chat-replying.editing')).toBeVisible();
  await expect(chatA.locator('textarea')).toHaveValue('see you at 5');
  await chatA.locator('textarea').fill('see you at 6');
  await chatA.locator('[data-act=send]').click();
  await expect(chatA.locator('.chat-replying')).toBeHidden();
  await expect(chatA.locator('.bubble.out')).toHaveCount(1);
  await expect(chatA.locator('.bubble.out .msg-text')).toHaveText('see you at 6');
  await expect(chatB.locator('.bubble.in .msg-text')).toHaveText('see you at 6');
  await expect(chatB.locator('.bubble.in .msg-ed')).toBeVisible();
  await expect(chatA.locator('.bubble.out .msg-ed')).toBeVisible();
  // ↑ in the empty box edits the last one; Esc stops without a change
  await chatA.locator('textarea').focus();
  await a.page.keyboard.press('ArrowUp');
  await expect(chatA.locator('textarea')).toHaveValue('see you at 6');
  await a.page.keyboard.press('Escape');
  await expect(chatA.locator('.chat-replying')).toBeHidden();
  await expect(chatB.locator('.bubble.in .msg-text')).toHaveText('see you at 6');
  expect(a.errors).toEqual([]);
  expect(b.errors).toEqual([]);
});

test('files you already have: marked in "wants to send you", skipped, and the setting', async ({ browser }) => {
  const a = await open(browser, 'Dup Phone');
  const b = await open(browser, 'Dup Laptop');
  const one = makeFile('report.bin', 20000);
  const two = makeFile('other.bin', 15000);
  const send = async (files) => {
    const c = await card(a.page, b.name);
    const chooser = a.page.waitForEvent('filechooser');
    await c.hover();
    await c.locator('[data-act=files]').click();
    await (await chooser).setFiles(files);
    const ask = b.page.locator('#dlg-request');
    await expect(ask).toBeVisible();
    return ask;
  };
  let ask = await send([one]);
  await expect(ask.locator('.req-dups')).toBeHidden();
  await ask.locator('[data-act=accept]').click();
  await expect(b.page.locator('#dlg-received')).toBeVisible({ timeout: 30000 });
  await b.page.locator('#dlg-received [data-act=close]').click();
  expect(await b.page.evaluate(() => History.items.length)).toBe(1);
  // The same file again, with a new one
  ask = await send([one, two]);
  await expect(ask.locator('.req-dups')).toBeVisible();
  await expect(ask.locator('.req-dups')).toContainText('Skip 1 file(s) you already have');
  await expect(ask.locator('.file-list')).toContainText('report.bin (already here)');
  await ask.locator('[data-act=accept]').click();
  await expect(b.page.locator('#toast')).toContainText('Skipped 1 file(s) you already have');
  await expect(b.page.locator('#dlg-received')).toBeVisible({ timeout: 30000 });
  await expect(b.page.locator('#dlg-received')).toContainText('other.bin');
  await expect(b.page.locator('#dlg-received')).not.toContainText('report.bin');
  expect(await b.page.evaluate(() => History.items.map((h) => h.name).sort())).toEqual(['other.bin', 'report.bin']);
  await b.page.locator('#dlg-received [data-act=close]').click();
  // Unticked in the window: received again
  ask = await send([one]);
  await ask.locator('#req-skip').uncheck();
  await ask.locator('[data-act=accept]').click();
  await expect(b.page.locator('#dlg-received')).toBeVisible({ timeout: 30000 });
  expect(await b.page.evaluate(() => History.items.length)).toBe(3);
  await b.page.locator('#dlg-received [data-act=close]').click();
  // The setting (Transfers), kept
  await menu(b.page, 'btn-settings');
  await settingsTab(b.page, 'transfers');
  await expect(b.page.locator('#skip-dups')).toBeChecked();
  await b.page.locator('#skip-dups').uncheck();
  expect(await b.page.evaluate(() => localStorage.getItem('omnibeam-skip-dups'))).toBe('0');
  expect(a.errors).toEqual([]);
  expect(b.errors).toEqual([]);
});

test('keyboard shortcuts: ? shows the list, letters open windows, numbers pick a device', async ({ browser }) => {
  const a = await open(browser, 'Keys Laptop');
  const b = await open(browser, 'Keys Phone');
  await card(a.page, b.name);
  await a.page.locator('body').click({ position: { x: 5, y: 5 } });
  await a.page.keyboard.press('Shift+Slash');
  const keys = a.page.locator('#dlg-keys');
  await expect(keys).toBeVisible();
  await expect(keys.locator('h3')).toHaveText('Keyboard shortcuts');
  await expect(keys.locator('h4')).toHaveCount(4);
  await expect(keys).toContainText('Show these shortcuts');
  await keys.locator('[data-act=close]').click();
  await expect(keys).toBeHidden();
  await a.page.keyboard.press('h');
  await expect(a.page.locator('#dlg-history')).toBeVisible();
  await a.page.keyboard.press('Escape');
  // Shift+1: the chat with the first device
  await a.page.keyboard.press('Shift+Digit1');
  await expect(a.page.locator('#dlg-chat')).toBeVisible();
  await expect(a.page.locator('#dlg-chat')).toContainText(b.name);
  // Typing in a box is never a shortcut
  await a.page.locator('#dlg-chat textarea').pressSequentially('h?');
  await expect(a.page.locator('#dlg-keys')).toBeHidden();
  await expect(a.page.locator('#dlg-chat textarea')).toHaveValue('h?');
  // 1: choose files for that device
  await a.page.keyboard.press('Escape');
  await a.page.locator('body').click({ position: { x: 5, y: 5 } });
  const chooser = a.page.waitForEvent('filechooser', { timeout: 10000 });
  await a.page.keyboard.press('Digit1');
  await (await chooser).setFiles([makeFile('key.bin', 3000)]);
  await expect(b.page.locator('#dlg-request')).toBeVisible();
  expect(a.errors).toEqual([]);
});

test('QR scanner: in the menu and the pairing window, reads Wi-Fi, links and pairing codes', async ({ browser }) => {
  const a = await open(browser, 'Scan Phone');
  await menu(a.page, 'btn-qrscan');
  const dlg = a.page.locator('#dlg-qrscan');
  await expect(dlg).toBeVisible();
  const r = await a.page.evaluate(() => ({
    wifi: QrScan.wifiOf('WIFI:T:WPA;S:Home\\;Net;P:pa\\:ss;H:false;;'),
    open: QrScan.wifiOf('WIFI:S:Cafe;;'),
    notWifi: QrScan.wifiOf('hello'),
    pair: QrScan.pairingHash(`${location.origin}/#pair=123456`),
    site: QrScan.pairingHash('https://omnibeam.site/#qr=' + 'a'.repeat(64)),
    other: QrScan.pairingHash('https://example.com/#pair=123456'),
    plain: QrScan.pairingHash(`${location.origin}/how-to-use`),
  }));
  expect(r.wifi).toEqual({ ssid: 'Home;Net', pass: 'pa:ss', type: 'WPA' });
  expect(r.open).toEqual({ ssid: 'Cafe', pass: '', type: '' });
  expect(r.notWifi).toBeNull();
  expect(r.pair).toBe('#pair=123456');
  expect(r.site).toBe('#qr=' + 'a'.repeat(64));
  expect(r.other).toBe('');
  expect(r.plain).toBe('');
  // A picture of a code: drawn here with OmniBeam's own QR maker, then read from the picture
  const pic = await a.page.evaluate(async () => {
    if (typeof qrcode === 'undefined') await loadScript('/qrcode.js?v=1');
    const q = qrcode(0, 'M');
    q.addData('WIFI:T:WPA;S:Office;P:secret123;;');
    q.make();
    const c = new Image();
    c.src = q.createDataURL(8, 0);
    await c.decode();
    const big = document.createElement('canvas');
    big.width = big.height = 360;
    const g = big.getContext('2d');
    g.fillStyle = '#fff'; g.fillRect(0, 0, 360, 360); g.drawImage(c, 30, 30, 300, 300);
    return Array.from(new Uint8Array(await (await new Promise((r) => big.toBlob(r, 'image/png'))).arrayBuffer()));
  });
  const chooser = a.page.waitForEvent('filechooser');
  await dlg.locator('[data-act=pic]').click();
  await (await chooser).setFiles([{ name: 'code.png', mimeType: 'image/png', buffer: Buffer.from(pic) }]);
  await expect(dlg.locator('.qs-result')).toBeVisible({ timeout: 15000 });
  await expect(dlg.locator('.qs-kind')).toContainText('Wi-Fi network');
  await expect(dlg.locator('.qs-result dd').first()).toHaveText('Office');
  await expect(dlg.locator('[data-act=copy-pass]')).toBeVisible();
  await dlg.locator('[data-act=close]').click();
  // In the pairing window too
  await expect(a.page.locator('#pair-scan-cam')).toHaveCount(1);
  expect(a.errors).toEqual([]);
});

test('PDF pages: turn, move and take out pages, save, and split into one PDF per page', async ({ browser }) => {
  test.setTimeout(120000);
  const a = await open(browser, 'Pages Laptop');
  // A 4-page PDF made here (pdf-lib), each page with its number in its size
  const pdf = await a.page.evaluate(async () => {
    await new Promise((res, rej) => { const s = document.createElement('script'); s.src = '/pdf-lib.js?v=1.17.1'; s.onload = res; s.onerror = rej; document.head.appendChild(s); });
    const doc = await PDFLib.PDFDocument.create();
    for (let i = 1; i <= 4; i++) doc.addPage([200 + i, 300]);
    return Array.from(await doc.save());
  });
  await menu(a.page, 'btn-ftools');
  const dlg = a.page.locator('#dlg-ftools');
  await dlg.locator('[data-tab=pages]').click();
  await expect(dlg.locator('[data-act=pg-save]')).toBeDisabled();
  const chooser = a.page.waitForEvent('filechooser');
  await dlg.locator('[data-act=add-pages]').click();
  await (await chooser).setFiles([{ name: 'deck.pdf', mimeType: 'application/pdf', buffer: Buffer.from(pdf) }]);
  const tiles = dlg.locator('.ft-pages .ft-pg');
  await expect(tiles).toHaveCount(4, { timeout: 20000 });
  await expect(dlg.locator('.ft-pgname')).toContainText('deck.pdf · 4 pages');
  await tiles.nth(1).locator('[data-pg=x]').click(); // page 2 out
  await expect(tiles).toHaveCount(3);
  await tiles.nth(0).locator('[data-pg=rot]').click(); // page 1 turned
  await tiles.nth(2).locator('[data-pg=left]').click(); // page 4 before page 3
  await expect(tiles.locator('small')).toHaveText(['Page 1', 'Page 4', 'Page 3']);
  await dlg.locator('[data-act=pg-save]').click();
  await expect(dlg.locator('.ft-state')).toHaveText('Done: one PDF with 3 pages.', { timeout: 30000 });
  const saved = await a.page.evaluate(async () => {
    const f = FileTools.results()[0];
    const doc = await PDFLib.PDFDocument.load(await f.arrayBuffer());
    return { name: f.name, pages: doc.getPages().map((p) => [Math.round(p.getWidth()), p.getRotation().angle]) };
  });
  expect(saved).toEqual({ name: 'deck (edited).pdf', pages: [[201, 90], [204, 0], [203, 0]] });
  await dlg.locator('[data-act=pg-split]').click();
  await expect(dlg.locator('.ft-state')).toHaveText('Done: 3 PDFs, one per page.', { timeout: 30000 });
  await expect(dlg.locator('[data-list=out] li .n')).toHaveText(['deck - Page 1.pdf', 'deck - Page 4.pdf', 'deck - Page 3.pdf']);
  expect(a.errors).toEqual([]);
});

test('Video to GIF or sound: a real GIF from a video', async ({ browser }) => {
  test.setTimeout(120000);
  const a = await open(browser, 'GIF Laptop');
  const made = await a.page.evaluate(async () => {
    const c = document.createElement('canvas');
    c.width = 160; c.height = 120;
    const g = c.getContext('2d');
    const rec = new MediaRecorder(c.captureStream(15), { mimeType: 'video/webm' });
    const parts = [];
    rec.ondataavailable = (e) => parts.push(e.data);
    let n = 0;
    const timer = setInterval(() => { g.fillStyle = `hsl(${(n++ * 20) % 360} 80% 50%)`; g.fillRect(0, 0, 160, 120); g.fillStyle = '#fff'; g.fillRect(n % 140, 50, 20, 20); }, 60);
    rec.start(250);
    await new Promise((r) => setTimeout(r, 2500));
    rec.stop();
    await new Promise((r) => { rec.onstop = r; });
    clearInterval(timer);
    return Array.from(new Uint8Array(await new Blob(parts, { type: 'video/webm' }).arrayBuffer()));
  });
  await menu(a.page, 'btn-ftools');
  const dlg = a.page.locator('#dlg-ftools');
  await dlg.locator('[data-tab=gif]').click();
  await expect(dlg.locator('[data-act=gif-go]')).toBeDisabled();
  const chooser = a.page.waitForEvent('filechooser');
  await dlg.locator('[data-act=add-gif]').click();
  await (await chooser).setFiles([{ name: 'clip.webm', mimeType: 'video/webm', buffer: Buffer.from(made) }]);
  await expect(dlg.locator('[data-act=gif-go]')).toBeEnabled({ timeout: 20000 });
  await dlg.locator('#ft-gstart').fill('0');
  await dlg.locator('#ft-gend').fill('1');
  await dlg.locator('[data-act=gif-go]').click();
  await expect(dlg.locator('.ft-state')).toHaveText(/^Done: a GIF of 0:01/, { timeout: 60000 });
  const gif = await a.page.evaluate(async () => {
    const f = FileTools.results()[0];
    const b = new Uint8Array(await f.arrayBuffer());
    const img = await createImageBitmap(f);
    return { name: f.name, type: f.type, head: String.fromCharCode(...b.slice(0, 6)), last: b[b.length - 1], w: img.width, frames: [...b].filter((x, i) => x === 0x21 && b[i + 1] === 0xf9 && b[i + 2] === 4).length };
  });
  expect(gif.name).toBe('clip.gif');
  expect(gif.type).toBe('image/gif');
  expect(gif.head).toBe('GIF89a');
  expect(gif.last).toBe(0x3b);
  expect(gif.w).toBeGreaterThan(50);
  expect(gif.frames).toBeGreaterThanOrEqual(8);
  expect(a.errors).toEqual([]);
});

test('Word and Excel previews: on a received file', async ({ browser }) => {
  const a = await open(browser, 'Office Phone');
  const b = await open(browser, 'Office Laptop');
  const c = await card(a.page, b.name);
  const chooser = a.page.waitForEvent('filechooser');
  await c.hover();
  await c.locator('[data-act=files]').click();
  await (await chooser).setFiles([{ name: 'plan.docx', mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', buffer: docx() },
    { name: 'budget.xlsx', mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', buffer: xlsx() }]);
  await b.page.locator('#dlg-request [data-act=accept]').click();
  const got = b.page.locator('#dlg-received');
  await expect(got).toBeVisible({ timeout: 30000 });
  const pv = got.getByRole('button', { name: 'Preview' });
  await expect(pv).toHaveCount(2);
  await pv.first().click();
  await expect(b.page.locator('.office-doc')).toBeVisible({ timeout: 15000 });
  await expect(b.page.locator('.office-doc h2')).toHaveText('Trip plan');
  await expect(b.page.locator('.office-doc b')).toHaveText('Bring');
  await expect(b.page.locator('.office-doc table td').nth(3)).toHaveText('Petra');
  expect(b.errors).toEqual([]);
});

// A fake Telegram Bot API (as in upgrades-1105): records what the server asks and serves `file` for any file
function fakeTelegram(file) {
  const calls = [];
  const srv = http.createServer((req, res) => {
    const parts = [];
    req.on('data', (d) => parts.push(d));
    req.on('end', () => {
      const body = Buffer.concat(parts);
      const reply = (result) => { res.writeHead(200, { 'Content-Type': 'application/json' }); res.end(JSON.stringify({ ok: true, result })); };
      if (req.url.startsWith('/file/bottest-token/')) { res.writeHead(200); return res.end(file); }
      const m = req.url.match(/^\/bot([^/]+)\/(\w+)$/);
      if (!m || m[1] !== 'test-token') { res.writeHead(401); return res.end('{"ok":false}'); }
      const json = /json/.test(req.headers['content-type'] || '') ? JSON.parse(body.toString() || '{}') : null;
      calls.push({ method: m[2], json });
      if (m[2] === 'getFile') return reply({ file_id: json.file_id, file_path: 'documents/file_2.xlsx', file_size: file.length });
      reply(m[2] === 'getMe' ? { username: 'OmniBeam_test_bot' } : { message_id: calls.length });
    });
  });
  return { calls, start: () => new Promise((r) => srv.listen(3998, r)), stop: () => new Promise((r) => srv.close(r)) };
}

test('Telegram /link: a share link for a file, that opens on the link page with a sheet preview', async ({ browser, baseURL }) => {
  test.setTimeout(120000);
  const sheet = xlsx();
  const tgApi = fakeTelegram(sheet);
  await tgApi.start();
  try {
    const hook = `${baseURL}/api/tg/${crypto.createHash('sha256').update('omnibeam-tg-path:test-token').digest('hex').slice(0, 32)}`;
    const secret = crypto.createHash('sha256').update('omnibeam-tg-header:test-token').digest('hex').slice(0, 48);
    let updateId = 1000;
    const send = (message) => fetch(hook, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Telegram-Bot-Api-Secret-Token': secret },
      body: JSON.stringify({ update_id: updateId++, message: { message_id: updateId, date: Math.floor(Date.now() / 1000), chat: { id: 777, type: 'private' }, from: { id: 777, first_name: 'Yazeed', language_code: 'en' }, ...message } }) });
    const said = (re) => expect.poll(() => tgApi.calls.filter((c) => c.method === 'sendMessage').map((c) => c.json.text).find((t) => re.test(t)) || '', { timeout: 15000 }).toMatch(re);

    const a = await open(browser, 'Link Bot PC');
    await menu(a.page, 'btn-settings');
    await settingsTab(a.page, 'apps');
    await a.page.locator('#tg-link').click();
    await expect(a.page.locator('#tg-wait')).toBeVisible();
    const tme = await a.page.locator('#tg-open').getAttribute('href');
    await send({ text: `/start ${tme.split('=')[1]}` });
    await said(/Linked to Link Bot PC[\s\S]*\/link/);
    await a.page.locator('#dlg-settings').evaluate((d) => d.close());

    // /link, then the file: a link answered in the chat, nothing sent to the device
    await send({ text: '/link' });
    await said(/Send me a file now \(up to 20 MB\)/);
    await send({ document: { file_id: 'sheet1', file_size: sheet.length, file_name: 'budget.xlsx', mime_type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' } });
    await said(/Share link for budget\.xlsx/);
    const text = tgApi.calls.filter((c) => c.method === 'sendMessage').map((c) => c.json.text).find((t) => /Share link for/.test(t));
    expect(text).toMatch(/open for 7 days/);
    const url = text.match(/https?:\/\/\S+\/d\/[A-Za-z0-9_-]{8}#[A-Za-z0-9_-]{22}/)[0].replace(/^https?:\/\/[^/]+/, '');
    await expect(a.page.locator('#dlg-received')).toBeHidden();
    expect(await a.page.evaluate(() => History.items.length)).toBe(0);
    // /link as the caption works too
    await send({ document: { file_id: 'sheet2', file_size: sheet.length, file_name: 'copy.xlsx' }, caption: '/link' });
    await said(/Share link for copy\.xlsx/);

    // The link page: the file, a preview of its sheets, and the same bytes downloaded
    const ctx = await browser.newContext({ acceptDownloads: true });
    devices.push({ close: () => ctx.close() });
    const page = await ctx.newPage();
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.goto(url);
    const row = page.locator('#drop-files li.f');
    await expect(row).toHaveCount(1);
    await expect(row).toContainText('budget.xlsx');
    await row.locator('.pv').click();
    await expect(page.locator('#drop-view .office-sheet')).toBeVisible({ timeout: 15000 });
    await expect(page.locator('#drop-view .os-tabs button')).toHaveText(['Budget', 'Notes']);
    await expect(page.locator('#drop-view table')).toContainText('Hotel');
    await expect(page.locator('#drop-view td.num')).toHaveText('240');
    await page.locator('#drop-view-close').click();
    await page.locator('#drop-get').click();
    await expect(row.locator('a.save')).toBeVisible({ timeout: 30000 });
    const download = page.waitForEvent('download');
    await row.locator('a.save').click();
    const d = await download;
    expect(crypto.createHash('sha256').update(fs.readFileSync(await d.path())).digest('hex')).toBe(crypto.createHash('sha256').update(sheet).digest('hex'));
    expect(errors).toEqual([]);
    expect(a.errors).toEqual([]);
  } finally {
    await tgApi.stop();
  }
});

test('the new words are in all 20 languages, and How to Use has the eight new parts', async () => {
  const keys = JSON.parse(fs.readFileSync(path.join(__dirname, 'upgrades-1129b.keys.json'), 'utf8'));
  const src = ['app.js', 'index.html', 'parts/info.html', 'chat.js', 'ftools.js', 'qrscan.js', 'office.js', 'media.js']
    .map((f) => fs.readFileSync(path.join(__dirname, '..', 'public', f), 'utf8')).join('\n');
  for (const k of keys) expect(src.includes(k) || src.includes(k.replace(/'/g, "\\'")) || src.includes(k.replace(/"/g, '\\"')), `used: ${k}`).toBe(true);
  const LANGS = Object.keys(require('../public/i18n.js')).filter((c) => c !== 'en');
  expect(LANGS).toHaveLength(19);
  for (const code of LANGS) {
    const pack = require(`../public/lang/${code}.js`);
    for (const k of keys) {
      const v = pack.strings[k];
      expect(v, `${code}: ${k}`).toBeTruthy();
      expect((v.match(/\{\w+\}/g) || []).sort(), `${code}: ${k}`).toEqual((k.match(/\{\w+\}/g) || []).sort());
    }
  }
  const ids = ['scan-qr', 'edit-message', 'pdf-pages', 'video-gif', 'office-preview', 'telegram-link', 'skip-dups', 'keyboard-shortcuts'];
  for (const code of ['en', ...LANGS]) {
    const page = fs.readFileSync(path.join(__dirname, '..', 'public', 'pages', code, 'how-to-use.html'), 'utf8');
    for (const id of ids) expect(page, `${code}: ${id}`).toContain(`<details id="${id}">`);
  }
  // The share link page has the Word and Excel words in its own list
  const get = fs.readFileSync(path.join(__dirname, '..', 'public', 'get.js'), 'utf8');
  expect(get.match(/"This sheet is empty\.":/g)).toHaveLength(19);
});
