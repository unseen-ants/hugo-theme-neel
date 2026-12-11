const { test, expect } = require('@playwright/test');

// The card is the hit area, not a tiny "Read →"
// link. The title carries a stretched ::after overlay, so a click or tap anywhere on the card
// follows it, while the tags and the read cue sit above the overlay as links of their own.
//
// hitHref asks the page what a click would land on: the nearest enclosing <a> of whatever
// elementFromPoint finds at the spot — an overlay counts, as it does for a real click. The spot
// is the centre of the element, or `corner` px in from its bottom-right corner.
const hitHref = (locator, corner) => locator.evaluate((el, corner) => {
  el.scrollIntoView({ block: 'center', behavior: 'instant' });
  const r = el.getBoundingClientRect();
  const x = corner == null ? r.left + r.width / 2 : r.right - corner;
  const y = corner == null ? r.top + r.height / 2 : r.bottom - corner;
  return document.elementFromPoint(x, y)?.closest('a')?.getAttribute('href') ?? null;
}, corner);

const ACCENT = 'rgb(200, 113, 74)'; // Neel's terracotta (--accent)

test.describe('homepage — essay list (desktop)', () => {
  test.beforeEach(async ({ page }) => { await page.goto('/'); });

  // The date block and the excerpt hold no link of their own, so a click on them used to do
  // nothing: only the title and "Read essay →" were live. The first item is the pinned one,
  // which follows the same rule; the second is a standard row.
  test('the whole essay card is the link (pinned included)', async ({ page }) => {
    const featured = page.locator('.elist-item').nth(0);
    const regular = page.locator('.elist-item').nth(1);
    // the premise: item 1 is the pinned one, item 2 a standard row
    await expect(featured.locator('.elist-pinned-label')).toHaveCount(1);
    await expect(regular.locator('.elist-pinned-label')).toHaveCount(0);

    const featuredHref = await featured.locator('.elist-title').getAttribute('href');
    const regularHref = await regular.locator('.elist-title-sm').getAttribute('href');
    expect(featuredHref).not.toBe(regularHref);

    expect(await hitHref(featured.locator('.elist-date'))).toBe(featuredHref);
    expect(await hitHref(featured.locator('.elist-excerpt'))).toBe(featuredHref);
    expect(await hitHref(regular.locator('.elist-date'))).toBe(regularHref);
  });

  // The tags are lifted above the overlay (z-index 2): a click on one opens its tag page, not
  // the essay. Without the lift the overlay would swallow them and every tag would be dead.
  test('tags stay links of their own', async ({ page }) => {
    for (const n of [0, 1]) {
      const item = page.locator('.elist-item').nth(n);
      const essay = await item.locator('.elist-title, .elist-title-sm').getAttribute('href');
      const pill = item.locator('.elist-tags .elist-tag').first();
      const own = await pill.getAttribute('href');
      expect(own).toMatch(/\/tags\/[^/]+\/$/);
      expect(own).not.toBe(essay);
      expect(await hitHref(pill), `item ${n + 1}`).toBe(own);
    }
  });

  // A hover anywhere on the card lights its title. Over the date block the pointer is on the
  // title's own overlay, so the link's :hover does it; over a tag — lifted above the overlay —
  // the title link isn't hovered at all, and only the card's :hover can: that is what
  // `.elist-item:hover .elist-title` is for, so (b) fails without it while (a) still passes.
  test('hovering anywhere on a card lights its title', async ({ page }) => {
    // read settled colours, never a transition caught mid-flight
    await page.addStyleTag({ content: '*,*::before,*::after{transition:none!important}' });
    const item = page.locator('.elist-item').nth(0);
    const title = item.locator('.elist-title');
    // centred, so Playwright's own scroll never parks a target under the sticky nav
    await item.evaluate((el) => el.scrollIntoView({ block: 'center', behavior: 'instant' }));
    const rest = await title.evaluate((el) => getComputedStyle(el).color);
    expect(rest).not.toBe(ACCENT);

    // (a) over the date block — force: the overlay is meant to sit on top of it, which
    // Playwright's "receives pointer events" check would otherwise wait out and refuse
    await item.locator('.elist-date').hover({ force: true });
    await expect(title).toHaveCSS('color', ACCENT);

    // off the card again → back at rest
    await page.mouse.move(0, 0);
    await expect(title).toHaveCSS('color', rest);

    // (b) over a tag, a link of its own above the overlay
    await item.locator('.elist-tags .elist-tag').first().hover();
    await expect(title).toHaveCSS('color', ACCENT);
  });
});

// Each row ends in a side column that holds the essay's own tags and its read cue (owner decision
// 2026-12-11; the mock sets the tags as pills above the title and the read cue under it, which left
// the right-hand 45% of a wide row empty). Every row lists all its tags, the pinned one and the rest
// alike, as plain labels: the first, the essay's topic, in the accent.
test.describe('homepage — the row\'s side column (desktop)', () => {
  test.beforeEach(async ({ page }) => { await page.goto('/'); });

  test('every row ends in its own tags and read cue, at the right edge', async ({ page }) => {
    const items = page.locator('.essays-section .elist-item');
    const count = await items.count();
    expect(count).toBeGreaterThan(1);
    for (let n = 0; n < count; n++) {
      const item = items.nth(n);
      const at = `row ${n + 1}`;
      // the tags and the read cue are in the side column, and nowhere in the body
      await expect(item.locator('.elist-body .elist-tag, .elist-body .elist-foot'), at).toHaveCount(0);
      await expect(item.locator('.elist-side .elist-foot .elist-read'), at).toHaveCount(1);
      const box = await item.evaluate((el) => {
        const r = (s) => el.querySelector(s).getBoundingClientRect();
        return { row: el.getBoundingClientRect().right, side: r('.elist-side'), body: r('.elist-body'), tag: r('.elist-tag'), read: r('.elist-read') };
      });
      expect(Math.abs(box.side.right - box.row), `${at}: the side column ends at the row's edge`).toBeLessThan(1);
      expect(box.side.left, `${at}: the side column is right of the body`).toBeGreaterThanOrEqual(box.body.right);
      expect(Math.abs(box.tag.right - box.row), `${at}: its tags are right-aligned`).toBeLessThan(1);
      expect(Math.abs(box.read.right - box.row), `${at}: its read cue is right-aligned`).toBeLessThan(1);
    }
  });

  test('a row lists all its tags as plain labels: the topic first, in the accent', async ({ page }) => {
    // the demo's essays carry two tags each, so a standard row shows more than its topic
    const regular = page.locator('.essays-section .elist-item').nth(1);
    await expect(regular.locator('.elist-pinned-label')).toHaveCount(0);
    const tags = regular.locator('.elist-tag');
    expect(await tags.count()).toBeGreaterThan(1);
    await expect(tags.first()).toHaveCSS('color', ACCENT);
    await expect(tags.nth(1)).not.toHaveCSS('color', ACCENT);
    for (const tag of await tags.all()) {
      await expect(tag).toHaveCSS('border-top-width', '0px'); // no pill: no outline, no fill
      await expect(tag).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
      await expect(tag).not.toHaveClass(/pill/);
    }
    // stacked, one to a line; each a 24px target of its own (WCAG 2.5.8), as they open different pages
    const boxes = await tags.evaluateAll((els) => els.map((el) => { const r = el.getBoundingClientRect(); return { top: r.top, bottom: r.bottom, height: r.height }; }));
    for (const [n, box] of boxes.entries()) {
      expect(box.height, `tag ${n + 1} is at least 24px tall`).toBeGreaterThanOrEqual(24);
      if (n) expect(box.top, `tag ${n + 1} starts where tag ${n} ends, or below`).toBeGreaterThanOrEqual(boxes[n - 1].bottom - 0.01);
    }
  });

  test('the side column never widens the page, down to the narrowest desktop', async ({ page }) => {
    for (const width of [1440, 1200, 1199, 961]) {
      await page.setViewportSize({ width, height: 900 });
      const over = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
      expect(over, `no sideways scroll at ${width}px`).toBe(0);
      const body = await page.locator('.essays-section .elist-item .elist-body').first().evaluate((el) => el.getBoundingClientRect().width);
      expect(body, `the body keeps room for its title at ${width}px`).toBeGreaterThan(400);
    }
  });
});

test.describe('/topics/ — topic cards', () => {
  test.beforeEach(async ({ page }) => { await page.goto('/topics/'); });

  // Only the title is a link, but its stretched ::after covers the card: the essay count and the
  // card's padding — nothing there is a link — resolve to the topic. Every card, the dark one too.
  test('the whole topic card opens the topic', async ({ page }) => {
    const cards = await page.locator('.topic-card').all();
    expect(cards).toHaveLength(5);
    for (const [i, card] of cards.entries()) {
      const href = await card.locator('.topic-card-title').getAttribute('href');
      expect(await hitHref(card.locator('.topic-card-count')), `card ${i + 1} count`).toBe(href);
      // the empty padding, 12px in from the bottom-right corner (inside the 20px radius)
      expect(await hitHref(card, 12), `card ${i + 1} corner`).toBe(href);
    }
  });

  // The sub-group pills sit above the overlay (z-index 2): a click on one opens its tag page, not
  // the topic.
  test('sub-group pills stay links of their own', async ({ page }) => {
    const topics = await page.locator('.topic-card-title').evaluateAll((as) => as.map((a) => a.getAttribute('href')));
    const pills = await page.locator('.topic-card a.subtag').all();
    expect(pills.length).toBeGreaterThan(0);
    for (const pill of pills) {
      const own = await pill.getAttribute('href');
      expect(own).toMatch(/\/tags\/[^/]+\/$/);
      expect(topics).not.toContain(own);
      expect(await hitHref(pill), own).toBe(own);
    }
  });
});

// The phone essay list keeps its own markup, which has no skipped heading level, no inline style=,
// no dead selector, and its "View all" rules under ≤600 rather than at the base.
test.describe('homepage — phone essay list (390px)', () => {
  test.use({ viewport: { width: 390, height: 844 } });
  test.beforeEach(async ({ page }) => { await page.goto('/'); });

  // An <h4> under the list's <h2> skipped a level, so the titles are <h3>s — pinned to h4
  // metrics (18px / 1.28 on a phone, -0.01em) rather than base.css's h3
  // (26px / 1.2 / -0.015em).
  test('the item titles are <h3>s at h4 metrics', async ({ page }) => {
    const list = page.locator('.mobile-essays');
    await expect(list.locator('h2.mobile-sec-title')).toHaveCount(1);
    await expect(list.locator('h4')).toHaveCount(0);
    const titles = list.locator('.mobile-div-title');
    await expect(titles).toHaveCount(4);
    for (const t of await titles.all()) {
      expect(await t.evaluate((el) => el.tagName)).toBe('H3');
      await expect(t).toHaveCSS('font-size', '18px');
      await expect(t).toHaveCSS('line-height', '23.04px');
      await expect(t).toHaveCSS('letter-spacing', '-0.18px');
    }
  });

  // The ≤600 rule overrides the pin's size and line height, so on a phone only the tracking shows
  // it. The list is hidden above 600px, but its computed style still resolves,
  // so the pin's own values are read at desktop width.
  test('the h3 holds the h4 metrics above 600px too (hidden there)', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 720 });
    const title = page.locator('.mobile-div-title').first();
    await expect(title).toBeHidden();
    await expect(title).toHaveCSS('font-size', '19px');
    await expect(title).toHaveCSS('line-height', '21.85px');
    await expect(title).toHaveCSS('letter-spacing', '-0.19px');
  });

  // The lead's date colour was the one inline style= in the templates; it is a class now.
  test('no inline styles in the phone list; the lead\'s date keeps its colour', async ({ page }) => {
    await expect(page.locator('.mobile-essays [style]')).toHaveCount(0);
    await expect(page.locator('.mobile-lead-date')).toHaveCSS('color', 'rgb(176, 164, 136)'); // --text-3
  });

  // The card is the hit area on a phone too: the lead's title link and each item's "N min read →" link stretch over
  // their card, so the excerpt, the date line, the meta line and the (non-link) item title tap
  // through. The lead's foot has no link of its own — the dead `.mobile-lead-foot a::after`
  // selector went — and its date line still follows the title.
  test('the phone cards are whole cards', async ({ page }) => {
    const leadHref = await page.locator('.mobile-lead-title').getAttribute('href');
    expect(await hitHref(page.locator('.mobile-lead-excerpt'))).toBe(leadHref);
    expect(await hitHref(page.locator('.mobile-lead-date'))).toBe(leadHref);

    const item = page.locator('.mobile-div-item').first();
    const readHref = await item.locator('.mobile-div-read').getAttribute('href');
    expect(readHref).not.toBe(leadHref);
    expect(await hitHref(item.locator('.mobile-div-meta'))).toBe(readHref);
    expect(await hitHref(item.locator('.mobile-div-title'))).toBe(readHref);
  });

  // The "View all" declarations sit under the ≤600 query: nothing changes here…
  test('"View all" keeps its look on a phone', async ({ page }) => {
    const all = page.locator('.mobile-viewall');
    await expect(all).toHaveCSS('display', 'flex');
    await expect(all).toHaveCSS('font-weight', '600');
  });

  // …and above 600px, where the list is hidden, it is left bare.
  test('"View all" is left bare above 600px', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 720 });
    const all = page.locator('.mobile-viewall');
    await expect(all).toBeHidden();
    await expect(all).toHaveCSS('display', 'inline');
    await expect(all).toHaveCSS('font-weight', '400');
  });
});

// The "Why…?" colophon (the opt-in `rationale:` block) runs across the full content width: the dashed
// rules either side of the pill span the page's content box, and the paragraphs are centred and wrap at
// that width, not in a 760px column with 60ch (451px) lines. Measured at a wide desktop, where the caps
// showed most, and on a phone.
test.describe('homepage — the colophon', () => {
  const geometry = (page) => page.locator('.neel-rationale').evaluate((aside) => {
    const cs = getComputedStyle(aside);
    const r = aside.getBoundingClientRect();
    const content = r.width - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight);
    const width = (sel) => aside.querySelector(sel).getBoundingClientRect().width;
    const ps = [...aside.querySelectorAll('.neel-rat-body p')];
    const trigger = aside.querySelector('.neel-trigger');
    return {
      content: Math.round(content),
      divider: Math.round(width('.neel-divider')),
      paragraphs: ps.map((p) => Math.round(p.getBoundingClientRect().width)),
      textAlign: getComputedStyle(ps[0]).textAlign,
      padding: [cs.paddingTop, cs.paddingBottom],
      bodyTop: getComputedStyle(aside.querySelector('.neel-rat-body')).paddingTop,
      pill: [Math.round(trigger.getBoundingClientRect().height), getComputedStyle(trigger).borderTopColor],
    };
  });
  const open = (page) => page.locator('.neel-rat').evaluate((d) => { d.open = true; });

  for (const [width, contentWidth] of [[1940, 1280], [390, 358]]) {
    test(`it spans the content width (${width}px)`, async ({ page }) => {
      await page.setViewportSize({ width, height: 900 });
      await page.emulateMedia({ reducedMotion: 'reduce' }); // no open animation to wait out
      await page.goto('/');
      await open(page);
      const g = await geometry(page);
      expect(g.content, 'the premise: the page content box').toBe(contentWidth);
      expect(g.divider, 'the dashed rules and the pill run the content width').toBe(contentWidth);
      for (const w of g.paragraphs) expect(w, 'each paragraph wraps at the content width').toBe(contentWidth);
      expect(g.textAlign).toBe('center');
      // the rhythm and pill: 24px above, 20px before the text, 28px below; a 26px pill on a 0.18 hairline
      expect(g.padding).toEqual(['24px', '28px']);
      expect(g.bodyTop).toBe('20px');
      expect(g.pill).toEqual([26, 'rgba(240, 232, 216, 0.18)']);
    });
  }

  test("the pill's hairline brightens on hover", async ({ page }) => {
    await page.goto('/');
    const trigger = page.locator('.neel-trigger');
    await trigger.hover();
    await expect(trigger).toHaveCSS('border-top-color', 'rgba(240, 232, 216, 0.32)');
  });
});
