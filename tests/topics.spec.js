const { test, expect } = require('@playwright/test');

test.describe('/topics/ index', () => {
  test.beforeEach(async ({ page }) => { await page.goto('/topics/'); });

  test('header: mono eyebrow + italic Fraunces "Topics" headline', async ({ page }) => {
    await expect(page.locator('.terms-eyebrow')).toHaveText(/browse by topic/i);
    const h1 = page.locator('.terms-h1');
    await expect(h1).toHaveText('Topics');
    await expect(h1).toHaveCSS('font-style', 'italic');
    await expect(h1).toHaveCSS('font-size', '52px');
  });

  test('renders one card per topic — each tag an essay lists first (5 in the exampleSite)', async ({ page }) => {
    await expect(page.locator('.topic-card')).toHaveCount(5);
    await expect(page.locator('.topic-card-title').first()).toHaveAttribute('href', /\/tags\/platform\/$/);
  });

  test('the first topic renders the dark-grain card variant', async ({ page }) => {
    const dark = page.locator('.topic-card-dark');
    await expect(dark).toHaveCount(1);
    await expect(page.locator('.topic-card').first()).toHaveClass(/topic-card-dark/);
    // the title comes from the tag's own page (content/tags/platform/_index.md)
    await expect(dark.locator('.topic-card-title')).toHaveText('Platform Engineering');
    // dark surface (#071420), distinct from the light cards (#162d4a)
    await expect(dark).toHaveCSS('background-color', 'rgb(7, 20, 32)');
    const light = page.locator('.topic-card:not(.topic-card-dark)').first();
    await expect(light).toHaveCSS('background-color', 'rgb(22, 45, 74)');
  });

  test('"N ESSAYS" count is pluralised (singular here: "1 essay")', async ({ page }) => {
    const counts = page.locator('.topic-card-count');
    await expect(counts).toHaveCount(5);
    for (const c of await counts.all()) await expect(c).toHaveText(/^1 essay$/);
  });

  test("a card's sub-groups are the other tags on its essays, each linking to its tag page", async ({ page }) => {
    const card = page.locator('.topic-card', { has: page.locator('.topic-card-title', { hasText: 'Leadership' }) });
    const culture = card.locator('a.subtag');
    await expect(culture).toHaveCount(1);
    await expect(culture).toHaveText(/^Culture/);
    await expect(culture).toHaveAttribute('href', /\/tags\/culture\/$/);
    await expect(culture.locator('.subtag-count')).toHaveText('1');
  });

  test('topics never show up as each other\'s sub-groups', async ({ page }) => {
    await expect(page.locator('a.subtag', { hasText: /^(Platform|Security|FinOps|DevOps|Leadership)\b/ })).toHaveCount(0);
  });

  test('responsive: headline shrinks + grid collapses to one column at <=700px', async ({ page }) => {
    await page.setViewportSize({ width: 680, height: 900 });
    await expect(page.locator('.terms-h1')).toHaveCSS('font-size', '38px');
    const cols = await page.locator('.topic-grid').evaluate((el) => getComputedStyle(el).gridTemplateColumns);
    expect(cols.trim().split(/\s+/).length).toBe(1);
  });
});

test.describe('featured card on either skin', () => {
  // The dark-surface tokens were cream on BOTH skins, but Taj's
  // --surface-dark is a light ivory well — the featured card measured 1.14:1 there.
  const lum = (rgb) => {
    const [r, g, b] = rgb.match(/[\d.]+/g).slice(0, 3).map(Number).map((v) => {
      const c = v / 255;
      return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
    });
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  };
  const contrast = (a, b) => {
    const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x);
    return (hi + 0.05) / (lo + 0.05);
  };
  for (const skin of ['neel', 'taj']) {
    test(`the title reads on its well (${skin})`, async ({ page }) => {
      await page.goto('/topics/');
      // read settled colours: the title's colour transition would lag the skin flip
      await page.addStyleTag({ content: '*{transition:none!important}' });
      const { bg, fg } = await page.evaluate((s) => {
        document.body.dataset.skin = s;
        const card = document.querySelector('.topic-card-dark');
        return {
          bg: getComputedStyle(card).backgroundColor,
          fg: getComputedStyle(card.querySelector('.topic-card-title')).color,
        };
      }, skin);
      expect(contrast(fg, bg)).toBeGreaterThan(4.5);
    });
  }
});

