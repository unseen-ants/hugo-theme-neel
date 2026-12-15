const { test, expect } = require('@playwright/test');

// Every key route renders (200) with no uncaught JS errors / app console.error.
// Resource-load 404s (e.g. a missing favicon) are not app errors — filter them out.
// /404.html is the BUILT error page, which serves 200; only an unmatched path
// serves the 404 status, which is why the route is spelled out in full here.
const ROUTES = [
  '/',
  '/posts/',
  '/posts/the-error-message-is-the-interface/', // an essay: its scripts (TOC spy, progress bar, audio) run
  '/topics/',
  '/tags/',
  '/tags/platform/',
  '/tags/culture/',
  '/series/',
  '/series/field-notes/',
  '/authors/',
  '/authors/mira-castellan/',
  '/about/',
  '/now/',
  '/start-here/', // the demo's reading guide: the hero's text link opens it
  '/not-just-work/',
  '/search/',
  '/404.html',
];

for (const route of ROUTES) {
  test(`${route} returns 200 with no JS errors`, async ({ page }) => {
    const errors = [];
    page.on('console', (m) => {
      if (m.type() === 'error' && !/Failed to load resource/i.test(m.text())) errors.push(m.text());
    });
    page.on('pageerror', (e) => errors.push(e.message));

    const resp = await page.goto(route);
    expect(resp, `no response for ${route}`).not.toBeNull();
    expect(resp.status(), `status for ${route}`).toBe(200);
    expect(errors, `JS errors on ${route}`).toEqual([]);
  });
}

test('no Google-font / localStorage / data-theme leakage in the homepage HTML', async ({ page }) => {
  await page.goto('/');
  const html = await page.content();
  expect(html).not.toMatch(/googleapis|gstatic|localStorage|data-theme/);
});
