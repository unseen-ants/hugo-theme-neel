const { test, expect } = require('@playwright/test');
const { clipboardPermissions, readClipboard } = require('./clipboard');
const { execFileSync, spawnSync } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');

// Regression guards for failures that only appear on a DIFFERENT site config than
// the exampleSite — so they can't be driven through the browser suite at all.
// Each builds a throwaway Hugo site against this theme and asserts on the output.
//
// These exist because of a BLOCKING bug of exactly this shape: a nil taxonomy
// aborted the whole build, and every browser test kept passing because the
// exampleSite always has tags. Automated here so it can't come back silently.

const THEME_ROOT = path.resolve(__dirname, '..');
const HUGO = process.env.HUGO_BIN || 'hugo';

/** Whether the Hugo under test is at least `version` ('0.166.0'), as Hugo's own `ge` reads it. The tests that compare the
 *  theme's copies of Hugo's own markup with a theme-less build need it where Hugo, or the Goldmark it ships, changed that
 *  markup between releases. The version is read once, from `${HUGO} version`, the first time a test asks.
 *  `hugo version` prints `hugo v0.168.0-<commit>+extended …` for a release, so the commit after the numbers is no pre-release;
 *  `v0.169.0-DEV` (or `-rc.1`) is one, and `ge` ranks a pre-release below its own release: a 0.162.0-DEV is not yet at least 0.162.0. */
let hugoVersion;
function hugoAtLeast(version) {
  if (!hugoVersion) {
    const found = /\bv(\d+)\.(\d+)\.(\d+)(?:-([^\s+]+))?/.exec(execFileSync(HUGO, ['version'], { encoding: 'utf8' }));
    if (!found) throw new Error(`cannot read a version from \`${HUGO} version\``);
    const preRelease = (found[4] || '').replace(/(^|-)[0-9a-f]{7,}$/, ''); // the commit, whole or short, a release build stamps in
    hugoVersion = [...found.slice(1, 4).map(Number), preRelease];
  }
  const wanted = version.split('.').map(Number);
  const at = wanted.findIndex((part, i) => part !== hugoVersion[i]);
  return at === -1 ? !hugoVersion[3] : hugoVersion[at] > wanted[at];
}

/** Build a throwaway site against this theme (a production build, unless `args` say otherwise). `themeRoot` is
 *  the theme's folder, this repository's unless a test builds against a changed copy.
 *  Returns { ok, stderr, log, read(relPath) }: `stderr` is Hugo's output when the build failed, `log` always. */
function buildSite({ config, files = {}, args = [], themeRoot = THEME_ROOT }) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'neel-fixture-'));
  fs.mkdirSync(path.join(dir, 'content'), { recursive: true });
  fs.mkdirSync(path.join(dir, 'themes'), { recursive: true });
  fs.symlinkSync(themeRoot, path.join(dir, 'themes', 'neel'));
  fs.writeFileSync(path.join(dir, 'hugo.toml'), config);
  for (const [rel, body] of Object.entries(files)) {
    const dest = path.join(dir, rel);
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    fs.writeFileSync(dest, body);
  }
  // --panicOnWarning, not --quiet: --quiet hides WARN lines, so a template that
  // warns on some site configuration would otherwise pass silently.
  const run = spawnSync(HUGO, ['--panicOnWarning', ...args], { cwd: dir, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
  const log = `${run.stdout || ''}${run.stderr || ''}`;
  const ok = run.status === 0;
  const stderr = ok ? '' : log || String(run.error);
  return {
    ok,
    stderr,
    log,
    dir,
    read: (rel) => fs.readFileSync(path.join(dir, 'public', rel), 'utf8'),
    cleanup: () => fs.rmSync(dir, { recursive: true, force: true }),
  };
}

/** Every built HTML file under public/, as [relPath, html]. */
const allHTML = (site) =>
  fs.readdirSync(path.join(site.dir, 'public'), { recursive: true })
    .filter((f) => f.endsWith('.html'))
    .map((f) => [f, site.read(f)]);

/** A copy of the theme for a test to change: `edit(dir)` is handed its folder. Returns { dir, cleanup }. */
function themeCopy(edit) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'neel-theme-'));
  for (const entry of ['layouts', 'assets', 'i18n', 'static', 'archetypes', 'theme.toml', 'hugo.toml', 'go.mod']) {
    fs.cpSync(path.join(THEME_ROOT, entry), path.join(dir, entry), { recursive: true });
  }
  edit(dir);
  return { dir, cleanup: () => fs.rmSync(dir, { recursive: true, force: true }) };
}

/** The theme with the call to baseof's "paginate" block taken out — as it stood before a paginated list's pages
 *  named themselves, every layout's own `define "paginate"` left unused. */
const themeWithoutPaginateBlock = () => themeCopy((dir) => {
  const baseof = path.join(dir, 'layouts/baseof.html');
  const call = '{{- block "paginate" . }}{{ end -}}';
  const text = fs.readFileSync(baseof, 'utf8');
  if (text.split(call).length !== 2) throw new Error(`layouts/baseof.html should call the paginate block exactly once, as ${call}`);
  fs.writeFileSync(baseof, text.replace(call, ''));
});

/** The theme without its own sitemap.xml: Hugo's embedded template, which layouts/sitemap.xml is a copy of, in the shape of
 *  whichever Hugo builds. */
const themeWithoutSitemap = () => themeCopy((dir) => fs.rmSync(path.join(dir, 'layouts/sitemap.xml')));

/** Serve a built fixture's public/ at http://fixture.test/ for the few checks that
 *  need computed styles. No server: Playwright answers each request from disk. A
 *  late request (the favicon) can land after the test has deleted the fixture, so
 *  a file that vanished mid-read is answered with a 404 rather than failing the test. `origin`
 *  https://fixture.test makes it a secure context, which the Clipboard API needs. */
async function servePublic(page, site, origin = 'http://fixture.test') {
  await page.route(`${origin}/**`, (route) => {
    let rel = decodeURIComponent(new URL(route.request().url()).pathname);
    if (rel.endsWith('/')) rel += 'index.html';
    const file = path.join(site.dir, 'public', rel);
    const missing = () => route.fulfill({ status: 404, body: '' }).catch(() => {});
    return fs.existsSync(file) ? route.fulfill({ path: file }).catch(missing) : missing();
  });
}

const BASE = 'baseURL = "https://example.org/"\ntitle = "Fixture"\ntheme = "neel"\n';
/** Appended to a config: the whole site on the Taj skin, whose homepage (hero, masthead, essay list, colophon) is its own. */
const TAJ = '[params.skin]\n  default = "taj"\n';

test.describe('other site configurations', () => {
  test('builds with no `tags` taxonomy at all (nil seq must not reach `first`)', () => {
    // `site.Taxonomies.tags` is nil here, and `first` REJECTS a nil seq — which
    // aborts the entire build, not just the page. The 404's topic-pill fallback
    // and home/topics-block.html both hit this.
    const files = { 'content/topics/_index.md': '---\ntitle: "Topics"\n---\n' };
    const site = buildSite({ config: `${BASE}disableKinds = ["taxonomy", "term"]\n`, files });
    const taj = buildSite({ config: `${BASE}disableKinds = ["taxonomy", "term"]\n${TAJ}`, files });
    try {
      expect(site.ok, `build failed:\n${site.stderr}`).toBe(true);
      const html = site.read('404.html');
      // Degrades gracefully: nothing to suggest, so no naked divider or label.
      expect(html).toContain('error-content');
      expect(html).not.toContain('error-divider');
      expect(html).not.toContain('error-suggest-link');
      // …and the homepage drops the empty topics block and its link to nowhere
      const home = taj.read('index.html');
      expect(taj.ok, `build failed:\n${taj.stderr}`).toBe(true);
      expect(home).toContain('class="hero"');
      expect(home).not.toContain('topics-section');
      expect(home).not.toContain('href=""');
      const neel = site.read('index.html');
      expect(neel).toContain('class="home-sky"');
      expect(neel).not.toContain('home-topics-list');
      expect(neel).not.toContain('href=""');
      // no topics, so the masthead's "off the clock" default doesn't point at an empty Topics page
      expect(home).not.toContain('href="/topics/"');
    } finally {
      site.cleanup();
    }
  });

  test('builds with custom taxonomies that exclude `tags`', () => {
    const site = buildSite({ config: `${BASE}[taxonomies]\n  category = "categories"\n` });
    try {
      expect(site.ok, `build failed:\n${site.stderr}`).toBe(true);
      expect(site.read('404.html')).toContain('error-content');
    } finally {
      site.cleanup();
    }
  });

  test('a taxonomy the site adds gets the terms index, not the archive layout', () => {
    // The root layouts/taxonomy.html (Hugo >= 0.146 structure) serves every taxonomy
    // without a specific template; before, /categories/ fell through to list.html.
    const site = buildSite({
      config: `${BASE}[taxonomies]\n  tag = "tags"\n  category = "categories"\n`,
      files: { 'content/posts/one.md': '---\ntitle: "One"\ndate: 2026-01-01\ncategories: ["Field Guides"]\n---\n\nBody.\n' },
    });
    try {
      expect(site.ok, `build failed:\n${site.stderr}`).toBe(true);
      const html = site.read('categories/index.html');
      expect(html).toContain('class="tag-index"');
      expect(html).toMatch(/class="pill tag-index-link">Field Guides <span class="count">1<\/span>/);
      expect(html).not.toContain('class="timeline"');
      // …and its term page is still the timeline (term.html), not the index
      expect(site.read('categories/field-guides/index.html')).toContain('class="timeline"');
    } finally {
      site.cleanup();
    }
  });

  test('a curated guide can sit beside the archive under a base URL subpath', () => {
    const site = buildSite({
      config: BASE.replace('example.org/', 'example.org/sub/') + 'mainSections = ["blog"]\n',
      files: {
        'content/_index.md': `---
skin: taj
ctaPrimary: { text: "Browse all essays", url: "/blog/" }
ctaText: { text: "Start here", url: "/start-here/" }
---`,
        'content/blog/essay.md': '# Essay',
        'content/start-here/index.md': '# Reading guide',
      },
    });
    try {
      expect(site.ok, site.stderr).toBe(true);
      const home = site.read('index.html');
      expect(home).toContain('href="/sub/blog/" class="hero-cta-primary">Browse all essays</a>');
      expect(home).toContain('href="/sub/start-here/" class="hero-cta-text">Start here</a>');
      expect(home).not.toContain('href="/sub/blog/" class="section-head-link"');
    } finally {
      site.cleanup();
    }
  });

  test('a homepage with no hero buttons drops the empty button row and its 30px margin; one button keeps it', async ({ page }) => {
    // hero.html used to leave a newline inside .hero-ctas, and Chromium's :empty does not match an element
    // that holds whitespace, so home.css's `.hero-ctas:empty { display: none }` never applied.
    const site = buildSite({
      config: `${BASE}mainSections = ["posts"]\n`,
      files: {
        'content/_index.md': '---\nskin: taj\nheadline: "Hello"\nstandfirst: "A line."\n---\n',
        'content/posts/essay.md': '---\ntitle: "Essay"\ndate: 2026-01-01\n---\n\nBody.\n',
      },
    });
    const one = buildSite({
      config: `${BASE}mainSections = ["posts"]\n`,
      files: {
        'content/_index.md': '---\nskin: taj\nheadline: "Hello"\nctaText: { text: "Start here", url: "/posts/" }\n---\n',
        'content/posts/essay.md': '---\ntitle: "Essay"\ndate: 2026-01-01\n---\n\nBody.\n',
      },
    });
    try {
      expect(site.ok, site.stderr).toBe(true);
      expect(one.ok, one.stderr).toBe(true);
      expect(site.read('index.html')).toContain('<div class="hero-ctas"></div>');
      await page.setViewportSize({ width: 1280, height: 800 });
      await servePublic(page, site);
      await page.goto('http://fixture.test/');
      await expect(page.locator('.hero-ctas')).toHaveCSS('display', 'none');

      await page.unrouteAll({ behavior: 'ignoreErrors' });
      await servePublic(page, one);
      await page.goto('http://fixture.test/');
      await expect(page.locator('.hero-ctas')).toHaveCSS('display', 'flex');
      await expect(page.locator('.hero-ctas')).toHaveCSS('margin-top', '30px');
      await expect(page.locator('.hero-ctas a')).toHaveCount(1);
    } finally {
      site.cleanup();
      one.cleanup();
    }
  });

  test('essays follow Hugo mainSections: a blog/ site gets the essay layout, homepage and archive links', () => {
    // "posts" used to be hard-coded in the homepage query, its links
    // and the essay routing, so a blog/ site got an empty homepage.
    const essay = (n) => `---\ntitle: "Essay ${n}"\ndate: 2026-01-0${n}\n---\n\n## A heading\n\nBody.\n`;
    const files = { 'content/blog/one.md': essay(1), 'content/blog/two.md': essay(2) };
    const site = buildSite({ config: BASE, files });
    const taj = buildSite({ config: BASE + TAJ, files });
    try {
      expect(site.ok, `build failed:\n${site.stderr}`).toBe(true);
      expect(taj.ok, `build failed:\n${taj.stderr}`).toBe(true);
      const neel = site.read('index.html');
      expect(neel).toMatch(/class="home-tile home-tile--1">[\s\S]*?<a href="\/blog\/one\/">Essay 1</);
      expect(neel).toMatch(/class="home-source">From <a href="\/blog\/two\/">Essay 2</);
      expect(neel).toContain('<a href="/blog/">All essays');
      const home = taj.read('index.html');
      expect(home).toMatch(/class="elist-title[^"]*">Essay 2</);
      expect(home).toMatch(/<a href="\/blog\/" class="section-head-link">/);
      const page = site.read('blog/one/index.html');
      expect(page).toContain('class="article-h1"'); // the essay layout, not the generic page
      expect(page).toMatch(/\/js\/essay(\.min\.[0-9a-f]+)?\.js/);
      expect(site.read('404.html')).toMatch(/<a href="\/blog\/" class="btn-text">/);
    } finally {
      site.cleanup();
      taj.cleanup();
    }
  });

  test('404 CTA resolves on a content-less site (mainSections is [""], not empty)', () => {
    // Hugo ALWAYS populates mainSections; with no content it populates it as [""],
    // so a bare `with` guard never falls back and printf yields "//".
    const site = buildSite({ config: `${BASE}[taxonomies]\n  tag = "tags"\n` });
    try {
      expect(site.ok, `build failed:\n${site.stderr}`).toBe(true);
      const html = site.read('404.html');
      expect(html).not.toContain('href="//"');
      expect(html).toMatch(/href="\/posts\/" class="btn-text"/);
    } finally {
      site.cleanup();
    }
  });

  test('standalone images become captioned figures once the site takes the theme markup', () => {
    // Hugo does not merge a theme's [markup] into a site unless the site opts in
    // with `_merge = "deep"` (README). Without it the image must still render.
    const post = '---\ntitle: "Pic"\ndate: 2026-01-01\n---\n\n![Alt text](/x.png "A caption")\n';
    const plain = buildSite({ config: BASE, files: { 'content/posts/pic.md': post } });
    const merged = buildSite({ config: `${BASE}[markup]\n  _merge = "deep"\n`, files: { 'content/posts/pic.md': post } });
    try {
      expect(plain.ok, `build failed:\n${plain.stderr}`).toBe(true);
      expect(merged.ok, `build failed:\n${merged.stderr}`).toBe(true);
      expect(plain.read('posts/pic/index.html')).toContain('<img src="/x.png" alt="Alt text"');
      expect(merged.read('posts/pic/index.html'))
        .toMatch(/<figure class="prose-figure">\s*<img src="\/x\.png"[^>]*>\s*<figcaption>A caption<\/figcaption>/);
    } finally {
      plain.cleanup();
      merged.cleanup();
    }
  });

  test('an image whose destination Goldmark refuses is written src="", in a figure and inline alike, while any image data URL, a root-relative path and an https URL stay', () => {
    // render-image.html turns away what the link hook does: javascript:, vbscript:, file: and data: other than an image, in any
    // letter case, a reference read first (&#106;avascript: spells the scheme). It keeps any data:image/ on purpose: Goldmark lets
    // through only a png, gif, jpeg or webp with its ";" after the type (an SVG too, until 0.165), so it blanks the URL-encoded SVG,
    // avif, bmp and x-icon, but an image loaded by an <img> runs no script. html/template writes the src's "+" as &#43;.
    const IMAGES = [
      // label, destination, the src the page gets
      ['js', 'javascript:alert(1)', ''],
      ['jsup', 'JavaScript:alert(1)', ''],
      ['vb', 'vbscript:x', ''],
      ['file', 'file:///etc/passwd', ''],
      ['html', 'data:text/html;base64,PHNjcmlwdD4=', ''],
      ['htmlup', 'DATA:TEXT/HTML;base64,PHNjcmlwdD4=', ''],
      ['ref', '&#106;avascript:alert(1)', ''],
      ['named', 'javascript&colon;alert(1)', ''],
      ['png', 'data:image/png;base64,AAAA', 'data:image/png;base64,AAAA'],
      ['svg', 'data:image/svg+xml;base64,AAAA', 'data:image/svg&#43;xml;base64,AAAA'],
      ['svgup', 'DATA:IMAGE/SVG+XML;base64,AAAA', 'DATA:IMAGE/SVG&#43;XML;base64,AAAA'],
      ['svgcomma', 'data:image/svg+xml,%3Csvg%20xmlns=%27http://www.w3.org/2000/svg%27%3E%3C/svg%3E', 'data:image/svg&#43;xml,%3Csvg%20xmlns=%27http://www.w3.org/2000/svg%27%3E%3C/svg%3E'], // the URL-encoded form has no ";"
      ['avif', 'data:image/avif;base64,AAAA', 'data:image/avif;base64,AAAA'],
      ['avifup', 'DATA:IMAGE/AVIF;base64,AAAA', 'DATA:IMAGE/AVIF;base64,AAAA'],
      ['bmp', 'data:image/bmp;base64,AAAA', 'data:image/bmp;base64,AAAA'],
      ['icon', 'data:image/x-icon;base64,AAAA', 'data:image/x-icon;base64,AAAA'],
      ['refavif', '&#100;ata:image/avif;base64,AAAA', 'data:image/avif;base64,AAAA'], // read first, then an image
      ['text', 'data:text/plain,hi', ''], // beside them, a data: that is no image
      ['noimage', 'data:imagex/png;base64,AA', ''],
      ['root', '/img/x.png', '/img/x.png'],
      ['https', 'https://example.org/x.png', 'https://example.org/x.png'],
    ];
    const markdown = IMAGES.map(([label, dest]) => `![${label}block](${dest})\n\nA sentence with ![${label}inline](${dest}) inside it.`).join('\n\n');
    const site = buildSite({
      config: `${BASE}mainSections = ["posts"]\n[markup]\n  _merge = "deep"\n`,
      files: { 'content/posts/images.md': `---\ntitle: "Images"\ndate: 2026-01-01\n---\n\n${markdown}\n` },
    });
    try {
      expect(site.ok, `build failed:\n${site.stderr}`).toBe(true);
      const html = site.read('posts/images/index.html');
      const srcs = Object.fromEntries([...html.matchAll(/<img src="([^"]*)" alt="([^"]*)"/g)].map((m) => [m[2], m[1]]));
      for (const [label, , src] of IMAGES) {
        for (const form of ['block', 'inline']) expect(srcs[`${label}${form}`], `${label}, ${form}`).toBe(src);
      }
      // the block ones are figures, the inline ones bare images
      expect(html.match(/<figure class="prose-figure">/g)).toHaveLength(IMAGES.length);
      expect(html).not.toMatch(/<figure class="prose-figure">\s*<img src="[^"]*" alt="[a-z]*inline"/);
    } finally {
      site.cleanup();
    }
  });

  // Where each image of a page bundle's essay points, under a prefix ('' or '/sub'): the file where Hugo publishes it. A bundle is
  // /posts/b/ with x.png, img/y.png and "My Pic.png" in it.
  const BUNDLE_IMAGES = [
    // label, destination as written, the src the page gets
    ['plain', 'x.png', (base) => `${base}/posts/b/x.png`],
    ['dot', './x.png', (base) => `${base}/posts/b/x.png`],
    ['query', 'x.png?v=1#f', (base) => `${base}/posts/b/x.png?v=1#f`], // the query and fragment as written
    ['hash', 'x.png#', (base) => `${base}/posts/b/x.png#`],
    ['deep', 'img/y.png', (base) => `${base}/posts/b/img/y.png`],
    ['space', '<My Pic.png>', (base) => `${base}/posts/b/My%20Pic.png`],
    ['encoded', 'My%20Pic.png', (base) => `${base}/posts/b/My%20Pic.png`], // read decoded, as render-link.html reads one
    ['escaped', 'x\\.png', (base) => `${base}/posts/b/x.png`], // a backslash escape is read first
    ['entity', 'x.png?a=1&amp;b=2', (base) => `${base}/posts/b/x.png?a=1&amp;b=2`], // a reference is read, and the "&" written once
    // nothing answers to these: as written
    ['none', 'nothing.png', () => 'nothing.png'],
    ['up', '../x.png', () => '../x.png'],
    // …and these are no file of the bundle by their shape: a root-relative path is the baseURL's, a //host and a URL are as written
    ['root', '/x.png', (base) => `${base}/x.png`],
    ['host', '//cdn.example.net/x.png', () => '//cdn.example.net/x.png'],
    ['https', 'https://example.org/x.png', () => 'https://example.org/x.png'],
  ];

  test("a page-bundle image is written as its file's own URL, so it shows wherever its page does: the French page of a translated bundle, uglyURLs, a subpath — its query and fragment as written, a path no file answers to as it was", () => {
    // `![a](x.png)` was written `src="x.png"`, which a browser reads from the page's own address. Hugo publishes a bundle's file once
    // for the languages that share it (a translation is index.fr.md beside index.md), at the default language's address, so the French
    // page (/fr/posts/b/) found no copy beside it; and with uglyURLs the page is /posts/b.html, so x.png was /posts/x.png.
    const essay = '---\ntitle: "B"\ndate: 2026-01-01\n---\n\n' + BUNDLE_IMAGES.map(([label, dest]) => `![${label}](${dest})`).join('\n\n') + '\n';
    const files = {
      'content/posts/b/index.md': essay,
      'content/posts/b/index.fr.md': essay,
      'content/posts/b/x.png': 'PNG',
      'content/posts/b/img/y.png': 'PNG',
      'content/posts/b/My Pic.png': 'PNG',
      'content/posts/plain.md': '---\ntitle: "Plain"\ndate: 2026-01-02\n---\n\n![alone](x.png)\n\n![alone-dot](./x.png)\n', // no bundle: no file to look for
    };
    const markup = '[markup]\n  _merge = "deep"\n';
    const two = buildSite({ config: `${BASE}mainSections = ["posts"]\ndefaultContentLanguage = "en"\nignoreLogs = ["neel-i18n"]\n${markup}[languages.en]\n  weight = 1\n[languages.fr]\n  weight = 2\n`, files });
    const ugly = buildSite({ config: `${BASE}mainSections = ["posts"]\nuglyURLs = true\n${markup}`, files });
    const sub = buildSite({ config: `baseURL = "https://example.org/sub/"\ntitle = "Fixture"\ntheme = "neel"\nmainSections = ["posts"]\n${markup}`, files });
    const srcs = (html) => Object.fromEntries([...html.matchAll(/<img src="([^"]*)" alt="([^"]*)"/g)].map((m) => [m[2], m[1]]));
    const expected = (base) => Object.fromEntries(BUNDLE_IMAGES.map(([label, , src]) => [label, src(base)]));
    try {
      for (const site of [two, ugly, sub]) expect(site.ok, `build failed:\n${site.stderr}`).toBe(true);
      // the premise: the file is published once, and the French page has none beside it
      expect(fs.existsSync(path.join(two.dir, 'public/posts/b/x.png'))).toBe(true);
      expect(fs.existsSync(path.join(two.dir, 'public/fr/posts/b/x.png')), 'no copy of the file beside the French page').toBe(false);
      expect(srcs(two.read('posts/b/index.html')), 'the English page').toEqual(expected(''));
      expect(srcs(two.read('fr/posts/b/index.html')), 'the French page points at the same files').toEqual(expected(''));
      expect(srcs(ugly.read('posts/b.html')), 'uglyURLs').toEqual(expected(''));
      expect(srcs(sub.read('posts/b/index.html')), 'under a subpath').toEqual(expected('/sub'));
      // each file the images name is there to be fetched
      for (const [site, rel] of [[two, 'posts/b/index.html'], [two, 'fr/posts/b/index.html'], [ugly, 'posts/b.html'], [sub, 'posts/b/index.html']]) {
        for (const src of Object.values(srcs(site.read(rel))).filter((s) => s.includes('/posts/b/'))) {
          const file = decodeURIComponent(src.replace(/^\/sub/, '').split(/[?#]/)[0]);
          expect(fs.existsSync(path.join(site.dir, 'public', file)), `${rel}: ${src} names a file the build wrote`).toBe(true);
        }
      }
      // an essay that is no bundle has no file to find: as written
      expect(srcs(two.read('posts/plain/index.html'))).toEqual({ alone: 'x.png', 'alone-dot': './x.png' });
    } finally {
      two.cleanup();
      ugly.cleanup();
      sub.cleanup();
    }
  });

  test('an image reads its destination and its title as Goldmark does: a backslash escape and a character reference in either leave no backslash, no "%5c" and no "&amp;amp;" — in a figure, in its caption and inline', async ({ page }) => {
    // `![b](/img/b\_c.png)` was written src="/img/b%5c_c.png", `?a=1&amp;b=2` as "&amp;amp;", and a title "Say \"hi\" &amp; co" as the
    // tooltip Say \"hi\" &amp; co: the raw text, escaped again. Goldmark reads each first (markdown-unescape.html ports how); the
    // browser's own reading of the attribute, below, is what a reader gets.
    const ESCAPES = [
      // label, destination and title as written, the src and the tooltip a reader gets
      ['esc', '/img/b\\_c.png', '', '/img/b_c.png', null],
      ['ref', '/img/b.png?a=1&amp;b=2', '', '/img/b.png?a=1&b=2', null],
      ['title', '/img/b.png', ' "Say \\"hi\\" &amp; co"', '/img/b.png', 'Say "hi" & co'],
      ['marks', '/img/b.png', ' "A \\* star, a \\_ score, &lt;b&gt;"', '/img/b.png', 'A * star, a _ score, <b>'],
    ];
    const markdown = ESCAPES.map(([label, dest, title]) => `![${label}](${dest}${title})\n\nInline ![${label}-in](${dest}${title}) here.`).join('\n\n');
    const site = buildSite({
      config: `${BASE}mainSections = ["posts"]\n[markup]\n  _merge = "deep"\n`,
      files: { 'content/posts/escapes.md': `---\ntitle: "Escapes"\ndate: 2026-01-01\n---\n\n${markdown}\n` },
    });
    try {
      expect(site.ok, `build failed:\n${site.stderr}`).toBe(true);
      await servePublic(page, site);
      await page.goto('http://fixture.test/posts/escapes/');
      const seen = await page.locator('.prose img').evaluateAll((imgs) => Object.fromEntries(imgs.map((img) => [img.alt, {
        src: img.getAttribute('src'),
        title: img.getAttribute('title'),
        caption: img.closest('figure') ? img.closest('figure').querySelector('figcaption')?.textContent ?? null : false,
      }])));
      for (const [label, , , src, tooltip] of ESCAPES) {
        // a figure's caption is the title read as markdown, which reads the escapes too: the same words as the tooltip
        expect(seen[label], `${label}, a figure`).toEqual({ src, title: tooltip, caption: tooltip });
        expect(seen[`${label}-in`], `${label}, inline`).toEqual({ src, title: tooltip, caption: false });
      }
    } finally {
      site.cleanup();
    }
  });

  test('an `imageCaption` attribute on the line after a standalone image is its caption, read as markdown, with a title or without; the title stays the tooltip', () => {
    // Hugo lower-cases an attribute's name, and the hook asked for `.imageCaption`: the attribute never reached the figure.
    // It needs the site's own `markup.goldmark.parser.attribute.block`, the one the alert's `{#id .class}` needs too.
    const essay = '---\ntitle: "Pic"\ndate: 2026-01-01\n---\n\n' +
      '![Alt A](/img/b.png)\n{imageCaption="Caption *A*"}\n\n' +
      '![Alt B](/img/b.png "The tooltip")\n{imageCaption="Caption *B*"}\n\n' +
      '![Alt C](/img/b.png "Title *C*")\n\n' + // a title alone is the caption, as before
      '![Alt D](/img/b.png)\n'; // neither: no caption
    const site = buildSite({
      config: `${BASE}mainSections = ["posts"]\n[markup]\n  _merge = "deep"\n[markup.goldmark.parser.attribute]\n  block = true\n`,
      files: { 'content/posts/pic.md': essay },
    });
    try {
      expect(site.ok, `build failed:\n${site.stderr}`).toBe(true);
      const figures = Object.fromEntries([...site.read('posts/pic/index.html').matchAll(/<figure class="prose-figure">\s*<img src="[^"]*" alt="([^"]*)"([^>]*)>(?:<figcaption>(.*?)<\/figcaption>)?\s*<\/figure>/gs)]
        .map((m) => [m[1], { img: m[2], caption: m[3] ?? null }]));
      expect(Object.keys(figures)).toEqual(['Alt A', 'Alt B', 'Alt C', 'Alt D']);
      expect(figures['Alt A'], 'the attribute alone').toEqual({ img: ' loading="lazy" decoding="async"', caption: 'Caption <em>A</em>' });
      expect(figures['Alt B'], 'the attribute wins the caption, the title is the tooltip').toEqual({ img: ' title="The tooltip" loading="lazy" decoding="async"', caption: 'Caption <em>B</em>' });
      expect(figures['Alt C'], 'a title alone is the caption').toEqual({ img: ' title="Title *C*" loading="lazy" decoding="async"', caption: 'Title <em>C</em>' });
      expect(figures['Alt D'], 'no caption').toEqual({ img: ' loading="lazy" decoding="async"', caption: null });
    } finally {
      site.cleanup();
    }
  });

  test('skin: site default, section cascade, page override, and clamping', () => {
    // The resolver reads `skin` front matter — set per page or for a subtree via
    // Hugo's cascade — then params.skin.default. Every branch, on one site.
    const page = (title, extra = '') => `---\ntitle: "${title}"\ndate: 2026-01-01\n${extra}---\n\nBody.\n`;
    const site = buildSite({
      config: `${BASE}[params.skin]\n  default = "taj"\n`,
      files: {
        'content/notes/_index.md': '---\ntitle: "Notes"\ncascade:\n  params:\n    skin: neel\n---\n',
        'content/notes/a.md': page('A'),
        'content/notes/b.md': page('B', 'skin: taj\n'),
        'content/posts/c.md': page('C'),
        'content/posts/d.md': page('D', 'skin: plaid\n'),
        'content/posts/e.md': page('E', 'skin: true\n'),
        'content/posts/f.md': page('F', 'skin: 1\n'),
        'content/posts/g.md': page('G', 'skin: [neel]\n'),
      },
    });
    try {
      expect(site.ok, `build failed:\n${site.stderr}`).toBe(true);
      const skin = (rel) => site.read(rel).match(/<body data-skin="([a-z]+)"/)[1];
      expect(skin('posts/c/index.html')).toBe('taj'); // the site default
      expect(skin('notes/index.html')).toBe('neel'); // section cascade…
      expect(skin('notes/a/index.html')).toBe('neel'); // …inherited by its pages
      expect(skin('notes/b/index.html')).toBe('taj'); // a page's own skin beats the cascade
      expect(skin('posts/d/index.html')).toBe('taj'); // unknown values clamp to the default
      // …so do non-strings: `index` used to abort the build on a bool or number,
      // and read a list as a key path, emitting data-skin="[neel]"
      expect(skin('posts/e/index.html')).toBe('taj');
      expect(skin('posts/f/index.html')).toBe('taj');
      expect(skin('posts/g/index.html')).toBe('taj');
      expect(skin('404.html')).toBe('taj'); // no front matter at all → the default
      // theme-color follows the resolved skin
      expect(site.read('notes/a/index.html')).toContain('<meta name="theme-color" content="#0d1e35">');
      expect(site.read('posts/c/index.html')).toContain('<meta name="theme-color" content="#e9e7df">');
      // …and so does the colour scheme: dark on a Neel page, nothing on a Taj one, its homepage too
      const schemes = (rel) => [...site.read(rel).matchAll(/<meta name="(?:color-scheme|darkreader-lock)"[^>]*>/g)].map((m) => m[0]);
      expect(schemes('notes/a/index.html')).toEqual(['<meta name="color-scheme" content="dark">']);
      expect(schemes('notes/b/index.html')).toEqual([]);
      expect(schemes('posts/c/index.html')).toEqual([]);
      expect(schemes('index.html')).toEqual([]);
    } finally {
      site.cleanup();
    }
  });

  test('`listen:` takes a page-bundle file or a URL, and warns on anything else', () => {
    const essay = (listen) => `---\ntitle: "E"\ndate: 2026-01-01\nlisten: ${listen}\n---\n\nBody.\n`;
    const site = buildSite({
      config: BASE,
      files: {
        'content/posts/bundled/index.md': essay('"narration.wav"'),
        'content/posts/bundled/narration.wav': 'RIFF',
        'content/posts/remote.md': essay('"https://cdn.example.net/essay.mp3"'),
      },
    });
    const wrong = buildSite({ config: BASE, files: { 'content/posts/wrong.md': essay('true') } });
    try {
      expect(site.ok, `build failed:\n${site.stderr}`).toBe(true);
      // a bundle file resolves to its published URL; a URL passes through untouched
      expect(site.read('posts/bundled/index.html')).toContain('<audio id="ap-audio" preload="metadata" src="/posts/bundled/narration.wav">');
      expect(site.read('posts/remote/index.html')).toContain('src="https://cdn.example.net/essay.mp3"');
      // `listen: true` (the old demo flag) is a misconfiguration: a build warning, no player
      expect(wrong.ok).toBe(false);
      expect(wrong.stderr).toMatch(/`listen:` should be the path or URL of an audio file, got true/);
    } finally {
      site.cleanup();
      wrong.cleanup();
    }
  });

  test('a `listen:` file that failed to load is fetched again by the next click', async ({ page }) => {
    // A media element whose source failed keeps its error: play() then
    // rejects at once and fetches nothing, so without a load() the player is dead
    // until the page reloads. (`listenDuration` keeps preload="none": the first fetch
    // is the click's. Without it the page's own metadata fetch fails first — see
    // "a file that answers, or fails, before the deferred script runs…".)
    const site = buildSite({ config: BASE, files: { 'content/posts/e.md': '---\ntitle: "E"\ndate: 2026-01-01\nlisten: "/audio/late.wav"\nlistenDuration: "0:03"\n---\n\nBody.\n' } });
    try {
      expect(site.ok, `build failed:\n${site.stderr}`).toBe(true);
      await servePublic(page, site);
      let available = false;
      const hits = [];
      await page.route('http://fixture.test/audio/late.wav', (route) => {
        hits.push(available ? 200 : 404);
        return available
          ? route.fulfill({ path: path.join(THEME_ROOT, 'exampleSite/static/audio/adoption-sample.wav'), contentType: 'audio/wav' })
          : route.fulfill({ status: 404, body: '' });
      });
      await page.goto('http://fixture.test/posts/e/');
      const audio = page.locator('#ap-audio');
      await page.locator('#ap-cta').click();
      await expect.poll(() => audio.evaluate((a) => a.error && a.error.code)).toBe(4); // MEDIA_ERR_SRC_NOT_SUPPORTED
      await expect(page.locator('#ap-icon polygon')).toHaveCount(1); // the button is back to "play"…
      expect(await audio.evaluate((a) => a.paused)).toBe(true); // …and so is the element
      available = true; // the file shows up (a deploy finished, the network came back)
      await page.locator('#ap-play').click(); // the FIRST click after that plays it
      await expect.poll(() => audio.evaluate((a) => a.currentTime)).toBeGreaterThan(0);
      expect(hits).toEqual([404, 200]);
    } finally {
      site.cleanup();
    }
  });

  // `listenDuration:` — the audio's length as "m:ss" or "h:mm:ss"; without it the browser reads the
  // length from the file (preload="metadata") and audio-player.js fills the CTA's "(N min)" and the
  // player's total in. N is the length in minutes, rounded, and 1 at least — in the template and the script.
  const listenEssay = (extra = '') => `---\ntitle: "E"\ndate: 2026-01-01\nlisten: "/audio/x.wav"\n${extra}---\n\nBody.\n`;
  /** A silent mono 8-bit 8 kHz WAV, `seconds` long (8000 bytes a second): a file with a length the browser can read. */
  const wav = (seconds) => {
    const rate = 8000;
    const bytes = rate * seconds;
    const head = Buffer.alloc(44);
    head.write('RIFF', 0); head.writeUInt32LE(36 + bytes, 4); head.write('WAVE', 8);
    head.write('fmt ', 12); head.writeUInt32LE(16, 16); head.writeUInt16LE(1, 20); head.writeUInt16LE(1, 22);
    head.writeUInt32LE(rate, 24); head.writeUInt32LE(rate, 28); head.writeUInt16LE(1, 32); head.writeUInt16LE(8, 34);
    head.write('data', 36); head.writeUInt32LE(bytes, 40);
    return Buffer.concat([head, Buffer.alloc(bytes, 128)]); // 128 is silence in unsigned 8-bit PCM
  };
  const AUDIO_URL = 'http://fixture.test/audio/x.wav';
  const GONE = { status: 404, body: '' };

  test('`listenDuration` gives the CTA its "(N min)" and the player its total from the front matter, and the file keeps preload="none"', () => {
    const cases = [ // [front matter, the badge, the total]
      ['"12:34"', '(13 min)', '12:34'], // 754 s: 12.57 minutes
      ['"1:02:03"', '(62 min)', '62:03'], // h:mm:ss; the total is minutes:seconds, as the script writes it
      ['"125:30"', '(126 min)', '125:30'], // m:ss takes any minutes
      ['"08:09"', '(8 min)', '8:09'], // a leading zero isn't octal: Hugo's `int "08"` errors
      ['"09:09"', '(9 min)', '9:09'],
      ['"0:20"', '(1 min)', '0:20'], // a minute at least
      ['"1:29"', '(1 min)', '1:29'], // 1.48 rounds down…
      ['"1:30"', '(2 min)', '1:30'], // …and 1.5 up, as the script's Math.round does
      ['" 3:00 "', '(3 min)', '3:00'], // padding is trimmed
    ];
    const files = {};
    cases.forEach(([value], i) => { files[`content/posts/e${i}.md`] = listenEssay(`listenDuration: ${value}\n`); });
    const site = buildSite({ config: BASE, files });
    try {
      expect(site.ok, `build failed:\n${site.stderr}`).toBe(true);
      cases.forEach(([value, badge, total], i) => {
        const html = site.read(`posts/e${i}/index.html`);
        expect(html, value).toContain(`<span class="ap-cta-dur" data-unit="min">${badge}</span>`);
        expect(html, value).toContain(`<span class="ap-time" id="ap-dur">${total}</span>`);
        expect(html, value).toContain('<audio id="ap-audio" preload="none" src="/audio/x.wav">');
      });
    } finally {
      site.cleanup();
    }
  });

  test('a `listenDuration` that is not a length is a build warning naming the file, and the player falls back to the file\'s own length', () => {
    const wrong = ['12', '"12"', '"12:5"', '"1:2:3:4"', '"1:75"', '"1:75:00"', '"twelve"', '[12, 34]'];
    const sites = wrong.map((value) => buildSite({ config: BASE, files: { 'content/posts/bad.md': listenEssay(`listenDuration: ${value}\n`) } }));
    // a warning is only fatal under --panicOnWarning: without it the player reads the length off the file
    const lax = buildSite({ config: BASE, args: ['--panicOnWarning=false'], files: { 'content/posts/bad.md': listenEssay('listenDuration: "12:5"\n') } });
    try {
      sites.forEach((site, i) => {
        expect(site.ok, `listenDuration: ${wrong[i]} is not a length`).toBe(false);
        expect(site.stderr, wrong[i]).toMatch(/posts[\\/]bad\.md: `listenDuration:` should be the length of the audio as "m:ss" or "h:mm:ss", got /);
      });
      expect(lax.ok, `build failed:\n${lax.stderr}`).toBe(true);
      const html = lax.read('posts/bad/index.html');
      expect(html).toContain('<audio id="ap-audio" preload="metadata" src="/audio/x.wav">');
      expect(html).toContain('<span class="ap-cta-dur" data-unit="min"></span>');
      expect(html).toContain('<span class="ap-time" id="ap-dur">–:––</span>');
    } finally {
      sites.forEach((site) => site.cleanup());
      lax.cleanup();
    }
  });

  test('without `listenDuration` the browser reads the length: an empty badge and a placeholder total until the file answers, then "(N min)"', async ({ page }) => {
    const site = buildSite({ config: BASE, files: { 'content/posts/e.md': listenEssay() } });
    try {
      expect(site.ok, `build failed:\n${site.stderr}`).toBe(true);
      const html = site.read('posts/e/index.html');
      expect(html).toContain('<audio id="ap-audio" preload="metadata" src="/audio/x.wav">');
      expect(html).toContain('<span class="ap-cta-dur" data-unit="min"></span>'); // the reading time is no stand-in: it is the essay's
      expect(html).toContain('<span class="ap-time" id="ap-dur">–:––</span>');
      await servePublic(page, site);
      let seconds = 20;
      let answer;
      const held = new Promise((resolve) => { answer = resolve; });
      let first = true;
      await page.route(AUDIO_URL, async (route) => {
        if (first) { first = false; await held; } // the first load waits: the page shows what it shows until the file answers
        await route.fulfill({ body: wav(seconds), contentType: 'audio/wav', headers: { 'Cache-Control': 'no-store' } });
      });
      await page.goto('http://fixture.test/posts/e/');
      await expect(page.locator('#ap-cta')).toHaveText('LISTEN', { useInnerText: true }); // just "LISTEN"…
      await expect(page.locator('.ap-cta-dur')).toHaveCSS('display', 'none'); // …and the empty badge doesn't even leave its gap
      await expect(page.locator('#ap-dur')).toHaveText('–:––');
      answer();
      await expect(page.locator('.ap-cta-dur')).toHaveText('(1 MIN)', { useInnerText: true }); // 20 s: a minute at least
      await expect(page.locator('#ap-dur')).toHaveText('0:20');
      // the same rounding as the template's, either side of the half minute
      for (const [secs, badge, total] of [[89, '(1 min)', '1:29'], [90, '(2 min)', '1:30'], [150, '(3 min)', '2:30']]) {
        seconds = secs;
        await page.goto('http://fixture.test/posts/e/');
        await expect(page.locator('.ap-cta-dur'), `${secs} s`).toHaveText(badge);
        await expect(page.locator('#ap-dur'), `${secs} s`).toHaveText(total);
      }
    } finally {
      site.cleanup();
    }
  });

  test('a file that answers, or fails, before the deferred script runs still fills the badge, or still says so', async ({ page }) => {
    // preload="metadata" fetches while the page parses and audio-player.js is deferred, so the file's
    // events can be over by the time the script listens: it reads the outcome off the element instead
    const site = buildSite({ config: BASE, files: { 'content/posts/e.md': listenEssay() } });
    try {
      expect(site.ok, `build failed:\n${site.stderr}`).toBe(true);
      await servePublic(page, site);
      const state = (prop) => page.evaluate((p) => { const a = document.getElementById('ap-audio'); return a ? (p === 'error' ? !!a.error : a.readyState) : 0; }, prop);
      const holdScript = async () => {
        let release;
        const held = new Promise((resolve) => { release = resolve; });
        await page.route('**/js/audio-player*.js', async (route) => { await held; await route.fallback(); });
        return release;
      };
      // answers first
      await page.route(AUDIO_URL, (route) => route.fulfill({ body: wav(90), contentType: 'audio/wav', headers: { 'Cache-Control': 'no-store' } }));
      let release = await holdScript();
      await page.goto('http://fixture.test/posts/e/', { waitUntil: 'commit' });
      await expect.poll(() => state('readyState')).toBeGreaterThanOrEqual(1);
      expect(await page.locator('.ap-cta-dur').textContent()).toBe(''); // the script hasn't run
      release();
      await expect(page.locator('.ap-cta-dur')).toHaveText('(2 min)');
      // fails first
      await page.unroute(AUDIO_URL);
      await page.route(AUDIO_URL, (route) => route.fulfill(GONE));
      release = await holdScript();
      await page.goto('http://fixture.test/posts/e/', { waitUntil: 'commit' });
      await expect.poll(() => state('error')).toBe(true);
      await expect(page.locator('#ap-status')).toBeEmpty();
      release();
      await expect(page.locator('#ap-status')).toHaveText("Couldn't load the audio");
      // opening the player tries again — the file gone still, it says so again… The message is already
      // showing from the first load, so wait for the retry's own answer before the file comes back: a retry
      // still in flight then would fetch the file and play it, and the Play click below would pause it.
      const retried = page.waitForResponse((r) => r.url() === AUDIO_URL && r.status() === 404);
      await page.locator('#ap-cta').click();
      await retried;
      await expect.poll(() => page.evaluate(() => { const a = document.getElementById('ap-audio'); return !!a.error && a.paused; })).toBe(true);
      await expect(page.locator('#ap-status')).toHaveText("Couldn't load the audio");
      await expect(page.locator('#ap-bar')).toBeHidden();
      // …and once the file is back, Play fetches it, plays it and clears the message
      await page.unroute(AUDIO_URL);
      await page.route(AUDIO_URL, (route) => route.fulfill({ body: wav(90), contentType: 'audio/wav', headers: { 'Cache-Control': 'no-store' } }));
      await page.locator('#ap-play').click();
      await expect(page.locator('#ap-status')).toBeEmpty();
      await expect(page.locator('#ap-bar')).toBeVisible();
      await expect.poll(() => page.locator('#ap-audio').evaluate((a) => a.currentTime)).toBeGreaterThan(0);
      await expect(page.locator('.ap-cta-dur')).toHaveText('(2 min)'); // the metadata that finally came
    } finally {
      site.cleanup();
    }
  });

  test('bylines + author metadata: names as written, with or without the authors taxonomy', () => {
    // Without the taxonomy the byline used to vanish (and metadata
    // credited the site owner); with it, a guest with no content/authors/ page was
    // title-cased by capitalizeListTitles ("Maren Van Hollum").
    const essay = '---\ntitle: "E"\ndate: 2026-01-01\nauthors: ["Maren van Hollum", "ines marrow"]\n---\n\nBody.\n';
    const plain = buildSite({ config: `${BASE}[params]\n  author = "Site Owner"\n`, files: { 'content/posts/e.md': essay } });
    const taxo = buildSite({
      config: `${BASE}[params]\n  author = "Site Owner"\n[taxonomies]\n  tag = "tags"\n  author = "authors"\n`,
      files: { 'content/posts/e.md': essay },
    });
    try {
      expect(plain.ok, `build failed:\n${plain.stderr}`).toBe(true);
      expect(taxo.ok, `build failed:\n${taxo.stderr}`).toBe(true);
      const p = plain.read('posts/e/index.html');
      expect(p).toContain('<span class="article-byline-link">Maren van Hollum</span> &amp; <span class="article-byline-link">ines marrow</span>');
      expect(p).toContain('<meta name="author" content="Maren van Hollum, ines marrow">');
      const t = taxo.read('posts/e/index.html');
      expect(t).toContain('<a href="/authors/maren-van-hollum/" class="article-byline-link" rel="author">Maren van Hollum</a>');
      expect(t).toContain('"name":"ines marrow","url":"https://example.org/authors/ines-marrow/"');
      // the author pages and the /authors/ cards say it the same way
      const ap = taxo.read('authors/maren-van-hollum/index.html');
      expect(ap).toContain('<h1 class="term-h1 author-h1">Maren van Hollum</h1>');
      expect(ap).toContain('<title>Maren van Hollum — Fixture</title>');
      expect(taxo.read('authors/index.html')).toContain('<span class="author-card-name">ines marrow</span>');
    } finally {
      plain.cleanup();
      taxo.cleanup();
    }
  });

  test("a map-valued author, Hugo's own convention, names the masthead, the head and the feed", () => {
    // params.author (or a page's author:) may be a string or a map with a name and an email: rss.xml,
    // Hugo's own template, reads both. The masthead's monogram took the map whole and stopped the build
    // at its substr ("unable to cast hmaps.Params to string"), and the head would have printed the map as
    // the author. author-param.html gives a map's name, and a map without one falls back to the title.
    const essay = '---\ntitle: "E"\ndate: 2026-01-01\n---\n\nBody.\n';
    const guest = '---\ntitle: "G"\ndate: 2026-01-02\nauthor:\n  name: "Devan Rao"\n  email: "devan@example.org"\n---\n\nBody.\n';
    const files = { 'content/_index.md': '---\ntitle: "Home"\nskin: taj\n---\n', 'content/posts/e.md': essay, 'content/posts/g.md': guest };
    const named = buildSite({ config: `${BASE}mainSections = ["posts"]\n[params.author]\n  name = "Mira Castellan"\n  email = "mira@example.org"\n`, files });
    const nameless = buildSite({ config: `${BASE}mainSections = ["posts"]\n[params.author]\n  email = "mira@example.org"\n`, files });
    try {
      expect(named.ok, `build failed:\n${named.stderr}`).toBe(true);
      const home = named.read('index.html');
      expect(home).toContain('<span class="masthead-name">Mira Castellan</span>');
      expect(home).toContain('<span class="masthead-photo monogram" aria-hidden="true">M</span>');
      const e = named.read('posts/e/index.html');
      expect(e).toContain('<meta name="author" content="Mira Castellan">');
      expect(e).toContain('"author":{"@type":"Person","name":"Mira Castellan"}');
      // a page's own map wins for that page
      const g = named.read('posts/g/index.html');
      expect(g).toContain('<meta name="author" content="Devan Rao">');
      expect(g).toContain('"author":{"@type":"Person","name":"Devan Rao"}');
      // the feed takes the email and the name, as Hugo's template does
      expect(named.read('index.xml')).toContain('<managingEditor>mira@example.org (Mira Castellan)</managingEditor>');

      expect(nameless.ok, `build failed:\n${nameless.stderr}`).toBe(true);
      expect(nameless.read('index.html')).toContain('<span class="masthead-name">Fixture</span>');
      expect(nameless.read('posts/e/index.html')).toContain('<meta name="author" content="Fixture">');
    } finally {
      named.cleanup();
      nameless.cleanup();
    }
  });

  test('{linenos=true} numbers code inline (one well), not in a two-cell table', () => {
    const post = '---\ntitle: "C"\ndate: 2026-01-01\n---\n\n```go {linenos=true}\nfunc main() {}\n```\n';
    const site = buildSite({ config: `${BASE}[markup]\n  _merge = "deep"\n`, files: { 'content/posts/c.md': post } });
    try {
      expect(site.ok, `build failed:\n${site.stderr}`).toBe(true);
      const html = site.read('posts/c/index.html');
      expect(html).toContain('class="ln"');
      expect(html).not.toContain('class="lntable"');
    } finally {
      site.cleanup();
    }
  });

  // Code colours, per skin. A Go fence with a comment, keywords, numbers, operators, a builtin and
  // line numbers, and an HTML one with a tag, an attribute and strings: every token class the
  // theme colours (single.css's .chroma rules). Class-based Chroma needs the theme markup. The same
  // two fences follow with their rows highlighted (hl_lines), which tints each row's well jade; they
  // come last, so the first match of any token is on the plain well.
  const CODE_TOKENS = {
    comment: '.c1', keyword: '.k', declaration: '.kd', number: '.mi', operator: '.o', builtin: '.nb',
    tag: '.nt', attribute: '.na', string: '.s', 'line number': '.ln',
  };
  const GO = '// Sum adds the numbers up.\nfunc sum(xs []int) int {\n\ttotal := 0\n\tfor _, x := range xs {\n\t\ttotal += x * 2\n\t}\n\treturn total + len(xs)\n}\n';
  const HTML = '<a href="/x" class="y">link</a>\n';
  const fence = (info, code) => `\`\`\`${info}\n${code}\`\`\`\n\n`;
  const codeSite = (skin) => buildSite({
    config: `${BASE}[markup]\n  _merge = "deep"\n`,
    files: {
      'content/posts/c.md': `---\ntitle: "C"\ndate: 2026-01-01\n${skin ? `skin: ${skin}\n` : ''}---\n\n` +
        fence('go {linenos=true}', GO) + fence('html', HTML) +
        fence('go {linenos=true,hl_lines=["1-8"]}', GO) + fence('html {hl_lines=[1]}', HTML),
    },
  });
  /** The well and each token's colour and style as the browser paints them, plus the plain text's:
   *  the first token of each kind inside `within` (the first block, or the highlighted rows). */
  const codeColours = (page, within = '.chroma') => page.evaluate(([tokens, within]) => {
    const pre = document.querySelector(within).closest('pre.chroma');
    const out = { well: getComputedStyle(pre).backgroundColor, plain: getComputedStyle(pre).color, tokens: {} };
    for (const [name, sel] of Object.entries(tokens)) {
      const el = document.querySelector(`${within} ${sel}`);
      out.tokens[name] = el && { color: getComputedStyle(el).color, fontStyle: getComputedStyle(el).fontStyle };
    }
    return out;
  }, [CODE_TOKENS, within]);
  /** A colour read back as sRGB, rasterised on a canvas as notfound.spec does, so whatever its
   *  notation. With `under`, it is laid over that colour first: how the browser blends a
   *  translucent row onto the well. */
  const toRGB = (page, value, under) => page.evaluate(([v, u]) => {
    const ctx = document.createElement('canvas').getContext('2d', { willReadFrequently: true });
    const paint = (colour) => {
      const SENTINEL = '#123456'; // an unparseable colour leaves fillStyle as it was
      ctx.fillStyle = SENTINEL;
      ctx.fillStyle = colour;
      if (ctx.fillStyle === SENTINEL && colour.replace(/\s/g, '').toLowerCase() !== SENTINEL) throw new Error(`unparseable colour: ${colour}`);
      ctx.fillRect(0, 0, 1, 1);
    };
    if (u) paint(u);
    paint(v);
    return Array.from(ctx.getImageData(0, 0, 1, 1).data).slice(0, 3);
  }, [value, under]);
  const lum = (rgb) => {
    const [r, g, b] = rgb.map((v) => { const c = v / 255; return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; });
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  };
  const contrast = (a, b) => { const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x); return (hi + 0.05) / (lo + 0.05); };

  test("code on Taj's light well clears WCAG AA: every token colour is at least 4.5:1", async ({ page }) => {
    // The Taj well (--surface-dark #dedbd1) is light, and the accent (4.48:1), --text-3 (3.92:1) and
    // --text-4 (2.46:1) fell under AA on it: keywords, names, comments and line numbers.
    const site = codeSite('taj');
    try {
      expect(site.ok, `build failed:\n${site.stderr}`).toBe(true);
      await servePublic(page, site);
      await page.goto('http://fixture.test/posts/c/');
      const code = await codeColours(page);
      const well = await toRGB(page, code.well);
      expect(well).toEqual([222, 219, 209]); // Taj's --surface-dark: this is the Taj page
      const seen = { 'plain text': code.plain };
      for (const [name, token] of Object.entries(code.tokens)) {
        expect(token, `the fixture's code has a ${name} token`).not.toBeNull();
        seen[name] = token.color;
      }
      const ratios = {};
      for (const [name, colour] of Object.entries(seen)) ratios[name] = Math.round(contrast(await toRGB(page, colour), well) * 100) / 100;
      expect(Object.entries(ratios).filter(([, ratio]) => ratio < 4.5)).toEqual([]);
      expect(code.tokens.comment.fontStyle).toBe('italic'); // darker, but still set apart as before
    } finally {
      site.cleanup();
    }
  });

  test("code on a highlighted row (hl_lines) of Taj's well clears AA too: every token colour is at least 4.5:1", async ({ page }) => {
    // A highlighted row is --accent-subtle, jade at 10%, over the well: a little darker and greener,
    // which took the muted tokens (#5d5b53, 4.91:1 on the well) down to 4.31:1; #595750 reads 4.58:1
    // there. The browser paints that tint as [204, 207, 196], a unit under the exact blend, so this
    // reads the painted row.
    const site = codeSite('taj');
    try {
      expect(site.ok, `build failed:\n${site.stderr}`).toBe(true);
      await servePublic(page, site);
      await page.goto('http://fixture.test/posts/c/');
      const code = await codeColours(page, '.chroma .hl');
      const tint = await page.locator('.chroma .hl').first().evaluate((el) => getComputedStyle(el).backgroundColor);
      const row = await toRGB(page, tint, code.well); // the row as painted: its tint over the well
      const jade = [205, 208, 197]; // #dedbd1 under 10% jade (#cdd0c5): proof this is a highlighted Taj row
      expect(row.every((v, i) => Math.abs(v - jade[i]) <= 1), `the row paints ${row}, not ~${jade}`).toBe(true);
      const seen = { 'plain text': code.plain };
      for (const [name, token] of Object.entries(code.tokens)) {
        expect(token, `a ${name} token inside a highlighted row`).not.toBeNull();
        seen[name] = token.color;
      }
      const ratios = {};
      for (const [name, colour] of Object.entries(seen)) ratios[name] = Math.round(contrast(await toRGB(page, colour), row) * 100) / 100;
      expect(Object.entries(ratios).filter(([, ratio]) => ratio < 4.5)).toEqual([]);
      expect(code.tokens.comment.fontStyle).toBe('italic');
    } finally {
      site.cleanup();
    }
  });

  test('code on Neel keeps its colours: keywords terracotta, names and comments sand, line numbers dimmer', async ({ page }) => {
    // The per-skin code tokens must leave Neel exactly as it was.
    const site = codeSite();
    try {
      expect(site.ok, `build failed:\n${site.stderr}`).toBe(true);
      await servePublic(page, site);
      await page.goto('http://fixture.test/posts/c/');
      const { tokens, plain } = await codeColours(page);
      const colours = Object.fromEntries(Object.entries(tokens).map(([name, token]) => [name, token && token.color]));
      const accent = 'rgb(200, 113, 74)'; // --accent
      const muted = 'rgb(176, 164, 136)'; // --text-3
      expect(colours).toEqual({
        comment: muted, keyword: accent, declaration: accent, number: accent, operator: muted, builtin: muted,
        tag: accent, attribute: muted, string: 'rgb(240, 232, 216)', 'line number': 'rgb(154, 141, 110)',
      });
      expect(plain).toBe('rgb(210, 198, 174)'); // --text-2
      expect(tokens.comment.fontStyle).toBe('italic');
    } finally {
      site.cleanup();
    }
  });

  test('inline code in prose clears WCAG AA as painted — its chip over the page ground — on Neel and on Taj', async ({ page }) => {
    // `.prose code` as --accent on rgba(--tint-rgb, 0.07) is 3.97:1 on Neel's indigo and 4.41:1 on Taj's
    // marble: so each skin sets --code-inline (skins.css) — Neel a lighter terracotta (4.92:1), Taj
    // --accent-hover (5.92:1). Those are the exact
    // blends; the browser paints the chip a unit off, which this reads: 4.02 and 4.39 with --accent, 4.97
    // and 5.90 now. An essay and a generic page.
    const prose = (skin) => `---\ntitle: "I"\ndate: 2026-01-01\n${skin ? `skin: ${skin}\n` : ''}---\n\nRun \`kubectl get pods\` to see them.\n\n- a list item with \`inline.code\`\n`;
    const measure = () => page.evaluate(() => {
      const code = document.querySelector('.prose p code');
      const layers = []; // each background from the page's ground down to the code's own, as the browser serialises it
      for (let el = code; el; el = el.parentElement) layers.unshift(getComputedStyle(el).backgroundColor);
      return { text: getComputedStyle(code).color, layers, rest: [...document.querySelectorAll('.prose code')].map((c) => getComputedStyle(c).color) };
    });
    const ratios = {};
    for (const skin of ['neel', 'taj']) {
      const site = buildSite({
        config: `${BASE}[markup]\n  _merge = "deep"\n`,
        files: { 'content/posts/c.md': prose(skin), 'content/about.md': prose(skin).replace('title: "I"', 'title: "About"') },
      });
      try {
        expect(site.ok, `build failed:\n${site.stderr}`).toBe(true);
        await servePublic(page, site);
        for (const url of ['/posts/c/', '/about/']) {
          await page.goto(`http://fixture.test${url}`);
          const { text, layers, rest } = await measure();
          // the chip is the last layer; below it the first opaque one is the ground, and nothing between tints it
          const opaque = layers.map((l, i) => [l, i]).filter(([l]) => !/^rgba\(/.test(l)).pop();
          const between = layers.slice(opaque[1] + 1, -1);
          expect(between.every((l) => l === 'rgba(0, 0, 0, 0)'), `${skin} ${url}: something tints the ground under the chip: ${between}`).toBe(true);
          const ground = await toRGB(page, opaque[0]);
          const chip = await toRGB(page, layers[layers.length - 1], opaque[0]); // the chip as painted: its alpha over the ground
          ratios[`${skin} ${url}`] = Math.round(contrast(await toRGB(page, text), chip) * 100) / 100;
          expect(ground, `${skin} ${url}: the page ground`).toEqual(skin === 'taj' ? [233, 231, 223] : [13, 30, 53]);
          expect(new Set(rest).size, 'one colour for every inline code in the prose').toBe(1);
        }
      } finally {
        site.cleanup();
      }
    }
    expect(Object.entries(ratios).filter(([, ratio]) => ratio < 4.5), `ratios: ${JSON.stringify(ratios)}`).toEqual([]);
  });

  test("Google Analytics comes from Hugo's own [services] setting; the RSS links follow the RSS output", () => {
    const ga = buildSite({ config: `${BASE}[services.googleAnalytics]\n  id = "G-TEST123"\n` });
    const noRSS = buildSite({ config: `${BASE}[outputs]\n  home = ["HTML"]\n` });
    try {
      expect(ga.ok, `build failed:\n${ga.stderr}`).toBe(true);
      expect(noRSS.ok, `build failed:\n${noRSS.stderr}`).toBe(true);
      // a fixture build is a production build, so the embedded template renders
      expect(ga.read('404.html')).toContain('googletagmanager.com/gtag/js?id=G-TEST123');
      expect(ga.read('404.html')).toMatch(/<a href="\/index\.xml"[^>]*>RSS<\/a>/);
      expect(ga.read('index.html')).toContain('<a href="/index.xml">RSS</a>');
      // no home RSS → no RSS links pointing at a missing feed
      for (const page of ['404.html', 'index.html']) expect(noRSS.read(page), page).not.toContain('index.xml');
    } finally {
      ga.cleanup();
      noRSS.cleanup();
    }
  });

  // A page's share image (`image`, `cover`, `ogImage`) is a string — a bundle file, a site path, a URL —
  // or a map with an `image` key, as PaperMod writes `cover: {image: …, alt: …}`. Hugo's `default` over
  // the three used to hand the map to `hasPrefix`, which aborted the whole build (share-image.html).
  const ogImage = (html) => (html.match(/<meta property="og:image" content="([^"]*)">/) || [])[1];
  const twitterCard = (html) => html.match(/<meta name="twitter:card" content="([^"]*)">/)[1];
  const coverEssay = (front) => `---\ntitle: "E"\ndate: 2026-01-01\n${front}---\n\nBody.\n`;

  test("a map-valued `cover:` gives its image: a bundle file's own URL, a site path made absolute", () => {
    const site = buildSite({
      config: BASE,
      files: {
        'content/posts/bundled/index.md': coverEssay('cover:\n  image: cover.jpg\n  alt: A cover\n'),
        'content/posts/bundled/cover.jpg': 'not a jpeg',
        'content/posts/path.md': coverEssay('cover: {image: /images/x.jpg, alt: A cover}\n'),
        'content/posts/other.md': coverEssay('ogImage: {image: "https://cdn.example.net/og.png"}\n'),
        'content/posts/first.md': coverEssay('image: /images/first.jpg\ncover: {image: /images/second.jpg}\n'),
      },
    });
    // from a subpath, a path stays under it (as the string form does: the subpath fixture)
    const sub = buildSite({
      config: BASE.replace('https://example.org/', 'https://example.org/sub/'),
      files: { 'content/posts/path.md': coverEssay('cover: {image: /images/x.jpg}\n') },
    });
    try {
      expect(site.ok, `build failed:\n${site.stderr}`).toBe(true);
      expect(sub.ok, `build failed:\n${sub.stderr}`).toBe(true);
      const bundled = site.read('posts/bundled/index.html');
      expect(ogImage(bundled)).toBe('https://example.org/posts/bundled/cover.jpg'); // the file's own URL
      expect(bundled).toContain('<meta name="twitter:image" content="https://example.org/posts/bundled/cover.jpg">');
      expect(twitterCard(bundled)).toBe('summary_large_image');
      expect(ogImage(site.read('posts/path/index.html'))).toBe('https://example.org/images/x.jpg');
      expect(ogImage(site.read('posts/other/index.html'))).toBe('https://cdn.example.net/og.png'); // a URL as written
      expect(ogImage(site.read('posts/first/index.html'))).toBe('https://example.org/images/first.jpg'); // `image` before `cover`
      expect(ogImage(sub.read('posts/path/index.html'))).toBe('https://example.org/sub/images/x.jpg');
    } finally {
      site.cleanup();
      sub.cleanup();
    }
  });

  test('a `cover:` that is not an image path — a number, a list, a map whose image is a number — is a build warning naming the file; one that names no image is not', () => {
    const wrong = ['cover: 42\n', 'cover: [a.jpg, b.jpg]\n', 'cover: {image: 42}\n', 'ogImage: 7\n'];
    const sites = wrong.map((front) => buildSite({ config: BASE, files: { 'content/posts/e.md': coverEssay(front) } }));
    // a warning is only fatal under --panicOnWarning: without it the page builds, with no image of its own
    const lax = buildSite({ config: BASE, args: ['--panicOnWarning=false'], files: { 'content/posts/e.md': coverEssay('cover: 42\n') } });
    const names = {
      'cover: {alt: Only an alt}\n': 'a map with no image',
      'cover: {image: ""}\n': 'a map with an empty image',
      'cover: false\n': '`false`, the way PaperMod switches a cover off',
      'cover: ""\n': 'an empty string',
    };
    const none = Object.keys(names).map((front) => buildSite({ config: BASE, files: { 'content/posts/e.md': coverEssay(front) } }));
    try {
      sites.forEach((site, i) => {
        expect(site.ok, `${wrong[i].trim()} is not an image`).toBe(false);
        const key = wrong[i].split(':')[0];
        expect(site.stderr, wrong[i]).toMatch(new RegExp(`posts[\\\\/]e\\.md: \`${key}:\` should be an image path or URL, or a map with an image, got `));
      });
      expect(lax.ok, `build failed:\n${lax.stderr}`).toBe(true);
      expect(ogImage(lax.read('posts/e/index.html'))).toBeUndefined();
      expect(twitterCard(lax.read('posts/e/index.html'))).toBe('summary');
      none.forEach((site, i) => {
        const what = Object.values(names)[i];
        expect(site.ok, `${what}: build failed under --panicOnWarning:\n${site.stderr}`).toBe(true);
        expect(ogImage(site.read('posts/e/index.html')), what).toBeUndefined();
        expect(twitterCard(site.read('posts/e/index.html')), what).toBe('summary');
      });
    } finally {
      [...sites, lax, ...none].forEach((site) => site.cleanup());
    }
  });

  // Feeds list essays only (layouts/rss.xml: Hugo's own template, its page lists swapped for the
  // theme's). The exampleSite has no tagged About page, no nested section and no dateless essay,
  // so each is a fixture; feeds.spec.js has the exampleSite's own.
  const feedItems = (xml) => [...xml.matchAll(/<item>([\s\S]*?)<\/item>/g)].map((m) => m[1]);
  const feedLinks = (xml) => feedItems(xml).map((item) => item.match(/<link>([^<]*)<\/link>/)[1]);
  const mdPage = (title, front = '') => `---\ntitle: "${title}"\n${front}---\n\nBody.\n`;
  const ESSAY_SECTIONS = `${BASE}mainSections = ["posts"]\n`;

  test("a tag's feed lists its essays, not a tagged About page that shares the tag", () => {
    // Hugo's own template listed every page of a term, so About (dated after the essay) led the
    // feed, and was the date it was last built.
    const site = buildSite({
      config: ESSAY_SECTIONS,
      files: {
        'content/posts/e.md': mdPage('Essay', 'date: 2026-01-02\ntags: ["Shared"]\n'),
        'content/about.md': mdPage('About', 'date: 2026-02-01\ntags: ["Shared"]\n'),
      },
    });
    try {
      expect(site.ok, `build failed:\n${site.stderr}`).toBe(true);
      const tag = site.read('tags/shared/index.xml');
      expect(feedLinks(tag)).toEqual(['https://example.org/posts/e/']);
      expect(tag).toContain('<lastBuildDate>Fri, 02 Jan 2026 00:00:00 +0000</lastBuildDate>'); // the essay's, not About's
      // the home feed (the one Subscribe links to) is the essay alone too
      expect(feedLinks(site.read('index.xml'))).toEqual(['https://example.org/posts/e/']);
    } finally {
      site.cleanup();
    }
  });

  test('a tag only a non-essay page carries still builds: its feed has no items and no lastBuildDate', () => {
    // The tag has a page, so a date of its own, but no essays — and a lastBuildDate taken from the
    // first of no items is empty, or aborts the build.
    const site = buildSite({
      config: ESSAY_SECTIONS,
      files: {
        'content/posts/e.md': mdPage('Essay', 'date: 2026-01-02\ntags: ["Other"]\n'),
        'content/about.md': mdPage('About', 'date: 2026-02-01\ntags: ["About only"]\n'),
      },
    });
    try {
      expect(site.ok, `build failed:\n${site.stderr}`).toBe(true);
      const tag = site.read('tags/about-only/index.xml');
      expect(tag).toContain('<channel>');
      expect(feedItems(tag)).toEqual([]);
      expect(tag).not.toContain('lastBuildDate');
      // …while the tag that has an essay keeps its date
      expect(site.read('tags/other/index.xml')).toContain('<lastBuildDate>Fri, 02 Jan 2026 00:00:00 +0000</lastBuildDate>');
    } finally {
      site.cleanup();
    }
  });

  test("a nested section's essays are in the feeds of the section above it, and of the home page", () => {
    // Hugo's own section feed lists the section's direct pages only, so posts/2024/x.md was
    // missing from /posts/index.xml (the home feed took it: it lists every regular page).
    const site = buildSite({
      config: ESSAY_SECTIONS,
      files: {
        'content/posts/top.md': mdPage('Top', 'date: 2026-01-03\n'),
        'content/posts/2024/_index.md': mdPage('2024'),
        'content/posts/2024/x.md': mdPage('X', 'date: 2026-01-02\n'),
      },
    });
    try {
      expect(site.ok, `build failed:\n${site.stderr}`).toBe(true);
      const both = ['https://example.org/posts/top/', 'https://example.org/posts/2024/x/'];
      expect(feedLinks(site.read('posts/index.xml'))).toEqual(both);
      expect(feedLinks(site.read('index.xml'))).toEqual(both);
      // the nested section's own feed is its own pages, and its index page is no essay
      expect(feedLinks(site.read('posts/2024/index.xml'))).toEqual(['https://example.org/posts/2024/x/']);
    } finally {
      site.cleanup();
    }
  });

  test("a dateless essay's item has no pubDate, and a feed with nothing dated has no lastBuildDate", () => {
    // Hugo writes the zero time as `Mon, 01 Jan 0001`; RSS 2.0 makes pubDate optional.
    const site = buildSite({
      config: ESSAY_SECTIONS,
      files: {
        'content/posts/dated.md': mdPage('Dated', 'date: 2026-01-02\n'),
        'content/posts/dateless.md': mdPage('Dateless'),
      },
    });
    // About has a date of its own, so the home page does: the feed must not take its lastBuildDate from it
    const none = buildSite({
      config: ESSAY_SECTIONS,
      files: {
        'content/posts/dateless.md': mdPage('Dateless'),
        'content/about.md': mdPage('About', 'date: 2026-02-01\n'),
      },
    });
    try {
      expect(site.ok, `build failed:\n${site.stderr}`).toBe(true);
      expect(none.ok, `build failed:\n${none.stderr}`).toBe(true);
      const xml = site.read('index.xml');
      const byLink = (link) => feedItems(xml).find((item) => item.includes(`<link>${link}</link>`));
      expect(byLink('https://example.org/posts/dated/')).toContain('<pubDate>Fri, 02 Jan 2026 00:00:00 +0000</pubDate>');
      expect(byLink('https://example.org/posts/dateless/')).not.toContain('pubDate');
      expect(xml).not.toContain('0001');
      expect(xml).toContain('<lastBuildDate>Fri, 02 Jan 2026 00:00:00 +0000</lastBuildDate>');
      const bare = none.read('index.xml');
      expect(feedLinks(bare)).toEqual(['https://example.org/posts/dateless/']);
      expect(bare).not.toContain('pubDate');
      expect(bare).not.toContain('lastBuildDate');
    } finally {
      site.cleanup();
      none.cleanup();
    }
  });

  test('the essay TOC honours markup.tableOfContents: H2–H3, no H4, no TOC without them', () => {
    // The old .Fragments walker listed every level, so an H4 leaked in.
    const deep = '---\ntitle: "Deep"\ndate: 2026-01-02\n---\n\n## Two\n\nx\n\n### Three\n\nx\n\n#### Four\n\nx\n';
    const flat = '---\ntitle: "Flat"\ndate: 2026-01-01\n---\n\n#### Only a four\n\nx\n';
    const site = buildSite({ config: BASE, files: { 'content/posts/deep.md': deep, 'content/posts/flat.md': flat } });
    try {
      expect(site.ok, `build failed:\n${site.stderr}`).toBe(true);
      const html = site.read('posts/deep/index.html');
      // the TOC is on the page twice (the sidebar's, and the ≤960px box's) but its id once
      expect(html.match(/id="TableOfContents"/g)).toHaveLength(1);
      const start = html.indexOf('<nav id="TableOfContents"');
      const toc = html.slice(start, html.indexOf('</nav>', start));
      // named, so it isn't a second unlabelled navigation landmark
      expect(toc).toContain('aria-labelledby="toc-label"');
      expect(html).toContain('<div class="toc-label" id="toc-label">');
      expect(toc).toContain('href="#two"');
      expect(toc).toContain('href="#three"');
      expect(toc).not.toContain('href="#four"');
      // the ≤960px box holds a copy of the same TOC (same range), minus the id: a page has one
      const boxStart = html.indexOf('<nav class="toc-mobile-nav"');
      expect(boxStart, 'the box holds a TOC copy').toBeGreaterThan(-1);
      const box = html.slice(boxStart, html.indexOf('</nav>', boxStart));
      expect(box).toContain('aria-labelledby="toc-mobile-label"');
      expect(box).toContain('href="#two"');
      expect(box).toContain('href="#three"');
      expect(box).not.toContain('href="#four"');
      // headings only outside the range → no TOC column at all, and no box either
      const flatHTML = site.read('posts/flat/index.html');
      expect(flatHTML).not.toContain('class="toc-sidebar"');
      expect(flatHTML).not.toContain('toc-mobile');
      expect(flatHTML).toContain('article-body--no-toc');
    } finally {
      site.cleanup();
    }
  });

  test('404 pills are the topics: the tags essays list first', () => {
    // Gamma is only a later tag and Delta is first only on a non-essay
    // page — both are in the tag cloud the 404 used to suggest, neither is a
    // topic. (With one tag per essay, the old tag cloud gave the same pills.)
    const post = (title, tags) =>
      `---\ntitle: "${title}"\ndate: 2026-01-01\ntags: ${JSON.stringify(tags)}\n---\n\nBody.\n`;
    const site = buildSite({
      config: `${BASE}mainSections = ["posts"]\n[taxonomies]\n  tag = "tags"\n`,
      files: {
        'content/posts/one.md': post('One', ['Alpha', 'Gamma']),
        'content/posts/two.md': post('Two', ['Beta']),
        'content/pages/about.md': post('About', ['Delta']),
      },
    });
    try {
      expect(site.ok, `build failed:\n${site.stderr}`).toBe(true);
      const html = site.read('404.html');
      expect(html).toContain('error-divider');
      // any class list, so the old markup fails on its pills, not on a class name
      const pills = [...html.matchAll(/class="[^"]*\berror-suggest-link\b[^"]*">([^<]+)</g)].map((m) => m[1]);
      expect(pills.sort()).toEqual(['Alpha', 'Beta']);
      // Root-relative, so a deploy preview whose baseURL differs doesn't jump off-site.
      expect(html).toMatch(/href="\/tags\/alpha\/" class="pill error-suggest-link"/);
    } finally {
      site.cleanup();
    }
  });

  test('line-numbered code keeps its well on a site without the theme markup', async ({ page }) => {
    // Without `_merge = "deep"` Hugo numbers lines in an inline-styled two-cell
    // table. The cells' padding is reset, so the wrapper has to carry the well.
    const post = '---\ntitle: "C"\ndate: 2026-01-01\n---\n\n```go {linenos=true}\nfunc main() {}\n```\n';
    const site = buildSite({ config: BASE, files: { 'content/posts/c.md': post } });
    try {
      expect(site.ok, `build failed:\n${site.stderr}`).toBe(true);
      expect(site.read('posts/c/index.html')).toContain('<table style=');
      await servePublic(page, site);
      await page.goto('http://fixture.test/posts/c/');
      const well = await page.locator('.prose .highlight > div').evaluate((el) => {
        const s = getComputedStyle(el);
        return { pad: [s.paddingTop, s.paddingLeft], bg: s.backgroundColor };
      });
      expect(well.pad).toEqual(['16px', '18px']);
      expect(well.bg).toBe('rgb(39, 40, 34)'); // Hugo's inline Monokai background still wins
    } finally {
      site.cleanup();
    }
  });

  test('an ordered TOC (markup.tableOfContents.ordered) is styled like the default list', async ({ page }) => {
    const post = '---\ntitle: "Deep"\ndate: 2026-01-02\n---\n\n## Two\n\nx\n\n### Three\n\nx\n';
    const site = buildSite({ config: `${BASE}[markup.tableOfContents]\n  ordered = true\n`, files: { 'content/posts/deep.md': post } });
    try {
      expect(site.ok, `build failed:\n${site.stderr}`).toBe(true);
      await servePublic(page, site);
      await page.setViewportSize({ width: 1280, height: 900 });
      await page.goto('http://fixture.test/posts/deep/');
      const s = await page.evaluate(() => {
        const list = getComputedStyle(document.querySelector('#TableOfContents > ol'));
        return { marker: list.listStyleType, display: list.display, indent: getComputedStyle(document.querySelector('#TableOfContents ol ol a')).paddingLeft };
      });
      expect(s).toEqual({ marker: 'none', display: 'flex', indent: '24px' });
      // …and so is the ≤960px box's copy, on a phone, once opened (it has its own list rules)
      await page.setViewportSize({ width: 390, height: 844 });
      await page.locator('.toc-mobile-summary').click();
      const box = await page.evaluate(() => getComputedStyle(document.querySelector('.toc-mobile-nav > ol')).listStyleType);
      expect(box).toBe('none');
    } finally {
      site.cleanup();
    }
  });

  test('a tag page without a title is a build warning, not a blank name everywhere', () => {
    // Hugo leaves .Title and .LinkTitle empty for a term whose _index.md has no
    // title, so the heading, pills, sidebar and Topics card would all go blank.
    const site = buildSite({
      config: `${BASE}[taxonomies]\n  tag = "tags"\n`,
      files: {
        'content/posts/one.md': '---\ntitle: "One"\ndate: 2026-01-01\ntags: ["Platform"]\n---\n\nBody.\n',
        'content/tags/platform/_index.md': '---\nweight: 1\n---\n',
      },
    });
    try {
      expect(site.ok).toBe(false);
      expect(site.stderr).toMatch(/tags\/platform\/_index\.md: give this tag page a `title`/);
    } finally {
      site.cleanup();
    }
  });

  test('a topic with an accented name gets a working page, card and sidebar entry', () => {
    // Topics come straight from the tags, so no name is ever looked up by hand
    // (the old subtag lookup `urlize`d "Café" and never found its page).
    const site = buildSite({
      config: `${BASE}[taxonomies]\n  tag = "tags"\n`,
      files: {
        'content/posts/one.md': '---\ntitle: "Une"\ndate: 2026-01-01\ntags: ["Café", "Crème"]\n---\n\nBody.\n',
        'content/topics/_index.md': '---\ntitle: "Topics"\n---\n',
      },
    });
    try {
      expect(site.ok, `build failed:\n${site.stderr}`).toBe(true);
      const index = site.read('topics/index.html');
      expect(index).toContain('<a href="/tags/caf%C3%A9/" class="topic-card-title">Café</a>');
      expect(index).toContain('class="topic-card-count">1 essay<');
      expect(index).toContain('<a href="/tags/cr%C3%A8me/" class="subtag">Crème <span class="subtag-count">1</span></a>');
      // and the phone's row for it
      expect(index).toContain('<a href="/tags/cr%C3%A8me/" class="topic-row-link">Crème <span class="topic-row-link-count">1</span></a>');
      expect(site.read('posts/index.html')).toContain('<a href="/tags/caf%C3%A9/" class="sidebar-filter">Café <span class="count">1</span></a>');
      expect(site.read('tags/café/index.html')).toContain('class="essay-title">Une</a>');
    } finally {
      site.cleanup();
    }
  });
  test('with two essay sections, "All" is the archive you are on and counts what it links to', () => {
    // "All" was always marked on an archive, linked to the first section,
    // and counted both — "All 7" on /notes/, which lists 2.
    const essay = (s, n) => [`content/${s}/${s}-${n}.md`, `---\ntitle: "${s} ${n}"\ndate: 2026-01-0${n}\ntags: ["Alpha"]\n---\n\nBody.\n`];
    const files = Object.fromEntries([1, 2, 3, 4, 5].map((n) => essay('posts', n)).concat([1, 2].map((n) => essay('notes', n))));
    const site = buildSite({
      config: `${BASE}mainSections = ["posts", "notes"]\n[pagination]\n  pagerSize = 2\n[taxonomies]\n  tag = "tags"\n`,
      files,
    });
    try {
      expect(site.ok, `build failed:\n${site.stderr}`).toBe(true);
      const all = (rel) =>
        site.read(rel).match(/<a href="([^"]+)" class="sidebar-filter( active)?"(?: aria-current="(\w+)")?>All <span class="count">(\d+)</).slice(1);
      expect(all('posts/index.html')).toEqual(['/posts/', ' active', 'page', '5']);
      expect(all('notes/index.html')).toEqual(['/notes/', ' active', 'page', '2']);
      // a later page is still that archive, but "All" links to its first page
      expect(all('posts/page/2/index.html')).toEqual(['/posts/', ' active', 'true', '5']);
      // on a topic's (tag) page "All" is the first essay section, unmarked; the topic spans both
      expect(all('tags/alpha/index.html')).toEqual(['/posts/', undefined, undefined, '5']);
      expect(site.read('tags/alpha/index.html')).toContain('class="sidebar-filter active" aria-current="page">Alpha <span class="count">7</span>');
    } finally {
      site.cleanup();
    }
  });

  test('a nested section belongs to its archive: its essays are rows, its index page is not', () => {
    // The archive paginated .Pages (direct children only), so a
    // posts/2024/_index.md showed as a "0 min read" essay row and the essays under
    // it were missing from /posts/ while "All" counted them.
    const essay = (title, date, tags) => `---\ntitle: "${title}"\ndate: ${date}\ntags: ${JSON.stringify(tags)}\n---\n\nBody.\n`;
    const site = buildSite({
      config: `${BASE}mainSections = ["posts"]\n[pagination]\n  pagerSize = 2\n[taxonomies]\n  tag = "tags"\n`,
      files: {
        'content/posts/three.md': essay('Three', '2025-03-01', ['Beta', 'Gamma']),
        'content/posts/2024/_index.md': '---\ntitle: "2024 archive"\n---\n',
        'content/posts/2024/one.md': essay('One', '2024-02-01', ['Alpha', 'Beta']),
        'content/posts/2024/two.md': essay('Two', '2024-05-01', ['Beta', 'Alpha']),
      },
    });
    try {
      expect(site.ok, `build failed:\n${site.stderr}`).toBe(true);
      const rows = (rel) => [...site.read(rel).matchAll(/class="essay-title">([^<]+)</g)].map((m) => m[1]);
      const all = (rel) => Number(site.read(rel).match(/class="sidebar-filter[^"]*"[^>]*>All <span class="count">(\d+)</)[1]);
      // newest first across the nested section, paginated, and "All" counts exactly these
      expect(rows('posts/index.html')).toEqual(['Three', 'Two']);
      expect(rows('posts/page/2/index.html')).toEqual(['One']);
      expect(all('posts/index.html')).toBe(3);
      // the sub-section's own page still lists just its essays
      expect(rows('posts/2024/index.html')).toEqual(['Two', 'One']);
    } finally {
      site.cleanup();
    }
  });

  test("a tall TOPICS sidebar lengthens the timeline's row, never the page head's", async ({ page }) => {
    // list.css lays the head and the timeline in the left column and the sidebar across both rows.
    // With two `auto` rows, a sidebar taller than head + timeline (many topics, a tag page that lists
    // one essay) spreads its extra height over BOTH, and a gap opens between the head and the timeline;
    // the timeline's row is `1fr`, so it takes all of it. Twenty essays, each under its own topic.
    const n2 = (n) => String(n).padStart(2, '0');
    const files = Object.fromEntries(Array.from({ length: 20 }, (_, i) => [
      `content/posts/essay-${i + 1}.md`,
      `---\ntitle: "Essay ${i + 1}"\ndate: 2026-01-${n2(i + 1)}\ntags: ["Topic ${n2(i + 1)}"]\n---\n\nBody.\n`,
    ]));
    const site = buildSite({ config: `${BASE}mainSections = ["posts"]\n[taxonomies]\n  tag = "tags"\n`, files });
    try {
      expect(site.ok, `build failed:\n${site.stderr}`).toBe(true);
      await servePublic(page, site);
      await page.setViewportSize({ width: 1280, height: 900 });
      await page.goto('http://fixture.test/tags/topic-07/');
      const g = await page.evaluate(() => {
        const [h, s, m] = ['.list-head', '.sidebar', '.main-col'].map((sel) => document.querySelector(sel).getBoundingClientRect());
        return {
          links: document.querySelectorAll('.sidebar a').length, essays: document.querySelectorAll('.timeline-item').length,
          sideHeight: s.height, bothHeight: m.bottom - h.top, headBottom: h.bottom, mainTop: m.top,
        };
      });
      // the premise: one essay, a long sidebar — taller than the head and timeline together
      expect([g.links, g.essays]).toEqual([21, 1]); // "All" + 20 topics
      expect(g.sideHeight, 'the sidebar outgrows head + timeline').toBeGreaterThan(g.bothHeight);
      expect(Math.abs(g.mainTop - g.headBottom), 'the timeline starts where the head ends').toBeLessThanOrEqual(1);
    } finally {
      site.cleanup();
    }
  });

  test('topics are the tags essays list first; later tags are their sub-groups', () => {
    const post = (title, tags, section = 'posts') =>
      [`content/${section}/${title.toLowerCase()}.md`, `---\ntitle: "${title}"\ndate: 2026-01-01\ntags: ${JSON.stringify(tags)}\n---\n\nBody.\n`];
    const files = Object.fromEntries([
      post('A', ['Security', 'Zero Trust']),
      post('B', ['Security', 'Threat Modelling']),
      post('C', ['Platform', 'Security', 'Developer Experience']),
      post('About', ['Security', 'Personal'], 'pages'), // not an essay: never a topic, a count or a sub-group
      post('X', ['Security', 'Hobby'], 'projects'),
      post('Garden', ['Gardening'], 'pages'), // a first tag no essay has: still not a topic
    ]);
    files['content/topics/_index.md'] = '---\ntitle: "Topics"\n---\n';
    const byCount = buildSite({ config: `${BASE}mainSections = ["posts"]\n[taxonomies]\n  tag = "tags"\n`, files });
    // a tag's own page can pin the order, title the topic and describe it
    const pinned = buildSite({
      config: `${BASE}mainSections = ["posts"]\n[taxonomies]\n  tag = "tags"\n`,
      files: { ...files, 'content/tags/platform/_index.md': '---\ntitle: "Platform Engineering"\nlinkTitle: "Platform"\nweight: 1\n---\n\nPaved roads.\n' },
    });
    // a negative weight sorts before a positive one (the key used to put -1 after 1)
    const negative = buildSite({
      config: `${BASE}mainSections = ["posts"]\n[taxonomies]\n  tag = "tags"\n`,
      files: {
        ...files,
        'content/tags/platform/_index.md': '---\ntitle: "Platform"\nweight: 1\n---\n',
        'content/tags/security/_index.md': '---\ntitle: "Security"\nweight: -5\n---\n',
      },
    });
    try {
      expect(byCount.ok, `build failed:\n${byCount.stderr}`).toBe(true);
      expect(pinned.ok, `build failed:\n${pinned.stderr}`).toBe(true);
      expect(negative.ok, `build failed:\n${negative.stderr}`).toBe(true);
      const entries = (site) =>
        [...site.read('posts/index.html').matchAll(/class="sidebar-filter[^"]*"[^>]*>([^<]+) <span class="count">(\d+)</g)].map((m) => `${m[1]} ${m[2]}`);
      // Security is a topic of A and B, and C carries it too: 3. Most essays first.
      expect(entries(byCount)).toEqual(['All 3', 'Security 3', 'Platform 1']);
      expect(entries(pinned)).toEqual(['All 3', 'Platform 1', 'Security 3']);
      expect(entries(negative)).toEqual(['All 3', 'Security 3', 'Platform 1']);
      const card = (site, name) => {
        const html = site.read('topics/index.html');
        const at = html.indexOf(`class="topic-card-title">${name}<`);
        const next = html.indexOf('class="card topic-card', at);
        return html.slice(at, next === -1 ? html.indexOf('class="topic-rows"', at) : next);
      };
      // sub-groups: the other tags on the topic's essays, never another topic
      const subs = (html) => [...html.matchAll(/class="subtag">([^<]+) </g)].map((m) => m[1]);
      expect(subs(card(byCount, 'Security')).sort()).toEqual(['Developer Experience', 'Threat Modelling', 'Zero Trust']);
      expect(subs(card(byCount, 'Platform'))).toEqual(['Developer Experience']);
      // the most essays come first, on a card like any other; the pinned title shows on the card and page
      expect(byCount.read('topics/index.html')).toMatch(/class="card topic-card">\s*<div class="topic-card-head">\s*<a href="\/tags\/security\/"/);
      expect(pinned.read('topics/index.html')).toContain('class="topic-card-title">Platform Engineering</a>');
      expect(pinned.read('tags/platform/index.html')).toContain('<h1 class="list-h1">Platform Engineering</h1>');
      expect(pinned.read('tags/platform/index.html')).toContain('<div class="list-desc"><p>Paved roads.</p>');
      // non-essays never become a topic, join a count, a list or a sub-group
      expect(byCount.read('topics/index.html')).toContain('class="topic-card-count">3 essays<');
      expect(byCount.read('topics/index.html')).not.toContain('Gardening');
      const tagPage = byCount.read('tags/security/index.html');
      expect([...tagPage.matchAll(/class="essay-title">([^<]+)</g)].map((m) => m[1]).sort()).toEqual(['A', 'B', 'C']);
      const tagIndex = byCount.read('tags/index.html');
      expect(tagIndex).toMatch(/>Security <span class="count">3</);
      expect(tagIndex).not.toMatch(/>(Personal|Hobby) </);
    } finally {
      byCount.cleanup();
      pinned.cleanup();
      negative.cleanup();
    }
  });

  test("a phone's topic rows name their sub-groups, and a topic with none is a link", () => {
    // topics/list.html draws each topic twice; the phone's row names its first sub-groups (one, two joined
    // by "and", or two and how many more) and opens to a link to the topic first. Names are escaped once.
    const post = (title, tags) => [`content/posts/${title.toLowerCase()}.md`, `---\ntitle: "${title}"\ndate: 2026-01-01\ntags: ${JSON.stringify(tags)}\n---\n\nBody.\n`];
    const site = buildSite({
      config: `${BASE}[taxonomies]\n  tag = "tags"\n`,
      files: {
        ...Object.fromEntries([
          post('A', ['Security', 'Zero Trust']),
          post('B', ['Security', 'Threat Modelling']),
          post('C', ['Security', 'Supply Chain']),
          post('D', ['Leadership', 'Hiring', 'R&D']),
          post('E', ['Writing']),
          post('F', ['Data', 'Pipelines']),
        ]),
        'content/topics/_index.md': '---\ntitle: "Topics"\n---\n',
      },
    });
    try {
      expect(site.ok, `build failed:\n${site.stderr}`).toBe(true);
      const html = site.read('topics/index.html');
      const rows = html.slice(html.indexOf('class="topic-rows"'));
      const peeks = [...rows.matchAll(/class="topic-row-title">([^<]+)<\/span><span class="topic-row-count">([^<]+)<\/span>(?:<span class="topic-row-peek">([^<]+)<)?/g)]
        .map((m) => [m[1], m[2], m[3] ?? null]);
      expect(peeks).toEqual([
        ['Security', '3 essays', 'Supply Chain, Threat Modelling and 1 more'],
        ['Data', '1 essay', 'Pipelines'],
        ['Leadership', '1 essay', 'Hiring and R&amp;D'],
        ['Writing', '1 essay', null],
      ]);
      // an open row's first link is the topic's page
      expect(rows).toContain('<a href="/tags/security/" class="topic-row-link topic-row-all">All 3 essays <span aria-hidden="true">→</span></a>');
      expect(rows).toContain('<a href="/tags/data/" class="topic-row-link topic-row-all">Its one essay <span aria-hidden="true">→</span></a>');
      // a topic with no sub-groups has nothing to open: its row is a link to its page
      expect(rows).toMatch(/<div class="topic-row">\s*<a href="\/tags\/writing\/" class="topic-row-head">/);
      expect((rows.match(/<details class="topic-row">/g) || []).length).toBe(3);
      // and the cards beside them say the same
      expect(html).toContain('class="topic-card-title">Writing</a>');
    } finally {
      site.cleanup();
    }
  });

  test('author pages and their counts take essays only, and no term page counts a section page', () => {
    // The essays take their author from the section's cascade, which Hugo
    // also applies to the section page itself; About is a tagged, authored section page.
    const site = buildSite({
      config: `${BASE}mainSections = ["posts"]\n[taxonomies]\n  tag = "tags"\n  series = "series"\n  author = "authors"\n`,
      files: {
        'content/posts/_index.md': '---\ntitle: "Posts"\ntags: ["Alpha"]\ncascade:\n  authors: ["Jane"]\n---\n',
        'content/posts/one.md': '---\ntitle: "One"\ndate: 2026-01-01\ntags: ["Alpha"]\nseries: ["Notes"]\n---\n\nBody.\n',
        'content/posts/two.md': '---\ntitle: "Two"\ndate: 2026-02-01\ntags: ["Alpha"]\nseries: ["Notes"]\n---\n\nBody.\n',
        'content/about/_index.md': '---\ntitle: "About"\ntags: ["Alpha"]\nseries: ["Notes"]\nauthors: ["Jane", "Solo"]\n---\n\nHi.\n',
      },
    });
    try {
      expect(site.ok, `build failed:\n${site.stderr}`).toBe(true);
      const rows = (rel) => [...site.read(rel).matchAll(/class="essay-title">([^<]+)</g)].map((m) => m[1]);
      expect(rows('authors/jane/index.html')).toEqual(['Two', 'One']);
      expect(rows('tags/alpha/index.html')).toEqual(['Two', 'One']);
      expect(rows('series/notes/index.html')).toEqual(['Two', 'One']);
      // "In this series" numbers the parts the series page lists (About was part 1)
      const parts = [...site.read('posts/one/index.html').matchAll(/class="series-nav-title"[^>]*>([^<]+)</g)].map((m) => m[1]);
      expect(parts).toEqual(['One', 'Two']);
      // an author with no essays gets no card, like a tag no essay carries
      const cards = [...site.read('authors/index.html').matchAll(/class="author-card-name">([^<]+)<[\s\S]*?class="author-card-count">([^<]+)</g)]
        .map((m) => `${m[1]} · ${m[2]}`);
      expect(cards).toEqual(['Jane · 2 essays']);
      expect(site.read('tags/index.html')).toMatch(/>Alpha <span class="count">2</);
      expect(site.read('tags/alpha/index.html')).toContain('aria-current="page">Alpha <span class="count">2</span>');
    } finally {
      site.cleanup();
    }
  });

  test('served from a subpath, every link and asset the theme writes stays under it', () => {
    // Hugo's relURL/relLangURL — and absURL — read a leading slash as the HOST root,
    // so "/" and "/audio/x.wav" dropped the /sub/ of a baseURL like
    // https://example.org/sub/. Four more did the same: the share image (twice),
    // apple-touch-icon and the hero CTAs; and images in essay text.
    const config = [
      'baseURL = "https://example.org/sub/"', 'title = "Fixture"', 'theme = "neel"',
      '[params]', '  author = "Ann Author"', '  defaultImage = "/img/og.png"', '  appleTouchIcon = "/img/apple.png"',
      '[params.masthead]', '  portrait = "/img/p.png"', '  offClockURL = "/about/"',
      '[menu]', '  [[menu.main]]', '    name = "Essays"', '    pageRef = "/posts"',
      '[taxonomies]', '  tag = "tags"', '  author = "authors"', '',
    ].join('\n');
    const site = buildSite({
      config,
      files: {
        'content/_index.md': '---\nskin: taj\nctaPrimary:\n  text: "Start"\n  url: "/posts/one/"\nctaText:\n  text: "All"\n  url: "/posts/"\n---\n',
        'content/posts/one.md': '---\ntitle: "One"\ndate: 2026-01-01\ntags: ["Alpha"]\nauthors: ["Guest"]\nlisten: "/audio/x.wav"\n---\n\n## Two\n\n![A chart](/img/a.svg)\n\nBody, a [page](/posts/two/) and a [file](/files/report.pdf).\n',
        // a page-bundle share image is the bundle's own file, at any baseURL
        'content/posts/two/index.md': '---\ntitle: "Two"\ndate: 2026-01-02\nimage: "cover.png"\n---\n\nBody.\n',
        'content/posts/two/cover.png': 'PNG',
        'content/topics/_index.md': '---\ntitle: "Topics"\n---\n',
        'content/authors/guest/_index.md': '---\ntitle: "Guest"\navatar: "/img/g.png"\n---\n',
        'content/about.md': '---\ntitle: "About"\n---\n\nHi.\n',
        'content/search.md': '---\ntitle: "Search"\ntype: search\n---\n',
        'static/audio/x.wav': 'RIFF',
        'static/files/report.pdf': 'PDF',
      },
    });
    // a CTA without a url links home, as it always has (not a build failure); a bare
    // "about" that names pages in two sections is looked up from the root, not
    // searched for (Hugo's search fails the build: "ambiguous"); and with
    // canonifyURLs the share image keeps the subpath too
    const edge = buildSite({
      config: [
        'baseURL = "https://example.org/sub/"', 'title = "Fixture"', 'theme = "neel"', 'canonifyURLs = true',
        '[params]', '  defaultImage = "/img/og.png"', '',
      ].join('\n'),
      files: {
        'content/_index.md': '---\nskin: taj\nctaPrimary:\n  text: "Start"\nctaText:\n  text: "About"\n  url: "about"\n---\n',
        'content/posts/about.md': '---\ntitle: "About posts"\ndate: 2026-01-01\n---\n\nSee [itself](/posts/about/).\n',
        'content/notes/about.md': '---\ntitle: "About notes"\ndate: 2026-01-01\n---\n',
      },
    });
    try {
      expect(site.ok, `build failed:\n${site.stderr}`).toBe(true);
      const outside = [];
      for (const [rel, html] of allHTML(site)) {
        // root-relative values, and absolute ones on the site's own host (share
        // images, canonical, og:url): a <meta content> is an attribute too
        for (const m of html.matchAll(/\b(?:href|src|content|data-pagefind-base)="(?:https:\/\/example\.org)?(\/(?!\/)[^"]*)"/g)) {
          if (!m[1].startsWith('/sub/')) outside.push(`${rel}: ${m[0]}`);
        }
      }
      expect(outside).toEqual([]);
      const home = site.read('index.html');
      expect(home).toContain('<a href="/sub/posts/one/" class="hero-cta-primary">');
      expect(home).toContain('<a href="/sub/posts/" class="hero-cta-text">');
      expect(home).toContain('<img class="masthead-photo" src="/sub/img/p.png"');
      const one = site.read('posts/one/index.html');
      expect(one).toContain('<audio id="ap-audio" preload="metadata" src="/sub/audio/x.wav">'); // no `listenDuration`: the browser reads the length
      expect(one).toContain('<meta property="og:image" content="https://example.org/sub/img/og.png">');
      expect(one).toContain('<meta name="twitter:image" content="https://example.org/sub/img/og.png">');
      expect(one).toContain('<link rel="apple-touch-icon" href="/sub/img/apple.png">');
      expect(one).toMatch(/<img src="\/sub\/img\/a\.svg" alt="A chart"/);
      // links in essay text: a page and a file gain the subpath too (render-link.html); the sweep above holds the rest
      expect(one).toContain('<a href="/sub/posts/two/">page</a>');
      expect(one).toContain('<a href="/sub/files/report.pdf">file</a>');
      expect(site.read('posts/two/index.html')).toContain('<meta property="og:image" content="https://example.org/sub/posts/two/cover.png">');
      expect(edge.ok, `build failed:\n${edge.stderr}`).toBe(true);
      expect(edge.read('index.html')).toMatch(/<a href="(https:\/\/example\.org)?\/sub\/" class="hero-cta-primary">Start</);
      expect(edge.read('index.html')).toMatch(/<a href="(https:\/\/example\.org)?\/sub\/about" class="hero-cta-text">About</);
      expect(edge.read('index.html')).toContain('<meta property="og:image" content="https://example.org/sub/img/og.png">');
      expect(edge.read('posts/about/index.html')).toContain('<a href="https://example.org/sub/posts/about/">itself</a>'); // canonified once, not twice
    } finally {
      site.cleanup();
      edge.cleanup();
    }
  });

  test('the journal layout copes with no date, an unknown size and a bare entry, and serves any section by type', () => {
    const site = buildSite({
      config: BASE,
      files: {
        'content/not-just-work/_index.md':
          '---\ntitle: "Off duty"\nentries:\n  - category: "Odd"\n    title: "Too big"\n    size: xl\n  - category: "Bare"\n---\n',
        'content/elsewhere/_index.md': '---\ntitle: "Elsewhere"\ntype: not-just-work\n---\n',
      },
    });
    try {
      expect(site.ok, `build failed:\n${site.stderr}`).toBe(true);
      const html = site.read('not-just-work/index.html');
      expect(html).toContain('<h1 class="njw-doc-label">Off duty</h1>');
      expect(html).not.toContain('njw-doc-date'); // no date in front matter: no month shown
      expect(html).toContain('<h2 class="njw-entry-title njw-title-md">Too big</h2>'); // an unknown size reads as md
      expect((html.match(/class="njw-entry"/g) || []).length).toBe(2);
      // `type: not-just-work` gives another section the same layout
      expect(site.read('elsewhere/index.html')).toContain('<h1 class="njw-doc-label">Elsewhere</h1>');
    } finally {
      site.cleanup();
    }
  });

  // A journal's entries are front matter, so they take whatever an author writes: block
  // markdown in a note, a lone string for a figure, a stray line where an entry goes.
  const journal = (entries) => ({ 'content/not-just-work/_index.md': `---\ntitle: "Off duty"\nentries:\n${entries}---\n` });

  test('a journal note of several paragraphs stays one note: each reads like it, a line apart', async ({ page }) => {
    // A note was a <p>, so its second paragraph closed it and fell out of the note's type.
    const site = buildSite({
      config: BASE,
      files: journal('  - category: "Prose"\n    title: "Two paragraphs"\n    note: |\n      First paragraph.\n\n      Second paragraph, with *emphasis*.\n'),
    });
    try {
      expect(site.ok, `build failed:\n${site.stderr}`).toBe(true);
      await servePublic(page, site);
      await page.goto('http://fixture.test/not-just-work/');
      const got = await page.evaluate(() => {
        const note = document.querySelector('.njw-entry-note');
        const type = (e) => { const s = getComputedStyle(e); return `${s.fontSize}/${s.lineHeight} ${s.color}`; };
        const ps = [...note.querySelectorAll(':scope > p')];
        return {
          size: getComputedStyle(note).fontSize, wrap: type(note), ps: ps.map(type),
          gap: ps.length === 2 ? ps[1].getBoundingClientRect().top - ps[0].getBoundingClientRect().bottom : null,
        };
      });
      expect(got.size).toBe('14px');
      expect(got.ps).toHaveLength(2);
      expect(got.ps).toEqual([got.wrap, got.wrap]); // the note's 14px, not base.css's 15px `p`
      expect(got.gap).toBe(14); // 1em
    } finally {
      site.cleanup();
    }
  });

  test('a journal note may be a list: its markers stay inside the note\'s column', async ({ page }) => {
    // base.css zeroes the padding an outside marker hangs in, so the markers landed in the
    // gutter left of the note, over the category column.
    const site = buildSite({
      config: BASE,
      files: journal(
        '  - category: "Bullets"\n    note: |\n      - first\n      - second\n' +
        '  - category: "Numbers"\n    note: |\n      1. one\n      2. two\n      3. three\n'),
    });
    try {
      expect(site.ok, `build failed:\n${site.stderr}`).toBe(true);
      await servePublic(page, site);
      await page.goto('http://fixture.test/not-just-work/');
      const items = await page.evaluate(() => [...document.querySelectorAll('.njw-entry-note li')].map((li) => {
        const room = li.getBoundingClientRect().left - li.closest('.njw-entry-note').getBoundingClientRect().left;
        // a marker is as wide as the gap it leaves when it sits inline, before the text
        li.style.listStylePosition = 'inside';
        const first = document.createRange();
        first.setStart(li.firstChild, 0);
        first.setEnd(li.firstChild, 1);
        const marker = first.getBoundingClientRect().left - li.getBoundingClientRect().left;
        li.style.listStylePosition = '';
        return { room, marker };
      }));
      expect(items).toHaveLength(5);
      for (const { room, marker } of items) {
        expect(marker).toBeGreaterThan(0);
        expect(room).toBeGreaterThanOrEqual(marker);
      }
    } finally {
      site.cleanup();
    }
  });

  test('a journal note that opens with a number and a full stop is a numbered list, unless the stop is escaped', () => {
    // goldmark reads "1984. …" as a list starting at 1984, which is what the README warns of.
    // (YAML's single quotes keep the backslash that escapes the stop.)
    const site = buildSite({
      config: BASE,
      files: journal('  - category: "Plain"\n    note: \'1984\\. was a good year\'\n  - category: "List"\n    note: "1984. was a good year"\n'),
    });
    try {
      expect(site.ok, `build failed:\n${site.stderr}`).toBe(true);
      const notes = [...site.read('not-just-work/index.html').matchAll(/<div class="njw-entry-note">([\s\S]*?)<\/div>/g)].map((m) => m[1].trim());
      expect(notes).toHaveLength(2);
      expect(notes[0]).toBe('1984. was a good year'); // plain text: no <ol>
      expect(notes[1]).toMatch(/^<ol start="1984">\s*<li>was a good year<\/li>\s*<\/ol>$/);
    } finally {
      site.cleanup();
    }
  });

  test('a journal figure may be a lone string: `stats: "42 km"` is a row of one', () => {
    // `range` over a string aborted the build.
    const site = buildSite({
      config: BASE,
      files: journal('  - category: "Walking"\n    stats: "42 km"\n  - category: "Running"\n    stats: ["5 k", "10 k"]\n'),
    });
    try {
      expect(site.ok, `build failed:\n${site.stderr}`).toBe(true);
      const rows = [...site.read('not-just-work/index.html').matchAll(/<div class="njw-run-row">(.*?)<\/div>/gs)]
        .map((row) => [...row[1].matchAll(/<span class="njw-run-num">([^<]*)<\/span>/g)].map((m) => m[1]));
      expect(rows).toEqual([['42 km'], ['5 k', '10 k']]);
    } finally {
      site.cleanup();
    }
  });

  // The same block is Neel's note, always open, and Taj's colophon, a <details>.
  for (const [skin, body, heading] of [['neel', 'home-note-body', '<h2 class="home-note-title">Why I write here</h2>'], ['taj', 'neel-rat-body', 'Why I write here</span></summary>']]) test(`the homepage's rationale (${skin}): a body that is one string is one paragraph, and a list is a paragraph for each item`, () => {
    // `rationale: { body: "One paragraph." }` aborted the build: `range` over a string.
    const home = (body, skin) => `---\nskin: ${skin}\nrationale:\n  label: "Why I write here"\n  body: ${body}\n---\n`;
    const text = buildSite({ config: BASE, files: { 'content/_index.md': home('"One paragraph."', skin) } });
    const list = buildSite({ config: BASE, files: { 'content/_index.md': home('\n    - "First."\n    - "Second."', skin) } });
    const paragraphs = (site) => [...site.read('index.html').match(new RegExp(`<div class="${body}">([\\s\\S]*?)</div>`))[1].matchAll(/<p>(.*?)<\/p>/g)].map((m) => m[1]);
    try {
      expect(text.ok, `build failed:\n${text.stderr}`).toBe(true);
      expect(list.ok, `build failed:\n${list.stderr}`).toBe(true);
      expect(paragraphs(text)).toEqual(['One paragraph.']);
      expect(paragraphs(list)).toEqual(['First.', 'Second.']);
      expect(text.read('index.html')).toContain(heading);
    } finally {
      text.cleanup();
      list.cleanup();
    }
  });

  test('a journal entry that is not a map is a build warning naming the file, and is skipped', () => {
    // `entries: ["Just a line"]` aborted the build ("can't evaluate field category").
    const site = buildSite({ config: BASE, files: journal('  - "Just a line"\n  - category: "Kept"\n    title: "Still here"\n') });
    try {
      expect(site.ok).toBe(false);
      expect(site.stderr).toMatch(/not-just-work\/_index\.md: each `entries:` item should be a map .*got Just a line/);
      // without --panicOnWarning (a plain `hugo`) the warning is all it costs: that item is left out
      execFileSync(HUGO, ['--quiet'], { cwd: site.dir, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
      const html = site.read('not-just-work/index.html');
      expect(html).toContain('<h2 class="njw-entry-title njw-title-md">Still here</h2>');
      expect(html).not.toContain('Just a line');
      expect((html.match(/class="njw-entry"/g) || []).length).toBe(1);
    } finally {
      site.cleanup();
    }
  });

  // `entries:` itself should be a list. A string aborted the build ("range can't iterate over
  // oops"), and a map was read as its values, one warning each.
  const NOT_A_LIST = { string: 'entries: "oops"\n', map: 'entries:\n  category: "Solo"\n  title: "A map, not a list"\n' };
  for (const [form, entries] of Object.entries(NOT_A_LIST)) {
    test(`a journal \`entries:\` that is not a list (${form}) is a build warning naming the file, and shows none`, () => {
      const site = buildSite({ config: BASE, files: { 'content/not-just-work/_index.md': `---\ntitle: "Off duty"\n${entries}---\n` } });
      try {
        expect(site.ok).toBe(false);
        expect(site.stderr).toMatch(/not-just-work\/_index\.md: `entries:` should be a list of entries, got .* — showing none/);
        expect(site.stderr).not.toContain('each `entries:` item'); // one warning for the field, not one per value
        // without --panicOnWarning (a plain `hugo`) the warning is all it costs: the journal's head, no entries
        execFileSync(HUGO, ['--quiet'], { cwd: site.dir, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
        const html = site.read('not-just-work/index.html');
        expect(html).toContain('<h1 class="njw-doc-label">Off duty</h1>');
        expect(html).toContain('<hr class="njw-top-rule">');
        expect(html).not.toContain('class="njw-entry"');
      } finally {
        site.cleanup();
      }
    });
  }

  test('a term description written in markdown reads like the wrapper on every term page', async ({ page }) => {
    // Tag, series and author descriptions are .Content in a <div>, so
    // base.css's `p` (15px, --text-2) lands on each paragraph unless the wrapper
    // hands its type down, the universal margin reset leaves paragraphs touching,
    // and a link keeps the browser's blue (1.8:1 on Neel's navy).
    const two = 'One paragraph with [a link](https://example.org/).\n\nAnother paragraph.\n';
    const site = buildSite({
      config: `${BASE}mainSections = ["posts"]\n[taxonomies]\n  tag = "tags"\n  series = "series"\n  author = "authors"\n`,
      files: {
        'content/posts/one.md': '---\ntitle: "One"\ndate: 2026-01-01\ntags: ["alpha"]\nseries: ["run"]\nauthors: ["ann"]\n---\n\nBody.\n',
        'content/authors/_index.md': `---\ntitle: "Authors"\n---\n\n${two}`,
        'content/authors/ann/_index.md': `---\ntitle: "Ann"\n---\n\n${two}`,
        'content/series/_index.md': `---\ntitle: "Series"\n---\n\n${two}`,
        'content/series/run/_index.md': `---\ntitle: "Run"\n---\n\n${two}`,
        'content/tags/_index.md': `---\ntitle: "Tags"\n---\n\n${two}`,
        'content/tags/alpha/_index.md': `---\ntitle: "Alpha"\n---\n\n${two}`,
      },
    });
    try {
      expect(site.ok, `build failed:\n${site.stderr}`).toBe(true);
      await servePublic(page, site);
      for (const url of ['/authors/', '/authors/ann/', '/series/', '/series/run/', '/tags/', '/tags/alpha/']) {
        await page.goto(`http://fixture.test${url}`);
        const got = await page.evaluate(() => {
          const el = document.querySelector('.term-desc, .list-desc');
          const type = (e) => { const s = getComputedStyle(e); return `${s.fontSize}/${s.lineHeight} ${s.color}`; };
          const [a, b] = el.querySelectorAll(':scope > p');
          return {
            wrap: type(el), ps: [type(a), type(b)],
            gap: b.getBoundingClientRect().top - a.getBoundingClientRect().bottom,
            link: getComputedStyle(el.querySelector('a')).color,
            accent: getComputedStyle(document.querySelector('.term-eyebrow, .list-eyebrow')).color,
          };
        });
        expect(got.ps, url).toEqual([got.wrap, got.wrap]);
        expect(got.gap, url).toBe(parseFloat(got.wrap)); // 1em
        expect(got.link, url).toBe(got.accent);
      }
    } finally {
      site.cleanup();
    }
  });

  // Nothing on a phone may widen the page. A long URL, an unbroken code token, one long word
  // in a title and a wide markdown table used to push a 390px page past the screen: body had no
  // `overflow-wrap`, a plain `1fr` grid track grows to its longest word (so overflow-wrap alone can't
  // stop it), and a table had no wrapper to scroll in. The table hook is Hugo's own embedded one with
  // that wrapper added, so the table markup itself must match a theme-less build of the same content.
  test('a phone page never scrolls sideways: a long URL, an unbroken token, a long title word, a wide table', async ({ page }) => {
    const word = 'Antidisestablishment'.repeat(3); // one 60-character word
    const url = `https://example.org/${'a'.repeat(180)}`; // 200 characters
    const cols = 'abcdefgh'.split('');
    const table = [
      `| ${cols.map((c) => c.repeat(20)).join(' | ')} |`,
      '|:--|--:|:-:|---|---|---|---|---|', // alignments too: the hook's `style="text-align: …"` path
      `| ${cols.map((c) => c.toUpperCase().repeat(20)).join(' | ')} |`,
    ].join('\n');
    // …and two headings that are one long word each, so the essay's TOC box has long rows too
    const essay = `---\ntitle: "${word}"\ndate: 2026-01-01\n---\n\nA link: ${url} and a few words after it.\n\nA token: \`${'x'.repeat(120)}\` inside a sentence.\n\n## ${word}\n\n${table}\n\n### ${word}\n\nThe end.\n`;
    const site = buildSite({
      config: `${BASE}mainSections = ["posts"]\n`,
      files: {
        'content/posts/long.md': essay,
        // the journal: a note that is one 200-character URL (layouts/not-just-work/list.html says what an entry is)
        'content/not-just-work/_index.md': `---\ntitle: "Off duty"\nentries:\n  - category: "Links"\n    note: "${url}"\n---\n`,
      },
    });
    // the same content with no theme at all, so Hugo renders its table with its own embedded hook
    const bare = buildSite({
      config: 'baseURL = "https://example.org/"\ntitle = "Bare"\ndisableKinds = ["home", "section", "taxonomy", "term", "RSS", "sitemap", "robotsTXT", "404"]\n',
      files: { 'content/posts/long.md': essay, 'layouts/single.html': '{{ .Content }}' },
    });
    try {
      expect(site.ok, `build failed:\n${site.stderr}`).toBe(true);
      expect(bare.ok, `build failed:\n${bare.stderr}`).toBe(true);
      await servePublic(page, site);
      const overflow = () => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
      // the essay (URL, token, title word, table), the archive (the long title) and the journal (the long
      // note): on a phone, and at 700px, where the ≤640 / ≤600 grid rules have let go and the base ones rule
      for (const width of [390, 700]) {
        await page.setViewportSize({ width, height: 844 });
        for (const url of ['/posts/long/', '/posts/', '/not-just-work/']) {
          await page.goto(`http://fixture.test${url}`);
          expect(await overflow(), `${url} at ${width}px scrolls sideways by`).toBe(0);
        }
      }
      // the TOC box's rows are blocks, so base.css's break-word wraps a heading that is one long word inside its row
      await page.setViewportSize({ width: 390, height: 844 });
      await page.goto('http://fixture.test/posts/long/');
      await page.locator('.toc-mobile-summary').click();
      const rows = await page.locator('.toc-mobile-nav a').evaluateAll((as) => as.map((a) => a.scrollWidth - a.clientWidth));
      expect(rows, 'the box lists both headings, each wrapped inside its row').toEqual([0, 0]);
      // the table scrolls inside its own wrapper instead
      // (wider than its box AND scrollable: `overflow: hidden` would also keep the page still, but cut the table off)
      const wrap = await page.locator('.table-wrap').evaluate((el) => ({ overflowX: getComputedStyle(el).overflowX, wider: el.scrollWidth > el.clientWidth }));
      expect(wrap, 'the table is wider than the phone, and scrolls in its wrapper').toEqual({ overflowX: 'auto', wider: true });
      // …and it is Hugo's table: the markup inside the wrapper is what a theme-less build writes
      const flat = (html) => html.replace(/\s+/g, ' ').replace(/> </g, '><').trim();
      const ours = site.read('posts/long/index.html').match(/<div class="table-wrap"[^>]*>([\s\S]*?)<\/div>/);
      const theirs = bare.read('posts/long/index.html').match(/<table[\s\S]*?<\/table>/);
      expect(ours, 'the table sits in a .table-wrap').not.toBeNull();
      expect(theirs, 'the theme-less build has a table').not.toBeNull();
      expect(flat(ours[1])).toBe(flat(theirs[0]));
      expect(flat(theirs[0])).toContain('text-align: right'); // the alignment path really ran
    } finally {
      site.cleanup();
      bare.cleanup();
    }
  });

  // Hugo keeps inline code and emphasis in a TOC entry (<a>Why <em>nobody</em> reads the
  // runbook</a>), and the ≤960px box's rows were flex containers (to centre one line in 44px), so each
  // fragment was a flex item of its own: a heading read as columns, or lost the spaces between them
  // ("Whynobodyreads the runbook"). A block row is one run of text whatever it holds. innerText tells the
  // two apart — flex items are block-level, so it puts a line break between them, and a soft wrap, which
  // is all a block row does to a long heading, adds none.
  test('a heading with inline code or emphasis stays one line of text in the TOC box on a phone', async ({ page }) => {
    const essay = '---\ntitle: "Inline markup"\ndate: 2026-01-01\n---\n\n' +
      '## Rotating `kubeconfig` credentials in production\n\nx\n\n' +
      '## Why *nobody* reads the runbook\n\nx\n\n' +
      '### A *small* `fix`\n\nx\n';
    const site = buildSite({ config: `${BASE}mainSections = ["posts"]\n`, files: { 'content/posts/inline.md': essay } });
    try {
      expect(site.ok, `build failed:\n${site.stderr}`).toBe(true);
      // the premise: Hugo's TOC keeps the markup in its entries — in the sidebar's copy and in the box's
      const html = site.read('posts/inline/index.html');
      const times = (needle) => html.split(needle).length - 1;
      expect(times('>Rotating <code>kubeconfig</code> credentials in production</a>')).toBe(2);
      expect(times('>Why <em>nobody</em> reads the runbook</a>')).toBe(2);
      expect(times('>A <em>small</em> <code>fix</code></a>')).toBe(2);
      await servePublic(page, site);
      await page.emulateMedia({ reducedMotion: 'reduce' }); // the box opens at once
      await page.setViewportSize({ width: 390, height: 844 });
      await page.goto('http://fixture.test/posts/inline/');
      await page.locator('.toc-mobile-summary').click();
      // settled: <main> slides up over 0.25s (a rect read mid-flight is a float32 sum, so a 44px row reads 43.99997)
      await page.evaluate(async () => {
        await document.fonts.ready;
        await Promise.all(document.getAnimations().map((a) => a.finished.catch(() => {})));
      });
      const rows = await page.locator('.toc-mobile-nav a').evaluateAll((as) => as.map((a) => ({
        row: a.innerText,
        heading: document.getElementById(a.getAttribute('href').slice(1)).innerText,
        height: a.getBoundingClientRect().height,
        pastRow: a.scrollWidth - a.clientWidth,
      })));
      expect(rows.map((r) => r.heading), 'the box lists the three headings').toEqual([
        'Rotating kubeconfig credentials in production', 'Why nobody reads the runbook', 'A small fix',
      ]);
      for (const { row, heading, height, pastRow } of rows) {
        expect(row, `the row for "${heading}" is one run of text`).not.toContain('\n');
        expect(row, 'the row reads as its heading').toBe(heading);
        expect(height, `the row for "${heading}" is a 44px tap`).toBeGreaterThanOrEqual(44);
        expect(pastRow, `the text of the row for "${heading}" runs past its row by`).toBe(0);
      }
      expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), 'the page scrolls sideways by').toBe(0);
      // the entries' inline code takes the prose's code face, in both copies of the TOC (it was the
      // browser's default monospace)
      const faces = await page.locator('#TableOfContents code, .toc-mobile-nav code').evaluateAll((cs) => cs.map((c) => getComputedStyle(c).fontFamily));
      expect(faces).toHaveLength(4);
      for (const face of faces) expect(face).toMatch(/^"?JetBrains Mono"?,/);
    } finally {
      site.cleanup();
    }
  });

  // …and the pages whose single-column grids carry a title or a name: the homepage (the hero's
  // headline at ≤960, the essay list's titles from 601px up) and the authors index (a card per name).
  // Each fails on its own plain `1fr`. (/topics/ has its own test below: its cards' flex heads.)
  test('a long headline word, a long essay title and a long author name never widen the homepage or the authors index', async ({ page }) => {
    const word = 'Antidisestablishment'.repeat(3); // one 60-character word
    const site = buildSite({
      config: `${BASE}mainSections = ["posts"]\n[taxonomies]\n  tag = "tags"\n  author = "authors"\n`,
      files: {
        'content/_index.md': `---\nheadline: "${word}"\nctaPrimary:\n  text: "Start"\n  url: "/posts/"\n---\n`,
        'content/posts/long.md': `---\ntitle: "${word}"\ndate: 2026-01-01\nauthors: ["${word}"]\n---\n\nBody.\n`,
      },
    });
    try {
      expect(site.ok, `build failed:\n${site.stderr}`).toBe(true);
      await servePublic(page, site);
      const overflow = () => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
      // the hero's single column (≤960) and the essay list's grid (601+): a phone, a tablet and the last single-column width
      for (const width of [390, 700, 960]) {
        await page.setViewportSize({ width, height: 844 });
        await page.goto('http://fixture.test/');
        expect(await overflow(), `/ at ${width}px scrolls sideways by`).toBe(0);
      }
      // the author cards' one-column grid (≤600)
      for (const width of [390, 600]) {
        await page.setViewportSize({ width, height: 844 });
        await page.goto('http://fixture.test/authors/');
        expect(await overflow(), `/authors/ at ${width}px scrolls sideways by`).toBe(0);
      }
    } finally {
      site.cleanup();
    }
  });

  // A topic's name sits in its card's flex head beside the essay count, and a flex item won't shrink
  // below its longest word: one long compound — an ordinary German topic name — pushed the card, and
  // the page, wider than a phone. The title may shrink (`min-width: 0`), so base.css's break-word
  // wraps it inside the card; the count keeps its one line. The same holds for the phone's row
  // (a grid track of minmax(0, 1fr)), and for the card at 601px, the narrowest that shows the cards.
  test('a long one-word topic name wraps inside its /topics/ card, and its row on a phone', async ({ page }) => {
    const topic = 'Infrastrukturautomatisierung'; // 28 characters, one word
    const site = buildSite({
      config: `${BASE}mainSections = ["posts"]\n[taxonomies]\n  tag = "tags"\n`,
      files: {
        'content/topics/_index.md': '---\ntitle: "Topics"\n---\n',
        'content/posts/one.md': `---\ntitle: "One"\ndate: 2026-01-01\ntags: ["${topic}", "Ops"]\n---\n\nBody.\n`,
      },
    });
    try {
      expect(site.ok, `build failed:\n${site.stderr}`).toBe(true);
      await servePublic(page, site);
      const measure = (box, title, count) => page.evaluate(([box, title, count]) => {
        const b = document.querySelector(box).getBoundingClientRect();
        const t = document.querySelector(title);
        const c = document.querySelector(count).getBoundingClientRect();
        return {
          shown: b.width > 0,
          name: t.textContent.trim(),
          overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
          titleInside: t.getBoundingClientRect().right <= b.right,
          countInside: c.right <= b.right,
          countOneLine: c.height < 25, // 15px: one line is 21px
        };
      }, [box, title, count]);
      for (const [width, box, title, count] of [
        [390, '.topic-row', '.topic-row-title', '.topic-row-count'],
        [601, '.topic-card', '.topic-card-title', '.topic-card-count'],
      ]) {
        await page.setViewportSize({ width, height: 844 });
        await page.goto('http://fixture.test/topics/');
        const s = await measure(box, title, count);
        expect(s, `${width}px`).toMatchObject({ shown: true, name: topic, overflow: 0 });
        expect(s, `${width}px: the title wraps inside its ${box}, beside a one-line count`).toMatchObject({ titleInside: true, countInside: true, countOneLine: true });
      }
    } finally {
      site.cleanup();
    }
  });

  // An author's page head is a flex row, the avatar and then the name, and a flex item won't
  // shrink below its longest word: a long surname — "Featherstonehaugh-Wolfeschlegelsteinhausen", whose longest
  // unbreakable run is "Wolfeschlegelsteinhausen" — pushed the head, and the page, past a 390px screen (the same
  // trap as the topic cards above). The name's box may shrink (`.author-id { min-width: 0 }`), so base.css's
  // break-word wraps it inside the head.
  test('a long one-word author name wraps inside its page head on a phone', async ({ page }) => {
    const name = 'Featherstonehaugh-Wolfeschlegelsteinhausen';
    const site = buildSite({
      config: `${BASE}mainSections = ["posts"]\n[taxonomies]\n  author = "authors"\n`,
      files: { 'content/posts/one.md': `---\ntitle: "One"\ndate: 2026-01-01\nauthors: ["${name}"]\n---\n\nBody.\n` },
    });
    try {
      expect(site.ok, `build failed:\n${site.stderr}`).toBe(true);
      await servePublic(page, site);
      for (const width of [320, 390]) {
        await page.setViewportSize({ width, height: 844 });
        await page.goto(`http://fixture.test/authors/${name.toLowerCase()}/`);
        const s = await page.evaluate(() => {
          const head = document.querySelector('.author-head').getBoundingClientRect();
          const h1 = document.querySelector('.author-h1');
          return {
            name: h1.textContent.trim(),
            overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
            nameInHead: h1.getBoundingClientRect().right <= head.right,
          };
        });
        expect(s.name).toBe(name);
        expect(s.overflow, `the author page at ${width}px scrolls sideways by`).toBe(0);
        expect(s.nameInHead, `at ${width}px the name wraps inside the page head`).toBe(true);
      }
    } finally {
      site.cleanup();
    }
  });

  // The journal's category label sits in a fixed column, 72px (56px at ≤600), and `overflow-wrap: break-word`
  // on body split it mid-word: "Gardening" became "GARDENIN / G" and "Photography"
  // "PHOTOGRA / PHY". Turning the wrap off kept those on one line but let a longer one —
  // "Mountaineering", "Astrophotography" — run on under the title. So the label may use the
  // column gap: a word that fits there stays on one line, a longer one wraps before it reaches the title.
  test('a journal category label stays on one line in its narrow column on a phone, and never runs into the title', async ({ page }) => {
    const site = buildSite({
      config: BASE,
      files: journal([
        '  - category: "Gardening"\n    title: "Tomatoes"\n',
        '  - category: "Photography"\n    title: "A roll of film"\n',
        '  - category: "Mountaineering"\n    title: "Up the ridge"\n',
        '  - category: "Astrophotography"\n    title: "A clear night"\n',
      ].join('')),
    });
    try {
      expect(site.ok, `build failed:\n${site.stderr}`).toBe(true);
      await servePublic(page, site);
      await page.setViewportSize({ width: 390, height: 844 });
      await page.goto('http://fixture.test/not-just-work/');
      await page.evaluate(() => document.fonts.ready);
      const labels = await page.evaluate(() => [...document.querySelectorAll('.njw-entry')].map((entry) => {
        const label = entry.querySelector('.njw-entry-cat');
        const cs = getComputedStyle(label);
        const text = document.createRange();
        text.selectNodeContents(label);
        return {
          name: label.textContent.trim(),
          // the text's own height: the box less its padding, against one line of it
          height: label.getBoundingClientRect().height - parseFloat(cs.paddingTop) - parseFloat(cs.paddingBottom),
          lineHeight: parseFloat(cs.lineHeight),
          textRight: text.getBoundingClientRect().right,
          titleLeft: entry.querySelector('.njw-entry-title').getBoundingClientRect().left,
        };
      }));
      expect(labels.map((l) => l.name)).toEqual(['Gardening', 'Photography', 'Mountaineering', 'Astrophotography']);
      for (const l of labels) {
        // every line of the label ends before the title starts (a Range spans all of its lines)
        expect(l.textRight, `"${l.name}" runs into the gap before the title, never into the title`).toBeLessThanOrEqual(l.titleLeft);
      }
      for (const l of labels.slice(0, 2)) {
        expect(l.height, `"${l.name}" is one line of text`).toBeLessThanOrEqual(l.lineHeight + 1);
      }
      for (const l of labels.slice(2)) {
        expect(l.height, `"${l.name}" is too long for the column and its gap, so it wraps`).toBeGreaterThan(l.lineHeight + 1);
      }
      expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), 'the page scrolls sideways by').toBe(0);
    } finally {
      site.cleanup();
    }
  });

  // render-table.html wraps EVERY markdown table, but the scroll rule read `.prose .table-wrap`:
  // a wide table in a tag's or series' description (.list-desc, .term-desc) or in a journal note sat in a wrapper
  // that never scrolled, and widened a 390px page by hundreds of px. The rule is `.table-wrap` now.
  test('a wide table outside .prose scrolls in its own wrapper: a tag, a series, a journal note', async ({ page }) => {
    const cols = 'abcdefgh'.split('');
    const table = [
      `| ${cols.map((c) => c.repeat(20)).join(' | ')} |`,
      `|${cols.map(() => '---').join('|')}|`,
      `| ${cols.map((c) => c.toUpperCase().repeat(20)).join(' | ')} |`,
    ].join('\n');
    const described = (title) => `---\ntitle: "${title}"\n---\n\nA wide table:\n\n${table}\n`;
    const site = buildSite({
      config: `${BASE}mainSections = ["posts"]\n[taxonomies]\n  tag = "tags"\n  series = "series"\n`,
      files: {
        'content/posts/one.md': '---\ntitle: "One"\ndate: 2026-01-01\ntags: ["Alpha"]\nseries: ["Run"]\n---\n\nBody.\n',
        'content/tags/alpha/_index.md': described('Alpha'),
        'content/series/run/_index.md': described('Run'),
        // (a JSON string is a YAML double-quoted one: the table's line breaks survive as \n)
        ...journal(`  - category: "Tables"\n    note: ${JSON.stringify(`A wide table:\n\n${table}`)}\n`),
      },
    });
    try {
      expect(site.ok, `build failed:\n${site.stderr}`).toBe(true);
      await servePublic(page, site);
      await page.setViewportSize({ width: 390, height: 844 });
      for (const url of ['/tags/alpha/', '/series/run/', '/not-just-work/']) {
        await page.goto(`http://fixture.test${url}`);
        const s = await page.evaluate(() => {
          const wrap = document.querySelector('.table-wrap');
          return {
            wrapped: !!wrap,
            inProse: !!wrap?.closest('.prose'),
            overflowX: wrap && getComputedStyle(wrap).overflowX,
            wider: !!wrap && wrap.scrollWidth > wrap.clientWidth,
            sideways: document.documentElement.scrollWidth - document.documentElement.clientWidth,
          };
        });
        // the premise: the hook wrapped the table, and the wrapper is outside .prose
        expect(s, `${url}: a table in a .table-wrap outside .prose`).toMatchObject({ wrapped: true, inProse: false });
        // wider than its box AND scrollable: the page stays still, and the table is not cut off
        expect(s, `${url}: the table is wider than its wrapper, which scrolls it`).toMatchObject({ overflowX: 'auto', wider: true });
        expect(s.sideways, `${url} scrolls sideways by`).toBe(0);
      }
    } finally {
      site.cleanup();
    }
  });

  // `.table-wrap` moved a wide table's sideways scrolling into a div, and Safari doesn't
  // make a scroll container focusable (WebKit bug 277290): a keyboard-only reader could never reach the hidden
  // columns of a plain-text table, which holds nothing focusable of its own. The wrapper is a region in the tab
  // order, named by its place on the page — "Table 1", "Table 2" — so the arrow keys can scroll it once it's reached.
  test("a wide table's scroll box is a named region in the tab order, and the keyboard scrolls it", async ({ page }) => {
    const cols = 'abcdefgh'.split('');
    const table = (n) => [
      `| ${cols.map((c) => `${c}${n}`.repeat(10)).join(' | ')} |`,
      `|${cols.map(() => '---').join('|')}|`,
      `| ${cols.map((c) => c.toUpperCase().repeat(20)).join(' | ')} |`,
    ].join('\n');
    const essay = `---\ntitle: "Tables"\ndate: 2026-01-01\n---\n\nThe first:\n\n${table(1)}\n\nThe second:\n\n${table(2)}\n`;
    const site = buildSite({ config: `${BASE}mainSections = ["posts"]\n`, files: { 'content/posts/tables.md': essay } });
    try {
      expect(site.ok, `build failed:\n${site.stderr}`).toBe(true);
      await servePublic(page, site);
      await page.setViewportSize({ width: 390, height: 844 });
      await page.goto('http://fixture.test/posts/tables/');
      // each scroll box is a region, named by its table's place on the page
      for (const n of [1, 2]) {
        await expect(page.getByRole('region', { name: `Table ${n}`, exact: true }), `the region "Table ${n}"`).toHaveCount(1);
      }
      const first = page.locator('.table-wrap').first();
      // the tab stop itself: Chromium makes a scroll container focusable on its own (so the Tab walk below
      // can't prove this), but Safari doesn't, and there the attribute is the only way in
      await expect(first).toHaveAttribute('tabindex', '0');
      // the premise: the table is wider than its box, so there is something to scroll to
      expect(await first.evaluate((el) => el.scrollWidth > el.clientWidth), 'the table is wider than its box').toBe(true);
      // Tab, from the top of the page, reaches the first table's box…
      let reached = false;
      for (let i = 0; i < 60 && !reached; i += 1) {
        await page.keyboard.press('Tab');
        reached = await first.evaluate((el) => document.activeElement === el);
      }
      expect(reached, "Tab reaches the first table's scroll box").toBe(true);
      // …and the arrow keys then scroll the table sideways (polled: Chromium animates a keyboard scroll, so
      // a read straight after the key presses can still see 0)
      for (let i = 0; i < 5; i += 1) await page.keyboard.press('ArrowRight');
      await expect.poll(() => first.evaluate((el) => el.scrollLeft), { message: 'the arrow keys scroll the table' }).toBeGreaterThan(0);
    } finally {
      site.cleanup();
    }
  });

  // Touch targets, from a production build. assets/css/touch.css draws each tap area with calc()s
  // and max()s on custom properties, and the exampleSite under `hugo server` is never minified; a fixture
  // build is (css.html minifies and fingerprints in production), so it is the CSS a published site ships.
  // Serve one to a touch context and ask the page what a finger would hit — touch.spec.js holds the full
  // sweeps; this is the three jobs the minifier could undo: the burger answers 21px off its centre (a 44px
  // area on a 38px button), a tag pill grows by exactly its cap (3px a side: half the 6px gap to the next
  // pill) and no more, and a pagination link — no exampleSite page paginates — is a 44px tap as well.
  test('the touch layer survives the CSS minifier: the burger, a tag pill\'s cap and a pagination link', async ({ browser }) => {
    const essay = (n) => [`content/posts/p${n}.md`, `---\ntitle: "Essay ${n}"\ndate: 2026-01-0${n}\ntags: ["Alpha", "Beta"]\n---\n\nBody.\n`];
    const site = buildSite({
      config: `${BASE}mainSections = ["posts"]\n[pagination]\n  pagerSize = 2\n[taxonomies]\n  tag = "tags"\n[[menu.main]]\n  name = "Essays"\n  pageRef = "/posts"\n`,
      files: Object.fromEntries([1, 2, 3, 4, 5].map(essay)),
    });
    const context = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
    try {
      expect(site.ok, `build failed:\n${site.stderr}`).toBe(true);
      // the premise: the page links Hugo's minified, fingerprinted bundle (resources.Minify names it neel.min.<hash>.css)
      expect(site.read('posts/p1/index.html')).toMatch(/<link rel="stylesheet" href="\/css\/neel\.min\.[0-9a-f]+\.css"/);
      const page = await context.newPage();
      await servePublic(page, site);
      // settle, then ask the page: does `sel` (the nth match) have the point (dx, dy) from its box's `edge` in its tap area?
      const settle = () => page.evaluate(async () => {
        const freeze = document.createElement('style'); // <main> slides up over 0.25s: read the rects once it has
        freeze.textContent = '*,*::before,*::after{transition:none!important;animation:none!important}';
        document.head.append(freeze);
        await document.fonts.ready;
        await Promise.all(document.getAnimations().map((a) => a.finished.catch(() => {})));
      });
      const answers = (sel, nth, points) => page.evaluate(({ sel, nth, points }) => {
        const el = document.querySelectorAll(sel)[nth];
        el.scrollIntoView({ block: 'center', inline: 'center', behavior: 'instant' });
        const r = el.getBoundingClientRect();
        const cx = r.left + r.width / 2;
        const cy = r.top + r.height / 2;
        const edge = { top: [cx, r.top], bottom: [cx, r.bottom], left: [r.left, cy], right: [r.right, cy], centre: [cx, cy] };
        return points.map(([from, dx, dy]) => document.elementsFromPoint(edge[from][0] + dx, edge[from][1] + dy).some((t) => t === el || el.contains(t)));
      }, { sel, nth, points });

      await page.goto('http://fixture.test/posts/p1/');
      expect(await page.evaluate(() => matchMedia('(any-pointer: coarse)').matches), 'a touch context').toBe(true);
      await settle();
      // the 38px burger: 21px off its centre is in its 44px area, 25px is not
      expect(await answers('.nav-burger', 0, [['centre', 0, 21], ['centre', 0, -21], ['centre', 0, 25]]), 'the burger: below, above, and 25px below its centre').toEqual([true, true, false]);
      // the first pill: 2.5px past its box (inside a 3px cap) is its area on every side, 4.5px past is not
      // (a hit test reads up to 1px fat towards the top and left, so the points sit 0.5px inside and 1.5px past)
      const pill = [['top', 0, -2.5], ['bottom', 0, 2.5], ['left', -2.5, 0], ['right', 2.5, 0], ['top', 0, -4.5], ['bottom', 0, 4.5], ['left', -4.5, 0], ['right', 4.5, 0]];
      expect(await answers('.article-tags .tag-pill', 0, pill), 'the pill: 2.5px past its box on each side (top, bottom, left, right), then 4.5px').toEqual([true, true, true, true, false, false, false, false]);

      // page 2 of the archive has both links: each is a 44px tap (≈31px tall) and no taller
      await page.goto('http://fixture.test/posts/page/2/');
      await settle();
      for (const nth of [0, 1]) {
        expect(await answers('a.pag-link', nth, [['centre', 0, 21], ['centre', 0, -21], ['centre', 0, 25]]), `pagination link ${nth + 1}: below, above, and 25px below its centre`).toEqual([true, true, false]);
      }
      expect(await page.locator('a.pag-link').count(), 'both pagination links are links').toBe(2);
    } finally {
      await context.close();
      site.cleanup();
    }
  });

  // ── Callouts ────────────────────────────────────────────────────────────────────────────
  // One component (_partials/callout.html) for both ways an author writes one: the callout shortcode,
  // and Hugo's blockquote alerts (`> [!WARNING]`) through render-blockquote.html — a hook that sees
  // every blockquote, so the ordinary ones must come out exactly as Hugo writes them without it.

  // the same markup settings on both sides, so the only difference a hook could make is its own
  const MARKUP = '[markup]\n  [markup.highlight]\n    noClasses = false\n  [markup.goldmark.parser.attribute]\n    block = true\n';
  const QUOTES = '---\ntitle: "Q"\ndate: 2026-01-01\n---\n\n' + [
    '> plain', '> one\n>\n> two', '> outer\n>\n> > inner', '> - a\n> - b\n>\n> ```go\n> x := 1\n> ```',
    '> with attributes\n{.pull #q1}', '- item\n\n  > in a list', '> lazy\ncontinuation', '> *emphasis*, `code` and a [link](/x/)',
    // one attribute each (the hook writes several in name order, Hugo as written): an empty value, a
    // quoted one with every character Goldmark escapes, and values that aren't strings
    '> empty\n{data-x=""}', '> quoted\n{title="say \\"hi\\" & \'x\' <b>"}', '> zero\n{data-n=0}', '> falsy\n{data-b=false}',
  ].join('\n\n') + '\n';

  // Links in essay text (layouts/_markup/render-link.html, Hugo's own embedded hook changed for a subpath).
  // A link that is external, an anchor or already a page's URL comes out exactly as Goldmark's own renderer
  // writes it — a theme-less build of the same markdown. A link Hugo can resolve (no trailing slash, `.md`,
  // relative, a file of the page's bundle) is now that page's or file's URL. Hugo's hook, as shipped, escaped
  // a URL and a title through html/template: ' ( ) and non-ASCII in a URL, + ' " in a title came out differently.
  // From 0.151 on, autolinks (<https://…> and a bare URL) come through the hook too, their label raw.
  const LINK_MARKDOWN = [
    '[a](https://example.org/x)',
    '[a](https://example.org/x?a=1&b=2)', // & in a URL is &amp; in the attribute
    '[a](https://example.org/x?a=1&amp;b=2)', // …whether it was written that way or not
    '[a](https://example.org/a%20b)', // %20 stays: not %2520
    '[a](<https://example.org/a b>)', // a space is %20
    '[a](https://example.org/café)', // non-ASCII is percent-encoded, in upper case
    '[a](https://example.org/caf%C3%A9)',
    '[a](https://en.wikipedia.org/wiki/Foo_(bar))', // ( ) stay
    "[a](https://example.org/it's)", // ' stays
    '[a](<https://example.org/[x]>)', // [ ] are encoded
    '[a](https://example.org/100%)', // a stray % is %25
    '[a](<https://example.org/x?q="quoted">)', // a quote is %22
    '[a](https://example.org/a\\_b)', // a backslash escape is gone
    '[a](https://example.org/x "A title")',
    '[a](https://example.org/x "say \\"hi\\" & \'x\' <b>")', // quotes, & and < > in a title
    "[a](https://example.org/x 'C++ & more')", // + and & in a title
    '[a](https://example.org/x "a &amp; b &quot;c&quot; &copy;")', // character references in a title
    '[a](mailto:me@example.org)',
    '[a](tel:+15551234)',
    '[a](//cdn.example.net/x.js)',
    '[a](//cdn.example.net/posts/target/)', // protocol-relative: not the local page it shares a path with
    '[a](https://example.org/posts/target/)', // absolute: as written, though a page answers to its path
    '[a](#section)',
    '[a](javascript:alert(1))', // Goldmark writes none of these: href=""
    '[a](JavaScript:alert(1))',
    '[a](vbscript:x)',
    '[a](file:///etc/passwd)',
    '[a](data:text/html;base64,PHNjcmlwdD4=)',
    '[a](data:image/png;base64,AAAA)', // …but an image's data: URL
    '<https://example.org/x?a=1&b=2>',
    '<me@example.org>',
    'a bare https://example.org/bare?x=1&y=2 URL',
    '[ref text][r1]\n\n[r1]: /posts/target/ "Ref title"',
    '[**bold** and `code`](/posts/target/)',
    '[a & b "d"](https://example.org/x)',
    '[a &amp; b &lt;c&gt;](https://example.org/x)',
    '[a](/posts/target/)', // a page's URL as written
    '[a](/posts/target/ "T")',
    '[a](/posts/target/#frag)',
    '[a](/posts/target/?x=1&y=2#frag)',
    '[a](/posts/)',
    '[a](/posts/sub/deep/)',
    '[a](/files/x.pdf)', // a file under static/, as written on a root site
    '[a](/files/x.pdf?dl=1&v=2#p2)',
    '[a](/files/a(b).pdf)',
    '[a](/files/café.pdf)',
    '[a](/files//x.pdf)', // as written, not tidied: relURL would write /files/x.pdf
    '[a](/files/100%)', // …nor a bad % escape given up: relURL would drop the slash
    '[a](/nope/)', // nothing answers: as written, and no warning
    '[a](missing.html)',
    '[a](missing.md)',
    '[a](100%/x.html)', // a destination url.Parse rejects: as written, and the build goes on
    '[a]()',
    '*[a](/posts/target/)*',
    '> quoted [a](/posts/target/)',
    '- item [a](/posts/target/)\n- item [b](https://example.org/x)',
    '## Heading with [link](/posts/target/) and [ext](https://example.org/?a=1&b=2)',
    // what Hugo can resolve is now the page's or the file's URL
    '[a](/posts/target)',
    '[a](target.md)',
    '[a](./target.md)',
    '[a](../posts/target/)',
    '[a](report.pdf)',
    '[a](./report.pdf)',
    // …and a title that is empty is no title: Goldmark writes `title=""`, a hook can't tell
    '[a](https://example.org/x "")',
    // the contrived end: each of these once came out differently from Goldmark's own writing (the port
    // reads a destination and a title as Goldmark does — markdown-unescape.html, markdown-reference.html, markdown-url.html)
    '[a](https://example.org/x%%y)', // a "%" is tested where it stands, not with the one before it: %25%25
    '[a](https://example.org/x%2%2)', // "%", a hex digit and any one character more are an escape as Goldmark reads it before Hugo 0.166 (x%2%2); from it, two hex digits are (x%252%252)
    '[a](https://example.org/a%b%c%d)',
    '[a](https://example.org/?x=1&notit;)', // no entity of that name: Go's decoder would read the legacy "&not" in it
    '[a](https://example.org/?x=1&ampx;)',
    '[a](https://example.org/?x=1&fjlig;)', // an entity of two characters is one
    '[a](https://example.org/&#38;amp;)', // a destination is read in passes: backslashes, numeric references, then names…
    '[a](https://example.org/&#x26;amp;)',
    '[a](https://example.org/&amp;lt;)', // …so a name is read once
    '[a](https://example.org/&#12345678;)', // eight digits are no reference
    '[a](https://example.org/&#00000038;)',
    '[a](https://example.org/&#128;)', // no Windows-1252 remapping: U+0080, not "€"
    '[a](https://example.org/&#x80;)',
    '[a](https://example.org/&#0000038;)', // Goldmark reads a destination's decimal with base 0: a leading 0 is octal, "8" no digit of it
    '[a](https://example.org/&#010;)',
    '[a](https://example.org/x\\&amp;y)',
    '[a](https://example.org/x "a\\&amp;b")', // a title is read in one pass: an escaped "&" starts no reference
    '[a](https://example.org/x "\\\\&amp;")',
    '[a](https://example.org/x "&#38;amp;")',
    '[a](https://example.org/x "&notit;")',
    '[a](https://example.org/x "&#12345678;")',
    '[a](https://example.org/x "&#x80;")',
    '<https://example.org/a\\_b>', // an autolink is not unescaped, nor read for references
    '<https://example.org/a&amp;b>',
    '<https://example.org/a%%b>',
    'a bare www.example.org/a\\_b link',
    '[https://example.org/a](https://example.org/a)', // a link whose label is its destination is read as any other
    '[a\\_b](a\\_b)',
    '[a](data:image/svg+xml;base64,AAAA)', // Goldmark 1.8.4 (Hugo 0.165) turns an SVG data URL away, as any data: but a png, gif, jpeg or webp image; before, it let it through. The hook turns it away on every Hugo
  ];
  const RESOLVED = {
    '<a href="/posts/target">a</a>': '<a href="/posts/target/">a</a>',
    '<a href="target.md">a</a>': '<a href="/posts/target/">a</a>',
    '<a href="./target.md">a</a>': '<a href="/posts/target/">a</a>',
    '<a href="../posts/target/">a</a>': '<a href="/posts/target/">a</a>',
    '<a href="report.pdf">a</a>': '<a href="/posts/links/report.pdf">a</a>',
    '<a href="./report.pdf">a</a>': '<a href="/posts/links/report.pdf">a</a>',
    '<a href="https://example.org/x" title="">a</a>': '<a href="https://example.org/x">a</a>',
  };
  // …and the anchors where the hook turns away what a Hugo before 0.165 (Goldmark before 1.8.4) lets through: an SVG data URL
  const STRICTER = {
    '<a href="data:image/svg+xml;base64,AAAA">a</a>': '<a href="">a</a>',
  };
  const linkSite = (baseURL, { theme, extra = '', files = {} }) => buildSite({
    config: `baseURL = "${baseURL}"\ntitle = "Links"\n${theme ? 'theme = "neel"\n' : ''}mainSections = ["posts"]\n${extra}` +
      // the bare build is Goldmark's own writing: Hugo 0.171 turned its embedded link and image hooks on by default
      // (`useEmbedded = "fallback"`, where it had been "auto"), and its link hook fails the build on a stray "%"
      (theme ? '' : 'disableKinds = ["home", "section", "taxonomy", "term", "RSS", "sitemap", "robotsTXT", "404"]\n' +
        '[markup.goldmark.renderHooks.link]\nuseEmbedded = "never"\n[markup.goldmark.renderHooks.image]\nuseEmbedded = "never"\n'),
    files: {
      'content/posts/links/index.md': `---\ntitle: "Links"\ndate: 2026-01-01\n---\n\n${LINK_MARKDOWN.join('\n\n')}\n`,
      'content/posts/links/report.pdf': 'PDF',
      'content/posts/target.md': '---\ntitle: "Target"\ndate: 2026-01-02\n---\n\nT.\n',
      'content/posts/sub/_index.md': '---\ntitle: "Sub"\n---\n',
      'content/posts/sub/deep.md': '---\ntitle: "Deep"\ndate: 2026-01-03\n---\n\nD.\n',
      'static/files/x.pdf': 'PDF',
      ...(theme ? {} : { 'layouts/single.html': '{{ .Content }}', 'layouts/list.html': '{{ .Title }}' }),
      ...files,
    },
  });
  const anchors = (html) => html.match(/<a [^>]*>[\s\S]*?<\/a>/g) || [];
  /** the essay's prose, without the chrome around it: the first closing div ends it, as the markdown has none */
  const prose = (html) => html.slice(html.indexOf('<div class="prose" id="prose">'), html.indexOf('</div>', html.indexOf('<div class="prose" id="prose">')));

  test("a link in essay text is what Goldmark writes — ordinary and contrived shapes, against a theme-less build — unless Hugo can resolve it to a page or a file", () => {
    const site = linkSite('https://example.org/', { theme: true });
    const bare = linkSite('https://example.org/', { theme: false });
    try {
      expect(site.ok, `build failed:\n${site.stderr}`).toBe(true); // --panicOnWarning: no link warns, resolved or not
      expect(bare.ok, `build failed:\n${bare.stderr}`).toBe(true);
      const theirs = anchors(bare.read('posts/links/index.html'));
      const ours = anchors(prose(site.read('posts/links/index.html')));
      // the premises: Goldmark's own writing of the shapes Hugo's hook got differently
      expect(theirs).toContain('<a href="https://example.org/x?a=1&amp;b=2">a</a>');
      expect(theirs).toContain('<a href="https://en.wikipedia.org/wiki/Foo_(bar)">a</a>');
      expect(theirs).toContain('<a href="https://example.org/caf%C3%A9">a</a>');
      // …and of the contrived ones
      expect(theirs).toContain('<a href="https://example.org/x%25%25y">a</a>');
      expect(theirs).toContain(hugoAtLeast('0.166.0') ? '<a href="https://example.org/x%252%252">a</a>' : '<a href="https://example.org/x%2%2">a</a>'); // Goldmark 1.8.6 checks both digits
      expect(theirs).toContain('<a href="https://example.org/?x=1&amp;notit;">a</a>');
      expect(theirs).toContain('<a href="https://example.org/?x=1&amp;ampx;">a</a>');
      expect(theirs.filter((a) => a === '<a href="https://example.org/&amp;">a</a>')).toHaveLength(2); // &#38;amp; and &#x26;amp;
      expect(theirs).toContain('<a href="https://example.org/&amp;#00000038;">a</a>');
      expect(theirs).toContain('<a href="https://example.org/%C2%80">a</a>');
      expect(theirs).toContain('<a href="https://example.org/%EF%BF%BD">a</a>'); // an octal "08" is no number
      expect(theirs).toContain('<a href="https://example.org/x" title="a&amp;amp;b">a</a>');
      expect(theirs).toContain('<a href="https://example.org/x" title="&amp;notit;">a</a>');
      expect(theirs).toContain('<a href="https://example.org/a%5C_b">https://example.org/a\\_b</a>'); // an autolink keeps its backslash
      expect(theirs).toContain('<a href="https://example.org/x" title="say &quot;hi&quot; &amp; \'x\' &lt;b&gt;">a</a>');
      expect(theirs).toContain('<a href="https://example.org/x" title="C++ &amp; more">a</a>');
      expect(theirs).toContain('<a href="https://example.org/x?a=1&amp;b=2">https://example.org/x?a=1&amp;b=2</a>'); // an autolink's label
      expect(theirs).toContain('<a href="mailto:me@example.org">me@example.org</a>');
      // javascript:, JavaScript:, vbscript:, file:, data:, []() and, from Goldmark 1.8.4 (Hugo 0.165), the SVG data URL
      expect(theirs.filter((a) => a === '<a href="">a</a>')).toHaveLength(hugoAtLeast('0.165.0') ? 7 : 6);
      expect(Object.keys(RESOLVED).every((a) => theirs.includes(a)), 'every resolvable shape is in the corpus').toBe(true);
      const stricter = hugoAtLeast('0.165.0') ? {} : STRICTER;
      for (const a of Object.keys(stricter)) expect(theirs, `before 0.165 Goldmark lets ${a} through`).toContain(a);
      // the theme's: the same anchors, but for what Hugo can resolve, and what the hook turns away that this Hugo's Goldmark does not
      expect(ours).toHaveLength(theirs.length);
      expect(ours).toEqual(theirs.map((a) => RESOLVED[a] || stricter[a] || a));
      expect(ours.filter((a) => a === '<a href="">a</a>'), 'the hook turns the SVG data URL away on every Hugo').toHaveLength(7);
    } finally {
      site.cleanup();
      bare.cleanup();
    }
  });

  test('from a subpath a link to a page or a file gains it; callout bodies, headings and the TOC too; an absolute or protocol-relative one never', () => {
    const essay = '---\ntitle: "E"\ndate: 2026-01-04\n---\n\n' +
      '[page](/posts/target/), [no slash](/posts/target), [relative](target.md), [file](/files/x.pdf?dl=1#p), [home](/), [pct](/files/100%), ' +
      '[out](https://example.org/posts/target/), [cdn](//cdn.example.net/posts/target/), [mail](mailto:me@example.org), [anchor](#see).\n\n' +
      '## See [the page](/posts/target/)\n\nBody.\n\n' +
      '{{< callout >}}\nIn a callout: [page](/posts/target/) and [file](/files/x.pdf).\n{{< /callout >}}\n\n' +
      '> [!NOTE]\n> In an alert: [page](/posts/target/).\n';
    const files = { 'content/posts/e.md': essay };
    const sub = linkSite('https://example.org/sub/', { theme: true, files });
    const canonical = linkSite('https://example.org/sub/', { theme: true, extra: 'canonifyURLs = true\n', files });
    const root = linkSite('https://example.org/', { theme: true, files });
    try {
      for (const site of [sub, canonical, root]) expect(site.ok, `build failed:\n${site.stderr}`).toBe(true);
      const at = (base, p) => `${base}${p}`;
      for (const [site, label, base] of [[sub, 'sub', '/sub'], [canonical, 'canonifyURLs', 'https://example.org/sub'], [root, 'root', '']]) {
        const html = site.read('posts/e/index.html'); // the whole page: a callout's div would end `prose()` early
        const toc = html;
        expect(html, label).toContain(`<a href="${at(base, '/posts/target/')}">page</a>`);
        expect(html, label).toContain(`<a href="${at(base, '/posts/target/')}">no slash</a>`); // a page, whatever the slash
        expect(html, label).toContain(`<a href="${at(base, '/posts/target/')}">relative</a>`);
        expect(html, label).toContain(`<a href="${at(base, '/files/x.pdf?dl=1#p')}">file</a>`); // a static file, its query and fragment kept
        expect(html, label).toContain(`<a href="${at(base, '/')}">home</a>`);
        expect(html, label).toContain(`<a href="${at(base, '/files/100%25')}">pct</a>`); // a bad % escape is %25, and the link stays absolute
        expect(html, label).toContain('<a href="https://example.org/posts/target/">out</a>'); // absolute: as written
        expect(html, label).toContain('<a href="//cdn.example.net/posts/target/">cdn</a>'); // protocol-relative: as written
        expect(html, label).toContain('<a href="mailto:me@example.org">mail</a>');
        expect(html, label).toContain('<a href="#see">anchor</a>'); // an anchor is the page's own
        // a heading, and so the TOC; the callout shortcode's body (RenderString) and an alert
        expect(html, label).toContain(`<a href="${at(base, '/posts/target/')}">the page</a></h2>`);
        expect(toc, `${label}: the TOC`).toContain(`<a href="${at(base, '/posts/target/')}">the page</a>`);
        expect(html, label).toContain(`In a callout: <a href="${at(base, '/posts/target/')}">page</a> and <a href="${at(base, '/files/x.pdf')}">file</a>.`);
        expect(html, label).toContain(`In an alert: <a href="${at(base, '/posts/target/')}">page</a>.`);
      }
    } finally {
      sub.cleanup();
      canonical.cleanup();
      root.cleanup();
    }
  });

  test("on a site under a subpath a link that already starts with it — `relref`'s, a hand-written one, a static file's — is not given it twice, with canonifyURLs too; a root site writes all of them as it did", () => {
    const links = [
      ['r-relref', '{{% relref "target.md" %}}'], // Hugo writes /sub/posts/target/ (without canonifyURLs): a page
      ['r-angle', '{{< relref "target.md" >}}'], // the same through the other shortcode form: the hook sees a placeholder
      ['r-hand', '/sub/posts/target/'], // a page, with the subpath
      ['r-noslash', '/sub/posts/target'],
      ['r-file', '/sub/files/x.pdf'], // a file under static/, with it
      ['r-query', '/sub/files/x.pdf?dl=1#p'],
      ['r-home', '/sub/'],
      ['r-bare', '/sub'],
      ['r-nothing', '/sub/nowhere/'], // nothing answers: as written
      ['r-alike', '/subfoo/x/'], // starts with the same letters, not with the subpath: it gains it
      ['r-plain', '/posts/target/'], // no subpath: gains it
      ['r-static', '/files/x.pdf'],
    ];
    const essay = '---\ntitle: "E"\ndate: 2026-01-04\n---\n\n' + links.map(([text, destination]) => `[${text}](${destination})`).join(', ') + '.\n\n' +
      '{{< callout >}}\nIn a callout: [r-callout](/sub/posts/target/).\n{{< /callout >}}\n';
    const files = { 'content/posts/e.md': essay };
    const sub = linkSite('https://example.org/sub/', { theme: true, files });
    const canonical = linkSite('https://example.org/sub/', { theme: true, extra: 'canonifyURLs = true\n', files });
    const root = linkSite('https://example.org/', { theme: true, files });
    const under = (prefix) => ({
      'r-relref': `${prefix}/posts/target/`, 'r-angle': `${prefix}/posts/target/`, 'r-hand': `${prefix}/posts/target/`, 'r-noslash': `${prefix}/posts/target/`,
      'r-file': `${prefix}/files/x.pdf`, 'r-query': `${prefix}/files/x.pdf?dl=1#p`, 'r-home': `${prefix}/`, 'r-bare': `${prefix}/`,
      'r-nothing': `${prefix}/nowhere/`, 'r-alike': `${prefix}/subfoo/x/`, 'r-plain': `${prefix}/posts/target/`, 'r-static': `${prefix}/files/x.pdf`,
      'r-callout': `${prefix}/posts/target/`,
    });
    try {
      for (const site of [sub, canonical, root]) expect(site.ok, `build failed:\n${site.stderr}`).toBe(true);
      const hrefs = (site) => Object.fromEntries([...site.read('posts/e/index.html').matchAll(/<a href="([^"]*)">(r-[a-z]+)<\/a>/g)].map((m) => [m[2], m[1]]));
      expect(hrefs(sub), 'under a subpath').toEqual(under('/sub'));
      expect(hrefs(canonical), 'under a subpath, canonifyURLs: Hugo makes them absolute').toEqual(under('https://example.org/sub'));
      // a root site has no subpath to hold: what is written stays, but what a page answers to
      expect(hrefs(root), 'on a root site').toEqual({
        'r-relref': '/posts/target/', 'r-angle': '/posts/target/', 'r-hand': '/sub/posts/target/', 'r-noslash': '/sub/posts/target', 'r-file': '/sub/files/x.pdf',
        'r-query': '/sub/files/x.pdf?dl=1#p', 'r-home': '/sub/', 'r-bare': '/sub', 'r-nothing': '/sub/nowhere/', 'r-alike': '/subfoo/x/',
        'r-plain': '/posts/target/', 'r-static': '/files/x.pdf', 'r-callout': '/sub/posts/target/',
      });
    } finally {
      sub.cleanup();
      canonical.cleanup();
      root.cleanup();
    }
  });

  test('a colon in a root-relative link — in its query, its fragment, its first segment or a later one — does not keep the subpath off: it is a path, not a URL with a scheme', () => {
    // site-url.html skips any value holding a ":" (a front matter path may be a URL), and relURL reads "a:b/" as
    // the scheme "a": /search/?q=tag:go and /a:b/ were written without /sub/. The hook puts the subpath in front itself.
    const links = [
      ['c-query', '/search/?q=tag:go'],
      ['c-segment', '/a:b/'], // a first segment relURL would take for a scheme
      ['c-number', '/1:2/'],
      ['c-later', '/x/a:b/'],
      ['c-fragment', '/files/x.pdf#a:b'],
      ['c-plain', '/files/x.pdf?dl=1'], // no colon: as before
    ];
    const essay = '---\ntitle: "E"\ndate: 2026-01-04\n---\n\n' + links.map(([text, destination]) => `[${text}](${destination})`).join(', ') + '.\n';
    const files = { 'content/posts/e.md': essay };
    const sub = linkSite('https://example.org/sub/', { theme: true, files });
    const canonical = linkSite('https://example.org/sub/', { theme: true, extra: 'canonifyURLs = true\n', files });
    const root = linkSite('https://example.org/', { theme: true, files });
    const under = (prefix) => Object.fromEntries(links.map(([text, destination]) => [text, `${prefix}${destination}`]));
    try {
      for (const site of [sub, canonical, root]) expect(site.ok, `build failed:\n${site.stderr}`).toBe(true);
      const hrefs = (site) => Object.fromEntries([...site.read('posts/e/index.html').matchAll(/<a href="([^"]*)">(c-[a-z]+)<\/a>/g)].map((m) => [m[2], m[1]]));
      expect(hrefs(sub), 'under a subpath').toEqual(under('/sub'));
      expect(hrefs(canonical), 'under a subpath, canonifyURLs').toEqual(under('https://example.org/sub'));
      expect(hrefs(root), 'on a root site, as written').toEqual(under(''));
    } finally {
      sub.cleanup();
      canonical.cleanup();
      root.cleanup();
    }
  });

  test("a `../` is read from the folder of the page's file, as Hugo reads it: from posts/x.md, `../y/` is no sibling essay and stays as written, `y.md`, `/posts/y/` and `../posts/y/` find it — pretty and ugly URLs (the README says so)", () => {
    const essay = '---\ntitle: "X"\ndate: 2026-01-04\n---\n\n[d-file](y.md), [d-abs](/posts/y/), [d-up](../posts/y/), [d-dotdot](../y/), [d-dotdotmd](../y.md).\n';
    const files = { 'content/posts/x.md': essay, 'content/posts/y.md': '---\ntitle: "Y"\ndate: 2026-01-05\n---\n\nY.\n' };
    const pretty = linkSite('https://example.org/', { theme: true, files });
    const ugly = linkSite('https://example.org/', { theme: true, extra: 'uglyURLs = true\n', files });
    const hrefs = (site, file) => Object.fromEntries([...site.read(file).matchAll(/<a href="([^"]*)">(d-[a-z]+)<\/a>/g)].map((m) => [m[2], m[1]]));
    try {
      for (const site of [pretty, ugly]) expect(site.ok, `build failed:\n${site.stderr}`).toBe(true);
      // nothing answers to ../y/ or ../y.md from posts/x.md (they would be content/y): as written. With uglyURLs the page is
      // /posts/x.html, so what is written points one level too high — which is why the README says to write y.md
      expect(hrefs(pretty, 'posts/x/index.html')).toEqual({ 'd-file': '/posts/y/', 'd-abs': '/posts/y/', 'd-up': '/posts/y/', 'd-dotdot': '../y/', 'd-dotdotmd': '../y.md' });
      expect(hrefs(ugly, 'posts/x.html')).toEqual({ 'd-file': '/posts/y.html', 'd-abs': '/posts/y.html', 'd-up': '/posts/y.html', 'd-dotdot': '../y/', 'd-dotdotmd': '../y.md' });
    } finally {
      pretty.cleanup();
      ugly.cleanup();
    }
  });

  test("a path a page answers to as written still wins over the subpath reading: with a `sub` section under /sub/, `/sub/page/` is that section's page", () => {
    // Without the section, /sub/page/ would be page.md seen through the subpath; with it, the link names the content path
    // that exists, as it did before the subpath was looked for. The test above holds the other reading.
    const essay = '---\ntitle: "E"\ndate: 2026-01-04\n---\n\n[r-both](/sub/page/), [r-section](/sub/), [r-top](/page/).\n';
    const site = linkSite('https://example.org/sub/', {
      theme: true,
      files: {
        'content/posts/e.md': essay,
        'content/sub/page.md': '---\ntitle: "Sub page"\n---\n\nS.\n', // its URL under the baseURL: /sub/sub/page/
        'content/page.md': '---\ntitle: "Page"\n---\n\nP.\n', // /sub/page/
      },
    });
    try {
      expect(site.ok, `build failed:\n${site.stderr}`).toBe(true);
      const hrefs = Object.fromEntries([...site.read('posts/e/index.html').matchAll(/<a href="([^"]*)">(r-[a-z]+)<\/a>/g)].map((m) => [m[2], m[1]]));
      expect(hrefs).toEqual({ 'r-both': '/sub/sub/page/', 'r-section': '/sub/sub/', 'r-top': '/sub/page/' });
    } finally {
      site.cleanup();
    }
  });

  test('a link the hook can place never warns, and one it cannot never aborts: the build goes on', () => {
    // relative, root-relative, a bundle file, an anchor, a query alone, an unparseable one, a fragment of a page that is not there
    const essay = '---\ntitle: "E"\ndate: 2026-01-04\n---\n\n[a](nowhere), [b](/nowhere/), [c](../../../up.md), [d](?q=1), [e](#), [f](100%25/x), [g](100%/x), [h](/posts/e/#nope), [i](<a b/c d.md>), [j](\\x), [k](.), [l](..)\n';
    const site = linkSite('https://example.org/sub/', { theme: true, files: { 'content/posts/e.md': essay } });
    try {
      expect(site.ok, `build failed:\n${site.stderr}`).toBe(true);
      expect(site.log).not.toMatch(/WARN|ERROR/);
    } finally {
      site.cleanup();
    }
  });

  test('a link to a page whose kind is switched off stays as written: its page has no URL to resolve to', () => {
    // Hugo still answers GetPage "/" with a page when the home kind is disabled, one whose RelPermalink is empty
    const site = buildSite({
      config: `${BASE}mainSections = ["posts"]\ndisableKinds = ["home", "section", "taxonomy", "term", "RSS", "sitemap", "robotsTXT", "404"]\n`,
      files: {
        'content/posts/e.md': '---\ntitle: "E"\ndate: 2026-01-01\n---\n\n[home](/) and [posts](/posts/).\n',
        'layouts/single.html': '{{ .Content }}', // the theme's own pages need a home; the hook is what is under test
      },
    });
    try {
      expect(site.ok, `build failed:\n${site.stderr}`).toBe(true);
      expect(site.read('posts/e/index.html')).toContain('<a href="/">home</a> and <a href="/posts/">posts</a>');
    } finally {
      site.cleanup();
    }
  });

  test('an ordinary blockquote comes out byte for byte as Hugo writes it without the theme\'s hook', () => {
    const site = buildSite({ config: `${BASE}mainSections = ["posts"]\n${MARKUP}`, files: { 'content/posts/q.md': QUOTES } });
    const bare = buildSite({
      config: `baseURL = "https://example.org/"\ntitle = "Bare"\ndisableKinds = ["home", "section", "taxonomy", "term", "RSS", "sitemap", "robotsTXT", "404"]\n${MARKUP}`,
      files: { 'content/posts/q.md': QUOTES, 'layouts/single.html': '{{ .Content }}' },
    });
    try {
      expect(site.ok, `build failed:\n${site.stderr}`).toBe(true);
      expect(bare.ok, `build failed:\n${bare.stderr}`).toBe(true);
      const theirs = bare.read('posts/q/index.html');
      // the premise: every path of Hugo's own output is in there — attributes (no newline after the tag),
      // a nested quote, a quote inside a list item. Since Hugo 0.152 the text of a blockquote is no longer
      // trimmed, so each </blockquote> follows the content's own final newline.
      expect(theirs).toContain('<blockquote class="pull" id="q1"><p>with attributes</p>\n</blockquote>\n');
      expect(theirs).toContain('<p>inner</p>\n</blockquote>\n</blockquote>\n');
      expect(theirs).toContain('<blockquote>\n<p>in a list</p>\n</blockquote>\n</li>');
      expect(theirs).toContain('<blockquote data-x=""><p>empty</p>\n</blockquote>\n');
      expect(theirs).toContain('<blockquote title="say &quot;hi&quot; &amp; \'x\' &lt;b&gt;"><p>quoted</p>\n</blockquote>\n');
      expect(theirs).toContain('<blockquote data-n=""><p>zero</p>\n</blockquote>\n');
      expect((theirs.match(/<blockquote/g) || []).length).toBe(13);
      // the theme's page holds that exact content: no callout, no extra byte
      expect(site.read('posts/q/index.html')).toContain(theirs);
    } finally {
      site.cleanup();
      bare.cleanup();
    }
  });

  // [shortcode type, alert word, the class the callout gets, the label it shows]
  const CALLOUTS = [
    ['info', 'INFO', 'callout-info', 'Info'], ['tip', 'TIP', 'callout-tip', 'Tip'],
    ['warning', 'WARNING', 'callout-warning', 'Warning'], ['danger', 'DANGER', 'callout-danger', 'Danger'],
    ['note', 'NOTE', 'callout-note', 'Note'],
    ['important', 'IMPORTANT', 'callout-note', 'Important'], ['caution', 'CAUTION', 'callout-danger', 'Caution'],
  ];
  /** An essay holding each callout twice — the shortcode, then the alert — and the neutral one, alert only. */
  const calloutEssay = (skin) => `---\ntitle: "C"\ndate: 2026-01-01\n${skin ? `skin: ${skin}\n` : ''}---\n\nProse.\n\n` +
    CALLOUTS.map(([type, word]) =>
      `{{< callout type="${type}" title="A *${type}* title, \`code\` and a [link](/t/)" >}}\nThe ${type} body, with \`code\` and a [link](/x/):\n\n- one\n- two\n{{< /callout >}}\n\n` +
      `> [!${word}] A *${type}* title, \`code\` and a [link](/t/)\n> The ${type} body, with \`code\` and a [link](/x/):\n>\n> - one\n> - two\n\n`).join('') +
    '> [!quote] An Obsidian word\n> Neutral, with `code` and a [link](/x/).\n\n> A plain quote.\n';

  test('the callout shortcode and a blockquote alert render the same callout, for every type and alias', async ({ page }) => {
    const site = buildSite({ config: `${BASE}mainSections = ["posts"]\n[markup]\n  _merge = "deep"\n`, files: { 'content/posts/c.md': calloutEssay() } });
    try {
      expect(site.ok, `build failed:\n${site.stderr}`).toBe(true);
      await servePublic(page, site);
      await page.goto('http://fixture.test/posts/c/');
      const callouts = await page.locator('.prose > .callout').evaluateAll((els) => els.map((el) => ({
        html: el.outerHTML.replace(/\s+/g, ' ').replace(/> </g, '><'),
        cls: el.className,
        role: el.getAttribute('role'),
        label: el.querySelector('.callout-label').textContent.trim(),
        title: el.querySelector('.callout-title') && el.querySelector('.callout-title').innerHTML,
        icon: el.querySelector('.callout-label svg').getAttribute('aria-hidden'),
        list: el.querySelectorAll('.callout-body li').length,
        lastMargin: getComputedStyle(el.querySelector('.callout-body').lastElementChild).marginBottom,
      })));
      expect(callouts).toHaveLength(CALLOUTS.length * 2 + 1);
      CALLOUTS.forEach(([type, word, cls, label], i) => {
        const [short, alert] = [callouts[2 * i], callouts[2 * i + 1]];
        expect(alert.html, `the ${word} alert is the same markup as type="${type}"`).toBe(short.html);
        expect(short.cls).toBe(`callout ${cls}`);
        expect(short.role).toBe('note');
        expect(short.label, 'the label names the type in text').toBe(label);
        expect(short.title, 'the title is inline markdown').toBe(`A <em>${type}</em> title, <code>code</code> and a <a href="/t/">link</a>`);
        expect(short.icon).toBe('true');
        expect(short.list, 'the body is block markdown').toBe(2);
        expect(short.lastMargin, 'the body\'s last block sits on the padding').toBe('0px');
      });
      const neutral = callouts[CALLOUTS.length * 2];
      expect(neutral.cls).toBe('callout callout-neutral');
      expect(neutral.label, 'any other word: a neutral callout, labelled as written').toBe('quote');
      // a neutral callout's links are the text colour already: the hover thickens the underline too
      const link = page.locator('.callout-neutral .callout-body a');
      await link.hover();
      await expect(link).toHaveCSS('text-decoration-thickness', '2px');
      // and the plain quote is still a quote, not a callout
      await expect(page.locator('.prose > blockquote')).toHaveCount(1);
      await expect(page.locator('[role="alert"]')).toHaveCount(0);
    } finally {
      site.cleanup();
    }
  });

  test('a callout shortcode type that names no type is a build warning naming the file', () => {
    const site = buildSite({
      config: `${BASE}mainSections = ["posts"]\n`,
      files: { 'content/posts/c.md': '---\ntitle: "C"\ndate: 2026-01-01\n---\n\n{{< callout type="warnign" >}}\nTypo.\n{{< /callout >}}\n' },
    });
    try {
      expect(site.ok, 'a --panicOnWarning build stops on the warning').toBe(false);
      expect(site.stderr).toMatch(/posts[\\/]c\.md:\d+:\d+"?: callout type "warnign" is none of info, tip, warning, danger, note/);
    } finally {
      site.cleanup();
    }
  });

  // Each type's label, title, body, link and inline code against the callout's own wash as painted over
  // the page (inline code on its own chip, over that), on both skins: AA (4.5:1) for every one, as the
  // code colours are held. The accent links (4.3:1) and code (3.4–3.7:1) were under it on Neel's washes —
  // they take the callout's hue now.
  for (const [skin, ground] of [['neel', [13, 30, 53]], ['taj', [233, 231, 223]]]) {
    test(`callouts on ${skin === 'neel' ? 'Neel' : 'Taj'}: every label, title, body, link and inline code clears AA on its own wash`, async ({ page }) => {
      const site = buildSite({ config: `${BASE}mainSections = ["posts"]\n[markup]\n  _merge = "deep"\n`, files: { 'content/posts/c.md': calloutEssay(skin === 'taj' ? 'taj' : '') } });
      try {
        expect(site.ok, `build failed:\n${site.stderr}`).toBe(true);
        await servePublic(page, site);
        await page.goto('http://fixture.test/posts/c/');
        const bg = await toRGB(page, await page.locator('body').evaluate((b) => getComputedStyle(b).backgroundColor));
        expect(bg, `the ${skin} ground`).toEqual(ground);
        const seen = await page.locator('.prose > .callout').evaluateAll((els) => els.map((el) => ({
          cls: el.className.replace('callout ', ''),
          wash: getComputedStyle(el).backgroundColor,
          label: getComputedStyle(el.querySelector('.callout-label')).color,
          title: getComputedStyle(el.querySelector('.callout-title')).color,
          body: getComputedStyle(el.querySelector('.callout-body p')).color,
          link: getComputedStyle(el.querySelector('.callout-body a')).color,
          code: getComputedStyle(el.querySelector('.callout-body code')).color,
          chip: getComputedStyle(el.querySelector('.callout-body code')).backgroundColor,
          // the title takes inline markdown too: its link and code (the neutral one has a plain title)
          titleLink: el.querySelector('.callout-title a') && getComputedStyle(el.querySelector('.callout-title a')).color,
          titleCode: el.querySelector('.callout-title code') && getComputedStyle(el.querySelector('.callout-title code')).color,
          titleChip: el.querySelector('.callout-title code') && getComputedStyle(el.querySelector('.callout-title code')).backgroundColor,
        })));
        const ratios = [];
        for (const c of seen) {
          const wash = await toRGB(page, c.wash, `rgb(${ground.join(', ')})`); // the wash as painted on the ground
          for (const part of ['label', 'title', 'body', 'link']) {
            ratios.push([`${c.cls} ${part}`, Math.round(contrast(await toRGB(page, c[part]), wash) * 100) / 100]);
          }
          const chip = await toRGB(page, c.chip, `rgb(${wash.join(', ')})`); // the code's chip, over the wash
          ratios.push([`${c.cls} code`, Math.round(contrast(await toRGB(page, c.code), chip) * 100) / 100]);
          if (c.titleLink) {
            ratios.push([`${c.cls} title link`, Math.round(contrast(await toRGB(page, c.titleLink), wash) * 100) / 100]);
            const titleChip = await toRGB(page, c.titleChip, `rgb(${wash.join(', ')})`);
            ratios.push([`${c.cls} title code`, Math.round(contrast(await toRGB(page, c.titleCode), titleChip) * 100) / 100]);
          }
        }
        expect(ratios.length).toBe((CALLOUTS.length * 2 + 1) * 5 + CALLOUTS.length * 2 * 2);
        expect(ratios.filter(([, ratio]) => ratio < 4.5)).toEqual([]);
      } finally {
        site.cleanup();
      }
    });
  }

  // Callout edge cases, each its own fixture.
  test('in plain text a callout reads as words: a summary, the meta description and the feed', () => {
    // the label and the title were adjacent spans: "WarningRevoke last, not first…" in every plain-text use
    const essay = '---\ntitle: "C"\ndate: 2026-01-01\n---\n\n> [!WARNING] Revoke last, not first\n> A rotation step.\n';
    const site = buildSite({ config: `${BASE}mainSections = ["posts"]\n`, files: { 'content/posts/c.md': essay } });
    try {
      expect(site.ok, `build failed:\n${site.stderr}`).toBe(true);
      const html = site.read('posts/c/index.html');
      expect(html).toMatch(/<meta name="description" content="\s*Warning Revoke last, not first A rotation step\.\s*">/);
      expect(html).not.toContain('WarningRevoke');
      // a feed reader shows the callout without the theme's CSS: its icon keeps its 14px, not the column's width
      const feed = site.read('posts/index.xml');
      expect(feed).toContain('callout-icon');
      expect(feed).toContain('width=&#34;14&#34; height=&#34;14&#34;');
    } finally {
      site.cleanup();
    }
  });

  test('a footnote inside the callout shortcode is a build warning: its numbers collide with the page\'s', () => {
    const essay = '---\ntitle: "C"\ndate: 2026-01-01\n---\n\nPage.[^1]\n\n[^1]: Page note.\n\n{{< callout >}}\nInside.[^1]\n\n[^1]: Callout note.\n{{< /callout >}}\n';
    const site = buildSite({ config: `${BASE}mainSections = ["posts"]\n`, files: { 'content/posts/c.md': essay } });
    try {
      expect(site.ok, 'a --panicOnWarning build stops on the warning').toBe(false);
      expect(site.stderr).toMatch(/c\.md:\d+:\d+"?: a footnote inside the callout shortcode is numbered apart from the page's/);
    } finally {
      site.cleanup();
    }
  });

  test("a footnote reference inside the callout shortcode is a build warning: it can't reach the page's notes", () => {
    // RenderString can't see the page's footnotes: "[^2]" stayed literal and the page dropped the note's text
    const essay = '---\ntitle: "C"\ndate: 2026-01-01\n---\n\nPage.[^1]\n\n{{< callout >}}\nSee the note.[^2] And `[^a-z]` in code is no reference.\n{{< /callout >}}\n\n[^1]: One.\n[^2]: Two.\n';
    const codeOnly = '---\ntitle: "D"\ndate: 2026-01-01\n---\n\n{{< callout >}}\nA class: `[^a-z]`.\n{{< /callout >}}\n';
    const site = buildSite({ config: `${BASE}mainSections = ["posts"]\n`, files: { 'content/posts/c.md': essay } });
    const fine = buildSite({ config: `${BASE}mainSections = ["posts"]\n`, files: { 'content/posts/d.md': codeOnly } });
    try {
      expect(site.ok, 'a --panicOnWarning build stops on the warning').toBe(false);
      expect(site.stderr).toMatch(/c\.md:\d+:\d+"?: a footnote reference inside the callout shortcode can't reach the page's footnotes/);
      expect(fine.ok, `inline code that looks like one is no warning:\n${fine.stderr}`).toBe(true);
    } finally {
      site.cleanup();
      fine.cleanup();
    }
  });

  test("a label is its own i18n key, whatever the site's titleCaseStyle; a word the theme doesn't know is shown as written", () => {
    // `title "warning"` is "warning" under titleCaseStyle = "none", which missed calloutWarning — and a site's own
    // translation of it; with missing-translation placeholders on, an unknown word read "[i18n] calloutQuote"
    const essay = '---\ntitle: "C"\ndate: 2026-01-01\n---\n\n> [!WARNING]\n> One.\n\n{{< callout type="warning" >}}\nTwo.\n{{< /callout >}}\n\n> [!quote]\n> Three.\n';
    const site = buildSite({
      config: `${BASE}mainSections = ["posts"]\ntitleCaseStyle = "none"\nenableMissingTranslationPlaceholders = true\n`,
      files: { 'content/posts/c.md': essay, 'i18n/en.toml': 'calloutWarning = "Achtung"\n' },
    });
    try {
      expect(site.ok, `build failed:\n${site.stderr}`).toBe(true);
      const labels = [...site.read('posts/c/index.html').matchAll(/<span class="callout-label"><svg[\s\S]*?<\/svg>\s*([^<]*)<\/span>/g)].map((m) => m[1].trim());
      expect(labels).toEqual(['Achtung', 'Achtung', 'quote']);
    } finally {
      site.cleanup();
    }
  });

  test("a shortcode title reads as the same title in an alert: inline markdown, smart quotes, autolinks, never a block", () => {
    // the first guard (a zero-width space in front of every title) kept "2024. The year" from becoming a list, and
    // also stopped what opens a title: `_x_`, `**[x](/y/)**`, smart quotes, autolinks. It goes only in front of a
    // title that would open a block now; the alert's own title is the reference
    const titles = ['_Draft_ notes', '__Strong__ start', '**[RFC 123](/rfc/)** is final', '*(aside)* first', '"Quoted" title', "'Single' quotes",
      'https://example.com is down', '2024. The year', '1) first', '- not a list', '+ not one either', '> not a quote', '# not a heading', '[ref]: not a definition'];
    const param = (t) => (t.includes('"') ? `\`${t}\`` : `"${t}"`);
    const essay = '---\ntitle: "C"\ndate: 2026-01-01\n---\n\n' + titles.map((t) =>
      `{{< callout type="tip" title=${param(t)} >}}\nx\n{{< /callout >}}\n\n> [!TIP] ${t}\n> x\n\n`).join('');
    const site = buildSite({ config: `${BASE}mainSections = ["posts"]\n`, files: { 'content/posts/c.md': essay } });
    try {
      expect(site.ok, `build failed:\n${site.stderr}`).toBe(true);
      const html = site.read('posts/c/index.html');
      const rendered = [...html.matchAll(/<span class="callout-title">([\s\S]*?)<\/span><\/div>/g)].map((m) => m[1]);
      expect(rendered).toHaveLength(titles.length * 2);
      titles.forEach((t, i) => expect(rendered[2 * i], `the shortcode's "${t}" against the alert's`).toBe(rendered[2 * i + 1]));
      // and the ones that open something did: the alert is the reference, so prove it renders them
      expect(rendered[1]).toBe('<em>Draft</em> notes');
      expect(rendered[5]).toBe('<strong><a href="/rfc/">RFC 123</a></strong> is final');
      expect(rendered[13]).toContain('<a href="https://example.com">https://example.com</a>');
      expect(rendered[15]).toBe('2024. The year');
      expect(html).not.toContain('\u200b');
    } finally {
      site.cleanup();
    }
  });

  test('the shortcode takes its type and title positionally too, and a title stays one inline line', () => {
    // `{{< callout warning >}}` was silently an info callout; `title="2024. The year"` became an ordered list
    const essay = '---\ntitle: "C"\ndate: 2026-01-01\n---\n\n' +
      '{{< callout warning "Before you apply" >}}\nA.\n{{< /callout >}}\n\n' +
      '{{< callout type="tip" title="2024. The year" >}}\nB.\n{{< /callout >}}\n\n' +
      '{{< callout type="tip" title="- not a list" >}}\nC.\n{{< /callout >}}\n\n' +
      '{{< callout type="tip" title="*Very* important" >}}\nD.\n{{< /callout >}}\n';
    const site = buildSite({ config: `${BASE}mainSections = ["posts"]\n`, files: { 'content/posts/c.md': essay } });
    try {
      expect(site.ok, `build failed:\n${site.stderr}`).toBe(true);
      const html = site.read('posts/c/index.html');
      const callouts = [...html.matchAll(/<div class="callout (callout-\w+)"[\s\S]*?<span class="callout-title">([\s\S]*?)<\/span><\/div>/g)].map((m) => [m[1], m[2]]);
      expect(callouts).toEqual([
        ['callout-warning', 'Before you apply'],
        ['callout-tip', '2024. The year'],
        ['callout-tip', '- not a list'],
        ['callout-tip', '<em>Very</em> important'],
      ]);
      expect(html).not.toContain('\u200b'); // the guard's zero-width space comes off again
    } finally {
      site.cleanup();
    }
  });

  test("an alert keeps its markdown attributes' id and class, so a link to it still lands", () => {
    const essay = '---\ntitle: "C"\ndate: 2026-01-01\n---\n\nSee [the warning](#warn-1).\n\n> [!WARNING]\n> Careful.\n{#warn-1 .wide}\n';
    const site = buildSite({ config: `${BASE}mainSections = ["posts"]\n[markup.goldmark.parser.attribute]\n  block = true\n`, files: { 'content/posts/c.md': essay } });
    try {
      expect(site.ok, `build failed:\n${site.stderr}`).toBe(true);
      expect(site.read('posts/c/index.html')).toContain('<div id="warn-1" class="callout callout-warning wide" role="note">');
    } finally {
      site.cleanup();
    }
  });

  test("an alert whose title's markup runs on into the next line is a build warning naming the file, and its title is plain text: the callout keeps its body, and nothing the title opened leaks", async ({ page }) => {
    // Hugo's .AlertTitle is the HTML of the alert's first line, cut at the first newline of the HTML, and .Text starts where it was cut.
    // `**Bold that` ended the title in an open <strong> and began the body with its </strong>; a link whose title attribute was wrapped
    // (`[a](/x/ "a` and then `b")`) ended it in `<a href="…" title="a`, and the browser took the callout's own markup, up to the next
    // quote, for the attribute: the callout lost its body.
    const essay = (alert) => `---\ntitle: "C"\ndate: 2026-01-01\n---\n\n${alert}\n`;
    const CUT = {
      // name: the alert, the title shown, the words the body keeps (what Hugo hands over as the body's start is its own)
      bold: ['> [!TIP] **Bold that\n> continues** into the body.', 'Bold that', 'continues into the body.'],
      link: ['> [!WARNING] A [link](https://example.org/ "a\n> b") with a wrapped title.', 'A', 'with a wrapped title.'],
      nested: ['> [!NOTE] Nested **bold _and italic\n> continue_** after', 'Nested bold and italic', 'continue after'],
    };
    const config = `${BASE}mainSections = ["posts"]\n`;
    const files = Object.fromEntries(Object.entries(CUT).map(([name, [alert]]) => [`content/posts/${name}.md`, essay(alert)]));
    const strict = buildSite({ config, files: { 'content/posts/bold.md': files['content/posts/bold.md'] } });
    const lax = buildSite({ config, files, args: ['--panicOnWarning=false'] });
    try {
      expect(strict.ok, 'a --panicOnWarning build stops on the warning').toBe(false);
      expect(strict.stderr).toMatch(/posts[\\/]bold\.md:\d+:\d+"?: an alert's title is its first line, and its formatting must end on that line/);
      expect(lax.ok, `build failed:\n${lax.stderr}`).toBe(true);
      for (const name of Object.keys(CUT)) expect(lax.log, name).toMatch(new RegExp(`posts[\\\\/]${name}\\.md:\\d+:\\d+"?: an alert's title is its first line`));
      expect(lax.log.split("an alert's title is its first line").length - 1, 'one warning for each alert').toBe(Object.keys(CUT).length);
      await servePublic(page, lax);
      for (const [name, [, title, body]] of Object.entries(CUT)) {
        await page.goto(`http://fixture.test/posts/${name}/`);
        await expect(page.locator('.prose .callout'), name).toHaveCount(1);
        await expect(page.locator('.callout-body'), `${name}: the callout keeps its body`).toHaveCount(1);
        expect((await page.locator('.callout-title').textContent()).trim(), `${name}: the title`).toBe(title);
        expect(await page.locator('.callout-title').innerHTML(), `${name}: plain text, no markup left open`).not.toContain('<');
        expect(await page.locator('.callout-body').textContent(), `${name}: the body`).toContain(body);
        await expect(page.locator('.prose strong, .prose em, .prose a'), `${name}: nothing opened in the title leaks`).toHaveCount(0);
      }
    } finally {
      strict.cleanup();
      lax.cleanup();
    }
  });

  test('an alert title that ends in a hard break, or holds code, emphasis, a link, an image or a <wbr>, is no warning and is written as Hugo hands it over', () => {
    // a hard break ends the line as `Title<br>`, an image is `<img …>`, a raw <wbr> (the site allows raw HTML) is its own: void elements open
    // nothing, so none is a title cut inside markup
    const essay = '---\ntitle: "C"\ndate: 2026-01-01\n---\n\n' + [
      '> [!NOTE] Ends in a hard break  \n> next line',
      '> [!TIP] A `code` and *em* title\n> body',
      '> [!TIP] An image ![alt](/x.png) and a [link](/y/)\n> body',
      '> [!TIP] A long<wbr>word and a <kbd>key</kbd>\n> body',
      '> [!NOTE] Plain\n> body',
      '> [!NOTE]\n> No title.',
    ].join('\n\n') + '\n';
    const site = buildSite({ config: `${BASE}mainSections = ["posts"]\n[markup.goldmark.renderer]\n  unsafe = true\n`, files: { 'content/posts/c.md': essay } });
    try {
      expect(site.ok, `no warning, so a --panicOnWarning build passes:\n${site.stderr}`).toBe(true);
      const html = site.read('posts/c/index.html');
      expect([...html.matchAll(/<span class="callout-title">([\s\S]*?)<\/span><\/div>/g)].map((m) => m[1])).toEqual([
        'Ends in a hard break<br>',
        'A <code>code</code> and <em>em</em> title',
        'An image <img src="/x.png" alt="alt" loading="lazy" decoding="async"> and a <a href="/y/">link</a>',
        'A long<wbr>word and a <kbd>key</kbd>',
        'Plain',
      ]);
      expect(html.match(/<div class="callout-body">/g)).toHaveLength(6);
    } finally {
      site.cleanup();
    }
  });

  test('a callout keeps to its container: no outer margin as a note\'s only block, the body face in a quote, a heading flush with its head', async ({ page }) => {
    const essay = '---\ntitle: "C"\ndate: 2026-01-01\n---\n\nProse.\n\n> A quotation.\n>\n> > [!NOTE]\n> > Nested in it.\n\n> [!TIP]\n> ### A heading first\n>\n> Then text.\n>\n> > A pull-quote in the callout.\n\n> [!WARNING]\n> Last in the prose.\n';
    const site = buildSite({
      config: `${BASE}mainSections = ["posts"]\n`,
      files: {
        'content/posts/c.md': essay,
        'content/not-just-work/_index.md': '---\ntitle: "Off duty"\nentries:\n  - category: "Notes"\n    title: "An entry"\n    note: |\n      > [!TIP]\n      > A callout as the whole note.\n---\n',
      },
    });
    try {
      expect(site.ok, `build failed:\n${site.stderr}`).toBe(true);
      await servePublic(page, site);
      await page.goto('http://fixture.test/not-just-work/');
      const inNote = await page.locator('.callout').evaluate((el) => [getComputedStyle(el).marginTop, getComputedStyle(el).marginBottom]);
      expect(inNote, "a journal note's only block: no prose margins").toEqual(['0px', '0px']);
      await page.goto('http://fixture.test/posts/c/');
      const nested = await page.locator('.prose blockquote .callout .callout-body p').evaluate((p) => {
        const cs = getComputedStyle(p);
        return [cs.fontFamily.split(',')[0].replace(/"/g, ''), cs.fontStyle, cs.fontSize];
      });
      expect(nested, "inside a pull-quote, the callout's body keeps the body face").toEqual(['Anek Latin', 'normal', '16px']);
      const heading = await page.locator('.callout-tip .callout-body > :first-child').evaluate((h) => [h.tagName, getComputedStyle(h).marginTop]);
      expect(heading, 'a heading opening the body').toEqual(['H3', '0px']);
      const quote = await page.locator('.callout-tip .callout-body blockquote p').evaluate((p) => {
        const cs = getComputedStyle(p);
        return [cs.fontFamily.split(',')[0].replace(/"/g, ''), cs.fontStyle, cs.fontSize, cs.marginBottom];
      });
      expect(quote, 'a pull-quote inside a callout keeps its own face and spacing').toEqual(['Yrsa', 'italic', '24px', '0px']);
      expect(await page.locator('.prose > .callout:last-child').evaluate((el) => getComputedStyle(el).marginBottom), 'the prose\'s last callout keeps its margin').toBe('32px');
    } finally {
      site.cleanup();
    }
  });

  test('a callout never widens a phone page: a long title word, a long body word', async ({ page }) => {
    const word = 'Antidisestablishment'.repeat(3);
    const essay = `---\ntitle: "C"\ndate: 2026-01-01\n---\n\n> [!WARNING] ${word}\n> ${word}\n\n{{< callout type="tip" title="${word}" >}}\n${word}\n{{< /callout >}}\n`;
    const site = buildSite({ config: `${BASE}mainSections = ["posts"]\n`, files: { 'content/posts/c.md': essay } });
    try {
      expect(site.ok, `build failed:\n${site.stderr}`).toBe(true);
      await servePublic(page, site);
      await page.setViewportSize({ width: 390, height: 844 });
      await page.goto('http://fixture.test/posts/c/');
      await expect(page.locator('.callout')).toHaveCount(2);
      expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), 'the page scrolls sideways by').toBe(0);
    } finally {
      site.cleanup();
    }
  });

  // ── Code-copy ───────────────────────────────────────────────────────────────────────────
  // code-copy.js puts a copy button on each code block in .prose. The exampleSite has one plain block
  // a page; these are the shapes it doesn't: line numbers (inline, and in a table on a site without the
  // theme's markup config), a fence with no language (a bare <pre>), a page served over plain http.
  const codeSiteFiles = (fences) => ({ 'content/posts/c.md': `---\ntitle: "C"\ndate: 2026-01-01\n---\n\nProse.\n\n${fences}After.\n` });

  test('copying leaves out the line numbers, inline or in a table', { tag: '@clipboard' }, async ({ browser, browserName }) => {
    const fences = fence('go {linenos=true}', 'a := 1\nb := 2\n') + fence('go {linenos=true,hl_lines=[2]}', 'c := 3\nd := 4\n');
    const themed = buildSite({ config: `${BASE}mainSections = ["posts"]\n[markup]\n  _merge = "deep"\n`, files: codeSiteFiles(fences) });
    const bare = buildSite({ config: `${BASE}mainSections = ["posts"]\n`, files: codeSiteFiles(fences) }); // Hugo's own default: a table
    const context = await browser.newContext({ permissions: clipboardPermissions(browserName) });
    try {
      for (const [site, shape] of [[themed, 'inline'], [bare, 'table']]) {
        expect(site.ok, `build failed:\n${site.stderr}`).toBe(true);
        const page = await context.newPage();
        await servePublic(page, site, 'https://fixture.test');
        await page.goto('https://fixture.test/posts/c/');
        // the premise: line numbers, the way this build writes them — classed spans, or (Hugo's default,
        // inline-styled and classless) a two-cell table a block
        await expect(page.locator(shape === 'inline' ? '.prose .chroma .ln' : '.prose .highlight table')).toHaveCount(shape === 'inline' ? 4 : 2);
        await expect(page.locator('.prose .code-copy'), `${shape}: one button a block`).toHaveCount(2);
        const copied = [];
        for (const nth of [0, 1]) {
          await page.locator('.prose .code-copy').nth(nth).click();
          copied.push(await readClipboard(page));
        }
        expect(copied, `${shape}: the code alone`).toEqual(['a := 1\nb := 2', 'c := 3\nd := 4']);
        await page.close();
      }
    } finally {
      await context.close();
      themed.cleanup();
      bare.cleanup();
    }
  });

  test('a block that ends in a line of spaces copies without it: no newline is left to run a pasted command', { tag: '@clipboard' }, async ({ browser, browserName }) => {
    // Only one final newline came off a copy. Hugo trims a block's empty last lines
    // itself, but keeps one of spaces (an editor's indentation before the closing fence): "echo hello\n   \n"
    // copied as "echo hello\n   ", and the newline in it ran the command when pasted. Highlighted and bare.
    const site = buildSite({
      config: `${BASE}mainSections = ["posts"]\n[markup]\n  _merge = "deep"\n`,
      files: codeSiteFiles(fence('sh', 'echo hello\n   \n') + fence('', 'plain\n   \n')),
    });
    const context = await browser.newContext({ permissions: clipboardPermissions(browserName) });
    try {
      expect(site.ok, `build failed:\n${site.stderr}`).toBe(true);
      const page = await context.newPage();
      await servePublic(page, site, 'https://fixture.test');
      await page.goto('https://fixture.test/posts/c/');
      // the premise: the line of spaces is in the code as Hugo writes it
      expect(await page.locator('.prose pre').evaluateAll((pres) => pres.map((p) => /\n[ \t]+\n?$/.test(p.textContent)))).toEqual([true, true]);
      const copied = [];
      for (const nth of [0, 1]) {
        await page.locator('.prose .code-copy').nth(nth).click();
        copied.push(await readClipboard(page));
      }
      expect(copied).toEqual(['echo hello', 'plain']);
    } finally {
      await context.close();
      site.cleanup();
    }
  });

  test('a fence with no language gets a button on a wrapper of its own, and keeps its spacing', { tag: '@clipboard' }, async ({ browser, browserName }) => {
    const site = buildSite({ config: `${BASE}mainSections = ["posts"]\n[markup]\n  _merge = "deep"\n`, files: codeSiteFiles(fence('', 'plain text\n')) });
    const context = await browser.newContext({ permissions: clipboardPermissions(browserName) });
    try {
      expect(site.ok, `build failed:\n${site.stderr}`).toBe(true);
      expect(site.read('posts/c/index.html'), 'the premise: a bare <pre>').toMatch(/<p>Prose\.<\/p>\n<pre tabindex="0"><code>plain text/);
      const page = await context.newPage();
      await servePublic(page, site, 'https://fixture.test');
      await page.goto('https://fixture.test/posts/c/');
      const shape = await page.locator('.prose pre').evaluate((pre) => {
        const wrap = pre.parentElement;
        const after = wrap.nextElementSibling.getBoundingClientRect().top - wrap.getBoundingClientRect().bottom;
        return { wrap: wrap.className, button: !!wrap.querySelector(':scope > .code-copy'), preMargin: getComputedStyle(pre).marginBottom, gapAfter: Math.round(after * 10) / 10 }; // WebKit lays lines out in fractions of a pixel
      });
      expect(shape).toEqual({ wrap: 'code-block has-copy', button: true, preMargin: '0px', gapAfter: 22 });
      await page.locator('.code-copy').click();
      expect(await readClipboard(page)).toBe('plain text');
    } finally {
      await context.close();
      site.cleanup();
    }
  });

  test('on a plain-http page, with no Clipboard API, the button still copies, the old way', { tag: '@clipboard' }, async ({ browser, browserName }) => {
    const site = buildSite({ config: `${BASE}mainSections = ["posts"]\n[markup]\n  _merge = "deep"\n`, files: codeSiteFiles(fence('sh', 'echo hi\n')) });
    const context = await browser.newContext({ permissions: clipboardPermissions(browserName) });
    try {
      expect(site.ok, `build failed:\n${site.stderr}`).toBe(true);
      const page = await context.newPage();
      await servePublic(page, site); // http: not a secure context
      await page.goto('http://fixture.test/posts/c/');
      expect(await page.evaluate(() => window.isSecureContext)).toBe(false);
      await page.locator('.code-copy').click();
      await expect(page.locator('.code-copy')).toHaveClass(/is-copied/);
      await expect(page.locator('.code-copy'), 'focus back on the button, from the copy\'s own textarea').toBeFocused();
      // read it back from a secure page in the same browser
      const reader = await context.newPage();
      await servePublic(reader, site, 'https://fixture.test');
      await reader.goto('https://fixture.test/posts/c/');
      expect(await readClipboard(reader)).toBe('echo hi');
    } finally {
      await context.close();
      site.cleanup();
    }
  });

  test("the button's room leaves a highlighted line's band its full width", async ({ browser }) => {
    // the well keeps 46px at the end of a line for the button; a highlighted line's band reaches past that,
    // to the well's usual 18px, as it did before there was a button
    const site = buildSite({ config: `${BASE}mainSections = ["posts"]\n[markup]\n  _merge = "deep"\n`, files: codeSiteFiles(fence('go {hl_lines=[1]}', 'a := 1\nb := 2\n')) });
    const context = await browser.newContext();
    try {
      expect(site.ok, `build failed:\n${site.stderr}`).toBe(true);
      const page = await context.newPage();
      await servePublic(page, site);
      await page.goto('http://fixture.test/posts/c/');
      await expect(page.locator('.prose .code-copy')).toHaveCount(1);
      const room = await page.locator('.prose .highlight pre').evaluate((pre) => {
        const band = pre.querySelector('.line.hl').getBoundingClientRect();
        return { padding: getComputedStyle(pre).paddingRight, bandToBorder: Math.round(pre.getBoundingClientRect().right - band.right) };
      });
      expect(room).toEqual({ padding: '46px', bandToBorder: 19 }); // 18px of padding and the 1px border
    } finally {
      await context.close();
      site.cleanup();
    }
  });

  test("in a line-number table a long highlighted line, scrolled to its end, comes out from under the button", async ({ page }) => {
    // the band rule's negative margin once reached a table's code cell too, narrowing it, so the line overflowed
    // the table and the well's end room was counted from the table's edge: its end stayed under the button
    const long = `x := "${'a'.repeat(150)}"\n`;
    const site = buildSite({ config: `${BASE}mainSections = ["posts"]\n[markup]\n  _merge = "deep"\n`, files: codeSiteFiles(fence('go {linenos=table,hl_lines=[1]}', long)) });
    try {
      expect(site.ok, `build failed:\n${site.stderr}`).toBe(true);
      await servePublic(page, site);
      await page.goto('http://fixture.test/posts/c/');
      await expect(page.locator('.prose .highlight table')).toHaveCount(1); // the premise: a line-number table
      const gap = await page.locator('.prose .highlight').evaluate((block) => {
        const well = block.querySelector(':scope > div');
        well.scrollLeft = well.scrollWidth;
        const code = block.querySelector('td:last-child code');
        const range = document.createRange();
        range.selectNodeContents(code);
        const ends = [...range.getClientRects()].map((r) => r.right);
        return block.querySelector('.code-copy').getBoundingClientRect().left - Math.max(...ends);
      });
      expect(gap, 'the line ends left of the button by').toBeGreaterThan(0);
    } finally {
      site.cleanup();
    }
  });

  test("copying skips line numbers by what can't be selected: Hugo's classless inline ones", { tag: '@clipboard' }, async ({ browser, browserName }) => {
    // without the theme's markup config but with inline line numbers, Hugo writes each number as a classless
    // span styled user-select: none — code-copy.js's other test of a line number
    const site = buildSite({ config: `${BASE}mainSections = ["posts"]\n[markup.highlight]\n  lineNumbersInTable = false\n`, files: codeSiteFiles(fence('go {linenos=true}', 'a := 1\nb := 2\n')) });
    const context = await browser.newContext({ permissions: clipboardPermissions(browserName) });
    try {
      expect(site.ok, `build failed:\n${site.stderr}`).toBe(true);
      const html = site.read('posts/c/index.html');
      expect(html, 'the premise: classless, unselectable numbers').toMatch(/<span style="[^"]*user-select:none[^"]*">1<\/span>/);
      expect(html).not.toContain('class="ln"');
      const page = await context.newPage();
      await servePublic(page, site, 'https://fixture.test');
      await page.goto('https://fixture.test/posts/c/');
      await page.locator('.prose .code-copy').click();
      expect(await readClipboard(page)).toBe('a := 1\nb := 2');
    } finally {
      await context.close();
      site.cleanup();
    }
  });

  test('under a wrapper class of its own, a line-number table gets no button rather than one a cell', async ({ page }) => {
    // markup.highlight.wrapperClass other than "highlight": the script can't tell the block apart, and gave
    // each table cell a button — the first copying nothing and saying "Copied"
    const site = buildSite({
      config: `${BASE}mainSections = ["posts"]\n[markup.highlight]\n  noClasses = false\n  wrapperClass = "code"\n`,
      files: codeSiteFiles(fence('go {linenos=table}', 'a := 1\n') + fence('go', 'b := 2\n')),
    });
    try {
      expect(site.ok, `build failed:\n${site.stderr}`).toBe(true);
      await servePublic(page, site);
      await page.goto('http://fixture.test/posts/c/');
      await expect(page.locator('.prose .code')).toHaveCount(2); // the premise: both blocks under the custom wrapper
      expect(await page.locator('.prose .code-copy').evaluateAll((bs) => bs.map((b) => !!b.closest('table')))).toEqual([false]);
    } finally {
      site.cleanup();
    }
  });

  test('the production build ships the button: its template and an SRI-pinned script, only where there is code', () => {
    const site = buildSite({
      config: `${BASE}mainSections = ["posts"]\n`,
      files: { ...codeSiteFiles(fence('sh', 'echo hi\n')), 'content/about.md': '---\ntitle: "About"\n---\n\nNo code here.\n' },
    });
    try {
      expect(site.ok, `build failed:\n${site.stderr}`).toBe(true);
      const html = site.read('posts/c/index.html');
      expect(html).toMatch(/<template id="code-copy-template">\s*<button class="code-copy" type="button" aria-label="Copy code"/);
      expect(html).toMatch(/<script src="\/js\/code-copy\.min\.[0-9a-f]+\.js" integrity="sha512-[^"]+" crossorigin="anonymous" defer><\/script>/);
      expect(site.read('about/index.html')).not.toContain('code-copy');
    } finally {
      site.cleanup();
    }
  });

  // ── Tables ──────────────────────────────────────────────────────────────────────────────
  // The table's head and cells against the ground they sit on — an essay on Neel, on Taj, and a note on
  // the journal's ivory sheet: AA for both, as the code colours and callouts are held. The head is a
  // per-skin token: --text-4 clears it on the indigo, and on Taj it's the code's grey.
  test('a table head and its cells clear AA on Neel, on Taj and on the journal sheet', async ({ page }) => {
    const table = '| Item | Cost |\n|:--|--:|\n| One | $1 |\n| Two | $2 |\n';
    const site = buildSite({
      config: `${BASE}mainSections = ["posts"]\n`,
      files: {
        'content/posts/n.md': `---\ntitle: "N"\ndate: 2026-01-02\n---\n\n${table}`,
        'content/posts/t.md': `---\ntitle: "T"\ndate: 2026-01-01\nskin: taj\n---\n\n${table}`,
        'content/not-just-work/_index.md': `---\ntitle: "Off duty"\nskin: taj\nentries:\n  - category: "Tables"\n    note: |\n${table.split('\n').map((l) => `      ${l}`).join('\n')}\n---\n`,
      },
    });
    try {
      expect(site.ok, `build failed:\n${site.stderr}`).toBe(true);
      await servePublic(page, site);
      const seen = {};
      for (const [name, url, ground] of [['Neel essay', '/posts/n/', [13, 30, 53]], ['Taj essay', '/posts/t/', [233, 231, 223]], ['journal sheet', '/not-just-work/', [248, 246, 240]]]) {
        await page.goto(`http://fixture.test${url}`);
        const found = await page.locator('.table-wrap table').evaluate((t) => {
          let el = t; // the nearest painted ground: the journal's sheet, else the page
          while (el && getComputedStyle(el).backgroundColor === 'rgba(0, 0, 0, 0)') el = el.parentElement;
          return { ground: getComputedStyle(el || document.body).backgroundColor, head: getComputedStyle(t.querySelector('th')).color, cell: getComputedStyle(t.querySelector('td')).color };
        });
        const g = await toRGB(page, found.ground);
        expect(g, `${name}: the ground`).toEqual(ground);
        seen[name] = [
          Math.round(contrast(await toRGB(page, found.head), g) * 100) / 100,
          Math.round(contrast(await toRGB(page, found.cell), g) * 100) / 100,
        ];
      }
      for (const [name, [head, cell]] of Object.entries(seen)) {
        expect(head, `${name}: the head`).toBeGreaterThanOrEqual(4.5);
        expect(cell, `${name}: a cell`).toBeGreaterThanOrEqual(4.5);
      }
      test.info().annotations.push({ type: 'contrast (head, cell)', description: JSON.stringify(seen) });
      console.log('table contrast', JSON.stringify(seen));
    } finally {
      site.cleanup();
    }
  });

  // ── Analytics ──────────────────────────────────────────────────────────────
  // head.html: GoatCounter from params.analytics.goatcounter, Google Analytics from Hugo's own
  // [services.googleAnalytics] (its embedded template, which honours [privacy]) — production builds only,
  // so `hugo server` and a development build never count a visit.
  const ANALYTICS = `${BASE}[params.analytics]\n  goatcounter = "neel-test"\n[services.googleAnalytics]\n  id = "G-TEST123"\n`;
  const GC = '<script data-goatcounter="https://neel-test.goatcounter.com/count" async src="https://gc.zgo.at/count.js"></script>';

  test('analytics: GoatCounter and Google Analytics on every page of a production build', () => {
    const site = buildSite({ config: ANALYTICS, files: { 'content/about.md': '---\ntitle: "About"\n---\n\nHello.\n' } });
    try {
      expect(site.ok, `build failed:\n${site.stderr}`).toBe(true);
      for (const page of ['index.html', 'about/index.html', '404.html']) {
        const html = site.read(page);
        expect(html, `${page}: GoatCounter`).toContain(GC);
        expect(html, `${page}: Google Analytics`).toContain('googletagmanager.com/gtag/js?id=G-TEST123');
        expect(html.indexOf(GC), `${page}: in the <head>`).toBeLessThan(html.indexOf('</head>'));
      }
    } finally {
      site.cleanup();
    }
  });

  test('analytics: none in a development build — what `hugo server` serves', () => {
    const site = buildSite({ config: ANALYTICS, args: ['--environment', 'development'] });
    try {
      expect(site.ok, `build failed:\n${site.stderr}`).toBe(true);
      const html = site.read('index.html');
      expect(html).not.toContain('goatcounter');
      expect(html).not.toContain('googletagmanager');
    } finally {
      site.cleanup();
    }
  });

  test("analytics: Google Analytics honours Hugo's [privacy] switch; GoatCounter is its own param", () => {
    const off = buildSite({ config: `${ANALYTICS}[privacy.googleAnalytics]\n  disable = true\n` });
    const none = buildSite({ config: BASE });
    try {
      expect(off.ok, `build failed:\n${off.stderr}`).toBe(true);
      expect(none.ok, `build failed:\n${none.stderr}`).toBe(true);
      expect(off.read('index.html')).not.toContain('googletagmanager');
      expect(off.read('index.html')).toContain(GC);
      // a site that sets neither ships no analytics at all
      expect(none.read('index.html')).not.toMatch(/goatcounter|googletagmanager|gtag/);
    } finally {
      off.cleanup();
      none.cleanup();
    }
  });

  // A GoatCounter of your own: a value with a "/" in it is the full endpoint of an install you host. It is used
  // as written, and its script comes from the same host's /count.js. Only http and https with a host are taken;
  // anything else is a build warning and no GoatCounter. (A bare code, the hosted service's, is the tests above.)
  const OWN_COUNTER = (value) => `${BASE}[params.analytics]\n  goatcounter = ${JSON.stringify(value)}\n`;
  const ABOUT = { 'content/about.md': '---\ntitle: "About"\n---\n\nHello.\n' };

  test('analytics: the full endpoint of a GoatCounter of your own is used as written, and its script comes from the same host', () => {
    const forms = [
      ['https://stats.example.com/count', 'https://stats.example.com/count', 'https://stats.example.com/count.js'],
      ['https://stats.example.net:8443/hit', 'https://stats.example.net:8443/hit', 'https://stats.example.net:8443/count.js'], // a port, any path
      ['https://stats.example.com/count?a=1&b=2', 'https://stats.example.com/count?a=1&amp;b=2', 'https://stats.example.com/count.js'], // the query as written, the & as an attribute says it
    ];
    const sites = forms.map(([value]) => buildSite({ config: OWN_COUNTER(value), files: ABOUT }));
    try {
      sites.forEach((site, i) => {
        const [value, endpoint, script] = forms[i];
        expect(site.ok, `${value}: build failed:\n${site.stderr}`).toBe(true);
        for (const page of ['index.html', 'about/index.html', '404.html']) {
          const html = site.read(page);
          expect(html, `${value}: ${page}`).toContain(`<script data-goatcounter="${endpoint}" async src="${script}"></script>`);
          expect(html, `${value}: ${page} names nothing of the hosted service`).not.toMatch(/goatcounter\.com|gc\.zgo\.at/);
          expect(html.indexOf('data-goatcounter'), `${value}: ${page} in the <head>`).toBeLessThan(html.indexOf('</head>'));
        }
      });
    } finally {
      sites.forEach((site) => site.cleanup());
    }
  });

  // An http:// endpoint is taken as written too, and its script comes from the same host, but both then go over plain
  // HTTP, which a page served over https blocks as mixed content. It is one build warning, and the script is still
  // written (a site served over plain http may mean it). An https:// endpoint and a site code are no warning.
  test('analytics: a GoatCounter endpoint over plain http is one build warning and still writes the script; an https endpoint and a site code are no warning', () => {
    const plain = [
      ['http://stats.example.net:8080/hit', 'http://stats.example.net:8080/hit', 'http://stats.example.net:8080/count.js'], // a port, any path
      ['HTTP://stats.example.net/count', 'HTTP://stats.example.net/count', 'http://stats.example.net/count.js'], // the scheme is read in lower case; the endpoint is kept as written
    ];
    const quiet = ['https://stats.example.com/count', 'https://stats.example.net:8443/hit', 'mysite'];
    const strict = plain.map(([value]) => buildSite({ config: OWN_COUNTER(value), files: ABOUT }));
    const lax = plain.map(([value]) => buildSite({ config: OWN_COUNTER(value), files: ABOUT, args: ['--panicOnWarning=false'] }));
    const clean = quiet.map((value) => buildSite({ config: OWN_COUNTER(value), files: ABOUT }));
    try {
      plain.forEach(([value, endpoint, script], i) => {
        expect(strict[i].ok, `${value}: a failure under --panicOnWarning`).toBe(false);
        expect(strict[i].stderr, value).toContain(`params.analytics.goatcounter is ${JSON.stringify(value)}, which is an http:// endpoint`);
        expect(lax[i].ok, `${value}: build failed:\n${lax[i].stderr}`).toBe(true);
        // said once, however many pages carry the script, and it says what is sent, what an https page does with it, and what to use
        const warnings = lax[i].log.split('\n').filter((line) => line.includes('params.analytics.goatcounter is'));
        expect(warnings, `${value}: one warning`).toHaveLength(1);
        for (const part of ['go over plain HTTP', 'a page served over https blocks both as mixed content', 'Use an https:// endpoint']) {
          expect(warnings[0], `${value}: the warning says "${part}"`).toContain(part);
        }
        // and the script is written all the same
        for (const page of ['index.html', 'about/index.html', '404.html']) {
          const html = lax[i].read(page);
          expect(html, `${value}: ${page}`).toContain(`<script data-goatcounter="${endpoint}" async src="${script}"></script>`);
          expect(html.indexOf('data-goatcounter'), `${value}: ${page} in the <head>`).toBeLessThan(html.indexOf('</head>'));
        }
      });
      // buildSite runs --panicOnWarning, so a build that passes had no warning
      quiet.forEach((value, i) => {
        expect(clean[i].ok, `${value}: build failed:\n${clean[i].stderr}`).toBe(true);
        expect(clean[i].log, `${value}: nothing warned`).not.toContain('WARN');
        expect(clean[i].read('index.html'), `${value}: the script is written`).toMatch(/<script data-goatcounter="https:\/\/[^"]+" async src="https:\/\/[^"]+\/count\.js"><\/script>/);
      });
    } finally {
      [...strict, ...lax, ...clean].forEach((site) => site.cleanup());
    }
  });

  test('analytics: a GoatCounter value that is not a site code or an http(s) URL with a host is a build warning naming it, and adds no script', () => {
    const bad = [
      'ftp://stats.example.com/count',
      'javascript://stats.example.com/%0Aalert(1)',
      'file:///var/stats',
      'https://', // no host
      'https://exa mple.com/count', // not a URL
      '//stats.example.com/count', // no scheme: not a site code either
      'stats.example.com/count',
    ];
    const strict = bad.map((value) => buildSite({ config: OWN_COUNTER(value), files: ABOUT }));
    const lax = bad.map((value) => buildSite({ config: OWN_COUNTER(value), files: ABOUT, args: ['--panicOnWarning=false'] }));
    try {
      bad.forEach((value, i) => {
        expect(strict[i].ok, `${value}: a failure under --panicOnWarning`).toBe(false);
        expect(strict[i].stderr, value).toContain(`params.analytics.goatcounter is ${JSON.stringify(value)}`);
        expect(lax[i].ok, `${value}: build failed:\n${lax[i].stderr}`).toBe(true);
        expect(lax[i].log, value).toContain('GoatCounter is left out');
        for (const page of ['index.html', 'about/index.html']) {
          expect(lax[i].read(page), `${value}: ${page}`).not.toMatch(/goatcounter|count\.js/);
        }
      });
    } finally {
      [...strict, ...lax].forEach((site) => site.cleanup());
    }
  });

  test('analytics: a GoatCounter value that is not a string — a table, a list, a number, true — is a build warning naming it and adds no script; the build is not aborted', () => {
    // `[params.analytics.goatcounter]` with a `code = "mysite"` under it is the shape a reader would try first
    const shapes = [
      ['a table', '[params.analytics.goatcounter]\n  code = "mysite"\n', 'map[code:mysite]'],
      ['a list', '[params.analytics]\n  goatcounter = ["mysite"]\n', '[mysite]'],
      ['a number', '[params.analytics]\n  goatcounter = 123\n', '123'],
      ['true', '[params.analytics]\n  goatcounter = true\n', 'true'],
    ];
    const strict = shapes.map(([, toml]) => buildSite({ config: `${BASE}${toml}`, files: ABOUT }));
    const lax = shapes.map(([, toml]) => buildSite({ config: `${BASE}${toml}`, files: ABOUT, args: ['--panicOnWarning=false'] }));
    const off = buildSite({ config: `${BASE}[params.analytics]\n  goatcounter = false\n`, files: ABOUT });
    try {
      shapes.forEach(([what, , shown], i) => {
        expect(strict[i].ok, `${what}: a failure under --panicOnWarning`).toBe(false);
        expect(strict[i].stderr, what).toContain(`params.analytics.goatcounter is ${shown}, which is not a string`);
        expect(strict[i].stderr, `${what}: the warning, not a template abort`).not.toContain('unable to cast');
        expect(lax[i].ok, `${what}: build failed:\n${lax[i].stderr}`).toBe(true);
        expect(lax[i].log, what).toContain('GoatCounter is left out');
        for (const page of ['index.html', 'about/index.html', '404.html']) {
          expect(lax[i].read(page), `${what}: ${page}`).not.toMatch(/goatcounter|count\.js/);
        }
      });
      // an explicit false is no value: nothing to warn about, and no script
      expect(off.ok, `build failed:\n${off.stderr}`).toBe(true);
      expect(off.read('index.html')).not.toMatch(/goatcounter|count\.js/);
    } finally {
      [...strict, ...lax, off].forEach((site) => site.cleanup());
    }
  });

  // `hugo new` starts from the archetype named for the section, else default.md. The theme ships posts.md and
  // default.md: posts/ gets the essay's front matter, any other section the bare one, until the site keeps a copy
  // of posts.md as archetypes/<section>.md (README). The examples the archetype comments out must be ones that build.
  test("`hugo new posts/…` starts from the theme's essay archetype and a blog/ section from a copy of it in the site; its `listen` and `listenDuration` examples build", () => {
    const archetype = fs.readFileSync(path.join(THEME_ROOT, 'archetypes/posts.md'), 'utf8');
    const config = `${BASE}mainSections = ["posts", "blog"]\n`;
    const bare = buildSite({ config });
    const copied = buildSite({ config, files: { 'archetypes/blog.md': archetype } });
    const made = (site, file) => {
      const run = spawnSync(HUGO, ['new', file], { cwd: site.dir, encoding: 'utf8' });
      expect(run.status, `hugo new ${file}:\n${run.stdout}${run.stderr}`).toBe(0);
      return fs.readFileSync(path.join(site.dir, 'content', file), 'utf8');
    };
    const LENGTH = /^# listen: .*\n# listenDuration: "12:34" .*$/m; // the recording's length, right under the recording
    let built;
    try {
      const essay = made(bare, 'posts/my-first-essay.md');
      expect(essay).toContain('title: "My First Essay"');
      expect(essay).toContain('summary: ""');
      expect(essay).toMatch(LENGTH);
      // another section gets Hugo's default.md: no summary, tags or audio, until the site has a copy
      expect(made(bare, 'blog/plain.md')).not.toContain('summary:');
      const copy = made(copied, 'blog/essay.md');
      expect(copy).toContain('summary: ""');
      expect(copy).toMatch(LENGTH);
      // uncommented, the two examples are a recording the theme takes, "12:34" reading "(13 min)"
      const live = essay.replace(/^# (listen: )/m, '$1').replace(/^# (listenDuration: )/m, '$1');
      built = buildSite({ config, files: { 'content/posts/my-first-essay.md': live }, args: ['--buildDrafts'] });
      expect(built.ok, `build failed:\n${built.stderr}`).toBe(true);
      const html = built.read('posts/my-first-essay/index.html');
      expect(html).toContain('<audio id="ap-audio" preload="none" src="/audio/narration.mp3">');
      expect(html).toContain('<span class="ap-cta-dur" data-unit="min">(13 min)</span>');
    } finally {
      bare.cleanup();
      copied.cleanup();
      built?.cleanup();
    }
  });

  // Theme strings. The theme ships English only (i18n/en.toml) and Hugo falls back to the site's
  // default language for a string a language lacks, never to English: a site whose language has no
  // i18n file of its own gets every label empty (no "From" on the homepage, "2 " for "2 min read", empty
  // aria-labels). head.html warns, with an ID (`neel-i18n`) a site can silence.
  const THEME_STRINGS = fs.readFileSync(path.join(THEME_ROOT, 'i18n/en.toml'), 'utf8');
  const NO_STRINGS = (lang) => `Neel: no theme strings for language "${lang}". Copy the theme's i18n/en.toml to your site's i18n/${lang}.toml and translate it (for a regional English such as en-gb, a straight copy works).`;
  const langEssay = (title) => `---\ntitle: "${title}"\ndate: 2026-01-01\ntags: ["One"]\n---\n\n## A heading\n\nBody.\n`;
  /** A site whose default language is `lang`, with two essays (so more than one page asks for a label). */
  const langSite = (lang, { files = {}, config = '', args = [] } = {}) => buildSite({
    config: `${BASE}defaultContentLanguage = "${lang}"\nmainSections = ["posts"]\n${config}`,
    files: { 'content/posts/e.md': langEssay('E'), 'content/posts/f.md': langEssay('F'), ...files },
    args,
  });

  test('a language the theme has no strings for is a build warning naming it, printed once, and a failure under --panicOnWarning', () => {
    for (const lang of ['fr', 'en-gb']) {
      const strict = langSite(lang);
      const lax = langSite(lang, { args: ['--panicOnWarning=false'] });
      try {
        expect(strict.ok, `${lang}: a failure under --panicOnWarning`).toBe(false);
        expect(strict.stderr, lang).toContain(NO_STRINGS(lang));
        expect(lax.ok, `${lang}: build failed:\n${lax.stderr}`).toBe(true);
        expect(lax.log, lang).toContain(NO_STRINGS(lang));
        // every page asks for a label, and Hugo prints the warning once
        expect(lax.log.split('no theme strings').length - 1, `${lang}: warnings printed`).toBe(1);
        // what it warns about: the labels really are empty
        expect(lax.read('index.html'), lang).toContain('<p class="home-source"> <a');
        expect(lax.read('posts/e/index.html'), lang).toContain('<span>1 </span>'); // "1 min read" without its label
      } finally {
        strict.cleanup();
        lax.cleanup();
      }
    }
  });

  test("the site's own copy of en.toml for its language builds clean and renders the labels, the essay's breadcrumb among them", () => {
    const translations = THEME_STRINGS
      .replace(/^leadFrom\s*=.*$/m, 'leadFrom = "D\'après"')
      .replace(/^breadcrumb\s*=.*$/m, 'breadcrumb = "Fil d\'Ariane"');
    expect(translations).toContain('breadcrumb = "Fil d\'Ariane"'); // the copy has the key to translate
    const langs = ['fr', 'en-gb'];
    const copies = langs.map((lang) => langSite(lang, { files: { [`i18n/${lang}.toml`]: THEME_STRINGS } }));
    const translated = langSite('fr', { files: { 'i18n/fr.toml': translations } });
    try {
      copies.forEach((site, i) => {
        expect(site.ok, `${langs[i]}: build failed:\n${site.stderr}`).toBe(true);
        expect(site.log, langs[i]).not.toContain('no theme strings');
        expect(site.read('index.html'), langs[i]).toContain('<p class="home-source">From <a');
        expect(site.read('posts/e/index.html'), langs[i]).toContain('<span>1 min read</span>');
        expect(site.read('posts/e/index.html'), langs[i]).toContain('<nav class="article-breadcrumb" aria-label="Breadcrumb">');
      });
      // …and they are the site's: translated, the translations show
      expect(translated.ok, `build failed:\n${translated.stderr}`).toBe(true);
      expect(translated.read('index.html')).toContain('<p class="home-source">D&#39;après <a');
      expect(translated.read('posts/e/index.html')).toContain('<nav class="article-breadcrumb" aria-label="Fil d&#39;Ariane">');
    } finally {
      copies.forEach((site) => site.cleanup());
      translated.cleanup();
    }
  });

  test("a site that wants no strings silences the warning with `ignoreLogs = ['neel-i18n']`, the bare ID Hugo's own hint prints", () => {
    const quiet = langSite('fr', { config: 'ignoreLogs = ["neel-i18n"]\n' });
    try {
      expect(quiet.ok, `build failed under --panicOnWarning:\n${quiet.stderr}`).toBe(true);
      expect(quiet.log).not.toContain('no theme strings');
    } finally {
      quiet.cleanup();
    }
  });

  test('the warning holds with enableMissingTranslationPlaceholders, where a missing label is "[i18n] leadFrom", not empty', () => {
    const marked = langSite('fr', { config: 'enableMissingTranslationPlaceholders = true\n', args: ['--panicOnWarning=false'] });
    try {
      expect(marked.ok, `build failed:\n${marked.stderr}`).toBe(true);
      expect(marked.read('index.html')).toContain('<p class="home-source">[i18n] leadFrom <a');
      expect(marked.log).toContain(NO_STRINGS('fr'));
    } finally {
      marked.cleanup();
    }
  });

  test('on a site of two languages the warning names the one without strings; a language that falls back to English defaults is no case', () => {
    // fr the default and without strings: its labels are empty, and that is the warning. en has the theme's.
    // With en the default, a fr that has none falls back to the default language's strings: nothing to warn about.
    const languages = (first, second) => `[languages.${first}]\n  weight = 1\n[languages.${second}]\n  weight = 2\n`;
    const pages = (second) => ({ 'content/posts/e.md': langEssay('E'), [`content/posts/e.${second}.md`]: langEssay('E') });
    const frDefault = buildSite({
      config: `${BASE}defaultContentLanguage = "fr"\nmainSections = ["posts"]\n${languages('fr', 'en')}`,
      files: pages('en'),
      args: ['--panicOnWarning=false'],
    });
    const enDefault = buildSite({ config: `${BASE}defaultContentLanguage = "en"\nmainSections = ["posts"]\n${languages('en', 'fr')}`, files: pages('fr') });
    try {
      expect(frDefault.ok, `build failed:\n${frDefault.stderr}`).toBe(true);
      expect(frDefault.log).toContain(NO_STRINGS('fr'));
      expect(frDefault.log).not.toContain('language "en"');
      expect(frDefault.read('en/index.html')).toContain('<p class="home-source">From <a');
      expect(enDefault.ok, `build failed under --panicOnWarning:\n${enDefault.stderr}`).toBe(true);
      expect(enDefault.read('fr/index.html')).toContain('<p class="home-source">From <a');
    } finally {
      frDefault.cleanup();
      enDefault.cleanup();
    }
  });

  // ── head.html, on the sites the exampleSite is not ────────────────────────────────────────────────
  // tests/seo.spec.js reads the demo's own head. What the demo can't reach is built here: a title with markup
  // in it, a description from each source, share images, noindex, keywords, dates, icons, a paginated list,
  // the sitemap. Each page is read from the DOM of the built file, as a crawler reads it: entities decoded, and
  // a closing script tag written into a title would show as a second element.
  const SEO = `${BASE}mainSections = ["posts"]\n`;
  const seoPage = (front = '', body = 'Body text of the essay.') => `---\ntitle: "E"\n${front}---\n\n${body}\n`;
  /** The <head> of a page of a fixture that servePublic put at `origin`. A JSON-LD block that is not JSON throws here. */
  const headOf = async (page, route, origin = 'http://fixture.test') => {
    const response = await page.goto(`${origin}${route}`);
    expect(response.status(), `${route} loads`).toBe(200);
    const raw = await page.evaluate(() => ({
      title: document.title,
      titles: document.head.querySelectorAll('title').length,
      scripts: document.head.querySelectorAll('script').length,
      meta: [...document.head.querySelectorAll('meta')].map((m) => [m.getAttribute('name') ?? m.getAttribute('property'), m.getAttribute('content')]).filter(([key]) => key),
      links: [...document.head.querySelectorAll('link')].map((l) => ({ rel: l.getAttribute('rel'), href: l.getAttribute('href') })),
      ld: [...document.head.querySelectorAll('script[type="application/ld+json"]')].map((s) => s.textContent),
    }));
    const all = (key) => raw.meta.filter(([k]) => k === key).map(([, value]) => value);
    return {
      title: raw.title,
      titles: raw.titles,
      scripts: raw.scripts,
      all,
      meta: (key) => all(key)[0],
      links: (rel) => raw.links.filter((l) => l.rel === rel),
      ld: raw.ld.map((text) => JSON.parse(text)),
    };
  };

  test('the <title> and the cards give a page\'s title as written — quotes, an ampersand, a closing script tag — and its JSON-LD still parses', async ({ page }) => {
    const NAME = 'Fixture & Co "quoted"';
    const NASTY = 'A "quoted" </script><script>alert(1)</script> & title ✓ it\'s';
    const config = `baseURL = "https://example.org/"\ntitle = "Fixture & Co \\"quoted\\""\ntheme = "neel"\nmainSections = ["posts"]\n`;
    const files = { 'content/posts/nasty.md': `---\ntitle: 'A "quoted" </script><script>alert(1)</script> & title ✓ it''s'\ndate: 2026-01-10\n---\n\nBody.\n` };
    const tagline = buildSite({ config: `${config}[params]\n  tagline = "A tagline"\n`, files });
    const plain = buildSite({ config, files });
    try {
      expect(tagline.ok, `build failed:\n${tagline.stderr}`).toBe(true);
      expect(plain.ok, `build failed:\n${plain.stderr}`).toBe(true);
      await servePublic(page, tagline, 'http://tagline.test');
      await servePublic(page, plain, 'http://plain.test');
      // the home page: the site's name and its tagline, or the name alone; the cards never take the tagline
      const home = await headOf(page, '/', 'http://tagline.test');
      expect(home.title).toBe(`${NAME} — A tagline`);
      expect(home.meta('og:title')).toBe(NAME);
      expect(home.meta('twitter:title')).toBe(NAME);
      expect(home.ld).toHaveLength(1);
      expect(home.ld[0]).toMatchObject({ '@type': 'WebSite', name: NAME });
      expect((await headOf(page, '/', 'http://plain.test')).title, 'no tagline: the name alone').toBe(NAME);
      // an essay with markup in its title
      const h = await headOf(page, '/posts/nasty/', 'http://tagline.test');
      expect(h.title).toBe(`${NASTY} — ${NAME}`);
      expect(h.titles, 'one <title>').toBe(1);
      expect(h.meta('og:title')).toBe(NASTY);
      expect(h.meta('twitter:title')).toBe(NASTY);
      expect(h.meta('og:site_name')).toBe(NAME);
      expect(h.scripts, 'the JSON-LD is the head\'s one script: nothing broke out of it or the title').toBe(1);
      expect(h.ld).toHaveLength(1);
      expect(h.ld[0]).toMatchObject({ '@type': 'Article', headline: NASTY, author: { name: NAME }, publisher: { name: NAME } });
    } finally {
      tagline.cleanup();
      plain.cleanup();
    }
  });

  test('the description is the page\'s own `description`, else its summary, else its text, else the site\'s — plain text, safe in the attribute, cut at 160 (the cards at 200)', async ({ page }) => {
    const long = Array.from({ length: 80 }, (_, i) => `word${i}`).join(' ');
    const files = {
      'content/posts/front.md': seoPage(`description: 'Say "cheese" & <b>smile</b>, it''s a <i>test</i>'\nsummary: "Not this one."\n`, 'Nor this.'),
      'content/posts/summary.md': seoPage('summary: "The **summary**, with a [link](/x/)."\n', 'Nor this body.'),
      'content/posts/text.md': seoPage('', 'The first paragraph, in **bold** and [linked](/x/).'),
      'content/posts/empty.md': seoPage('', ''),
      'content/posts/long.md': seoPage(`summary: "${long}"\n`),
    };
    const site = buildSite({ config: `${SEO}[params]\n  description = "The site, in a line."\n`, files });
    const bare = buildSite({ config: SEO, files: { 'content/posts/empty.md': seoPage('', '') } });
    try {
      expect(site.ok, `build failed:\n${site.stderr}`).toBe(true);
      expect(bare.ok, `build failed:\n${bare.stderr}`).toBe(true);
      await servePublic(page, site, 'http://site.test');
      await servePublic(page, bare, 'http://bare.test');
      const same = (h, text, what) => {
        for (const key of ['description', 'og:description', 'twitter:description']) expect(h.meta(key)?.trim(), `${what}: ${key}`).toBe(text);
      };
      same(await headOf(page, '/posts/front/', 'http://site.test'), 'Say "cheese" & smile, it\'s a test', 'a `description`, over the summary');
      same(await headOf(page, '/posts/summary/', 'http://site.test'), 'The summary, with a link.', 'a summary, as plain text');
      same(await headOf(page, '/posts/text/', 'http://site.test'), 'The first paragraph, in bold and linked.', 'the text, with no summary');
      same(await headOf(page, '/posts/empty/', 'http://site.test'), 'The site, in a line.', 'a page with nothing to say takes the site\'s');
      same(await headOf(page, '/', 'http://site.test'), 'The site, in a line.', 'the home page');
      // …and a site with nothing to say says nothing: no empty tag
      for (const route of ['/posts/empty/', '/']) {
        const h = await headOf(page, route, 'http://bare.test');
        for (const key of ['description', 'og:description', 'twitter:description']) expect(h.all(key), `${route}: no ${key}`).toEqual([]);
      }
      // the cut: 160 characters and an ellipsis for the description, 200 for the cards, the same words
      const h = await headOf(page, '/posts/long/', 'http://site.test');
      const short = h.meta('description');
      const card = h.meta('og:description');
      expect(short.endsWith(' …'), 'an ellipsis').toBe(true);
      expect(short.length).toBeGreaterThan(150);
      expect(short.length).toBeLessThanOrEqual(162);
      expect(card.endsWith(' …')).toBe(true);
      expect(card.length).toBeGreaterThan(190);
      expect(card.length).toBeLessThanOrEqual(202);
      expect(card.startsWith(short.slice(0, -2))).toBe(true);
      expect(h.meta('twitter:description')).toBe(card);
    } finally {
      site.cleanup();
      bare.cleanup();
    }
  });

  test("a description's whitespace is plain: every run of it, newlines included, is one space and none is left at either end — from a block or folded scalar, a summary, the site's; the cut counts it so; a source with nothing but whitespace or markup in it is passed over", async ({ page }) => {
    const words = (sep) => Array.from({ length: 60 }, (_, i) => `word${i}`).join(sep);
    const files = {
      'content/posts/block.md': seoPage('description: |\n  A first line,\n  a second.\n'),
      'content/posts/folded.md': seoPage('description: >\n  Folded\n  text\n'),
      'content/posts/padded.md': seoPage('description: "  padded \\t and\\n\\nspread  \\n"\n'),
      'content/posts/tags.md': seoPage('description: "a <b>bold</b>\\n   and <br> more"\n'),
      'content/posts/paragraphs.md': seoPage('', 'First paragraph,\nwrapped.\n\nSecond paragraph.'),
      'content/posts/blank.md': seoPage('description: "  \\n "\n', 'The body speaks.'), // nothing but whitespace: the summary speaks instead
      'content/posts/image.md': seoPage('', '![](/x.png)'), // nothing but markup: the site speaks
      'content/posts/empty.md': seoPage('', ''),
      'content/posts/entity.md': seoPage('summary: "It\'s here."\n'), // Hugo writes the apostrophe as an entity: it stays one
      'content/posts/spread.md': seoPage(`description: "${words('\\n\\n')}"\n`),
      'content/posts/spaced.md': seoPage(`description: "${words(' ')}"\n`),
    };
    const site = buildSite({ config: `${SEO}[params]\n  description = """\n  A site,\n  in lines.\n"""\n`, files });
    try {
      expect(site.ok, `build failed:\n${site.stderr}`).toBe(true);
      await servePublic(page, site);
      const KEYS = ['description', 'og:description', 'twitter:description'];
      for (const [route, text] of [
        ['/posts/block/', 'A first line, a second.'],
        ['/posts/folded/', 'Folded text'],
        ['/posts/padded/', 'padded and spread'],
        ['/posts/tags/', 'a bold and more'],
        ['/posts/paragraphs/', 'First paragraph, wrapped. Second paragraph.'],
        ['/posts/blank/', 'The body speaks.'],
        ['/posts/image/', 'A site, in lines.'],
        ['/posts/empty/', 'A site, in lines.'],
        ['/posts/entity/', 'It’s here.'],
        ['/', 'A site, in lines.'],
      ]) {
        const h = await headOf(page, route);
        for (const key of KEYS) expect(h.all(key), `${route}: ${key}`).toEqual([text]);
      }
      // the JSON-LD says the site's the same way
      expect((await headOf(page, '/')).ld[0]).toMatchObject({ '@type': 'WebSite', description: 'A site, in lines.' });
      // the cut counts the text as it reads: sixty words a blank line apart cut where sixty a space apart do
      const spread = await headOf(page, '/posts/spread/');
      const spaced = await headOf(page, '/posts/spaced/');
      for (const key of KEYS) {
        expect(spread.meta(key), `${key}: the same cut`).toBe(spaced.meta(key));
        expect(spread.meta(key), `${key}: cut, on one line`).toMatch(/^word0 word1 .* …$/);
      }
    } finally {
      site.cleanup();
    }
  });

  test('the share image is the page\'s own, else `defaultImage`; a URL stays as written; the card is large only with an image; twitter:site comes from `social.twitter`', async ({ page }) => {
    const files = {
      'content/posts/own.md': seoPage('image: https://cdn.example.net/x.png\n'),
      'content/posts/proto.md': seoPage('image: //cdn.example.net/x.png\n'),
      'content/posts/plain.md': seoPage(''),
    };
    const site = buildSite({ config: `${SEO}[params]\n  defaultImage = "/img/default.png"\n  [params.social]\n    twitter = "@fixture"\n`, files });
    const none = buildSite({ config: SEO, files });
    try {
      expect(site.ok, `build failed:\n${site.stderr}`).toBe(true);
      expect(none.ok, `build failed:\n${none.stderr}`).toBe(true);
      await servePublic(page, site, 'http://site.test');
      await servePublic(page, none, 'http://none.test');
      for (const [route, image] of [
        ['/posts/own/', 'https://cdn.example.net/x.png'],
        ['/posts/proto/', '//cdn.example.net/x.png'],
        ['/posts/plain/', 'https://example.org/img/default.png'], // the site's
        ['/', 'https://example.org/img/default.png'],
      ]) {
        const h = await headOf(page, route, 'http://site.test');
        expect(h.all('og:image'), `${route}: og:image`).toEqual([image]);
        expect(h.all('twitter:image'), `${route}: twitter:image`).toEqual([image]);
        expect(h.meta('twitter:card'), `${route}: card`).toBe('summary_large_image');
        expect(h.all('twitter:site'), `${route}: twitter:site`).toEqual(['@fixture']);
      }
      // a site with no default image and no Twitter account: a page with no image of its own gets a small card, and none of these tags
      for (const route of ['/posts/plain/', '/']) {
        const h = await headOf(page, route, 'http://none.test');
        expect(h.meta('twitter:card'), `${route}: card`).toBe('summary');
        for (const key of ['og:image', 'twitter:image', 'twitter:site']) expect(h.all(key), `${route}: ${key}`).toEqual([]);
      }
      expect((await headOf(page, '/posts/own/', 'http://none.test')).meta('twitter:card'), 'its own image makes the card large').toBe('summary_large_image');
    } finally {
      site.cleanup();
      none.cleanup();
    }
  });

  test("an essay's JSON-LD carries its share image, the one og:image has, as an absolute URL — its own (a URL, a //host one, a site path, a map's, a bundle file) else `defaultImage`, under a subpath and over http too; a page with none has no `image` key", async ({ page }) => {
    const files = {
      'content/posts/url.md': seoPage('image: https://cdn.example.net/x.png\n'),
      'content/posts/proto.md': seoPage('image: //cdn.example.net/x.png\n'),
      'content/posts/path.md': seoPage('image: /img/own.png\n'),
      'content/posts/map.md': seoPage('cover:\n  image: /img/map.png\n  alt: A cover\n'),
      'content/posts/bundle/index.md': seoPage('image: cover.png\n'),
      'content/posts/bundle/cover.png': 'not really a png',
      'content/posts/plain.md': seoPage(''),
      'content/about.md': seoPage(''), // a generic page is an Article too
    };
    const sites = [
      // origin it is served at, config, and the `image` of each page's JSON-LD (null: none)
      ['http://site.test', `${SEO}[params]\n  defaultImage = "/img/default.png"\n`, {
        '/posts/url/': 'https://cdn.example.net/x.png',
        '/posts/proto/': 'https://cdn.example.net/x.png', // the card keeps "//cdn…" as written; the structured data writes it out
        '/posts/path/': 'https://example.org/img/own.png',
        '/posts/map/': 'https://example.org/img/map.png',
        '/posts/bundle/': 'https://example.org/posts/bundle/cover.png',
        '/posts/plain/': 'https://example.org/img/default.png',
        '/about/': 'https://example.org/img/default.png',
      }],
      // http, and a subpath: the scheme of the page, and the subpath in each of its own paths
      ['http://sub.test', `${SEO.replace('https://example.org/', 'http://example.org/sub/')}[params]\n  defaultImage = "img/default.png"\n`, {
        '/posts/url/': 'https://cdn.example.net/x.png',
        '/posts/proto/': 'http://cdn.example.net/x.png',
        '/posts/path/': 'http://example.org/sub/img/own.png',
        '/posts/map/': 'http://example.org/sub/img/map.png',
        '/posts/bundle/': 'http://example.org/sub/posts/bundle/cover.png',
        '/posts/plain/': 'http://example.org/sub/img/default.png',
        '/about/': 'http://example.org/sub/img/default.png',
      }],
      // no default image: the pages with none of their own have no key
      ['http://none.test', SEO, {
        '/posts/url/': 'https://cdn.example.net/x.png',
        '/posts/proto/': 'https://cdn.example.net/x.png',
        '/posts/path/': 'https://example.org/img/own.png',
        '/posts/map/': 'https://example.org/img/map.png',
        '/posts/bundle/': 'https://example.org/posts/bundle/cover.png',
        '/posts/plain/': null,
        '/about/': null,
      }],
    ].map(([origin, config, expected]) => [origin, buildSite({ config, files }), expected]);
    try {
      for (const [origin, built, expected] of sites) {
        expect(built.ok, `${origin}: build failed:\n${built.stderr}`).toBe(true);
        await servePublic(page, built, origin);
        for (const [route, image] of Object.entries(expected)) {
          const h = await headOf(page, route, origin);
          expect(h.ld, `${origin}${route}: one JSON-LD block`).toHaveLength(1);
          expect(h.ld[0]['@type'], `${origin}${route}`).toBe('Article');
          if (image === null) {
            expect(h.ld[0], `${origin}${route}: no image, no key`).not.toHaveProperty('image');
            expect(h.all('og:image'), `${origin}${route}: and no card image`).toEqual([]);
          } else {
            expect(h.ld[0].image, `${origin}${route}`).toBe(image);
            // the card's image is the same one (a //host URL as written)
            expect(h.all('og:image'), `${origin}${route}: og:image`).toEqual([route === '/posts/proto/' ? '//cdn.example.net/x.png' : image]);
          }
        }
      }
    } finally {
      sites.forEach(([, built]) => built.cleanup());
    }
  });

  test("`noindex` turns a page away from search engines: the site's param every page, a page's own only that page", async ({ page }) => {
    const essay = (n, front = '') => seoPage(`date: 2026-01-0${n}\ntags: ["One"]\n${front}`);
    const all = buildSite({ config: `${SEO}[params]\n  noindex = true\n`, files: { 'content/posts/a.md': essay(1), 'content/posts/b.md': essay(2) } });
    const one = buildSite({ config: SEO, files: { 'content/posts/hidden.md': essay(1, 'noindex: true\n'), 'content/posts/shown.md': essay(2) } });
    try {
      expect(all.ok, `build failed:\n${all.stderr}`).toBe(true);
      expect(one.ok, `build failed:\n${one.stderr}`).toBe(true);
      await servePublic(page, all, 'http://all.test');
      await servePublic(page, one, 'http://one.test');
      for (const route of ['/', '/posts/', '/posts/a/', '/tags/one/', '/tags/']) {
        expect((await headOf(page, route, 'http://all.test')).all('robots'), `site noindex: ${route}`).toEqual(['noindex, nofollow']);
      }
      for (const [route, robots] of [
        ['/posts/hidden/', 'noindex, nofollow'],
        ['/posts/shown/', 'index, follow'],
        ['/posts/', 'index, follow'],
        ['/tags/one/', 'index, follow'],
        ['/', 'index, follow'],
      ]) {
        expect((await headOf(page, route, 'http://one.test')).all('robots'), `page noindex: ${route}`).toEqual([robots]);
      }
    } finally {
      all.cleanup();
      one.cleanup();
    }
  });

  test("a page that is `noindex` is left out of the site's own search too — no data-pagefind-body, by its front matter or a section's cascade — while a normal page keeps it, and a site-wide `params.noindex` leaves the search alone", () => {
    // Pagefind indexes only the pages that carry data-pagefind-body, once any page does. baseof.html wrote it on every single page, so
    // a page the search engines were told to leave alone was still found from /search/.
    const files = {
      'content/posts/shown.md': seoPage('date: 2026-01-01\n'),
      'content/posts/hidden.md': seoPage('date: 2026-01-02\nnoindex: true\n'),
      'content/posts/private/_index.md': '---\ntitle: "Private"\ncascade:\n  noindex: true\n---\n',
      'content/posts/private/inside.md': seoPage('date: 2026-01-03\n'), // noindex by the cascade of its section
      'content/about.md': seoPage('noindex: true\n'), // a page outside the essays
      'content/contact.md': seoPage(''),
      'content/search.md': '---\ntitle: "Search"\ntype: search\n---\n',
    };
    const one = buildSite({ config: SEO, files });
    const all = buildSite({ config: `${SEO}[params]\n  noindex = true\n`, files });
    const searchable = (site, rel) => site.read(rel).includes(' data-pagefind-body');
    try {
      expect(one.ok, `build failed:\n${one.stderr}`).toBe(true);
      expect(all.ok, `build failed:\n${all.stderr}`).toBe(true);
      for (const rel of ['posts/shown/index.html', 'contact/index.html']) expect(searchable(one, rel), `${rel}: a normal page is searchable`).toBe(true);
      for (const rel of ['posts/hidden/index.html', 'posts/private/inside/index.html', 'about/index.html']) {
        expect(robotsOf(one, rel), `${rel}: robots`).toBe('noindex, nofollow');
        expect(searchable(one, rel), `${rel}: noindex, so out of the search too`).toBe(false);
      }
      // the site's `params.noindex` turns the search engines away from every page and leaves the site its own search (a staging site):
      // the pages that set `noindex` themselves stay out of it, as above
      for (const rel of ['posts/shown/index.html', 'contact/index.html']) {
        expect(robotsOf(all, rel), `${rel}: robots`).toBe('noindex, nofollow');
        expect(searchable(all, rel), `${rel}: still in the site's own search`).toBe(true);
      }
      for (const rel of ['posts/hidden/index.html', 'posts/private/inside/index.html', 'about/index.html']) expect(searchable(all, rel), `${rel}: its own noindex, still out`).toBe(false);
      // the search page keeps opting out of its own index
      expect(one.read('search/index.html')).toContain('data-pagefind-ignore="all"');
      expect(searchable(one, 'search/index.html')).toBe(false);
    } finally {
      one.cleanup();
      all.cleanup();
    }
  });

  test('keywords: a page names its own keywords then its tags, de-duplicated, after the site\'s (written as one string); no keywords, no tag', async ({ page }) => {
    const files = {
      'content/posts/both.md': seoPage('date: 2026-01-01\nkeywords: ["k1", "t1"]\ntags: ["t1", "T2"]\n'),
      'content/posts/tags.md': seoPage('date: 2026-01-01\ntags: ["t1"]\n'),
      'content/posts/none.md': seoPage('date: 2026-01-01\n'),
    };
    const own = buildSite({ config: SEO, files });
    const site = buildSite({ config: `${SEO}[params]\n  keywords = "s1, s2"\n`, files });
    try {
      expect(own.ok, `build failed:\n${own.stderr}`).toBe(true);
      expect(site.ok, `build failed:\n${site.stderr}`).toBe(true);
      await servePublic(page, own, 'http://own.test');
      await servePublic(page, site, 'http://site.test');
      for (const [origin, expected] of [
        ['http://own.test', { '/posts/both/': ['k1, t1, T2'], '/posts/tags/': ['t1'], '/posts/none/': [], '/': [] }],
        ['http://site.test', { '/posts/both/': ['s1, s2, k1, t1, T2'], '/posts/tags/': ['s1, s2, t1'], '/posts/none/': ['s1, s2'], '/': ['s1, s2'] }],
      ]) {
        for (const [route, keywords] of Object.entries(expected)) {
          expect((await headOf(page, route, origin)).all('keywords'), `${origin}${route}`).toEqual(keywords);
        }
      }
    } finally {
      own.cleanup();
      site.cleanup();
    }
  });

  test('the dates: published and modified in ISO 8601 as written (a day alone is midnight UTC, an offset is kept), the JSON-LD gives the day; a page with no date says none', async ({ page }) => {
    const site = buildSite({
      config: SEO,
      files: {
        'content/posts/day.md': seoPage('date: 2026-01-01\n'),
        'content/posts/offset.md': seoPage('date: 2026-03-04T10:00:00+05:30\n'),
        'content/posts/edited.md': seoPage('date: 2026-01-01\nlastmod: 2026-02-02T03:04:05Z\n'),
        'content/posts/dateless.md': seoPage(''),
      },
    });
    try {
      expect(site.ok, `build failed:\n${site.stderr}`).toBe(true);
      await servePublic(page, site);
      for (const [route, published, modified, day, edited] of [
        ['/posts/day/', '2026-01-01T00:00:00Z', '2026-01-01T00:00:00Z', '2026-01-01', '2026-01-01'],
        ['/posts/offset/', '2026-03-04T10:00:00+05:30', '2026-03-04T10:00:00+05:30', '2026-03-04', '2026-03-04'],
        ['/posts/edited/', '2026-01-01T00:00:00Z', '2026-02-02T03:04:05Z', '2026-01-01', '2026-02-02'],
      ]) {
        const h = await headOf(page, route);
        expect(h.all('article:published_time'), `${route}: published`).toEqual([published]);
        expect(h.all('article:modified_time'), `${route}: modified`).toEqual([modified]);
        expect(h.ld[0], route).toMatchObject({ datePublished: day, dateModified: edited });
      }
      const h = await headOf(page, '/posts/dateless/');
      expect(h.all('article:published_time')).toEqual([]);
      expect(h.all('article:modified_time')).toEqual([]);
      expect(h.ld).toHaveLength(1);
      expect(h.ld[0]).not.toHaveProperty('datePublished');
      expect(h.ld[0]).not.toHaveProperty('dateModified');
    } finally {
      site.cleanup();
    }
  });

  test("the icons: /favicon.svg unless the site names one, a site path or a URL as given, an apple-touch-icon only when set; the feed link follows the RSS output", async ({ page }) => {
    const files = { 'content/posts/e.md': seoPage('date: 2026-01-01\ntags: ["One"]\n') };
    const stock = buildSite({ config: SEO, files });
    const named = buildSite({ config: `${SEO}[params]\n  favicon = "icons/f.png"\n  appleTouchIcon = "/icons/apple.png"\n`, files });
    const absolute = buildSite({ config: `${SEO}[params]\n  favicon = "https://cdn.example.net/f.ico"\n`, files });
    const noFeed = buildSite({ config: `${SEO}[outputs]\n  home = ["HTML"]\n  section = ["HTML"]\n  taxonomy = ["HTML"]\n  term = ["HTML"]\n`, files });
    try {
      for (const site of [stock, named, absolute, noFeed]) expect(site.ok, `build failed:\n${site.stderr}`).toBe(true);
      await servePublic(page, stock, 'http://stock.test');
      await servePublic(page, named, 'http://named.test');
      await servePublic(page, absolute, 'http://absolute.test');
      await servePublic(page, noFeed, 'http://nofeed.test');
      const stockHead = await headOf(page, '/', 'http://stock.test');
      expect(stockHead.links('icon').map((l) => l.href)).toEqual(['/favicon.svg']);
      expect(stockHead.links('apple-touch-icon')).toEqual([]);
      const namedHead = await headOf(page, '/posts/e/', 'http://named.test');
      expect(namedHead.links('icon').map((l) => l.href)).toEqual(['/icons/f.png']); // no leading slash needed
      expect(namedHead.links('apple-touch-icon').map((l) => l.href)).toEqual(['/icons/apple.png']);
      expect((await headOf(page, '/', 'http://absolute.test')).links('icon').map((l) => l.href)).toEqual(['https://cdn.example.net/f.ico']);
      // a feed link on the pages that have a feed (the home page, a section, a term) — and none on one that has none
      for (const route of ['/', '/posts/', '/tags/one/']) {
        expect((await headOf(page, route, 'http://stock.test')).links('alternate').map((l) => l.href), route).toHaveLength(1);
        expect((await headOf(page, route, 'http://nofeed.test')).links('alternate'), `${route}: no feed, no link`).toEqual([]);
      }
      expect((await headOf(page, '/posts/e/', 'http://stock.test')).links('alternate'), 'a single page has no feed').toEqual([]);
    } finally {
      [stock, named, absolute, noFeed].forEach((site) => site.cleanup());
    }
  });

  test("og:locale writes a language's code as Open Graph wants it, language_TERRITORY: the language in lower case, the region in capitals, a language alone as it is; from its `locale`, else its key", () => {
    const languages = [
      // key, locale (null: none set), og:locale
      ['en', 'en-us', 'en_US'],
      ['gb', 'en-GB', 'en_GB'],
      ['br', 'pt-br', 'pt_BR'],
      ['us', 'en_us', 'en_US'], // written with an underscore already
      ['up', 'EN-gb', 'en_GB'], // the language in capitals
      ['fr', 'fr', 'fr'], // a language alone stays
      ['zh', 'zh-Hant-TW', 'zh_TW'], // a script has no place in it
      ['zt', 'zh-Hant', 'zh'],
      ['es', 'es-419', 'es_419'], // a numeric region
      ['pt-br', null, 'pt_BR'], // no locale: Hugo reads the key
      ['de', null, 'de'],
    ];
    const tables = languages.map(([key, code], i) => `[languages.${key}]\n  weight = ${i + 1}\n${code ? `  locale = "${code}"\n` : ''}`).join('');
    const site = buildSite({ config: `${SEO}defaultContentLanguage = "en"\nignoreLogs = ["neel-i18n"]\n${tables}` });
    try {
      expect(site.ok, `build failed:\n${site.stderr}`).toBe(true);
      for (const [key, code, locale] of languages) {
        const html = site.read(key === 'en' ? 'index.html' : `${key}/index.html`);
        expect(html.match(/<meta property="og:locale" content="([^"]*)">/)?.[1], `${key}: ${code ?? 'no locale'}`).toBe(locale);
      }
    } finally {
      site.cleanup();
    }
  });

  // ── a paginated list's pages 2 and on ───────────────────────────────────────────────────────────────
  // /posts/page/2/ is a page of its own and names itself: its canonical and og:url are its own address, not the list's first
  // page (which tells a crawler it is a copy of it). Four layouts paginate — the archive (list.html) and the tag, series and
  // author pages — and each list below runs to three pages (a pager of 3). The head is written before the layout's body runs,
  // so the layout files its pager's address first (baseof's "paginate" block), and makes the paginator itself, over its own
  // collection: Hugo makes a page's paginator at the first call and every later one gets that, whatever it is asked to paginate.
  const PAGED = {
    ...Object.fromEntries([1, 2, 3, 4, 5, 6, 7].map((n) => [
      `content/posts/e${n}.md`,
      `---\ntitle: "Essay ${n}"\ndate: 2026-01-0${n}\ntags: ["One"]\nseries: ["S"]\nauthors: ["Ann"]\n---\n\nBody ${n}.\n`,
    ])),
    // two more essays, in a nested section: the archive lists them and not the section's own page, as .Pages would
    'content/posts/sub/_index.md': '---\ntitle: "Sub"\n---\n',
    'content/posts/sub/n1.md': '---\ntitle: "Nested 1"\ndate: 2026-02-01\ntags: ["One"]\n---\n\nBody.\n',
    'content/posts/sub/n2.md': '---\ntitle: "Nested 2"\ndate: 2026-02-02\ntags: ["One"]\n---\n\nBody.\n',
    // carries the tag and is no essay: the tag page never lists it
    'content/about.md': '---\ntitle: "About"\ndate: 2026-03-01\ntags: ["One"]\n---\n\nBody.\n',
    'content/tags/one/_index.md': '---\ntitle: "One"\n---\n',
  };
  const PAGED_CONFIG = `${SEO}[pagination]\n  pagerSize = 3\n[taxonomies]\n  tag = "tags"\n  series = "series"\n  author = "authors"\n`;
  const NINE = [['Nested 2', 'Nested 1', 'Essay 7'], ['Essay 6', 'Essay 5', 'Essay 4'], ['Essay 3', 'Essay 2', 'Essay 1']];
  const SEVEN = [['Essay 7', 'Essay 6', 'Essay 5'], ['Essay 4', 'Essay 3', 'Essay 2'], ['Essay 1']];
  /** each paginated list, by its path under the site, with the essays on each of its pages */
  const PAGED_LISTS = { posts: NINE, 'tags/one': NINE, 'series/s': SEVEN, 'authors/ann': SEVEN };
  /** the file Hugo wrote a list's nth page to, with `prefix` a language's folder: it chooses (uglyURLs, and the Hugo version) */
  const pagerFile = (site, prefix, list, n) => {
    const candidates = (n === 1 ? [`${list}/index.html`, `${list}.html`] : [`${list}/page/${n}/index.html`, `${list}/page/${n}.html`]).map((rel) => `${prefix}${rel}`);
    const written = candidates.filter((rel) => fs.existsSync(path.join(site.dir, 'public', rel)));
    expect(written, `${prefix}${list}, page ${n}: written to one file of ${candidates.join(', ')}`).toHaveLength(1);
    return written[0];
  };
  /** the file a static host serves for an address under `root` */
  const fileAt = (root, address) => {
    expect(address.startsWith(root), `${address} is under ${root}`).toBe(true);
    const rel = decodeURIComponent(address.slice(root.length));
    return !rel || rel.endsWith('/') ? `${rel}index.html` : rel;
  };
  const selfAddress = (html) => ({
    canonical: [...html.matchAll(/<link rel="canonical" href="([^"]*)">/g)].map((m) => m[1]),
    ogUrl: [...html.matchAll(/<meta property="og:url" content="([^"]*)">/g)].map((m) => m[1]),
  });
  /** the title a built page writes for itself, in the <title> and the two cards (read from the file: no entity in these names) */
  const selfTitles = (html) => ({
    title: [...html.matchAll(/<title>([^<]*)<\/title>/g)].map((m) => m[1]),
    ogTitle: [...html.matchAll(/<meta property="og:title" content="([^"]*)">/g)].map((m) => m[1]),
    twitterTitle: [...html.matchAll(/<meta name="twitter:title" content="([^"]*)">/g)].map((m) => m[1]),
  });
  /** what `selfTitles` reads off a page of the fixture whose title is `card`: the cards say it alone, the <title> adds the site's name */
  const titled = (card) => ({ title: [`${card} — Fixture`], ogTitle: [card], twitterTitle: [card] });

  test("a paginated list's pages 2 and on name themselves as canonical and og:url — the archive, and the tag, series and author pages — and page 1 stays the list's address", async ({ page }) => {
    const site = buildSite({ config: PAGED_CONFIG, files: PAGED });
    try {
      expect(site.ok, `build failed:\n${site.stderr}`).toBe(true);
      await servePublic(page, site);
      for (const [list, pages] of Object.entries(PAGED_LISTS)) {
        for (let n = 1; n <= pages.length; n++) {
          const route = n === 1 ? `/${list}/` : `/${list}/page/${n}/`;
          const h = await headOf(page, route);
          expect(h.links('canonical').map((l) => l.href), `${route}: canonical`).toEqual([`https://example.org${route}`]);
          expect(h.all('og:url'), `${route}: og:url`).toEqual([`https://example.org${route}`]);
        }
      }
    } finally {
      site.cleanup();
    }
  });

  // …and they say which page they are. Pages 2 and on of a list shared page 1's title, so a search
  // result or a shared link read "Posts" for every page of it. Each says its number after the page's own title: "Posts · Page 2"
  // on the cards, "Posts · Page 2 — Fixture" in the <title> (the site's name last, as on every page). The number is the pager's,
  // filed with its address (paginate.html); the words are the theme's string `pageNumber`. Page 1 and every description are as
  // they were. What each list is called in the fixture:
  const PAGED_NAMES = { posts: 'Posts', 'tags/one': 'One', 'series/s': 'S', 'authors/ann': 'Ann' };

  test("a paginated list's pages 2 and on say which they are in their title and cards, \"Posts · Page 2 — Fixture\" and \"Posts · Page 2\" — the archive, and the tag, series and author pages; page 1 and the descriptions are as they were", async ({ page }) => {
    // the tag page has a description of its own and the others take the site's: either one is the same on every page of its list
    const site = buildSite({
      config: `${PAGED_CONFIG}[params]\n  description = "The site, in a line."\n`,
      files: { ...PAGED, 'content/tags/one/_index.md': '---\ntitle: "One"\ndescription: "All about one."\n---\n' },
    });
    try {
      expect(site.ok, `build failed:\n${site.stderr}`).toBe(true);
      await servePublic(page, site);
      for (const [list, pages] of Object.entries(PAGED_LISTS)) {
        expect(pages.length, `${list} runs to a page 3`).toBeGreaterThanOrEqual(3);
        const description = list === 'tags/one' ? 'All about one.' : 'The site, in a line.';
        for (let n = 1; n <= pages.length; n++) {
          const route = n === 1 ? `/${list}/` : `/${list}/page/${n}/`;
          const h = await headOf(page, route);
          const card = n === 1 ? PAGED_NAMES[list] : `${PAGED_NAMES[list]} · Page ${n}`;
          expect(h.title, `${route}: <title>`).toBe(`${card} — Fixture`);
          expect(h.all('og:title'), `${route}: og:title`).toEqual([card]);
          expect(h.all('twitter:title'), `${route}: twitter:title`).toEqual([card]);
          for (const key of ['description', 'og:description', 'twitter:description']) expect(h.all(key), `${route}: ${key}`).toEqual([description]);
        }
      }
    } finally {
      site.cleanup();
    }
  });

  test("an author's pages 2 and on put the number after the name as written (\"mira castellan · Page 2\"), not after the title Hugo gives the term page", () => {
    // a term page with no file of its own is title-cased by Hugo ("Mira Castellan"); the theme says an author's name as written
    // (author-name.html), in the <title> too, and the number follows that
    const essays = Object.fromEntries([1, 2, 3, 4].map((n) => [`content/posts/e${n}.md`, `---\ntitle: "Essay ${n}"\ndate: 2026-01-0${n}\nauthors: ["mira castellan"]\n---\n\nBody ${n}.\n`]));
    const site = buildSite({ config: PAGED_CONFIG, files: essays });
    try {
      expect(site.ok, `build failed:\n${site.stderr}`).toBe(true);
      const list = 'authors/mira-castellan';
      expect(site.read(`${list}/index.xml`), "the premise: Hugo's own title for the term is the title-cased one").toContain('<title>Mira Castellan on Fixture</title>');
      expect(selfTitles(site.read(pagerFile(site, '', list, 1))), 'page 1').toEqual(titled('mira castellan'));
      expect(selfTitles(site.read(pagerFile(site, '', list, 2))), 'page 2').toEqual(titled('mira castellan · Page 2'));
    } finally {
      site.cleanup();
    }
  });

  test("the words are the theme's string `pageNumber`, in the page's own language: a site that translates it says its own, and the other language still says \"Page\"", () => {
    const german = Object.fromEntries(Object.entries(PAGED).filter(([file]) => file.startsWith('content/posts/e')).map(([file, body]) => [file.replace(/\.md$/, '.de.md'), body]));
    const site = buildSite({
      config: PAGED_CONFIG.replace('baseURL = "https://example.org/"\n', 'baseURL = "https://example.org/"\ndefaultContentLanguage = "en"\nignoreLogs = ["neel-i18n"]\n') + '[languages.en]\n  weight = 1\n[languages.de]\n  weight = 2\n',
      // only the one string, as a site that adds a label to the theme's would: the rest come from the default language
      files: { ...PAGED, ...german, 'i18n/de.toml': 'pageNumber = "Seite {{ .Count }}"\n' },
    });
    try {
      expect(site.ok, `build failed:\n${site.stderr}`).toBe(true);
      for (const n of [2, 3]) {
        expect(selfTitles(site.read(pagerFile(site, '', 'posts', n))), `English, page ${n}`).toEqual(titled(`Posts · Page ${n}`));
        expect(selfTitles(site.read(pagerFile(site, 'de/', 'posts', n))), `German, page ${n}`).toEqual(titled(`Posts · Seite ${n}`));
      }
    } finally {
      site.cleanup();
    }
  });

  test("a paginated list's pages show the essays they should, newest first, and say where they stand: the head's paginator is made over the layout's own collection", () => {
    // The trap: a head that asks for the pager's address calls .Paginator, which paginates .Pages, and the layout's own
    // .Paginate of its essays then gets that paginator back — the right pager numbers over the wrong rows, and no error.
    const site = buildSite({ config: PAGED_CONFIG, files: PAGED });
    try {
      expect(site.ok, `build failed:\n${site.stderr}`).toBe(true);
      for (const [list, pages] of Object.entries(PAGED_LISTS)) {
        pages.forEach((titles, i) => {
          const html = site.read(pagerFile(site, '', list, i + 1));
          expect([...html.matchAll(/class="essay-title">([^<]+)</g)].map((m) => m[1]), `${list}, page ${i + 1}: its essays`).toEqual(titles);
          expect(html.match(/class="pag-info">([^<]+)</)?.[1], `${list}, page ${i + 1}: where it stands`).toBe(`Page ${i + 1} / ${pages.length}`);
        });
        expect(fs.existsSync(path.join(site.dir, 'public', list, `page/${pages.length + 1}`)), `${list}: no page ${pages.length + 1}`).toBe(false);
      }
    } finally {
      site.cleanup();
    }
  });

  test("a paginated list's pages name the address they are served at: under a subpath (with canonifyURLs, with an accent in it), with uglyURLs, in a second language", () => {
    const pretty = (root, list, n) => `${root}${list}/${n === 1 ? '' : `page/${n}/`}`;
    // uglyURLs: a term's pages are files of their own; the archive's depends on the Hugo version, so only Hugo's own choice is held to
    const ugly = (root, list, n) => (list === 'posts' ? null : `${root}${list}${n === 1 ? '.html' : `/page/${n}.html`}`);
    const shapes = [
      // what the site is, its baseURL, its top-level config, the address a page should have (null: not fixed)
      ['a subpath', 'https://example.org/sub/', '', pretty],
      ['a subpath, canonifyURLs on (Pager.URL leaves the subpath out)', 'https://example.org/sub/', 'canonifyURLs = true\n', pretty],
      ['a subpath with an accent in it', 'https://example.org/café/', '', pretty],
      ['uglyURLs', 'https://example.org/sub/', 'uglyURLs = true\n', ugly],
      ['a second language', 'https://example.org/', 'defaultContentLanguage = "en"\nignoreLogs = ["neel-i18n"]\n', pretty],
    ];
    const french = Object.fromEntries(Object.entries(PAGED).filter(([file]) => file.startsWith('content/posts/')).map(([file, body]) => [file.replace(/\.md$/, '.fr.md'), body]));
    const sites = shapes.map(([what, base, top]) => [what, base, buildSite({
      config: PAGED_CONFIG.replace('baseURL = "https://example.org/"\n', `baseURL = "${base}"\n${top}`) + (what === 'a second language' ? '[languages.en]\n  weight = 1\n[languages.fr]\n  weight = 2\n' : ''),
      files: what === 'a second language' ? { ...PAGED, ...french } : PAGED,
    })]);
    try {
      sites.forEach(([what, , site], i) => {
        expect(site.ok, `${what}: build failed:\n${site.stderr}`).toBe(true);
        const [, base, , address] = shapes[i];
        const root = encodeURI(base); // an address is written escaped: café is caf%C3%A9
        for (const prefix of what === 'a second language' ? ['', 'fr/'] : ['']) {
          for (const [list, pages] of Object.entries(PAGED_LISTS)) {
            for (let n = 1; n <= pages.length; n++) {
              const where = `${what}: ${prefix}${list}, page ${n}`;
              const file = pagerFile(site, prefix, list, n);
              const { canonical, ogUrl } = selfAddress(site.read(file));
              expect(canonical, `${where}: one canonical`).toHaveLength(1);
              expect(ogUrl, `${where}: og:url is the canonical`).toEqual(canonical);
              // a static host asked for the canonical serves this very file
              expect(fileAt(root, canonical[0]), `${where}: the canonical is where the page is`).toBe(file);
              const expected = address(`${root}${prefix}`, list, n);
              if (expected) expect(canonical[0], where).toBe(expected);
            }
          }
        }
      });
    } finally {
      sites.forEach(([, , site]) => site.cleanup());
    }
  });

  test("naming the pager is all the block does to a paginated list: built beside the theme without it, every page of the site is as it was but for its own address and its title, and only pages 2 and on have another", () => {
    const reference = themeWithoutPaginateBlock();
    // a site description, so every page has the description tags, and the comparison covers them too
    const config = `${PAGED_CONFIG}[params]\n  description = "The site, in a line."\n`;
    const site = buildSite({ config, files: PAGED });
    const before = buildSite({ config, files: PAGED, themeRoot: reference.dir });
    try {
      expect(site.ok, `build failed:\n${site.stderr}`).toBe(true);
      expect(before.ok, `build failed:\n${before.stderr}`).toBe(true);
      const built = allHTML(site);
      expect(built.map(([file]) => file).sort(), 'the same pages').toEqual(allHTML(before).map(([file]) => file).sort());
      // the premise: without the block, a list's pages 2 and on name the first page, as they did
      expect(selfAddress(before.read('posts/page/2/index.html')).canonical).toEqual(['https://example.org/posts/']);
      // what the block writes is the pager's address (the canonical and og:url) and, from page 2, its number in the <title>,
      // og:title and twitter:title: take those out and a page is what it was
      const unnamed = (html) => html
        .replace(/<link rel="canonical" href="[^"]*">/, '').replace(/<meta property="og:url" content="[^"]*">/, '')
        .replace(/<title>[^<]*<\/title>/, '').replace(/<meta property="og:title" content="[^"]*">/, '').replace(/<meta name="twitter:title" content="[^"]*">/, '');
      const changed = [];
      for (const [file, html] of built) {
        const was = before.read(file);
        if (html !== was) changed.push(file);
        expect(unnamed(html), `${file}: but for its address and its title, as it was`).toBe(unnamed(was));
      }
      expect(changed.sort(), 'the pages that changed').toEqual(
        Object.entries(PAGED_LISTS).flatMap(([list, pages]) => pages.slice(1).map((_, i) => `${list}/page/${i + 2}/index.html`)).sort(),
      );
    } finally {
      site.cleanup();
      before.cleanup();
      reference.cleanup();
    }
  });

  test("keywords: a site that writes `params.keywords` as a list still gets each page's own keywords and tags, joined with ', ' and no ', ' after the last", async ({ page }) => {
    const site = buildSite({
      config: `${SEO}[params]\n  keywords = ["s1", "t1"]\n`,
      files: { 'content/posts/both.md': seoPage('date: 2026-01-01\nkeywords: ["k1", "t1"]\ntags: ["t1", "T2"]\n') },
    });
    try {
      expect(site.ok, `build failed:\n${site.stderr}`).toBe(true);
      await servePublic(page, site);
      expect((await headOf(page, '/posts/both/')).all('keywords')).toEqual(['s1, t1, k1, T2']);
      expect((await headOf(page, '/')).all('keywords')).toEqual(['s1, t1']);
    } finally {
      site.cleanup();
    }
  });

  test("keywords: the site's, then the page's own, then its tags — each of the first two a string or a list, a string comma-separated; trimmed, empties and repeats in any letter case dropped, the first spelling kept; none, no tag", () => {
    const pages = {
      'content/posts/mix.md': seoPage('date: 2026-01-01\nkeywords: "k1, K2 ,, s2"\ntags: ["K1", "Tag"]\n'), // a string: in Hugo's hands a list of words
      'content/posts/list.md': seoPage('date: 2026-01-01\nkeywords: ["k1", " K2 ", "", 2024]\ntags: ["T1", "t1"]\n'),
      'content/posts/solo.md': seoPage('date: 2026-01-01\ntags: solo\n'), // one tag, not a list
      'content/posts/nums.md': seoPage('date: 2026-01-01\ntags: [2024, go]\n'),
      'content/posts/none.md': seoPage('date: 2026-01-01\n'),
    };
    const forms = {
      // a list inside the list, and a table, are no keywords
      'a list': ['[params]\n  keywords = ["s1", " s2 ", "", "S1", ["nested"], {x = "y"}]\n', {
        '': 's1, s2', mix: 's1, s2, k1, K2, Tag', list: 's1, s2, k1, K2, 2024, T1', solo: 's1, s2, solo', nums: 's1, s2, 2024, go', none: 's1, s2',
      }],
      'a string': ['[params]\n  keywords = " a , b ,, A"\n', {
        '': 'a, b', mix: 'a, b, k1, K2, s2, Tag', list: 'a, b, k1, K2, 2024, T1', solo: 'a, b, solo', nums: 'a, b, 2024, go', none: 'a, b',
      }],
      'an empty list': ['[params]\n  keywords = []\n', {
        '': null, mix: 'k1, K2, s2, Tag', list: 'k1, K2, 2024, T1', solo: 'solo', nums: '2024, go', none: null,
      }],
      none: ['', {
        '': null, mix: 'k1, K2, s2, Tag', list: 'k1, K2, 2024, T1', solo: 'solo', nums: '2024, go', none: null,
      }],
    };
    const sites = Object.entries(forms).map(([what, [params]]) => [what, buildSite({ config: `${SEO}${params}`, files: pages })]);
    try {
      for (const [what, site] of sites) {
        expect(site.ok, `${what}: build failed:\n${site.stderr}`).toBe(true);
        for (const [slug, keywords] of Object.entries(forms[what][1])) {
          const html = site.read(slug ? `posts/${slug}/index.html` : 'index.html');
          expect(html.match(/<meta name="keywords" content="([^"]*)">/)?.[1] ?? null, `the site's keywords as ${what}: ${slug || 'the home page'}`).toBe(keywords);
        }
      }
    } finally {
      sites.forEach(([, site]) => site.cleanup());
    }
  });

  // ── sitemap.xml ─────────────────────────────────────────────────────────────────────────────────────
  // layouts/sitemap.xml is Hugo's own embedded template (0.162's shape, which lists every language) with one change: a page the head turns away from search engines
  // (noindex.html: the site's `params.noindex`, the page's own `noindex`, a `cascade`, the 404) is left out, so the sitemap
  // never invites a crawler to a page whose robots tag says to go away. Hugo's own `sitemap.disable` still applies.
  const sitemapUrls = (xml) => xml.split('<url>').slice(1).map((block) => ({
    loc: block.match(/<loc>([^<]*)<\/loc>/)[1],
    alternates: [...block.matchAll(/hreflang="([^"]*)"\s+href="([^"]*)"/g)].map((m) => `${m[1]} ${m[2]}`),
    block,
  }));
  const robotsOf = (site, rel) => site.read(rel).match(/<meta name="robots" content="([^"]*)">/)?.[1];
  const SITEMAP_PAGES = {
    'content/posts/shown.md': seoPage('date: 2026-01-02\ntags: ["One"]\n'),
    'content/posts/weighted.md': seoPage('date: 2026-01-04\nsitemap:\n  changefreq: weekly\n  priority: 0.8\n'),
    'content/posts/tagged.md': seoPage('date: 2026-01-06\ntags: ["Secret"]\n'),
    'content/posts/disabled.md': seoPage('date: 2026-01-03\nsitemap:\n  disable: true\n'), // Hugo's own: out of the sitemap, and still indexable
    'content/contact.md': seoPage(''),
  };
  const NOINDEX_PAGES = {
    'content/posts/hidden.md': seoPage('date: 2026-01-01\nnoindex: true\n'),
    'content/posts/private/_index.md': '---\ntitle: "Private"\nnoindex: true\ncascade:\n  noindex: true\n---\n',
    'content/posts/private/inside.md': seoPage('date: 2026-01-05\n'), // noindex by the cascade of its section
    'content/about.md': seoPage('noindex: true\n'),
    'content/tags/secret/_index.md': '---\ntitle: "Secret"\nnoindex: true\n---\n', // a term page
  };
  const ONE_TAG = '[taxonomies]\n  tag = "tags"\n';

  test('a page that is noindex is left out of sitemap.xml, however it came to be: its own front matter, the cascade of its section, a term page; Hugo\'s `sitemap.disable` still leaves one out, and a page\'s changefreq and priority stay', () => {
    const site = buildSite({ config: `${SEO}${ONE_TAG}`, files: { ...SITEMAP_PAGES, ...NOINDEX_PAGES } });
    try {
      expect(site.ok, `build failed:\n${site.stderr}`).toBe(true);
      const urls = sitemapUrls(site.read('sitemap.xml'));
      // not listed: posts/hidden/, posts/private/ and posts/private/inside/, about/, tags/secret/ (noindex), posts/disabled/ (Hugo's own)
      expect(urls.map((u) => u.loc).sort()).toEqual([
        'https://example.org/',
        'https://example.org/contact/',
        'https://example.org/posts/',
        'https://example.org/posts/shown/',
        'https://example.org/posts/tagged/',
        'https://example.org/posts/weighted/',
        'https://example.org/tags/',
        'https://example.org/tags/one/',
      ]);
      // what a page says of itself is Hugo's, as it was
      const weighted = urls.find((u) => u.loc.endsWith('/posts/weighted/')).block;
      expect(weighted).toContain('<changefreq>weekly</changefreq>');
      expect(weighted).toContain('<priority>0.8</priority>');
      // the head turns away exactly the pages the sitemap leaves out for it, and none it lists
      for (const rel of ['posts/hidden/index.html', 'posts/private/index.html', 'posts/private/inside/index.html', 'about/index.html', 'tags/secret/index.html']) {
        expect(robotsOf(site, rel), `${rel}: robots`).toBe('noindex, nofollow');
      }
      for (const { loc } of urls) {
        const rel = `${loc.replace('https://example.org/', '')}index.html`;
        expect(robotsOf(site, rel), `${loc}: robots`).toBe('index, follow');
      }
      expect(robotsOf(site, 'posts/disabled/index.html'), 'sitemap.disable is a sitemap matter: the page stays indexable').toBe('index, follow');
    } finally {
      site.cleanup();
    }
  });

  test("`params.noindex` leaves every page out of sitemap.xml, which stays a well-formed urlset", () => {
    const site = buildSite({ config: `${SEO}${ONE_TAG}[params]\n  noindex = true\n`, files: SITEMAP_PAGES });
    try {
      expect(site.ok, `build failed:\n${site.stderr}`).toBe(true);
      const xml = site.read('sitemap.xml');
      expect(sitemapUrls(xml)).toEqual([]);
      expect(xml).toMatch(/^<\?xml version="1\.0" encoding="utf-8" standalone="yes"\?>\s*<urlset [^>]*>\s*<\/urlset>\s*$/);
      for (const rel of ['index.html', 'posts/index.html', 'posts/shown/index.html', 'tags/one/index.html']) expect(robotsOf(site, rel), `${rel}: robots`).toBe('noindex, nofollow');
    } finally {
      site.cleanup();
    }
  });

  test("sitemap.xml is Hugo's own but for noindex: a site with nothing noindex gets the very file Hugo's embedded template writes — one language, and two with their sitemap index", () => {
    const reference = themeWithoutSitemap();
    const translated = (slug, extra = '') => ({
      [`content/posts/${slug}.md`]: seoPage(`date: 2026-01-01\n${extra}`),
      [`content/posts/${slug}.fr.md`]: seoPage(`date: 2026-01-02\n${extra}`),
    });
    const files = {
      ...SITEMAP_PAGES,
      ...translated('both'),
      ...translated('rated', 'sitemap:\n  changefreq: daily\n  priority: 0.3\n'),
      'content/posts/only-fr.fr.md': seoPage('date: 2026-01-03\n'),
    };
    const two = `${SEO}defaultContentLanguage = "en"\nignoreLogs = ["neel-i18n"]\n${ONE_TAG}[languages.en]\n  weight = 1\n[languages.fr]\n  weight = 2\n`;
    const pairs = [
      ['one language', { config: `${SEO}${ONE_TAG}`, files: SITEMAP_PAGES }, ['sitemap.xml']],
      ['two languages', { config: two, files }, ['sitemap.xml', 'en/sitemap.xml', 'fr/sitemap.xml']],
    ].map(([what, options, names]) => [what, names, buildSite(options), buildSite({ ...options, themeRoot: reference.dir })]);
    try {
      for (const [what, names, ours, hugos] of pairs) {
        expect(ours.ok, `${what}: build failed:\n${ours.stderr}`).toBe(true);
        expect(hugos.ok, `${what}: build failed:\n${hugos.stderr}`).toBe(true);
        for (const name of names) {
          const xml = ours.read(name);
          let theirs = hugos.read(name);
          // Hugo 0.162.1 (the floor) prints a blank line ahead of a sitemap's XML declaration (a bug, fixed in 0.163.0), which the theme's file does not copy
          if (!hugoAtLeast('0.163.0') && theirs.includes('<urlset')) {
            expect(theirs.startsWith('\n<?xml'), `${what}: ${name}: Hugo's own starts with the blank line`).toBe(true);
            theirs = theirs.slice(1);
          }
          expect(xml, `${what}: ${name} is Hugo's, byte for byte`).toBe(theirs);
          expect(sitemapUrls(xml).length + (xml.includes('<sitemapindex') ? 1 : 0), `${what}: ${name} lists something`).toBeGreaterThan(0);
        }
      }
      // the two languages sit under Hugo's own sitemap index, which the theme leaves be
      const index = pairs[1][2].read('sitemap.xml');
      expect(index).toContain('<sitemapindex');
      expect([...index.matchAll(/<loc>([^<]*)<\/loc>/g)].map((m) => m[1])).toEqual(['https://example.org/en/sitemap.xml', 'https://example.org/fr/sitemap.xml']);
    } finally {
      for (const [, , ours, hugos] of pairs) {
        ours.cleanup();
        hugos.cleanup();
      }
      reference.cleanup();
    }
  });

  test("a translation that is noindex is no entry of its own and no alternate of its page, and the sitemap index of two languages still builds", () => {
    const pair = (slug, en = '', fr = '') => ({
      [`content/posts/${slug}.md`]: seoPage(`date: 2026-01-01\n${en}`),
      [`content/posts/${slug}.fr.md`]: seoPage(`date: 2026-01-01\n${fr}`),
    });
    const site = buildSite({
      config: `${SEO}defaultContentLanguage = "en"\nignoreLogs = ["neel-i18n"]\n${ONE_TAG}[languages.en]\n  weight = 1\n[languages.fr]\n  weight = 2\n`,
      files: { ...pair('both'), ...pair('hidden-en', 'noindex: true\n'), ...pair('hidden-fr', '', 'noindex: true\n') },
    });
    try {
      expect(site.ok, `build failed:\n${site.stderr}`).toBe(true);
      const entries = (name) => Object.fromEntries(sitemapUrls(site.read(name)).map((u) => [u.loc.replace('https://example.org/', '/'), u.alternates]));
      const en = entries('en/sitemap.xml');
      const fr = entries('fr/sitemap.xml');
      // each language lists a page of its own that is not noindex, with the other language's version as an alternate only when that is not noindex either.
      // The order is Hugo's (from 0.162, the floor's shape): every language in language order, the page among them
      const [english, french] = ['en https://example.org/posts/both/', 'fr https://example.org/fr/posts/both/'];
      expect(en['/posts/both/']).toEqual([english, french]);
      expect(fr['/fr/posts/both/']).toEqual([english, french]);
      expect(Object.keys(en), 'the English page that is noindex is not listed').not.toContain('/posts/hidden-en/');
      expect(en['/posts/hidden-fr/'], 'its French version is noindex: no alternate for it').toEqual(['en https://example.org/posts/hidden-fr/']);
      expect(Object.keys(fr), 'the French page that is noindex is not listed').not.toContain('/fr/posts/hidden-fr/');
      expect(fr['/fr/posts/hidden-en/'], 'its English version is noindex: no alternate for it').toEqual(['fr https://example.org/fr/posts/hidden-en/']);
      // the sitemap index is Hugo's, over both languages
      expect([...site.read('sitemap.xml').matchAll(/<loc>([^<]*)<\/loc>/g)].map((m) => m[1])).toEqual(['https://example.org/en/sitemap.xml', 'https://example.org/fr/sitemap.xml']);
    } finally {
      site.cleanup();
    }
  });

  // A language's own `noindex` ([languages.fr.params]): noindex.html asks the page's own site (`.Site`), not the one being rendered
  // (`site`), because sitemap.xml hands it each page's translations, and those belong to the other language's site.
  const BOTH_LANGUAGES = {
    'content/posts/both.md': seoPage('date: 2026-01-01\n'),
    'content/posts/both.fr.md': seoPage('date: 2026-01-02\n'),
  };
  const noindexIn = (lang) => `${SEO}defaultContentLanguage = "en"\nignoreLogs = ["neel-i18n"]\n${ONE_TAG}[languages.en]\n  weight = 1\n[languages.fr]\n  weight = 2\n[languages.${lang}.params]\n  noindex = true\n`;
  const alternatesOf = (site, name) => Object.fromEntries(sitemapUrls(site.read(name)).map((u) => [u.loc.replace('https://example.org/', '/'), u.alternates]));

  test("with `noindex` set for French alone, the French pages are turned away and listed nowhere, and the English sitemap names no French alternate", () => {
    const site = buildSite({ config: noindexIn('fr'), files: BOTH_LANGUAGES });
    try {
      expect(site.ok, `build failed:\n${site.stderr}`).toBe(true);
      // the French pages say noindex, and the French sitemap lists none
      for (const rel of ['fr/index.html', 'fr/posts/both/index.html']) expect(robotsOf(site, rel), `${rel}: robots`).toBe('noindex, nofollow');
      expect(sitemapUrls(site.read('fr/sitemap.xml')), 'the French sitemap lists nothing').toEqual([]);
      // the English pages do not, and are listed. A French page is no alternate of them: it was one, because sitemap.xml asked the
      // site being rendered (the English, with no `noindex` of its own) about the French page, though its robots tag says noindex
      for (const rel of ['index.html', 'posts/both/index.html']) expect(robotsOf(site, rel), `${rel}: robots`).toBe('index, follow');
      const en = alternatesOf(site, 'en/sitemap.xml');
      expect(en['/posts/both/'], 'its French version is noindex: its own address alone').toEqual(['en https://example.org/posts/both/']);
      for (const [loc, alternates] of Object.entries(en)) expect(alternates.filter((a) => !a.startsWith('en ')), `${loc}: no alternate but the English`).toEqual([]);
    } finally {
      site.cleanup();
    }
  });

  test("and the reverse: with `noindex` set for English alone, the English pages are turned away and listed nowhere, and the French sitemap names no English alternate", () => {
    const site = buildSite({ config: noindexIn('en'), files: BOTH_LANGUAGES });
    try {
      expect(site.ok, `build failed:\n${site.stderr}`).toBe(true);
      // The English pages are in no sitemap, so they keep no alternates of any language: there is nothing of them to keep. What the
      // French pages list is the question, and an English page that is noindex is no alternate of theirs.
      for (const rel of ['index.html', 'posts/both/index.html']) expect(robotsOf(site, rel), `${rel}: robots`).toBe('noindex, nofollow');
      expect(sitemapUrls(site.read('en/sitemap.xml')), 'the English sitemap lists nothing').toEqual([]);
      for (const rel of ['fr/index.html', 'fr/posts/both/index.html']) expect(robotsOf(site, rel), `${rel}: robots`).toBe('index, follow');
      const fr = alternatesOf(site, 'fr/sitemap.xml');
      expect(fr['/fr/posts/both/'], 'its English version is noindex: its own address alone').toEqual(['fr https://example.org/fr/posts/both/']);
      for (const [loc, alternates] of Object.entries(fr)) expect(alternates.filter((a) => !a.startsWith('fr ')), `${loc}: no alternate but the French`).toEqual([]);
    } finally {
      site.cleanup();
    }
  });

  test("a homepage row's side column: an essay with no tags keeps its read cue, one long word of a tag breaks inside the column, and on Taj the topic is jade", async ({ page }) => {
    // The demo's essays all have two short tags. A tag of one long word is wider than the column
    // (200px below 1200px), and a flex item is as wide as its longest word unless it may shrink:
    // without min-width: 0 it ran left over the body, above the title's overlay.
    const essay = (n, tags) => `---\ntitle: "Essay ${n}"\ndate: 2026-01-0${n}\n${tags}---\n\nBody.\n`;
    const site = buildSite({
      config: `${BASE}mainSections = ["posts"]\n[taxonomies]\n  tag = "tags"\n[params.skin]\n  default = "taj"\n`,
      files: {
        'content/posts/one.md': essay(1, ''),
        'content/posts/two.md': essay(2, 'tags: ["Softwareentwicklungsmethodenundverfahrenstechnik", "Short Tag"]\n'),
      },
    });
    try {
      expect(site.ok, `build failed:\n${site.stderr}`).toBe(true);
      await page.setViewportSize({ width: 1100, height: 800 });
      await servePublic(page, site);
      await page.goto('http://fixture.test/');
      const rows = page.locator('.essays-section .elist-item');
      await expect(rows).toHaveCount(2);

      const tagged = rows.nth(0); // the newer essay comes first
      await expect(tagged.locator('.elist-title-sm')).toHaveText('Essay 2');
      const tags = tagged.locator('.elist-tag');
      await expect(tags).toHaveCount(1);
      const box = await tagged.evaluate((el) => {
        const r = (node) => { const b = node.getBoundingClientRect(); return { left: b.left, right: b.right }; };
        return { side: r(el.querySelector('.elist-side')), body: r(el.querySelector('.elist-body')), tags: [...el.querySelectorAll('.elist-tag')].map(r) };
      });
      for (const [n, tag] of box.tags.entries()) {
        expect(tag.left, `tag ${n + 1} stays inside the side column`).toBeGreaterThanOrEqual(box.side.left - 0.01);
        expect(tag.right, `tag ${n + 1} ends at the column's edge, or before`).toBeLessThanOrEqual(box.side.right + 0.01);
        expect(tag.left, `tag ${n + 1} is clear of the body`).toBeGreaterThanOrEqual(box.body.right);
      }
      await expect(tags.nth(0)).toHaveCSS('color', 'rgb(53, 107, 84)'); // Taj's --accent, 5.01:1 on its ground

      const bare = rows.nth(1);
      await expect(bare.locator('.elist-title-sm')).toHaveText('Essay 1');
      await expect(bare.locator('.elist-tags, .elist-tag')).toHaveCount(0);
      await expect(bare.locator('.elist-side .elist-foot .elist-read')).toHaveCount(1);
    } finally {
      site.cleanup();
    }
  });


  // Public issue unseen-ants/hugo-theme-neel#2: the dates people read were written in US layouts, so an en-gb site
  // still read "March 31, 2026". They come from _partials/date.html now, in the locale's own order and the language's
  // month names (a regional locale counts from Hugo 0.161; 0.161.0 to 0.162.0 drop its medium date's month, so the floor is 0.162.1). The machine dates stay as they were.
  // ── The Neel homepage, on the sites the exampleSite is not ────────────────────────────────────────
  // tests/home.spec.js reads the demo's own: seven essays, every setting there. Built here: more essays, fewer, none,
  // the ones an author forgets a field on, and a site that sets nothing.
  const HOME = `${BASE}mainSections = ["posts"]\n`;
  const homeEssay = (n, front = '') => [`content/posts/e${n}.md`, `---\ntitle: "Essay ${n}"\ndate: 2025-${String(n).padStart(2, '0')}-10\ntags: ["Topic ${n % 3}"]\n${front}---\n\nBody of essay ${n}.\n`];
  const homeEssays = (...ns) => Object.fromEntries(ns.map((n) => homeEssay(n)));
  /** What the built homepage says: the line, its source, the tiles' titles and top lines, the last tile. */
  const homeOf = (site) => {
    const html = site.read('index.html');
    const text = (re) => [...html.matchAll(re)].map((m) => m[1].replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim());
    const titles = text(/<h2 class="home-tile-title">([\s\S]*?)<\/h2>/g);
    return {
      line: text(/<h1 class="home-line">([\s\S]*?)<\/h1>/g)[0],
      source: text(/<p class="home-source">([\s\S]*?)<\/p>/g)[0],
      essays: titles.slice(0, -1),
      still: html.includes('home-tile--still'), // the last tile has no essay to name, so it doesn't open
      rest: [titles.at(-1), ...text(/home-tile--more[\s\S]*?<p class="home-tile-summary">([\s\S]*?)<\/p>/g)],
      tops: text(/<p class="home-tile-top">([\s\S]*?)<\/p>/g),
      topics: text(/<ul>([\s\S]*?)<\/ul>\s*<\/nav>/g)[0],
    };
  };
  const built = (options) => {
    const site = buildSite(options);
    if (!site.ok) { site.cleanup(); throw new Error(`build failed:\n${site.stderr}`); }
    return site;
  };

  test('publishing an essay moves the Neel homepage on by itself: a tile each along, the next one, the line; a draft shows nowhere', () => {
    const files = { ...homeEssays(1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11), ...Object.fromEntries([homeEssay(12, 'draft: true\nlead_line: "A new line."\n')]) };
    const before = built({ config: HOME, files });
    const after = built({ config: HOME, files: { ...files, ...Object.fromEntries([homeEssay(12, 'draft: false\nlead_line: "A new line."\n')]) } });
    try {
      const was = homeOf(before);
      expect(was.essays).toEqual(['Essay 10', 'Essay 9', 'Essay 8', 'Essay 7', 'Essay 6']); // the line is Essay 11's
      expect(was.rest).toEqual(['All essays →', 'Next: Essay 5']);
      expect(was.tops[0]).toBe('Topic 1 · Oct 2025 · 1 min');
      expect(before.read('index.html')).not.toMatch(/Essay 12|A new line/);
      const now = homeOf(after);
      expect(now.essays).toEqual(['Essay 11', 'Essay 10', 'Essay 9', 'Essay 8', 'Essay 7']);
      expect(now.rest).toEqual(['All essays →', 'Next: Essay 6']);
      expect([now.line, now.source]).toEqual(['A new line.', 'From Essay 12, 1 min']);
    } finally {
      before.cleanup();
      after.cleanup();
    }
  });

  test("the Neel homepage's line: the newest featured essay, else the newest with a lead_line, else the newest essay's title", () => {
    const pages = (...fronts) => Object.fromEntries(fronts.map((front, i) => homeEssay(i + 1, front)));
    const cases = [
      ['no essay names itself', HOME, pages('', '', ''), 'Essay 3', 'From Essay 3, 1 min'],
      ['a lead_line left empty is none', HOME, pages('', 'lead_line: "Two says."\n', 'lead_line: ""\n'), 'Two says.', 'From Essay 2, 1 min'],
      ['a lead_line on an older one', HOME, pages('', 'lead_line: "Two says."\n', ''), 'Two says.', 'From Essay 2, 1 min'],
      ['the newest of two featured, over a newer lead_line', HOME, pages('featured: true\nlead_line: "One."\n', 'featured: true\nlead_line: "Two."\n', 'lead_line: "Three."\n'), 'Two.', 'From Essay 2, 1 min'],
      ['a featured essay with no lead_line', HOME, pages('featured: true\n', '', 'lead_line: "Three."\n'), 'Essay 1', 'From Essay 1, 1 min'],
      ['featuredPostsCount = 0 passes over featured', `${HOME}[params]\n  featuredPostsCount = 0\n`, pages('featured: true\nlead_line: "One."\n', 'lead_line: "Two."\n', ''), 'Two.', 'From Essay 2, 1 min'],
    ];
    // whichever essay the line is from has no tile
    const others = { 'Essay 1': ['Essay 3', 'Essay 2'], 'Essay 2': ['Essay 3', 'Essay 1'], 'Essay 3': ['Essay 2', 'Essay 1'] };
    for (const [name, config, files, line, source] of cases) {
      const site = built({ config, files });
      try {
        const home = homeOf(site);
        expect([home.line, home.source], name).toEqual([line, source]);
        expect(home.essays, name).toEqual(others[source.match(/Essay \d/)[0]]);
      } finally {
        site.cleanup();
      }
    }
  });

  test('a Neel homepage with few essays, one more than its tiles, or none', () => {
    const three = built({ config: HOME, files: homeEssays(1, 2, 3) });
    const one = built({ config: HOME, files: homeEssays(1) });
    const six = built({ config: HOME, files: homeEssays(1, 2, 3, 4, 5, 6) });
    const seven = built({ config: HOME, files: homeEssays(1, 2, 3, 4, 5, 6, 7) });
    const oldest = built({ config: HOME, files: { ...homeEssays(2, 3, 4, 5, 6, 7), ...Object.fromEntries([homeEssay(1, 'featured: true\n')]) } });
    const fewer = built({ config: `${HOME}[params]\n  latestPostsDesktop = 2\n`, files: homeEssays(1, 2, 3, 4) });
    const many = built({ config: `${HOME}[params]\n  latestPostsDesktop = 9\n`, files: homeEssays(1, 2, 3, 4, 5, 6, 7) });
    const none = built({ config: `${HOME}[params]\n  tagline = "Nothing written yet"\n` });
    const bare = built({ config: HOME });
    try {
      expect([homeOf(three).essays, homeOf(three).rest]).toEqual([['Essay 2', 'Essay 1'], ['All essays →']]);
      expect([homeOf(one).essays, homeOf(one).rest], 'an only essay is the line, and a tile too').toEqual([['Essay 1'], ['All essays →']]);
      expect([homeOf(six).essays.length, homeOf(six).rest], 'the line and five tiles show all six').toEqual([5, ['All essays →']]);
      expect(homeOf(seven).rest, 'one more than the page shows: the last tile names it').toEqual(['All essays →', 'Next: Essay 1']);
      expect(homeOf(oldest).rest, 'the oldest is in the sky, so the next is the one before it').toEqual(['All essays →', 'Next: Essay 2']);
      expect([homeOf(fewer).essays, homeOf(fewer).rest]).toEqual([['Essay 3', 'Essay 2'], ['All essays →', 'Next: Essay 1']]);
expect([one, three, six, seven, oldest, fewer].map((site) => homeOf(site).still), 'with none to name it stays shut').toEqual([true, true, true, false, false, false]);
      expect(homeOf(many).essays, 'there are five essay tiles, whatever it asks for').toHaveLength(5);
      expect(homeOf(none).line).toBe('Nothing written yet');
      expect(homeOf(bare).line).toBe('Fixture');
      for (const site of [none, bare]) {
        const html = site.read('index.html');
        expect(html).not.toMatch(/home-source|home-tiles|home-topics-list|home-note|nav-icon|nav-intro|nav-burger|href=""/);
        expect(html).toContain('class="home-strip"');
      }
    } finally {
      for (const site of [three, one, six, seven, oldest, fewer, many, none, bare]) site.cleanup();
    }
  });

  test('an essay with no date shows none on the Neel homepage, and comes after every dated one', () => {
    const undated = (tags) => `---\ntitle: "Undated"\n${tags}---\n\nBody.\n`;
    for (const [n, tags, top, rest] of [
      [3, 'tags: ["Notes"]\n', 'Notes · 1 min', ['All essays →']],
      [3, '', '1 min', ['All essays →']],
      [7, '', 'Topic 2 · Feb 2025 · 1 min', ['All essays →', 'Next: Essay 1']],
    ]) {
      const site = built({ config: HOME, files: { ...homeEssays(...Array.from({ length: n }, (_, i) => i + 1)), 'content/posts/undated.md': undated(tags) } });
      try {
        const home = homeOf(site);
        expect(home.tops.at(-1)).toBe(top);
        expect(home.rest).toEqual(rest);
        expect(site.read('index.html')).not.toContain('0001');
      } finally {
        site.cleanup();
      }
    }
  });

  test('a menu entry for the search page is the phone icon however its url is written', () => {
    const files = { ...homeEssays(1), 'content/search.md': '---\ntitle: "Search"\ntype: search\n---\n' };
    for (const target of ['pageRef = "/search"', 'url = "/search/"', 'url = "/search"', 'url = "search"']) {
      const site = built({ config: `${HOME}[[menus.main]]\n  name = "Essays"\n  pageRef = "/posts"\n[[menus.main]]\n  name = "Search"\n  ${target}\n`, files });
      try {
        const html = site.read('search/index.html');
        expect(html, target).toMatch(/<a href="[^"]*" class="nav-icon nav-icon--search active" aria-label="Search" title="Search" aria-current="page">/);
        expect(html.match(/<div class="nav-mobile-menu"[\s\S]*?<\/div>/)[0], target).not.toContain('Search');
      } finally {
        site.cleanup();
      }
    }
  });

  test('a header with too much in it grows, and never runs off the top or into the sky', async ({ page }) => {
    const words = ['Essays', 'Topics', 'About', 'Projects', 'Speaking', 'Reading', 'Search'];
    const menu = words.map((w) => `[[menus.main]]\n  name = "${w}"\n  url = "/${w.toLowerCase()}/"\n`).join('');
    const site = built({ config: `${HOME}[params]\n  brand = "Bartholomew Featherstonehaugh"\n  intro = "Platform engineer. Notes on the small decisions that compound, and on the ones that do not."\n${menu}`, files: homeEssays(1, 2) });
    try {
      await servePublic(page, site);
      for (const width of [1100, 820, 769, 768, 390, 320]) {
        await page.setViewportSize({ width, height: 900 });
        await page.goto('http://fixture.test/');
        await page.evaluate(() => document.fonts.ready);
        const at = await page.evaluate(() => {
          const r = (s) => [...document.querySelectorAll(s)].map((e) => e.getBoundingClientRect()).filter((b) => b.height);
          const texts = r('.nav-editorial-brand, .site-header .nav-intro, .nav-editorial-links a');
          return { top: Math.min(...texts.map((b) => b.top)), bottom: Math.max(...texts.map((b) => b.bottom)), header: r('.site-header')[0].bottom };
        });
        expect(at.top, `${width}px: from the top of the page`).toBeGreaterThanOrEqual(0);
        expect(at.bottom, `${width}px: inside the header`).toBeLessThanOrEqual(at.header + 0.5);
      }
    } finally {
      site.cleanup();
    }
  });

  test('the Neel homepage leaves out what a site has not set: topics, the email, the feed, the row itself', () => {
    const untagged = { 'content/posts/a.md': '---\ntitle: "A"\ndate: 2026-01-01\n---\n\nBody.\n' };
    const noFeed = '[outputs]\n  home = ["HTML"]\n';
    const email = '[params.social]\n  email = "mira@example.org"\n';
    const row = (site) => (site.read('index.html').match(/<div class="home-topics">[\s\S]*?<\/ul>\s*(?:<\/nav>\s*)?<\/div>/) || [''])[0].replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
    const cases = [
      ['nothing to show', `${HOME}${noFeed}`, untagged, ''],
      ['the feed alone', HOME, untagged, 'RSS'],
      ['the email alone', `${HOME}${noFeed}${email}`, untagged, 'mira@example.org'],
      // written twice, before the address and after it: CSS shows one (home.spec.js)
      ['the feed and the email', `${HOME}${email}`, untagged, 'RSS mira@example.org RSS'],
      ['the topics alone', `${HOME}${noFeed}`, homeEssays(1), 'Essays on Topic 1'],
    ];
    for (const [name, config, files, text] of cases) {
      const site = built({ config, files });
      try {
        expect(row(site), name).toBe(text);
        if (!text) expect(site.read('index.html'), name).not.toContain('home-topics');
        if (files === untagged) expect(homeOf(site).tops, `${name}: an essay with no tag is dated alone`).toEqual(['Jan 2026 · 1 min']);
      } finally {
        site.cleanup();
      }
    }
  });

  test("a tile's summary is cut to about two lines, on a sentence where one fits, and an essay without one has none", () => {
    const summaries = [
      ['Short enough as it is.', 'Short enough as it is.'],
      ['The first sentence fits in the tile well enough. The second goes on for long enough to run past ninety.', 'The first sentence fits in the tile well enough.'],
      ['One sentence that goes on, and on, without a stop, for a good deal longer than the ninety characters there are.', 'One sentence that goes on, and on, without a stop, for a good deal longer than the ninety …'],
      ['Q&A: is a "quoted" word, or two of them, safe? This tail only makes it long enough to be cut here.', 'Q&A: is a "quoted" word, or two of them, safe?'],
    ];
    // where a full stop ends no sentence, or ends one too soon to say much, the cut is at a word;
    // a sentence of just ninety characters is kept whole
    const traps = [
      ['Too short. A first sentence under forty characters says too little, so the cut is made at a word instead.', 'Too short. A first sentence under forty characters says too little, so the cut is made at …'],
      ['We stopped guessing at capacity one quarter and measured it, and the bill fell by a third. Then we asked why.', 'We stopped guessing at capacity one quarter and measured it, and the bill fell by a third.'], // 90 to the stop
      ['Use tools, e.g. a hammer, whenever the wall in front of you is longer than ninety characters or so.', 'Use tools, e.g. a hammer, whenever the wall in front of you is longer than ninety …'],
      ['What we learned the week we handed the pager over to Dr. Okonjo and went to lunch without a phone.', 'What we learned the week we handed the pager over to Dr. Okonjo and went to lunch without …'],
    ];
    // (essay 12 is the line's, so each of the others has a tile)
    const trapped = built({ config: HOME, files: { ...homeEssays(12), ...Object.fromEntries(traps.map(([summary], i) => homeEssay(i + 1, `summary: ${JSON.stringify(summary)}\n`))) } });
    try {
      const said = [...trapped.read('index.html').matchAll(/<p class="home-tile-summary">([\s\S]*?)<\/p>/g)].map((m) => m[1]).reverse();
      expect(said).toEqual(traps.map(([, cut]) => cut));
    } finally {
      trapped.cleanup();
    }
    const files = Object.fromEntries(summaries.map(([summary], i) => homeEssay(i + 1, `summary: ${JSON.stringify(summary)}\n`)));
    const site = built({ config: HOME, files: { ...files, ...homeEssays(5, 12) } });
    try {
      const html = site.read('index.html');
      expect(html.match(/class="home-tile-summary"/g)).toHaveLength(4); // none on essay 5
      const said = [...html.matchAll(/<p class="home-tile-summary">([\s\S]*?)<\/p>/g)]
        .map((m) => m[1].replace(/&amp;/g, '&').replace(/&#34;|&quot;/g, '"')).reverse();
      expect(said).toEqual(summaries.map(([, cut]) => cut));
    } finally {
      site.cleanup();
    }
  });

  // home.spec reads the demo's first screen on eight phones; these are the sites whose words are another size.
  test('on a phone the first tile ends at the foot of the screen, whatever the line, the intro and the first tile hold', async ({ page }) => {
    const LONG_LINE = 'What a team chooses not to build says more about its platform than any roadmap, so write the refusals down where people will find them.';
    const intro = (text) => (text ? `[params]\n  intro = "${text}"\n` : '');
    const essays = (line, firstTitle) => ({
      ...homeEssays(1, 2, 3, 4),
      ...Object.fromEntries([homeEssay(5), homeEssay(6, `lead_line: "${line}"\n`)]),
      ...(firstTitle ? { 'content/posts/e5.md': `---\ntitle: "${firstTitle}"\ndate: 2025-05-10\ntags: ["Topic 2"]\n---\n\nBody.\n` } : {}),
    });
    const sites = [
      ['a short line, no intro, a first tile of two lines', HOME, essays('Write it down.', 'The Pager Rotation That Nobody Wanted to Own')],
      ['a long line, an intro of three lines', `${HOME}${intro('Platform engineer in a small team. Notes on the small decisions that compound, the ones that do not, and the meetings in between.')}`, essays(LONG_LINE)],
      ['an intro of one line, a site of one essay', `${HOME}${intro('Notes.')}`, Object.fromEntries([homeEssay(1, 'lead_line: "One essay, and its tile."\n')])],
    ];
    const screen = (page) => page.evaluate(() => {
      const r = (sel) => document.querySelector(sel).getBoundingClientRect();
      const tiles = document.querySelectorAll('.home-tile');
      const intro = document.querySelector('.nav-intro--below');
      const top = intro && intro.getClientRects().length ? r('.nav-intro--below').bottom : r('.site-header').bottom;
      const source = document.querySelector('.home-source') ? r('.home-source').bottom : r('.home-line').bottom;
      return { screen: innerHeight, above: r('.home-line').top - top - 56, below: r('.home-strip').top - source - 48,
        first: tiles[0]?.getBoundingClientRect().bottom, second: tiles[1]?.getBoundingClientRect().top, titleLines: tiles[0] ? Math.round(tiles[0].querySelector('.home-tile-title').offsetHeight / parseFloat(getComputedStyle(tiles[0].querySelector('.home-tile-title')).lineHeight)) : 0 };
    });
    for (const [what, config, files] of sites) {
      const site = built({ config, files });
      try {
        await servePublic(page, site);
        for (const viewport of [{ width: 390, height: 664 }, { width: 412, height: 839 }, { width: 360, height: 640 }]) {
          await page.setViewportSize(viewport);
          await page.goto('http://fixture.test/');
          await page.evaluate(() => document.fonts.ready);
          const at = await screen(page);
          const where = `${what}, ${viewport.width}×${viewport.height}`;
          const fold = Math.min(at.screen, 760);
          if (at.above < 0.5 && at.below < 0.5) expect(at.first, `${where}: the words are taller than the first screen`).toBeGreaterThanOrEqual(fold - 0.5);
          else expect(Math.abs(at.first - fold), `${where}: the first tile ends at ${at.first}, the fold at ${fold}`).toBeLessThan(1);
          expect(at.second - at.first, where).toBeCloseTo(3, 0);
          expect(Math.abs(at.below - 2 * at.above), `${where}: a third of the room over the line`).toBeLessThan(2);
          if (what.startsWith('a short line')) expect(at.titleLines, `${where}: the first tile's title is two lines`).toBe(2);
        }
      } finally {
        await page.unrouteAll({ behavior: 'ignoreErrors' });
        site.cleanup();
      }
    }
    // with no essays there are no tiles to hold off: the sky stays as tall as its words
    const empty = built({ config: `${HOME}${intro('Notes.')}`, files: {} });
    try {
      await servePublic(page, empty);
      await page.setViewportSize({ width: 390, height: 664 });
      await page.goto('http://fixture.test/');
      expect(await page.locator('.home-tile').count()).toBe(0);
      expect(await page.locator('.page').evaluate((el) => getComputedStyle(el).display)).toBe('flex');
    } finally {
      await page.unrouteAll({ behavior: 'ignoreErrors' });
      empty.cleanup();
    }
  });

  test('a very long title, or a long word, stays inside its tile at every width, at rest and highlighted', async ({ page }) => {
    const LONG = 'What the Quarterly Capacity Review Never Tells You About the Services Nobody Remembers Owning Any More';
    const front = (n, title) => [`content/posts/e${n}.md`, `---\ntitle: "${title}"\ndate: 2025-0${n}-10\ntags: ["Platform Engineering"]\nsummary: "A summary of a usual sort of length, which a tile that is pointed at has to show."\n---\n\nBody.\n`];
    // tile 4 is the narrowest of the five
    const site = built({ config: HOME, files: Object.fromEntries([front(6, 'The one in the sky'), front(5, LONG), front(4, 'Infrastructureverantwortlichkeiten'), front(3, LONG), front(2, LONG), front(1, 'Short')]) });
    try {
      await servePublic(page, site);
      await page.goto('http://fixture.test/');
      await page.addStyleTag({ content: '*{transition:none!important;animation:none!important}' });
      await page.evaluate(() => document.fonts.ready);
      const over = () => page.evaluate(() => {
        const bad = [];
        if (document.documentElement.scrollWidth > document.documentElement.clientWidth) bad.push('the page scrolls sideways');
        for (const tile of document.querySelectorAll('.home-tile')) {
          const box = tile.getBoundingClientRect();
          const foot = tile.querySelector('.home-tile-foot')?.getBoundingClientRect();
          const end = foot?.height ? foot.top : box.bottom;
          if (foot?.height && foot.bottom > box.bottom - 8) bad.push(`${tile.className}: the reading time`);
          for (const el of tile.querySelectorAll('.home-tile-top, .home-tile-title, .home-tile-summary')) {
            const r = el.getBoundingClientRect();
            if (r.height && (r.bottom > end + 0.5 || el.scrollWidth > el.clientWidth + 1)) bad.push(`${tile.className}: ${el.className}`);
          }
        }
        return bad;
      });
      for (const width of [1440, 1100, 1940, 1099, 768, 390, 320]) {
        await page.setViewportSize({ width, height: 900 });
        await page.mouse.move(0, 0);
        expect(await over(), `${width}px at rest`).toEqual([]);
        if (width < 1100) continue;
        for (const n of [0, 1, 2, 3, 4]) {
          await page.locator('.home-tile').nth(n).hover();
          await expect(page.locator('.home-tile').nth(n).locator('.home-tile-summary')).toBeVisible();
          await expect(page.locator('.home-tiles.is-moving')).toHaveCount(0);
          expect(await over(), `${width}px, tile ${n + 1} highlighted`).toEqual([]);
        }
      }
    } finally {
      site.cleanup();
    }
  });

  test('with no older essay to name, the last tile keeps its width, and pointed at it moves its arrow on', async ({ page }) => {
    const site = built({ config: HOME, files: homeEssays(1, 2, 3, 4, 5, 6) });
    try {
      await servePublic(page, site);
      const last = page.locator('.home-tile--more');
      const read = () => last.evaluate((e) => ({ arrow: new DOMMatrix(getComputedStyle(e.querySelector('.home-tile-arrow')).transform).e, ground: getComputedStyle(e).backgroundColor, widths: [...e.parentElement.children].map((t) => t.offsetWidth) }));
      const away = () => page.mouse.move(700, 200);
      for (const width of [1100, 1440, 1940]) {
        await page.setViewportSize({ width, height: 900 });
        await page.goto('http://fixture.test/');
        await page.addStyleTag({ content: '*,*::before,*::after{transition:none!important;animation:none!important}' });
        await page.evaluate(() => document.fonts.ready);
        const rest = await read();
        expect([rest.arrow, rest.ground], `${width}px`).toEqual([0, 'rgb(60, 26, 11)']);
        await last.hover();
        expect(await read(), `${width}px, pointed at`).toEqual({ ...rest, arrow: 8 });
        await away();
        await page.locator('.home-tile').nth(4).locator('a').focus();
        await page.keyboard.press('Tab');
        await expect.poll(read, `${width}px, by the keyboard`).toEqual({ ...rest, arrow: 8 });
      }
      await expect(last.getByRole('link', { name: 'All essays →', exact: true })).toHaveCount(1);
      await page.evaluate(() => { document.documentElement.dir = 'rtl'; });
      expect((await read()).arrow, 'right to left, the other way').toBe(-8);
      await page.emulateMedia({ reducedMotion: 'reduce' });
      expect((await read()).arrow).toBe(0);
    } finally {
      site.cleanup();
    }
  });

  test('a full row of five tiles and a last one darkens from the first to the last, by day and in the dark', async ({ page }) => {
    const site = built({ config: HOME, files: homeEssays(1, 2, 3, 4, 5, 6, 7) });
    const [ink, cream] = ['rgb(13, 30, 53)', 'rgb(239, 230, 212)'];
    try {
      await servePublic(page, site);
      for (const [colorScheme, grounds, dark] of [
        ['light', ['236, 199, 175', '224, 167, 133', '210, 135, 94', '143, 68, 35', '115, 53, 25', '60, 26, 11'], 3],
        ['dark', ['154, 79, 44', '127, 63, 32', '101, 48, 24', '77, 36, 17', '57, 26, 12', '36, 16, 6'], 0],
      ]) {
        await page.emulateMedia({ colorScheme });
        await page.goto('http://fixture.test/');
        expect(await page.evaluate(() => [...document.querySelectorAll('.home-tile')].map((t) => [getComputedStyle(t).backgroundColor, getComputedStyle(t.querySelector('a')).color])), colorScheme)
          .toEqual(grounds.map((g, i) => [`rgb(${g})`, i < dark ? ink : cream]));
      }
    } finally {
      site.cleanup();
    }
  });

  test('under a base URL subpath every link and picture of the Neel homepage and the header stays under it', async ({ page }) => {
    const site = built({
      config: `${HOME.replace('example.org/', 'example.org/sub/')}[[menu.main]]\n  name = "Search"\n  pageRef = "/search"\n[params.social]\n  email = "mira@example.org"\n`,
      files: { ...homeEssays(1, 2, 3, 4, 5, 6), 'content/search.md': '---\ntitle: "Search"\ntype: search\n---\n' },
    });
    try {
      const html = site.read('index.html');
      const urls = [...html.matchAll(/\b(?:href|src)="(\/[^"]*)"/g)].map((m) => m[1]);
      expect(urls.filter((u) => !u.startsWith('/sub/'))).toEqual([]);
      for (const url of ['/sub/posts/e6/', '/sub/posts/', '/sub/tags/topic-0/', '/sub/index.xml', '/sub/search/']) expect(urls).toContain(url);
      expect(html).toMatch(/<img class="home-piece" src="\/sub\/img\/meenakari-piece\.[0-9a-f]+\.svg"/);
      expect(html).toMatch(/<a href="\/sub\/search\/" class="nav-icon nav-icon--search" aria-label="Search"/);
      const css = site.read(html.match(/href="\/sub\/(css\/neel\.min\.[0-9a-f]+\.css)"/)[1]);
      expect(css).toMatch(/--lattice:\s*url\("?\/sub\/img\/lattice-tile\.[0-9a-f]+\.svg/);
    } finally {
      site.cleanup();
    }
  });

  test("dates follow the site's locale: US by default, day first on en-gb, German on de; datetime= unchanged", () => {
    const files = {
      'content/posts/a.md': '---\ntitle: "A"\ndate: 2026-03-31\ntags: ["Platform"]\n---\n\nA.\n',
      'content/posts/b.md': '---\ntitle: "B"\ndate: 2026-03-05\ntags: ["Platform"]\n---\n\nB.\n',
      'content/about.md': '---\ntitle: "About"\nlastmod: 2026-03-31\n---\n\nHi.\n',
      'content/now.md': '---\ntitle: "Now"\ntype: "now"\nlastmod: 2026-03-31\n---\n\nNow.\n',
      'content/not-just-work/_index.md': '---\ntitle: "Off duty"\nlastmod: 2026-03-31\nentries:\n  - category: "Notes"\n    title: "An entry"\n    note: "N."\n---\n',
    };
    const read = (config, extra = {}) => {
      const site = buildSite({ config: BASE + config, files: { ...files, ...extra } });
      const taj = buildSite({ config: BASE + config + TAJ, files: { ...files, ...extra } });
      try {
        expect(site.ok, `build failed:\n${site.stderr}`).toBe(true);
        expect(taj.ok, `build failed:\n${taj.stderr}`).toBe(true);
        const text = (rel, re) => (site.read(rel).match(re) || [])[1];
        const home = taj.read('index.html');
        return {
          tiles: [...site.read('index.html').matchAll(/home-tile-top"><span class="home-tile-topic"><b>Platform<\/b> ·<\/span> ([^<]*)</g)].map((m) => m[1]),
          byline: text('posts/a/index.html', /<time datetime="2026-03-31">([^<]*)</),
          updated: text('about/index.html', /page-updated">[^<]*<time datetime="2026-03-31">([^<]*)</),
          now: text('now/index.html', /now-stamp-date" datetime="2026-03-31">([^<]*)</),
          journal: text('not-just-work/index.html', /njw-doc-date" datetime="2026-03">([^<]*)</),
          list: [...home.matchAll(/elist-month">([^<]*)</g)].map((m) => m[1]),
          phone: [...home.matchAll(/mobile-div-meta">([^<·]*?) ·/g)].map((m) => m[1]),
          archive: [...site.read('posts/index.html').matchAll(/t-month">([^<]*)<\/span>\s*<span class="t-day">([^<]*)</g)].map((m) => `${m[1]} ${m[2]}`),
        };
      } finally {
        site.cleanup();
        taj.cleanup();
      }
    };
    expect(read(''), 'English, no locale: as before').toEqual({
      tiles: ['Mar 2026'], byline: 'March 31, 2026', updated: 'March 31, 2026', now: 'March 31, 2026', journal: 'March 2026',
      list: ['Mar 31', 'Mar 5'], phone: ['Mar 31, 2026', 'Mar 5, 2026'], archive: ['Mar 31', 'Mar 05'],
    });
    // a German site brings its own strings, as the theme's warning asks; the dates need none of them
    const de = { 'i18n/de.toml': fs.readFileSync(path.join(THEME_ROOT, 'i18n', 'en.toml'), 'utf8') };
    expect(read('defaultContentLanguage = "de"\n[languages.de]\nweight = 1\n', de), 'German').toEqual({
      tiles: ['Mär 2026'], byline: '31. März 2026', updated: '31. März 2026', now: '31. März 2026', journal: 'März 2026',
      list: ['31.03.', '05.03.'], phone: ['31.03.2026', '05.03.2026'], archive: ['Mär 31', 'Mär 05'],
    });
    expect(read('locale = "en-gb"\n'), 'British English').toEqual({
      tiles: ['Mar 2026'], byline: '31 March 2026', updated: '31 March 2026', now: '31 March 2026', journal: 'March 2026',
      list: ['31 Mar', '5 Mar'], phone: ['31 Mar 2026', '5 Mar 2026'], archive: ['Mar 31', 'Mar 05'],
    });
  });

  // The archive's month was the long name's first three letters, so on a French site juin and
  // juillet were both "jui", and 5 June and 5 July read alike. The cut is as long as it takes to be the month's own.
  test("the archive's short months are each their own on a French site: juin and juil, not jui twice", () => {
    const months = ['01', '03', '05', '06', '07', '08'];
    const files = { 'i18n/fr.toml': fs.readFileSync(path.join(THEME_ROOT, 'i18n', 'en.toml'), 'utf8') };
    for (const m of months) files[`content/posts/m${m}.md`] = `---\ntitle: "M${m}"\ndate: 2026-${m}-05\ntags: ["Platform"]\n---\n\nX.\n`;
    const site = buildSite({ config: `${BASE}defaultContentLanguage = "fr"\n[languages.fr]\nweight = 1\n`, files });
    try {
      expect(site.ok, `build failed:\n${site.stderr}`).toBe(true);
      const labels = [...site.read('posts/index.html').matchAll(/t-month">([^<]*)<\/span>\s*<span class="t-day">([^<]*)</g)]
        .map((m) => `${m[1]} ${m[2]}`);
      expect(labels).toEqual(['aoû 05', 'juil 05', 'juin 05', 'mai 05', 'mar 05', 'jan 05']);
      expect(new Set(labels).size).toBe(labels.length);
    } finally {
      site.cleanup();
    }
  });
});
