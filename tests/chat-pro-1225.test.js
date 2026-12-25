// Chat upgrade of 2026-12-25: a more professional look for the chat and the room's group chat (flat header buttons
// with an online dot, a calm wallpaper, refined bubbles, one rounded message field), and Send a contact from an
// uploaded file (.vcf from any phone, CSV from Google Contacts or Outlook): one or many, picked from a list.
const fs = require('fs');
const os = require('os');
const path = require('path');
const { test, expect } = require('@playwright/test');
const { openDevice, card } = require('./helpers');

const ROOT = path.join(__dirname, '..');
let devices = [];
test.afterEach(async () => {
  for (const d of devices) await d.close();
  devices = [];
});
const open = async (...args) => { const d = await openDevice(...args); devices.push(d); return d; };
const chatWith = (page, name) => page.evaluate((n) => openChat([...peers.values()].find((p) => p.info.name === n)), name);
const tmp = (name, text) => { const f = path.join(os.tmpdir(), `ob-1225-${process.pid}-${name}`); fs.writeFileSync(f, text); return f; };
const pickWith = async (page, button, files) => { const [ch] = await Promise.all([page.waitForEvent('filechooser'), button.click()]); await ch.setFiles(files); };

const VCF = [
  'BEGIN:VCARD', 'VERSION:3.0', 'FN:Lina Haddad', 'N:Haddad;Lina;;;', 'TEL;TYPE=CELL:+962 79 123 4567', 'EMAIL:lina@example.com', 'ORG:Blue Sky;Sales', 'END:VCARD',
  'BEGIN:VCARD', 'VERSION:2.1', 'N;CHARSET=UTF-8;ENCODING=QUOTED-PRINTABLE:=D8=B9=D9=85=D8=B1;;;;', 'TEL;CELL:0791112222', 'END:VCARD',
  'BEGIN:VCARD', 'VERSION:4.0', 'FN:Sam Lee', 'TEL;VALUE=uri:tel:+1-555-0100', 'END:VCARD',
].join('\r\n');
const CSV = 'First Name,Middle Name,Last Name,Organization Name,E-mail 1 - Label,E-mail 1 - Value,Phone 1 - Label,Phone 1 - Value\n'
  + 'Nour,,Saleh,"Acme, Inc.",* Home,nour@example.com,Mobile,+962 77 000 1111 ::: +962 6 555 0000\n'
  + 'Karim,,,,,,,\n'
  + 'Dana,,Fares,,,,Work,555-0199\n';

test('contacts file: a .vcf with three contacts, pick two, both go as contact cards', async ({ browser }) => {
  test.setTimeout(120000);
  const a = await open(browser, 'Vcf A');
  const b = await open(browser, 'Vcf B');
  await card(a.page, b.name);
  await card(b.page, a.name);
  await chatWith(a.page, b.name);
  const chatA = a.page.locator('#dlg-chat');
  await chatA.locator('[data-act=head-more]').click();
  await chatA.locator('.chat-head-menu [data-act=contact]').click();
  const dlg = a.page.locator('#dlg-chat-contact');
  await expect(dlg.locator('[data-act=file]')).toHaveText('Upload a contact file');
  await expect(dlg.locator('.vc-form')).toBeVisible();
  await pickWith(a.page, dlg.locator('[data-act=file]'), tmp('three.vcf', VCF));
  await expect(dlg.locator('.vc-list li')).toHaveCount(3);
  await expect(dlg.locator('.vc-form')).toBeHidden();
  await expect(dlg.locator('.vc-list li b')).toHaveText(['Lina Haddad', 'عمر', 'Sam Lee']);
  await expect(dlg.locator('.vc-list li').first().locator('small')).toHaveText('+962 79 123 4567 · lina@example.com · Blue Sky, Sales');
  await expect(dlg.locator('.vc-list li').nth(2).locator('small')).toHaveText('+1-555-0100');
  await expect(dlg.locator('[data-act=yes]')).toBeDisabled();
  await dlg.locator('.vc-find').fill('lina');
  await expect(dlg.locator('.vc-list li')).toHaveCount(1);
  await dlg.locator('.vc-list li input').check();
  await dlg.locator('.vc-find').fill('');
  await dlg.locator('.vc-list li').nth(2).locator('input').check();
  await expect(dlg.locator('[data-act=yes]')).toHaveText('Send 2 contacts');
  await expect(dlg.locator('.vc-count')).toHaveText('2 of 3 chosen');
  await dlg.locator('[data-act=yes]').click();
  const chatB = b.page.locator('#dlg-chat');
  await expect(chatB.locator('.bubble.vcard')).toHaveCount(2);
  await expect(chatB.locator('.bubble.vcard .vc-head b')).toHaveText(['Lina Haddad', 'Sam Lee']);
  await expect(chatB.locator('.bubble.vcard').first().locator('.vc-head small')).toHaveText('Blue Sky, Sales');
  expect(a.errors.concat(b.errors)).toEqual([]);
});

test('contacts file: Google, Outlook and simple CSV; Select all sends more than 10 as one .vcf', async ({ browser }) => {
  test.setTimeout(120000);
  const a = await open(browser, 'Csv A');
  const b = await open(browser, 'Csv B');
  await card(a.page, b.name);
  await card(b.page, a.name);
  // The parser on its own: Google, Outlook and a simple sheet with ; between cells
  const parsed = await a.page.evaluate(async ([csv]) => {
    await window.loadSuper6();
    const S = window.Super6;
    return {
      google: S.parseContactsCsv(csv),
      outlook: S.parseContactsCsv('First Name,Last Name,Company,Mobile Phone,Business Fax,E-mail Address\r\nAli,Omar,Zed,0790000000,065555555,ali@x.io\r\n'),
      simple: S.parseContactsCsv('Name;Phone\nMona;+20 100 123 4567\n'),
    };
  }, [CSV]);
  expect(parsed.google).toEqual([
    { name: 'Nour Saleh', phones: ['+962 77 000 1111', '+962 6 555 0000'], emails: ['nour@example.com'], org: 'Acme, Inc.' },
    { name: 'Dana Fares', phones: ['555-0199'], emails: [], org: '' },
  ]);
  expect(parsed.outlook).toEqual([{ name: 'Ali Omar', phones: ['0790000000'], emails: ['ali@x.io'], org: 'Zed' }]);
  expect(parsed.simple).toEqual([{ name: 'Mona', phones: ['+20 100 123 4567'], emails: [], org: '' }]);

  // 12 contacts (more than 10): Select all sends one .vcf file
  const rows = Array.from({ length: 12 }, (_, i) => `Person ${i + 1},+1 555 01${String(i).padStart(2, '0')}`).join('\n');
  await chatWith(a.page, b.name);
  const chatA = a.page.locator('#dlg-chat');
  await chatA.locator('[data-act=head-more]').click();
  await chatA.locator('.chat-head-menu [data-act=contact]').click();
  const dlg = a.page.locator('#dlg-chat-contact');
  await pickWith(a.page, dlg.locator('[data-act=file]'), tmp('many.csv', 'Name,Phone\n' + rows + '\n'));
  await expect(dlg.locator('.vc-list li')).toHaveCount(12);
  await dlg.locator('.vc-all input').check();
  await expect(dlg.locator('[data-act=yes]')).toHaveText('Send 12 contacts');
  await dlg.locator('[data-act=yes]').click();
  // It goes like any file: the other device is asked to accept "Contacts (12).vcf"
  await expect(b.page.getByRole('dialog', { name: `${a.name} wants to send you` })).toContainText('Contacts (12).vcf', { timeout: 30000 });

  // Back to typing one in; a file with no contacts says so
  await chatA.locator('[data-act=head-more]').click();
  await chatA.locator('.chat-head-menu [data-act=contact]').click();
  await expect(dlg.locator('.vc-form')).toBeVisible();
  await pickWith(a.page, dlg.locator('[data-act=file]'), tmp('none.csv', 'Notes\nhello\n'));
  await expect(a.page.locator('.toast, #toast').filter({ hasText: 'No contacts found in this file.' }).first()).toBeVisible();
  await expect(dlg.locator('.vc-form')).toBeVisible();
  await pickWith(a.page, dlg.locator('[data-act=file]'), tmp('google.csv', CSV));
  await expect(dlg.locator('.vc-list li')).toHaveCount(2);
  await dlg.locator('[data-act=typed]').click();
  await expect(dlg.locator('.vc-form')).toBeVisible();
  await expect(dlg.locator('[data-act=yes]')).toHaveText('Send');
  await dlg.locator('[data-act=no]').click();
  expect(a.errors.concat(b.errors)).toEqual([]);
});

test('professional look: flat header buttons, online dot, soft wallpaper, one rounded message field', async ({ browser }) => {
  const a = await open(browser, 'Look A');
  const b = await open(browser, 'Look B');
  await card(a.page, b.name);
  await chatWith(a.page, b.name);
  const chatA = a.page.locator('#dlg-chat');
  await expect(chatA.locator('.chat-head')).toHaveClass(/online/);
  const look = await a.page.evaluate(() => {
    const d = document.querySelector('#dlg-chat');
    const cs = (sel) => getComputedStyle(d.querySelector(sel));
    return {
      headBtnShadow: cs('.chat-head [data-act=search]').boxShadow,
      headBtnBg: cs('.chat-head [data-act=search]').backgroundColor,
      dot: getComputedStyle(d.querySelector('.chat-head .avatar'), '::after').content,
      wall: cs('.chat-thread').backgroundImage,
      field: cs('.chat-compose textarea').borderRadius,
    };
  });
  expect(look.headBtnShadow).toBe('none');
  expect(look.headBtnBg).toBe('rgba(0, 0, 0, 0)');
  expect(look.dot).toBe('""');
  expect(look.wall).toContain('radial-gradient');
  expect(look.wall).not.toContain('svg');
  expect(look.field).toBe('22px');
  expect(a.errors.concat(b.errors)).toEqual([]);
});

test('the new words are in all 19 language packs', async () => {
  const keys = JSON.parse(fs.readFileSync(path.join(__dirname, 'chat-pro-1225.keys.json'), 'utf8'));
  const src = ['chat.js', 'callbg.js'].map((f) => fs.readFileSync(path.join(ROOT, 'public', f), 'utf8')).join('\n');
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
