// Seven upgrades (2026-12-10), from what people ask for on other file-sharing sites: a message and a cover on a
// share link's page; comments and Approve on its files; Keep longer; View only links; videos that play with their
// subtitles (.srt / .vtt of the same name); finding received photos by the words in them; a deadline on request
// links. And their words in all 20 languages, and How to Use.
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const { test, expect } = require('@playwright/test');
const { openDevice, menu } = require('./helpers');

let devices = [];
test.afterEach(async () => {
  for (const d of devices) await d.close();
  devices = [];
});
// The links here come from addresses of their own (DROP_LINKS_PER_HOUR is per network)
const open = async (browser, name, ip, opts = {}) => {
  const d = await openDevice(browser, name, opts);
  devices.push(d);
  if (ip) await d.page.context().setExtraHTTPHeaders({ 'X-Forwarded-For': ip });
  return d;
};
// A page of its own (no OmniBeam device) for the person who opens a link
// Blob URLs the page made (fetch can't read blob: here: the pages' Content Security Policy)
const BLOBS = () => {
  const make = URL.createObjectURL;
  window.__blobs = new Map();
  URL.createObjectURL = (b) => { const u = make(b); window.__blobs.set(u, b); return u; };
};
const blobText = (page, sel) => page.locator(sel).evaluate((el) => window.__blobs.get(el.src).text());
const visitor = async (browser, ip) => {
  const context = await browser.newContext();
  await context.addInitScript(BLOBS);
  await context.route(/^https?:\/\/(?!localhost[:/])/, (route) => route.abort());
  if (ip) await context.setExtraHTTPHeaders({ 'X-Forwarded-For': ip });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  devices.push({ close: () => context.close() });
  return { page, errors };
};

function png(w, h) {
  const tab = [];
  for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; tab[n] = c >>> 0; }
  const crc = (b) => { let c = ~0; for (const x of b) c = tab[(c ^ x) & 255] ^ (c >>> 8); return (~c) >>> 0; };
  const chunk = (type, data) => {
    const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
    const body = Buffer.concat([Buffer.from(type), data]);
    const sum = Buffer.alloc(4); sum.writeUInt32BE(crc(body));
    return Buffer.concat([len, body, sum]);
  };
  const raw = Buffer.alloc((w * 3 + 1) * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const o = y * (w * 3 + 1) + 1 + x * 3; raw[o] = x & 255; raw[o + 1] = y & 255; raw[o + 2] = 160; }
  const head = Buffer.alloc(13); head.writeUInt32BE(w); head.writeUInt32BE(h, 4); head[8] = 8; head[9] = 2;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', head), chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}
// A short real WebM video, made in the page (a canvas recorded for about a second)
const webm = async (page) => Buffer.from(await page.evaluate(async () => {
  const c = Object.assign(document.createElement('canvas'), { width: 160, height: 120 });
  const g = c.getContext('2d');
  const rec = new MediaRecorder(c.captureStream(15), { mimeType: 'video/webm' });
  const parts = [];
  rec.ondataavailable = (e) => parts.push(e.data);
  const done = new Promise((r) => { rec.onstop = r; });
  rec.start();
  for (let i = 0; i < 15; i++) { g.fillStyle = `hsl(${i * 20}, 80%, 50%)`; g.fillRect(0, 0, 160, 120); await new Promise((r) => setTimeout(r, 66)); }
  rec.stop();
  await done;
  const buf = new Uint8Array(await new Blob(parts).arrayBuffer());
  let s = '';
  for (const b of buf) s += String.fromCharCode(b);
  return btoa(s);
}), 'base64');
const SRT = '1\r\n00:00:00,500 --> 00:00:02,000\r\nHello from the subtitles\r\n\r\n2\r\n00:00:02,100 --> 00:00:03,000\r\nSecond line\r\n';

async function makeLink(page, files, setup = async () => {}) {
  // The dialog of the last link is still open (it's modal: the ⋯ menu can't be reached behind it)
  await page.evaluate(() => { const d = document.querySelector('#dlg-link'); if (d.open) d.close(); });
  await menu(page, 'btn-link');
  const dlg = page.locator('#dlg-link');
  await expect(dlg).toBeVisible();
  await setup(dlg);
  const chooser = page.waitForEvent('filechooser');
  await dlg.locator('[data-act=pick]').click();
  await (await chooser).setFiles(files);
  await expect(page.locator('#link-done')).toBeVisible({ timeout: 60000 });
  return (await page.locator('#link-url').textContent()).replace(/^https?:\/\/[^/]+/, '');
}

test('a message and a cover on the link page, and View only: previews but no download', async ({ browser, request }) => {
  const a = await open(browser, 'Cover Laptop', '203.0.113.121');
  const photo = { name: 'beach.png', mimeType: 'image/png', buffer: png(400, 240) };
  const text = { name: 'notes.txt', mimeType: 'text/plain', buffer: Buffer.from('Notes for the trip\n'.repeat(5)) };
  const url = await makeLink(a.page, [photo, text], async (dlg) => {
    await dlg.locator('#link-msg').fill('Here are the photos from Saturday\nSee you soon');
    await dlg.locator('#link-cover').check();
    await dlg.locator('#link-view').check();
    await expect(dlg.locator('#link-view-note')).toBeVisible();
    await expect(dlg.locator('#link-max')).toBeDisabled();
  });
  await expect(a.page.locator('#link-summary')).toContainText('View only');
  await expect(a.page.locator('#link-list .fsize').first()).toContainText('View only');
  // The options are cleared for the next link
  await expect(a.page.locator('#link-msg')).toHaveValue('');
  await expect(a.page.locator('#link-view')).not.toBeChecked();
  const id = url.split('/')[2].split('#')[0];

  const v = await visitor(browser, '203.0.113.122');
  await v.page.goto(url);
  await expect(v.page.locator('#drop-msg')).toHaveText('Here are the photos from Saturday\nSee you soon');
  await expect(v.page.locator('#drop-cover')).toBeVisible();
  expect(await v.page.locator('#drop-cover').evaluate((img) => img.naturalWidth)).toBe(400);
  await expect(v.page.locator('#drop-status')).toContainText('View only: the sender turned off downloads.');
  await expect(v.page.locator('#drop-get')).toBeHidden();
  // Previews still work
  await v.page.locator('#drop-files li').nth(1).locator('.pv').click();
  await expect(v.page.locator('#drop-view-body pre')).toContainText('Notes for the trip');
  // The server: no key for part downloads, no whole download, but ranges (previews) are fine
  const info = await (await request.get(`/api/drop/${id}`)).json();
  expect(info.view).toBe(true);
  expect(info.k).toBeUndefined();
  expect((await request.get(`/api/drop/${id}/data`)).status()).toBe(403);
  expect((await request.get(`/api/drop/${id}/data`, { headers: { 'X-Range': 'bytes=0-99' } })).status()).toBe(206);
  // The message and cover are in the encrypted meta: the server never has them in the clear
  expect(JSON.stringify(info)).not.toContain('Saturday');
  expect(a.errors).toEqual([]);
  expect(v.errors).toEqual([]);
});

test('comments and Approve on a link: encrypted, listed on the page, read by the sender', async ({ browser, request }) => {
  const a = await open(browser, 'Talk Laptop', '203.0.113.131');
  const photo = { name: 'logo.png', mimeType: 'image/png', buffer: png(64, 64) };
  const doc = { name: 'brief.txt', mimeType: 'text/plain', buffer: Buffer.from('The brief\n') };
  const url = await makeLink(a.page, [photo, doc], async (dlg) => { await dlg.locator('#link-talk').check(); });
  const id = url.split('/')[2].split('#')[0];

  const v = await visitor(browser, '203.0.113.132');
  await v.page.goto(url);
  const talk = v.page.locator('#drop-talk');
  await expect(talk).toBeVisible();
  await expect(talk.locator('#talk-empty')).toBeVisible();
  // A name is needed
  await talk.locator('#talk-text').fill('Make the logo bigger please');
  await talk.locator('#talk-send').click();
  await expect(talk.locator('#talk-name')).toBeFocused();
  await talk.locator('#talk-name').fill('Yara');
  await talk.locator('#talk-file').selectOption({ label: 'logo.png' });
  await talk.locator('#talk-send').click();
  await expect(talk.locator('#talk-state')).toHaveText('✓ Comment sent.');
  await expect(talk.locator('.talk-list li')).toHaveCount(1);
  await expect(talk.locator('.talk-list li').first()).toContainText('Yara');
  await expect(talk.locator('.talk-list li').first()).toContainText('on logo.png');
  await expect(talk.locator('.talk-list li').first()).toContainText('Make the logo bigger please');
  // Tapping "on logo.png" opens that file
  await talk.locator('.talk-list .goto').click();
  await expect(v.page.locator('#drop-view-body img')).toBeVisible();
  // From the preview: Comment takes the comment to this file
  await v.page.locator('#drop-view-talk').click();
  await expect(v.page.locator('#drop-view')).toBeHidden();
  await expect(talk.locator('#talk-file')).toHaveValue('0');
  await expect(talk.locator('#talk-text')).toBeFocused();
  // Approve all files
  await talk.locator('#talk-file').selectOption('-1');
  await talk.locator('#talk-ok').click();
  await expect(talk.locator('#talk-state')).toHaveText('✓ Thanks. The sender sees that you approved.');
  await expect(talk.locator('.talk-list li.ok')).toHaveText(/✓ Yara approved these files\./);
  // The name is remembered for the next comment
  await v.page.reload();
  await expect(v.page.locator('#talk-name')).toHaveValue('Yara');
  await expect(v.page.locator('.talk-list li')).toHaveCount(2);

  // What the server keeps can't be read: no names or words in it
  const list = await (await request.get(`/api/drop/${id}/c`)).json();
  expect(list.list).toHaveLength(2);
  expect(JSON.stringify(list)).not.toMatch(/Yara|logo|bigger/);
  // A link made without comments takes none
  const other = await makeLink(a.page, [doc]);
  const otherId = other.split('/')[2].split('#')[0];
  expect((await request.post(`/api/drop/${otherId}/c`, { data: { c: 'A'.repeat(60) } })).status()).toBe(404);

  // The sender: counts under Your links, and the comments themselves
  await a.page.evaluate(() => document.querySelector('#dlg-link').close());
  await menu(a.page, 'btn-link');
  const row = a.page.locator('#link-list .item').filter({ hasText: 'logo.png and 1 more' });
  await expect(row.locator('.fsize')).toContainText('Comments: 2', { timeout: 20000 });
  await expect(row.locator('.fsize')).toContainText('Approved: 1');
  await row.locator('[data-act=talk-one]').click();
  await expect(row.locator('.link-talk .talk-item')).toHaveCount(2);
  await expect(row.locator('.link-talk .talk-item').first()).toContainText('Yara · on logo.png');
  await expect(row.locator('.link-talk .talk-item').first()).toContainText('Make the logo bigger please');
  await expect(row.locator('.link-talk .talk-item.ok')).toContainText('✓ Yara approved these files.');
  expect(a.errors).toEqual([]);
  expect(v.errors).toEqual([]);
});

test('Keep longer: the same link works for more days', async ({ browser, request }) => {
  const a = await open(browser, 'Keep Laptop', '203.0.113.141');
  const url = await makeLink(a.page, [{ name: 'plan.txt', mimeType: 'text/plain', buffer: Buffer.from('plan') }]);
  const id = url.split('/')[2].split('#')[0];
  const before = (await (await request.get(`/api/drop/${id}`)).json()).expires;
  const row = a.page.locator('#link-list .item').filter({ hasText: 'plan.txt' });
  await row.locator('[data-act=keep-one]').click();
  await expect(row.locator('.link-keep button')).toHaveText(['1 day', '7 days']) // (30 days only where links may last that long: DROP_MAX_HOURS=720);
  await row.locator('.link-keep [data-hours="168"]').click();
  await expect(a.page.locator('#toast')).toContainText('The link now works until');
  const after = (await (await request.get(`/api/drop/${id}`)).json()).expires;
  expect(after - Date.now()).toBeGreaterThan(167 * 3600000);
  expect(after).toBeGreaterThan(before);
  await expect(a.page.locator('#link-list .item').filter({ hasText: 'plan.txt' }).locator('.fsize')).toContainText(/16[78] h left/);
  // Only the sender
  expect((await request.post(`/api/drop/${id}/extend`, { data: { hours: 24 } })).status()).toBe(403);
  expect(a.errors).toEqual([]);
});

test('subtitles: a video plays with the .srt of the same name, in Preview and on the link page', async ({ browser }) => {
  const a = await open(browser, 'Film Laptop', '203.0.113.151', { setup: (ctx) => ctx.addInitScript(BLOBS) });
  // SRT to WebVTT, and which subtitle files belong to a video
  const unit = await a.page.evaluate(() => ({
    vtt: Subs.vtt(new TextEncoder().encode('﻿1\r\n00:00:01,250 --> 00:00:02,000\r\nHi\r\n')),
    latin: Subs.vtt(new Uint8Array([0x31, 0x0a, 0x30, 0x30, 0x3a, 0x30, 0x30, 0x3a, 0x30, 0x31, 0x2c, 0x30, 0x30, 0x30, 0x20, 0x2d, 0x2d, 0x3e, 0x20, 0x30, 0x30, 0x3a, 0x30, 0x30, 0x3a, 0x30, 0x32, 0x2c, 0x30, 0x30, 0x30, 0x0a, 0x43, 0x61, 0x66, 0xe9])),
    found: Subs.find({ name: 'Trip/film.mp4' }, [{ name: 'film.srt', size: 10 }, { name: 'film.ar.srt', size: 10 }, { name: 'other.srt', size: 10 }, { name: 'film.mp4' }]).map((x) => x.name),
  }));
  expect(unit.vtt).toBe('WEBVTT\n\n1\n00:00:01.250 --> 00:00:02.000\nHi\n');
  expect(unit.latin).toContain('Café');
  expect(unit.found).toEqual(['film.srt', 'film.ar.srt']);
  const video = { name: 'film.webm', mimeType: 'video/webm', buffer: await webm(a.page) };
  const srt = { name: 'film.srt', mimeType: 'application/x-subrip', buffer: Buffer.from(SRT) };
  // In Preview of received files (media.js): a received video and its .srt
  const track = await a.page.evaluate(async ({ v, s }) => {
    const from = (b64, type) => new Blob([Uint8Array.from(atob(b64), (c) => c.charCodeAt(0))], { type });
    History.items.unshift({ name: 'film.srt', size: s.length, mime: 'application/x-subrip', from: 'Test', at: Date.now(), blob: from(s, 'application/x-subrip') });
    const f = { name: 'film.webm', size: 1, mime: 'video/webm', from: 'Test', at: Date.now(), blob: from(v, 'video/webm') };
    await loadMedia();
    await media('preview')(f);
    const el = await new Promise((r) => { const t0 = Date.now(); const go = () => { const x = document.querySelector('#dlg-preview video track'); if (x || Date.now() - t0 > 10000) r(x); else setTimeout(go, 100); }; go(); });
    return el ? { kind: el.kind, text: await window.__blobs.get(el.src).text() } : null;
  }, { v: video.buffer.toString('base64'), s: Buffer.from(SRT).toString('base64') });
  expect(track.kind).toBe('subtitles');
  expect(track.text).toContain('00:00:00.500 --> 00:00:02.000');
  expect(track.text).toContain('Hello from the subtitles');
  await a.page.locator('#dlg-preview [data-act=close]').click();

  // On the link page (get.js)
  const url = await makeLink(a.page, [video, srt]);
  const v = await visitor(browser, '203.0.113.152');
  await v.page.goto(url);
  await v.page.locator('#drop-files li').first().locator('.pv').click();
  const t = v.page.locator('#drop-view-body video track');
  await expect(t).toHaveCount(1, { timeout: 20000 });
  expect(await t.getAttribute('kind')).toBe('subtitles');
  const text = await blobText(v.page, '#drop-view-body video track');
  expect(text).toMatch(/^WEBVTT/);
  expect(text).toContain('Hello from the subtitles');
  // The cue shows
  await expect.poll(() => v.page.evaluate(() => document.querySelector('#drop-view-body video').textTracks[0]?.mode), { timeout: 10000 }).toBe('showing');
  expect(a.errors).toEqual([]);
  expect(v.errors).toEqual([]);
});

test('find received photos by the words in them', async ({ browser }) => {
  const a = await open(browser, 'Words Phone', null, {
    // The text reader itself is big and slow: here it "reads" the picture's name written in its first bytes
    setup: (ctx) => ctx.route(/\/ocr\.js\?v=\d+$/, (route) => route.fulfill({ contentType: 'text/javascript', body:
      'window.Ocr = { read: async (blob) => (await blob.slice(0, 0).text(), blob.size === 1111 ? "Invoice 4411\\nTOTAL 25.00 JOD" : "a cat on a sofa") };' })),
  });
  await a.page.evaluate(() => {
    const at = Date.now();
    History.items.unshift({ id: `${at}-r1`, name: 'IMG_2001.png', size: 1111, mime: 'image/png', from: 'Shop PC', at, blob: new Blob([new Uint8Array(1111)], { type: 'image/png' }) });
    History.items.unshift({ id: `${at}-r2`, name: 'IMG_2002.png', size: 2222, mime: 'image/png', from: 'Shop PC', at, blob: new Blob([new Uint8Array(2222)], { type: 'image/png' }) });
    History.save();
    // The files as kept on this device (History.sync can reload the list without the blobs above)
    History.blobOf = async (f) => new Blob([new Uint8Array(f.size)], { type: 'image/png' });
    openHistory();
  });
  const dlg = a.page.locator('#dlg-history');
  const pw = dlg.locator('.photo-words');
  await expect(pw.locator('button')).toHaveText('Search the words in 2 photos too');
  await dlg.locator('.history-search input').fill('invoice');
  await expect(dlg.locator('.history-none')).toBeVisible();
  await pw.locator('button').click();
  await expect(dlg.locator('.photo-words-state')).toHaveText('✓ Done. You can now search the words in 2 photos.');
  await expect(pw).toBeHidden();
  await expect(dlg.locator('[data-pane=received] .received .item')).toHaveCount(1);
  await expect(dlg.locator('[data-pane=received] .received .item')).toContainText('IMG_2001.png');
  // Accents and case don't matter; the words stay on this device
  await dlg.locator('.history-search input').fill('Total 25');
  await expect(dlg.locator('[data-pane=received] .received .item')).toHaveCount(1);
  await dlg.locator('.history-search input').fill('sofa');
  await expect(dlg.locator('[data-pane=received] .received .item')).toContainText('IMG_2002.png');
  expect(await a.page.evaluate(() => Object.values(JSON.parse(localStorage.getItem('omnibeam-photo-text'))).sort())).toEqual(['a cat on a sofa', 'invoice 4411 total 25.00 jod']);
  expect(a.errors).toEqual([]);
});

test('a deadline on a request link: "Send them by", and a closed page says when it closed', async ({ browser, request }) => {
  const a = await open(browser, 'Deadline Laptop', '203.0.113.161');
  await menu(a.page, 'btn-request');
  const dlg = a.page.locator('#dlg-asklink');
  await expect(dlg).toBeVisible();
  await expect(dlg.locator('#req-until-box')).toBeHidden();
  await dlg.locator('#req-hours').selectOption('until');
  await expect(dlg.locator('#req-until-box')).toBeVisible();
  const when = new Date(Date.now() + 3 * 86400000);
  when.setHours(17, 30, 0, 0);
  const local = new Date(when.getTime() - when.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
  await dlg.locator('#req-until').fill(local);
  await dlg.locator('[data-act=make]').click();
  await expect(a.page.locator('#req-summary')).toContainText('Uploads close');
  const url = (await a.page.locator('#req-url').textContent()).replace(/^https?:\/\/[^/]+/, '');
  const id = url.split('/')[2].split('#')[0];
  const info = await (await request.get(`/api/request/${id}`)).json();
  expect(info.deadline).toBe(true);
  expect(info.expires).toBe(when.getTime());

  const v = await visitor(browser, '203.0.113.162');
  await v.page.goto(url);
  await expect(v.page.locator('#drop-status')).toContainText('Send them by');
  await expect(v.page.locator('#drop-status')).toContainText(/\(\d+ days left\)|\(\d+ h left\)/);
  // After the deadline (the server's answer, shown here without waiting days)
  const closed = await visitor(browser, '203.0.113.163');
  await closed.page.route(`**/api/request/${id}`, (route) => route.fulfill({ status: 410, contentType: 'application/json', body: JSON.stringify({ error: 'ended', deadline: true, expires: Date.now() - 3600000 }) }));
  await closed.page.goto(url);
  await expect(closed.page.locator('#drop-status')).toContainText('This request closed on');
  expect(a.errors).toEqual([]);
  expect(v.errors).toEqual([]);
});

test('the new words are in all 20 languages, and How to Use has the seven new features', () => {
  const keys = JSON.parse(fs.readFileSync(path.join(__dirname, 'upgrades-1210.keys.json'), 'utf8'));
  const src = ['app.js', 'later-ui.js', 'index.html', 'parts/info.html', 'drop.js', 'request.js']
    .map((f) => fs.readFileSync(path.join(__dirname, '..', 'public', f), 'utf8')).join('\n') + fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8');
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
  // The link page and the upload page carry their own words
  for (const [file, words] of [['get.js', ['Comments', 'Write a comment', '✓ Approve', 'View only: the sender turned off downloads. Tap Preview to look at a file.', '{name} approved these files.']],
    ['put.js', ['Pick the files to send. Up to {size} at a time. Send them by {date} ({time} left).', 'This request closed on {date}. Ask the person for a new link if you still need to send files.']]]) {
    const text = fs.readFileSync(path.join(__dirname, '..', 'public', file), 'utf8');
    for (const w of words) expect(text.split(JSON.stringify(w) + ':').length - 1, `${file}: ${w}`).toBeGreaterThanOrEqual(19);
  }
  const ids = ['link-message', 'link-comments', 'keep-link-longer', 'view-only-link', 'video-subtitles', 'photo-words', 'request-deadline'];
  for (const code of ['en', ...LANGS]) {
    const page = fs.readFileSync(path.join(__dirname, '..', 'public', 'pages', code, 'how-to-use.html'), 'utf8');
    for (const id of ids) expect(page, `${code}: ${id}`).toContain(`<details id="${id}">`);
  }
});
