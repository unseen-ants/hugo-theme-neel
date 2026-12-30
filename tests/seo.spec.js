const { test, expect } = require('@playwright/test');

// What layouts/_partials/head.html says to a crawler, as the exampleSite renders it: the title, the canonical
// link, the description, Open Graph and Twitter cards, JSON-LD, robots, keywords, the feed's alternate link, the
// icons — and Hugo's own sitemap.xml and robots.txt. Read from the DOM, as a crawler reads it. The cases the
// demo can't reach (a share image, noindex, dateless and nasty pages, the long description, keywords, icons) are
// fixture-sites.spec.js's; the 404's head is notfound.spec.js's.
const SITE = 'Mira Castellan'; // the exampleSite's title (and its author, and its brand)
const TAGLINE = 'Essays on systems, teams, and the quiet work';
const SITE_DESCRIPTION = "A writer's notebook on engineering, leadership, and the texture of everyday systems.";
const ESSAY = '/posts/the-error-message-is-the-interface/'; // one author, two tags, a summary, a date
const ESSAY_TITLE = 'The Error Message Is the Interface';
const ESSAY_SUMMARY = 'Most engineers meet your platform only when something fails. What the failure says, and whether it says what to do next, is the product they actually use.';
const COAUTHORED = '/posts/rehearse-the-key-rotation/'; // two authors, in a series
const ESSAYS = [
  '/posts/your-calendar-is-your-strategy/', '/posts/split-your-state-by-blast-radius/', COAUTHORED, ESSAY, '/posts/cost-per-order-not-cost-per-month/',
];
// one of each kind of page the theme writes a head for
const KINDS = {
  'the home page': '/',
  'an essay': ESSAY,
  'a generic page': '/about/',
  'a dateless generic page': '/contact/',
  'a section': '/posts/',
  'a tag page': '/tags/platform/',
  'an author page': '/authors/devan-rao/',
  'the tags index': '/tags/',
};
const ISO_DATETIME = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(Z|[+-]\d{2}:\d{2})$/;
const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

/** A page's <head> as a crawler sees it. An invalid JSON-LD block throws here, failing the test that asked. */
async function head(page, url) {
  const response = await page.goto(url);
  expect(response.status(), `${url} loads`).toBe(200);
  const raw = await page.evaluate(() => ({
    title: document.title,
    titles: document.head.querySelectorAll('title').length,
    meta: [...document.head.querySelectorAll('meta')].map((m) => [m.getAttribute('name') ?? m.getAttribute('property'), m.getAttribute('content')]).filter(([key]) => key),
    links: [...document.head.querySelectorAll('link')].map((l) => ({ rel: l.getAttribute('rel'), href: l.getAttribute('href'), type: l.getAttribute('type'), title: l.getAttribute('title') })),
    ld: [...document.head.querySelectorAll('script[type="application/ld+json"]')].map((s) => s.textContent),
  }));
  const all = (key) => raw.meta.filter(([k]) => k === key).map(([, v]) => v);
  return {
    url: page.url(),
    title: raw.title,
    titles: raw.titles,
    all,
    /** the one value of a meta tag, or undefined; two of them is a failure */
    meta: (key) => {
      expect(all(key).length, `${url}: at most one ${key}`).toBeLessThanOrEqual(1);
      return all(key)[0];
    },
    links: (rel) => raw.links.filter((l) => l.rel === rel),
    ld: raw.ld.map((text) => JSON.parse(text)),
  };
}

test.describe('<title>', () => {
  test('the home page names the site and its tagline; every other page its own title, then the site', async ({ page }) => {
    for (const [url, title] of [
      ['/', `${SITE} — ${TAGLINE}`],
      [ESSAY, `${ESSAY_TITLE} — ${SITE}`],
      ['/about/', `About — ${SITE}`],
      ['/posts/', `Essays — ${SITE}`],
      ['/tags/platform/', `Platform Engineering — ${SITE}`], // the tag page's own title, not the tag
      ['/series/field-notes/', `Field Notes — ${SITE}`],
      ['/authors/devan-rao/', `Devan Rao — ${SITE}`],
    ]) {
      const h = await head(page, url);
      expect(h.title, url).toBe(title);
      expect(h.titles, `${url}: one <title>`).toBe(1);
    }
  });
});

test.describe('canonical and og:url', () => {
  for (const [kind, url] of Object.entries(KINDS)) {
    test(`${kind}: one canonical link, absolute, the page's own URL — and og:url the same`, async ({ page }) => {
      const h = await head(page, url);
      const canonical = h.links('canonical');
      expect(canonical).toHaveLength(1);
      expect(canonical[0].href).toBe(h.url); // absolute, and where the browser is
      expect(h.meta('og:url')).toBe(canonical[0].href);
    });
  }
});

test.describe('description', () => {
  test('an essay takes its summary; the section and a term page their own text; the home page the site description', async ({ page }) => {
    for (const [url, description] of [
      [ESSAY, ESSAY_SUMMARY],
      ['/posts/', 'Writing on platforms, security, leadership, and the small decisions that compound.'],
      ['/', SITE_DESCRIPTION],
      ['/tags/', SITE_DESCRIPTION], // a page with nothing to say takes the site's
    ]) {
      const h = await head(page, url);
      expect(h.meta('description'), url).toBe(description);
      expect(h.meta('og:description'), `${url}: og`).toBe(description);
      expect(h.meta('twitter:description'), `${url}: twitter`).toBe(description);
    }
  });

  test('a page with no summary takes the plain text of its content, cut at 160 characters with an ellipsis (og and twitter at 200)', async ({ page }) => {
    const h = await head(page, '/about/');
    const short = h.meta('description');
    expect(short.endsWith(' …')).toBe(true);
    expect(short.length).toBeGreaterThan(120); // an entity (&rsquo;) counts for its whole name in the cut, so a little under 160 is the cut
    expect(short.length).toBeLessThanOrEqual(162);
    expect(short).not.toMatch(/<[a-z]/i); // plain text: no tags from the markdown
    const long = h.meta('og:description');
    expect(long.length).toBeGreaterThan(short.length);
    expect(long.length).toBeLessThanOrEqual(202);
    expect(h.meta('twitter:description')).toBe(long);
    expect(long.startsWith(short.slice(0, 100))).toBe(true); // the same text, further on
  });

  test("a description is trimmed, its whitespace plain: one taken from a page's own text no longer ends with a newline (the authors index, an author's page, the series index)", async ({ page }) => {
    for (const url of ['/', '/posts/', ESSAY, '/about/', '/now/', '/tags/platform/', '/authors/', '/authors/devan-rao/', '/series/', '/series/field-notes/']) {
      const h = await head(page, url);
      for (const key of ['description', 'og:description', 'twitter:description']) {
        expect(h.meta(key), `${url}: ${key}`).toBe(h.meta(key).trim().replace(/\s+/g, ' '));
      }
    }
    for (const [url, description] of [
      ['/authors/', 'The people writing here — the site author and the occasional guest.'],
      ['/series/', 'Essays written to be read in order — each series collects a run of related pieces.'],
    ]) {
      const h = await head(page, url);
      for (const key of ['description', 'og:description', 'twitter:description']) expect(h.meta(key), `${url}: ${key}`).toBe(description);
    }
  });
});

test.describe('Open Graph and Twitter cards', () => {
  test('every page: the site name, its own title (the home page the site name alone), a summary card and no image the site never set', async ({ page }) => {
    for (const [kind, url] of Object.entries(KINDS)) {
      const h = await head(page, url);
      const title = url === '/' ? SITE : await page.evaluate(() => document.title.replace(/ — .*$/, ''));
      expect(h.meta('og:site_name'), `${kind}: og:site_name`).toBe(SITE);
      expect(h.meta('og:title'), `${kind}: og:title`).toBe(title);
      expect(h.meta('twitter:title'), `${kind}: twitter:title`).toBe(title);
      expect(h.meta('twitter:card'), `${kind}: the card without an image`).toBe('summary');
      expect(h.all('og:image'), `${kind}: no og:image`).toEqual([]);
      expect(h.all('twitter:image'), `${kind}: no twitter:image`).toEqual([]);
    }
  });

  test('og:type: an essay or a generic page is an article, the rest are websites', async ({ page }) => {
    for (const [kind, url] of Object.entries(KINDS)) {
      const isPage = ['an essay', 'a generic page', 'a dateless generic page'].includes(kind);
      expect((await head(page, url)).meta('og:type'), kind).toBe(isPage ? 'article' : 'website');
    }
  });

  test('og:locale is on every page as Open Graph writes it, language_TERRITORY: the demo\'s locale "en-us" is "en_US"', async ({ page }) => {
    for (const [kind, url] of Object.entries(KINDS)) expect((await head(page, url)).meta('og:locale'), kind).toBe('en_US');
  });

  test('an essay: when it was published and last changed in ISO 8601, and one article:tag per tag in order; nothing of the kind elsewhere', async ({ page }) => {
    const essay = await head(page, ESSAY);
    expect(essay.meta('article:published_time')).toBe('2024-11-13T00:00:00Z');
    expect(essay.meta('article:published_time')).toMatch(ISO_DATETIME);
    expect(essay.meta('article:modified_time')).toMatch(ISO_DATETIME);
    expect(essay.all('article:tag')).toEqual(['Platform', 'Developer Experience']);
    for (const url of ['/', '/posts/', '/tags/platform/', '/authors/devan-rao/']) {
      const h = await head(page, url);
      for (const key of ['article:published_time', 'article:modified_time', 'article:tag']) expect(h.all(key), `${url}: ${key}`).toEqual([]);
    }
  });

  test('a page with no date says no date: no article time, and no date in its JSON-LD', async ({ page }) => {
    const h = await head(page, '/contact/'); // the exampleSite's bare generic page: no date, no lastmod
    expect(h.all('article:published_time')).toEqual([]);
    expect(h.all('article:modified_time')).toEqual([]);
    expect(h.ld).toHaveLength(1);
    expect(h.ld[0]['@type']).toBe('Article');
    expect(h.ld[0]).not.toHaveProperty('datePublished');
    expect(h.ld[0]).not.toHaveProperty('dateModified');
  });
});

test.describe('JSON-LD', () => {
  test('the home page is one WebSite: its name, absolute URL and description', async ({ page }) => {
    const h = await head(page, '/');
    expect(h.ld).toHaveLength(1);
    expect(h.ld[0]).toEqual({ '@context': 'https://schema.org', '@type': 'WebSite', name: SITE, url: expect.stringMatching(/^https?:\/\/[^/]+\/$/), description: SITE_DESCRIPTION });
    expect(h.ld[0].url).toBe(h.links('canonical')[0].href);
  });

  test('an essay is one Article: headline, author with a page, ISO dates, publisher and its own URL', async ({ page }) => {
    const h = await head(page, ESSAY);
    expect(h.ld).toHaveLength(1);
    const [article] = h.ld;
    expect(article['@context']).toBe('https://schema.org');
    expect(article['@type']).toBe('Article');
    expect(article.headline).toBe(ESSAY_TITLE);
    expect(article.author).toEqual([{ '@type': 'Person', name: SITE, url: expect.stringMatching(/\/authors\/mira-castellan\/$/) }]);
    expect(article.datePublished).toBe('2024-11-13');
    expect(article.datePublished).toMatch(ISO_DATE);
    expect(article.dateModified).toMatch(ISO_DATE);
    expect(article.publisher).toEqual({ '@type': 'Organization', name: SITE });
    expect(article.mainEntityOfPage).toBe(h.links('canonical')[0].href);
    expect(article, 'the demo names no share image, so there is no image').not.toHaveProperty('image');
    expect(h.all('og:image')).toEqual([]);
  });

  test('every author of a multi-author essay is in it, in order, with an author page — and in the author meta tag', async ({ page }) => {
    const h = await head(page, COAUTHORED);
    expect(h.ld).toHaveLength(1);
    expect(h.ld[0].author.map((a) => [a['@type'], a.name, new URL(a.url).pathname])).toEqual([
      ['Person', 'Mira Castellan', '/authors/mira-castellan/'],
      ['Person', 'Devan Rao', '/authors/devan-rao/'],
    ]);
    expect(h.meta('author')).toBe('Mira Castellan, Devan Rao');
  });

  test('a generic page is an Article by the site author; a list, a tag page and an author page have none', async ({ page }) => {
    const about = await head(page, '/about/');
    expect(about.ld).toHaveLength(1);
    expect(about.ld[0]['@type']).toBe('Article');
    expect(about.ld[0].author).toEqual({ '@type': 'Person', name: SITE });
    expect(about.ld[0].datePublished).toBe('2026-05-12');
    for (const url of ['/posts/', '/tags/platform/', '/authors/devan-rao/', '/tags/', '/series/']) expect((await head(page, url)).ld, url).toEqual([]);
  });
});

// Said before any stylesheet, so the browser paints the ground dark from the start, and Dark Reader, which reads a page
// caught before its CSS as white and darkens it again, leaves it alone. It trusts color-scheme only when it is exactly
// dark, light, only dark or only light (getDeclaredDarkTheme, src/inject/detector.ts), so the Neel homepage, which follows
// the device, carries its lock. A Taj page says nothing.
test.describe('the colour scheme', () => {
  const declared = (page) => page.evaluate(() => ({
    scheme: [...document.querySelectorAll('meta[name="color-scheme"]')].map((m) => m.content),
    lock: document.querySelectorAll('meta[name="darkreader-lock"]').length,
    // before the first stylesheet, so nothing can be checked before it
    early: [...document.head.children].findIndex((el) => el.matches('meta[name="color-scheme"]'))
      < [...document.head.children].findIndex((el) => el.matches('link[rel="stylesheet"], style')),
  }));
  for (const [url, scheme, lock] of [
    ['/', ['light dark'], 1],
    ['/posts/', ['dark'], 0], ['/posts/say-no-in-writing/', ['dark'], 0], ['/topics/', ['dark'], 0], ['/tags/', ['dark'], 0],
    ['/about/', ['dark'], 0], ['/search/', ['dark'], 0], ['/404.html', ['dark'], 0],
    ['/not-just-work/', [], 0], // the Taj section
  ]) {
    test(`${url} declares ${scheme.length ? scheme[0] : 'nothing'}${lock ? ', and locks Dark Reader out' : ''}`, async ({ page }) => {
      await page.goto(url);
      const got = await declared(page);
      expect({ scheme: got.scheme, lock: got.lock }).toEqual({ scheme, lock });
      if (scheme.length) expect(got.early, 'before the stylesheets').toBe(true);
    });
  }
});

test.describe('robots, keywords, feed and icons', () => {
  test('robots: index, follow, on every page — no noindex unless a site or a page asks', async ({ page }) => {
    for (const [kind, url] of Object.entries(KINDS)) expect((await head(page, url)).meta('robots'), kind).toBe('index, follow');
  });

  test('keywords: an essay names its tags; a page with none, no keywords tag at all', async ({ page }) => {
    expect((await head(page, ESSAY)).meta('keywords')).toBe('Platform, Developer Experience');
    expect((await head(page, COAUTHORED)).meta('keywords')).toBe('Security, Incident Response');
    for (const url of ['/', '/posts/', '/about/', '/tags/platform/']) expect((await head(page, url)).all('keywords'), url).toEqual([]);
  });

  test('the feed: the home page, a section and a tag page each link their own, absolute, titled with the site', async ({ page }) => {
    for (const [url, feed] of [['/', '/index.xml'], ['/posts/', '/posts/index.xml'], ['/tags/platform/', '/tags/platform/index.xml'], ['/authors/devan-rao/', '/authors/devan-rao/index.xml']]) {
      const alternates = (await head(page, url)).links('alternate');
      expect(alternates, url).toHaveLength(1);
      expect(alternates[0].type).toBe('application/rss+xml');
      expect(alternates[0].title).toBe(SITE);
      expect(new URL(alternates[0].href).pathname, url).toBe(feed);
      expect(alternates[0].href, `${url}: absolute`).toMatch(/^https?:\/\//);
    }
    for (const url of [ESSAY, '/about/']) expect((await head(page, url)).links('alternate'), `${url}: a single page has no feed`).toEqual([]);
  });

  test("the favicon is the site's, a path under the site; no apple-touch-icon until one is set", async ({ page }) => {
    const h = await head(page, '/');
    expect(h.links('icon').map((l) => l.href)).toEqual(['/favicon.svg']);
    expect(h.links('apple-touch-icon')).toEqual([]);
  });
});

test.describe('sitemap.xml and robots.txt', () => {
  test('the sitemap lists the home page, every essay and every generic page once, each URL absolute, the dated ones with an ISO lastmod', async ({ request }) => {
    const res = await request.get('/sitemap.xml');
    expect(res.ok()).toBeTruthy();
    const xml = await res.text();
    expect(xml).toContain('<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"');
    const entries = [...xml.matchAll(/<url>\s*<loc>([^<]*)<\/loc>(?:\s*<lastmod>([^<]*)<\/lastmod>)?/g)].map(([, loc, lastmod]) => ({ loc, lastmod }));
    expect(entries.length, 'every <url> was read').toBe(xml.match(/<url>/g).length);
    const locs = entries.map((e) => e.loc);
    expect(new Set(locs).size, 'no URL twice').toBe(locs.length);
    for (const loc of locs) expect(loc, 'every <loc> is absolute').toMatch(/^https?:\/\/[^/]+\//);
    const paths = locs.map((loc) => new URL(loc).pathname);
    for (const path of ['/', ...ESSAYS, '/about/', '/now/', '/colophon/', '/contact/', '/posts/', '/tags/platform/', '/authors/devan-rao/']) {
      expect(paths, `${path} is listed`).toContain(path);
    }
    expect(paths, 'the error page is not').not.toContain('/404.html');
    for (const essay of ESSAYS) expect(entries[paths.indexOf(essay)].lastmod ?? 'no lastmod', `${essay}: dated`).toMatch(ISO_DATETIME);
    for (const { loc, lastmod } of entries) if (lastmod) expect(lastmod, `${loc}: lastmod`).toMatch(ISO_DATETIME);
  });

  test("robots.txt is Hugo's own, as enableRobotsTXT asks: every crawler is let in", async ({ request }) => {
    const res = await request.get('/robots.txt');
    expect(res.ok()).toBeTruthy();
    const text = await res.text();
    expect(text).toContain('User-agent: *');
    expect(text).not.toMatch(/^\s*Disallow:\s*\/\s*$/m); // not the whole site
  });
});
