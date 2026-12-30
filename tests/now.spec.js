const { test, expect } = require('@playwright/test');

// The generic page (layouts/single.html) + Now (layouts/now/single.html).
// The About page exercises the generic layout (eyebrow + standfirst + last-updated + .prose body);
// the Now page exercises the bespoke nownownow layout (prominent updated-stamp, markdown H2 blocks).
const ABOUT = '/about/';
const NOW = '/now/';

test.describe('generic page (About)', () => {
  test.beforeEach(async ({ page }) => { await page.goto(ABOUT); });

  test('renders the generic layout — no essay chrome', async ({ page }) => {
    await expect(page.locator('.page-generic')).toHaveCount(1);
    // none of the essay-single furniture leaks onto a generic page
    for (const sel of ['.article-breadcrumb', '.toc-sidebar', '#read-progress', '.ap-player', '.article-tags']) {
      await expect(page.locator(sel)).toHaveCount(0);
    }
  });

  test('optional eyebrow + standfirst come from front matter', async ({ page }) => {
    await expect(page.locator('.page-eyebrow')).toHaveText(/colophon/i);
    await expect(page.locator('.page-standfirst')).toContainText('calm, centred');
    await expect(page.locator('.page-standfirst')).toHaveCSS('font-style', 'italic');
  });

  test('title is Yrsa italic', async ({ page }) => {
    const h1 = page.locator('.page-title');
    await expect(h1).toHaveText('About');
    await expect(h1).toHaveCSS('font-family', /^"?Yrsa/);
    await expect(h1).toHaveCSS('font-style', 'italic');
  });

  test('last-updated line shows the page date', async ({ page }) => {
    const updated = page.locator('.page-updated');
    await expect(updated).toContainText(/last updated/i);
    await expect(updated.locator('time')).toHaveText('May 12, 2026');
    await expect(updated.locator('time')).toHaveAttribute('datetime', '2026-05-12');
  });

  test('body reuses .prose typography', async ({ page }) => {
    await expect(page.locator('.page-prose.prose')).toHaveCount(1);
    await expect(page.locator('.page-prose h2').first()).toHaveText('How to use it');
  });
});

test.describe('generic page — skin independence + graceful degradation', () => {
  test('a `skin: taj` generic page wears the alternate palette (layout is skin-agnostic)', async ({ page }) => {
    await page.goto('/colophon/');
    // still the generic layout, no essay chrome
    await expect(page.locator('.page-generic')).toHaveCount(1);
    // skin resolves server-side and is emitted on <body>, independent of layout
    await expect(page.locator('body')).toHaveAttribute('data-skin', 'taj');
    // Taj ground is ivory #e9e7df (rgb 233,231,223), not the Neel indigo
    await expect(page.locator('body')).toHaveCSS('background-color', 'rgb(233, 231, 223)');
  });

  test('code on the Taj skin reads in Taj tokens (well + text), not the Neel ones', async ({ page }) => {
    await page.goto('/colophon/');
    const pre = page.locator('.prose pre').first();
    await expect(pre).toHaveCSS('background-color', 'rgb(222, 219, 209)'); // Taj --surface-dark
    await expect(pre.locator('code')).toHaveCSS('color', 'rgb(74, 72, 66)'); // Taj --text-2, inherited
  });

  test('a bare page (no eyebrow/standfirst/date) degrades to just the title', async ({ page }) => {
    await page.goto('/contact/');
    await expect(page.locator('.page-title')).toHaveText('Contact');
    // the optional head elements self-hide when their front matter is absent
    await expect(page.locator('.page-eyebrow')).toHaveCount(0);
    await expect(page.locator('.page-standfirst')).toHaveCount(0);
    await expect(page.locator('.page-updated')).toHaveCount(0);
    // body still renders through .prose
    await expect(page.locator('.page-prose.prose')).toHaveCount(1);
  });
});

test.describe('now page', () => {
  test.beforeEach(async ({ page }) => { await page.goto(NOW); });

  test('routes through the bespoke now layout (type=now)', async ({ page }) => {
    await expect(page.locator('.now-page')).toHaveCount(1);
    await expect(page.locator('.page-generic')).toHaveCount(0);
    // no essay chrome here either
    await expect(page.locator('.article-breadcrumb')).toHaveCount(0);
    await expect(page.locator('.toc-sidebar')).toHaveCount(0);
  });

  test('has a prominent last-updated stamp with the page date', async ({ page }) => {
    const stamp = page.locator('.now-stamp');
    await expect(stamp).toHaveCount(1);
    await expect(stamp.locator('.now-stamp-label')).toContainText(/updated/i);
    await expect(stamp.locator('time')).toHaveText('June 20, 2026');
    await expect(stamp.locator('time')).toHaveAttribute('datetime', '2026-06-20');
    // the stamp is set apart by the accent border (the defining Now element)
    await expect(stamp).not.toHaveCSS('border-top-style', 'none');
  });

  test('status blocks are the markdown H2 sections rendered in .prose', async ({ page }) => {
    const headings = page.locator('.now-prose.prose h2');
    await expect(headings).toHaveCount(4);
    await expect(headings.first()).toHaveText('Focus');
  });

  test('is off the menu, and the About page links to it', async ({ page }) => {
    await expect(page.locator('.site-header a[href*="/now/"]')).toHaveCount(0);
    await page.goto('/about/');
    await expect(page.locator('.prose a[href="/now/"]')).toHaveCount(1);
  });

  test('title scales down at <=600px (responsive)', async ({ page }) => {
    // desktop: 60px display; the <=600 media query eases it to 46px
    await expect(page.locator('.now-title')).toHaveCSS('font-size', '60px');
    await page.setViewportSize({ width: 600, height: 900 });
    await expect(page.locator('.now-title')).toHaveCSS('font-size', '46px');
  });
});

test.describe('phone gutters follow --page-x', () => {
  // page.css / search.css used to hard-set 24px at <=960px, which also won at
  // <=600px where --page-x drops to 16px — so these pages sat 8px inside the nav.
  for (const [route, sel] of [['/about/', '.page-generic'], ['/now/', '.now-page'], ['/search/', '.search-page']]) {
    test(`${route} content lines up with the nav at 400px`, async ({ page }) => {
      await page.setViewportSize({ width: 400, height: 800 });
      await page.goto(route);
      await expect(page.locator('.site-header')).toHaveCSS('padding-left', '16px');
      await expect(page.locator(sel)).toHaveCSS('padding-left', '16px');
    });
  }
});

// The standfirst of the generic page, Now and Search (.standfirst, base.css): 25px on a
// desk, stepping down to 21px / 1.36 on a phone with the display type, as the essay's does
// (single.css); and it wraps naturally — the body's global `text-wrap: pretty`
// over-tightens a phone measure, so standfirsts opt out of it.
test.describe('standfirst on a phone', () => {
  for (const [route, sel] of [['/about/', '.page-standfirst'], ['/now/', '.now-standfirst'], ['/search/', '.search-standfirst']]) {
    test(`${route}: 25px on a desk, 21px / 1.36 at 390px, a natural wrap on both`, async ({ page }) => {
      const read = () => page.locator(sel).evaluate((el) => {
        const s = getComputedStyle(el);
        return { size: s.fontSize, line: s.lineHeight, wrap: s.textWrapStyle };
      });
      await page.setViewportSize({ width: 1280, height: 800 });
      await page.goto(route);
      expect(await read()).toEqual({ size: '25px', line: '33px', wrap: 'auto' }); // `wrap`, not `pretty`
      await page.setViewportSize({ width: 390, height: 844 });
      expect(await read()).toEqual({ size: '21px', line: '28.56px', wrap: 'auto' });
    });
  }
});
