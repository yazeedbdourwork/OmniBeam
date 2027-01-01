// History window super upgrade (2026-12-25, later-ui.js openHistory): counts on the tabs and a summary line, filter
// chips and sort, a file icon or photo thumbnail on each row, a ⋯ menu per file, Keep (📌, never deleted by Keep
// history), Undo after Delete and Clear all, the search words marked, / to search, and friendly empty pages.
const fs = require('fs');
const path = require('path');
const { test, expect } = require('@playwright/test');
const { openDevice } = require('./helpers');

const ROOT = path.join(__dirname, '..');
let devices = [];
test.afterEach(async () => {
  for (const d of devices) await d.close();
  devices = [];
});
const open = async (...args) => { const d = await openDevice(...args); devices.push(d); return d; };
// A tiny real PNG, so the thumbnail can load
const PNG = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';

const seed = (page) => page.evaluate(async (png) => {
  await Store.init();
  await new Promise((r) => setTimeout(r, 1000)); // History.load() first
  const bin = Uint8Array.from(atob(png), (c) => c.charCodeAt(0));
  const add = (name, mime, blob, ago, from = 'Laptop') => History.items.unshift({ name, mime, size: blob.size, from, at: Date.now() - ago, blob });
  add('old-report.pdf', 'application/pdf', new Blob(['x'.repeat(5000)], { type: 'application/pdf' }), 864e5 * 3);
  add('song.mp3', 'audio/mpeg', new Blob(['la la'], { type: 'audio/mpeg' }), 3600e3 * 5, 'Phone');
  add('beach.png', 'image/png', new Blob([bin], { type: 'image/png' }), 60e3 * 4);
  localStorage.setItem('omnibeam-messages', JSON.stringify([{ text: 'meet at the beach at 8', from: 'Phone', at: Date.now() - 1000 }]));
}, PNG);

test('History: empty pages, then counts, chips, sort, thumbnails and marked search words', async ({ browser }) => {
  const a = await open(browser, 'Hist Pro');
  await a.page.evaluate(() => openHistory());
  const h = a.page.locator('#dlg-history');
  // Empty: an icon, a title and the text, and no repeated "kept for 7 days" note under it
  await expect(h.locator('.empty-history .he-title')).toHaveText('Nothing received yet');
  await expect(h.locator('.empty-history .he-text')).toContainText('show up here for 7 days');
  await expect(h.locator('.history-note')).toBeHidden();
  await h.locator('[data-tab=sent]').click();
  await expect(h.locator('.empty-sent .he-title')).toHaveText('Nothing sent yet');
  await h.locator('[data-tab=clips]').click();
  await expect(h.locator('.empty-clips .he-title')).toHaveText('No copied texts yet');
  await h.locator('[data-tab=received]').click();
  await h.locator('[data-act=close]').click();

  await seed(a.page);
  await a.page.evaluate(() => openHistory());
  const rows = h.locator('.received:not(.messages) > .item');
  await expect(rows).toHaveCount(3);
  // Chat messages are left out until "Show chat messages" is ticked (kept)
  await expect(h.locator('.messages .item')).toHaveCount(0);
  await expect(h.locator('[data-tab=received] .tab-n')).toHaveText('3');
  await expect(h.locator('.hist-msgs')).toHaveText('Show chat messages');
  await h.locator('.hist-msgs input').check();
  await expect(h.locator('.messages .item')).toHaveCount(1);
  expect(await a.page.evaluate(() => localStorage.getItem('omnibeam-hist-msgs'))).toBe('1');
  await expect(h.locator('[data-tab=received] .tab-n')).toHaveText('4');
  await expect(h.locator('[data-tab=gallery] .tab-n')).toHaveText('1');
  await expect(h.locator('.hist-sum')).toContainText('📁 3 · ');
  await expect(h.locator('.hist-sum')).toContainText('💬 1');
  await expect(h.locator('.history-note')).toContainText('Tap ⋯ and Keep');
  // Rows: an icon (a real thumbnail for the photo) and a short time
  await expect(rows.nth(0).locator('.hist-ico.t-img img')).toHaveCount(1);
  await expect(rows.nth(1).locator('.hist-ico.t-aud')).toHaveText('🎵');
  await expect(rows.nth(0).locator('.info .muted')).toContainText('4 minutes ago');
  await expect(rows.nth(1).locator('.info .muted')).toContainText(/hours ago|yesterday/); // just after midnight a few hours ago is yesterday
  // Chips: All, Messages and the kinds there are, with their counts
  await expect(h.locator('.hist-chip')).toHaveText(['All4', '💬 Messages1', '🖼️ Photos1', '🎵 Music and sound1', '📄 Documents1']);
  await h.locator('.hist-chip[data-type=doc]').click();
  await expect(rows).toHaveCount(1);
  await expect(rows.first()).toContainText('old-report.pdf');
  await expect(h.locator('.messages .item')).toHaveCount(0);
  await h.locator('.hist-chip[data-type=msg]').click();
  await expect(rows).toHaveCount(0);
  await expect(h.locator('.messages .item')).toHaveCount(1);
  await h.locator('.hist-chip[data-type=""]').click();
  // Sort: largest first, then by name; the choice is kept
  await h.locator('.hist-sort select').selectOption('big');
  await expect(rows.locator('.hist-name')).toHaveText(['old-report.pdf', 'beach.png', 'song.mp3']);
  await h.locator('.hist-sort select').selectOption('name');
  await expect(rows.locator('.hist-name')).toHaveText(['beach.png', 'old-report.pdf', 'song.mp3']);
  expect(await a.page.evaluate(() => localStorage.getItem('omnibeam-hist-sort'))).toBe('name');
  // Search: "/" jumps to the box, the words are marked
  await h.locator('.hist-sum').click();
  await a.page.keyboard.press('/');
  await expect(h.locator('.history-search input')).toBeFocused();
  await a.page.keyboard.type('beach');
  await expect(rows).toHaveCount(1);
  await expect(rows.first().locator('.hist-name mark')).toHaveText('beach');
  await expect(h.locator('.messages .msg-text mark')).toHaveText('beach');
  expect(a.errors).toEqual([]);
});

test('History: ⋯ menu, Delete with Undo, Clear all with Undo, and Keep survives Keep history', async ({ browser }) => {
  const a = await open(browser, 'Hist Keep', { storage: { 'omnibeam-hist-msgs': '1' } });
  await seed(a.page);
  await a.page.evaluate(() => openHistory());
  const h = a.page.locator('#dlg-history');
  const rows = h.locator('.received:not(.messages) > .item');
  await expect(rows).toHaveCount(3);
  // The ⋯ menu: Send to…, Keep, Vault, Delete; Escape closes it, not the window
  const song = rows.filter({ hasText: 'song.mp3' });
  await song.locator('.hist-more').click();
  const menu = song.locator('.hist-menu');
  await expect(menu).toBeVisible();
  await expect(menu.locator('button', { hasText: 'Send to…' })).toBeVisible();
  await expect(menu.locator('button', { hasText: 'Vault' })).toBeVisible();
  await a.page.keyboard.press('Escape');
  await expect(menu).toBeHidden();
  await expect(h).toBeVisible();
  // Delete, then Undo: back, nothing deleted
  await song.locator('.hist-more').click();
  await menu.locator('button.danger').click();
  await expect(rows).toHaveCount(2);
  await expect(h.locator('.hist-undo span')).toHaveText('Deleted: song.mp3');
  await h.locator('.hist-undo [data-act=undo]').click();
  await expect(rows).toHaveCount(3);
  expect(await a.page.evaluate(() => History.items.length)).toBe(3);
  // Keep the old report: 📌 on its icon, the Kept chip, and Keep history does not delete it
  const rep = rows.filter({ hasText: 'old-report.pdf' });
  await rep.locator('.hist-more').click();
  await rep.locator('.hist-menu button', { hasText: 'Keep' }).click();
  await expect(rep.locator('.hist-ico .pin')).toHaveText('📌');
  await expect(h.locator('.hist-undo span')).toHaveText('📌 Kept until you delete it');
  await expect(h.locator('.hist-chip[data-type=pin]')).toHaveText('📌 Kept1');
  await expect(h.locator('.hist-sum')).toContainText('📌 1');
  // Clear all: the files not kept and the message go (Undo offered), the kept one stays
  await h.locator('[data-act=clear]').click();
  await expect(rows).toHaveCount(1);
  await expect(rows.first()).toContainText('old-report.pdf');
  await expect(h.locator('.hist-undo span')).toHaveText('3 deleted');
  await h.locator('.hist-undo [data-act=undo]').click();
  await expect(rows).toHaveCount(3);
  await h.locator('[data-act=clear]').click();
  await h.locator('[data-act=close]').click(); // closing the window deletes for real
  await expect.poll(() => a.page.evaluate(() => History.items.map((f) => f.name))).toEqual(['old-report.pdf']);
  // Keep history at 1 day: the 3-day-old kept file stays after a prune
  await a.page.evaluate(() => { localStorage.setItem('omnibeam-keep', '1d'); History.prune(); });
  expect(await a.page.evaluate(() => History.items.map((f) => f.name + (f.pin ? ' 📌' : '')))).toEqual(['old-report.pdf 📌']);
  expect(a.errors).toEqual([]);
});

test('History: the new words are in all 19 language packs', async () => {
  const keys = JSON.parse(fs.readFileSync(path.join(__dirname, 'history-pro-1225.keys.json'), 'utf8'));
  const src = fs.readFileSync(path.join(ROOT, 'public', 'later-ui.js'), 'utf8');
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
});
