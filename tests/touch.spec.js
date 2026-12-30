const { test, expect } = require('@playwright/test');

// Touch targets ("hit targets ≥ 44px").
// assets/css/touch.css, under `@media (any-pointer: coarse)` — any device with a touchscreen, a touch laptop
// included — gives every STANDALONE control a tap area of at least 44×44px — an invisible ::before centred
// on it — and moves nothing: the layout and a mouse-only device see no change. A
// Playwright context with `hasTouch` is `any-pointer: coarse` (each describe asserts it; `page.emulateMedia`
// can't set a pointer query, so "the media query" below pins it), and every check here is a HIT TEST, so it
// sees what a finger would: not the CSS, but what the page answers to a tap.
//
// probeControls() takes every visible link, button, summary and slider, scrolls it to the middle of the
// screen and asks the browser what lies at a handful of points:
//   · its own box (the centre and the four edge midpoints, inset 2px) must be answered by the control
//     itself — nothing may cover it, a neighbour's tap area least of all;
//   · its size: 21px above and below its centre, and 21px either side when it is narrower than 44px, must
//     be in its tap area. "In" means elementsFromPoint, not the topmost: where two neighbours' areas meet in
//     a gap the later one in the page is on top and takes the strip, but both reach it;
//   · a packed row's cap (CAPPED, the numbers in touch.css) is both ways: just inside it is the control's,
//     just past it is not;
//   · the breadcrumb's links (DOWN_ONLY) grow downward only, so a wrapped breadcrumb's second line never
//     reaches up over "Home": their area is 44px from their own top — 42px below the top is in it, 2px above
//     the top is not — instead of the centred ±21px.
// A control the lists below don't name is held to the 44px: a new button with no place in touch.css, or in
// the exemptions, fails the sweep. (A link that wraps across lines is not one rectangle, so the probe can't
// take it as one: the exampleSite has none, and the byline tests below take a wrapped byline line by line.)
//
// Around the sweeps: the menu and the TOC box once opened (their rows are exempt for being 44px already, so
// that is asserted), clicks at the edge of the burger's and the colophon's tap areas (a hit test says what the
// page would answer; a click says what the browser does with it), a wrapped row of tag pills, a wrapped
// byline and a wrapped breadcrumb (the packed rows, where an area that grew to 44px would sit on a
// neighbour), "nothing moves" (the layout of a touch screen and of the same screen without touch are the
// same), and a mouse that sees none of it. The production build's minified CSS is held to the same in
// fixture-sites.spec.js.

const SHOWCASE = '/posts/the-error-message-is-the-interface/'; // tags, byline, `listen:` audio, TOC, prev/next
const COST = '/posts/cost-per-order-not-cost-per-month/'; // in the Field Notes series: "In this series", byline, TOC
const TWO_AUTHORS = '/posts/rehearse-the-key-rotation/'; // a byline of two authors, in the Field Notes series
const IAC = '/posts/split-your-state-by-blast-radius/'; // a code block, and its copy button

const TAJ_HOME = `${process.env.NEEL_TAJ_HOME}/`; // the demo with its homepage on the Taj skin, a design of its own

const PHONE = { width: 390, height: 844 };
const TABLET = { width: 1024, height: 768 }; // ≥769px the nav is the links row, not the burger; ≥961px the essay's TOC is the sidebar

const CONTROLS = 'a[href], button, summary, [role=slider], .neel-trigger'; // the colophon's pill stands in for its <summary>
// Not given an area of their own (touch.css says why): they are asked only that nothing covers them.
const IN_A_CARD = [
  '.essay-title', '.elist-title', '.elist-title-sm', '.mobile-lead-title', '.mobile-div-read', '.home-tile-title a', '.topic-card-title', // stretched-card links
  '.essay-tag', '.essay-read', '.elist-tags .elist-tag', '.elist-read', '.subtag', // inside a card: the card is the target
].join(', ');
const ALREADY_44 = ['.nav-mobile-menu a', '.mobile-viewall', '.hero-cta-primary', '.post-nav-link', '.author-card', '.toc-mobile-summary', '.toc-mobile-nav a', '.topic-row-head', '.topic-row-link'].join(', '); // asserted ≥ 44px
const IN_TEXT = ['.prose a', '.home-source a', '.list-desc a', '.term-desc a', '.njw-entry-note a'].join(', '); // inline links in running text: not probed at all
// Packed rows [selector, total growth across, total growth down] — null: the usual 44px. touch.css's caps.
// (A byline of several authors takes its line box, 16px for a 13px link, and no more across.)
const CAPPED = [['.article-tags .tag-pill', 6, 6], ['.sidebar-filter', 3, 3], ['#TableOfContents a', null, 2], ['.ap-download', 16, null], ['a.article-byline-link:not(:only-of-type)', 0, 3]];
// Controls whose area keeps its 44px but grows downward only, from their own top (touch.css: the breadcrumb wraps at ≤600).
const DOWN_ONLY = '.article-breadcrumb a';

// <main> slides up over 0.25s (chrome.css's pageIn) and the burger's bars turn over 0.2s: stop them, and wait
// for the fonts, so that every rect read afterwards is the settled one (a rect read mid-flight is off by a fraction)
async function still(page) {
  await page.addStyleTag({ content: '*,*::before,*::after{transition:none!important;animation:none!important}' });
  await page.evaluate(async () => {
    await document.fonts.ready;
    await Promise.all(document.getAnimations().map((a) => a.finished.catch(() => {})));
  });
}

/**
 * Probe the page's controls. `only` limits it to the controls matching a selector; `track` lists selectors
 * to count among the controls probed (so a renamed class can't leave a sweep probing nothing).
 * Resolves { failures: ["tag.class 'text' w×h: what went wrong", …], seen: { selector: count }, probed }.
 */
async function probeControls(page, { only = null, track = [] } = {}) {
  await still(page);
  return page.evaluate(({ only, track, CONTROLS, IN_A_CARD, ALREADY_44, IN_TEXT, CAPPED, DOWN_ONLY }) => {
    const name = (e) => `${e.tagName.toLowerCase()}${typeof e.className === 'string' && e.className.trim() ? '.' + e.className.trim().replace(/\s+/g, '.') : ''}`;
    const controls = [...document.querySelectorAll(CONTROLS)].filter((el) => {
      if (only && !el.matches(only)) return false;
      if (el.matches(IN_TEXT)) return false;
      if (!el.getClientRects().length) return false; // display: none, here or above
      const cs = getComputedStyle(el);
      if (cs.visibility === 'hidden' || cs.pointerEvents === 'none') return false;
      const closed = el.closest('details:not([open])'); // a closed <details> shows only its summary
      return !closed || !!closed.querySelector(':scope > summary')?.contains(el);
    });

    const failures = [];
    for (const el of controls) {
      el.scrollIntoView({ block: 'center', inline: 'center', behavior: 'instant' });
      const r = el.getBoundingClientRect();
      const cx = r.left + r.width / 2;
      const cy = r.top + r.height / 2;
      const mine = (t) => t === el || el.contains(t);
      const topmost = (x, y) => document.elementFromPoint(x, y); // what a tap lands on
      const reaches = (x, y) => document.elementsFromPoint(x, y).some(mine); // what has the point in its area
      const bad = [];

      // its own box: nothing covers it
      const inset = Math.min(2, r.width / 4, r.height / 4);
      for (const [where, x, y] of [['centre', cx, cy], ['top', cx, r.top + inset], ['bottom', cx, r.bottom - inset], ['left', r.left + inset, cy], ['right', r.right - inset, cy]]) {
        const t = topmost(x, y);
        if (!mine(t)) bad.push(`its ${where} is covered by ${t ? name(t) : 'nothing (off-screen)'}`);
      }

      if (el.matches(ALREADY_44)) {
        if (r.width < 43.99 || r.height < 43.99) bad.push('is exempt for being 44px, but is smaller');
      } else if (!el.matches(IN_A_CARD)) {
        const cap = CAPPED.find(([sel]) => el.matches(sel));
        for (const [axis, size, growth, ends] of [
          ['tall', r.height, cap ? cap[2] : null, (d) => [['above', cx, cy - d], ['below', cx, cy + d]]],
          ['wide', r.width, cap ? cap[1] : null, (d) => [['left', cx - d, cy], ['right', cx + d, cy]]],
        ]) {
          if (axis === 'tall' && el.matches(DOWN_ONLY)) {
            // 44px from its own top: 42px down is in the area, and 2px up (past what a hit test's fat point
            // adds) is not — it never reaches up over what lies above it
            if (!reaches(cx, r.top + 42)) bad.push('its tap area stops short of 42px below its top');
            if (reaches(cx, r.top - 2)) bad.push('its tap area reaches up over what lies above it');
            continue;
          }
          if (growth !== null) {
            // a packed row: its area ends where touch.css says. A hit test is up to 1px fat (the point is a 1×1
            // rect, so the area reads a little larger towards the top and left), so the probe sits 0.5px inside
            // the cap, or 1.5px past it
            for (const [side, x, y] of ends(size / 2 + growth / 2 - 0.5)) if (!reaches(x, y)) bad.push(`its tap area stops short of ${growth / 2}px ${side} (a cap of ${growth}px ${axis === 'tall' ? 'down' : 'across'})`);
            for (const [side, x, y] of ends(size / 2 + growth / 2 + 1.5)) if (reaches(x, y)) bad.push(`its tap area runs past its ${growth}px cap ${side}`);
          } else if (size < 44) {
            for (const [side, x, y] of ends(21)) if (!reaches(x, y)) bad.push(`nothing of it answers 21px ${side} its centre (${axis === 'tall' ? 'height' : 'width'} ${size.toFixed(1)}px)`);
          }
        }
      }
      if (bad.length) failures.push(`${name(el)} '${el.textContent.trim().replace(/\s+/g, ' ').slice(0, 24)}' ${r.width.toFixed(1)}×${r.height.toFixed(1)}: ${bad.join('; ')}`);
    }
    return { failures, probed: controls.length, seen: Object.fromEntries(track.map((sel) => [sel, controls.filter((el) => el.matches(sel)).length])) };
  }, { only, track, CONTROLS, IN_A_CARD, ALREADY_44, IN_TEXT, CAPPED, DOWN_ONLY });
}

/**
 * The page's layout as text, for "nothing moves": every control's box with the page scrolled to its top,
 * every scroll container's scrollable size against its own, and the document's. Resolves { boxes, scrollers }
 * (arrays of lines, in document order) — compared line by line, so a failure names what moved.
 */
async function layoutOf(page) {
  await still(page);
  return page.evaluate((CONTROLS) => {
    // (a TOC row's `active` is the scroll-spy's, and it follows the scroll: not part of what a control is)
    const name = (e) => `${e.tagName.toLowerCase()}${typeof e.className === 'string' ? e.className.split(/\s+/).filter((c) => c && c !== 'active').map((c) => '.' + c).join('') : ''}`;
    scrollTo(0, 0); // (a click may have scrolled one page and not the other: the sticky header's place depends on it)
    const boxes = [...document.querySelectorAll(CONTROLS)].filter((el) => el.getClientRects().length).map((el) => {
      const r = el.getBoundingClientRect();
      return `${name(el)} '${el.textContent.trim().replace(/\s+/g, ' ').slice(0, 24)}' at ${r.left.toFixed(2)},${r.top.toFixed(2)}, ${r.width.toFixed(2)}×${r.height.toFixed(2)}`;
    });
    const scrollers = [`document ${document.documentElement.scrollWidth}×${document.documentElement.scrollHeight}`];
    for (const el of document.querySelectorAll('*')) {
      const cs = getComputedStyle(el);
      if (/auto|scroll|hidden|clip/.test(cs.overflowX + cs.overflowY)) scrollers.push(`${name(el)} scrolls ${el.scrollWidth}×${el.scrollHeight} in ${el.clientWidth}×${el.clientHeight}`);
    }
    return { boxes, scrollers };
  }, CONTROLS);
}

const coarse = (page) => page.evaluate(() => matchMedia('(any-pointer: coarse)').matches);
const openPlayer = async (page) => {
  await page.locator('#ap-cta').click();
  await expect(page.locator('#ap-player')).toBeVisible();
  await page.evaluate(() => document.getElementById('ap-audio').pause()); // the clock ticking in .ap-cur moves nothing, but stay still
};
/** The centre of the first element matching `sel`, once it is scrolled to the middle of the screen: [x, y]. */
async function centreOf(page, sel) {
  await page.locator(sel).first().evaluate((el) => el.scrollIntoView({ block: 'center', inline: 'center', behavior: 'instant' }));
  await still(page);
  const b = await page.locator(sel).first().boundingBox();
  return [b.x + b.width / 2, b.y + b.height / 2];
}

// Every route's sweep names the controls it must find, so a renamed class can't leave it vacuous.
const CHROME = ['.nav-editorial-brand', '.nav-icon--linkedin', '.footer-links a'];
const HOME = CHROME.slice(0, 2); // no footer on the Neel homepage
const PHONE_ROUTES = [
  { url: '/', track: [...HOME, '.nav-icon--search', '.nav-burger', '.home-tile-title a', '.home-topics-list a', '.home-contact a'] },
  { url: TAJ_HOME, name: '(the Taj homepage)', track: [...CHROME, '.nav-burger', '.hero-cta-text', '.hero-cta-primary', '.mobile-topic-pill', '.masthead-link', '.mobile-lead-title', '.mobile-viewall', '.neel-trigger'] },
  { url: '/posts/', track: [...CHROME, '.nav-burger', '.sidebar-filter', '.essay-title', '.essay-tag', '.essay-read'] },
  { url: '/tags/platform/', track: [...CHROME, '.nav-burger', '.sidebar-filter', '.term-back'] },
  { url: '/tags/', track: [...CHROME, '.nav-burger', '.tag-index-link', '.term-back'] },
  { url: '/topics/', track: [...CHROME, '.nav-burger', '.topic-row-head'] },
  { url: '/series/', track: [...CHROME, '.nav-burger', '.tag-index-link', '.term-back'] },
  { url: '/series/field-notes/', track: [...CHROME, '.nav-burger', '.term-back'] },
  { url: '/authors/', track: [...CHROME, '.nav-burger', '.author-card', '.term-back'] },
  { url: '/authors/mira-castellan/', track: [...CHROME, '.nav-burger', '.author-social a', '.term-back'] },
  { url: SHOWCASE, name: 'with the Listen button', track: [...CHROME, '.nav-burger', '.article-breadcrumb a', '.article-tags .tag-pill', 'a.article-byline-link', '.ap-cta', '.toc-mobile-summary', '.post-nav-link'] },
  { url: SHOWCASE, name: 'with the player open', setup: openPlayer, track: [...CHROME, '.nav-burger', '.ap-play', '.ap-bar-wrap', '.ap-speed', '.ap-download'] },
  { url: COST, track: [...CHROME, '.nav-burger', '.article-breadcrumb a', '.article-tags .tag-pill', 'a.article-byline-link', '.series-nav-name', 'a.series-nav-title', '.post-nav-link'] },
  { url: TWO_AUTHORS, name: '(two authors)', track: [...CHROME, '.nav-burger', 'a.article-byline-link:not(:only-of-type)', '.series-nav-name'] },
  { url: IAC, name: '(a code block)', track: [...CHROME, '.nav-burger', '.code-copy'] },
  { url: '/colophon/', name: '(Taj: code blocks and callouts)', track: [...CHROME, '.nav-burger', '.code-copy'] },
  { url: '/about/', track: [...CHROME, '.nav-burger'] },
  { url: '/now/', track: [...CHROME, '.nav-burger'] },
  { url: '/not-just-work/', track: [...CHROME, '.nav-burger'] },
  { url: '/404.html', track: [...CHROME, '.nav-burger', '.btn-ghost', '.btn-text', '.error-suggest-link'] },
];
// …and on a tablet: the links row, the desktop homepage list, the sidebar's TOC and TOPICS column
const TABLET_ROUTES = [
  { url: '/', track: [...HOME, '.nav-icon--email', '.nav-editorial-links a', '.home-tile-title a', '.home-topics-list a', '.home-contact a'] },
  { url: TAJ_HOME, name: '(the Taj homepage)', track: [...CHROME, '.nav-icon--email', '.nav-editorial-links a', '.hero-cta-text', '.hero-cta-primary', '.masthead-link', '.masthead-find a', '.section-head-link', '.topic-pill', '.elist-title', '.elist-tags .elist-tag', '.neel-trigger'] },
  { url: '/posts/', track: [...CHROME, '.nav-editorial-links a', '.sidebar-filter', '.essay-title', '.essay-tag'] },
  { url: '/tags/platform/', track: [...CHROME, '.nav-editorial-links a', '.sidebar-filter', '.term-back'] },
  { url: '/tags/', track: [...CHROME, '.nav-editorial-links a', '.tag-index-link', '.term-back'] },
  { url: '/topics/', track: [...CHROME, '.nav-editorial-links a', '.topic-card-title', '.subtag'] },
  { url: '/authors/mira-castellan/', track: [...CHROME, '.nav-editorial-links a', '.author-social a', '.term-back'] },
  { url: SHOWCASE, name: 'with the Listen button', track: [...CHROME, '.nav-editorial-links a', '.nav-icon--email', '#TableOfContents a', '.article-breadcrumb a', '.article-tags .tag-pill', 'a.article-byline-link', '.ap-cta', '.post-nav-link'] },
  { url: SHOWCASE, name: 'with the player open', setup: openPlayer, track: [...CHROME, '.ap-play', '.ap-bar-wrap', '.ap-speed', '.ap-download'] },
  { url: COST, track: [...CHROME, '.nav-editorial-links a', '#TableOfContents a', '.series-nav-name', 'a.series-nav-title'] },
  { url: TWO_AUTHORS, name: '(two authors)', track: [...CHROME, '.nav-editorial-links a', 'a.article-byline-link:not(:only-of-type)', '#TableOfContents a'] },
  { url: IAC, name: '(a code block)', track: [...CHROME, '.nav-editorial-links a', '.code-copy', '#TableOfContents a'] },
  { url: '/not-just-work/', track: [...CHROME, '.nav-editorial-links a'] },
  { url: '/404.html', track: [...CHROME, '.nav-editorial-links a', '.btn-ghost', '.btn-text', '.error-suggest-link'] },
];

async function sweep(page, { url, setup, track }) {
  await page.goto(url);
  if (setup) await setup(page);
  const res = await probeControls(page, { track });
  test.info().annotations.push({ type: 'controls probed', description: String(res.probed) }); // in the HTML report: what each route's sweep covered
  expect(res.failures, `${url}: ${res.probed} controls probed`).toEqual([]);
  for (const sel of track) expect(res.seen[sel], `${sel} was among the controls probed on ${url}`).toBeGreaterThan(0);
}
const sweepTitle = ({ url, name }) => `${url.replace(TAJ_HOME, '/')} ${name || ''}: every control answers a 44px tap and covers no other`.replace(' :', ':');

test.describe('touch targets — a phone (390px)', () => {
  test.use({ viewport: PHONE, hasTouch: true, isMobile: true });
  // the guard that keeps the suite honest: were this context not coarse, every probe below would be probing nothing
  test.beforeEach(async ({ page }) => { expect(await coarse(page), 'a hasTouch context is (any-pointer: coarse)').toBe(true); });

  // Every control on every page: its own box is clear, and it answers a tap 21px off its centre (or its cap).
  for (const route of PHONE_ROUTES) {
    test(sweepTitle(route), async ({ page }) => {
      await sweep(page, route);
    });
  }

  // The menu's rows and the burger that opens it. The rows are 44px already, so touch.css leaves them be —
  // which makes their height the thing to assert (the sweeps above never see them: the menu starts closed).
  test('the opened menu: each row is a 44px tap, and the burger still answers 21px off its centre', async ({ page }) => {
    await page.goto('/');
    await page.locator('.nav-burger').tap();
    await expect(page.locator('.nav-mobile-menu')).toBeVisible();
    const rows = await page.locator('.nav-mobile-menu a').count();
    const res = await probeControls(page, { only: '.nav-burger, .nav-mobile-menu a', track: ['.nav-burger', '.nav-mobile-menu a'] });
    expect(res.failures).toEqual([]);
    expect(res.seen['.nav-mobile-menu a'], 'every row of the menu was probed').toBe(rows);
    expect(rows, 'the menu lists the nav links').toBeGreaterThan(2);
    expect(res.seen['.nav-burger']).toBe(1);
  });

  // The TOC box's summary and rows are exempt for the same reason, and closed they are mostly out of
  // sight: open it, and ask. (Reduced motion makes the open instant: single.css animates it otherwise.)
  test.describe('the TOC box', () => {
    test.use({ contextOptions: { reducedMotion: 'reduce' } });
    test('opened: its summary and each row are 44px taps, and nothing covers them', async ({ page }) => {
      await page.goto(SHOWCASE);
      await page.locator('.toc-mobile-summary').tap();
      await expect(page.locator('.toc-mobile')).toHaveJSProperty('open', true);
      const rows = await page.locator('.toc-mobile-nav a').count();
      const res = await probeControls(page, { only: '.toc-mobile-summary, .toc-mobile-nav a', track: ['.toc-mobile-summary', '.toc-mobile-nav a'] });
      expect(res.failures).toEqual([]);
      expect(res.seen['.toc-mobile-nav a'], 'every row of the box was probed').toBe(rows);
      expect(rows, 'the essay has a TOC').toBeGreaterThan(1);
    });
  });

  // The Topics page's rows, every one opened: each row and each link in it is 44px already (touch.css leaves
  // them be), and nothing covers them. (Reduced motion makes the open instant: topics.css animates it otherwise.)
  test.describe('the Topics rows', () => {
    test.use({ contextOptions: { reducedMotion: 'reduce' } });
    test('opened: each row and each link in it is a 44px tap, and nothing covers them', async ({ page }) => {
      await page.goto('/topics/');
      for (const summary of await page.locator('.topic-row-head').all()) await summary.tap();
      const links = await page.locator('.topic-row-link').count();
      const res = await probeControls(page, { only: '.topic-row-head, .topic-row-link', track: ['.topic-row-head', '.topic-row-link'] });
      expect(res.failures).toEqual([]);
      expect(res.seen['.topic-row-link'], 'every link of every row was probed').toBe(links);
      expect(links, 'a link to each topic and one to each of its sub-groups').toBe(12);
    });
  });

  // A hit test says what the page answers; a click at the point says what the browser does with it. (Not a
  // touch: Chromium's touch adjustment snaps a tap to a clickable within ~9px — measured here, a finger 28px
  // off the burger still opens the menu with touch.css switched off, and 31px with it on — so a tap can't
  // tell the area from the adjustment. A click lands where it is aimed.) The burger is 38px, so 21px off its
  // centre is 2px past its box, on each side in turn: each click toggles the menu.
  test('a click 21px off the burger toggles the menu, on every side', async ({ page }) => {
    await page.goto('/');
    await still(page);
    const burger = page.locator('.nav-burger');
    const box = await burger.boundingBox();
    expect([box.width, box.height], 'the burger is still 38×38').toEqual([38, 38]);
    const [cx, cy] = [box.x + box.width / 2, box.y + box.height / 2];
    let open = false;
    for (const [side, dx, dy] of [['below', 0, 21], ['above', 0, -21], ['left of', -21, 0], ['right of', 21, 0]]) {
      await page.mouse.click(cx + dx, cy + dy);
      open = !open;
      await expect(burger, `a click ${side} the burger`).toHaveAttribute('aria-expanded', String(open));
      if (open) await expect(page.locator('.nav-mobile-menu'), `a click ${side} the burger`).toBeVisible();
      else await expect(page.locator('.nav-mobile-menu'), `a click ${side} the burger`).toBeHidden();
    }
  });

  // .neel-trigger, the colophon's pill, stands in for its <summary> (touch.css): a click on the pill's area,
  // which reaches 9px past the pill and well past the 27px summary, bubbles up and toggles it.
  test('a click 21px above or below the colophon pill toggles the colophon', async ({ page }) => {
    await page.goto(TAJ_HOME);
    const [cx, cy] = await centreOf(page, '.neel-trigger');
    const colophon = page.locator('.neel-rat');
    await expect(colophon).toHaveJSProperty('open', false);
    await page.mouse.click(cx, cy - 21);
    await expect(colophon, 'a click above the pill').toHaveJSProperty('open', true);
    await page.mouse.click(cx, cy + 21);
    await expect(colophon, 'a click below the pill').toHaveJSProperty('open', false);
  });

  // The packed rows are the part that can go wrong: tag pills are 6px apart, so an area that grew to 44px
  // would sit on the next row's pills. One row never shows it (two pills side by side stay clear), so wrap
  // the row — ten pills, three rows at 390px — and ask each pill for its own box again.
  test('a wrapped row of tag pills: each keeps its own box, and each grows only into its gaps', async ({ page }) => {
    await page.goto(SHOWCASE);
    await page.evaluate(() => {
      const row = document.querySelector('.article-tags');
      const first = row.querySelector('.tag-pill');
      for (let i = 0; i < 8; i++) row.append(first.cloneNode(true));
    });
    await still(page);
    const rows = await page.evaluate(() => new Set([...document.querySelectorAll('.article-tags .tag-pill')].map((p) => Math.round(p.getBoundingClientRect().top))).size);
    expect(rows, 'the ten pills wrap into several rows').toBeGreaterThanOrEqual(3);
    const res = await probeControls(page, { only: '.article-tags .tag-pill', track: ['.article-tags .tag-pill'] });
    expect(res.failures).toEqual([]);
    expect(res.seen['.article-tags .tag-pill'], 'every pill was probed').toBe(10);
  });

  // …and so is a byline of several authors. It is one sentence of links, 13px tall and 16px apart when it
  // wraps, so a 44px area on each would put every later author over an earlier one: a tap on the second
  // name opened another author's page. Names narrower than 16px (initials) sit a comma apart, 14px, and a
  // 44px-wide area on each would do the same along the line. Each link takes its own line box instead, and
  // every line of every link — a long name may break across two — must answer for itself.
  const bylineOf = async (page, names) => {
    await page.goto(SHOWCASE);
    await page.evaluate((names) => {
      const byline = document.querySelector('.article-byline');
      byline.innerHTML = 'By ' + names.map((n, i) => `<a href="/authors/${i}/" class="article-byline-link" rel="author">${n}</a>`).join(', ');
      byline.scrollIntoView({ block: 'center', behavior: 'instant' });
    }, names);
    await still(page);
    return page.evaluate(() => {
      const bad = [];
      const lines = new Set();
      for (const a of document.querySelectorAll('a.article-byline-link')) {
        for (const r of a.getClientRects()) {
          lines.add(Math.round(r.top));
          for (const [where, x, y] of [['centre', r.left + r.width / 2, r.top + r.height / 2], ['left', r.left + 2, r.top + r.height / 2], ['right', r.right - 2, r.top + r.height / 2], ['top', r.left + r.width / 2, r.top + 2], ['bottom', r.left + r.width / 2, r.bottom - 2]]) {
            const t = document.elementFromPoint(x, y);
            if (t !== a) bad.push(`'${a.textContent.slice(0, 12)}' line at ${Math.round(r.top)}: its ${where} is ${t ? t.tagName.toLowerCase() + " '" + t.textContent.slice(0, 12) + "'" : 'off-screen'}`);
          }
        }
      }
      return { bad, lines: lines.size, links: document.querySelectorAll('a.article-byline-link').length };
    });
  };
  test('a byline of several authors that wraps: every line of every name is its own link', async ({ page }) => {
    const res = await bylineOf(page, ['Maximilian Featherstonehaugh', 'Alexandria Montgomery-Smythe', 'Christopher Wolfeschlegelstein', 'Mira Castellan']);
    expect(res.lines, 'the byline wraps into several lines').toBeGreaterThanOrEqual(3);
    expect(res.bad).toEqual([]);
  });
  test('a byline of initials: each is its own link, a comma apart', async ({ page }) => {
    const res = await bylineOf(page, ['A', 'B', 'C', 'D']);
    expect(res.lines, 'the byline is one line').toBe(1);
    expect(res.links).toBe(4);
    expect(res.bad).toEqual([]);
  });

  // …and so is the breadcrumb. At ≤600 it wraps (single.css, flex-wrap), its lines 6px apart and its
  // links 16px tall; a long section title pushes its link onto the second line, where a centred 44px area
  // reached 14px up and covered the centre and lower half of "Home": a tap on Home opened the section. The areas
  // grow downward only (touch.css), so every link's own box is answered by itself, on either line. The
  // exampleSite's breadcrumb never wraps, so lengthen the section link in the page — by as much as it takes on
  // each width (36 characters at 320px, 44 at 390px) for it to sit on its own second line, one line of text.
  for (const [width, title] of [[320, 'Essays on Engineering and Leadership'], [390, 'Notes on Engineering and Leadership in Teams']]) {
    test.describe(`a wrapped breadcrumb at ${width}px`, () => {
      test.use({ viewport: { width, height: 844 } });
      test('Home keeps its own box, and so does the section link on the second line', async ({ page }) => {
        await page.goto(SHOWCASE);
        await page.evaluate((title) => { document.querySelectorAll('.article-breadcrumb a')[1].textContent = title; }, title);
        await still(page);
        const links = await page.evaluate(() => [...document.querySelectorAll('.article-breadcrumb a')].map((a) => { const r = a.getBoundingClientRect(); return { top: Math.round(r.top), height: r.height }; }));
        expect(links, 'Home and the section link').toHaveLength(2);
        expect(links[1].top, 'the breadcrumb wraps: the section link sits a line below Home').toBeGreaterThan(links[0].top + 16);
        expect(links.map((l) => l.height), 'each link is one line of text').toEqual([16, 16]);
        const res = await probeControls(page, { only: '.article-breadcrumb a', track: ['.article-breadcrumb a'] });
        expect(res.failures).toEqual([]);
        expect(res.seen['.article-breadcrumb a'], 'both links were probed').toBe(2);
      });
    });
  }

  // Nothing moves: the same screen without touch (isMobile, but a mouse) must lay out
  // exactly as the touch one does — every control's box, every scroll container's scrollable size, the
  // document's — both skins' homepages, an essay, and the essay with its player open.
  test('nothing moves: the layout is the same with and without touch', async ({ page, browser, baseURL }) => {
    const mouse = await browser.newContext({ baseURL, viewport: PHONE, isMobile: true, hasTouch: false });
    try {
      const flat = await mouse.newPage();
      expect(await coarse(flat), 'the reference context is not (any-pointer: coarse)').toBe(false);
      for (const [url, setup] of [['/', null], [TAJ_HOME, null], [SHOWCASE, null], [SHOWCASE, openPlayer]]) {
        const where = `${url}${setup ? ' with the player open' : ''}`;
        await page.goto(url);
        await flat.goto(url);
        if (setup) { await still(page); await still(flat); await setup(page); await setup(flat); } // (settled: a click on a moving button scrolls to chase it)
        // …and the layer really is on in one and off in the other, or "the same" would prove nothing
        const layer = (p) => p.evaluate(() => getComputedStyle(document.querySelector('.nav-burger'), '::before').content);
        expect([await layer(page), await layer(flat)], `${where}: the burger's tap area`).toEqual(['""', 'none']);
        const [touch, plain] = [await layoutOf(page), await layoutOf(flat)];
        expect(touch.boxes.length, `${where}: controls compared`).toBeGreaterThan(10);
        expect(touch.boxes, `${where}: the controls' boxes`).toEqual(plain.boxes);
        expect(touch.scrollers, `${where}: the scroll containers and the document`).toEqual(plain.scrollers);
      }
    } finally {
      await mouse.close();
    }
  });
});

test.describe('touch targets — a tablet (1024×768)', () => {
  test.use({ viewport: TABLET, hasTouch: true, isMobile: true });
  test.beforeEach(async ({ page }) => { expect(await coarse(page), 'a hasTouch context is (any-pointer: coarse)').toBe(true); });

  // The same sweep where the layout differs: the links row and the email icon, the Taj homepage's desktop list (its
  // tag pills sit above the card's overlay and keep their own box), the sidebar's TOC rows (2px apart: a
  // 1px cap) and TOPICS rows (3px apart in the column: 1.5px) — each must grow by its cap and no more.
  for (const route of TABLET_ROUTES) {
    test(sweepTitle(route), async ({ page }) => {
      await sweep(page, route);
    });
  }
});

// A mouse-only device sees none of it: the area lives under (any-pointer: coarse), so there it can't steal a
// hover or a click from what lies next to a control. (On a touch laptop it answers the mouse too, never over a
// neighbour — see "the media query" below.)
test.describe('touch targets — with a mouse', () => {
  test.use({ viewport: PHONE }); // a plain desktop-Chrome context at phone width: no touch, (any-pointer: fine)
  test.beforeEach(async ({ page }) => { expect(await coarse(page), 'a mouse context is not (any-pointer: coarse)').toBe(false); });

  test('the burger is still 38px: nothing answers 21px below its centre', async ({ page }) => {
    await page.goto('/');
    const [cx, cy] = await centreOf(page, '.nav-burger');
    const box = await page.locator('.nav-burger').boundingBox();
    expect([box.width, box.height]).toEqual([38, 38]);
    const burgerAt = (x, y) => page.evaluate(([x, y]) => !!document.elementFromPoint(x, y)?.closest('.nav-burger'), [x, y]);
    expect(await burgerAt(cx, cy), 'the burger answers at its centre').toBe(true);
    expect(await burgerAt(cx, cy + 21), 'nothing of it answers 21px below its centre').toBe(false);
    expect(await page.evaluate(() => getComputedStyle(document.querySelector('.nav-burger'), '::before').content)).toBe('none');
  });

  test('a tag pill is its own box and no more', async ({ page }) => {
    await page.goto(SHOWCASE);
    const [cx, cy] = await centreOf(page, '.article-tags .tag-pill');
    const box = await page.locator('.article-tags .tag-pill').first().boundingBox();
    const pillAt = (x, y) => page.evaluate(([x, y]) => !!document.elementFromPoint(x, y)?.closest('.article-tags .tag-pill'), [x, y]);
    expect(await pillAt(cx, box.y + box.height - 2), 'the pill answers inside its box').toBe(true);
    expect(await pillAt(cx, cy + box.height / 2 + 2.5), 'nothing of it answers 2.5px below its box').toBe(false);
  });
});

// The query itself. A touch laptop, or a tablet on a
// keyboard dock, has a trackpad for its main pointer — (pointer: fine) — and only (any-pointer: coarse) says it
// has a touchscreen too, which it is tapped on. So the layer keys on any coarse pointer, not the primary one.
// Nothing above can tell the two queries apart: Chromium can't emulate that split (a `hasTouch` context makes
// both coarse, and CDP's Emulation.setEmulatedMedia ignores the pointer and hover features), so this test
// reads the query from the CSSOM instead of from behaviour.
test.describe('touch targets — the media query', () => {
  test('the layer keys on any coarse pointer, not the primary one', async ({ page }) => {
    await page.goto('/');
    const queries = await page.evaluate(() => {
      const found = [];
      const walk = (rules) => {
        for (const rule of rules) {
          if (rule instanceof CSSMediaRule && /pointer/.test(rule.conditionText)) found.push(rule.conditionText);
          if (rule.cssRules) walk(rule.cssRules);
        }
      };
      for (const sheet of document.styleSheets) {
        try { walk(sheet.cssRules); } catch { /* a cross-origin sheet (web fonts) can't be read, and isn't ours */ }
      }
      return found;
    });
    expect(queries, "the theme's one pointer query").toEqual(['(any-pointer: coarse)']);
  });
});
