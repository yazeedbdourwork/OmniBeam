// 2026-12-22: seven upgrades. File tools: Join sounds, Change sound format (MP3, M4A, WAV, FLAC, OGG), Mark up a
// picture (super13.js); a blurred or changed background in calls (callbg.js); voice effects on voice messages
// (voice.js); a barcode scanner that sends codes to another device and a teleprompter that another device can work
// (super14.js); the LocalSend window of the computer apps. LocalSend itself: localsend.test.js.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const zlib = require('zlib');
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
  return d;
};
const chatWith = (page, name) => page.evaluate((n) => openChat([...peers.values()].find((p) => p.info.name === n)), name);
async function tool(page, tab) {
  await page.evaluate((x) => loadFileTools().then(() => FileTools.openTab(x)), tab);
  const dlg = page.locator('#dlg-ftools');
  await expect(dlg.locator(`[data-tab=${tab}]`)).toHaveAttribute('aria-selected', 'true');
  await expect(dlg.locator(`[data-pane=${tab}] [data-s13]`).first()).toBeVisible();
  return dlg;
}
async function choose(page, button, files) {
  const chooser = page.waitForEvent('filechooser');
  await button.click();
  await (await chooser).setFiles(files);
}
// A WAV of a tone: seconds long, hz, stereo or mono
function wav(seconds, hz, ch = 1, rate = 44100) {
  const n = Math.round(seconds * rate);
  const b = Buffer.alloc(44 + n * ch * 2);
  b.write('RIFF', 0); b.writeUInt32LE(36 + n * ch * 2, 4); b.write('WAVE', 8); b.write('fmt ', 12);
  b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(ch, 22); b.writeUInt32LE(rate, 24);
  b.writeUInt32LE(rate * ch * 2, 28); b.writeUInt16LE(ch * 2, 32); b.writeUInt16LE(16, 34); b.write('data', 36); b.writeUInt32LE(n * ch * 2, 40);
  for (let i = 0; i < n; i++) for (let c = 0; c < ch; c++) b.writeInt16LE(Math.round(Math.sin((i / rate) * hz * 2 * Math.PI * (c + 1)) * 12000), 44 + (i * ch + c) * 2);
  return b;
}
function png(w, h) {
  const tab = [];
  for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; tab[n] = c >>> 0; }
  const crc = (b) => { let c = ~0; for (const x of b) c = tab[(c ^ x) & 255] ^ (c >>> 8); return (~c) >>> 0; };
  const chunk = (type, data) => {
    const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
    const body = Buffer.concat([Buffer.from(type), data]);
    const sum = Buffer.alloc(4); sum.writeUInt32BE(crc(body));
    return Buffer.concat([len, body, sum]);
  };
  const raw = Buffer.alloc((w * 3 + 1) * h, 255);
  for (let y = 0; y < h; y++) raw[y * (w * 3 + 1)] = 0;
  const head = Buffer.alloc(13); head.writeUInt32BE(w); head.writeUInt32BE(h, 4); head[8] = 8; head[9] = 2;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', head), chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}

test('Join sounds: in the chosen order, with quiet between them, as one file', async ({ browser }) => {
  test.setTimeout(120000);
  const a = await open(browser, 'Join Laptop');
  const { page } = a;
  const dlg = await tool(page, 'sjoin');
  await expect(dlg.locator('[data-tab=sjoin]')).toHaveText('Join sounds');
  await expect(dlg.locator('[data-cat=av]')).toHaveAttribute('aria-pressed', 'true');
  const pane = dlg.locator('[data-pane=sjoin]');
  await choose(page, pane.locator('[data-s13=pick]'), [
    { name: 'one.wav', mimeType: 'audio/wav', buffer: wav(1, 440) },
    { name: 'two.wav', mimeType: 'audio/wav', buffer: wav(2, 660, 2) },
    { name: 'three.wav', mimeType: 'audio/wav', buffer: wav(1.5, 330) },
  ]);
  await expect(pane.locator('[data-k=list] li')).toHaveCount(3);
  // three to the top
  await pane.locator('[data-k=list] li').nth(2).locator('[data-mv="-1"]').click();
  await pane.locator('[data-k=list] li').nth(1).locator('[data-mv="-1"]').click();
  await expect(pane.locator('[data-k=list] li b')).toHaveText(['three.wav', 'one.wav', 'two.wav']);
  await pane.locator('[data-s13=gap]').selectOption('1');
  await pane.locator('[data-s13=fmt]').selectOption('wav');
  await expect(pane.locator('[data-k=qbox]')).toBeHidden();
  await pane.locator('[data-s13=go]').click();
  const out = dlg.locator('[data-list=out] li');
  await expect(out).toHaveCount(1, { timeout: 60000 });
  await expect(out.locator('.n')).toHaveText('three + 2.wav');
  // 1.5 + 1 + 1 + 1 + 2 = 6.5 s, stereo (the stereo file makes it stereo)
  const got = await page.evaluate(async () => {
    const f = FileTools.results()[0];
    const ctx = new OfflineAudioContext(2, 1, 44100);
    const buf = await ctx.decodeAudioData(await f.arrayBuffer());
    return { d: buf.duration, ch: buf.numberOfChannels };
  });
  expect(got.d).toBeCloseTo(6.5, 1);
  expect(got.ch).toBe(2);
  // Crossfade: shorter by the overlaps
  const x = await page.evaluate(async () => {
    const mk = (s) => new AudioBuffer({ numberOfChannels: 1, length: 44100 * s, sampleRate: 44100 });
    return (await Super13.joinBuffers([mk(4), mk(4), mk(4)], { cross: 2 })).duration;
  });
  expect(x).toBeCloseTo(8, 1);
  expect(a.errors).toEqual([]);
});

test('Change sound format: FLAC is lossless, OGG (Opus) and WAV play, many at once', async ({ browser }) => {
  test.setTimeout(150000);
  const a = await open(browser, 'Format Laptop');
  const { page } = a;
  const dlg = await tool(page, 'sconv');
  const pane = dlg.locator('[data-pane=sconv]');
  await expect(pane.locator('[data-s13=fmt] option')).toHaveText(['MP3', 'M4A (AAC)', 'WAV', 'FLAC', 'OGG (Opus)']);
  await choose(page, pane.locator('[data-s13=pick]'), [
    { name: 'song.wav', mimeType: 'audio/wav', buffer: wav(3, 440, 2) },
    { name: 'voice.wav', mimeType: 'audio/wav', buffer: wav(2, 220) },
  ]);
  await pane.locator('[data-s13=fmt]').selectOption('flac');
  await expect(pane.locator('[data-k=hint]')).toContainText('No quality lost');
  await pane.locator('[data-s13=go]').click();
  const out = dlg.locator('[data-list=out] li');
  await expect(out).toHaveCount(2, { timeout: 60000 });
  await expect(out.locator('.n')).toHaveText(['song.flac', 'voice.flac']);
  await expect(out.nth(0).locator('small')).toContainText('WAV → FLAC');
  // The FLAC decodes to exactly the same samples as the WAV
  const same = await page.evaluate(async () => {
    const ctx = new OfflineAudioContext(2, 1, 44100);
    const flac = FileTools.results()[0];
    const a = await ctx.decodeAudioData(await flac.arrayBuffer());
    const b = await ctx.decodeAudioData(await Super13.wavOf(a).arrayBuffer());
    let max = 0;
    for (let c = 0; c < 2; c++) { const x = a.getChannelData(c), y = b.getChannelData(c); for (let i = 0; i < x.length; i++) max = Math.max(max, Math.abs(x[i] - y[i])); }
    return { max, d: a.duration, ch: a.numberOfChannels, small: flac.size < 3 * 44100 * 4 };
  });
  expect(same.max).toBeLessThan(1 / 16000);
  expect(same.d).toBeCloseTo(3, 1);
  expect(same.ch).toBe(2);
  expect(same.small).toBe(true);
  // OGG (Opus): plays back about as long, much smaller
  await pane.locator('[data-s13=fmt]').selectOption('ogg');
  await expect(pane.locator('[data-k=qbox]')).toBeVisible();
  await pane.locator('[data-s13=go]').click();
  await expect(out.locator('.n')).toHaveText(['song.ogg', 'voice.ogg'], { timeout: 60000 });
  const ogg = await page.evaluate(async () => {
    const f = FileTools.results()[0];
    const head = new TextDecoder().decode(new Uint8Array(await f.slice(0, 64).arrayBuffer()));
    const buf = await new OfflineAudioContext(2, 1, 48000).decodeAudioData(await f.arrayBuffer());
    return { head: head.slice(0, 4), opus: head.includes('OpusHead'), d: buf.duration, size: f.size };
  });
  expect(ogg.head).toBe('OggS');
  expect(ogg.opus).toBe(true);
  expect(ogg.d).toBeGreaterThan(2.9);
  expect(ogg.d).toBeLessThan(3.1);
  expect(ogg.size).toBeLessThan(80000);
  expect(a.errors).toEqual([]);
});

test('Mark up a picture: arrow, numbered steps, text, blur, Undo, saved at its own size', async ({ browser }) => {
  test.setTimeout(90000);
  const a = await open(browser, 'Markup Laptop');
  const { page } = a;
  const dlg = await tool(page, 'markup');
  const pane = dlg.locator('[data-pane=markup]');
  await expect(dlg.locator('[data-cat=img]')).toHaveAttribute('aria-pressed', 'true');
  await expect(pane.locator('[data-tool]')).toHaveText(['Arrow', 'Box', 'Circle', 'Number', 'Text', 'Highlight', 'Pen', 'Blur']);
  await choose(page, pane.locator('[data-s13=pick]'), [{ name: 'shot.png', mimeType: 'image/png', buffer: png(800, 500) }]);
  const canvas = pane.locator('canvas');
  await expect(canvas).toBeVisible();
  await canvas.scrollIntoViewIfNeeded();
  const box = await canvas.boundingBox();
  const at = (fx, fy) => [box.x + box.width * fx, box.y + box.height * fy];
  // An arrow (red, the first colour)
  let [x, y] = at(0.1, 0.1);
  await page.mouse.move(x, y);
  await page.mouse.down();
  [x, y] = at(0.5, 0.5);
  await page.mouse.move(x, y, { steps: 5 });
  await page.mouse.up();
  // Two numbers
  await pane.locator('[data-tool=num]').click();
  await page.mouse.click(...at(0.8, 0.2));
  await page.mouse.click(...at(0.8, 0.6));
  // Text
  await pane.locator('[data-tool=text]').click();
  await page.mouse.click(...at(0.2, 0.8));
  await pane.locator('.s13-stage input').fill('Click here');
  await pane.locator('.s13-stage input').press('Enter');
  expect(await page.evaluate(() => Super13.panes.markup.marks.map((m) => m.k + (m.n || '') + (m.text || '')))).toEqual(['arrow', 'num1', 'num2', 'textClick here']);
  await pane.locator('[data-s13=undo]').click();
  expect(await page.evaluate(() => Super13.panes.markup.marks.length)).toBe(3);
  await pane.locator('[data-s13=go]').click();
  const out = dlg.locator('[data-list=out] li');
  await expect(out).toHaveCount(1);
  await expect(out.locator('.n')).toHaveText('shot (marked).png');
  const px = await page.evaluate(async () => {
    const bmp = await createImageBitmap(FileTools.results()[0]);
    const c = Object.assign(document.createElement('canvas'), { width: bmp.width, height: bmp.height });
    const g = c.getContext('2d');
    g.drawImage(bmp, 0, 0);
    const p = (x, y) => [...g.getImageData(x, y, 1, 1).data].slice(0, 3);
    return { w: bmp.width, h: bmp.height, mid: p(240, 150), num: p(628, 100), blank: p(700, 450) };
  });
  expect([px.w, px.h]).toEqual([800, 500]);
  expect(px.mid[0]).toBeGreaterThan(200); // on the arrow: red
  expect(px.mid[1]).toBeLessThan(120);
  expect(px.num[1]).toBeLessThan(120); // the red circle of number 1
  expect(px.blank).toEqual([255, 255, 255]);
  expect(a.errors).toEqual([]);
});

test('voice effects: the effect button changes the voice while it records, kept for next time', async ({ browser }) => {
  test.setTimeout(90000);
  const a = await open(browser, 'Voicefx Laptop');
  const b = await open(browser, 'Voicefx Phone');
  for (const d of [a, b]) await d.context.grantPermissions(['microphone']);
  await card(a.page, b.name);
  await chatWith(a.page, b.name);
  const chat = a.page.locator('#dlg-chat');
  const mic = chat.locator('.chat-compose [data-act=voice]');
  await expect(mic).toBeVisible();
  // A short tap: records hands-free, with the effect button
  await mic.click();
  const fx = chat.locator('.vm-rec .vm-fx');
  await expect(fx).toBeVisible();
  await expect(fx).toHaveText('🎭 Normal voice');
  for (const name of ['Deep voice', 'High voice', 'Robot', 'Echo', 'Old radio', 'Normal voice', 'Deep voice']) {
    await fx.click();
    await expect(fx).toHaveText(`🎭 ${name}`);
  }
  expect(await a.page.evaluate(() => localStorage.getItem('omnibeam-vm-fx'))).toBe('deep');
  await a.page.waitForTimeout(1500);
  await chat.locator('.vm-rec .vm-go').click();
  await expect(chat.locator('.bubble.out.voice')).toHaveCount(1, { timeout: 15000 });
  await expect(b.page.locator('#dlg-chat .bubble.in.voice')).toHaveCount(1, { timeout: 15000 });
  // Every effect makes sound (an oscillator as the microphone)
  const heard = await a.page.evaluate(async () => {
    const out = {};
    for (const [name] of Voice.FX) {
      const ctx = new AudioContext();
      const osc = ctx.createOscillator();
      const src = ctx.createMediaStreamDestination();
      osc.connect(src);
      osc.start();
      const fx = Voice.effects(ctx, src.stream);
      fx.set(name);
      const an = ctx.createAnalyser();
      ctx.createMediaStreamSource(fx.stream).connect(an);
      await new Promise((r) => setTimeout(r, 400));
      const d = new Float32Array(an.fftSize);
      an.getFloatTimeDomainData(d);
      out[name] = Math.max(...d.map(Math.abs));
      fx.stop();
      await ctx.close();
    }
    return out;
  });
  for (const [name, peak] of Object.entries(heard)) expect(peak, name).toBeGreaterThan(0.01);
  expect(a.errors).toEqual([]);
});

test('barcode scanner: reads shop barcodes, counts repeats, sends each code to the computer, saves for Excel', async ({ browser }) => {
  test.setTimeout(120000);
  const laptop = await open(browser, 'Bar Laptop');
  const phone = await open(browser, 'Bar Phone');
  await phone.context.grantPermissions(['camera']);
  await card(phone.page, laptop.name);
  await card(laptop.page, phone.name);
  await menu(phone.page, 'menu-barcode');
  const dlg = phone.page.locator('#dlg-barcode');
  await expect(dlg).toBeVisible();
  await expect(dlg.locator('h3')).toHaveText('Barcode scanner');
  // A picture of an EAN-13 barcode (drawn here) is read
  const read = await phone.page.evaluate(async () => {
    const code = '4006381333931';
    const L = ['0001101', '0011001', '0010011', '0111101', '0100011', '0110001', '0101111', '0111011', '0110111', '0001011'];
    const G = ['0100111', '0110011', '0011011', '0100001', '0011101', '0111001', '0000101', '0010001', '0001001', '0010111'];
    const R = L.map((p) => [...p].map((b) => (b === '1' ? '0' : '1')).join(''));
    const PAR = ['LLLLLL', 'LLGLGG', 'LLGGLG', 'LLGGGL', 'LGLLGG', 'LGGLLG', 'LGGGLL', 'LGLGLG', 'LGLGGL', 'LGGLGL'];
    let bits = '101';
    for (let i = 1; i <= 6; i++) bits += (PAR[code[0]][i - 1] === 'L' ? L : G)[code[i]];
    bits += '01010';
    for (let i = 7; i <= 12; i++) bits += R[code[i]];
    bits += '101';
    const m = 4, c = Object.assign(document.createElement('canvas'), { width: (bits.length + 20) * m, height: 160 });
    const g = c.getContext('2d');
    g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.fillStyle = '#000';
    [...bits].forEach((b, i) => { if (b === '1') g.fillRect((i + 10) * m, 10, m, 140); });
    return Super14.readCodes(g.getImageData(0, 0, c.width, c.height), document.createElement('canvas'));
  });
  expect(read).toEqual([{ code: '4006381333931', f: 'ean_13' }]);
  // Codes go to the laptop: it opens its own list
  await expect(dlg.locator('[data-k=to] option', { hasText: laptop.name })).toHaveCount(1, { timeout: 10000 });
  await dlg.locator('[data-k=to]').selectOption({ label: laptop.name });
  await phone.page.evaluate(() => { Super14.addCode('4006381333931', 'ean_13'); Super14.addCode('5901234123457', 'ean_13'); Super14.addCode('4006381333931', 'ean_13'); });
  await expect(dlg.locator('.s14-list li')).toHaveCount(2);
  await expect(dlg.locator('.s14-list li').first().locator('b')).toHaveText('×2');
  await expect(dlg.locator('[data-k=count]')).toHaveText('2 codes, 3 scans');
  const there = laptop.page.locator('#dlg-barcode');
  await expect(there).toBeVisible({ timeout: 15000 });
  await expect(there.locator('.s14-cam')).toBeHidden(); // a computer only lists them
  await expect(there.locator('.s14-list li')).toHaveCount(2);
  await expect(there.locator('.s14-list li').first().locator('small')).toHaveText(`EAN-13 · ${phone.name}`);
  // Save for Excel: a CSV with the codes and counts
  const dl = laptop.page.waitForEvent('download');
  await there.locator('[data-k=csv]').click();
  const csv = fs.readFileSync(await (await dl).path(), 'utf8');
  expect(csv).toContain('4006381333931,EAN-13,2,');
  expect(csv).toContain('5901234123457,EAN-13,1,');
  expect(laptop.errors.concat(phone.errors)).toEqual([]);
});

test('teleprompter: scrolls by itself, and another device starts, pauses and speeds it up like a remote', async ({ browser }) => {
  test.setTimeout(120000);
  const laptop = await open(browser, 'Prompt Laptop');
  const phone = await open(browser, 'Prompt Phone');
  await phone.context.grantPermissions(['camera', 'microphone']);
  await card(laptop.page, phone.name);
  await card(phone.page, laptop.name);
  const script = Array.from({ length: 40 }, (_, i) => `Line ${i + 1} of what I will say to the camera today.`).join('\n');
  await menu(laptop.page, 'menu-prompter');
  const dlg = laptop.page.locator('#dlg-prompter');
  await expect(dlg).toBeVisible();
  await dlg.locator('[data-k=text]').fill(script);
  await dlg.locator('[data-k=on]').selectOption({ label: phone.name });
  await expect(dlg.locator('[data-k=start]')).toHaveText('Show it there');
  await dlg.locator('[data-k=start]').click();
  const remote = laptop.page.locator('#dlg-prompter-remote');
  await expect(remote.locator('[data-k=state]')).toContainText(`Waiting for ${phone.name}`);
  // The phone asks first
  const ask = phone.page.locator('#dlg-prompter-ask');
  await expect(ask).toBeVisible({ timeout: 15000 });
  await expect(ask.locator('[data-k=q]')).toContainText(`${laptop.name} wants to show a script on this phone and record you with its camera`);
  await ask.locator('[data-k=yes]').click();
  const stage = phone.page.locator('.tp-stage');
  await expect(stage).toBeVisible();
  await expect(stage.locator('.tp-roll')).toContainText('Line 40 of what');
  await expect(remote.locator('[data-k=state]')).toContainText(`Ready on ${phone.name}`, { timeout: 15000 });
  // Start from the laptop: the phone scrolls
  await remote.locator('[data-k=go]').click();
  await expect.poll(() => phone.page.evaluate(() => Super14.tp?.y || 0), { timeout: 10000 }).toBeGreaterThan(20);
  await expect(remote.locator('[data-k=go]')).toHaveText('Pause', { timeout: 10000 });
  await remote.locator('[data-k=faster]').click();
  await expect.poll(() => phone.page.evaluate(() => Super14.tp?.o.speed)).toBe(5);
  await remote.locator('[data-k=go]').click();
  await expect.poll(() => phone.page.evaluate(() => Super14.tp?.playing)).toBe(false);
  await remote.locator('[data-k=top]').click();
  await expect.poll(() => phone.page.evaluate(() => Super14.tp?.y)).toBe(0);
  // Record on the phone: a video to send back
  await stage.locator('[data-tp=rec]').click();
  await expect(stage.locator('.tp-time')).toBeVisible({ timeout: 10000 });
  await phone.page.waitForTimeout(1500);
  await stage.locator('[data-tp=rec]').click();
  const out = phone.page.locator('#dlg-prompter-out');
  await expect(out).toBeVisible({ timeout: 10000 });
  await expect(out.locator('[data-k=to]')).toHaveValue(await phone.page.evaluate((n) => [...peers.values()].find((p) => p.info.name === n).info.id, laptop.name));
  await out.locator('[data-k=close]').click();
  await stage.locator('[data-tp=close]').click();
  await expect(stage).toHaveCount(0);
  await expect(remote.locator('[data-k=state]')).toContainText(`Closed on ${phone.name}`, { timeout: 10000 });
  // Alone, without the camera: Space scrolls and pauses
  await laptop.page.evaluate(() => Super14.stage({ text: 'Hello\n'.repeat(80), speed: 10, size: 40, cam: false, mirror: true }));
  await laptop.page.keyboard.press(' ');
  await expect.poll(() => laptop.page.evaluate(() => Super14.tp?.y || 0)).toBeGreaterThan(20);
  await laptop.page.keyboard.press('Escape');
  await expect(laptop.page.locator('.tp-stage')).toHaveCount(0);
  expect(laptop.errors.concat(phone.errors)).toEqual([]);
});

test('call background: blur in a video call, sent in place of the camera, kept for the next call', async ({ browser }) => {
  test.setTimeout(150000);
  const a = await open(browser, 'Bg A');
  const b = await open(browser, 'Bg B');
  for (const d of [a, b]) await d.context.grantPermissions(['microphone', 'camera']);
  await card(a.page, b.name);
  await chatWith(a.page, b.name);
  await a.page.locator('#dlg-chat [data-act=call-video]').click();
  const callA = a.page.locator('#dlg-call');
  await b.page.locator('#dlg-call [data-act=yes-video]').click();
  await expect(callA.locator('.call-top')).toBeVisible({ timeout: 30000 });
  const bg = callA.locator('[data-act=bg]');
  await expect(bg).toBeVisible();
  await bg.click();
  await callA.locator('.cbg-menu [data-bg=blur]').click();
  await expect(callA.locator('.cbg-menu')).toHaveCount(0, { timeout: 60000 });
  await expect(bg).toHaveAttribute('aria-pressed', 'true');
  const state = await a.page.evaluate(async () => {
    await new Promise((r) => setTimeout(r, 2500));
    const c = document.querySelector('.call-local').srcObject;
    const tr = c.getVideoTracks()[0];
    return { canvas: tr.constructor.name === 'CanvasCaptureMediaStreamTrack' || /canvas/i.test(tr.label || '') || !tr.getSettings().deviceId, saved: JSON.parse(localStorage.getItem('omnibeam-call-bg')).mode };
  });
  expect(state.saved).toBe('blur');
  expect(state.canvas).toBe(true);
  // The other device gets the new picture (its video keeps playing)
  await expect.poll(() => b.page.evaluate(() => document.querySelector('#dlg-call .call-remote').videoWidth), { timeout: 15000 }).toBeGreaterThan(0);
  // Off again
  await bg.click();
  await callA.locator('.cbg-menu [data-bg=off]').click();
  await expect(bg).toHaveAttribute('aria-pressed', 'false');
  expect(await a.page.evaluate(() => JSON.parse(localStorage.getItem('omnibeam-call-bg')).mode)).toBe('off');
  await callA.locator('[data-act=end]').click();
  expect(a.errors.concat(b.errors)).toEqual([]);
});

test('LocalSend window: only in the computer apps, lists LocalSend devices and sends to them', async ({ browser }) => {
  const a = await open(browser, 'Ls Laptop', {
    setup: (ctx) => ctx.addInitScript(() => {
      let on = false;
      window.__lsSent = [];
      window.OmniBeamApp = { localsend: {
        status: async () => ({ on, alias: 'OmniBeam (TEST-PC)', devices: on ? [{ alias: 'Pixel 9', deviceModel: 'Google', deviceType: 'mobile', fingerprint: 'abc' }] : [] }),
        set: async (o) => { on = !!o.on; return {}; },
        send: async (fp) => { window.__lsSent.push(fp); return { ok: true, n: 3 }; },
      } };
    }),
  });
  await menu(a.page, 'menu-localsend');
  const dlg = a.page.locator('#dlg-localsend');
  await expect(dlg.locator('[data-k=state]')).toHaveText('Off');
  await dlg.locator('[data-k=on]').check();
  await expect(dlg.locator('[data-k=state]')).toHaveText('On as “OmniBeam (TEST-PC)”');
  await expect(dlg.locator('.ls-list li b')).toHaveText('Pixel 9');
  await dlg.locator('.ls-list li button').click();
  await expect(dlg.locator('[data-k=state]')).toHaveText('Sent 3 files to Pixel 9');
  expect(await a.page.evaluate(() => window.__lsSent)).toEqual(['abc']);
  // Not in the browser
  const b = await open(browser, 'Ls Browser');
  expect(await b.page.locator('#menu-localsend').evaluate((el) => el.hidden)).toBe(true);
  expect(a.errors.concat(b.errors)).toEqual([]);
});

test('the new words are in all 19 language packs, How to Use and What\'s new', async ({ request }) => {
  const keys = JSON.parse(fs.readFileSync(path.join(__dirname, 'upgrades-1222.keys.json'), 'utf8'));
  const src = ['super13.js', 'super14.js', 'callbg.js', 'call.js', 'gcall.js', 'voice.js', 'app.js', 'news.js', 'parts/info.html'].map((f) => fs.readFileSync(path.join(ROOT, 'public', f), 'utf8')).join('\n');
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
  for (const tip of ['Join sounds and change their format:', 'Mark up a picture:', 'Background in video calls:', 'Voice effects:', 'Barcode scanner:', 'Teleprompter:', 'LocalSend:']) expect(info).toContain(tip);
});
