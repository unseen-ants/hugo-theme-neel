const { test, expect } = require('@playwright/test');

// The `author` taxonomy: opt-in essay bylines + /authors/<name>/ pages.
// exampleSite: Mira authors 3 essays; "Rehearse the Key Rotation" is co-authored with the
// guest Devan Rao (1 essay). Essays with no `authors` front matter show no byline.
const CO_AUTHORED = '/posts/rehearse-the-key-rotation/';
const SINGLE_AUTHOR = '/posts/the-error-message-is-the-interface/';
const NO_AUTHOR = '/posts/split-your-state-by-blast-radius/';

test.describe('essay byline (opt-in)', () => {
  test('a co-authored essay lists both authors, each linked to their page', async ({ page }) => {
    await page.goto(CO_AUTHORED);
    const byline = page.locator('.article-byline');
    await expect(byline).toContainText(/by/i);
    await expect(byline).toContainText('Mira Castellan');
    await expect(byline).toContainText('Devan Rao');
    await expect(byline.locator('a.article-byline-link')).toHaveCount(2);
    await expect(byline.locator('a', { hasText: 'Devan Rao' }))
      .toHaveAttribute('href', /\/authors\/devan-rao\/?$/);
  });

  test('a single-author essay shows one linked name', async ({ page }) => {
    await page.goto(SINGLE_AUTHOR);
    await expect(page.locator('.article-byline a.article-byline-link')).toHaveCount(1);
    await expect(page.locator('.article-byline')).toContainText('Mira Castellan');
  });

  test('an essay with no `authors` shows no byline (stays single-author clean)', async ({ page }) => {
    await page.goto(NO_AUTHOR);
    await expect(page.locator('.article-byline')).toHaveCount(0);
  });
});

test.describe('author metadata follows the byline', () => {
  const ld = (page) => page.locator('script[type="application/ld+json"]').evaluate((s) => JSON.parse(s.textContent));

  test('a co-authored essay names every author in JSON-LD and meta', async ({ page }) => {
    await page.goto(CO_AUTHORED);
    const { author } = await ld(page);
    expect(author.map((a) => a.name)).toEqual(['Mira Castellan', 'Devan Rao']);
    expect(author[1].url).toMatch(/\/authors\/devan-rao\/$/);
    await expect(page.locator('meta[name="author"]')).toHaveAttribute('content', 'Mira Castellan, Devan Rao');
  });

  test('an essay with no `authors` falls back to the site author', async ({ page }) => {
    await page.goto(NO_AUTHOR);
    const { author } = await ld(page);
    expect(author).toEqual({ '@type': 'Person', name: 'Mira Castellan' });
  });
});

test.describe('author page /authors/<name>/', () => {
  test.beforeEach(async ({ page }) => { await page.goto('/authors/mira-castellan/'); });

  test('shows the bio head (eyebrow, name, role, monogram) + social', async ({ page }) => {
    await expect(page.locator('.author-head .term-eyebrow')).toHaveText(/^Author$/i);
    await expect(page.locator('.author-h1')).toHaveText('Mira Castellan');
    await expect(page.locator('.author-role')).toContainText(/writer/i);
    // no avatar in front matter → name-derived monogram
    await expect(page.locator('.author-avatar.monogram')).toHaveText('M');
    await expect(page.locator('.author-social a', { hasText: /github/i })).toHaveCount(1);
  });

  test('shows the bio body from the term _index.md', async ({ page }) => {
    await expect(page.locator('.author-bio')).toContainText(/A decade building/);
  });

  test('lists that author’s essays as a timeline (3 for Mira)', async ({ page }) => {
    await expect(page.locator('.timeline-item .essay-title')).toHaveCount(3);
  });
});

test.describe('authors index /authors/', () => {
  test('renders one card per contributor with essay counts, alphabetical', async ({ page }) => {
    await page.goto('/authors/');
    await expect(page.locator('.term-eyebrow')).toHaveText(/contributors/i);
    const cards = page.locator('.author-card');
    await expect(cards).toHaveCount(2);
    // alphabetical: Devan Rao before Mira Castellan
    await expect(cards.nth(0).locator('.author-card-name')).toHaveText('Devan Rao');
    await expect(cards.nth(1).locator('.author-card-name')).toHaveText('Mira Castellan');
    await expect(cards.nth(1).locator('.author-card-count')).toHaveText(/3 essays/);
  });
});
