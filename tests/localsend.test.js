// 2026-12-22: the computer apps work with LocalSend (apps/windows/localsend.js, LocalSend protocol v2). Two copies on
// this computer (other ports) find each other by register, ask before files come, and send files both ways; tokens,
// addresses and file names are checked.
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const { test, expect } = require('@playwright/test');
const { create, cleanName } = require('../apps/windows/localsend.js');

const tmp = (n) => fs.mkdtempSync(path.join(os.tmpdir(), `ls-${n}-`));
const post = (port, p, body) => new Promise((resolve, reject) => {
  const b = Buffer.isBuffer(body) ? body : Buffer.from(JSON.stringify(body || {}));
  const req = http.request({ host: '127.0.0.1', port, path: p, method: 'POST', headers: { 'Content-Type': 'application/json', 'Content-Length': b.length } }, (res) => {
    const parts = [];
    res.on('data', (c) => parts.push(c));
    res.on('end', () => { let json = null; try { json = JSON.parse(Buffer.concat(parts).toString()); } catch {} resolve({ status: res.statusCode, json }); });
  });
  req.on('error', reject);
  req.end(b);
});

test('LocalSend: found by register, asks first, files go both ways, wrong tokens are refused', async () => {
  const dirA = tmp('a'), dirB = tmp('b');
  const asked = [];
  let answer = true;
  const got = [];
  const A = create({ alias: () => 'OmniBeam (A)', deviceModel: 'Windows', saveDir: () => dirA, port: 53417, multicast: '224.0.0.167', ask: async (from, files) => { asked.push({ from: from.alias, files }); return answer; }, done: (from, paths) => got.push(paths) });
  const B = create({ alias: () => 'Phone B', deviceModel: 'Android', saveDir: () => dirB, port: 53418, ask: async () => true, done: (from, paths) => got.push(paths) });
  try {
    expect((await A.start()).on).toBe(true);
    await B.start();
    // B tells A about itself the way a LocalSend app answers an announcement
    const r = await post(53417, '/api/localsend/v2/register', { ...B.info(), protocol: 'http' });
    expect(r.status).toBe(200);
    expect(r.json.alias).toBe('OmniBeam (A)');
    expect(r.json.protocol).toBe('http');
    const list = A.status().devices;
    expect(list.map((d) => d.alias)).toEqual(['Phone B']);
    A.remember({ ...B.info() }, '127.0.0.1');
    B.remember({ ...A.info() }, '127.0.0.1');

    // A sends two files to B
    const src = tmp('src');
    fs.writeFileSync(path.join(src, 'hello.txt'), 'hello from A');
    fs.writeFileSync(path.join(src, 'pic.png'), Buffer.alloc(300000, 7));
    const sent = await A.send(B.info().fingerprint, [path.join(src, 'hello.txt'), path.join(src, 'pic.png')]);
    expect(sent).toEqual({ ok: true, n: 2 });
    expect(fs.readFileSync(path.join(dirB, 'hello.txt'), 'utf8')).toBe('hello from A');
    expect(fs.statSync(path.join(dirB, 'pic.png')).size).toBe(300000);

    // B sends to A: A's person is asked with the names and sizes; declined = nothing comes
    answer = false;
    fs.writeFileSync(path.join(src, 'secret.txt'), 'x');
    expect(await B.send(A.info().fingerprint, [path.join(src, 'secret.txt')])).toEqual({ ok: false, why: 'declined' });
    expect(asked[0].from).toBe('Phone B');
    expect(asked[0].files).toEqual([{ id: expect.any(String), name: 'secret.txt', size: 1 }]);
    expect(fs.existsSync(path.join(dirA, 'secret.txt'))).toBe(false);
    answer = true;
    expect(await B.send(A.info().fingerprint, [path.join(src, 'secret.txt')])).toEqual({ ok: true, n: 1 });
    expect(fs.readFileSync(path.join(dirA, 'secret.txt'), 'utf8')).toBe('x');
    // Same name again: kept beside it
    expect(await B.send(A.info().fingerprint, [path.join(src, 'secret.txt')])).toEqual({ ok: true, n: 1 });
    expect(fs.existsSync(path.join(dirA, 'secret (1).txt'))).toBe(true);

    // A made-up upload (no session, wrong token) and a bad name are refused or cleaned
    const prep = await post(53417, '/api/localsend/v2/prepare-upload', { info: { alias: 'Evil', fingerprint: 'zz' }, files: { f1: { id: 'f1', fileName: '../../evil.sh', size: 4 } } });
    expect(prep.status).toBe(200);
    const bad = await post(53417, `/api/localsend/v2/upload?sessionId=${prep.json.sessionId}&fileId=f1&token=nope`, Buffer.from('evil'));
    expect(bad.status).toBe(403);
    const good = await post(53417, `/api/localsend/v2/upload?sessionId=${prep.json.sessionId}&fileId=f1&token=${prep.json.files.f1}`, Buffer.from('evil'));
    expect(good.status).toBe(200);
    expect(fs.existsSync(path.join(dirA, 'evil.sh'))).toBe(true);
    expect(fs.existsSync(path.join(dirA, '..', '..', 'evil.sh'))).toBe(false);
    expect(cleanName('..\\x/..')).toBe('_');
    expect(got.length).toBeGreaterThanOrEqual(4);
    const info = await new Promise((resolve) => http.get('http://127.0.0.1:53417/api/localsend/v2/info', (res) => { let s = ''; res.on('data', (c) => { s += c; }); res.on('end', () => resolve(JSON.parse(s))); }));
    expect(info).toMatchObject({ alias: 'OmniBeam (A)', version: '2.1', deviceType: 'desktop', protocol: 'http' });
  } finally {
    A.stop();
    B.stop();
  }
  expect(A.status().on).toBe(false);
});
