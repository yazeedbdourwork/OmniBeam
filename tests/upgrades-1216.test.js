// Six File tools of 2026-12-16 (super6.js, panes filled in ftools.js): a photo made an exact size (KB / pixels),
// private parts of a PDF or a photo blacked out for real, a PDF locked or unlocked with a password (qpdf in
// public/qpdf/), screenshots joined into one long picture, contacts files merged without duplicates, and a
// WhatsApp chat export read like in the app.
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
const open = async (browser, name, opts = {}) => { const d = await openDevice(browser, name, opts); devices.push(d); return d; };
const save = (name, b64) => { fs.mkdirSync(RESULTS, { recursive: true }); const f = path.join(RESULTS, name); fs.writeFileSync(f, Buffer.from(b64, 'base64')); return f; };
// A file made in the page, written to disk so a file chooser can pick it
const toB64 = async (blob) => { const b = new Uint8Array(await blob.arrayBuffer()); let s = ''; for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode(...b.subarray(i, i + 0x8000)); return btoa(s); };
const ftools = async (page, cat, tab) => {
  await menu(page, 'btn-ftools');
  const dlg = page.locator('#dlg-ftools');
  await dlg.locator(`[data-cat=${cat}]`).click();
  await dlg.locator(`[data-tab=${tab}]`).click();
  return dlg;
};
// A PDF with two pages of text (pdf-lib)
const makePdf = (page) => page.evaluate(async () => {
  await loadScript('/pdf-lib.js?v=1.17.1');
  const doc = await PDFLib.PDFDocument.create();
  const font = await doc.embedFont(PDFLib.StandardFonts.Helvetica);
  const p1 = doc.addPage([595, 842]);
  p1.drawText('Name: Sam Example', { x: 60, y: 760, size: 18, font });
  p1.drawText('ID number 4471-9023', { x: 60, y: 720, size: 18, font });
  p1.drawText('Public words stay', { x: 60, y: 680, size: 18, font });
  const p2 = doc.addPage([595, 842]);
  p2.drawText('Second page, nothing hidden', { x: 60, y: 760, size: 18, font });
  p2.drawText('Again 4471-9023', { x: 60, y: 720, size: 18, font });
  doc.setAuthor('Sam Example');
  window.testPdf = new File([await doc.save()], 'form.pdf', { type: 'application/pdf' });
  return true;
});
// The text of each page (PDF.js), opened with an optional password
const pdfText = (page, which, password) => page.evaluate(async ([which, password]) => {
  await loadScript('/pdfjs/pdf.min.js?v=3.11.174');
  pdfjsLib.GlobalWorkerOptions.workerSrc = '/pdfjs/pdf.worker.min.js?v=3.11.174';
  try {
    const doc = await pdfjsLib.getDocument({ data: new Uint8Array(await window[which].arrayBuffer()), password }).promise;
    const out = [];
    for (let i = 1; i <= doc.numPages; i++) out.push((await (await doc.getPage(i)).getTextContent()).items.map((x) => x.str).join(' '));
    return { pages: out, author: (await doc.getMetadata()).info.Author || '' };
  } catch (err) { return { error: err.name }; }
}, [which, password]);

// ---------- 1. Photo to an exact size ----------
test('photo to an exact size: under the KB asked for, exact pixels cut from the middle, and from File tools, Photos', async ({ browser }) => {
  test.setTimeout(120000);
  const a = await open(browser, 'Photo Sizer');
  const made = await a.page.evaluate(async () => {
    await window.loadSuper6();
    // A busy 2400 × 1600 photo (noise does not compress), with a red band in the middle
    const c = Object.assign(document.createElement('canvas'), { width: 2400, height: 1600 });
    const g = c.getContext('2d');
    const img = g.createImageData(2400, 1600);
    for (let i = 0; i < img.data.length; i += 4) { const v = (Math.random() * 255) | 0; img.data[i] = v; img.data[i + 1] = (v * 7) & 255; img.data[i + 2] = (v * 13) & 255; img.data[i + 3] = 255; }
    g.putImageData(img, 0, 0);
    g.fillStyle = '#d00';
    g.fillRect(1000, 0, 400, 1600);
    const big = new File([await new Promise((r) => c.toBlob(r, 'image/jpeg', 0.95))], 'IMG_2001.jpg', { type: 'image/jpeg' });
    window.testPhoto = big;
    const dim = async (f) => { const b = await createImageBitmap(f); return [b.width, b.height]; };
    const a50 = await window.Super6.fitKb(big, { kb: 50 });
    const sq = await window.Super6.fitKb(big, { kb: 150, w: 600, h: 600 });
    const wide = await window.Super6.fitKb(big, { w: 800 });
    // The middle of the square is the red band (cut from the middle)
    const b = await createImageBitmap(sq);
    const cc = Object.assign(document.createElement('canvas'), { width: 600, height: 600 });
    cc.getContext('2d').drawImage(b, 0, 0);
    const mid = [...cc.getContext('2d').getImageData(300, 300, 1, 1).data.slice(0, 3)];
    let tooSmall = '';
    try { await window.Super6.fitKb(big, { kb: 5, w: 2000, h: 2000 }); } catch (e) { tooSmall = e.message; }
    return { big: big.size, a50: [a50.size, a50.type, a50.name, ...(await dim(a50))], sq: [sq.size, sq.name, ...(await dim(sq))], mid, wide: [wide.name, ...(await dim(wide))], tooSmall };
  });
  expect(made.big).toBeGreaterThan(1000000);
  expect(made.a50[0]).toBeLessThanOrEqual(50000);
  expect(made.a50[0]).toBeGreaterThan(25000); // as good as it can be, not far under
  expect(made.a50.slice(1, 3)).toEqual(['image/jpeg', 'IMG_2001 50KB.jpg']);
  expect(made.a50[3] / made.a50[4]).toBeCloseTo(1.5, 1);
  expect(made.sq[0]).toBeLessThanOrEqual(150000);
  expect(made.sq.slice(1)).toEqual(['IMG_2001 150KB 600x600.jpg', 600, 600]);
  expect(made.mid[0]).toBeGreaterThan(150);
  expect(made.mid[1]).toBeLessThan(90);
  expect(made.wide).toEqual(['IMG_2001 800x533.jpg', 800, 533]);
  expect(made.tooSmall).toContain('can\'t be made that small');

  // In File tools, Photos
  const file = save('sizer.jpg', await a.page.evaluate(async () => {
    const b = new Uint8Array(await window.testPhoto.arrayBuffer()); let s = ''; for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode(...b.subarray(i, i + 0x8000)); return btoa(s);
  }));
  const dlg = await ftools(a.page, 'img', 'kb');
  await expect(dlg.locator('[data-k=kb-about]')).toContainText('50 KB');
  await expect(dlg.locator('[data-s6=kb]')).toBeDisabled();
  const chooser = a.page.waitForEvent('filechooser');
  await dlg.locator('[data-s6=add-kb]').click();
  await (await chooser).setFiles(file);
  await expect(dlg.locator('[data-list=kb] li')).toHaveCount(1);
  await dlg.locator('#ft-kb').selectOption('other');
  await dlg.locator('#ft-kbn').fill('30');
  await dlg.locator('[data-s6=kb]').click();
  await expect(dlg.locator('.ft-state')).toContainText('Done:');
  await expect(dlg.locator('[data-list=out] li')).toHaveCount(1);
  const out = await a.page.evaluate(() => window.FileTools.results().map((f) => [f.name, f.size]));
  expect(out[0][0]).toBe('sizer 30KB.jpg');
  expect(out[0][1]).toBeLessThanOrEqual(30000);
  expect(a.errors).toEqual([]);
});

// ---------- 2. Black out ----------
test('black out: a word found everywhere and a drawn box are really gone from the PDF, untouched pages keep their text, and photos work too', async ({ browser }) => {
  test.setTimeout(120000);
  const a = await open(browser, 'Black Out');
  await makePdf(a.page);
  const found = await a.page.evaluate(async () => {
    await window.loadSuper6();
    const rd = await window.Super6.redactOpen(window.testPdf);
    window.testRd = rd;
    const n = await window.Super6.redactFind(rd, '4471-9023');
    return { n, pages: rd.n, boxes: Object.fromEntries(Object.entries(rd.boxes).map(([p, l]) => [p, l.length])) };
  });
  expect(found).toEqual({ n: 2, pages: 2, boxes: { 0: 1, 1: 1 } });
  // Only page 1's name: page 2 keeps its other text
  await a.page.evaluate(async () => {
    const rd = window.testRd;
    rd.boxes = { 0: rd.boxes[0].concat([{ x: 0.09, y: 0.07, w: 0.5, h: 0.04 }]) };
    window.testOut = await window.Super6.redactSave(rd);
    // Where the ID number was: black
    const c = await window.Super6.redactCanvas(await window.Super6.redactOpen(window.testOut), 0, 1);
    const b = rd.boxes[0][0];
    window.testPx = [...c.getContext('2d').getImageData(Math.round((b.x + b.w / 2) * c.width), Math.round((b.y + b.h / 2) * c.height), 1, 1).data.slice(0, 3)];
  });
  const txt = await pdfText(a.page, 'testOut');
  expect(txt.pages[0]).toBe(''); // a picture now: nothing to copy, nothing under the boxes
  expect(txt.pages[1]).toContain('Second page, nothing hidden');
  expect(txt.pages[1]).toContain('Again 4471-9023');
  expect(txt.author).toBe('');
  expect(await a.page.evaluate(() => window.testOut.name)).toBe('form (blacked out).pdf');
  expect(Math.max(...await a.page.evaluate(() => window.testPx))).toBeLessThan(40);

  // A photo: PNG in, PNG out, the box black, the rest as it was
  const photo = await a.page.evaluate(async () => {
    const c = Object.assign(document.createElement('canvas'), { width: 400, height: 300 });
    const g = c.getContext('2d');
    g.fillStyle = '#fff';
    g.fillRect(0, 0, 400, 300);
    const f = new File([await new Promise((r) => c.toBlob(r, 'image/png'))], 'card.png', { type: 'image/png' });
    const rd = await window.Super6.redactOpen(f);
    rd.boxes[0] = [{ x: 0.25, y: 0.25, w: 0.5, h: 0.5 }];
    const out = await window.Super6.redactSave(rd);
    const b = await createImageBitmap(out);
    const cc = Object.assign(document.createElement('canvas'), { width: b.width, height: b.height });
    cc.getContext('2d').drawImage(b, 0, 0);
    const px = (x, y) => [...cc.getContext('2d').getImageData(x, y, 1, 1).data.slice(0, 3)];
    return { name: out.name, type: out.type, mid: px(200, 150), edge: px(10, 10) };
  });
  expect(photo).toEqual({ name: 'card (blacked out).png', type: 'image/png', mid: [0, 0, 0], edge: [255, 255, 255] });

  // In File tools, PDF: drag a box, tap it away, drag again, find, save
  const file = save('form.pdf', await a.page.evaluate(async () => {
    const b = new Uint8Array(await window.testPdf.arrayBuffer()); let s = ''; for (const x of b) s += String.fromCharCode(x); return btoa(s);
  }));
  const dlg = await ftools(a.page, 'pdf', 'redact');
  await expect(dlg.locator('[data-s6=redact]')).toBeDisabled();
  const chooser = a.page.waitForEvent('filechooser');
  await dlg.locator('[data-s6=add-rd]').click();
  await (await chooser).setFiles(file);
  const cv = dlg.locator('.ft-rdcanvas');
  await expect(cv).toBeVisible();
  await expect(dlg.locator('.ft-rdpage')).toHaveText('Page 1 of 2');
  await cv.scrollIntoViewIfNeeded();
  const box = await cv.boundingBox();
  const dragBox = async () => {
    await a.page.mouse.move(box.x + box.width * 0.1, box.y + box.height * 0.1);
    await a.page.mouse.down();
    await a.page.mouse.move(box.x + box.width * 0.5, box.y + box.height * 0.2, { steps: 5 });
    await a.page.mouse.up();
  };
  await dragBox();
  await expect(dlg.locator('.ft-rdname')).toContainText('1 boxes');
  await expect(dlg.locator('[data-s6=redact]')).toBeEnabled();
  await a.page.mouse.click(box.x + box.width * 0.3, box.y + box.height * 0.15);
  await expect(dlg.locator('.ft-rdname')).toContainText('0 boxes');
  await dlg.locator('[data-s6=rd-undo]').click();
  await expect(dlg.locator('.ft-rdname')).toContainText('1 boxes');
  await dlg.locator('#ft-rdword').fill('Sam Example');
  await dlg.locator('[data-s6=rd-find]').click();
  await expect(dlg.locator('.ft-state')).toHaveText('Found 1 times. Check each page before you make the copy.');
  await dlg.locator('[data-s6=rd-next]').click();
  await expect(dlg.locator('.ft-rdpage')).toHaveText('Page 2 of 2');
  await dlg.locator('[data-s6=redact]').click();
  await expect(dlg.locator('.ft-state')).toHaveText('Done: what you blacked out is gone from the copy.');
  await expect(dlg.locator('[data-list=out] li')).toHaveCount(1);
  expect(a.errors).toEqual([]);
});

// ---------- 3. Lock or unlock a PDF ----------
test('PDF password: locked with AES-256 so readers ask for it, unlocked with the right password only, and limits taken off', async ({ browser }) => {
  test.setTimeout(120000);
  const a = await open(browser, 'PDF Locker');
  await makePdf(a.page);
  const r = await a.page.evaluate(async () => {
    await window.loadSuper6();
    const S = window.Super6;
    const before = await S.pdfLockState(window.testPdf);
    let short = '';
    try { await S.pdfLock(window.testPdf, 'abc'); } catch (e) { short = e.message; }
    window.testLocked = await S.pdfLock(window.testPdf, 'pass 1234!', { print: false });
    const locked = await S.pdfLockState(window.testLocked);
    let again = '';
    try { await S.pdfLock(window.testLocked, 'other123'); } catch (e) { again = e.message; }
    let wrong = '';
    try { await S.pdfUnlock(window.testLocked, 'nope'); } catch (e) { wrong = e.message; }
    window.testOpen = await S.pdfUnlock(window.testLocked, 'pass 1234!');
    // A PDF that opens without a password but can't be printed (only an owner password)
    const lim = await S.qpdf(new Uint8Array(await window.testPdf.arrayBuffer()), ['/in.pdf', '--encrypt', '--user-password=', '--owner-password=boss', '--bits=256', '--print=none', '--', '/out.pdf']);
    window.testLimits = new File([lim.out], 'limited.pdf', { type: 'application/pdf' });
    const limits = await S.pdfLockState(window.testLimits);
    window.testFree = await S.pdfUnlock(window.testLimits, '');
    return { before, short, names: [window.testLocked.name, window.testOpen.name], locked, again, wrong, after: await S.pdfLockState(window.testOpen), limits, free: await S.pdfLockState(window.testFree) };
  });
  expect(r.before).toBe('none');
  expect(r.short).toBe('Use a password of at least 4 characters.');
  expect(r.names).toEqual(['form (locked).pdf', 'form (locked) (unlocked).pdf']);
  expect(r.locked).toBe('open');
  expect(r.again).toBe('form (locked).pdf already has a password. Unlock it first.');
  expect(r.wrong).toBe('That password is not right. Try again.');
  expect(r.after).toBe('none');
  expect(r.limits).toBe('limits');
  expect(r.free).toBe('none');
  // A PDF reader (PDF.js) asks for it, and opens it with it
  expect((await pdfText(a.page, 'testLocked')).error).toBe('PasswordException');
  expect((await pdfText(a.page, 'testLocked', 'pass 1234!')).pages[0]).toContain('ID number 4471-9023');
  expect((await pdfText(a.page, 'testOpen')).pages[1]).toContain('Second page, nothing hidden');

  // In File tools, PDF: the button waits for two same passwords
  const file = save('lockme.pdf', await a.page.evaluate(async () => {
    const b = new Uint8Array(await window.testPdf.arrayBuffer()); let s = ''; for (const x of b) s += String.fromCharCode(x); return btoa(s);
  }));
  const dlg = await ftools(a.page, 'pdf', 'pdflock');
  let chooser = a.page.waitForEvent('filechooser');
  await dlg.locator('[data-s6=add-pl]').click();
  await (await chooser).setFiles(file);
  await expect(dlg.locator('.ft-plname')).toContainText('No password');
  await expect(dlg.locator('[data-s6=pl-go]')).toHaveText('Lock it');
  await dlg.locator('#ft-plpw').fill('secret99');
  await dlg.locator('#ft-plpw2').fill('secret98');
  await expect(dlg.locator('[data-s6=pl-go]')).toBeDisabled();
  await dlg.locator('#ft-plpw2').fill('secret99');
  await dlg.locator('[data-s6=pl-go]').click();
  await expect(dlg.locator('.ft-state')).toHaveText('Done: the PDF now asks for the password.');
  const lockedB64 = await a.page.evaluate(async () => {
    const f = window.FileTools.results()[0]; const b = new Uint8Array(await f.arrayBuffer()); let s = ''; for (const x of b) s += String.fromCharCode(x); return btoa(s);
  });
  // And back: the locked one asks for its password
  chooser = a.page.waitForEvent('filechooser');
  await dlg.locator('[data-s6=add-pl]').click();
  await (await chooser).setFiles(save('locked.pdf', lockedB64));
  await expect(dlg.locator('.ft-plname')).toContainText('Locked with a password');
  await expect(dlg.locator('[data-s6=pl-go]')).toHaveText('Unlock it');
  await dlg.locator('#ft-plold').fill('wrong');
  await dlg.locator('[data-s6=pl-go]').click();
  await expect(dlg.locator('.ft-state')).toHaveText('That password is not right. Try again.');
  await dlg.locator('#ft-plold').fill('secret99');
  await dlg.locator('[data-s6=pl-go]').click();
  await expect(dlg.locator('.ft-state')).toHaveText('Done: the PDF opens without a password.');
  expect(await a.page.evaluate(() => window.FileTools.results()[0].name)).toBe('locked (unlocked).pdf');
  expect(a.errors).toEqual([]);
});

// ---------- 4. Long screenshot ----------
test('long screenshot: three overlapping screenshots with a fixed top and bottom bar become one long picture, rows in the right place', async ({ browser }) => {
  test.setTimeout(120000);
  const a = await open(browser, 'Long Shot');
  const r = await a.page.evaluate(async () => {
    await window.loadSuper6();
    // A long page: 400 × 1700 of rows of coloured "text", a 60 px top bar and a 50 px bottom bar on the phone
    const page = Object.assign(document.createElement('canvas'), { width: 400, height: 1700 });
    const g = page.getContext('2d');
    g.fillStyle = '#fff';
    g.fillRect(0, 0, 400, 1700);
    let seed = 7;
    const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    for (let y = 10; y < 1690; y += 22) {
      for (let x = 10; x < 390;) {
        const w = 8 + rnd() * 40;
        g.fillStyle = `hsl(${(rnd() * 360) | 0} 60% ${(20 + rnd() * 40) | 0}%)`;
        g.fillRect(x, y, w, 12 + rnd() * 6);
        x += w + 4 + rnd() * 10;
      }
    }
    const shot = async (off, i) => {
      const c = Object.assign(document.createElement('canvas'), { width: 400, height: 800 });
      const s = c.getContext('2d');
      s.drawImage(page, 0, off, 400, 690, 0, 60, 400, 690);
      s.fillStyle = '#123';
      s.fillRect(0, 0, 400, 60);
      s.fillStyle = '#fc0';
      s.fillRect(10, 20, 80, 20);
      s.fillStyle = '#eee';
      s.fillRect(0, 750, 400, 50);
      s.fillStyle = '#555';
      s.fillRect(180, 765, 40, 20);
      return new File([await new Promise((res) => c.toBlob(res, 'image/png'))], `Screenshot ${i}.png`, { type: 'image/png' });
    };
    const files = [await shot(0, 1), await shot(500, 2), await shot(1010, 3)];
    window.testShots = files;
    const out = await window.Super6.stitch(files);
    const b = await createImageBitmap(out.file);
    const c = Object.assign(document.createElement('canvas'), { width: b.width, height: b.height });
    const o = c.getContext('2d');
    o.drawImage(b, 0, 0);
    // Rows of the result against the page (60 px down for the top bar)
    const diff = (y) => {
      const r1 = o.getImageData(0, 60 + y, 400, 1).data, r2 = g.getImageData(0, y, 400, 1).data;
      let d = 0;
      for (let i = 0; i < r1.length; i += 4) d += Math.abs(r1[i] - r2[i]) + Math.abs(r1[i + 1] - r2[i + 1]);
      return d / 400;
    };
    const rows = [5, 300, 700, 1100, 1500, 1690].map(diff);
    const px = (x, y) => [...o.getImageData(x, y, 1, 1).data.slice(0, 3)];
    // Not overlapping at all: put under it, and said
    const blank = Object.assign(document.createElement('canvas'), { width: 400, height: 800 });
    const bg = blank.getContext('2d');
    bg.fillStyle = '#0a0';
    bg.fillRect(0, 0, 400, 800);
    const other = new File([await new Promise((res) => blank.toBlob(res, 'image/png'))], 'other.png', { type: 'image/png' });
    const miss = await window.Super6.stitch([files[0], other]);
    return { size: [b.width, b.height], name: out.file.name, missed: out.missed, bars: out.bars, rows, topBar: px(50, 30), bottom: px(200, b.height - 25), missH: (await createImageBitmap(miss.file)).height, missed2: miss.missed };
  });
  expect(r.name).toBe('Screenshot 1 (long).png');
  expect(r.bars).toEqual({ top: 60, bot: 50 });
  expect(r.missed).toEqual([]);
  expect(r.size).toEqual([400, 60 + 1700 + 50]);
  for (const d of r.rows) expect(d).toBeLessThan(4);
  expect(r.topBar).toEqual([255, 204, 0]);
  expect(r.bottom).toEqual([85, 85, 85]);
  expect(r.missed2).toEqual([2]);
  expect(r.missH).toBe(1600);

  // In File tools, Photos: in order, moved, joined
  const files = [];
  for (let i = 0; i < 3; i++) files.push(save(`shot${i + 1}.png`, await a.page.evaluate(async (i) => { const b = new Uint8Array(await window.testShots[i].arrayBuffer()); let s = ''; for (const x of b) s += String.fromCharCode(x); return btoa(s); }, i)));
  const dlg = await ftools(a.page, 'img', 'stitch');
  const chooser = a.page.waitForEvent('filechooser');
  await dlg.locator('[data-s6=add-st]').click();
  await (await chooser).setFiles(files);
  await expect(dlg.locator('[data-list=st] li')).toHaveCount(3);
  await dlg.locator('[data-list=st] li').nth(2).locator('[data-s6=up]').click();
  await expect(dlg.locator('[data-list=st] li').nth(1)).toContainText('shot3.png');
  await dlg.locator('[data-list=st] li').nth(1).locator('[data-s6=down]').click();
  await dlg.locator('[data-s6=stitch]').click();
  await expect(dlg.locator('.ft-state')).toHaveText('Done: one long picture.');
  await expect(dlg.locator('[data-list=out] li')).toContainText('400 × 1810');
  expect(a.errors).toEqual([]);
});

// ---------- 5. Move contacts ----------
const VCF_IPHONE = [
  'BEGIN:VCARD', 'VERSION:3.0', 'N:Example;Sam;;;', 'FN:Sam Example', 'TEL;type=CELL;type=VOICE;type=pref:+962 79 123 4567', 'EMAIL;type=INTERNET:sam@example.com', 'END:VCARD',
  'BEGIN:VCARD', 'VERSION:3.0', 'N:;Mom;;;', 'FN:Mom', 'item1.TEL;type=pref:+1 (555) 010-2000', 'NOTE:A long note that is folded onto', '  the next line', 'END:VCARD',
  'BEGIN:VCARD', 'VERSION:3.0', 'N:Doe;Jo;;;', 'FN:Jo Doe', 'EMAIL:jo@example.org', 'END:VCARD',
].join('\r\n');
const VCF_ANDROID = [
  'BEGIN:VCARD', 'VERSION:2.1', 'N;CHARSET=UTF-8;ENCODING=QUOTED-PRINTABLE:;=D8=B3=D8=A7=D9=85=D9=8A;;;', 'FN;CHARSET=UTF-8;ENCODING=QUOTED-PRINTABLE:=D8=B3=D8=A7=D9=85=D9=8A', 'TEL;CELL:0791234567', 'TEL;HOME:06-555-1212', 'END:VCARD',
  'BEGIN:VCARD', 'VERSION:2.1', 'N:Doe;Jo;;;', 'EMAIL;HOME:JO@example.org', 'TEL;CELL:+44 7700 900123', 'END:VCARD',
  'BEGIN:VCARD', 'VERSION:2.1', 'FN:Mom', 'TEL;CELL:+20 100 000 0001', 'END:VCARD',
  'BEGIN:VCARD', 'VERSION:2.1', 'END:VCARD',
].join('\r\n');
test('move contacts: iPhone and Android contacts files read (folded lines, quoted-printable), duplicates merged by phone or email, one file out', async ({ browser }) => {
  const a = await open(browser, 'Contacts Mover');
  const r = await a.page.evaluate(async ([ios, android]) => {
    await window.loadSuper6();
    const S = window.Super6;
    const cards = S.parseVcf(ios).concat(S.parseVcf(android));
    const files = [new File([ios], 'iPhone.vcf', { type: 'text/vcard' }), new File([android], 'Android.vcf', { type: 'text/vcard' })];
    window.testVcf = files;
    const merged = await S.contactsFile(files);
    const byName = await S.contactsFile(files, { sameName: true });
    const none = await S.contactsFile(files, { merge: false });
    const text = await merged.file.text();
    const again = S.parseVcf(text);
    return { names: cards.map((c) => c.name), phones: cards.map((c) => c.phones.length), note: cards[1].lines.find((l) => l.startsWith('NOTE')),
      merged: [merged.count, merged.kept, merged.merged, merged.file.name], byName: byName.kept, none: none.kept,
      again: again.map((c) => [c.name, c.phones.length, c.emails.length]), crlf: /\r\n/.test(text) };
  }, [VCF_IPHONE, VCF_ANDROID]);
  expect(r.names).toEqual(['Sam Example', 'Mom', 'Jo Doe', 'سامي', 'Jo Doe', 'Mom']);
  expect(r.phones).toEqual([1, 1, 0, 2, 1, 1]);
  expect(r.note).toBe('NOTE:A long note that is folded onto the next line');
  // Sam = سامي (same number written two ways), Jo twice (same email): 6 -> 4; same name also joins the two Moms: 3
  expect(r.merged).toEqual([6, 4, 2, 'Contacts (4).vcf']);
  expect(r.byName).toBe(3);
  expect(r.none).toBe(6);
  expect(r.crlf).toBe(true);
  // The merged ones have all their numbers and emails
  expect(r.again).toEqual(expect.arrayContaining([['Sam Example', 2, 1], ['Jo Doe', 1, 1]]));

  // In File tools, Files
  const files = [save('iPhone.vcf', Buffer.from(VCF_IPHONE).toString('base64')), save('Android.vcf', Buffer.from(VCF_ANDROID).toString('base64'))];
  const dlg = await ftools(a.page, 'file', 'contacts');
  await expect(dlg.locator('[data-s6=contacts]')).toBeDisabled();
  const chooser = a.page.waitForEvent('filechooser');
  await dlg.locator('[data-s6=add-ct]').click();
  await (await chooser).setFiles(files);
  await expect(dlg.locator('.ft-ctsum')).toHaveText('6 contacts, 2 of them duplicates');
  await dlg.locator('#ft-ctname').check();
  await expect(dlg.locator('.ft-ctsum')).toHaveText('6 contacts, 3 of them duplicates');
  await dlg.locator('[data-s6=contacts]').click();
  await expect(dlg.locator('.ft-state')).toHaveText('Done: 3 contacts, 3 duplicates merged.');
  await expect(dlg.locator('[data-list=out] li')).toContainText('Contacts (3).vcf');
  expect(a.errors).toEqual([]);
});

// ---------- 6. WhatsApp chat viewer ----------
const CHAT_IOS = [
  '[12/03/2025, 21:15:03] Sam: ‎Messages and calls are end-to-end encrypted.',
  '[12/03/2025, 21:15:03] Sam: Hi! Here is the photo',
  '[12/03/2025, 21:16:10] Sam: ‎<attached: 00000012-PHOTO-2025-03-12-21-16-10.jpg>',
  '[12/03/2025, 21:17:00] Lee Park: Thanks, got it',
  'and a second line',
  '[13/03/2025, 08:01:00] Lee Park: Good morning 🌞',
  '[13/03/2025, 08:02:00] Sam: ‎image omitted',
].join('\n');
const CHAT_ANDROID = [
  '١٢/٣١/٢٤, ٩:١٥ م - Ali: مرحبا',
  '12/31/24, 9:16 PM - Ali: IMG-20241231-WA0001.jpg (file attached)',
  '12/31/24, 9:17 PM - You joined using this group\'s invite link',
  '12/31/24, 9:18 PM - Noor: PTT-20241231-WA0002.opus (file attached)',
].join('\n');
test('WhatsApp chat viewer: an exported chat (.zip with a photo) read as bubbles, me found from the name, photos shown, search, iPhone and Android formats', async ({ browser }) => {
  test.setTimeout(120000);
  const a = await open(browser, 'Chat Reader');
  const r = await a.page.evaluate(async ([ios, android]) => {
    await window.loadSuper6();
    const S = window.Super6;
    const and = S.parseChat(android, ['img-20241231-wa0001.jpg', 'ptt-20241231-wa0002.opus']);
    // The ZIP WhatsApp makes: _chat.txt and the photo
    await loadMore();
    const c = Object.assign(document.createElement('canvas'), { width: 120, height: 80 });
    c.getContext('2d').fillStyle = '#09f';
    c.getContext('2d').fillRect(0, 0, 120, 80);
    const jpg = await new Promise((res) => c.toBlob(res, 'image/jpeg'));
    const zip = await window.More.makeZip([{ name: '_chat.txt', blob: new Blob([ios]) }, { name: '00000012-PHOTO-2025-03-12-21-16-10.jpg', blob: jpg }]);
    window.testChat = new File([zip], 'WhatsApp Chat - Lee Park.zip', { type: 'application/zip' });
    const chat = await S.openChat(window.testChat);
    return {
      and: and.map((m) => [m.date, m.time, m.who, m.text, m.media || '']),
      title: chat.title, n: chat.msgs.length, people: S.chatPeople(chat.msgs),
      photo: chat.msgs[2].media, two: chat.msgs[3].text,
    };
  }, [CHAT_IOS, CHAT_ANDROID]);
  expect(r.and).toEqual([
    ['12/31/24', '9:15 م', 'Ali', 'مرحبا', ''],
    ['12/31/24', '9:16 PM', 'Ali', '', 'IMG-20241231-WA0001.jpg'],
    ['12/31/24', '9:17 PM', '', 'You joined using this group\'s invite link', ''],
    ['12/31/24', '9:18 PM', 'Noor', '', 'PTT-20241231-WA0002.opus'],
  ]);
  expect(r.title).toBe('Lee Park');
  expect(r.n).toBe(6);
  expect(r.people).toEqual(['Sam', 'Lee Park']);
  expect(r.photo).toBe('00000012-PHOTO-2025-03-12-21-16-10.jpg');
  expect(r.two).toBe('Thanks, got it\nand a second line');

  // From File tools, Files
  const file = save('WhatsApp Chat - Lee Park.zip', await a.page.evaluate(async () => {
    const b = new Uint8Array(await window.testChat.arrayBuffer()); let s = ''; for (const x of b) s += String.fromCharCode(x); return btoa(s);
  }));
  const dlg = await ftools(a.page, 'file', 'wachat');
  await expect(dlg.locator('[data-k=wa-about]')).toContainText('exported from WhatsApp');
  const chooser = a.page.waitForEvent('filechooser');
  await dlg.locator('[data-s6=add-wa]').click();
  await (await chooser).setFiles(file);
  const wa = a.page.locator('#dlg-wachat');
  await expect(wa).toBeVisible();
  await expect(wa.locator('#wa-title')).toHaveText('Lee Park');
  // Lee Park is the other person (in the file's name): Sam is me, on the right
  await expect(wa.locator('#wa-me')).toHaveValue('Sam');
  await expect(wa.locator('.wa-msg')).toHaveCount(6);
  await expect(wa.locator('.wa-msg.me')).toHaveCount(4);
  await expect(wa.locator('.wa-day')).toHaveCount(2);
  await expect.poll(() => wa.locator('.wa-msg img').evaluate((el) => el.naturalWidth)).toBe(120);
  await wa.locator('#wa-find').fill('morning');
  await expect(wa.locator('.wa-msg')).toHaveCount(1);
  await expect(wa.locator('.wa-msg mark')).toHaveText('morning');
  await expect(wa.locator('.wa-count')).toHaveText('1 found');
  await wa.locator('#wa-find').fill('');
  await wa.locator('#wa-me').selectOption('Lee Park');
  await expect(wa.locator('.wa-msg.me')).toHaveCount(2);
  await wa.locator('[data-wa=close]').click();
  await expect(wa).toBeHidden();
  expect(a.errors).toEqual([]);
});

test("the new words are in all 20 languages, How to Use has the new entries, What's new lists them, and qpdf is shipped as it is", async ({ request }) => {
  const keys = JSON.parse(fs.readFileSync(path.join(__dirname, 'upgrades-1216.keys.json'), 'utf8'));
  const langs = fs.readdirSync(path.join(ROOT, 'public/lang')).filter((f) => f.endsWith('.js'));
  expect(langs.length).toBe(19);
  for (const f of langs) {
    const pack = require(path.join(ROOT, 'public/lang', f));
    for (const k of keys) {
      expect(pack.strings[k], `${f}: ${k}`).toBeTruthy();
      for (const ph of k.match(/\{\w+\}/g) || []) expect(pack.strings[k], `${f}: ${k}`).toContain(ph);
    }
  }
  // Every word super6.js shows is in the list
  const src = fs.readFileSync(path.join(ROOT, 'public/super6.js'), 'utf8');
  for (const m of src.matchAll(/\bt\('((?:\\'|[^'])+)'/g)) {
    const k = m[1].replace(/\\'/g, '\'');
    const pack = require(path.join(ROOT, 'public/lang/ar.js'));
    expect(pack.strings[k], k).toBeTruthy();
  }
  const ids = ['photo-exact-size', 'long-screenshot', 'black-out', 'pdf-password', 'move-contacts', 'whatsapp-chat-viewer'];
  for (const code of ['', '/ar', '/ja', '/fa', '/pl', '/zh']) {
    const html = await (await request.get(`${code}/how-to-use`)).text();
    for (const id of ids) expect(html, `${code} ${id}`).toContain(`id="${id}"`);
  }
  const info = fs.readFileSync(path.join(ROOT, 'public/parts/info.html'), 'utf8');
  for (const k of ['Photo to an exact size:', 'Black out private parts:', 'Lock or unlock a PDF:', 'Long screenshot:', 'Move contacts:', 'WhatsApp chat viewer:']) expect(info).toContain(`<span class="em">${k}</span>`);
  const news = fs.readFileSync(path.join(ROOT, 'public/news.js'), 'utf8');
  expect(news).toContain('Put a password on a PDF, or take one off.');
  expect((fs.readFileSync(path.join(ROOT, 'public/app.js'), 'utf8').match(/const NEWS_ID = '([\w-]+)'/) || [])[1] >= '2026-12-16').toBe(true); // a later NEWS_ID is fine (dates compare as text)
  // qpdf: its own global name, and not minified or rewritten for old browsers
  const q = fs.readFileSync(path.join(ROOT, 'public/qpdf/qpdf.js'), 'utf8');
  expect(q).toContain('var OmniQpdf = ');
  expect(q).not.toMatch(/\bvar Module\b/);
  expect(fs.readFileSync(path.join(ROOT, 'tools/minify.js'), 'utf8')).toContain('qpdf\\/');
  const wasm = await request.get('/qpdf/qpdf.wasm?v=12.2.0');
  expect(wasm.status()).toBe(200);
  expect(wasm.headers()['content-type']).toContain('application/wasm');
});
