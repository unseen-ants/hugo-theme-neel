/* Listen audio player — play / pause / seek / speed over a real <audio> file
   (`listen:` front matter). The media element is the only state: play/pause
   events drive the icon and the play button's name, timeupdate drives the bar,
   and a failed load shows a message in place of the track. The total starts as
   the front matter's `listenDuration` (preload="none"), or a placeholder until
   the browser has read the file's metadata (preload="metadata"); the CTA's
   "(N min)" is filled from the file the same way. Uses no browser/web storage.
   Guard-and-returns when the player markup isn't present. */
(function () {
  var cta   = document.getElementById('ap-cta');
  var audio = document.getElementById('ap-audio');
  if (!cta || !audio) return;

  var player  = document.getElementById('ap-player');
  var playBtn = document.getElementById('ap-play');
  var apIcon  = document.getElementById('ap-icon');
  var bar     = document.getElementById('ap-bar');
  var fill    = document.getElementById('ap-fill');
  var handle  = document.getElementById('ap-handle');
  var cur     = document.getElementById('ap-cur');
  var durEl   = document.getElementById('ap-dur');
  var spd     = document.getElementById('ap-speed');
  var spdVal  = document.getElementById('ap-speed-val');
  var status  = document.getElementById('ap-status');
  var ctaDur  = cta.querySelector('.ap-cta-dur');
  if (!player || !playBtn || !bar) return;

  // the speed button cycles these, and back to the first; .ap-speed's min-width (single.css) fits the widest label
  var speeds = [1, 1.25, 1.5, 2];
  var speedIdx = 0;
  var PLAY_SVG  = '<polygon points="5 3 19 12 5 21 5 3"/>';
  var PAUSE_SVG = '<rect x="6" y="4" width="4" height="16"/><rect x="14" y="4" width="4" height="16"/>';
  // the strings come from the page (i18n), on the markup that needs them
  var NAME_PLAY  = playBtn.getAttribute('data-play');
  var NAME_PAUSE = playBtn.getAttribute('data-pause');
  var MESSAGE    = status ? status.getAttribute('data-error') : '';
  var UNIT       = ctaDur ? ctaDur.getAttribute('data-unit') : '';

  function duration() { return isFinite(audio.duration) ? audio.duration : 0; }
  function fmt(s) { return Math.floor(s / 60) + ':' + String(Math.floor(s % 60)).padStart(2, '0'); }
  function updateUI() {
    var d = duration();
    var pct = d ? Math.min((audio.currentTime / d) * 100, 100) : 0;
    fill.style.width = pct + '%';
    handle.style.left = pct + '%';
    cur.textContent = fmt(audio.currentTime);
    if (d && durEl) durEl.textContent = fmt(d);
    bar.setAttribute('aria-valuenow', Math.round(pct));
  }
  // the badge a `listenDuration` didn't fill: "(N min)", N the length in minutes rounded, 1 at least
  function fillBadge() {
    var d = duration();
    if (!ctaDur || !d || ctaDur.textContent) return;
    ctaDur.textContent = '(' + Math.max(1, Math.round(d / 60)) + ' ' + UNIT + ')';
  }
  // the icon and the button's name say the same thing: what a press does
  function setIcon(playing) {
    apIcon.innerHTML = playing ? PAUSE_SVG : PLAY_SVG;
    if (NAME_PLAY && NAME_PAUSE) playBtn.setAttribute('aria-label', playing ? NAME_PAUSE : NAME_PLAY);
  }
  // A failed load says so, in place of the track, until a load or play succeeds. The status line is
  // always in the page and rendered, empty when all is well, so a screen reader announces the words
  // as they arrive; a repeat failure sets the same words again, so they are cleared first.
  function showError() {
    if (!status || !MESSAGE) return;
    status.textContent = '';
    status.textContent = MESSAGE;
    player.classList.add('is-error');
  }
  function clearError() {
    if (status) status.textContent = '';
    player.classList.remove('is-error');
  }
  function play() {
    // A failed source stays failed: play() then rejects at once and fetches
    // nothing, so the player would be dead until the page reloads. load()
    // clears the error, so a click after a failure (a 404, a dropped
    // connection) retries, from where it stopped.
    if (audio.error) { var t = audio.currentTime; audio.load(); audio.currentTime = t; }
    audio.playbackRate = speeds[speedIdx];
    // a rejected play() (missing file / autoplay policy) must not leave the
    // button showing "pause", nor the element unpaused (the spec leaves
    // `paused` false after a source error; Chromium pauses it itself)
    var p = audio.play();
    setIcon(!audio.paused); // unpaused at once: the name says "pause" before the play event
    if (p && p.catch) p.catch(function () { audio.pause(); setIcon(false); });
  }
  function seekTo(t) {
    var d = duration();
    if (!d) return; // nothing to seek within until the metadata has loaded
    audio.currentTime = Math.max(0, Math.min(t, d));
    updateUI();
  }

  audio.addEventListener('play', function () { setIcon(true); });
  audio.addEventListener('pause', function () { setIcon(false); });
  audio.addEventListener('timeupdate', updateUI);
  audio.addEventListener('loadedmetadata', function () { clearError(); fillBadge(); updateUI(); });
  audio.addEventListener('playing', clearError);
  audio.addEventListener('error', function () { audio.pause(); setIcon(false); showError(); });

  cta.addEventListener('click', function () {
    cta.hidden = true;
    cta.setAttribute('aria-expanded', 'true');
    player.classList.add('is-open');
    // the button that opened the player is gone: focus goes to the one that plays it, not to <body>
    playBtn.focus();
    play();
  });
  playBtn.addEventListener('click', function () { if (audio.paused) play(); else audio.pause(); });
  bar.addEventListener('click', function (e) {
    var r = bar.getBoundingClientRect();
    seekTo(((e.clientX - r.left) / r.width) * duration());
  });
  bar.addEventListener('keydown', function (e) {
    var small = duration() * 0.05, big = duration() * 0.10;
    if (e.key === 'ArrowRight') seekTo(audio.currentTime + small);
    else if (e.key === 'ArrowLeft') seekTo(audio.currentTime - small);
    else if (e.key === 'PageUp') seekTo(audio.currentTime + big);
    else if (e.key === 'PageDown') seekTo(audio.currentTime - big);
    else if (e.key === 'Home') seekTo(0);
    else if (e.key === 'End') seekTo(duration());
    else return;
    e.preventDefault();
  });
  spd.addEventListener('click', function () {
    speedIdx = (speedIdx + 1) % speeds.length;
    (spdVal || spd).textContent = speeds[speedIdx] + '×';
    audio.playbackRate = speeds[speedIdx];
  });

  // The file may have answered before this deferred script ran (preload="metadata"): its
  // events are gone, but the element keeps the outcome.
  if (audio.error) showError();
  else if (audio.readyState >= 1) fillBadge();
  updateUI();
})();
