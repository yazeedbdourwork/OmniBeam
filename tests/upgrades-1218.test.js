// 2026-12-18: eight "super upgrades" people want. File tools: Magic eraser (MI-GAN fills in what is rubbed out),
// Sticker maker (cut out with a white border, 512 × 512 WebP under 100 KB), Photo to cartoon (cartoon, comic, pencil
// sketch), Screenshot in a frame (phone, tablet, laptop, browser), Business card to contact (OCR -> .vcf), Meeting
// notes (Whisper's words -> summary and to-dos), Compare two files (added green, removed red). And PowerPoint slides
// shown in Preview and on share link pages (office.js). Everything works in the browser: nothing is uploaded.
// Every link here is made from an address of its own (X-Forwarded-For), so the other link tests keep their limits.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { test, expect } = require('@playwright/test');
const { openDevice, menu } = require('./helpers');

const ROOT = path.join(__dirname, '..');
const FIX = path.join(__dirname, 'fixtures');
const RESULTS = path.join(__dirname, '.results');
const PART = 4 * 1024 * 1024;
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
// Picks files with the next file chooser that the click opens
const pickWith = async (page, button, files) => {
  const [chooser] = await Promise.all([page.waitForEvent('filechooser'), button.click()]);
  await chooser.setFiles(files);
};
const save = (name, b64) => { fs.mkdirSync(RESULTS, { recursive: true }); const f = path.join(RESULTS, name); fs.writeFileSync(f, Buffer.from(b64, 'base64')); return f; };
// A picture drawn in the page (draw: the body of a function of g, w, h), saved to disk
const drawn = async (page, name, w, h, draw, type = 'image/png') => save(name, await page.evaluate(async ([w, h, draw, type]) => {
  const c = Object.assign(document.createElement('canvas'), { width: w, height: h });
  const g = c.getContext('2d');
  new Function('g', 'w', 'h', draw)(g, w, h);
  const b = new Uint8Array(await (await new Promise((r) => c.toBlob(r, type, 0.92))).arrayBuffer());
  let s = '';
  for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode(...b.subarray(i, i + 0x8000));
  return btoa(s);
}, [w, h, draw, type]));
// The File tools results: [{ name, type, size, w, h, text }]
const results = (page) => page.evaluate(async () => Promise.all(window.FileTools.results().map(async (f) => {
  const out = { name: f.name, type: f.type, size: f.size };
  if (/^image\//.test(f.type)) { const b = await createImageBitmap(f); out.w = b.width; out.h = b.height; }
  if (/^text\//.test(f.type)) out.text = await f.text();
  return out;
})));
const ivFor = (n, meta = false) => { const v = Buffer.alloc(12); v[0] = meta ? 1 : 0; v.writeUInt32BE(n, 8); return v; };
const seal = (key, iv, data) => {
  const c = crypto.createCipheriv('aes-128-gcm', key, iv);
  return Buffer.concat([c.update(data), c.final(), c.getAuthTag()]);
};
async function makeLink(request, ip, files) {
  const key = crypto.randomBytes(16);
  const all = Buffer.concat(files.map((f) => f.data));
  const meta = seal(key, ivFor(0, true), Buffer.from(JSON.stringify({ files: files.map((f) => ({ name: f.name, type: f.type, size: f.data.length })) }))).toString('base64url');
  const headers = { 'X-Forwarded-For': ip };
  const c = await (await request.post('/api/drop', { headers, data: { size: all.length, hours: 1, meta } })).json();
  for (let n = 0; n < Math.max(1, Math.ceil(all.length / PART)); n++) {
    const r = await request.put(`/api/drop/${c.id}/${n}`, { headers: { ...headers, 'X-Drop-Token': c.token, 'Content-Type': 'application/octet-stream' }, data: seal(key, ivFor(n), all.subarray(n * PART, (n + 1) * PART)) });
    expect(r.ok()).toBe(true);
  }
  return `/d/${c.id}#${key.toString('base64url')}`;
}

// ---------- 1. Magic eraser ----------
test('magic eraser: what is rubbed over is filled in from around it, the rest of the photo stays the same', async ({ browser }) => {
  test.setTimeout(180000);
  const a = await open(browser, 'Eraser');
  // A grey-green wall with a red box in the middle
  const file = await drawn(a.page, 'wall.png', 480, 360, "g.fillStyle='#7a9a7a'; g.fillRect(0,0,w,h); for (let x=0;x<w;x+=24){g.fillStyle='#6f8f6f'; g.fillRect(x,0,12,h);} g.fillStyle='#e01010'; g.fillRect(200,140,80,80);");
  const dlg = await ftools(a.page, 'img', 'erase');
  await expect(dlg.locator('[data-pane=erase]')).toContainText('nothing is uploaded');
  await pickWith(a.page, dlg.locator('[data-s8=pick]'), file);
  await expect(dlg.locator('.ft-state')).toHaveText('Paint over what should go first.');
  await expect(dlg.locator('[data-s8=go]')).toBeDisabled();
  // Rub over the box (a few strokes in the photo's own pixels)
  await a.page.evaluate(() => { for (let y = 135; y <= 225; y += 15) window.Super8.panes.erase.mark([[195, y], [285, y]], 30); });
  await dlg.locator('[data-s8=go]').click();
  await expect(dlg.locator('.ft-state')).toHaveText('Done. Rub over more to erase more, or save the photo.', { timeout: 150000 });
  const px = await a.page.evaluate(() => {
    const c = window.Super8.panes.erase.photo();
    const g = c.getContext('2d');
    const at = (x, y) => [...g.getImageData(x, y, 1, 1).data.slice(0, 3)];
    return { mid: at(240, 180), corner: at(18, 10), w: c.width, h: c.height };
  });
  expect(px.w).toBe(480);
  // No red left where the box was: the wall's colours instead
  expect(px.mid[0]).toBeLessThan(170);
  expect(px.mid[1]).toBeGreaterThan(90);
  // Untouched parts are exactly the photo
  expect(px.corner).toEqual([122, 154, 122]);
  // Undo brings the box back, then Erase it again is not needed to save the erased one
  await dlg.locator('[data-s8=undo]').click();
  expect(await a.page.evaluate(() => window.Super8.panes.erase.photo().getContext('2d').getImageData(240, 180, 1, 1).data[0])).toBeGreaterThan(200);
  await a.page.evaluate(() => { for (let y = 135; y <= 225; y += 15) window.Super8.panes.erase.mark([[195, y], [285, y]], 30); });
  await dlg.locator('[data-s8=go]').click();
  await expect.poll(() => a.page.evaluate(() => window.Super8.panes.erase.photo().getContext('2d').getImageData(240, 180, 1, 1).data[0]), { timeout: 60000 }).toBeLessThan(170);
  await expect(dlg.locator('[data-s8=save]')).toBeEnabled();
  await dlg.locator('[data-s8=save]').click();
  await expect(dlg.locator('.ft-state')).toHaveText('Done: 1 pictures.');
  const out = await results(a.page);
  expect(out).toEqual([expect.objectContaining({ name: 'wall (erased).jpg', type: 'image/jpeg', w: 480, h: 360 })]);
  expect(a.errors).toEqual([]);
});

// ---------- 2. Sticker maker ----------
test('sticker maker: a person cut out with a white border, 512 × 512 WebP under 100 KB, words on it; or the whole photo', async ({ browser }) => {
  test.setTimeout(180000);
  const a = await open(browser, 'Stickers');
  const dlg = await ftools(a.page, 'img', 'sticker');
  await pickWith(a.page, dlg.locator('[data-s8=pick]'), path.join(FIX, 'portrait.jpg'));
  await dlg.locator('[data-s8=words]').fill('Hello!');
  await dlg.locator('[data-s8=go]').click();
  await expect(dlg.locator('.ft-state')).toContainText('Done: 1 stickers', { timeout: 150000 });
  const out = await results(a.page);
  expect(out).toEqual([expect.objectContaining({ name: 'portrait (sticker).webp', type: 'image/webp', w: 512, h: 512 })]);
  expect(out[0].size).toBeLessThanOrEqual(100 * 1024);
  const look = await a.page.evaluate(async () => {
    const b = await createImageBitmap(window.FileTools.results()[0]);
    const c = Object.assign(document.createElement('canvas'), { width: 512, height: 512 });
    const g = c.getContext('2d');
    g.drawImage(b, 0, 0);
    const d = g.getImageData(0, 0, 512, 512).data;
    let clear = 0, white = 0;
    for (let i = 3; i < d.length; i += 4) { if (d[i] < 10) clear++; else if (d[i - 1] > 240 && d[i - 2] > 240 && d[i - 3] > 240) white++; }
    return { corner: d[3], clear: clear / (512 * 512), white: white / (512 * 512) };
  });
  expect(look.corner).toBeLessThan(10); // see-through around the person
  expect(look.clear).toBeGreaterThan(0.15);
  expect(look.white).toBeGreaterThan(0.01); // the border (and the words)
  // The whole photo in a rounded square, without the AI
  await dlg.locator('[data-s8=whole]').check();
  await dlg.locator('[data-s8=words]').fill('');
  await dlg.locator('[data-s8=go]').click();
  await expect(dlg.locator('.ft-state')).toContainText('Done: 1 stickers', { timeout: 30000 });
  expect((await results(a.page))[0]).toEqual(expect.objectContaining({ w: 512, h: 512 }));
  expect(a.errors).toEqual([]);
});

// ---------- 3. Photo to cartoon ----------
test('photo to cartoon: cartoon keeps colour with ink lines, comic and pencil sketch are black and white', async ({ browser }) => {
  test.setTimeout(120000);
  const a = await open(browser, 'Cartoon');
  const dlg = await ftools(a.page, 'img', 'cartoon');
  for (const [kind, label] of [['cartoon', 'Cartoon'], ['comic', 'Comic'], ['sketch', 'Pencil sketch']]) {
    if (kind === 'cartoon') await pickWith(a.page, dlg.locator('[data-s8=pick]'), path.join(FIX, 'portrait.jpg'));
    await dlg.locator('[data-s8=kind]').selectOption(kind);
    await dlg.locator('[data-s8=go]').click();
    await expect(dlg.locator('.ft-state')).toHaveText('Done: 1 pictures.', { timeout: 60000 });
    const out = await results(a.page);
    expect(out[0].name).toBe(`portrait (${label}).jpg`);
    const grey = await a.page.evaluate(async () => {
      const b = await createImageBitmap(window.FileTools.results()[0]);
      const c = Object.assign(document.createElement('canvas'), { width: b.width, height: b.height });
      const g = c.getContext('2d');
      g.drawImage(b, 0, 0);
      const d = g.getImageData(0, 0, c.width, c.height).data;
      let col = 0, dark = 0;
      for (let i = 0; i < d.length; i += 4) { if (Math.max(d[i], d[i + 1], d[i + 2]) - Math.min(d[i], d[i + 1], d[i + 2]) > 30) col++; if (d[i] + d[i + 1] + d[i + 2] < 120) dark++; }
      return { colour: col / (d.length / 4), dark: dark / (d.length / 4) };
    });
    if (kind === 'cartoon') expect(grey.colour).toBeGreaterThan(0.2);
    else expect(grey.colour).toBeLessThan(0.02);
    expect(grey.dark).toBeGreaterThan(0.005); // ink lines
  }
  expect(a.errors).toEqual([]);
});

// ---------- 4. Screenshot in a frame ----------
test('screenshot in a frame: a tall screenshot gets a phone, a wide one a laptop, on the chosen background', async ({ browser }) => {
  const a = await open(browser, 'Frames');
  const tall = await drawn(a.page, 'Screenshot_phone.png', 540, 1170, "g.fillStyle='#ffcc00'; g.fillRect(0,0,w,h);");
  const wide = await drawn(a.page, 'Screenshot_pc.png', 1280, 720, "g.fillStyle='#00aaff'; g.fillRect(0,0,w,h);");
  const dlg = await ftools(a.page, 'img', 'mockup');
  await pickWith(a.page, dlg.locator('[data-s8=pick]'), [tall, wide]);
  await dlg.locator('[data-back=ocean]').click();
  await expect(dlg.locator('[data-back=ocean]')).toHaveAttribute('aria-pressed', 'true');
  await dlg.locator('[data-s8=go]').click();
  await expect(dlg.locator('.ft-state')).toHaveText('Done: 2 pictures.');
  const out = await results(a.page);
  expect(out.map((f) => f.name)).toEqual(['Screenshot_phone (framed).png', 'Screenshot_pc (framed).png']);
  expect(out[0].h).toBeGreaterThan(1170);
  expect(out[1].w).toBeGreaterThan(1280);
  const kinds = await a.page.evaluate(() => [window.Super8.frameFor(540, 1170), window.Super8.frameFor(1280, 720), window.Super8.frameFor(1000, 900), window.Super8.frameFor(800, 1000)]);
  expect(kinds).toEqual(['phone', 'laptop', 'browser', 'tablet']);
  // The background's corner is the ocean colour; the screenshot is in the middle, untouched
  const px = await a.page.evaluate(async () => {
    const b = await createImageBitmap(window.FileTools.results()[0]);
    const c = Object.assign(document.createElement('canvas'), { width: b.width, height: b.height });
    const g = c.getContext('2d');
    g.drawImage(b, 0, 0);
    return { corner: [...g.getImageData(2, 2, 1, 1).data], mid: [...g.getImageData(c.width / 2, c.height / 2, 1, 1).data] };
  });
  px.corner.slice(0, 3).forEach((v, i) => expect(Math.abs(v - [31, 162, 255][i])).toBeLessThan(4));
  expect(px.mid.slice(0, 3)).toEqual([255, 204, 0]);
  expect(a.errors).toEqual([]);
});

// ---------- 5. Business card to contact ----------
test('business card: the card is read on the device, the details filled in to check, saved as a .vcf contact', async ({ browser }) => {
  test.setTimeout(180000);
  const a = await open(browser, 'Cards');
  const card = await drawn(a.page, 'card.png', 1050, 600, `g.fillStyle='#fff'; g.fillRect(0,0,w,h); g.fillStyle='#111';
    g.font='bold 64px Arial'; g.fillText('Sara Haddad', 60, 120);
    g.font='40px Arial'; g.fillText('Marketing Director', 60, 185); g.fillText('Blue Sky Trading LLC', 60, 245);
    g.fillText('+962 79 555 1234', 60, 380); g.fillText('sara@bluesky.com', 60, 440); g.fillText('www.bluesky.com', 60, 500);`);
  const dlg = await ftools(a.page, 'file', 'card');
  await expect(dlg.locator('[data-pane=card]')).toContainText('business card');
  await pickWith(a.page, dlg.locator('[data-s8=pick]'), card);
  await expect(dlg.locator('.ft-state')).toHaveText('Check the details, then save the contact.', { timeout: 150000 });
  await expect(dlg.locator('[data-f=name]')).toHaveValue('Sara Haddad');
  await expect(dlg.locator('[data-f=title]')).toHaveValue('Marketing Director');
  await expect(dlg.locator('[data-f=org]')).toHaveValue('Blue Sky Trading LLC');
  await expect(dlg.locator('[data-f=tel]')).toHaveValue('+962795551234');
  await expect(dlg.locator('[data-f=email]')).toHaveValue('sara@bluesky.com');
  await expect(dlg.locator('[data-f=url]')).toHaveValue('www.bluesky.com');
  // The person can correct a detail before saving
  await dlg.locator('[data-f=adr]').fill('Amman, Jordan');
  await dlg.locator('[data-s8=save]').click();
  const out = await results(a.page);
  expect(out[0].name).toBe('Sara Haddad.vcf');
  expect(out[0].text).toContain('FN:Sara Haddad');
  expect(out[0].text).toContain('N:Haddad;Sara;;;');
  expect(out[0].text).toContain('TEL;TYPE=CELL:+962795551234');
  expect(out[0].text).toContain('EMAIL;TYPE=INTERNET:sara@bluesky.com');
  expect(out[0].text).toContain('URL:https://www.bluesky.com');
  expect(out[0].text).toContain('ADR;TYPE=WORK:;;Amman\\, Jordan;;;;');
  // Arabic cards too
  const ar = await a.page.evaluate(() => window.Super8.parseCard('شركة النور للتجارة\nأحمد محمد علي\nمدير المبيعات\n+966 50 123 4567\nahmad@alnoor.sa'));
  expect(ar).toEqual(expect.objectContaining({ name: 'أحمد محمد علي', org: 'شركة النور للتجارة', title: 'مدير المبيعات', tels: ['+966501234567'], email: 'ahmad@alnoor.sa' }));
  expect(a.errors).toEqual([]);
});

// ---------- 6. Meeting notes ----------
test('meeting notes: the words heard become a summary, the to-dos and the full text with times, in a text file', async ({ browser }) => {
  const a = await open(browser, 'Notes');
  // Whisper itself is too big for the tests: ai.js's subtitles() answers with what it would have heard
  await a.page.evaluate(() => {
    const cues = [
      { from: 0, to: 4, text: 'Good morning everyone, thanks for coming to the launch meeting.' },
      { from: 4, to: 9, text: 'The new website version is ready and the tests have passed this week.' },
      { from: 9, to: 14, text: 'We will send the press release by Friday.' },
      { from: 14, to: 19, text: 'Sara needs to call the printing company tomorrow about the posters.' },
      { from: 19, to: 24, text: 'The coffee machine on the second floor is working again.' },
    ];
    window.Ai = { subtitles: async (f, opts, onStep) => { onStep('Listening… 50%', 0.5); return { text: cues.map((c) => c.text).join(' '), cues }; }, plainSummary: (text) => '• ' + text.split('. ')[1] };
  });
  const wav = Buffer.alloc(44 + 1600);
  wav.write('RIFF', 0); wav.writeUInt32LE(36 + 1600, 4); wav.write('WAVEfmt ', 8); wav.writeUInt32LE(16, 16); wav.writeUInt16LE(1, 20); wav.writeUInt16LE(1, 22);
  wav.writeUInt32LE(8000, 24); wav.writeUInt32LE(16000, 28); wav.writeUInt16LE(2, 32); wav.writeUInt16LE(16, 34); wav.write('data', 36); wav.writeUInt32LE(1600, 40);
  const dlg = await ftools(a.page, 'av', 'notes');
  await expect(dlg.locator('[data-s8=go]')).toBeDisabled();
  await pickWith(a.page, dlg.locator('[data-s8=pick]'), { name: 'launch.wav', mimeType: 'audio/wav', buffer: wav });
  await dlg.locator('[data-s8=go]').click();
  await expect(dlg.locator('.ft-state')).toHaveText('Done. The notes are below and in a text file.');
  const todo = dlg.locator('[data-o=todo] li');
  await expect(todo).toHaveText(['We will send the press release by Friday.', 'Sara needs to call the printing company tomorrow about the posters.']);
  await expect(dlg.locator('[data-o=sum]')).toContainText('website');
  await expect(dlg.locator('[data-o=full]')).toContainText('[0:09] We will send the press release by Friday.');
  const out = await results(a.page);
  expect(out).toHaveLength(1);
  expect(out[0].name).toBe('launch (notes).txt');
  expect(out[0].text).toMatch(/== Summary ==[\s\S]*== To-do ==\n☐ We will send the press release by Friday\.\n☐ Sara needs[\s\S]*== Full text ==\n\[0:00\] Good morning/);
  // The to-dos in other languages
  const more = await a.page.evaluate(() => window.Super8.todos('شكرا للجميع. لازم نرسل التقرير قبل يوم الخميس. الطقس جميل اليوم. Tenemos que revisar el contrato mañana por la tarde.'));
  expect(more).toEqual(['لازم نرسل التقرير قبل يوم الخميس.', 'Tenemos que revisar el contrato mañana por la tarde.']);
  expect(a.errors).toEqual([]);
});

// ---------- 7. Compare two files ----------
test('compare two files: two Word versions, what was added in green and what was removed in red, and a report', async ({ browser }) => {
  const a = await open(browser, 'Compare');
  const dlg = await ftools(a.page, 'file', 'compare');
  await pickWith(a.page, dlg.locator('[data-s8=a]'), path.join(FIX, 's8-old.docx'));
  await expect(dlg.locator('[data-s8=go]')).toBeDisabled();
  await pickWith(a.page, dlg.locator('[data-s8=b]'), path.join(FIX, 's8-new.docx'));
  await dlg.locator('[data-s8=go]').click();
  await expect(dlg.locator('.s8-count')).toHaveText('6 words added, 1 removed');
  const box = dlg.locator('.s8-diff');
  await expect(box.locator('del')).toHaveText(['100']);
  await expect(box.locator('ins')).toHaveText(['120', 'Late payment adds a fee.']);
  await expect(box).toContainText('Contract between A and B.');
  const out = await results(a.page);
  expect(out[0].name).toBe('s8-old → s8-new.html');
  expect(out[0].text).toContain('<del>100</del>');
  // The same text twice
  await pickWith(a.page, dlg.locator('[data-s8=b]'), path.join(FIX, 's8-old.docx'));
  await dlg.locator('[data-s8=go]').click();
  await expect(dlg.locator('.s8-count')).toHaveText('The two files have the same text.');
  await expect(box).toBeHidden();
  // Plain text, and a long file with one change: only the changes and a few lines around them
  const many = Array.from({ length: 200 }, (_, i) => `Line number ${i + 1} of the notes.`);
  const r = await a.page.evaluate(([x, y]) => window.Super8.compareTexts(x, y, true), [many.join('\n'), many.map((l, i) => (i === 99 ? 'Line number 100 of the new notes.' : l)).join('\n')]);
  expect(r.added).toBe(1);
  expect(r.removed).toBe(0);
  expect(r.html).toContain('<ins>new </ins>');
  expect(r.html).toContain('97 lines the same');
  expect(a.errors).toEqual([]);
});

// ---------- 8. PowerPoint previews ----------
test('PowerPoint: slides with their titles, bullet points, pictures, tables and colours, in Preview and on a link page', async ({ browser, request }) => {
  const deck = fs.readFileSync(path.join(FIX, 's8-deck.pptx'));
  const a = await open(browser, 'Slides');
  const shown = await a.page.evaluate(async (b64) => {
    await loadScript('/office.js?v=2');
    const bin = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
    const el = await window.OfficePreview.render(new Blob([bin]), 'deck.pptx', '');
    const box = document.createElement('div');
    box.style.cssText = 'position:fixed;left:0;top:0;width:800px;z-index:99999;display:block;visibility:visible';
    document.documentElement.appendChild(box);
    box.appendChild(el);
    const slides = [...el.querySelectorAll('.ppt-slide')];
    const red = [...el.querySelectorAll('span')].find((s) => s.textContent === 'Red bold note');
    return {
      n: slides.length,
      texts: slides.map((s) => s.textContent),
      bullets: [...slides[1].querySelectorAll('.ppt-p')].map((p) => p.textContent),
      pic: !!slides[1].querySelector('img[src^="blob:"]'),
      cells: [...slides[2].querySelectorAll('td')].map((c) => c.textContent),
      red: red && getComputedStyle(red).color, bold: red && getComputedStyle(red).fontWeight,
      ratio: slides[0].getBoundingClientRect().width / slides[0].getBoundingClientRect().height,
      title: slides[0].querySelector('.ppt-el').getBoundingClientRect().top - slides[0].getBoundingClientRect().top,
    };
  }, deck.toString('base64'));
  expect(shown.n).toBe(3);
  expect(shown.texts[0]).toContain('Quarterly results');
  expect(shown.texts[0]).toContain('OmniBeam team, December');
  expect(shown.texts[1]).toContain('What we did');
  expect(shown.bullets).toEqual(['What we did', '• Faster links', '• Seven new tools']);
  expect(shown.pic).toBe(true);
  expect(shown.cells).toEqual(['Users', '1200', 'Links', '340']);
  expect(shown.red).toBe('rgb(192, 0, 0)');
  expect(shown.bold).toBe('700');
  expect(shown.ratio).toBeCloseTo(4 / 3, 1);
  expect(shown.title).toBeGreaterThan(0); // placed where the layout puts the title
  expect(await a.page.evaluate(() => previewKind({ name: 'deck.pptx' }))).toBe('office');
  // On a share link's page
  const url = await makeLink(request, '203.0.113.181', [{ name: 'deck.pptx', type: 'application/vnd.openxmlformats-officedocument.presentationml.presentation', data: deck }]);
  const context = await browser.newContext();
  devices.push({ close: () => context.close() });
  await context.addInitScript(() => localStorage.setItem('omnibeam-lang', 'en'));
  await context.route(/^https?:\/\/(?!localhost[:/])/, (route) => route.abort());
  const p = await context.newPage();
  const errors = [];
  p.on('pageerror', (e) => errors.push(e.message));
  await p.goto(url);
  await p.locator('#drop-files li').first().locator('.pv', { hasText: 'Preview' }).click();
  await expect(p.locator('#drop-view-body .ppt-slide')).toHaveCount(3);
  await expect(p.locator('#drop-view-body .ppt-slide').first()).toContainText('Quarterly results');
  expect(errors).toEqual([]);
  expect(a.errors).toEqual([]);
});

// ---------- Words ----------
test('the new words are in all 19 languages, How to Use has the eight tips everywhere, and What\'s new lists them', async () => {
  const keys = JSON.parse(fs.readFileSync(path.join(__dirname, 'upgrades-1218.keys.json'), 'utf8'));
  const langs = fs.readdirSync(path.join(ROOT, 'public/lang')).filter((f) => f.endsWith('.js'));
  expect(langs.length).toBe(19);
  for (const f of langs) {
    const pack = require(path.join(ROOT, 'public/lang', f));
    for (const k of keys) {
      expect(pack.strings[k], `${f}: ${k}`).toBeTruthy();
      for (const ph of k.match(/\{\w+\}/g) || []) expect(pack.strings[k], `${f}: ${k}`).toContain(ph);
    }
  }
  // Every word super8.js shows is translated
  const src = fs.readFileSync(path.join(ROOT, 'public/super8.js'), 'utf8');
  const ar = require(path.join(ROOT, 'public/lang/ar.js')).strings;
  for (const m of src.matchAll(/\bt\('((?:[^'\\]|\\.)*)'/g)) expect(ar[m[1].replace(/\\'/g, "'")], m[1]).toBeTruthy();
  // The link page has its own words for slides
  const get = fs.readFileSync(path.join(ROOT, 'public/get.js'), 'utf8');
  const codes = langs.map((f) => f.replace('.js', ''));
  expect(get.split('"This presentation has no slides to show."').length - 1).toBeGreaterThanOrEqual(codes.length);
  const info = fs.readFileSync(path.join(ROOT, 'public/parts/info.html'), 'utf8');
  const tips = ['Magic eraser:', 'Sticker maker:', 'Photo to cartoon:', 'Screenshot in a frame:', 'Business card to contact:', 'Meeting notes:', 'Compare two files:', 'PowerPoint previews:'];
  for (const tip of tips) {
    expect(info).toContain(`<span class="em">${tip}</span>`);
    expect(ar[tip], tip).toBeTruthy();
  }
  for (const code of [...codes, 'en']) {
    const page = fs.readFileSync(path.join(ROOT, 'public/pages', code, 'how-to-use.html'), 'utf8');
    for (const id of ['magic-eraser', 'sticker-maker', 'photo-to-cartoon', 'screenshot-frame', 'business-card', 'meeting-notes', 'compare-files', 'powerpoint-preview']) {
      expect(page.split(`<details id="${id}">`).length - 1, `${code}: ${id}`).toBe(1);
    }
  }
  const news = fs.readFileSync(path.join(ROOT, 'public/news.js'), 'utf8');
  for (const tip of tips) expect(news).toContain(`how: "${tip}"`);
});
