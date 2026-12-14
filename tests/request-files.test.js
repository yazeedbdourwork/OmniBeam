// Request files by link: this device makes a link (⋯ menu, Request files), someone with no OmniBeam opens it in any
// browser, picks files, and they arrive here in Received files, end-to-end encrypted.
const { test, expect } = require('@playwright/test');
const { openDevice, makeFile, sha, menu } = require('./helpers');

let devices = [];
test.afterEach(async () => {
  for (const d of devices) await d.close();
  devices = [];
});
const open = async (...args) => { const d = await openDevice(...args); devices.push(d); return d; };
// A plain browser with no OmniBeam set up: the person the link was sent to
async function visitor(browser, url) {
  const ctx = await browser.newContext();
  devices.push({ close: () => ctx.close() });
  await ctx.route(/^https?:\/\/(?!localhost[:/])/, (route) => route.abort());
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource|ERR_/.test(m.text())) errors.push(m.text()); });
  await page.goto(url);
  return { page, errors };
}
async function makeLink(a, { ask = '', hours, max, pin } = {}) {
  await menu(a.page, 'btn-request');
  const dlg = a.page.locator('#dlg-asklink');
  await expect(dlg).toBeVisible();
  if (ask) await a.page.fill('#req-ask', ask);
  if (hours) await a.page.selectOption('#req-hours', String(hours));
  if (max) await a.page.selectOption('#req-max', String(max));
  if (pin) await a.page.fill('#req-pin', pin);
  await dlg.locator('[data-act=make]').click();
  await expect(a.page.locator('#req-done')).toBeVisible();
  const url = await a.page.locator('#req-url').textContent();
  expect(url).toMatch(/\/r\/[A-Za-z0-9_-]{16}#[A-Za-z0-9_-]{22}$/);
  return url;
}
// The newest received files on this device, with a hash of their bytes
async function received(page, n) {
  return page.evaluate(async (n) => Promise.all(History.items.slice(0, n).map(async (f) => {
    const blob = await History.blobOf(f);
    const hash = [...new Uint8Array(await crypto.subtle.digest('SHA-256', await blob.arrayBuffer()))].map((b) => b.toString(16).padStart(2, '0')).join('');
    return { name: f.name, size: f.size, from: f.from, hash };
  })), n);
}

test('someone without OmniBeam sends files to a request link; they arrive here', async ({ browser }) => {
  const a = await open(browser, 'Yazeed PC');
  const url = await makeLink(a, { ask: 'The photos from Saturday', hours: 168, pin: '2468' });
  await expect(a.page.locator('#req-summary')).toContainText('“The photos from Saturday”');
  await expect(a.page.locator('#req-summary')).toContainText('PIN 2468');
  await expect(a.page.locator('#req-qr svg')).toBeVisible();
  const mail = decodeURIComponent(await a.page.locator('#req-email').getAttribute('href'));
  expect(mail).toContain(url);
  expect(mail).toContain('Yazeed PC asks you to send files');
  expect(mail).not.toContain('2468');
  await expect(a.page.locator('#req-list .item')).toHaveCount(1);
  await expect(a.page.locator('#req-list .fsize')).toContainText('0 uploads received');
  await a.page.locator('#dlg-asklink [data-act=close]').click();

  // The visitor: asked for the PIN, then sees who asks and for what
  const v = await visitor(browser, url);
  await expect(v.page.locator('#drop-pin')).toBeVisible();
  await v.page.fill('#drop-pin-input', '1111');
  await v.page.locator('#drop-pin button').click();
  await expect(v.page.locator('#drop-status')).toHaveText('Wrong PIN. 9 tries left.');
  await v.page.fill('#drop-pin-input', '2468');
  await v.page.locator('#drop-pin button').click();
  await expect(v.page.locator('#req-title')).toHaveText('Send files to Yazeed PC');
  await expect(v.page.locator('#req-ask')).toHaveText('The photos from Saturday');
  await expect(v.page.locator('#drop-status')).toContainText('Up to 500 MB at a time');
  await v.page.fill('#req-from', 'Sara');
  const files = [makeFile('beach.jpg', 5 * 1024 * 1024 + 123, 'image/jpeg'), makeFile('notes.txt', 2000, 'text/plain')];
  await v.page.setInputFiles('#req-input', files);
  await expect(v.page.locator('#drop-files li')).toHaveCount(2);
  await v.page.locator('#req-send').click();
  await expect(v.page.locator('#drop-status')).toHaveText('Sent ✓ Yazeed PC gets the files on their device.');
  await expect(v.page.locator('#req-more')).toBeVisible();

  // They arrive on the device that made the link, right away
  const got = a.page.locator('#dlg-received');
  await expect(got).toBeVisible({ timeout: 30000 });
  await expect(got.locator('.who')).toHaveText('Sara (request link)');
  const list = await received(a.page, 2);
  const byName = Object.fromEntries(list.map((f) => [f.name, f]));
  expect(byName['beach.jpg'].hash).toBe(sha(files[0].buffer));
  expect(byName['notes.txt'].hash).toBe(sha(files[1].buffer));
  expect(byName['beach.jpg'].from).toBe('Sara (request link)');

  // Picked up, so deleted from the server; the link shows one upload
  const r = await a.page.evaluate(async () => {
    const l = JSON.parse(localStorage.getItem('omnibeam-requests'))[0];
    return (await fetch(`/api/request/${l.id}`, { headers: { 'X-Request-Token': l.token } })).json();
  });
  expect(r.files).toHaveLength(0);
  expect(r.uploads).toBe(1);
  expect(a.errors).toEqual([]);
  expect(v.errors).toEqual([]);
});

test('files sent while OmniBeam is closed arrive when it opens; upload limit; only the owner can download', async ({ browser }) => {
  const a = await open(browser, 'Yazeed Phone');
  const url = await makeLink(a, { max: 1 });
  const id = url.match(/\/r\/([^#]+)/)[1];
  // OmniBeam closed on the requesting device
  await a.page.goto('about:blank');
  a.errors.length = 0; // the test's start-up script can't use localStorage on about:blank

  const v = await visitor(browser, url);
  await expect(v.page.locator('#req-title')).toHaveText('Send files to Yazeed Phone');
  await expect(v.page.locator('#req-ask')).toBeHidden();
  const file = makeFile('contract.pdf', 70000, 'application/pdf');
  await v.page.setInputFiles('#req-input', [file]);
  await v.page.locator('#req-send').click();
  await expect(v.page.locator('#drop-status')).toContainText('Sent ✓');
  // That was the one upload allowed
  await expect(v.page.locator('#req-more')).toBeHidden();
  const again = await visitor(browser, url);
  await expect(again.page.locator('#drop-status')).toHaveText('This request link already got all the files it allows.');
  await expect(again.page.locator('#req-form')).toBeHidden();

  // Nobody but the requesting device can download it, or even see it
  const waiting = await v.page.evaluate(async (id) => {
    const info = await fetch(`/api/request/${id}`, { headers: { 'X-Request-Token': '0'.repeat(32) } });
    return info.status;
  }, id);
  expect(waiting).toBe(403);

  // OmniBeam opens again: the file arrives
  await a.page.goto('/');
  const got = a.page.locator('#dlg-received');
  await expect(got).toBeVisible({ timeout: 30000 });
  await expect(got.locator('.who')).toHaveText('Request link');
  const [f] = await received(a.page, 1);
  expect(f.name).toBe('contract.pdf');
  expect(f.hash).toBe(sha(file.buffer));
  expect(a.errors).toEqual([]);
});

test('server: request uploads stay private and a deleted request link stops working', async ({ request }) => {
  const meta = 'A'.repeat(40);
  const made = await (await request.post('/api/request', { data: { hours: 1, max: 0, meta } })).json();
  expect(made.id).toBeTruthy();
  const up = await (await request.post(`/api/request/${made.id}/upload`, { data: { size: 10, meta: 'B'.repeat(60) } })).json();
  expect(up.part).toBe(4 * 1024 * 1024);
  expect((await request.put(`/api/drop/${up.id}/0`, { headers: { 'X-Drop-Token': up.token }, data: Buffer.alloc(26) })).status()).toBe(200);
  // Not visible as a shared link, and its data needs the request's token (not the uploader's)
  expect((await request.get(`/api/drop/${up.id}`)).status()).toBe(404);
  expect((await request.get(`/api/drop/${up.id}/data`)).status()).toBe(403);
  expect((await request.get(`/api/drop/${up.id}/data`, { headers: { 'X-Drop-Token': up.token } })).status()).toBe(403);
  const list = await (await request.get(`/api/request/${made.id}`, { headers: { 'X-Request-Token': made.token } })).json();
  expect(list.files.map((f) => f.id)).toEqual([up.id]);
  const data = await request.get(`/api/drop/${up.id}/data`, { headers: { 'X-Request-Token': made.token } });
  expect(data.status()).toBe(200);
  expect((await data.body()).length).toBe(26);
  // Downloaded once: gone
  expect((await request.get(`/api/drop/${up.id}/data`, { headers: { 'X-Request-Token': made.token } })).status()).toBe(404);
  // Delete the link: the upload page says it's gone
  expect((await request.delete(`/api/request/${made.id}`, { headers: { 'X-Request-Token': made.token } })).status()).toBe(200);
  expect((await request.get(`/api/request/${made.id}`)).status()).toBe(404);
  expect((await request.post(`/api/request/${made.id}/upload`, { data: { size: 10, meta: 'B'.repeat(60) } })).status()).toBe(404);
});

test('the request pages are translated', async ({ browser }) => {
  const a = await open(browser, 'Test PC', { storage: { 'omnibeam-lang': 'ar' } });
  await a.page.goto('/ar/');
  await a.page.locator('#btn-menu').click();
  await expect(a.page.locator('#btn-request')).toHaveText('اطلب ملفات');
  await a.page.locator('#btn-request').click();
  await expect(a.page.locator('#dlg-asklink .h3')).toHaveText('اطلب ملفات');
  await a.page.locator('#dlg-asklink [data-act=make]').click();
  await expect(a.page.locator('#req-done')).toBeVisible();
  const url = await a.page.locator('#req-url').textContent();
  expect(url).toContain('/r/');
  const ctx = await browser.newContext({ locale: 'fr-FR' });
  devices.push({ close: () => ctx.close() });
  const page = await ctx.newPage();
  await page.goto(url);
  await expect(page.locator('#req-title')).toHaveText('Envoyer des fichiers à Test PC');
  await expect(page.locator('html')).toHaveAttribute('lang', 'fr');
});

// 2026-12-14: each picked file shows a preview before it is sent (a photo, a frame of a video, or an icon)
test('the upload page shows a preview of each picked file', async ({ browser }) => {
  const a = await open(browser, 'Preview PC');
  const url = await makeLink(a);
  await a.page.locator('#dlg-asklink [data-act=close]').click();
  const v = await visitor(browser, url);
  await expect(v.page.locator('#req-title')).toHaveText('Send files to Preview PC');
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAgAAAAICAIAAABLbSncAAAAEklEQVR4nGP4z8CAFWEXHbQSACj/P8Fu7N9hAAAAAElFTkSuQmCC', 'base64');
  const webm = Buffer.from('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', 'base64');
  await v.page.setInputFiles('#req-input', [
    { name: 'red.png', mimeType: 'image/png', buffer: png },
    { name: 'clip.webm', mimeType: 'video/webm', buffer: webm },
    makeFile('report.pdf', 3000, 'application/pdf'),
  ]);
  const rows = v.page.locator('#drop-files li');
  await expect(rows).toHaveCount(3);
  await expect(rows.nth(0).locator('.ic img')).toHaveAttribute('src', /^blob:/);
  await expect(rows.nth(1).locator('.ic img')).toHaveAttribute('src', /^data:image\/jpeg/);
  await expect(rows.nth(2).locator('.ic')).toHaveText('📕');
  await expect(rows.nth(2).locator('.s')).toHaveText(/· PDF$/);
  // The picture of the photo is the photo itself, and it loads
  expect(await rows.nth(0).locator('.ic img').evaluate((i) => i.complete && i.naturalWidth)).toBe(8);
  // Removing a file keeps the others' previews
  await rows.nth(0).locator('.x').click();
  await expect(rows).toHaveCount(2);
  await expect(rows.nth(0).locator('.ic img')).toHaveAttribute('src', /^data:image\/jpeg/);
  
  expect(v.errors).toEqual([]);
});
