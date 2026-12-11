/* Search — load the self-hosted Pagefind UI bundle, then initialise it.
   Pagefind's /pagefind/ bundle is produced by a post-build step
   (`pagefind --site public`). We first probe for the index with fetch(): a
   missing index (e.g. a plain `hugo server` preview with no post-build step)
   returns 404 silently — fetch never logs a console error the way a <script>/
   <link> would — so we simply no-op and leave the heading in place. Only when
   the index exists do we inject the (self-hosted, no-CDN) UI assets and mount
   the widget. Loaded only on the search page (search/single.html's "scripts"
   block). No web/browser storage. */
(function () {
  var el = document.getElementById('search');
  if (!el) return;
  var base = el.getAttribute('data-pagefind-base') || '/pagefind/';

  fetch(base + 'pagefind-entry.json', { method: 'HEAD' })
    .then(function (res) {
      if (!res.ok) return; // no index built yet — degrade to the heading
      var css = document.createElement('link');
      css.rel = 'stylesheet';
      css.href = base + 'pagefind-ui.css';
      document.head.appendChild(css);

      var js = document.createElement('script');
      js.src = base + 'pagefind-ui.js';
      js.onload = function () {
        if (typeof window.PagefindUI !== 'function') return;
        new window.PagefindUI({
          element: '#search',
          showImages: false,
          showSubResults: true,
          translations: { placeholder: 'Search essays' },
        });
      };
      document.head.appendChild(js);
    })
    .catch(function () { /* offline / no index — no-op */ });
})();
