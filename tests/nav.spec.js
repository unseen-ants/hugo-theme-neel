const { test, expect } = require('@playwright/test');

test('navigation marks the current page and the section of an essay', async ({ page }) => {
  for (const [url, current] of [['/posts/', 'page'], ['/posts/split-your-state-by-blast-radius/', 'location']]) {
    await page.goto(url);
    for (const nav of ['.nav-editorial-links', '.nav-mobile-menu']) {
      const active = page.locator(nav + ' a[aria-current]');
      await expect(active).toHaveAttribute('href', '/posts/');
      await expect(active).toHaveAttribute('aria-current', current);
    }
  }
});

test('the phone menu stays usable in landscape and releases keyboard focus', async ({ page }) => {
  await page.setViewportSize({ width: 640, height: 320 });
  await page.goto('/');
  const toggle = page.locator('.nav-burger');
  const menu = page.locator('.nav-mobile-menu');
  await toggle.press('Enter');
  await page.keyboard.press('Tab');
  await expect(menu.locator('a').first()).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(toggle).toBeFocused();
  await expect(toggle).toHaveAttribute('aria-expanded', 'false');

  await toggle.press('Enter');
  const last = menu.locator('a').last();
  await last.focus();
  await expect(last).toBeInViewport({ ratio: 1 });
  await page.keyboard.press('Tab');
  await expect(menu).toBeHidden();
  await expect(page.locator('.hero-cta-primary')).toBeFocused();
});
