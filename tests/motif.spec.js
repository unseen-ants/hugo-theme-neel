const { test, expect } = require('@playwright/test');
const { screenshot } = require('./screenshot');

// The skin's motif: gutter texture on wide screens, a band above the footer
// where the gutter texture shows nothing — ≤960px (the texture is
// desktop-only), and on Neel ≤1060px. The homepage always ends with the band.
const band = (page) => page.evaluate(() => {
  const s = document.querySelector('.motif-strip');
  const cs = getComputedStyle(s);
  const footer = document.querySelector('.site-footer');
  return {
    shown: cs.display !== 'none',
    height: s.getBoundingClientRect().height,
    stroke: (cs.backgroundImage.match(/stroke='([^']+)'/) || [])[1],
    footerRule: getComputedStyle(footer).borderTopStyle,
    gap: Math.round(footer.getBoundingClientRect().top - s.getBoundingClientRect().bottom),
  };
});
const MEENAKARI = 'rgba(200,113,74,0.22)'; // Neel's terracotta diamonds
const JALI = 'rgba(63,122,99,0.20)';       // Taj's jade circles

test.describe('motif band', () => {
  for (const width of [1280, 390]) {
    test(`the homepage ends with the meenakari band, footer joined to it (${width}px)`, async ({ page }) => {
      await page.setViewportSize({ width, height: 900 });
      await page.goto('/');
      expect(await band(page)).toEqual({ shown: true, height: 120, stroke: MEENAKARI, footerRule: 'none', gap: 0 });
      // …and it comes after the "Why…" colophon
      const order = await page.evaluate(() =>
        !!(document.querySelector('.neel-rationale').compareDocumentPosition(document.querySelector('.motif-strip')) & Node.DOCUMENT_POSITION_FOLLOWING));
      expect(order).toBe(true);
    });
  }

  test('other pages keep the gutter texture on wide screens, no band', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.goto('/about/');
    const b = await band(page);
    expect(b.shown).toBe(false);
    expect(b.footerRule).toBe('dashed');
    expect(await page.evaluate(() => getComputedStyle(document.body).backgroundImage)).toContain('svg');
  });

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
