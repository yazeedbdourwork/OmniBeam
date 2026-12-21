// 2026-12-21: File tools > Business card read real photos of cards badly (Yazeed's iPhone: only the name and "Ea."
// came out of a card with two phones, two emails and an address in small print beside little icons). ocr.js card()
// now finds each patch of text, turns it straight, enlarges it and reads it at two sizes; super8.js parseCard()
// leaves out the icons, pieces read twice and the second card. Both photos here are cards on a background with a
// second card in the frame, one at an angle and one on a table seen from the side.
const path = require('path');
const { test, expect } = require('@playwright/test');
const { openDevice, menu } = require('./helpers');

const FIX = path.join(__dirname, 'fixtures');
let devices = [];
test.afterEach(async () => {
  for (const d of devices) await d.close();
  devices = [];
});
const open = async (browser, name) => {
  const d = await openDevice(browser, name);
  devices.push(d);
  d.errors = [];
  d.page.on('pageerror', (e) => d.errors.push(e.message));
  return d;
};
const cardTool = async (page) => {
  await menu(page, 'btn-ftools');
  const dlg = page.locator('#dlg-ftools');
  await dlg.locator('[data-cat=file]').click();
  await dlg.locator('[data-tab=card]').click();
  return dlg;
};
const readCard = async (page, dlg, file) => {
  const [chooser] = await Promise.all([page.waitForEvent('filechooser'), dlg.locator('[data-s8=pick]').click()]);
  await chooser.setFiles(path.join(FIX, file));
  await expect(dlg.locator('.ft-state')).not.toHaveText('Check the details, then save the contact.');
  await expect(dlg.locator('.ft-state')).toHaveText('Check the details, then save the contact.', { timeout: 150000 });
  return dlg.evaluate((d) => Object.fromEntries([...d.querySelectorAll('[data-f]')].map((el) => [el.dataset.f, el.value])));
};

test('business card photos: small print beside icons, a card at an angle and a second card are read', async ({ browser }) => {
  test.setTimeout(240000);
  const a = await open(browser, 'Cards');
  const dlg = await cardTool(a.page);
  // A card at an angle with its back below it (like the one on Yazeed's iPhone)
  const one = await readCard(a.page, dlg, 'card-mockup.jpg');
  expect(one.name).toBe('Jonh Henry');
  expect(one.tel).toBe('+123456789000');
  expect(one.email).toBe('yourgmail@name.com');
  expect(one.adr).toBe('123 your street name, your city, Country');
  // A card on a table seen from the side, a second card over its corner
  const two = await readCard(a.page, dlg, 'card-table.jpg');
  expect(two).toEqual(expect.objectContaining({
    name: 'Sara Haddad', org: 'BLUE SKY TRADING LLC', title: 'Marketing Director', tel: '+96265551234', tel2: '+962795551235',
    email: 'sara@bluesky.com', url: 'www.bluesky.com',
  }));
  expect(two.adr).toMatch(/^Mecca Street, Building 12, Amman, Jordan$/i);
  expect(a.errors).toEqual([]);
});

test('business card text: icons, repeats, pieces read twice, two emails and a two-line address', async ({ browser }) => {
  const a = await open(browser, 'Cards');
  await a.page.evaluate(() => window.loadSuper8());
  await a.page.waitForFunction(() => window.Super8?.parseCard);
  const c = await a.page.evaluate(() => window.Super8.parseCard([
    'Jonh Henry', 'Business Manager', '(o | +123 456 789 000', '+123 456 789 000', '+123', '[o] yourgmail@name. com',
    'yaurgmail@name.com', 'sales@name-com', '» 123 your street name', '[0] 123 yc', 'your city, Country', 'Ww. Sg', '———',
  ].join('\n')));
  expect(c).toEqual({
    name: 'Jonh Henry', org: '', title: 'Business Manager', tels: ['+123456789000'], email: 'yourgmail@name.com, sales@name.com', url: '',
    adr: '123 your street name, your city, Country',
  });
  // Both emails go into the contact
  const v = await a.page.evaluate((c) => window.Super8.vcard(c), c);
  expect(v).toContain('EMAIL;TYPE=INTERNET:yourgmail@name.com\r\nEMAIL;TYPE=INTERNET:sales@name.com\r\n');
  expect(a.errors).toEqual([]);
});
