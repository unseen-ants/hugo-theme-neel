const { test, expect, devices } = require('@playwright/test');

// The homepage on the Neel skin: a sky with one line from the pinned essay, a strip of lattice, a
// row of tiles (a stack below 1100px), the topics, and a note. (Taj's homepage is a design of its
// own: home-taj.spec.js. Other sites' homepages — few essays, none, long titles, a new essay
// published — are fixture-sites.spec.js's.)

const DESKTOP = { width: 1440, height: 900 };
const PHONE = { width: 390, height: 844 };
const rgb = (hex) => `rgb(${[1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)).join(', ')})`;
const SKY = { daytime: '#a9bcd9', morning: '#c9d6ec', dark: '#152a54' };
const INK = '#0d1e35';
const CREAM = '#efe6d4';
const LINE = rgb('#c8683f'); // the one underline
const LIGHT = [['#ecc7af', INK], ['#e0a785', INK], ['#d2875e', INK], ['#8f4423', CREAM], ['#733519', CREAM], ['#3c1a0b', CREAM]];
const row = (six) => six.map((pair) => pair.map(rgb));
const DARK = [['#9a4f2c', CREAM], ['#7f3f20', CREAM], ['#653018', CREAM], ['#4d2411', CREAM], ['#391a0c', CREAM], ['#241006', CREAM]];

/** Open the homepage with the visitor's clock at `hour`, transitions off so every reading is a settled one. */
async function open(page, { hour = 14, minute = 0, url = '/' } = {}) {
  await page.clock.setFixedTime(new Date(2026, 0, 15, hour, minute));
  await page.goto(url);
  await page.addStyleTag({ content: '*,*::before,*::after{transition:none!important;animation:none!important}' });
  await page.evaluate(() => document.fonts.ready);
}
const css = (locator, prop) => locator.evaluate((el, prop) => getComputedStyle(el)[prop], prop);
const colours = (page) => page.evaluate(() => ({
  // the sky is painted once, under the header too, so the header has no ground of its own
  header: getComputedStyle(document.querySelector('.site-header')).backgroundColor,
  sky: getComputedStyle(document.querySelector('.home-sky'), '::before').backgroundColor,
  line: getComputedStyle(document.querySelector('.home-line')).color,
  tiles: [...document.querySelectorAll('.home-tile')].map((t) => [getComputedStyle(t).backgroundColor, getComputedStyle(t.querySelector('a')).color]),
}));
const widths = (page) => page.locator('.home-tile').evaluateAll((els) => els.map((e) => Math.round(e.getBoundingClientRect().width)));
const sideways = (page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);

test.describe('homepage — what it says', () => {
  test.use({ viewport: DESKTOP });

  test('the line is the pinned essay\'s lead_line, and the source names, links and times it', async ({ page }) => {
    await open(page);
    await expect(page.locator('h1')).toHaveCount(1);
    await expect(page.locator('h1.home-line')).toHaveText('Priorities are whatever the hours say they are, whatever you tell yourself.');
    await expect(page.locator('.home-source')).toHaveText(/^From Your Calendar Is Your Strategy, \d+ min$/);
    await expect(page.locator('.home-source a')).toHaveAttribute('href', '/posts/your-calendar-is-your-strategy/');
  });

  test('a tile for each essay but the one in the sky, newest first, then one for all of them that names the next', async ({ page }) => {
    await open(page);
    const tiles = page.locator('.home-tile');
    await expect(tiles).toHaveCount(6);
    expect(await tiles.locator('.home-tile-title a').evaluateAll((as) => as.map((a) => a.getAttribute('href')))).toEqual([
      '/posts/say-no-in-writing/', '/posts/split-your-state-by-blast-radius/', '/posts/rehearse-the-key-rotation/',
      '/posts/the-error-message-is-the-interface/', '/posts/cost-per-order-not-cost-per-month/', '/posts/',
    ]);
    // the demo has seven essays: the line's, a full row of five, and one older, which the last tile names. (With none
    // older it names none: fixture-sites.spec.js)
    await expect(tiles.last().locator('.home-tile-title')).toHaveText('All essays →');
    await expect(tiles.last().locator('.home-tile-summary')).toHaveText('Next: Every Dashboard Needs a Question');
    await expect(tiles.last().locator('.home-tile-foot')).toHaveCount(0);
    await expect(tiles.first().locator('.home-tile-top')).toHaveText(/^Leadership · Jan 2025/);
  });

  test('the whole tile is one link, named by the essay\'s title', async ({ page }) => {
    await open(page);
    for (const tile of await page.locator('.home-tile').all()) {
      const link = tile.locator('a');
      await expect(link).toHaveCount(1);
      const href = await link.getAttribute('href');
      const hits = await tile.evaluate((el) => {
        el.scrollIntoView({ block: 'center', behavior: 'instant' });
        const r = el.getBoundingClientRect();
        return [[r.left + 4, r.top + 12], [r.right - 4, r.top + 12], [r.left + 4, r.bottom - 4], [r.right - 4, r.bottom - 4]]
          .map(([x, y]) => document.elementFromPoint(x, y).closest('a')?.getAttribute('href'));
      });
      expect(hits).toEqual([href, href, href, href]);
    }
  });

  test('the topics in their own order, then RSS and the address in full', async ({ page }) => {
    await open(page);
    const list = page.getByRole('navigation', { name: 'Essays on' });
    expect(await list.locator('a').allTextContents()).toEqual(['Platform', 'Security', 'FinOps', 'DevOps', 'Leadership']);
    await expect(list.locator('a').first()).toHaveAttribute('href', '/tags/platform/');
    expect(await page.locator('.home-contact a:visible').allTextContents()).toEqual(['RSS', 'mira@example.org']);
    await expect(page.locator('.home-contact a:visible').last()).toHaveAttribute('href', 'mailto:mira@example.org');
  });

  test('the note is always open; the page has no footer or motif band under it', async ({ page }) => {
    await open(page);
    await expect(page.locator('.home-note-title')).toHaveText('Neel above, terracotta below');
    await expect(page.locator('.home-note-body p').first()).toBeVisible();
    await expect(page.locator('details, .site-footer, .motif-strip')).toHaveCount(0);
  });

  test('exactly one underline, under the source\'s title', async ({ page }) => {
    await open(page);
    for (const viewport of [DESKTOP, PHONE]) {
      await page.setViewportSize(viewport);
      const underlined = await page.evaluate(() => [...document.querySelectorAll('body *')].filter((el) => {
        const cs = getComputedStyle(el);
        const ownRule = cs.display === 'inline' && parseFloat(cs.borderBottomWidth) > 0;
        return el.getClientRects().length && (cs.textDecorationLine.includes('underline') || ownRule);
      }).map((el) => el.outerHTML.replace(/<([a-z]+)[^>]*>(.*)<.*/s, '$1 $2')));
      expect(underlined, `${viewport.width}px`).toEqual(['a Your Calendar Is Your Strategy']);
    }
    await expect(page.locator('.home-source a')).toHaveCSS('border-bottom-color', LINE);
  });
});

test.describe('homepage — its three looks', () => {
  test.use({ viewport: DESKTOP });

  // Morning is 05:00 to 09:59 on the visitor's clock, and changes the sky alone.
  for (const [hour, minute, look] of [[4, 59, 'daytime'], [5, 0, 'morning'], [8, 0, 'morning'], [9, 59, 'morning'], [10, 0, 'daytime'], [14, 0, 'daytime'], [22, 0, 'daytime']]) {
    test(`at ${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')} it is the ${look} sky; on a dark device it is dark`, async ({ page }) => {
      await page.emulateMedia({ colorScheme: 'light' });
      await open(page, { hour, minute });
      expect(await colours(page)).toEqual({
        header: 'rgba(0, 0, 0, 0)', sky: rgb(SKY[look]), line: rgb(INK), tiles: row(LIGHT),
      });
      // the browser's own bar follows the look
      const bar = () => page.evaluate(() => [...document.querySelectorAll('meta[name="theme-color"]')].filter((m) => matchMedia(m.media).matches).map((m) => m.content));
      expect(await bar()).toEqual([SKY[look]]);

      await page.emulateMedia({ colorScheme: 'dark' });
      expect(await colours(page)).toEqual({
        header: 'rgba(0, 0, 0, 0)', sky: rgb(SKY.dark), line: rgb(CREAM), tiles: row(DARK),
      });
      expect(await bar()).toEqual([SKY.dark]);
    });
  }

  test('the looks stay on the homepage: an inner page is the same dark page at any hour, on any device', async ({ page }) => {
    for (const colorScheme of ['light', 'dark']) {
      await page.emulateMedia({ colorScheme });
      await open(page, { hour: 8, url: '/posts/' });
      await expect(page.locator('body')).toHaveCSS('background-color', rgb(INK));
      await expect(page.locator('.site-header')).toHaveCSS('background-color', rgb(INK));
      await expect(page.locator('meta[name="theme-color"]')).toHaveCount(1);
    }
  });

  // Every piece of text against the ground it is painted on, in every look.
  test('all text meets 4.5:1', async ({ page }) => {
    for (const [colorScheme, hour] of [['light', 14], ['light', 8], ['dark', 14]]) {
      for (const viewport of [DESKTOP, PHONE]) {
        await page.setViewportSize(viewport);
        await page.emulateMedia({ colorScheme });
        await open(page, { hour });
        const { low, read } = await page.evaluate(() => {
          const parse = (c) => c.match(/[\d.]+/g).map(Number);
          const lum = ([r, g, b]) => [r, g, b].map((v) => v / 255).map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)).reduce((s, v, i) => s + v * [0.2126, 0.7152, 0.0722][i], 0);
          const low = [];
          let read = 0;
          const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
          while (walker.nextNode()) {
            const el = walker.currentNode.parentElement;
            if (!walker.currentNode.data.trim() || el.closest('script, style') || !el.getClientRects().length) continue;
            let ground = el;
            while (ground && (parse(getComputedStyle(ground).backgroundColor)[3] ?? 1) === 0) ground = ground.parentElement;
            const sky = !ground.closest('.page') && el.closest('.site-header, .nav-intro--below, .home-sky'); // its flat colour; the grain on it is the next test's
            const [a, b] = [lum(parse(getComputedStyle(el).color)), lum(parse(sky ? getComputedStyle(document.querySelector('.home-sky'), '::before').backgroundColor : getComputedStyle(ground).backgroundColor))];
            const ratio = (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
            read++;
            if (ratio < 4.5) low.push(`${el.className || el.tagName} '${walker.currentNode.data.trim().slice(0, 20)}' ${ratio.toFixed(2)}`);
          }
          return { low, read };
        });
        expect(low, `${colorScheme} at ${hour}:00, ${viewport.width}px`).toEqual([]);
        expect(read).toBeGreaterThan(25);
      }
    }
  });
});

/** A capture of `clip`, as { width, height, data } of 8-bit RGBA. */
async function pixels(page, clip) {
  const png = (await page.screenshot({ clip })).toString('base64');
  return page.evaluateHandle(async (png) => {
    const img = new Image();
    img.src = `data:image/png;base64,${png}`;
    await img.decode();
    const c = document.createElement('canvas');
    [c.width, c.height] = [img.width, img.height];
    const ctx = c.getContext('2d');
    ctx.drawImage(img, 0, 0);
    return ctx.getImageData(0, 0, c.width, c.height);
  }, png);
}

// On a phone the first screen ends inside the first tile: the sky takes the room the header, the intro, the strip and
// the first tile leave on a screen up to 760px tall, a third of it over the line and two thirds under its source, so the
// second tile starts at the screen's foot (or below it, where the words are taller than the screen; or at 763px on a
// taller one, which shows its top). Chromium and WebKit have no URL bar here, so 100svh is the viewport's height.
const PHONES = ['iPhone SE', 'iPhone 12 Mini', 'iPhone 13', 'iPhone 14 Pro Max', 'Pixel 5', 'Pixel 7', 'Galaxy S5', 'Galaxy S9+'];
/** Where the first screen ends, and what the sky did with its room. */
const firstScreen = (page) => page.evaluate(() => {
  const r = (sel) => document.querySelector(sel).getBoundingClientRect();
  const tiles = document.querySelectorAll('.home-tile');
  const intro = document.querySelector('.nav-intro--below');
  const top = intro && intro.getClientRects().length ? r('.nav-intro--below').bottom : r('.site-header').bottom;
  const source = document.querySelector('.home-source') ? r('.home-source').bottom : r('.home-line').bottom;
  return {
    screen: innerHeight,
    above: r('.home-line').top - top - 56, // the room over the line, past the sky's own 56px
    below: r('.home-strip').top - source - 48, // and under its source, past its own 48px
    first: tiles[0].getBoundingClientRect().bottom,
    second: tiles[1] ? tiles[1].getBoundingClientRect().top : null,
    sideways: document.documentElement.scrollWidth > document.documentElement.clientWidth,
  };
});
/** The first tile ends on the screen's foot, 760px at most, unless the sky has no room to give; the second starts under it. */
const holdsTheFold = (at, where) => {
  const fold = Math.min(at.screen, 760);
  expect(at.sideways, `${where}: the page scrolls sideways`).toBe(false);
  if (at.above < 0.5 && at.below < 0.5) expect(at.first, `${where}: the words are taller than the first screen`).toBeGreaterThanOrEqual(fold - 0.5);
  else expect(Math.abs(at.first - fold), `${where}: the first tile ends at ${at.first}, the fold at ${fold}`).toBeLessThan(1);
  expect(at.second - at.first, `${where}: the 3px between the tiles`).toBeCloseTo(3, 0);
  expect(Math.abs(at.below - 2 * at.above), `${where}: a third of the room over the line (${at.above} over, ${at.below} under)`).toBeLessThan(2);
};

test.describe('homepage — a phone\'s first screen', () => {
  test('the first tile ends at the foot of the screen, on eight phones, light and dark @safari', async ({ browser }) => {
    for (const name of PHONES) {
      const { defaultBrowserType, ...device } = devices[name];
      for (const colorScheme of ['light', 'dark']) {
        const context = await browser.newContext({ ...device, colorScheme, baseURL: test.info().project.use.baseURL });
        const page = await context.newPage();
        await open(page);
        const at = await firstScreen(page);
        holdsTheFold(at, `${name}, ${colorScheme}`);
        if (name === 'iPhone SE') expect(at.above + at.below, 'the SE: the line alone fills the screen, and the sky has no room over').toBeLessThan(1);
        else expect(at.above, `${name}: the sky had room to give`).toBeGreaterThan(0.5);
        if (name === 'Pixel 7') expect(at.second, 'the Pixel 7 is taller than 760px, so the second tile shows its top').toBeLessThan(at.screen - 60);
        await context.close();
      }
    }
  });

  test('the open menu takes its room from the sky first @safari', async ({ page }) => {
    for (const viewport of [{ width: 412, height: 839 }, { width: 390, height: 664 }, { width: 360, height: 640 }]) {
      await page.setViewportSize(viewport);
      await open(page);
      const shut = await page.locator('.home-tile--1').evaluate((el) => el.getBoundingClientRect().top);
      await page.locator('.nav-burger').click();
      await expect(page.locator('.nav-mobile-menu.open')).toBeVisible();
      const opened = await page.locator('.home-tile--1').evaluate((el) => el.getBoundingClientRect().top);
      // where the sky would be with nothing to fill: as tall as its words, the menu over it
      await page.addStyleTag({ content: '.page::before { min-height: 0 !important; }' });
      const least = await page.locator('.home-tile--1').evaluate((el) => el.getBoundingClientRect().top);
      expect(opened, `${viewport.width}×${viewport.height}: the tiles move only once the sky is down to its words`).toBeCloseTo(Math.max(shut, least), 0);
    }
  });
});

test.describe('homepage — the line and the grain of its sky', () => {
  test('the line, and only the line, is Eczar, self-hosted: 72px in three rows at 1440, 36px on a phone', async ({ page }) => {
    const fonts = [];
    page.on('request', (r) => { if (r.resourceType() === 'font') fonts.push(r.url()); });
    for (const [viewport, size, rows] of [[DESKTOP, 72, 3], [PHONE, 36, 5]]) {
      await page.setViewportSize(viewport);
      await open(page);
      const line = await page.locator('.home-line').evaluate((el) => {
        const cs = getComputedStyle(el);
        return { family: cs.fontFamily.split(',')[0].replace(/["']/g, ''), weight: cs.fontWeight, size: Math.round(parseFloat(cs.fontSize)), rows: Math.round(el.offsetHeight / parseFloat(cs.lineHeight)) };
      });
      expect(line, `${viewport.width}px`).toEqual({ family: 'Eczar', weight: '600', size, rows });
      const eczar = await page.evaluate(() => [...document.querySelectorAll('body *')].filter((el) => getComputedStyle(el).fontFamily.includes('Eczar')).map((el) => el.className));
      expect(eczar).toEqual(['home-line']);
      for (const sel of ['.nav-editorial-brand', '.home-tile-title', '.home-note-title']) expect(await css(page.locator(sel).first(), 'fontFamily'), sel).toMatch(/^"?Yrsa/);
    }
    expect(await page.evaluate(() => [...document.fonts].filter((f) => f.status === 'loaded').map((f) => f.family.replace(/["']/g, '')))).toContain('Eczar');
    expect(fonts.filter((url) => new URL(url).origin !== new URL(page.url()).origin), 'no font from elsewhere').toEqual([]);
  });

  // The page with the grain on, less the page with it off, is where the grain is.
  test('the grain covers the sky, header and all, and nothing under it; the dark sky has none', async ({ page }) => {
    for (const [colorScheme, hour] of [['light', 14], ['light', 8], ['dark', 14]]) {
      for (const viewport of [DESKTOP, PHONE]) {
        await page.setViewportSize(viewport);
        await page.emulateMedia({ colorScheme });
        await open(page, { hour });
        const where = `${colorScheme} at ${hour}:00, ${viewport.width}px`;
        const clip = { x: 0, y: 0, ...viewport };
        const skyEnds = (await page.locator('.home-strip').boundingBox()).y;
        // under the sky, bare white ground: with the grain gone the browser draws the page anew, and any edge
        // there (a letter's, a tile's) can come out a shade different
        await page.addStyleTag({ content: 'html,body{background:#fff!important}.home-sky ~ *,.home-sky ~ * *{visibility:hidden!important}' });
        const grained = await pixels(page, clip);
        await page.addStyleTag({ content: '.home-sky::after{display:none}' });
        const flat = await pixels(page, clip);
        const { top, bottom, share, across, down } = await page.evaluate(({ grained, flat, skyEnds }) => {
          const { width, height, data } = grained;
          const rows = new Set();
          let marked = 0;
          for (let i = 0; i < data.length; i += 4) {
            if (data[i] === flat.data[i] && data[i + 1] === flat.data[i + 1] && data[i + 2] === flat.data[i + 2]) continue;
            const y = Math.floor(i / 4 / width);
            rows.add(y);
            if (y < skyEnds) marked++;
          }
          // which way the threads run: a step along one changes less than a step across it (in the clear left margin)
          const at = (x, y) => data[(y * width + x) * 4 + 1];
          let [across, down] = [0, 0];
          for (let y = 0; y < skyEnds - 1; y++) for (let x = 0; x < 15; x++) { across += Math.abs(at(x + 1, y) - at(x, y)); down += Math.abs(at(x, y + 1) - at(x, y)); }
          return { top: Math.min(...rows), bottom: Math.max(...rows), share: marked / (width * skyEnds), across, down };
        }, { grained, flat, skyEnds });
        if (colorScheme === 'dark') { expect(share, where).toBe(0); continue; }
        expect(top, where).toBe(0);
        expect(bottom, `${where}: it stops at the strip`).toBe(Math.round(skyEnds) - 1);
        expect(share, where).toBeGreaterThan(0.75); // all but the letters
        expect(down, `${where}: the threads run down`).toBeLessThan(across / 2);
      }
    }
  });

  test('all text on the sky meets 4.5:1 as painted, at the worst pixel behind it', async ({ page }) => {
    for (const [colorScheme, hour] of [['light', 14], ['light', 8], ['dark', 14]]) {
      for (const viewport of [DESKTOP, PHONE]) {
        await page.setViewportSize(viewport);
        await page.emulateMedia({ colorScheme });
        await open(page, { hour });
        const texts = await page.evaluate(() => [...document.querySelectorAll('.site-header :is(a, p, button), .nav-intro--below, .home-line, .home-source, .home-source a')]
          .map((el) => ({ name: el.className || el.textContent.trim(), ink: getComputedStyle(el).color.match(/[\d.]+/g).slice(0, 3).map(Number), box: el.getBoundingClientRect().toJSON() }))
          .filter(({ box }) => box.width && box.height));
        expect(texts.length).toBeGreaterThanOrEqual(7);
        await page.addStyleTag({ content: '.site-header *, .nav-intro--below, .home-sky > * { visibility: hidden !important }' });
        const ground = await pixels(page, { x: 0, y: 0, ...viewport });
        const low = await page.evaluate(({ texts, ground: { width, height, data } }) => {
          const lum = (rgb) => rgb.map((v) => v / 255).map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)).reduce((s, v, i) => s + v * [0.2126, 0.7152, 0.0722][i], 0);
          return texts.map(({ name, ink, box }) => {
            const a = lum(ink);
            let worst = 21;
            for (let y = Math.max(0, Math.floor(box.top)); y < Math.min(height, box.bottom); y++) {
              for (let x = Math.max(0, Math.floor(box.left)); x < Math.min(width, box.right); x++) {
                const i = (y * width + x) * 4;
                const b = lum([data[i], data[i + 1], data[i + 2]]);
                worst = Math.min(worst, (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05));
              }
            }
            return [name, worst];
          }).filter(([, worst]) => worst < 4.5);
        }, { texts, ground });
        expect(low, `${colorScheme} at ${hour}:00, ${viewport.width}px`).toEqual([]);
      }
    }
  });

  test('the grain never catches a click', async ({ page }) => {
    await page.setViewportSize(DESKTOP);
    await open(page);
    expect(await page.evaluate(() => getComputedStyle(document.querySelector('.home-sky'), '::after').pointerEvents)).toBe('none');
    await page.locator('.home-source a').click();
    await expect(page).toHaveURL(/\/posts\/your-calendar-is-your-strategy\/$/);
  });
});

test.describe('homepage — the row of tiles', () => {
  test.use({ viewport: DESKTOP });

  // The line, its source, the strip and every title, without scrolling: also on a short laptop screen.
  for (const [width, height] of [[1440, 900], [1366, 650], [1280, 720], [1100, 800], [1940, 1080]]) {
    test(`on arrival the line, its source and every tile's title are on screen (${width}×${height})`, async ({ page }) => {
      await page.setViewportSize({ width, height });
      await open(page);
      const past = await page.evaluate(() => ['.home-line', '.home-source', '.home-strip', '.home-piece', '.home-tile-title']
        .flatMap((sel) => [...document.querySelectorAll(sel)])
        .filter((el) => { const r = el.getBoundingClientRect(); return r.top < 0 || r.bottom > innerHeight || r.height === 0; })
        .map((el) => `${el.className} '${el.textContent.trim().slice(0, 30)}'`));
      expect(past).toEqual([]);
    });
  }

  test('the line stands high in the sky, its room below it', async ({ page }) => {
    const room = () => page.evaluate(() => {
      const y = (sel, side) => document.querySelector(sel).getBoundingClientRect()[side];
      const above = y('.home-line', 'top') - Math.max(y('.site-header', 'bottom'), y('.nav-intro--below', 'bottom'));
      return [above, y('.home-strip', 'top') - y('.home-source', 'bottom')].map(Math.round);
    });
    await open(page);
    expect(await room()).toEqual([72, 221]); // 197 with the line at 80px: three rows, each 8px shorter at 72px
    expect(await page.locator('.home-source').evaluate((el) => Math.round(parseFloat(getComputedStyle(el).marginTop))), 'clear air between the line and its source').toBe(48);
    for (const [width, height] of [[1940, 1080], [1024, 768], [768, 1024]]) {
      await page.setViewportSize({ width, height });
      const [above, below] = await room();
      expect(below, `${width}×${height}`).toBeGreaterThan(above);
      expect(above, `${width}×${height}`).toBeGreaterThan(50);
    }
  });

  const highlighted = async (page, n) => {
    const tile = page.locator('.home-tile').nth(n);
    return { bar: await tile.evaluate((e) => getComputedStyle(e, '::before').content), summary: await tile.locator('.home-tile-summary').isVisible().catch(() => false) };
  };

  for (const how of ['the pointer', 'the keyboard']) {
    test(`${how} on a tile widens it and shows its summary, with no bar along its top; the last tile too`, { tag: how === 'the pointer' ? '@safari' : [] }, async ({ page }) => {
      await open(page);
      const rest = await widths(page);
      for (let n = 0; n < 6; n++) expect(await highlighted(page, n), `tile ${n + 1} at rest`).toEqual({ bar: 'none', summary: false });
      const reach = async (n) => {
        if (how === 'the pointer') return page.locator('.home-tile').nth(n).hover();
        // from the link before the first tile, one Tab a tile
        if (n === 0) await page.locator('.home-source a').focus();
        return page.keyboard.press('Tab');
      };
      const grounds = () => page.locator('.home-tile').evaluateAll((els) => els.map((e) => getComputedStyle(e).backgroundColor));
      const colour = await grounds();
      for (let n = 0; n < 6; n++) {
        await reach(n);
        // it opens after a moment, then glides for 0.62s
        await expect.poll(async () => (await widths(page))[n], `tile ${n + 1} is wider`).toBeGreaterThan(rest[n] + 60);
        await expect(page.locator('.home-tiles.is-moving')).toHaveCount(0);
        const { bar, summary } = await highlighted(page, n);
        expect(bar, `tile ${n + 1}: no bar along its top`).toBe('none');
        expect(summary, `tile ${n + 1}: its summary`).toBe(true);
        if (how === 'the keyboard') await expect(page.locator('.home-tile').nth(n)).toHaveCSS('outline-style', 'solid');
        // nothing runs out of any tile, or into its last line
        const over = await page.locator('.home-tile').evaluateAll((els) => els.flatMap((el) => {
          const box = el.getBoundingClientRect();
          const foot = el.querySelector('.home-tile-foot')?.getBoundingClientRect().top ?? box.bottom;
          return [...el.querySelectorAll('.home-tile-title, .home-tile-summary')]
            .filter((t) => { const r = t.getBoundingClientRect(); return r.height && (r.bottom > foot + 0.5 || t.scrollWidth > t.clientWidth + 1 || r.right > box.right + 0.5); })
            .map((t) => t.textContent);
        }));
        expect(over, `tile ${n + 1} highlighted`).toEqual([]);
        expect(await sideways(page)).toBe(0);
      }
      expect(await grounds(), 'no tile changes colour').toEqual(colour);
      await (how === 'the pointer' ? page.mouse.move(700, 200) : page.evaluate(() => document.activeElement.blur()));
      await expect.poll(() => widths(page), 'they all shut again').toEqual(rest);
    });
  }

  test('the last tile opens and shuts within the page, and its title stands still: left to right, right to left, on wide screens and narrow', { tag: '@safari' }, async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'no-preference' });
    for (const [width, dir] of [[1100, 'ltr'], [1440, 'ltr'], [1440, 'rtl'], [1940, 'ltr']]) {
      await page.setViewportSize({ width, height: 900 });
      await open(page);
      await page.evaluate((dir) => { document.documentElement.dir = dir; }, dir);
      const last = page.locator('.home-tile--more');
      await expect(last.getByRole('link', { name: 'All essays →', exact: true })).toHaveCount(1);
      // every frame: how far the page runs on sideways, and what stands at its edge
      await page.evaluate((dir) => {
        const tile = document.querySelector('.home-tile--more');
        const at = dir === 'rtl' ? 2 : innerWidth - 2;
        const y = tile.getBoundingClientRect().bottom - 8 > innerHeight ? innerHeight - 8 : tile.getBoundingClientRect().bottom - 8;
        const root = document.documentElement;
        window.seen_ = { frames: 0, moving: 0, sideways: 0, bare: 0 };
        (function step() {
          const moving = !!document.querySelector('.home-tiles.is-moving');
          window.seen_.frames++;
          window.seen_.moving += moving;
          window.seen_.sideways = Math.max(window.seen_.sideways, root.scrollWidth - root.clientWidth);
          window.seen_.bare += document.elementFromPoint(at, y)?.closest('.home-tile') !== tile;
          requestAnimationFrame(step);
        })();
      }, dir);
      const lines = () => last.locator('.home-tile-title').evaluate((e) => { const r = document.createRange(); r.selectNodeContents(e); return [Math.round(r.getBoundingClientRect().height), Math.round(r.getBoundingClientRect().width)]; });
      const rest = [(await widths(page))[5], await lines()];
      await last.hover();
      await expect.poll(async () => (await widths(page))[5]).toBeGreaterThan(rest[0] + 60);
      await expect(page.locator('.home-tiles.is-moving')).toHaveCount(0);
      expect(await lines(), `${width}px ${dir}: the title keeps its one line`).toEqual(rest[1]);
      await page.mouse.move(700, 200);
      await expect.poll(async () => (await widths(page))[5]).toBe(rest[0]);
      await expect(page.locator('.home-tiles.is-moving')).toHaveCount(0);
      const seen = await page.evaluate(() => window.seen_);
      expect(seen.moving, 'it was watched while it moved').toBeGreaterThan(5);
      expect({ sideways: seen.sideways, bare: seen.bare }, `${width}px ${dir}: the page never runs on sideways, and the tile always reaches its edge`).toEqual({ sideways: 0, bare: 0 });
    }
  });

  test('the tiles glide open, their neighbours\' words on their lines, and turn without a jolt; with motion reduced a tile opens at once', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'no-preference' });
    await open(page);
    // every frame: where each tile starts, how wide the browser laid it out, and where the untouched titles' lines break
    await page.evaluate(() => {
      const tiles = [...document.querySelectorAll('.home-tile')];
      const lines = (t) => { const r = document.createRange(); r.selectNodeContents(t.querySelector('.home-tile-title')); const x = t.getBoundingClientRect(); return [...r.getClientRects()].map((q) => [Math.round(q.top - x.top), Math.round(q.width)]).join(' '); };
      window.frames_ = [];
      (function step() {
        window.frames_.push({ t: document.timeline.currentTime, left: tiles.map((t) => t.getBoundingClientRect().left), wide: tiles.map((t) => t.offsetWidth).join(), lines: [0, 2].map((n) => lines(tiles[n])).join('|') });
        requestAnimationFrame(step);
      })();
    });
    await page.locator('.home-tile').nth(1).hover();
    await expect(page.locator('.home-tiles.is-moving')).toHaveCount(1);
    await page.waitForTimeout(200);
    await page.locator('.home-tile').nth(3).hover({ force: true }); // half way there, another tile
    await expect(page.locator('.home-tile.is-open')).toHaveClass(/home-tile--4/);
    await expect(page.locator('.home-tiles.is-moving')).toHaveCount(0);
    const frames = (await page.evaluate(() => window.frames_)).filter((f, i, all) => !i || f.t > all[i - 1].t);
    expect(new Set(frames.map((f) => f.lines)).size, 'no other title wraps anew').toBe(1);
    expect(new Set(frames.map((f) => f.wide)).size, 'the row is laid out once an opening, not once a frame').toBe(3);
    const speeds = frames.slice(1).map((f, i) => f.left.map((x, n) => (x - frames[i].left[n]) / (f.t - frames[i].t))); // px a ms
    const jolts = speeds.slice(1).map((v, i) => Math.max(...v.map((x, n) => Math.abs(x - speeds[i][n]) / (frames[i + 2].t - frames[i].t))));
    expect(Math.max(...speeds.flat().map(Math.abs)), 'it does move').toBeGreaterThan(0.1);
    expect(Math.max(...jolts), 'the most any tile changes speed, in px a ms, a ms').toBeLessThan(0.012);
    // nothing left behind
    await expect(page.locator('.home-tile-copy')).toHaveCount(0);
    await expect(page.locator('.home-tile.is-changing')).toHaveCount(0);

    await page.mouse.move(700, 200);
    await page.emulateMedia({ reducedMotion: 'reduce' });
    const tile = page.locator('.home-tile').first();
    await expect(tile).toHaveCSS('transition-duration', '0s');
    await expect(page.locator('.home-tiles.is-live')).toHaveCount(0);
    const before = (await widths(page))[0];
    await tile.hover();
    expect((await widths(page))[0]).toBeGreaterThan(before + 60);
  });

  test('a title with no spaces, or one long word, keeps its lines while its tile moves', async ({ page }) => {
    await page.addInitScript(() => document.addEventListener('DOMContentLoaded', () => {
      const titles = document.querySelectorAll('.home-tile-title a');
      titles[1].textContent = '鍵の交換は必要になる前に何度も練習しておくべきだ';
      titles[2].textContent = 'Infrastructure-verantwortlichkeiten-review';
    }));
    await open(page);
    for (const n of [1, 2]) {
      const tile = page.locator('.home-tile').nth(n);
      await tile.hover();
      await expect(tile).toHaveClass(/is-changing/);
      const { whole, over } = await tile.evaluate((t) => {
        const text = t.querySelector('.home-tile-title');
        // the pieces coming in, whatever is still fading out
        const now = [...t.querySelectorAll('.home-tile-copy')].filter((c) => c.getAnimations().some((a) => a.effect.getKeyframes().at(-1).opacity === '1') || !c.getAnimations().length);
        return {
          whole: now.map((c) => c.textContent).join('').startsWith(text.textContent.trim().replace(/\s/g, '')),
          over: now.filter((c) => c.offsetWidth > text.offsetWidth + 1).map((c) => c.textContent),
        };
      });
      expect(over, `tile ${n + 1}: nothing is wider than the title`).toEqual([]);
      expect(whole, `tile ${n + 1}: every letter of it is there`).toBe(true);
    }
  });

  test('a title or a summary cut short is cut the same way while its tile moves', async ({ page }) => {
    await page.addInitScript(() => document.addEventListener('DOMContentLoaded', () => {
      document.querySelectorAll('.home-tile-title a')[1].textContent = 'A title that is also much longer than the five lines a tile has the room to show at any width whatsoever';
      document.querySelectorAll('.home-tile-summary')[1].textContent = 'A summary that runs on well past the two lines that a tile has room for, so that the third line and the fourth are cut off with dots.';
    }));
    await page.setViewportSize({ width: 1100, height: 900 });
    await open(page);
    const tile = page.locator('.home-tile').nth(1);
    await tile.hover();
    await expect(tile).toHaveClass(/is-changing/);
    const { title, summary, dots } = await tile.evaluate((t) => {
      const now = [...t.querySelectorAll('.home-tile-copy')].filter((c) => c.getAnimations().some((a) => a.effect.getKeyframes().at(-1).opacity === '1'));
      const copy = now.find((c) => c.textContent.startsWith('A summary'));
      return {
        summary: [copy.offsetHeight, t.querySelector('.home-tile-summary').offsetHeight],
        title: [Math.max(...now.filter((c) => c !== copy).map((c) => c.offsetTop + c.offsetHeight)), t.querySelector('.home-tile-title').offsetTop + t.querySelector('.home-tile-title').offsetHeight],
        dots: now.filter((c) => c.textContent.endsWith('…')).length,
      };
    });
    expect(summary[0], 'the summary keeps to its two lines').toBe(summary[1]);
    expect(title[0], 'the title keeps to its three').toBeLessThanOrEqual(title[1] + 2);
    expect(dots, 'and ends in dots').toBe(1);
  });

  test('right to left, the row still fills from the edge the first tile is on: that one never moves', async ({ page }) => {
    await page.addInitScript(() => document.addEventListener('DOMContentLoaded', () => { document.documentElement.dir = 'rtl'; }));
    await open(page);
    await page.locator('.home-tile').nth(1).hover();
    await expect(page.locator('.home-tiles.is-moving')).toHaveCount(1);
    const { edge, runsOn, words } = await page.evaluate(() => {
      const row = document.querySelector('.home-tiles');
      const [one, two] = row.children;
      document.getAnimations().forEach((a) => { a.pause(); a.currentTime = 150; });
      return {
        edge: row.getBoundingClientRect().right - one.getBoundingClientRect().right,
        // what lies under the next tile's near edge is this tile, running on
        runsOn: parseFloat(getComputedStyle(one, '::after').left),
        words: [...two.querySelectorAll('.home-tile-copy')].filter((c) => c.getBoundingClientRect().right > two.getBoundingClientRect().right - 10).length,
      };
    });
    expect(edge).toBeCloseTo(0, 1);
    expect(runsOn).toBeLessThan(0);
    expect(words, 'the words keep to the tile\'s padding').toBe(0);
  });

  test('a pointer passing over the row opens nothing', async ({ page }) => {
    await open(page);
    const rest = await widths(page);
    await page.evaluate(() => {
      const row = document.querySelector('.home-tiles');
      window.opened = 0;
      new MutationObserver(() => { if (row.querySelector('.is-open')) window.opened++; }).observe(row, { subtree: true, attributes: true, attributeFilter: ['class'] });
      for (const t of row.children) { t.dispatchEvent(new PointerEvent('pointerover', { bubbles: true, pointerType: 'mouse', clientX: t.offsetLeft + 9, clientY: 600 })); }
      row.dispatchEvent(new PointerEvent('pointerleave', { pointerType: 'mouse' }));
    });
    await page.waitForTimeout(400);
    expect(await page.evaluate(() => window.opened)).toBe(0);
    expect(await widths(page)).toEqual(rest);
  });

  test('a touch screen has no pointer to highlight with: a tap leaves no tile widened', async ({ browser, baseURL }) => {
    const context = await browser.newContext({ baseURL, viewport: DESKTOP, hasTouch: true, isMobile: true });
    try {
      const page = await context.newPage();
      await open(page);
      expect(await page.evaluate(() => matchMedia('(hover: hover)').matches)).toBe(false);
      const rest = await widths(page);
      await page.evaluate(() => document.addEventListener('click', (e) => e.preventDefault())); // stay on the page
      const tile = page.locator('.home-tile').nth(1);
      await tile.scrollIntoViewIfNeeded();
      const box = await tile.boundingBox();
      await page.touchscreen.tap(box.x + box.width / 2, box.y + 40);
      expect(await tile.evaluate((el) => el.matches(':hover')), 'the tap leaves the tile hovered').toBe(true);
      expect(await widths(page)).toEqual(rest);
    } finally {
      await context.close();
    }
  });

  test('the sky is there from the first paint: no fade up out of the dark page', async ({ page }) => {
    await page.goto('/');
    expect(await css(page.locator('.main-content'), 'animationName')).toBe('none');
    await page.goto('/about/');
    expect(await css(page.locator('.main-content'), 'animationName')).toBe('pageIn');
  });

  test('the header and the sky are one surface: no line between them at any scale of the screen', async ({ browser, baseURL }) => {
    for (const viewport of [DESKTOP, PHONE]) {
      for (const deviceScaleFactor of [1, 1.25, 1.2077, 1.5, 1.75]) {
        const context = await browser.newContext({ viewport, deviceScaleFactor, baseURL });
        try {
          const page = await context.newPage();
          await open(page);
          await page.addStyleTag({ content: '.home-sky::after{display:none}' }); // the flat colour alone, or the grain hides a line
          const strip = (await page.locator('.home-strip').boundingBox()).y;
          const png = await page.screenshot({ clip: { x: 4, y: 0, width: 4, height: Math.floor(strip) - 2 } }); // the margin, clear of text
          // the furthest any pixel is from the sky, over the three channels (a rasteriser may be a unit off)
          const off = await page.evaluate(async ({ png, sky }) => {
            const img = new Image();
            img.src = `data:image/png;base64,${png}`;
            await img.decode();
            const c = document.createElement('canvas');
            [c.width, c.height] = [img.width, img.height];
            const ctx = c.getContext('2d');
            ctx.drawImage(img, 0, 0);
            const { data } = ctx.getImageData(0, 0, c.width, c.height);
            let max = 0;
            for (let i = 0; i < data.length; i += 1) if (i % 4 < 3) max = Math.max(max, Math.abs(data[i] - sky[i % 4]));
            return max;
          }, { png: png.toString('base64'), sky: [0xa9, 0xbc, 0xd9] });
          expect(off, `${viewport.width}px wide at ${deviceScaleFactor}x`).toBeLessThanOrEqual(2);
        } finally {
          await context.close();
        }
      }
    }
  });

  test('the piece sits on the strip, lined up with the right margin, and only pokes out of it', async ({ page }) => {
    for (const [viewport, strip, piece, margin] of [[DESKTOP, 44, 80, 72], [PHONE, 36, 64, 20]]) {
      await page.setViewportSize(viewport);
      await open(page);
      const at = await page.evaluate(() => {
        const [s, p] = ['.home-strip', '.home-piece'].map((sel) => document.querySelector(sel).getBoundingClientRect());
        return { strip: s.height, piece: [p.width, p.height], margin: s.right - p.right, above: s.top - p.top, below: p.bottom - s.bottom };
      });
      expect(at).toEqual({ strip, piece: [piece, piece], margin, above: (piece - strip) / 2, below: (piece - strip) / 2 });
    }
  });
});

test.describe('homepage — the stack', () => {
  test.use({ viewport: PHONE });

  test('each tile is a full-width row that shows its summary without a touch', async ({ page }) => {
    for (const width of [320, 360, 390, 600, 768, 960, 1099]) {
      await page.setViewportSize({ width, height: 844 });
      await open(page);
      expect(await widths(page), `${width}px`).toEqual(Array(6).fill(width));
      await expect(page.locator('.home-tile-summary:visible'), `${width}px`).toHaveCount(6);
      await expect(page.locator('.home-tile-time:visible'), `${width}px: the minutes are on the date's line`).toHaveCount(5);
      const tops = await page.locator('.home-tile').evaluateAll((els) => els.map((e) => e.getBoundingClientRect().top));
      expect([...tops].sort((a, b) => a - b), 'in source order, down the page').toEqual(tops);
      expect(await sideways(page), `${width}px: no sideways scroll`).toBe(0);
    }
    await page.setViewportSize({ width: 1100, height: 844 });
    await expect(page.locator('.home-tile-summary:visible'), 'from 1100px it is a row').toHaveCount(0);
  });

  test('the last tile is as tall as its own two lines, no more', async ({ page }) => {
    for (const width of [390, 768, 1099]) {
      await page.setViewportSize({ width, height: 900 });
      await open(page);
      const { tile, text } = await page.locator('.home-tile--more').evaluate((e) => ({ tile: e.offsetHeight, text: e.querySelector('.home-tile-summary').getBoundingClientRect().bottom - e.firstElementChild.getBoundingClientRect().top }));
      expect(tile, `${width}px`).toBeCloseTo(text + 38, 0); // its padding
    }
  });

  test('on a phone the address comes before RSS, in the order the keyboard takes them', async ({ page }) => {
    await open(page);
    expect(await page.locator('.home-contact a:visible').allTextContents()).toEqual(['mira@example.org', 'RSS']);
  });
});

test.describe('homepage — without JavaScript', () => {
  test.use({ javaScriptEnabled: false });

  test('it is the daytime page, and a phone\'s menu stands open in place of its button', async ({ page }) => {
    await page.setViewportSize(DESKTOP);
    await page.goto('/');
    expect((await colours(page)).sky).toBe(rgb(SKY.daytime));
    // (force: Playwright's wait for a still element runs on the page's own scripts)
    await page.locator('.home-tile').nth(1).hover({ force: true });
    await expect(page.locator('.home-tile').nth(1).locator('.home-tile-summary')).toBeVisible();
    await page.setViewportSize(PHONE);
    await expect(page.locator('.nav-burger')).toBeHidden();
    await expect(page.locator('.nav-mobile-menu a')).toHaveText(['Essays', 'Topics', 'About']);
    await expect(page.locator('.nav-mobile-menu')).toBeVisible();
    await page.locator('.nav-mobile-menu a').first().click();
    await expect(page).toHaveURL(/\/posts\/$/);
  });
});
