// 2027-01-01: seven File tools people look for most on free tool sites (super18.js): Meme maker, Signature maker,
// Images from a PDF, Photo info (and Remove all the info), Barcode maker, Voice recorder, Word counter. And their
// words in all 20 languages, How to Use, What's new and their search pages.
const fs = require('fs');
const path = require('path');
const { test, expect } = require('@playwright/test');
const { openDevice, menu } = require('./helpers');

const ROOT = path.join(__dirname, '..');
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
async function tool(page, cat, tab) {
  await menu(page, 'btn-ftools');
  const dlg = page.locator('#dlg-ftools');
  await dlg.locator(`[data-cat=${cat}]`).click();
  await dlg.locator(`[data-tab=${tab}]`).click();
  const pane = dlg.locator(`[data-pane=${tab}]`);
  await expect(pane.locator('[data-s18]').first()).toBeVisible({ timeout: 20000 });
  return { dlg, pane };
}

// A small TIFF (EXIF) block, little endian: IFD0 (Make, Model, Exif and GPS pointers), the Exif IFD and the GPS IFD
function exifTiff() {
  const ifds = [
    [[0x010f, 2, 'Pixel'], [0x0110, 2, 'Pixel 9 Pro'], [0x8769, 4, 'EXIF'], [0x8825, 4, 'GPS']],
    [[0x829a, 5, [[1, 250]]], [0x829d, 5, [[18, 10]]], [0x8827, 3, 100], [0x9003, 2, '2026:12:31 21:45:10'], [0x920a, 5, [[69, 10]]], [0xa434, 2, 'Main camera']],
    [[1, 2, 'N'], [2, 5, [[31, 1], [57, 1], [0, 1]]], [3, 2, 'E'], [4, 5, [[35, 1], [55, 1], [48, 1]]]],
  ];
  const size = (ifd) => 2 + ifd.length * 12 + 4;
  const starts = [8];
  starts.push(starts[0] + size(ifds[0]));
  starts.push(starts[1] + size(ifds[1]));
  let extra = starts[2] + size(ifds[2]);
  const head = Buffer.alloc(extra);
  const tail = [];
  head.write('II', 0, 'latin1'); head.writeUInt16LE(42, 2); head.writeUInt32LE(8, 4);
  ifds.forEach((ifd, n) => {
    let o = starts[n];
    head.writeUInt16LE(ifd.length, o); o += 2;
    for (const [tag, type, v] of ifd) {
      head.writeUInt16LE(tag, o); head.writeUInt16LE(type, o + 2);
      if (v === 'EXIF' || v === 'GPS') { head.writeUInt32LE(1, o + 4); head.writeUInt32LE(starts[v === 'EXIF' ? 1 : 2], o + 8); } else if (type === 2) {
        const b = Buffer.from(v + '\0', 'latin1');
        head.writeUInt32LE(b.length, o + 4);
        if (b.length <= 4) b.copy(head, o + 8); else { head.writeUInt32LE(extra, o + 8); tail.push(b); extra += b.length; }
      } else if (type === 3) { head.writeUInt32LE(1, o + 4); head.writeUInt16LE(v, o + 8); } else if (type === 5) {
        const b = Buffer.alloc(v.length * 8);
        v.forEach(([a, d], i) => { b.writeUInt32LE(a, i * 8); b.writeUInt32LE(d, i * 8 + 4); });
        head.writeUInt32LE(v.length, o + 4); head.writeUInt32LE(extra, o + 8); tail.push(b); extra += b.length;
      }
      o += 12;
    }
    head.writeUInt32LE(0, o);
  });
  return Buffer.concat([head, ...tail]);
}

test('meme maker and signature maker: pictures with words, a see-through signature', async ({ browser }) => {
  const a = await open(browser, 'Meme Laptop');
  const { dlg, pane } = await tool(a.page, 'img', 'meme');
  await expect(pane.locator('[data-s18=go]')).toBeDisabled();
  // A plain photo, made in the page
  const jpg = await a.page.evaluate(async () => {
    const c = Object.assign(document.createElement('canvas'), { width: 800, height: 600 });
    const g = c.getContext('2d'); g.fillStyle = '#3a6'; g.fillRect(0, 0, 800, 600);
    const b = await new Promise((r) => c.toBlob(r, 'image/jpeg', 0.9));
    return [...new Uint8Array(await b.arrayBuffer())];
  });
  const chooser = a.page.waitForEvent('filechooser');
  await pane.locator('[data-s18=pick]').click();
  await (await chooser).setFiles({ name: 'cat.jpg', mimeType: 'image/jpeg', buffer: Buffer.from(jpg) });
  await pane.locator('[data-p=top]').fill('when the file');
  await pane.locator('[data-p=bottom]').fill('is sent in one second');
  await expect(pane.locator('.s18-stage')).toBeVisible();
  await pane.locator('[data-s18=go]').click();
  await expect(dlg.locator('text=cat meme.jpg').first()).toBeVisible({ timeout: 20000 });
  // White letters with a black edge at the top; the middle stays the photo; the caption look adds a white bar
  const px = await a.page.evaluate(() => {
    const src = Object.assign(document.createElement('canvas'), { width: 800, height: 600 });
    const g0 = src.getContext('2d'); g0.fillStyle = '#3a6'; g0.fillRect(0, 0, 800, 600);
    const c = window.Super18.drawMeme(src, { top: 'HELLO', bottom: 'مرحبا', size: 0.12 });
    const g = c.getContext('2d');
    const top = g.getImageData(0, 0, 800, 130).data;
    let white = 0, black = 0;
    for (let i = 0; i < top.length; i += 4) { if (top[i] > 240 && top[i + 1] > 240) white++; if (top[i] < 20 && top[i + 1] < 20) black++; }
    const mid = g.getImageData(400, 300, 1, 1).data;
    const cap = window.Super18.drawMeme(src, { top: 'Me explaining', look: 'caption' });
    return { white, black, mid: [...mid].slice(0, 3), capH: cap.height, capTop: [...cap.getContext('2d').getImageData(5, 5, 1, 1).data].slice(0, 3) };
  });
  expect(px.white).toBeGreaterThan(500);
  expect(px.black).toBeGreaterThan(300);
  expect(px.mid).toEqual([51, 170, 102]);
  expect(px.capH).toBeGreaterThan(600);
  expect(px.capTop).toEqual([255, 255, 255]);

  // Signature maker: draw, then type
  await dlg.locator('[data-cat=pdf]').click();
  await dlg.locator('[data-tab=sig]').click();
  const sig = dlg.locator('[data-pane=sig]');
  await expect(sig.locator('.s18-pad')).toBeVisible({ timeout: 20000 });
  await expect(sig.locator('[data-s18=go]')).toBeDisabled();
  await sig.locator('.s18-pad').scrollIntoViewIfNeeded();
  const box = await sig.locator('.s18-pad').boundingBox();
  await a.page.mouse.move(box.x + 40, box.y + 120);
  await a.page.mouse.down();
  for (let i = 1; i <= 20; i++) await a.page.mouse.move(box.x + 40 + i * 12, box.y + 120 + Math.sin(i / 2) * 40);
  await a.page.mouse.up();
  await sig.locator('[data-s18=go]').click();
  await expect(dlg.locator('text=signature.png').first()).toBeVisible({ timeout: 20000 });
  const made = await a.page.evaluate(async () => {
    const c = window.Super18.panes.sig.make();
    const g = c.getContext('2d');
    const d = g.getImageData(0, 0, c.width, c.height).data;
    let clear = 0, ink = 0;
    for (let i = 3; i < d.length; i += 4) { if (d[i] === 0) clear++; else if (d[i] > 200) ink++; }
    // Cut to the signature: about 240 px wide on screen, at 3x
    return { w: c.width, h: c.height, clear: clear / (d.length / 4), ink, typed: !!window.Super18.trimmed(window.Super18.typedSignature('Sara Haddad', 0)) };
  });
  expect(made.w).toBeGreaterThan(600);
  expect(made.w).toBeLessThan(900);
  expect(made.clear).toBeGreaterThan(0.5);
  expect(made.ink).toBeGreaterThan(1000);
  expect(made.typed).toBe(true);
  await sig.locator('[data-p=mode]').selectOption('type');
  await sig.locator('[data-p=name]').fill('Sara Haddad');
  await expect(sig.locator('[data-s18=go]')).toBeEnabled();
  expect(a.errors).toEqual([]);
});

test('images from a PDF: each picture in its own size, repeats once; photo info and Remove all the info', async ({ browser }) => {
  const a = await open(browser, 'Pdf Laptop');
  // A PDF with a photo (JPEG, twice) and a see-through PNG, made with pdf-lib in the page
  const pdf = await a.page.evaluate(async () => {
    await loadScript('/pdf-lib.js?v=1.17.1');
    const { PDFDocument } = window.PDFLib;
    const pic = async (w, h, type, col) => {
      const c = Object.assign(document.createElement('canvas'), { width: w, height: h });
      const g = c.getContext('2d'); g.fillStyle = col; g.fillRect(0, 0, w, h / (type === 'image/png' ? 2 : 1));
      if (type !== 'image/png') { g.fillStyle = '#fff'; g.fillRect(10, 10, w / 3, h / 3); }
      return new Uint8Array(await (await new Promise((r) => c.toBlob(r, type, 0.9))).arrayBuffer());
    };
    const doc = await PDFDocument.create();
    const jpg = await doc.embedJpg(await pic(640, 480, 'image/jpeg', '#c33'));
    const png = await doc.embedPng(await pic(300, 200, 'image/png', '#36c'));
    const p1 = doc.addPage([600, 800]);
    p1.drawImage(jpg, { x: 50, y: 400, width: 320, height: 240 });
    p1.drawImage(png, { x: 50, y: 100, width: 150, height: 100 });
    const p2 = doc.addPage([600, 800]);
    p2.drawImage(jpg, { x: 50, y: 400, width: 160, height: 120 });
    p2.drawText('Only words here', { x: 50, y: 50, size: 20 });
    return [...await doc.save()];
  });
  const { dlg, pane } = await tool(a.page, 'pdf', 'pdfimg');
  const chooser = a.page.waitForEvent('filechooser');
  await pane.locator('[data-s18=pick]').click();
  await (await chooser).setFiles({ name: 'brochure.pdf', mimeType: 'application/pdf', buffer: Buffer.from(pdf) });
  await pane.locator('[data-s18=go]').click();
  await expect(dlg.locator('text=brochure p1-1.jpg').first()).toBeVisible({ timeout: 30000 });
  await expect(dlg.locator('text=brochure p1-2.png').first()).toBeVisible();
  await expect(dlg.locator('text=640 × 480').first()).toBeVisible();
  await expect(dlg.locator('text=brochure p2-1')).toHaveCount(0);
  const names = await a.page.evaluate(() => window.FileTools.results().map((f) => f.name));
  expect(names).toEqual(['brochure p1-1.jpg', 'brochure p1-2.png']);

  // Photo info: a JPEG with EXIF (camera, exposure, date, GPS)
  const tiff = exifTiff();
  const photo = await a.page.evaluate(async (tiffBytes) => {
    const c = Object.assign(document.createElement('canvas'), { width: 400, height: 300 });
    const g = c.getContext('2d'); g.fillStyle = '#888'; g.fillRect(0, 0, 400, 300);
    const j = new Uint8Array(await (await new Promise((r) => c.toBlob(r, 'image/jpeg', 0.9))).arrayBuffer());
    const t = new Uint8Array(tiffBytes);
    const app1 = new Uint8Array(4 + 6 + t.length);
    app1.set([0xff, 0xe1, (app1.length - 2) >> 8, (app1.length - 2) & 255]);
    app1.set([0x45, 0x78, 0x69, 0x66, 0, 0], 4);
    app1.set(t, 10);
    const out = new Uint8Array(j.length + app1.length);
    out.set(j.subarray(0, 2)); out.set(app1, 2); out.set(j.subarray(2), 2 + app1.length);
    return [...out];
  }, [...tiff]);
  await dlg.locator('[data-cat=img]').click();
  await dlg.locator('[data-tab=exif]').click();
  const ex = dlg.locator('[data-pane=exif]');
  await expect(ex.locator('[data-s18=pick]')).toBeVisible({ timeout: 20000 });
  const c2 = a.page.waitForEvent('filechooser');
  await ex.locator('[data-s18=pick]').click();
  await (await c2).setFiles({ name: 'holiday.jpg', mimeType: 'image/jpeg', buffer: Buffer.from(photo) });
  const table = ex.locator('.s18-info');
  await expect(table).toContainText('Pixel 9 Pro');
  await expect(table).toContainText('1/250 s · f/1.8 · ISO 100 · 6.9 mm');
  await expect(table).toContainText('Main camera');
  await expect(table).toContainText('31.95000, 35.93000');
  await expect(table).toContainText('400 × 300');
  await expect(table.locator('a[href*="openstreetmap.org"]')).toHaveCount(1);
  await ex.locator('[data-s18=go]').click();
  await expect(dlg.locator('text=holiday no info.jpg').first()).toBeVisible({ timeout: 20000 });
  const clean = await a.page.evaluate(async () => {
    const f = window.FileTools.results()[0];
    const u8 = new Uint8Array(await f.arrayBuffer());
    const bmp = await createImageBitmap(f);
    return { exif: window.Super18.readExif(u8), w: bmp.width, size: f.size };
  });
  expect(clean.exif).toBe(null);
  expect(clean.w).toBe(400);
  expect(clean.size).toBe(photo.length - tiff.length - 10);
  expect(a.errors).toEqual([]);
});

test('barcode maker: Code 128, EAN-13 with its check number, UPC-A; a scanner reads them back', async ({ browser }) => {
  const a = await open(browser, 'Bar Laptop');
  // Every Code 128 pattern is 11 modules wide (the stop is 13)
  const sums = await a.page.evaluate(async () => {
    await loadScript('/super18.js?v=1');
    return window.Super18.C128.map((p) => [...p].reduce((n, c) => n + Number(c), 0));
  });
  expect(sums.length).toBe(107);
  expect(sums.slice(0, 106).every((n) => n === 11)).toBe(true);
  expect(sums[106]).toBe(13);
  const checks = await a.page.evaluate(() => [window.Super18.eanCheck('590123412345'), window.Super18.eanCheck('03600029145'), window.Super18.barcode('ean13', '5901234123457').text,
    window.Super18.code128Values('RI476394652CH').length, window.Super18.code128Values('12345678').slice(0, 5)]);
  expect(checks[0]).toBe('7');
  expect(checks[1]).toBe('2');
  expect(checks[2]).toBe('5901234123457');
  expect(checks[4]).toEqual([105, 12, 34, 56, 78]);
  const bad = await a.page.evaluate(() => { try { window.Super18.barcode('ean13', '5901234123458'); return ''; } catch (e) { return e.message; } });
  expect(bad).toContain('should be 7');

  const { dlg, pane } = await tool(a.page, 'file', 'barcode');
  await pane.locator('[data-p=list]').fill('OMNI-2027-0001\nHello 123');
  await pane.locator('[data-p=svg]').check();
  await pane.locator('[data-s18=go]').click();
  await expect(dlg.locator('text=OMNI-2027-0001.png').first()).toBeVisible({ timeout: 20000 });
  await expect(dlg.locator('text=Hello-123.svg').first()).toBeVisible();
  await pane.locator('[data-p=kind]').selectOption('ean13');
  await pane.locator('[data-p=list]').fill('590123412345');
  await pane.locator('[data-s18=go]').click();
  await expect(dlg.locator('text=5901234123457.png').first()).toBeVisible({ timeout: 20000 });
  await pane.locator('[data-p=list]').fill('12345');
  await expect(pane.locator('[data-k=err]')).toContainText('EAN-13 needs 13 numbers');
  // zxing (the Barcode scanner's reader) reads what was made
  const read = await a.page.evaluate(async () => {
    await loadScript('/zx/zxing_reader.js?v=3.1.9');
    await window.ZXingWASM.prepareZXingModule({ overrides: { locateFile: (p, prefix) => (p.endsWith('.wasm') ? '/zx/zxing_reader.wasm?v=3.1.9' : prefix + p) }, fireImmediately: true });
    const out = [];
    for (const [kind, text] of [['code128', 'OMNI-2027-0001'], ['code128', 'abc 12345678 x'], ['ean13', '590123412345'], ['upca', '03600029145'], ['ean8', '9638507']]) {
      const c = window.Super18.barcodeCanvas(window.Super18.barcode(kind, text));
      const blob = await new Promise((r) => c.toBlob(r, 'image/png'));
      const got = await window.ZXingWASM.readBarcodes(blob, { tryHarder: true });
      out.push(got.map((g) => `${g.format}:${g.text}`).join('|'));
    }
    return out;
  });
  expect(read[0]).toBe('Code128:OMNI-2027-0001');
  expect(read[1]).toBe('Code128:abc 12345678 x');
  expect(read[2]).toBe('EAN13:5901234123457');
  expect(read[3]).toMatch(/UPCA:036000291452|EAN13:0036000291452/);
  expect(read[4]).toBe('EAN8:96385074');
  expect(a.errors).toEqual([]);
});

test('voice recorder: record, pause, save as MP3 and WAV; word counter counts and changes case', async ({ browser }) => {
  const a = await open(browser, 'Rec Laptop');
  const { dlg, pane } = await tool(a.page, 'av', 'rec');
  await pane.locator('[data-s18=start]').click();
  await expect(pane.locator('[data-s18=pause]')).toBeVisible({ timeout: 10000 });
  await a.page.waitForTimeout(1300);
  await pane.locator('[data-s18=pause]').click();
  await expect(pane.locator('[data-s18=pause]')).toHaveText('Go on');
  await pane.locator('[data-s18=pause]').click();
  await a.page.waitForTimeout(900);
  await pane.locator('[data-s18=stop]').click();
  await expect(dlg.locator('text=/Recording .*\\.mp3/').first()).toBeVisible({ timeout: 30000 });
  const mp3 = await a.page.evaluate(async () => {
    const f = window.FileTools.results()[0];
    const ctx = new AudioContext();
    const buf = await ctx.decodeAudioData(await f.arrayBuffer());
    const wav = await window.Super18.saveRecording(new Blob([await f.arrayBuffer()], { type: 'audio/mpeg' }), 'wav', 'x');
    return { type: f.type, dur: buf.duration, wav: wav.name, wavType: wav.type, head: new TextDecoder().decode(new Uint8Array(await wav.slice(0, 4).arrayBuffer())) };
  });
  expect(mp3.type).toBe('audio/mpeg');
  expect(mp3.dur).toBeGreaterThan(1.2);
  expect(mp3.wav).toBe('x.wav');
  expect(mp3.head).toBe('RIFF');

  await dlg.locator('[data-cat=file]').click();
  await dlg.locator('[data-tab=words]').click();
  const w = dlg.locator('[data-pane=words]');
  await expect(w.locator('[data-p=text]')).toBeVisible({ timeout: 20000 });
  await w.locator('[data-p=text]').fill('Hello world. This is OmniBeam!\n\nSecond paragraph here, with the world again.');
  await expect(w.locator('[data-c=words]')).toHaveText('12');
  await expect(w.locator('[data-c=sentences]')).toHaveText('3');
  await expect(w.locator('[data-c=paragraphs]')).toHaveText('2');
  await expect(w.locator('[data-k=top]')).toContainText('world (2)');
  await w.locator('[data-s18=title]').click();
  await expect(w.locator('[data-p=text]')).toHaveValue('Hello World. This Is Omnibeam!\n\nSecond Paragraph Here, With The World Again.');
  await w.locator('[data-s18=sentence]').click();
  await expect(w.locator('[data-p=text]')).toHaveValue('Hello world. This is omnibeam!\n\nSecond paragraph here, with the world again.');
  const more = await a.page.evaluate(() => {
    const S = window.Super18;
    return { ja: S.countText('私は猫が好きです。').words, ar: S.countText('مرحبا بالعالم. كيف حالك؟').sentences, dedupe: S.CASES.dedupe('a\nb\na\n\nc\nb'), sort: S.CASES.sort('b10\na\nb2') };
  });
  expect(more.ja).toBeGreaterThan(2);
  expect(more.ar).toBe(2);
  expect(more.dedupe).toBe('a\nb\n\nc');
  expect(more.sort).toBe('a\nb2\nb10');
  await w.locator('[data-s18=go]').click();
  await expect(dlg.locator('text=Hello world. This is omnibeam!.txt').first()).toBeVisible({ timeout: 10000 });
  expect(a.errors).toEqual([]);
});

test('the new tools in 20 languages, How to Use, What\'s new, search pages', async () => {
  const keys = JSON.parse(fs.readFileSync(path.join(__dirname, 'upgrades-0101.keys.json'), 'utf8'));
  for (const code of ['ar', 'bn', 'de', 'es', 'fa', 'fr', 'hi', 'id', 'it', 'ja', 'ko', 'pl', 'pt', 'ru', 'th', 'tr', 'ur', 'vi', 'zh']) {
    const pack = fs.readFileSync(path.join(ROOT, 'public/lang', `${code}.js`), 'utf8');
    for (const k of keys) expect(pack, `${code}: ${k}`).toContain(JSON.stringify(k) + ':');
  }
  const info = fs.readFileSync(path.join(ROOT, 'public/parts/info.html'), 'utf8');
  const tips = ['Meme maker:', 'Signature maker:', 'Images from a PDF:', 'Photo info:', 'Barcode maker:', 'Voice recorder:', 'Word counter:'];
  for (const tip of tips) expect(info).toContain(tip);
  for (const code of ['en', 'ar', 'bn', 'de', 'es', 'fa', 'fr', 'hi', 'id', 'it', 'ja', 'ko', 'pl', 'pt', 'ru', 'th', 'tr', 'ur', 'vi', 'zh']) {
    const page = fs.readFileSync(path.join(ROOT, 'public/pages', code, 'how-to-use.html'), 'utf8');
    for (const id of ['meme-maker', 'signature-maker', 'pdf-images', 'photo-info', 'barcode-maker', 'voice-recorder', 'word-counter']) expect(page, `${code} ${id}`).toContain(`<details id="${id}">`);
    for (const slug of ['meme-generator', 'signature-generator', 'extract-images-from-pdf', 'exif-viewer', 'barcode-generator', 'voice-recorder', 'word-counter', 'password-generator', 'invoice-generator', 'resume-builder', 'video-converter', 'favicon-generator']) {
      expect(fs.existsSync(path.join(ROOT, 'public/pages', code, `${slug}.html`)), `${code}/${slug}`).toBe(true);
    }
  }
  const news = fs.readFileSync(path.join(ROOT, 'public/news.js'), 'utf8');
  expect(news).toContain('how: "Meme maker:"');
});
