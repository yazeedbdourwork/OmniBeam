// 2026-12-25: six new File tools (super15.js: Make it louder, Text or logo on a video, Sound to video, Crop a PDF,
// CSV and Excel, Adjust a photo) and two upgraded ones (Remove the background: blurred / own colour / another
// photo behind; Resize pictures: exact sizes). Sounds, videos and PDFs are made in the page.
const fs = require('fs');
const path = require('path');
const { test, expect } = require('@playwright/test');
const { openDevice, menu } = require('./helpers');

const ROOT = path.join(__dirname, '..');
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
  await expect(dlg.locator(`[data-pane=${tab}] [data-s15=pick], [data-pane=${tab}] [data-act^=add-]`).first()).toBeVisible();
  return dlg;
};
const pickWith = async (page, button, files) => {
  const [chooser] = await Promise.all([page.waitForEvent('filechooser'), button.click()]);
  await chooser.setFiles(files);
};
const save = (name, b64) => { fs.mkdirSync(RESULTS, { recursive: true }); const f = path.join(RESULTS, name); fs.writeFileSync(f, Buffer.from(b64, 'base64')); return f; };
const b64 = `const b64 = (b) => { let s = ''; for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode(...b.subarray(i, i + 0x8000)); return btoa(s); };`;
// A quiet mono WAV tone (amplitude amp)
const wav = (page, name, secs, amp) => page.evaluate(`(() => { ${b64}
  const rate = 44100, n = Math.round(${secs} * rate);
  const v = new DataView(new ArrayBuffer(44 + n * 2));
  const str = (o, s) => { for (let i = 0; i < s.length; i++) v.setUint8(o + i, s.charCodeAt(i)); };
  str(0, 'RIFF'); v.setUint32(4, 36 + n * 2, true); str(8, 'WAVE'); str(12, 'fmt '); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true);
  v.setUint32(24, rate, true); v.setUint32(28, rate * 2, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true); str(36, 'data'); v.setUint32(40, n * 2, true);
  for (let i = 0; i < n; i++) v.setInt16(44 + i * 2, ${amp} * Math.sin(2 * Math.PI * 440 * i / rate) * 0x7fff, true);
  return b64(new Uint8Array(v.buffer));
})()`).then((s) => save(name, s));
// A short WebM: a white square on green, with a quiet tone
const clip = (page, name, secs) => page.evaluate(async (secs) => {
  const c = Object.assign(document.createElement('canvas'), { width: 320, height: 240 });
  const g = c.getContext('2d');
  const ac = new AudioContext();
  const osc = ac.createOscillator();
  const gain = ac.createGain();
  gain.gain.value = 0.05;
  const dst = ac.createMediaStreamDestination();
  osc.connect(gain).connect(dst);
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
      g.fillStyle = '#fff'; g.fillRect(140, 100, 40, 40);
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
}, secs).then((s) => save(name, s));
// The loudest sample of a sound (or a video's sound)
const peakOf = (page, i = 0) => page.evaluate(async (i) => {
  const f = FileTools.results()[i];
  const S = await loadScript('/super11.js?v=2').then(() => window.Super11);
  const buf = await S.soundOf(f);
  let m = 0;
  for (let c = 0; c < buf.numberOfChannels; c++) for (const v of buf.getChannelData(c)) m = Math.max(m, Math.abs(v));
  return { peak: m, dur: buf.duration, name: f.name, type: f.type };
}, i);

test('the new tools sit in their groups with their names and icons', async ({ browser }) => {
  const a = await open(browser, 'Tools Laptop');
  await menu(a.page, 'btn-ftools');
  const dlg = a.page.locator('#dlg-ftools');
  const where = { pdfcrop: 'pdf', adjust: 'img', vtext: 'av', wave: 'av', loud: 'av', sheet: 'file' };
  const names = { pdfcrop: 'Crop a PDF', adjust: 'Adjust a photo', vtext: 'Text or logo on a video', wave: 'Sound to video', loud: 'Make it louder', sheet: 'CSV and Excel' };
  for (const [tab, cat] of Object.entries(where)) {
    await dlg.locator(`[data-cat=${cat}]`).click();
    const b = dlg.locator(`[data-tab=${tab}]`);
    await expect(b).toBeVisible();
    await expect(b).toHaveText(names[tab]);
    expect(await b.getAttribute('data-ic')).toBeTruthy();
  }
  expect(a.errors).toEqual([]);
});

test('Make it louder: a quiet sound comes out loud but never over the top, with a fade in', async ({ browser }) => {
  test.setTimeout(120000);
  const a = await open(browser, 'Loud Laptop');
  const quiet = await wav(a.page, 's15-quiet.wav', 6, 0.03);
  const dlg = await ftools(a.page, 'av', 'loud');
  const pane = dlg.locator('[data-pane=loud]');
  await pickWith(a.page, pane.locator('[data-s15=pick]'), quiet);
  await expect(pane.locator('[data-k=fmtbox]')).toBeVisible();
  await pane.locator('[data-s15=level]').selectOption('c');
  await pane.locator('[data-s15=fin]').selectOption('2');
  await pane.locator('[data-s15=go]').click();
  await expect(dlg.locator('.ft-state')).toContainText('louder', { timeout: 90000 });
  await expect(dlg.locator('[data-list=out] li .n')).toHaveText('s15-quiet (louder).mp3');
  const m = await peakOf(a.page);
  // A tone at -11 dB RMS has its peaks near 0.4 (it was 0.03)
  expect(m.peak).toBeGreaterThan(0.3);
  expect(m.peak).toBeLessThan(0.95);
  expect(m.dur).toBeGreaterThan(5.8);
  // The fade in: the first 100 ms much quieter than the middle
  const fade = await a.page.evaluate(async () => {
    const buf = await window.Super11.soundOf(FileTools.results()[0]);
    const d = buf.getChannelData(0), r = buf.sampleRate;
    const pk = (a, b) => { let m = 0; for (let i = Math.round(a * r); i < b * r; i++) m = Math.max(m, Math.abs(d[i])); return m; };
    return { start: pk(0.05, 0.15), mid: pk(3, 3.2) };
  });
  expect(fade.start).toBeLessThan(fade.mid * 0.3);
  // The chain itself: a loud 0.99 tone is held under the -1 dB ceiling
  const limited = await a.page.evaluate(() => {
    const L = new Super15.Louder(48000, {});
    L.gain = 4;
    const d = new Float32Array(48000).map((_, i) => 0.99 * Math.sin(i / 10));
    L.run([d]);
    return Math.max(...d.map(Math.abs));
  });
  expect(limited).toBeLessThanOrEqual(0.891);
  expect(a.errors).toEqual([]);
});

test('Make it louder on a video: still a video, its sound louder', async ({ browser }) => {
  test.setTimeout(150000);
  const a = await open(browser, 'Loud Video');
  const v = await clip(a.page, 's15-quiet.webm', 3);
  const dlg = await ftools(a.page, 'av', 'loud');
  const pane = dlg.locator('[data-pane=loud]');
  await pickWith(a.page, pane.locator('[data-s15=pick]'), v);
  await expect(pane.locator('[data-k=fmtbox]')).toBeHidden();
  await pane.locator('[data-s15=go]').click();
  await expect(dlg.locator('[data-list=out] li .n')).toHaveText('s15-quiet (louder).mp4', { timeout: 120000 });
  const m = await peakOf(a.page);
  expect(m.type).toBe('video/mp4');
  // The tone was recorded at 0.05; at -14 dB RMS its peaks are near 0.28
  expect(m.peak).toBeGreaterThan(0.2);
  expect(m.peak).toBeLessThan(0.95);
  const hasVideo = await a.page.evaluate(async () => {
    await loadScript('/mediabunny.js?v=1.63.0-4');
    const M = window.Mediabunny;
    const input = new M.Input({ source: new M.BlobSource(FileTools.results()[0]), formats: [M.MP4] });
    return !!(await input.getPrimaryVideoTrack());
  });
  expect(hasVideo).toBe(true);
  expect(a.errors).toEqual([]);
});

test('Text or logo on a video: the words are drawn where chosen', async ({ browser }) => {
  test.setTimeout(150000);
  const a = await open(browser, 'Text Video');
  const v = await clip(a.page, 's15-text.webm', 2);
  const dlg = await ftools(a.page, 'av', 'vtext');
  const pane = dlg.locator('[data-pane=vtext]');
  await pickWith(a.page, pane.locator('[data-s15=pick]'), v);
  await expect(pane.locator('[data-s15=go]')).toBeDisabled();
  await pane.locator('[data-s15=text]').fill('@omnibeam');
  await pane.locator('[data-s15=place]').selectOption('tl');
  await pane.locator('[data-s15=box]').check();
  await expect(pane.locator('.s15-stage')).toBeVisible();
  await pane.locator('[data-s15=go]').click();
  await expect(dlg.locator('[data-list=out] li .n')).toHaveText('s15-text (with text).mp4', { timeout: 120000 });
  // Top left is darker (the box) than the plain green of the bottom left
  const px = await a.page.evaluate(async () => {
    await loadScript('/mediabunny.js?v=1.63.0-4');
    const M = window.Mediabunny;
    const input = new M.Input({ source: new M.BlobSource(FileTools.results()[0]), formats: [M.MP4] });
    const vt = await input.getPrimaryVideoTrack();
    const s = await new M.VideoSampleSink(vt).getSample(1);
    const c = Object.assign(document.createElement('canvas'), { width: s.displayWidth, height: s.displayHeight });
    s.draw(c.getContext('2d'), 0, 0);
    s.close();
    const g = c.getContext('2d');
    const p = (x, y) => [...g.getImageData(x, y, 1, 1).data].slice(0, 3);
    return { tl: p(12, 12), bl: p(12, c.height - 12) };
  });
  expect(px.tl[1]).toBeLessThan(px.bl[1] - 40);
  expect(a.errors).toEqual([]);
});

test('Sound to video: an MP4 the length of the sound, square or tall, with the sound in it', async ({ browser }) => {
  test.setTimeout(150000);
  const a = await open(browser, 'Wave Laptop');
  const song = await wav(a.page, 's15-song.wav', 4, 0.4);
  const dlg = await ftools(a.page, 'av', 'wave');
  const pane = dlg.locator('[data-pane=wave]');
  await expect(pane.locator('.s15-stage')).toBeVisible();
  await pickWith(a.page, pane.locator('[data-s15=pick]'), song);
  await expect(pane.locator('[data-s15=title]')).toHaveValue('s15-song');
  await pane.locator('[data-s15=shape]').selectOption('tall');
  await pane.locator('[data-bg=sea]').click();
  await pane.locator('[data-s15=go]').click();
  await expect(dlg.locator('[data-list=out] li .n')).toHaveText('s15-song (video).mp4', { timeout: 120000 });
  const m = await a.page.evaluate(async () => {
    await loadScript('/mediabunny.js?v=1.63.0-4');
    const M = window.Mediabunny;
    const input = new M.Input({ source: new M.BlobSource(FileTools.results()[0]), formats: [M.MP4] });
    const vt = await input.getPrimaryVideoTrack();
    return { w: vt.displayWidth, h: vt.displayHeight, dur: await input.computeDuration(), sound: !!(await input.getPrimaryAudioTrack()) };
  });
  expect(m).toMatchObject({ w: 720, h: 1280, sound: true });
  expect(m.dur).toBeGreaterThan(3.8);
  expect(m.dur).toBeLessThan(4.4);
  // The bars follow the sound: a 440 Hz tone lights up a low-middle bar, silence none
  const bars = await a.page.evaluate(() => {
    const rate = 44100, N = 2048, re = new Float32Array(N), im = new Float32Array(N), hann = new Float32Array(N).fill(1);
    const tone = new Float32Array(rate).map((_, i) => 0.5 * Math.sin(2 * Math.PI * 440 * i / rate));
    const b = Super15.barsAt(tone, rate, 0.5, re, im, hann);
    const z = Super15.barsAt(new Float32Array(rate), rate, 0.5, re, im, hann);
    return { top: [...b].indexOf(Math.max(...b)), max: Math.max(...b), silent: Math.max(...z) };
  });
  expect(bars.max).toBeGreaterThan(0.5);
  expect(bars.silent).toBe(0);
  expect(bars.top).toBeGreaterThan(8);
  expect(bars.top).toBeLessThan(24);
  expect(a.errors).toEqual([]);
});

test('Crop a PDF: white margins cut by themselves, or one drawn box for every page', async ({ browser }) => {
  test.setTimeout(120000);
  const a = await open(browser, 'Crop Laptop');
  const pdf = save('s15-margins.pdf', await a.page.evaluate(async () => {
    await loadScript('/pdf-lib.js?v=1.17.1');
    const { PDFDocument, rgb } = window.PDFLib;
    const doc = await PDFDocument.create();
    for (let i = 0; i < 2; i++) {
      const p = doc.addPage([595, 842]);
      p.drawRectangle({ x: 200, y: 300, width: 200, height: 250, color: rgb(0.1, 0.2, 0.6) });
    }
    doc.addPage([595, 842]); // an empty page stays as it is
    const b = await doc.save();
    let s = '';
    for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode(...b.subarray(i, i + 0x8000));
    return btoa(s);
  }));
  const dlg = await ftools(a.page, 'pdf', 'pdfcrop');
  const pane = dlg.locator('[data-pane=pdfcrop]');
  await pickWith(a.page, pane.locator('[data-s15=pick]'), pdf);
  await pane.locator('[data-s15=margin]').selectOption('0');
  await pane.locator('[data-s15=go]').click();
  await expect(dlg.locator('.ft-state')).toHaveText('Done: 2 pages cropped.', { timeout: 60000 });
  await expect(dlg.locator('[data-list=out] li .n')).toHaveText('s15-margins (cropped).pdf');
  const boxes = () => a.page.evaluate(async () => {
    const { PDFDocument } = window.PDFLib;
    const doc = await PDFDocument.load(await FileTools.results()[0].arrayBuffer());
    return doc.getPages().map((p) => { const b = p.getCropBox(); return [Math.round(b.x), Math.round(b.y), Math.round(b.width), Math.round(b.height)]; });
  });
  const got = await boxes();
  for (const b of got.slice(0, 2)) {
    expect(Math.abs(b[0] - 200)).toBeLessThanOrEqual(3);
    expect(Math.abs(b[1] - 300)).toBeLessThanOrEqual(3);
    expect(Math.abs(b[2] - 200)).toBeLessThanOrEqual(4);
    expect(Math.abs(b[3] - 250)).toBeLessThanOrEqual(4);
  }
  expect(got[2]).toEqual([0, 0, 595, 842]);
  // A drawn box: the left half of every page
  await pane.locator('input[name=s15-crop][value=box]').check();
  await expect(pane.locator('.s15-stage canvas')).toBeVisible();
  await expect(pane.locator('[data-s15=go]')).toBeDisabled();
  const c = await pane.locator('.s15-stage canvas').boundingBox();
  await a.page.mouse.move(c.x + 2, c.y + 2);
  await a.page.mouse.down();
  await a.page.mouse.move(c.x + c.width / 2, c.y + c.height - 2, { steps: 5 });
  await a.page.mouse.up();
  await pane.locator('[data-s15=go]').click();
  await expect(dlg.locator('.ft-state')).toHaveText('Done: 3 pages cropped.', { timeout: 60000 });
  const half = await boxes();
  for (const b of half) { expect(Math.abs(b[2] - 297)).toBeLessThan(12); expect(b[3]).toBeGreaterThan(820); }
  expect(a.errors).toEqual([]);
});

test('CSV and Excel: a CSV with Arabic and numbers to Excel and back, Excel to JSON, several CSVs as sheets', async ({ browser }) => {
  test.setTimeout(90000);
  const a = await open(browser, 'Sheet Laptop');
  fs.mkdirSync(RESULTS, { recursive: true });
  const csv1 = path.join(RESULTS, 'prices.csv');
  fs.writeFileSync(csv1, 'Name;Price;Note\n"Tea, green";3,5;"say ""hi"""\nقهوة;12;عربي\n');
  const csv2 = path.join(RESULTS, 'people.csv');
  fs.writeFileSync(csv2, 'name,age\nSara,31\nOmar,40\n');
  const dlg = await ftools(a.page, 'file', 'sheet');
  const pane = dlg.locator('[data-pane=sheet]');
  await pickWith(a.page, pane.locator('[data-s15=pick]'), csv1);
  await expect(pane.locator('.s15-table td')).toHaveCount(9);
  await expect(pane.locator('[data-k=rows]')).toHaveText('3 rows, 3 columns');
  await pane.locator('[data-s15=xlsx]').click();
  await expect(dlg.locator('[data-list=out] li .n')).toHaveText('prices.xlsx');
  const back = await a.page.evaluate(async () => (await Super15.readXlsx(FileTools.results()[0]))[0].rows);
  expect(back).toEqual([['Name', 'Price', 'Note'], ['Tea, green', '3,5', 'say "hi"'], ['قهوة', '12', 'عربي']]);
  // The Excel file back to CSV (UTF-8 with the mark Excel needs) and JSON
  const csvOut = await a.page.evaluate(async () => {
    const out = await Super15.convertTables([FileTools.results()[0]], 'csv', false);
    const json = await Super15.convertTables([FileTools.results()[0]], 'json', false);
    return { name: out[0].name, bom: new Uint8Array(await out[0].slice(0, 3).arrayBuffer()).join(','), text: (await out[0].text()), json: JSON.parse(await json[0].text()) };
  });
  expect(csvOut.name).toBe('prices.csv');
  expect(csvOut.bom).toBe('239,187,191');
  expect(csvOut.text).toContain('"Tea, green"');
  expect(csvOut.json[1]).toEqual({ Name: 'قهوة', Price: '12', Note: 'عربي' });
  // Two CSVs in one Excel file
  await pickWith(a.page, pane.locator('[data-s15=pick]'), csv2);
  await expect(pane.locator('[data-s15=one]')).toBeVisible();
  await pane.locator('[data-s15=one]').check();
  await pane.locator('[data-s15=xlsx]').click();
  await expect(dlg.locator('[data-list=out] li .n')).toHaveText('Tables.xlsx');
  const sheets = await a.page.evaluate(async () => (await Super15.readXlsx(FileTools.results()[0])).map((s) => [s.name, s.rows.length]));
  expect(sheets).toEqual([['prices', 3], ['people', 3]]);
  expect(a.errors).toEqual([]);
});

test('Adjust a photo: black and white, square, turned; many photos at once', async ({ browser }) => {
  test.setTimeout(90000);
  const a = await open(browser, 'Adjust Laptop');
  const photo = path.join(__dirname, 'fixtures', 'portrait.jpg');
  const dlg = await ftools(a.page, 'img', 'adjust');
  const pane = dlg.locator('[data-pane=adjust]');
  await pickWith(a.page, pane.locator('[data-s15=pick]'), [photo, photo]);
  await expect(pane.locator('[data-k=n]')).toHaveText('2 photos');
  await expect(pane.locator('.s15-stage canvas')).toBeVisible();
  await pane.locator('[data-look=bw]').click();
  await pane.locator('[data-shape=sq]').click();
  await pane.locator('[data-s15=right]').click();
  await pane.locator('#s15-b').fill('20');
  await pane.locator('[data-s15=go]').click();
  await expect(dlg.locator('[data-list=out] li')).toHaveCount(2, { timeout: 60000 });
  await expect(dlg.locator('[data-list=out] li .n').first()).toHaveText('portrait (edited).jpg');
  const px = await a.page.evaluate(async () => {
    const bmp = await createImageBitmap(FileTools.results()[0]);
    const c = Object.assign(document.createElement('canvas'), { width: bmp.width, height: bmp.height });
    const g = c.getContext('2d');
    g.drawImage(bmp, 0, 0);
    let grey = true;
    const d = g.getImageData(0, 0, c.width, c.height).data;
    for (let i = 0; i < d.length; i += 4 * 97) if (Math.abs(d[i] - d[i + 1]) > 6 || Math.abs(d[i + 1] - d[i + 2]) > 6) grey = false;
    return { w: bmp.width, h: bmp.height, grey };
  });
  expect(px.w).toBe(px.h);
  expect(px.grey).toBe(true);
  expect(a.errors).toEqual([]);
});

test('Remove the background: blurred behind the person, or a colour of your own', async ({ browser }) => {
  test.setTimeout(150000);
  const a = await open(browser, 'Portrait Laptop');
  const photo = path.join(__dirname, 'fixtures', 'portrait.jpg');
  const dlg = await ftools(a.page, 'img', 'bg');
  await pickWith(a.page, dlg.locator('[data-act=add-bg]'), photo);
  await expect(dlg.locator('#ft-bgcolour')).toBeHidden();
  await dlg.locator('#ft-bgfill').selectOption('photo');
  await expect(dlg.locator('[data-act=bgpic-pick]')).toBeVisible();
  await expect(dlg.locator('[data-act=bg]')).toBeDisabled();
  await dlg.locator('#ft-bgfill').selectOption('blur');
  await expect(dlg.locator('[data-act=bgpic-pick]')).toBeHidden();
  await dlg.locator('[data-act=bg]').click();
  await expect(dlg.locator('[data-list=out] li .n')).toHaveText('portrait (blurred background).jpg', { timeout: 120000 });
  await dlg.locator('#ft-bgfill').selectOption('colour');
  await expect(dlg.locator('#ft-bgcolour')).toBeVisible();
  await dlg.locator('#ft-bgcolour').fill('#ff0000');
  await dlg.locator('[data-act=bg]').click();
  await expect(dlg.locator('[data-list=out] li .n')).toHaveText('portrait (new background).jpg', { timeout: 120000 });
  const corner = await a.page.evaluate(async () => {
    const bmp = await createImageBitmap(FileTools.results()[0]);
    const c = Object.assign(document.createElement('canvas'), { width: bmp.width, height: bmp.height });
    const g = c.getContext('2d');
    g.drawImage(bmp, 0, 0);
    return [...g.getImageData(3, 3, 1, 1).data].slice(0, 3);
  });
  expect(corner[0]).toBeGreaterThan(200);
  expect(corner[1]).toBeLessThan(60);
  expect(a.errors).toEqual([]);
});

test('Resize pictures: exact sizes for posts, filled or with soft sides', async ({ browser }) => {
  test.setTimeout(90000);
  const a = await open(browser, 'Resize Laptop');
  const photo = path.join(__dirname, 'fixtures', 'portrait.jpg');
  const dlg = await ftools(a.page, 'img', 'pic');
  await pickWith(a.page, dlg.locator('[data-act=add-pic]'), photo);
  await expect(dlg.locator('#ft-fit2')).toBeHidden();
  await dlg.locator('#ft-max').selectOption('x1080x1920');
  await expect(dlg.locator('#ft-fit2')).toBeVisible();
  await expect(dlg.locator('#ft-max option[value=x1080x1920]')).toHaveText('Status, Stories, Reels (9:16) · 1080×1920');
  await dlg.locator('#ft-fit2').selectOption('blur');
  await dlg.locator('[data-act=resize]').click();
  await expect(dlg.locator('[data-list=out] li .n')).toHaveText('portrait (1080x1920).jpg', { timeout: 60000 });
  const dims = await a.page.evaluate(async () => { const b = await createImageBitmap(FileTools.results()[0]); return [b.width, b.height]; });
  expect(dims).toEqual([1080, 1920]);
  expect(a.errors).toEqual([]);
});

test('the new words are in all 19 language packs, How to Use and What\'s new', async ({ request }) => {
  const keys = JSON.parse(fs.readFileSync(path.join(__dirname, 'upgrades-1225.keys.json'), 'utf8'));
  const src = ['super15.js', 'ftools.js', 'news.js', 'parts/info.html'].map((f) => fs.readFileSync(path.join(ROOT, 'public', f), 'utf8')).join('\n');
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
  for (const tip of ['Make it louder:', 'Text or logo on a video:', 'Sound to video:', 'Crop a PDF:', 'CSV and Excel:', 'Adjust a photo:']) expect(info).toContain(tip);
});
