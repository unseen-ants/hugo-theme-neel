const { test, expect } = require('@playwright/test');

// Not just work, the off-the-clock journal. The
// exampleSite's content/not-just-work/_index.md lists its entries in front matter,
// and hugo.toml's [[cascade]] gives the section the Taj skin.
const URL = '/not-just-work/';

test.describe('Not just work — the journal', () => {
  test('a doc head whose label is the page <h1>, a top rule, then the entries in order', async ({ page }) => {
    await page.goto(URL);
    await expect(page.locator('h1')).toHaveCount(1);
    await expect(page.locator('h1.njw-doc-label')).toHaveText('Not just work');
    // the label is a 9px mono caption, not a display heading
    expect(await page.locator('h1').evaluate((h) => { const s = getComputedStyle(h); return [s.fontSize, s.fontStyle, s.textTransform]; }))
      .toEqual(['9px', 'normal', 'uppercase']);
    await expect(page.locator('.njw-doc-date')).toHaveText('October 2026');
    await expect(page.locator('.njw-doc-date')).toHaveAttribute('datetime', '2026-10');
    await expect(page.locator('.njw-top-rule')).toHaveCount(1);
    expect(await page.locator('.njw-entry-cat').allTextContents())
      .toEqual(['Reading', 'Books', 'Making', 'Making', 'Walking', 'Food', 'Found']);
  });

  test('entries: a sized title and note, a row of figures, a quotation', async ({ page }) => {
    await page.goto(URL);
    const titles = await page.locator('.njw-entry-title').evaluateAll((els) =>
      els.map((e) => [e.tagName, e.textContent, e.className.match(/njw-title-(\w+)/)[1], getComputedStyle(e).fontSize]));
    expect(titles).toEqual([
      ['H2', 'Marit Okonjo-Vale', 'lg', '37px'],
      ['H2', 'The pile by the bed', 'sm', '23px'],
      ['H2', 'A bookshelf', 'md', '28px'],
      ['H2', 'This site', 'md', '28px'],
      ['H2', 'Dal, properly', 'md', '28px'],
    ]);
    expect(await page.locator('.njw-run-num').allTextContents()).toEqual(['42 km', '9 walks', '11 h']);
    await expect(page.locator('blockquote.njw-entry-quote')).toHaveText('Every system is documented by the way it fails.');
    await expect(page.locator('.njw-entry-attr')).toHaveText('Ludmila R. Haverford — LRH-61, 1978');
    // notes take inline markdown, and a link in one reads like an essay's
    await expect(page.locator('.njw-entry-note em')).toHaveText('The Lamp-Keepers of Ostrow');
    const link = page.locator('.njw-entry-note a');
    await expect(link).toHaveAttribute('href', '/colophon/'); // written `../colophon/`: a relative link finds its page (render-link.html)
    expect(await link.evaluate((a) => getComputedStyle(a).color)).toBe('rgb(53, 107, 84)'); // Taj --accent #356b54
  });

  test('on Taj the column is an ivory sheet with the pietra-dura frame; on Neel a plain column', async ({ page }) => {
    await page.goto(URL);
    const sheet = () => page.evaluate(() => {
      const w = document.querySelector('.njw-wrap');
      return {
        skin: document.body.dataset.skin,
        background: getComputedStyle(w).backgroundColor,
        channel: getComputedStyle(w, '::before').borderTopStyle,
        studs: getComputedStyle(w, '::after').backgroundImage.split('radial-gradient').length - 1,
        rule: document.querySelector('.njw-top-rule').getBoundingClientRect().height,
      };
    });
    expect(await sheet()).toEqual({ skin: 'taj', background: 'rgb(248, 246, 240)', channel: 'solid', studs: 6, rule: 4 });
    await page.evaluate(() => { document.body.dataset.skin = 'neel'; });
    expect(await sheet()).toEqual({ skin: 'neel', background: 'rgba(0, 0, 0, 0)', channel: 'none', studs: 0, rule: 2 });
  });

  test('≤600: the category column narrows to 56px, titles step down, figures stay whole', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 800 });
    await page.goto(URL);
    expect(await page.locator('.njw-entry').first().evaluate((e) => getComputedStyle(e).gridTemplateColumns.split(' ')[0])).toBe('56px');
    expect(await page.locator('.njw-title-lg').evaluate((e) => getComputedStyle(e).fontSize)).toBe('30px');
    expect(await page.locator('.njw-doc-head').evaluate((e) => getComputedStyle(e).flexDirection)).toBe('column');
    // the row of figures wraps between them: each one a single line ("42 / km" before), and
    // none runs out of the entry
    const figures = await page.locator('.njw-run-num').evaluateAll((els) => els.map((e) => {
      const box = e.getBoundingClientRect();
      return {
        lines: Math.round(box.height / parseFloat(getComputedStyle(e).lineHeight)),
        over: box.right - e.closest('.njw-entry').getBoundingClientRect().right,
      };
    }));
    expect(figures.map((f) => f.lines)).toEqual([1, 1, 1]);
    expect(Math.max(...figures.map((f) => f.over))).toBeLessThanOrEqual(0);
  });

  test("the About page links here, and so does the Taj homepage's OFF THE CLOCK row", async ({ page }) => {
    await page.goto('/about/');
    await expect(page.locator(`.prose a[href="${URL}"]`)).toHaveCount(1);
    await page.goto(`${process.env.NEEL_TAJ_HOME}/`);
    await expect(page.locator('.masthead-link').first()).toHaveAttribute('href', URL);
  });
});
