// Eight upgrades (2026-11-29): small pictures in "Accept files?", Save received files to a folder, Watch together,
// polls in a chat, Trim a video (File tools), voice messages with their words, Export chat, and stickers (and GIF)
// in the emoji panel. And their words in all 20 languages, and How to Use.
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const { test, expect } = require('@playwright/test');
const { openDevice, card, menu, settingsTab } = require('./helpers');

let devices = [];
test.afterEach(async () => {
  for (const d of devices) await d.close();
  devices = [];
});
const open = async (browser, name, opts = {}) => { const d = await openDevice(browser, name, opts); devices.push(d); return d; };
const chatWith = (page, name) => page.evaluate((n) => openChat([...peers.values()].find((p) => p.info.name === n)), name);
async function more(page, name, act) {
  const c = await card(page, name);
  await c.hover();
  await c.locator('[data-act=more]').click();
  await page.locator(`#dlg-actions [data-act=${act}]`).click();
}
function png(w, h) {
  const tab = [];
  for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; tab[n] = c >>> 0; }
  const crc = (b) => { let c = ~0; for (const x of b) c = tab[(c ^ x) & 255] ^ (c >>> 8); return (~c) >>> 0; };
  const chunk = (type, data) => {
    const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
    const body = Buffer.concat([Buffer.from(type), data]);
    const sum = Buffer.alloc(4); sum.writeUInt32BE(crc(body));
    return Buffer.concat([len, body, sum]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 2;
  const raw = Buffer.alloc((w * 3 + 1) * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const o = y * (w * 3 + 1) + 1 + x * 3; raw[o] = x % 256; raw[o + 1] = y % 256; raw[o + 2] = 128; }
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}
// A few seconds of a quiet tone, as a WAV file
function wav(seconds) {
  const rate = 8000, n = rate * seconds;
  const b = Buffer.alloc(44 + n * 2);
  b.write('RIFF', 0); b.writeUInt32LE(36 + n * 2, 4); b.write('WAVEfmt ', 8); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22);
  b.writeUInt32LE(rate, 24); b.writeUInt32LE(rate * 2, 28); b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34); b.write('data', 36); b.writeUInt32LE(n * 2, 40);
  for (let i = 0; i < n; i++) b.writeInt16LE(Math.round(Math.sin((i / rate) * 2 * Math.PI * 440) * 800), 44 + i * 2);
  return b;
}

test('"Accept files?" shows small pictures of the photos, in the window and in a chat', async ({ browser }) => {
  const a = await open(browser, 'Thumb Phone');
  const b = await open(browser, 'Thumb Laptop');
  const files = [{ name: 'red.png', mimeType: 'image/png', buffer: png(300, 200) }, { name: 'blue.png', mimeType: 'image/png', buffer: png(120, 260) }, { name: 'notes.txt', mimeType: 'text/plain', buffer: Buffer.from('hi') }];
  const c = await card(a.page, b.name);
  const chooser = a.page.waitForEvent('filechooser');
  await c.hover();
  await c.locator('[data-act=files]').click();
  await (await chooser).setFiles(files);
  const ask = b.page.locator('#dlg-request');
  await expect(ask).toBeVisible();
  await expect(ask.locator('.req-thumbs img')).toHaveCount(2);
  expect(await ask.locator('.req-thumbs img').first().getAttribute('src')).toMatch(/^data:image\/jpeg;base64,/);
  expect(await ask.locator('.req-thumbs img').first().getAttribute('alt')).toBe('red.png');
  await ask.locator('[data-act=decline]').click();
  // A file that is not a picture: no row of pictures
  const chooser2 = a.page.waitForEvent('filechooser');
  await c.hover();
  await c.locator('[data-act=files]').click();
  await (await chooser2).setFiles([files[2]]);
  await expect(ask).toBeVisible();
  await expect(ask.locator('.req-thumbs')).toBeHidden();
  await ask.locator('[data-act=decline]').click();
  // In a chat that is open: the question in the thread has them too
  await chatWith(b.page, a.name);
  await chatWith(a.page, b.name);
  const chooser3 = a.page.waitForEvent('filechooser');
  await a.page.locator('#dlg-chat [data-act=attach]').click();
  await (await chooser3).setFiles(files.slice(0, 2));
  await expect(b.page.locator('#dlg-chat .chat-ask .req-thumbs img')).toHaveCount(2);
  expect(a.errors).toEqual([]);
  expect(b.errors).toEqual([]);
});

test('Save to a folder: received files go straight into it, sorted by type', async ({ browser }) => {
  // The folder picker can't be clicked here: the browser's own private folder stands in for the one chosen
  const setup = (ctx) => ctx.addInitScript(() => {
    window.showDirectoryPicker = async () => { const root = await navigator.storage.getDirectory(); return root.getDirectoryHandle('Received here', { create: true }); };
  });
  const a = await open(browser, 'Folder Phone');
  const b = await open(browser, 'Folder Laptop', { setup });
  await menu(b.page, 'btn-settings');
  await settingsTab(b.page, 'transfers');
  const sec = b.page.locator('#savefolder-section');
  await expect(sec).toBeVisible();
  await expect(sec.locator('#savefolder-state')).toHaveText('Off: received files open in the Received files window.');
  await sec.locator('#savefolder-pick').click();
  await expect(b.page.locator('#toast')).toContainText('Received files now go into Received here.');
  await expect(sec.locator('#savefolder-state')).toHaveText('On: received files go into Received here.');
  await expect(sec.locator('#savefolder-off')).toBeVisible();
  await sec.locator('#savefolder-sort').check();
  await b.page.keyboard.press('Escape');
  const c = await card(a.page, b.name);
  const chooser = a.page.waitForEvent('filechooser');
  await c.hover();
  await c.locator('[data-act=files]').click();
  await (await chooser).setFiles([{ name: 'photo.png', mimeType: 'image/png', buffer: png(64, 64) }, { name: 'list.txt', mimeType: 'text/plain', buffer: Buffer.from('milk, eggs') }, { name: 'data.bin', mimeType: 'application/octet-stream', buffer: Buffer.from([1, 2, 3]) }]);
  await b.page.locator('#dlg-request [data-act=accept]').click();
  await expect(b.page.locator('#toast')).toContainText('Saved 3 files from Folder Phone into Received here', { timeout: 30000 });
  await expect(b.page.locator('#dlg-received')).toBeHidden();
  const tree = await b.page.evaluate(async () => {
    const out = [];
    const walk = async (dir, at) => { for await (const [name, h] of dir.entries()) { if (h.kind === 'directory') await walk(h, at + name + '/'); else out.push(at + name + ':' + (await h.getFile()).size); } };
    await walk(await (await navigator.storage.getDirectory()).getDirectoryHandle('Received here'), '');
    return out.sort();
  });
  expect(tree).toEqual(['Documents/list.txt:10', 'Other/data.bin:3', 'Pictures/photo.png:' + png(64, 64).length]);
  // Still in History
  expect(await b.page.evaluate(() => History.items.length)).toBe(3);
  // The same name again: "(2)"
  const chooser2 = a.page.waitForEvent('filechooser');
  await c.hover();
  await c.locator('[data-act=files]').click();
  await (await chooser2).setFiles([{ name: 'list.txt', mimeType: 'text/plain', buffer: Buffer.from('bread') }]);
  await b.page.locator('#dlg-request [data-act=accept]').click();
  await expect(b.page.locator('#toast')).toContainText('Saved 1 files from Folder Phone', { timeout: 30000 });
  const docs = await b.page.evaluate(async () => {
    const d = await (await (await navigator.storage.getDirectory()).getDirectoryHandle('Received here')).getDirectoryHandle('Documents');
    const n = [];
    for await (const k of d.keys()) n.push(k);
    return n.sort();
  });
  expect(docs).toEqual(['list (2).txt', 'list.txt']);
  // Turned off: the Received files window again
  await menu(b.page, 'btn-settings');
  await settingsTab(b.page, 'transfers');
  await sec.locator('#savefolder-off').click();
  await expect(sec.locator('#savefolder-state')).toHaveText('Off: received files open in the Received files window.');
  expect(a.errors).toEqual([]);
  expect(b.errors).toEqual([]);
});

test('Watch together: the song is sent, then play, pause and jumps happen on both', async ({ browser }) => {
  test.setTimeout(120000);
  const a = await open(browser, 'Watch Laptop');
  const b = await open(browser, 'Watch Phone');
  await card(b.page, a.name);
  const chooser = a.page.waitForEvent('filechooser');
  await more(a.page, b.name, 'watch');
  await (await chooser).setFiles([{ name: 'song.wav', mimeType: 'audio/wav', buffer: wav(20) }]);
  await expect(a.page.locator('#dlg-watch #watch-title')).toHaveText('Watch together with Watch Phone');
  await expect(a.page.locator('#dlg-watch .w-wait')).toContainText('Waiting for Watch Phone to join');
  const ask = b.page.locator('#dlg-watch-ask');
  await expect(ask.locator('h3')).toHaveText('Watch Laptop wants to watch together');
  await expect(ask.locator('.w-file')).toContainText('🎵 song.wav');
  await ask.locator('[data-act=yes]').click();
  // The file goes straight into B's player: no "Accept files?", no Received files window
  await expect(a.page.locator('#toast')).toContainText('Watch Phone is ready. Press play.', { timeout: 60000 });
  await expect(b.page.locator('#dlg-watch audio')).toHaveCount(1);
  await expect(b.page.locator('#dlg-watch .w-wait')).toBeHidden();
  await expect(b.page.locator('#dlg-request')).toBeHidden();
  await expect(b.page.locator('#dlg-received')).toBeHidden();
  // A plays from 5 s: B plays too, near 5 s
  await a.page.evaluate(async () => { const el = document.querySelector('#dlg-watch audio'); el.currentTime = 5; await new Promise((r) => setTimeout(r, 300)); await el.play(); });
  await expect.poll(() => b.page.evaluate(() => !document.querySelector('#dlg-watch audio').paused)).toBe(true);
  expect(await b.page.evaluate(() => document.querySelector('#dlg-watch audio').currentTime)).toBeGreaterThan(4.5);
  // B pauses: A pauses
  await b.page.evaluate(() => document.querySelector('#dlg-watch audio').pause());
  await expect.poll(() => a.page.evaluate(() => document.querySelector('#dlg-watch audio').paused)).toBe(true);
  // A reaction floats up on both
  await a.page.locator('#dlg-watch [data-emo="❤️"]').click();
  await expect(b.page.locator('#dlg-watch .w-float')).toHaveText('❤️');
  // B leaves: A is told and its player closes
  await b.page.locator('#dlg-watch [data-act=close]').click();
  await expect(a.page.locator('#toast')).toContainText('Watch Phone left Watch together');
  await expect(a.page.locator('#dlg-watch')).toBeHidden();
  expect(await b.page.evaluate(() => History.items.length)).toBe(0);
  expect(a.errors).toEqual([]);
  expect(b.errors).toEqual([]);
});

test('polls in a chat: votes on both devices, changed and taken back', async ({ browser }) => {
  const a = await open(browser, 'Poll Phone');
  const b = await open(browser, 'Poll Laptop');
  await card(a.page, b.name);
  await card(b.page, a.name);
  await chatWith(b.page, a.name);
  await chatWith(a.page, b.name);
  const chatA = a.page.locator('#dlg-chat');
  const chatB = b.page.locator('#dlg-chat');
  await chatA.locator('[data-act=head-more]').click();
  await chatA.locator('.chat-head-menu [data-act=poll]').click();
  const dlg = a.page.locator('#dlg-chat-poll');
  await dlg.locator('[data-act=yes]').click();
  await expect(a.page.locator('#toast')).toContainText('Write the question first.');
  await dlg.locator('.poll-qi').fill('Pizza or burgers?');
  await dlg.locator('.poll-os input').nth(0).fill('Pizza');
  await dlg.locator('[data-act=yes]').click();
  await expect(a.page.locator('#toast')).toContainText('A poll needs at least two answers.');
  await dlg.locator('.poll-os input').nth(1).fill('Burgers');
  await dlg.locator('[data-act=add]').click();
  await dlg.locator('.poll-os input').nth(2).fill('Both');
  await dlg.locator('[data-act=yes]').click();
  const pb = chatB.locator('.bubble.in.poll');
  await expect(pb.locator('.poll-q')).toHaveText('📊 Pizza or burgers?');
  await expect(pb.locator('.poll-opt')).toHaveCount(3);
  // Older versions show it as text
  expect(await b.page.evaluate(() => Messages.items.find((m) => m.text.startsWith('📊')).text)).toBe('📊 Pizza or burgers?\n○ Pizza\n○ Burgers\n○ Both');
  // B votes Both: A sees 1 for Both
  await pb.locator('.poll-opt').nth(2).click();
  await expect(pb.locator('.poll-opt').nth(2)).toHaveClass(/mine/);
  const pa = chatA.locator('.bubble.out.poll');
  await expect(pa.locator('.poll-opt').nth(2).locator('.poll-n')).toHaveText('1');
  // A votes Both too: 2 on both devices
  await pa.locator('.poll-opt').nth(2).click();
  await expect(pa.locator('.poll-opt').nth(2).locator('.poll-n')).toHaveText('2');
  await expect(pb.locator('.poll-opt').nth(2).locator('.poll-n')).toHaveText('2');
  await expect(pb.locator('.poll-hint')).toContainText('2 votes');
  // B changes to Pizza, then takes it back
  await pb.locator('.poll-opt').nth(0).click();
  await expect(pa.locator('.poll-opt').nth(0).locator('.poll-n')).toHaveText('1');
  await expect(pa.locator('.poll-opt').nth(2).locator('.poll-n')).toHaveText('1');
  await pb.locator('.poll-opt').nth(0).click();
  await expect(pa.locator('.poll-opt').nth(0).locator('.poll-n')).toHaveText('0');
  await expect(pb.locator('.poll-opt.mine')).toHaveCount(0);
  expect(a.errors).toEqual([]);
  expect(b.errors).toEqual([]);
});

test('stickers and GIF in the emoji panel, and voice messages with their words', async ({ browser }) => {
  // The browser's speech recognition, made up: it "hears" a sentence a moment after it starts
  const speech = (ctx) => ctx.addInitScript(() => {
    window.SpeechRecognition = class {
      start() {
        this.t = setTimeout(() => this.onresult?.({ resultIndex: 0, results: [Object.assign([{ transcript: 'see you at eight' }], { isFinal: true })] }), 200);
      }
      stop() { clearTimeout(this.t); this.alive = false; setTimeout(() => this.onend && (this.onend = null), 0); }
    };
  });
  const a = await open(browser, 'Sticker Phone', { setup: speech });
  const b = await open(browser, 'Sticker Laptop', { setup: speech });
  await card(a.page, b.name);
  await card(b.page, a.name);
  await chatWith(b.page, a.name);
  await chatWith(a.page, b.name);
  const chatA = a.page.locator('#dlg-chat');
  const chatB = b.page.locator('#dlg-chat');
  await chatA.locator('[data-act=emoji]').click();
  await chatA.locator('.chat-emoji [data-etab=stk]').click();
  await expect(chatA.locator('.chat-emoji [data-sticker]')).toHaveCount(16);
  await expect(chatA.locator('.chat-emoji [data-emoji]').first()).toBeHidden();
  await chatA.locator('.chat-emoji [data-sticker="3"]').click();
  const st = chatB.locator('.bubble.in.sticker');
  await expect(st.locator('.stk-c')).toHaveText('Congrats!');
  await expect(st.locator('.stk-e')).toHaveText('🎉');
  expect(await b.page.evaluate(() => Messages.items.find((m) => m.text.includes('🎉')).text)).toBe('⁣🎉 Congrats!');
  // GIF: a picture from this device, as it is (no photo editor)
  await chatA.locator('[data-act=emoji]').click();
  await chatA.locator('.chat-emoji [data-etab=stk]').click();
  const chooser = a.page.waitForEvent('filechooser');
  await chatA.locator('.chat-emoji [data-gif]').click();
  await (await chooser).setFiles([{ name: 'dance.png', mimeType: 'image/png', buffer: png(40, 40) }]);
  await expect(a.page.locator('#dlg-photo-edit, .pe-dialog')).toHaveCount(0);
  await chatB.locator('.chat-ask [data-ask=accept]').click();
  await expect(chatB.locator('.bubble.in.file .chat-name')).toHaveText('dance.png', { timeout: 30000 });

  // Voice messages with text: on in ⋮; the words go with the sound and show under it on both devices
  await chatA.locator('[data-act=head-more]').click();
  await expect(chatA.locator('.chat-head-menu [data-act=vm-text]')).toHaveText('Voice messages with text: off');
  await chatA.locator('.chat-head-menu [data-act=vm-text]').click();
  await expect(a.page.locator('#toast')).toContainText('Voice messages now come with their words');
  const mic = chatA.locator('.chat-compose [data-act=voice]');
  await mic.focus();
  await a.page.keyboard.press('Enter');
  await expect(chatA.locator('.vm-rec .vm-go')).toBeVisible();
  await a.page.waitForTimeout(1500);
  await chatA.locator('.vm-rec .vm-go').click();
  const vb = chatB.locator('.bubble.in.voice');
  await expect(vb).toHaveCount(1, { timeout: 30000 });
  await expect(vb.locator('.vm-tx summary')).toHaveText('Show text');
  await expect(vb.locator('.vm-tx p')).toHaveText('see you at eight');
  await expect(chatA.locator('.bubble.out.voice .vm-tx p')).toHaveText('see you at eight');
  expect(a.errors).toEqual([]);
  expect(b.errors).toEqual([]);
});

test('Export chat: a text file and a web page with the photos', async ({ browser }) => {
  const a = await open(browser, 'Export Phone');
  const b = await open(browser, 'Export Laptop');
  await card(a.page, b.name);
  await chatWith(b.page, a.name);
  await chatWith(a.page, b.name);
  const chatA = a.page.locator('#dlg-chat');
  await chatA.locator('textarea').fill('Dinner at 8?');
  await chatA.locator('[data-act=send]').click();
  await expect(b.page.locator('#dlg-chat .bubble.in')).toHaveCount(1);
  await b.page.locator('#dlg-chat textarea').fill('Yes! 🍕');
  await b.page.locator('#dlg-chat [data-act=send]').click();
  await expect(chatA.locator('.bubble.in')).toHaveCount(1);
  const chooser = b.page.waitForEvent('filechooser');
  await b.page.locator('#dlg-chat [data-act=attach]').click();
  await (await chooser).setFiles([{ name: 'menu.png', mimeType: 'image/png', buffer: png(80, 60) }]);
  // (the photo editor opens for one photo: send it as it is)
  await b.page.locator('#dlg-photo-edit [data-act=send]').click();
  await chatA.locator('.chat-ask [data-ask=accept]').click();
  await expect(chatA.locator('.bubble.in.file')).toHaveCount(1, { timeout: 30000 });
  await chatA.locator('[data-act=head-more]').click();
  await chatA.locator('.chat-head-menu [data-act=export]').click();
  const dlg = a.page.locator('#dlg-chat-export');
  await expect(dlg.locator('.chat-pick-list button')).toHaveCount(3);
  let download = a.page.waitForEvent('download');
  await dlg.locator('[data-kind=txt]').click();
  let d = await download;
  expect(d.suggestedFilename()).toMatch(/^OmniBeam chat - Chat with Export Laptop - \d{4}-\d\d-\d\d\.txt$/);
  const text = fs.readFileSync(await d.path(), 'utf8');
  expect(text).toContain('Chat with Export Laptop');
  expect(text).toMatch(/\] You: Dinner at 8\?/);
  expect(text).toMatch(/\] Export Laptop: Yes! 🍕/);
  expect(text).toMatch(/\] Export Laptop: 📎 menu\.png/);
  await chatA.locator('[data-act=head-more]').click();
  await chatA.locator('.chat-head-menu [data-act=export]').click();
  download = a.page.waitForEvent('download');
  await dlg.locator('[data-kind=html]').click();
  d = await download;
  const html = fs.readFileSync(await d.path(), 'utf8');
  expect(html).toContain('<title>Chat with Export Laptop | OmniBeam</title>');
  expect(html).toContain('Dinner at 8?');
  expect(html).toMatch(/<img src="data:image\/jpeg;base64,[^"]+" alt="menu\.png">/);
  expect(html).toContain('3 messages');
  expect(a.errors).toEqual([]);
  expect(b.errors).toEqual([]);
});

test('Trim a video in File tools', async ({ browser }) => {
  test.setTimeout(120000);
  const a = await open(browser, 'Trim Laptop');
  // A short video made here (a canvas recorded for 3 s)
  const made = await a.page.evaluate(async () => {
    const c = document.createElement('canvas');
    c.width = 160; c.height = 120;
    const g = c.getContext('2d');
    const rec = new MediaRecorder(c.captureStream(15), { mimeType: 'video/webm' });
    const parts = [];
    rec.ondataavailable = (e) => parts.push(e.data);
    let n = 0;
    const timer = setInterval(() => { g.fillStyle = `hsl(${(n++ * 20) % 360} 80% 50%)`; g.fillRect(0, 0, 160, 120); }, 60);
    rec.start(250);
    await new Promise((r) => setTimeout(r, 3200));
    rec.stop();
    await new Promise((r) => { rec.onstop = r; });
    clearInterval(timer);
    const blob = new Blob(parts, { type: 'video/webm' });
    return Array.from(new Uint8Array(await blob.arrayBuffer()));
  });
  await menu(a.page, 'btn-ftools');
  const dlg = a.page.locator('#dlg-ftools');
  await dlg.locator('[data-cat=av]').click(); // (the Video and sound group, 2026-12-02)
  await dlg.locator('[data-tab=vid]').click();
  await expect(dlg.locator('[data-act=trim]')).toBeDisabled();
  const chooser = a.page.waitForEvent('filechooser');
  await dlg.locator('[data-act=add-vid]').click();
  await (await chooser).setFiles([{ name: 'clip.webm', mimeType: 'video/webm', buffer: Buffer.from(made) }]);
  await expect(dlg.locator('.ft-vid')).toBeVisible();
  // (wait for the length: a recording's is found only after a jump ahead)
  await expect(dlg.locator('.ft-len')).toContainText('Keeps', { timeout: 20000 });
  await dlg.locator('#ft-start').fill('1');
  await dlg.locator('#ft-end').fill('0.5');
  await expect(dlg.locator('.ft-len')).toHaveText('The end must be after the start.');
  await expect(dlg.locator('[data-act=trim]')).toBeDisabled();
  await dlg.locator('#ft-end').fill('2.5');
  await expect(dlg.locator('.ft-len')).toContainText('Keeps 0:02');
  await dlg.locator('[data-act=trim]').click();
  // A browser that can encode video makes the file; one that can't says so
  await expect(dlg.locator('.ft-state')).toHaveText(/Done: 0:02 kept|can't trim/, { timeout: 60000 });
  if (/Done/.test(await dlg.locator('.ft-state').textContent())) {
    await expect(dlg.locator('[data-list=out] li .n')).toHaveText('clip (trimmed).mp4');
  }
  expect(a.errors).toEqual([]);
});

test('the new words are in all 20 languages, and How to Use has the eight new parts', async () => {
  const keys = JSON.parse(fs.readFileSync(path.join(__dirname, 'upgrades-1129.keys.json'), 'utf8'));
  const src = ['app.js', 'later-ui.js', 'index.html', 'parts/info.html', 'chat.js', 'chatplus.js', 'group.js', 'voice.js', 'watch.js', 'savefolder.js', 'ftools.js']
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
  for (const code of ['en', ...LANGS]) {
    const page = fs.readFileSync(path.join(__dirname, '..', 'public', 'pages', code, 'how-to-use.html'), 'utf8');
    for (const id of ['accept-pictures', 'save-to-folder', 'watch-together', 'chat-polls', 'trim-video', 'voice-text', 'export-chat', 'chat-stickers']) expect(page, `${code}: ${id}`).toContain(`<details id="${id}">`);
    // (a title that was wrong before)
    expect(page, code).not.toMatch(/<details id="chat-contact">\n<summary>[^<]*\{time\}/);
  }
});
