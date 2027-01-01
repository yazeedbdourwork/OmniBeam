// Eight "super upgrades" of 2026-12-13: a PDF signed by link (sign.html, esign.js, /api/sign), a folder turned into a
// mini website (site.js, /api/site, /w/), AI on the device (ai.js: ask a file, subtitles, find a photo), video
// messages with the face (record.js -> a share link that plays at once), printing from a phone on a paired
// computer (print.js, the desktop app's omnibeam-print), and finding a lost phone (lost.js, LostPhone.java). The AI
// models themselves are not downloaded here (no outside network in the tests): their helpers are checked instead.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { test, expect } = require('@playwright/test');
const { openDevice, card, menu } = require('./helpers');

const ROOT = path.join(__dirname, '..');
const SHIM = fs.readFileSync(path.join(ROOT, 'apps/android/app/src/main/assets/omnibeam-app.js'), 'utf8');
const WINDOWS_UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36 OmniBeamApp/1.8.0 Windows';
const PHONE_UA = 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36';
const ANDROID_UA = `${PHONE_UA} OmniBeamApp/1.8.0`;

let devices = [];
test.afterEach(async () => {
  for (const d of devices) await d.close();
  devices = [];
});
const open = async (browser, name, opts = {}) => { const d = await openDevice(browser, name, opts); devices.push(d); return d; };
const pairing = (secret, name) => ({ secret, name, at: Date.now(), seen: Date.now(), auto: false, trusted: false });
const newSecret = () => crypto.randomBytes(32).toString('hex');
const paired = (s, name) => ({ 'omnibeam-paired': JSON.stringify([pairing(s, name)]) });
async function more(page, name) {
  await card(page, name);
  await page.evaluate((n) => openActions([...peers.values()].find((p) => p.info.name === n)), name);
  const dlg = page.locator('#dlg-actions');
  await expect(dlg).toBeVisible();
  return dlg;
}
// A small one-page PDF, made in the page with pdf-lib
const makePdf = (page) => page.evaluate(async () => {
  await loadScript('/pdf-lib.js?v=1.17.1');
  const doc = await PDFLib.PDFDocument.create();
  const p = doc.addPage([400, 500]);
  p.drawText('Contract: please sign below', { x: 40, y: 450, size: 16 });
  return Array.from(await doc.save());
});

// ---------- 1. Sign a PDF by link ----------
test('sign by link: the other person signs on the link page and the signed PDF comes back', async ({ browser, request }) => {
  const a = await open(browser, 'Sign Sender');
  const bytes = await makePdf(a.page);
  // From the ⋯ menu
  await menu(a.page, 'menu-esign');
  await expect(a.page.locator('#dlg-esign')).toBeVisible();
  await a.page.evaluate(() => document.querySelector('#dlg-esign').close());
  const link = await a.page.evaluate(async (bytes) => {
    const f = new File([new Uint8Array(bytes)], 'contract.pdf', { type: 'application/pdf' });
    return window.ESign.create(f, 'Dana', 'Page 1 please', 72);
  }, bytes);
  expect(link.url).toMatch(/\/s\/[A-Za-z0-9_-]+#[A-Za-z0-9_-]+$/);
  // The server only keeps it encrypted: no file name in what it stores or says
  const info = await (await request.get(`/api/sign/${link.id}`)).json();
  expect(info.state || '').toBe('');
  expect(JSON.stringify(info)).not.toContain('contract');
  expect((await request.get(`/api/sign/${link.id}/signed`)).status()).toBe(404);

  // The signer: a plain browser, no OmniBeam device
  const ctx = await browser.newContext();
  await ctx.route(/^https?:\/\/(?!localhost[:/])/, (route) => route.abort());
  const s = await ctx.newPage();
  const errors = [];
  s.on('pageerror', (e) => errors.push(e.message));
  const res = await s.goto(link.url.replace(/^https?:\/\/[^/]+/, ''));
  expect(res.headers()['x-robots-tag']).toContain('noindex');
  await expect(s.locator('#sg-from')).toContainText('Dana');
  await expect(s.locator('#sg-note')).toContainText('Page 1 please');
  await s.locator('#sg-type').fill('Sam Signer');
  await s.locator('#sg-name').fill('Sam Signer');
  await expect(s.locator('#sg-page')).toBeVisible();
  const box = await s.locator('#sg-page').boundingBox();
  await s.locator('#sg-page').click({ position: { x: box.width * 0.5, y: box.height * 0.8 } });
  await s.locator('#sg-send').click();
  await expect(s.locator('#sg-done')).toBeVisible({ timeout: 30000 });
  expect(errors).toEqual([]);
  // Signed once: the page says so the next time
  await s.reload();
  await expect(s.locator('#sg-status')).toContainText('Sam Signer');
  await ctx.close();

  // Back on the sender's device: the answer, and the signed PDF
  const fresh = await a.page.evaluate(() => window.ESign.check());
  expect(fresh.length).toBe(1);
  expect(fresh[0].state).toBe('signed');
  expect(fresh[0].by).toBe('Sam Signer');
  const out = await a.page.evaluate(async () => {
    const f = await window.ESign.getSigned(window.ESign.list()[0]);
    const b = new Uint8Array(await f.arrayBuffer());
    return { name: f.name, head: String.fromCharCode(...b.slice(0, 5)), size: b.length };
  });
  expect(out.head).toBe('%PDF-');
  expect(out.name).toBe('contract (signed).pdf');
  expect(out.size).toBeGreaterThan(bytes.length);
  // The sender deletes it: gone for everyone
  await a.page.evaluate(() => fetch(`/api/sign/${window.ESign.list()[0].id}`, { method: 'DELETE', headers: { 'X-Sign-Token': window.ESign.list()[0].token } }));
  expect((await request.get(`/api/sign/${link.id}`)).status()).toBe(404);
});

test('sign by link: "I won\'t sign" tells the sender, only once, and the link needs its key', async ({ browser, request }) => {
  const a = await open(browser, 'Decline Sender');
  const bytes = await makePdf(a.page);
  const link = await a.page.evaluate(async (bytes) => {
    await loadScript('/esign.js?v=1');
    return window.ESign.create(new File([new Uint8Array(bytes)], 'offer.pdf', { type: 'application/pdf' }), 'Lee', '', 24);
  }, bytes);
  const ctx = await browser.newContext();
  const s = await ctx.newPage();
  // Without the part after #, the page can't open it
  await s.goto(link.url.replace(/^https?:\/\/[^/]+/, '').replace(/#.*/, ''));
  await expect(s.locator('#sg-status')).toContainText('incomplete');
  await s.close();
  const s2 = await ctx.newPage();
  await s2.goto(link.url.replace(/^https?:\/\/[^/]+/, ''));
  await s2.locator('#sg-name').fill('Robin');
  await s2.locator('#sg-no').click();
  await s2.locator('#sg-why').fill('The price is wrong');
  await s2.locator('#sg-no-send').click();
  await expect(s2.locator('#sg-status')).toContainText("won't sign", { timeout: 20000 });
  await ctx.close();
  // A second answer is refused
  const again = await request.post(`/api/sign/${link.id}/no`, { headers: { 'X-Sign-By': 'AAAA' }, data: '' });
  expect(again.ok()).toBe(false);
  const fresh = await a.page.evaluate(() => window.ESign.check());
  expect(fresh[0].state).toBe('no');
  expect(fresh[0].by).toBe('Robin');
  expect(fresh[0].why).toBe('The price is wrong');
  // Deleting needs the owner's token
  expect((await request.delete(`/api/sign/${link.id}`, { headers: { 'X-Sign-Token': 'wrong' } })).ok()).toBe(false);
  expect((await request.get('/api/sign/zzzzzzzzzzzz')).status()).toBe(404);
});

// ---------- 2. A folder as a website ----------
test('website from a folder: live at once in a locked-down sandbox, updated at the same link, no password pages', async ({ browser, request }) => {
  const a = await open(browser, 'Site Maker');
  const site = await a.page.evaluate(async () => {
    await loadScript('/site.js?v=2');
    const mk = (p, body, type) => { const f = new File([body], p.split('/').pop(), { type }); Object.defineProperty(f, 'webkitRelativePath', { value: p }); return f; };
    const prep = await window.Site.prepare([
      mk('trip/index.html', '<!doctype html><html><head><title>Trip</title><link rel="stylesheet" href="css/s.css"></head><body><h1>Our trip</h1><img src="pic.png"></body></html>', 'text/html'),
      mk('trip/css/s.css', 'h1{color:red}', 'text/css'),
      mk('trip/pic.png', new Uint8Array([137, 80, 78, 71]), 'image/png'),
    ]);
    const item = await window.Site.publish(prep, 7);
    return { name: prep.name, made: prep.made, item };
  });
  expect(site.name).toBe('trip');
  expect(site.made).toBe(false);
  const base = site.item.url.replace(/^https?:\/\/[^/]+/, '');
  expect(base).toMatch(/^\/w\/[A-Za-z0-9_-]+\/$/);
  const home = await request.get(base);
  expect(home.status()).toBe(200);
  const csp = home.headers()['content-security-policy'];
  expect(csp).toContain('sandbox');
  expect(csp).toContain("connect-src 'none'");
  expect(csp).toContain("form-action 'none'");
  expect(home.headers()['x-robots-tag']).toContain('noindex');
  const html = await home.text();
  expect(html).toContain('<h1>Our trip</h1>');
  expect(html).toContain('never type passwords here');
  expect(await (await request.get(`${base}css/s.css`)).text()).toBe('h1{color:red}');
  expect((await request.get(`${base}nope.html`)).status()).toBe(404);

  // A new version at the same link
  const upd = await a.page.evaluate(async (old) => {
    const prep = await window.Site.prepare([new File(['<html><body><h1>Version two</h1></body></html>'], 'index.html', { type: 'text/html' })]);
    return window.Site.publish(prep, 7, old);
  }, site.item);
  expect(upd.url).toBe(site.item.url);
  expect(await (await request.get(base)).text()).toContain('Version two');

  // Photos only: a page listing them is made
  const made = await a.page.evaluate(async () => (await window.Site.prepare([new File([new Uint8Array([1, 2])], 'a.jpg', { type: 'image/jpeg' })])).made);
  expect(made).toBe(true);
  // A page with a password box: refused in the page, and by the server too
  const refused = await a.page.evaluate(async () => window.Site.prepare([new File(['<form><input type="password"></form>'], 'index.html', { type: 'text/html' })]));
  expect(typeof refused).toBe('string');
  const raw = await a.page.evaluate(async () => {
    const files = [{ p: 'index.html', f: new File(['<input type=password>'], 'index.html') }];
    const r = await fetch('/api/site', { method: 'POST', headers: { 'Content-Type': 'application/octet-stream', 'X-Site-Days': '1' }, body: window.Site.bundle(files) });
    return { status: r.status, body: await r.json() };
  });
  expect(raw.status).toBe(400);
  expect(raw.body.error).toBe('password');
  // Deleted by its owner
  await a.page.evaluate((l) => fetch(`/api/site/${l.id}`, { method: 'DELETE', headers: { 'X-Site-Token': l.token } }), site.item);
  expect((await request.get(base)).status()).toBe(404);
});

// ---------- 3. Print from a phone on a paired computer ----------
const printerApp = (context) => context.addInitScript(() => {
  window.__printed = [];
  window.OmniBeamApp = {
    platform: 'windows',
    show() {}, notify() {}, progress() {}, onNotif() {}, onAction() {}, onFiles() {},
    print: async (o) => {
      if (o.a === 'printers') return { ok: true, list: [{ name: 'Office Laser', label: 'Office Laser', default: true }, { name: 'PDF', label: 'Save as PDF' }] };
      window.__printed.push({ name: o.name, pages: (o.pages || []).length, text: o.text || '', printer: o.printer, copies: o.copies, silent: o.silent });
      return { ok: true };
    },
  };
});
test('print from the phone: the computer asks, prints with its app, and "always" prints the next ones by itself', async ({ browser }) => {
  const s = newSecret();
  const pc = await open(browser, 'Print PC', { userAgent: WINDOWS_UA, storage: paired(s, 'Print Phone'), setup: printerApp });
  const ph = await open(browser, 'Print Phone', { userAgent: PHONE_UA, touch: true, storage: paired(s, 'Print PC') });
  const dlg = await more(ph.page, 'Print PC');
  await expect(dlg.locator('[data-act=print]')).toBeVisible();
  await expect(dlg.locator('[data-act=print] span')).toHaveText('Print on this computer');
  await ph.page.evaluate(() => document.querySelector('#dlg-actions').close());
  const send = (text) => ph.page.evaluate(async (text) => {
    await loadScript('/print.js?v=1');
    const peer = [...peers.values()].find((p) => p.info.name === 'Print PC');
    peer.sendFiles([new File([text], 'list.txt', { type: 'text/plain' })], { print: true });
  }, text);
  await send('Milk\nBread\n');
  const pdlg = pc.page.locator('#dlg-print');
  await expect(pdlg).toBeVisible({ timeout: 30000 });
  await expect(pdlg.locator('#pr-title')).toContainText('Print Phone');
  await expect(pdlg.locator('.pr-printer option')).toHaveCount(2);
  await pdlg.locator('.pr-copies').fill('2');
  await pdlg.locator('.pr-always input').check();
  await pdlg.locator('[data-act=print]').click();
  await expect.poll(() => pc.page.evaluate(() => window.__printed.length)).toBe(1);
  const job = await pc.page.evaluate(() => window.__printed[0]);
  expect(job.text).toContain('Bread');
  expect(job.printer).toBe('Office Laser');
  expect(job.copies).toBe(2);
  await expect(ph.page.locator('#toast')).toContainText('is printing it', { timeout: 20000 });
  // Kept in Received files too
  expect(await pc.page.evaluate(() => History.items.some((f) => f.name === 'list.txt'))).toBe(true);
  // The next one prints with no question
  await send('Eggs\n');
  await expect.poll(() => pc.page.evaluate(() => window.__printed.length), { timeout: 30000 }).toBe(2);
  expect(await pc.page.evaluate(() => window.__printed[1].silent)).toBe(true);
});

// ---------- 4. Find my phone ----------
const located = (context) => Promise.all([context.grantPermissions(['geolocation']), context.setGeolocation({ latitude: 31.9539, longitude: 35.9106, accuracy: 25 })]);
test('find my phone: its last place on a map, and a ring with a message until someone taps Found it', async ({ browser }) => {
  const s = newSecret();
  const pc = await open(browser, 'Finder PC', { storage: paired(s, 'Lost Phone') });
  const ph = await open(browser, 'Lost Phone', { userAgent: PHONE_UA, touch: true, storage: { ...paired(s, 'Finder PC'), 'omnibeam-findme': '1' }, setup: located });
  // On the phone: the setting in Settings, Privacy
  expect(await ph.page.evaluate(() => document.querySelector('#findme-on').checked)).toBe(true);
  await card(pc.page, 'Lost Phone');
  await menu(pc.page, 'menu-lost');
  const dlg = pc.page.locator('#dlg-lost');
  await expect(dlg).toBeVisible();
  await expect(dlg.locator('.lost-what')).toContainText('Last place', { timeout: 30000 });
  await expect(dlg.locator('.lost-map .lost-pin')).toHaveCount(1);
  // 2026-12-14: the answer takes "Asking…" away
  await expect(dlg.locator('.lost-what')).not.toContainText('Asking');
  // 2026-12-14: opens in Google Maps at the exact place
  await expect(dlg.getByRole('link', { name: 'Open in Maps' }).last()).toHaveAttribute('href', /^https:\/\/www\.google\.com\/maps\/search\/\?api=1&query=31\.9539\d*,35\.9106/);
  const where = await pc.page.evaluate(() => Object.values(JSON.parse(localStorage.getItem('omnibeam-lastplace')))[0]);
  expect(where.lat).toBeCloseTo(31.9539, 3);
  expect(where.lon).toBeCloseTo(35.9106, 3);
  // Ring it with a message
  await dlg.locator('.lost-msg').fill('This is Dana\'s phone. Please call 079 000 0000');
  await dlg.getByRole('button', { name: 'Ring it and show the message' }).click();
  const screen = ph.page.locator('.lost-screen');
  await expect(screen).toBeVisible({ timeout: 20000 });
  await expect(screen).toContainText('Please call 079 000 0000');
  // 2026-12-14: the alarm plays on the page's own audio (unlocked by a tap), not a new one that iPhone keeps silent
  expect(await ph.page.evaluate(() => !!audioCtx)).toBe(true);
  await screen.locator('button').click();
  await expect(screen).toBeHidden();
  await expect(pc.page.locator('#toast')).toContainText('was found', { timeout: 20000 });

  // Turned off on the phone: it says so instead of its place
  await ph.page.evaluate(() => { localStorage.setItem('omnibeam-findme', '0'); });
  await dlg.getByRole('button', { name: 'Locate it now' }).click();
  await expect(dlg.locator('.lost-what')).toContainText('turned off', { timeout: 20000 });
});

test('find my phone: a rough place (±400 m) gets more exact by itself when the GPS finds the phone', async ({ browser }) => {
  const s = newSecret();
  const pc = await open(browser, 'Exact Finder', { storage: paired(s, 'Rough Phone') });
  const rough = (context) => Promise.all([context.grantPermissions(['geolocation']), context.setGeolocation({ latitude: 31.95, longitude: 35.91, accuracy: 400 })]);
  const ph = await open(browser, 'Rough Phone', { userAgent: PHONE_UA, touch: true, storage: { ...paired(s, 'Exact Finder'), 'omnibeam-findme': '1' }, setup: rough });
  await card(pc.page, 'Rough Phone');
  await menu(pc.page, 'menu-lost');
  const dlg = pc.page.locator('#dlg-lost');
  await expect(dlg.locator('.lost-what')).toContainText('±400 m', { timeout: 30000 });
  // The GPS gets a fix: the window shows the exact place without asking again
  await ph.page.context().setGeolocation({ latitude: 31.9539, longitude: 35.9106, accuracy: 8 });
  await expect(dlg.locator('.lost-what')).toContainText('±8 m', { timeout: 40000 });
});

test('find my phone: a phone that does not answer says so instead of Asking… for ever', async ({ browser }) => {
  const s = newSecret();
  const pc = await open(browser, 'Quiet Finder', { storage: paired(s, 'Quiet Phone') });
  // The phone's Find my phone part never answers (like Safari in the background)
  const quiet = (context) => context.route('**/lost.js*', (route) => route.fulfill({ contentType: 'application/javascript', body: 'window.Lost = { onMsg() {}, hello() {}, setOn() {}, isOn: () => true };' }));
  await open(browser, 'Quiet Phone', { userAgent: PHONE_UA, touch: true, storage: paired(s, 'Quiet Finder'), setup: quiet });
  await card(pc.page, 'Quiet Phone');
  await menu(pc.page, 'menu-lost');
  const dlg = pc.page.locator('#dlg-lost');
  await expect(dlg.locator('.lost-what')).toContainText('Asking');
  await expect(dlg.locator('.lost-what')).toContainText('No answer from Quiet Phone', { timeout: 40000 });
});

test('find my phone in the Android app: the alarm over the lock screen and the place from Android', async ({ browser }) => {
  const s = newSecret();
  const android = (context) => Promise.all([
    context.addInitScript(() => {
      window.__sent = [];
      window.OmniBeamNative = {
        postMessage(x) {
          const m = JSON.parse(x);
          window.__sent.push(m);
          if (m.t === 'where') setTimeout(() => window.OmniBeamNative.onmessage({ data: JSON.stringify({ t: 'where-res', id: m.id, res: { ok: true, lat: 48.8584, lon: 2.2945, acc: 12, at: Date.now() } }) }), 0);
        },
      };
    }),
    context.addInitScript(SHIM),
  ]);
  const pc = await open(browser, 'App Finder', { storage: paired(s, 'App Phone') });
  const ph = await open(browser, 'App Phone', { userAgent: ANDROID_UA, touch: true, storage: { ...paired(s, 'App Finder'), 'omnibeam-findme': '1' }, setup: android });
  await card(pc.page, 'App Phone');
  await pc.page.evaluate(() => loadScript('/lost.js?v=4').then(() => window.Lost.open()));
  await expect.poll(() => pc.page.evaluate(() => (Object.values(JSON.parse(localStorage.getItem('omnibeam-lastplace') || '{}'))[0] || {}).lat), { timeout: 30000 }).toBeCloseTo(48.8584, 3);
  await pc.page.locator('#dlg-lost').getByRole('button', { name: 'Ring it and show the message' }).click();
  await expect.poll(() => ph.page.evaluate(() => window.__sent.some((m) => m.t === 'lost' && !m.stop && m.from === 'App Finder'))).toBe(true);
  // "Found it" on Android's own screen (LostPhone.java) reaches the page, which tells the computer
  await ph.page.evaluate(() => window.OmniBeamNative.onmessage({ data: JSON.stringify({ t: 'lost-found' }) }));
  await expect(pc.page.locator('#toast')).toContainText('was found', { timeout: 20000 });
  expect(await ph.page.evaluate(() => window.__sent.some((m) => m.t === 'lost' && m.stop))).toBe(true);
});

// ---------- 5. Video messages ----------
test('video message: the ⋯ menu item, the face bubble option, and a link that plays at once with comments', async ({ browser }) => {
  const a = await open(browser, 'Video Laptop');
  // Its own network, so links made by earlier tests don't hit the 20-links-an-hour limit
  await a.page.context().setExtraHTTPHeaders({ 'X-Forwarded-For': '203.0.113.213' });
  await expect.poll(() => a.page.evaluate(() => !!document.querySelector('#menu-vmsg'))).toBe(true);
  await menu(a.page, 'menu-vmsg');
  const rec = a.page.locator('#dlg-record');
  await expect(rec).toBeVisible();
  await expect(rec.locator('#rec-cam')).toBeAttached();
  await a.page.evaluate(() => document.querySelector('#dlg-record').close());
  // The link: made the way record.js makes it (7 days, comments on, the video-message mark)
  await a.page.evaluate(() => window.OmniLink.share([new File([new Uint8Array(4000)], 'Video message.webm', { type: 'video/webm' })], { vmsg: true, talk: true, hours: 168 }));
  await expect(a.page.locator('#link-done')).toBeVisible({ timeout: 60000 });
  const url = (await a.page.locator('#link-url').textContent()).replace(/^https?:\/\/[^/]+/, '');
  const ctx = await browser.newContext();
  const v = await ctx.newPage();
  await v.goto(url);
  await expect(v.locator('h1')).toHaveText('A video message for you', { timeout: 20000 });
  await expect(v).toHaveTitle(/A video message for you/);
  await ctx.close();
});

// ---------- 6. AI on the device (the parts that don't need the models) ----------
test('AI on the device: menu items, the photo search button, subtitles timing and text passages', async ({ browser }) => {
  const a = await open(browser, 'AI Laptop');
  for (const id of ['menu-ai', 'menu-esign', 'menu-site', 'menu-lost']) await expect(a.page.locator(`#${id}`)).toBeAttached();
  const r = await a.page.evaluate(async () => {
    await loadScript('/ai.js?v=7');
    const A = window.Ai;
    const srt = A.toSrt([{ from: 0.5, to: 2, text: 'Hello there' }, { from: 61.25, to: 3725.5, text: 'Bye' }]);
    const parts = A.passages([{ page: 1, text: 'One sentence here. '.repeat(400) }]);
    // The summary without a model: no code, no line twice, from across the file (2026-12-13: a Python book)
    const book = 'Learn Python The Hard Way. 3 4 print "I could have code like this." % (binary, do_not) 5 6 print x 7 print y 8 9 print "I said: %r." '
      + 'Make sure you install Python 2, not Python 3. This book will teach you to program by doing small exercises and typing in code. '
      + 'Make sure you install Python 2, not Python 3. You run that from the shell like this: $ python ex1.py. '
      + 'Each exercise teaches one new idea and asks you to type the code exactly. Later exercises cover functions, loops, lists and dictionaries in Python. '
      + 'In the end you will build a small game and a simple website with what you learned.';
    const sum = A.plainSummary(book);
    return { srt, n: parts.length, able: typeof A.able(), sum };
  });
  const lines = r.sum.split('\n');
  expect(lines[0]).toMatch(/^Main topics: python/);
  expect(lines.filter((l) => /Python 2, not Python 3/.test(l))).toHaveLength(1);
  expect(r.sum).not.toMatch(/print "|%|\$ python/);
  expect(r.sum).toContain('small game');
  expect(r.srt).toContain('00:00:00,500 --> 00:00:02,000');
  expect(r.srt).toContain('00:01:01,250 --> 01:02:05,500');
  expect(r.n).toBeGreaterThan(5);
  expect(r.able).toBe('boolean');
  // The Ask window opens with no model downloaded yet
  await menu(a.page, 'menu-ai');
  await expect(a.page.locator('#dlg-aiask')).toBeVisible();
  // The model files' host is allowed by the page's Content Security Policy, and the runtime is served from here
  const res = await a.page.request.get('/');
  expect(res.headers()['content-security-policy']).toContain('https://huggingface.co');
  expect((await a.page.request.get('/ai/load.mjs?v=1')).status()).toBe(200);
  expect((await a.page.request.head('/ai/ort-wasm-simd-threaded.asyncify.wasm')).status()).toBe(200);
});

// ---------- 7. The apps, the words in 20 languages, How to Use, What's new ----------
test('the apps: printing in the desktop app and the lost-phone screen in the Android app (1.8.0)', async () => {
  const v = JSON.parse(fs.readFileSync(path.join(ROOT, 'apps/version.json'), 'utf8'));
  expect(v.version.localeCompare('1.8.0', 'en', { numeric: true })).toBeGreaterThanOrEqual(0);
  expect(v.androidVersionCode).toBeGreaterThanOrEqual(10);
  const main = fs.readFileSync(path.join(ROOT, 'apps/windows/main.js'), 'utf8');
  expect(main).toContain("ipcMain.handle('omnibeam-print'");
  expect(main).toContain('getPrintersAsync');
  expect(fs.readFileSync(path.join(ROOT, 'apps/windows/preload.js'), 'utf8')).toContain("print: (o) => ipcRenderer.invoke('omnibeam-print'");
  const and = path.join(ROOT, 'apps/android/app/src/main');
  expect(fs.existsSync(path.join(and, 'java/site/omnibeam/app/LostPhone.java'))).toBe(true);
  const manifest = fs.readFileSync(path.join(and, 'AndroidManifest.xml'), 'utf8');
  expect(manifest).toContain('android:name=".LostPhone"');
  expect(manifest).toContain('USE_FULL_SCREEN_INTENT');
  expect(fs.readFileSync(path.join(and, 'java/site/omnibeam/app/Bridge.java'), 'utf8')).toContain('case "lost":');
});

test("the new words are in all 20 languages, How to Use has the eight new entries, and What's new lists them", async ({ request }) => {
  const keys = JSON.parse(fs.readFileSync(path.join(__dirname, 'upgrades-1213.keys.json'), 'utf8'));
  const langs = fs.readdirSync(path.join(ROOT, 'public/lang')).filter((f) => f.endsWith('.js'));
  expect(langs.length).toBe(19);
  for (const f of langs) {
    const pack = require(path.join(ROOT, 'public/lang', f));
    for (const k of keys) {
      expect(pack.strings[k], `${f}: ${k}`).toBeTruthy();
      for (const ph of k.match(/\{\w+\}/g) || []) expect(pack.strings[k], `${f}: ${k}`).toContain(ph);
    }
  }
  const ids = ['sign-by-link', 'video-message', 'folder-website', 'ask-a-file', 'find-photo', 'print-from-phone', 'find-my-phone'];
  for (const code of ['', '/ar', '/ja', '/fa']) {
    const html = await (await request.get(`${code}/how-to-use`)).text();
    for (const id of ids) expect(html, `${code} ${id}`).toContain(`id="${id}"`);
  }
  const news = fs.readFileSync(path.join(ROOT, 'public/news.js'), 'utf8');
  expect(news).toContain('Find your lost phone');
  expect((fs.readFileSync(path.join(ROOT, 'public/app.js'), 'utf8').match(/const NEWS_ID = '([\w-]+)'/) || [])[1] >= '2026-12-13').toBe(true); // a later NEWS_ID is fine (dates compare as text)
  // The video message heading on the link page, in every language
  const get = fs.readFileSync(path.join(ROOT, 'public/get.js'), 'utf8');
  expect((get.match(/"A video message for you": /g) || []).length).toBe(19);
});
