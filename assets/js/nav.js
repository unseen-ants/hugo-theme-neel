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

  function closeOutside(e) {
    if (menu.classList.contains('open') && !menu.contains(e.target) && !burger.contains(e.target)) {
      setOpen(false);
    }
  }
  document.addEventListener('click', closeOutside);
  document.addEventListener('focusin', closeOutside);

  window.addEventListener('keydown', function (e) {
    if (e.key === 'Escape' && menu.classList.contains('open')) {
      setOpen(false);
      burger.focus();
    }
  });
})();
