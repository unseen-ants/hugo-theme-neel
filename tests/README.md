# Neel theme — end-to-end tests

[Playwright](https://playwright.dev) tests that drive the bundled `exampleSite` via
`hugo server` and assert the theme renders correctly: templates, taxonomy wiring, the
Topics feature, the archive's topic sidebar, and responsive behaviour.

## Run

```sh
npm install                      # once — installs @playwright/test
npx playwright install chromium  # once — fetches the browser
npm test                         # runs the suite (auto-starts hugo servers on :1314 and :1315)
```

`npm run report` opens the HTML report; `npm run test:ui` opens the interactive runner.
Requires Node 18.17 or later and the `hugo` binary on PATH (the same one the theme builds with, 0.162.1 or newer).

- `HUGO_TEST_PORT` — the demo's port (default 1314). The port after it serves the same demo with its
  homepage on the Taj skin, a design of its own that the demo doesn't show (`tests/taj-home/`: a config and
  a home page laid over the exampleSite). Outside CI, a server already listening on either is reused as is,
  so stop any other `hugo server` there first.
- `HUGO_BIN` — the Hugo that `fixture-sites.spec.js` builds its throwaway sites with (default
  `hugo`). The browser suite's server still runs the `hugo` on PATH. The spec also reads this Hugo's
  version (`hugoAtLeast`, which ranks a `-DEV` build below its release, as Hugo's `ge` does): the
  tests that compare the theme's copies of Hugo's own markup with a theme-less build hold the shape
  of the Hugo in use (the link escaping changed in 0.166, an SVG data URL in 0.165, a sitemap's blank
  line in 0.163), so the suite passes on the floor, 0.162.1, and on 0.168.0, and `HUGO_BIN`
  and the PATH `hugo` should be one version.
- `NEEL_CHROMIUM_PATH` — a pre-installed Chromium, where `playwright install` isn't available.

## What's covered

| Spec | Asserts |
|------|---------|
| `smoke.spec.js` | every key route (an essay included) is 200 with no JS errors; no Google-font / `localStorage` leakage |
| `home.spec.js` | the homepage on Neel: its line and source, the tiles (one link each, the count, gliding open under the pointer and the keyboard, at once with motion reduced), its three looks by clock and device with every text at 4.5:1, what fits the first screen, the one underline, the topics row, the note, the phone's stack, and the page without JavaScript |
| `home-taj.spec.js` | the homepage on Taj: whole-card hit areas on its essay list on desktop (the pinned card too; the tag pills stay links of their own; a hover anywhere lights the title) and the phone list; plus the phone list's own markup (`<h3>` titles at an `<h4>`'s metrics, no inline style, "View all" under ≤600); the row's side column (its topic alone, the page's width); the hero's actions (the archive, no duplicate heading link, the reading guide, the primary button's hover with motion off); where the author card sits at each width |
| `nav.spec.js` | the header: the same on every page, each menu word opens its page, the current page and an essay's section marked (`aria-current`); it scrolls away with the homepage's sky and sticks elsewhere; name, intro and menu never collide; on a phone the name and three icons on one line, and the menu: it pushes the homepage down and drops over an inner page, scrolls in landscape, Escape hands focus back to the button, Tab past its end closes it |
| `topics.spec.js` | `/topics/` cards (one per topic: an essay's first tag), the dark first card, pluralised counts, sub-group links, whole-card hit areas, the ≤700px breakpoint |
| `topic-page.spec.js` | a topic's page is its tag page: eyebrow, title/description from the tag's page, timeline, sidebar mark, back-link; a non-topic tag page |
| `term-pages.spec.js` | **regression:** `/tags/<term>/` renders the essay timeline (not the terms index); `/tags/` lists every tag with its page's count |
| `archive.spec.js` | the topics sidebar: links to each topic's tag page, the current entry marked, counts that match each page; and where it sits: under the page head below 961px with the DOM, painted and Tab order agreeing, beside it (and sticky) on desktop |
| `motif.spec.js` | the motif band: a Taj homepage ends with it after the "Why…" colophon; below 961px (1061px on Neel) every page but the Neel homepage does, in its skin's motif; wide screens keep the gutter texture; the homepage's lattice sits just under the colophon's pill, and both fade in on scroll; on a Neel essay from 1061px the inlay keeps to the margin, drawn as the band draws it, and the rule above the previous/next cards stops short of it; Taj's jali frames the layout, never under text, and wide layouts show none below 961px (pixel-checked) |
| `single.spec.js` | essay chrome: breadcrumb, tags, title, standfirst, meta, TOC + scroll-spy, the ≤960px "On this page" box (closed by default, 44px rows, the same links, one landmark, anchor jumps below the sticky header), reading progress, figures, code wells, prev/next, the Listen player (its focus, the play and speed buttons' names, its four speeds and the speed pill's one width, its own line on a phone with a seek bar of 80px or more and its place in the row above 600px, the error line, `listenDuration` in the server HTML), the meta line at phone widths (no wrapped line opens with a `·`) |
| `now.spec.js` | the generic page (About), the Now page, Taj on a generic page, phone gutters, the standfirst's phone size and wrap |
| `series.spec.js` | series term page and index, the "In this series" block |
| `authors.spec.js` | bylines, author metadata, author pages and the `/authors/` index |
| `search.spec.js` | the search page, the self-hosted Pagefind loader, what gets indexed |
| `notfound.spec.js` | the 404: numerals box, headline, CTAs, topic pills, noindex, phone width |
| `notjustwork.spec.js` | the Taj journal: doc head + `<h1>`, the three entry kinds, the sheet and pietra-dura frame on Taj, ≤600 (the column, titles, whole figures), the masthead link |
| `touch.spec.js` | touch targets ("hit targets ≥ 44px"; `any-pointer: coarse`, so a phone, a tablet and a touch laptop; Chromium can't emulate a laptop's fine-main-pointer split, so the query itself is pinned through the CSSOM): every control on every route answers a 44px tap and covers no neighbour (hit-tested, packed rows capped to their gaps), the opened menu and TOC box, clicks at the edge of the burger's and the colophon pill's area, wrapped tag pills, bylines and breadcrumbs, "nothing moves" (the same screen without touch lays out identically), and a mouse that sees none of it |
| `feeds.spec.js` | the feeds list essays only: the home feed (what the RSS links open) is the seven essays, newest first, with no About, Now, Colophon, Contact or Search and no 1 Jan 0001; the homepage's RSS link, the footer's and the page's alternate link point at it; a section's, a tag's, a series' and an author's feeds list their essays; a taxonomy's lists its terms |
| `seo.spec.js` | what `head.html` tells a crawler, read from the DOM of the exampleSite's pages: the `<title>`, one self-canonical that is also `og:url`, the description's sources and cuts, Open Graph and Twitter cards, article times and tags, JSON-LD, robots, keywords, the feed link, the favicon, and Hugo's `sitemap.xml` and `robots.txt` |
| `content.spec.js` | what markdown renders into a page: the demo's callouts on Neel and Taj, a quotation in the pull-quote's face, the copy button (on its wrapper, copying exactly, announcing it, the keyboard, no script without code, nothing indexed), the table's look and its scroll box |
| `focus.spec.js` | the theme's keyboard focus ring on both skins, none after a click, the TOC box's inset rows; pixel diffs of a focused control against itself unfocused — the code well's ring shows, and on a touch screen the ring keeps to the control, not its 44px tap area |
| `fixture-sites.spec.js` | throwaway Hugo builds of other site configurations (no tags, `blog/` sections, subpath `baseURL`, a journal's odd front matter, a tall topics sidebar, long words, wide tables and their keyboard-reachable scroll boxes, a TOC heading with inline markup, a long author name and the journal's labels on a phone, …) the exampleSite can't reach, code colours on each skin, plain and on highlighted rows, and inline code's contrast on its chip, the touch layer under the production CSS minifier, and the callouts, code-copy, tables and analytics: plain quotes byte for byte through the blockquote hook (Hugo leaves a quote's text untrimmed), the callout shortcode against the alert for every type, callout and table contrast on both skins (and the journal's sheet), code-copy with line numbers, a bare fence, plain http and the production build, and analytics production-only; the feeds' odd cases (a tagged About page, a tag only a non-essay carries, a nested section, a dateless essay); theme strings (a language without an i18n file warns, once, naming it; a site's copy of en.toml renders the labels; `ignoreLogs`); and the Listen player's length (`listenDuration` values and warnings, the file read in the browser, a file that answers or fails before the script runs); a map-valued `cover:`, and a map-valued `author` (the masthead, the head, the feed); images whose `src` Goldmark would refuse (`javascript:`, `data:text/html`, …) written empty, in a figure and inline, with any image data URL left alone, a page-bundle image written as its file's own URL (on a translated page, under `uglyURLs` and a subpath), a destination and a title read as Goldmark reads them, and an `imageCaption` attribute; links in essay text against a theme-less build (93 shapes, 29 of them contrived: Goldmark's own output, read by the Goldmark of the Hugo in use, a page or file's own URL, a subpath that is not given twice, a colon in a path, `../`, `canonifyURLs`); `head.html` on the sites the demo can't reach (a title with a closing script tag, every description source and its whitespace, share images and the Article's `image`, `noindex` (a language's own too, in the other language's sitemap), keywords, dates, icons and the feed link, `og:locale` over eleven languages, a paginated list's pages 2 and on naming themselves, and saying which page they are in their titles, on every kind of site, and the sitemap built beside Hugo's own, in the shape of the Hugo that builds, bar the blank line 0.162.0 and 0.162.1 print before the XML declaration); GoatCounter at an endpoint of your own, and the warning for a plain-http one; and the archetype `hugo new` starts from |
| `readme.spec.js` | the README against the templates, with no browser and no Hugo (it only reads files): its "Configuration reference" has a row for every site param and every front-matter key a layout reads, found by searching `layouts/` for each way `Params` is read, with the few reads that can't be resolved listed in the spec; no row names a key nothing reads; its tables are well formed; every link and image is absolute (the Hugo themes site shows the file on a page of its own), names a file that exists, and finds its heading; and the Hugo it requires and the Pagefind it pins are `theme.toml`'s minimum and the version the demo builds with |

`term-pages.spec.js` guards a bug that appeared on Hugo 0.151 (`taxonomy.html` shadowing
`term.html`); the other one it fixed — topic pages polluting the `tags` taxonomy — can't recur, since
a topic is now just a tag (an essay's first). Keep it green.

## CI

`.github/workflows/ci.yml` runs on every push to `main`, on pull requests and by hand. It has two jobs.

- **test** builds the exampleSite with `hugo --panicOnWarning` and runs this suite on three Hugos, as the jobs
  `test (floor)`, `test (demo)` and `test (latest)`: the oldest the theme supports (`theme.toml`'s `min_version`,
  which must equal `hugo.toml`'s `module.hugoVersion.min`), the one the demo builds with (`netlify.toml`'s
  `HUGO_VERSION`) and the newest there is (as the Go module proxy names it). Hugo turns a deprecation into an
  error some releases later, so a new release can turn `test (latest)` red on a change that didn't cause it: the
  theme then needs a fix before its next release. A manual run can name one Hugo instead, `latest` or a release.
  Each Hugo is downloaded from its release page and its checksum checked before it runs.
  - The suite runs with `--fail-on-flaky-tests` and two workers. `playwright.config.js` retries a failed test
    once on CI so that a flake gets named, and a test that fails and then passes on its retry still fails the
    run: a flake is fixed, not retried until it passes.
  - A failed run keeps its HTML report as an artifact for 14 days, named for the Hugo it ran on.
- **security** lints the workflows with actionlint and zizmor, and scans the repository's history for secrets
  with gitleaks. Each is a pinned release, checked against a checksum, and a manual run that names a Hugo
  skips it.

`.github/workflows/pages.yml` is not a test: it deploys the demo. On every push to `main`, and by hand, it
builds the exampleSite as `netlify.toml` does (that Hugo, a production build, Pagefind) under
`--panicOnWarning`, with a base URL under the repository's name, and publishes it to GitHub Pages. It runs in
the public repository only.

`.github/workflows/release.yml` is the maintainer's release button. It publishes a release that has passed these
tests, and does nothing in any other repository.

Only GitHub's own actions are used, at their major version (`zizmor.yml` says why that is allowed for them
and for nothing else). Only `release.yml` can write to the repository's contents: `ci.yml`'s jobs and the demo's
build only read them, and the job that deploys the demo can only publish to Pages (`pages: write`, and `id-token: write`
for the OIDC token Pages checks).

The maintainer's own repository runs more than this (the newest Hugo every week, a visual audit of the pages
against the design, the copy button in Safari's engine, and what makes a release ready); none of it is part of this repository.
