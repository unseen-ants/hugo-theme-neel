---
title: "Colophon"
eyebrow: "Colophon"
standfirst: "How this site is built — and a demonstration of the per-page Taj palette override."
description: "How this site is built, and a demonstration of the per-page Taj palette override."
date: 2026-04-02
lastmod: 2026-04-02
skin: taj
---

This page sets `skin: taj` in its front matter, so it renders in the ivory-and-jade
**Taj** palette while every other page stays on the deep-indigo **Neel** ground:

```yaml
---
title: "Colophon"
skin: taj
---
```

The skin is resolved server-side and independent of which layout renders — a generic
page wears whichever palette it's assigned, no essay chrome required.

## Built with

Hugo, self-hosted fonts (Yrsa, Anek Latin, Eczar, JetBrains Mono), and a hand-written
CSS design system. No client-side frameworks, no web fonts from a CDN, no trackers by
default.

## Callouts

A callout is a GitHub-style alert in plain Markdown, or the `callout` shortcode. Both draw
the same box, here in this page's Taj palette:

```markdown
> [!NOTE]
> Five types: info, tip, warning, danger and note.

{{</* callout type="tip" title="Either syntax" */>}}
The same box, from the shortcode.
{{</* /callout */>}}
```

> [!NOTE]
> Five types — info, tip, warning, danger and note — keep their status hues on either skin.

{{< callout type="tip" title="Either syntax" >}}
The same box, from the shortcode.
{{< /callout >}}
