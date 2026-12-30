const { test, expect } = require('@playwright/test');

// Essay chrome (single.html → _partials/essay.html). The "error message" essay is the
// fully-featured showcase (`listen:` audio + figure + TOC + prev/next); "your
// calendar" is a plain essay (no audio) used to prove the LISTEN pill is opt-in.
const SHOWCASE = '/posts/the-error-message-is-the-interface/';
const PLAIN = '/posts/your-calendar-is-your-strategy/';
const IAC = '/posts/split-your-state-by-blast-radius/'; // carries the HCL code fence
const AUDIO = '**/audio/adoption-sample.wav'; // the demo essay's `listen:` file, a 3-second sample
const ERROR_MESSAGE = "Couldn't load the audio"; // i18n audioError

test.describe('essay header', () => {
  test.beforeEach(async ({ page }) => { await page.goto(SHOWCASE); });

  test('breadcrumb is HOME / ESSAYS / <primary tag>, with derived links', async ({ page }) => {
    const bc = page.locator('.article-breadcrumb');
    await expect(bc).toContainText(/home/i);
    await expect(bc).toContainText(/essays/i);
    await expect(bc).toContainText(/platform/i); // first tag
    await expect(bc.locator('a', { hasText: /home/i })).toHaveAttribute('href', '/');
    await expect(bc.locator('a', { hasText: /essays/i })).toHaveAttribute('href', /\/posts\/?$/);
  });

  test('tag-pills are scoped to .article-tags (all tags, above the title)', async ({ page }) => {
    const pills = page.locator('.article-tags .tag-pill');
    await expect(pills).toHaveCount(2);
    await expect(pills.first()).toHaveText('Platform');
  });

  test('title is Yrsa italic 58px', async ({ page }) => {
    const h1 = page.locator('.article-h1');
    await expect(h1).toHaveText(/The Error Message Is the Interface/);
    await expect(h1).toHaveCSS('font-style', 'italic');
    await expect(h1).toHaveCSS('font-family', /^"?Yrsa/);
    await expect(h1).toHaveCSS('font-size', '58px');
  });

  test('standfirst comes from front-matter summary', async ({ page }) => {
    await expect(page.locator('.article-standfirst'))
      .toContainText('Most engineers meet your platform only when something fails');
  });

  test('meta line has the long-form date + reading time', async ({ page }) => {
    const meta = page.locator('.article-meta');
    await expect(meta.locator('time')).toHaveText('November 13, 2024');
    await expect(meta.locator('time')).toHaveAttribute('datetime', '2024-11-13');
    await expect(meta).toContainText(/\d+\s+min read/);
  });
});

test.describe('table of contents (scroll-spy)', () => {
  test('TOC is built from the essay H2/H3 headings', async ({ page }) => {
    await page.goto(SHOWCASE);
    const links = page.locator('#TableOfContents a');
    await expect(links).toHaveCount(2);
    // every TOC link targets a real heading id in the prose
    for (const href of await links.evaluateAll(a => a.map(x => x.getAttribute('href')))) {
      await expect(page.locator(`.prose ${href}`)).toHaveCount(1);
    }
  });

  test('the active item follows scroll position', async ({ page }) => {
    await page.goto(SHOWCASE);
    // at the top, the first item is active
    await expect(page.locator('#TableOfContents a.active')).toHaveText('Write errors for the person who is already late');
    // scrolled to the bottom, the last heading is active
    await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
    await page.waitForTimeout(200);
    await expect(page.locator('#TableOfContents a.active')).toHaveText('Make fixing messages a habit');
  });
});

// Below 961px the TOC becomes a collapsible mobile box. The box is a native <details> between the header
// and the prose, closed by default (no JS to open it, no layout shift); the sidebar TOC is untouched above 960px.
// Where a test reads settled geometry it emulates reduced motion, which makes the open/close instant
// (single.css animates it only for people who haven't asked for less); one test runs with motion on.
test.describe('mobile TOC box (≤960)', () => {
  // <main> fades in over 0.25s from 5px lower (chrome.css's pageIn): wait it out before reading an offset
  // or a size — a rect read mid-flight is a float32 sum, so a 44px row can read 43.99997
  const settle = (page) => page.evaluate(() => Promise.all(document.getAnimations().map((a) => a.finished.catch(() => {}))));
  const hrefs = (page, sel) => page.locator(sel).evaluateAll((as) => as.map((a) => a.getAttribute('href')));
  const LAST = 'Make fixing messages a habit';

  test.describe('motion reduced', () => {
    test.use({ contextOptions: { reducedMotion: 'reduce' } }); // (not a top-level option: it must go through contextOptions)

    // Above 960px the sidebar is still the TOC: the box is display:none, not a collapsed strip over the prose.
    for (const width of [1280, 961]) {
      test(`at ${width}px the sidebar is the TOC and the box is hidden`, async ({ page }) => {
        await page.setViewportSize({ width, height: 900 });
        await page.goto(SHOWCASE);
        await expect(page.locator('.toc-sidebar')).toBeVisible();
        await expect(page.locator('.toc-mobile')).toBeHidden();
      });
    }

    for (const width of [960, 768, 390]) {
      // The box takes the sidebar's place, folded: nothing to scroll past until it's asked for
      // (no layout shift on load), and a summary tall enough to tap.
      test(`at ${width}px the box replaces the sidebar: shown, closed, a 44px summary`, async ({ page }) => {
        await page.setViewportSize({ width, height: 900 });
        await page.goto(SHOWCASE);
        await settle(page);
        const box = page.locator('.toc-mobile');
        await expect(box).toBeVisible();
        await expect(box).toHaveJSProperty('open', false);
        await expect(page.locator('.toc-sidebar')).toBeHidden();
        const summary = await page.locator('.toc-mobile-summary').boundingBox();
        expect(summary.height).toBeGreaterThanOrEqual(44);
      });

      // A tap on the summary opens it — no script involved — and it lists the sidebar's headings, in
      // the same order, as rows big enough to tap.
      test(`at ${width}px the summary opens it: the sidebar's links, each a 44px row`, async ({ page }) => {
        await page.setViewportSize({ width, height: 900 });
        await page.goto(SHOWCASE);
        await settle(page);
        await page.locator('.toc-mobile-summary').click();
        await expect(page.locator('.toc-mobile')).toHaveJSProperty('open', true);
        const box = await hrefs(page, '.toc-mobile-nav a');
        expect(box).toHaveLength(2);
        expect(box).toEqual(await hrefs(page, '#TableOfContents a'));
        const heights = await page.locator('.toc-mobile-nav a').evaluateAll((as) => as.map((a) => a.getBoundingClientRect().height));
        for (const h of heights) expect(h).toBeGreaterThanOrEqual(44);
      });
    }

    // Anchor jumps used to land a heading under the 64px sticky header; html's scroll-padding-top
    // (88px, the sticky TOC's own offset) puts it clear. Tapped here, from the box, on a phone.
    test('at 390px tapping a box link lands its heading below the sticky header', async ({ page }) => {
      await page.setViewportSize({ width: 390, height: 844 });
      await page.goto(SHOWCASE);
      await page.locator('.toc-mobile-summary').click();
      const link = page.locator('.toc-mobile-nav a').nth(1);
      const id = (await link.getAttribute('href')).slice(1);
      await link.click();
      await settle(page);
      const top = await page.evaluate((id) => document.getElementById(id).getBoundingClientRect().top, id);
      expect(top).toBeGreaterThanOrEqual(64);
      expect(top).toBeLessThanOrEqual(120);
    });

    // essay.js's scroll-spy marks the box's rows as well as the sidebar's: the first heading at the
    // top, the last one once the page is scrolled to the bottom.
    test('at 390px the scroll-spy marks the box too', async ({ page }) => {
      await page.setViewportSize({ width: 390, height: 844 });
      await page.goto(SHOWCASE);
      await page.locator('.toc-mobile-summary').click();
      await expect(page.locator('.toc-mobile-nav a.active')).toHaveText('Write errors for the person who is already late');
      await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
      await expect(page.locator('.toc-mobile-nav a.active')).toHaveText(LAST);
      await expect(page.locator('#TableOfContents a.active')).toHaveText(LAST); // the sidebar's copy, hidden here, follows too
    });

    // Two copies of the TOC on one page must not mean two ids: the box's copy drops Hugo's
    // `TableOfContents` id, and the one id left in the box is its label's.
    test('the box adds no duplicate ids: one #TableOfContents, and the box holds only its label\'s id', async ({ page }) => {
      await page.goto(SHOWCASE);
      await expect(page.locator('#TableOfContents')).toHaveCount(1);
      expect(await page.locator('.toc-mobile [id]').evaluateAll((els) => els.map((e) => e.id))).toEqual(['toc-mobile-label']);
      await expect(page.locator('.toc-mobile-nav')).toHaveAttribute('aria-labelledby', 'toc-mobile-label');
      const duplicates = await page.evaluate(() => {
        const ids = [...document.querySelectorAll('[id]')].map((e) => e.id);
        return ids.filter((id, i) => ids.indexOf(id) !== i);
      });
      expect(duplicates).toEqual([]);
    });

    // One "On this page" navigation landmark ever shows: the sidebar's at 1280, the box's — named by
    // its summary — once it's open on a phone (a closed <details> keeps its content out of the tree).
    test('there is one "On this page" navigation landmark at a time', async ({ page }) => {
      const toc = page.getByRole('navigation', { name: 'On this page' });
      await page.setViewportSize({ width: 1280, height: 900 });
      await page.goto(SHOWCASE);
      await expect(toc).toHaveCount(1);
      await page.setViewportSize({ width: 390, height: 844 });
      await page.locator('.toc-mobile-summary').click();
      await expect(toc).toHaveCount(1);
    });

    test('at 390px with the box open the page does not scroll sideways', async ({ page }) => {
      await page.setViewportSize({ width: 390, height: 844 });
      await page.goto(SHOWCASE);
      await page.locator('.toc-mobile-summary').click();
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
      expect(overflow).toBe(0);
    });
  });

  // With motion allowed single.css animates the open/close through ::details-content's block-size.
  // Once it settles an open box must show its rows in full — a content box left at 0 would clip them
  // to nothing — and closing it must hide them again.
  test('with motion allowed the box opens to its full height and closes again', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(SHOWCASE);
    // is the last row painted — does a hit test at its centre find the row itself, not a clip?
    const rowShows = () => page.evaluate(() => {
      const rows = document.querySelectorAll('.toc-mobile-nav a');
      const r = rows[rows.length - 1].getBoundingClientRect();
      return document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2) === rows[rows.length - 1];
    });
    await page.locator('.toc-mobile-summary').click();
    await expect.poll(rowShows).toBe(true);
    await page.locator('.toc-mobile-summary').click();
    await expect(page.locator('.toc-mobile')).toHaveJSProperty('open', false);
    await expect.poll(rowShows).toBe(false);
  });
});

test.describe('reading-progress bar', () => {
  test('#read-progress exists and grows on scroll', async ({ page }) => {
    await page.goto(SHOWCASE);
    const widthPct = () => page.evaluate(() => {
      const b = document.getElementById('read-progress');
      return parseFloat(b.style.width) || 0;
    });
    await page.waitForTimeout(150);
    const top = await widthPct();
    await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
    await page.waitForTimeout(200);
    expect(await widthPct()).toBeGreaterThan(top);
  });

  test('the bar is not emitted on non-essay pages', async ({ page }) => {
    await page.goto('/');
    await expect(page.locator('#read-progress')).toHaveCount(0);
  });
});

test.describe('in-prose figures (render hook)', () => {
  test('a standalone image becomes a <figure> with a caption', async ({ page }) => {
    await page.goto(SHOWCASE);
    const fig = page.locator('.prose-figure');
    await expect(fig).toHaveCount(1);
    await expect(fig.locator('img')).toHaveAttribute('src', /error-recovery\.svg/);
    await expect(fig.locator('img')).toHaveAttribute('loading', 'lazy');
    await expect(fig.locator('figcaption')).toContainText('cheapest lever');
  });
});

test.describe('code blocks (Hugo highlighter)', () => {
  // Hugo wraps a fence that names a language in <div class="highlight">. The
  // 404's filled accent box used to share that class name, which painted every
  // code block terracotta — guard the wrapper, the well and a token colour.
  test('a highlighted fence renders as a dark well, not an accent-filled box', async ({ page }) => {
    await page.goto(IAC);
    const wrap = page.locator('.prose div.highlight');
    await expect(wrap).toHaveCount(1);
    await expect(wrap).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
    const pre = wrap.locator('pre.chroma');
    await expect(pre).toHaveCSS('background-color', 'rgb(7, 20, 32)'); // Neel --surface-dark
    // block code drops the inline-code pill, and keywords take the accent. Which keyword class a token gets is Chroma's:
    // Hugo 0.173's reads HCL's `terraform` and `backend` as names (.nx) where 0.168's read keywords (.k), and `true` as
    // .kc where it read .kt, so the first keyword of any class
    await expect(pre.locator('code')).toHaveCSS('padding-left', '0px');
    await expect(pre.locator('.k, .kc, .kd, .kn, .kp, .kr, .kt').first()).toHaveCSS('color', 'rgb(200, 113, 74)');
  });
});

test.describe('phone width', () => {
  test('a code block scrolls inside its well instead of widening the essay', async ({ page }) => {
    // The <=960px grid track was a plain 1fr, which grows to its widest
    // content — one long code line pushed every essay wider than the screen.
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(IAC);
    const { pageOverflow, preScrolls } = await page.evaluate(() => {
      const pre = document.querySelector('.prose pre');
      return {
        pageOverflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
        preScrolls: pre.scrollWidth > pre.clientWidth,
      };
    });
    expect(pageOverflow).toBe(0);
    expect(preScrolls).toBe(true);
  });
});

// The meta line wraps between its items on a phone. A "·" belongs to the item before it: a wrapped line ends
// with one and never opens with one (it did: "· ▶ LISTEN (1 MIN)" began the second line at 390px).
test.describe('the meta line on a phone', () => {
  const TWO_AUTHORS = '/posts/rehearse-the-key-rotation/'; // a byline of two, no audio
  const LONG_NAMES = ['Maximilian Featherstonehaugh', 'Alexandria Montgomery-Smythe', 'Christopher Wolfeschlegelstein', 'Mira Castellan'];

  /** The separators that don't follow their item on its own line, those with nothing after them, how many lines the meta line is on, and the sideways overflow.
   *  With `fit`, the meta line is first made one pixel wider than that item: the item fits on its line and nothing after it does. */
  const probe = (page, fit) => page.evaluate((fit) => {
    const meta = document.querySelector('.article-meta');
    const box = (el) => el.getBoundingClientRect();
    meta.style.width = '';
    if (fit) meta.style.width = `${box(meta.querySelector(fit)).right - box(meta).left + 1}px`;
    const seps = [...meta.querySelectorAll('.article-meta-sep')];
    const loose = seps.filter((sep) => {
      const before = sep.previousElementSibling;
      if (!before) return true; // nothing before it: it opens its line
      const s = box(sep);
      const b = box(before);
      return !(s.top < b.bottom && s.bottom > b.top && s.left >= b.right - 0.5); // on its item's line, to the right of it
    }).map((sep) => `after "${(sep.previousElementSibling?.textContent ?? '').trim().slice(0, 30)}"`);
    const dangling = seps.filter((sep) => {
      let next = (sep.parentElement === meta ? sep : sep.parentElement).nextElementSibling; // the item's own group, when it has one
      while (next && !next.getClientRects().length) next = next.nextElementSibling; // the <audio> and a closed player draw nothing
      return !next;
    }).length;
    const items = [...meta.querySelectorAll('.article-byline, time, span:not([class]), .article-meta-sep, .ap-cta, .ap-player')].filter((el) => el.getClientRects().length);
    const centres = items.map((el) => (box(el).top + box(el).bottom) / 2).sort((x, y) => x - y);
    let lines = 0;
    let last = -Infinity;
    for (const c of centres) {
      if (c - last > 10) lines += 1; // a row is 14px of text or the 30px button, centred; rows are 22px+ apart
      last = c;
    }
    return { loose, dangling, lines, overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth };
  }, fit);

  test('whatever the width, a separator wraps with its item: a line one pixel wider than the byline, the date or the reading time still carries the "·" after it to the next line', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto(SHOWCASE);
    for (const [fit, what] of [['.article-byline', 'the byline'], ['time', 'the date'], ['span:not([class])', 'the reading time']]) {
      const { loose, dangling, lines } = await probe(page, fit);
      expect(lines, `${what}: the line wraps, so the check means something`).toBeGreaterThan(1);
      expect(loose, `${what}: separators off their item's line`).toEqual([]);
      expect(dangling, `${what}: separators with no item after them`).toBe(0);
    }
  });

  test('on a wide screen the meta line is one row: each separator sits one gap (6px) after its item, and the next item one gap after it', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto(SHOWCASE);
    const { gaps, rows } = await page.evaluate(() => {
      const meta = document.querySelector('.article-meta');
      // byline, ·, date, ·, reading time, ·, the Listen button — in reading order, whatever wraps them
      const leaves = [...meta.querySelectorAll('.article-byline, .article-meta-sep, time, span:not([class]), .ap-cta')].filter((el) => el.getClientRects().length);
      const edge = (el) => el.getBoundingClientRect();
      return {
        gaps: leaves.slice(1).map((el, i) => Math.round((edge(el).left - edge(leaves[i]).right) * 10) / 10),
        rows: new Set(leaves.map((el) => Math.round((edge(el).top + edge(el).bottom) / 2 / 10))).size,
      };
    });
    expect(gaps).toEqual([6, 6, 6, 6, 6, 6]);
    expect(rows, 'the leaves share a row (centres within 10px)').toBe(1);
  });

  for (const width of [320, 360, 375, 390, 414]) {
    test(`at ${width}px no line of the meta line opens with a separator — a byline and Listen, two authors, a plain essay, the player open, long names`, async ({ page }) => {
      await page.setViewportSize({ width, height: 800 });
      const check = async (what) => {
        const { loose, dangling, lines, overflow } = await probe(page);
        expect(loose, `${what}: separators off their item's line`).toEqual([]);
        expect(dangling, `${what}: separators with no item after them`).toBe(0);
        expect(overflow, `${what}: the page scrolls sideways`).toBe(0);
        return lines;
      };
      await page.goto(SHOWCASE);
      expect(await check('a byline and Listen'), 'the line wraps here, so the check means something').toBeGreaterThan(1);
      await page.goto(TWO_AUTHORS);
      await check('two authors');
      await page.goto(PLAIN);
      await check('a plain essay');
      await page.goto(SHOWCASE);
      await page.locator('#ap-cta').click();
      await expect(page.locator('#ap-player')).toBeVisible();
      await check('the player open');
      await page.goto(SHOWCASE);
      await page.evaluate((names) => {
        document.querySelector('.article-byline').innerHTML = `By ${names.map((n, i) => `<a href="/authors/${i}/" class="article-byline-link" rel="author">${n}</a>`).join(', ')}`;
      }, LONG_NAMES);
      await check('a byline of long names');
      // a byline that wraps keeps its "·" on its last line, not halfway down it
      const { dot, byline } = await page.evaluate(() => ({
        dot: document.querySelector('.article-meta-sep').getBoundingClientRect().bottom,
        byline: document.querySelector('.article-byline').getBoundingClientRect().bottom,
      }));
      expect(Math.abs(dot - byline), "the byline's · sits on its last line").toBeLessThan(2);
    });
  }
});

test.describe('prev / next', () => {
  test('cards link to .PrevInSection / .NextInSection', async ({ page }) => {
    await page.goto(SHOWCASE);
    await expect(page.locator('.post-nav-link')).toHaveCount(2);
    await expect(page.locator('.post-nav-prev .post-nav-title')).toHaveText('Cost per Order, Not Cost per Month');
    await expect(page.locator('.post-nav-next .post-nav-title')).toHaveText(/Rehearse the Key Rotation/);
  });

  // The two cards are halves of the row (flex: 1 1 0). With only one of them (the oldest essay has no
  // Previous, the newest no Next) that card stretched across the whole row, and a lone Next sat on the
  // left. Each card is half the row now; a lone Next keeps the right-hand half.
  const cards = (page) => page.locator('.post-nav').evaluate((nav) => {
    const n = nav.getBoundingClientRect();
    return [...nav.querySelectorAll('.post-nav-link')].map((a) => {
      const r = a.getBoundingClientRect();
      return {
        side: a.classList.contains('post-nav-next') ? 'next' : 'prev',
        left: Math.round(r.left - n.left), right: Math.round(n.right - r.right),
        width: Math.round(r.width), half: Math.round((n.width - 12) / 2), row: Math.round(n.width),
        align: getComputedStyle(a).textAlign,
      };
    });
  });
  for (const [name, url, side] of [['only Next', '/posts/every-dashboard-needs-a-question/', 'next'], ['only Previous', PLAIN, 'prev']]) {
    test(`an essay with ${name} keeps that card half the row, on its own side`, async ({ page }) => {
      await page.setViewportSize({ width: 1280, height: 900 });
      await page.goto(url);
      const all = await cards(page);
      expect(all.map((c) => c.side), 'the premise: one card').toEqual([side]);
      const [card] = all;
      expect(card.width, 'half the row').toBe(card.half);
      expect(side === 'next' ? card.right : card.left, `flush with the row's ${side === 'next' ? 'right' : 'left'} edge`).toBe(0);
    });
  }

  test('with both cards each is half the row, Previous left and Next right, as before', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.goto(SHOWCASE);
    const [prev, next] = await cards(page);
    expect([prev.side, next.side]).toEqual(['prev', 'next']);
    expect([prev.width, next.width]).toEqual([prev.half, prev.half]);
    expect([prev.left, next.right]).toEqual([0, 0]);
  });

  test('on a phone a lone card spans the row, its text to the left, as the stacked pair does', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/posts/every-dashboard-needs-a-question/');
    // a short title: the demo's fills a phone's row whatever the card's sizing, and would hide a card that
    // shrank to its content (Next's auto margin, left on in the stacked layout, does that)
    await page.locator('.post-nav-next .post-nav-title').evaluate((t) => { t.textContent = 'Short'; });
    const [card] = await cards(page);
    expect(card.side).toBe('next');
    expect([card.width, card.left, card.align]).toEqual([card.row, 0, 'left']);
  });
});

test.describe('LISTEN audio player (opt-in, real file)', () => {
  test('configured essay shows the CTA, which opens the player', async ({ page }) => {
    await page.goto(SHOWCASE);
    const cta = page.locator('#ap-cta');
    await expect(cta).toBeVisible();
    await expect(cta).toContainText(/listen/i);
    // a real file behind it (the simulated "demo" mode is gone) — and a download link
    await expect(page.locator('#ap-audio')).toHaveAttribute('src', /\/audio\/adoption-sample\.wav$/);
    await expect(page.locator('.ap-download')).toHaveAttribute('href', /\/audio\/adoption-sample\.wav$/);
    await expect(page.locator('#ap-player')).toBeHidden();
    await cta.click();
    await expect(page.locator('#ap-player')).toBeVisible();
    await expect(page.locator('#ap-player')).toHaveClass(/is-open/);
    await expect(cta).toBeHidden();
  });

  test('it plays the file: time advances and the real duration replaces the estimate', async ({ page }) => {
    await page.goto(SHOWCASE);
    await page.locator('#ap-cta').click();
    await expect.poll(() => page.locator('#ap-audio').evaluate((a) => a.currentTime)).toBeGreaterThan(0);
    await expect(page.locator('#ap-dur')).toHaveText('0:03'); // the sample is 3 s long
  });

  test('the speed control cycles 1× → 1.25× → 1.5× → 2× → 1×', async ({ page }) => {
    await page.goto(SHOWCASE);
    await page.locator('#ap-cta').click();
    const spd = page.locator('#ap-speed');
    const shown = page.locator('#ap-speed-val'); // the visible speed: the button's own text goes on with a hidden name
    const audio = page.locator('#ap-audio');
    await expect(shown).toHaveText('1×');
    expect(await audio.evaluate((a) => a.playbackRate), 'the audio starts at 1×').toBe(1);
    for (const speed of [1.25, 1.5, 2, 1]) {
      await spd.click();
      await expect(shown).toHaveText(`${speed}×`);
      expect(await audio.evaluate((a) => a.playbackRate), `the audio plays at ${speed}×`).toBe(speed);
    }
  });

  test("the speed button's name holds its visible text, then says what it is: \"1× Playback speed\" (WCAG 2.5.3)", async ({ page }) => {
    await page.goto(SHOWCASE);
    await page.locator('#ap-cta').click();
    const spd = page.locator('#ap-speed');
    await expect(spd).not.toHaveAttribute('aria-label', /.*/); // an aria-label would replace the visible "1×" in the name
    for (const speed of ['1×', '1.25×', '1.5×', '2×']) {
      await expect(page.locator('#ap-speed-val')).toHaveText(speed);
      await expect(spd).toHaveAccessibleName(`${speed} Playback speed`);
      await spd.click();
    }
    // the words after the speed are for a screen reader only: they take no room of their own. Read with the pill's
    // min-width off, which would pad it out: what is left is its 8px padding either side and its 1px borders
    await page.addStyleTag({ content: '.ap-speed { min-width: 0 }' });
    const box = await spd.evaluate((b) => [b.offsetWidth, b.querySelector('#ap-speed-val').offsetWidth]);
    expect(box[0] - box[1]).toBeLessThan(20);
  });

  test('the speed button keeps one width as its label changes, so the seek bar and the total beside it stay where they are (1280px and a phone)', async ({ page }) => {
    for (const width of [1280, 390]) {
      await page.setViewportSize({ width, height: 900 });
      await page.goto(SHOWCASE);
      await page.locator('#ap-cta').click();
      await page.locator('#ap-audio').evaluate((a) => a.pause()); // the time label moves with the audio; nothing else may
      // the pill's own width, and what gives way to it: the bar's, and where the total starts
      const row = () => page.evaluate(() => {
        const box = (sel) => document.querySelector(sel).getBoundingClientRect();
        return { label: document.getElementById('ap-speed-val').textContent, pill: box('#ap-speed').width, bar: box('#ap-bar').width, total: box('#ap-dur').left };
      });
      const { label, ...at1x } = await row();
      expect(label).toBe('1×');
      for (const speed of ['1.25×', '1.5×', '2×', '1×']) {
        await page.locator('#ap-speed').click();
        const { label: shown, ...now } = await row();
        expect(shown).toBe(speed);
        expect(now, `${width}px, at ${speed}: the row as it was at 1×`).toEqual(at1x);
      }
    }
  });

  // The open player on a phone: a line of its own, below the date and the reading time. It had
  // shared the line beside "2 MIN READ ·" at its 220px minimum, which left the seek bar 0px wide at 360px, 13px at 375px
  // and 28px at 390px (the speed pill's pinned 51px took 20 of them). Above 600px nothing moved.
  const openAt = async (page, width) => {
    await page.setViewportSize({ width, height: 900 });
    await page.goto(SHOWCASE);
    await page.locator('#ap-cta').click();
    await expect(page.locator('#ap-player')).toBeVisible();
    await page.locator('#ap-audio').evaluate((a) => a.pause()); // the time label moves with the audio; nothing else may
    // the fonts in and <main>'s slide-up over, so every rect read afterwards is the settled one
    await page.evaluate(async () => {
      await document.fonts.ready;
      await Promise.all(document.getAnimations().map((a) => a.finished.catch(() => {})));
    });
  };
  /** The speed shown, and the rects of the meta line, its items (the byline, the date and the reading time, each with the "·" after it), the open player and its seek bar. */
  const playerRow = (page) => page.evaluate(() => {
    const rect = (el) => { const r = el.getBoundingClientRect(); return { left: r.left, right: r.right, top: r.top, bottom: r.bottom, width: r.width, height: r.height }; };
    const meta = document.querySelector('.article-meta');
    return {
      speed: document.getElementById('ap-speed-val').textContent,
      meta: rect(meta),
      items: [...meta.querySelectorAll('.article-meta-item')].map((el) => ({ text: el.textContent.trim().replace(/\s+/g, ' '), ...rect(el) })),
      player: rect(document.getElementById('ap-player')),
      bar: rect(document.getElementById('ap-bar')),
    };
  });

  for (const width of [360, 375, 390, 414]) {
    test(`at ${width}px the open player takes a line of its own below the date and the reading time, and its seek bar is at least 80px wide, the same at 1×, 1.25×, 1.5× and 2×`, async ({ page }) => {
      await openAt(page, width);
      const row = await playerRow(page);
      expect(row.speed).toBe('1×');
      // a line of its own: the meta line's whole width...
      expect(row.player.left, "the player starts at the meta line's left edge").toBeCloseTo(row.meta.left, 1);
      expect(row.player.right, 'and ends at its right edge').toBeCloseTo(row.meta.right, 1);
      // ...below the byline, the date and the reading time (the demo essay's three items)
      expect(row.items, 'the byline, the date and the reading time').toHaveLength(3);
      expect(row.items.some((item) => /min read/i.test(item.text)), 'the reading time is one of them').toBe(true);
      for (const item of row.items) expect(row.player.top, `the player's top is below the bottom of "${item.text}"`).toBeGreaterThanOrEqual(item.bottom);
      // the seek bar keeps its width as the speed cycles 1× → 1.25× → 1.5× → 2×, and has room
      const bars = [row.bar.width];
      for (const speed of ['1.25×', '1.5×', '2×']) {
        await page.locator('#ap-speed').click();
        const now = await playerRow(page);
        expect(now.speed).toBe(speed);
        bars.push(now.bar.width);
      }
      expect(bars, 'the seek bar at 1×, 1.25×, 1.5× and 2×').toEqual([row.bar.width, row.bar.width, row.bar.width, row.bar.width]);
      expect(row.bar.width, `the seek bar's width at ${width}px`).toBeGreaterThanOrEqual(80);
    });
  }

  // Above 600px the player is where it was: the end of the meta line's one row, beside the date and the reading time,
  // filling what they leave. The box is what it measured before the phone rule, in the meta line's own terms (the page's
  // position doesn't matter): 48px tall, 17px below the meta line's top (its 1px border and 16px of padding), 374.44px
  // from its left edge and 345.56px wide, which together are the meta line's 720px. The left edge and the width follow
  // the text of the byline, the date and the reading time, so they get a pixel of slack.
  for (const width of [768, 1280]) {
    test(`at ${width}px nothing moves: the open player is still the end of the meta line's one row, 48px tall, filling what the byline, the date and the reading time leave`, async ({ page }) => {
      await openAt(page, width);
      const { meta, items, player } = await playerRow(page);
      const reading = items.find((item) => /min read/i.test(item.text));
      expect(reading, 'the reading time is one of the items').toBeTruthy();
      // on the reading time's row, one gap (the meta line's 6px) after its "·"
      expect(Math.abs((player.top + player.bottom) / 2 - (reading.top + reading.bottom) / 2), "the player's centre is the reading time's: one row").toBeLessThan(1);
      expect(player.left - reading.right, "one gap after the reading time's \"·\"").toBeCloseTo(6, 1);
      // and the box itself
      expect(player.height, "the player's height").toBeCloseTo(48, 1);
      expect(player.top - meta.top, "the player's top, below the meta line's").toBeCloseTo(17, 1);
      expect(Math.abs(player.left - meta.left - 374.44), `the player's left edge, ${player.left - meta.left}px from the meta line's`).toBeLessThan(1);
      expect(Math.abs(player.width - 345.56), `the player's width, ${player.width}px`).toBeLessThan(1);
    });
  }

  test('activating the Listen button from the keyboard moves focus to the play button, not to <body>', async ({ page }) => {
    for (const key of ['Enter', 'Space']) {
      await page.goto(SHOWCASE);
      await page.locator('#ap-cta').focus();
      await page.keyboard.press(key);
      await expect(page.locator('#ap-player')).toBeVisible();
      await expect(page.locator('#ap-play'), `focus after ${key} on the Listen button`).toBeFocused();
    }
  });

  test('the play button is named for what a press does — Pause while it plays, Play when it is paused — and the icon agrees', async ({ page, request }) => {
    // before the script: the markup's name is the icon it draws
    const html = await (await request.get(SHOWCASE)).text();
    const markup = html.match(/<button class="ap-play"[\s\S]*?<\/button>/)[0];
    expect(markup).toContain(`aria-label="${markup.includes('<polygon') ? 'Play' : 'Pause'}"`);

    await page.goto(SHOWCASE);
    const play = page.locator('#ap-play');
    const audio = page.locator('#ap-audio');
    const icon = async () => (await page.locator('#ap-icon rect').count() ? 'bars' : 'triangle');
    await page.locator('#ap-cta').click();
    await expect.poll(() => audio.evaluate((a) => a.currentTime)).toBeGreaterThan(0);
    await expect(play).toHaveAccessibleName('Pause');
    expect(await icon()).toBe('bars');
    await play.click();
    await expect(play).toHaveAccessibleName('Play');
    expect(await audio.evaluate((a) => a.paused)).toBe(true);
    expect(await icon()).toBe('triangle');
    await play.click();
    await expect(play).toHaveAccessibleName('Pause');
    expect(await icon()).toBe('bars');
    // it reads its name off the page's own strings, not the script's
    await expect(play).toHaveAttribute('data-play', 'Play');
    await expect(play).toHaveAttribute('data-pause', 'Pause');
  });

  test('a failed load says so in a status line, in place of the track — play tries again, and a success clears it', async ({ page }) => {
    await page.route(AUDIO, (route) => route.fulfill({ status: 404, body: '' }));
    await page.goto(SHOWCASE);
    const status = page.locator('#ap-status');
    const track = ['#ap-cur', '#ap-bar', '#ap-dur'].map((sel) => page.locator(sel));
    // all is well: the line is there, rendered, and says nothing — a live region that starts hidden isn't announced
    await expect(status).toHaveAttribute('role', 'status');
    await expect(status).toBeEmpty();
    expect(await status.evaluate((el) => getComputedStyle(el).display)).not.toBe('none');

    await page.locator('#ap-cta').click();
    await expect(status).toHaveText(ERROR_MESSAGE);
    await expect(status).toBeVisible();
    for (const part of track) await expect(part).toBeHidden(); // the time, the bar and the total give way to it
    await expect(page.locator('#ap-play')).toHaveAccessibleName('Play'); // nothing is playing
    // …in the time's own type (.ap-time: mono, --text-3 — the meta line around it happens to pass the same down, so the class is held too)
    await expect(status).toHaveClass(/\bap-time\b/);
    expect(await status.evaluate((el) => { const s = getComputedStyle(el); return [s.fontFamily, s.fontSize]; }))
      .toEqual(await page.locator('#ap-cur').evaluate((el) => { const s = getComputedStyle(el); return [s.fontFamily, s.fontSize]; }));
    expect(await status.evaluate((el) => getComputedStyle(el).color)).toBe(await page.locator('#ap-cur').evaluate((el) => getComputedStyle(el).color));

    // the file is back: Play fetches it again, and the message goes, the track returns, and it plays
    await page.unroute(AUDIO);
    await page.locator('#ap-play').click();
    await expect(status).toBeEmpty();
    for (const part of track) await expect(part).toBeVisible();
    await expect.poll(() => page.locator('#ap-audio').evaluate((a) => a.currentTime)).toBeGreaterThan(0);
    await expect(page.locator('#ap-play')).toHaveAccessibleName('Pause');
  });

  test('a repeat failure clears the status line before it says the same words again, so they are announced again', async ({ page }) => {
    await page.route(AUDIO, (route) => route.fulfill({ status: 404, body: '' }));
    await page.goto(SHOWCASE);
    // what a live region's observer sees: each change to the line's text, as `removed→added`
    await page.evaluate(() => {
      window.statusLog = [];
      new MutationObserver((records) => records.forEach((r) => window.statusLog.push(
        `${[...r.removedNodes].map((n) => n.textContent).join('')}→${[...r.addedNodes].map((n) => n.textContent).join('')}`,
      ))).observe(document.getElementById('ap-status'), { childList: true, characterData: true, subtree: true });
    });
    const status = page.locator('#ap-status');
    await page.locator('#ap-cta').click();
    await expect(status).toHaveText(ERROR_MESSAGE);
    await page.locator('#ap-play').click(); // the file is still missing
    await expect.poll(() => page.evaluate(() => window.statusLog.length)).toBe(3);
    await expect(status).toHaveText(ERROR_MESSAGE);
    expect(await page.evaluate(() => window.statusLog)).toEqual([`→${ERROR_MESSAGE}`, `${ERROR_MESSAGE}→`, `→${ERROR_MESSAGE}`]);
  });

  test('`listenDuration` shows in the server HTML: the badge "(1 min)", a 0:03 total, and no file fetched until the player opens', async ({ page, request }) => {
    const html = await (await request.get(SHOWCASE)).text();
    expect(html).toMatch(/<span class="ap-cta-dur" data-unit="min">\(1 min\)<\/span>/);
    expect(html).toContain('<span class="ap-time" id="ap-dur">0:03</span>');
    expect(html).toContain('<audio id="ap-audio" preload="none" src="/audio/adoption-sample.wav">');
    // …and that is what a reader sees: capitals, and the file untouched until the player opens
    const fetched = [];
    page.on('request', (req) => { if (req.url().includes('/audio/')) fetched.push(req.url()); });
    await page.goto(SHOWCASE);
    await expect(page.locator('.ap-cta-dur')).toHaveText('(1 MIN)', { useInnerText: true });
    await expect(page.locator('#ap-dur')).toHaveText('0:03');
    expect(fetched).toEqual([]);
  });

  test('an essay without audio shows no LISTEN pill', async ({ page }) => {
    await page.goto(PLAIN);
    await expect(page.locator('#ap-cta')).toHaveCount(0);
    await expect(page.locator('#TableOfContents a')).toHaveCount(2); // but still has a TOC
  });
});

test.describe('no localStorage anywhere on an essay', () => {
  test('essay HTML and its JS contain no localStorage', async ({ page }) => {
    await page.goto(SHOWCASE);
    expect(await page.content()).not.toMatch(/localStorage|data-theme/);
    for (const src of ['/js/essay.js', '/js/audio-player.js']) {
      const res = await page.request.get(src);
      expect(res.ok(), `${src} should load`).toBeTruthy();
      expect(await res.text(), `${src} must not use localStorage`).not.toMatch(/localStorage/);
    }
  });
});
