const { test, expect } = require('@playwright/test');
const { screenshot } = require('./screenshot');

// The theme's own keyboard focus ring (base.css): a 2px solid accent outline, 2px off the
// control, for :focus-visible only, on either skin. It replaced the browsers' `outline: auto`, which
// Chromium draws around a control's ink overflow: on a touch screen that is the invisible 44px tap area
// touch.css gives every control, so the ring drew a tall box around a 16px breadcrumb link. The ring
// tests below are pixel tests: a screenshot of the focused control against one
// of the same control unfocused, every pixel that changed held to the control's own box.

const ESSAY = '/posts/the-error-message-is-the-interface/';
const NEEL_ACCENT = 'rgb(200, 113, 74)';
const TAJ_ACCENT = 'rgb(53, 107, 84)';

// <main> slides up over 0.25s (chrome.css's pageIn): stop it, so a rect read afterwards is the settled one
async function still(page) {
  await page.addStyleTag({ content: '*,*::before,*::after{transition:none!important;animation:none!important}' });
  await page.evaluate(async () => {
    await document.fonts.ready;
    await Promise.all(document.getAnimations().map((a) => a.finished.catch(() => {})));
  });
}

/** Focus the first match the way a keyboard would, and say whether it reads as keyboard focus. */
async function keyboardFocus(page, selector) {
  return page.locator(selector).first().evaluate((el) => {
    el.scrollIntoView({ block: 'center', behavior: 'instant' });
    el.focus();
    return document.activeElement === el && el.matches(':focus-visible');
  });
}

const ring = (page, selector) => page.locator(selector).first().evaluate((el) => {
  const cs = getComputedStyle(el);
  return { style: cs.outlineStyle, width: cs.outlineWidth, offset: cs.outlineOffset, color: cs.outlineColor };
});

/**
 * How far the focus ring reaches: screenshots of the area round a control, unfocused and focused, compared
 * pixel by pixel in the page. Resolves the largest distance, in CSS px, of any changed pixel from the
 * control's box (0 inside it), the same past each side ({ left, top, right, bottom }), and how many pixels
 * changed. The page must be at a device scale factor of 1.
 */
async function ringReach(page, selector, margin = 40) {
  const el = page.locator(selector).first();
  await el.evaluate((e) => e.scrollIntoView({ block: 'center', behavior: 'instant' }));
  const box = await el.evaluate((e) => { const r = e.getBoundingClientRect(); return { x: r.left, y: r.top, w: r.width, h: r.height }; });
  const vp = page.viewportSize();
  const clip = {
    x: Math.max(0, Math.floor(box.x - margin)),
    y: Math.max(0, Math.floor(box.y - margin)),
  };
  clip.width = Math.min(vp.width, Math.ceil(box.x + box.w + margin)) - clip.x;
  clip.height = Math.min(vp.height, Math.ceil(box.y + box.h + margin)) - clip.y;
  await page.evaluate(() => document.activeElement && document.activeElement.blur());
  const before = (await screenshot(page, { clip })).toString('base64');
  expect(await keyboardFocus(page, selector), `${selector} takes keyboard focus`).toBe(true);
  const after = (await screenshot(page, { clip })).toString('base64');
  return page.evaluate(async ({ before, after, clip, box }) => {
    const pixels = async (b64) => {
      const img = new Image();
      img.src = `data:image/png;base64,${b64}`;
      await img.decode();
      const c = document.createElement('canvas');
      c.width = img.width; c.height = img.height;
      const ctx = c.getContext('2d', { willReadFrequently: true });
      ctx.drawImage(img, 0, 0);
      return ctx.getImageData(0, 0, c.width, c.height);
    };
    const [a, b] = [await pixels(before), await pixels(after)];
    let reach = 0;
    let changed = 0;
    const sides = { left: 0, top: 0, right: 0, bottom: 0 };
    for (let y = 0; y < a.height; y += 1) {
      for (let x = 0; x < a.width; x += 1) {
        const i = (y * a.width + x) * 4;
        if (Math.abs(a.data[i] - b.data[i]) + Math.abs(a.data[i + 1] - b.data[i + 1]) + Math.abs(a.data[i + 2] - b.data[i + 2]) < 24) continue;
        changed += 1;
        const px = clip.x + x + 0.5;
        const py = clip.y + y + 0.5;
        const dx = Math.max(box.x - px, 0, px - (box.x + box.w));
        const dy = Math.max(box.y - py, 0, py - (box.y + box.h));
        reach = Math.max(reach, Math.max(dx, dy));
        sides.left = Math.max(sides.left, box.x - px);
        sides.top = Math.max(sides.top, box.y - py);
        sides.right = Math.max(sides.right, px - (box.x + box.w));
        sides.bottom = Math.max(sides.bottom, py - (box.y + box.h));
      }
    }
    return { reach, changed, sides };
  }, { before, after, clip, box });
}

test.describe('keyboard focus ring', () => {
  test('a focused control shows the accent ring, 2px solid and 2px off its box, on Neel', async ({ page }) => {
    await page.goto(ESSAY);
    for (const sel of ['.nav-editorial-links a', '.article-breadcrumb a', '.article-tags .tag-pill', '#TableOfContents a', '.post-nav-link', '.footer-links a']) {
      expect(await keyboardFocus(page, sel), `${sel} takes keyboard focus`).toBe(true);
      expect(await ring(page, sel), sel).toEqual({ style: 'solid', width: '2px', offset: '2px', color: NEEL_ACCENT });
    }
  });

  test("on Taj the ring is Taj's jade", async ({ page }) => {
    await page.goto('/colophon/');
    await expect(page.locator('body')).toHaveAttribute('data-skin', 'taj');
    for (const sel of ['.nav-editorial-links a', '.footer-links a']) {
      expect(await keyboardFocus(page, sel), `${sel} takes keyboard focus`).toBe(true);
      expect(await ring(page, sel), sel).toEqual({ style: 'solid', width: '2px', offset: '2px', color: TAJ_ACCENT });
    }
  });

  test('a click shows no ring', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/');
    const burger = page.locator('.nav-burger');
    await burger.click();
    await expect(burger).toBeFocused();
    expect(await burger.evaluate((el) => el.matches(':focus-visible'))).toBe(false);
    expect((await ring(page, '.nav-burger')).style).toBe('none');
  });

  test('the TOC box rings its rows inside them, where its animation clips', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.emulateMedia({ reducedMotion: 'reduce' }); // no open animation for focus to wait out
    await page.goto(ESSAY);
    // opened from the keyboard: after a click Chromium doesn't treat a scripted focus as keyboard focus
    await page.locator('.toc-mobile-summary').focus();
    await page.keyboard.press('Enter');
    await expect(page.locator('.toc-mobile')).toHaveJSProperty('open', true);
    await expect(page.locator('.toc-mobile-nav a').first()).toBeVisible();
    await page.keyboard.press('Tab');
    await expect(page.locator('.toc-mobile-nav a').first()).toBeFocused();
    expect(await page.locator('.toc-mobile-nav a').first().evaluate((el) => el.matches(':focus-visible'))).toBe(true);
    expect(await ring(page, '.toc-mobile-nav a')).toEqual({ style: 'solid', width: '2px', offset: '-2px', color: NEEL_ACCENT });
  });

  test('the TOC box rings its first row whole while the box animates open (its content is clipped)', async ({ page }) => {
    // with motion allowed, the box's ::details-content is overflow: hidden — an outset ring on the first row
    // lost its top edge to it; the inset one sits inside the row
    await page.setViewportSize({ width: 390, height: 844 });
    await page.emulateMedia({ reducedMotion: 'no-preference' });
    await page.goto(ESSAY);
    await page.locator('.toc-mobile-summary').focus();
    await page.keyboard.press('Enter');
    await expect(page.locator('.toc-mobile-nav a').first()).toBeVisible();
    await page.evaluate(() => Promise.all(document.getAnimations().map((a) => a.finished.catch(() => {}))));
    await page.waitForTimeout(400); // the 0.32s block-size transition
    await page.keyboard.press('Tab');
    const row = page.locator('.toc-mobile-nav a').first();
    await expect(row).toBeFocused();
    await page.evaluate(() => document.activeElement.blur());
    const { reach, changed } = await ringReach(page, '.toc-mobile-nav a');
    expect(changed, 'the ring paints').toBeGreaterThan(40);
    expect(reach, 'and keeps inside the row').toBeLessThanOrEqual(1);
  });

  test("a link in a table's first column shows its ring's left edge: the scroll box leaves room either side", async ({ page }) => {
    // .table-wrap scrolls, so it clips, and the first column has no padding of its own. (Above the head row there's
    // no room — a padding there would move the table where other rules set its margins — so a head link's ring
    // loses its top edge, and keeps the other three.)
    await page.goto('/posts/cost-per-order-not-cost-per-month/');
    await page.locator('.table-wrap').evaluate((wrap) => {
      const td = wrap.querySelector('tbody td');
      td.innerHTML = `<a href="#x">${td.textContent}</a>`;
      const th = wrap.querySelector('th');
      th.innerHTML = `<a href="#y">${th.textContent}</a>`;
    });
    await still(page);
    for (const [sel, edges] of [['.table-wrap td a', ['left']], ['.table-wrap th a', ['left', 'bottom']]]) {
      const { sides } = await ringReach(page, sel);
      for (const edge of edges) expect(sides[edge], `${sel}: the ring past its ${edge} edge`).toBeGreaterThan(3);
    }
  });

  test('a scrolling code well shows its ring: no wrapper clips it', async ({ page }) => {
    // Hugo gives every code block's <pre> tabindex="0", so the keyboard can scroll it. Its .highlight
    // wrapper used to be a scroll box too, which clipped the ring away entirely.
    await page.goto('/posts/split-your-state-by-blast-radius/');
    await still(page);
    const { reach, changed } = await ringReach(page, '.prose .highlight pre');
    expect(changed, 'the focused well paints a ring').toBeGreaterThan(0);
    expect(reach, 'the ring sits just outside the well').toBeGreaterThan(2);
    expect(reach).toBeLessThanOrEqual(5);
  });
});

test.describe('keyboard focus ring on a touch screen', () => {
  test.use({ hasTouch: true, viewport: { width: 390, height: 844 }, deviceScaleFactor: 1 });

  test.beforeEach(async ({ page }) => {
    await page.goto('about:blank');
    expect(await page.evaluate(() => matchMedia('(any-pointer: coarse)').matches)).toBe(true);
  });

  // touch.css's ::before areas are invisible ink overflow: Chromium's own `outline: auto` ring went round
  // them. The theme's solid ring keeps to the control: 2px off, 2px wide, so nothing changes further out
  // than about 4px (5 allows for anti-aliasing) — where the tap area reaches 14px past a 16px link.
  for (const [route, sel, why] of [
    [ESSAY, '.article-breadcrumb a', 'a 16px link whose area reaches 28px below it'],
    [ESSAY, '.article-tags .tag-pill', 'a packed pill'],
    ['/posts/', '.footer-links a', 'a footer text link'],
    [ESSAY, 'a.article-byline-link', 'a lone author: a 13px link with the full 44px'],
  ]) {
    test(`the ring keeps to the control, not its 44px tap area: ${sel} (${why})`, async ({ page }) => {
      await page.goto(route);
      await still(page);
      const { reach, changed } = await ringReach(page, sel);
      expect(changed, 'the focused control paints a ring').toBeGreaterThan(0);
      expect(reach).toBeLessThanOrEqual(5);
    });
  }
});
