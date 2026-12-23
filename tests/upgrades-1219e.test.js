// 2026-12-19 (e): six File tools (super11.js): Convert to MP3, Ringtone maker, Vocal remover, Reverse a video,
// Music under a video, PDF to Word. All made in the page from sounds, videos and PDFs drawn there.
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const { test, expect } = require('@playwright/test');
const { openDevice, menu } = require('./helpers');

const RESULTS = path.join(__dirname, '.results');
let devices = [];
test.afterEach(async () => {
  for (const d of devices) await d.close();
  devices = [];
});
const open = async (browser, name) => {
  const d = await openDevice(browser, name);
  devices.push(d);
  d.errors = [];
  d.page.on('pageerror', (e) => d.errors.push(e.message));
  return d;
};
const ftools = async (page, cat, tab) => {
  await menu(page, 'btn-ftools');
  const dlg = page.locator('#dlg-ftools');
  await dlg.locator(`[data-cat=${cat}]`).click();
  await dlg.locator(`[data-tab=${tab}]`).click();
  return dlg;
};
const pickWith = async (page, button, files) => {
  const [chooser] = await Promise.all([page.waitForEvent('filechooser'), button.click()]);
  await chooser.setFiles(files);
};
const save = (name, b64) => { fs.mkdirSync(RESULTS, { recursive: true }); const f = path.join(RESULTS, name); fs.writeFileSync(f, Buffer.from(b64, 'base64')); return f; };
// A stereo WAV: a tone in the middle (both speakers) and another only on the left
const wav = async (page, name, secs, mid = 440, left = 1320) => save(name, await page.evaluate(async ([secs, mid, left]) => {
  const rate = 44100, n = Math.round(secs * rate);
  const L = new Float32Array(n), R = new Float32Array(n);
  for (let i = 0; i < n; i++) { const c = 0.3 * Math.sin(2 * Math.PI * mid * i / rate); L[i] = c + 0.3 * Math.sin(2 * Math.PI * left * i / rate); R[i] = c; }
  const buf = new ArrayBuffer(44 + n * 4);
  const v = new DataView(buf);
  const str = (o, s) => { for (let i = 0; i < s.length; i++) v.setUint8(o + i, s.charCodeAt(i)); };
  str(0, 'RIFF'); v.setUint32(4, 36 + n * 4, true); str(8, 'WAVE'); str(12, 'fmt '); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 2, true);
  v.setUint32(24, rate, true); v.setUint32(28, rate * 4, true); v.setUint16(32, 4, true); v.setUint16(34, 16, true); str(36, 'data'); v.setUint32(40, n * 4, true);
  for (let i = 0; i < n; i++) { v.setInt16(44 + i * 4, L[i] * 0x7fff, true); v.setInt16(46 + i * 4, R[i] * 0x7fff, true); }
  const b = new Uint8Array(buf);
  let s = '';
  for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode(...b.subarray(i, i + 0x8000));
  return btoa(s);
}, [secs, mid, left]));
// A short WebM: a white square moving left to right on green, with a tone
const clip = async (page, name, secs) => save(name, await page.evaluate(async (secs) => {
  const c = Object.assign(document.createElement('canvas'), { width: 320, height: 240 });
  const g = c.getContext('2d');
  const ac = new AudioContext();
  const osc = ac.createOscillator();
  const dst = ac.createMediaStreamDestination();
  osc.connect(dst);
  osc.start();
  const stream = new MediaStream([...c.captureStream(30).getVideoTracks(), ...dst.stream.getAudioTracks()]);
  const rec = new MediaRecorder(stream, { mimeType: 'video/webm;codecs=vp8,opus' });
  const parts = [];
  rec.ondataavailable = (e) => parts.push(e.data);
  const start = performance.now();
  rec.start(100);
  await new Promise((resolve) => {
    const draw = () => {
      const s = (performance.now() - start) / 1000;
      g.fillStyle = '#3a6'; g.fillRect(0, 0, 320, 240);
      g.fillStyle = '#fff'; g.fillRect(10 + (s / secs) * 260, 100, 40, 40);
      if (s < secs) requestAnimationFrame(draw); else resolve();
    };
    draw();
  });
  rec.stop();
  await new Promise((r) => { rec.onstop = r; });
  ac.close();
  const b = new Uint8Array(await new Blob(parts, { type: 'video/webm' }).arrayBuffer());
  let s = '';
  for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode(...b.subarray(i, i + 0x8000));
  return btoa(s);
}, secs));
// The File tools result: name, type, length, sound; for a video, where the white square is at `at` seconds
const media = (page, at = -1) => page.evaluate(async (at) => {
  const f = window.FileTools.results()[0];
  await loadScript('/mediabunny.js?v=1.63.0-4');
  const M = window.Mediabunny;
  const input = new M.Input({ source: new M.BlobSource(f), formats: [M.MP4, M.QTFF, M.WEBM, M.MATROSKA, M.MP3, M.WAVE, M.OGG, M.ADTS, M.FLAC].filter(Boolean) });
  const vt = await input.getPrimaryVideoTrack().catch(() => null);
  const out = { name: f.name, type: f.type, size: f.size, dur: await input.computeDuration(), video: !!vt, sound: !!(await input.getPrimaryAudioTrack().catch(() => null)) };
  if (vt && at >= 0) {
    const s = await new M.VideoSampleSink(vt).getSample(at);
    const c = Object.assign(document.createElement('canvas'), { width: s.displayWidth, height: s.displayHeight });
    s.draw(c.getContext('2d'), 0, 0);
    s.close();
    const d = c.getContext('2d').getImageData(0, 120, c.width, 1).data;
    let sum = 0, n = 0;
    for (let x = 0; x < c.width; x++) if (d[x * 4] > 220 && d[x * 4 + 1] > 220 && d[x * 4 + 2] > 220) { sum += x; n++; }
    out.squareX = n ? sum / n / c.width : -1;
  }
  return out;
}, at);
// The words inside a .docx (a ZIP): its document.xml
function docxXml(buf) {
  let at = 0;
  while (at < buf.length - 30 && buf.readUInt32LE(at) === 0x04034b50) {
    const method = buf.readUInt16LE(at + 8), csize = buf.readUInt32LE(at + 18), nlen = buf.readUInt16LE(at + 26), xlen = buf.readUInt16LE(at + 28);
    const name = buf.toString('utf8', at + 30, at + 30 + nlen);
    const data = buf.subarray(at + 30 + nlen + xlen, at + 30 + nlen + xlen + csize);
    if (name === 'word/document.xml') return (method === 8 ? zlib.inflateRawSync(data) : data).toString('utf8');
    at += 30 + nlen + xlen + csize;
  }
  return '';
}

test('Convert to MP3 and Ringtone maker: an MP3 of the right length; a 30-second ringtone from the chosen start', async ({ browser }) => {
  test.setTimeout(120000);
  const a = await open(browser, 'MP3 maker');
  const song = await wav(a.page, 's11-song.wav', 40);
  const dlg = await ftools(a.page, 'av', 'mp3');
  await pickWith(a.page, dlg.locator('[data-s11=pick]'), song);
  await dlg.locator('[data-s11=go]').click();
  await expect(dlg.locator('.ft-state')).toHaveText('Done: s11-song.mp3', { timeout: 90000 });
  let m = await media(a.page);
  expect(m.type).toBe('audio/mpeg');
  expect(m.dur).toBeGreaterThan(39.5);
  expect(m.dur).toBeLessThan(40.5);
  expect(m.size).toBeLessThan(1.2e6); // 40 s at 192 kbps: about 960 KB
  // Ringtone: 30 seconds from 5 s
  await dlg.locator('[data-tab=ring]').click();
  await pickWith(a.page, dlg.locator('[data-s11=pick]').filter({ visible: true }), song);
  await expect(dlg.locator('[data-pane=ring] [data-k=edit]')).toBeVisible({ timeout: 30000 });
  await dlg.locator('[data-s11=from]').fill('5');
  await expect(dlg.locator('[data-pane=ring] [data-k=at]')).toHaveText('0:05 – 0:35');
  await dlg.locator('[data-s11=android]').click();
  await expect(dlg.locator('.ft-state')).toHaveText('Done: s11-song (ringtone).mp3', { timeout: 60000 });
  m = await media(a.page);
  expect(Math.round(m.dur)).toBe(30);
  // iPhone: an .m4r where this browser can make AAC, or a plain message where it can't
  await dlg.locator('[data-s11=iphone]').click();
  await expect(dlg.locator('.ft-state')).toContainText(/Done: s11-song\.m4r|can't make iPhone ringtones/, { timeout: 60000 });
  // Faded in and out
  const fade = await a.page.evaluate(() => {
    const b = new AudioBuffer({ numberOfChannels: 1, length: 44100 * 4, sampleRate: 44100 });
    b.getChannelData(0).fill(0.5);
    const c = window.Super11.cut(b, 1, 2, 0.5);
    const d = c.getChannelData(0);
    return [c.duration, d[0], d[Math.floor(d.length / 2)], d[d.length - 1]];
  });
  expect(fade[0]).toBe(2);
  expect(fade[1]).toBe(0);
  expect(fade[2]).toBe(0.5);
  expect(fade[3]).toBeLessThan(0.01);
  expect(a.errors).toEqual([]);
});

test('Vocal remover: what is the same in both speakers (the voice) is gone, what differs stays', async ({ browser }) => {
  test.setTimeout(120000);
  const a = await open(browser, 'Karaoke');
  const song = await wav(a.page, 's11-voice.wav', 4, 440, 1320);
  const dlg = await ftools(a.page, 'av', 'karaoke');
  await pickWith(a.page, dlg.locator('[data-s11=pick]'), song);
  await dlg.locator('[data-s11=go]').click();
  await expect(dlg.locator('.ft-state')).toHaveText('Done: s11-voice (karaoke).mp3', { timeout: 90000 });
  // How much of each tone is left (a single-frequency correlation over one second in the middle)
  const left = await a.page.evaluate(async () => {
    const ctx = new AudioContext();
    const b = await ctx.decodeAudioData(await window.FileTools.results()[0].arrayBuffer());
    const d = b.getChannelData(0), rate = b.sampleRate, from = Math.floor(rate * 1.5), n = rate;
    const amp = (f) => { let re = 0, im = 0; for (let i = 0; i < n; i++) { re += d[from + i] * Math.cos(2 * Math.PI * f * i / rate); im += d[from + i] * Math.sin(2 * Math.PI * f * i / rate); } return 2 * Math.hypot(re, im) / n; };
    return { voice: amp(440), music: amp(1320) };
  });
  expect(left.voice).toBeLessThan(0.02);
  expect(left.music).toBeGreaterThan(0.1);
  // A mono song can't be done, and says so
  await dlg.locator('[data-s11=pick]').filter({ visible: true }).evaluate(() => {});
  const mono = await a.page.evaluate(() => window.Super11.removeVoice(new AudioBuffer({ numberOfChannels: 1, length: 4410, sampleRate: 44100 })).then(() => 'ok', (e) => e.message));
  expect(mono).toContain('mono');
  expect(a.errors).toEqual([]);
});

test('Reverse a video: the end comes first; a boomerang is twice as long', async ({ browser }) => {
  test.setTimeout(180000);
  const a = await open(browser, 'Reverse');
  const video = await clip(a.page, 's11-move.webm', 2);
  const dlg = await ftools(a.page, 'av', 'rev');
  await pickWith(a.page, dlg.locator('[data-s11=pick]'), video);
  await dlg.locator('[data-s11=go]').click();
  await expect(dlg.locator('.ft-state')).toHaveText('Done: s11-move (reversed).mp4', { timeout: 120000 });
  const m = await media(a.page, 0.05);
  expect(m.video).toBe(true);
  expect(m.sound).toBe(true);
  expect(m.dur).toBeGreaterThan(1.6);
  expect(m.dur).toBeLessThan(2.4);
  expect(m.squareX).toBeGreaterThan(0.6); // the square starts on the right
  await dlg.locator('input[name=s11-rev][value=boom]').check();
  await dlg.locator('[data-s11=go]').click();
  await expect(dlg.locator('.ft-state')).toHaveText('Done: s11-move (boomerang).mp4', { timeout: 120000 });
  const b = await media(a.page, 0.05);
  expect(b.dur).toBeGreaterThan(3.4);
  expect(b.squareX).toBeLessThan(0.4); // forwards first
  expect(a.errors).toEqual([]);
});

// 2026-12-23: an iPhone video is stored sideways with a "turn" in it; reversed it must stay upright, not landscape
test('Reverse a video: a phone video stored sideways stays upright', async ({ browser }) => {
  test.setTimeout(180000);
  const a = await open(browser, 'Reverse turned');
  const video = save('s11-turned.mp4', await a.page.evaluate(async () => {
    await loadScript('/mediabunny.js?v=1.63.0-4');
    const M = window.Mediabunny;
    // Stored 320 x 180, left half red, right half blue, with a turn of 90°: seen as 180 x 320, red on top
    const c = Object.assign(document.createElement('canvas'), { width: 320, height: 180 });
    const g = c.getContext('2d');
    g.fillStyle = '#f00'; g.fillRect(0, 0, 160, 180);
    g.fillStyle = '#00f'; g.fillRect(160, 0, 160, 180);
    const output = new M.Output({ format: new M.Mp4OutputFormat({ fastStart: 'in-memory' }), target: new M.BufferTarget() });
    const codec = await M.getFirstEncodableVideoCodec(output.format.getSupportedVideoCodecs(), { width: 320, height: 180 });
    const src = new M.CanvasSource(c, { codec, bitrate: M.QUALITY_HIGH });
    output.addVideoTrack(src, { frameRate: 30, rotation: 90 });
    await output.start();
    for (let i = 0; i < 30; i++) await src.add(i / 30, 1 / 30);
    src.close();
    await output.finalize();
    const b = new Uint8Array(output.target.buffer);
    let s = '';
    for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode(...b.subarray(i, i + 0x8000));
    return btoa(s);
  }));
  const dlg = await ftools(a.page, 'av', 'rev');
  await pickWith(a.page, dlg.locator('[data-s11=pick]'), video);
  await dlg.locator('[data-s11=go]').click();
  await expect(dlg.locator('.ft-state')).toHaveText('Done: s11-turned (reversed).mp4', { timeout: 120000 });
  const seen = await a.page.evaluate(async () => {
    const v = Object.assign(document.createElement('video'), { muted: true, src: URL.createObjectURL(window.FileTools.results()[0]) });
    await new Promise((r, j) => { v.onloadeddata = r; v.onerror = j; });
    v.currentTime = 0.5;
    await new Promise((r) => { v.onseeked = r; });
    const c = Object.assign(document.createElement('canvas'), { width: v.videoWidth, height: v.videoHeight });
    const g = c.getContext('2d');
    g.drawImage(v, 0, 0);
    const at = (x, y) => [...g.getImageData(Math.round(x * c.width), Math.round(y * c.height), 1, 1).data];
    return { w: v.videoWidth, h: v.videoHeight, top: at(0.5, 0.2), bottom: at(0.5, 0.8) };
  });
  expect(seen.h).toBeGreaterThan(seen.w); // upright, not landscape
  expect(seen.top[0]).toBeGreaterThan(150); // red on top
  expect(seen.top[2]).toBeLessThan(100);
  expect(seen.bottom[2]).toBeGreaterThan(150); // blue below
  expect(seen.bottom[0]).toBeLessThan(100);
  expect(a.errors).toEqual([]);
});

test('Music under a video: the song is under the whole video, which keeps its length', async ({ browser }) => {
  test.setTimeout(180000);
  const a = await open(browser, 'Music');
  const video = await clip(a.page, 's11-film.webm', 3);
  const song = await wav(a.page, 's11-tune.wav', 1.2);
  const dlg = await ftools(a.page, 'av', 'music');
  await pickWith(a.page, dlg.locator('[data-s11=pick]'), video);
  await expect(dlg.locator('[data-s11=go]')).toBeDisabled();
  await pickWith(a.page, dlg.locator('[data-s11=song]'), song);
  await dlg.locator('[data-s11=go]').click();
  await expect(dlg.locator('.ft-state')).toHaveText('Done: s11-film (music).mp4', { timeout: 120000 });
  const m = await media(a.page, 1);
  expect(m.sound).toBe(true);
  expect(m.dur).toBeGreaterThan(2.6);
  expect(m.dur).toBeLessThan(3.5);
  expect(m.squareX).toBeGreaterThan(0.2);
  expect(a.errors).toEqual([]);
});

test('PDF to Word: headings, paragraphs, right-to-left lines and a scanned page as a picture', async ({ browser }) => {
  test.setTimeout(120000);
  const a = await open(browser, 'PDF Word');
  const pdf = save('s11-doc.pdf', await a.page.evaluate(async () => {
    await loadScript('/pdf-lib.js?v=1.17.1');
    const { PDFDocument, StandardFonts } = window.PDFLib;
    const doc = await PDFDocument.create();
    const font = await doc.embedFont(StandardFonts.Helvetica);
    const bold = await doc.embedFont(StandardFonts.HelveticaBold);
    const p = doc.addPage([595, 842]);
    p.drawText('Trip plan', { x: 60, y: 760, size: 26, font: bold });
    p.drawText('We leave on Monday morning and drive to the', { x: 60, y: 720, size: 11, font });
    p.drawText('mountains, where the hotel waits for us.', { x: 60, y: 706, size: 11, font });
    p.drawText('Bring a coat & boots.', { x: 60, y: 670, size: 11, font });
    const scan = doc.addPage([595, 842]);
    scan.drawRectangle({ x: 100, y: 400, width: 300, height: 200 });
    const b = await doc.save();
    let s = '';
    for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode(...b.subarray(i, i + 0x8000));
    return btoa(s);
  }));
  const dlg = await ftools(a.page, 'pdf', 'pdfword');
  await pickWith(a.page, dlg.locator('[data-s11=pick]'), pdf);
  await dlg.locator('[data-s11=go]').click();
  await expect(dlg.locator('.ft-state')).toHaveText('Done: 2 pages (1 scanned pages as pictures).', { timeout: 60000 });
  const doc = Buffer.from(await a.page.evaluate(async () => { const f = window.FileTools.results()[0]; const b = new Uint8Array(await f.arrayBuffer()); let s = ''; for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode(...b.subarray(i, i + 0x8000)); return f.name + '|' + btoa(s); }).then((x) => x.split('|')[1]), 'base64');
  const xml = docxXml(doc);
  expect(xml).toContain('<w:pStyle w:val="Heading1"/>');
  expect(xml).toContain('Trip plan');
  expect(xml).toContain('We leave on Monday morning and drive to the mountains, where the hotel waits for us.');
  expect(xml).toContain('Bring a coat &amp; boots.');
  expect(xml).toContain('<w:br w:type="page"/>');
  expect(xml).toContain('r:embed="rIdP1"');
  // Right-to-left lines: marked, words right to left
  const rtl = await a.page.evaluate(async () => {
    const lib = window.pdfjsLib;
    const vp = { transform: [1, 0, 0, -1, 0, 800] };
    const items = [{ str: 'مرحبا', transform: [12, 0, 0, 12, 300, 700], width: 30, fontName: 'f' }, { str: 'بكم', transform: [12, 0, 0, 12, 250, 700], width: 20, fontName: 'f' }];
    return window.Super11.paragraphsOf(items, lib, vp, {});
  });
  expect(rtl).toEqual([{ text: 'مرحبا بكم', size: 12, bold: false, rtl: true }]);
  expect(a.errors).toEqual([]);
});
