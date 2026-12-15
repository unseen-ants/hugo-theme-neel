const { test, expect } = require('@playwright/test');

// The archive's TOPICS sidebar is plain links: each
// topic — a tag some essay lists first — opens its tag page, which lists the
// topic's essays in full: server-side, complete across pagination, no JS. Tag
// pages carry the same sidebar with their own entry marked.
test.describe('/posts/ archive — topic sidebar', () => {
  test('lists "All" + the topics (the tags essays list first), each linking to its tag page', async ({ page }) => {
    await page.goto('/posts/');
    const side = page.locator('.sidebar');
    await expect(side.locator('a.sidebar-filter', { hasText: /^All/ })).toHaveAttribute('href', /\/posts\/$/);
    const names = await side.locator('a.sidebar-filter', { hasNotText: /^All/ }).evaluateAll((as) => as.map((a) => a.firstChild.textContent.trim()));
    expect(names).toEqual(['Platform', 'Security', 'FinOps', 'DevOps', 'Leadership']); // pinned by each tag page's weight
    for (const [name, slug] of [['Platform', 'platform'], ['Security', 'security'], ['FinOps', 'finops'], ['DevOps', 'devops'], ['Leadership', 'leadership']]) {
      await expect(side.locator('a.sidebar-filter', { hasText: name })).toHaveAttribute('href', new RegExp(`/tags/${slug}/$`));
    }
    // a tag that is never an essay's first tag is a sub-group, not a topic
    await expect(side.locator('a.sidebar-filter', { hasText: 'Culture' })).toHaveCount(0);
  });

  test('marks "All" as the current page, with the essay count', async ({ page }) => {
    await page.goto('/posts/');
    const current = page.locator('a.sidebar-filter[aria-current="page"]');
    await expect(current).toHaveCount(1);
    await expect(current).toHaveClass(/active/);
    await expect(current).toContainText(/^All/);
    await expect(current.locator('.count')).toHaveText('5');
  });

  test('the archive lists every essay through the shared timeline, with no filter script', async ({ page }) => {
    await page.goto('/posts/');
    await expect(page.locator('.timeline-item')).toHaveCount(5);
    await expect(page.locator('.timeline-item[data-tags], .timeline-item[data-topics]')).toHaveCount(0);
    await expect(page.locator('script[src*="archive-filter"]')).toHaveCount(0);
  });

  test('a topic entry opens its page, whose sidebar marks that topic', async ({ page }) => {
    await page.goto('/posts/');
    await page.locator('a.sidebar-filter', { hasText: 'Security' }).click();
    await expect(page).toHaveURL(/\/tags\/security\/$/);
    const current = page.locator('a.sidebar-filter[aria-current="page"]');
    await expect(current).toContainText('Security');
    await expect(current.locator('.count')).toHaveText('1');
    await expect(page.locator('.timeline-item')).toHaveCount(1);
    await expect(page.locator('.timeline-item')).toContainText(/Rehearse the Key Rotation/);
  });

  test('every sidebar count matches what its page lists', async ({ page }) => {
    await page.goto('/posts/');
    const entries = await page.locator('a.sidebar-filter').evaluateAll((as) =>
      as.map((a) => [a.getAttribute('href'), a.querySelector('.count').textContent]));
    expect(entries.length).toBe(6);
    for (const [href, count] of entries) {
      await page.goto(href);
      await expect(page.locator('.timeline-item')).toHaveCount(Number(count));
    }
  });

  test('every essay sits under a topic', async ({ page }) => {
    // An essay's first tag is its topic, so only an untagged essay can miss out.
    // (Under the old curated topics, two demo essays had none: the topic counts
    // read 3 of 5.)
    await page.goto('/posts/');
    const all = await page.locator('.timeline-item .essay-title').allTextContents();
    const topics = await page.locator('a.sidebar-filter', { hasNotText: /^All/ }).evaluateAll((as) => as.map((a) => a.getAttribute('href')));
    const filed = new Set();
    for (const href of topics) {
      await page.goto(href);
      for (const t of await page.locator('.timeline-item .essay-title').allTextContents()) filed.add(t);
    }
    expect(all).toHaveLength(5);
    expect([...filed].sort()).toEqual([...all].sort());
  });
});

// Below 961px the TOPICS sidebar is a wrap row UNDER the page head
// (eyebrow, title, description) and above the timeline. It used to be lifted above the head with
// `order: -1` while keyboard focus still reached it last, so what you saw and what you tabbed
// through disagreed. The fix is in the SOURCE order — head, sidebar, timeline, in list.html and
// tags/term.html — with grid areas (list.css) keeping the sidebar in its own column on desktop.
test.describe('archive page head — the TOPICS row sits under it, and the orders agree', () => {
  // The archive and a tag page: they share list.css but are two templates, so each is checked.
  for (const url of ['/posts/', '/tags/platform/']) {
    for (const width of [960, 390]) {
      // Guards both halves: the DOM order (a template that put the sidebar back after the timeline
      // fails it while the grid areas still paint it in place) and the painted order (`order: -1`
      // fails that while the DOM order still passes).
      test(`${url} at ${width}px: head, TOPICS row, timeline — in the DOM and on screen`, async ({ page }) => {
        await page.setViewportSize({ width, height: 844 });
        await page.goto(url);
        const g = await page.evaluate(() => {
          const [head, side, main] = ['.list-head', '.sidebar', '.main-col'].map((s) => document.querySelector(s));
          const follows = (a, b) => Boolean(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING);
          const [h, s, m] = [head, side, main].map((el) => el.getBoundingClientRect());
          return { headThenSide: follows(head, side), sideThenMain: follows(side, main), headBottom: h.bottom, sideTop: s.top, sideBottom: s.bottom, mainTop: m.top };
        });
        expect(g.headThenSide, 'the head comes before the sidebar in the DOM').toBe(true);
        expect(g.sideThenMain, 'the sidebar comes before the timeline in the DOM').toBe(true);
        expect(g.headBottom, 'the sidebar is painted below the head').toBeLessThanOrEqual(g.sideTop + 1);
        expect(g.sideBottom, 'the timeline is painted below the sidebar').toBeLessThanOrEqual(g.mainTop + 1);
      });
    }
  }

  // Tab really walks it: from the title, every TOPICS link comes before the first essay. (Playwright
  // clicks the title, which is no control, so the browser's focus starting point is that heading.)
  test('keyboard focus follows: from the title, Tab visits the TOPICS links, then the first essay', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/posts/');
    const links = await page.locator('.sidebar a').count();
    expect(links).toBe(6); // All + the five topics
    await page.locator('.list-h1').click();
    const stops = [];
    for (let i = 0; i <= links; i++) {
      await page.keyboard.press('Tab');
      stops.push(await page.evaluate(() => {
        const a = document.activeElement;
        return a.closest('.sidebar') ? 'topics' : a.closest('.timeline') ? 'timeline' : (a.className || a.tagName);
      }));
    }
    expect(stops).toEqual([...Array(links).fill('topics'), 'timeline']);
  });

  test.describe('desktop (1280px)', () => {
    test.use({ viewport: { width: 1280, height: 720 } });

    // The sidebar keeps its own column beside the head AND the timeline (it spans both grid rows),
    // and the timeline starts exactly where the head ends — pixel for pixel what it was when the head
    // and the timeline shared one box.
    test('/posts/: the sidebar sits beside the head, the timeline starts under it', async ({ page }) => {
      await page.goto('/posts/');
      const g = await page.evaluate(() => {
        const [h, s, m] = ['.list-head', '.sidebar', '.main-col'].map((sel) => document.querySelector(sel).getBoundingClientRect());
        return { headTop: h.top, headRight: h.right, headBottom: h.bottom, sideTop: s.top, sideLeft: s.left, mainTop: m.top };
      });
      expect(Math.abs(g.sideTop - g.headTop), 'the sidebar starts at the head\'s top').toBeLessThanOrEqual(1);
      expect(g.sideLeft, 'the sidebar is in the column to the right of the head').toBeGreaterThan(g.headRight);
      expect(Math.abs(g.mainTop - g.headBottom), 'the timeline starts where the head ends').toBeLessThanOrEqual(1);
    });

    // Moving the sidebar into a grid area must not cost it `position: sticky`: 500px down the page it
    // is still held clear of the sticky header. (<main> fades in over 0.25s from 5px lower —
    // chrome.css's pageIn — so wait for that to settle before reading a viewport offset.)
    test('/posts/: the sidebar stays sticky below the header after scrolling', async ({ page }) => {
      await page.goto('/posts/');
      await page.evaluate(() => Promise.all(document.getAnimations().map((a) => a.finished.catch(() => {}))));
      const top = await page.evaluate(() => {
        window.scrollTo(0, 500);
        return document.querySelector('.sidebar').getBoundingClientRect().top;
      });
      const header = await page.locator('.site-header').boundingBox();
      expect(top).toBe(header.y + header.height + 24);
    });
  });
});

// The archive's tag pills grew from 8px to 10px and could not wrap, so at 320px a row tagged
// "Site Reliability Engineering" made the page 340px wide and pushed the row's read cue off screen. A long tag
// now wraps inside the row. (The demo's tags are short, so the test gives the first row a long one.)
test('a long tag wraps in its archive row at 320px: no sideways scroll, the read cue on screen', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 800 });
  await page.goto('/posts/');
  const r = await page.evaluate(() => {
    const tag = document.querySelector('.essay-tag');
    tag.textContent = 'Site Reliability Engineering';
    const read = tag.closest('.timeline-item').querySelector('.essay-read').getBoundingClientRect();
    return { scroll: document.documentElement.scrollWidth, width: innerWidth, readLeft: read.left, readRight: read.right };
  });
  expect(r.scroll, 'no sideways scroll').toBe(320);
  expect(r.readLeft).toBeGreaterThanOrEqual(0);
  expect(r.readRight).toBeLessThanOrEqual(320);
});
