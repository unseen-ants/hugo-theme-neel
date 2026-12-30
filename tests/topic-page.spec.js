const { test, expect } = require('@playwright/test');

// A topic is a tag some essay lists first, and its page is simply that tag's page:
// the archive filtered to the tag (paginated, shared timeline), its title and
// description from content/tags/<tag>/_index.md, and the TOPICS sidebar with
// itself marked. Any other tag gets the same page, minus the mark.
test.describe("a topic's page is its tag page (/tags/platform/)", () => {
  test.beforeEach(async ({ page }) => { await page.goto('/tags/platform/'); });

  test('eyebrow + the title from the tag\'s own page', async ({ page }) => {
    await expect(page.locator('.list-eyebrow')).toHaveText(/^Topic$/i);
    await expect(page.locator('.list-h1')).toHaveText('Platform Engineering');
  });

  test('renders the description from content/tags/platform/_index.md', async ({ page }) => {
    await expect(page.locator('.list-desc')).toContainText(/internal platforms/i);
  });

  test('lists the essays carrying the tag (2 here), newest first', async ({ page }) => {
    const titles = page.locator('.timeline-item .essay-title');
    await expect(titles).toHaveText([/The Error Message Is the Interface/, /Every Dashboard Needs a Question/]);
  });

  test('back-link points to /topics/', async ({ page }) => {
    const back = page.locator('.term-back');
    await expect(back).toHaveText(/all topics/i);
    await expect(back).toHaveAttribute('href', /\/topics\/?$/);
  });

  test('carries the archive sidebar with this topic marked as current', async ({ page }) => {
    const current = page.locator('.sidebar a.sidebar-filter[aria-current="page"]');
    await expect(current).toHaveCount(1);
    await expect(current).toContainText('Platform');
    await expect(current.locator('.count')).toHaveText('2');
    await expect(page.locator('.sidebar a.sidebar-filter', { hasText: /^All/ })).toHaveAttribute('href', /\/posts\/$/);
  });

  test('keeps the sidebar out of the search index', async ({ page }) => {
    await expect(page.locator('aside.sidebar')).toHaveAttribute('data-pagefind-ignore', '');
  });

  test('the old /topics/<topic>/ pages are gone', async ({ page }) => {
    const resp = await page.goto('/topics/platform/');
    expect(resp.status()).toBe(404);
  });
});

test.describe('a tag that is not a topic', () => {
  test('gets the same archive page, eyebrow "Tagged", nothing marked in the sidebar', async ({ page }) => {
    await page.goto('/tags/culture/');
    await expect(page.locator('.list-eyebrow')).toHaveText(/^Tagged$/i);
    await expect(page.locator('.list-h1')).toHaveText('Culture');
    await expect(page.locator('.timeline-item .essay-title')).toHaveText([/Your Calendar Is Your Strategy/]);
    await expect(page.locator('.sidebar a.sidebar-filter[aria-current]')).toHaveCount(0);
  });
});
