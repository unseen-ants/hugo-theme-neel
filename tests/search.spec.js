const { test, expect } = require('@playwright/test');

// The /search/ page (type=search) + Pagefind wiring. The e2e harness
// runs `hugo server`, which has no /pagefind/ index, so these assert the page
// renders and wires Pagefind correctly; search.js guards on window.PagefindUI,
// so the page degrades cleanly (no JS error) when the index is absent. Real query
// results are checked by hand against the two-step build (hugo && pagefind), which
// is outside this suite.
const SEARCH = '/search/';

test.describe('search page', () => {
  test.beforeEach(async ({ page }) => { await page.goto(SEARCH); });

  test('routes through the bespoke search layout (type=search), no essay chrome', async ({ page }) => {
    await expect(page.locator('.search-page')).toHaveCount(1);
    await expect(page.locator('.article-breadcrumb')).toHaveCount(0);
    await expect(page.locator('.toc-sidebar')).toHaveCount(0);
  });

  test('has the search head (eyebrow, italic title, standfirst) + results container', async ({ page }) => {
    await expect(page.locator('.search-eyebrow')).toHaveText(/search/i);
    const title = page.locator('.search-title');
    await expect(title).toHaveText('Search');
    await expect(title).toHaveCSS('font-style', 'italic');
    await expect(page.locator('.search-standfirst')).toContainText(/keyword/i);
    await expect(page.locator('#search.search-ui')).toHaveCount(1);
  });

  test('wires the self-hosted Pagefind loader at a local /pagefind/ base (no CDN)', async ({ page }) => {
    // the container points the loader at the local, self-hosted bundle path…
    await expect(page.locator('#search')).toHaveAttribute('data-pagefind-base', /\/pagefind\/$/);
    // …and the loader script is served from the theme, not a CDN
    await expect(page.locator('script[src*="/js/search"]')).toHaveCount(1);
    const html = await page.content();
    expect(html).not.toMatch(/cdn\.|unpkg|jsdelivr|googleapis/);
  });

  test('the Pagefind loader is scoped to the search page (absent elsewhere)', async ({ page }) => {
    await page.goto('/');
    await expect(page.locator('script[src*="/js/search"]')).toHaveCount(0);
    await expect(page.locator('#search')).toHaveCount(0);
  });

  test('appears in the primary nav', async ({ page }) => {
    await expect(page.locator('.nav-editorial-links a', { hasText: /^Search$/ }).first())
      .toHaveAttribute('href', /\/search\/?$/);
  });
});

test.describe('search index scoping (data-pagefind-body / -ignore)', () => {
  test('single content pages are marked index bodies; list/taxonomy/search are not', async ({ page }) => {
    await page.goto('/posts/the-error-message-is-the-interface/');
    await expect(page.locator('main[data-pagefind-body]')).toHaveCount(1);
    await page.goto('/posts/');   // section list — excluded
    await expect(page.locator('main[data-pagefind-body]')).toHaveCount(0);
    await page.goto('/search/');  // the search page itself — excluded
    await expect(page.locator('main[data-pagefind-body]')).toHaveCount(0);
  });

  // Regression guard: <main data-pagefind-body>
  // also wrapped the essay's cross-reference chrome — the TOC (which duplicates this
  // essay's own headings) and the series-nav / prev-next (which list OTHER essays'
  // titles). Indexing those polluted per-essay results: a query for "your calendar is your strategy"
  // matched all three "Field Notes" siblings instead of just its own essay.
  // The cost-per-order essay is the one page carrying all three blocks at once. (The ≤960px TOC box,
  // .toc-mobile, is a fourth: a second copy of the same headings.)
  test('cross-reference chrome is excluded from the index (data-pagefind-ignore)', async ({ page }) => {
    await page.goto('/posts/cost-per-order-not-cost-per-month/');
    await expect(page.locator('main[data-pagefind-body]')).toHaveCount(1);
    for (const sel of ['.toc-sidebar', '.toc-mobile', '.series-nav', '.article-footer']) {
      await expect(page.locator(sel), `${sel} should be present on this essay`).toHaveCount(1);
      await expect(
        page.locator(`${sel}[data-pagefind-ignore]`),
        `${sel} must be excluded from the search index`,
      ).toHaveCount(1);
    }
    // the prose itself stays indexed — the ignores must not swallow the body
    await expect(page.locator('.prose[data-pagefind-ignore]')).toHaveCount(0);
  });
});
