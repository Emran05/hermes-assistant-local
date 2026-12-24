// aux_metrics.js — Vitals strip (P1.5 Metrics Baseline).
//
// Auto-served at /aux_metrics.js.  Loaded AFTER /expand.js so it can wrap the
// existing Console poller (window.loadConsole) instead of editing index.html.
// Mounts one dense "Vitals" card (#vitals-card) at the top of Settings ›
// Insights (#view-console, its first home, is no longer shown anywhere) showing
// TTFT, turn latency, hub API latency, RAM envelope, est tok/s, approvals,
// undo, and last model load — each with target badges — plus a 24h/7d toggle.
//
// Reuses index.html globals (esc, animate, HA, REDUCE), all typeof-guarded so
// the headless render harness never throws.  Values pass through fmt* helpers
// that coerce/guard null, so the esc-on-number throw class can't fire.  Zero
// emoji, bespoke two-tone SVG only, 12-hour time — per CLAUDE.md.
//
// Motion (docs/plans/motion-system-2026-10.md §8.11): the headline numbers
// count up (HermesAnim.count) and the grid gives one soft pulse when the card
// first fills and when the owner switches 24h/7d. The polls (the Console's
// 3 s loadConsole, throttled to 15 s, and every Settings re-entry) repaint in
// place with no motion at all — they used to pulse the grid every time.

(function () {
  "use strict";

  // ---- self-hook: chain onto the existing Console poller --------------------
  var prevLoad = window.loadConsole;
  window.loadConsole = async function () {
    if (typeof prevLoad === "function") { try { await prevLoad(); } catch (e) {} }
    try { vitalsMaybeRefresh(false); } catch (e) {}
  };
  // ...and onto the Settings render (index.html's loadMind -> mindExtras), which
  // is where the card lives now: the Console view folded into the Agent page's
  // Record rail, nothing ever shows #view-console, and the card it was
  // prepended into was unreachable (B26).
  var prevMind = window.mindExtras;
  window.mindExtras = async function () {
    if (typeof prevMind === "function") { try { await prevMind(); } catch (e) {} }
    // re-home first, unthrottled: a Settings view restored at load paints
    // before the settings shell exists, so that first card lands in the
    // hidden #view-console and the 15 s throttle below would leave it there
    try { ensureCard(); } catch (e) {}
    try { vitalsMaybeRefresh(false); } catch (e) {}
  };

  // ---- tiny helpers ---------------------------------------------------------
  function E(s) { return (typeof esc === "function") ? esc(s) : String(s == null ? "" : s); }
  function doc() { return (typeof document !== "undefined") ? document : null; }
  function RM() {
    if (typeof REDUCE !== "undefined") return !!REDUCE;
    try { return !!(window.matchMedia && matchMedia("(prefers-reduced-motion:reduce)").matches); }
    catch (e) { return false; }
  }
  function LS() { try { return window.localStorage || null; } catch (e) { return null; } }
  function getWin() {
    var s = LS(); try { return (s && s.getItem("hermes_metrics_win")) || "24h"; }
    catch (e) { return "24h"; }
  }
  function setWin(w) { var s = LS(); if (s) try { s.setItem("hermes_metrics_win", w); } catch (e) {} }

  // duration: >=1s shown as seconds, else ms; null/NaN -> em-dash
  function fmtDur(ms) {
    var n = Number(ms);
    if (ms == null || !isFinite(n)) return "—";
    if (n >= 1000) return (n / 1000).toFixed(n >= 10000 ? 0 : 1) + " s";
    return Math.round(n) + " ms";
  }
  function fmtGb(v) {
    var n = Number(v);
    if (v == null || !isFinite(n)) return "—";
    return n.toFixed(1) + " GB";
  }
  function fmtNum(v, d) {
    var n = Number(v);
    if (v == null || !isFinite(n)) return "—";
    return (d != null) ? n.toFixed(d) : n.toLocaleString("en-US");
  }
  // absolute 12-hour clock, e.g. "9:41 PM"
  function t12(ts) {
    var n = Number(ts);
    if (!isFinite(n) || n <= 0) return "";
    var dt = new Date(n * 1000), h = dt.getHours(), m = dt.getMinutes();
    var ap = h >= 12 ? "PM" : "AM";
    h = h % 12; if (h === 0) h = 12;
    return h + ":" + (m < 10 ? "0" + m : m) + " " + ap;
  }
  // ...with its date when that is not today: "Dec 20, 9:41 PM"
  function when(ts) {
    var t = t12(ts); if (!t) return "";
    var dt = new Date(Number(ts) * 1000), now = new Date();
    if (dt.toDateString() === now.toDateString()) return t;
    var o = { month: "short", day: "numeric" };
    if (dt.getFullYear() !== now.getFullYear()) o.year = "numeric";
    return dt.toLocaleDateString("en-US", o) + ", " + t;
  }
  // ---- motion helpers ---------------------------------------------------------
  // index.html's HA() is window.HermesAnim, or ANIM_NULL without aux_anim.js
  function ha() {
    try { if (typeof HA === "function") return HA(); } catch (e) {}
    return (typeof window !== "undefined" && window.HermesAnim) || null;
  }
  // A counting number is formatted in its FINAL value's unit on every frame
  // (a 1.4 s TTFT counts "0.0 s" ... "1.4 s", never "999 ms" on the way), so it
  // keeps one width; at the final value it is exactly the tile's own text.
  function exactAt(n, text, f) { return function (v) { return v === n ? text : f(v); }; }
  function durIn(n) {
    var f = n >= 1000 ? function (v) { return (v / 1000).toFixed(n >= 10000 ? 0 : 1) + " s"; }
                      : function (v) { return Math.round(v) + " ms"; };
    return exactAt(n, fmtDur(n), f);
  }
  function numIn(n, d) {
    return exactAt(n, fmtNum(n, d), function (v) { return fmtNum(d != null ? v : Math.round(v), d); });
  }
  // a countable tile value: a finite number >= 0, else null (an em-dash or a
  // composite like "12.3GB · loaded" is written as text and never moves)
  function cnum(v) { var n = Number(v); return (v != null && isFinite(n) && n >= 0) ? n : null; }

  // the range the owner picked, as words
  function range() { return getWin() === "7d" ? "last 7 days" : "last 24h"; }

  // badge tone from a value against green/amber ceilings
  function tone(v, green, amber) {
    var n = Number(v);
    if (v == null || !isFinite(n)) return "";
    if (n <= green) return "ok";
    if (n <= amber) return "warn";
    return "bad";
  }

  var GAUGE_SVG =
    '<svg class="ic vt-gauge" viewBox="0 0 24 24" aria-hidden="true">' +
    '<path d="M3 13a9 9 0 0 1 18 0" fill="none" stroke="currentColor" ' +
    'stroke-width="1.5" stroke-linecap="round"/>' +
    '<path d="M12 13l4-2.5" fill="none" stroke="currentColor" stroke-width="1.5" ' +
    'stroke-linecap="round"/>' +
    '<circle cx="12" cy="13" r="1.7" fill="none" ' +
    'stroke="currentColor" stroke-width="1.5"/></svg>';

  // ---- one-time CSS ---------------------------------------------------------
  function injectCss() {
    var d = doc(); if (!d || d.getElementById("vitals-css")) return;
    var s = d.createElement("style");
    s.id = "vitals-css";
    s.textContent = [
      "#vitals-card .vt-gauge{color:var(--muted)}",
      ".vt-head{display:flex;align-items:center;gap:8px;flex-wrap:wrap}",
      ".vt-sub{font-size:12px;line-height:16px;color:var(--muted);margin:0 0 16px}",
      ".vt-sub:empty{display:none}",
      ".vt-sub b{color:var(--warn-ink)}",
      // a control in a card head uses 24px compact segments; the track's
      // 28px is pulled into the head's 20px line box so the head stays 44px
      ".vt-seg{margin:-4px 0 -4px auto;display:inline-flex;padding:2px;border-radius:var(--radius-sm);",
      "background:var(--glass-2);box-shadow:inset 0 0 0 1px var(--hairline)}",
      ".vt-seg b{font-weight:500;font-size:12px;line-height:16px;color:var(--muted);padding:4px 8px;",
      "border-radius:var(--radius-xs);cursor:pointer;user-select:none;",
      "transition-property:color,background-color;transition-duration:.15s;transition-timing-function:var(--ease-out)}",
      ".vt-seg b:hover{color:var(--ink)}",
      ".vt-seg b.on{color:var(--ink);background:var(--chip);",
      "box-shadow:inset 0 0 0 1px var(--hairline)}",
      // eight tiles, always (tiles()): four columns make two full rows; on a
      // narrow page two columns (four full rows). auto-fit used to
      // give 5 + 3 with two holes (V05).
      ".vt-grid{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:24px 24px}",
      ":where(.stage[data-room~=\"496\"]) .vt-grid{grid-template-columns:repeat(2,minmax(0,1fr))}",
      // flat figures on the card, never tiles inside it
      ".vt-tile{padding:0;min-width:0}",
      // a stat is a label (with the statistic it shows), one figure, and
      // what that figure compares to
      ".vt-lbl{font-size:12px;line-height:16px;font-weight:400;color:var(--muted);",
      "display:flex;align-items:center;gap:8px}",
      ".vt-stat{color:var(--faint);font-family:var(--mono);font-size:12px}",
      // the dot is drawn only when a figure misses its target; the caption
      // says so in words ("over target")
      ".vt-dot{width:6px;height:6px;border-radius:99px;flex:0 0 auto;background:var(--faint)}",
      ".vt-dot.warn{background:var(--warn)}.vt-dot.bad{background:var(--bad)}",
      ".vt-val{font-size:28px;font-weight:500;letter-spacing:0;line-height:32px;color:var(--ink);margin-top:4px;",
      "font-variant-numeric:tabular-nums;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;",
      "contain:layout paint}",
      // captions wrap (V05): the target a figure is judged against was cut
      // off by an ellipsis ("p95 — · target <1…")
      // an unmeasured figure is a quiet dash on the same line box, not a big one
      ".vt-val.is-none{font-size:16px;color:var(--faint)}",
      ".vt-tsub{font-size:12px;line-height:16px;color:var(--muted);margin-top:4px;",
      "overflow-wrap:anywhere;text-wrap:pretty}",
      ".vt-note{font-size:12px;color:var(--muted);margin-top:12px}",
      ".vt-grid:empty+.vt-note{margin-top:0}",
      ".vt-note.err:not([hidden]){display:flex;align-items:center;gap:12px;font-size:13px;line-height:20px}",
      ".vt-skel{height:64px;border-radius:var(--radius-xs);background:linear-gradient(90deg,",
      "var(--glass-2),var(--glass),var(--glass-2));background-size:200% 100%;",
      "animation:vtsh 1.3s linear infinite}",
      "@keyframes vtsh{0%{background-position:200% 0}100%{background-position:-200% 0}}",
      "@media (prefers-reduced-motion:reduce){.vt-skel{animation:none}}",
    ].join("\n");
    (d.head || d.body || d.documentElement).appendChild(s);
  }

  // ---- card mount (built once, reused) -------------------------------------
  // Settings > Insights (latency, RAM and throughput sit with usage and fuel);
  // #view-console only for a page without the settings shell.
  function cardHost(d) {
    var panel = d.getElementById("sec-insights");
    if (panel) return { el: panel.querySelector(".set-body") || panel, settings: true };
    var vc = d.getElementById("view-console");
    return vc ? { el: vc, settings: false } : null;
  }
  function ensureCard() {
    var d = doc(); if (!d) return null;
    var host = cardHost(d);
    if (!host) return null;
    var card = d.getElementById("vitals-card");
    if (card) {
      if (host.settings && card.parentNode !== host.el) mountIn(host, card);
      return card;
    }
    injectCss();
    card = d.createElement("section");
    card.className = "card glass" + (host.settings ? " set-legacy" : "");
    card.id = "vitals-card";
    card.style.gridColumn = "1/3";
    card.innerHTML =
      '<h2 class="vt-head">' + GAUGE_SVG + "Vitals" +
      '<span class="vt-seg" id="vt-seg" role="group" aria-label="Time range">' +
      '<b data-win="24h">24h</b><b data-win="7d">7d</b></span></h2>' +
      '<div class="body">' +
      '<div class="vt-sub" id="vt-sub"></div>' +
      '<div class="vt-grid" id="vt-grid">' +
      '<div class="vt-skel"></div><div class="vt-skel"></div>' +
      '<div class="vt-skel"></div><div class="vt-skel"></div>' +
      '<div class="vt-skel"></div><div class="vt-skel"></div>' +
      '<div class="vt-skel"></div><div class="vt-skel"></div></div>' +
      '<div class="vt-note" id="vt-note" hidden></div></div>';
    mountIn(host, card);
    wireToggle(card);
    return card;
  }
  function mountIn(host, card) {
    var el = host.el;
    if (host.settings) {
      // first card of the panel, the aux_network way: before the shell's
      // legacy-slot anchor, and order:-1 in the flex column
      card.style.order = "-1";
      if (card.classList) card.classList.add("set-legacy");
      var anchor = el.querySelector ? el.querySelector("[data-legacy-slot]") : null;
      if (anchor && anchor.parentNode) { anchor.parentNode.insertBefore(card, anchor); return; }
    }
    if (el.insertBefore) el.insertBefore(card, el.firstChild);
    else el.appendChild(card);
  }

  function wireToggle(card) {
    var seg = card.querySelector ? card.querySelector("#vt-seg") : null;
    if (!seg) return;
    paintToggle(seg);
    var bs = seg.querySelectorAll ? seg.querySelectorAll("b[data-win]") : [];
    Array.prototype.slice.call(bs).forEach(function (b) {
      // a <b tabindex> is a Tab stop in WebKit too, where a real button is
      // skipped while macOS keyboard navigation is off (kbdButton's reason)
      if (typeof kbdButton === "function") kbdButton(b, function () { b.click(); });
      else keyButton(b);
      b.addEventListener("click", function () {
        var w = b.getAttribute("data-win");
        if (w === getWin()) return;
        setWin(w); paintToggle(seg);
        vitalsMaybeRefresh(true, true);
      });
    });
  }
  // index.html's kbdButton, for a page without it
  function keyButton(b) {
    b.setAttribute("tabindex", "0");
    b.setAttribute("role", "button");
    b.addEventListener("keydown", function (e) {
      if (e.key !== "Enter" && e.key !== " ") return;
      if (e.preventDefault) e.preventDefault();
      if (!e.repeat) b.click();
    });
  }
  function paintToggle(seg) {
    var cur = getWin();
    var bs = seg.querySelectorAll ? seg.querySelectorAll("b[data-win]") : [];
    Array.prototype.slice.call(bs).forEach(function (b) {
      var on = b.getAttribute("data-win") === cur;
      if (on) b.classList.add("on"); else b.classList.remove("on");
      b.setAttribute("aria-pressed", on ? "true" : "false");
    });
  }

  // ---- render ---------------------------------------------------------------
  function tiles(data) {
    var t = data.turns || {}, hub = data.hub_api || {}, ram = data.ram || {},
        model = data.model || {}, ap = data.approvals || {}, undo = data.undo || {},
        tg = data.targets || {};
    var ttft = t.ttft_ms || {}, turn = t.turn_ms || {}, tps = t.est_tok_per_sec || {};
    var last = ram.last || null;

    // RAM is judged against the ceiling the dashboard acts on (over it, no new
    // turn is taken; over restart_gb the server is restarted), never a figure
    // picked for one model: a 27B holding its weights is normal use
    var lim = cnum(ram.limit_gb), ramVal = "—", ramSub, ramTone = "";
    if (last && last.state === "paused") {
      ramSub = "model paused";
    } else {
      // the figure is the number alone; the model's state rides in the caption
      var read = !!last && last.gb != null, over = false;
      if (read) {
        ramVal = fmtGb(last.gb);
        if (lim) ramTone = tone(last.gb, lim, cnum(ram.restart_gb) || lim);
        over = ramTone === "warn" || ramTone === "bad";
      }
      // no process to measure (asleep): no state, and no limit to compare with
      ramSub = (read ? (last.state ? "model " + last.state + " · " : "") : "no reading · ") +
        "idle p95 " + fmtGb(ram.idle_gb_p95) +
        (!read || !lim ? "" : over ? " · last sample over the " + lim + " GB limit" : " · limit " + lim + " GB");
    }

    var ll = model.last_load || null;

    // every request is accounted for: what nobody answered (it expired, timed
    // out, was stopped or still waits) is the remainder
    var unans = Math.max(0, (Number(ap.requested) || 0) - (Number(ap.approved) || 0) - (Number(ap.denied) || 0));

    var undoN = undo.count != null ? undo.count : 0;
    // num + fmt: the headline numbers that count up (fmt(num) === val)
    return [
      { lbl: "TTFT", stat: "p50", val: fmtDur(ttft.p50), num: cnum(ttft.p50), fmt: durIn,
        sub: "p95 " + fmtDur(ttft.p95) + " · target <1.5 s",
        dot: tone(ttft.p50, tg.ttft_p50_ms || 1500, (tg.ttft_p50_ms || 1500) * 1.5) },
      { lbl: "Turn", stat: "p50", val: fmtDur(turn.p50), num: cnum(turn.p50), fmt: durIn,
        sub: "p95 " + fmtDur(turn.p95), dot: "" },
      { lbl: "Hub API", stat: "p95", val: fmtDur(hub.p95), num: cnum(hub.p95), fmt: durIn,
        sub: "p50 " + fmtDur(hub.p50) + " · target <100 ms",
        dot: tone(hub.p95, tg.hub_p95_ms || 100, (tg.hub_p95_ms || 100) * 1.5) },
      { lbl: "RAM", stat: "last", val: ramVal, sub: ramSub, dot: ramTone, mark: "limit" },
      { lbl: "Tok/s (est)", stat: "p50", val: fmtNum(tps.p50, 1), num: cnum(tps.p50),
        fmt: function (n) { return numIn(n, 1); }, sub: "estimated · chars/4", dot: "" },
      { lbl: "Approvals", val: fmtNum(ap.requested), num: cnum(ap.requested), fmt: numIn,
        // no-break spaces: a line ends after a count and its word, not between
        sub: fmtNum(ap.approved) + "\u00a0approved · " + fmtNum(ap.denied) + "\u00a0denied" +
          (unans ? " · " + fmtNum(unans) + "\u00a0unanswered" : "") + " · all\u00a0time", dot: "" },
      { lbl: "Undo", val: fmtNum(undoN), num: cnum(undoN), fmt: numIn,
        sub: "all time", dot: "" },
      { lbl: "Model load", stat: "last", val: ll ? fmtDur(ll.ms) : "—",
        sub: ll ? ((ll.trigger ? ll.trigger + " · " : "") + when(ll.ts))
          : Number(model.loads) > 0 ? "none in the " + range() : "no load recorded", dot: "" },
    ];
  }

  // the last number each headline tile showed, so a 24h/7d switch counts from
  // what was on screen (the tiles are rebuilt on every render)
  var VT_SHOWN = {};
  // the range the tiles on screen belong to
  var VT_OF = "";

  // moving: true only when the owner is looking at a change they caused (the
  // card's first fill, a 24h/7d switch); every other render is a poll
  function render(card, data, moving) {
    var grid = card.querySelector ? card.querySelector("#vt-grid") : null;
    var sub = card.querySelector ? card.querySelector("#vt-sub") : null;
    var note = card.querySelector ? card.querySelector("#vt-note") : null;
    if (!grid) return;

    var t = data.turns || {};
    var empty = !(Number(t.n) > 0);

    if (sub) {
      if (empty) {
        sub.innerHTML = Number((data.counters || {}).turns) > 0 ? "No turns in the " + range()
          : "No turns recorded yet — send a chat message to log the first TTFT";
      } else {
        sub.innerHTML = E(fmtNum(t.n) + " turn" + (t.n === 1 ? "" : "s") +
          (t.err ? " · " + fmtNum(t.err) + " error" + (t.err === 1 ? "" : "s") : "") +
          " · " + range());
      }
    }

    var ts = tiles(data);
    VT_OF = getWin();
    grid.innerHTML = ts.map(function (x) {
      // a dot only for a figure that misses its target (warn: over it; bad:
      // over it by half again); within target nothing is drawn
      var over = x.dot === "warn" || x.dot === "bad";
      // the caption opens with the OTHER statistic, so the verdict names the
      // one that was judged: "p50 23 ms · p95 over target <100 ms"
      // ("last" is a statistic's name on the label, but as a subject it needs
      // its noun: "last sample over target")
      var who = x.stat === "last" ? "last sample" : x.stat;
      var sub = over ? String(x.sub).replace(/target /, (who ? who + " " : "") + "over target ") : x.sub;
      var name = (x.dot === "bad" ? "Well over " : "Over ") + (x.mark || "target");
      return '<div class="vt-tile">' +
        '<div class="vt-lbl">' + (over ? '<span class="vt-dot ' + x.dot + '" role="img" aria-label="' +
          name + '" title="' + name + '"></span>' : "") +
        E(x.lbl) + (x.stat ? ' <span class="vt-stat">' + E(x.stat) + "</span>" : "") + "</div>" +
        '<div class="vt-val' + (x.val === "—" ? " is-none" : "") + '">' + E(x.val) + "</div>" +
        '<div class="vt-tsub">' + E(sub) + "</div></div>";
    }).join("");
    var prev = {}, k;                       // what was on screen before this paint
    for (k in VT_SHOWN) prev[k] = VT_SHOWN[k];
    // the card's first fill usually lands in a panel nobody has opened yet: its
    // count-up and pulse wait for the first time the grid is on screen
    var wait = false;
    if (VT_WAIT && VT_WAIT.grid !== grid) {            // the card was rebuilt: that wait is for a grid that is gone
      try { VT_WAIT.io.disconnect(); } catch (e) {}
      VT_WAIT = null;
    }
    if (VT_WAIT) { VT_WAIT.ts = ts; wait = true; }
    else if (moving && offScreen(grid)) wait = awaitView(grid, ts, prev);
    countTiles(grid, ts, !!moving && !wait, prev);

    if (note) {
      // Retry goes with its line: a focus on it moves to the card's heading
      if (holds(note)) {
        var h2 = card.querySelector("h2");
        if (h2) { h2.setAttribute("tabindex", "-1"); focusOn(h2); }
      }
      note.removeAttribute("role");
      if (data.persist_error) {
        note.hidden = false; note.className = "vt-note";
        note.textContent = "New measurements are not being saved to disk";
      } else {
        note.hidden = true; note.textContent = "";
      }
    }

    if (moving && !wait) pulse(grid);
  }

  function pulse(grid) {
    if (!RM() && typeof animate === "function") {
      try { animate(grid, { opacity: [0.4, 1], transform: ["translateY(2px)", "none"] }, { duration: 0.3 }); }
      catch (e) {}
    }
  }

  // ---- first view ---------------------------------------------------------------
  // The card mounts into Settings › Insights, a panel that stays hidden until the
  // owner opens it, so its first fill usually happens off screen and a count-up
  // would play to nobody. While the grid has no box (and the browser can say when
  // it gets one) that first count-up and pulse wait for it, once. Polls that land
  // in the meantime only refresh the numbers the count will end on. Without an
  // IntersectionObserver nothing waits, and a count that never starts costs
  // nothing: the tiles already hold their final text.
  var VT_WAIT = null;                      // { io, grid, ts, prev } while the first view is awaited
  function offScreen(grid) {
    try {
      if (typeof IntersectionObserver !== "function" || !grid.getClientRects) return false;
      return grid.getClientRects().length === 0;
    } catch (e) { return false; }
  }
  function awaitView(grid, ts, prev) {
    try {
      var io = new IntersectionObserver(function (es) {
        if (!VT_WAIT || !es.some(function (e) { return e.isIntersecting; })) return;
        var w = VT_WAIT; VT_WAIT = null;
        try { io.disconnect(); } catch (e) {}
        countTiles(grid, w.ts, true, w.prev);
        pulse(grid);
      });
      io.observe(grid);
      VT_WAIT = { io: io, grid: grid, ts: ts, prev: prev };
      return true;
    } catch (e) { return false; }
  }

  // The headline numbers count up (HermesAnim.count): from 0 on the card's
  // first fill, from the value that was on screen on a 24h/7d switch. On a poll
  // the text the tiles were built with simply stands. Each render rebuilds the
  // tiles, so the start value comes from VT_SHOWN, never the element.
  function countTiles(grid, ts, moving, prev) {
    var H = moving ? ha() : null, vals = grid.querySelectorAll ? grid.querySelectorAll(".vt-val") : [];
    var k = 0;
    prev = prev || VT_SHOWN;
    ts.forEach(function (x, i) {
      if (x.num == null || typeof x.fmt !== "function") { delete VT_SHOWN[x.lbl]; return; }
      var from = prev[x.lbl] != null ? prev[x.lbl] : 0, el = vals[i];
      VT_SHOWN[x.lbl] = x.num;
      if (!H || typeof H.count !== "function" || !el || from === x.num) return;
      var f = x.fmt(x.num);
      try {
        // the start value now, so no frame shows the final number first; any
        // instant path inside count() writes the final text before a paint
        if (typeof H.live === "function" && H.live()) el.textContent = f(from);
        H.count(el, x.num, { fmt: f, from: from, delay: (k++) * 0.04 });
      } catch (e) { el.textContent = x.val; }
    });
  }

  function holds(el) { var a = doc().activeElement; return !!(a && el.contains && el.contains(a)); }
  function focusOn(el) { try { el.focus({ preventScroll: true }); } catch (e) {} }

  function markError(card, data) {
    if (!card) return;
    var note = card.querySelector ? card.querySelector("#vt-note") : null;
    var grid = card.querySelector ? card.querySelector("#vt-grid") : null;
    // Keep the last good figures, but only under the range they were read for;
    // otherwise draw none: a zero or "no turns yet" would be a claim nobody
    // measured. The next poll asks again.
    if (grid && grid.querySelector && (!grid.querySelector(".vt-tile") || VT_OF !== getWin())) {
      var sub = card.querySelector("#vt-sub");
      grid.innerHTML = "";
      if (sub) sub.innerHTML = "";
      VT_SHOWN = {};
    }
    if (note) {
      var why = !data ? "the dashboard did not answer" : String(data.error || "");
      if (!why || /(?:^|: )\w*(?:Error|Exception|Timeout|Expired)\b/.test(why)) why = "not available";
      note.hidden = false; note.className = "vt-note err";
      // announced once: a poll that fails the same way again redraws nothing
      note.setAttribute("role", "alert");
      var said = "Could not load vitals: " + why;
      var now_ = note.querySelector("span");
      if (now_ && now_.textContent === said) { note.querySelector("button").removeAttribute("aria-disabled"); return; }
      var had = holds(note);
      note.innerHTML = "<span>" + E(said) + '</span><button class="ghost">Retry</button>';
      var again = note.querySelector ? note.querySelector("button") : null;
      if (again) again.onclick = function () {
        // held, not disabled: a disabled button drops the focus
        if (again.getAttribute("aria-disabled") === "true") return;
        again.setAttribute("aria-disabled", "true");
        vitalsRefresh(true).catch(function () {});
      };
      if (again && had) focusOn(again);
    }
  }

  // ---- fetch (throttled to one call per 15s) --------------------------------
  var _vtLast = 0, _vtBusy = false, _vtAgain = false;
  function vitalsMaybeRefresh(force, user) {
    var now = Date.now();
    if (!force && now - _vtLast < 15000) return;
    _vtLast = now;
    vitalsRefresh(user).catch(function () {});
  }

  // user: the owner asked for this render (the 24h/7d switch). The card's
  // first fill (its skeleton is still up) moves as well; a poll never does.
  // A 24h/7d switch that lands while a fetch is in flight used to be dropped
  // (the toggle showed the new window over the old window's numbers until a
  // later poll): it is remembered instead and re-run once the fetch settles.
  async function vitalsRefresh(user) {
    if (_vtBusy) { if (user === true) _vtAgain = true; return; }
    _vtBusy = true;
    try {
      var card = ensureCard();
      if (!card) return;
      var g0 = card.querySelector ? card.querySelector("#vt-grid") : null;
      var first = !!(g0 && g0.querySelector && g0.querySelector(".vt-skel"));
      var win = getWin();
      var data;
      try {
        var r = await fetch("/api/metrics?days=" + (win === "7d" ? 7 : 1), { cache: "no-store" });
        if (r.status === 404) { if (card.remove) card.remove(); return; }
        data = await r.json();
      } catch (e) { markError(card, null); return; }
      if (!data || data.ok === false || r.ok === false) { markError(card, data); return; }
      // the owner switched windows while this was in flight: it is the other
      // window's data, so it is not painted; the re-run below fetches the right one
      if (getWin() !== win) { _vtAgain = true; return; }
      render(card, data, first || user === true);
    } finally {
      _vtBusy = false;
      if (_vtAgain) { _vtAgain = false; vitalsRefresh(true).catch(function () {}); }
    }
  }

  // first paint if the Console or Settings is the restored view on load
  try {
    var vc = doc() && doc().getElementById("view-console");
    var vm = doc() && doc().getElementById("view-mind");
    if ((vc && !vc.hidden) || (vm && !vm.hidden)) vitalsMaybeRefresh(true);
  } catch (e) {}

  // expose for the headless render harness / manual invocation
  window.vitalsRefresh = vitalsRefresh;
})();
