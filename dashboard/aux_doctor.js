// aux_doctor.js — the "Health" card for Settings › System & Data.
//
// One screen of read-only health checks, the same list dashboard/doctor.py
// prints on the command line and serves at GET /api/doctor. Nothing here can
// start or wake a model server: the whole card is one GET.
//
// PLACEMENT. Exactly aux_update.js's pattern, because this card belongs in the
// same panel as Updates: append into #sec-system when the Settings shell has
// already built its panels, otherwise append to #view-mind and let the shell's
// relocator re-home it — an id that is not in its CARD_MAP falls back to
// sec-system BY DESIGN, which for us is the right destination (aux_network.js
// deliberately refuses that fallback because Connections is not sec-system).
// aux_settings_shell.js is never edited.
//
// Design laws (CLAUDE.md): zero emoji (bespoke line SVG), 12-hour clock,
// esc() on every interpolation, explicit transition-property, theme colours
// only through the tokens every one of the four palette blocks re-declares
// (--ok / --warn / --bad / --ink / --muted / --faint / --hairline), and every
// global helper typeof-guarded so this file can be eval'd in a headless
// harness.
(function () {
  "use strict";

  var W = (typeof window !== "undefined") ? window
        : (typeof globalThis !== "undefined") ? globalThis : null;
  if (!W) return;

  function D() { return (typeof document !== "undefined") ? document : null; }
  function E(s) {
    if (typeof esc === "function") { try { return esc(s); } catch (e) {} }
    return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }

  var CARD_ID = "mind-extra-doctor";
  var SEL = "#" + CARD_ID;

  var S = {
    data: null,        // the /api/doctor payload
    busy: false,       // a run is in flight
    err: "",           // Copy report failed: said above that button
    runErr: "",        // a re-run failed: said under the head, where its button is
    failed: false,     // the last run did not come back
    copied: 0          // epoch ms of the last successful copy
  };

  // ---- glyphs (currentColor stroke; zero emoji) -----
  var GLY_PULSE =
    '<svg class="docic" viewBox="0 0 24 24" width="16" height="16" aria-hidden="true">' +
    '<rect x="2.6" y="4.4" width="18.8" height="15.2" rx="3.4" fill="none" stroke="currentColor" ' +
    'stroke-width="1.5"/>' +
    '<path d="M5.4 12.4h3l1.7-4.2 2.6 8 1.8-3.8h3.1" fill="none" stroke="currentColor" ' +
    'stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/></svg>';

  // ---- pure helpers (exported for the headless harness) --------------------

  // absolute 12-hour clock — reuses aux_update.js's formatter when it loaded so
  // the two cards in this panel phrase a timestamp identically.
  function fmtWhen(ts) {
    try {
      var u = W.hermesUpdate;
      if (u && typeof u.fmtWhen === "function") return u.fmtWhen(ts);
    } catch (e) {}
    if (!ts) return "never";
    try {
      var d = new Date(ts * (ts > 1e12 ? 1 : 1000));
      if (isNaN(d.getTime())) return "never";
      var h = d.getHours(), m = d.getMinutes(), ap = h >= 12 ? "PM" : "AM";
      h = h % 12; if (h === 0) h = 12;
      var t = h + ":" + (m < 10 ? "0" + m : m) + " " + ap;
      var now = new Date();
      if (d.getFullYear() === now.getFullYear() && d.getMonth() === now.getMonth() &&
          d.getDate() === now.getDate()) return t;
      return ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"][d.getMonth()] +
        " " + d.getDate() + (d.getFullYear() !== now.getFullYear() ? ", " + d.getFullYear() : "") + ", " + t;
    } catch (e) { return "never"; }
  }

  // an exception's name is not a reason: the same three plain ones every card
  // uses; a sentence from the server passes through
  function plain(t) {
    t = String(t == null ? "" : t).trim();
    var m = /(?:^|: |— )(?:\w+\.)*([A-Z]\w+(?:Error|Exception|Timeout|Expired))\b/.exec(t);
    if (!m) return t;
    return /Timeout|Expired/.test(m[1]) ? "timed out"
      : /^(?:URL|Connection)/.test(m[1]) ? "no connection" : "not available";
  }

  // After a redraw the keyboard goes back to the control it was on, else to the
  // card's heading: never to the page body, never away from a place the owner
  // has moved to since, and the page does not scroll.
  function refocus(card, sel) {
    var d = D(), a = d && d.activeElement;
    if (!card || !card.querySelector) return;
    var h = card.querySelector("h2"), t = sel ? card.querySelector(sel) : null;
    if (a && a !== d.body && a !== d.documentElement && a !== h) return;
    if (t && !t.disabled) t.focus({ preventScroll: true });
    if (!h || (t && d.activeElement === t)) return;
    h.setAttribute("tabindex", "-1");
    h.focus({ preventScroll: true });
  }
  // the control inside the card that has the keyboard, as a selector that finds
  // it again after a redraw; "" while the focus is somewhere else
  function focusKey(card) {
    var d = D(), a = d && d.activeElement;
    if (!a || !card || a === card || !card.contains(a)) return "";
    if (a.id) return "#" + a.id;
    var ks = ["data-retry", "data-act"];
    for (var i = 0; i < ks.length; i++) {
      var v = a.getAttribute(ks[i]);
      if (v != null) return "[" + ks[i] + '="' + String(v).replace(/["\\]/g, "\\$&") + '"]';
    }
    return "h2[tabindex]";
  }

  function summaryOf(data) {
    var s = (data && data.summary) || {};
    return { pass: Number(s.pass || 0), warn: Number(s.warn || 0), fail: Number(s.fail || 0) };
  }

  // The one-line verdict above the chips. Pure, so the harness can drive it.
  function verdict(data) {
    if (!data) return "Not run yet.";
    var s = summaryOf(data);
    if (s.fail) return s.fail === 1 ? "1 check failed." : s.fail + " checks failed.";
    if (s.warn) return s.warn === 1 ? "Everything works; 1 thing wants attention."
                                    : "Everything works; " + s.warn + " things want attention.";
    return "Everything checks out.";
  }

  // ---- styles --------------------------------------------------------------
  // Scoped to the card id. Colours come only from tokens that all four palette
  // blocks re-declare, so the card is correct in dark, light, and either of the
  // two system-preference variants without a second definition.
  function CSS() {
    return "<style>" +
      SEL + " .doclede{margin:0 0 12px;font-size:13px;line-height:20px;" +
        "color:var(--muted);text-wrap:pretty;max-width:64ch}" +
      SEL + " .docbar{display:flex;align-items:center;gap:8px;flex-wrap:wrap;margin:0 0 12px}" +
      SEL + " .docbar-foot{margin:12px 0 0}" +
      SEL + " button.docb{position:relative;min-height:32px;padding:4px 12px;border-radius:var(--radius-sm);font-size:13px;font-weight:500;cursor:pointer;" +
        "border:1px solid var(--field-edge);background:var(--field);color:inherit;" +
        "transition-property:background-color,border-color,opacity;transition-duration:150ms;" +
        "transition-timing-function:ease-out}" +
      // 32px to the eye, 40px to the pointer (the border is outside the inset)
      SEL + " button.docb::after{content:'';position:absolute;inset:-5px 0}" +
      SEL + " button.docb:hover:not(:disabled){background:var(--chip)}" +
      // the re-run is a refresh, not a commit: a quiet ghost in the card
      // head's right, beside its last-run meta (placement rule 5)
      SEL + " button.docgo{border-color:transparent;background:transparent;color:var(--muted);font-weight:500}" +
      SEL + " button.docgo:hover:not(:disabled){background:var(--chip);color:var(--ink)}" +
      SEL + " .docwhen{font-size:12px;font-weight:400;color:var(--muted);margin-left:auto;" +
        "font-variant-numeric:tabular-nums}" +
      SEL + ">h2 button.docgo{margin-left:auto;flex:none;position:relative;min-height:24px;padding:2px 8px;" +
        "margin-right:-8px;border:0}" +
      SEL + ">h2 button.docgo::after{content:'';position:absolute;inset:-8px 0}" +
      SEL + ">h2 .docwhen+button.docgo{margin-left:0}" +
      // the counts: plain figures with a status dot, no outlined pills
      SEL + " .docsum{display:flex;align-items:center;gap:16px;flex-wrap:wrap;margin:4px 0}" +
      SEL + " .docchip{display:inline-flex;align-items:center;gap:8px;padding:0;" +
        "font-size:12px;font-variant-numeric:tabular-nums;color:var(--muted)}" +
      SEL + " .docchip b{font-weight:500;color:var(--ink)}" +
      SEL + " .docchip i{width:6px;height:6px;border-radius:50%;background:var(--faint);" +
        "flex:0 0 auto}" +
      SEL + " .docchip.is-pass i{background:var(--faint)}" +
      SEL + " .docchip.is-warn i{background:var(--warn)}" +
      SEL + " .docchip.is-fail i{background:var(--bad)}" +
      SEL + " .docchip.is-zero i{background:var(--faint)}" +
      SEL + " .docchip.is-zero b{color:var(--muted);font-weight:400}" +
      SEL + " .docverdict{margin:8px 0 12px;font-size:13px;line-height:20px;font-weight:500;color:var(--ink)}" +
      // flat rows, never cards inside a card
      SEL + " ul.doclist{list-style:none;margin:0;padding:0}" +
      SEL + " ul.doclist li{display:grid;grid-template-columns:8px minmax(0,1fr);" +
        "gap:0 12px;padding:8px 0;min-height:36px;box-sizing:border-box;border-top:1px solid var(--hairline)}" +
      SEL + " ul.doclist li:first-child{border-top:0}" +
      SEL + " .docdot{grid-row:1;width:6px;height:6px;border-radius:50%;margin-top:7px;" +
        "background:var(--faint)}" +
      SEL + " li.is-pass .docdot{background:var(--faint)}" +
      SEL + " li.is-warn .docdot{background:var(--warn)}" +
      SEL + " li.is-fail .docdot{background:var(--bad)}" +
      SEL + " .doclab{grid-column:2;font-size:13px;line-height:20px;font-weight:500;color:var(--ink)}" +
      SEL + " li.is-warn .doclab{color:var(--warn-ink)}" +
      SEL + " li.is-fail .doclab{color:var(--bad-ink)}" +
      SEL + " .docdet{grid-column:2;font-size:12px;line-height:16px;color:var(--muted);" +
        "text-wrap:pretty;overflow-wrap:anywhere}" +
      SEL + " .docfix{grid-column:2;margin-top:8px;padding:8px 12px;border-radius:var(--radius-xs);" +
        "font-family:var(--mono);font-size:12px;line-height:16px;" +
        "color:var(--ink);background:var(--glass-2);overflow-wrap:anywhere}" +
      SEL + " .docfix b{font-weight:500;color:var(--muted);font-family:var(--sans)}" +
      SEL + " .docerr{margin:8px 0 0;font-size:12px;line-height:16px;color:var(--bad-ink);max-width:72ch;overflow-wrap:anywhere}" +
      SEL + " .docerr-run{margin:0 0 12px}" +
      // Retry: 32px to the eye, 40px to the pointer
      SEL + " button.ghost{position:relative}" +
      SEL + " button.ghost::after{content:'';position:absolute;inset:-5px 0}" +
      SEL + " .docfail{display:flex;align-items:center;gap:8px;margin:0;font-size:13px;line-height:20px;color:var(--muted)}" +
      SEL + " .docfoot{margin:12px 0 0;padding-top:12px;border-top:1px solid var(--hairline);" +
        "font-size:12px;line-height:20px;color:var(--muted);text-wrap:pretty}" +
      // the rule spans the card, the sentence does not
      SEL + " .docfoot>span:first-child{display:block;max-width:72ch}" +
      SEL + " .doccode{font-family:var(--mono);font-size:12px;" +
        "padding:0 4px;border-radius:4px;background:var(--chip)}" +
      "</style>";
  }

  // ---- markup --------------------------------------------------------------
  function chip(kind, n, word) {
    return '<span class="docchip is-' + kind + (n ? "" : " is-zero") + '">' +
      "<i></i><b>" + E(String(n)) + "</b> " + E(word) + "</span>";
  }

  function rowHTML(c) {
    c = c || {};
    var st = (c.status === "warn" || c.status === "fail") ? c.status : "pass";
    var h = '<li class="is-' + st + '"><span class="docdot"></span>' +
      '<span class="doclab">' + E(c.label || c.id || "?") + "</span>" +
      '<span class="docdet">' + E(c.detail || "") + "</span>";
    // A fix line is shown only where it can be acted on — under WARN and FAIL.
    if (st !== "pass" && c.fix) {
      h += '<div class="docfix"><b>fix</b> &nbsp;' + E(c.fix) + "</div>";
    }
    return h + "</li>";
  }

  // what needs the owner first: failed, then warned, then the rest, each in the
  // server's own order
  var RANK = { fail: 0, warn: 1 };
  function ranked(checks) {
    function rank(c) { var r = c && RANK[c.status]; return r == null ? 2 : r; }
    return checks.map(function (c, i) { return [rank(c), i, c]; })
      .sort(function (a, b) { return a[0] - b[0] || a[1] - b[1]; })
      .map(function (x) { return x[2]; });
  }

  function cardHTML(state) {
    state = state || {};
    var d = state.data;
    var s = summaryOf(d);
    var checks = (d && Array.isArray(d.checks)) ? ranked(d.checks) : [];

    // card head right: the last-run meta, then the one re-run (a ghost)
    var head = (d ? '<span class="docwhen">last run ' + E(fmtWhen(d.generated)) + "</span>" : "") +
      '<button class="docb docgo" data-act="run"' + (state.busy ? " disabled" : "") + ">" +
      (state.busy ? "Running…" : "Run checks") + "</button>";
    // under the results: the quiet secondary
    var bar = '<div class="docbar docbar-foot">' +
      '<button class="docb" data-act="copy"' + (d ? "" : " disabled") + ">" +
      (state.copied && (Date.now() - state.copied) < 4000 ? "Copied" : "Copy report") +
      "</button>" +
      "</div>";

    // nothing was ever read: no counts, no verdict, no "not run yet"
    var unread = !d && state.failed;
    var sum = unread ? "" : '<div class="docsum">' + chip("pass", s.pass, "pass") +
      chip("warn", s.warn, "warn") + chip("fail", s.fail, "fail") + "</div>" +
      '<p class="docverdict">' + E(verdict(d)) + "</p>";

    var list = checks.length
      ? '<ul class="doclist">' + checks.map(rowHTML).join("") + "</ul>"
      : unread
        ? '<p class="docfail" role="status">Could not load the health checks' +
          '<button type="button" class="ghost" data-act="run" data-retry="1">Retry</button></p>'
        : '<p class="docdet">' + (!d && state.busy ? "Loading…" : "No checks have run yet.") + "</p>";

    return CSS() +
      // the heading's name is its title alone, not the time and the button
      '<h2 aria-labelledby="' + CARD_ID + '-t">' + GLY_PULSE + '<span id="' + CARD_ID + '-t">Health</span>' + head + "</h2>" +
      '<div class="body">' +
      (state.runErr ? '<p class="docerr docerr-run" role="alert">' + E(state.runErr) + "</p>" : "") +
      '<p class="doclede">Every part of the assistant, checked in one pass: services, the ' +
      "agent, the model roster, disk, permissions, config, the search index and the logs. " +
      "Read-only &mdash; nothing here starts or wakes a model, so it is safe on battery.</p>" +
      sum + list +
      (state.err ? '<p class="docerr" role="alert">' + E(state.err) + "</p>" : "") +
      bar +
      '<p class="docfoot"><span>The same checks run in a terminal: ' +
      '<span class="doccode">python3 dashboard/doctor.py</span> ' +
      "(exit 0 when nothing failed).</span></p>" +
      "</div>";
  }

  // ---- data ----------------------------------------------------------------
  async function jget(url) {
    try {
      var r = await fetch(url);
      return await r.json();
    } catch (e) { return null; }
  }

  async function run(fresh) {
    S.busy = true;
    S.err = S.runErr = "";
    paint();
    var j = await jget("/api/doctor" + (fresh ? "?fresh=1" : ""));
    S.busy = false;
    if (!j || j.ok === false) {
      S.failed = true;
      // with no earlier run the list itself says it could not be loaded
      var why = j ? plain(j.error) : "";
      S.runErr = !S.data ? "" : !j ? "The dashboard did not answer"
        : "Could not run the checks" + (why && why !== "not available" ? ": " + why : ": the dashboard hit an error");
    } else {
      S.failed = false;
      S.data = j;
    }
    paint();
  }

  // The app's clipboard bridge first (it needs no click), then the async
  // clipboard API, whose promise can still be refused after a slow report, then
  // the textarea. true only when the text really went.
  function copyText(t) {
    try {
      var h = W.webkit && W.webkit.messageHandlers && W.webkit.messageHandlers.hermesClipWrite;
      if (h) { h.postMessage({ action: "write", text: String(t) }); return true; }
    } catch (e) {}
    try {
      if (W.navigator && navigator.clipboard && navigator.clipboard.writeText) {
        return Promise.resolve(navigator.clipboard.writeText(t))
          .then(function () { return true; }, function () { return false; });
      }
    } catch (e) {}
    try {
      var d = D(); if (!d) return false;
      var ta = d.createElement("textarea");
      ta.value = t;
      d.body.appendChild(ta);
      ta.select();
      var ok = d.execCommand("copy");
      d.body.removeChild(ta);
      return ok !== false;
    } catch (e) { return false; }
  }

  async function copyReport() {
    // the TEXT format, so what lands in the clipboard is the same report the
    // CLI prints — that is what someone pastes into an issue.
    var txt = "", err = "";
    try {
      var r = await fetch("/api/doctor?format=text");
      var body = await r.text();
      // A FAILED run also answers text/plain (aux_doctor.py returns a
      // RawResponse with status 500 carrying the reason), so the body is
      // always truthy — without the ok check a 500 got copied to the
      // clipboard and toasted as "Health report copied", which is how a
      // broken doctor ends up pasted into an issue as a health report.
      if (!r.ok) {
        // its first line, without the exception that follows the dash
        var line = String(body || "").trim().split("\n")[0].slice(0, 200);
        if (plain(line) !== line) line = line.indexOf(" — ") > 0 ? line.split(" — ")[0] : plain(line);
        err = "The report failed (HTTP " + r.status + ")" + (line ? ": " + line : ".");
      } else {
        txt = body;
      }
    } catch (e) { err = "Could not fetch the text report."; }
    if (err || !txt.trim()) {
      S.err = err || "Could not fetch the text report.";
      paint();
      return;
    }
    if (await copyText(txt)) {
      S.copied = Date.now();
      S.err = "";
      try { if (typeof W.toast === "function") W.toast("Health report copied"); } catch (e) {}
    } else {
      S.err = "Could not reach the clipboard.";
    }
    paint();
  }

  // ---- mount ---------------------------------------------------------------
  function host() {
    var d = D();
    if (!d) return null;
    return d.getElementById("sec-system") || d.getElementById("view-mind");
  }

  function wire(el) {
    if (!el || !el.querySelectorAll) return;
    Array.prototype.slice.call(el.querySelectorAll("button[data-act]")).forEach(function (b) {
      b.onclick = function () {
        var act = b.getAttribute("data-act");
        if (act === "run") run(true);
        else if (act === "copy") copyReport();
      };
    });
  }

  var held = "";        // the control the owner was on, until a redraw has it back
  function paint() {
    var d = D();
    if (!d) return;
    var el = d.getElementById(CARD_ID);
    if (!el) {
      var h = host();
      if (!h) return;
      el = d.createElement("section");
      el.id = CARD_ID;
      el.className = "card glass";
      h.appendChild(el);
    } else if (el.parentNode && el.parentNode.id === "view-mind") {
      // the shell built its panels after we mounted — move ourselves in
      var sys = d.getElementById("sec-system");
      if (sys && sys !== el.parentNode) { try { sys.appendChild(el); } catch (e) {} }
    }
    held = focusKey(el) || held;
    try { el.innerHTML = cardHTML(S); } catch (e) { return; }
    wire(el);
    // while the checks run their button is off, or gone: it gets the focus after
    if (held && !S.busy) {
      refocus(el, held);
      held = "";
    }
  }

  var mounted = false;

  async function mount() {
    var d = D();
    if (!d || !host()) return;
    if (!mounted) {
      mounted = true;
      // the cached run (<=10s server-side): opening Settings costs one GET and
      // never re-sweeps launchctl for a second card paint.
      await run(false);
      return;
    }
    if (!S.data && S.failed && !S.busy) { await run(false); return; }
    paint();
  }

  // chain window.mindExtras exactly like the other aux settings cards
  var prev = W.mindExtras;
  W.mindExtras = async function () {
    if (typeof prev === "function") { try { await prev(); } catch (e) {} }
    try { await mount(); } catch (e) {}
  };

  // headless-harness surface (also handy from the console)
  W.hermesDoctor = {
    cardHTML: cardHTML, rowHTML: rowHTML, CSS: CSS, verdict: verdict,
    summaryOf: summaryOf, fmtWhen: fmtWhen, mount: mount, paint: paint,
    run: run, copyReport: copyReport, state: S
  };
})();
