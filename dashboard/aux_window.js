/* aux_window.js — tell the native shell where the window can be dragged.
 *
 * The app's main window is .fullSizeContentView with a hidden, transparent
 * title bar and a WKWebView as its entire contentView, and WebKit ignores
 * Electron's `-webkit-app-region: drag`, so without this file no pixel of the
 * page starts a window drag. HermesWebView (app/main.swift) does the dragging;
 * it needs ONE band and the rectangles inside it that must not drag, in CSS
 * pixels with a top-left origin (what getBoundingClientRect() returns).
 *
 * The band is the window's top --strip-h, full width: the sidebar's own top
 * row, its button (which stands there on its own when the sidebar is closed)
 * and every page's .pstrip. Swift tests a press against these rectangles
 * BEFORE the page hears of it, so a control in the band that is not listed is
 * a dead control. That sets the rules here:
 *   - look everywhere, not in one element: the sidebar, the page strip, and
 *     whatever is open over them. What a hit test does not find on top (under a
 *     sheet, scrolled under the strip, hidden) is left out;
 *   - an open sheet, pop-out or menu is listed whole. One that covers the
 *     window from edge to edge (first-run setup, the GitHub review) is a page
 *     of its own: only its controls are listed, or the window could not be
 *     moved until it closes;
 *   - a menu or a results list closes at the next press anywhere, so while one
 *     is open the whole band is the page's. The dimmed ground beside a pop-out
 *     closes it too, but the window's top row still moves the window there;
 *   - what is pressed may not be there afterwards (a Settings title moves over
 *     for the sidebar it brings back, the ground beside that sidebar goes with
 *     it). The second press of a double click lands where it was, and on empty
 *     ground it would zoom the window: that spot stays the page's for a moment;
 *   - measure when the pointer comes near the band, which is always before a
 *     press on it, and when something it may already rest on can have moved.
 *     Nothing here follows the page's own repaints, so a streamed reply costs
 *     nothing, and the one timer is the moment after a click in the band.
 *
 * In a browser (or the Quick Ask popover) the bridge is absent and this no-ops.
 */
(function () {
  var mh = window.webkit && window.webkit.messageHandlers
        && window.webkit.messageHandlers.hermesWindow;
  if (!mh) return;
  var D = document, HTML = D.documentElement;

  var PANEL = '[role=dialog],[role=alertdialog],[role=menu],[role=listbox],.toast';
  var MENU = '[role=menu],[role=listbox],#cvfind';      // closed by a press outside it
  var HIT = 'a,button,input,select,textarea,summary,label,audio,video,iframe,' +
    '[role=button],[role=link],[role=tab],[role=option],[role=menuitem],[role=menuitemcheckbox],' +
    '[role=menuitemradio],[role=checkbox],[role=radio],[role=switch],[role=slider],[role=textbox],' +
    '[contenteditable]:not([contenteditable=false]),[onclick],[draggable=true],' +
    // -1 is a place a script puts focus (a title, a page), not a control
    '[tabindex]:not([tabindex="-1"]),.cs-item,[data-nodrag]';
  // a control a strip gets later with none of those marks still shows a hand
  var HAND = /pointer|text|grab|move|resize/;
  var BAND = 52;            // --strip-h, when the page does not say
  var NEAR = 92;            // px from the window's top that count as "near the band"
  var PAD = 4;              // small buttons take a press a few px outside their box (::after)
  var MOST = 40;            // rectangles in one report
  var TWICE = 500;          // ms a pressed spot is kept: a double click's own time
  var SPOT = 8;             // ...and px round it

  function strips() { return D.querySelectorAll('.side-top,.pstrip'); }

  // el's box clipped to the band, or null when none of it is on top there
  var AT = [.5, .15, .85];
  function onTop(el, W, H) {
    var r = el.getBoundingClientRect();
    var x = Math.max(r.left, 0), y = Math.max(r.top, 0);
    var w = Math.min(r.right, W) - x, h = Math.min(r.bottom, H) - y, i, j, t;
    if (!(w > 0 && h > 0)) return null;
    for (i = 0; i < 3; i++) for (j = 0; j < 3; j++) {
      t = D.elementFromPoint(x + w * AT[i], y + h * AT[j]);
      if (t && (t === el || el.contains(t))) return { x: x, y: y, w: w, h: h };
    }
    return null;
  }
  // left to right; rectangles that touch, or sit within `gap`, become one: in a
  // band this low there is no room to grab the window between two neighbours
  function join(list, gap) {
    var out = [];
    list.sort(function (a, b) { return a.x - b.x || a.y - b.y; });
    list.forEach(function (r) {
      var p = out[out.length - 1];
      if (!p || r.x > p.x + p.w + gap) { out.push(r); return; }
      var x2 = Math.max(p.x + p.w, r.x + r.w), y2 = Math.max(p.y + p.h, r.y + r.h);
      p.y = Math.min(p.y, r.y); p.w = x2 - p.x; p.h = y2 - p.y;
    });
    return out;
  }
  function measure() {
    var W = Math.round(window.innerWidth || 0);
    var H = Math.round(parseFloat(getComputedStyle(HTML).getPropertyValue('--strip-h'))) || BAND;
    if (W <= 0) return null;
    var band = { x: 0, y: 0, w: W, h: H }, taken = [], rects = held ? [{ x: held.x, y: held.y, w: held.w, h: held.h }] : [], gap;
    var menu = Array.prototype.filter.call(D.querySelectorAll(MENU), function (el) {
      return el.getClientRects().length > 0 && getComputedStyle(el).visibility !== 'hidden'; })[0];
    if (menu) {
      watch(menu);                                        // the band is the window's again when it closes
      return { action: 'dragRegions', band: band, nodrag: [{ x: 0, y: 0, w: W, h: H }] };
    }
    function add(el) {
      for (var i = 0; i < taken.length; i++) if (taken[i].contains(el)) return;
      var b = onTop(el, W, H);
      if (!b || el.querySelector('.pstrip')) return;      // a page is not a control
      taken.push(el);
      var x = Math.max(0, Math.floor(b.x - PAD)), y = Math.max(0, Math.floor(b.y - PAD));
      rects.push({ x: x, y: y, w: Math.min(W, Math.ceil(b.x + b.w + PAD)) - x,
                   h: Math.min(H, Math.ceil(b.y + b.h + PAD)) - y });
    }
    D.querySelectorAll(PANEL).forEach(function (el) {
      var r = el.getBoundingClientRect();
      if (r.left > 0 || r.right < W) add(el);
    });
    D.querySelectorAll(HIT).forEach(add);
    strips().forEach(function (s) {
      if (!onTop(s, W, H)) return;
      s.querySelectorAll('*').forEach(function (el) {
        if (HAND.test(getComputedStyle(el).cursor)) add(el);
      });
    });
    rects = join(rects, 0);
    for (gap = 8; rects.length > MOST; gap *= 2) rects = join(rects, gap);
    return { action: 'dragRegions', band: band, nodrag: rects };
  }

  var last = '', waiting = false, held = null, letGo = 0;
  function post() {
    waiting = false;
    var msg = measure(), key = msg && JSON.stringify(msg);
    if (!msg || key === last) return;                     // the shell also writes each report to a file
    last = key;
    try { mh.postMessage(msg); } catch (e) {}
  }
  function schedule() {
    if (waiting) return;
    waiting = true;
    requestAnimationFrame(post);
  }

  function on(type, reach) {
    D.addEventListener(type, function (e) { if (e.clientY < reach) schedule(); }, { capture: true, passive: true });
  }
  on('pointermove', NEAR);
  // the engine sends this one when the page changed under a pointer at rest;
  // only inside the band, so a reply streaming just below it stays free
  on('mouseover', BAND);
  D.addEventListener('click', function (e) {
    if (!e.detail || e.clientY >= BAND) return;            // 0: the keyboard's own click
    var x = Math.max(0, Math.floor(e.clientX - SPOT)), y = Math.max(0, Math.floor(e.clientY - SPOT));
    held = { x: x, y: y, w: Math.ceil(e.clientX + SPOT) - x, h: Math.min(BAND, Math.ceil(e.clientY + SPOT)) - y };
    clearTimeout(letGo);
    letGo = setTimeout(function () { held = null; schedule(); }, TWICE);
  }, { capture: true, passive: true });
  ['click', 'focusin', 'animationend', 'hermes:animend'].forEach(function (n) {
    D.addEventListener(n, schedule, { capture: true, passive: true });
  });
  ['resize', 'hermes:side', 'focus', 'load'].forEach(function (n) { window.addEventListener(n, schedule); });
  D.addEventListener('visibilitychange', function () { if (!D.hidden) schedule(); });

  // sheets, pop-outs, the right-click menu and the toast are children of
  // <body>; they open and close by [hidden] or a class. A menu inside a page is
  // watched from the first time it is found open (measure)
  var mo = new MutationObserver(function (recs) {
    recs.forEach(function (r) { if (r.type === 'childList') Array.prototype.forEach.call(r.addedNodes, watch); });
    schedule();
  });
  function watch(n) {
    if (n.nodeType === 1 && !/^(script|style|link)$/i.test(n.tagName))
      mo.observe(n, { attributes: true, attributeFilter: ['hidden', 'class', 'open'] });
  }
  if (D.body) {
    mo.observe(D.body, { childList: true });
    Array.prototype.forEach.call(D.body.children, watch);
  }
  schedule();
})();
