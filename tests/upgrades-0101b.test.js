// 2027-01-01 (b): Sign-up or RSVP form link (forms.js, /f/<id>, answers sealed for the maker only), Live quiz in a room
// (quiz.js on the big screen, /q on the phones), and three File tools (super19.js): Certificates, badges and labels from a
// list, YouTube thumbnail, Invitation card. Rarely used chat lock code moved to later-ui.js (room in app.js). Their words in
// all 20 languages, How to Use and What's new.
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
  await expect(pane.locator('[data-s19]').first()).toBeVisible({ timeout: 20000 });
  return { dlg, pane };
}

test('app.js has room again, and the chat lock still works from later-ui.js', async ({ browser }) => {
  const app = fs.readFileSync(path.join(ROOT, 'public/app.js'), 'utf8');
  expect(app.length).toBeLessThan(507 * 1024);
  expect(app).not.toContain('bioCreate() {\n      if (');
  const a = await open(browser, 'Lock');
  const ok = await a.page.evaluate(async () => {
    await loadLaterUi();
    return typeof window.LaterUi.chatLock.dialog === 'function' && typeof window.LaterUi.chatLock.bioCheck === 'function';
  });
  expect(ok).toBe(true);
  expect(a.errors).toEqual([]);
});

test('certificates from a list: one PDF, a page each, and badges and labels on A4 sheets', async ({ browser }) => {
  const a = await open(browser, 'Cert');
  const { dlg, pane } = await tool(a.page, 'pdf', 'cert');
  await pane.locator('[data-f=names]').fill('Sara Ahmad, Class 5\nOmar Ali\nمريم خالد');
  await expect(pane.locator('[data-k=count]')).toContainText('3');
  await pane.locator('[data-s19=go]').click();
  await expect(dlg.locator('text=/\\.pdf/').first()).toBeVisible({ timeout: 30000 });
  const out = await a.page.evaluate(async () => {
    const S = window.Super19;
    const people = S.namesOf('A, one\nB\nC\nD\nE\nF\nG\nH\nI', 'badges');
    const badges = await S.makeCerts({ title: 'Meet-up' }, people, 'badges', false);
    const labels = await S.makeCerts({}, S.namesOf('Ann, 1 Main St, Amman\nBob, 2 High St', 'labels'), 'labels', false);
    const certs = await S.makeCerts({ title: 'Certificate of Appreciation' }, S.namesOf('X\nY', 'certs'), 'certs', true);
    const pages = async (f) => (await window.PDFLib.PDFDocument.load(await f.arrayBuffer())).getPageCount();
    return { badges: await pages(badges[0]), labels: await pages(labels[0]), certs: await pages(certs[0]), zip: certs[1]?.name, lines: people[0].line2 };
  });
  expect(out.certs).toBe(2);
  expect(out.badges).toBe(2); // 9 badges, 8 on a sheet
  expect(out.labels).toBe(1);
  expect(out.zip).toMatch(/\.zip$/);
  expect(out.lines).toBe('one');
  expect(a.errors).toEqual([]);
});

test('YouTube thumbnail is 1280 x 720 and under 2 MB; invitation card as a picture and an A5 PDF', async ({ browser }) => {
  const a = await open(browser, 'Thumb');
  const { dlg, pane } = await tool(a.page, 'img', 'thumb');
  await pane.locator('[data-f=text]').fill('How I made *this*');
  await pane.locator('[data-s19=go]').click();
  await expect(dlg.locator('text=thumbnail.jpg').first()).toBeVisible({ timeout: 20000 });
  const out = await a.page.evaluate(async () => {
    const S = window.Super19;
    const f = await S.thumbFile({ text: 'Big *words* here\nline two', grad: 0, look: 'yw', tag: 'NEW' });
    const bmp = await createImageBitmap(f);
    const inv = await S.inviteFiles({ kind: 'wedding', size: 'portrait', names: 'Sara & Omar', head: 'You are invited', when: 'Friday 8 PM', where: 'Amman', qr: 'https://omnibeam.site/f/abc#k', qrText: 'Scan to answer' }, true);
    const b2 = await createImageBitmap(inv[0]);
    return { w: bmp.width, h: bmp.height, size: f.size, type: f.type, parts: S.partsOf('a *b* c'), inv: [b2.width, b2.height], pdf: inv[1]?.name, kinds: Object.keys(S.OCCASIONS) };
  });
  expect([out.w, out.h]).toEqual([1280, 720]);
  expect(out.size).toBeLessThan(2e6);
  expect(out.type).toBe('image/jpeg');
  expect(out.parts).toEqual([{ text: 'a ', hi: false }, { text: 'b', hi: true }, { text: ' c', hi: false }]);
  expect(out.inv).toEqual([1080, 1350]);
  expect(out.pdf).toMatch(/\(A5\)\.pdf$/);
  expect(out.kinds).toEqual(expect.arrayContaining(['wedding', 'birthday', 'eid', 'party', 'baby', 'graduation']));
  await dlg.locator('[data-tab=invite]').click();
  const inv = dlg.locator('[data-pane=invite]');
  await expect(inv.locator('[data-s19]').first()).toBeVisible({ timeout: 20000 });
  await inv.locator('[data-f=names]').fill('Lina & Sami');
  await inv.locator('[data-s19=go]').click();
  await expect(dlg.locator('text=invitation.png').first()).toBeVisible({ timeout: 20000 });
  expect(a.errors).toEqual([]);
});

test('RSVP form: make the link, answer it on another device, the maker reads the answer (the server cannot)', async ({ browser, request }) => {
  const a = await open(browser, 'Maker');
  await menu(a.page, 'menu-form');
  const dlg = a.page.locator('#dlg-forms');
  await expect(dlg).toBeVisible({ timeout: 15000 });
  await dlg.locator('[data-fm=start][data-s=rsvp]').click();
  await dlg.locator('[data-e=title]').fill('Sara turns 30');
  await dlg.locator('[data-e=max]').fill('2');
  await dlg.locator('[data-fm=make]').click();
  const link = dlg.locator('.fm-link');
  await expect(link).toContainText('/f/', { timeout: 15000 });
  const url = await link.textContent();
  const id = url.match(/\/f\/([^#]+)#/)[1];
  // The server keeps only the encrypted form
  const st = await (await request.get(`/api/form/${id}`)).json();
  expect(st.max).toBe(2);
  expect(Buffer.from(st.form, 'base64').toString('latin1')).not.toContain('Sara turns 30');

  const b = await open(browser, 'Guest');
  await b.page.goto(url.replace(/^https?:\/\/[^/]+/, ''));
  await expect(b.page.locator('#fp-title')).toHaveText('Sara turns 30', { timeout: 15000 });
  await b.page.locator('#fp-qs input[type=text]').first().fill('Omar');
  await b.page.locator('#fp-qs input[type=radio]').first().check();
  await b.page.locator('#fp-send').click();
  await expect(b.page.locator('#fp-done')).toBeVisible({ timeout: 15000 });

  await dlg.locator('[data-fm=refresh]').click();
  await expect(dlg.locator('.fm-count')).toContainText('1', { timeout: 15000 });
  await expect(dlg.locator('.fm-table')).toContainText('Omar');
  await expect(dlg.locator('.fm-count')).toContainText('1 places left');
  // Answers on the server are sealed
  const token = await a.page.evaluate(() => window.Forms.list()[0].token);
  const ans = await (await request.get(`/api/form/${id}/a`, { headers: { 'X-Form-Token': token } })).json();
  expect(ans.answers.length).toBe(1);
  expect(JSON.stringify(ans.answers[0])).not.toContain('Omar');
  // Without the token: no answers
  expect((await request.get(`/api/form/${id}/a`)).status()).toBeGreaterThanOrEqual(400);
  expect(a.errors).toEqual([]);
  expect(b.errors).toEqual([]);
});

test('live quiz: the big screen asks, two phones answer, the faster right answer wins', async ({ browser }) => {
  const a = await open(browser, 'Host');
  const pure = await a.page.evaluate(async () => {
    await loadScript('/quiz.js?v=1');
    const qs = window.Quiz.parse('Capital of Japan?\n*Tokyo\nKyoto\n\n2 + 2?\n3\n*4\n5\n\nno answers here');
    return { n: qs.length, ok: qs.map((q) => q.ok), fast: window.Quiz.score(1000, 20), slow: window.Quiz.score(19000, 20) };
  });
  expect(pure.n).toBe(2);
  expect(pure.ok).toEqual([0, 1]);
  expect(pure.fast).toBeGreaterThan(pure.slow);
  expect(pure.slow).toBeGreaterThanOrEqual(500);

  await menu(a.page, 'menu-quiz');
  const dlg = a.page.locator('#dlg-quiz');
  await expect(dlg).toBeVisible({ timeout: 15000 });
  await dlg.locator('[data-qz=new]').click();
  await dlg.locator('[data-e=title]').fill('Party quiz');
  await dlg.locator('[data-qz=paste]').click();
  await dlg.locator('[data-e=paste]').fill('Capital of Japan?\n*Tokyo\nKyoto\nOsaka');
  await dlg.locator('[data-qz=add-paste]').click();
  await dlg.locator('[data-qz=save]').click();
  await dlg.locator('[data-qz=start]').first().click();
  const code = dlg.locator('.qz-code b');
  await expect(code).toHaveText(/^\d{6}$/, { timeout: 15000 });
  const c = await code.textContent();

  const phones = [];
  for (const name of ['Lina', 'Sami']) {
    const ctx = await browser.newContext();
    devices.push({ close: () => ctx.close() });
    const p = await ctx.newPage();
    const errors = [];
    p.on('pageerror', (e) => errors.push(e.message));
    await p.goto(`/q/${c}`);
    await p.locator('#qp-name').fill(name);
    await p.locator('#qp-go').click();
    await expect(p.locator('#qp-play')).toContainText(name, { timeout: 15000 });
    phones.push({ p, errors });
  }
  await expect(dlg.locator('.qz-people span')).toHaveCount(2);
  // They are not shown as devices to send to
  await expect(a.page.locator('.device-card, .peer', { hasText: 'Lina' })).toHaveCount(0);
  await dlg.locator('[data-qz=next]').click();
  await expect(dlg.locator('.qz-text')).toHaveText('Capital of Japan?');
  await phones[0].p.locator('[data-i="0"]').click(); // Lina: right, first
  await phones[1].p.waitForTimeout(600);
  await phones[1].p.locator('[data-i="1"]').click(); // Sami: wrong
  await expect(dlg.locator('.qz-top')).toContainText('2 of 2', { timeout: 10000 });
  // Everyone answered: the answer shows by itself
  await expect(dlg.locator('.qz-tile.dim')).toHaveCount(2, { timeout: 10000 });
  await expect(phones[0].p.locator('#qp-play')).toContainText('Right!', { timeout: 10000 });
  await expect(phones[1].p.locator('#qp-play')).toContainText('Not this time');
  await dlg.locator('[data-qz=next]').click(); // scores
  await expect(dlg.locator('.qz-board li').first()).toContainText('Lina');
  await dlg.locator('[data-qz=next]').click(); // the winners (last question)
  await expect(dlg.locator('.qz-board li').first()).toContainText('Lina');
  await expect(phones[0].p.locator('#qp-play')).toContainText('The quiz is over!', { timeout: 10000 });
  for (const ph of phones) expect(ph.errors).toEqual([]);
  expect(a.errors).toEqual([]);
});

test('the new words in 20 languages, How to Use, What\'s new', async () => {
  const keys = JSON.parse(fs.readFileSync(path.join(__dirname, 'upgrades-0101b.keys.json'), 'utf8'));
  for (const code of ['ar', 'bn', 'de', 'es', 'fa', 'fr', 'hi', 'id', 'it', 'ja', 'ko', 'pl', 'pt', 'ru', 'th', 'tr', 'ur', 'vi', 'zh']) {
    const pack = fs.readFileSync(path.join(ROOT, 'public/lang', `${code}.js`), 'utf8');
    for (const k of keys) expect(pack, `${code}: ${k}`).toContain(JSON.stringify(k) + ':');
  }
  const info = fs.readFileSync(path.join(ROOT, 'public/parts/info.html'), 'utf8');
  for (const tip of ['Sign-up or RSVP form:', 'Live quiz:', 'Certificates, badges and labels:', 'YouTube thumbnail:', 'Invitation card:']) expect(info).toContain(tip);
  for (const code of ['en', 'ar', 'bn', 'de', 'es', 'fa', 'fr', 'hi', 'id', 'it', 'ja', 'ko', 'pl', 'pt', 'ru', 'th', 'tr', 'ur', 'vi', 'zh']) {
    const page = fs.readFileSync(path.join(ROOT, 'public/pages', code, 'how-to-use.html'), 'utf8');
    for (const id of ['signup-form', 'live-quiz', 'certificate-maker', 'youtube-thumbnail', 'invitation-card']) expect(page, `${code} ${id}`).toContain(`<details id="${id}">`);
  }
  const news = fs.readFileSync(path.join(ROOT, 'public/news.js'), 'utf8');
  expect(news).toContain('how: "Sign-up or RSVP form:"');
});
