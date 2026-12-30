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

  // Focus that leaves by the keyboard closes the menu. A tap or a mouse press moves focus too, before
  // its click: closing then would move the page (where the panel pushes it down) and the click would
  // miss. Its click closes the menu instead.
  var pointer = false;
  document.addEventListener('pointerdown', function () { pointer = true; }, true);
  ['click', 'pointercancel', 'keydown'].forEach(function (type) {
    document.addEventListener(type, function () { pointer = false; }, true);
  });
  document.addEventListener('focusin', function (e) { if (!pointer) closeOutside(e); });

  window.addEventListener('keydown', function (e) {
    if (e.key === 'Escape' && menu.classList.contains('open')) {
      setOpen(false);
      burger.focus();
    }
  });
})();
