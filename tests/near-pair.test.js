// Pair with a device on the same Wi‑Fi (2026-12-02): the Pair button on a Nearby card asks that device, both show
// the same 4-digit code, and they pair only when someone there taps Pair. Not now tells the asker.
const { test, expect } = require('@playwright/test');
const { openDevice, card } = require('./helpers');

let devices = [];
test.afterEach(async () => {
  for (const d of devices) await d.close();
  devices = [];
});
const open = async (browser, name, opts = {}) => { const d = await openDevice(browser, name, opts); devices.push(d); return d; };

test('Pair on a Nearby card: same code on both, Pair there pairs both; Not now tells the asker', async ({ browser }) => {
  const a = await open(browser, 'Near Phone', { touch: true }); // phone: the chip by the tag
  const b = await open(browser, 'Near Laptop');
  const cardB = await card(a.page, b.name);
  const cardA = await card(b.page, a.name);
  await expect(cardB.locator('.tag')).toHaveText('Nearby');
  const chip = cardB.locator('.pair-chip');
  await expect(chip).toHaveText('+ Pair');
  await expect(chip).toHaveAttribute('aria-label', 'Pair with Near Laptop');
  // Not now first
  await chip.click();
  const toastA = a.page.locator('#toast');
  await expect(toastA).toContainText('Asked Near Laptop to pair. Check that it shows the code');
  const code1 = (await toastA.textContent()).match(/code (\d{4})/)[1];
  const dlg = b.page.locator('#dlg-nearpair');
  await expect(dlg).toBeVisible();
  await expect(dlg.locator('h3')).toHaveText('Pair with Near Phone?');
  await expect(dlg.locator('.np-code')).toHaveText(code1);
  expect(code1).toMatch(/^\d{4}$/);
  await dlg.locator('[data-act=no]').click();
  await expect(dlg).toBeHidden();
  await expect(toastA).toContainText("Near Laptop didn't pair this time.");
  expect(await a.page.evaluate(() => loadPaired().length)).toBe(0);
  // Asked again within a minute: ignored there
  await chip.click();
  await b.page.waitForTimeout(800);
  await expect(dlg).toBeHidden();
  // Now the other way round, and Pair
  // Laptop (mouse): the chip is hidden and Pair is one of the card's hover buttons
  await expect(cardA.locator('.pair-chip')).toBeHidden();
  await cardA.hover();
  await cardA.locator('.peer-actions [data-act=pair-near]').click();
  const toastB = b.page.locator('#toast');
  await expect(toastB).toContainText('Asked Near Phone to pair');
  const code2 = (await toastB.textContent()).match(/code (\d{4})/)[1];
  const dlgA = a.page.locator('#dlg-nearpair');
  await expect(dlgA.locator('.np-code')).toHaveText(code2);
  await dlgA.locator('[data-act=yes]').click();
  await expect.poll(() => a.page.evaluate(() => loadPaired().map((p) => p.name))).toEqual(['Near Laptop']);
  await expect.poll(() => b.page.evaluate(() => loadPaired().map((p) => p.name))).toEqual(['Near Phone']);
  expect(await a.page.evaluate(() => loadPaired()[0].secret)).toBe(await b.page.evaluate(() => loadPaired()[0].secret));
  await expect(cardB.locator('.tag')).toHaveText('Paired');
  await expect(cardA.locator('.tag')).toHaveText('Paired');
  await expect(cardB.locator('.pair-chip')).toHaveCount(0);
  await expect(cardA.locator('.pair-chip')).toHaveCount(0);
  await expect(cardA.locator('.peer-actions [data-act=pair-near]')).toBeHidden();
  await expect(toastB).toContainText('Paired with Near Phone');
  expect(a.errors).toEqual([]);
  expect(b.errors).toEqual([]);
});

test('a forged answer with no ask, or the wrong number, pairs nothing', async ({ browser }) => {
  const a = await open(browser, 'Forge A');
  const b = await open(browser, 'Forge B');
  await card(a.page, b.name);
  await card(b.page, a.name);
  // B sends A a pairing secret it never asked for
  await b.page.evaluate((n) => { const p = [...peers.values()].find((x) => x.info.name === n); wsSend({ type: 'signal', to: p.info.id, data: { nearOk: '0123456789abcdef', newSecret: 'ab'.repeat(32), name: 'Forge B' } }); }, a.name);
  await a.page.waitForTimeout(800);
  expect(await a.page.evaluate(() => loadPaired().length)).toBe(0);
  expect(a.errors).toEqual([]);
});

test('the new words are in all 20 languages, and How to Use explains it', () => {
  const fs = require('fs');
  const path = require('path');
  const keys = JSON.parse(fs.readFileSync(path.join(__dirname, 'near-pair.keys.json'), 'utf8'));
  const src = ['app.js', 'later-ui.js', 'parts/info.html'].map((f) => fs.readFileSync(path.join(__dirname, '..', 'public', f), 'utf8')).join('\n');
  for (const k of keys) expect(src.includes(k) || src.includes(k.replace(/'/g, "\\'")), `used: ${k}`).toBe(true);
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
  for (const code of ['en', ...LANGS]) {
    const page = fs.readFileSync(path.join(__dirname, '..', 'public', 'pages', code, 'how-to-use.html'), 'utf8');
    expect(page, code).toContain('<details id="nearby-pair">');
  }
});
