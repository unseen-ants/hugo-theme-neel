/* Code-copy — a copy button on every code block in the prose. The
   button is the page's <template id="code-copy-template"> (_partials/code-copy.html:
   its name and its "Copied" / "Couldn't copy" come from i18n), cloned onto each
   block: onto Hugo's .highlight wrapper, or onto a div this wraps a bare <pre> in (a
   fence with no language). Never inside the well — it scrolls, and would clip the
   button and its tap area. It copies the code as written: no line numbers, and
   nothing after its last character — no final newline, nor a last line of spaces,
   which Hugo keeps (its newline would run a pasted command). The icon turns to a check
   and the button to the accent for two seconds, and a polite status line says so to
   a screen reader. Without JavaScript there's no button at all. No storage. Mirrors
   nav.js (vanilla IIFE, deferred). */
(function () {
  var template = document.getElementById('code-copy-template');
  if (!template) return;
  var proto = template.content.querySelector('.code-copy');

  var status = document.createElement('span');
  status.className = 'visually-hidden';
  status.setAttribute('role', 'status');
  document.body.appendChild(status);

  // the code itself, as a reader could select it: a line-number table's code is its last
  // cell, and line numbers are unselectable spans — classed .ln with the theme's markup
  // config, inline-styled without it (and a number may sit in a link inside that span, which
  // a browser needn't report as unselectable itself: so ask each ancestor up to the code)
  function unselectable(el, code) {
    for (; el && el !== code.parentNode; el = el.parentElement) {
      if (el.matches('.ln, .lnt')) return true;
      var style = getComputedStyle(el);
      if ((style.userSelect || style.webkitUserSelect) === 'none') return true;
    }
    return false;
  }
  function codeText(block) {
    var code = block.querySelector('td:last-child code') || block.querySelector('code') || block.querySelector('pre');
    var walker = document.createTreeWalker(code, NodeFilter.SHOW_TEXT);
    var text = '';
    var node;
    while ((node = walker.nextNode())) {
      if (!unselectable(node.parentElement, code)) text += node.data;
    }
    return text.replace(/\s+$/, '');
  }

  // the Clipboard API needs a secure context (https, or localhost) and may still be refused
  // (a frame without the clipboard permission): then the old way
  function copy(text) {
    if (navigator.clipboard && window.isSecureContext) {
      return navigator.clipboard.writeText(text).catch(function () { return legacyCopy(text); });
    }
    return legacyCopy(text);
  }
  function legacyCopy(text) {
    var area = document.createElement('textarea');
    area.value = text;
    area.setAttribute('readonly', '');
    area.style.cssText = 'position:fixed;top:0;left:0;opacity:0;pointer-events:none';
    document.body.appendChild(area);
    area.select();
    var ok = false;
    try { ok = document.execCommand('copy'); } catch (e) { ok = false; }
    document.body.removeChild(area);
    return ok ? Promise.resolve() : Promise.reject(new Error('copy failed'));
  }

  [].forEach.call(document.querySelectorAll('.prose .highlight, .prose pre'), function (el) {
    var block = el;
    if (el.tagName === 'PRE') {
      if (el.closest('.highlight')) return; // its wrapper takes the button
      // a line-number table's cells under a wrapper other than Hugo's default .highlight
      // (markup.highlight.wrapperClass): the theme can't tell its block apart, so no button
      // rather than one per cell
      if (el.closest('td')) return;
      block = document.createElement('div');
      block.className = 'code-block';
      el.parentNode.insertBefore(block, el);
      block.appendChild(el);
    }
    var button = proto.cloneNode(true);
    block.classList.add('has-copy');
    block.appendChild(button);

    var timer;
    button.addEventListener('click', function () {
      var settle = function (message, copied) {
        button.classList.toggle('is-copied', copied);
        status.textContent = message;
        if (document.activeElement !== button) button.focus(); // the fallback's textarea took focus
        clearTimeout(timer);
        timer = setTimeout(function () {
          button.classList.remove('is-copied');
          status.textContent = '';
        }, 2000);
      };
      copy(codeText(block)).then(
        function () { settle(button.getAttribute('data-done'), true); },
        function () { settle(button.getAttribute('data-fail'), false); }
      );
    });
  });
})();
