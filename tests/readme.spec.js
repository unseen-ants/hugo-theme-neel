const { test, expect } = require('@playwright/test');
const fs = require('fs');
const path = require('path');

// The README's "Configuration reference" against the templates. The reference promises to list every site
// parameter (`site.Params`) and every page front-matter key (`.Params`) that a layout reads; this spec makes
// that true by searching layouts/ the way a person would grep it, and failing on a key the README lacks (or a
// row that names a key nothing reads). It also holds the README to the rules of the Hugo themes site, which
// shows it on a page of its own: every link and image is absolute, and each one that points into this
// repository names a file that is there. And it checks the facts a release changes: the Hugo the README
// requires is theme.toml's minimum, the module path it imports is go.mod's, and the Pagefind it pins is the version
// the demo's builds pin.
// No browser, no Hugo: it only reads files.
//
// HOW THE KEYS ARE FOUND (code only: Go template comments are cut out first, as they quote examples).
// Each is read where a template writes `Params`, and a `site.` or `.Site.` in front of it means the site's;
// any other `Params` is the page's:
//   · a path          site.Params.brand   .Site.Params.noindex   $ctx.Params.author   "Params.featured" (a `where`)
//   · a literal key   isset site.Params "featuredpostscount"   index .Params "x"   (Hugo lower-cases keys, so the
//                     spec compares them lower-cased)
//   · an alias        {{ $m := site.Params.masthead }}  then  $m.who   {{ $p := .Params }}  then  $p.headline
//   · a taxonomy      .GetTerms "tags"   (the front-matter key is the taxonomy's plural)
//   · a Param call    .Param "x"   site.Param "x"
//   · a partial that is handed a map and the keys to read from it:
//                     partial "social-links.html" (dict "social" site.Params.social "keys" (slice "email" ...))
// A key that is only a table of others (`masthead`, `social`) is a container and needs no row of its own.
//
// WHAT IT CANNOT FOLLOW is listed in DYNAMIC below, each with how the template reads it: a key read through a
// loop, or from inside a map that a `with` or `range` has made the dot. Each entry is checked against the
// template, so an entry that has gone stale fails, and a template that reads `Params` in a way the scanner
// can't resolve fails until it has an entry. The one thing it cannot see is a NEW key read from inside such a
// map (`.ctaPrimary.icon`): a person adding one adds its row to the README and to DYNAMIC.
// Shortcode arguments (`.Get "type"`) are not Params, and the README's "Callouts, code and tables" covers them.

const ROOT = path.resolve(__dirname, '..');
const LAYOUTS = path.join(ROOT, 'layouts');
const REPO = 'unseen-ants/hugo-theme-neel';
const OWN_FIELDS = "Hugo's own front matter"; // the reference's one group of fields that are not Params

/** Reads that the scanner can't resolve to a key by itself. `file` is relative to layouts/. With a `parent`, the
 *  keys are inside that map (an `item` map is one of a list: `entries[].title`), and the parent is read in the
 *  same file; without one, the file reads `Params` through a loop and the keys are what the loop names. */
const DYNAMIC = [
  {
    file: '_partials/share-image.html', scope: 'page', keys: ['image', 'cover', 'ogImage'],
    how: '`range $name := slice "image" "cover" "ogImage"`, then `index $page.Params (lower $name)`',
  },
  {
    file: '_partials/home/hero.html', scope: 'page', parent: 'ctaPrimary', keys: ['text', 'url'],
    how: '`with $p.ctaPrimary`, then `.url` and `.text` on the map',
  },
  {
    file: '_partials/home/hero.html', scope: 'page', parent: 'ctaText', keys: ['text', 'url'],
    how: '`with $p.ctaText`, then `.url` and `.text` on the map',
  },
  {
    file: '_partials/home/rationale.html', scope: 'page', parent: 'rationale', keys: ['label', 'body'],
    how: '`with .Params.rationale`, then `.body` and `.label` on the map',
  },
  {
    file: 'not-just-work/list.html', scope: 'page', parent: 'entries', item: true,
    keys: ['category', 'title', 'size', 'stats', 'quote', 'note', 'attribution'],
    how: '`range $e := $entries`, then `$e.category` and the rest on each item',
  },
];

// ── The templates ───────────────────────────────────────────────────────────────────────────────

// The code of a template: its Go template comments (written between a slash-star and a star-slash, inside the braces) removed.
const stripComments = (text) => text.replace(/\{\{-?\s*\/\*[\s\S]*?\*\/\s*-?\}\}/g, ' ');

/** Every template under layouts/ as [path relative to it, its code], sorted. */
function templates() {
  return fs.readdirSync(LAYOUTS, { recursive: true })
    .filter((f) => /\.(html|xml)$/.test(f))
    .map((f) => f.split(path.sep).join('/'))
    .sort()
    .map((f) => [f, stripComments(fs.readFileSync(path.join(LAYOUTS, f), 'utf8'))]);
}

/** The scope a `Params` belongs to, from what is written in front of it: `site.`, `.Site.`, `$.Site.` are the site's. */
const scopeOf = (prefix) => (/(?:^|[^\w])(?:site|Site)\.$/.test(prefix) ? 'site' : 'page');

/**
 * Every key the templates read, resolved by the patterns above.
 * Returns { found: Map('site:key' → { scope, key, files }), unresolved: [{ file, text }] }, the key lower-cased in the Map's.
 */
function readKeys() {
  const found = new Map();
  const unresolved = [];
  const add = (scope, key, file) => {
    const id = `${scope}:${key.toLowerCase()}`;
    if (!found.has(id)) found.set(id, { scope, key, files: new Set() });
    // show the key as the templates write it in a path (`featuredPostsCount`), not as a literal Hugo has lower-cased
    if (found.get(id).key === key.toLowerCase()) found.get(id).key = key;
    found.get(id).files.add(file);
  };

  for (const [file, code] of templates()) {
    // aliases: `$m := site.Params.masthead | default dict`, `$p := .Params`
    const aliases = [];
    const assignedAt = new Set(); // where each alias's `Params` is, so the scan below doesn't take it for a loose one
    for (const m of code.matchAll(/\$(\w+)\s*:?=\s*(\S*?)Params((?:\.\w+)*)(?![\w.])/g)) {
      aliases.push({ name: m[1], scope: scopeOf(m[2]), prefix: m[3].replace(/^\./, '') });
      assignedAt.add(m.index + m[0].indexOf('Params'));
    }
    for (const { name, scope, prefix } of aliases) {
      // an alias of a value (`$brand := site.Params.brand`) is read whole and is no one's container; one of a map is read as `$m.who`
      // (and one of the whole `.Params` is always a map)
      const reads = [...code.matchAll(new RegExp(`\\$${name}\\.(\\w+)`, 'g'))];
      if (!reads.length && prefix) continue;
      // `$m.who` is `masthead.who`; the map handed on whole as well (`partial "x" $m`) reads keys no one can see from here
      for (const m of reads) add(scope, prefix ? `${prefix}.${m[1]}` : m[1], file);
      for (const m of code.matchAll(new RegExp(`\\$${name}(?![\\w.])(?!\\s*:?=)`, 'g'))) {
        unresolved.push({ file, text: code.slice(Math.max(0, m.index - 30), m.index + 30).replace(/\s+/g, ' ') });
      }
    }

    // every other `Params`: a path (`.Params.a.b`), a literal key (`Params "a"`), or something the scanner can't follow
    for (const m of code.matchAll(/(?:((?:\bsite|\.Site)\.))?(?<![A-Za-z0-9_])Params(?![A-Za-z0-9_])(?:\.([A-Za-z_]\w*(?:\.[A-Za-z_]\w*)*)|\s+"([\w.]+)")?/g)) {
      const at = m.index + (m[1] ? m[1].length : 0);
      if (assignedAt.has(at)) {
        if (m[2]) add(scopeOf(m[1] || ''), m[2], file); // `$m := site.Params.masthead`: the container itself is a key too
        continue;
      }
      const key = m[2] || m[3];
      if (key) add(scopeOf(m[1] || ''), key, file);
      else unresolved.push({ file, text: code.slice(Math.max(0, m.index - 30), m.index + 40).replace(/\s+/g, ' ') });
    }

    // front matter read through a taxonomy
    for (const m of code.matchAll(/\.GetTerms\s+"(\w+)"/g)) add('page', m[1], file);
    // `.Param "x"` is the page's, else the site's: either has to be documented
    for (const m of code.matchAll(/(\bsite\.|\.Site\.|\.)Param\s+"([\w.]+)"/g)) add(m[1] === '.' ? 'either' : 'site', m[2], file);
    // a partial that is handed a map and the keys to read from it
    for (const m of code.matchAll(/partial\s+"social-links\.html"\s+\(dict\s+"social"\s+(\S+)\s+"keys"\s+\(slice\s+((?:"\w+"\s*)+)\)/g)) {
      const scope = scopeOf(m[1].replace(/Params.*$/, ''));
      for (const k of m[2].matchAll(/"(\w+)"/g)) add(scope, `social.${k[1]}`, file);
    }
  }
  return { found, unresolved };
}

/** The keys DYNAMIC stands for: [{ scope, key, file }], each as the README writes it (`entries[].title`). */
function dynamicKeys() {
  return DYNAMIC.flatMap(({ file, scope, parent, item, keys }) =>
    keys.map((key) => ({ scope, file, key: parent ? `${parent}${item ? '[]' : ''}.${key}` : key })));
}

/** The keys the README has to list, by scope: `{ site: Set, page: Set, either: Set }` of lower-cased keys, less any that only
 *  holds others (a container: `masthead` when `masthead.who` is read) and need no row of their own. */
function requiredKeys() {
  const { found } = readKeys();
  const all = { site: new Map(), page: new Map(), either: new Map() };
  for (const { scope, key, files } of found.values()) all[scope].set(key.toLowerCase(), { key, files: [...files] });
  for (const { scope, key, file } of dynamicKeys()) all[scope].set(key.toLowerCase(), { key, files: [file] });
  for (const keys of Object.values(all)) {
    for (const k of [...keys.keys()]) {
      if ([...keys.keys()].some((j) => j.startsWith(`${k}.`) || j.startsWith(`${k}[]`))) keys.delete(k);
    }
  }
  return all;
}

// ── The README ──────────────────────────────────────────────────────────────────────────────────

const readme = () => fs.readFileSync(path.join(ROOT, 'README.md'), 'utf8');

/** The README without its fenced code blocks, where `#` comments and examples of links live. */
const withoutFences = (text) => text.replace(/^(```|~~~)[^\n]*\n[\s\S]*?^\1[^\n]*$/gm, '');
/** … and without its inline code too, where more examples of links are. */
const withoutCode = (text) => withoutFences(text).replace(/`[^`\n]*`/g, '');

/** The reference's tables: [{ group, header: [cells], rows: [{ cells, keys, where, line }] }], `group` the `###` heading it is under. */
function referenceTables() {
  const lines = readme().split('\n');
  const start = lines.findIndex((l) => /^## Configuration reference\s*$/.test(l));
  if (start < 0) return null;
  let end = lines.findIndex((l, i) => i > start && /^## /.test(l));
  if (end < 0) end = lines.length;
  const split = (line) => line.trim().replace(/^\||\|$/g, '').split('|').map((c) => c.trim());
  const ticks = (cell) => [...cell.matchAll(/`([^`]+)`/g)].map((m) => m[1]);
  const tables = [];
  let group = '';
  let inFence = false;
  for (let i = start + 1; i < end; i++) {
    if (/^```/.test(lines[i])) inFence = !inFence;
    if (inFence) continue;
    const heading = /^###\s+(.+?)\s*$/.exec(lines[i]);
    if (heading) group = heading[1];
    if (/^\|/.test(lines[i]) && /^\|\s*:?-{2,}/.test(lines[i + 1] || '')) {
      const table = { group, header: split(lines[i]), rows: [] };
      for (i += 2; i < end && /^\|/.test(lines[i]); i++) {
        const cells = split(lines[i]);
        table.rows.push({ cells, keys: ticks(cells[0] || ''), where: ticks(cells[1] || ''), line: i + 1 });
      }
      i--;
      tables.push(table);
    }
  }
  return tables;
}

/** The README's keys by scope, from the reference's rows (less the group of Hugo's own fields): { site, page } → Map(lower-cased key → row). */
function readmeKeys({ includeOwnFields = false } = {}) {
  const out = { site: new Map(), page: new Map() };
  for (const table of referenceTables()) {
    if (table.group === OWN_FIELDS && !includeOwnFields) continue;
    for (const row of table.rows) {
      for (const key of row.keys) {
        if (row.where.includes('[params]')) out.site.set(key.toLowerCase(), row);
        if (row.where.some((w) => w !== '[params]')) out.page.set(key.toLowerCase(), row);
      }
    }
  }
  return out;
}

const list = (keys) => keys.map(({ key, files }) => `${key} (${files.join(', ')})`).join('\n  ');

/** The keys of one scope that a template reads and the README has no row for. A key a template reads as either (`.Param "x"`) may be in either. */
function missingFor(scope) {
  const required = requiredKeys();
  const have = readmeKeys();
  const missing = [...required[scope]].filter(([k]) => !have[scope].has(k)).map(([, v]) => v);
  for (const [k, v] of required.either) if (!have.site.has(k) && !have.page.has(k)) missing.push(v);
  return missing;
}

test.describe("README's Configuration reference lists every key the templates read", () => {
  test('the reference is a set of well-formed tables: a key and a Where on every row, no key twice in one place', () => {
    const tables = referenceTables();
    expect(tables, 'the README has a "## Configuration reference" section').not.toBeNull();
    expect(tables.length, 'the reference has its tables').toBeGreaterThanOrEqual(10);
    const seen = new Map();
    const problems = [];
    for (const table of tables) {
      const where = `the table under "${table.group}"`;
      if (!/^(Key|Field)$/.test(table.header[0]) || table.header[1] !== 'Where') problems.push(`${where} should start with a Key (or Field) column and a Where column`);
      for (const row of table.rows) {
        const at = `README.md:${row.line}`;
        // a "|" inside a cell splits it (write "or"): the row would then no longer line up with its header
        if (row.cells.length !== table.header.length) problems.push(`${at} has ${row.cells.length} cells, its header ${table.header.length} (a stray "|"?)`);
        if (!row.keys.length) problems.push(`${at} names no key in backticks in its first cell`);
        if (!row.where.length) problems.push(`${at} has no Where in backticks ([params], or a kind of page)`);
        for (const key of row.keys) {
          for (const scope of [row.where.includes('[params]') && 'site', row.where.some((w) => w !== '[params]') && 'page'].filter(Boolean)) {
            const id = `${scope}:${key.toLowerCase()}`;
            if (seen.has(id)) problems.push(`${at} lists ${key} for the ${scope} again (first at README.md:${seen.get(id)})`);
            seen.set(id, row.line);
          }
        }
      }
    }
    expect(problems).toEqual([]);
  });

  test('every site param a template reads is a row under [params]', () => {
    const missing = missingFor('site');
    expect(missing.length, `read by a template as a site param (params.<key>) but not in the README's Configuration reference with [params] under Where. Add a row to the right group:\n  ${list(missing)}`).toBe(0);
  });

  test('every page front-matter key a template reads is a row for a kind of page', () => {
    const missing = missingFor('page');
    expect(missing.length, `read by a template as a page key (front matter) but not in the README's Configuration reference with a kind of page under Where. Add a row to the right group:\n  ${list(missing)}`).toBe(0);
  });

  test('the reads the scanner cannot follow are all listed in DYNAMIC, and each is still true of its template', () => {
    const { found, unresolved } = readKeys();
    const problems = [];
    // a template that reads `Params` in a way the scanner can't resolve needs an entry for its file
    for (const { file, text } of unresolved) {
      if (!DYNAMIC.some((d) => d.file === file && !d.parent)) problems.push(`${file} reads Params in a way this spec can't resolve (${text}): list the keys in DYNAMIC, with how`);
    }
    const code = new Map(templates());
    for (const d of DYNAMIC) {
      const text = code.get(d.file);
      if (text === undefined) { problems.push(`DYNAMIC lists ${d.file}, which is not a template`); continue; }
      if (d.parent) {
        const id = `${d.scope}:${d.parent.toLowerCase()}`;
        if (!found.has(id) || !found.get(id).files.has(d.file)) problems.push(`DYNAMIC reads ${d.parent} in ${d.file} (${d.how}), but that template no longer reads it`);
      } else if (!unresolved.some((u) => u.file === d.file)) {
        problems.push(`DYNAMIC lists a loop in ${d.file} (${d.how}), but it has none the scanner can't resolve now`);
      }
      for (const key of d.keys) {
        // the key is still named in the template, as `.key` or as a quoted word
        if (!new RegExp(`\\.${key}(?![\\w])|"${key}"`).test(text)) problems.push(`DYNAMIC lists ${key} for ${d.file}, which no longer names it (${d.how})`);
      }
    }
    expect(problems).toEqual([]);
  });

  test('no row names a key that no template reads', () => {
    const { found } = readKeys();
    const universe = new Set();
    for (const { key } of [...found.values(), ...dynamicKeys()]) {
      // the key and each container above it (`masthead.who` also reads `masthead`; `entries[].title`, `entries`)
      const parts = key.toLowerCase().split(/\.|(?=\[\])/);
      for (let n = 1; n <= parts.length; n++) universe.add(parts.slice(0, n).join('.').replace(/\.\[\]/g, '[]'));
    }
    const stale = [];
    const have = readmeKeys();
    for (const scope of ['site', 'page']) {
      for (const [key, row] of have[scope]) if (!universe.has(key)) stale.push(`${key} (README.md:${row.line})`);
    }
    expect(stale, 'rows in the README for keys that no template reads (renamed or removed?). Hugo\'s own fields go in the "' + OWN_FIELDS + '" group').toEqual([]);
  });

  test('the scanner still finds a key of each kind it reads, so a change to a template or to it cannot empty the check', () => {
    const { site, page } = requiredKeys();
    const { found } = readKeys();
    const has = (scope, key) => found.has(`${scope}:${key.toLowerCase()}`);
    expect(has('site', 'brand'), 'a path: site.Params.brand').toBe(true);
    expect(has('site', 'skin.default'), 'a nested path: site.Params.skin.default').toBe(true);
    expect(has('site', 'featuredPostsCount'), 'a literal key: isset site.Params "featuredpostscount"').toBe(true);
    expect(has('site', 'masthead.portrait'), 'an alias: $m := site.Params.masthead, then $m.portrait').toBe(true);
    expect(has('site', 'social.github'), 'a partial that is handed site.Params.social and the keys to read').toBe(true);
    expect(has('page', 'listenDuration'), 'a path: .Params.listenDuration').toBe(true);
    expect(has('page', 'featured'), 'a where on "Params.featured"').toBe(true);
    expect(has('page', 'headline'), 'an alias: $p := .Params, then $p.headline').toBe(true);
    expect(has('page', 'tags'), 'a taxonomy: .GetTerms "tags"').toBe(true);
    expect(has('page', 'social.website'), "a partial that is handed an author page's .Params.social").toBe(true);
    expect(site.size, 'the site params the templates read').toBeGreaterThanOrEqual(15);
    expect(page.size, 'the page keys the templates read').toBeGreaterThanOrEqual(25);
  });
});

// ── Links ───────────────────────────────────────────────────────────────────────────────────────

/** GitHub's heading id (what Hugo's `github` heading ids write too): lower case, punctuation gone, spaces to hyphens. */
const slug = (heading) => heading.replace(/`/g, '').toLowerCase().replace(/[^\p{L}\p{N}\- _]/gu, '').trim().replace(/ /g, '-');

test.describe('README links and images', () => {
  test('every link and image is absolute (the Hugo themes site shows this file elsewhere), each into this repository names a file that exists, and each # link finds its heading', () => {
    const text = withoutCode(readme());
    const headings = [...withoutFences(readme()).matchAll(/^#{1,6}\s+(.+?)\s*$/gm)].map((m) => slug(m[1]));
    const duplicates = headings.filter((h, i) => headings.indexOf(h) !== i);
    const problems = duplicates.map((h) => `two headings make the id #${h}, so a link to it is ambiguous`);

    const targets = [];
    for (const m of text.matchAll(/(!?)\[((?:[^\]\\]|\\.)*)\]\(\s*<?([^)\s>]+)>?(?:\s+"[^"]*")?\s*\)/g)) targets.push({ image: m[1] === '!', alt: m[2], target: m[3] });
    for (const m of text.matchAll(/^\[[^\]]+\]:\s*(\S+)/gm)) targets.push({ image: false, alt: '', target: m[1] });
    for (const m of text.matchAll(/<(?:img|a|source|link)\b[^>]*\b(?:src|href)="([^"]+)"/g)) targets.push({ image: false, alt: '', target: m[1] });
    expect(targets.length, 'the scan finds the README\'s links').toBeGreaterThan(20);

    for (const { image, alt, target } of targets) {
      if (image && alt.trim().split(/\s+/).length < 5) problems.push(`the image ${target} needs real alt text (a sentence saying what it shows), not "${alt}"`);
      if (target.startsWith('#')) {
        if (!headings.includes(target.slice(1))) problems.push(`${target} names no heading`);
        continue;
      }
      if (/^(mailto:)/.test(target)) continue;
      if (!/^https?:\/\//.test(target)) {
        problems.push(`${target} is not absolute. The Hugo themes site shows this README on its own page, so link to files as https://github.com/${REPO}/blob/main/<path> (or /tree/main/ for a folder) and to images by their raw.githubusercontent.com URL`);
        continue;
      }
      const into = new RegExp(`^https://github\\.com/${REPO}(?:/(blob|tree)/([^/]+)/([^#?]*))?(?:[#?].*)?$`).exec(target)
        || new RegExp(`^https://raw\\.githubusercontent\\.com/${REPO}/([^/]+)/([^#?]*)$`).exec(target);
      if (!into) continue; // another site
      const raw = target.startsWith('https://raw.');
      const [kind, branch, file] = raw ? ['raw', into[1], into[2]] : [into[1], into[2], into[3]];
      if (!kind) continue; // the repository's own page
      if (branch !== 'main') { problems.push(`${target} names the branch ${branch}, not main`); continue; }
      const onDisk = path.join(ROOT, decodeURIComponent(file));
      if (!fs.existsSync(onDisk)) problems.push(`${target} names ${file}, which is not in the repository`);
      else if (kind === 'tree' && !fs.statSync(onDisk).isDirectory()) problems.push(`${target} is a /tree/ link to a file; use /blob/`);
      else if (kind !== 'tree' && fs.statSync(onDisk).isDirectory()) problems.push(`${target} is a link to a folder; use /tree/`);
    }
    expect(problems).toEqual([]);
  });
});

// ── Versions ────────────────────────────────────────────────────────────────────────────────────

test.describe('README facts that a release changes', () => {
  test("the module path it says to import is go.mod's own, major version and all", () => {
    // Go refuses a vN tag (N of 2 or more) whose go.mod lacks /vN, and a site that imports the path without it stays
    // on the last 1.x release and is told nothing.
    const own = /^module\s+(\S+)/m.exec(fs.readFileSync(path.join(ROOT, 'go.mod'), 'utf8'));
    expect(own, 'go.mod names the module').not.toBeNull();
    const imported = [...readme().matchAll(/^\s*path = "(github\.com\/[^"]+)"/gm)].map((m) => m[1]);
    expect(imported, 'every import the README shows').toEqual([own[1]]);
  });

  test("the Hugo it requires is theme.toml's minimum, and the Pagefind it pins is the version the demo builds with", () => {
    const text = readme();
    const min = /^min_version\s*=\s*"([\d.]+)"/m.exec(fs.readFileSync(path.join(ROOT, 'theme.toml'), 'utf8'));
    expect(min, 'theme.toml has a min_version').not.toBeNull();
    const required = [...text.matchAll(/Hugo (\d+\.\d+\.\d+) or newer/g)].map((m) => m[1]);
    expect(required.length, 'the README says which Hugo it needs, as "Hugo X.Y.Z or newer", at the top and under Install').toBeGreaterThanOrEqual(2);
    expect(required.filter((v) => v !== min[1]), `every "Hugo X.Y.Z or newer" is theme.toml's min_version, ${min[1]}`).toEqual([]);

    // the demo's builds each pin Pagefind, and agree; the README's command is that version
    const pinned = new Map();
    for (const file of ['package.json', 'netlify.toml', '.github/workflows/pages.yml']) {
      const versions = [...fs.readFileSync(path.join(ROOT, file), 'utf8').matchAll(/pagefind@([\w.-]+)/g)].map((m) => m[1]);
      expect(versions.length, `${file} pins Pagefind`).toBeGreaterThan(0);
      for (const v of versions) pinned.set(v, [...(pinned.get(v) || []), file]);
    }
    expect([...pinned.keys()], `the demo's builds pin one Pagefind between them: ${JSON.stringify([...pinned])}`).toHaveLength(1);
    const [version] = pinned.keys();
    expect(text.includes(`npx -y pagefind@${version} --site public`), `the README pins the command the demo builds with: npx -y pagefind@${version} --site public`).toBe(true);
    expect([...text.matchAll(/pagefind@([\w.-]+)/g)].map((m) => m[1]).filter((v) => v !== version), 'no other Pagefind version is in the README').toEqual([]);
  });
});
