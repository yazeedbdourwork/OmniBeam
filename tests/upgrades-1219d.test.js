// 2026-12-19 (d): delete for everyone, photos and files in the group chat, catch-up for a group member who was away,
// calls (share the screen, a small window, Recent calls), the team room manager, the private vault and Received
// grouped by date, type or device.
const fs = require('fs');
const path = require('path');
const { test, expect } = require('@playwright/test');
const { openDevice, card, menu } = require('./helpers');

let devices = [];
test.afterEach(async () => {
  for (const d of devices) await d.close();
  devices = [];
});
const open = async (browser, name, opts = {}) => { const d = await openDevice(browser, name, opts); devices.push(d); return d; };
const chatWith = (page, name) => page.evaluate((n) => openChat([...peers.values()].find((p) => p.info.name === n)), name);

test('delete for everyone: the message goes on both devices, only your own, only while that device is here', async ({ browser }) => {
  const a = await open(browser, 'Unsend Phone');
  const b = await open(browser, 'Unsend Laptop');
  await card(a.page, b.name);
  await card(b.page, a.name);
  await chatWith(b.page, a.name);
  await chatWith(a.page, b.name);
  const chatA = a.page.locator('#dlg-chat');
  const chatB = b.page.locator('#dlg-chat');
  await chatA.locator('textarea').fill('oops wrong chat');
  await chatA.locator('[data-act=send]').click();
  await expect(chatB.locator('.bubble.in .msg-text')).toHaveText('oops wrong chat');
  // Not on the other device's message
  await chatB.locator('.bubble.in').click({ button: 'right' });
  await expect(chatB.locator('.chat-menu [data-menu=unsend]')).toBeHidden();
  await b.page.keyboard.press('Escape');
  await chatA.locator('.bubble.out').click({ button: 'right' });
  await chatA.locator('.chat-menu [data-menu=unsend]').click();
  const ask = a.page.locator('#dlg-s10-ask');
  await expect(ask.locator('h3')).toHaveText('Delete for everyone?');
  await ask.locator('[data-act=yes]').click();
  await expect(chatA.locator('.bubble.out .chat-del')).toHaveText('🚫 You deleted this message');
  await expect(chatB.locator('.bubble.in .chat-del')).toHaveText('🚫 This message was deleted');
  expect(await b.page.evaluate(() => { Messages.load(); return Messages.items.some((m) => /oops/.test(m.text)); })).toBe(false);
  // A deleted message has no Reply, Edit or Copy
  await chatA.locator('.bubble.out').click({ button: 'right' });
  for (const k of ['unsend', 'edit', 'copy', 'reply']) await expect(chatA.locator(`.chat-menu [data-menu=${k}]`)).toBeHidden();
  expect(a.errors).toEqual([]);
  expect(b.errors).toEqual([]);
});

test('group chat: a photo to everyone, and a member who was away gets what was said when it comes back', async ({ browser }) => {
  test.setTimeout(150000);
  const [a, b, c] = [await open(browser, 'Grp A'), await open(browser, 'Grp B'), await open(browser, 'Grp C')];
  for (const x of [a, b, c]) for (const n of ['Grp A', 'Grp B', 'Grp C'].filter((n) => n !== x.name)) await card(x.page, n);
  for (const x of [a, b, c]) await x.page.evaluate(() => joinPublic('grpfl'));
  const chip = a.page.locator('#groups .group-chip');
  await expect(chip).toContainText('3 devices', { timeout: 20000 });
  // C leaves for a while
  await c.page.evaluate(() => wsSend({ type: 'leave-public' }));
  await expect(chip).toHaveCount(0, { timeout: 15000 });
  await a.page.evaluate(() => openGroup([...Groups.mine.keys()][0]));
  const g = a.page.locator('#dlg-group');
  await g.locator('textarea').fill('Dinner at 8 tonight');
  await g.locator('[data-act=send]').click();
  await g.locator('.g-file-input').setInputFiles({ name: 'menu.png', mimeType: 'image/png', buffer: Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64') });
  await expect(g.locator('.bubble.out .g-file')).toContainText('menu.png');
  await expect(g.locator('.bubble.out img.g-pic')).toHaveCount(1);
  // B (here) has both
  await b.page.evaluate(() => openGroup([...Groups.mine.keys()][0]));
  const gb = b.page.locator('#dlg-group');
  await expect(gb.locator('.bubble.in .msg-text')).toHaveText('Dinner at 8 tonight', { timeout: 15000 });
  await expect(gb.locator('.bubble.in .g-file')).toContainText('menu.png', { timeout: 15000 });
  const saved = await b.page.evaluate(async () => { const m = Groups.items([...Groups.mine.keys()][0]).find((x) => x.gf); return (await Super10.getFile(m.id))?.size; });
  expect(saved).toBe(70);
  // C comes back: A (and B) send it what it missed
  await c.page.evaluate(() => joinPublic('grpfl'));
  await expect(c.page.locator('#groups .group-chip')).toContainText('3 devices', { timeout: 20000 });
  await expect.poll(() => c.page.evaluate(() => Groups.items([...Groups.mine.keys()][0]).map((m) => m.text).sort().join('|')), { timeout: 20000 }).toBe('Dinner at 8 tonight|📎 menu.png');
  await c.page.evaluate(() => openGroup([...Groups.mine.keys()][0]));
  await expect(c.page.locator('#dlg-group .bubble.in').first()).toContainText('arrived later');
  // Sent once only: coming back again sends nothing twice
  const got = await a.page.evaluate(() => Groups.items([...Groups.mine.keys()][0]).filter((m) => m.mine).map((m) => (m.got || []).sort().join(',')));
  expect(got).toEqual(['Grp B,Grp C', 'Grp B,Grp C']);
  for (const x of [a, b, c]) expect(x.errors).toEqual([]);
});

test('calls: share the screen, a small window, and Recent calls with Call back', async ({ browser }) => {
  test.setTimeout(120000);
  const a = await open(browser, 'Call PC');
  const b = await open(browser, 'Call Laptop');
  for (const x of [a, b]) await x.context.grantPermissions(['microphone', 'camera']);
  await card(a.page, b.name);
  await card(b.page, a.name);
  await a.page.evaluate(() => calls('start')([...peers.values()][0], false));
  const ring = b.page.locator('#dlg-call');
  await expect(ring.locator('[data-act=yes-voice]')).toBeVisible({ timeout: 15000 });
  await ring.locator('[data-act=yes-voice]').click();
  const dlgA = a.page.locator('#dlg-call');
  await expect(dlgA.locator('.call-top')).toBeVisible({ timeout: 20000 });
  await expect(dlgA.locator('[data-act=screen]')).toBeVisible();
  // Share the screen in a voice call: a video line is added, the other device sees it
  await a.page.evaluate(() => { navigator.mediaDevices.getDisplayMedia = () => { const c = document.createElement('canvas'); c.width = 320; c.height = 200; const x = c.getContext('2d'); setInterval(() => { x.fillStyle = '#' + Math.floor(Math.random() * 4096).toString(16).padStart(3, '0'); x.fillRect(0, 0, 320, 200); }, 50); return Promise.resolve(c.captureStream(10)); }; });
  await dlgA.locator('[data-act=screen]').click();
  await expect(dlgA.locator('[data-act=screen]')).toHaveAttribute('aria-pressed', 'true');
  await expect(b.page.locator('#dlg-call .call-remote')).toBeVisible({ timeout: 20000 });
  await dlgA.locator('[data-act=screen]').click();
  await expect(dlgA.locator('[data-act=screen]')).toHaveAttribute('aria-pressed', 'false');
  // Small window: the page can be used behind it; a tap brings it back
  await dlgA.locator('[data-act=mini]').click();
  await expect(dlgA).toHaveClass(/mini/);
  expect(await a.page.evaluate(() => document.querySelector('#dlg-call').matches(':modal'))).toBe(false);
  await dlgA.locator('.call-stage').click({ position: { x: 100, y: 60 } });
  await expect(dlgA).not.toHaveClass(/mini/);
  await dlgA.locator('[data-act=end]').click();
  await expect(dlgA).toBeHidden();
  // Recent calls
  await menu(a.page, 'menu-calls');
  const rc = a.page.locator('#dlg-s10-calls');
  await expect(rc.locator('li')).toHaveCount(1);
  await expect(rc.locator('li b')).toHaveText('Call Laptop');
  await expect(rc.locator('li small')).toContainText('Outgoing');
  await rc.locator('li button', { hasText: 'Call back' }).click();
  await expect(b.page.locator('#dlg-call [data-act=yes-voice]')).toBeVisible({ timeout: 15000 });
  await b.page.locator('#dlg-call [data-act=no]').click();
  await expect(dlgA).toBeHidden({ timeout: 15000 });
  await menu(b.page, 'menu-calls');
  await expect(b.page.locator('#dlg-s10-calls li')).toHaveCount(2);
  await expect(b.page.locator('#dlg-s10-calls li b.miss')).toHaveCount(1);
  expect(a.errors).toEqual([]);
  expect(b.errors).toEqual([]);
});

test('call link: whoever opens it, with no pairing, gets a call from the device that made it', async ({ browser }) => {
  test.setTimeout(90000);
  const a = await open(browser, 'Link Host');
  const b = await open(browser, 'Link Guest');
  for (const x of [a, b]) await x.context.grantPermissions(['microphone', 'camera']);
  await menu(a.page, 'menu-calls');
  const rc = a.page.locator('#dlg-s10-calls');
  await rc.locator('[data-cl=voice]').click();
  const url = await rc.locator('.s10-url').inputValue();
  expect(url).toMatch(/#room=[a-z]{5}$/);
  // The guest opens the link
  await b.page.evaluate((u) => { location.hash = new URL(u).hash; }, url);
  await expect(b.page.locator('#dlg-call [data-act=yes-voice]')).toBeVisible({ timeout: 30000 });
  await expect(b.page.locator('#call-name')).toHaveText('Link Host');
  await b.page.locator('#dlg-call [data-act=yes-voice]').click();
  await expect(b.page.locator('#dlg-call .call-top')).toBeVisible({ timeout: 20000 });
  await b.page.locator('#dlg-call [data-act=end]').click();
  // Called once only
  await a.page.waitForTimeout(2500);
  await expect(b.page.locator('#dlg-call')).toBeHidden();
  await a.page.locator('#dlg-call').waitFor({ state: 'hidden' });
  await rc.locator('[data-cl=stop]').click();
  await expect(rc.locator('[data-cl=video]')).toBeVisible();
  expect(a.errors).toEqual([]);
  expect(b.errors).toEqual([]);
});

test('team room manager: name and picture go to the others, removing a device moves the rest to a new link', async ({ browser }) => {
  test.setTimeout(120000);
  const [a, b, c] = [await open(browser, 'Team A'), await open(browser, 'Team B'), await open(browser, 'Team C')];
  const secret = 'ab'.repeat(32);
  for (const x of [a, b, c]) await x.page.evaluate((s) => Teams.add(s, 'Family'), secret);
  for (const x of [a, b, c]) for (const n of ['Team A', 'Team B', 'Team C'].filter((n) => n !== x.name)) await card(x.page, n);
  await a.page.evaluate(() => { document.querySelector('#dlg-pair')?.showModal?.(); Teams.render(); });
  await a.page.evaluate(() => loadScript('/super10.js?v=1').then(() => Super10.team(Teams.list()[0].secret)));
  const m = a.page.locator('#dlg-s10-team');
  await expect(m.locator('.s10-list li')).toHaveCount(3);
  await m.locator('input').fill('Our family');
  await m.locator('[data-tm=name]').click();
  await m.locator('[data-pic="🏠"]').click();
  await expect.poll(() => b.page.evaluate(() => Teams.list()[0].name + Teams.list()[0].pic)).toBe('Our family🏠');
  await m.locator('.s10-list li', { hasText: 'Team C' }).locator('button').click();
  await a.page.locator('#dlg-s10-ask [data-act=yes]').click();
  await expect.poll(() => b.page.evaluate(() => Teams.list()[0].secret), { timeout: 20000 }).not.toBe(secret);
  const [na, nb, nc] = await Promise.all([a, b, c].map((x) => x.page.evaluate(() => Teams.list()[0].secret)));
  expect(na).toBe(nb);
  expect(nc).toBe(secret);
  for (const x of [a, b, c]) expect(x.errors).toEqual([]);
});

test('private vault: a PIN, files encrypted on the device, moved from Received; Received grouped by type', async ({ browser }) => {
  const a = await open(browser, 'Vault Phone');
  await a.page.evaluate(async () => {
    await Store.init();
    await new Promise((r) => setTimeout(r, 1000)); // History.load() first
    const add = (name, mime, text, ago) => History.items.unshift({ name, mime, size: text.length, from: ago ? 'Old PC' : 'Laptop', at: Date.now() - ago, blob: new Blob([text], { type: mime }) });
    add('notes.txt', 'text/plain', 'secret plan', 864e5 * 2);
    add('song.mp3', 'audio/mpeg', 'la la', 0);
    add('pic.png', 'image/png', 'not really', 0);
  });
  await a.page.evaluate(() => openHistory());
  const h = a.page.locator('#dlg-history');
  await h.locator('.recv-group select').selectOption('type');
  await expect(h.locator('.recv-head')).toHaveText(['🖼️ Photos · 1', '🎵 Music and sound · 1', '📄 Documents · 1']);
  await h.locator('.recv-group select').selectOption('device');
  await expect(h.locator('.recv-head')).toHaveText(['💻 Laptop · 2', '💻 Old PC · 1']);
  await h.locator('.item', { hasText: 'notes.txt' }).locator('.hist-more').click(); // in the ⋯ menu since 2026-12-25
  await h.locator('.item', { hasText: 'notes.txt' }).locator('button', { hasText: 'Vault' }).click();
  const v = a.page.locator('#dlg-s10-vault');
  await v.locator('input[type=password]').fill('2468');
  await v.locator('button[type=submit]').click();
  await v.locator('input[type=password]').fill('2468');
  await v.locator('button[type=submit]').click();
  await expect(v.locator('figcaption')).toHaveText(['notes.txt']);
  expect(await a.page.evaluate(() => History.items.some((f) => f.name === 'notes.txt'))).toBe(false);
  // Stored encrypted: neither the name nor the words are in IndexedDB
  const raw = await a.page.evaluate(() => new Promise((res) => { const r = indexedDB.open('omnibeam-vault'); r.onsuccess = () => { const q = r.result.transaction('v').objectStore('v').getAll(); q.onsuccess = () => res(q.result.map((x) => new TextDecoder().decode(x.d.d) + new TextDecoder().decode(x.m.d)).join('')); }; }));
  expect(raw).not.toContain('secret plan');
  expect(raw).not.toContain('notes.txt');
  // Locked: a wrong PIN opens nothing
  await v.locator('[data-v=lock]').click();
  await v.locator('input[type=password]').fill('1111');
  await v.locator('button[type=submit]').click();
  await expect(a.page.locator('#toast')).toContainText('Wrong PIN');
  await expect(v.locator('figcaption')).toHaveCount(0);
  await v.locator('input[type=password]').fill('2468');
  await v.locator('button[type=submit]').click();
  await expect(v.locator('figcaption')).toHaveText(['notes.txt']);
  expect(a.errors).toEqual([]);
});

test('the new words are in all 19 language packs, How to Use and What\'s new', async () => {
  const ROOT = path.join(__dirname, '..');
  const LANGS = 'ar bn de es fa fr hi id it ja ko pl pt ru th tr ur vi zh'.split(' ');
  const keys = JSON.parse(fs.readFileSync(path.join(__dirname, 'upgrades-1219d.keys.json'), 'utf8'));
  for (const code of LANGS) {
    const pack = require(path.join(ROOT, 'public/lang', `${code}.js`));
    for (const k of keys) expect(pack.strings[k], `${code}: ${k}`).toBeTruthy();
  }
  // every word the new code shows has a translation
  const ar = require(path.join(ROOT, 'public/lang/ar.js')).strings;
  for (const f of ['super10.js', 'super11.js', 'call.js', 'group.js']) {
    const src = fs.readFileSync(path.join(ROOT, 'public', f), 'utf8');
    for (const m of src.matchAll(/\bt\('((?:[^'\\]|\\.)+)'/g)) {
      const k = m[1].replace(/\\'/g, "'");
      expect(ar[k], `${f}: ${k}`).toBeTruthy();
    }
  }
  const ids = ['delete-for-everyone', 'group-files', 'call-extras', 'recent-calls', 'team-manage', 'private-vault', 'received-group', 'media-tools-1219'];
  for (const code of ['en', ...LANGS]) {
    const page = fs.readFileSync(path.join(ROOT, 'public/pages', code, 'how-to-use.html'), 'utf8');
    for (const id of ids) expect(page.split(`<details id="${id}">`).length - 1, `${code} ${id}`).toBe(1);
  }
  const info = fs.readFileSync(path.join(ROOT, 'public/parts/info.html'), 'utf8');
  expect(info).toContain('<span class="em">Private vault:</span>');
  expect(fs.readFileSync(path.join(ROOT, 'public/news.js'), 'utf8')).toContain('how: "Private vault:"');
});
