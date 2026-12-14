// 2026-12-14: the weekly summary stays complete after "Clear stats" in the admin panel. What a clear takes away is
// kept (stats.kept) for the weekly report only; Undo takes it out again so nothing counts twice. On the first start
// with this code, the last clear (data/stats-cleared.json) is kept too. Runs its own server with its own data folder,
// so clearing doesn't touch the stats of the other tests.
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawn } = require('child_process');
const { test, expect } = require('@playwright/test');

const PORT = 3987;
const BASE = `http://localhost:${PORT}`;
const AUTH = { Authorization: 'Bearer weekly-kept-key' };
const day = (back) => new Date(Date.now() - back * 86400000).toISOString().slice(0, 10);
let server;
let dir;

test.beforeAll(async () => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'omnibeam-weekly-'));
  // Yesterday is in the stats; two days ago was cleared before this code existed (only in stats-cleared.json)
  fs.writeFileSync(path.join(dir, 'stats.json'), JSON.stringify({ days: {
    [day(1)]: { visitors: 5, views: 9, transfers: 3, files: 4, bytes: 2 * 1048576, uc_JO: 5 },
  } }));
  fs.writeFileSync(path.join(dir, 'stats-cleared.json'), JSON.stringify({ at: Date.now() - 3600000, what: 'all', from: null, to: null,
    days: { [day(2)]: { visitors: 2, views: 3, transfers: 1, files: 1, bytes: 1048576, uc_DE: 2 } }, errors: [{ t: Date.now() - 2 * 86400000, m: 'x' }] }));
  server = spawn(process.execPath, [path.join(__dirname, '..', 'server.js')], {
    env: { ...process.env, PORT: String(PORT), DATA_DIR: dir, STATS_KEY: 'weekly-kept-key', GA_ID: ' ', NODE_ENV: 'test',
      ALERT_EMAIL: '', ALERT_TELEGRAM_TOKEN: '', RESEND_API_KEY: '' },
    stdio: 'ignore',
  });
  for (let i = 0; i < 100; i++) {
    try { if ((await fetch(`${BASE}/config.json`)).ok) return; } catch {}
    await new Promise((r) => setTimeout(r, 200));
  }
  throw new Error('server did not start');
});
test.afterAll(() => {
  server?.kill();
  try { fs.rmSync(dir, { recursive: true, force: true }); } catch {}
});

test('the weekly summary keeps what Clear stats took away, and Undo does not count it twice', async ({ request }) => {
  const preview = async () => (await (await request.post(`${BASE}/api/stats/weekly-test`, { headers: AUTH })).json()).preview;
  const full = (p) => {
    expect(p.subject).toMatch(/^OmniBeam weekly: 7 visitors, 4 transfers/);
    expect(p.text).toContain('Visitors: 7');
    expect(p.text).toMatch(/Transfers: 4 \(new\) · 5 files · 3\.0 MB/);
    expect(p.text).toContain('Problem reports: 1');
    expect(p.text).toMatch(/Top countries: JO 5, DE 2/);
  };
  // The earlier clear is already kept for the weekly report
  full(await preview());

  // Clear everything: the admin panel is empty, the weekly report is not
  const r = await request.post(`${BASE}/api/stats/clear?what=all&confirm=CLEAR`, { headers: AUTH });
  expect(r.ok()).toBe(true);
  const stats = await (await request.get(`${BASE}/api/stats`, { headers: AUTH })).json();
  expect(stats.days[day(1)]).toBeUndefined();
  expect(stats.kept).toBeUndefined();
  full(await preview());

  // Undo puts the numbers back in the days and out of the kept tally: still counted once
  expect((await request.post(`${BASE}/api/stats/clear?undo=1`, { headers: AUTH })).ok()).toBe(true);
  const back = await (await request.get(`${BASE}/api/stats`, { headers: AUTH })).json();
  expect(back.days[day(1)].visitors).toBe(5);
  full(await preview());

  // Clearing only visitors keeps the transfers in the days and the visitors in the tally
  expect((await request.post(`${BASE}/api/stats/clear?what=visitors&confirm=CLEAR`, { headers: AUTH })).ok()).toBe(true);
  full(await preview());

  // An empty week says 0 KB, not 1 KB
  expect((await preview()).text).toMatch(/· 0 KB downloaded/);
});
