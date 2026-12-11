// Ten upgrades (2026-12-09): in File tools, Fill in a PDF form, Page numbers, Fit a video to a size and Remove the
// background; Scan to PDF that can be searched (ocr.js text layer); Sound alert and 10-second clips in the phone
// camera window (webcam.js); Sending speed limit and Mobile data asks (app.js, Settings -> Transfers); the Linux app
// (Settings -> Apps, /download/linux). And their words in all 20 languages, and How to Use.
const fs = require('fs');
const path = require('path');
const { test, expect } = require('@playwright/test');
const { openDevice, card } = require('./helpers');

const ANDROID = 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36';
let devices = [];
test.afterEach(async () => {
  for (const d of devices) await d.close();
  devices = [];
});
const open = async (browser, name, opts = {}) => { const d = await openDevice(browser, name, opts); devices.push(d); return d; };
const tools = (page, tab) => page.evaluate(async (tab) => { await loadFileTools(); FileTools.open(null, tab); }, tab);
const pdfLib = (page) => page.evaluate(() => loadScript('/pdf-lib.js?v=1.17.1'));
// The text of each page of a PDF made in File tools (PDF.js)
const pdfText = (page, i = 0) => page.evaluate(async (i) => {
  await loadScript('/pdfjs/pdf.min.js?v=3.11.174');
  pdfjsLib.GlobalWorkerOptions.workerSrc = '/pdfjs/pdf.worker.min.js?v=3.11.174';
  const doc = await pdfjsLib.getDocument({ data: new Uint8Array(await FileTools.results()[i].arrayBuffer()) }).promise;
  const out = [];
  for (let n = 1; n <= doc.numPages; n++) out.push((await (await doc.getPage(n)).getTextContent()).items.map((x) => x.str).join(' '));
  return out;
}, i);

test('Fill in a PDF form: its boxes show here, the answers are saved, and can be made part of the page', async ({ browser }) => {
  const a = await open(browser, 'Form PC');
  await tools(a.page, 'form');
  await pdfLib(a.page);
  const dlg = a.page.locator('#dlg-ftools');
  await expect(dlg.locator('[data-tab=form]')).toHaveText('Fill in a PDF form');
  // A PDF with a text box, a checkbox and a list, made in the page
  await a.page.evaluate(async () => {
    const { PDFDocument } = PDFLib;
    const doc = await PDFDocument.create();
    const page = doc.addPage([400, 400]);
    const form = doc.getForm();
    form.createTextField('applicant.Full_Name[0]').addToPage(page, { x: 50, y: 300, width: 200, height: 24 });
    form.createCheckBox('agreeToTerms').addToPage(page, { x: 50, y: 250, width: 16, height: 16 });
    const dd = form.createDropdown('Country');
    dd.addOptions(['Jordan', 'France', 'Japan']);
    dd.addToPage(page, { x: 50, y: 200, width: 120, height: 24 });
    const bytes = await doc.save();
    await FileTools.setFormPdf(new File([bytes], 'application.pdf', { type: 'application/pdf' }));
  });
  await expect(dlg.locator('.ft-state')).toHaveText('3 boxes to fill in.');
  await dlg.getByLabel('Full Name').fill('Yara Example');
  await dlg.getByLabel('agree To Terms').check();
  await dlg.getByLabel('Country').selectOption('Japan');
  await dlg.locator('[data-act=form]').click();
  await expect(dlg.locator('.ft-state')).toHaveText('Done: 3 boxes filled in.');
  const got = await a.page.evaluate(async () => {
    const f = FileTools.results()[0];
    const form = (await PDFLib.PDFDocument.load(await f.arrayBuffer())).getForm();
    return { name: f.name, text: form.getTextField('applicant.Full_Name[0]').getText(), check: form.getCheckBox('agreeToTerms').isChecked(), country: form.getDropdown('Country').getSelected() };
  });
  expect(got).toEqual({ name: 'application (filled in).pdf', text: 'Yara Example', check: true, country: ['Japan'] });
  // Made part of the page: no boxes left, the answer is page text
  await dlg.locator('#ft-fmflat').check();
  await dlg.locator('[data-act=form]').click();
  await expect(dlg.locator('.ft-state')).toHaveText('Done: 3 boxes filled in.');
  expect(await a.page.evaluate(async () => (await PDFLib.PDFDocument.load(await FileTools.results()[0].arrayBuffer())).getForm().getFields().length)).toBe(0);
  expect((await pdfText(a.page))[0]).toContain('Yara Example');
  // A PDF with no form
  await a.page.evaluate(async () => {
    const doc = await PDFLib.PDFDocument.create();
    doc.addPage();
    await FileTools.setFormPdf(new File([await doc.save()], 'plain.pdf', { type: 'application/pdf' }));
  });
  await expect(dlg.locator('.ft-state')).toHaveText('This PDF has no boxes to fill in. To write on it anyway, use Sign a PDF.');
  await expect(dlg.locator('[data-act=form]')).toBeDisabled();
  expect(a.errors).toEqual([]);
});

test('Page numbers: "Page 1 of 3" and a line of text on every page, the right way up on a turned page', async ({ browser }) => {
  const a = await open(browser, 'Numbers PC');
  await tools(a.page, 'pnum');
  await pdfLib(a.page);
  const dlg = a.page.locator('#dlg-ftools');
  await expect(dlg.locator('[data-tab=pnum]')).toHaveText('Page numbers');
  await a.page.evaluate(async () => {
    const { PDFDocument, degrees } = PDFLib;
    const doc = await PDFDocument.create();
    doc.addPage([595, 842]);
    doc.addPage([595, 842]).setRotation(degrees(90));
    doc.addPage([842, 595]);
    FileTools.setPageNumbers(new File([await doc.save()], 'report.pdf', { type: 'application/pdf' }));
  });
  await dlg.locator('#ft-pnfmt').selectOption('of');
  await dlg.locator('#ft-pntext').fill('Confidential');
  await dlg.locator('[data-act=pnum]').click();
  await expect(dlg.locator('.ft-state')).toHaveText('Done: one PDF with 3 pages.');
  const text = await pdfText(a.page);
  expect(text.map((s) => s.replace(/\s+/g, ' '))).toEqual(['Page 1 of 3 Confidential', 'Page 2 of 3 Confidential', 'Page 3 of 3 Confidential']);
  expect(await a.page.evaluate(() => FileTools.results()[0].name)).toBe('report (numbered).pdf');
  // The turned page: the number is drawn turned too (so it reads upright where the page is seen)
  const turned = await a.page.evaluate(async () => {
    const doc = await pdfjsLib.getDocument({ data: new Uint8Array(await FileTools.results()[0].arrayBuffer()) }).promise;
    const item = (await (await doc.getPage(2)).getTextContent()).items.find((x) => x.str.startsWith('Page'));
    return item.transform.slice(0, 2).map((v) => Math.round(v));
  });
  expect(turned).toEqual([0, 11]);
  // Skip the cover, start at 1, only numbers; Arabic text works too (drawn as a picture)
  await dlg.locator('#ft-pnfmt').selectOption('slash');
  await dlg.locator('#ft-pnskip').check();
  await dlg.locator('#ft-pntext').fill('سري');
  await dlg.locator('[data-act=pnum]').click();
  await expect(dlg.locator('.ft-state')).toHaveText('Done: one PDF with 3 pages.');
  expect((await pdfText(a.page)).map((s) => s.trim())).toEqual(['', '1 / 2', '2 / 2']);
  // Nothing to add: the button waits
  await dlg.locator('#ft-pnfmt').selectOption('none');
  await dlg.locator('#ft-pntext').fill('');
  await expect(dlg.locator('[data-act=pnum]')).toBeDisabled();
  expect(a.errors).toEqual([]);
});

test('Fit a video to a size: it comes out as an MP4 no bigger than the size picked', async ({ browser }) => {
  test.setTimeout(150000);
  const a = await open(browser, 'Fit PC');
  await tools(a.page, 'fit');
  const dlg = a.page.locator('#dlg-ftools');
  await expect(dlg.locator('[data-tab=fit]')).toHaveText('Fit a video to a size');
  await expect(dlg.locator('#ft-fitmb option[value="25"]')).toHaveText('25 MB (email, Discord)');
  // A 6 s HD video, made in the page at a high bitrate: moving colours and a ball, like a phone video
  const size = await a.page.evaluate(async () => {
    const c = Object.assign(document.createElement('canvas'), { width: 1280, height: 720 });
    const g = c.getContext('2d');
    const rec = new MediaRecorder(c.captureStream(30), { mimeType: 'video/webm;codecs=vp8', videoBitsPerSecond: 8e6 });
    const parts = [];
    rec.ondataavailable = (e) => parts.push(e.data);
    const done = new Promise((r) => { rec.onstop = r; });
    rec.start(200);
    const t0 = performance.now();
    await new Promise((resolve) => {
      const draw = () => {
        const t = (performance.now() - t0) / 1000;
        const grad = g.createLinearGradient(0, 0, 1280, 720);
        grad.addColorStop(0, `hsl(${(t * 60) % 360},70%,55%)`);
        grad.addColorStop(1, `hsl(${(t * 60 + 140) % 360},70%,35%)`);
        g.fillStyle = grad;
        g.fillRect(0, 0, 1280, 720);
        for (let i = 0; i < 12; i++) { g.fillStyle = `hsl(${i * 30},90%,60%)`; g.beginPath(); g.arc((i * 110 + t * 200) % 1280, 360 + Math.sin(t * 2 + i) * 250, 40, 0, 7); g.fill(); }
        g.fillStyle = '#fff';
        g.font = 'bold 64px sans-serif';
        g.fillText(`OmniBeam ${t.toFixed(2)}`, 80 + t * 40, 120);
        if (t < 6) requestAnimationFrame(draw); else resolve();
      };
      draw();
    });
    rec.stop();
    await done;
    const f = new File(parts, 'party.webm', { type: 'video/webm' });
    window.__fit = f;
    return f.size;
  });
  expect(size).toBeGreaterThan(600000);
  // Already small enough
  await a.page.evaluate(() => FileTools.setFit(window.__fit, 50));
  await dlg.locator('[data-act=fit]').click();
  await expect(dlg.locator('.ft-state')).toHaveText(/^This video is already smaller than \d/);
  // Half its size
  const mb = Math.round(size / 2 / 1000) / 1000;
  await a.page.evaluate((mb) => FileTools.setFit(window.__fit, mb), mb);
  await dlg.locator('[data-act=fit]').click();
  await expect(dlg.locator('.ft-state')).toHaveText(/^Done: .+ → .+\.$/, { timeout: 120000 });
  const out = await a.page.evaluate(() => ({ name: FileTools.results()[0].name, type: FileTools.results()[0].type, size: FileTools.results()[0].size }));
  expect(out.type).toBe('video/mp4');
  expect(out.name).toMatch(/^party \(.+\)\.mp4$/);
  expect(out.size).toBeLessThanOrEqual(mb * 1e6);
  expect(out.size).toBeGreaterThan(mb * 1e6 * 0.3);
  // Too long for a tiny size
  await a.page.evaluate(() => FileTools.setFit(window.__fit, 0.02));
  await dlg.locator('[data-act=fit]').click();
  await expect(dlg.locator('.ft-state')).toContainText('This video is too long to fit in');
  expect(a.errors).toEqual([]);
});

test('Remove the background: what stands out is kept, the rest becomes see-through (or white)', async ({ browser }) => {
  test.setTimeout(150000);
  const a = await open(browser, 'Cutout PC');
  await tools(a.page, 'bg');
  const dlg = a.page.locator('#dlg-ftools');
  await expect(dlg.locator('[data-tab=bg]')).toHaveText('Remove the background');
  await expect(dlg.locator('[data-k=bg-first]')).toContainText('about 20 MB');
  // A picture: a big dark ball in front of a pale, plain background
  await a.page.evaluate(async () => {
    const c = Object.assign(document.createElement('canvas'), { width: 600, height: 400 });
    const g = c.getContext('2d');
    g.fillStyle = '#e8eef2';
    g.fillRect(0, 0, 600, 400);
    const grad = g.createRadialGradient(280, 180, 20, 300, 200, 140);
    grad.addColorStop(0, '#ff6b4a');
    grad.addColorStop(1, '#8a1c0c');
    g.fillStyle = grad;
    g.beginPath();
    g.arc(300, 200, 130, 0, Math.PI * 2);
    g.fill();
    const blob = await new Promise((r) => c.toBlob(r, 'image/jpeg', 0.92));
    FileTools.setBackground([new File([blob], 'ball.jpg', { type: 'image/jpeg' })]);
  });
  await dlg.locator('[data-act=bg]').click();
  await expect(dlg.locator('.ft-state')).toHaveText('Done: 1 pictures.', { timeout: 120000 });
  await expect(dlg.locator('.ft-bgprev')).toBeVisible();
  const alpha = (page) => page.evaluate(async () => {
    const f = FileTools.results()[0];
    const bmp = await createImageBitmap(f);
    const c = Object.assign(document.createElement('canvas'), { width: bmp.width, height: bmp.height });
    const g = c.getContext('2d');
    g.drawImage(bmp, 0, 0);
    const at = (x, y) => [...g.getImageData(x, y, 1, 1).data];
    return { name: f.name, type: f.type, w: bmp.width, h: bmp.height, corner: at(10, 10), middle: at(300, 200) };
  });
  const png = await alpha(a.page);
  expect(png).toMatchObject({ name: 'ball (no background).png', type: 'image/png', w: 600, h: 400 });
  expect(png.corner[3]).toBeLessThan(40);
  expect(png.middle[3]).toBeGreaterThan(215);
  // On white, as a JPEG
  await dlg.locator('#ft-bgfill').selectOption('#ffffff');
  await dlg.locator('[data-act=bg]').click();
  await expect(dlg.locator('.ft-state')).toHaveText('Done: 1 pictures.', { timeout: 60000 });
  const jpg = await alpha(a.page);
  expect(jpg.type).toBe('image/jpeg');
  expect(jpg.corner.slice(0, 3).every((v) => v > 235)).toBe(true);
  expect(a.errors).toEqual([]);
});

test('Scan to PDF: Make the text searchable puts the page\'s words in the PDF as text', async ({ browser }) => {
  test.setTimeout(150000);
  const a = await open(browser, 'Scanner PC');
  const words = await a.page.evaluate(async () => {
    await loadScan();
    await loadOcr();
    // A page with big words, as a straightened scan would be
    const c = Object.assign(document.createElement('canvas'), { width: 1400, height: 900 });
    const g = c.getContext('2d');
    g.fillStyle = '#fff';
    g.fillRect(0, 0, c.width, c.height);
    g.fillStyle = '#000';
    g.font = 'bold 90px Arial, sans-serif';
    g.fillText('OMNIBEAM INVOICE', 80, 260);
    g.fillText('TOTAL 4250', 80, 520);
    const layer = (await Ocr.textLayer(c)).pdf;
    const jpg = await new Promise((r) => c.toBlob(r, 'image/jpeg', 0.85));
    const blob = Scan.makePdf([{ bytes: new Uint8Array(await jpg.arrayBuffer()), w: c.width, h: c.height }], 'Scan');
    const out = await Scan.searchable(blob, [layer]);
    await loadScript('/pdfjs/pdf.min.js?v=3.11.174');
    pdfjsLib.GlobalWorkerOptions.workerSrc = '/pdfjs/pdf.worker.min.js?v=3.11.174';
    const doc = await pdfjsLib.getDocument({ data: new Uint8Array(await out.arrayBuffer()) }).promise;
    const page = await doc.getPage(1);
    return { pages: doc.numPages, text: (await page.getTextContent()).items.map((x) => x.str).join(' '), w: Math.round(page.view[2]) };
  });
  expect(words.pages).toBe(1);
  expect(words.w).toBe(926); // a landscape page: its short side is A4's 595 pt
  expect(words.text.replace(/\s+/g, ' ')).toMatch(/OMNIBEAM INVOICE/);
  expect(words.text).toMatch(/TOTAL\s*4250/);
  // The tick in the scan window, kept on this device
  const src = fs.readFileSync(path.join(__dirname, '..', 'public', 'scan.js'), 'utf8');
  expect(src).toContain("t('Make the text searchable')");
  expect(a.errors).toEqual([]);
});

test('Sound alert: the computer hears the phone\'s microphone, alerts, and keeps a 10-second video', async ({ browser }) => {
  test.setTimeout(150000);
  const pc = await open(browser, 'Listen PC');
  const phone = await open(browser, 'Listen Phone', { userAgent: ANDROID });
  const c = await card(phone.page, pc.name);
  await c.hover();
  await c.locator('[data-act=more]').click();
  await phone.page.locator('#dlg-actions [data-act=webcam]').click();
  const cam = phone.page.locator('#dlg-webcam');
  await expect(cam).toBeVisible();
  await expect.poll(() => phone.page.evaluate(() => document.querySelector('#dlg-webcam video')?.videoWidth || 0)).toBeGreaterThan(0);
  await cam.locator('[data-act=start]').click();
  await pc.page.locator('#dlg-webcam-ask [data-act=yes]').click();
  const view = pc.page.locator('#dlg-webcam-view');
  await expect.poll(() => pc.page.evaluate(() => document.querySelector('#dlg-webcam-view video')?.videoWidth || 0), { timeout: 20000 }).toBeGreaterThan(0);
  // Chromium's fake microphone is very quiet: the room gets loud (a tone, mixed in where the camera's sound arrives)
  await pc.page.evaluate(() => {
    const v = document.querySelector('#dlg-webcam-view video');
    const ac = new AudioContext();
    const o = ac.createOscillator();
    const d = ac.createMediaStreamDestination();
    o.connect(d);
    o.start();
    v.srcObject = new MediaStream([...v.srcObject.getVideoTracks(), ...d.stream.getAudioTracks()]);
    v.muted = true;
    v.play().catch(() => {});
  });
  const btn = view.locator('[data-act=noise]');
  await expect(btn).toContainText('Sound alert');
  await btn.click();
  await expect(btn).toHaveAttribute('aria-pressed', 'true');
  await expect(view.locator('.noise-state')).toHaveText('Listening for sound…');
  await expect(view.locator('.motion-clip')).toContainText('Keep a 10-second video each time');
  await view.locator('.motion-clip input').check();
  await view.locator('.motion-sens').selectOption('low');
  // An alert, a snapshot, then the 10-second video
  await expect.poll(() => pc.page.evaluate(() => Webcam.noise()?.hits || 0), { timeout: 30000 }).toBeGreaterThan(0);
  await expect(view.locator('.noise-state')).toContainText('Sound heard 1 times');
  await expect.poll(() => pc.page.evaluate(() => Webcam.shots().filter((x) => x.clip).length), { timeout: 25000 }).toBe(1);
  const clip = view.locator('.motion-shots button.clip');
  await expect(clip).toHaveCount(1);
  const dl = pc.page.waitForEvent('download');
  await clip.click();
  expect((await dl).suggestedFilename()).toMatch(/^Sound \d{4}-\d\d-\d\d \d\d\.\d\d\.\d\d\.(webm|mp4)$/);
  // Off
  await btn.click();
  await expect(btn).toHaveAttribute('aria-pressed', 'false');
  expect(await pc.page.evaluate(() => Webcam.noise())).toBe(null);
  expect(await pc.page.evaluate(() => JSON.parse(localStorage.getItem('omnibeam-webcam') || '{}').clip)).toBe(true);
  expect(pc.errors.concat(phone.errors)).toEqual([]);
});

test('Sending speed: a limit in Settings slows sending down to it', async ({ browser }) => {
  test.setTimeout(120000);
  const a = await open(browser, 'Slow Sender');
  const b = await open(browser, 'Fast Getter');
  await a.page.evaluate(() => $('#btn-settings').onclick());
  await a.page.locator('#set-tab-transfers').click();
  const sel = a.page.locator('#speed-limit');
  await expect(sel).toBeVisible();
  await sel.selectOption('500000');
  await expect(a.page.locator('#toast')).toContainText('Sending is limited to');
  expect(await a.page.evaluate(() => localStorage.getItem('omnibeam-speed-limit'))).toBe('500000');
  await a.page.keyboard.press('Escape');
  // 1.5 MB at 500 KB a second: about 3 seconds
  await card(a.page, b.name);
  const t0 = Date.now();
  await a.page.evaluate((name) => {
    const p = [...peers.values()].find((x) => x.info.name === name);
    p.sendFiles([new File([new Uint8Array(1500000).fill(7)], 'slow.bin')]);
  }, b.name);
  await b.page.locator('#dlg-request [data-act=accept]').click();
  const t1 = Date.now();
  await expect(b.page.locator('#dlg-received')).toBeVisible({ timeout: 60000 });
  const secs = (Date.now() - t1) / 1000;
  expect(secs).toBeGreaterThan(2.2);
  // Back to no limit, also after a reload
  await a.page.evaluate(() => { $('#speed-limit').value = '0'; $('#speed-limit').dispatchEvent(new Event('change')); });
  expect(await a.page.evaluate(() => [localStorage.getItem('omnibeam-speed-limit'), SpeedLimit.rate])).toEqual([null, 0]);
  expect(t1).toBeGreaterThan(t0);
  expect(a.errors.concat(b.errors)).toEqual([]);
});

// A phone on mobile data: Android's Chrome says navigator.connection.type === 'cellular'
const cellular = (context) => context.addInitScript(() => {
  const c = new EventTarget();
  c.type = 'cellular';
  c.effectiveType = '4g';
  Object.defineProperty(navigator, 'connection', { configurable: true, get: () => c });
  window.__setNet = (type) => { c.type = type; c.dispatchEvent(new Event('change')); };
});

test('Mobile data: big files ask first; Wait for Wi-Fi sends them once on Wi-Fi; receiving says so too', async ({ browser }) => {
  test.setTimeout(120000);
  const a = await open(browser, 'Data Phone', { userAgent: ANDROID, setup: cellular });
  const b = await open(browser, 'Data Tablet', { userAgent: ANDROID, setup: cellular });
  // The setting shows only where the browser tells (Android)
  await a.page.evaluate(() => $('#btn-settings').onclick());
  await a.page.locator('#set-tab-transfers').click();
  await expect(a.page.locator('#mobiledata-ask')).toBeChecked();
  await a.page.keyboard.press('Escape');
  await card(a.page, b.name);
  // A small file goes without asking
  await a.page.evaluate((name) => { [...peers.values()].find((x) => x.info.name === name).sendFiles([new File(['hi'], 'small.txt')]); }, b.name);
  await expect(b.page.locator('#dlg-request')).toBeVisible();
  await expect(b.page.locator('#dlg-request .req-mobile')).toBeHidden();
  await b.page.locator('#dlg-request [data-act=decline]').click();
  // 21 MB: asked
  await a.page.evaluate((name) => { [...peers.values()].find((x) => x.info.name === name).sendFiles([new File([new Uint8Array(21e6)], 'big video.mp4')]); }, b.name);
  const ask = a.page.locator('#dlg-mobile');
  await expect(ask).toBeVisible();
  await expect(ask.locator('h3')).toHaveText('📶 You are on mobile data');
  await expect(ask.locator('.mobile-text')).toContainText('to Data Tablet uses your mobile data.');
  await ask.locator('[data-act=wait]').click();
  await expect(a.page.locator('#toast')).toContainText('Waiting for Wi-Fi');
  await a.page.waitForTimeout(1000);
  await expect(b.page.locator('#dlg-request')).toBeHidden();
  // On Wi-Fi now: it goes, and the other phone (still on mobile data) is told what it costs
  await a.page.evaluate(() => window.__setNet('wifi'));
  const req = b.page.locator('#dlg-request');
  await expect(req).toBeVisible({ timeout: 20000 });
  await expect(req.locator('.req-mobile')).toContainText('You are on mobile data: accepting uses');
  await req.locator('[data-act=decline]').click();
  // Turned off: no asking
  await a.page.evaluate(() => { $('#mobiledata-ask').checked = false; $('#mobiledata-ask').dispatchEvent(new Event('change')); window.__setNet('cellular'); });
  expect(await a.page.evaluate(() => MobileData.asks([{ size: 30e6 }]))).toBe(false);
  expect(a.errors.concat(b.errors)).toEqual([]);
});

test('Linux app: Settings -> Apps links to the AppImage and the .deb, which point to the release', async ({ browser, request }) => {
  const a = await open(browser, 'Linux PC');
  await a.page.evaluate(() => $('#btn-settings').onclick());
  await a.page.locator('#set-tab-apps').click();
  await expect(a.page.locator('#apps-linux')).toBeVisible();
  await expect(a.page.locator('#apps-linux a[href="/download/linux"]')).toHaveText('Download for Linux (AppImage)');
  await expect(a.page.locator('#apps-linux a[href="/download/linux-deb"]')).toHaveText('Download .deb');
  for (const [p, file] of [['/download/linux', 'OmniBeam.AppImage'], ['/download/linux-deb', 'OmniBeam.deb']]) {
    const res = await request.get(p, { maxRedirects: 0 });
    expect(res.status()).toBe(302);
    expect(res.headers().location).toBe(`https://github.com/yazeedbdourwork/OmniBeam/releases/download/apps-latest/${file}`);
  }
  // The desktop app is one build for Windows and Linux; the page hides the download for the app it is
  const pkg = require('../apps/windows/package.json');
  expect(pkg.build.linux.target.map((x) => x.target)).toEqual(['AppImage', 'deb']);
  expect(pkg.version).toBe(require('../apps/version.json').version);
  const main = fs.readFileSync(path.join(__dirname, '..', 'apps', 'windows', 'main.js'), 'utf8');
  expect(main).toContain('OmniBeamApp/${app.getVersion()} ${OS_NAME}');
  expect(main).toContain('linuxAutostart');
  expect(a.errors).toEqual([]);
});

test('the new words are in all 20 languages, and How to Use has the ten new features', () => {
  const keys = JSON.parse(fs.readFileSync(path.join(__dirname, 'upgrades-1209.keys.json'), 'utf8'));
  const src = ['app.js', 'later-ui.js', 'index.html', 'parts/info.html', 'ftools.js', 'webcam.js', 'scan.js', 'ocr.js']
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
  const ids = ['fill-pdf-form', 'page-numbers', 'searchable-scan', 'fit-video', 'remove-background', 'sound-alert', 'motion-clips', 'speed-limit', 'mobile-data', 'linux-app'];
  for (const code of ['en', ...LANGS]) {
    const page = fs.readFileSync(path.join(__dirname, '..', 'public', 'pages', code, 'how-to-use.html'), 'utf8');
    for (const id of ids) expect(page, `${code}: ${id}`).toContain(`<details id="${id}">`);
  }
});
