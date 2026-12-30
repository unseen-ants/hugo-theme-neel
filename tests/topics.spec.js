const { test, expect } = require('@playwright/test');

// The card is the hit area, not a tiny "Read →"
// link. The title carries a stretched ::after overlay, so a click or tap anywhere on the card
// follows it, while the sub-group rows sit above the overlay as links of their own.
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

// Colours as the browser gives them: rgb() / rgba(), or color(srgb …) for a color-mix() — [r, g, b, alpha], 0–255.
const parse = (c) => {
  const n = c.match(/[\d.]+/g).map(Number);
  const [r, g, b] = c.startsWith('color(') ? n.slice(0, 3).map((v) => v * 255) : n.slice(0, 3);
  return [r, g, b, n[3] ?? 1];
};
const over = (top, under) => { // a colour with alpha, painted over an opaque one
  const [t, u] = [parse(top), parse(under)];
  return `rgb(${[0, 1, 2].map((i) => t[i] * t[3] + u[i] * (1 - t[3])).join(', ')})`;
};
const lum = (c) => {
  const [r, g, b] = parse(c).slice(0, 3).map((v) => {
    const x = v / 255;
    return x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const contrast = (a, b) => {
  const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
};

test.describe('/topics/ index', () => {
  test.beforeEach(async ({ page }) => { await page.goto('/topics/'); });

  test('header: mono eyebrow + italic Yrsa "Topics" headline', async ({ page }) => {
    await expect(page.locator('.terms-eyebrow')).toHaveText(/browse by topic/i);
    const h1 = page.locator('.terms-h1');
    await expect(h1).toHaveText('Topics');
    await expect(h1).toHaveCSS('font-style', 'italic');
    await expect(h1).toHaveCSS('font-size', '60px');
  });

  test('renders one card per topic — each tag an essay lists first (5 in the exampleSite)', async ({ page }) => {
    await expect(page.locator('.topic-card')).toHaveCount(5);
    await expect(page.locator('.topic-card-title').first()).toHaveAttribute('href', /\/tags\/platform\/$/);
  });

  test("a card's title comes from the tag's own page (content/tags/platform/_index.md)", async ({ page }) => {
    await expect(page.locator('.topic-card-title').first()).toHaveText('Platform Engineering');
  });

  test('the count of essays is "1 essay" or "2 essays"', async ({ page }) => {
    const counts = page.locator('.topic-card-count');
    // Platform, Security, FinOps, DevOps, Leadership
    await expect(counts).toHaveText([/^2 essays$/, /^1 essay$/, /^1 essay$/, /^1 essay$/, /^2 essays$/]);
  });

  test("a card's sub-groups are the other tags on its essays, each linking to its tag page", async ({ page }) => {
    const card = page.locator('.topic-card', { has: page.locator('.topic-card-title', { hasText: 'Leadership' }) });
    await expect(card.locator('a.subtag')).toHaveText([/^Culture/, /^Decision Making/]);
    const culture = card.locator('a.subtag').first();
    await expect(culture).toHaveAttribute('href', /\/tags\/culture\/$/);
    await expect(culture.locator('.subtag-count')).toHaveText('1');
  });

  test('topics never show up as each other\'s sub-groups', async ({ page }) => {
    await expect(page.locator('a.subtag', { hasText: /^(Platform|Security|FinOps|DevOps|Leadership)\b/ })).toHaveCount(0);
  });

  // The cards pack down columns (topics.css: `columns: 3 260px`), each only as tall as its list: three on a
  // computer, two on a tablet and down to 601px; a phone has the rows instead (below).
  const columns = (page) => page.locator('.topic-card').evaluateAll((cards) => new Set(cards.map((c) => Math.round(c.getBoundingClientRect().left))).size);
  test('the cards pack into three columns, two on a tablet, and the headline shrinks at <=700px', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    expect(await columns(page)).toBe(3);
    await expect(page.locator('.terms-h1')).toHaveCSS('font-size', '60px');
    for (const width of [768, 601]) {
      await page.setViewportSize({ width, height: 900 });
      expect(await columns(page), `${width}px`).toBe(2);
    }
    await expect(page.locator('.terms-h1')).toHaveCSS('font-size', '44px');
    await expect(page.locator('.topic-rows')).toBeHidden();
  });

  // A card is as tall as its own list: no card is stretched to a taller neighbour's height.
  test('each card is only as tall as its list', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    const gaps = await page.locator('.topic-card').evaluateAll((cards) => cards.map((c) => {
      const last = c.lastElementChild.getBoundingClientRect().bottom;
      return Math.round(c.getBoundingClientRect().bottom - last);
    }));
    for (const gap of gaps) expect(gap).toBe(15); // 14px of padding and the 1px border, on every card
  });

  // The sub-groups are listed one a line, 18px, their counts on the right of the row; a row is 46px
  test('a card lists its sub-groups one a line, the count at the end of the row', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    const rows = await page.locator('.topic-card .subtag').evaluateAll((as) => as.map((a) => {
      const r = a.getBoundingClientRect();
      const c = a.querySelector('.subtag-count').getBoundingClientRect();
      return { size: getComputedStyle(a).fontSize, height: Math.round(r.height), end: Math.round(r.right - 8 - c.right) };
    }));
    expect(rows.length).toBeGreaterThan(5);
    for (const row of rows) expect(row).toEqual({ size: '18px', height: 46, end: 0 });
  });
});

test.describe('the cards on either skin', () => {
  for (const [skin, surface, title] of [['neel', 'rgb(22, 45, 74)', 'rgb(224, 167, 133)'], ['taj', 'rgb(248, 246, 240)', 'rgb(43, 86, 68)']]) {
    test(`every card has the same colours, the first one too, and every word on it reads (${skin})`, async ({ page }) => {
      await page.goto('/topics/');
      // read settled colours: the rows' colour transitions would lag the skin flip
      await page.addStyleTag({ content: '*{transition:none!important}' });
      const cards = await page.evaluate((s) => {
        document.body.dataset.skin = s;
        const of = (el, ...props) => props.map((p) => getComputedStyle(el)[p]);
        return [...document.querySelectorAll('.topic-card')].map((card) => ({
          card: of(card, 'backgroundColor', 'backgroundImage', 'borderTopColor', 'borderRadius'),
          head: of(card.querySelector('.topic-card-head'), 'borderBottomColor'),
          title: of(card.querySelector('.topic-card-title'), 'color'),
          count: of(card.querySelector('.topic-card-count'), 'color'),
          sub: of(card.querySelector('.subtag'), 'color', 'backgroundColor'),
          subCount: of(card.querySelector('.subtag-count'), 'color'),
        }));
      }, skin);
      expect(cards).toHaveLength(5);
      expect(cards[0].card.slice(0, 2)).toEqual([surface, 'none']);
      expect(cards[0].title[0], 'the topic names are --topic-title').toBe(title);
      for (const [i, card] of cards.entries()) expect(card, `card ${i + 1}`).toEqual(cards[0]);
      for (const what of ['title', 'count', 'sub', 'subCount']) {
        expect(contrast(cards[0][what][0], surface), what).toBeGreaterThan(4.5);
      }
      // a pointer on a row washes it in the accent, and its name and count take the topic's colour
      const row = page.locator('.topic-card .subtag').first();
      await row.hover();
      const [wash, name, count] = await row.evaluate((a) => [getComputedStyle(a).backgroundColor, getComputedStyle(a).color, getComputedStyle(a.querySelector('.subtag-count')).color]);
      expect([name, count]).toEqual([title, title]);
      expect(contrast(name, over(wash, surface)), 'a row under the pointer').toBeGreaterThan(4.5);
    });
  }
});

test.describe('/topics/ — topic cards', () => {
  test.beforeEach(async ({ page }) => { await page.goto('/topics/'); });

  // Only the title is a link, but its stretched ::after covers the card: the essay count and the
  // card's padding — nothing there is a link — resolve to the topic. Every card.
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

  // The sub-group rows sit above the overlay (z-index 2): a click on one opens its tag page, not
  // the topic.
  test('sub-group rows stay links of their own', async ({ page }) => {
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

// On a phone (≤600px) the cards give way to a row a topic (topics.css): its name, its count and its first
// sub-groups, a native <details> that opens to list them all under a link to the topic's page.
test.describe('/topics/ on a phone: a row a topic', () => {
  test.use({ viewport: { width: 390, height: 844 } });
  test.beforeEach(async ({ page }) => {
    await page.goto('/topics/');
    await page.addStyleTag({ content: '*,*::before,*::after{transition:none!important;animation:none!important}' });
  });

  test('the rows replace the cards, one a topic, all closed', async ({ page }) => {
    await expect(page.locator('.topic-grid')).toBeHidden();
    await expect(page.locator('.terms-divider')).toBeHidden();
    const rows = page.locator('.topic-row');
    await expect(rows).toHaveCount(5);
    await expect(page.locator('.topic-row-title')).toHaveText(['Platform Engineering', 'Security', 'FinOps', 'DevOps', 'Leadership']);
    await expect(page.locator('.topic-row-count')).toHaveText(['2 essays', '1 essay', '1 essay', '1 essay', '2 essays']);
    // the first sub-groups, named in full: one, or two joined by "and" (more: fixture-sites.spec)
    await expect(page.locator('.topic-row-peek')).toHaveText([
      'Developer Experience and Observability', 'Incident Response', 'Cost Efficiency', 'Infrastructure as Code', 'Culture and Decision Making',
    ]);
    for (const row of await page.locator('details.topic-row').all()) await expect(row).toHaveJSProperty('open', false);
    await expect(page.locator('.topic-row-link').first()).toBeHidden();
    // all five, and the page's head, on the first screen
    const bottom = await rows.last().evaluate((el) => el.getBoundingClientRect().bottom);
    expect(bottom).toBeLessThan(844);
  });

  test('a tap opens a row: the topic first, then its sub-groups with their counts', async ({ page }) => {
    const row = page.locator('details.topic-row').first();
    await row.locator('summary').click();
    await expect(row).toHaveJSProperty('open', true);
    await expect(row.locator('.topic-row-peek')).toBeHidden(); // the list names them now
    const links = row.locator('.topic-row-link');
    await expect(links).toHaveText(['All 2 essays →', 'Developer Experience 1', 'Observability 1']);
    await expect(links.first()).toHaveAttribute('href', /\/tags\/platform\/$/);
    await expect(links.nth(1)).toHaveAttribute('href', /\/tags\/developer-experience\/$/);
    // a row of the list is the cards' row: 18px, 46px tall, its wash 8px past the words either side
    const r = await links.nth(1).evaluate((a) => {
      const box = a.getBoundingClientRect();
      const title = a.closest('.topic-row').querySelector('.topic-row-title').getBoundingClientRect();
      return { size: getComputedStyle(a).fontSize, height: Math.round(box.height), past: Math.round(title.left - box.left) };
    });
    expect(r).toEqual({ size: '18px', height: 46, past: 8 });
    // the chevron turns over; another tap closes the row
    expect(await row.locator('summary svg').evaluate((s) => getComputedStyle(s).transform)).not.toBe('none');
    await row.locator('summary').click();
    await expect(row).toHaveJSProperty('open', false);
  });

  test('a row that is open stays open while another opens', async ({ page }) => {
    const rows = page.locator('details.topic-row');
    await rows.nth(0).locator('summary').click();
    await rows.nth(4).locator('summary').click();
    await expect(rows.nth(0)).toHaveJSProperty('open', true);
    await expect(rows.nth(4)).toHaveJSProperty('open', true);
  });

  for (const skin of ['neel', 'taj']) {
    test(`every word in a row reads on the page (${skin})`, async ({ page }) => {
      const pairs = await page.evaluate((s) => {
        document.body.dataset.skin = s;
        for (const d of document.querySelectorAll('details.topic-row')) d.open = true;
        const bg = getComputedStyle(document.body).backgroundColor;
        const fg = (sel) => getComputedStyle(document.querySelector(sel)).color;
        const out = ['.topic-row-title', '.topic-row-count', '.topic-row-all', '.topic-row-link:not(.topic-row-all)', '.topic-row-link-count']
          .map((sel) => [sel, fg(sel), bg]);
        document.querySelector('.topic-row-peek').closest('details').open = false;
        out.push(['.topic-row-peek', fg('.topic-row-peek'), bg]);
        return out;
      }, skin);
      for (const [sel, color, bg] of pairs) expect(contrast(color, bg), sel).toBeGreaterThan(4.5);
    });
  }
});
