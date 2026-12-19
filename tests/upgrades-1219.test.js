// 2026-12-19 "super upgrade all existing features": one level up for every File tool and every Preview.
// Files dropped on File tools or pasted go into the tool on screen (or wait on top for a tool that can use them);
// what a tool made can go straight into another tool, be shared by link or saved as one ZIP, and be previewed;
// the tools used lately sit on top; Preview of a received photo, PDF, video or song has Edit with File tools.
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
// Files made in the page: a PNG (w x h), a one-page PDF, a text file
const MAKE = `async (list) => {
  const out = [];
  for (const x of list) {
    if (x.kind === 'png') {
      const c = Object.assign(document.createElement('canvas'), { width: x.w || 400, height: x.h || 300 });
      const g = c.getContext('2d');
      g.fillStyle = x.color || '#3a7'; g.fillRect(0, 0, c.width, c.height);
      out.push(new File([await new Promise((r) => c.toBlob(r, 'image/png'))], x.name, { type: 'image/png' }));
    } else if (x.kind === 'pdf') {
      const doc = await PDFLib.PDFDocument.create();
      doc.addPage([200, 200]);
      out.push(new File([await doc.save()], x.name, { type: 'application/pdf' }));
    } else out.push(new File([x.text || 'hello'], x.name, { type: 'text/plain' }));
  }
  return out;
}`;
// Made with Playwright's own evaluate (the page's CSP has no unsafe-eval)
const make = (page, list) => page.evaluateHandle(`(${MAKE})(${JSON.stringify(list)})`);
const drop = async (page, list) => page.evaluate((files) => {
  const dt = new DataTransfer();
  for (const f of files) dt.items.add(f);
  const dlg = document.getElementById('dlg-ftools');
  dlg.dispatchEvent(new DragEvent('dragenter', { dataTransfer: dt, bubbles: true, cancelable: true }));
  dlg.dispatchEvent(new DragEvent('dragover', { dataTransfer: dt, bubbles: true, cancelable: true }));
  dlg.dispatchEvent(new DragEvent('drop', { dataTransfer: dt, bubbles: true, cancelable: true }));
}, await make(page, list));
const openTools = async (page) => {
  await menu(page, 'btn-ftools');
  const dlg = page.locator('#dlg-ftools');
  await expect(dlg).toBeVisible();
  // pdf-lib for the test's own PDFs
  await page.evaluate(() => window.PDFLib || loadScript('/pdf-lib.js?v=1.17.1'));
  return dlg;
};

test('files dropped on File tools go into the tool on screen, or wait on top for a tool that can use them', async ({ browser }) => {
  const a = await open(browser, 'Laptop');
  const { page } = a;
  const dlg = await openTools(page);
  await expect(dlg.locator('[data-tab=pdf]')).toHaveAttribute('aria-selected', 'true');
  // A PDF on Merge PDFs: straight in
  await drop(page, [{ kind: 'pdf', name: 'one.pdf' }]);
  await expect(dlg.locator('[data-list=pdf] li')).toHaveCount(1);
  await expect(dlg.locator('.ft-state')).toHaveText('Added to Merge PDFs.');
  await expect(dlg.locator('.ft-held')).toBeHidden();
  // Two photos while Merge PDFs is on screen: the Photos group opens and they wait for a tool
  await drop(page, [{ kind: 'png', name: 'a.png' }, { kind: 'png', name: 'b.png', color: '#a33' }]);
  await expect(dlg.locator('[data-cat=img]')).toHaveAttribute('aria-pressed', 'true');
  await expect(dlg.locator('.ft-held')).toBeVisible();
  await expect(dlg.locator('.ft-held span')).toContainText('2 files');
  await dlg.locator('[data-tab=pic]').click();
  await expect(dlg.locator('[data-list=pic] li')).toHaveCount(2);
  await expect(dlg.locator('.ft-held')).toBeHidden();
  // A text file can't go into a photo tool: it is kept, with a message, until a tool that takes it is tapped
  await drop(page, [{ kind: 'txt', name: 'notes.txt' }]);
  await expect(dlg.locator('[data-cat=file]')).toHaveAttribute('aria-pressed', 'true');
  await dlg.locator('[data-cat=img]').click();
  await dlg.locator('[data-tab=mark]').click();
  await expect(dlg.locator('.ft-state')).toContainText("can't open notes.txt");
  await expect(dlg.locator('.ft-held')).toBeVisible();
  await dlg.locator('[data-cat=file]').click();
  await dlg.locator('[data-tab=zip]').click();
  await expect(dlg.locator('[data-list=zp] li')).toHaveCount(1);
  await expect(dlg.locator('.ft-held')).toBeHidden();
  expect(a.errors).toEqual([]);
});

test('tools that load their own part the first time they open (Photo to an exact size, Colour old photos) take dropped files too', async ({ browser }) => {
  const a = await open(browser, 'Laptop');
  const { page } = a;
  const dlg = await openTools(page);
  await dlg.locator('[data-cat=img]').click();
  await dlg.locator('[data-tab=colour]').click();
  await drop(page, [{ kind: 'png', name: 'grandma.png' }]);
  await expect(dlg.locator('.ft-state')).toHaveText('Added to Colour old photos.');
  await expect(dlg.locator('[data-pane=colour]')).toContainText('1 photos');
  await dlg.locator('[data-tab=kb]').click();
  await drop(page, [{ kind: 'png', name: 'form.png' }]);
  await expect(dlg.locator('.ft-state')).toHaveText('Added to Photo to an exact size.');
  await expect(dlg.locator('[data-pane=kb]')).toContainText('form.png');
  expect(a.errors).toEqual([]);
});

test('a pasted screenshot is named by the time and goes into the tool on screen', async ({ browser }) => {
  const a = await open(browser, 'Laptop');
  const { page } = a;
  const dlg = await openTools(page);
  await dlg.locator('[data-cat=img]').click();
  await dlg.locator('[data-tab=pic]').click();
  await page.evaluate(([f]) => {
    const dt = new DataTransfer();
    dt.items.add(f);
    document.getElementById('dlg-ftools').dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true }));
  }, await make(page, [{ kind: 'png', name: 'image.png' }]));
  await expect(dlg.locator('[data-list=pic] li')).toHaveCount(1);
  await expect(dlg.locator('[data-list=pic] li .n')).toHaveText(/^\d{4}-\d\d-\d\d \d\d-\d\d-\d\d\.png$/);
  expect(a.errors).toEqual([]);
});

test('what a tool made goes into another tool, saves as one ZIP, opens in Preview, and the tool is in Used lately', async ({ browser }) => {
  const a = await open(browser, 'Laptop');
  const { page } = a;
  const dlg = await openTools(page);
  await expect(dlg.locator('.ft-recent')).toBeHidden();
  await dlg.locator('[data-cat=img]').click();
  await dlg.locator('[data-tab=pic]').click();
  await drop(page, [{ kind: 'png', name: 'a.png', w: 2000, h: 1500 }, { kind: 'png', name: 'b.png', w: 2000, h: 1500 }]);
  await expect(dlg.locator('[data-list=pic] li')).toHaveCount(2);
  await dlg.locator('#ft-max').selectOption('800');
  await dlg.locator('[data-act=resize]').click();
  await expect(dlg.locator('.ft-out')).toBeVisible();
  await expect(dlg.locator('[data-list=out] li')).toHaveCount(2);
  // Used lately: Resize pictures
  await expect(dlg.locator('.ft-recent button[data-recent=pic]')).toHaveText('Resize pictures');
  // Two results: one ZIP
  await expect(dlg.locator('[data-act=out-zip]')).toBeVisible();
  const [dl] = await Promise.all([page.waitForEvent('download'), dlg.locator('[data-act=out-zip]').click()]);
  expect(dl.suggestedFilename()).toMatch(/\.zip$/);
  const zip = fs.readFileSync(await dl.path());
  expect(zip.subarray(0, 2).toString()).toBe('PK');
  // Tap a result's name: Preview, without its own Edit with File tools button
  await dlg.locator('[data-list=out] li .n').first().click();
  const pv = page.locator('#dlg-preview');
  await expect(pv).toBeVisible();
  await expect(pv.locator('.preview-stage img')).toBeVisible();
  await expect(pv.locator('[data-act=ftedit]')).toHaveCount(0);
  await pv.locator('[data-act=close]').first().click();
  // Use in another tool: Watermark gets both
  await dlg.locator('[data-act=out-next]').click();
  await expect(dlg.locator('.ft-out')).toBeHidden();
  await expect(dlg.locator('.ft-held')).toBeVisible();
  await dlg.locator('[data-tab=mark]').click();
  await expect(dlg.locator('[data-list=wm] li')).toHaveCount(2);
  await expect(dlg.locator('[data-list=wm] li .n').first()).toContainText('a');
  // Used lately also works as a shortcut, and stays after the window opens again
  await page.keyboard.press('Escape');
  await expect(dlg).toBeHidden();
  await menu(page, 'btn-ftools');
  await expect(dlg.locator('.ft-recent button[data-recent=pic]')).toBeVisible();
  await dlg.locator('.ft-recent button[data-recent=pic]').click();
  await expect(dlg.locator('[data-tab=pic]')).toHaveAttribute('aria-selected', 'true');
  expect(a.errors).toEqual([]);
});

test('Preview of a received file has Edit with File tools: the file waits for the tool that is tapped', async ({ browser }) => {
  const a = await open(browser, 'Laptop');
  const { page } = a;
  await page.evaluate(async ([f]) => {
    await loadMedia();
    window.Media.preview({ name: f.name, size: f.size, mime: f.type, blob: f });
  }, await make(page, [{ kind: 'png', name: 'holiday.png' }]));
  const pv = page.locator('#dlg-preview');
  await expect(pv.locator('[data-act=ftedit]')).toHaveText('🛠️ Edit with File tools');
  await pv.locator('[data-act=ftedit]').click();
  const dlg = page.locator('#dlg-ftools');
  await expect(dlg).toBeVisible();
  await expect(pv).toBeHidden();
  await expect(dlg.locator('[data-cat=img]')).toHaveAttribute('aria-pressed', 'true');
  await expect(dlg.locator('.ft-held span')).toContainText('holiday.png');
  await dlg.locator('[data-tab=pic]').click();
  await expect(dlg.locator('[data-list=pic] li .n')).toHaveText('holiday.png');
  expect(a.errors).toEqual([]);
});

// ---------- Words ----------
test('the new words are in all 19 languages, How to Use has the three tips everywhere, and What\'s new lists them', async () => {
  const keys = JSON.parse(fs.readFileSync(path.join(__dirname, 'upgrades-1219.keys.json'), 'utf8'));
  const langs = fs.readdirSync(path.join(ROOT, 'public/lang')).filter((f) => f.endsWith('.js'));
  expect(langs.length).toBe(19);
  for (const f of langs) {
    const pack = require(path.join(ROOT, 'public/lang', f));
    for (const k of keys) {
      expect(pack.strings[k], `${f}: ${k}`).toBeTruthy();
      for (const ph of k.match(/\{\w+\}/g) || []) expect(pack.strings[k], `${f}: ${k}`).toContain(ph);
    }
  }
  // Every word the new File tools part and Preview show is translated
  const ar = require(path.join(ROOT, 'public/lang/ar.js')).strings;
  const ft = fs.readFileSync(path.join(ROOT, 'public/ftools.js'), 'utf8');
  const part = ft.slice(ft.indexOf('// ---- Every tool, one level up'), ft.indexOf('  function open(peer = null'));
  for (const m of part.matchAll(/\bt\('((?:[^'\\]|\\.)*)'/g)) expect(ar[m[1].replace(/\\'/g, "'")], m[1]).toBeTruthy();
  for (const k of ['Use in another tool', 'Share files by link', 'Share', 'Save all as ZIP', 'Edit with File tools']) expect(ar[k], k).toBeTruthy();
  const info = fs.readFileSync(path.join(ROOT, 'public/parts/info.html'), 'utf8');
  const tips = ['Drop files on a tool:', 'One tool after another:', 'Edit from Preview:'];
  for (const tip of tips) {
    expect(info).toContain(`<span class="em">${tip}</span>`);
    expect(ar[tip], tip).toBeTruthy();
  }
  const codes = langs.map((f) => f.replace('.js', ''));
  for (const code of [...codes, 'en']) {
    const page = fs.readFileSync(path.join(ROOT, 'public/pages', code, 'how-to-use.html'), 'utf8');
    for (const id of ['drop-on-tool', 'tool-after-tool', 'edit-from-preview']) {
      expect(page.split(`<details id="${id}">`).length - 1, `${code}: ${id}`).toBe(1);
    }
  }
  const news = fs.readFileSync(path.join(ROOT, 'public/news.js'), 'utf8');
  for (const tip of tips) expect(news).toContain(`how: "${tip}"`);
});
