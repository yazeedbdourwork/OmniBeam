// 2027-01-01: "New script error: Unhandled: Error: Ma" alerted again two days after the first one. A script error is
// alerted only once in 7 days; that check read only the kept reports, which an admin "Clear Problems" (or 300 newer
// reports) takes away. Alerted messages are now also remembered in alert.json, and the alert shows the report's
// detail (report.js v17: what the value was and how its stack starts). Own server and data folder: this clears stats.
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawn } = require('child_process');
const { test, expect } = require('@playwright/test');

const PORT = 3986;
const BASE = `http://localhost:${PORT}`;
const AUTH = { Authorization: 'Bearer alert-repeat-key' };
let server;
let dir;
const outbox = () => { try { return fs.readFileSync(path.join(dir, 'instant.jsonl'), 'utf8'); } catch { return ''; } };

async function start() {
  server = spawn(process.execPath, [path.join(__dirname, '..', 'server.js')], {
    env: { ...process.env, PORT: String(PORT), DATA_DIR: dir, STATS_KEY: 'alert-repeat-key', GA_ID: ' ', NODE_ENV: 'test',
      ALERT_EMAIL: '', ALERT_TELEGRAM_TOKEN: '', RESEND_API_KEY: '', INSTANT_ALERTS: 'telegram',
      INSTANT_OUTBOX: path.join(dir, 'instant.jsonl'), INSTANT_GATHER_MS: '200', INSTANT_EVERY_MIN: '0.001' },
    stdio: 'ignore',
  });
  for (let i = 0; i < 100; i++) {
    try { if ((await fetch(`${BASE}/config.json`)).ok) return; } catch {}
    await new Promise((r) => setTimeout(r, 200));
  }
  throw new Error('server did not start');
}
test.beforeAll(async () => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'omnibeam-alert-'));
  await start();
});
test.afterAll(() => {
  server?.kill();
  try { fs.rmSync(dir, { recursive: true, force: true }); } catch {}
});

test('a script error alerted once is not alerted again after Clear Problems or a restart', async ({ request }) => {
  const send = (ip) => request.post(`${BASE}/api/report`, {
    headers: { 'Content-Type': 'application/json', 'X-Forwarded-For': ip, 'User-Agent': 'Mozilla/5.0 (iPhone; CPU iPhone OS 19_0 like Mac OS X) CriOS/159.0 Mobile/15E148 Safari/604.1' },
    data: { k: 'js', m: 'Unhandled: Error: Repeat 4411', d: 'r17 · Error · no stack', v: '185' },
  });
  expect((await send('203.0.113.90')).status()).toBe(204);
  await expect.poll(outbox).toContain('New script error: Unhandled: Error: Repeat 4411 (r17 · Error · no stack)');
  expect((await request.post(`${BASE}/api/stats/clear?what=problems&confirm=CLEAR`, { headers: AUTH })).ok()).toBe(true);
  expect((await send('203.0.113.91')).status()).toBe(204);
  await new Promise((r) => setTimeout(r, 1500));
  // Still remembered after the server starts again
  server.kill();
  await new Promise((r) => setTimeout(r, 500));
  await start();
  expect((await send('203.0.113.92')).status()).toBe(204);
  await new Promise((r) => setTimeout(r, 1500));
  expect(outbox().split('Repeat 4411').length - 1).toBe(1);
});
