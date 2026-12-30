const { test, expect } = require('@playwright/test');

// Feeds list essays only (layouts/rss.xml, Hugo's own template with its page lists swapped
// for the theme's). The feed the nav's Subscribe links to is the home page's; Hugo's own listed
// every regular page of the site, so the exampleSite's carried About, Now, Colophon, Contact
// and Search beside its essays, the last two dated 1 Jan 0001. The configurations the
// exampleSite can't reach (a tagged About page, a nested section, a dateless essay) are
// fixture-sites.spec.js's.
const ESSAYS = [ // newest first, as the homepage lists them
  'your-calendar-is-your-strategy',
  'say-no-in-writing',
  'split-your-state-by-blast-radius',
  'rehearse-the-key-rotation',
  'the-error-message-is-the-interface',
  'cost-per-order-not-cost-per-month',
  'every-dashboard-needs-a-question',
].map((slug) => `/posts/${slug}/`);
const NOT_ESSAYS = ['about', 'now', 'colophon', 'contact', 'search'].map((slug) => `/${slug}/`);

/** A feed's raw XML and the path of each of its items' <link>, in order (`hugo server` sets
 *  the permalinks' host to its own, so only the path is the site's). */
async function feed(request, url) {
  const res = await request.get(url);
  expect(res.ok(), `${url} should load`).toBeTruthy();
  const xml = await res.text();
  const items = [...xml.matchAll(/<item>([\s\S]*?)<\/item>/g)].map((m) => m[1]);
  return { xml, links: items.map((item) => new URL(item.match(/<link>([^<]*)<\/link>/)[1]).pathname) };
}

test.describe('feeds list essays only', () => {
  test('the home feed holds the seven essays, newest first, and none of the other pages', async ({ request }) => {
    const { xml, links } = await feed(request, '/index.xml');
    expect(links).toEqual(ESSAYS);
    for (const other of NOT_ESSAYS) expect(links, `${other} is not an essay`).not.toContain(other);
    // Contact and Search have no date: Hugo wrote them as 1 Jan 0001
    expect(xml).not.toContain('0001');
    // the feed was last built when its newest essay was written, not when About or Now were
    expect(xml).toContain('<lastBuildDate>Mon, 10 Feb 2025 00:00:00 +0000</lastBuildDate>');
  });

  test("the homepage's RSS link, the footer's and the page's alternate all point at it", async ({ page }) => {
    await page.goto('/');
    // written for the row and for the phone's list, and only one of them shown
    const rss = page.locator('.home-contact a:visible', { hasText: 'RSS' });
    await expect(rss).toHaveCount(1);
    await expect(rss).toHaveAttribute('href', '/index.xml');
    const alternate = await page.locator('link[rel="alternate"][type="application/rss+xml"]').getAttribute('href');
    expect(new URL(alternate).pathname).toBe('/index.xml');
    // …and what that link serves is the essays
    const { links } = await feed(page.request, await rss.getAttribute('href'));
    expect(links).toEqual(ESSAYS);
    await page.goto('/posts/');
    await expect(page.locator('.site-footer a', { hasText: 'RSS' })).toHaveAttribute('href', '/index.xml');
  });

  test("a section's feed is unchanged: its essays", async ({ request }) => {
    expect((await feed(request, '/posts/index.xml')).links).toEqual(ESSAYS);
  });

  test("a tag's, a series' and an author's feed list their essays", async ({ request }) => {
    expect((await feed(request, '/tags/platform/index.xml')).links).toEqual(['/posts/the-error-message-is-the-interface/', '/posts/every-dashboard-needs-a-question/']);
    expect((await feed(request, '/series/field-notes/index.xml')).links).toEqual([
      '/posts/your-calendar-is-your-strategy/',
      '/posts/rehearse-the-key-rotation/',
      '/posts/cost-per-order-not-cost-per-month/',
    ]);
    expect((await feed(request, '/authors/devan-rao/index.xml')).links).toEqual(['/posts/rehearse-the-key-rotation/']);
  });

  test("a taxonomy's feed is unchanged: its terms", async ({ request }) => {
    const { links } = await feed(request, '/tags/index.xml');
    expect(links).toHaveLength(12);
    for (const link of links) expect(link).toMatch(/^\/tags\/[a-z-]+\/$/);
  });
});
