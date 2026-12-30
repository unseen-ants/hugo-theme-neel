/* ───────────────────────────────────────────────────────────
   Neel — the homepage's tiles, opening.
   home-neel.css alone gives the tile pointed at its new width in one step. Here the row takes
   its new layout at once too, but every tile starts from where it was and slides to its place,
   over the end of the one before it. Only transforms and opacity move, so the browser lays the
   row out once and not on every frame, and the edges glide by fractions of a pixel where a
   width would step by whole ones. The slide gathers speed and loses it softly, with no
   bounce, and a tile sent elsewhere half way turns without a jolt.
   In the tile that opens, a word that stays where it is stays still, and one that changes line
   fades out of its old place and into the new; the summary follows. A pointer only passing over
   the row opens nothing. Without this script, or with reduced motion, the CSS does it.
   ─────────────────────────────────────────────────────────── */
(function () {
  var row = document.querySelector('.home-tiles');
  if (!row || !row.animate) return;
  var tiles = Array.prototype.slice.call(row.children);
  var on = window.matchMedia('(min-width: 1100px) and (prefers-reduced-motion: no-preference)');

  var RATE = 0.0125, LASTS = 1000; // the slide, per ms: half way in 215ms, all but there by 700
  var start = 'left'; // the edge the row fills from: right to left, it is the right
  var open = null, timer = 0, at = '';
  var slides = [];         // by tile: { from, speed, pull, run }, the way it still has to go
  var texts = new Map();   // the tiles whose words are changing: { words, summary }, as they show

  // A tile t ms after it set off: how far it still is from its place, its speed, and the pull on
  // it (its acceleration). All three carry over when it is sent somewhere else.
  function step(s, t) {
    var b = s.speed + RATE * s.from, c = (s.pull + 2 * RATE * b - RATE * RATE * s.from) / 2;
    var e = Math.exp(-RATE * t), x = (s.from + b * t + c * t * t), dx = b + 2 * c * t;
    return { from: x * e, speed: (dx - RATE * x) * e, pull: (2 * c - 2 * RATE * dx + RATE * RATE * x) * e };
  }
  function slide(tile, s) {
    var frames = [];
    for (var t = 0; t < LASTS; t += 20) frames.push({ transform: 'translateX(' + step(s, t).from.toFixed(3) + 'px)' });
    frames.push({ transform: 'translateX(0)' });
    s.run = tile.animate(frames, { duration: LASTS });
    s.run.startTime = document.timeline.currentTime; // left alone it would stand still for a frame first
    return s;
  }
  function places() { return tiles.map(function (t) { return t.getBoundingClientRect()[start]; }); }

  // The pieces of a text that stay whole: its words, and a word that runs over a line's end (a long
  // one, or a language that puts no spaces between them) in one piece a line.
  function pieces(text) {
    var range = document.createRange(), found = [], word = /\S+/g, m;
    function box(from, to) { range.setStart(text, from); range.setEnd(text, to); return range.getBoundingClientRect(); }
    while ((m = word.exec(text.data))) {
      var from = m.index, end = from + m[0].length, line = box(from, from + 1);
      if (box(from, end).height > line.height * 1.5) {
        for (var i = from + 1; i < end; i++) {
          var next = box(i, i + 1);
          if (!next.width || next.top - line.top < line.height / 2) continue;
          found.push({ at: from, text: text.data.slice(from, i), box: box(from, i) });
          from = i;
          line = next;
        }
      }
      found.push({ at: from, text: text.data.slice(from, end), box: box(from, end) });
    }
    return found;
  }
  // Where a tile's text stands: each piece of its title, and its summary if that shows.
  function look(tile) {
    var box = tile.getBoundingClientRect();
    var title = tile.querySelector('.home-tile-title');
    var floor = title.getBoundingClientRect().bottom;
    var text = title.querySelector('a').firstChild;
    var style = 'white-space:nowrap;font:' + getComputedStyle(title).font;
    var words = pieces(text).map(function (p) {
      var r = p.box;
      return { at: p.at, text: p.text, start: Math.abs(r[start] - box[start]), top: r.top - box.top, seen: r.top + r.height / 2 < floor, style: style + ';line-height:' + r.height + 'px' };
    });
    var seen = words.filter(function (w) { return w.seen; }), end = seen[seen.length - 1];
    if (end && seen.length < words.length) { // a title cut short: its last line in one piece, dots and all
      var line = seen.filter(function (w) { return Math.abs(w.top - end.top) < 2; })[0];
      words = seen.slice(0, seen.indexOf(line)).concat({
        at: line.at, text: text.data.slice(line.at, end.at + end.text.length) + '…', start: line.start, top: line.top, seen: true,
        style: line.style + ';width:' + title.offsetWidth + 'px;overflow:hidden;text-overflow:ellipsis'
      });
    }
    var summary = tile.querySelector('.home-tile-summary');
    var shows = summary && summary.offsetParent && summary.getBoundingClientRect();
    return {
      words: words,
      summary: shows ? {
        text: summary.textContent, start: Math.abs(shows[start] - box[start]), top: summary.offsetTop, seen: true,
        style: 'margin:0;width:' + summary.offsetWidth + 'px;display:-webkit-box;-webkit-box-orient:vertical;-webkit-line-clamp:2;overflow:hidden;font:' + getComputedStyle(summary).font
      } : null
    };
  }
  // A stand-in for some text at its place in a tile, for as long as the motion lasts.
  function stand(tile, text) {
    var copy = document.createElement('span');
    copy.className = 'home-tile-copy';
    copy.textContent = text.text;
    copy.setAttribute('aria-hidden', 'true');
    copy.style.cssText = start + ':' + text.start + 'px;top:' + text.top + 'px;' + text.style;
    tile.append(copy);
    text.el = copy;
  }
  function fade(text, to, options) {
    var from = text.el.isConnected && text.run ? getComputedStyle(text.el).opacity : text.shown ? 1 : 0;
    var frames = { opacity: [from, to] };
    if (to && !text.shown && text.rise) frames.transform = ['translateY(' + text.rise + 'px)', 'none'];
    if (text.run) text.run.cancel();
    text.run = text.el.animate(frames, Object.assign({ fill: 'both', easing: 'ease-out' }, options));
    text.shown = !!to;
  }
  // From one text to another: the same place, nothing to do; else the old one fades as the new one comes.
  function change(tile, old, text, options) {
    var still = old && text && old.text === text.text && old.seen === text.seen && Math.abs(old.top - text.top) < 2 && Math.abs(old.start - text.start) < 2;
    if (still) {
      text.el = old.el; text.run = old.run; text.shown = old.shown;
      return;
    }
    if (old && old.el) fade(old, 0, { duration: 150 });
    if (text && text.seen) {
      stand(tile, text);
      fade(text, 1, options);
    }
  }

  function settle() {
    slides.forEach(function (s) { s.run.cancel(); });
    slides = [];
    texts.clear();
    row.querySelectorAll('.home-tile-copy').forEach(function (c) { c.remove(); });
    tiles.forEach(function (t) { t.classList.remove('is-changing'); });
    row.classList.remove('is-moving');
  }

  function show(tile) {
    if (tile === open) return;
    if (!slides.length) start = getComputedStyle(row).direction === 'rtl' ? 'right' : 'left';
    var changing = [open, tile].filter(Boolean); // no other tile's words move
    changing.forEach(function (t) {
      if (texts.has(t)) return;
      var now = look(t);
      now.words.concat(now.summary || []).forEach(function (w) { if (w.seen) { stand(t, w); w.shown = true; } });
      texts.set(t, now);
      t.classList.add('is-changing'); // the stand-ins show, the text itself doesn't
    });
    var before = places(); // as they are seen, on their way or not
    var going = slides.map(function (s) { return step(s, s.run.currentTime || 0); });
    slides.forEach(function (s) { s.run.cancel(); });

    if (open) open.classList.remove('is-open');
    if (tile) tile.classList.add('is-open');
    open = tile;
    row.classList.add('is-moving');
    var after = places();

    changing.forEach(function (t) {
      var old = texts.get(t), now = look(t);
      var had = {};
      old.words.forEach(function (w) { had[w.at] = w; });
      now.words.forEach(function (w) { change(t, had[w.at], w, { duration: 340, delay: 90 }); delete had[w.at]; });
      Object.keys(had).forEach(function (at) { change(t, had[at]); });
      if (now.summary) now.summary.rise = 6;
      change(t, old.summary, now.summary, { duration: 420, delay: 180 });
      texts.set(t, now);
    });
    slides = tiles.map(function (t, i) {
      var g = going[i] || { speed: 0, pull: 0 };
      return slide(t, { from: before[i] - after[i], speed: g.speed, pull: g.pull });
    });
    slides[0].run.onfinish = settle;
  }

  function soon(tile, wait) {
    clearTimeout(timer);
    timer = setTimeout(function () { show(tile); }, wait);
  }
  function tileOf(target) {
    var t = target.closest ? target.closest('.home-tile') : null;
    return t && !t.classList.contains('home-tile--still') ? t : null; // that one has nothing more to say
  }
  function live() { return row.classList.contains('is-live'); }

  row.addEventListener('pointerover', function (e) {
    if (e.pointerType === 'touch' || !live()) return;
    var here = e.clientX + ',' + e.clientY;
    if (here === at) return; // a tile slid under a pointer that is still
    at = here;
    soon(tileOf(e.target), open ? 70 : 100);
  });
  row.addEventListener('pointerleave', function (e) {
    if (e.pointerType === 'touch' || !live()) return;
    at = '';
    soon(null, 160);
  });
  row.addEventListener('focusin', function (e) {
    if (live() && e.target.matches(':focus-visible')) { clearTimeout(timer); show(tileOf(e.target)); }
  });
  row.addEventListener('focusout', function (e) {
    if (live() && !row.contains(e.relatedTarget)) soon(null, 0);
  });

  function reset() {
    clearTimeout(timer);
    settle();
    if (open) open.classList.remove('is-open');
    open = null;
    row.classList.toggle('is-live', on.matches);
  }
  on.addEventListener('change', reset);
  window.addEventListener('resize', reset);
  reset();
})();
