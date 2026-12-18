// 2026-12-18, second list of "super upgrades". File tools: Edit a PDF (add and change words, white boxes, pictures),
// PDF table to Excel (.xlsx with numbers as numbers), Colour old photos (ECCV 2016 colorization), Instagram grid
// (squares to post in order, carousel slides), Picture to SVG (imagetracer), Subtitles on the video (written onto
// the picture), Remove silences (pauses cut from the sound). And voice messages in a chat turned into text on the
// device (Whisper). Everything works in the browser: nothing is uploaded.
const fs = require('fs');
const path = require('path');
const { test, expect } = require('@playwright/test');
const { openDevice, menu } = require('./helpers');

const ROOT = path.join(__dirname, '..');
const FIX = path.join(__dirname, 'fixtures');
const RESULTS = path.join(__dirname, '.results');
let devices = [];
test.afterEach(async () => {
  for (const d of devices) await d.close();
  devices = [];
});
const open = async (browser, name, opts = {}) => {
  const d = await openDevice(browser, name, opts);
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
const drawn = async (page, name, w, h, draw, type = 'image/png') => save(name, await page.evaluate(async ([w, h, draw, type]) => {
  const c = Object.assign(document.createElement('canvas'), { width: w, height: h });
  const g = c.getContext('2d');
  new Function('g', 'w', 'h', draw)(g, w, h);
  const b = new Uint8Array(await (await new Promise((r) => c.toBlob(r, type, 0.92))).arrayBuffer());
  let s = '';
  for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode(...b.subarray(i, i + 0x8000));
  return btoa(s);
}, [w, h, draw, type]));
// A short WebM made in the page: a canvas with a moving square, and a tone that plays only in the given seconds
const clip = async (page, name, secs, loud = []) => save(name, await page.evaluate(async ([secs, loud]) => {
  const c = Object.assign(document.createElement('canvas'), { width: 320, height: 240 });
  const g = c.getContext('2d');
  const ac = new AudioContext();
  const osc = ac.createOscillator();
  const gain = ac.createGain();
  gain.gain.value = 0;
  osc.frequency.value = 440;
  osc.connect(gain);
  const dst = ac.createMediaStreamDestination();
  gain.connect(dst);
  osc.start();
  const t0 = ac.currentTime + 0.05;
  for (const [a, b] of loud) { gain.gain.setValueAtTime(0.5, t0 + a); gain.gain.setValueAtTime(0, t0 + b); }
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
      g.fillStyle = '#fff'; g.fillRect(20 + s * 60, 100, 40, 40);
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
}, [secs, loud]));
// Length and size of the File tools result video or sound (read with Mediabunny), and a frame at `at` seconds
const media = (page, at = -1) => page.evaluate(async (at) => {
  const f = window.FileTools.results()[0];
  const M = window.Mediabunny;
  const input = new M.Input({ source: new M.BlobSource(f), formats: M.ALL_FORMATS || [M.MP4, M.QTFF, M.WEBM] });
  const vt = await input.getPrimaryVideoTrack();
  const out = { name: f.name, type: f.type, dur: await input.computeDuration(), w: vt?.displayWidth || 0, h: vt?.displayHeight || 0, sound: !!(await input.getPrimaryAudioTrack()) };
  if (vt && at >= 0) {
    const s = await new M.VideoSampleSink(vt).getSample(at);
    const c = Object.assign(document.createElement('canvas'), { width: s.displayWidth, height: s.displayHeight });
    s.draw(c.getContext('2d'), 0, 0);
    s.close();
    const g = c.getContext('2d');
    // How many nearly white pixels are in the lower fifth, and in the upper part
    const count = (y0, y1) => { const d = g.getImageData(0, y0, c.width, y1 - y0).data; let n = 0; for (let i = 0; i < d.length; i += 4) if (d[i] > 230 && d[i + 1] > 230 && d[i + 2] > 230) n++; return n; };
    out.lowWhite = count(Math.round(c.height * 0.78), c.height);
    out.midWhite = count(Math.round(c.height * 0.3), Math.round(c.height * 0.7));
  }
  return out;
}, at);

// ---------- 1. Edit a PDF ----------
test('edit a PDF: change words already there, add words and a white box, save; the new PDF has the new words', async ({ browser }) => {
  const a = await open(browser, 'Edit PDF');
  const dlg = await ftools(a.page, 'pdf', 'pdfedit');
  await pickWith(a.page, dlg.locator('[data-s9=pick]'), path.join(FIX, 's9-table.pdf'));
  await expect(dlg.locator('.s9-pn')).toHaveText('Page 1 of 2');
  await expect(dlg.locator('[data-s9=save]')).toBeDisabled();
  // Change words: tap "Sales report 2026"
  await dlg.locator('[data-s9=change]').click();
  const cv = dlg.locator('.s9-page > canvas');
  // A tap on the page at a point in PDF points (from the top left)
  const tap = async (x, y) => { const b = await cv.boundingBox(); await cv.click({ position: { x: x / 595.28 * b.width, y: y / 841.89 * b.height } }); };
  await tap(100, 841.89 - 785);
  const tx = dlg.locator('.s9-it .tx');
  await expect(tx).toHaveText('Sales report 2026');
  await tx.fill('Sales report 2027');
  // Add words lower down, and a white box over the contract line
  await dlg.locator('[data-s9=add-text]').click();
  await tap(72, 841.89 - 500);
  await expect(dlg.locator('.s9-it .tx')).toHaveCount(2);
  await dlg.locator('.s9-it .tx').nth(1).fill('Checked by Sara');
  await dlg.locator('[data-s9=add-box]').click();
  await tap(150, 841.89 - 604);
  await expect(dlg.locator('.s9-it')).toHaveCount(3);
  // Page 2 and back: the items stay on page 1
  await dlg.locator('[data-s9=next]').click();
  await expect(dlg.locator('.s9-pn')).toHaveText('Page 2 of 2');
  await expect(dlg.locator('.s9-it')).toHaveCount(0);
  await dlg.locator('[data-s9=prev]').click();
  await expect(dlg.locator('.s9-it')).toHaveCount(3);
  await dlg.locator('[data-s9=save]').click();
  await expect(dlg.locator('.ft-state')).toContainText('Done. The PDF has your 3 changes.');
  // The saved PDF: still 2 pages, with three more pictures/shapes drawn on page 1 (the words are pictures); the old
  // title is covered (its words are still in the file, under the cover)
  const r = await a.page.evaluate(async () => {
    const f = window.FileTools.results()[0];
    const doc = await window.pdfjsLib.getDocument({ data: new Uint8Array(await f.arrayBuffer()) }).promise;
    const page = await doc.getPage(1);
    const ops = await page.getOperatorList();
    const OPS = window.pdfjsLib.OPS;
    const imgs = ops.fnArray.filter((x) => x === OPS.paintImageXObject).length;
    const vp = page.getViewport({ scale: 1 });
    const c = Object.assign(document.createElement('canvas'), { width: vp.width, height: vp.height });
    await page.render({ canvasContext: c.getContext('2d'), viewport: vp }).promise;
    // Is the contract line covered? (dark pixels in its row, left of the box)
    const g = c.getContext('2d');
    const dark = (x0, y0, w, h) => { const d = g.getImageData(x0, y0, w, h).data; let n = 0; for (let i = 0; i < d.length; i += 4) if (d[i] < 100) n++; return n; };
    window.__shot = c.toDataURL('image/png');
    return { name: f.name, pages: doc.numPages, imgs, boxDark: dark(115, 236, 70, 12) };
  });
  if (process.env.S9_SHOT) save('s9-edited.png', (await a.page.evaluate(() => window.__shot)).split(',')[1]);
  expect(r.name).toBe('s9-table (edited).pdf');
  expect(r.pages).toBe(2);
  expect(r.imgs).toBe(2);
  expect(r.boxDark).toBe(0);
  expect(a.errors).toEqual([]);
});

// ---------- 2. PDF table to Excel ----------
test('PDF table to Excel: rows and columns from where the words are, numbers as numbers, a sheet per page', async ({ browser }) => {
  const a = await open(browser, 'PDF Excel');
  const dlg = await ftools(a.page, 'pdf', 'pdfxls');
  await pickWith(a.page, dlg.locator('[data-s9=pick]'), path.join(FIX, 's9-table.pdf'));
  await dlg.locator('[data-s9=go]').click();
  await expect(dlg.locator('.ft-state')).toContainText('Done: 2 pages');
  await expect(dlg.locator('.s9-table tr').nth(1)).toContainText('Item');
  const out = await a.page.evaluate(async () => {
    const f = window.FileTools.results()[0];
    const b = new Uint8Array(await f.arrayBuffer());
    // Read the ZIP (stored files) back: names and the first sheet's XML
    const td = new TextDecoder();
    const files = {};
    let i = 0;
    while (i + 30 < b.length && b[i] === 0x50 && b[i + 1] === 0x4b && b[i + 2] === 3 && b[i + 3] === 4) {
      const dv = new DataView(b.buffer, i);
      const size = dv.getUint32(18, true), nl = dv.getUint16(26, true), xl = dv.getUint16(28, true);
      const name = td.decode(b.subarray(i + 30, i + 30 + nl));
      files[name] = td.decode(b.subarray(i + 30 + nl + xl, i + 30 + nl + xl + size));
      i += 30 + nl + xl + size;
    }
    return { name: f.name, type: f.type, names: Object.keys(files), sheet1: files['xl/worksheets/sheet1.xml'] || '', book: files['xl/workbook.xml'] || '' };
  });
  expect(out.name).toBe('s9-table.xlsx');
  expect(out.names).toEqual(expect.arrayContaining(['[Content_Types].xml', 'xl/workbook.xml', 'xl/worksheets/sheet1.xml', 'xl/worksheets/sheet2.xml', 'xl/styles.xml']));
  expect(out.book).toContain('name="Page 1"');
  expect(out.book).toContain('name="Page 2"');
  // "Apples | 1,200 | 0.50 | 600.00" is one row of four cells, the numbers as numbers
  expect(out.sheet1).toMatch(/<is><t xml:space="preserve">Apples<\/t><\/is><\/c><c r="B\d+"><v>1200<\/v><\/c><c r="C\d+"><v>0.5<\/v><\/c><c r="D\d+"><v>600<\/v><\/c>/);
  // Headers line up with their numbers (right-aligned columns), and Pears' 80 is under Units
  expect(out.sheet1).toMatch(/<c r="B2" t="inlineStr"><is><t xml:space="preserve">Units<\/t><\/is><\/c><c r="C2" t="inlineStr"><is><t xml:space="preserve">Price/);
  expect(out.sheet1).toMatch(/Pears<\/t><\/is><\/c><c r="B4"><v>80<\/v>/);
  expect(out.sheet1).toContain('<v>-20</v>');
  expect(out.sheet1).toMatch(/s="1"><v>0.12<\/v>/);
  expect(out.sheet1).toContain('Big melons');
  // Unit checks of the number reading
  const nums = await a.page.evaluate(() => ['1,234.50', '(12)', '-3.5', '45%', '007', '1,5', 'abc', '2026'].map((x) => window.Super9.numberOf(x)?.n ?? null));
  expect(nums).toEqual([1234.5, -12, -3.5, 0.45, null, null, null, 2026]);
  expect(a.errors).toEqual([]);
});

// ---------- 4. Instagram grid ----------
test('Instagram grid: 9 squares numbered in the order to post, 1080 × 1080; a carousel of 3 slides, 1080 × 1350', async ({ browser }) => {
  const a = await open(browser, 'Grid');
  // A wide photo: left third red, middle green, right blue; top half lighter
  const photo = await drawn(a.page, 's9-grid.jpg', 1800, 1500, "g.fillStyle='#d22';g.fillRect(0,0,600,h);g.fillStyle='#2b2';g.fillRect(600,0,600,h);g.fillStyle='#22d';g.fillRect(1200,0,600,h);", 'image/jpeg');
  const dlg = await ftools(a.page, 'img', 'grid');
  await pickWith(a.page, dlg.locator('[data-s9=pick]'), photo);
  await expect(dlg.locator('.s9-grid b')).toHaveCount(9);
  await expect(dlg.locator('.s9-grid b').first()).toHaveText('9');
  await dlg.locator('[data-s9=go]').click();
  await expect(dlg.locator('.ft-state')).toContainText('Done: 9 squares.');
  const out = await a.page.evaluate(async () => Promise.all(window.FileTools.results().map(async (f) => {
    const b = await createImageBitmap(f);
    const c = Object.assign(document.createElement('canvas'), { width: 4, height: 4 });
    c.getContext('2d').drawImage(b, 0, 0, 4, 4);
    const d = c.getContext('2d').getImageData(2, 2, 1, 1).data;
    return { name: f.name, w: b.width, h: b.height, rgb: [d[0], d[1], d[2]] };
  })));
  expect(out.map((o) => o.name)).toEqual(Array.from({ length: 9 }, (_, i) => `s9-grid (post ${i + 1} of 9).jpg`));
  expect(out.every((o) => o.w === 1080 && o.h === 1080)).toBe(true);
  // Post 1 is the bottom right piece (blue), post 9 the top left (red)
  expect(out[0].rgb[2]).toBeGreaterThan(150);
  expect(out[8].rgb[0]).toBeGreaterThan(150);
  // A carousel
  await dlg.locator('[data-s9=kind]').selectOption('c3');
  await expect(dlg.locator('.s9-grid b').first()).toHaveText('1');
  await dlg.locator('[data-s9=go]').click();
  await expect(dlg.locator('.ft-state')).toContainText('Done: 3 slides.');
  const car = await a.page.evaluate(async () => Promise.all(window.FileTools.results().map(async (f) => { const b = await createImageBitmap(f); return { name: f.name, w: b.width, h: b.height }; })));
  expect(car).toEqual([1, 2, 3].map((i) => ({ name: `s9-grid (slide ${i} of 3).jpg`, w: 1080, h: 1350 })));
  expect(a.errors).toEqual([]);
});

// ---------- 3. Colour old photos ----------
test('colour old photos: a black-and-white portrait comes back in colour, same size and light', async ({ browser }) => {
  test.setTimeout(180000);
  const a = await open(browser, 'Colour');
  // The portrait made black and white in the page
  const src = 'data:image/jpeg;base64,' + fs.readFileSync(path.join(FIX, 'portrait.jpg')).toString('base64');
  const grey = save('s9-grey.jpg', await a.page.evaluate(async (src) => {
    const im = new Image(); im.src = src; await im.decode();
    const c = Object.assign(document.createElement('canvas'), { width: im.width, height: im.height });
    const g = c.getContext('2d'); g.filter = 'grayscale(1)'; g.drawImage(im, 0, 0);
    const b = new Uint8Array(await (await new Promise((r) => c.toBlob(r, 'image/jpeg', 0.92))).arrayBuffer());
    let s = ''; for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode(...b.subarray(i, i + 0x8000));
    return btoa(s);
  }, src));
  const dlg = await ftools(a.page, 'img', 'colour');
  await pickWith(a.page, dlg.locator('[data-s9=pick]'), grey);
  await dlg.locator('[data-s9=go]').click();
  await expect(dlg.locator('.ft-state')).toContainText('Done: 1 pictures.', { timeout: 150000 });
  const out = await a.page.evaluate(async () => {
    const file = window.FileTools.results()[0];
    const b = await createImageBitmap(file);
    const c = Object.assign(document.createElement('canvas'), { width: 64, height: 64 });
    const g = c.getContext('2d'); g.drawImage(b, 0, 0, 64, 64);
    const d = g.getImageData(0, 0, 64, 64).data;
    let chroma = 0, light = 0;
    for (let i = 0; i < d.length; i += 4) { chroma += Math.max(d[i], d[i + 1], d[i + 2]) - Math.min(d[i], d[i + 1], d[i + 2]); light += d[i] + d[i + 1] + d[i + 2]; }
    return { name: file.name, w: b.width, h: b.height, chroma: chroma / 4096, light: light / 4096 / 3 };
  });
  if (process.env.S9_SHOT) save('s9-colour.jpg', await a.page.evaluate(async () => { const b = new Uint8Array(await window.FileTools.results()[0].arrayBuffer()); let s = ''; for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode(...b.subarray(i, i + 0x8000)); return btoa(s); }));
  const size = await a.page.evaluate(async (src) => { const im = new Image(); im.src = src; await im.decode(); return [im.width, im.height]; }, src);
  expect(out.name).toBe('s9-grey (colour).jpg');
  expect([out.w, out.h]).toEqual(size);
  expect(out.chroma).toBeGreaterThan(8); // a grey photo has about 0
  expect(a.errors).toEqual([]);
});

// ---------- 5. Picture to SVG ----------
test('picture to SVG: a black logo traced into shapes with nothing behind; colours keep their colours', async ({ browser }) => {
  const a = await open(browser, 'SVG');
  const logo = await drawn(a.page, 's9-logo.png', 400, 300, "g.fillStyle='#fff';g.fillRect(0,0,w,h);g.fillStyle='#000';g.beginPath();g.arc(120,150,80,0,7);g.fill();g.fillRect(240,70,120,160);");
  const dlg = await ftools(a.page, 'img', 'svg');
  await pickWith(a.page, dlg.locator('[data-s9=pick]'), logo);
  await dlg.locator('[data-s9=go]').click();
  await expect(dlg.locator('.ft-state')).toContainText('Done:');
  const svg = await a.page.evaluate(async () => { const f = window.FileTools.results()[0]; return { name: f.name, type: f.type, text: await f.text() }; });
  expect(svg.name).toBe('s9-logo.svg');
  expect(svg.type).toBe('image/svg+xml');
  expect(svg.text).toMatch(/^<svg /);
  expect(svg.text).toContain('viewBox="0 0 400 300"');
  expect(svg.text).not.toContain('rgb(255,255,255)');
  const paths = (svg.text.match(/<path/g) || []).length;
  expect(paths).toBeGreaterThanOrEqual(2);
  expect(paths).toBeLessThan(10);
  // Drawn back: black where the shapes were, see-through around them
  const px = await a.page.evaluate(async () => {
    const b = await createImageBitmap(window.FileTools.results()[0]).catch(async () => {
      const i = new Image(); i.src = URL.createObjectURL(window.FileTools.results()[0]); await i.decode(); return i;
    });
    const c = Object.assign(document.createElement('canvas'), { width: 400, height: 300 });
    const g = c.getContext('2d');
    g.drawImage(b, 0, 0, 400, 300);
    const at = (x, y) => [...g.getImageData(x, y, 1, 1).data];
    return { circle: at(120, 150), box: at(300, 150), empty: at(20, 20) };
  });
  expect(px.circle[3]).toBe(255);
  expect(px.circle[0]).toBeLessThan(40);
  expect(px.box[0]).toBeLessThan(40);
  expect(px.empty[3]).toBe(0);
  // 4 colours
  await dlg.locator('[data-s9=kind]').selectOption('4');
  const red = await drawn(a.page, 's9-red.png', 200, 200, "g.fillStyle='#fff';g.fillRect(0,0,w,h);g.fillStyle='#e02020';g.fillRect(50,50,100,100);");
  await pickWith(a.page, dlg.locator('[data-s9=pick]'), red);
  await dlg.locator('[data-s9=go]').click();
  await expect(dlg.locator('.ft-state')).toContainText('Done:');
  const text = await a.page.evaluate(() => window.FileTools.results()[0].text());
  expect(text).toMatch(/rgb\(2[0-9]{2},3[0-9],3[0-9]\)|rgb\(2[0-9]{2},[0-9]{1,2},[0-9]{1,2}\)/);
  expect(a.errors).toEqual([]);
});

// ---------- 6. Subtitles on the video ----------
test('subtitles on the video: an .srt file written onto the picture at the bottom, the sound kept', async ({ browser }) => {
  const a = await open(browser, 'Burn subs');
  const video = await clip(a.page, 's9-clip.webm', 3, [[0, 3]]);
  const srt = path.join(RESULTS, 's9-clip.srt');
  fs.writeFileSync(srt, '1\n00:00:00,000 --> 00:00:01,500\nHELLO THERE\n\n2\n00:00:01,500 --> 00:00:02,000\n<i>Second</i> line\n');
  const dlg = await ftools(a.page, 'av', 'burn');
  await pickWith(a.page, dlg.locator('[data-s9=pick]'), video);
  await expect(dlg.locator('[data-s9=go]')).toBeDisabled();
  await pickWith(a.page, dlg.locator('[data-s9=subs]'), srt);
  await expect(dlg.locator('.s9-subs')).toHaveText('s9-clip.srt: 2 subtitles');
  await expect(dlg.locator('.s9-stage canvas')).toBeVisible();
  await dlg.locator('[data-s9=size]').selectOption('l');
  await dlg.locator('[data-s9=go]').click();
  await expect(dlg.locator('.ft-state')).toContainText('Done. The subtitles are part of the video now.', { timeout: 120000 });
  const m = await media(a.page, 0.7);
  expect(m.name).toBe('s9-clip (subtitles).mp4');
  expect(m.w).toBe(320);
  expect(m.sound).toBe(true);
  expect(m.dur).toBeGreaterThan(2.5);
  expect(m.lowWhite).toBeGreaterThan(200);
  // After the last subtitle: no words
  const late = await media(a.page, 2.6);
  expect(late.lowWhite).toBeLessThan(20);
  const cues = await a.page.evaluate(() => window.Super9.parseCues('WEBVTT\n\n00:01.000 --> 00:02.500 align:start\nOne\n\n1:00:00.5 --> 1:00:01.000\nTwo {\\an8}'));
  expect(cues).toEqual([{ from: 1, to: 2.5, text: 'One' }, { from: 3600.5, to: 3601, text: 'Two' }]);
  expect(a.errors).toEqual([]);
});

// ---------- 7. Remove silences ----------
test('remove silences: two long quiet parts cut out of a video, the sound parts kept', async ({ browser }) => {
  const a = await open(browser, 'Silences');
  // Sound 0-1 s, quiet 1-3 s, sound 3-4 s, quiet 4-6 s, sound 6-6.5 s
  const video = await clip(a.page, 's9-pauses.webm', 6.6, [[0, 1], [3, 4], [6, 6.6]]);
  const dlg = await ftools(a.page, 'av', 'silence');
  await pickWith(a.page, dlg.locator('[data-s9=pick]'), video);
  await dlg.locator('[data-s9=go]').click();
  await expect(dlg.locator('.ft-state')).toContainText('Done: 2 pauses cut', { timeout: 120000 });
  const m = await media(a.page);
  expect(m.name).toBe('s9-pauses (no pauses).mp4');
  expect(m.sound).toBe(true);
  expect(m.w).toBe(320);
  // 6.6 s, minus two pauses of 2 s with 0.15 s kept on each side: about 3.2 s
  expect(m.dur).toBeGreaterThan(2.7);
  expect(m.dur).toBeLessThan(3.8);
  // With a 3 s minimum, nothing to cut
  await dlg.locator('[data-s9=gap]').selectOption('3');
  await dlg.locator('[data-s9=go]').click();
  await expect(dlg.locator('.ft-state')).toContainText('No pauses longer than 3 seconds were found.');
  // The plan, from loudness numbers
  const plan = await a.page.evaluate(() => {
    const db = new Float32Array(300).fill(-20);
    for (let i = 50; i < 150; i++) db[i] = -70; // 1 s to 3 s quiet
    return window.Super9.keptParts(db, 6, 0.8);
  });
  expect(plan.pauses).toBe(1);
  expect(plan.keep.map(([x, y]) => [Math.round(x * 100) / 100, Math.round(y * 100) / 100])).toEqual([[0, 1.15], [2.85, 6]]);
  expect(a.errors).toEqual([]);
});

// ---------- 8. Voice messages as text ----------
test('voice messages: one without words gets Turn into text; the AI words show under it and are kept', async ({ browser }) => {
  const a = await open(browser, 'Voice text');
  const r = await a.page.evaluate(async () => {
    await loadScript('/voice.js?v=3');
    // A stand-in for the AI: what it heard
    window.Ai = { subtitles: async (blob) => ({ text: `Heard ${blob.size} bytes: see you at five`, cues: [] }) };
    const box = window.Voice.aiBox('vm-test-1', async () => new Blob([new Uint8Array(1234)], { type: 'audio/webm' }));
    document.body.appendChild(box);
    const label = box.textContent;
    box.click();
    for (let i = 0; i < 50 && !document.querySelector('.vm-tx.ai'); i++) await new Promise((x) => setTimeout(x, 50));
    const shown = document.querySelector('.vm-tx.ai p')?.textContent;
    // Drawn again later: the words come from this device's copy, no button
    const again = window.Voice.aiBox('vm-test-1', async () => null);
    return { label, shown, againTag: again.tagName, againText: again.querySelector('p')?.textContent, kept: JSON.parse(localStorage.getItem('omnibeam-vm-ai'))['vm-test-1'] };
  });
  expect(r.label).toBe('Turn into text');
  expect(r.shown).toBe('Heard 1234 bytes: see you at five');
  expect(r.againTag).toBe('DETAILS');
  expect(r.againText).toBe(r.shown);
  expect(r.kept).toBe(r.shown);
  expect(a.errors).toEqual([]);
});

// ---------- Words ----------
test('the new words are in all 19 languages, How to Use has the eight tips everywhere, and What\'s new lists them', async () => {
  const keys = JSON.parse(fs.readFileSync(path.join(__dirname, 'upgrades-1218b.keys.json'), 'utf8'));
  const langs = fs.readdirSync(path.join(ROOT, 'public/lang')).filter((f) => f.endsWith('.js'));
  expect(langs.length).toBe(19);
  for (const f of langs) {
    const pack = require(path.join(ROOT, 'public/lang', f));
    for (const k of keys) {
      expect(pack.strings[k], `${f}: ${k}`).toBeTruthy();
      for (const ph of k.match(/\{\w+\}/g) || []) expect(pack.strings[k], `${f}: ${k}`).toContain(ph);
    }
  }
  // Every word super9.js and voice.js show is translated
  const ar = require(path.join(ROOT, 'public/lang/ar.js')).strings;
  for (const file of ['super9.js', 'voice.js']) {
    const src = fs.readFileSync(path.join(ROOT, 'public', file), 'utf8');
    for (const m of src.matchAll(/\bt\('((?:[^'\\]|\\.)*)'/g)) expect(ar[m[1].replace(/\\'/g, "'")], `${file}: ${m[1]}`).toBeTruthy();
  }
  const info = fs.readFileSync(path.join(ROOT, 'public/parts/info.html'), 'utf8');
  const tips = ['Edit a PDF:', 'PDF table to Excel:', 'Colour old photos:', 'Instagram grid:', 'Picture to SVG:', 'Subtitles on the video:', 'Remove silences:', 'Voice messages as text:'];
  for (const tip of tips) {
    expect(info).toContain(`<span class="em">${tip}</span>`);
    expect(ar[tip], tip).toBeTruthy();
  }
  const codes = langs.map((f) => f.replace('.js', ''));
  for (const code of [...codes, 'en']) {
    const page = fs.readFileSync(path.join(ROOT, 'public/pages', code, 'how-to-use.html'), 'utf8');
    for (const id of ['edit-pdf', 'pdf-to-excel', 'colour-photos', 'instagram-grid', 'picture-to-svg', 'burn-subtitles', 'remove-silences', 'voice-to-text']) {
      expect(page.split(`<details id="${id}">`).length - 1, `${code}: ${id}`).toBe(1);
    }
  }
  const news = fs.readFileSync(path.join(ROOT, 'public/news.js'), 'utf8');
  for (const tip of tips) expect(news).toContain(`how: "${tip}"`);
});
