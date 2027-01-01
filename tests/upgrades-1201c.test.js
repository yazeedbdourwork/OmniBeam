// Nine more upgrades (2026-12-01, third list): unsent words kept per chat (Drafts), Mark as unread, Nicknames for
// devices (app.js, chat.js); in File tools, Trim a sound, Video speed, Photo from a video, Photos to a video and
// Text to PDF; Print in a received file's Preview (media.js). And their words in all 20 languages, and How to Use.
const fs = require('fs');
const path = require('path');
const { test, expect } = require('@playwright/test');
const { openDevice, card } = require('./helpers');

let devices = [];
test.afterEach(async () => {
  for (const d of devices) await d.close();
  devices = [];
});
const open = async (browser, name, opts = {}) => { const d = await openDevice(browser, name, opts); devices.push(d); return d; };
const chatWith = (page, name) => page.evaluate((n) => openChat([...peers.values()].find((p) => p.info.name === n)), name);
const tools = (page, tab) => page.evaluate(async (tab) => { await loadFileTools(); FileTools.open(null, tab); }, tab);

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
// Length, size and sound of a video or sound file made in File tools (read with Mediabunny)
const probe = (page, i = 0) => page.evaluate(async (i) => {
  const f = FileTools.results()[i];
  const M = window.Mediabunny;
  const input = new M.Input({ source: new M.BlobSource(f), formats: [M.MP4] });
  const vt = await input.getPrimaryVideoTrack();
  const at = await input.getPrimaryAudioTrack();
  return { name: f.name, type: f.type, w: vt?.displayWidth || 0, h: vt?.displayHeight || 0, sound: !!at, video: !!vt, dur: await input.computeDuration() };
}, i);

test('Drafts: words typed and not sent stay in that chat\'s box; sending clears them', async ({ browser }) => {
  const a = await open(browser, 'Draft Phone');
  const b = await open(browser, 'Draft Laptop');
  await card(a.page, b.name);
  await chatWith(a.page, b.name);
  const ta = a.page.locator('#dlg-chat textarea');
  await expect(ta).toHaveValue('');
  await ta.fill('Half a thought about the');
  await a.page.locator('#dlg-chat [data-act=close]').click();
  await expect.poll(() => a.page.evaluate(() => Object.values(JSON.parse(localStorage.getItem('omnibeam-drafts') || '{}')))).toEqual(['Half a thought about the']);
  await chatWith(a.page, b.name);
  await expect(ta).toHaveValue('Half a thought about the');
  await ta.fill('Half a thought about the trip');
  await a.page.locator('#dlg-chat [data-act=send]').click();
  await expect.poll(() => b.page.evaluate(() => Messages.items[0]?.text)).toBe('Half a thought about the trip');
  await expect(ta).toHaveValue('');
  expect(await a.page.evaluate(() => localStorage.getItem('omnibeam-drafts'))).toBeNull();
  await a.page.locator('#dlg-chat [data-act=close]').click();
  await chatWith(a.page, b.name);
  await expect(ta).toHaveValue('');
  expect(a.errors).toEqual([]);
  expect(b.errors).toEqual([]);
});

test('Mark as unread puts a dot on the card until the chat opens; a nickname shows on the card and in the chat', async ({ browser }) => {
  const secret = 'ef'.repeat(32);
  const a = await open(browser, 'Nick Laptop', { storage: { 'omnibeam-paired': JSON.stringify([{ secret, name: 'Old Tablet', at: Date.now(), seen: Date.now() - 3600e3, trusted: true }]) } });
  const off = a.page.locator('.peer.offline');
  await expect(off).toHaveCount(1, { timeout: 15000 });
  const openIt = () => a.page.evaluate((s) => openChat(loadPaired().find((p) => p.secret === s)), secret);
  await openIt();
  const chat = a.page.locator('#dlg-chat');
  await chat.locator('[data-act=head-more]').click();
  await expect(chat.locator('.chat-head-menu [data-act=unread]')).toHaveText('Mark as unread');
  await chat.locator('.chat-head-menu [data-act=unread]').click();
  await expect(chat).toBeHidden();
  await expect(a.page.locator('#toast')).toContainText('Marked as unread');
  const dot = off.locator('.chat-badge.marked');
  await expect(dot).toBeVisible();
  await expect(dot).toHaveText('');
  await expect(dot).toHaveAttribute('aria-label', 'Marked as unread: the chat with Old Tablet');
  await dot.click();
  await expect(chat).toBeVisible();
  await expect(off.locator('.chat-badge')).toHaveCount(0);
  // Nickname
  await chat.locator('[data-act=head-more]').click();
  await expect(chat.locator('.chat-head-menu [data-act=nick]')).toHaveText('Nickname');
  await chat.locator('.chat-head-menu [data-act=nick]').click();
  const nd = a.page.locator('#dlg-chat-nick');
  await expect(nd.locator('p')).toContainText('Your own name for Old Tablet');
  await expect(nd.locator('[data-act=clear]')).toBeHidden();
  await nd.locator('input').fill("  Mom's   tablet ");
  await nd.locator('[data-act=ok]').click();
  await expect(chat.locator('#chat-title')).toHaveText("Mom's tablet");
  await expect(off.locator('.name')).toHaveText("Mom's tablet");
  await expect(off.locator('.name')).toHaveAttribute('title', 'Old Tablet');
  expect(await a.page.evaluate(() => JSON.parse(localStorage.getItem('omnibeam-nicknames')))).toEqual({ [secret.slice(0, 16)]: "Mom's tablet" });
  // Back to its own name
  await chat.locator('[data-act=head-more]').click();
  await chat.locator('.chat-head-menu [data-act=nick]').click();
  await expect(nd.locator('input')).toHaveValue("Mom's tablet");
  await nd.locator('[data-act=clear]').click();
  await expect(chat.locator('#chat-title')).toHaveText('Old Tablet');
  await expect(off.locator('.name')).toHaveText('Old Tablet');
  expect(await a.page.evaluate(() => localStorage.getItem('omnibeam-nicknames'))).toBeNull();
  expect(a.errors).toEqual([]);
});

test('File tools: trim a sound, change a video\'s speed', async ({ browser }) => {
  test.setTimeout(180000);
  const a = await open(browser, 'Speed PC');
  const dlg = a.page.locator('#dlg-ftools');
  // A 4 s WAV tone, made in the page
  const wav = await a.page.evaluate(async () => {
    const rate = 22050, n = rate * 4;
    const ctx = new OfflineAudioContext(1, n, rate);
    const o = ctx.createOscillator();
    o.frequency.value = 440;
    o.connect(ctx.destination);
    o.start();
    const pcm = (await ctx.startRendering()).getChannelData(0);
    const buf = new DataView(new ArrayBuffer(44 + n * 2));
    const str = (o, s) => [...s].forEach((c, i) => buf.setUint8(o + i, c.charCodeAt(0)));
    str(0, 'RIFF'); buf.setUint32(4, 36 + n * 2, true); str(8, 'WAVE'); str(12, 'fmt ');
    buf.setUint32(16, 16, true); buf.setUint16(20, 1, true); buf.setUint16(22, 1, true); buf.setUint32(24, rate, true);
    buf.setUint32(28, rate * 2, true); buf.setUint16(32, 2, true); buf.setUint16(34, 16, true); str(36, 'data'); buf.setUint32(40, n * 2, true);
    for (let i = 0; i < n; i++) buf.setInt16(44 + i * 2, Math.max(-1, Math.min(1, pcm[i])) * 0x7fff, true);
    const u8 = new Uint8Array(buf.buffer);
    let bin = '';
    for (let i = 0; i < u8.length; i += 8192) bin += String.fromCharCode(...u8.subarray(i, i + 8192));
    return btoa(bin);
  });
  await tools(a.page, 'snd');
  await expect(dlg.locator('[data-tab=snd]')).toHaveText('Trim a sound');
  await expect(dlg.locator('[data-act=sd-trim]')).toBeDisabled();
  await a.page.evaluate((x) => FileTools.setSound(new File([Uint8Array.from(atob(x), (c) => c.charCodeAt(0))], 'tone.wav', { type: 'audio/wav' })), wav);
  await expect(dlg.locator('#ft-sdend')).toHaveValue('4.0');
  await dlg.locator('#ft-sdstart').fill('1');
  await dlg.locator('#ft-sdend').fill('2.5');
  await expect(dlg.locator('.ft-sdlen')).toHaveText('Keeps 0:02 of 0:04');
  await dlg.locator('[data-act=sd-trim]').click();
  await expect(dlg.locator('.ft-state')).toContainText('Done:', { timeout: 60000 });
  const snd = await probe(a.page);
  expect(snd.name).toBe('tone (trimmed).m4a');
  expect(snd.type).toBe('audio/mp4');
  expect(snd.video).toBe(false);
  expect(snd.sound).toBe(true);
  expect(snd.dur).toBeGreaterThan(1.3);
  expect(snd.dur).toBeLessThan(1.8);
  // Video speed: 2× with its sound, then 0.5× without
  const v = await makeVideo(a.page, { w: 320, h: 240, secs: 2, sound: true, colour: '#3a3' });
  await a.page.evaluate((x) => { FileTools.open(null, 'speed'); FileTools.setSpeed(new File([Uint8Array.from(atob(x), (c) => c.charCodeAt(0))], 'run.webm', { type: 'video/webm' }), 2, true); }, v);
  await expect(dlg.locator('[data-tab=speed]')).toHaveText('Video speed');
  await expect(dlg.locator('.ft-spname')).toContainText('run.webm');
  await dlg.locator('[data-act=speed]').click();
  await expect(dlg.locator('.ft-state')).toContainText('Done:', { timeout: 90000 });
  const fast = await probe(a.page);
  expect(fast.name).toBe('run (2x).mp4');
  expect([fast.w, fast.h]).toEqual([320, 240]);
  expect(fast.sound).toBe(true);
  expect(fast.dur).toBeGreaterThan(0.7);
  expect(fast.dur).toBeLessThan(1.4);
  await dlg.locator('#ft-spx').selectOption('0.5');
  await dlg.locator('#ft-spsnd').uncheck();
  await dlg.locator('[data-act=speed]').click();
  await expect(dlg.locator('.ft-state')).toContainText('Done:', { timeout: 90000 });
  const slow = await probe(a.page);
  expect(slow.name).toBe('run (0.5x).mp4');
  expect(slow.sound).toBe(false);
  expect(slow.dur).toBeGreaterThan(3.3);
  expect(slow.dur).toBeLessThan(4.8);
  expect(a.errors).toEqual([]);
});

test('File tools: photo from a video, photos to a video', async ({ browser }) => {
  test.setTimeout(180000);
  const a = await open(browser, 'Show PC');
  const dlg = a.page.locator('#dlg-ftools');
  const v = await makeVideo(a.page, { w: 320, h: 240, secs: 2, sound: false, colour: '#c33' });
  await tools(a.page, 'frame');
  await expect(dlg.locator('[data-tab=frame]')).toHaveText('Photo from a video');
  await expect(dlg.locator('[data-act=frame]')).toBeDisabled();
  await a.page.evaluate((x) => FileTools.setFrameVideo(new File([Uint8Array.from(atob(x), (c) => c.charCodeAt(0))], 'clip.webm', { type: 'video/webm' })), v);
  await expect.poll(() => a.page.evaluate(() => document.querySelector('.ft-fvid').readyState)).toBeGreaterThanOrEqual(2);
  await a.page.evaluate(() => new Promise((r) => { const el = document.querySelector('.ft-fvid'); el.onseeked = r; el.currentTime = 1; }));
  await dlg.locator('[data-act=frame]').click();
  await expect(dlg.locator('.ft-state')).toHaveText('1 photos ready.');
  await dlg.locator('#ft-frfmt').selectOption('image/png');
  await dlg.locator('[data-act=fr-fwd]').click();
  await a.page.waitForTimeout(300);
  await dlg.locator('[data-act=frame]').click();
  await expect(dlg.locator('[data-list=out] li')).toHaveCount(2);
  const shots = await a.page.evaluate(async () => Promise.all(FileTools.results().map(async (f) => {
    const bmp = await createImageBitmap(f);
    const c = Object.assign(document.createElement('canvas'), { width: 4, height: 4 });
    c.getContext('2d').drawImage(bmp, 0, 0, 4, 4);
    const px = c.getContext('2d').getImageData(0, 3, 1, 1).data;
    return { name: f.name, type: f.type, w: bmp.width, h: bmp.height, red: px[0] > 150 && px[1] < 100 };
  })));
  expect(shots.map((s) => [s.name, s.type, s.w, s.h, s.red])).toEqual([['clip 1.0s.jpg', 'image/jpeg', 320, 240, true], ['clip 1.1s.png', 'image/png', 320, 240, true]]);
  // Photos to a video: three square photos, 2 s each
  await a.page.evaluate(async () => {
    const fs = [];
    for (const [i, col] of ['#e33', '#3e3', '#33e'].entries()) {
      const c = Object.assign(document.createElement('canvas'), { width: 400, height: 300 });
      const g = c.getContext('2d');
      g.fillStyle = col;
      g.fillRect(0, 0, 400, 300);
      fs.push(new File([await new Promise((r) => c.toBlob(r, 'image/png'))], `p${i + 1}.png`, { type: 'image/png' }));
    }
    FileTools.open(null, 'show');
    FileTools.setShow(fs, 2, 'sq');
  });
  await expect(dlg.locator('[data-tab=show]')).toHaveText('Photos to a video');
  await expect(dlg.locator('[data-list=ss] li')).toHaveCount(3);
  await expect(dlg.locator('#ft-sssec option:checked')).toHaveText('2 s');
  await dlg.locator('[data-list=ss] li').nth(2).locator('[data-act=up]').click();
  await expect(dlg.locator('[data-list=ss] li .n')).toHaveText(['p1.png', 'p3.png', 'p2.png']);
  await dlg.locator('[data-act=show]').click();
  await expect(dlg.locator('.ft-state')).toContainText('Done: 3 photos in a 0:06 video.', { timeout: 120000 });
  const show = await probe(a.page);
  expect(show.name).toBe('p1 (slideshow).mp4');
  expect([show.w, show.h]).toEqual([1080, 1080]);
  expect(show.sound).toBe(false);
  expect(show.dur).toBeGreaterThan(5.5);
  expect(show.dur).toBeLessThan(6.5);
  expect(a.errors).toEqual([]);
});

test('File tools: text to PDF, as text for Latin letters and as page pictures for other writing', async ({ browser }) => {
  test.setTimeout(120000);
  const a = await open(browser, 'Text PC');
  const dlg = a.page.locator('#dlg-ftools');
  await tools(a.page, 'txpdf');
  await expect(dlg.locator('[data-tab=txpdf]')).toHaveText('Text to PDF');
  await expect(dlg.locator('[data-act=txpdf]')).toBeDisabled();
  const long = 'Shopping list – “café” and crème brûlée\n\n' + Array.from({ length: 90 }, (_, i) => `Line ${i + 1}: some words to wrap around the page edge when the line is far too long to fit on one line.`).join('\n');
  await dlg.locator('#ft-tx').fill(long);
  await dlg.locator('#ft-txname').fill('List');
  await dlg.locator('[data-act=txpdf]').click();
  await expect(dlg.locator('.ft-state')).toContainText('Done: one PDF with', { timeout: 30000 });
  const pdf = await a.page.evaluate(async () => {
    const f = FileTools.results()[0];
    const doc = await PDFLib.PDFDocument.load(await f.arrayBuffer());
    return { name: f.name, pages: doc.getPageCount(), w: Math.round(doc.getPage(0).getWidth()) };
  });
  expect(pdf.name).toBe('List.pdf');
  expect(pdf.pages).toBeGreaterThan(2);
  expect(pdf.w).toBe(595);
  // Its text can be read back (PDF to text)
  await a.page.evaluate(() => { FileTools.open(null, 'ptext'); FileTools.setPdfText(FileTools.results()[0]); });
  await dlg.locator('[data-act=ptext]').click();
  await expect(dlg.locator('.ft-ptext')).toHaveValue(/crème brûlée[\s\S]*Line 90: some words/, { timeout: 30000 });
  // Arabic: drawn as pictures (still a PDF, its words not selectable, and it says so)
  await a.page.evaluate(() => { FileTools.open(null, 'txpdf'); FileTools.setText('مرحبا بكم في أومني بيم\nسطر ثان', ''); });
  await dlg.locator('#ft-txsize').selectOption('letter');
  await dlg.locator('[data-act=txpdf]').click();
  await expect(dlg.locator('.ft-state')).toContainText('can\'t be selected', { timeout: 30000 });
  const ar = await a.page.evaluate(async () => {
    const f = FileTools.results()[0];
    const doc = await PDFLib.PDFDocument.load(await f.arrayBuffer());
    return { name: f.name, pages: doc.getPageCount(), w: Math.round(doc.getPage(0).getWidth()) };
  });
  expect(ar).toEqual({ name: 'مرحبا بكم في أومني بيم.pdf', pages: 1, w: 612 });
  // Wrapping: words kept whole, a word longer than the line broken
  const lines = await a.page.evaluate(() => FileTools.wrapText('aa bb cc dddddddddd', (s) => s.length, 5));
  expect(lines).toEqual(['aa bb', 'cc', 'ddddd', 'ddddd']);
  expect(a.errors).toEqual([]);
});

test('Preview has Print for a text file and a picture: only the file goes in the printed frame', async ({ browser }) => {
  const a = await open(browser, 'Print PC');
  await a.page.evaluate(async () => {
    await loadMedia();
    Media.preview({ name: 'notes.txt', mime: 'text/plain', size: 12, blob: new Blob(['Hello printer'], { type: 'text/plain' }) });
  });
  const dlg = a.page.locator('#dlg-preview');
  await expect(dlg.locator('[data-act=print]')).toHaveText('Print');
  await dlg.locator('[data-act=print]').click();
  const frame = a.page.locator('iframe.print-frame');
  await expect(frame).toHaveCount(1);
  expect(await a.page.evaluate(() => document.querySelector('iframe.print-frame').contentDocument.querySelector('pre').textContent)).toBe('Hello printer');
  await dlg.locator('[data-act=close]').click();
  // A video has no Print
  await a.page.evaluate(() => Media.preview({ name: 'a.mp4', mime: 'video/mp4', size: 1, blob: new Blob(['x'], { type: 'video/mp4' }) }));
  await expect(dlg.locator('[data-act=print]')).toHaveCount(0);
  expect(a.errors).toEqual([]);
});

test('the new words are in all 20 languages, and How to Use has the nine new features', () => {
  const keys = JSON.parse(fs.readFileSync(path.join(__dirname, 'upgrades-1201c.keys.json'), 'utf8'));
  const src = ['app.js', 'later-ui.js', 'index.html', 'parts/info.html', 'chat.js', 'ftools.js', 'media.js']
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
  const ids = ['trim-sound', 'video-speed', 'video-photo', 'photos-video', 'text-pdf', 'keep-unsent', 'mark-unread', 'nicknames', 'print-file'];
  for (const code of ['en', ...LANGS]) {
    const page = fs.readFileSync(path.join(__dirname, '..', 'public', 'pages', code, 'how-to-use.html'), 'utf8');
    for (const id of ids) expect(page, `${code}: ${id}`).toContain(`<details id="${id}">`);
  }
});

test('File tools are in four groups: PDF, Photos, Video and sound, Files; each shows only its own tools', async ({ browser }) => {
  const a = await open(browser, 'Groups PC');
  await tools(a.page, null);
  const dlg = a.page.locator('#dlg-ftools');
  await expect(dlg.locator('.ft-cats button')).toHaveText(['📄PDF', '🖼️Photos', '🎬Video and sound', '🗂️Files']);
  await expect(dlg.locator('[data-cat=pdf]')).toHaveAttribute('aria-pressed', 'true');
  // 2026-12-23: each group in titled sets, the titles of the other groups hidden, an icon on every tool
  await expect(dlg.locator('.ft-sub:visible')).toHaveText(['Edit and sign', 'Smaller and safer', 'Convert', 'Create']); // 2026-12-25 b: Create (Invoice maker)
  await expect(dlg.locator('[data-tab=sign]')).toHaveAttribute('data-ic', '✍️');
  await expect(dlg.locator('.ft-tabs button:visible')).toHaveText(['Merge PDFs', 'PDF pages', 'Crop a PDF', 'Edit a PDF', 'Sign a PDF', 'Signature maker', 'Fill in a PDF form', 'Page numbers', 'Black out private parts', 'Make a PDF smaller', 'Lock or unlock a PDF', 'Photos to PDF', 'Text to PDF', 'PDF to pictures', 'Images from a PDF', 'PDF to text', 'PDF to Markdown', 'PDF to Word', 'PDF table to Excel', 'Invoice maker', 'CV maker', 'Certificates, badges and labels']); // 2026-12-25 b: PDF to Markdown, Invoice maker; // 2026-12-19 d: PDF to Word; 2026-12-18 b: Edit a PDF, PDF table to Excel
  await dlg.locator('[data-cat=img]').click();
  await expect(dlg.locator('.ft-tabs button:visible')).toHaveText(['Resize pictures', 'Photo to an exact size', 'HEIC to JPG', 'Picture to SVG', 'Favicon and app icons', 'Adjust a photo', 'Sharpen and enlarge a photo', 'Colour old photos', 'Remove the background', 'Magic eraser', 'Blur faces and number plates', 'Photo collage', 'Long screenshot', 'Instagram grid', 'Sticker maker', 'Photo to cartoon', 'Screenshot in a frame', 'Mark up a picture', 'Watermark', 'Meme maker', 'YouTube thumbnail', 'Invitation card', 'Colour picker', 'Passport photo', 'ID card copy', 'Photo info', 'Find duplicate photos', 'Photos on a map']); // 2026-12-22: Mark up a picture; 2026-12-21: HEIC to JPG; 2026-12-18 b: colour, grid, SVG; 2026-12-18: eraser, stickers, cartoon, frame; 2026-12-17: photos on a map; 2026-12-14: blur faces, sharpen; 2026-12-15: duplicates, passport; ID card copy (second list)
  await expect(dlg.locator('[data-tab=pic]')).toHaveAttribute('aria-selected', 'true');
  await expect(dlg.locator('[data-pane=pic]')).toBeVisible();
  await dlg.locator('[data-cat=av]').click();
  await expect(dlg.locator('.ft-tabs button:visible')).toHaveCount(28); // 2027-01-01: Voice recorder; 2026-12-25 b: Video converter, Speed and pitch of a song; 2026-12-25: Make it louder, Text or logo on a video, Sound to video; Join sounds, Change sound format (2026-12-22), MP3, ringtone, vocal remover, reverse, music under a video (2026-12-19 d), Subtitles on the video, Remove silences (2026-12-18 b), Meeting notes (2026-12-18), Fit a video to a size joined (2026-12-09), Clean up the sound (2026-12-14), Split a video for Status (2026-12-15), Crop a video (2026-12-16 b)
  await expect(dlg.locator('.ft-sub:visible')).toHaveText(['Edit a video', 'Make with a video', 'Sound']);
  await dlg.locator('[data-tab=speed]').click();
  await dlg.locator('[data-cat=file]').click();
  await expect(dlg.locator('.ft-tabs button:visible')).toHaveText(['ZIP files', 'Lock with a password', 'Password maker', 'Rename files', 'Compare two files', 'File hash checker', 'Clean up text', 'Word counter', 'My IP and WebRTC test', 'CSV and Excel', 'Barcode maker', 'Move contacts', 'WhatsApp chat viewer', 'Business card to contact']); // 2026-12-25 CSV and Excel; 2026-12-16 six tools; 2026-12-18 compare, card
  // Back to a group: the tool used there last
  await dlg.locator('[data-cat=av]').click();
  await expect(dlg.locator('[data-pane=speed]')).toBeVisible();
  // Opened at a tool (More… on a device): its group shows
  await a.page.evaluate(() => FileTools.open(null, 'lock'));
  await expect(dlg.locator('[data-cat=file]')).toHaveAttribute('aria-pressed', 'true');
  expect(a.errors).toEqual([]);
});
