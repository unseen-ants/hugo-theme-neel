const { test, expect } = require('@playwright/test');
const { screenshot } = require('./screenshot');

// The skin's motif: gutter texture on wide screens, a band above the footer
// where the gutter texture shows nothing — ≤960px (the texture is
// desktop-only), and on Neel ≤1060px. Taj's homepage always ends with the band; Neel's has none
// (its own strip of lattice is home.spec.js's).
const TAJ_HOME = `${process.env.NEEL_TAJ_HOME}/`;
const band = (page) => page.evaluate(async () => {
  const s = document.querySelector('.motif-strip');
  const cs = getComputedStyle(s);
  const footer = document.querySelector('.site-footer');
  const url = cs.backgroundImage.match(/url\("([^"]+)"\)/)[1];
  const svg = await (await fetch(url)).text();
  const tile = new DOMParser().parseFromString(svg, 'image/svg+xml');
  return {
    shown: cs.display !== 'none',
    height: s.getBoundingClientRect().height,
    stroke: tile.querySelector('[stroke]').getAttribute('stroke'),
    footerRule: getComputedStyle(footer).borderTopStyle,
    gap: Math.round(footer.getBoundingClientRect().top - s.getBoundingClientRect().bottom),
  };
});
const MEENAKARI = '#df8857'; // Neel's terracotta diamonds
const JALI = 'rgba(63,122,99,0.20)';       // Taj's jade circles

test.describe('motif band', () => {
  for (const width of [1280, 390]) {
    test(`the Taj homepage ends with the jali band, footer joined to it (${width}px)`, async ({ page }) => {
      await page.setViewportSize({ width, height: 900 });
      await page.goto(TAJ_HOME);
      expect(await band(page)).toEqual({ shown: true, height: 120, stroke: JALI, footerRule: 'none', gap: 0 });
      // …and it comes after the "Why…" colophon
      const order = await page.evaluate(() =>
        !!(document.querySelector('.neel-rationale').compareDocumentPosition(document.querySelector('.motif-strip')) & Node.DOCUMENT_POSITION_FOLLOWING));
      expect(order).toBe(true);
    });
  }

  // The lattice sits close under the colophon's pill: the band follows the closed
  // colophon's 4px, and its top fade is 28px, so the pill's foot is 32px from where the tile shows.
  for (const width of [1440, 390]) {
    test(`the lattice starts just under the colophon's pill (${width}px)`, async ({ page }) => {
      await page.setViewportSize({ width, height: 900 });
      await page.emulateMedia({ reducedMotion: 'reduce' }); // no fade, so no transform on the colophon
      await page.goto(TAJ_HOME);
      const gap = await page.evaluate(() => {
        const fade = parseFloat(getComputedStyle(document.querySelector('.motif-strip')).backgroundImage.match(/rgba\(0, 0, 0, 0\) (\d+)px/)[1]);
        return document.querySelector('.motif-strip').getBoundingClientRect().top + fade
          - document.querySelector('.neel-trigger').getBoundingClientRect().bottom;
      });
      expect(gap).toBeGreaterThanOrEqual(0);
      expect(gap).toBeLessThan(36);
      // opened, the colophon's paragraphs keep their 28px clear of the band
      await page.locator('.neel-rat').evaluate((d) => { d.open = true; });
      await expect(page.locator('.neel-rationale')).toHaveCSS('padding-bottom', '28px');
    });
  }

  // …and the colophon and band fade in as they scroll into view, where motion is welcome; with motion
  // reduced they are simply there.
  test('the colophon and the band fade in as they scroll into view, and not with motion reduced', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    const opacity = () => page.evaluate(() =>
      ['.neel-rationale', '.motif-strip'].map((s) => Number(getComputedStyle(document.querySelector(s)).opacity)));
    await page.goto(TAJ_HOME);
    expect(await opacity(), 'below the fold, both are yet to fade in').toEqual([0, 0]);
    await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
    await expect.poll(opacity).toEqual([1, 1]);
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.goto(TAJ_HOME);
    expect(await opacity()).toEqual([1, 1]);
  });

  test('other pages keep the gutter texture on wide screens, no band', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.goto('/about/');
    const b = await band(page);
    expect(b.shown).toBe(false);
    expect(b.footerRule).toBe('dashed');
    expect(await page.evaluate(() => getComputedStyle(document.body).backgroundImage)).toContain('svg');
  });

  // One motif on Neel: the gutters of the archive, a topic and a
  // generic page draw the band's inlay tile, at the essay margin's density, and none of it lands under text.
  for (const url of ['/posts/', '/tags/platform/', '/topics/', '/about/']) {
    test(`Neel's gutter on ${url} is the band's inlay tile, clear of text (1440px)`, async ({ page }) => {
      await page.setViewportSize({ width: 1440, height: 900 });
      await page.goto(url);
      const { gutter, size, tile } = await page.evaluate(() => {
        const cs = getComputedStyle(document.body);
        const layers = cs.backgroundImage.split(/,\s*(?=url|linear-gradient|none)/);
        return {
          gutter: layers.pop(),
          size: cs.backgroundSize.split(',').pop().trim(),
          tile: getComputedStyle(document.querySelector('.motif-strip')).backgroundImage,
        };
      });
      expect(gutter).toContain('diamond-inlay');
      expect(tile).toContain(gutter.match(/url\("[^"]+"\)/)[0]);
      expect(parseFloat(size)).toBeCloseTo(80 / Math.SQRT2, 3);
      const m = await motifPixels(page);
      expect(m.all).toBeGreaterThan(0);
      expect(m.underText).toBe(0);
    });
  }

  test('Neel keeps the band until its gutter texture starts, scrollbar included (1060px); Taj hands over at 961px', async ({ page }) => {
    // Neel's gutter mask is opaque out to calc(50% + 520px) of the page:
    // no meenakari until it's wider than 1040px — a 1041px viewport, or ~1057px
    // with a desktop scrollbar (the media query counts it; headless Chromium hides it).
    for (const width of [961, 1024, 1041, 1060]) {
      await page.setViewportSize({ width, height: 900 });
      await page.goto('/about/');
      expect(await band(page), `${width}px`).toEqual({ shown: true, height: 120, stroke: MEENAKARI, footerRule: 'none', gap: 0 });
    }
    await page.goto('/colophon/'); // Taj's ±382px gutters already carry the jali here
    expect((await band(page)).shown).toBe(false);
    await page.setViewportSize({ width: 1061, height: 900 });
    await page.goto('/about/');
    expect((await band(page)).shown).toBe(false);
  });

  test('on a phone every page ends with its skin\'s band: meenakari on Neel, jali on Taj', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 800 });
    await page.goto('/about/');
    expect(await band(page)).toEqual({ shown: true, height: 120, stroke: MEENAKARI, footerRule: 'none', gap: 0 });
    await page.goto('/colophon/'); // the demo's Taj page
    expect(await band(page)).toEqual({ shown: true, height: 120, stroke: JALI, footerRule: 'none', gap: 0 });
  });
});

// Motif pixels actually painted, and how many of them land inside text: the page is
// screenshotted as is and with the motif switched off, both decoded in the page's own
// canvas, and the two compared pixel by pixel within every visible text line box.
// Transitions are frozen first: a skin switched in-page fades its text colours, and a
// screenshot mid-fade differs from the next one everywhere, motif or not.
async function motifPixels(page) {
  await page.addStyleTag({ content: '*, *::before, *::after { transition: none !important; animation: none !important; }' });
  await page.evaluate(() => new Promise((ok) => requestAnimationFrame(() => requestAnimationFrame(ok))));
  const boxes = await page.evaluate(() => {
    const out = [];
    const walk = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    while (walk.nextNode()) {
      if (!walk.currentNode.textContent.trim()) continue;
      const range = document.createRange();
      range.selectNodeContents(walk.currentNode);
      for (const b of range.getClientRects()) {
        if (b.width > 0 && b.bottom > 0 && b.top < innerHeight) out.push([b.left, b.top, b.right, b.bottom]);
      }
    }
    return out;
  });
  const withMotif = (await screenshot(page)).toString('base64');
  await page.addStyleTag({ content: 'body { --motif: none !important; --gutter-motif: none !important; }' });
  const without = (await screenshot(page)).toString('base64');
  return page.evaluate(async ({ a, b, boxes }) => {
    const pixels = async (src) => {
      const img = new Image();
      img.src = `data:image/png;base64,${src}`;
      await img.decode();
      const c = Object.assign(document.createElement('canvas'), { width: img.width, height: img.height });
      const ctx = c.getContext('2d', { willReadFrequently: true });
      ctx.drawImage(img, 0, 0);
      return { w: img.width, h: img.height, d: ctx.getImageData(0, 0, img.width, img.height).data };
    };
    const [p, q] = await Promise.all([pixels(a), pixels(b)]);
    const inText = new Uint8Array(p.w * p.h);
    for (const [l, t, r, bt] of boxes) {
      for (let y = Math.max(0, Math.floor(t)); y < Math.min(p.h, Math.ceil(bt)); y++) {
        for (let x = Math.max(0, Math.floor(l)); x < Math.min(p.w, Math.ceil(r)); x++) inText[y * p.w + x] = 1;
      }
    }
    let all = 0, underText = 0;
    for (let i = 0; i < p.w * p.h; i++) {
      const o = i * 4;
      const diff = Math.abs(p.d[o] - q.d[o]) + Math.abs(p.d[o + 1] - q.d[o + 1]) + Math.abs(p.d[o + 2] - q.d[o + 2]);
      if (diff > 6) { all++; if (inText[i]) underText++; }
    }
    return { all, underText };
  }, { a: withMotif, b: without, boxes });
}

test('Neel\'s inlay tile keeps to the skin\'s warm palette: no teal', async ({ page }) => {
  // The tile brought two teals into Neel (#4dd1bd on the facets, #57b7af round the centre). They are Neel's own
  // cream (--text-2, #d2c6ae) and terracotta (--accent, #c8714a) now, and every colour in the tile is warm: its
  // red at least its blue, which a teal or any cool hue fails.
  await page.goto('/about/');
  const colours = await page.evaluate(async () => {
    const url = getComputedStyle(document.querySelector('.motif-strip')).backgroundImage.match(/url\("([^"]+)"\)/)[1];
    return [...new Set((await (await fetch(url)).text()).match(/#[0-9a-f]{6}/gi))];
  });
  expect(colours).toEqual(expect.arrayContaining(['#d2c6ae', '#c8714a']));
  for (const hex of colours) {
    const [r, , b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
    expect(r, `${hex} is warm`).toBeGreaterThanOrEqual(b);
  }
});

test.describe('Neel essay inlay', () => {
  for (const width of [1061, 1440]) {
    // The band takes the margin's treatment, the tile at the same 80/√2px under
    // the same indigo wash (the margin's outer 46%), so the two read as one.
    test(`the margin and the footer band draw the tile alike, clear of text (${width}px)`, async ({ page }) => {
      await page.setViewportSize({ width, height: 900 });
      await page.goto('/posts/split-your-state-by-blast-radius/');
      const [margin, footer] = await page.evaluate(() =>
        [document.body, document.querySelector('.motif-strip')].map((el) => {
          const cs = getComputedStyle(el);
          return { size: parseFloat(cs.backgroundSize.split(',').pop()), image: cs.backgroundImage };
        }));
      expect(margin.size).toBeCloseTo(80 / Math.SQRT2, 3);
      expect(footer.size).toBeCloseTo(margin.size, 3);
      expect(footer.image).toContain('rgba(13, 30, 53, 0.46)');
      expect(margin.image).toContain('rgba(13, 30, 53, 0.46)');
      const m = await motifPixels(page);
      expect(m.all).toBeGreaterThan(0);
      expect(m.underText).toBe(0);
    });
  }

  // The dashed rule above the previous/next cards ran to the page's right padding, across the
  // inlay (to x=1360 at 1440px, where the inlay starts at 1264). The inlay is the rightmost --inlay-width
  // of the page, clamp(64px, 100% - 1160px, 176px); the rule must end before it.
  for (const width of [1061, 1300, 1440, 1600]) {
    test(`the rule above the previous/next cards stops short of the inlay (${width}px)`, async ({ page }) => {
      await page.setViewportSize({ width, height: 900 });
      await page.goto('/posts/split-your-state-by-blast-radius/');
      const { ruleRight, cardsRight, inlayLeft, style } = await page.evaluate(() => {
        const footer = document.querySelector('.article-footer');
        const vw = document.documentElement.clientWidth;
        return {
          ruleRight: footer.getBoundingClientRect().right,
          cardsRight: document.querySelector('.post-nav').getBoundingClientRect().right,
          inlayLeft: vw - Math.min(176, Math.max(64, vw - 1160)),
          style: getComputedStyle(footer).borderTopStyle,
        };
      });
      expect(style).toBe('dashed');
      expect(ruleRight, 'the rule ends with the cards').toBeCloseTo(cardsRight, 0);
      expect(ruleRight, 'the rule ends left of the inlay').toBeLessThan(inlayLeft);
    });
  }
});

// Right to left, the essay's grid is mirrored (its text runs to the page's right-hand 80px) while
// the inlay stayed down the right edge, under 96px of text at 1440px. It goes down the left edge there, and the rule
// above the previous/next cards keeps clear of the contents column on the left. The theme sets <html dir> from the
// language's direction; the test sets it on the demo's essay.
test.describe('Neel essay inlay, right to left', () => {
  for (const width of [1061, 1440]) {
    test(`the inlay goes down the left edge, clear of text (${width}px)`, async ({ page }) => {
      await page.setViewportSize({ width, height: 900 });
      await page.goto('/posts/split-your-state-by-blast-radius/');
      await page.evaluate(() => { document.documentElement.dir = 'rtl'; });
      const r = await page.evaluate(() => {
        const footer = document.querySelector('.article-footer').getBoundingClientRect();
        const cards = document.querySelector('.post-nav').getBoundingClientRect();
        return {
          position: getComputedStyle(document.body).backgroundPosition.split(',').pop().trim(),
          ruleLeft: footer.left, cardsLeft: cards.left,
          inlayRight: Math.min(176, Math.max(64, document.documentElement.clientWidth - 1160)),
        };
      });
      expect(r.position, 'the tile from the left edge').toBe('0px 24px');
      expect(r.ruleLeft, 'the rule ends with the cards').toBeCloseTo(r.cardsLeft, 0);
      expect(r.ruleLeft, 'the rule ends right of the inlay').toBeGreaterThan(r.inlayRight);
      const m = await motifPixels(page);
      expect(m.all).toBeGreaterThan(0);
      expect(m.underText).toBe(0);
    });
  }
});

test.describe('Taj jali frames the layout it is on', () => {
  // Taj's journal is a narrow page (a 764px clear column); a site can put any
  // layout on Taj, and the wide ones fill .page — the jali must keep to their margins.
  const WIDE = { essay: '/posts/split-your-state-by-blast-radius/', archive: '/posts/', topics: '/topics/' };
  for (const [name, path] of Object.entries(WIDE)) {
    for (const width of [1280, 1920]) {
      test(`a wide layout on Taj (${name}, ${width}px) shows a jali frame, none of it under text`, async ({ page }) => {
        await page.setViewportSize({ width, height: 900 });
        await page.goto(path);
        await page.evaluate(() => { document.body.dataset.skin = 'taj'; window.scrollTo(0, 250); });
        const m = await motifPixels(page);
        expect(m.underText).toBe(0);
        expect(m.all).toBeGreaterThan(10000); // the frame is still there
      });
    }
    // Below 961px the texture is desktop-only (the band above the
    // footer carries it), and --page-x is 24px there (16px at ≤600): the frame would be a
    // jali strip down each screen edge, so there is none at all.
    for (const width of [768, 390]) {
      test(`a wide layout on Taj (${name}, ${width}px) shows no jali at all`, async ({ page }) => {
        await page.setViewportSize({ width, height: 900 });
        await page.goto(path);
        // the band is that jali, and on a short page it can be in view
        await page.addStyleTag({ content: '.motif-strip { display: none !important; }' });
        await page.evaluate(() => { document.body.dataset.skin = 'taj'; window.scrollTo(0, 250); });
        const m = await motifPixels(page);
        expect(m.all).toBe(0);
      });
    }
  }

  test('a narrow page on Taj (the journal, 1280px) keeps its wide jali gutters, none under text', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.goto('/not-just-work/');
    await page.evaluate(() => window.scrollTo(0, 250));
    const m = await motifPixels(page);
    expect(m.underText).toBe(0);
    expect(m.all).toBeGreaterThan(40000);
  });

  test('…and below 961px too: the phone rule\'s 50% frame does not reach it (:has() outranks it)', async ({ page }) => {
    await page.setViewportSize({ width: 900, height: 900 });
    await page.goto('/not-just-work/');
    await page.addStyleTag({ content: '.motif-strip { display: none !important; }' }); // the band is that jali too
    await page.evaluate(() => window.scrollTo(0, 250));
    const m = await motifPixels(page);
    expect(m.underText).toBe(0);
    expect(m.all).toBeGreaterThan(10000); // 68px of gutter either side
  });
});
