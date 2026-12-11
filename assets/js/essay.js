/* Essay reading aids — sticky-TOC scroll-spy + reading-progress bar.
   Loaded only on essays. The scroll-spy no-ops without TOC nodes. Mirrors
   nav.js (vanilla IIFE, ES5, deferred). */
(function () {

  /* ── TOC scroll-spy ──────────────────────────────────────────────
     Watches exactly the headings Hugo's TOC lists (whatever levels
     markup.tableOfContents includes). Active = the last of them whose
     top has crossed 40% of the viewport. The TOC is on the page twice —
     the sidebar's (≥961px) and the ≤960px "On this page" box — and the
     spy marks both, so each heading is listed once. */
  var tocLinks = [].slice.call(document.querySelectorAll('#TableOfContents a, .toc-mobile-nav a'));
  var headings = tocLinks.map(function (a) {
    return document.getElementById(a.getAttribute('href').slice(1));
  }).filter(function (h, i, all) {
    return h && all.indexOf(h) === i;
  });
  if (headings.length) {
    var setActiveToc = function () {
      var threshold = window.innerHeight * 0.4;
      var activeId = headings[0].id;
      headings.forEach(function (h) {
        if (h.getBoundingClientRect().top < threshold) activeId = h.id;
      });
      tocLinks.forEach(function (a) {
        a.classList.toggle('active', a.getAttribute('href') === '#' + activeId);
      });
    };
    setActiveToc();
    window.addEventListener('scroll', setActiveToc, { passive: true });
    window.addEventListener('resize', setActiveToc, { passive: true });
  }

  /* ── Reading-progress bar — created here, since it means nothing without
     JS; essay.js only loads on essays (single.html's "scripts" block). ── */
  var bar = document.createElement('div');
  bar.id = 'read-progress';
  document.body.insertBefore(bar, document.body.firstChild);
  var updateProgress = function () {
    var total = document.documentElement.scrollHeight - window.innerHeight;
    bar.style.width = total > 0 ? Math.min((window.scrollY / total) * 100, 100) + '%' : '0%';
  };
  updateProgress();
  window.addEventListener('scroll', updateProgress, { passive: true });
  window.addEventListener('resize', updateProgress, { passive: true });

})();
