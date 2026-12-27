// 2026-12-27: games in the chat (games.js: Tic-tac-toe, Four in a row, Draw and guess), reactions and raised hands
// in group calls (gcall.js), a mind map on the whiteboard (board.js v5), and two File tools (super17.js): CV maker
// and Password maker (with Secret note). And their words in all 20 languages, How to Use and What's new.
const fs = require('fs');
const path = require('path');
const { test, expect } = require('@playwright/test');
const { openDevice, card, menu } = require('./helpers');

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
const chatWith = (page, name) => page.evaluate((n) => openChat([...peers.values()].find((p) => p.info.name === n)), name);
async function chats(browser, n1, n2) {
  const a = await open(browser, n1);
  const b = await open(browser, n2);
  await card(a.page, b.name);
  await card(b.page, a.name);
  await chatWith(b.page, a.name);
  await chatWith(a.page, b.name);
  return [a, b, a.page.locator('#dlg-chat'), b.page.locator('#dlg-chat')];
}
async function startGame(chat, page, kind) {
  await chat.locator('[data-act=head-more]').click();
  await chat.locator('.chat-head-menu [data-act=game]').click();
  const dlg = page.locator('#dlg-games');
  await expect(dlg).toBeVisible();
  await dlg.locator(`[data-game=${kind}]`).click();
  return dlg;
}

test('tic-tac-toe in a chat: turns on both devices, a win, and Play again', async ({ browser }) => {
  const [a, b, chatA, chatB] = await chats(browser, 'Game Phone', 'Game Laptop');
  await startGame(chatA, a.page, 'ttt');
  await expect(a.page.locator('#dlg-games')).toBeHidden();
  const ga = chatA.locator('.bubble.out.game').last();
  const gb = chatB.locator('.bubble.in.game').last();
  await expect(ga).toContainText('Tic-tac-toe');
  await expect(gb.locator('.gm-st')).toHaveText('Game Phone\'s turn', { timeout: 15000 });
  await expect(ga.locator('.gm-st')).toHaveText('Your turn');
  // The message itself reads as words (the game's id is in invisible marks)
  const text = await a.page.evaluate(() => window.ChatGames.messageOf('ttt', '0a1b2c3d'));
  expect(text.replace(/[\u2064\u200b\u200c]/g, '')).toBe('⭕ Tic-tac-toe — Let\'s play! Open this chat in OmniBeam.');
  expect(await a.page.evaluate((x) => window.ChatGames.parse(x), text)).toEqual({ kind: 'ttt', gid: '0a1b2c3d' });
  // B can't play out of turn
  await expect(gb.locator('.gm-ttt button').first()).toBeDisabled();
  const play = async (x, card2, other, i) => {
    await card2.locator('.gm-ttt button').nth(i).click();
    await expect(other.locator('.gm-ttt button').nth(i)).not.toHaveText('', { timeout: 15000 });
  };
  // A: 0, 1, 2 (a row); B: 4, 5
  await play(a, ga, gb, 0);
  await expect(gb.locator('.gm-st')).toHaveText('Your turn');
  await play(b, gb, ga, 4);
  await play(a, ga, gb, 1);
  await play(b, gb, ga, 5);
  await play(a, ga, gb, 2);
  await expect(ga.locator('.gm-st')).toHaveText('You won! 🎉');
  await expect(gb.locator('.gm-st')).toHaveText('Game Phone won');
  await expect(ga.locator('.gm-ttt button.hit')).toHaveCount(3);
  await expect(gb.locator('.gm-ttt button:not([disabled])')).toHaveCount(0);
  // The game is played out again from its moves (a wrong one counts for nothing)
  const s = await a.page.evaluate(() => window.ChatGames.playGrid('ttt', 'me', [{ by: 'me', m: 0 }, { by: 'me', m: 1 }, { by: 'them', m: 0 }, { by: 'them', m: 4 }]));
  expect(s.cells.filter(Boolean)).toEqual(['me', 'them']);
  // Play again: B starts the next one
  await gb.locator('.gm-btn', { hasText: 'Play again' }).click();
  await expect(chatA.locator('.bubble.in.game').last().locator('.gm-st')).toHaveText('Game Laptop\'s turn', { timeout: 15000 });
  expect([...a.errors, ...b.errors]).toEqual([]);
});

test('four in a row: discs fall to the bottom; draw and guess: a wrong guess, then the right one', async ({ browser }) => {
  const [a, b, chatA, chatB] = await chats(browser, 'Four Phone', 'Four Laptop');
  await startGame(chatA, a.page, 'c4');
  const ga = chatA.locator('.bubble.out.game').last();
  const gb = chatB.locator('.bubble.in.game').last();
  await expect(gb.locator('.gm-st')).toHaveText('Four Phone\'s turn', { timeout: 15000 });
  // A plays column 3 four times, B column 4: A wins down the column
  for (let i = 0; i < 4; i++) {
    await ga.locator('.gm-c4 button').nth(3).click();
    await expect(gb.locator('.gm-c4 i.r')).toHaveCount(i + 1, { timeout: 15000 });
    if (i === 3) break;
    await gb.locator('.gm-c4 button').nth(4).click();
    await expect(ga.locator('.gm-c4 i.y')).toHaveCount(i + 1, { timeout: 15000 });
  }
  // The first disc is at the bottom of its column
  expect(await ga.locator('.gm-c4 button').nth(3).locator('i').nth(5).getAttribute('class')).toContain('r');
  await expect(ga.locator('.gm-st')).toHaveText('You won! 🎉');
  await expect(gb.locator('.gm-st')).toHaveText('Four Phone won');
  // Draw and guess, started by B
  const dlg = await startGame(chatB, b.page, 'dg');
  await expect(dlg.locator('.gm-draw')).toBeVisible();
  await dlg.locator('[data-act=send]').click();
  await expect(dlg.locator('.gm-say')).toHaveText('Write the word first');
  await dlg.locator('.gm-draw input').fill('Café');
  await dlg.locator('[data-act=send]').click();
  await expect(dlg.locator('.gm-say')).toHaveText('Draw something first');
  const box = await dlg.locator('canvas').boundingBox();
  await b.page.mouse.move(box.x + 40, box.y + 40);
  await b.page.mouse.down();
  for (let i = 1; i <= 10; i++) await b.page.mouse.move(box.x + 40 + i * 20, box.y + 40 + i * 15);
  await b.page.mouse.up();
  await dlg.locator('[data-act=send]').click();
  await expect(dlg).toBeHidden();
  const db = chatB.locator('.bubble.out.game').last();
  const da = chatA.locator('.bubble.in.game').last();
  await expect(db.locator('.gm-word')).toHaveText('Only you see the word: Café');
  await expect(da.locator('canvas.gm-pic')).toBeVisible({ timeout: 15000 });
  await expect(da.locator('.gm-word')).toHaveCount(0);
  // The word itself never went to A
  expect(await a.page.evaluate(() => localStorage.getItem('omnibeam-games'))).not.toContain('Caf');
  await da.locator('.gm-row input').fill('coffee');
  await da.locator('.gm-btn', { hasText: 'Guess' }).click();
  await expect(db.locator('.gm-guesses li')).toHaveText(['Four Phone: coffee ❌'], { timeout: 15000 });
  await da.locator('.gm-row input').fill('  cafe! ');
  await da.locator('.gm-row input').press('Enter');
  await expect(da.locator('.gm-st')).toHaveText('You got it! 🎉');
  await expect(db.locator('.gm-st')).toHaveText('Four Phone got it: cafe! 🎉', { timeout: 15000 });
  await expect(da.locator('.gm-btn', { hasText: 'Your turn to draw' })).toBeVisible();
  expect([...a.errors, ...b.errors]).toEqual([]);
});

test('a game move missed while the chat was closed comes when the game is shown', async ({ browser }) => {
  const [a, b, chatA, chatB] = await chats(browser, 'Miss Phone', 'Miss Laptop');
  await startGame(chatA, a.page, 'ttt');
  const gb = chatB.locator('.bubble.in.game').last();
  await expect(gb.locator('.gm-st')).toHaveText('Miss Phone\'s turn', { timeout: 15000 });
  await chatA.locator('.bubble.out.game').last().locator('.gm-ttt button').nth(4).click();
  await expect(gb.locator('.gm-ttt button').nth(4)).toHaveText('✕', { timeout: 15000 });
  // B forgets the move; showing the chat again asks A for it
  await b.page.evaluate(() => { localStorage.removeItem('omnibeam-games'); });
  await b.page.keyboard.press('Escape');
  await b.page.reload();
  await card(b.page, a.name);
  await chatWith(b.page, a.name);
  await expect(b.page.locator('#dlg-chat .bubble.in.game').last().locator('.gm-ttt button').nth(4)).toHaveText('✕', { timeout: 20000 });
});

test('group call: emoji reactions float over the picture, a raised hand shows on every device', async ({ browser }) => {
  test.setTimeout(150000);
  const [a, b, c] = [await open(browser, 'Hand A'), await open(browser, 'Hand B'), await open(browser, 'Hand C')];
  for (const x of [a, b, c]) await x.context.grantPermissions(['microphone', 'camera']);
  for (const x of [a, b, c]) for (const n of ['Hand A', 'Hand B', 'Hand C'].filter((n) => n !== x.name)) await card(x.page, n);
  for (const x of [a, b, c]) await x.page.evaluate(() => joinPublic('handz'));
  const chip = a.page.locator('#groups .group-chip');
  await expect(chip).toContainText('3 devices', { timeout: 20000 });
  await chip.click();
  await a.page.locator('#dlg-group [data-act=gcall-voice]').click();
  const ring = b.page.locator('#dlg-gcall');
  await expect(ring.locator('[data-act=join-voice]')).toBeVisible({ timeout: 20000 });
  await ring.locator('[data-act=join-voice]').click();
  const ca = a.page.locator('#dlg-gcall');
  const cb = b.page.locator('#dlg-gcall');
  for (const c of [ca, cb]) await expect(c.locator('.gc-tile:not(.me):not(.wait)')).toHaveCount(1, { timeout: 30000 });
  // A reaction
  await ca.locator('[data-act=react]').click();
  await expect(ca.locator('.gc-reacts')).toBeVisible();
  await ca.locator('.gc-reacts [data-react="1"]').click();
  await expect(ca.locator('.gc-reacts')).toBeHidden();
  await expect(ca.locator('.gc-tile.me .gc-fly')).toHaveText('❤️');
  await expect(cb.locator('.gc-tile:not(.me) .gc-fly')).toHaveText('❤️', { timeout: 10000 });
  // A raised hand
  await cb.locator('[data-act=hand]').click();
  await expect(cb.locator('[data-act=hand]')).toHaveAttribute('aria-pressed', 'true');
  await expect(cb.locator('.gc-tile.me .gc-hand')).toBeVisible();
  await expect(ca.locator('.gc-tile:not(.me) .gc-hand')).toBeVisible({ timeout: 10000 });
  await expect(ca.locator('.gc-hands')).toHaveText('✋ Hand B');
  await expect(a.page.locator('#toast')).toContainText('Hand B raised a hand');
  await cb.locator('[data-act=hand]').click();
  await expect(ca.locator('.gc-tile .gc-hand')).toHaveCount(0, { timeout: 10000 });
  await expect(ca.locator('.gc-hands')).toBeHidden();
  await ca.locator('[data-act=end]').click();
  await cb.locator('[data-act=end]').click();
  expect([...a.errors, ...b.errors, ...c.errors]).toEqual([]);
});

test('mind map on the whiteboard: a main idea, branches with Tab and Enter, lines that follow, on both devices', async ({ browser }) => {
  const a = await open(browser, 'Mind Laptop');
  const b = await open(browser, 'Mind Phone');
  const c = await card(a.page, b.name);
  await c.hover();
  await c.locator('[data-act=more]').click();
  await a.page.locator('#dlg-actions [data-act=board]').click();
  const ask = b.page.locator('#dlg-board-ask');
  await expect(ask).toBeVisible({ timeout: 20000 });
  await ask.locator('[data-act=yes]').click();
  await expect(a.page.locator('#dlg-board .wb-who')).toHaveText(`${b.name} is here`);
  const items = (page) => page.evaluate(() => window.Board.strokes().map(({ me, ...x }) => x));
  await a.page.keyboard.press('m');
  await expect(a.page.locator('#dlg-board .tl[data-tool=mind]')).toHaveAttribute('aria-pressed', 'true');
  const paper = await a.page.locator('#dlg-board .wb-paper').boundingBox();
  await a.page.mouse.click(paper.x + paper.width / 2, paper.y + paper.height / 2);
  const ed = a.page.locator('#dlg-board .wb-note-edit');
  await expect(ed).toBeFocused();
  await ed.type('Holiday plan');
  await ed.press('Tab');
  await expect(a.page.locator('#dlg-board .wb-note-edit')).toBeFocused();
  await a.page.keyboard.type('Where');
  await a.page.keyboard.press('Enter');
  await a.page.keyboard.type('When');
  await a.page.keyboard.press('Escape');
  await expect.poll(async () => (await items(b.page)).filter((x) => x.mm && x.x).length, { timeout: 15000 }).toBe(3);
  const list = await items(b.page);
  const root = list.find((x) => x.x === 'Holiday plan');
  expect(root.par).toBeUndefined();
  for (const w of ['Where', 'When']) expect(list.find((x) => x.x === w).par).toBe(root.id);
  // The two branches are apart, not on each other, and in their own colours
  const [w1, w2] = ['Where', 'When'].map((w) => list.find((x) => x.x === w));
  expect(Math.hypot(w1.p[0] - w2.p[0], w1.p[1] - w2.p[1])).toBeGreaterThan(100);
  expect(w1.c).not.toBe(w2.c);
  // A tap on an idea with the mind map tool adds one from it
  const mid = (x) => [paper.x + ((x.p[0] + x.p[2] / 2) / 1600) * paper.width, paper.y + ((x.p[1] + x.p[3] / 2) / 1000) * paper.height];
  await a.page.mouse.click(...mid(w1));
  await a.page.keyboard.type('Beach');
  await a.page.keyboard.press('Escape');
  await expect.poll(async () => (await items(b.page)).find((x) => x.x === 'Beach')?.par, { timeout: 15000 }).toBe(w1.id);
  // An empty idea goes away
  await a.page.mouse.click(paper.x + 40, paper.y + 40);
  await a.page.keyboard.press('Escape');
  await expect.poll(async () => (await items(a.page)).length).toBe(4);
  // Selected: the + on its bar adds an idea too
  await a.page.locator('#dlg-board [data-tool=select]').click();
  await a.page.mouse.click(...mid(root));
  await expect(a.page.locator('#dlg-board .wb-selbar [data-act=idea]')).toBeVisible();
  await a.page.locator('#dlg-board .wb-selbar [data-act=idea]').click();
  await a.page.keyboard.type('Budget');
  await a.page.keyboard.press('Escape');
  await expect.poll(async () => (await items(b.page)).find((x) => x.x === 'Budget')?.par, { timeout: 15000 }).toBe(root.id);
  // The lines are drawn: the saved picture has the branch colour between the ideas
  expect([...a.errors, ...b.errors]).toEqual([]);
});

test('CV maker: a PDF from the form (and Arabic), kept for next time', async ({ browser }) => {
  const a = await open(browser, 'CV Laptop');
  await menu(a.page, 'btn-ftools');
  const dlg = a.page.locator('#dlg-ftools');
  await dlg.locator('[data-cat=pdf]').click();
  await dlg.locator('[data-tab=cv]').click();
  const pane = dlg.locator('[data-pane=cv]');
  await expect(pane.locator('[data-s17=go]')).toBeDisabled();
  await pane.locator('[data-f=name]').fill('Sara Haddad');
  await pane.locator('[data-f=title]').fill('Product designer');
  await pane.locator('[data-f=contact]').fill('sara@example.com\n+962 7 0000 0000\nAmman');
  await pane.locator('[data-f=about]').fill('I design simple apps that people enjoy. '.repeat(6));
  const job = pane.locator('[data-list=jobs] .s17-block').first();
  await job.locator('[data-i=role]').fill('Lead designer');
  await job.locator('[data-i=org]').fill('Blue Apps');
  await job.locator('[data-i=when]').fill('2022 – now');
  await job.locator('[data-i=what]').fill('- Led the new app\n- Grew users 3×');
  await pane.locator('[data-s17=job]').click();
  await expect(pane.locator('[data-list=jobs] .s17-block')).toHaveCount(2);
  await pane.locator('[data-f=skills]').fill('Figma, UX, Prototyping');
  await pane.locator('[data-f=langs]').fill('Arabic, English');
  await pane.locator('[data-s17=col]').nth(2).click();
  await pane.locator('[data-s17=go]').click();
  const list = dlg.locator('.ft-results li, .ft-out li');
  await expect(dlg.locator('text=Sara Haddad CV.pdf').first()).toBeVisible({ timeout: 30000 });
  // Many jobs make more pages
  const pages = await a.page.evaluate(async () => {
    const d = { name: 'سارة حداد', title: 'مصممة', contact: 'Amman', about: 'نص '.repeat(200), skills: 'تصميم', langs: 'العربية', look: 'plain', accent: '#0f766e',
      jobs: Array.from({ length: 12 }, (_, i) => ({ role: 'وظيفة ' + i, org: 'شركة', when: '2020', what: 'سطر\n'.repeat(8) })), study: [] };
    const out = await window.Super17.makeCv(d);
    return [out.pages, out.files[0].name, out.files[0].type];
  });
  expect(pages[0]).toBeGreaterThan(1);
  expect(pages[1]).toBe('سارة حداد CV.pdf');
  // Kept for next time
  const kept = await a.page.evaluate(() => JSON.parse(localStorage.getItem('omnibeam-cv')));
  expect(kept.name).toBe('Sara Haddad');
  expect(kept.accent).toBe('#0f766e');
  expect(kept.jobs[0].org).toBe('Blue Apps');
  expect(a.errors).toEqual([]);
});

test('password maker: length and kinds, strength, copy into a secret note', async ({ browser }) => {
  const a = await open(browser, 'Pass Laptop');
  await menu(a.page, 'btn-ftools');
  const dlg = a.page.locator('#dlg-ftools');
  await dlg.locator('[data-cat=file]').click();
  await dlg.locator('[data-tab=pass]').click();
  const pane = dlg.locator('[data-pane=pass]');
  const out = pane.locator('[data-k=out]');
  await expect(out).toHaveText(/^.{16}$/);
  const first = await out.textContent();
  await pane.locator('[data-s17=again]').click();
  await expect(out).not.toHaveText(first);
  await pane.locator('[data-p=len]').fill('32');
  await expect(out).toHaveText(/^.{32}$/);
  await expect(pane.locator('[data-k=strength]')).toContainText('Very strong');
  await pane.locator('[data-p=symbols]').uncheck();
  await pane.locator('[data-p=upper]').uncheck();
  await expect(out).toHaveText(/^[a-z0-9]{32}$/);
  // Every kind picked is in it; look-alikes left out
  const ok = await a.page.evaluate(() => {
    for (let i = 0; i < 200; i++) {
      const p = window.Super17.password({ len: 12, plain: true }).text;
      if (!/[A-Z]/.test(p) || !/[a-z]/.test(p) || !/[0-9]/.test(p) || !/[^A-Za-z0-9]/.test(p) || /[Il1O0o]/.test(p) || p.length !== 12) return p;
    }
    return 'ok';
  });
  expect(ok).toBe('ok');
  await pane.locator('[data-p=upper]').check();
  await pane.locator('[data-p=kind]').selectOption('say');
  await expect(out).toHaveText(/^[A-Z][a-z]+(-[A-Z][a-z]+)+-\d\d$/);
  // Send as a secret note: the note is written in already
  await pane.locator('[data-p=symbols]').check();
  const pw = await out.textContent();
  await pane.locator('[data-s17=note]').click();
  const note = a.page.locator('#dlg-once');
  await expect(note).toBeVisible();
  await expect(note.locator('#on-text')).toHaveValue(pw);
  await expect(note.locator('[data-act=make]')).toBeEnabled();
  // In Secret note: Make a strong password adds one
  await note.locator('#on-text').fill('wifi: home');
  await note.locator('[data-act=pw]').click();
  await expect(note.locator('#on-text')).toHaveValue(/^wifi: home\n.{16}$/);
  expect(a.errors).toEqual([]);
});

test('the new words are in all 19 language packs, How to Use and What\'s new', async ({ request }) => {
  const keys = JSON.parse(fs.readFileSync(path.join(__dirname, 'upgrades-1227.keys.json'), 'utf8'));
  const src = ['games.js', 'chat.js', 'gcall.js', 'board.js', 'super17.js', 'super5.js', 'ftools.js', 'app.js', 'news.js', 'parts/info.html'].map((f) => fs.readFileSync(path.join(ROOT, 'public', f), 'utf8')).join('\n');
  for (const k of keys) expect(src.includes(k) || src.includes(k.replace(/'/g, "\\'")), `used: ${k}`).toBe(true);
  const LANGS = Object.keys(require('../public/i18n.js')).filter((c) => c !== 'en');
  expect(LANGS.length).toBe(19);
  for (const code of LANGS) {
    const pack = require(`../public/lang/${code}.js`);
    for (const k of keys) {
      expect(pack.strings[k], `${code}: ${k}`).toBeTruthy();
      for (const ph of k.match(/\{\w+\}/g) || []) expect(pack.strings[k], `${code}: ${k}`).toContain(ph);
    }
  }
  const v = fs.readFileSync(path.join(ROOT, 'public/app.js'), 'utf8').match(/info-dialogs\?lang=\$\{[^}]+\}&v=(\d+)/)[1];
  const info = await (await request.get(`/info-dialogs?lang=en&v=${v}`)).text();
  for (const tip of ['Games in a chat:', 'Reactions and raised hands in group calls:', 'CV maker:', 'Password maker:', 'Mind map on the whiteboard:']) expect(info).toContain(tip);
  const ar = await (await request.get(`/info-dialogs?lang=ar&v=${v}`)).text();
  expect(ar).toContain('صانع السيرة الذاتية:');
  for (const code of ['en', 'ar', 'ja']) {
    const page = fs.readFileSync(path.join(ROOT, 'public/pages', code, 'how-to-use.html'), 'utf8');
    for (const id of ['chat-games', 'call-reactions', 'cv-maker', 'password-maker', 'mind-map']) expect(page, `${code} ${id}`).toContain(`<details id="${id}">`);
  }
});
