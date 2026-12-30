const { test, expect } = require('@playwright/test');

// The header: one for every page. The name and the intro on the left; the menu's words, then the email
// and LinkedIn icons, on the right. On a phone the words sit behind a button, and Search is an icon.
const PAGES = ['/', '/posts/', '/posts/split-your-state-by-blast-radius/', '/topics/', '/not-just-work/'];

test('the header is the same on every page, and each menu word opens its page', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  const said = [];
  for (const url of PAGES) {
    await page.goto(url);
    said.push(await page.locator('.site-header').evaluate((h) => ({
      name: h.querySelector('.nav-editorial-brand').textContent,
      intro: h.querySelector('.nav-intro').textContent,
      words: [...h.querySelectorAll('.nav-editorial-links a')].map((a) => [a.textContent, a.getAttribute('href')]),
      icons: [...h.querySelectorAll('.nav-icon')].filter((a) => a.getClientRects().length).map((a) => [a.getAttribute('aria-label'), a.title, a.getAttribute('href')]),
    })));
  }
  expect(said[0]).toEqual({
    name: 'Mira Castellan',
    intro: 'Platform engineer. Notes on the small decisions that compound.',
    words: [['Essays', '/posts/'], ['Topics', '/topics/'], ['About', '/about/'], ['Search', '/search/']],
    icons: [['Email', 'Email', 'mailto:mira@example.org'], ['LinkedIn', 'LinkedIn', 'https://www.linkedin.com/']],
  });
  for (const other of said) expect(other).toEqual(said[0]);

  for (const [name, href] of said[0].words) {
    await page.goto('/');
    await page.locator('.nav-editorial-links a', { hasText: name }).click();
    await expect(page).toHaveURL(new RegExp(`${href}$`));
    await expect(page.locator('h1')).toBeVisible();
  }
});

test('navigation marks the current page and the section of an essay', async ({ page }) => {
  for (const [url, current] of [['/posts/', 'page'], ['/posts/split-your-state-by-blast-radius/', 'location']]) {
    await page.goto(url);
    for (const nav of ['.nav-editorial-links', '.nav-mobile-menu']) {
      const active = page.locator(nav + ' a[aria-current]');
      await expect(active).toHaveAttribute('href', '/posts/');
      await expect(active).toHaveAttribute('aria-current', current);
    }
  }
  // on a phone the search page's own entry is the icon
  await page.goto('/search/');
  await expect(page.locator('.nav-icon--search')).toHaveAttribute('aria-current', 'page');
  await expect(page.locator('.nav-mobile-menu a[aria-current]')).toHaveCount(0);
});

test('it scrolls away with the homepage\'s sky, and stays at the top of an inner page at 64px', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 700 });
  const top = async (url) => {
    await page.goto(url);
    await page.evaluate(() => window.scrollTo(0, 300));
    return page.locator('.site-header').evaluate((h) => { const r = h.getBoundingClientRect(); return [r.top, r.bottom]; });
  };
  expect((await top('/'))[0]).toBe(-300);
  const [y, foot] = await top('/posts/split-your-state-by-blast-radius/');
  expect(y).toBe(0);
  expect(Math.round(foot)).toBe(64);
});

test('the name, the intro and the menu never collide or widen the page', async ({ page }) => {
  for (const url of ['/', '/posts/']) {
    await page.goto(url);
    await page.evaluate(() => document.fonts.ready);
    for (const width of [1940, 1440, 1241, 1240, 1100, 961, 960, 861, 860, 769]) {
      await page.setViewportSize({ width, height: 900 });
      const at = await page.evaluate(() => {
        const r = (s) => document.querySelector(s).getBoundingClientRect();
        const [bar, name, intro, right] = [r('.nav-editorial-bar'), r('.nav-editorial-brand'), r('.nav-id .nav-intro'), r('.nav-editorial-right')];
        return {
          over: document.documentElement.scrollWidth - document.documentElement.clientWidth,
          clear: right.left - Math.max(name.right, intro.right),
          inBar: name.top >= bar.top - 0.5 && intro.bottom <= bar.bottom + 0.5,
          apart: intro.left >= name.right || intro.top >= name.bottom - 6, // beside the name, or under it (its line box is tight)
        };
      });
      expect(at.over, `${url} at ${width}px`).toBe(0);
      expect(at.clear, `${url} at ${width}px: the gap before the menu`).toBeGreaterThanOrEqual(16);
      expect(at.inBar, `${url} at ${width}px: name and intro inside the bar`).toBe(true);
      expect(at.apart, `${url} at ${width}px: name and intro clear of each other`).toBe(true);
    }
  }
});

test('on a phone it is the name and three icons on one line, with the intro under the bar', async ({ page }) => {
  for (const url of ['/', '/posts/']) {
    await page.goto(url);
    await page.evaluate(() => document.fonts.ready);
    for (const width of [390, 360, 320]) {
      await page.setViewportSize({ width, height: 844 });
      const at = `${url} at ${width}px`;
      const parts = page.locator('.nav-editorial-brand, .nav-icon:visible, .nav-burger');
      expect(await parts.evaluateAll((els) => els.map((e) => e.textContent.trim() || e.getAttribute('aria-label'))), at)
        .toEqual(['Mira Castellan', 'Search', 'LinkedIn', 'Menu']);
      const boxes = await parts.evaluateAll((els) => els.map((e) => { const r = e.getBoundingClientRect(); return { x: r.left, right: r.right, mid: r.top + r.height / 2, h: r.height }; }));
      expect(boxes[0].h, `${at}: the name is one line`).toBeLessThan(30);
      for (let i = 1; i < boxes.length; i++) {
        expect(boxes[i].x, `${at}: part ${i + 1} is clear of the one before`).toBeGreaterThan(boxes[i - 1].right);
        expect(Math.abs(boxes[i].mid - boxes[0].mid), `${at}: part ${i + 1} is on the name's line`).toBeLessThan(6);
      }
      const intro = page.locator('.nav-intro:visible');
      await expect(intro, at).toHaveCount(1);
      await expect(page.locator('.site-header .nav-intro'), `${at}: not in the bar`).toBeHidden();
      expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), at).toBe(0);
    }
  }
});

test('the menu pushes the homepage down, and drops over an inner page', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  for (const [url, below, moves] of [['/', '.nav-intro--below', true], ['/posts/', '.nav-intro--below', false]]) {
    await page.goto(url);
    const y = () => page.locator(below).evaluate((el) => el.getBoundingClientRect().top);
    const closed = await y();
    await page.locator('.nav-burger').click();
    await expect(page.locator('.nav-mobile-menu')).toBeVisible();
    await expect(page.locator('.nav-mobile-menu a')).toHaveText(['Essays', 'Topics', 'About']); // Search is the icon
    const opened = await y();
    if (moves) expect(opened).toBeGreaterThan(closed + 100);
    else expect(opened).toBe(closed);
    await page.locator('.nav-burger').click();
    await expect(page.locator('.nav-mobile-menu')).toBeHidden();
    expect(await y()).toBe(closed);
  }
});

test('with the menu open, a tap on a link below it follows the link', async ({ browser, baseURL }) => {
  const context = await browser.newContext({ baseURL, viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
  try {
    const page = await context.newPage();
    for (const url of ['/', '/posts/']) {
      for (const press of ['tap', 'click']) {
        await page.goto(url);
        await page.locator('.nav-burger')[press]();
        const link = page.locator(url === '/' ? '.home-source a' : 'main article a, main h2 a, main h3 a').last();
        await link.scrollIntoViewIfNeeded();
        const box = await link.boundingBox();
        const [x, y] = [box.x + box.width / 2, box.y + box.height / 2];
        await (press === 'tap' ? page.touchscreen.tap(x, y) : page.mouse.click(x, y));
        await expect(page, `${press} on ${url}`).toHaveURL(/\/posts\/.+/);
      }
    }
  } finally {
    await context.close();
  }
});

test('a menu opened by a tap closes when focus moves on without a key, as a screen reader moves it', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  for (const url of ['/', '/posts/']) {
    await page.goto(url);
    await page.locator('.nav-burger').click();
    await expect(page.locator('.nav-mobile-menu')).toBeVisible();
    await page.locator('main a').last().focus();
    await expect(page.locator('.nav-mobile-menu'), url).toBeHidden();
  }
});

test('without scripts the phone menu stands open, and scrolls away with the header', async ({ browser, baseURL }) => {
  const context = await browser.newContext({ baseURL, viewport: { width: 667, height: 375 }, javaScriptEnabled: false });
  try {
    const page = await context.newPage();
    for (const url of ['/', '/posts/split-your-state-by-blast-radius/']) {
      await page.goto(url);
      await expect(page.locator('.nav-mobile-menu')).toBeVisible();
      const x = (selector) => page.locator(selector).first().boundingBox().then((b) => Math.round(b.x));
      expect(await x('.nav-mobile-menu a'), url).toBe(await x('.nav-editorial-brand'));
      await expect(page.locator('.site-header')).toHaveCSS('position', 'static');
    }
  } finally {
    await context.close();
  }
});

test('the phone menu stays usable in landscape and releases keyboard focus', async ({ page }) => {
  await page.setViewportSize({ width: 640, height: 320 });
  for (const [url, next] of [['/', '.home-source a'], ['/posts/', '.sidebar-filter']]) {
    await page.goto(url);
    const toggle = page.locator('.nav-burger');
    const menu = page.locator('.nav-mobile-menu');
    await toggle.press('Enter');
    await page.keyboard.press('Tab');
    await expect(menu.locator('a').first()).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(toggle).toBeFocused();
    await expect(toggle).toHaveAttribute('aria-expanded', 'false');

    await toggle.press('Enter');
    const last = menu.locator('a').last();
    await last.focus();
    await expect(last).toBeInViewport({ ratio: 1 });
    await page.keyboard.press('Tab');
    await expect(menu).toBeHidden();
    await expect(page.locator(next).first()).toBeFocused();
  }
});

test('the phone menu marks the current page on the side the text starts from, right to left too', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/posts/');
  await page.locator('.nav-burger').click();
  const mark = () => page.locator('.nav-mobile-menu a.active').evaluate((el) => {
    const s = getComputedStyle(el);
    return [s.borderLeftWidth, s.paddingLeft, s.borderRightWidth, s.paddingRight];
  });
  expect(await mark()).toEqual(['2px', '12px', '0px', '0px']);
  await page.evaluate(() => { document.documentElement.dir = 'rtl'; });
  expect(await mark()).toEqual(['0px', '0px', '2px', '12px']);
});
