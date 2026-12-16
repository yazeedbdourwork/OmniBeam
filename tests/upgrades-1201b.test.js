// Nine more upgrades (2026-12-01, second list): in File tools, ZIP files (make one, open one), Lock with a password,
// Join videos, Turn or mute a video, PDF to text and Rename files; Search all chats and Archived chats (chats.js).
// And their words in all 20 languages, and How to Use.
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const { test, expect } = require('@playwright/test');
const { openDevice, card, inMenu } = require('./helpers');

let devices = [];
test.afterEach(async () => {
  for (const d of devices) await d.close();
  devices = [];
});
const open = async (browser, name, opts = {}) => { const d = await openDevice(browser, name, opts); devices.push(d); return d; };
const chatWith = (page, name) => page.evaluate((n) => openChat([...peers.values()].find((p) => p.info.name === n)), name);
const tools = (page, tab) => page.evaluate(async (tab) => { await loadFileTools(); FileTools.open(null, tab); }, tab);

// A ZIP made by zlib-free hand: one stored file and one deflated file (as Windows and macOS make them)
function zipOf(entries) {
  const crcTab = [];
  for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; crcTab[n] = c >>> 0; }
  const crc = (buf) => { let c = ~0; for (const x of buf) c = crcTab[(c ^ x) & 255] ^ (c >>> 8); return (~c) >>> 0; };
  const locals = [], central = [];
  let off = 0;
  for (const { name, data, deflate } of entries) {
    const nb = Buffer.from(name), body = deflate ? zlib.deflateRawSync(data) : data;
    const h = Buffer.alloc(30);
    h.writeUInt32LE(0x04034b50, 0); h.writeUInt16LE(20, 4); h.writeUInt16LE(0x800, 6); h.writeUInt16LE(deflate ? 8 : 0, 8);
    h.writeUInt32LE(crc(data), 14); h.writeUInt32LE(body.length, 18); h.writeUInt32LE(data.length, 22); h.writeUInt16LE(nb.length, 26);
    locals.push(h, nb, body);
    const c = Buffer.alloc(46);
    c.writeUInt32LE(0x02014b50, 0); c.writeUInt16LE(20, 4); c.writeUInt16LE(20, 6); c.writeUInt16LE(0x800, 8); c.writeUInt16LE(deflate ? 8 : 0, 10);
    c.writeUInt32LE(crc(data), 16); c.writeUInt32LE(body.length, 20); c.writeUInt32LE(data.length, 24); c.writeUInt16LE(nb.length, 28); c.writeUInt32LE(off, 42);
    central.push(c, nb);
    off += 30 + nb.length + body.length;
  }
  const cd = Buffer.concat(central);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(entries.length, 8); end.writeUInt16LE(entries.length, 10); end.writeUInt32LE(cd.length, 12); end.writeUInt32LE(off, 16);
  return Buffer.concat([...locals, cd, end]);
}
// A PDF with one line of text on each page (made with pdf-lib in the page)
const makePdf = (page, lines) => page.evaluate(async (lines) => {
  await loadScript('/pdf-lib.js?v=1.17.1');
  const { PDFDocument, StandardFonts } = PDFLib;
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  for (const l of lines) doc.addPage([400, 300]).drawText(l, { x: 30, y: 200, size: 18, font });
  return btoa(String.fromCharCode(...new Uint8Array(await doc.save())));
}, lines);
// A short WebM video made in the page (a canvas, with a tone when sound is true)
const makeVideo = (page, { w, h, secs, sound, colour }) => page.evaluate(async ({ w, h, secs, sound, colour }) => {
  const c = Object.assign(document.createElement('canvas'), { width: w, height: h });
  const g = c.getContext('2d');
  const stream = c.captureStream(30);
  let ac = null;
  if (sound) {
    ac = new AudioContext();
    const o = ac.createOscillator();
    const d = ac.createMediaStreamDestination();
    o.connect(d);
    o.start();
    stream.addTrack(d.stream.getAudioTracks()[0]);
  }
  const rec = new MediaRecorder(stream, { mimeType: sound ? 'video/webm;codecs=vp8,opus' : 'video/webm;codecs=vp8' });
  const parts = [];
  rec.ondataavailable = (e) => parts.push(e.data);
  const done = new Promise((r) => { rec.onstop = r; });
  rec.start(200);
  const t0 = performance.now();
  await new Promise((resolve) => {
    const draw = () => {
      const t = performance.now() - t0;
      g.fillStyle = colour;
      g.fillRect(0, 0, w, h);
      g.fillStyle = '#fff';
      g.fillRect((t / 10) % w, h / 3, 40, 40);
      if (t < secs * 1000) requestAnimationFrame(draw); else resolve();
    };
    draw();
  });
  rec.stop();
  await done;
  ac?.close();
  const blob = new Blob(parts, { type: 'video/webm' });
  return btoa(String.fromCharCode(...new Uint8Array(await blob.arrayBuffer())));
}, { w, h, secs, sound, colour });

test('File tools: make a ZIP and open it again; open a ZIP made elsewhere (stored and packed files)', async ({ browser }) => {
  test.setTimeout(90000);
  const a = await open(browser, 'Zip PC');
  const dlg = a.page.locator('#dlg-ftools');
  await tools(a.page, 'zip');
  await a.page.evaluate(() => FileTools.setZip([new File(['hello there'], 'a.txt', { type: 'text/plain' }), new File([new Uint8Array(3000).fill(7)], 'b.bin')]));
  await expect(dlg.locator('[data-tab=zip]')).toHaveText('ZIP files');
  await expect(dlg.locator('[data-list=zp] li')).toHaveCount(2);
  await dlg.locator('[data-act=zip]').click();
  await expect(dlg.locator('.ft-state')).toHaveText('Done: one ZIP with 2 files.');
  // That ZIP opens again here, file for file
  const back = await a.page.evaluate(async () => {
    const z = FileTools.results()[0];
    await FileTools.unzipFile(z);
    return Promise.all(FileTools.results().map(async (f) => [f.name, f.size, f.type, f.name.endsWith('.txt') ? await f.text() : '']));
  });
  expect(back).toEqual([['a.txt', 11, 'text/plain', 'hello there'], ['b.bin', 3000, '', '']]);
  await expect(dlg.locator('.ft-state')).toHaveText('Done: 2 files taken out.');
  // A ZIP from another app: a deflated file in a folder, a stored photo, a macOS extra and a folder entry left out
  const text = 'OmniBeam '.repeat(500);
  const zip = zipOf([
    { name: 'Trip/notes.txt', data: Buffer.from(text), deflate: true },
    { name: 'Trip/', data: Buffer.alloc(0) },
    { name: 'photo.jpg', data: Buffer.from([0xff, 0xd8, 0xff, 1, 2, 3]) },
    { name: '__MACOSX/Trip/._notes.txt', data: Buffer.from('x') },
  ]).toString('base64');
  const got = await a.page.evaluate(async (b64) => {
    const f = new File([Uint8Array.from(atob(b64), (c) => c.charCodeAt(0))], 'from-windows.zip', { type: 'application/zip' });
    await FileTools.unzipFile(f);
    return Promise.all(FileTools.results().map(async (x) => [x.name, x.type, x.note, x.name.endsWith('.txt') ? await x.text() : x.size]));
  }, zip);
  expect(got).toEqual([['notes.txt', 'text/plain', 'Trip · 4.4 KB', text], ['photo.jpg', 'image/jpeg', '6 B', 6]]);
  await expect(dlg.locator('[data-list=out] li')).toHaveCount(2);
  // Not a ZIP
  await a.page.evaluate(() => FileTools.unzipFile(new File(['nope'], 'bad.zip')));
  await expect(dlg.locator('.ft-state')).toHaveText('bad.zip could not be read as a ZIP.');
  expect(a.errors).toEqual([]);
});

test('File tools: lock files with a password, open them with it, not without it', async ({ browser }) => {
  test.setTimeout(90000);
  const a = await open(browser, 'Lock PC');
  const dlg = a.page.locator('#dlg-ftools');
  await tools(a.page, 'lock');
  await a.page.evaluate(() => FileTools.setLock([new File(['top secret plan'], 'plan.txt', { type: 'text/plain' }), new File([new Uint8Array(5000).fill(9)], 'pic.png', { type: 'image/png' })]));
  await expect(dlg.locator('[data-tab=lock]')).toHaveText('Lock with a password');
  await expect(dlg.locator('[data-act=lock]')).toBeDisabled();
  await dlg.locator('#ft-lkpw').fill('abc');
  await dlg.locator('[data-act=lock]').click();
  await expect(dlg.locator('.ft-state')).toHaveText('Use a password of at least 4 characters.');
  await dlg.locator('#ft-lkpw').fill('sunny-day-42');
  await dlg.locator('[data-act=lock]').click();
  await expect(dlg.locator('.ft-state')).toContainText('Done: 2 files locked.', { timeout: 20000 });
  const locked = await a.page.evaluate(async () => Promise.all(FileTools.results().map(async (f) => ({ name: f.name, head: new TextDecoder().decode(new Uint8Array(await f.slice(0, 8).arrayBuffer())), hasText: (await f.text()).includes('top secret') }))));
  expect(locked.map((x) => x.name)).toEqual(['plan.txt.locked', 'pic.png.locked']);
  expect(locked.every((x) => x.head === 'OMNILOCK' && !x.hasText)).toBe(true);
  // A wrong password: nothing opens
  await a.page.evaluate(() => FileTools.setLock(FileTools.results(), 'wrong-pass'));
  await dlg.locator('[data-act=unlock]').click();
  await expect(dlg.locator('.ft-state')).toHaveText('Wrong password for plan.txt.locked.', { timeout: 20000 });
  // The right one: the files as they were, with their names and types
  await dlg.locator('#ft-lkpw').fill('sunny-day-42');
  await dlg.locator('[data-act=unlock]').click();
  await expect(dlg.locator('.ft-state')).toHaveText('Done: 2 files opened.', { timeout: 20000 });
  const opened = await a.page.evaluate(async () => Promise.all(FileTools.results().map(async (f) => [f.name, f.type, f.size, f.name === 'plan.txt' ? await f.text() : ''])));
  expect(opened).toEqual([['plan.txt', 'text/plain', 15, 'top secret plan'], ['pic.png', 'image/png', 5000, '']]);
  // A file that isn't locked
  await a.page.evaluate(() => FileTools.setLock([new File(['hi'], 'hi.txt')], 'sunny-day-42'));
  await dlg.locator('[data-act=unlock]').click();
  await expect(dlg.locator('.ft-state')).toHaveText('hi.txt is not a file locked with OmniBeam.');
  expect(a.errors).toEqual([]);
});

test('File tools: PDF to text and Rename files', async ({ browser }) => {
  test.setTimeout(90000);
  const a = await open(browser, 'Text PC');
  const dlg = a.page.locator('#dlg-ftools');
  const pdf = await makePdf(a.page, ['Hello from page one', 'Second page words']);
  await tools(a.page, 'ptext');
  await a.page.evaluate((b) => FileTools.setPdfText(new File([Uint8Array.from(atob(b), (c) => c.charCodeAt(0))], 'letter.pdf', { type: 'application/pdf' })), pdf);
  await expect(dlg.locator('[data-tab=ptext]')).toHaveText('PDF to text');
  await dlg.locator('[data-act=ptext]').click();
  await expect(dlg.locator('.ft-state')).toHaveText('Done: the text of 2 pages.', { timeout: 30000 });
  await expect(dlg.locator('.ft-ptext')).toHaveValue('— page 1 —\nHello from page one\n\n— page 2 —\nSecond page words');
  expect(await a.page.evaluate(async () => { const f = FileTools.results()[0]; return [f.name, f.type, await f.text()]; }))
    .toEqual(['letter.txt', 'text/plain', '— page 1 —\nHello from page one\n\n— page 2 —\nSecond page words']);
  await expect(dlg.locator('[data-act=pt-copy]')).toHaveText('Copy text');
  // Rename: three photos become "Trip 1.jpg", "Trip 2.jpg", "Trip 3.png", in the order shown
  await a.page.evaluate(() => { FileTools.open(null, 'rename'); FileTools.setRename(['IMG_1.jpg', 'IMG_2.jpg', 'IMG_3.png'].map((n) => new File(['x'], n, { type: n.endsWith('png') ? 'image/png' : 'image/jpeg' }))); });
  await expect(dlg.locator('[data-tab=rename]')).toHaveText('Rename files');
  await expect(dlg.locator('[data-act=rename]')).toBeDisabled();
  await dlg.locator('#ft-rnname').fill('Trip');
  await expect(dlg.locator('[data-list=rn] li small')).toHaveText(['→ Trip 1.jpg', '→ Trip 2.jpg', '→ Trip 3.png']);
  await dlg.locator('[data-list=rn] li').nth(2).locator('[data-act=up]').click();
  await expect(dlg.locator('[data-list=rn] li .n')).toHaveText(['IMG_1.jpg', 'IMG_3.png', 'IMG_2.jpg']);
  await dlg.locator('[data-act=rename]').click();
  await expect(dlg.locator('.ft-state')).toHaveText('Done: 3 files renamed.');
  expect(await a.page.evaluate(() => FileTools.results().map((f) => [f.name, f.type]))).toEqual([['Trip 1.jpg', 'image/jpeg'], ['Trip 2.png', 'image/png'], ['Trip 3.jpg', 'image/jpeg']]);
  // One file without numbers keeps exactly the new name (and its kind)
  await a.page.evaluate(() => FileTools.setRename([new File(['x'], 'scan0001.pdf', { type: 'application/pdf' })], 'Contract / final', false));
  await dlg.locator('[data-act=rename]').click();
  expect(await a.page.evaluate(() => FileTools.results().map((f) => f.name))).toEqual(['Contract final.pdf']);
  expect(a.errors).toEqual([]);
});

test('File tools: join two videos into one, and turn or mute a video', async ({ browser }) => {
  test.setTimeout(180000);
  const a = await open(browser, 'Video PC');
  const dlg = a.page.locator('#dlg-ftools');
  const v1 = await makeVideo(a.page, { w: 320, h: 240, secs: 2, sound: true, colour: '#c33' });
  const v2 = await makeVideo(a.page, { w: 240, h: 320, secs: 2, sound: false, colour: '#33c' });
  await tools(a.page, 'join');
  await a.page.evaluate((vs) => FileTools.setJoin(vs.map((b, i) => new File([Uint8Array.from(atob(b), (c) => c.charCodeAt(0))], 'clip' + (i + 1) + '.webm', { type: 'video/webm' }))), [v1, v2]);
  await expect(dlg.locator('[data-tab=join]')).toHaveText('Join videos');
  await expect(dlg.locator('[data-list=jn] li')).toHaveCount(2);
  await dlg.locator('[data-act=join]').click();
  await expect(dlg.locator('.ft-state')).toContainText('Done: 2 videos in one', { timeout: 120000 });
  const joined = await a.page.evaluate(async () => {
    const f = FileTools.results()[0];
    const v = document.createElement('video');
    v.muted = true;
    v.src = URL.createObjectURL(f);
    await new Promise((r, j) => { v.onloadedmetadata = r; v.onerror = () => j(new Error('cannot play')); });
    return { name: f.name, type: f.type, w: v.videoWidth, h: v.videoHeight, dur: v.duration };
  });
  expect(joined.name).toBe('clip1 (joined).mp4');
  expect([joined.w, joined.h]).toEqual([320, 240]);
  expect(joined.dur).toBeGreaterThan(3.3);
  expect(joined.dur).toBeLessThan(4.8);
  // Turn the first one to the right and take its sound away
  await a.page.evaluate((b) => { FileTools.open(null, 'vfix'); FileTools.setFixVideo(new File([Uint8Array.from(atob(b), (c) => c.charCodeAt(0))], 'side.webm', { type: 'video/webm' })); }, v1);
  await expect(dlg.locator('[data-act=vfix]')).toBeDisabled();
  await dlg.locator('#ft-vfrot').selectOption('90');
  await dlg.locator('#ft-vfmute').check();
  await dlg.locator('[data-act=vfix]').click();
  await expect(dlg.locator('.ft-state')).toContainText('Done:', { timeout: 60000 });
  const fixed = await a.page.evaluate(async () => {
    const f = FileTools.results()[0];
    const M = window.Mediabunny;
    const input = new M.Input({ source: new M.BlobSource(f), formats: [M.MP4] });
    const vt = await input.getPrimaryVideoTrack();
    const at = await input.getPrimaryAudioTrack();
    return { name: f.name, w: vt.displayWidth, h: vt.displayHeight, sound: !!at };
  });
  expect(fixed).toEqual({ name: 'side (turned).mp4', w: 240, h: 320, sound: false });
  expect(a.errors).toEqual([]);
});

test('Search all chats finds messages and files in every chat and opens the chat at the message', async ({ browser }) => {
  const a = await open(browser, 'Search Phone');
  const b = await open(browser, 'Search Laptop');
  await card(a.page, b.name);
  await card(b.page, a.name);
  await chatWith(a.page, b.name);
  await a.page.locator('#dlg-chat textarea').fill('Dinner at the blue café tonight?');
  await a.page.locator('#dlg-chat [data-act=send]').click();
  await expect.poll(() => b.page.evaluate(() => Messages.items.length)).toBe(1);
  await chatWith(b.page, a.name);
  await b.page.locator('#dlg-chat textarea').fill('Yes! The Blue Cafe at 8');
  await b.page.locator('#dlg-chat [data-act=send]').click();
  await expect.poll(() => a.page.evaluate(() => Messages.items.length)).toBe(1);
  await b.page.locator('#dlg-chat [data-act=close]').click();
  await b.page.evaluate(() => { Messages.add('Old note about the blue door', 'Someone Else', null); });
  await b.page.locator('#btn-menu').click();
  await expect(b.page.locator('#btn-chatsearch')).toHaveText('Search all chats');
  await (await inMenu(b.page, '#btn-chatsearch')).click();
  const dlg = b.page.locator('#dlg-chatsearch');
  await expect(dlg.locator('.cs-count')).toHaveText('Type at least 2 letters.');
  await dlg.locator('.cs-input').fill('blue cafe');
  // Accents and capitals don't matter
  await expect(dlg.locator('.cs-list li')).toHaveCount(2);
  await expect(dlg.locator('.cs-count')).toHaveText('2 found');
  await expect(dlg.locator('.cs-list li').nth(0).locator('b')).toHaveText('You → Search Phone');
  await expect(dlg.locator('.cs-list li').nth(1).locator('b')).toHaveText('Search Phone');
  await expect(dlg.locator('.cs-list li').nth(1).locator('mark')).toHaveText('blue café');
  await dlg.locator('.cs-input').fill('blue');
  await expect(dlg.locator('.cs-list li')).toHaveCount(3);
  await dlg.locator('.cs-input').fill('zzzz');
  await expect(dlg.locator('.cs-count')).toHaveText('Nothing found');
  await dlg.locator('.cs-input').fill('dinner');
  await dlg.locator('.cs-list li button').first().click();
  await expect(b.page.locator('#dlg-chat #chat-title')).toHaveText('Search Phone');
  await expect(b.page.locator('#dlg-chat .bubble.flash')).toContainText('Dinner at the blue café tonight?');
  expect(a.errors).toEqual([]);
  expect(b.errors).toEqual([]);
});

test('Archive a chat: its offline card leaves the list, Archived chats brings it back; a new message does too', async ({ browser }) => {
  const secret = 'cd'.repeat(32);
  const a = await open(browser, 'Arch Laptop', { storage: { 'omnibeam-paired': JSON.stringify([{ secret, name: 'Old Tablet', at: Date.now(), seen: Date.now() - 3600e3, trusted: true }]) } });
  const off = a.page.locator('.peer.offline');
  await expect(off).toHaveCount(1, { timeout: 15000 });
  await expect(a.page.locator('#btn-archived')).toBeHidden();
  await a.page.evaluate((s) => openChat(loadPaired().find((p) => p.secret === s)), secret);
  const chat = a.page.locator('#dlg-chat');
  await chat.locator('[data-act=head-more]').click();
  await expect(chat.locator('.chat-head-menu [data-act=archive]')).toHaveText('Archive chat');
  await chat.locator('.chat-head-menu [data-act=archive]').click();
  await expect(a.page.locator('#toast')).toContainText('Chat archived. Find it in the ⋯ menu → Archived chats.');
  await expect(off).toHaveCount(0);
  await a.page.keyboard.press('Escape');
  await a.page.locator('#btn-menu').click();
  await expect(await inMenu(a.page, '#btn-archived')).toBeVisible();
  await a.page.locator('#btn-archived').click();
  const dlg = a.page.locator('#dlg-archived');
  await expect(dlg.locator('.ca-row .ca-name')).toHaveText('Old Tablet');
  await dlg.locator('[data-act=unarchive]').click();
  await expect(dlg.locator('.cs-count')).toHaveText('No archived chats.');
  await expect(off).toHaveCount(1);
  await dlg.locator('[data-act=close]').click();
  // Archived again, then a message from it arrives: back in the list
  await a.page.evaluate((s) => Archive.set(s, true), secret);
  await expect(off).toHaveCount(0);
  await a.page.evaluate((s) => Messages.add('hello again', 'Old Tablet', s), secret);
  await expect(off).toHaveCount(1);
  expect(await a.page.evaluate(() => Archive.list().length)).toBe(0);
  expect(a.errors).toEqual([]);
});

test('the new words are in all 20 languages, and How to Use has the nine new features', () => {
  const keys = JSON.parse(fs.readFileSync(path.join(__dirname, 'upgrades-1201b.keys.json'), 'utf8'));
  const src = ['app.js', 'later-ui.js', 'index.html', 'parts/info.html', 'chat.js', 'ftools.js', 'chats.js']
    .map((f) => fs.readFileSync(path.join(__dirname, '..', 'public', f), 'utf8')).join('\n');
  const unesc = (s) => s.replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>');
  for (const k of keys) expect(src.includes(k) || src.includes(k.replace(/'/g, "\\'")) || unesc(src).includes(k), `used: ${k}`).toBe(true);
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
  const ids = ['zip-files', 'lock-files', 'join-videos', 'turn-video', 'pdf-to-text', 'rename-files', 'search-chats', 'archive-chat'];
  for (const code of ['en', ...LANGS]) {
    const page = fs.readFileSync(path.join(__dirname, '..', 'public', 'pages', code, 'how-to-use.html'), 'utf8');
    for (const id of ids) expect(page, `${code}: ${id}`).toContain(`<details id="${id}">`);
  }
});
