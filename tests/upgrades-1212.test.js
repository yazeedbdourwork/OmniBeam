// Seven upgrades of 2026-12-12 (what people ask for in KDE Connect, LocalSend, PairDrop and WeTransfer): devices that
// meet on a Wi-Fi with no internet through the OmniBeam app on a computer (apps/windows/lan.js), Wake-on-LAN from a
// phone, an email when a link is downloaded, the person's own commands run from the phone, a number called from the
// computer through the Android app, folder sync with the Android app (a folder of the phone, through SafFs.java), a
// tablet as a second screen. And their words in all 20 languages, How to Use and What's new.
const fs = require('fs');
const net = require('net');
const path = require('path');
const crypto = require('crypto');
const { test, expect } = require('@playwright/test');
const { openDevice, card, makeFile, menu } = require('./helpers');

const ROOT = path.join(__dirname, '..');
const SHIM = fs.readFileSync(path.join(ROOT, 'apps/android/app/src/main/assets/omnibeam-app.js'), 'utf8');
const ANDROID_UA = 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36 OmniBeamApp/1.7.0';
const WINDOWS_UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36 OmniBeamApp/1.7.0 Windows';
const PHONE_UA = 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36';
const OUTBOX = path.join(__dirname, '.data', 'emails.jsonl');
const mails = () => { try { return fs.readFileSync(OUTBOX, 'utf8').trim().split('\n').filter(Boolean).map((l) => JSON.parse(l)); } catch { return []; } };

let devices = [];
test.afterEach(async () => {
  for (const d of devices) await d.close();
  devices = [];
});
const open = async (browser, name, opts = {}) => { const d = await openDevice(browser, name, opts); devices.push(d); return d; };
const pairing = (secret, name) => ({ secret, name, at: Date.now(), seen: Date.now(), auto: false, trusted: false });
const newSecret = () => crypto.randomBytes(32).toString('hex');
async function more(page, name) {
  await card(page, name);
  await page.evaluate((n) => openActions([...peers.values()].find((p) => p.info.name === n)), name);
  const dlg = page.locator('#dlg-actions');
  await expect(dlg).toBeVisible();
  return dlg;
}

// A fake Windows app (preload.js). window.__pc: what the page asked of pcinput.js; __cmds: My commands; __screens
const windowsApp = (extra = {}) => (context) => context.addInitScript((extra) => {
  window.__pc = [];
  window.__ran = [];
  window.__cmds = extra.cmds || [];
  window.OmniBeamApp = {
    platform: 'windows',
    show() {}, notify() {}, progress() {}, onNotif() {}, onAction() {}, onFiles() {},
    pc: async (cmd) => { window.__pc.push(cmd); return cmd.a === 'hi' ? { ok: true, mouse: true, keys: true } : { ok: true }; },
    commands: async (o) => {
      if (o.a === 'list') return { ok: true, list: window.__cmds };
      if (o.a === 'run') { const c = window.__cmds.find((x) => x.id === o.id); if (c) window.__ran.push(c.id); return c ? { ok: true, name: c.name } : { ok: false }; }
      return { ok: false };
    },
    wake: async (o) => (o.a === 'info' ? { ok: true, cards: extra.cards || [] } : { ok: false }),
    screens: async (o) => (o.a === 'list' ? { ok: true, list: extra.screens || [] } : (window.__picked = o.id, { ok: true })),
  };
}, extra);

// The Android app: the shim (omnibeam-app.js) over a fake native side. window.__sent: what the page asked of it.
// phone -> PhoneCtl, wol -> a Wake-on-LAN packet, fs -> SafFs.java (a folder kept in window.__files: doc id -> entry)
const androidApp = (context) => Promise.all([
  context.addInitScript(() => {
    window.__sent = [];
    window.__state = { access: true, music: null, ring: 'normal', dnd: false, vol: 40, screen: true, touch: true };
    window.__files = { root: { dir: true, name: 'Camera', kids: ['root/a'] }, 'root/a': { name: 'trip.txt', data: 'hello from the phone', m: 1700000000000 } };
    window.__answer = (o) => window.OmniBeamNative.onmessage({ data: JSON.stringify(o) });
    const b64 = (s) => btoa(unescape(encodeURIComponent(s)));
    const fsCmd = (c) => {
      const F = window.__files;
      const e = F[c.doc];
      if (c.a === 'pick') return { ok: true, tree: 'content://tree/camera', doc: 'root', name: 'Camera' };
      if (c.a === 'ok') return { ok: !!e };
      if (c.a === 'list') return { ok: true, items: e.kids.map((d) => ({ d, n: F[d].name, dir: !!F[d].dir, s: (F[d].data || '').length, m: F[d].m })) };
      if (c.a === 'stat') return e ? { ok: true, s: (e.data || '').length, m: e.m } : { ok: false };
      if (c.a === 'read') { const s = e.data.slice(c.off, c.off + c.len); return { ok: true, b64: b64(s), eof: c.off + c.len >= e.data.length }; }
      if (c.a === 'file') {
        let d = e.kids.find((k) => F[k].name === c.name);
        if (!d && c.create) { d = `${c.doc}/${c.name}`; F[d] = { name: c.name, data: '', m: Date.now() }; e.kids.push(d); }
        return d ? { ok: true, doc: d } : { ok: false };
      }
      if (c.a === 'write') { const s = decodeURIComponent(escape(atob(c.b64))); e.data = c.first ? s : e.data + s; e.m = Date.now(); return { ok: true }; }
      return { ok: false };
    };
    window.OmniBeamNative = {
      postMessage(x) {
        const m = JSON.parse(x);
        window.__sent.push(m);
        if (m.t === 'phone') {
          const c = m.cmd || {};
          setTimeout(() => window.__answer({ t: 'phone-res', id: m.id, res: c.a === 'state' ? window.__state : { ok: true } }), 0);
        } else if (m.t === 'wol') setTimeout(() => window.__answer({ t: 'wol-res', id: m.id, ok: true }), 0);
        else if (m.t === 'fs') setTimeout(() => window.__answer({ t: 'fs-res', id: m.id, res: fsCmd(m.cmd || {}) }), 0);
      },
    };
  }),
  context.addInitScript(SHIM),
]);

// ---------- No internet: the meeting point on this Wi-Fi ----------
// lan.js runs here, in the test, as the OmniBeam app on a computer would. Each page reaches it through a fake
// OmniBeamApp.lan, a TCP connection made here for it (what main.js does for the app's page).
test('no internet: devices meet through the OmniBeam app on this Wi-Fi, and send files there', async ({ browser }) => {
  const lan = require('../apps/windows/lan.js');
  await lan.serve();
  const hub = lan.chosen();
  expect(hub).toBeTruthy();
  const socks = [];
  const bridge = (context) => Promise.all([
    context.exposeBinding('__lan', async (src, op, arg) => {
      const page = src.page;
      const tell = (m) => page.evaluate((m) => window.__lanOn?.(m), m).catch(() => {});
      if (op === 'hubs') return 1;
      if (op === 'open') {
        page.__sock?.destroy();
        const sock = net.connect(hub.port, '127.0.0.1');
        page.__sock = sock;
        socks.push(sock);
        sock.on('connect', () => tell({ t: 'open' }));
        lan.reader(sock, (kind, payload) => tell(kind === 1 ? { t: 'msg', s: payload.toString('utf8') } : { t: 'bin', b64: payload.toString('base64') }));
        sock.on('close', () => tell({ t: 'close' }));
        sock.on('error', () => {});
        return { ok: true };
      }
      if (op === 'send' && page.__sock) page.__sock.write(lan.frame(1, Buffer.from(arg, 'utf8')));
      if (op === 'bin' && page.__sock) page.__sock.write(lan.frame(2, Buffer.from(arg, 'base64')));
      if (op === 'close') page.__sock?.destroy();
      return { ok: true };
    }),
    context.addInitScript(() => {
      const toB64 = (u) => { let s = ''; for (let i = 0; i < u.length; i += 8192) s += String.fromCharCode.apply(null, u.subarray(i, i + 8192)); return btoa(s); };
      const fromB64 = (b) => Uint8Array.from(atob(b), (c) => c.charCodeAt(0));
      // window.__noServer: omnibeam.site can't be reached (its WebSockets fail at once: a path the server turns away, as the page's CSP allows only its own host)
      const RealWS = window.WebSocket;
      window.WebSocket = function (url, p) { return window.__noServer ? new RealWS(location.origin.replace(/^http/, 'ws') + '/no-server') : new RealWS(url, p); };
      window.WebSocket.prototype = RealWS.prototype;
      Object.assign(window.WebSocket, { CONNECTING: 0, OPEN: 1, CLOSING: 2, CLOSED: 3 });
      // (and its HTTPS polling, which the page falls back to after two failed WebSockets)
      const realFetch = window.fetch;
      window.fetch = function (url, o) { return window.__noServer && /^\/poll\//.test(String(url)) ? Promise.reject(new TypeError('Failed to fetch')) : realFetch.call(this, url, o); };
      window.OmniBeamApp = {
        platform: 'windows', show() {}, notify() {}, progress() {}, onNotif() {}, onAction() {}, onFiles() {},
        lan: {
          hubs: () => window.__lan('hubs'),
          open: () => window.__lan('open'),
          close: () => window.__lan('close'),
          send: (s) => { window.__lan('send', s); },
          sendBin: (u) => { window.__lan('bin', toB64(u)); },
          on: (fn) => { window.__lanOn = (m) => fn(m.t === 'bin' ? { t: 'bin', data: fromB64(m.b64) } : m); },
        },
      };
    }),
  ]);
  try {
    const a = await open(browser, 'Cabin Laptop', { userAgent: WINDOWS_UA, setup: bridge });
    const b = await open(browser, 'Cabin Desktop', { userAgent: WINDOWS_UA, setup: bridge });
    await card(a.page, 'Cabin Desktop');
    // The internet goes: the server can't be reached any more
    // (closed first: a socket closed while offline waits a long time for the server's answer)
    for (const d of [a, b]) {
      await d.page.evaluate(() => { window.__noServer = true; ws.close(); });
      await expect.poll(() => d.page.evaluate(() => !ws || ws.lan || ws.readyState !== WebSocket.OPEN)).toBe(true);
      await d.context.setOffline(true);
    }
    await expect(a.page.locator('#me-scope')).toHaveText('No internet: devices on this Wi-Fi only', { timeout: 20000 });
    await expect(b.page.locator('#me-scope')).toHaveText('No internet: devices on this Wi-Fi only', { timeout: 20000 });
    expect(await a.page.evaluate(() => ws.lan === true && Lan.on)).toBe(true);
    // They find each other at the meeting point, and a file goes over
    const target = await card(a.page, 'Cabin Desktop');
    const chooser = a.page.waitForEvent('filechooser');
    await target.hover();
    await target.locator('[data-act=files]').click();
    await (await chooser).setFiles([makeFile('map.bin', 30000)]);
    const ask = b.page.locator('#dlg-request');
    await expect(ask).toBeVisible({ timeout: 30000 });
    await ask.locator('[data-act=accept]').click();
    await expect.poll(() => b.page.evaluate(() => History.items.map((f) => f.name)), { timeout: 60000 }).toContain('map.bin');
    // Pairing secrets never go to the meeting point: only the device's name, kind and picture
    const sent = [];
    await a.page.evaluate(() => { const s = ws.send.bind(ws); window.__lanSent = []; window.OmniBeamApp.lan.send = (x) => { window.__lanSent.push(x); window.__lan('send', x); }; return s; });
    await a.page.evaluate(() => ws.send(JSON.stringify({ type: 'intro', device: 'Windows', name: 'Cabin Laptop', pairs: ['secret'], avatar: '' })));
    await a.page.evaluate(() => ws.send(JSON.stringify({ type: 'join-code', code: '123456' })));
    sent.push(...await a.page.evaluate(() => window.__lanSent));
    expect(sent).toHaveLength(1);
    expect(JSON.parse(sent[0])).toEqual({ type: 'intro', device: 'Windows', name: 'Cabin Laptop', avatar: '' });
    expect(a.errors).toEqual([]);
    expect(b.errors).toEqual([]);
  } finally {
    for (const s of socks) s.destroy();
    lan.stop();
  }
});

test('lan.js: the meeting point relays messages and binary frames between the devices, and says who left', async () => {
  const lan = require('../apps/windows/lan.js');
  await lan.serve();
  const hub = lan.chosen();
  const client = () => new Promise((resolve) => {
    const sock = net.connect(hub.port, '127.0.0.1');
    const got = [];
    lan.reader(sock, (kind, payload) => got.push(kind === 1 ? JSON.parse(payload.toString('utf8')) : { bin: payload }));
    sock.on('connect', () => resolve({ sock, got, send: (o) => sock.write(lan.frame(1, Buffer.from(JSON.stringify(o)))) }));
  });
  try {
    const x = await client();
    const y = await client();
    await expect.poll(() => x.got.find((m) => m.type === 'hello')).toBeTruthy();
    const xId = x.got.find((m) => m.type === 'hello').id;
    await expect.poll(() => y.got.find((m) => m.type === 'hello')).toBeTruthy();
    const yId = y.got.find((m) => m.type === 'hello').id;
    x.send({ type: 'intro', device: 'Windows', name: 'X' });
    y.send({ type: 'intro', device: 'Android', name: 'Y' });
    await expect.poll(() => x.got.some((m) => (m.type === 'peer-joined' && m.peer?.id === yId) || (m.type === 'peers' && m.peers?.some((p) => p.id === yId)))).toBe(true);
    x.send({ type: 'signal', to: yId, data: { hi: 1 } });
    await expect.poll(() => y.got.find((m) => m.type === 'signal')).toMatchObject({ from: xId, data: { hi: 1 } });
    // Binary relay: [36-byte id][data] -> the other gets [sender's id][data]
    x.sock.write(lan.frame(2, Buffer.concat([Buffer.from(yId.padEnd(36)), Buffer.from('bytes')])));
    await expect.poll(() => y.got.find((m) => m.bin)?.bin.subarray(36).toString()).toBe('bytes');
    x.sock.destroy();
    await expect.poll(() => y.got.some((m) => m.type === 'peer-left' && m.id === xId)).toBe(true);
    y.sock.destroy();
  } finally {
    lan.stop();
  }
});

// ---------- Wake my computer ----------
test('wake a computer: it tells its paired phone its address, and Wake it up sends the packet from the phone', async ({ browser }) => {
  const s = newSecret();
  const card1 = { mac: 'aa:bb:cc:dd:ee:01', ip: '192.168.1.20', mask: '255.255.255.0' };
  const pc = await open(browser, 'Study PC', { userAgent: WINDOWS_UA, storage: { 'omnibeam-paired': JSON.stringify([pairing(s, 'Pocket Phone')]) }, setup: windowsApp({ cards: [card1] }) });
  const ph = await open(browser, 'Pocket Phone', { userAgent: ANDROID_UA, touch: true, storage: { 'omnibeam-paired': JSON.stringify([pairing(s, 'Study PC')]) }, setup: androidApp });
  await card(ph.page, 'Study PC');
  // Once connected, the computer says where it is (once a day)
  await expect.poll(() => ph.page.evaluate(() => JSON.parse(localStorage.getItem('omnibeam-paired'))[0].wake), { timeout: 30000 }).toEqual([card1]);
  // The computer goes to sleep: its card is greyed, with Wake it up
  await pc.close();
  devices = devices.filter((d) => d !== pc);
  const chip = ph.page.locator('.peer.offline .wake-chip');
  await expect(chip).toBeVisible({ timeout: 30000 });
  await expect(chip).toContainText('Wake it up');
  await chip.click();
  await expect.poll(() => ph.page.evaluate(() => window.__sent.filter((m) => m.t === 'wol').map((m) => m.cards))).toEqual([[card1]]);
  await expect(ph.page.locator('#toast')).toContainText('Wake-up sent to Study PC');
  await expect(ph.page.locator('.peer.offline .status')).toContainText('Waking it up…');
  expect(ph.errors).toEqual([]);
});

// ---------- Email when a link is downloaded ----------
test('a link can email me when someone downloads it, in my language, a few times at most', async ({ browser, request }) => {
  const a = await open(browser, 'Alert Laptop', { setup: (context) => context.setExtraHTTPHeaders({ 'X-Forwarded-For': '203.0.113.171' }) });
  await menu(a.page, 'btn-link');
  const dlg = a.page.locator('#dlg-link');
  await expect(dlg).toBeVisible();
  await expect(dlg.locator('#link-alert-to')).toBeHidden();
  await dlg.locator('#link-alert').check();
  await expect(dlg.locator('#link-alert-to')).toBeVisible();
  await dlg.locator('#link-alert-to').fill('me@example.com');
  const chooser = a.page.waitForEvent('filechooser');
  await dlg.locator('[data-act=pick]').click();
  await (await chooser).setFiles([makeFile('slides.pdf', 50 * 1024, 'application/pdf')]);
  await expect(a.page.locator('#link-done')).toBeVisible({ timeout: 60000 });
  await expect.poll(() => a.page.evaluate(() => JSON.parse(localStorage.getItem('omnibeam-links')).pop().alert)).toBe(true);
  await expect(a.page.locator('#link-list')).toContainText('✉ Email on download');
  expect(await a.page.evaluate(() => localStorage.getItem('omnibeam-link-alert-to'))).toBe('me@example.com');
  const link = await a.page.evaluate(() => JSON.parse(localStorage.getItem('omnibeam-links')).pop());
  // Someone downloads it: one email to me
  const before = mails().filter((m) => m.to[0] === 'me@example.com').length;
  expect((await request.get(`/api/drop/${link.id}/data`, { headers: { 'X-Forwarded-For': '203.0.113.172' } })).status()).toBe(200);
  await expect.poll(() => mails().filter((m) => m.to[0] === 'me@example.com').length).toBe(before + 1);
  const mail = mails().filter((m) => m.to[0] === 'me@example.com').pop();
  expect(mail.subject).toBe('Your files were downloaded');
  expect(mail.text).toContain('Someone downloaded your files: slides.pdf');
  expect(mail.text).toContain('Downloads: 1');
  // A second download soon after: no second email (at most one every 3 hours)
  expect((await request.get(`/api/drop/${link.id}/data`, { headers: { 'X-Forwarded-For': '203.0.113.173' } })).status()).toBe(200);
  await a.page.waitForTimeout(1000);
  expect(mails().filter((m) => m.to[0] === 'me@example.com').length).toBe(before + 1);
  // Only the link's owner can turn it on, and only to a real address
  expect((await request.post(`/api/drop/${link.id}/alert`, { data: { to: 'x@example.com', lang: 'en', names: 'a' } })).status()).toBeGreaterThanOrEqual(400);
  expect((await request.post(`/api/drop/${link.id}/alert`, { headers: { 'X-Drop-Token': link.token }, data: { to: 'not an address', lang: 'en', names: 'a' } })).status()).toBe(400);
  expect(a.errors).toEqual([]);
});

// ---------- My commands ----------
test('my commands: added on the computer, run from the paired phone', async ({ browser }) => {
  const s = newSecret();
  const cmds = [{ id: 'c1', name: 'Open the notes' }, { id: 'c2', name: 'Shut down in an hour' }];
  const pc = await open(browser, 'Office PC', { userAgent: WINDOWS_UA, storage: { 'omnibeam-paired': JSON.stringify([pairing(s, 'Cmd Phone')]) }, setup: windowsApp({ cmds }) });
  const ph = await open(browser, 'Cmd Phone', { userAgent: PHONE_UA, touch: true, storage: { 'omnibeam-paired': JSON.stringify([pairing(s, 'Office PC')]) } });
  const dlg = await more(ph.page, 'Office PC');
  await dlg.locator('[data-act=pc]').click();
  const panel = ph.page.locator('#dlg-pc');
  const ask = pc.page.locator('#dlg-pc-ask');
  await expect(ask).toBeVisible({ timeout: 20000 });
  await ask.locator('[data-act=yes]').click();
  await expect(panel.locator('.pc-state')).toBeHidden({ timeout: 15000 });
  await panel.locator('[data-tab=cmds]').click();
  await expect(panel.locator('.pc-cmds-note')).toHaveText('Tap one to run it on Office PC.');
  await expect(panel.locator('[data-cmd]')).toHaveText(['▶ Open the notes', '▶ Shut down in an hour']);
  await panel.locator('[data-cmd=c2]').click();
  await expect.poll(() => pc.page.evaluate(() => window.__ran)).toEqual(['c2']);
  await expect(ph.page.locator('#toast')).toContainText('“Shut down in an hour” is running on Office PC');
  // Only commands added there: an unknown id runs nothing
  await ph.page.evaluate(() => [...peers.values()].find((p) => p.info.name === 'Office PC').sendJson({ t: 'pc', a: 'run', k: 'nope' }));
  await ph.page.waitForTimeout(500);
  expect(await pc.page.evaluate(() => window.__ran)).toEqual(['c2']);
  expect(pc.errors).toEqual([]);
  expect(ph.errors).toEqual([]);
});

// ---------- Call a number from the computer ----------
test('call a number from the computer: the Android phone dials it', async ({ browser }) => {
  const s = newSecret();
  const pc = await open(browser, 'Dial PC', { storage: { 'omnibeam-paired': JSON.stringify([pairing(s, 'Dial Phone')]) } });
  const ph = await open(browser, 'Dial Phone', { userAgent: ANDROID_UA, touch: true, storage: { 'omnibeam-paired': JSON.stringify([pairing(s, 'Dial PC')]) }, setup: androidApp });
  const dlg = await more(pc.page, 'Dial Phone');
  await dlg.locator('[data-act=phone]').click();
  const panel = pc.page.locator('#dlg-phone');
  const ask = ph.page.locator('#dlg-ph-ask');
  await expect(ask).toBeVisible({ timeout: 20000 });
  await ask.locator('[data-act=yes]').click();
  await expect(panel.locator('.ph-dial h4')).toHaveText('Call a number');
  await panel.locator('[data-a=dial]').click();
  await expect(pc.page.locator('#toast')).toContainText('Type a phone number first');
  await panel.locator('.ph-num').fill('+1 (555) 010-2030');
  await panel.locator('[data-a=dial]').click();
  await expect.poll(() => ph.page.evaluate(() => window.__sent.filter((m) => m.t === 'phone' && m.cmd.a === 'dial').map((m) => m.cmd))).toEqual([{ a: 'dial', n: '+15550102030' }]);
  expect(pc.errors).toEqual([]);
  expect(ph.errors).toEqual([]);
});

// ---------- Folder sync with the Android app ----------
test('the Android app: a folder of the phone works like a computer folder for Sync a folder', async ({ browser }) => {
  // (Android's WebView has no folder picker of its own; this test browser has one, taken away first)
  const noPicker = (context) => context.addInitScript(() => Object.defineProperty(window, 'showDirectoryPicker', { value: undefined, writable: true, configurable: true }));
  const ph = await open(browser, 'Sync Phone', { userAgent: ANDROID_UA, touch: true, setup: (context) => noPicker(context).then(() => androidApp(context)) });
  await expect(ph.page.locator('#btn-fsync')).not.toHaveAttribute('hidden', '');
  const got = await ph.page.evaluate(async () => {
    const dir = await window.showDirectoryPicker();
    const names = [];
    let text = '';
    for await (const [name, h] of dir.entries()) {
      names.push([name, h.kind, h.meta?.size]);
      if (h.kind === 'file') text = await (await h.getFile()).text();
    }
    const fh = await dir.getFileHandle('from-pc.txt', { create: true });
    const w = await fh.createWritable();
    await w.write(new Blob(['hello from the computer']));
    await w.close();
    const again = window.OmniBeamApp.folder(dir.__android);
    return { picker: window.showDirectoryPicker.android, names, text, written: window.__files['root/from-pc.txt'].data, meta: fh.meta.size, same: await again.isSameEntry(dir), perm: await again.queryPermission() };
  });
  expect(got).toEqual({ picker: true, names: [['trip.txt', 'file', 20]], text: 'hello from the phone', written: 'hello from the computer', meta: 23, same: true, perm: 'granted' });
  expect(ph.errors).toEqual([]);
});

// ---------- A second screen ----------
test('a tablet as a second screen: the computer picks the screen, and taps on the tablet click there', async ({ browser }) => {
  const s = newSecret();
  const screens = [{ id: '1', n: 1, w: 1920, h: 1080, primary: true }, { id: '2', n: 2, w: 1280, h: 800, primary: false }];
  const pc = await open(browser, 'Wide PC', { userAgent: WINDOWS_UA, storage: { 'omnibeam-paired': JSON.stringify([pairing(s, 'Big Tablet')]) }, setup: windowsApp({ screens }) });
  const tab = await open(browser, 'Big Tablet', { userAgent: PHONE_UA, touch: true, storage: { 'omnibeam-paired': JSON.stringify([pairing(s, 'Wide PC')]) } });
  await pc.page.evaluate(() => {
    navigator.mediaDevices.getDisplayMedia = async () => {
      const c = document.createElement('canvas');
      c.width = 640; c.height = 400;
      const ctx = c.getContext('2d');
      let n = 0;
      setInterval(() => { ctx.fillStyle = `hsl(${(n += 20) % 360} 70% 50%)`; ctx.fillRect(0, 0, 640, 400); }, 100);
      return c.captureStream(10);
    };
  });
  const dlg = await more(pc.page, 'Big Tablet');
  await expect(dlg.locator('[data-act=second]')).toHaveText(/Use it as a second screen/);
  await dlg.locator('[data-act=second]').click();
  const ss = pc.page.locator('#dlg-second');
  await expect(ss.locator('#ss-title')).toHaveText('Use Big Tablet as a second screen');
  await expect(ss.locator('.ss-list label')).toHaveText(['Screen 1 · 1920 × 1080 · main', 'Screen 2 · 1280 × 800']);
  await expect(ss.locator('input[value="2"]')).toBeChecked();
  await ss.locator('[data-act=go]').click();
  await expect.poll(() => pc.page.evaluate(() => window.__picked)).toBe('2');
  const ask = tab.page.locator('#dlg-screen-ask');
  await expect(ask).toBeVisible({ timeout: 20000 });
  await ask.locator('[data-act=yes]').click();
  const view = tab.page.locator('#dlg-screen');
  await expect(view).toBeVisible();
  await expect(view.locator('[data-k=full]')).toBeVisible();
  await expect.poll(() => tab.page.evaluate(() => document.querySelector('#dlg-screen video').videoWidth), { timeout: 20000 }).toBe(640);
  // A tap in the middle of the picture: a click in the middle of screen 2
  const box = await view.locator('video').boundingBox();
  await tab.page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
  await expect.poll(() => pc.page.evaluate(() => window.__pc.filter((c) => c.a === 'abs' || c.a === 'click'))).toEqual([
    { a: 'abs', d: '2', fx: expect.closeTo(0.5, 1), fy: expect.closeTo(0.5, 1) }, { a: 'click', b: 'l' },
  ]);
  expect(pc.errors).toEqual([]);
  expect(tab.errors).toEqual([]);
});

test('a computer with one screen says how to add a virtual one, or shows the main screen', async ({ browser }) => {
  const s = newSecret();
  const pc = await open(browser, 'Small PC', { userAgent: WINDOWS_UA, storage: { 'omnibeam-paired': JSON.stringify([pairing(s, 'Side Tablet')]) }, setup: windowsApp({ screens: [{ id: '1', n: 1, w: 1920, h: 1080, primary: true }] }) });
  await open(browser, 'Side Tablet', { userAgent: PHONE_UA, touch: true, storage: { 'omnibeam-paired': JSON.stringify([pairing(s, 'Small PC')]) } });
  await pc.page.evaluate(async () => { await window.loadSecond(); window.Second.start([...peers.values()].find((p) => p.info.name === 'Side Tablet')); }).catch(async () => {
    const dlg = await more(pc.page, 'Side Tablet');
    await dlg.locator('[data-act=second]').click();
  });
  const ss = pc.page.locator('#dlg-second');
  await expect(ss).toContainText('This computer has one screen.');
  // (how, for this computer's system)
  await expect(ss.locator('.ss-how')).toContainText(/Virtual Display Driver|BetterDisplay|display settings/);
  await expect(ss.locator('[data-act=go]')).toHaveText('Show my screen there');
});

// ---------- The apps ----------
test('the apps: the native parts are there, and the version is 1.7.0 or later', async () => {
  const manifest = fs.readFileSync(path.join(ROOT, 'apps/android/app/src/main/AndroidManifest.xml'), 'utf8');
  for (const p of ['android.permission.CALL_PHONE', 'CHANGE_WIFI_MULTICAST_STATE', 'android.hardware.telephony']) expect(manifest, p).toContain(p);
  expect(manifest).not.toContain('SMS');
  const java = (f) => fs.readFileSync(path.join(ROOT, 'apps/android/app/src/main/java/site/omnibeam/app', f), 'utf8');
  for (const c of ['case "fs"', 'case "wol"', '"lan-hubs"']) expect(java('Bridge.java'), c).toContain(c);
  expect(java('PhoneCtl.java')).toContain('placeCall');
  expect(java('SafFs.java')).toContain('takePersistableUriPermission');
  expect(java('LanLink.java')).toContain('MulticastLock');
  const main = fs.readFileSync(path.join(ROOT, 'apps/windows/main.js'), 'utf8');
  for (const h of ["'omnibeam-cmds'", "'omnibeam-wake'", "'omnibeam-screens'", "'omnibeam-lan'"]) expect(main, h).toContain(h);
  const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'apps/windows/package.json'), 'utf8'));
  expect(pkg.build.files).toContain('lan.js');
  const version = JSON.parse(fs.readFileSync(path.join(ROOT, 'apps/version.json'), 'utf8'));
  expect(version.version).toMatch(/^1\.([7-9]|\d{2,})\./);
  expect(version.androidVersionCode).toBeGreaterThanOrEqual(9);
  // pcinput.js: the absolute move a tablet's tap needs
  expect(fs.readFileSync(path.join(ROOT, 'apps/windows/pcinput.js'), 'utf8')).toContain("'abs'");
});

test("the new words are in all 20 languages, How to Use has the seven new entries, and What's new lists them", async ({ request }) => {
  const keys = JSON.parse(fs.readFileSync(path.join(__dirname, 'upgrades-1212.keys.json'), 'utf8'));
  const langs = fs.readdirSync(path.join(ROOT, 'public/lang')).filter((f) => f.endsWith('.js'));
  expect(langs.length).toBe(19);
  for (const f of langs) {
    const pack = require(path.join(ROOT, 'public/lang', f));
    for (const k of keys) expect(pack.strings[k], `${f}: ${k}`).toBeTruthy();
  }
  const ids = ['no-internet', 'wake-computer', 'link-email', 'my-commands', 'call-from-pc', 'phone-folder-sync', 'second-screen'];
  for (const code of ['', '/ar', '/ja']) {
    const html = await (await request.get(`${code}/how-to-use`)).text();
    for (const id of ids) expect(html, `${code} ${id}`).toContain(`id="${id}"`);
  }
  // (What's new moves on with each release: upgrades-1213 checks the newest)
  expect((fs.readFileSync(path.join(ROOT, 'public/app.js'), 'utf8').match(/const NEWS_ID = '([\w-]+)'/) || [])[1] >= '2026-12-12').toBe(true); // a later NEWS_ID is fine (dates compare as text)
});
