# Neel

An editorial Hugo theme for essays and notes: indigo and terracotta, big quiet type and a meenakari texture in the margins.

![The Neel homepage: one line from an essay in very large type on a pale indigo sky, a strip of indigo lattice with a meenakari piece, and a row of terracotta tiles for the newest essays.](https://raw.githubusercontent.com/unseen-ants/hugo-theme-neel/main/images/screenshot.png)

[Live demo](https://unseen-ants.github.io/hugo-theme-neel/). Requires Hugo 0.162.1 or newer.

## What you get

- **A homepage that keeps itself up to date:** one line from an essay you pick, set very large, over a row of tiles for your newest essays. Its colours follow the reader's morning, day or dark mode.
- **Essays made for long reading:** a table of contents, bylines, series, previous and next links, and an optional Listen player for a narration.
- **Topics without upkeep:** an essay's first tag is its topic, and the topic pages build themselves.
- **Two palettes:** Neel (indigo and terracotta) and Taj (ivory marble and jade), chosen per site, per section or per page.
- **The extra pages a personal site needs:** About-style pages, a Now page, an off-the-clock journal, a search page and a 404.
- **Callouts, a code-copy button and tables** that scroll on a phone.
- **Search engines and link previews looked after:** descriptions, Open Graph and Twitter cards, JSON-LD, a sitemap and RSS feeds.
- **Nothing fetched from elsewhere:** the fonts are self-hosted, and search runs in the reader's browser.
- **A plain build:** standard Hugo, with no Sass and no image processing.

## Contents

- **Start:** [Quick start](#quick-start) · [Install](#install) · [Site configuration](#site-configuration-the-theme-relies-on)
- **Write:** [The homepage](#the-homepage) · [Essays](#essays) · [Topics and tags](#topics-and-tags) · [Other pages](#other-pages) · [Not just work](#not-just-work-the-journal) · [Callouts, code and tables](#callouts-code-and-tables)
- **Set up:** [Two palettes](#two-palettes) · [Search](#search-pagefind) · [Search engines and link previews](#search-engines-and-link-previews) · [Analytics](#analytics) · [Languages](#languages) · [Fonts](#fonts)
- **Reference:** [For AI agents](#for-ai-agents) · [Configuration reference](#configuration-reference) · [Details and edge cases](#details-and-edge-cases) · [Development](#development) · [Licence](#licence)

## Quick start

A new site with one essay, in six steps. You need [Hugo](https://gohugo.io/installation/) 0.162.1 or newer and [Git](https://git-scm.com/).

1. **Make a site and add the theme.**

   ```bash
   hugo new site my-site
   cd my-site
   git init
   git submodule add https://github.com/unseen-ants/hugo-theme-neel.git themes/neel
   ```

2. **Replace `hugo.toml`** with this, and put your own name in:

   ```toml
   baseURL = "https://example.org/"
   title = "Your Name"
   theme = "neel"
   mainSections = ["posts"]

   [markup]
     _merge = "deep"

   [taxonomies]
     tag    = "tags"
     series = "series"
     author = "authors"

   [params]
     author = "Your Name"
     intro = "One line about you, beside your name on every page."
     description = "One line about the site."

   [[menu.main]]
     name = "Essays"
     pageRef = "/posts"
     weight = 10
   ```

3. **Start an essay.**

   ```bash
   hugo new posts/my-first-essay.md
   ```

   Open `content/posts/my-first-essay.md`, write under the front matter, and give it a tag or two: `tags: ["Platform"]`.

4. **Pick a line for the homepage.** Add the essay's best sentence to its front matter, and the homepage opens with it (without one, it opens with the essay's title):

   ```yaml
   lead_line: "Priorities are whatever the hours say they are."
   ```

5. **Look at it.** A new essay is a draft, so ask for drafts:

   ```bash
   hugo server -D
   ```

   Then open <http://localhost:1313>.

6. **Publish it.** Set `draft: false` in the essay, and build the site with `hugo --gc --minify`. The site is in `public/`.

From here: [Site configuration](#site-configuration-the-theme-relies-on) explains each line of step 2, [The homepage](#the-homepage) and [Essays](#essays) cover what you can write, and [Search](#search-pagefind) adds a search page.

## Install

Neel needs Hugo 0.162.1 or newer. The standard build is enough: the theme uses no Sass and no image processing.

Add the theme in one of the two ways below, then set up your site as described under [Site configuration](#site-configuration-the-theme-relies-on).

### As a git submodule

From the root of your site's Git repository:

```bash
git submodule add https://github.com/unseen-ants/hugo-theme-neel.git themes/neel
```

Then name the theme in `hugo.toml`:

```toml
theme = "neel"
```

Clone such a site with `git clone --recurse-submodules`. To update the theme later, run `git submodule update --remote themes/neel`.

### As a Hugo module

Hugo modules need [Git](https://git-scm.com/) and [Go](https://go.dev/dl/) installed. The theme's [`go.mod`](https://github.com/unseen-ants/hugo-theme-neel/blob/main/go.mod) declares Go 1.21.

In your site's folder, start a module of your own (once). Any module path will do:

```bash
hugo mod init github.com/you/your-site
```

Then import the theme in `hugo.toml`. A module needs no `theme =` line:

```toml
[module]
  [[module.imports]]
    path = "github.com/unseen-ants/hugo-theme-neel/v2"
```

Hugo fetches the theme the first time it builds the site, for example with `hugo server`. To move to a newer release later, run `hugo mod get -u`.

The `/v2` is the theme's major version, and Go needs it in the path. Without it Hugo installs the last 1.x release, and `hugo mod get -u` never crosses from 1.x to 2.x by itself: see [Coming from the earlier homepage](#coming-from-the-earlier-homepage).

### Run the example site

The repository holds the demo as a site you can run, [`exampleSite/`](https://github.com/unseen-ants/hugo-theme-neel/tree/main/exampleSite) (the demo at the link above is built from it). A `themes/neel` symlink to the repo root is committed, so no flags are needed:

```bash
git clone https://github.com/unseen-ants/hugo-theme-neel.git
cd hugo-theme-neel/exampleSite
hugo server
```

> On Windows, symlinks may not survive `git clone` without `core.symlinks=true`; if the demo can't find the theme, recreate `exampleSite/themes/neel` → repo root, or run `hugo server --themesDir ../.. --theme hugo-theme-neel` (the clone's folder must be called `hugo-theme-neel`, as `git clone` names it).

## Site configuration the theme relies on

These settings are Hugo's own, in your site config. The [example site's `hugo.toml`](https://github.com/unseen-ants/hugo-theme-neel/blob/main/exampleSite/hugo.toml) sets these and more. This is the least a site needs:

```toml
baseURL = "https://example.org/"
title = "Your Name"
# theme = "neel"            # only for a git submodule; a Hugo module imports it instead
mainSections = ["posts"]    # where your essays live: set it (below)

[markup]
  _merge = "deep"           # take the theme's markup defaults (below)

[params]
  brand  = "Your Name"      # nav brand; falls back to the site title
  author = "Your Name"      # who the site is by, for search engines and feeds
  intro  = "One line about you."             # beside the brand, on every page
  description = "One line about the site."   # fallback meta description + JSON-LD

  [params.social]
    email = "you@example.org"                 # an icon in the header
    linkedin = "https://linkedin.com/in/you"  # another
    github = "https://github.com/you"         # in the footer

[[menu.main]]
  name = "Essays"
  pageRef = "/posts"        # pageRef, not url (below)
  weight = 10
```

Every `[params]` key the theme reads, and every front-matter key, is in the [Configuration reference](#configuration-reference).

### Five settings to get right

**1. `[markup] _merge = "deep"`.** Hugo merges a theme's `params` and menus into your site, but **not** its `[markup]` settings. With this line you get the theme's markup defaults: standalone images become `<figure>` with a caption from the image title, and code blocks are highlighted in the theme's palette.

**2. `mainSections`.** Essays live in your site's main sections, Hugo's [`mainSections`](https://gohugo.io/configuration/all/#mainsections). **Set it**, even if your essays are in `content/posts/`: `mainSections = ["posts"]`, or `["blog"]`, or `["posts", "notes"]`. Left unset, Hugo picks whichever section has the most pages, so a journal or projects section that outgrows the essays takes over the homepage and the essay layout. The pages in those sections get the essay layout, a place on the homepage and the archive links.

**3. `pageRef` in menus.** The header and its phone menu list your `main` menu. An entry for the [search page](#search-pagefind) becomes a Search icon on a phone, outside the menu. Prefer `pageRef` to `url` in your menu entries (`pageRef = "/posts"`). Hugo then links each entry to its page's own URL, which stays correct when the site is served from a subpath (`baseURL = "https://example.org/blog/"`) or has a language prefix; a `url` is used as written.

**4. The `series` and `author` taxonomies.** Bylines, author pages and "In this series" come from two taxonomies. Declare them alongside `tags`:

```toml
[taxonomies]
  tag    = "tags"
  series = "series"    # front matter: series: ["Field Notes"]
  author = "authors"   # front matter: authors: ["Your Name", "A Guest"]
```

**5. RSS on the home page.** The homepage's RSS link, the footer's and each page's feed `<link rel="alternate">` need the RSS output, which Hugo gives the home page unless you change it. A site that turns it off (`[outputs] home = ["HTML"]`) loses all three.

### Every Hugo setting the theme reads

| Setting | What the theme does with it |
|---|---|
| `mainSections` | Which sections hold essays, as above. |
| `[markup]` | `_merge = "deep"` takes the theme's markup defaults, as above. |
| `[taxonomies]` | `tag` for topics; `series` and `author` for series and bylines, as above. |
| `[menu]` | The `main` menu is the header's, as above. |
| `[outputs]` | RSS on the home page, for the RSS links, as above. |
| `title` | The brand when `params.brand` is unset, every page's `<title>`, `og:site_name`, the JSON-LD publisher and the feeds' titles. |
| `baseURL` | Canonical and Open Graph URLs, feeds, JSON-LD and share images. A subpath works, as above. |
| `[pagination]` | Hugo's own: `pagerSize` sets how many essays a page of the archive, a tag, a series or an author lists (10 unless you change it). |
| `languages`, `locale` | `<html lang>` is the language's key, and the language's `direction` sets `dir`. `og:locale` and the feeds' `<language>` read the language's `locale`, which Hugo takes from the key when none is set. See [Languages](#languages). |
| `copyright` | The feeds' `<copyright>`. |
| `[services.rss]` | `limit` caps the items in each feed. |
| `[services.googleAnalytics]`, `[privacy]` | Google Analytics. See [Analytics](#analytics). |
| `[sitemap]` | The theme's `sitemap.xml` is Hugo's own with one change (`noindex` pages are left out), so `sitemap.disable` and the rest work as in Hugo. |
| `ignoreLogs` | `ignoreLogs = ['neel-i18n']` silences the warning for a language the theme has no strings for, the one theme warning with an ID. The others each name a mistake in your site and can't be silenced. See [Languages](#languages). |

To add something to every page's `<head>` (a verification tag, extra CSS), override the theme's empty `layouts/_partials/head-end.html` with a file of the same name in your site.

## The homepage

The homepage writes itself from your essays and your config, so there is nothing on it to keep up to date. From the top, on the Neel palette:

- **One line from an essay**, very large on a sky with a faint cloth grain, with the essay's title and reading time under it. It is the essay's `lead_line`, or its title without one.
- **Your newest essays** but that one, five tiles from light terracotta to dark, and a last tile that opens the archive. Point at it and it names the next essay. Publish an essay and everything moves along one.
- **Your topics**, with an RSS link and your email address written out.
- **A note** in your own words, if you write one.

**To choose the essay at the top**, set `featured: true` in it, and write the line in `lead_line`:

```yaml
featured: true
lead_line: "Priorities are whatever the hours say they are, whatever you tell yourself."
```

With several featured, the newest is used. With none, it is the newest essay that has a `lead_line`, else your newest essay.

**The note** is the `rationale` block in `content/_index.md`. Leave it out for no note:

```yaml
---
rationale:
  label: "Why these colours"
  body: "A paragraph, or a list of them."
---
```

**The sky follows the reader.** It is indigo blue by day, a paler blue from 5 to 10 in the morning on the reader's own clock, and deep indigo, over darker tiles, when their device is in dark mode. Nothing is stored, and there is nothing to set. The morning blue needs one small inline script in the page: under a Content-Security-Policy that blocks inline scripts, the sky stays its daytime blue.

The Neel homepage has no footer: its topics row carries the links instead. `latestPostsDesktop` shows fewer tiles, down to one.

### The homepage on Taj

A site whose homepage wears the [Taj palette](#two-palettes) gets a different page: a headline you write, an identity card, a list of essays with the featured ones pinned on top, your topics, and the note as a colophon that opens. The headline and the buttons come from `content/_index.md`:

```yaml
---
skin: taj
headline: 'I write about <span class="hl">quiet</span> systems.'  # HTML allowed; .hl = accent word
eyebrow: "Engineering · Leadership"
standfirst: "A sentence or two under the headline."
ctaPrimary: { text: "Browse all essays →", url: "/posts/" }
# Optional, when you have a reading guide
# ctaText: { text: "Start here", url: "/start-here/" }
rationale:  { label: "Why I write here", body: ["A paragraph.", "Another."] }  # colophon
---
```

Give it a `headline` at least: without one the page's `<h1>` is empty. When the primary button opens the archive, the Essays heading omits the duplicate archive link. A button's `url` links to that page's own URL when it names a page, so a subpath `baseURL` or a language prefix is kept.

The identity card takes its portrait and a line about you from `params.masthead`, and its links from `params.social`:

```toml
[params.masthead]
  who = "One line about you."            # Biography, hidden when unset
  # portrait = "img/you.jpg"             # a site path or URL; else the monogram
  # offClockText = "Not just work"       # OFF THE CLOCK link: your Topics page
  # offClockURL = "/about/"              # (else /tags/) unless you set one; with
                                         # neither topics nor a URL, no row
```

## Essays

Essays are the pages in your [main sections](#site-configuration-the-theme-relies-on). They get the essay layout, a place on the homepage and the archive links; every other page gets a [plainer one](#other-pages).

### Starting an essay

`hugo new posts/my-essay.md` starts from the theme's [`archetypes/posts.md`](https://github.com/unseen-ants/hugo-theme-neel/blob/main/archetypes/posts.md): the front matter an essay takes, its optional fields commented out. A typical essay's front matter:

```yaml
---
title: "Split your state by blast radius"
date: 2026-10-12
summary: "The standfirst under the title, and the excerpt in lists."
tags: ["Platform", "Terraform"]   # the first tag is the topic
featured: true                    # the homepage opens with this essay
lead_line: "Draw the boundary where the damage stops."   # and with this line of it
---
```

Hugo looks for an archetype named for the section, so for essays in another section, `blog/` say, copy that file to your site's `archetypes/blog.md`; without one, `hugo new blog/my-essay.md` gets the bare `default.md` (a title, a date and `draft`).

### Table of contents

An essay's table of contents (Hugo's `.TableOfContents`, H2–H3 unless `markup.tableOfContents` says otherwise) is a sticky sidebar on wide screens. Below 961px it folds into a closed "On this page" box above the text.

### Authors and series

Bylines, author pages and "In this series" come from the `authors` and `series` taxonomies, which [your site config](#site-configuration-the-theme-relies-on) declares alongside `tags`:

```yaml
authors: ["Your Name", "A Guest"]
series: ["Field Notes"]
```

An author page takes its bio from `content/authors/<name>/_index.md`: the body, plus optional `role`, `avatar` and `social` (`email`, `github`, `linkedin`, `website`).

### Listen

An essay gets the "Listen" player when its front matter names an audio file, and it helps to say how long the recording runs:

```yaml
listen: "narration.mp3"      # a file in the page bundle, a site path such as "/audio/narration.mp3", or a URL
listenDuration: "12:34"      # "m:ss" or "h:mm:ss", so "1:02:03" is an hour and two minutes
```

A site path is a file in `static/`, resolved under your `baseURL`. With a `listenDuration`, the Listen button reads "(13 min)", the player's total shows 12:34 from the start, and the file isn't fetched until the player opens. What happens without one is under [Listen without a duration](#listen-without-a-duration).

### Links and images in essay text

Write them as you would anywhere, and the theme makes them work wherever the site is served:

- **A link to another page** finds that page: `[x](/posts/y/)`, `[x](/posts/y)` and `[x](y.md)` all link to its own URL, with your language prefix or the subpath of your `baseURL` in front.
- **An image path that starts with `/`** resolves under your `baseURL`. A relative path that names a file in the page's bundle (`![Alt](x.png)`) is written as that file's own URL.
- **A standalone image** (alone in its paragraph) becomes a `<figure>`. Its caption is the image's title: `![Alt](/img/b.png "Caption")`.

The full rules, a Markdown caption and the one link form to avoid (`../`) are under [How links resolve](#how-links-resolve) and [How images resolve, and captions](#how-images-resolve-and-captions).

### Feeds

Feeds list essays only: the home feed (what the RSS links open) and the tag, series and author feeds leave out About, Now and your other pages. A section's feed lists its own pages, nested sections included.

## Topics and tags

An essay's **first tag is its topic**; the rest are the sub-groups under it:

```yaml
tags: ["Platform", "Developer Experience", "Adoption"]
#       ^ topic     ^ sub-groups
```

That's all there is to write. The topics are the tags some essay lists first, and a topic's page is simply its tag page (`/tags/platform/`), so it lists every essay carrying the tag. An essay that names a second topic further down its tags appears under both. The archive sidebar, the homepage, the 404 and the Topics page list the topics; each Topics card lists the sub-groups that have formed under it, the other tags on its essays, with their counts. On a phone, each topic is a row that names its first sub-groups and opens to list them all. Put a sub-group first and it becomes a topic of its own.

Tag, topic, series and author pages only count essays: a tagged or authored About page, project or section page never joins a topic, a list, a count or a sub-group.

For the Topics page itself, add `content/topics/_index.md` (a title and a description). Optionally, give a topic a page of its own, `content/tags/<tag>/_index.md`, for a display name, an order and some text. For example, `content/tags/platform/_index.md`:

```markdown
---
title: "Platform Engineering"   # required here: on its card and page
linkTitle: "Platform"           # on pills and in the sidebar
weight: 1                       # pins the order; otherwise most essays first
description: "Paved roads."     # for search engines and link previews
---

Notes on internal platforms and developer experience.   ← shown under the heading
```

Give such a page a `title`: without one Hugo leaves the tag's name blank everywhere (the build warns).

Moving from an older setup with one file per topic? See [Coming from curated topics](#coming-from-curated-topics).

## Other pages

| You want | Do this |
|---|---|
| An About, Contact or colophon page | Any page outside the main sections, such as `content/about.md`. |
| A Now page | A page with `type: now` in its front matter. |
| A search page | A page with `type: search`. See [Search](#search-pagefind). |
| A 404 | Nothing: the theme writes it. |

Any page outside the main sections (About, Contact, a colophon) gets a calm, centred layout: an optional `eyebrow`, the title, an optional `standfirst`, a "Last updated" line when the page has a date, then its text. It has no essay chrome: no tags, table of contents or previous and next links.

`type: now` gives a page the Now layout, after the nownownow.com convention: a "Right now" eyebrow, the title, an optional `standfirst`, an "Updated" stamp from the page's `lastmod` (or `date`) and the text.

The 404 needs no content file. The theme writes it, with a way home, a link to the essays and the first five topics as suggestions.

## Not just work (the journal)

An off-the-clock journal: `content/not-just-work/_index.md` renders through the theme's journal layout, a narrow sheet headed by the page title and the month of its `lastmod` (or `date`), then its entries, in order, from front matter:

```yaml
---
title: "Not just work"
lastmod: 2026-10-12        # shown as "October 2026"
entries:
  - category: Reading
    title: "Marit Okonjo-Vale"
    size: lg               # lg | md | sm; md when unset
    note: "Rereading *The Lamp-Keepers of Ostrow* on the train."   # markdown
  - category: Walking
    stats: ["42 km", "9 walks", "11 h"]
    note: "October so far."
  - category: Found
    quote: "Every system is documented by the way it fails."
    attribution: "Ludmila R. Haverford — LRH-61, 1978"
---
```

Three things to know:

- **The journal lists only its `entries:`.** Pages and sub-sections under `content/not-just-work/` are not listed in it, and a sub-section would get the journal layout too (a section's type passes down to the sections beneath it), so keep other content elsewhere.
- **Another name works.** For a section with another name, set `type: not-just-work` in its `_index.md`.
- **It is drawn for the Taj skin.** Give the section the Taj skin with a `cascade` (see [Two palettes](#two-palettes); the example site does): on Taj the sheet gets its pietra-dura frame, on Neel the entries read as a plain column. Link to it from your menu or another page (on [a Taj homepage](#the-homepage-on-taj), `params.masthead.offClockURL` points the identity card's OFF THE CLOCK link at it).

What a `note` and `stats` accept, and what happens to front matter that doesn't fit, is under [Journal notes and malformed entries](#journal-notes-and-malformed-entries).

## Callouts, code and tables

A callout is a boxed aside in one of five status hues (`info`, `tip`, `warning`, `danger` and `note`) in either palette. Write it as a GitHub-style alert in plain Markdown, or with the `callout` shortcode; both draw the same box:

```markdown
> [!WARNING] Before you apply
> Run `terraform plan` first.

{{< callout type="warning" title="Before you apply" >}}
Run `terraform plan` first.
{{< /callout >}}
```

The title is optional and takes inline Markdown; `type` defaults to `info`, and both can be given positionally (`{{< callout warning "Before you apply" >}}`). Prefer the alert: it is part of the page, where the shortcode has [limits](#callout-titles-types-and-the-shortcodes-limits). Ordinary quotations stay pull-quotes.

Every code block on an essay, a page or the Now page gets a quiet copy button in its corner (it needs JavaScript; line numbers aren't copied). Markdown tables take the theme's table style, and on a narrow screen scroll inside their own box instead of widening the page; the box takes keyboard focus, so the arrow keys scroll it too.

## Two palettes

![The "Not just work" journal in the Taj palette: a framed sheet of entries on ivory marble, with a jali texture in the side margins.](https://raw.githubusercontent.com/unseen-ants/hugo-theme-neel/main/images/taj.png)

Neel ships two locked palettes, called skins: **Neel**, a deep-indigo ground with a terracotta accent, and **Taj**, ivory marble with jade. The demo gives Taj to its [Not just work](https://unseen-ants.github.io/hugo-theme-neel/not-just-work/) section, which is what the picture shows.

The author chooses which skin a page wears: per site, per section or per page. It is not a light/dark mode, and readers get no toggle. Hugo works the skin out when it builds the page and writes it on `<body>` as `data-skin`. The page's `<meta name="theme-color">` follows it. The theme looks at the reader's system setting in one place only, the sky of [the Neel homepage](#the-homepage).

**The whole site**, in `hugo.toml`:

```toml
[params.skin]
  default = "taj"     # "neel" or "taj"
```

**One page**, in its front matter:

```yaml
skin: taj
```

**A whole section**, through Hugo's own [`cascade`](https://gohugo.io/content-management/front-matter/#cascade) in its `_index.md`. The section's page and every page under it wear the skin, and a page's own `skin:` still wins:

```yaml
# content/not-just-work/_index.md
cascade:
  params:
    skin: taj
```

or, without an `_index.md`, in your site config:

```toml
[[cascade]]
  [cascade.params]
    skin = "taj"
  [cascade.target]
    path = "{/not-just-work,/not-just-work/**}"
```

A page's skin is the first of these that applies:

1. **The page's own `skin:`**, `neel` or `taj`, in its front matter. A `cascade` supplies the same key, from a section's `_index.md` or from your site config, and a page's own `skin:` still wins over one it inherits.
2. **`params.skin.default`**, the site's default.
3. **`neel`.**

Any other value (`Taj` in capitals, a boolean, a list) is ignored, and the next step applies.

On Neel, the texture is a meenakari inlay down the right-hand margin of any page but the homepage, on screens wider than 1060px (an essay in a right-to-left language has it down the left-hand margin). On narrower screens a band of it closes the page above the footer. It never sits under text. The homepage has a strip of lattice of its own, between the sky and the tiles.

On Taj, the jali texture frames whichever layout a page uses. Narrow pages (the [journal](#not-just-work-the-journal), generic pages, the 404) keep wide jali margins either side, as the Taj design has them; wide ones (essays, the archive, topics) get a slim frame in their side margins, on screens wider than 960px (below that the motif band above the footer carries the texture, as on Neel). Either way it never sits under text.

## Search (Pagefind)

The `/search/` page uses [Pagefind](https://pagefind.app), a static, client-side search that indexes the **built** HTML, so it runs as a **post-build step** (Hugo can't produce it). Two steps:

**1. Make the page.** A `content/search.md` whose front matter says `type: search` (a `standfirst` is optional), linked from your menu:

```yaml
---
title: "Search"
type: search
standfirst: "Find an essay by keyword — titles, topics, and full text."
---
```

**2. Build the site, then index it**, in your site's folder (`exampleSite/` for the demo). The second command needs Node.js, which brings `npx`:

```bash
hugo --gc --minify
npx -y pagefind@1.5.2 --site public      # writes the index + self-hosted UI to public/pagefind/
```

1.5.2 is the version the demo is built with, by its GitHub Pages workflow ([`.github/workflows/pages.yml`](https://github.com/unseen-ants/hugo-theme-neel/blob/main/.github/workflows/pages.yml)), by [`netlify.toml`](https://github.com/unseen-ants/hugo-theme-neel/blob/main/netlify.toml) and by `npm run build:demo`, so pin it as they do.

Or use the bundled script from the repo root: `npm run build:demo`. The committed `netlify.toml` already chains Pagefind after Hugo, so a Netlify deploy builds a working index automatically. The Pagefind UI assets are served from your own `public/pagefind/` (no CDN); the search page loads them only when the index exists, so a plain `hugo server` preview degrades to just the page heading.

Only single content pages are indexed (via `data-pagefind-body` on `<main>`): list and taxonomy pages, nav, and footer are excluded to keep results article-focused. How `noindex` pages are treated is under [noindex, the sitemap and the site's search](#noindex-the-sitemap-and-the-sites-search).

## Search engines and link previews

Every page's `<head>` carries a description, a canonical URL, Open Graph and Twitter cards and, for an essay or a page, JSON-LD. You don't have to do anything for it. To steer it:

| You want | Set |
|---|---|
| A page's description | `description` in its front matter. Without one the theme uses its summary, then the start of its text, then `params.description`. |
| A page's share image | `image`, `cover` or `ogImage` in its front matter. |
| A share image for pages that name none | `params.defaultImage`. |
| Keywords | `params.keywords` for the site, `keywords` on a page; a page's tags are added. |
| A page, a section or the whole site kept out of search engines | `noindex: true` on the page, in a section's `cascade`, or `params.noindex = true`. |

The exact rules (lengths, the order of keywords, the titles of paginated lists, a share image written as a map, and what `noindex` does to the sitemap and the site's own search) are under [Details and edge cases](#details-and-edge-cases).

## Analytics

Analytics run in production builds only.

**GoatCounter** takes your site code, which counts to `mysite.goatcounter.com`:

```toml
[params.analytics]
  goatcounter = "mysite"
```

For a GoatCounter you host yourself, give its full endpoint instead, `"https://stats.example.com/count"`. The rules for an endpoint, and what GoatCounter is sent with each page view, are under [GoatCounter endpoints and what is sent](#goatcounter-endpoints-and-what-is-sent).

**Google Analytics** comes from Hugo's own setting (which also honours `[privacy]`):

```toml
[services.googleAnalytics]
  id = "G-XXXXXXX"
```

## Languages

The theme ships its labels in English only ([`i18n/en.toml`](https://github.com/unseen-ants/hugo-theme-neel/blob/main/i18n/en.toml)), and Hugo falls back to your site's default language for a string a language lacks, never to English. A site whose language has no strings of its own (`fr`, say, or a regional English such as `en-gb`) would show every label empty: "2 " for "2 min read", unnamed buttons. So the build warns, once, naming the language:

```
WARN  Neel: no theme strings for language "fr". Copy the theme's i18n/en.toml to your
site's i18n/fr.toml and translate it (for a regional English such as en-gb, a straight
copy works).
```

**To add a language**, copy `themes/neel/i18n/en.toml` to `i18n/<language>.toml` in your site (`i18n/fr.toml`, `i18n/en-gb.toml`: the key is the one in your `languages` config, or your `defaultContentLanguage`) and translate the values. Copy the whole file and keep the `{{ .Count }}` in `essayCount`, `tableNumber`, `pageNumber` and `topicAll`, the `{{ .Title }}` in `nextEssay`, and the `{{ .A }}`, `{{ .B }}` and `{{ .Count }}` in `topicSubsTwo` and `topicSubsMore`. For `en-gb` and the like a straight copy is all it takes.

**Dates follow your locale.** The dates readers see (an essay's byline, the homepage, the archive, "Last updated", the Now page, the journal's month) are written the way your language's locale writes them, with its own month names: `locale = "en-gb"` gives "31 March 2026" and "31 Mar", a German site "31. März 2026". The archive's short month labels are as long as they need to be to stay distinct, so a French site reads "juin" and "juil", not "jui" twice. With no `locale` set, an `en` site reads "March 31, 2026", as before. The machine-readable dates (`datetime=`, structured data, the feeds, the sitemap) are unchanged.

**To change one English label**, add that one key to your site's `i18n/en.toml`: a site's own file wins over the theme's.

**To silence the warning** (a site that overrides every template that reads the labels, say), name its ID, bare, in your site config:

```toml
ignoreLogs = ['neel-i18n']
```

That is the one theme warning with an ID, so the one `ignoreLogs` can silence. Each of the others names a mistake in your site's content or settings, and stays.

## Fonts

Yrsa (headings), Anek Latin (body), JetBrains Mono (code and small labels) and Eczar (the Neel homepage's one large line) are **self-hosted** (latin subset) under `assets/fonts/` and bundled through Hugo's asset pipeline, so the site makes no external requests. They are licensed under the SIL Open Font License 1.1 (see [`assets/fonts/OFL-NOTICE.txt`](https://github.com/unseen-ants/hugo-theme-neel/blob/main/assets/fonts/OFL-NOTICE.txt)).

## For AI agents

This section is for a coding agent setting up or editing a site that uses Neel. It restates the rules above tersely and adds nothing new. A person can skip it.

**Sources of truth, in order:** the [Configuration reference](#configuration-reference) for every key; [Details and edge cases](#details-and-edge-cases) for exact behaviour; the [example site](https://github.com/unseen-ants/hugo-theme-neel/tree/main/exampleSite) for a complete working site.

**Rules:**

- The theme is configured only through the site's `hugo.toml` and through front matter. It reads no key that is not in the Configuration reference: do not invent one.
- Never edit files under `themes/neel/`. To change a template, put a file of the same path in the site's `layouts/`. The one hook the theme provides is `layouts/_partials/head-end.html`, for extra `<head>` content.
- Hugo must be 0.162.1 or newer. The standard build is enough.
- The site config must have: `mainSections`, `[markup] _merge = "deep"`, the `tag`, `series` and `author` taxonomies, and a `main` menu whose entries use `pageRef`. Leave the home page's RSS output on.
- A skin is `neel` or `taj`, lower case. Any other value is ignored.
- An essay's topic is its first tag. There are no topic files to write: do not create `content/topics/<topic>.md`.
- A new essay from the archetype has `draft: true`. Set it to `false` to publish, or build with `-D` to preview.
- A site whose language key is not `en` (`fr`, or a regional English such as `en-gb`) needs its own `i18n/<language>.toml`, copied from the theme's `i18n/en.toml`.
- In essay text, link to a page as `[x](y.md)` or `[x](/posts/y/)`, not `[x](../y/)`.

**Where content goes:**

| Path | What it is |
|---|---|
| `content/_index.md` | Optional on Neel: the homepage's note (`rationale`). On Taj the homepage needs a `headline` here. |
| `content/<main section>/*.md` | Essays. The section's own page (`/posts/`) is the archive. |
| `content/tags/<tag>/_index.md` | Optional: a topic's display name, order and text. Needs a `title`. |
| `content/topics/_index.md` | The Topics page. |
| `content/authors/<name>/_index.md` | Optional: an author's bio, `role`, `avatar` and `social`. |
| `content/not-just-work/_index.md` | The journal; its entries are front matter. Nothing else goes in this section. |
| A page with `type: now` | The Now page. |
| A page with `type: search` | The search page. Needs the Pagefind step. |
| Any other page outside the main sections | A generic page (About, Contact). |

**To build and check:**

```bash
hugo --gc --minify --panicOnWarning      # the theme's warnings each name a mistake; this makes them fail the build
npx -y pagefind@1.5.2 --site public      # only for a site with a search page
```

A build warning from the theme says what is wrong, and most name the file. Fix the content or the setting; only the `neel-i18n` warning can be silenced.

## Configuration reference

This lists every key the theme's templates read. It was made by searching `layouts/` for every way a template reads a parameter (`site.Params`, `.Params` and the rest), and [`tests/readme.spec.js`](https://github.com/unseen-ants/hugo-theme-neel/blob/main/tests/readme.spec.js) fails when a template reads a key that isn't here.

**Where** says where a key goes:

- `[params]` is the `[params]` table of your site config (`hugo.toml`).
- Anything else is front matter, and names the kind of page it goes on: `any page`; the `home page` (`content/_index.md`); an `essay` (a page in a [main section](#site-configuration-the-theme-relies-on)); a `generic page` (any other page: About, Contact, a colophon); the `Now page` and the `search page` (`type: now` and `type: search`); an `author page` (`content/authors/<name>/_index.md`); a `tag page` (`content/tags/<tag>/_index.md`); and the `journal` (the [journal](#not-just-work-the-journal)'s `_index.md`).

A dotted key sits inside a map: `masthead.who` is `who` under `[params.masthead]`, and `ctaPrimary.url` is `url` under `ctaPrimary:` in front matter. `[]` marks the items of a list: `entries[].title` is the `title` of each entry. Hugo reads parameter names without regard to case, so `listenDuration` and `listenduration` are one key.

Where a key takes an image or an audio file, it takes a URL (anything with a scheme, or `//host`), used as written, or a site path such as `/audio/narration.mp3` (a file in `static/`, resolved under your `baseURL` with or without its leading slash, so a subpath is kept). `listen` and a page's share image (`image`, `cover` or `ogImage`, else `defaultImage`) also take a file in the page's bundle. An avatar, the portrait, the favicon and `appleTouchIcon` take a site path or a URL, but not a page-bundle file.

### Site identity

| Key | Where | Type | Default | What it does |
|---|---|---|---|---|
| `author` | `[params]` | string or map | the site `title` | Who the site is by: the name on the Taj homepage's identity card, whose monogram is its first letter where there is no portrait. Also the `<meta name="author">` and JSON-LD author of a page that names none of its own. A map, Hugo's own convention, takes a `name` (used as above, or the site `title` without one) and an `email`: the feeds then write "email (name)" in the channel's `managingEditor` and `webMaster` and in each item's `<author>`. |
| `tagline` | `[params]` | string | none | One line after the site title in the homepage's `<title>`, "Your Name — tagline". The Neel homepage also opens with it while the site has no essays. |
| `description` | `[params]` | string | none | One line about the site: the last fallback for a page's meta description and cards, and the homepage's JSON-LD description. |

### Navigation, footer and social links

| Key | Where | Type | Default | What it does |
|---|---|---|---|---|
| `brand` | `[params]` | string | the site `title` | The name in the header and in the footer's "© year · name" line. |
| `intro` | `[params]` | string | none | One line about you or the site, beside the brand in the header of every page; under the header where the bar has no room for it, a phone included. About 60 characters fit one line. Hidden when unset. |
| `social.email` | `[params]` | string | none | An email address: an icon in the header (not on a phone), written out in the Neel homepage's topics row, and in the masthead's FIND ME row on Taj. |
| `social.github` | `[params]` | URL | none | A profile link in the footer, and in the masthead on Taj, opening in a new tab. |
| `social.linkedin` | `[params]` | URL | none | The same, and an icon in the header. The footer lists LinkedIn, then GitHub, then RSS. |

### The masthead

The identity card on [a Taj homepage](#the-homepage-on-taj); a Neel homepage has none. It sits beside the headline on a wide screen, below the essays on a tablet or a phone. Its name is `author` (see [Site identity](#site-identity)), and its FIND ME row lists `social.email`, `social.github` and `social.linkedin` (see [Navigation, footer and social links](#navigation-footer-and-social-links)); with none of them set, there is no FIND ME row.

| Key | Where | Type | Default | What it does |
|---|---|---|---|---|
| `masthead.who` | `[params]` | string | none | A short biography under your name. Hidden when unset. |
| `masthead.portrait` | `[params]` | path or URL | the monogram | The portrait: a site path or a URL, not a page-bundle file. Without one the card shows a monogram, the first letter of `author`. |
| `masthead.offClockText` | `[params]` | string | "Off the clock" | The text of the OFF THE CLOCK row's link. |
| `masthead.offClockURL` | `[params]` | page path or URL | your Topics page, else `/tags/` | Where that link goes. With no topics and no URL set, there is no row. |

### Skins

| Key | Where | Type | Default | What it does |
|---|---|---|---|---|
| `skin.default` | `[params]` | `neel` or `taj` | `neel` | The skin of every page that doesn't set its own. |
| `skin` | `any page` | `neel` or `taj` | `skin.default` | The page's skin; a `cascade` can set it too. Any other value is ignored. See [Two palettes](#two-palettes). |

### Homepage keys

The headline and the buttons are read [on Taj](#the-homepage-on-taj) only; the rest on both palettes.

| Key | Where | Type | Default | What it does |
|---|---|---|---|---|
| `headline` | `home page` | string (HTML) | none | Taj: the hero's `<h1>`. HTML is allowed, and `<span class="hl">` sets a word in the accent colour. Without a headline the `<h1>` is empty. |
| `ctaPrimary.text`, `ctaPrimary.url` | `home page` | strings | none | Taj: the hero's filled button: its label, and where it goes (a page path or a URL; with none it links home). Not drawn when `ctaPrimary` is unset. |
| `ctaText.text`, `ctaText.url` | `home page` | strings | none | Taj: the text link beside it. Not drawn when `ctaText` is unset. |
| `rationale.label` | `home page` | string | "Colophon" | The heading of the note at the foot of the page; on Taj, the colophon's summary line. |
| `rationale.body` | `home page` | list of strings, or a string | none | The note's paragraphs; a string is one paragraph. Drawn only when this is set. On Taj it is a colophon, a `<details>` box. |
| `featured` | `essay` | boolean | `false` | The homepage opens with this essay; the newest, where several are featured. On Taj, pins the essay to the top of the list. |
| `lead_line` | `essay` | string | the essay's `title` | Neel: the line the homepage sets very large when it opens with this essay. One sentence of up to about 90 characters looks best. With no essay featured, the newest one with a `lead_line` is used. |
| `featuredPostsCount` | `[params]` | number | `1` | `0` ignores `featured` on either palette. Any other number is how many a Taj homepage pins. |
| `latestPostsDesktop` | `[params]` | number | `5` | Neel: how many tiles, from one to five. Taj: how many essays the homepage lists in all, pinned ones included. `0`, or leaving it unset, lists five: `0` is not "none". When `featuredPostsCount` pins more essays than this, all the pinned ones still show: `featuredPostsCount = 3` with `latestPostsDesktop = 2` lists three. The phone list shows the same ones. |

### Page heads

| Key | Where | Type | Default | What it does |
|---|---|---|---|---|
| `eyebrow` | `home page`, `generic page` | string | none | The small line above a generic page's title, or above a Taj homepage's headline. |
| `standfirst` | `home page`, `generic page`, `Now page`, `search page` | string | none | The sentence or two under the title, or under a Taj homepage's headline. An essay's standfirst is its `summary`. |

### Essay keys

| Key | Where | Type | Default | What it does |
|---|---|---|---|---|
| `summary` | `essay` | string | none | The standfirst under the essay's title, and its excerpt in lists and feeds. Without it the essay has no standfirst, and lists use Hugo's own summary of its text. |
| `tags` | `essay` | list of strings | none | The first tag is the essay's topic; the rest are sub-groups under it. See [Topics and tags](#topics-and-tags). |
| `authors` | `essay` | list of strings | none | The byline. With the `authors` taxonomy declared, each name links to its author page. See [Authors and series](#authors-and-series). |
| `series` | `essay` | list of strings | none | The series the essay belongs to. Needs the `series` taxonomy; an "In this series" block shows when the series holds more than one essay. |

### Listen keys

| Key | Where | Type | Default | What it does |
|---|---|---|---|---|
| `listen` | `essay` | path or URL | none | An audio file: the essay gets a Listen button and player. A value that isn't a string is a build warning naming the file. See [Listen](#listen). |
| `listenDuration` | `essay` | string | none | The recording's length, `"m:ss"` or `"h:mm:ss"`. The button then reads "(13 min)" from the start, and the file isn't fetched until the player opens. Any other value is a build warning. |

### Author page keys

| Key | Where | Type | Default | What it does |
|---|---|---|---|---|
| `avatar` | `author page` | path or URL | a monogram | The author's portrait on their page and their card. |
| `role` | `author page` | string | none | A line under the name, and on their card on `/authors/`. |
| `social.email`, `social.github`, `social.linkedin`, `social.website` | `author page` | strings | none | Links under the bio: `email` is a `mailto:` link, the rest open in a new tab. |

### Journal keys

| Key | Where | Type | Default | What it does |
|---|---|---|---|---|
| `entries` | `journal` | list of maps | none | The journal's entries, in order. A value that isn't a list shows none, and an item that isn't a map is skipped, each with a build warning. See [Not just work](#not-just-work-the-journal). |
| `entries[].category` | `journal` | string | none | The mono label in the left column. |
| `entries[].title` | `journal` | string | none | The entry's heading. |
| `entries[].size` | `journal` | `lg`, `md` or `sm` | `md` | How large the heading is set. |
| `entries[].stats` | `journal` | list of strings | none | A row of figures. One figure may be a plain string. |
| `entries[].quote` | `journal` | string | none | A quotation. |
| `entries[].attribution` | `journal` | string | none | Whose it is, under the quotation. |
| `entries[].note` | `journal` | string (markdown) | none | The entry's text. |

### SEO and link previews

| Key | Where | Type | Default | What it does |
|---|---|---|---|---|
| `keywords` | `[params]`, `any page` | string or list | none | `<meta name="keywords">`: the site's, then the page's, then its tags. A string is comma-separated, and each keyword is listed once, whatever its case. |
| `noindex` | `[params]`, `any page` | boolean | `false` | Tells search engines to stay away and leaves the page out of `sitemap.xml`. `params.noindex` does it for the whole site; a section's `cascade` can set it for a section. A page that sets it, or gets it from a `cascade`, is also left out of the site's own [search](#search-pagefind); a site-wide `params.noindex` is not, so a staging site keeps its search. |
| `image`, `cover`, `ogImage` | `any page` | path or URL, or a map with an `image` key | `defaultImage` | The page's share image, on its Open Graph and Twitter cards and in the JSON-LD `Article` of every regular page, not only an essay's, as an absolute URL. The first of the three that names one. |
| `defaultImage` | `[params]` | path or URL | none | The share image of a page that names none. |
| `author` | `any page` | string or map | `params.author` | The page's `<meta name="author">` and JSON-LD author, when it has no `authors` of its own: the string, or the map's `name`. The byline doesn't change. |
| `favicon` | `[params]` | path or URL | `favicon.svg` | The icon, `<link rel="icon">`. The default is the theme's own. |
| `appleTouchIcon` | `[params]` | path or URL | none | `<link rel="apple-touch-icon">`. |
| `social.twitter` | `[params]` | string | none | The Twitter card's `twitter:site`, such as `@name`. Nothing on the page shows it. |

### Analytics keys

| Key | Where | Type | Default | What it does |
|---|---|---|---|---|
| `analytics.goatcounter` | `[params]` | string | none | GoatCounter, in production builds only: your site code, or the full endpoint of an install of your own. See [Analytics](#analytics). |

### Hugo's own front matter

Fields of Hugo's own that the theme gives a meaning to. Hugo documents them; this is what the theme does with them.

| Field | Where | What the theme does with it |
|---|---|---|
| `title` | `any page` | The page's heading and its `<title>`. A tag page needs one: without it Hugo leaves the tag's name blank (the build warns). |
| `linkTitle` | `tag page` | The short name on pills and in the sidebar, where `title` is the long one on the topic's card and page. |
| `description` | `any page` | The page's own description, the first source of its meta description and cards. On an archive or the Topics page it is also set under the heading. |
| `date` | `essay` | Shown on the essay, and orders the lists and the previous and next links. |
| `lastmod` | `generic page`, `Now page`, `journal` | The "Last updated" line, the Now page's stamp and the journal's month. Hugo falls back to `date`. |
| `weight` | `tag page` | Pins the order of topics: pinned first, then the most essays. |
| `type` | `any page` | `now` and `search` choose those layouts, and `not-just-work` the journal's. |
| `cascade` | `any page` | Hugo's own: a section gives its pages a `skin` or `noindex`. |

## Details and edge cases

The exact behaviour behind the guides above, for when something doesn't come out as you expected.

### Listen without a duration

Leave `listenDuration` out and the browser reads the length from the file as the page loads (`preload="metadata"`): the button reads just "Listen", and the "(N min)" and the total fill in once the file answers. Any value that isn't `"m:ss"` or `"h:mm:ss"` is a build warning naming the file, and that page is built as if it had no `listenDuration`.

### How images resolve, and captions

In essay text, an image path that starts with `/` resolves under your `baseURL`. A relative path (`![Alt](x.png)`, `./x.png`, `img/x.png?v=2`) that names a file in the page's bundle is written as that file's own URL, so the image shows on every page that shows it. As written it would be read from the page's address, which is not where the file is: Hugo publishes a bundle's file once for the languages that share it (a translation written as `index.fr.md` beside `index.md`), so a translated page, `/fr/posts/b/`, has no copy beside it, and with `uglyURLs` the page is `/posts/b.html` and the file `/posts/b/x.png`. A relative path that names no file of the bundle stays as written, and so does a URL (`https:`, `//host`).

A standalone image (alone in its paragraph) becomes a `<figure>`. Its caption is the image's title, `![Alt](/img/b.png "Caption")`, or an `imageCaption` attribute on the line after the image, which is read as Markdown:

```markdown
![Alt](/img/b.png)
{imageCaption="Caption with *emphasis*"}
```

The attribute needs Hugo's attribute parser turned on for blocks. The theme's markup defaults leave it off, so your site adds it:

```toml
[markup.goldmark.parser.attribute]
  block = true
```

When an image has both, the attribute is the caption and the title stays the image's tooltip. The theme writes an image's `src`, `alt`, `title`, `loading` and `decoding`, and no other attribute: `{.wide}` and `{width=300}` are dropped.

### How links resolve

A link in essay text finds its page, with your language prefix or the subpath of your `baseURL` in front:

| You write | What happens |
|---|---|
| `[x](/posts/y/)`, `[x](/posts/y)`, `[x](y.md)` | Links to that page's own URL. |
| A file in the page's bundle | Links to the file's own URL. |
| `[x](../y/)` | Stays as written, and is probably wrong (below). |
| Any other link that starts with `/`, such as `[x](/files/x.pdf)` or `[x](/search/?q=tag:go)` | Gains the subpath of your `baseURL`, unless it has it already (`/blog/files/x.pdf`, as Hugo's `relref` writes a page's path). A colon in the path makes no difference. |
| A link with a scheme (`https:`, `mailto:`), a `//host` link, an `#anchor` | Stays as written. |
| A link nothing answers to | Stays as written. |

None of them warns.

A `../` is read from the folder the page's file is in, as Hugo reads it: for `content/posts/x.md` that is `posts/`, so `[x](../y/)` looks for `content/y`, not for a sibling essay. Nothing answers to it, and it stays as written (with `uglyURLs` it then points one level too high): write `y.md` or `/posts/y/`.

A link that already was a page's URL, or an external one, comes out as Hugo's own renderer would write it without the theme: for ordinary links, and for the contrived ones the tests compare (the known exceptions, both contrived — a `%` and a hex digit followed by a character that needs encoding, such as `é`, and invalid UTF-8 — are in the hook's header, [`layouts/_markup/render-link.html`](https://github.com/unseen-ants/hugo-theme-neel/blob/main/layouts/_markup/render-link.html)).

### Callout titles, types and the shortcode's limits

GitHub's `[!IMPORTANT]` and `[!CAUTION]` work too (as `note` and `danger`), and any other word (an Obsidian `[!quote]`, say) draws a neutral callout labelled with that word. With `markup.goldmark.parser.attribute.block` on, an alert keeps its `{#id .class}`. An alert's title is its first line: formatting that runs on into the next line is shown as plain text, with a build warning.

The shortcode renders its content as a document of its own, so footnotes (a build warning), heading anchors and table names restart inside it, and a shortcode nested in it loses its HTML unless your site sets `markup.goldmark.renderer.unsafe = true`. An alert is part of the page and has none of these limits, so use one for such content.

### Journal notes and malformed entries

A `note` is markdown: inline emphasis and links, or blocks such as several paragraphs (a YAML `|` block) or a list. One catch: a note that begins with a number and a full stop is read as a numbered list (`"1984. was a good year"` starts a list at 1984), so write `1984\.` to keep it plain. (Inside double quotes YAML wants that backslash doubled, `"1984\\. was a good year"`; single quotes and `|` blocks take it as written.)

`stats` takes a list, or a single string for one figure.

Front matter that doesn't fit warns, naming the file, rather than failing the build: an `entries:` item that isn't a map (a bare string) is skipped, and an `entries:` that isn't a list (a string, a map) shows no entries.

### Descriptions, keywords and paginated lists

The description is the page's own `description`, else its summary, else the start of its text, else `params.description`: plain text, its whitespace made plain, cut at 160 characters (200 on the cards).

The `keywords` tag is the site's `params.keywords`, the page's own `keywords` and its tags, in that order; each of the first two is a string (comma-separated) or a list, and every entry is trimmed and listed once, whatever its letter case.

The pages of a paginated list (`/posts/page/2/`) are their own canonical URL, and say which page they are in their title: "Essays · Page 2 — Your Site" in the `<title>`, "Essays · Page 2" on the cards (Open Graph and Twitter). Page 1 is the list's title as before, and the description is the list's own on every page. The words are the theme's `pageNumber` string (see [Languages](#languages)).

### Share images

The share image (`image`, `cover` or `ogImage`, else `params.defaultImage`) is on the cards and in the JSON-LD of every regular page, an essay or not, as an absolute URL.

`image`, `cover` and `ogImage` may each be a map with an `image` key instead, as PaperMod writes a cover: `cover: {image: "hero.jpg", alt: "A cover"}`. The image is used and the rest of the map is ignored. A map with no image names none. Anything else that isn't a path or a URL (a number, a list) is a build warning naming the file.

### noindex, the sitemap and the site's search

`noindex: true` in a page's front matter, in a section's `cascade`, or `params.noindex = true` for the whole site, tells search engines to stay away and leaves the page out of `sitemap.xml`. The theme's own `layouts/sitemap.xml` is Hugo's template with that one change, so `sitemap.disable` and the rest work as they do in Hugo.

A page that sets `noindex` itself, or gets it from a `cascade`, is also left out of the site's own [search](#search-pagefind): it has no `data-pagefind-body`. A site-wide `params.noindex` is not, and leaves the search as it was: a staging site keeps its search.

Pagefind indexes every page when none carries the attribute, so a site whose pages are all `noindex` one by one, by a `cascade` at its root say, loses its article-only search: set `params.noindex` for that.

### GoatCounter endpoints and what is sent

For a GoatCounter you host yourself, `params.analytics.goatcounter` takes its full endpoint, `"https://stats.example.com/count"`. The endpoint is used as written and the script is loaded from the same host's `/count.js`. Only `http` and `https` URLs with a host are taken: any other value with a `/` in it is a build warning, and GoatCounter is left out. An `http://` endpoint is taken too, with a build warning of its own: the script and every count go over plain HTTP, and a page served over https blocks both as mixed content. Use `https://`.

With each page view, GoatCounter's `count.js` sends the page's path, the referrer, the page title, whether the hit is an event, the screen's width, a bot flag and the page's query string (`location.search`). It sets no cookie. Like any request, it also reaches your GoatCounter with the visitor's IP address and user agent.

### Coming from curated topics

An older setup kept one file per topic, `content/topics/<topic>.md`, with `subtags:`. To move from it: delete those files but keep `content/topics/_index.md`, move each topic's title and text to `content/tags/<tag>/_index.md`, and make sure each essay lists its topic's tag first. Left in place, the old files are ordinary pages, and with `mainSections` unset Hugo might even pick them as your essays.

### Coming from the earlier homepage

Before version 2, the Neel homepage had a hero, an identity card and a list, as [a Taj homepage](#the-homepage-on-taj) still does. When you move from 1.x to 2.x:

- If the theme is a Hugo module, change the import path in `hugo.toml` to `github.com/unseen-ants/hugo-theme-neel/v2`, then run `hugo mod get -u` and `hugo mod tidy`. Until you do, your site stays on 1.x. A git submodule moves to 2.x the next time you run `git submodule update --remote`.
- Add `params.intro`. The header shows it on every page, where the identity card used to introduce you.
- Give your `featured` essay a `lead_line`. The homepage opens with it instead of `headline`.
- `headline`, `eyebrow`, `standfirst`, `ctaPrimary` and `ctaText` in `content/_index.md`, and `[params.masthead]`, are read on Taj only. On Neel you can delete them, or leave them.
- The header has no Subscribe link. The RSS links are in the homepage's topics row and in the footer of every other page.
- A site with its own `i18n/<language>.toml` needs the new labels: `leadFrom`, `allEssaysArrow`, `nextEssay`, `essaysOn`, `topicSubsTwo`, `topicSubsMore` and `topicAll`. Copy them from the theme's `i18n/en.toml` and translate them; nothing warns when only some labels are missing. `subscribe` is no longer read.
- If your site has its own copies of the theme's templates, compare them with the new ones: `home.html`, `baseof.html`, and in `_partials/` `nav.html`, `head.html`, `css.html` and `date.html`, and `topics/list.html` all changed. A 1.x copy of `date.html` stops the build with `no date style "shortMonthYear"`, and a 1.x copy of `topics/list.html` leaves the Topics page empty on a phone.
- Every page's fonts changed: Yrsa and Anek Latin replace Fraunces and Inter Tight, whose files are no longer in the theme. If your own CSS names either font, use `var(--font-display)` and `var(--font-body)` instead. Headings are set about 15% larger, and the running text of essays and pages is 18px, up from 17px, as the new letters are small for their size.

## Development

The tests are Playwright specs that drive the example site. [`tests/README.md`](https://github.com/unseen-ants/hugo-theme-neel/blob/main/tests/README.md) has the commands and what each spec covers. CI ([`.github/workflows/ci.yml`](https://github.com/unseen-ants/hugo-theme-neel/blob/main/.github/workflows/ci.yml)) runs them on the oldest Hugo the theme supports, on the one the demo builds with, and on the newest there is. [`tests/readme.spec.js`](https://github.com/unseen-ants/hugo-theme-neel/blob/main/tests/readme.spec.js) keeps the [Configuration reference](#configuration-reference) and the links in this file honest.

## Licence

MIT (theme code), in [`LICENSE`](https://github.com/unseen-ants/hugo-theme-neel/blob/main/LICENSE). The bundled fonts in `assets/fonts/` (Yrsa, Anek Latin, Eczar, JetBrains Mono) are licensed separately, under the SIL Open Font License 1.1: see [`assets/fonts/OFL-NOTICE.txt`](https://github.com/unseen-ants/hugo-theme-neel/blob/main/assets/fonts/OFL-NOTICE.txt).
