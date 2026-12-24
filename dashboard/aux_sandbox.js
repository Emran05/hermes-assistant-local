// aux_sandbox.js — the "Sandbox computer" card, last in the Screen tab of the
// Agent page's panel; the live line over the message box while a session runs;
// and the toasts that a session started elsewhere and a waiting request raise.
//
// THE LIVE LINE (#sbx-now) is the page's own (index.html's nowLine): what is
// done, which step, on what. A session outlives the reply that asked for it, so
// it is no step of that turn and stands over the message box, whatever
// conversation is open. The panel is never opened for the owner: the line is
// the button that does it. Its words are the newest step's, so they cannot be
// selected (index.html would offer to ask about them, and they come from a page).
//
// window.hermesSandbox = {v:1, mount(pane), poll()}. aux_agent.js calls
// mount() after every render of the Screen tab, its 4 s poll included, so
// mount() is idempotent: ONE card node lives in this module and is put back
// when the tab was rebuilt around it (the draft in the field, the open list
// and the scroll position live in that node).
//
// NOTHING FROM THE SERVER IS EVER MARKUP. Goal, steps, sites, notes and result
// come from web pages or from a program on this Mac. Every word is written
// with textContent into a node built here with createElement; there is no
// innerHTML in this file, no server text in any attribute, and the picture's
// src is set only to a data: URI that is a PNG by its head and holds base64
// characters only.
//
// READS. POST /api/sandbox/view (everything the card shows) once when the tab
// comes on screen, after the owner's own click, and every 2 s only while a
// session runs AND the conversation or the card's tab is on screen. GET /api/sandbox/state (state
// and counts only) at most every 30 s while the window is visible and only
// once the feature is set up, so neither a start nor a request is silent. No
// timer runs while the window is hidden or before setup.
//
// Never used here: the red dot, "Live", "Controlled the screen", "Undo". Those
// words mean the real Mac.
(function () {
  "use strict";
  var W = (typeof window !== "undefined") ? window : null;
  if (!W || typeof document === "undefined" || W.hermesSandbox) return;
  var doc = document;

  var VIEW_MS = 2000, STATUS_MS = 30000, FIRST_MS = 5000, WAIT_MS = 15000;
  var ENTER_HOLD_MS = 500, TOAST_MS = 9000;
  function set(s) { var o = Object.create(null); s.split(" ").forEach(function (k) { o[k] = true; }); return o; }
  var RUNNING = set("queued starting running waiting stopping");
  var STOPPABLE = set("queued starting running waiting");
  var PICTURE = set("running waiting stopping");         // drawn on the card itself
  var ENDED = set("finished stopped limit stuck failed");
  var USABLE = set("finished limit stuck");

  var S = {
    v: null,                  // the last good view
    err: "",                  // why the last read of it failed
    msg: null,                // {at, text}: the answer to the owner's last click
    busy: Object.create(null),
    shown: false,             // the tab is on screen in a visible window
    talk: false,              // ...and so is the conversation
    live: false,              // the last answer said that a session runs
    seq: 0,
    setup: false,
    at: 0,                    // when the server last said anything about the state
    mark: null,               // the newest run this window started or announced
    open: null,               // the run whose end is still to be said
    starting: false,          // our own Start is on its way
    asked: 0,                 // the newest waiting request this window announced
    jump: false,              // the owner clicked the line: scroll to the card
    pin: null,                // our own session: where the tab stood when the card was put at its top
    shotKey: "", shotBusy: false,
    used: "", holdUntil: 0
  };
  var tView = null, tStatus = null, card = null, N = null, watched = null, L = null;

  // ---- small helpers ---------------------------------------------------------
  function el(tag, part, cls) {
    var e = doc.createElement(tag);
    if (part) e.setAttribute("data-sbx", part);
    if (cls) e.className = cls;
    return e;
  }
  function add(parent) {
    for (var i = 1; i < arguments.length; i++) parent.appendChild(arguments[i]);
    return parent;
  }
  function str(v) { return typeof v === "string" ? v : ""; }
  function num(v) { return typeof v === "number" && isFinite(v) ? v : 0; }
  function list(v) { return Array.isArray(v) ? v : []; }
  function text(e, t) { t = str(t); if (e.textContent !== t) e.textContent = t; }
  function show(e, on) { if (e.hidden === !!on) e.hidden = !on; }
  // a line that is there only when it says something
  function line(e, t) { text(e, t); show(e, !!str(t)); }
  function icon(paths, size) {
    var ns = "http://www.w3.org/2000/svg", s = doc.createElementNS(ns, "svg");
    s.setAttribute("class", "ic"); s.setAttribute("viewBox", "0 0 24 24");
    s.setAttribute("width", String(size)); s.setAttribute("height", String(size));
    s.setAttribute("fill", "none"); s.setAttribute("stroke", "currentColor");
    s.setAttribute("stroke-width", "1.5"); s.setAttribute("aria-hidden", "true");
    s.setAttribute("stroke-linecap", "round"); s.setAttribute("stroke-linejoin", "round");
    paths.forEach(function (d) { var p = doc.createElementNS(ns, "path"); p.setAttribute("d", d); s.appendChild(p); });
    return s;
  }

  // the page's line icons (index.html TURN_ICONS), as paths
  var SCREEN = ["M5 4h14a2 2 0 0 1 2 2v8.5a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2z", "M8.5 20.5h7M12 16.5v4"];
  var PAGE = ["M12 3.6a8.4 8.4 0 1 0 0 16.8 8.4 8.4 0 0 0 0-16.8z", "M3.6 12h16.8M12 3.6c2.6 2.4 2.6 14.4 0 16.8M12 3.6c-2.6 2.4-2.6 14.4 0 16.8"];
  var ICONS = { click: PAGE, type: PAGE, key: PAGE, scroll: PAGE, open_url: PAGE,
    run: ["M5.5 4h13A2.5 2.5 0 0 1 21 6.5v11a2.5 2.5 0 0 1-2.5 2.5h-13A2.5 2.5 0 0 1 3 17.5v-11A2.5 2.5 0 0 1 5.5 4z", "M7 9l3 3-3 3M13 15h4"],
    wait: ["M12 3.5a8.5 8.5 0 1 0 0 17 8.5 8.5 0 0 0 0-17z", "M12 7v5l3 2"] };
  function stepIcon(k) { return icon(Object.prototype.hasOwnProperty.call(ICONS, k) ? ICONS[k] : SCREEN, 16); }

  // -> {ok, status, data}. Never throws; status 0 = no answer. A plain
  // same-origin fetch: the browser itself adds the headers the owner check reads.
  function call(method, what, body) {
    var init = { method: method, headers: {}, credentials: "same-origin", cache: "no-store" }, stop = null, t = null;
    if (method === "POST") {
      init.headers["Content-Type"] = "application/json";
      init.body = JSON.stringify(body || {});
      var n = W.hermesNonce;                               // the planned per-launch secret (F05)
      if (typeof n === "function") { try { n = n(); } catch (e) { n = null; } }
      if (typeof n === "string" && /^[\x21-\x7e]{1,512}$/.test(n)) init.headers["X-Hermes-Nonce"] = n;
    }
    if (typeof AbortController === "function") {
      stop = new AbortController(); init.signal = stop.signal;
      t = setTimeout(function () { stop.abort(); }, WAIT_MS);
    }
    var status = 0;
    return fetch("/api/sandbox/" + what, init).then(function (r) {
      status = r.status || 0;
      return r.json().then(function (d) { return { ok: !!r.ok && !!d && d.ok === true, status: status, data: d || {} }; });
    }).catch(function () { return { ok: false, status: status, data: {} }; })
      .then(function (r) { if (t) clearTimeout(t); return r; });
  }
  function why(r) {
    return str(r.data && r.data.message) ||
      (r.status ? "That did not work. Try again." : "The dashboard did not answer. Try again.");
  }

  // ---- the card --------------------------------------------------------------
  // Layout only, on the page's own tokens; the look comes from the classes the
  // other cards of this tab use.
  function css() {
    if (doc.getElementById("sbx-css")) return;
    var C = "#sbx-card ", s = doc.createElement("style");
    s.id = "sbx-css";
    s.textContent = [
      C + ".body{overflow:visible}",
      C + ".desk-meta{display:block;line-height:18px;overflow-wrap:anywhere;text-wrap:pretty}",
      C + '[data-sbx="line"]:focus{outline:none}',
      // Stop sits beside the state line: always in the same place, never under the picture
      C + '[data-sbx="top"]{display:flex;align-items:center;gap:12px;margin-top:8px;position:relative}',
      C + '[data-sbx="top"] .desk-meta{flex:1;min-width:0;margin:0}',
      // while it works the count is the visible line; this one is read out only
      C + '[data-sbx="line"][data-quiet]{position:absolute;width:1px;height:1px;margin:-1px;overflow:hidden;clip-path:inset(50%);white-space:nowrap}',
      // the state in ink, everything that only explains it muted
      C + ':is([data-sbx="line"],[data-sbx="count"]):not([data-plain]){font-size:13px;line-height:20px;color:var(--ink);font-variant-numeric:tabular-nums}',
      C + ':is(code,[data-sbx="askgoal"]){display:block;margin:8px 0 0;padding:8px 12px;border-radius:var(--radius-sm);background:var(--chip);'
        + "color:var(--ink);overflow-wrap:anywhere}",
      C + "code{font-family:var(--mono);font-size:12px;line-height:18px;-webkit-user-select:all;user-select:all}",
      C + ':is([data-sbx="last"],[data-sbx="result"],[data-sbx="notes"]){margin:8px 0 0;color:var(--ink)}',
      C + ':is([data-sbx="last"],[data-sbx="askgoal"],[data-sbx="result"],[data-sbx="notes"]){font-size:13px;line-height:20px;overflow-wrap:anywhere;text-wrap:pretty}',
      C + ':is([data-sbx="askgoal"],[data-sbx="result"],[data-sbx="fullgoal"]){white-space:pre-wrap}',
      C + '[data-sbx="goal"]{display:-webkit-box;-webkit-box-orient:vertical;-webkit-line-clamp:3;overflow:hidden}',
      C + '[data-sbx="notes"]{padding:0 0 0 16px}',
      C + '[data-sbx="result"]{max-height:320px;overflow-y:auto}',
      C + '[data-sbx="asktitle"]{color:var(--ink)}',
      // more below the edge: the page's own cue (scrollCue sets data-more)
      C + ":is(ol,[data-sbx=\"result\"])[data-more]{-webkit-mask-image:linear-gradient(to bottom,#000 calc(100% - 20px),transparent);"
        + "mask-image:linear-gradient(to bottom,#000 calc(100% - 20px),transparent)}",
      C + '[data-sbx="ask"]{padding-bottom:16px;margin-bottom:16px;border-bottom:1px solid var(--hairline)}',
      C + '[data-sbx="row"]{display:flex;flex-wrap:wrap;gap:8px;margin-top:12px}',
      C + '.desk-compose [data-sbx="row"]{margin-top:0;flex-wrap:nowrap;align-items:flex-start}',
      C + '[data-sbx="limits"]{flex:1;min-width:0;margin:0}',
      C + ".desk-compose textarea{min-height:62px}",
      C + ".desk-preview{margin-top:8px;min-height:0;aspect-ratio:4/3;border:1px solid var(--hairline)}",
      C + ".desk-preview img{max-height:none}",
      C + "details{margin-top:8px}",
      C + "summary{display:inline-flex;align-items:center;gap:8px;min-height:32px;cursor:pointer;list-style:none;"
        + "font-size:12px;font-weight:500;color:var(--muted);border-radius:var(--radius-xs)}",
      C + "summary:hover{color:var(--ink)}",
      C + "summary::-webkit-details-marker{display:none}",
      C + "summary .ic{width:16px;height:16px;transition-property:transform;transition-duration:var(--d-micro,150ms);transition-timing-function:var(--ease-out,ease-out)}",
      C + "details[open] summary .ic{transform:rotate(90deg)}",
      C + "ol{list-style:none;margin:4px 0 0;padding:0;max-height:280px;overflow-y:auto}",
      // the page's rows (.ts), with an icon column as wide as this panel allows
      C + ".ts{grid-template-columns:16px minmax(0,1fr);column-gap:8px}",
      C + ".ts-got{white-space:normal;line-height:18px}",
      // the live line: the transcript's column, one press wide
      "#sbx-now{display:block;flex:none;min-width:0;min-height:0;margin:0 var(--beside);padding:0 8px 0 0;border:0;background:none;"
        + "border-radius:var(--radius-sm);text-align:left;font-weight:400;overflow:hidden;-webkit-user-select:none;user-select:none}",
      "#sbx-now:hover{background:var(--chip)}",
      // last: the display rules above are as specific as this one
      "#sbx-card[hidden]," + C + "[hidden]{display:none}"
    ].join("");
    doc.head.appendChild(s);
  }

  function button(part, words, cls, fn) {
    var b = el("button", part, cls || "");
    b.type = "button"; b.textContent = words;
    b.addEventListener("click", fn);
    return b;
  }

  function build() {
    css();
    var n = N = {}, f;
    card = el("section", "", "card glass desk-card");
    card.id = "sbx-card"; card.hidden = true;
    var body = el("div", "", "body"), head = el("div", "", "desk-h");
    add(head, icon(["M5 4.5h14a2 2 0 0 1 2 2v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-11a2 2 0 0 1 2-2z", "M3 9h18"], 16), doc.createTextNode("Sandbox computer"));

    n.line = el("div", "line", "desk-meta");
    n.line.setAttribute("role", "status"); n.line.setAttribute("aria-live", "polite");
    n.line.tabIndex = -1;
    n.count = el("div", "count", "desk-meta");
    n.stop = button("stop", "Stop", "", stop);
    n.top = add(el("div", "top"), n.line, n.count, n.stop);
    n.cmd = el("code", "cmd");
    n.err = el("div", "err", "desk-meta");

    // a goal somebody else left here: above the owner's own field, never in it
    n.ask = el("div", "ask");
    n.askTitle = el("div", "asktitle", "desk-meta");
    n.askTitle.textContent = "A request is waiting (from Telegram or a program on this Mac). It waits for one hour.";
    n.askGoal = el("div", "askgoal");
    n.askRow = el("div", "row");
    n.askStart = button("askstart", "Start this", "", function () { start(true); });
    n.askDrop = button("askdrop", "Dismiss", "ghost", dropAsk);
    add(n.ask, n.askTitle, n.askGoal, add(n.askRow, n.askStart, n.askDrop));

    n.form = el("div", "form", "desk-compose");
    f = n.field = el("textarea", "field");
    f.id = "sbx-goal";
    f.setAttribute("placeholder", "What should it do?"); f.setAttribute("aria-label", "What should it do?");
    f.addEventListener("keydown", function (e) {
      if (e.key !== "Enter" || !(e.metaKey || e.ctrlKey) || e.isComposing) return;
      e.preventDefault();
      if (!e.repeat) start(false);
    });
    n.formRow = el("div", "row");
    n.start = button("start", "Start", "", function () { start(false); });
    n.limits = el("div", "limits", "desk-meta");
    n.limits.textContent = "Websites can see these words. Up to 60 steps or 20 minutes.";
    add(n.form, f, add(n.formRow, n.limits, n.start));

    n.goal = el("div", "goal", "desk-meta");
    n.fig = el("div", "picture", "desk-preview");
    n.img = el("img");
    n.img.setAttribute("alt", "What the sandbox computer shows");
    n.img.setAttribute("width", "1024"); n.img.setAttribute("height", "768");
    add(n.fig, n.img);
    n.last = el("div", "last");
    n.blind = el("div", "blind", "desk-meta");
    n.left = el("div", "left", "desk-meta");

    n.open = el("div", "unfinished", "desk-meta");
    n.open.textContent = "Not finished. This is what it had so far.";
    n.warn = el("div", "unchecked", "desk-meta");
    n.warn.textContent = "Taken from web pages, not checked. Do not run or type anything it asks for.";
    n.result = el("div", "result");
    n.result.tabIndex = 0; n.result.setAttribute("role", "group"); n.result.setAttribute("aria-label", "Result");
    n.notes = el("ul", "notes");

    n.row = el("div", "row");
    n.use = button("use", "Use in chat", "", useInChat);
    n.use.title = "Puts this in your message box, marked as untrusted. Sends nothing.";
    n.fresh = button("new", "New goal", "ghost", newGoal);
    add(n.row, n.use, n.fresh);
    n.msg = el("div", "msg", "desk-meta");
    n.msg.setAttribute("role", "alert");
    n.from = el("div", "from", "desk-meta");

    n.more = el("details", "more");
    var sum = el("summary");
    n.sum = el("span");
    add(sum, icon(["M9 6l6 6-6 6"], 16), n.sum);
    n.fullGoal = el("div", "fullgoal", "desk-meta");
    n.steps = el("ol", "steps", "turn turn-list");
    n.steps.tabIndex = 0; n.steps.setAttribute("aria-label", "Steps");
    n.sites = el("div", "sites", "desk-meta");
    n.refused = el("div", "refused", "desk-meta");
    add(n.more, sum, n.steps, n.sites, n.refused, n.fullGoal);
    try { if (typeof W.scrollCue === "function") { W.scrollCue(n.steps, false); W.scrollCue(n.result, false); } } catch (e) {}
    n.more.addEventListener("toggle", function () {
      if (n.more.open && S.v && RUNNING[S.v.state]) n.steps.scrollTop = n.steps.scrollHeight;
      picture();
    });

    add(body, head, n.top, n.cmd, n.err, n.ask, n.form, n.goal, n.fig, n.last, n.blind,
      n.left, n.open, n.warn, n.result, n.notes, n.row, n.msg, n.from, n.more);
    add(card, body);     // (a held Space or Enter is one press: index.html's rule for every button)
  }

  // hidden characters made visible, by the page's one reachable copy of that rule
  function shape(t) {
    try { return String(W.hermesGitHub.markHidden(t)); } catch (e) { return t; }
  }

  function paint() {
    if (!card) return;
    var v = S.v, n = N;
    if (!v) {
      show(card, !!S.err);
      if (S.err) {
        [n.top, n.cmd, n.ask, n.form, n.goal, n.fig, n.last, n.blind, n.left, n.open, n.warn, n.result,
          n.notes, n.row, n.msg, n.from, n.more].forEach(function (e) { show(e, false); });
        line(n.err, S.err);
      }
      return;
    }
    var had = doc.activeElement && card.contains(doc.activeElement) ? doc.activeElement : null, seen = !!had && inView(had);
    if (S.pin !== null && S.shown && Math.abs(card.parentNode.scrollTop - S.pin) > 2) S.pin = null;    // the owner scrolled
    var st = v.state, run = !!RUNNING[st], ended = !!ENDED[st], work = st === "running", ready = st === "ready";
    if (S.painted !== st + "/" + num(v.run)) { S.painted = st + "/" + num(v.run); S.msg = null; }
    if (S.run !== num(v.run)) {                    // another session: nothing of the last one stays
      S.run = num(v.run); S.shotKey = ""; S.used = "";
      n.img.removeAttribute("src"); n.more.open = false; n.steps.textContent = "";
    }
    show(card, true);
    show(n.top, true);

    n.line.toggleAttribute("data-quiet", work);
    n.line.toggleAttribute("data-plain", !run && !ended);       // before a session the line only explains
    line(n.line, work ? "Working" : v.line);
    line(n.count, work ? v.line : "");
    line(n.cmd, v.cmd);
    line(n.err, S.err);

    var ask = !run && v.ask && typeof v.ask === "object" && str(v.ask.goal) ? v.ask : null;    // above an old result too
    show(n.ask, !!ask);
    text(n.askGoal, ask ? shape(ask.goal) : "");
    show(n.form, ready);

    line(n.goal, run || ended ? shape(str(v.goal)) : "");
    line(n.last, work || st === "waiting" ? v.last : "");
    line(n.blind, run && v.text_only === true ? "This model cannot see pictures, so it reads the text of the page."
      + (v.see === false ? " It cannot see everything on the screen this time." : "") : "");
    line(n.left, v.left !== true ? "" : v.left_long === true ? "The computer is still there. Restart OrbStack."
      : "The computer is not gone yet. It should end by itself within 22 minutes.");

    var res = ended ? str(v.result) : "", notes = ended && !res ? list(v.notes).filter(str) : [];
    show(n.open, !!res && v.result_open === true);
    show(n.warn, !!res || notes.length > 0);
    line(n.result, res);
    show(n.notes, notes.length > 0);
    fill(n.notes, notes, function () { return el("li"); }, function (li, t) { text(li, t); });

    show(n.stop, !!STOPPABLE[st]);
    show(n.use, !!USABLE[st] && v.can_use === true);
    show(n.fresh, ended);
    n.fresh.className = n.use.hidden ? "" : "ghost";            // alone it is the one action there is
    show(n.row, ended);
    line(n.from, run || ended ? v.from_line : "");

    trail(v, run || ended);
    picture();
    message();

    // the control that had the focus is gone: the next one has it
    var moved = !!had && !!had.closest("[hidden]");
    if (moved) focusOn([n.stop, n.use, n.fresh, n.field, n.line]);
    if (!S.shown) return;
    if (S.jump || S.pin !== null) reveal();
    // what has the focus now is on screen, unless the owner is reading something else
    if (moved && (seen || S.jump || S.pin !== null)) near(doc.activeElement);
    if (S.pin !== null) S.pin = ended ? null : card.parentNode.scrollTop;
    S.jump = false;
  }

  // one node per entry, kept across reads, so a selection and a scroll survive
  function fill(host, rows, make, write) {
    var i, kids = host.children;
    while (kids.length > rows.length) { host.removeChild(host.lastElementChild); kids = host.children; }
    for (i = 0; i < rows.length; i++) {
      if (!kids[i]) { host.appendChild(make(rows[i])); kids = host.children; }
      write(kids[i], rows[i], i);
    }
  }
  function trail(v, on) {
    var n = N, rows = list(v.steps).filter(function (s) { return s && typeof s === "object"; });
    var sites = list(v.sites).filter(str), no = list(v.refused).filter(function (r) { return r && str(r.h); });
    var refused = Math.max(num(v.refused_n), no.length), goal = str(v.goal);
    var trace = rows.length > 0 || sites.length > 0 || refused > 0, long = goal.length > 120;    // the card shows three lines of it
    show(n.more, on && (trace || long));
    if (n.more.hidden) return;
    text(n.sum, trace ? "Steps and sites" : "The whole goal");
    line(n.fullGoal, long ? (trace ? "Goal: " : "") + shape(goal) : "");
    var end = n.steps.scrollHeight - n.steps.scrollTop - n.steps.clientHeight < 24;
    show(n.steps, rows.length > 0);
    fill(n.steps, rows, function (s) {
      return add(el("li", "", "ts"), stepIcon(s.k), el("span", "", "ts-a"), add(el("span", "", "ts-src"), el("span", "", "ts-got bad")));
    }, function (li, s) {
      text(li.children[1], str(s.words));
      show(li.lastElementChild, s.ok === false);
      text(li.lastElementChild.firstElementChild, s.ok === false ? str(s.why) || "It did not work." : "");
    });
    if (end && RUNNING[v.state]) n.steps.scrollTop = n.steps.scrollHeight;    // follow, unless scrolled back
    line(n.sites, sites.length ? "Sites: " + sites.join(", ") : "");
    line(n.refused, refused ? "Refused: " + refused + (no.length ? " (" + no.map(function (r) {
      return r.h + (str(r.why) ? ", " + r.why : "");
    }).join("; ") + ")" : "") : "");
  }

  // The newest picture. On the card while it works; with the steps once it
  // ended, and then fetched only when that list is open.
  var PNG = /^data:image\/png;base64,iVBORw0KGgo[A-Za-z0-9+\/]+={0,2}$/;
  function picture() {
    var v = S.v, n = N;
    if (!v) return;
    var live = !!PICTURE[v.state], home = live ? n.goal.parentNode : n.more, at = live ? n.last : n.steps;
    if (n.fig.parentNode !== home) home.insertBefore(n.fig, at);
    var can = typeof v.shot === "number" && (live || (!!ENDED[v.state] && n.more.open));
    var key = num(v.run) + ":" + v.shot, k = v.shot, has = !!n.img.getAttribute("src");
    show(n.img, has);
    // its place is kept while the first one is on its way, so nothing jumps
    show(n.fig, has ? live || !!ENDED[v.state] : can && S.shotKey !== key);
    if (!can || S.shotBusy || !S.shown) return;
    if (S.shotKey === key) return;
    S.shotBusy = true;
    call("POST", "shot", { n: k }).then(function (r) {
      S.shotBusy = false;
      if (!r.status || !S.v || num(S.v.run) + ":" + k !== key) return;   // no answer, or another session by now: the next read asks
      if (r.ok && r.data.n === k && PNG.test(str(r.data.uri))) n.img.setAttribute("src", r.data.uri);
      S.shotKey = key;                                          // answered: not asked for again
      picture();
    });
  }

  function message() {
    var n = N, m = S.msg, row = !m ? null : m.at === "ask" ? n.askRow : m.at === "form" ? n.formRow : m.at === "top" ? n.top : n.row;
    if (row && n.msg.parentNode !== row.parentNode || row && n.msg.previousSibling !== row)
      row.parentNode.insertBefore(n.msg, row.nextSibling);
    line(n.msg, m ? m.text : "");
  }
  function focusOn(nodes) {
    for (var i = 0; i < nodes.length; i++) {
      if (nodes[i].closest("[hidden]")) continue;
      try { nodes[i].focus({ preventScroll: true }); } catch (e) {}
      return;
    }
  }
  function reveal() {
    var p = card.parentNode;
    try { p.scrollTop += card.getBoundingClientRect().top - p.getBoundingClientRect().top; } catch (e) {}
  }
  function inView(e) {
    var p = card.parentNode.getBoundingClientRect(), b = e.getBoundingClientRect();
    return b.bottom > p.top && b.top < p.bottom;
  }
  function near(e) {
    var p = card.parentNode;
    try { p.scrollTop += Math.max(0, e.getBoundingClientRect().bottom + 16 - p.getBoundingClientRect().bottom); } catch (x) {}
  }

  // ---- what the owner does ----------------------------------------------------
  // One press at a time per button; the card is read again whatever the answer.
  function press(btn, at, what, body, then) {
    var key = btn.getAttribute("data-sbx");
    if (S.busy[key]) return null;
    S.busy[key] = true; S.msg = null;
    btn.setAttribute("aria-busy", "true");               // not `disabled`: that drops the focus
    message();
    return call("POST", what, body).then(function (r) {
      S.busy[key] = false; btn.removeAttribute("aria-busy");
      if (!r.ok) S.msg = { at: at, text: why(r) };
      then(r);
    });
  }
  function start(fromAsk) {
    if (S.starting || !S.v) return;
    var ask = S.v.ask, draft = N.field.value;
    if (fromAsk && !(ask && str(ask.id))) return;
    S.starting = true;
    if (!press(fromAsk ? N.askStart : N.start, fromAsk ? "ask" : "form", "start", fromAsk ? { ask: ask.id } : { goal: draft }, function (r) {
      S.starting = false;
      if (r.ok) {
        S.mark = S.open = num(r.data.run);               // our own: nothing to announce
        S.startedAt = Date.now();
        S.jump = true; S.pin = card.parentNode.scrollTop;         // the card stays in view until the owner scrolls
        if (!fromAsk && N.field.value === draft) N.field.value = "";
      } else {
        message();
        if (!fromAsk) focusOn([N.field]);
      }
      read();
    })) S.starting = false;
  }
  function stop() {
    // Stop has just taken Start's place and its focus: a second click or Enter
    // of the same gesture is not a Stop
    if (Date.now() - (S.startedAt || 0) < 600) return;
    press(N.stop, "top", "stop", {}, read);
  }
  function dropAsk() {
    press(N.askDrop, "ask", "dismiss", { ask: true }, function (r) {
      if (r.ok) focusOn([N.field, N.fresh, N.line]);
      read();
    });
  }
  function newGoal() {
    var v = S.v, back = v && v.from === "page" && !str(v.result) ? str(v.goal) : "";    // it brought nothing: the words are not typed again
    press(N.fresh, "row", "dismiss", { session: true }, function (r) {
      if (r.ok && back && !N.field.value.trim()) N.field.value = back;
      read().then(function () {
        if (!r.ok) return;
        focusOn([N.field]);
        if (back && N.field.value === back) N.field.select();            // typing replaces them
      });
    });
  }
  // The text comes from the server, fenced as data. It goes under the draft in
  // the message box and stays there: only the owner sends it.
  function useInChat() {
    var box = doc.getElementById("input");
    if (box && S.used && box.value.indexOf(S.used) >= 0) { toChat(box); return; }
    press(N.use, "row", "use", {}, function (r) {
      var t = str(r.data.text);
      box = doc.getElementById("input");
      if (!r.ok || !t || !box) {
        if (r.ok) S.msg = { at: "row", text: "That did not work. Try again." };
        message();
        return;
      }
      toChat(box);
      box.value = box.value.trim() ? box.value.replace(/\s+$/, "") + "\n\n" + t : t;
      S.used = t.trim();
      if (typeof autosize === "function") { try { autosize(box); } catch (e) {} }
      box.scrollTop = box.scrollHeight;
      S.holdUntil = Date.now() + ENTER_HOLD_MS;
    });
  }
  // A key press already on its way must not send it. Caught above the box, so
  // the order of the listeners on the box itself does not matter.
  doc.addEventListener("keydown", function (e) {
    if (e.key !== "Enter" || Date.now() >= S.holdUntil || !e.target || e.target.id !== "input") return;
    e.preventDefault(); e.stopImmediatePropagation();
  }, true);
  function toChat(box) {
    if (typeof openChat === "function") { try { openChat(); } catch (e) {} }
    // the panel lies over the message box (aux_agent.js: .open is that, never the one beside it)
    var x = doc.querySelector("#agent-rail.open") && doc.getElementById("ag-railbtn");
    if (x) { try { x.click(); } catch (e) {} }
    try { box.focus(); box.setSelectionRange(box.value.length, box.value.length); } catch (e) {}
  }

  // ---- the live line -----------------------------------------------------------
  function talk() {
    var m = doc.getElementById("msgs");
    return !doc.hidden && !!m && typeof nowLine === "function" && m.getClientRects().length > 0;
  }
  function now() {
    var v = S.v, st = v ? v.state : "", on = !!RUNNING[st] && typeof nowLine === "function";
    if (!on && !L) return;
    var at = doc.querySelector(".chat>.composer"), put = on && at && !(L && L.btn.isConnected), stick = null;
    if (put || !on) { try { stick = chatStick(); } catch (e) {} }        // a reader at the end stays there
    if (!on) {
      var had = L.btn.contains(doc.activeElement);
      L.btn.remove(); L = null;
      if (had) focusOn([doc.getElementById("input")]);
    } else {
      if (!L) {
        css();
        L = nowLine(); L.at = "";
        // never put(): the figure belongs to the turn, this line has its icon
        L.box.appendChild(icon(SCREEN, 20));
        L.btn = button("", "", "", open);
        L.btn.id = "sbx-now"; L.btn.title = "Show its screen";
        L.btn.appendChild(L.el);
      }
      if (put) at.parentNode.insertBefore(L.btn, at);
      var work = st === "running", say = work ? "Using the sandbox computer" : st === "starting" ? "Starting the sandbox computer" : "Sandbox computer";
      L.set({ fig: work || st === "starting" ? "screen" : "waiting", say: say,
        got: work ? "step " + Math.max(1, num(v.step)) + " of " + num(v.steps_max) : "", on: work ? str(v.last) : str(v.line) });
      L.el.querySelector(".tn-on").removeAttribute("title");             // (server text stays out of attributes)
      if (L.at !== st) { L.at = st; if (!S.shown && typeof turnSay === "function") turnSay(work || st === "starting" ? say : say + ". " + str(v.line)); }
    }
    if (stick) stick();
    if ((put || !on) && typeof toastPlace === "function") toastPlace();   // a toast that is up stands above it
  }

  // ---- a start is never silent --------------------------------------------------
  function onScreen(part) {
    if (!S.shown || !card || card.hidden) return false;
    var p = card.parentNode.getBoundingClientRect();
    if (!p.height) return true;                          // no layout to ask
    // its state line (or the request with its buttons) has to be there, not only the edge of the card
    return N[part].getBoundingClientRect().bottom <= p.bottom && card.getBoundingClientRect().bottom > p.top;
  }
  function open() {
    S.jump = true;
    if (typeof openChat === "function") { try { openChat(); } catch (e) {} }
    // "desktop" is the page's name for "Agent, with its Screen tab open"
    if (typeof W.setView === "function") { try { W.setView("desktop"); } catch (e) {} }
    check();
    if (S.shown && S.v) paint();
  }
  function say(words, part) {
    if (onScreen(part || "top")) return;
    var t = words + " Click to open it.";
    if (typeof toastGo === "function") toastGo(t, TOAST_MS, open, "Open the sandbox computer");
  }
  // Every answer that carries the state comes through here, once it is painted.
  function follow(s) {
    if (S.starting || doc.hidden) return;                // the next read says it
    var run = num(s.run), live = !!RUNNING[s.state], ended = !!ENDED[s.state];
    // the first answer of this page, or the dashboard restarted and counts from 0
    if (S.mark === null || run < S.mark) S.mark = live ? run - 1 : run;
    if (live) {
      if (run > S.mark) {
        if (s.state === "queued") return;                // approved, not started: said when it starts
        S.mark = S.open = run;
        if (!talk()) say("The sandbox computer has started.");
      } else if (S.open === null) S.open = run;
      return;
    }
    var news = ended && (S.open !== null || run > S.mark);
    S.open = null; S.mark = run;
    // the card's own word: with an open end its line says "Stopped"
    if (news) return say("The sandbox computer has " + (s.state === "finished" && s.result_open !== true ? "finished." : "stopped."));
    // once per request, not while a session runs, and with the tab open not before it is drawn
    var asked = num(s.asked);
    if (!asked || asked === S.asked || (S.shown && S.v && num(S.v.asked) !== asked)) return;
    S.asked = asked;
    say("A request is waiting for the sandbox computer.", "ask");
  }

  // ---- reads --------------------------------------------------------------------
  function read() {
    clearTimeout(tView); tView = null;
    var seq = ++S.seq;
    return call("POST", "view").then(function (r) {
      if (seq !== S.seq) return;                         // a newer one is on its way
      var good = r.ok && typeof r.data.state === "string";
      if (good) { S.v = r.data; S.err = ""; S.setup = r.data.setup === true; S.at = Date.now(); S.live = !!RUNNING[r.data.state]; }
      else if (r.status === 404) { S.v = null; S.err = ""; S.setup = false; }     // this dashboard has no such thing
      else S.err = str(r.data.message) || (S.v ? "Could not refresh this: " : "Could not load this: ") +
        (r.status ? "the dashboard gave an error." : "the dashboard did not answer.");
      paint();
      now();
      if (good) follow(r.data);
      again();
    });
  }
  function status() {
    clearTimeout(tStatus); tStatus = null;
    S.at = Date.now();
    return call("GET", "state").then(function (r) {
      if (r.ok && typeof r.data.state === "string") {
        S.setup = r.data.setup === true; S.at = Date.now(); S.live = !!RUNNING[r.data.state];
        follow(r.data);
        if (!S.shown && (S.live || L) && talk() && (!S.v || S.v.state !== r.data.state || num(S.v.run) !== num(r.data.run))) { read(); return; }
        if (S.shown && S.v && (S.v.state !== r.data.state || num(S.v.run) !== num(r.data.run) || num(S.v.asked) !== num(r.data.asked))) { read(); return; }
      } else if (r.status === 404) S.setup = false;
      again();
    });
  }
  function again() {
    clearTimeout(tView); tView = null;
    clearTimeout(tStatus); tStatus = null;
    if (doc.hidden) return;
    if ((S.shown || talk()) && S.v && RUNNING[S.v.state]) tView = setTimeout(function () { check(); if (S.shown || talk()) read(); }, VIEW_MS);
    if (S.setup) tStatus = setTimeout(status, Math.max(0, STATUS_MS - (Date.now() - S.at)));
  }
  // are the tab and the conversation on screen now? The tab coming on screen is
  // one read, the conversation too while a session runs; both going ends them
  function check() {
    var p = card && card.parentNode;
    var here = !doc.hidden && !!p && p.isConnected && p.getClientRects().length > 0;
    var t = talk(), back = t && !S.talk && S.live, same = here === S.shown;
    S.talk = t;
    if (same && !back) return;
    S.shown = here;
    if (here || back) read(); else again();
  }

  function mount(pane) {
    if (!pane || !pane.appendChild) return;
    if (!card) build();
    if (card.parentNode !== pane) pane.appendChild(card);
    if (watched !== pane && typeof ResizeObserver === "function") {
      watched = pane;
      // the tab, the page or the panel around it opened or closed: its box says so
      try { new ResizeObserver(check).observe(pane); } catch (e) {}
    }
    check();
  }

  try { new ResizeObserver(check).observe(doc.getElementById("msgs")); } catch (e) {}

  doc.addEventListener("visibilitychange", function () {
    check();
    if (doc.hidden) again();
    else if (S.mark === null && S.booted) status();
    else if (S.booted) again();
  });
  setTimeout(function () {
    S.booted = true;
    if (doc.hidden) return;
    if (S.mark === null) status(); else again();
  }, FIRST_MS);

  W.hermesSandbox = {
    v: 1, mount: mount,
    poll: function () { check(); return S.shown ? read() : status(); }
  };
})();
