const { test, expect } = require('@playwright/test');

// 404 — structure, tokens and SEO of the error page.
// An unmatched path serves the 404 status; the BUILT file at /404.html serves
// 200, so that's the route we drive. smoke.spec.js covers renders-without-errors
// for it; everything here is 404-specific.

// Chromium serialises a relative colour — .hl-box's
// oklch(from var(--accent) calc(l - 0.6) c h) — as oklch(), not rgb(), and
// canvas fillStyle round-trips it verbatim rather than converting. So RASTERISE:
// paint one pixel and read it back, which forces a real sRGB conversion whatever
// colour space the input was authored in. Regexing digits out of an oklch()
// string would instead hand luminance arithmetic [L, C, hue-in-degrees].
const toRGB = (page, value) =>
  page.evaluate((v) => {
    const ctx = document.createElement('canvas').getContext('2d', { willReadFrequently: true });
    // An unparseable colour leaves fillStyle at its previous value — seed a
    // sentinel so that case throws instead of silently measuring the sentinel.
    const SENTINEL = '#123456';
    ctx.fillStyle = SENTINEL;
    ctx.fillStyle = v;
    if (ctx.fillStyle === SENTINEL && v.replace(/\s/g, '').toLowerCase() !== SENTINEL) {
      throw new Error(`unparseable colour: ${v}`);
    }
    ctx.fillRect(0, 0, 1, 1);
    return Array.from(ctx.getImageData(0, 0, 1, 1).data).slice(0, 3);
  }, value);

// Perceived luminance, over normalised sRGB bytes.
const luma = ([r, g, b]) => 0.2126 * r + 0.7152 * g + 0.0722 * b;

test.describe('404', () => {
  test.beforeEach(async ({ page }) => {
    const resp = await page.goto('/404.html');
    expect(resp.status()).toBe(200);
  });

  test('renders the filled .hl-box numerals — the theme\'s only use of the box', async ({ page }) => {
    const box = page.locator('.error-code .hl-box');
    await expect(box).toHaveText('404');
    // The box is reserved for the 404 numerals: nowhere else.
    await expect(page.locator('.hl-box')).toHaveCount(1);

    const { bg, fg, accent } = await box.evaluate((el) => {
      const cs = getComputedStyle(el);
      return {
        bg: cs.backgroundColor,
        fg: cs.color,
        accent: getComputedStyle(document.body).getPropertyValue('--accent').trim(),
      };
    });
    expect(accent).not.toBe('');
    // Filled with the accent, and the relative-colour oklch(from --accent …)
    // must actually resolve to DARK text — not fall through to the inherited
    // cream, which would be unreadable on terracotta.
    expect(bg).not.toBe('rgba(0, 0, 0, 0)');
    expect(await toRGB(page, bg)).toEqual(await toRGB(page, accent));
    expect(luma(await toRGB(page, fg))).toBeLessThan(luma(await toRGB(page, bg)) - 40);
  });

  test('headline is the page\'s single h1, Yrsa italic, not roman', async ({ page }) => {
    const h2 = page.locator('.error-h2');
    await expect(h2).toBeVisible();
    // Every other page in the theme has exactly one h1; an error page is no
    // exception, and heading navigation shouldn't open on an orphaned h2.
    await expect(page.locator('h1')).toHaveCount(1);
    await expect(page.locator('h1')).toHaveClass(/error-h2/);
    const cs = await h2.evaluate((el) => {
      const s = getComputedStyle(el);
      return { style: s.fontStyle, family: s.fontFamily };
    });
    expect(cs.style).toBe('italic');
    expect(cs.family.toLowerCase()).toContain('yrsa');
  });

  test('CTA pair is ghost + text', async ({ page }) => {
    const actions = page.locator('.error-actions > a');
    await expect(actions).toHaveCount(2);
    await expect(page.locator('.error-actions a.btn-ghost')).toHaveAttribute('href', '/');
    await expect(page.locator('.error-actions a.btn-text')).toHaveAttribute('href', '/posts/');
  });

  test('button primitives are skin-tokenised, not hardcoded cream', async ({ page }) => {
    // Regression guard for the retokenisation: if these revert to a literal
    // rgba(244,239,228,…) / rgba(112,103,86,…) they break on
    // the light Taj skin. Both must resolve from the live --text-*/--border-*.
    const vals = await page.evaluate(() => {
      const body = getComputedStyle(document.body);
      const ghost = getComputedStyle(document.querySelector('.btn-ghost'));
      const text = getComputedStyle(document.querySelector('.btn-text'));
      return {
        ghostColor: ghost.color,
        ghostBorder: ghost.borderTopColor,
        textBorder: text.borderBottomColor,
        text3: body.getPropertyValue('--text-3').trim(),
        borderStrong: body.getPropertyValue('--border-strong').trim(),
      };
    });
    // Without these, a DELETED token passes vacuously: var(--text-3) becomes
    // invalid-at-computed-value-time and inherits, and so does the empty probe.
    expect(vals.text3).not.toBe('');
    expect(vals.borderStrong).not.toBe('');

    // Compares the full serialisation, alpha included — an alpha-only drift on
    // --border-strong is exactly the kind of regression worth catching.
    const probe = (raw) =>
      page.evaluate((v) => {
        const el = document.createElement('span');
        el.style.color = v;
        document.body.appendChild(el);
        const out = getComputedStyle(el).color;
        el.remove();
        return out;
      }, raw);

    expect(vals.ghostColor).toBe(await probe(vals.text3));
    expect(vals.ghostBorder).toBe(await probe(vals.borderStrong));
    expect(vals.textBorder).toBe(await probe(vals.borderStrong));
  });

  test('suggestion row renders resolvable topic pills', async ({ page, request }) => {
    await expect(page.locator('.error-divider')).toBeVisible();
    await expect(page.locator('.error-suggest-label')).toHaveText(/or try a topic/i);

    const pills = page.locator('.error-suggest-link');
    const count = await pills.count();
    expect(count).toBeGreaterThan(0);
    expect(count).toBeLessThanOrEqual(5);

    for (let i = 0; i < count; i += 1) {
      const href = await pills.nth(i).getAttribute('href');
      // Resolve against the page, then request only the path: never let a stray
      // absolute permalink turn this into an outbound request at example.org.
      const { pathname } = new URL(href, page.url());
      const resp = await request.get(pathname);
      expect(resp.status(), `${pathname} should resolve`).toBe(200);
    }
  });

  test('is not indexable and carries no self-canonical', async ({ page }) => {
    await expect(page.locator('meta[name="robots"]')).toHaveAttribute(
      'content',
      'noindex, nofollow',
    );
    await expect(page.locator('link[rel="canonical"]')).toHaveCount(0);
  });

  test('shares the site chrome and stays out of the search index', async ({ page }) => {
    await expect(page.locator('.site-header .nav-editorial-bar')).toBeVisible();
    await expect(page.locator('.site-footer')).toBeVisible();
    await expect(page.locator('main.main-content.error-main')).toBeVisible();
    // Pagefind indexes only [data-pagefind-body]; the 404 must never be a result.
    await expect(page.locator('main[data-pagefind-body]')).toHaveCount(0);
  });

  test('CTAs and pills stay on-screen at phone width', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    const overflow = await page.evaluate(() => {
      const doc = document.documentElement;
      return doc.scrollWidth - doc.clientWidth;
    });
    expect(overflow).toBeLessThanOrEqual(0);
    await expect(page.locator('.error-actions a.btn-ghost')).toBeVisible();
    await expect(page.locator('.error-suggest-link').first()).toBeVisible();
  });
});

test('on a phone the numerals keep clear of the header\'s line about the author', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' }); // the page rises into place as it arrives: measure it at rest
  for (const [width, height] of [[320, 568], [390, 844], [768, 600]]) {
    await page.setViewportSize({ width, height });
    await page.goto('/404.html');
    await page.evaluate(() => document.fonts.ready);
    const intro = await page.locator('.nav-intro--below').boundingBox();
    const box = await page.locator('.error-code .hl-box').boundingBox();
    expect(box.y - (intro.y + intro.height), `${width}×${height}`).toBeGreaterThanOrEqual(25); // 31, 31 and 27 at rest; 7 at 320 without the room kept for it
  }
});
