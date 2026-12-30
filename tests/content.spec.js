const { test, expect } = require('@playwright/test');
const { clipboardPermissions, readClipboard } = require('./clipboard');

// The components markdown renders into a page: callouts, as the demo
// essays and the colophon use them. Their other site configurations — the shortcode against the
// alert for every type, plain quotes byte for byte, contrast on both skins — are fixture-sites.spec.js's.

const ROTATION = '/posts/rehearse-the-key-rotation/'; // Neel: an alert and the shortcode
const COLOPHON = '/colophon/'; // Taj: an alert and the shortcode

/** Each callout on the page: its class, role, label, title and its label's colour. */
const callouts = (page) => page.locator('.prose .callout').evaluateAll((els) => els.map((el) => ({
  cls: el.className,
  role: el.getAttribute('role'),
  label: el.querySelector('.callout-label').textContent.trim(),
  title: el.querySelector('.callout-title') ? el.querySelector('.callout-title').textContent : null,
  colour: getComputedStyle(el.querySelector('.callout-label')).color,
  rule: getComputedStyle(el).borderLeftColor,
})));

test.describe('callouts', () => {
  test('an essay draws an alert and a callout shortcode as callouts in their status hues (Neel)', async ({ page }) => {
    await page.goto(ROTATION);
    expect(await callouts(page)).toEqual([
      { cls: 'callout callout-warning', role: 'note', label: 'Warning', title: 'Revoke last, not first', colour: 'rgb(224, 177, 85)', rule: 'rgb(224, 177, 85)' },
      { cls: 'callout callout-tip', role: 'note', label: 'Tip', title: 'Put a date on it', colour: 'rgb(127, 191, 142)', rule: 'rgb(127, 191, 142)' },
    ]);
    // the alert's marker is gone, not printed as text
    await expect(page.locator('.prose')).not.toContainText('[!WARNING]');
    await expect(page.locator('[role="alert"]')).toHaveCount(0);
  });

  test('the colophon draws them in its Taj palette', async ({ page }) => {
    await page.goto(COLOPHON);
    await expect(page.locator('body')).toHaveAttribute('data-skin', 'taj');
    expect(await callouts(page)).toEqual([
      { cls: 'callout callout-note', role: 'note', label: 'Note', title: null, colour: 'rgb(106, 74, 140)', rule: 'rgb(106, 74, 140)' },
      { cls: 'callout callout-tip', role: 'note', label: 'Tip', title: 'Either syntax', colour: 'rgb(40, 96, 52)', rule: 'rgb(40, 96, 52)' },
    ]);
  });

  test("in plain text a callout's label and title are two words, and the label sits on the title's baseline", async ({ page }) => {
    await page.goto(ROTATION);
    const head = await page.locator('.prose .callout').first().evaluate((el) => {
      const h = el.querySelector('.callout-head');
      // a zero-size inline-block sits on its line's baseline: one at the end of the label's text, one of the title's
      const mark = (parent) => {
        const m = document.createElement('span');
        m.style.cssText = 'display:inline-block;width:0;height:0';
        parent.append(m);
        return m.getBoundingClientRect().top;
      };
      return { text: h.textContent.replace(/\s+/g, ' ').trim(), baselines: Math.abs(mark(el.querySelector('.callout-label')) - mark(el.querySelector('.callout-title'))) };
    });
    expect(head.text).toBe('Warning Revoke last, not first');
    expect(head.baselines, 'label and title baselines apart by').toBeLessThan(1);
  });

  test('a callout sits in the prose column and its text is the prose face, a size down', async ({ page }) => {
    await page.goto(ROTATION);
    const box = await page.locator('.prose .callout').first().evaluate((el) => {
      const prose = el.closest('.prose').getBoundingClientRect();
      const r = el.getBoundingClientRect();
      const p = getComputedStyle(el.querySelector('.callout-body p'));
      const label = getComputedStyle(el.querySelector('.callout-label'));
      return {
        inColumn: r.left >= prose.left - 0.5 && r.right <= prose.right + 0.5,
        body: [p.fontFamily.split(',')[0].replace(/"/g, ''), p.fontSize],
        label: [label.fontFamily.split(',')[0].replace(/"/g, ''), label.textTransform],
        title: getComputedStyle(el.querySelector('.callout-title')).fontStyle,
      };
    });
    expect(box).toEqual({ inColumn: true, body: ['Anek Latin', '16px'], label: ['JetBrains Mono', 'uppercase'], title: 'italic' });
  });
});

test.describe('the type', () => {
  // One family for headings, one for text, one for code and small labels, on every page and either skin; the
  // homepage's one large line has its own.
  test('every page is set in the theme\'s own families, and each face it asks for loads', async ({ page }) => {
    for (const url of ['/', '/posts/', '/posts/the-error-message-is-the-interface/', '/posts/cost-per-order-not-cost-per-month/', '/topics/', '/tags/platform/', '/about/', '/now/', '/not-just-work/', '/authors/mira-castellan/', '/search/', '/404.html']) {
      await page.goto(url);
      const { families, headings, failed } = await page.evaluate(async () => {
        await document.fonts.ready;
        const face = (el) => getComputedStyle(el).fontFamily.split(',')[0].replace(/"/g, '');
        const text = [...document.body.querySelectorAll('*')].filter((el) => !/^(SCRIPT|STYLE|NOSCRIPT)$/.test(el.tagName) && [...el.childNodes].some((n) => n.nodeType === 3 && n.data.trim()));
        return {
          families: [...new Set(text.map(face))],
          headings: [...new Set([...document.querySelectorAll('h1:not(.home-line, .njw-doc-label), h2:not(.visually-hidden)')].map(face))],
          failed: [...document.fonts].filter((f) => f.status === 'error').map((f) => f.family),
        };
      });
      expect(families.filter((f) => !['Yrsa', 'Anek Latin', 'JetBrains Mono', ...(url === '/' ? ['Eczar'] : [])].includes(f)), url).toEqual([]);
      expect(headings.filter((f) => f !== 'Yrsa'), `${url}: its headings`).toEqual([]);
      expect(failed, url).toEqual([]);
    }
  });
});

test.describe('the running text', () => {
  for (const width of [1440, 390]) {
    test(`an essay's and a page's paragraphs and lists are 18px at ${width}px`, async ({ page }) => {
      await page.setViewportSize({ width, height: 900 });
      let lists = 0;
      for (const url of ['/posts/the-error-message-is-the-interface/', '/about/', '/colophon/']) {
        await page.goto(url);
        const text = await page.locator('.prose > :is(p:not([class]), ol, ul)').evaluateAll((els) => els.map((el) => [el.tagName, getComputedStyle(el).fontSize, getComputedStyle(el).lineHeight]));
        expect(text.length, url).toBeGreaterThan(0);
        expect(text.filter(([, size, line]) => size !== '18px' || line !== '30.6px'), url).toEqual([]);
        lists += text.filter(([tag]) => tag !== 'P').length;
      }
      expect(lists, 'a list among them').toBeGreaterThan(0);
    });
  }
});

test.describe('quotations', () => {
  // A pull-quote holds its text bare, `<blockquote>An error message is…</blockquote>`, styled by
  // `.prose blockquote` (Yrsa italic 24px). Markdown always wraps a quote's text in <p>, and base.css's
  // element rule on p set it back in the body face (Anek Latin, upright, 17px). The text takes the quote's
  // face.
  test("a markdown quotation's text reads in the pull-quote's face", async ({ page }) => {
    await page.goto('/posts/the-error-message-is-the-interface/');
    const faces = await page.locator('.prose blockquote').first().evaluate((q) => {
      const face = (el) => {
        const cs = getComputedStyle(el);
        return [cs.fontFamily.split(',')[0].replace(/"/g, ''), cs.fontStyle, cs.fontSize, cs.lineHeight, cs.color];
      };
      return { quote: face(q), text: face(q.querySelector('p')) };
    });
    expect(faces.quote).toEqual(['Yrsa', 'italic', '24px', '30.72px', 'rgb(210, 198, 174)']);
    expect(faces.text).toEqual(faces.quote);
  });

  test("a quotation of several paragraphs keeps them a line apart, and its last one sits on the quote's padding", async ({ page }) => {
    await page.goto('/posts/the-error-message-is-the-interface/');
    const margins = await page.locator('.prose blockquote').first().evaluate((q) => {
      const p = document.createElement('p');
      p.textContent = 'A second paragraph.';
      q.append(p); // the demo's quote has one; give it a second
      return [...q.querySelectorAll('p')].map((el) => getComputedStyle(el).marginBottom);
    });
    expect(margins).toEqual(['14.4px', '0px']);
  });
});

test.describe('code-copy', { tag: '@clipboard' }, () => {
  const IAC = '/posts/split-your-state-by-blast-radius/'; // Neel: one HCL block
  const HCL = '# One state per blast radius: a bad apply here can only reach what lives here.\nterraform {\n  backend "s3" {\n    bucket       = "example-org-tfstate"\n    key          = "payments/production/network.tfstate"\n    region       = "eu-west-1"\n    use_lockfile = true\n  }\n}';
  test.use({ permissions: async ({ browserName }, use) => use(clipboardPermissions(browserName)) });

  test('every code block gets a copy button, on its wrapper and not inside the scrolling well', async ({ page }) => {
    await page.goto(IAC);
    const blocks = await page.locator('.prose .highlight').evaluateAll((els) => els.map((el) => {
      const button = el.querySelector(':scope > .code-copy');
      if (!button) return null;
      const w = el.getBoundingClientRect();
      const b = button.getBoundingClientRect();
      return {
        name: button.getAttribute('aria-label'),
        type: button.getAttribute('type'),
        inset: [Math.round(w.right - b.right), Math.round(b.top - w.top)],
        size: [Math.round(b.width), Math.round(b.height)],
        inWell: !!button.closest('pre'),
        roomInWell: getComputedStyle(el.querySelector('pre')).paddingRight,
      };
    }));
    expect(blocks).toEqual([{ name: 'Copy code', type: 'button', inset: [8, 8], size: [30, 30], inWell: false, roomInWell: '46px' }]);
  });

  test('a click copies the code as written, turns the button accent with a check, and says so', async ({ page }) => {
    await page.goto(IAC);
    const button = page.locator('.code-copy');
    await expect(button.locator('.code-copy-done')).toBeHidden();
    await button.click();
    await expect(button).toHaveClass(/is-copied/);
    expect(await readClipboard(page), 'the code, with no final newline').toBe(HCL);
    await expect(button.locator('.code-copy-done')).toBeVisible();
    await expect(button.locator('.code-copy-icon')).toBeHidden();
    await expect(button).toHaveCSS('color', 'rgb(200, 113, 74)');
    await expect(page.locator('[role="status"]')).toHaveText('Copied');
    // …and two seconds later it's a copy button again, the status line empty
    await expect(button).not.toHaveClass(/is-copied/, { timeout: 4000 });
    await expect(page.locator('[role="status"]')).toHaveText('');
  });

  test('the keyboard reaches it after the well, and Enter copies', async ({ page }) => {
    await page.goto(IAC);
    await page.locator('.prose .highlight pre').focus(); // Hugo's tabindex="0": the well scrolls from the keyboard
    await page.keyboard.press('Tab');
    await expect(page.locator('.code-copy')).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(page.locator('.code-copy')).toHaveClass(/is-copied/);
    expect(await readClipboard(page)).toBe(HCL);
  });

  test('a generic page has it too, in its skin (the colophon, Taj); a page without code loads none of it', async ({ page }) => {
    await page.goto('/colophon/');
    await expect(page.locator('.prose .code-copy')).toHaveCount(2); // the YAML and the Markdown sample
    await page.locator('.code-copy').first().click();
    await expect(page.locator('.code-copy').first()).toHaveCSS('color', 'rgb(53, 107, 84)');
    expect(await readClipboard(page)).toBe('---\ntitle: "Colophon"\nskin: taj\n---');
    await page.goto('/about/');
    await expect(page.locator('script[src*="code-copy"]')).toHaveCount(0);
    await expect(page.locator('#code-copy-template')).toHaveCount(0);
  });

  test('the button is no part of the indexed content', async ({ page }) => {
    await page.goto(IAC);
    // the template sits after <main> (its text never reaches the index), and the buttons are added by script
    expect(await page.locator('#code-copy-template').evaluate((t) => !!t.closest('main'))).toBe(false);
    const html = await (await page.request.get(IAC)).text();
    expect(html.match(/class="code-copy"/g)).toHaveLength(1); // the template's, and no other
  });
});

test.describe('tables', () => {
  const COST = '/posts/cost-per-order-not-cost-per-month/'; // a four-column table, its amounts right-aligned

  test('a markdown table is plain: a mono-caps head, hairline rows, no box', async ({ page }) => {
    await page.goto(COST);
    const look = await page.locator('.prose .table-wrap table').evaluate((table) => {
      const cs = (el) => getComputedStyle(el);
      const face = (el) => cs(el).fontFamily.split(',')[0].replace(/"/g, '');
      const th = table.querySelector('th');
      const rows = [...table.querySelectorAll('tbody tr')];
      const prose = table.closest('.prose').getBoundingClientRect();
      const t = table.getBoundingClientRect();
      return {
        // the full column, edge to edge: the scroll box's 4px of ring room is taken back by its margins
        fills: Math.abs(t.left - prose.left) < 0.5 && Math.abs(t.right - prose.right) < 0.5,
        numerals: cs(table).fontVariantNumeric,
        box: [cs(table).borderTopStyle, cs(table).backgroundColor],
        head: [face(th), cs(th).fontSize, cs(th).textTransform, cs(th).color, cs(th).borderBottomColor],
        cell: [face(rows[0].cells[0]), cs(rows[0].cells[0]).fontSize, cs(rows[0].cells[0]).color],
        rules: rows.map((r) => cs(r.cells[0]).borderBottomWidth),
        amounts: [...table.querySelectorAll('tr > :nth-child(2)')].map((c) => cs(c).textAlign),
      };
    });
    expect(look).toEqual({
      fills: true,
      numerals: 'tabular-nums',
      box: ['none', 'rgba(0, 0, 0, 0)'],
      head: ['JetBrains Mono', '10px', 'uppercase', 'rgb(154, 141, 110)', 'rgba(240, 232, 216, 0.13)'],
      cell: ['Anek Latin', '15px', 'rgb(210, 198, 174)'],
      rules: ['1px', '1px', '1px', '0px'], // between the rows, none under the last
      amounts: ['right', 'right', 'right', 'right', 'right'], // Hugo's own alignment, head and cells
    });
  });

  test('its scroll box stays a named region in the tab order, room for rings either side, none above or below', async ({ page }) => {
    await page.goto(COST);
    const wrap = page.locator('.prose .table-wrap');
    await expect(wrap).toHaveAttribute('role', 'region');
    await expect(wrap).toHaveAttribute('aria-label', 'Table 1');
    await expect(wrap).toHaveAttribute('tabindex', '0');
    await wrap.focus();
    expect(await wrap.evaluate((el) => el.matches(':focus-visible'))).toBe(true);
    await expect(wrap).toHaveCSS('outline-style', 'solid');
    await expect(wrap).toHaveCSS('outline-offset', '2px');
    // 4px either side (its margins take it back: the table stays on the column), none above or below, where
    // other rules set the box's margins and a padding there would move the table
    expect(await wrap.evaluate((el) => ['Left', 'Right', 'Top', 'Bottom'].map((s) => getComputedStyle(el)[`padding${s}`]))).toEqual(['4px', '4px', '0px', '0px']);
  });
});
