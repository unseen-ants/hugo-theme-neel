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

test('the primary action leads to the archive without a duplicate heading link; the text link opens the reading guide', async ({ page }) => {
  await page.goto('/');
  const browse = page.locator('.hero-cta-primary');
  await expect(browse).toHaveText('Browse all essays →');
  await expect(browse).toHaveAttribute('href', '/posts/');
  await expect(page.locator('.essays-section .section-head-link')).toHaveCount(0);
  await expect(page.locator('.mobile-viewall')).toHaveAttribute('href', '/posts/');
  // the demo's reading guide is linked from the hero, so it is no orphan
  const guide = page.locator('.hero-cta-text');
  await expect(guide).toHaveText('Start here');
  await expect(guide).toHaveAttribute('href', '/start-here/');
  await guide.click();
  await expect(page).toHaveURL(/\/start-here\/$/);
  await expect(page.locator('h1')).toHaveText('Start here');
});

test('the primary hero button answers a hover with motion off as well as on', async ({ page }) => {
  // The hover was only a 2px lift, which prefers-reduced-motion turns off, so those readers
  // saw no change at all. The mock's own opacity hover now holds in both cases; the lift is extra.
  await page.setViewportSize({ width: 1280, height: 900 });
  for (const [reducedMotion, lifted] of [['reduce', false], ['no-preference', true]]) {
    await page.emulateMedia({ reducedMotion });
    await page.mouse.move(0, 0); // off the button: the last pass's hover would otherwise survive the reload
    await page.goto('/');
    const button = page.locator('.hero-cta-primary');
    await expect(button).toHaveCSS('opacity', '1');
    await button.hover();
    await expect(button, `${reducedMotion}: the hover dims the button`).toHaveCSS('opacity', '0.88');
    const transform = await button.evaluate((el) => getComputedStyle(el).transform);
    expect(transform !== 'none', `${reducedMotion}: the button ${lifted ? 'lifts' : 'stays put'}`).toBe(lifted);
  }
});

test('the author card follows the essays on tablets and the topics on phones', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/');
  for (const width of [961, 960, 768, 601, 600, 390]) {
    await page.setViewportSize({ width, height: 1024 });
    const card = page.locator('.masthead:visible');
    await expect(card).toHaveCount(1);
    const author = await card.boundingBox();
    const essays = await page.locator('.essays-section:visible, .mobile-essays:visible').boundingBox();
    const topics = await page.locator('.topics-section:visible, .mobile-topics-bar:visible').boundingBox();
    if (width > 960) expect(author.y).toBeLessThan(essays.y);
    else if (width > 600) {
      expect(author.y).toBeGreaterThanOrEqual(essays.y + essays.height);
      expect(author.y + author.height).toBeLessThanOrEqual(topics.y);
    } else {
      expect(author.y).toBeGreaterThanOrEqual(topics.y + topics.height);
      await expect(page.locator('.mobile-lead-topic')).toHaveText('DevOps');
    }
  }
});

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

  test('rows show only the primary topic, while essays keep every tag', async ({ page }) => {
    for (const row of await page.locator('.essays-section .elist-item').all()) {
      const topic = row.locator('.elist-tag');
      await expect(topic).toHaveCount(1);
      await expect(topic).toHaveCSS('color', ACCENT);
      await expect(topic).toHaveCSS('border-top-width', '0px');
      await expect(topic).not.toHaveClass(/pill/);
      expect((await topic.boundingBox()).height).toBeGreaterThanOrEqual(24);
    }
    await expect(page.locator('.elist-item--featured .elist-tag')).toHaveAttribute('href', '/tags/devops/');
    await page.locator('.elist-title').first().click();
    await expect(page.locator('.article-tags .tag-pill')).toHaveCount(2);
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
  test('the pinned title is roman at 23px, as the mock has it and as the other titles are', async ({ page }) => {
    await expect(page.locator('.mobile-lead-title')).toHaveCSS('font-style', 'normal');
    await expect(page.locator('.mobile-lead-title')).toHaveCSS('font-size', '23px');
    await expect(page.locator('.mobile-div-title').first()).toHaveCSS('font-style', 'normal');
  });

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
      rhythm: [getComputedStyle(ps[0]).lineHeight, getComputedStyle(ps[0]).marginBottom],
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
      // the paragraphs read as one block (unseen-ants/hugo-theme-neel#1): 13px at 1.5, 6px apart, not 1.7 and 10px
      expect(g.rhythm).toEqual(['19.5px', '6px']);
      expect(g.pill).toEqual([26, 'rgba(240, 232, 216, 0.18)']);
    });
  }

  // The Topics band closes 40px above the colophon, not the mock's 80px, so the last
  // row of topic pills sits 64px over the colophon's pill (its 24px included), as the lattice sits close under it.
  for (const width of [1940, 1440, 961]) {
    test(`the colophon's pill sits 64px under the last row of topics (${width}px)`, async ({ page }) => {
      await page.setViewportSize({ width, height: 900 });
      await page.emulateMedia({ reducedMotion: 'reduce' }); // no fade, so no transform on the colophon
      await page.goto('/');
      const gap = await page.evaluate(() => {
        const pills = [...document.querySelectorAll('.topics-section .topic-pill')];
        const last = Math.max(...pills.map((p) => p.getBoundingClientRect().bottom));
        return document.querySelector('.neel-trigger').getBoundingClientRect().top - last;
      });
      expect(gap).toBeCloseTo(64, 0);
    });
  }

  // The fade measured the whole aside, so opening the colophon with its pill just on screen made
  // the aside taller, rewound the fade and left the text at a third of its opacity (0.33 at 390x800). The fade
  // follows the pill now, which keeps its height.
  for (const [width, height] of [[390, 800], [1440, 900]]) {
    test(`opened with its pill at the foot of the screen, the colophon stays whole (${width}x${height})`, async ({ page }) => {
      await page.setViewportSize({ width, height });
      await page.emulateMedia({ reducedMotion: 'no-preference' });
      await page.goto('/');
      const opacity = () => page.evaluate(() => Number(getComputedStyle(document.querySelector('.neel-rationale')).opacity));
      const frames = () => page.evaluate(() => new Promise((ok) => requestAnimationFrame(() => requestAnimationFrame(ok))));
      // The pill (the summary, the fade's timeline) wholly on screen, its foot 4px above the screen's.
      const pillInView = () => page.evaluate(() => {
        const r = document.querySelector('.neel-rat > summary').getBoundingClientRect();
        return r.top >= 0 && r.bottom <= innerHeight;
      });
      // Fonts and layout settle first, so nothing above the colophon moves it after it is placed.
      await page.evaluate(() => document.fonts.ready);
      await frames();
      await page.evaluate(() => {
        const pill = document.querySelector('.neel-rat > summary').getBoundingClientRect();
        window.scrollTo(0, scrollY + pill.bottom - innerHeight + 4);
      });
      await frames();
      expect(await pillInView(), 'the pill is on screen before it opens').toBe(true);
      await expect.poll(opacity, { timeout: 2000 }).toBe(1);
      // A click at the pill, as a reader's: locator.click()'s own checks first scroll the page now and then (to put
      // the pill's foot on the screen's, 0.4px over it), which leaves the fade a hair short of whole for a reason
      // that is the test's, not the page's.
      const box = await page.locator('.neel-trigger').boundingBox();
      await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
      await expect(page.locator('.neel-rat')).toHaveJSProperty('open', true);
      // the opening (a 0.32s transition, where the browser has one) runs to its end
      await page.evaluate(() => Promise.all(document.getAnimations()
        .filter((a) => a instanceof CSSTransition).map((a) => a.finished.catch(() => {}))));
      await frames();
      expect(await page.evaluate(() => document.querySelector('.neel-rat-body').getBoundingClientRect().height)).toBeGreaterThan(0);
      expect(await pillInView(), 'the pill stays on screen as it opens').toBe(true);
      await expect.poll(opacity, { timeout: 2000 }).toBe(1);
    });
  }

  test("the pill's hairline brightens on hover", async ({ page }) => {
    await page.goto('/');
    const trigger = page.locator('.neel-trigger');
    await trigger.hover();
    await expect(trigger).toHaveCSS('border-top-color', 'rgba(240, 232, 216, 0.32)');
  });
});
