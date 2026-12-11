/* ───────────────────────────────────────────────────────────
   Neel — shared mobile nav.
   Wires the editorial-bar hamburger to its dropdown menu.
   Expects markup:
     <button class="nav-burger">…3×<span></button>
     <div class="nav-mobile-menu">…</div>
   ─────────────────────────────────────────────────────────── */
(function () {
  var burger = document.querySelector('.nav-burger');
  var menu   = document.querySelector('.nav-mobile-menu');
  if (!burger || !menu) return;

  function setOpen(open) {
    burger.classList.toggle('open', open);
    menu.classList.toggle('open', open);
    burger.setAttribute('aria-expanded', open ? 'true' : 'false');
  }

  burger.addEventListener('click', function (e) {
    e.stopPropagation();
    setOpen(!burger.classList.contains('open'));
  });

  document.addEventListener('click', function (e) {
    if (!menu.contains(e.target) && !burger.contains(e.target)) setOpen(false);
  });

  window.addEventListener('keydown', function (e) {
    if (e.key === 'Escape') setOpen(false);
  });
})();
