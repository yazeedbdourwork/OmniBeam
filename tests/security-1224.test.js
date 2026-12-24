// Security check of 2026-12-24: only this site's own pages may open a signalling connection (other websites can't
// join a visitor's network room from their browser), messages have a size limit, and a folder website's files can't
// be run as scripts by the app's own pages.
const { test, expect } = require('@playwright/test');
const WebSocket = require('../vendor/ws');

const BASE = 'http://localhost:3999';
const WS = 'ws://localhost:3999/ws';

function openWs(origin) {
  return new Promise((resolve) => {
    const ws = new WebSocket(WS, origin === undefined ? {} : { origin });
    ws.on('message', (raw) => {
      const msg = JSON.parse(raw);
      if (msg.type === 'hello') { ws.close(); resolve('open'); }
    });
    ws.on('unexpected-response', (_, res) => resolve(res.statusCode));
    ws.on('error', () => resolve('error'));
  });
}

test('signalling socket: own pages, apps and the command line get in; other websites do not', async () => {
  expect(await openWs(BASE)).toBe('open');
  expect(await openWs(undefined)).toBe('open'); // apps, CLI: no Origin
  expect(await openWs('https://evil.example')).toBe(401);
  expect(await openWs('null')).toBe(401); // sandboxed pages (folder websites)
});

test('signalling socket: a message over 4 MB closes the connection', async () => {
  const code = await new Promise((resolve) => {
    const ws = new WebSocket(WS);
    ws.on('message', () => ws.send(Buffer.alloc(5 * 1024 * 1024), { binary: true }));
    ws.on('close', (c) => resolve(c));
  });
  expect(code).toBe(1009);
});

test('polling fallback refuses other websites', async ({ request }) => {
  const bad = await request.post('/poll/open', { headers: { Origin: 'https://evil.example' } });
  expect(bad.status()).toBe(403);
  const good = await request.post('/poll/open', { headers: { Origin: BASE } });
  expect(good.status()).toBe(200);
  const { sid } = await good.json();
  await request.post(`/poll/close?sid=${sid}`, { headers: { Origin: BASE } });
});

test('folder website files are not served as scripts to the app itself', async ({ request }) => {
  const asScript = await request.get('/w/abcdefgh/a.js', { headers: { 'Sec-Fetch-Site': 'same-origin', 'Sec-Fetch-Dest': 'script' } });
  expect(asScript.status()).toBe(403);
  // From the sandboxed site itself (cross-site) it is only "not found" here, because there is no such site
  const fromSite = await request.get('/w/abcdefgh/a.js', { headers: { 'Sec-Fetch-Site': 'cross-site', 'Sec-Fetch-Dest': 'script' } });
  expect(fromSite.status()).toBe(404);
});
