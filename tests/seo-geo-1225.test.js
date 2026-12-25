// SEO and GEO check of 2026-12-25: llms.txt (what AI assistants read about the site) names the late-December tools
// and the 2 GB share links
const { test, expect } = require('@playwright/test');

test('llms.txt key facts name the newest File tools and bigger links', async ({ request }) => {
  const llms = await (await request.get('/llms.txt')).text();
  for (const w of ['video converter', 'invoice and receipt maker', 'favicon and app icon maker', 'PDF to Markdown', 'speed or pitch of a song',
    'teleprompter', 'background in video calls', 'up to 2 GB']) expect(llms).toContain(w);
});
