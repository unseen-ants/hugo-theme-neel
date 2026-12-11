const { test, expect } = require('@playwright/test');

// The `series` taxonomy + the "In this series" essay-foot partial.
// Three exampleSite essays share the "Field Notes" series, chronologically:
//   Cost per Order (Oct 17) → Key Rotation (Dec 2) → Your Calendar (Feb 10).
const SERIES_ESSAY = '/posts/cost-per-order-not-cost-per-month/';   // oldest → series position 1
const NON_SERIES = '/posts/the-error-message-is-the-interface/';

test.describe('series term page /series/<name>/', () => {
  test('renders the essay timeline with a "Series" eyebrow (reuses term.html)', async ({ page }) => {
    await page.goto('/series/field-notes/');
    await expect(page.locator('.term-eyebrow')).toHaveText(/^Series$/i);
    await expect(page.locator('.tag-index')).toHaveCount(0);            // the term page, not the index
    await expect(page.locator('.timeline-item .essay-title')).toHaveCount(3);
  });

  test('shows the series description from its _index.md', async ({ page }) => {
    await page.goto('/series/field-notes/');
    await expect(page.locator('.term-desc')).toContainText(/Short dispatches/);
  });
});

test.describe('series index /series/', () => {
  test('lists each series as a pill with its essay count', async ({ page }) => {
    await page.goto('/series/');
    await expect(page.locator('.term-eyebrow')).toHaveText(/browse by series/i);
    const fieldNotes = page.locator('.tag-index-link', { hasText: 'Field Notes' });
    await expect(fieldNotes).toHaveCount(1);
    await expect(fieldNotes.locator('.count')).toHaveText('3');
  });
});

test.describe('"In this series" partial (essay foot)', () => {
  test('lists the siblings in reading order with the current one marked', async ({ page }) => {
    await page.goto(SERIES_ESSAY);
    const nav = page.locator('.series-nav');
    await expect(nav).toHaveCount(1);
    await expect(nav.locator('.series-nav-label')).toHaveText(/in this series/i);
    await expect(nav.locator('.series-nav-name')).toHaveText('Field Notes');
    const items = nav.locator('.series-nav-item');
    await expect(items).toHaveCount(3);
    // chronological order: this page (Cost per Order) is first and marked current
    await expect(items.first()).toHaveClass(/is-current/);
    await expect(items.first().locator('.series-nav-title')).toHaveText('Cost per Order, Not Cost per Month');
    // the current item is plain text (no link); the siblings link out
    await expect(items.first().locator('a')).toHaveCount(0);
    await expect(items.nth(1).locator('a.series-nav-title')).toHaveAttribute('href', /rehearse-the-key-rotation/);
  });

  test('links the series name to the series term page', async ({ page }) => {
    await page.goto(SERIES_ESSAY);
    await expect(page.locator('.series-nav-name')).toHaveAttribute('href', /\/series\/field-notes\/?$/);
  });

  // The landmark carried a generic label (ambiguous
  // when a post belongs to two series) and a non-idiomatic aria-current token.
  test('is a labelled landmark and marks the current entry for assistive tech', async ({ page }) => {
    await page.goto(SERIES_ESSAY);
    await expect(page.locator('.series-nav'))
      .toHaveAttribute('aria-label', /in this series.*Field Notes/i);
    await expect(page.locator('.series-nav-item.is-current .series-nav-title'))
      .toHaveAttribute('aria-current', 'page');
  });

  test('a non-series essay shows no "In this series" block', async ({ page }) => {
    await page.goto(NON_SERIES);
    await expect(page.locator('.series-nav')).toHaveCount(0);
  });
});
