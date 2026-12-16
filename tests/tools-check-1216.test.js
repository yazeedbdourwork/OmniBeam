// 2026-12-16 "passport photo not working well, check all the tools": every File tool was tried with real photos,
// PDFs, phone videos and sounds. Fixed and upgraded here: the passport photo (head size from the face model's own
// box and five points, eyes levelled, people cut out with a person model, notes about turned / small / cut-off
// photos), Remove the background for photos of people, Photo to an exact size with big phone photos, Long
// screenshot when the clock or battery changed between screenshots, PDF to text on scanned PDFs (reads the
// words), Photo collage keeping heads in, and Photos to a video picking a tall video for upright photos.
const fs = require('fs');
const path = require('path');
const { test, expect } = require('@playwright/test');
const { openDevice } = require('./helpers');

const ROOT = path.join(__dirname, '..');
const PORTRAIT = fs.readFileSync(path.join(__dirname, 'fixtures', 'portrait.jpg')).toString('base64');
let devices = [];
test.afterEach(async () => {
  for (const d of devices) await d.close();
  devices = [];
});
const open = async (browser, name) => { const d = await openDevice(browser, name); devices.push(d); return d; };
const tools = (page, tab) => page.evaluate(async (tab) => { await loadFileTools(); FileTools.open(null, tab); await FileTools.s6(tab); }, tab);

test('passport photo from a real, tilted portrait: the eyes levelled, the head the right size, the background plain', async ({ browser }) => {
  test.setTimeout(180000);
  const a = await open(browser, 'Test Passport Real');
  await tools(a.page, 'passport');
  const r = await a.page.evaluate(async (b64) => {
    const f = new File([Uint8Array.from(atob(b64), (c) => c.charCodeAt(0))], 'me.jpg', { type: 'image/jpeg' });
    await FileTools.setPassport(f);
    const note = document.querySelector('#dlg-ftools .ft-state').textContent;
    await FileTools.makePassport();
    const [one, sheet] = FileTools.results();
    const bmp = await createImageBitmap(one);
    const faces = await window.Super3.faces(bmp);
    const b = faces[0];
    const [l, rr] = b.pts[0][0] < b.pts[1][0] ? [b.pts[0], b.pts[1]] : [b.pts[1], b.pts[0]];
    const c = document.createElement('canvas');
    c.width = bmp.width; c.height = bmp.height;
    const g = c.getContext('2d');
    g.drawImage(bmp, 0, 0);
    const px = (x, y) => [...g.getImageData(x, y, 1, 1).data].slice(0, 3);
    return { note, done: document.querySelector('#dlg-ftools .ft-state').textContent, w: bmp.width, h: bmp.height, n: FileTools.results().length, sheet: sheet.name,
      tilt: Math.abs(Math.atan2(rr[1] - l[1], rr[0] - l[0]) * 180 / Math.PI), head: (b.h * 1.14) / bmp.height, crown: (b.y - 0.15 * b.h) / bmp.height,
      mid: (b.x + b.w / 2) / bmp.width, corners: [px(3, 3), px(bmp.width - 4, 3), px(3, Math.round(bmp.height * 0.4))] };
  }, PORTRAIT);
  expect(r.note).toContain('The head was tilted: the photo was turned so the eyes are level.');
  expect(r.done).toBe('Done: the photo and a sheet of 8 to print.');
  expect([r.w, r.h]).toEqual([413, 531]);
  expect(r.tilt).toBeLessThan(4);            // was 8° (the face points are read to a few degrees on a 480 px photo)
  expect(r.head).toBeGreaterThan(0.68);      // 35 × 45 mm: the head 32–36 mm of 45 (it used to be about 0.55)
  expect(r.head).toBeLessThan(0.84);
  expect(r.crown).toBeGreaterThan(0.02);
  expect(r.crown).toBeLessThan(0.16);
  expect(Math.abs(r.mid - 0.5)).toBeLessThan(0.08);
  for (const c of r.corners) for (const v of c) expect(v).toBeGreaterThan(235); // the red room is gone: white
  expect(a.errors).toEqual([]);
});

test('passport notes: a photo that ends at the hair says so; Remove the background keeps a person and drops the room', async ({ browser }) => {
  test.setTimeout(180000);
  const a = await open(browser, 'Test Person Cutout');
  await tools(a.page, 'passport');
  const r = await a.page.evaluate(async (b64) => {
    const full = await createImageBitmap(new Blob([Uint8Array.from(atob(b64), (c) => c.charCodeAt(0))]));
    // Cut just above the hair
    const c = document.createElement('canvas');
    c.width = full.width; c.height = Math.round(full.height * 0.55);
    c.getContext('2d').drawImage(full, 0, -Math.round(full.height * 0.04));
    const tight = new File([await new Promise((res) => c.toBlob(res, 'image/jpeg', 0.9))], 'tight.jpg', { type: 'image/jpeg' });
    await FileTools.setPassport(tight);
    const note = document.querySelector('#dlg-ftools .ft-state').textContent;
    // Remove the background on the whole portrait
    FileTools.open(null, 'bg');
    FileTools.setBackground([new File([Uint8Array.from(atob(b64), (ch) => ch.charCodeAt(0))], 'me.jpg', { type: 'image/jpeg' })], 'none');
    await FileTools.removeBackground();
    const out = await createImageBitmap(FileTools.results()[0]);
    const d = document.createElement('canvas');
    d.width = out.width; d.height = out.height;
    const g = d.getContext('2d');
    g.drawImage(out, 0, 0);
    const alpha = (fx, fy) => g.getImageData(Math.round(out.width * fx), Math.round(out.height * fy), 1, 1).data[3];
    return { note, name: FileTools.results()[0].name, room: [alpha(0.05, 0.1), alpha(0.95, 0.1), alpha(0.04, 0.5)], person: [alpha(0.5, 0.3), alpha(0.5, 0.75)] };
  }, PORTRAIT);
  expect(r.note).toContain('The photo ends too close to the head');
  expect(r.name).toBe('me (no background).png');
  for (const v of r.room) expect(v).toBeLessThan(40);
  for (const v of r.person) expect(v).toBeGreaterThan(215);
  expect(a.errors).toEqual([]);
});

test('photo to an exact size takes a big phone photo, and long screenshot finds the overlap when the clock changed', async ({ browser }) => {
  test.setTimeout(120000);
  const a = await open(browser, 'Test Kb Stitch');
  const r = await a.page.evaluate(async () => {
    await window.loadSuper6();
    const S = window.Super6;
    // A 21 MP photo (7000 × 3000), more than the 16 MP that is worked on: made smaller first, not refused
    const c = document.createElement('canvas');
    c.width = 7000; c.height = 3000;
    const g = c.getContext('2d');
    const grd = g.createLinearGradient(0, 0, 7000, 3000);
    grd.addColorStop(0, '#2a6'); grd.addColorStop(1, '#a26');
    g.fillStyle = grd; g.fillRect(0, 0, 7000, 3000);
    for (let i = 0; i < 400; i++) { g.fillStyle = `hsl(${i * 37 % 360},70%,50%)`; g.fillRect((i * 997) % 6900, (i * 389) % 2900, 60, 60); }
    const big = new File([await new Promise((res) => c.toBlob(res, 'image/jpeg', 0.9))], 'big.jpg', { type: 'image/jpeg' });
    c.width = c.height = 0;
    const kb = await S.fitKb(big, { kb: 100 });
    // Three phone screenshots of one long page; the status bar's clock and battery differ in each
    const page = document.createElement('canvas');
    page.width = 540; page.height = 2600;
    const pg = page.getContext('2d');
    pg.fillStyle = '#fff'; pg.fillRect(0, 0, 540, 2600);
    for (let y = 0; y < 2600; y += 65) { pg.fillStyle = `hsl(${(y * 7) % 360},60%,80%)`; pg.fillRect(20, y + 10, 500, 45); pg.fillStyle = '#000'; pg.font = '22px sans-serif'; pg.fillText(`Row ${y / 65}`, 30, y + 40); }
    const shots = [];
    for (const [k, top] of [[0, 0], [1, 850], [2, 1700]]) {
      const s = document.createElement('canvas');
      s.width = 540; s.height = 1170;
      const sg = s.getContext('2d');
      sg.drawImage(page, 0, top, 540, 1035, 0, 60, 540, 1035);
      sg.fillStyle = '#222'; sg.fillRect(0, 0, 540, 60);
      sg.fillStyle = '#fff'; sg.font = '26px sans-serif'; sg.fillText(`10:4${k}`, 20, 40); sg.fillText(`${90 - k * 3}%`, 460, 40);
      sg.fillStyle = '#eee'; sg.fillRect(0, 1095, 540, 75);
      shots.push(new File([await new Promise((res) => s.toBlob(res, 'image/png'))], `shot${k + 1}.png`, { type: 'image/png' }));
    }
    const st = await S.stitch(shots);
    return { kb: kb.size, px: kb.px, missed: st.missed, h: (await createImageBitmap(st.file)).height };
  });
  expect(r.kb).toBeLessThanOrEqual(100000);
  expect(r.px.w).toBeGreaterThan(400);
  expect(r.missed).toEqual([]);
  // 60 bar + 1035 + 2 × 850 new rows + 75 bottom bar
  expect(Math.abs(r.h - (60 + 1035 + 850 * 2 + 75))).toBeLessThan(6);
  expect(a.errors).toEqual([]);
});

test('PDF to text reads the words of a scanned PDF, and Photos to a video makes upright photos a tall video', async ({ browser }) => {
  test.setTimeout(180000);
  const a = await open(browser, 'Test Scan Text');
  await tools(a.page, 'ptext');
  const r = await a.page.evaluate(async () => {
    await loadScript('/pdf-lib.js?v=1.17.1');
    const c = document.createElement('canvas');
    c.width = 1240; c.height = 1754;
    const g = c.getContext('2d');
    g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height);
    g.fillStyle = '#111'; g.font = 'bold 64px sans-serif';
    g.fillText('INVOICE NUMBER 48213', 120, 300);
    g.font = '48px serif';
    g.fillText('Thank you for your order.', 120, 420);
    const jpg = new Uint8Array(await (await new Promise((res) => c.toBlob(res, 'image/jpeg', 0.85))).arrayBuffer());
    const doc = await PDFLib.PDFDocument.create();
    const img = await doc.embedJpg(jpg);
    doc.addPage([595, 842]).drawImage(img, { x: 0, y: 0, width: 595, height: 842 });
    FileTools.setPdfText(new File([await doc.save()], 'scan.pdf', { type: 'application/pdf' }));
    await FileTools.pdfToText();
    return { state: document.querySelector('#dlg-ftools .ft-state').textContent, text: await FileTools.results()[0].text() };
  });
  expect(r.state).toBe('Done: the text of 1 pages. 1 scanned pages were read from their pictures: check the words.');
  expect(r.text).toContain('INVOICE NUMBER 48213');
  expect(r.text).toContain('Thank you for your order');
  // Photos to a video: two upright photos switch the shape to Tall
  await a.page.evaluate(() => FileTools.open(null, 'show'));
  const tall = await a.page.evaluate(async () => {
    const out = [];
    for (const k of [1, 2]) {
      const c = document.createElement('canvas');
      c.width = 300; c.height = 500;
      c.getContext('2d').fillRect(0, 0, 300, 500);
      out.push(new File([await new Promise((res) => c.toBlob(res, 'image/jpeg'))], `p${k}.jpg`, { type: 'image/jpeg' }));
    }
    return out.map((f) => f.name);
  });
  expect(tall.length).toBe(2);
  const [fc] = await Promise.all([a.page.waitForEvent('filechooser'), a.page.click('#dlg-ftools [data-pane=show] [data-act=add-ss]')]);
  const mk = (n) => ({ name: n, mimeType: 'image/jpeg', buffer: Buffer.from(PORTRAIT, 'base64') });
  await fc.setFiles([mk('a.jpg'), mk('b.jpg')]);
  await expect(a.page.locator('#ft-ssshape')).toHaveValue('tall');
  expect(a.errors).toEqual([]);
});

test('the new words are in all 20 languages', async () => {
  const keys = JSON.parse(fs.readFileSync(path.join(__dirname, 'tools-check-1216.keys.json'), 'utf8'));
  const langs = fs.readdirSync(path.join(ROOT, 'public/lang')).filter((f) => f.endsWith('.js'));
  expect(langs.length).toBe(19);
  for (const f of langs) {
    const pack = require(path.join(ROOT, 'public/lang', f));
    for (const k of keys) {
      expect(pack.strings[k], `${f}: ${k}`).toBeTruthy();
      for (const ph of k.match(/\{\w+\}/g) || []) expect(pack.strings[k], `${f}: ${k}`).toContain(ph);
    }
  }
});
