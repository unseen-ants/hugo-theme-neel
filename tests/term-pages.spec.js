const { test, expect } = require('@playwright/test');

// Regression coverage for a bug seen on Hugo 0.151: its _default/taxonomy.html
// shadowed _default/term.html, so every /tags/<term>/
// rendered the EMPTY terms index instead of its timeline. Tag pages now have
// their own layout (layouts/tags/term.html, the archive filtered to one tag).
test.describe('term page /tags/<term>/ (regression: template shadowing)', () => {
  test('renders the essay timeline (tags/term.html), NOT the terms index (taxonomy.html)', async ({ page }) => {
    await page.goto('/tags/platform/');
    await expect(page.locator('.list-eyebrow')).toHaveText(/^Topic$/i); // tags/term.html eyebrow
    await expect(page.locator('.tag-index')).toHaveCount(0);            // would be present if taxonomy.html rendered
    await expect(page.locator('.timeline-item .essay-title')).toHaveCount(1);
    await expect(page.locator('.essay-title').first()).toHaveText(/The Error Message Is the Interface/);
  });
});

test.describe('taxonomy index /tags/', () => {
  test('renders popularity-ordered term pills', async ({ page }) => {
    await page.goto('/tags/');
    await expect(page.locator('.term-eyebrow')).toHaveText(/browse by tag/i); // taxonomy.html eyebrow
    expect(await page.locator('.tag-index-link').count()).toBeGreaterThan(3);
  });

  test('every tag is listed with the count its page shows (Platform = 1)', async ({ page }) => {
    await page.goto('/tags/');
    const platform = page.locator('.tag-index-link', { hasText: 'Platform' }).first();
    await expect(platform.locator('.count')).toHaveText('1');
    await expect(page.locator('.tag-index-link', { hasText: 'Culture' })).toHaveCount(1);
  });
});
