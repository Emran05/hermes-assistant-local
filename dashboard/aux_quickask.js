// aux_quickask.js — Menu-bar Quick Ask (P2.2, rebuilt 2026-09-03).
//
// Auto-served at /aux_quickask.js.  ONE file, TWO roles, chosen by context:
//
//   * In the menu-bar popover document (a 6-line HTML shell loaded by
//     main.swift via loadHTMLString with baseURL = the dashboard origin, so
//     every fetch is same-origin), window.__HERMES_QUICKASK__ is set and this
//     file BUILDS THE WHOLE POPOVER: status strip, ask field, action chips and
//     the live thread.  The Swift side is frozen — width is pinned at 380 and
//     the only knob we have is the `resize` bridge (clamped 320..620), so the
//     layout measures itself and asks for the height it needs.
//
//   * In the main window (index.html), __HERMES_QUICKASK__ is undefined, so
//     this file adds nothing visible — it only defines
//     window.hermesQuickAskResume, the hand-off shim the popover calls (via the
//     Swift bridge) to resume a job in the real chat surface.
//
// Design: a quiet native menu-bar utility.  Flat surfaces, hairline dividers,
// system type, zero emoji, bespoke SVG, 12-hour times, tabular numerals.  The
// status strip IS the control surface: the model dot wakes/pauses, the Claude
// pill flips escalation, the update dot opens the main window.
//
// What changed from the read-only P2.2 popover:
//   · the input is NEVER disabled by model state (the chat worker wakes an
//     asleep model by itself — the old health gate locked the field ~most of
//     the time now that models are on-demand);
//   · Approve / Deny are wired INLINE (POST /api/chat/approve) instead of
//     bouncing every approval to the main window;
//   · `deep` (Claude auto-route) answers are rendered as a Claude card instead
//     of being dropped on the floor;
//   · one-tap clipboard actions (summarize / explain / rewrite) run in place;
//   · the duplicated "The local model is starting…" note is gone — state lives
//     in the strip and is never appended to the thread;
//   · the popover resizes itself to its content.
// Escape-first everywhere (E() before any innerHTML; qaMd escapes, then
// formats), so nothing a model or the clipboard produces can inject markup.
(function () {
  "use strict";
  var W = (typeof window !== "undefined") ? window : {};
  // NB: the entry point lives at the BOTTOM of this IIFE. Function
  // declarations hoist but `var` INITIALISERS do not, and buildPopover()
  // touches module-level `var`s on its first statement.

  // ==========================================================================
  // MAIN-WINDOW SHIM  — resume a handed-off job in index.html's real chat
  // ==========================================================================
  // Reuses index.html's top-level globals. Classic <script>s share one global
  // lexical scope, so `session` (a top-level `let`) and the `function`
  // declarations (openChat/loadHistory/addBubble/streamJob) are reachable
  // and (for session) reassignable from here. The chat lives on the Agent
  // page only, so the hand-off opens that page (it used to force the Hub's
  // full-screen chat mode, which then stuck as the window's layout).
  function resumeInMain(job) {
    try {
      session = "menubar";                                   // reassigns index.html's let session
      try { localStorage.setItem("hermes_session", "menubar"); } catch (e) {}
      if (typeof openChat === "function") openChat();
      (async function () {
        try {
          if (typeof loadSessions === "function") await loadSessions();
          // W.loadHistory: index.html's. The bare name is THIS file's popover
          // loadHistory (same name, IIFE scope), which draws into POP.thread
          // and threw here, so the hand-off never reached streamJob. The
          // main window's attaches to the conversation's running turn itself
          // (the dashboard's inflight_job; `job` is only the hint for a
          // dashboard that does not send one). Streaming `job` again here drew
          // a turn that had already finished twice: once from the history,
          // once from its last poll.
          if (typeof W.loadHistory === "function") await W.loadHistory(job || undefined);
          else if (job && typeof addBubble === "function" && typeof streamJob === "function") {
            var thinking = addBubble("", "bot", false);
            await streamJob(job, thinking);
          }
        } catch (e) { /* non-fatal: user can re-ask in the main window */ }
      })();
    } catch (e) { /* ignore */ }
  }

  // ==========================================================================
  // POPOVER  — self-contained; index.html globals are NOT available here
  // ==========================================================================
  var SESSION = "menubar";

  function E(s) {
    return String(s == null ? "" : s).replace(/[&<>"]/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c];
    });
  }
  function RM() {
    try { return !!(W.matchMedia && matchMedia("(prefers-reduced-motion:reduce)").matches); }
    catch (e) { return false; }
  }
  function alive() { return !RM() && !document.hidden; }
  var M = W.Motion || null;
  // Motion One takes ONE keyframe object of arrays + seconds; WAAPI takes the
  // same object + ms. Passing a keyframe ARRAY made Motion One write style[0]
  // ("Indexed property setter is not supported") — same bug aux_clip had.
  function anim(el, kf, opt) {
    try {
      if (!el || RM()) return;
      var o = opt || {}, ms = o.duration || 200;
      if (M && M.animate) return M.animate(el, kf, { duration: ms / 1000, easing: o.easing });
      if (el.animate) return el.animate(kf, { duration: ms, easing: o.easing, fill: "both" });
    } catch (e) {}
  }
  function bridge(action, extra) {
    try {
      var mh = W.webkit && W.webkit.messageHandlers && W.webkit.messageHandlers.hermes;
      if (!mh) return false;
      var m = { action: action };
      if (extra) for (var k in extra) m[k] = extra[k];
      mh.postMessage(m);
      return true;
    } catch (e) { return false; }
  }
  function j(url, body) {                       // fetch → json, never throws
    var opt = body ? {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body)
    } : undefined;
    return fetch(url, opt).then(function (r) {
      return r.json().then(function (d) { return d; }, function () { return null; });
    }, function () { return null; });
  }
  // 12-hour, never 24 (CLAUDE.md); a day that is not today is named
  // ("Dec 21, 4:10 PM", with the year when it is not this one)
  function t12(ts) {
    try {
      var d = new Date((ts || Date.now() / 1000) * 1000);
      var h = d.getHours(), m = d.getMinutes();
      var ap = h >= 12 ? "PM" : "AM"; h = h % 12; if (!h) h = 12;
      var n = new Date(), o = { month: "short", day: "numeric" };
      if (d.getFullYear() !== n.getFullYear()) o.year = "numeric";
      return (d.toDateString() === n.toDateString() ? "" : d.toLocaleDateString("en-US", o) + ", ") +
        h + ":" + (m < 10 ? "0" : "") + m + " " + ap;
    } catch (e) { return ""; }
  }

  // The shared renderer (/aux_md.js: tables, quotes, rules, nested lists, code
  // languages, <think> folds) is what the main chat uses. index.html loads it
  // with a <script> tag; the popover shell is frozen in main.swift, so in that
  // document we pull it in ourselves while the parser is still open. The short
  // format pass below stays only as the fallback if that load ever fails.
  // aux_flow.js lets a reply in evenly, as it does there.
  if (window.__HERMES_QUICKASK__ && !window.hermesMd) {
    ["/aux_md.js", "/aux_flow.js"].forEach(function (src) {
      try {
        if (document.readyState === "loading") document.write('<script src="' + src + '"><\/script>');
        else { var s = document.createElement("script"); s.src = src; document.head.appendChild(s); }
      } catch (e) {}
    });
  }
  function qaMd(src) {
    if (window.hermesMd && typeof window.hermesMd.render === "function") return window.hermesMd.render(src);
    var lines = E(src).split("\n"), html = "", list = null, inCode = false;
    var close = function () { if (list) { html += "</" + list + ">"; list = null; } };
    var inline = function (s) {
      s = s.replace(/`([^`]+)`/g, function (_, c) { return "<code>" + c + "</code>"; });
      s = s.replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>");
      s = s.replace(/\[([^\]]+)\]\((https?:\/\/[^)\s]+)\)/g, '<a href="$2" target="_blank" rel="noopener">$1</a>');
      s = s.replace(/(^|[\s(])(https?:\/\/[^\s<)]+)/g, '$1<a href="$2" target="_blank" rel="noopener">$2</a>');
      return s;
    };
    for (var i = 0; i < lines.length; i++) {
      var raw = lines[i];
      if (/^```/.test(raw)) { if (inCode) { html += "</code></pre>"; inCode = false; } else { close(); html += "<pre><code>"; inCode = true; } continue; }
      if (inCode) { html += raw + "\n"; continue; }
      var m;
      if (m = raw.match(/^\s*[-*]\s+(.*)$/)) { if (list !== "ul") { close(); list = "ul"; html += "<ul>"; } html += "<li>" + inline(m[1]) + "</li>"; continue; }
      if (m = raw.match(/^\s*\d+\.\s+(.*)$/)) { if (list !== "ol") { close(); list = "ol"; html += "<ol>"; } html += "<li>" + inline(m[1]) + "</li>"; continue; }
      if (raw.trim() === "") { close(); continue; }
      close(); html += "<p>" + inline(raw) + "</p>";
    }
    if (inCode) html += "</code></pre>";
    close();
    return html;
  }

  // ---- bespoke glyphs (no emoji, ever) --------------------------------------
  var PATHS = {
    send: '<path d="M12 19V5"/><path d="M5.5 11.5 12 5l6.5 6.5"/>',
    stop: '<rect x="6.5" y="6.5" width="11" height="11" rx="2.2" fill="currentColor" stroke="none"/>',
    clip: '<rect x="8.5" y="3" width="7" height="3.6" rx="1.1"/><path d="M8.5 4.8H6.4A1.9 1.9 0 0 0 4.5 6.7v12.4A1.9 1.9 0 0 0 6.4 21h11.2a1.9 1.9 0 0 0 1.9-1.9V6.7a1.9 1.9 0 0 0-1.9-1.9h-2.1"/>',
    sum: '<path d="M4.5 7h15M4.5 12h15M4.5 17h8.5"/>',
    explain: '<circle cx="12" cy="12" r="8.6"/><path d="M9.7 9.4a2.4 2.4 0 1 1 3.2 2.3c-.7.3-1 .8-1 1.5v.4"/><path d="M12 16.8h.01"/>',
    rewrite: '<path d="M12.5 20.5H21"/><path d="M16.3 3.6a2 2 0 0 1 2.8 2.8L7.6 18H4.8v-2.8z"/>',
    cal: '<rect x="3.5" y="5.2" width="17" height="15.3" rx="2.2"/><path d="M3.5 10h17M8.4 3v4M15.6 3v4"/><path d="M8 14h3"/>',
    main: '<path d="M20.5 9.4V4.5h-4.9"/><path d="M20.5 4.5 13 12"/><path d="M19 14.4v4.4a1.7 1.7 0 0 1-1.7 1.7H5.2a1.7 1.7 0 0 1-1.7-1.7V6.7A1.7 1.7 0 0 1 5.2 5h4.4"/>',
    copy: '<rect x="9.2" y="9.2" width="11.3" height="11.3" rx="2.2"/><path d="M5.4 14.8h-.9a2 2 0 0 1-2-2v-8.3a2 2 0 0 1 2-2h8.3a2 2 0 0 1 2 2v.9"/>',
    check: '<path d="M20 6.5 9.4 17.1 4 11.7"/>',
    warn: '<path d="M10.3 3.9 1.9 18a2 2 0 0 0 1.7 3h16.8a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z"/><path d="M12 9.3v4.2M12 17.1h.01"/>',
    down: '<path d="M12 4.5v11"/><path d="M7.2 11l4.8 4.8 4.8-4.8"/><path d="M4.8 19.5h14.4"/>',
    ask: '<path d="M20 12a8 8 0 0 1-11.6 7.1L4 20.5l1.4-4.2A8 8 0 1 1 20 12z"/><path d="M8.5 12h7"/>',
    trash: '<path d="M4.5 7h15"/><path d="M9.5 7V5.4A1.4 1.4 0 0 1 10.9 4h2.2a1.4 1.4 0 0 1 1.4 1.4V7"/><path d="M6.6 7l.8 12a1.6 1.6 0 0 0 1.6 1.5h6a1.6 1.6 0 0 0 1.6-1.5l.8-12"/>'
  };
  function svg(n, size, sw) {
    return '<svg viewBox="0 0 24 24" width="' + size + '" height="' + size + '" fill="none" stroke="currentColor" ' +
      'stroke-width="' + (sw || 1.5) + '" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + (PATHS[n] || "") + "</svg>";
  }
  function dots() { return '<span class="qa-dots"><i></i><i></i><i></i></span>'; }

  // ---- theme ----------------------------------------------------------------
  // This is its OWN document (loadHTMLString with the dashboard origin as
  // baseURL), so index.html's token block does not reach it. Same 4-block
  // pattern as index.html — CLAUDE.md's "theme toggle trap": each explicit
  // block re-declares the FULL palette, or a dark-OS media query leaves the
  // color tokens dark while only color-scheme flips. Values are the app's.
  // A COPY of index.html's four palette blocks (graphite neutrals, 2026-12-21):
  // when those change, change these the same day.
  var _LIGHT =
    "--iris:#5159E0;--iris-2:#6A63E8;--iris-ink:#fff;--quick:#2484B4;" +
    "--ok:#16A34A;--warn:#B45309;--bad:#DC2626;" +
    "--ok-ink:#166534;--warn-ink:#92400E;--bad-ink:#B91C1C;" +
    "--ground:#FAFAFA;--ink:#171717;--muted:#525252;--faint:#737373;" +
    "--glass:#FFFFFF;--glass-2:rgba(23,23,23,.03);--raised:#FFFFFF;" +
    "--edge:rgba(23,23,23,.10);--hairline:rgba(23,23,23,.08);" +
    "--specular:rgba(255,255,255,.9);--cast:rgba(0,0,0,.12);" +
    "--field:rgba(23,23,23,.035);--field-edge:rgba(23,23,23,.13);" +
    "--chip:rgba(23,23,23,.055);" +
    "--float-shadow:0 0 0 1px rgba(23,23,23,.05),0 1px 2px rgba(0,0,0,.05),0 8px 24px rgba(0,0,0,.08);" +
    "--scrim:rgba(0,0,0,.4);" +
    "--caret:url(\"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='%23525252' stroke-width='2' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpolyline points='6 9 12 15 18 9'/%3E%3C/svg%3E\");" +
    "--a1:transparent;--a2:transparent;--a3:transparent;--a4:transparent;--vignette:transparent;" +
    "--user-bubble:rgba(81,89,224,.10);--user-ink:#1c2050;" +
    "--glare:transparent;";
  var _DARK =
    "--iris:#98A2FF;--iris-2:#B3A7FF;--iris-ink:#0a0c14;--quick:#7CD6F5;" +
    "--ok:#4CC38A;--warn:#E0A84A;--bad:#EA5A5F;" +
    "--ok-ink:#4CC38A;--warn-ink:#E0A84A;--bad-ink:#F08084;" +
    "--ground:#141415;--ink:#EDEDED;--muted:#A1A1A6;--faint:#8C8C92;" +
    "--glass:#19191B;--glass-2:rgba(237,237,237,.035);--raised:#232325;" +
    "--edge:rgba(237,237,237,.09);--hairline:rgba(237,237,237,.08);" +
    "--specular:rgba(255,255,255,.06);--cast:rgba(0,0,0,.5);" +
    "--field:rgba(237,237,237,.05);--field-edge:rgba(237,237,237,.12);" +
    "--chip:rgba(237,237,237,.07);" +
    "--float-shadow:0 0 0 1px rgba(0,0,0,.5),0 16px 40px -8px rgba(0,0,0,.6);" +
    "--scrim:rgba(0,0,0,.5);" +
    "--caret:url(\"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='%23A1A1A6' stroke-width='2' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpolyline points='6 9 12 15 18 9'/%3E%3C/svg%3E\");" +
    "--a1:transparent;--a2:transparent;--a3:transparent;--a4:transparent;--vignette:transparent;" +
    "--user-bubble:rgba(152,162,255,.15);--user-ink:#E4E6FF;" +
    "--glare:transparent;";
  // the theme-independent tokens of index.html's :root (radii, type stacks,
  // motion curves and durations), so :root here equals index.html's token for token
  var _RADII = "--radius:12px;--radius-sm:8px;--radius-xs:6px;" +
    "--sans:-apple-system,BlinkMacSystemFont,\"SF Pro Text\",\"Segoe UI\",system-ui,sans-serif;" +
    "--mono:ui-monospace,\"SF Mono\",SFMono-Regular,Menlo,monospace;" +
    "--gel:cubic-bezier(.34,1.56,.64,1);--press:cubic-bezier(.2,0,.4,1);--pop:cubic-bezier(.22,1.28,.42,1);" +
    "--ease-out:cubic-bezier(.22,1,.36,1);--ease-expo:cubic-bezier(.16,1,.3,1);" +
    "--d-press:90ms;--d-micro:150ms;--d-small:220ms;--d-pop:320ms;--d-view:360ms;" +
    "--d-layout:420ms;--d-surface:450ms;";

  function qaApplyTheme() {
    try {
      var t = W.localStorage.getItem("hermes_theme");
      if (t === "light" || t === "dark") document.documentElement.setAttribute("data-theme", t);
      else document.documentElement.removeAttribute("data-theme");
    } catch (e) {}
  }

  var FONT = "-apple-system,BlinkMacSystemFont,'SF Pro Text','Segoe UI',system-ui,sans-serif";
  var TICK = "url(\"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 16 16' fill='none' stroke='%23000' stroke-width='2' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath d='M4 8.5 7 11.5 12 5'/%3E%3C/svg%3E\")";
  var MONO = "ui-monospace,SFMono-Regular,'SF Mono',Menlo,monospace";

  var CSS = [
    ":root{color-scheme:light dark;" + _RADII + _LIGHT + "}",
    "@media(prefers-color-scheme:dark){:root{" + _DARK + "}}",
    ':root[data-theme="light"]{color-scheme:light;' + _RADII + _LIGHT + "}",
    ':root[data-theme="dark"]{color-scheme:dark;' + _RADII + _DARK + "}",
    "*{box-sizing:border-box}",
    // .qa-sbtn sets display:inline-flex, which outranks the UA sheet's
    // [hidden]{display:none} — without this the (hidden) update pill still
    // painted its dot in the strip.
    "[hidden]{display:none!important}",
    "html{-webkit-font-smoothing:antialiased;-moz-osx-font-smoothing:grayscale}",
    "html,body{margin:0;height:100%}",
    "body{font:13px/1.5 " + FONT + ";color:var(--ink);background:transparent;overflow:hidden}",
    // The native popover backdrop follows the OS, not the app. When the user
    // has overridden the theme we must paint our own surface or light ink lands
    // on a dark vibrancy view; when they agree, stay transparent and let the
    // real NSPopover material show through (that is what makes it look native).
    '@media(prefers-color-scheme:dark){:root[data-theme="light"] body{background:var(--raised)}}',
    '@media(prefers-color-scheme:light){:root[data-theme="dark"] body{background:var(--raised)}}',
    "#qa{display:flex;flex-direction:column;height:100vh;overflow:hidden;font:inherit;color:var(--ink);padding:0}",
    "button{font:inherit;color:inherit}",
    // the app's one focus ring (index.html's base rule), at no specificity
    ":where(:focus-visible){outline:2px solid var(--iris);outline-offset:2px}",
    ".num,.qa-deep .h .meta{font-variant-numeric:tabular-nums}",

    // ---------- 1. status strip: quiet text controls ----------
    ".qa-strip{flex:0 0 auto;display:flex;align-items:center;gap:4px;height:36px;padding:0 8px;",
    "border-bottom:1px solid var(--hairline)}",
    ".qa-sbtn{position:relative;display:inline-flex;align-items:center;gap:8px;height:28px;padding:0 8px;border:0;border-radius:var(--radius-xs);",
    "background:transparent;color:var(--muted);font-size:12px;font-weight:400;cursor:pointer;white-space:nowrap;",
    "transition-property:background-color,color,transform;transition-duration:150ms;transition-timing-function:var(--ease-out)}",
    // 28px tall, 40px to the pointer
    '.qa-sbtn::after{content:"";position:absolute;inset:-6px 0}',
    ".qa-sbtn:hover{background:var(--chip);color:var(--ink)}",
    ".qa-sbtn:active{transform:scale(.97)}",
    ".qa-sbtn:focus-visible{outline:2px solid var(--iris);outline-offset:1px}",
    ".qa-model{flex:1 1 auto;min-width:0;justify-content:flex-start}",
    ".qa-model .txt{display:flex;min-width:0;overflow:hidden;white-space:nowrap}",
    // both parts give way when the row is short: the name takes an ellipsis,
    // the state phrase is cut from its END (its coda gives way twice as fast,
    // so the name keeps roughly half the row) and the state word itself never
    // shrinks. .st is display:contents so name, word and coda share one row.
    ".qa-model .txt b{flex:0 1 auto;color:var(--ink);font-weight:500;min-width:0;overflow:hidden;text-overflow:ellipsis}",
    ".qa-model .txt .st{display:contents}",
    ".qa-model .txt .st .w{flex:none}",
    ".qa-model .txt .st .coda{flex:0 1000 auto;min-width:0;overflow:hidden;text-overflow:ellipsis}",   // the coda gives way first
    // THE STATE BEAD (the app's signature, drawn the same on every surface):
    // awake = solid 8px ink; working = solid 8px accent, pulsing ONLY while a
    // turn really runs; asleep = hollow 1.5px muted ring; paused = hollow
    // 1.5px warn ring; starting = solid accent, pulsing (a model load is real
    // work); offline = solid --bad; an approval waiting = solid --warn, still.
    // The same drawings as index.html's .pdot.
    ".qa-dot{flex:0 0 auto;box-sizing:border-box;width:8px;height:8px;border-radius:50%;background:var(--ink)}",
    ".qa-dot.work{background:var(--iris)}",
    ".qa-dot.sleep,.qa-dot.pause{background:transparent;border:1.5px solid var(--muted)}",
    ".qa-dot.pause{border-color:var(--warn)}.qa-dot.off{background:var(--bad)}.qa-dot.wait{background:var(--warn)}",
    // a turn never paints over the asleep, paused, offline or approval drawings
    ".qa-model[data-turn] .qa-dot:not(.sleep):not(.pause):not(.off):not(.wait),.qa-dot.start{background:var(--iris);border:0;animation:qaPulse 1.2s var(--ease-out) infinite alternate}",
    "@keyframes qaPulse{from{opacity:1}to{opacity:.35}}",
    // the bead means model state and nothing else: the update and Claude
    // controls keep their dot element but do not draw it
    ".qa-upd .qa-dot,.qa-cl .qa-dot{display:none}",
    ".qa-upd{color:var(--ink)}",
    // the Claude switch reads as a state, not a pill: "Claude off" in muted
    // text, "Claude on" in ink on a quiet fill
    ".qa-cl{padding:0 8px}",
    '.qa-cl[aria-pressed="true"]{background:var(--chip);color:var(--ink)}',
    ".qa-cl i{font-style:normal;font-size:12px;color:var(--muted)}",
    '.qa-cl[aria-pressed="true"] i{color:var(--ink)}',
    ".qa-more{padding:0 8px}",
    ".qa-menu{position:absolute;top:36px;right:8px;z-index:50;min-width:184px;padding:4px;border-radius:var(--radius-sm);",
    "background:var(--raised);border:1px solid var(--edge);box-shadow:var(--float-shadow);",
    "display:flex;flex-direction:column;gap:2px}",
    ".qa-menu button{display:flex;align-items:center;gap:8px;width:100%;height:32px;padding:0 8px;border:0;border-radius:4px;",
    "background:transparent;color:var(--ink);font-size:13px;text-align:left;cursor:pointer;",
    "transition-property:background-color;transition-duration:120ms;transition-timing-function:var(--ease-out)}",
    ".qa-menu button:hover{background:var(--chip)}",
    ".qa-menu button:focus-visible{outline:2px solid var(--iris);outline-offset:-2px}",
    ".qa-menu button svg{color:var(--muted)}",

    // ---------- 2. ask field: one field, one flat send ----------
    ".qa-ask{flex:0 0 auto;padding:12px 12px 0}",
    ".qa-field{display:flex;align-items:flex-end;gap:8px;padding:4px 4px 4px 12px;border-radius:var(--radius-sm);",
    "border:1px solid var(--field-edge);background:var(--field);",
    "transition-property:border-color,box-shadow;transition-duration:150ms;transition-timing-function:var(--ease-out)}",
    ".qa-field:focus-within{border-color:var(--iris);box-shadow:0 0 0 3px color-mix(in srgb,var(--iris) 16%,transparent)}",
    ".qa-field textarea{flex:1;min-width:0;border:0;outline:none;background:transparent;resize:none;color:var(--ink);",
    "font:13px/20px " + FONT + ";padding:4px 0;max-height:80px;overflow-y:auto}",
    ".qa-field textarea::placeholder{color:var(--muted)}",
    ".qa-go{position:relative;flex:0 0 auto;width:28px;height:28px;padding:0;border:0;border-radius:var(--radius-xs);cursor:pointer;display:flex;",
    "align-items:center;justify-content:center;background:var(--iris);color:var(--iris-ink);",
    "transition-property:transform,background-color,color;transition-duration:150ms;transition-timing-function:var(--ease-out)}",
    '.qa-go::after{content:"";position:absolute;inset:-6px}',
    ".qa-go:active{transform:scale(.94)}",
    ".qa-go:focus-visible{outline:2px solid var(--iris);outline-offset:2px}",
    // resting state is a quiet ghost button, not a faded primary one
    ".qa-go[disabled]{background:transparent;color:var(--faint);cursor:default}",
    ".qa-go[data-busy]{background:var(--chip);color:var(--muted)}",
    // Stop (a chat turn is running): a neutral chip with an ink square, never the accent Send
    ".qa-go[data-stop]{background:var(--chip);color:var(--ink);box-shadow:inset 0 0 0 1px var(--field-edge)}",
    ".qa-go[data-stop][aria-disabled=true]{color:var(--muted);cursor:default}",

    // ---------- 3. actions: a quiet row of text actions ----------
    ".qa-acts{flex:0 0 auto;display:flex;gap:4px;padding:8px;overflow-x:auto;overflow-y:hidden;",
    "scrollbar-width:none;-ms-overflow-style:none;border-bottom:1px solid var(--hairline)}",
    ".qa-acts::-webkit-scrollbar{display:none}",
    ".qa-acts.fade-r{-webkit-mask-image:linear-gradient(90deg,#000 0,#000 calc(100% - 34px),transparent);",
    "mask-image:linear-gradient(90deg,#000 0,#000 calc(100% - 34px),transparent)}",
    ".qa-acts.fade-l{-webkit-mask-image:linear-gradient(90deg,transparent,#000 26px);",
    "mask-image:linear-gradient(90deg,transparent,#000 26px)}",
    ".qa-acts.fade-l.fade-r{-webkit-mask-image:linear-gradient(90deg,transparent,#000 26px,#000 calc(100% - 34px),transparent);",
    "mask-image:linear-gradient(90deg,transparent,#000 26px,#000 calc(100% - 34px),transparent)}",
    ".qa-chip{position:relative;flex:0 0 auto;display:inline-flex;align-items:center;gap:8px;height:28px;padding:0 8px;",
    "border:0;border-radius:var(--radius-xs);background:transparent;color:var(--muted);cursor:pointer;",
    "font-size:13px;font-weight:400;white-space:nowrap;",
    "transition-property:transform,background-color,color;transition-duration:150ms;transition-timing-function:var(--ease-out)}",
    // ≥40px hit target without letting neighbours overlap (gap is 4px)
    '.qa-chip::after{content:"";position:absolute;inset:-6px -2px}',
    ".qa-chip:hover{color:var(--ink);background:var(--chip)}",
    ".qa-chip:active{transform:scale(.97)}",
    ".qa-chip:focus-visible{outline:2px solid var(--iris);outline-offset:-2px}",
    // the highlighted action (Return runs it): a surface step with a hairline
    ".qa-chip.sel{color:var(--ink);background:var(--chip);box-shadow:inset 0 0 0 1px var(--field-edge)}",
    ".qa-chip svg{color:var(--muted)}",
    ".qa-chip:hover svg,.qa-chip.sel svg{color:var(--ink)}",
    ".qa-chip[disabled]{background:transparent;color:var(--muted);cursor:default}",

    // ---------- 4. thread ----------
    ".qa-th{flex:1 1 auto;min-height:0;overflow-y:auto;overflow-x:hidden;padding:12px 12px 12px;",
    "display:flex;flex-direction:column;align-items:stretch;gap:2px}",
    ".qa-th::-webkit-scrollbar{width:8px}",
    ".qa-th::-webkit-scrollbar-thumb{background:var(--hairline);border-radius:4px;border:2px solid transparent;background-clip:padding-box}",
    ".qa-turn{display:flex;flex-direction:column;align-items:flex-start;max-width:100%;margin-bottom:8px}",
    ".qa-turn.user{align-items:flex-end}",
    ".qa-b{max-width:100%;font-size:13px;line-height:20px;",
    "word-break:break-word;overflow-wrap:anywhere;text-wrap:pretty}",
    // the owner's line: a neutral chip bubble (as in the main window); the
    // reply: plain text on the surface
    ".qa-b.user{max-width:85%;padding:8px 12px;border-radius:var(--radius-sm);background:var(--chip);color:var(--ink)}",
    ".qa-b.bot{padding:0 2px;color:var(--ink)}",
    ".qa-b.bot.err{color:var(--bad-ink)}",
    ".qa-b .md p{margin:0 0 8px}.qa-b .md p:last-child{margin:0}",
    ".qa-b .md code{font:12px/1.4 " + MONO + ";background:var(--chip);padding:1px 4px;border-radius:4px}",
    ".qa-b .md pre{background:var(--glass-2);border:1px solid var(--hairline);padding:8px 12px;border-radius:var(--radius-xs);overflow-x:auto;margin:8px 0}",
    ".qa-b .md pre code{background:none;padding:0}",
    ".qa-b .md ul,.qa-b .md ol{margin:4px 0;padding-left:20px}",
    ".qa-b .md li{margin:2px 0}",
    ".qa-b .md a,.qa-deep .bd a{color:var(--ink);text-decoration:underline;text-underline-offset:2px;text-decoration-color:color-mix(in srgb,var(--ink) 40%,transparent)}",
    ".qa-b .md strong{font-weight:500}",
    ".qa-b .md h1,.qa-b .md h2,.qa-b .md h3,.qa-b .md h4,.qa-b .md h5,.qa-b .md h6{font-size:13px;margin:8px 0 4px;font-weight:500;line-height:20px}",
    ".qa-b .md h1:first-child,.qa-b .md h2:first-child,.qa-b .md h3:first-child{margin-top:0}",
    ".qa-b .md blockquote{margin:4px 0;padding:0 12px;border-left:2px solid var(--hairline);color:var(--muted)}",
    ".qa-b .md hr{border:0;border-top:1px solid var(--hairline);margin:8px 0}",
    ".qa-b .md del{color:var(--muted)}",
    ".qa-b .md ul ul,.qa-b .md ol ol,.qa-b .md ul ol,.qa-b .md ol ul{margin:0}",
    ".qa-b .md-table{overflow-x:auto;margin:8px 0;border:1px solid var(--hairline);border-radius:var(--radius-xs)}",
    ".qa-b .md table{border-collapse:collapse;font-size:12px;min-width:100%;font-variant-numeric:tabular-nums}",
    ".qa-b .md th,.qa-b .md td{padding:4px 8px;border-bottom:1px solid var(--hairline);text-align:left;vertical-align:top}",
    ".qa-b .md th{font-weight:500;color:var(--muted);background:var(--glass-2);white-space:nowrap}",
    ".qa-b .md tr:last-child td{border-bottom:0}",
    // (in a reply and in Claude's answer)
    ".md-task{display:inline-flex;align-items:baseline;gap:8px}ul>li:has(>.md-task){list-style:none}",
    // a COPY of index.html's checkbox: this window has no shared sheet
    ".md-task input{-webkit-appearance:none;appearance:none;box-sizing:border-box;flex:none;width:16px;height:16px;margin:0;" +
      "border:1.5px solid var(--muted);border-radius:4px;transform:translateY(3px)}",
    ".md-task input:checked{background:var(--iris);border-color:var(--iris)}",
    ".md-task input:checked::before{content:'';display:block;width:16px;height:16px;margin:-1.5px;background:var(--iris-ink);" +
      "-webkit-mask:" + TICK + ";mask:" + TICK + "}",
    "@media(forced-colors:active){.md-task input{-webkit-appearance:auto;appearance:auto}.md-task input::before{content:none}}",
    ".qa-b .md-think{margin:4px 0 8px;color:var(--muted)}.qa-b .md-think summary{cursor:pointer;font-weight:500}",
    ".qa-b .md-think[open]{padding:4px 8px;border-left:2px solid var(--hairline)}",
    ".qa-deep .bd blockquote{margin:4px 0;padding:0 12px;border-left:2px solid var(--hairline);color:var(--muted)}",
    ".qa-deep .bd hr{border:0;border-top:1px solid var(--hairline);margin:8px 0}",
    ".qa-deep .bd h1,.qa-deep .bd h2,.qa-deep .bd h3,.qa-deep .bd h4{font-size:13px;margin:8px 0 4px;font-weight:500}",
    ".qa-deep .bd pre{background:var(--glass-2);border:1px solid var(--hairline);padding:8px 12px;border-radius:var(--radius-xs);overflow-x:auto;margin:8px 0}",
    ".qa-deep .bd pre code{background:none;padding:0}",
    ".qa-deep .bd .md-table{overflow-x:auto;margin:8px 0;border:1px solid var(--hairline);border-radius:var(--radius-xs)}",
    ".qa-deep .bd table{border-collapse:collapse;font-size:12px;min-width:100%;font-variant-numeric:tabular-nums}",
    ".qa-deep .bd th,.qa-deep .bd td{padding:4px 8px;border-bottom:1px solid var(--hairline);text-align:left}",
    ".qa-deep .bd th{font-weight:500;color:var(--muted);background:var(--glass-2)}",
    ".qa-deep .bd tr:last-child td{border-bottom:0}",
    // streaming caret: inline at the end of the LAST block, not a stray block
    // of its own on a new line (which is what appending a <span> after the
    // rendered markdown produced)
    ".qa-b.bot .md{text-wrap:wrap;position:relative}",                 // pretty would lay words already read out again
    '.qa-b.stream .md>p:last-child::after{content:"\\258C";color:var(--muted);opacity:.8;position:absolute;margin-left:1px}',   // out of the line: it never sends a word to the next one
    '.qa-b.stream .md:empty::after{content:"\\258C";color:var(--muted);opacity:.8}',
    ".qa-ba{display:flex;gap:12px;height:24px;margin:4px 2px 0;opacity:0;",
    "transition-property:opacity;transition-duration:150ms;transition-timing-function:var(--ease-out)}",
    ".qa-turn:hover .qa-ba,.qa-ba:focus-within{opacity:1}",
    ".qa-ba button{position:relative;border:0;background:transparent;color:var(--muted);cursor:pointer;",
    "font-size:12px;font-weight:400;padding:0;display:inline-flex;align-items:center;gap:4px;",
    "transition-property:color;transition-duration:120ms;transition-timing-function:var(--ease-out)}",
    '.qa-ba button::after{content:"";position:absolute;inset:-8px -6px}',
    ".qa-ba button:hover{color:var(--ink)}",
    ".qa-ba button:focus-visible{outline:2px solid var(--iris);outline-offset:2px;border-radius:4px}",
    ".qa-line{display:flex;align-items:center;gap:8px;padding:4px 2px;font-size:12px;color:var(--muted);",
    "align-self:flex-start;max-width:100%;text-wrap:pretty}",
    ".qa-line.err{color:var(--bad-ink)}",
    ".qa-line .lk{position:relative;border:0;border-radius:4px;background:transparent;color:var(--ink);cursor:pointer;font-size:12px;font-weight:500;padding:2px 4px;margin:-2px -4px;",
    "text-decoration:none;transition-property:background-color;transition-duration:150ms;transition-timing-function:var(--ease-out)}",
    ".qa-line .lk:hover:not([disabled]){background:var(--chip)}",
    ".qa-line .lk[disabled]{color:var(--faint);cursor:default}",
    '.qa-line .lk::after{content:"";position:absolute;inset:-12px -6px}',
    ".qa-dots{display:inline-flex;gap:2px;align-items:center}",
    ".qa-dots i{width:4px;height:4px;border-radius:50%;background:currentColor;opacity:.3;animation:qaBlink 1.2s infinite}",
    ".qa-dots i:nth-child(2){animation-delay:.16s}.qa-dots i:nth-child(3){animation-delay:.32s}",
    "@keyframes qaBlink{0%,100%{opacity:.22}45%{opacity:.85}}",

    // approval + Claude card — top-level thread blocks, never nested in a bubble.
    // The approval card is the one loud thing in the popover: a warn edge and
    // a faint warn wash, flat, with the command in full and two plain buttons.
    ".qa-appr{align-self:stretch;margin:8px 0;padding:12px;border-radius:var(--radius);",
    "border:1px solid color-mix(in srgb,var(--warn) 55%,transparent);",
    "background:color-mix(in srgb,var(--warn) 8%,transparent)}",
    ".qa-appr .h{display:flex;align-items:center;gap:8px;font-size:13px;font-weight:600;color:var(--ink)}",
    ".qa-appr .h svg{flex:0 0 auto;color:var(--warn)}",
    // E15: no inner scroll — WebKit's overlay scrollbar is invisible until
    // scrolled, so a clipped command hid lines with no cue; the card grows and
    // the thread (which shows its scrollbar) scrolls instead
    ".qa-appr code{display:block;margin:8px 0 12px;padding:8px 12px;border-radius:var(--radius-xs);",
    "font:12px/1.5 " + MONO + ";background:color-mix(in srgb,var(--ink) 7%,transparent);white-space:pre-wrap;overflow-wrap:anywhere;tab-size:4}",
    ".qa-appr .pol{margin:4px 0 0;font-size:12px;color:var(--muted);overflow-wrap:anywhere}",
    ".qa-appr .long{margin:-4px 0 12px;font-size:12px;font-weight:600;color:var(--warn-ink)}",
    ".qa-appr .row{display:flex;gap:8px}",
    ".qa-appr .row button{position:relative;flex:1;height:32px;padding:4px 12px;border-radius:var(--radius-sm);cursor:pointer;font-size:13px;line-height:20px;font-weight:500;",
    "border:1px solid var(--field-edge);background:var(--field);color:var(--ink);",
    "transition-property:transform,background-color,border-color;transition-duration:150ms;transition-timing-function:var(--ease-out)}",
    // 32px to the eye, 40px to the pointer (measured inside the 1px border)
    '.qa-appr .row button::after{content:"";position:absolute;inset:-5px 0}',
    ".qa-appr .row button:hover:not([disabled]){background:var(--chip)}",
    ".qa-appr .row button:active:not([disabled]){transform:scale(.97)}",
    ".qa-appr .row button:focus-visible{outline:2px solid var(--iris);outline-offset:2px}",
    ".qa-appr .row button.ok{background:var(--iris);border-color:transparent;color:var(--iris-ink)}",
    ".qa-appr .row button.ok:hover:not([disabled]){background:var(--iris);filter:brightness(1.07)}",
    // its first half second on screen takes no press (approvalBox's hold): the
    // quiet fill, same size, then the accent at once, with no fade
    ".qa-appr .row button.ok{transition-property:transform}",
    '.qa-appr .row button.ok[aria-disabled="true"]:not([disabled]){background:var(--chip);border-color:var(--hairline);',
    'color:color-mix(in srgb,var(--ink) 50%,var(--muted));filter:none;transform:none;cursor:default}',
    '@media(forced-colors:active){.qa-appr .row button.ok[aria-disabled="true"]{border-style:dashed}}',
    ".qa-appr .row button[disabled]{background:var(--field);border-color:var(--hairline);color:var(--faint);cursor:default}",
    ".qa-appr .row button.ok[disabled]{background:var(--chip)}",
    ".qa-appr .sub{margin-top:8px;text-align:center}",
    ".qa-appr .sub button{position:relative;border:0;background:transparent;color:var(--muted);font-size:12px;cursor:pointer;",
    "text-decoration:underline;text-underline-offset:2px;padding:4px 8px}",
    '.qa-appr .sub button::after{content:"";position:absolute;inset:-4px 0 -8px}',
    ".qa-appr .sub button:hover{color:var(--ink)}",
    ".qa-deep{align-self:stretch;margin:8px 0;padding:12px;border-radius:var(--radius);",
    "border:1px solid var(--edge);background:var(--glass-2)}",
    ".qa-deep .h{display:flex;align-items:center;gap:8px;font-size:12px;font-weight:500;color:var(--muted)}",
    ".qa-deep .h svg{color:var(--muted)}",
    ".qa-deep .h .meta{margin-left:auto;font:400 12px/1 " + MONO + ";color:var(--muted)}",
    ".qa-deep .bd{margin-top:8px;font-size:13px;line-height:20px;color:var(--ink);text-wrap:pretty;word-break:break-word}",
    ".qa-deep .bd p{margin:0 0 8px}.qa-deep .bd p:last-child{margin:0}",
    ".qa-deep .bd ul,.qa-deep .bd ol{margin:4px 0;padding-left:20px}",
    ".qa-deep .bd code{font:12px/1.4 " + MONO + ";background:var(--chip);padding:1px 4px;border-radius:4px}",
    ".qa-deep.err{border-color:color-mix(in srgb,var(--bad) 45%,transparent);background:color-mix(in srgb,var(--bad) 6%,transparent)}",
    ".qa-deep.err .h,.qa-deep.err .h svg{color:var(--bad-ink)}",

    // empty state
    ".qa-empty{margin:auto 0;padding:16px 12px;text-align:center;display:flex;flex-direction:column;gap:8px;align-items:center}",
    ".qa-empty .t{font-size:13px;color:var(--muted);text-wrap:balance}",
    ".qa-empty .k{font-size:12px;color:var(--muted);display:inline-flex;align-items:center;gap:4px}",
    // keycaps: the mono at 12, a small surface step with a hairline
    ".qa-empty kbd{font:400 12px/16px " + MONO + ";background:var(--chip);border:0;border-radius:var(--radius-xs);",
    "box-shadow:inset 0 -1px 0 var(--hairline);padding:2px 4px;color:var(--muted)}",

    "@media (prefers-reduced-motion:reduce){*{animation:none!important}",
    ".qa-chip:active,.qa-go:active,.qa-sbtn:active,.qa-appr .row button:active{transform:none}}"
  ].join("");

  // ---- module state ---------------------------------------------------------
  var POP = {
    root: null, strip: null, thread: null, ask: null, acts: null,
    input: null, go: null, model: null, claude: null, upd: null, menu: null,
    built: false, busy: false, job: null
  };
  var STATE = {
    modelLabel: "Local model", modelState: "unknown", waking: false, wakeAt: 0,
    pausing: false,           // a Pause is deciding (up to ~20 s)
    mute: false,              // the dashboard itself did not answer
    claude: null,             // null = unknown, true/false = escalation switch
    update: null,             // {latest} when an update is available
    lastPrompt: "", filter: "", sel: 0, clipCat: null, lastTouch: Date.now()
  };
  var RZ = { t: null, last: 0 };
  var CLIP = { hooked: false, waiters: [] };

  function showFatal(e) {
    try { console.error("[quickask] fatal:", (e && e.stack) || e); } catch (x) {}
    var d = document.getElementById("qa");
    if (d) d.textContent = "Quick Ask failed to load. Reopen to retry.";
  }

  // ==========================================================================
  // dynamic height  — measure, then ask Swift for it (clamped 320..620)
  // ==========================================================================
  // The thread is `flex:1`, so its scrollHeight can never report LESS than the
  // box it was given — measuring that way pinned the popover at whatever height
  // it already had and it could never shrink. Sum the children instead.
  function threadH() {
    var th = POP.thread; if (!th) return 0;
    var cs = W.getComputedStyle(th);
    var h = (parseFloat(cs.paddingTop) || 0) + (parseFloat(cs.paddingBottom) || 0);
    var gap = parseFloat(cs.rowGap) || 0, kids = th.children;
    for (var i = 0; i < kids.length; i++) {
      var k = kids[i];
      h += k.offsetHeight;
      if (i) h += gap;
      if (k.classList && k.classList.contains("qa-empty")) continue;   // auto margins would lie
      var ks = W.getComputedStyle(k);
      h += (parseFloat(ks.marginTop) || 0) + (parseFloat(ks.marginBottom) || 0);
    }
    return h;
  }
  function measureH() {
    try {
      var h = 0;
      if (POP.strip) h += POP.strip.offsetHeight;
      if (POP.ask) h += POP.ask.offsetHeight;
      if (POP.acts) h += POP.acts.offsetHeight;
      h += threadH();
      return Math.round(h);
    } catch (e) { return 460; }
  }
  function fit() {
    clearTimeout(RZ.t);
    RZ.t = setTimeout(function () {
      syncFade();
      var h = Math.max(320, Math.min(620, measureH()));
      if (Math.abs(h - RZ.last) < 4) return;
      RZ.last = h;
      try { document.documentElement.setAttribute("data-qa-h", String(h)); } catch (e) {}
      bridge("resize", { h: h });
    }, 80);
  }

  // ==========================================================================
  // thread primitives
  // ==========================================================================
  function scrollDown() {
    var t = POP.thread; if (!t) return;
    t.scrollTop = t.scrollHeight; POP.top = t.scrollTop; POP.follow = true;
  }
  // Is the end being followed? By the chat's rule (index.html chatAtEnd): up from
  // where the page last put it is away, however little, until the end is reached
  // again by going down to it. Words come too often for a distance: whoever went
  // up slowly was pulled back at every one.
  function atEnd() {
    var t = POP.thread, g = POP.glide; if (!t || !t.clientHeight) return POP.follow !== false;
    var top = t.scrollTop, gap = t.scrollHeight - top - t.clientHeight;
    if (gap < 1 || gap < 4 && !(top <= POP.top)) POP.follow = true;
    else if (top !== POP.top && !(g && g.lag && top > POP.top)) POP.follow = false;
    POP.top = top;
    return POP.follow !== false;
  }
  // The thread is about to change: the function this returns, called after it,
  // takes a reader who was at the end to the new end and leaves any other where
  // they were: on the waiting card if that is what they see (index.html chatStick)
  // soft: the reply grew, and the thread glides to its end (aux_flow.js)
  function stick(soft) {
    var t = POP.thread, end = atEnd() && !(POP.glide && POP.glide.held()), g = end && POP.glide || null, was = g && soft ? g.y() : null, ap = t && !end ? t.querySelector(".qa-appr") : null, y = null;
    if (ap) {
      var a = ap.getBoundingClientRect(), r = t.getBoundingClientRect();
      if (a.top < r.bottom && a.bottom > r.top) y = a.top;
    }
    return function () {
      if (g && soft) g.grew(was);
      else if (end) scrollDown();
      else if (y !== null && ap.isConnected) t.scrollTop += Math.round(ap.getBoundingClientRect().top - y);
    };
  }
  function clearEmpty() {
    var e = POP.thread && POP.thread.querySelector(".qa-empty");
    if (e) e.remove();
  }
  // {reply: true}: a part of the reply. A waiting approval stays last, and in
  // view, so it goes above that card and pulls no reader down.
  function place(node, opt) {
    clearEmpty();
    var part = !!(opt && opt.reply), ap = part ? POP.thread.querySelector(".qa-appr") : null, keep = part ? stick() : null;
    POP.thread.insertBefore(node, ap);
    if (!(opt && opt.quiet)) anim(node, { opacity: [0, 1], transform: ["translateY(4px)", "translateY(0px)"] }, { duration: 160, easing: "ease-out" });
    if (keep) keep(); else scrollDown();
    fit();
    return node;
  }

  // one turn = bubble + (bot only) its hover actions
  function turn(text, who, asMd, opt) {
    var d = document;
    var wrap = d.createElement("div"); wrap.className = "qa-turn " + who;
    var b = d.createElement("div"); b.className = "qa-b " + who;
    if (asMd) { var m = d.createElement("div"); m.className = "md"; m.innerHTML = qaMd(text); b.appendChild(m); }
    else b.textContent = text;
    wrap.appendChild(b);
    if (who === "bot") wrap.appendChild(botActions(b));
    place(wrap, opt);
    return b;
  }
  function botActions(bubble) {
    var d = document;
    var row = d.createElement("div"); row.className = "qa-ba";
    var copy = d.createElement("button");
    copy.type = "button"; copy.innerHTML = svg("copy", 16) + "<span>Copy</span>";
    copy.title = "Copy this answer";
    copy.onclick = function () {
      clipWrite(bubble.textContent || "").then(function () {
        copy.innerHTML = svg("check", 16) + "<span>Copied</span>";
        setTimeout(function () { copy.innerHTML = svg("copy", 16) + "<span>Copy</span>"; }, 1100);
      });
    };
    var main = d.createElement("button");
    main.type = "button"; main.textContent = "Continue in main";
    main.title = "Open this conversation in the main window";
    main.onclick = function () { bridge("openMain", { session: SESSION }); };
    row.appendChild(copy); row.appendChild(main);
    return row;
  }
  function line(text, kind) {
    var d = document, n = d.createElement("div");
    n.className = "qa-line" + (kind ? " " + kind : "");
    n.textContent = text;
    if (kind === "err") n.setAttribute("role", "alert");
    return place(n);
  }
  function busyLine(text) {
    var d = document, n = d.createElement("div");
    n.className = "qa-line";
    n.innerHTML = dots() + '<span class="t"></span>';
    n.querySelector(".t").textContent = text;
    n.setLabel = function (t) { var s = n.querySelector(".t"); if (s) s.textContent = t; fit(); };
    return place(n);
  }
  function emptyState() {
    var d = document, n = d.createElement("div");
    n.className = "qa-empty";
    n.innerHTML = '<div class="t">Ask, or run an action on what you just copied</div>' +
      '<div class="k"><kbd>&#8963;</kbd><kbd>&#8997;</kbd><kbd>Space</kbd> opens this from anywhere</div>';
    POP.thread.appendChild(n);
    fit();
  }

  // ==========================================================================
  // Claude (deep) card — its own block; never a card inside a bubble
  // ==========================================================================
  function deepCard(d) {
    var el = document.createElement("div");
    el.className = "qa-deep";
    el.innerHTML = '<div class="h"><span class="lab"></span><span class="meta"></span></div>' +
      '<div class="bd"></div>';
    place(el, { reply: true });
    fillDeep(el, d);
    return el;
  }
  function fillDeep(el, d) {
    if (!el || !d) return;
    var lab = el.querySelector(".lab"), meta = el.querySelector(".meta"), bd = el.querySelector(".bd");
    var thinking = d.state === "thinking", keep = stick();   // before it grows
    el.classList.toggle("err", !thinking && d.ok === false);
    if (thinking) {
      lab.textContent = "Claude";
      meta.textContent = "thinking…";
      bd.innerHTML = ""; bd.appendChild(document.createTextNode(""));
      bd.innerHTML = dots();
    } else if (d.ok === false) {
      lab.textContent = d.refused ? "Claude declined" : "Claude unavailable";
      meta.textContent = t12();
      // never an exception name or a reason code
      var e = String(d.error || "");
      bd.textContent = d.text || (/^internal:|\b[A-Z]\w*(?:Error|Expired|Exception)\b/.test(e) ? "" : e) ||
        "Claude could not answer this.";
    } else {
      lab.textContent = "Claude · " + (d.model || "sonnet");
      var secs = d.ms ? (d.ms / 1000).toFixed(d.ms < 10000 ? 1 : 0) + "s" : "";
      meta.textContent = [secs, t12(d.ts)].filter(Boolean).join(" · ");
      bd.innerHTML = qaMd(d.text || "");
    }
    keep(); fit();
  }

  // ==========================================================================
  // status strip
  // ==========================================================================
  // one word per state, the app's own (index.html modelVerdict): awake,
  // asleep, paused, starting, offline; "unknown" (no answer yet) has none
  var STATE_TEXT = {
    unknown: "",
    ready: "awake",
    asleep: "asleep · wakes on demand",
    paused: "paused · tap to resume",
    starting: "starting",
    offline: "offline"
  };
  // when the update pill takes room in the strip, the state loses its coda
  var STATE_SHORT = { asleep: "asleep", paused: "paused" };
  // the state bead's class (see .qa-dot in CSS): awake has none; a running
  // turn adds [data-turn] on the button (syncGo), which pulses it
  var STATE_DOT = { unknown: "sleep", ready: "", asleep: "sleep", paused: "pause", starting: "work start", offline: "off" };

  function renderStrip() {
    if (!POP.model) return;
    var s = STATE.modelState;
    var dot = POP.model.querySelector(".qa-dot");
    var wait = !!POP.wait;                       // an approval waiting beats every other state
    POP.waitShown = wait;
    dot.className = "qa-dot " + (wait ? "wait" : (STATE_DOT[s] || ""));
    var txt = POP.model.querySelector(".txt");
    txt.innerHTML = "";
    var b = document.createElement("b"); b.textContent = wait ? "Waiting for approval" : STATE.modelLabel;
    txt.appendChild(b);
    var phrase = wait ? "" : (STATE.update && STATE_SHORT[s]) || STATE_TEXT[s] || "";
    var st = document.createElement("span"); st.className = "st";
    // the state word stays whole; only the coda after it may be cut short
    var cut = phrase.indexOf(" · ");
    var w = document.createElement("span"); w.className = "w";
    w.textContent = phrase ? "\u00a0· " + (cut < 0 ? phrase : phrase.slice(0, cut)) : "";
    st.appendChild(w);
    if (cut >= 0) {
      var coda = document.createElement("span"); coda.className = "coda";
      // a leading plain space would collapse at the start of its own box
      coda.textContent = "\u00a0" + phrase.slice(cut + 1);
      st.appendChild(coda);
    }
    txt.appendChild(st);
    POP.model.title = wait ? "Waiting for approval — the action is shown below"
      : s === "asleep" ? "The model is suspended to free memory — tap to wake it now (it also wakes on your next question)"
        : s === "paused" ? "The model is paused — tap to resume it"
          : s === "ready" ? "Tap to pause the model and free its memory"
            : s === "starting" ? "Loading the model"
              : s === "offline" ? (STATE.mute ? "The dashboard is not answering" : "The model is not answering — tap to start it")
                : "";

    if (POP.claude) {
      var on = STATE.claude === true;
      POP.claude.setAttribute("aria-pressed", on ? "true" : "false");
      POP.claude.querySelector("i").textContent = STATE.claude == null ? "…" : (on ? "on" : "off");
      POP.claude.title = on ? "Claude escalation is on — tap to turn it off"
        : "Claude escalation is off — tap to turn it on";
    }
    if (POP.upd) {
      var u = STATE.update;
      POP.upd.hidden = !u;
      if (u) {
        POP.upd.querySelector(".v").textContent = "Update";
        POP.upd.title = "Version " + u + " is available — open the main window to update";
        POP.upd.setAttribute("aria-label", POP.upd.title);
      }
    }
    renderChips();
    fit();
  }

  function beginWake() {
    STATE.waking = true; STATE.wakeAt = Date.now();
    STATE.modelState = "starting"; renderStrip();
  }
  // why an agent call failed, for the end of a sentence (never a raw exception)
  function whyNot(d) {
    if (!d) return " — the dashboard did not answer.";
    var e = String(d.error || "").replace(/\b[A-Z]\w*(?:Error|Expired|Exception)\b.*$/, function (m) {
      return /time/i.test(m) ? "timed out" : "not available";
    }).replace(/[\s.]+$/, "");
    return e ? ": " + e + "." : ".";
  }
  // wake and resume: say so when the server refused, instead of "starting"
  function startModel(url, failed, onFail) {
    beginWake();
    j(url, {}).then(function (d) {
      if (d && d.ok !== false) {
        if (!STATE.waking && STATE.modelState !== "ready") beginWake();   // a poll may have read the old marker meanwhile
      } else {
        STATE.waking = false;
        line(failed + whyNot(d), "err");
        if (onFail) onFail();
      }
      setTimeout(refreshState, 900);
    });
  }
  function refreshState() {
    j("/api/health").then(function (h) {
      j("/api/models").then(function (m) {
        if (m && m.active) {
          var lab = null;
          (m.models || []).forEach(function (x) { if (x && x.id === m.active) lab = x.label || x.id; });
          STATE.modelLabel = lab || String(m.active).split("/").pop();
        }
        if (STATE.pausing) return;               // the pause's own answer decides
        STATE.mute = !m;
        var online = h ? !!h.model_online : STATE.modelState === "ready";
        // a cold start is ~30-50s; give up on the optimistic "starting" after
        // two minutes so a refused/failed start does not lie forever
        if (STATE.waking && (Date.now() - STATE.wakeAt) > 120000) STATE.waking = false;
        if (!m) STATE.modelState = "offline";
        else if (online) { STATE.waking = false; STATE.modelState = "ready"; }
        else if (m.paused) { STATE.waking = false; STATE.modelState = "paused"; }
        else if (STATE.waking) STATE.modelState = "starting";
        else if (m.idle_suspended) STATE.modelState = "asleep";
        else if (m.starting === true) STATE.modelState = "starting";
        // a turn is running on it: slow to answer is not "offline"
        else if (POP.busy && POP.job) STATE.modelState = "ready";
        else STATE.modelState = "offline";
        renderStrip();
      });
    });
  }
  function modelTap() {
    var s = STATE.modelState;
    if (POP.wait) { scrollDown(); return; }              // the card, not the model, needs the owner
    if (STATE.pausing) return;
    if (s === "asleep" || (s === "offline" && !STATE.mute)) {
      startModel("/api/agent/wake", "The model could not be " + (s === "offline" ? "started" : "woken"));
    } else if (s === "paused") {
      startModel("/api/agent/resume", "The model could not be resumed");
    } else if (s === "ready") {
      // paused is said only once the server says so: a pause can take 20 s, or fail
      STATE.pausing = true;
      var pend = busyLine("pausing the model…");
      j("/api/agent/pause", {}).then(function (d) {
        STATE.pausing = false;
        pend.remove();
        if (d && d.ok) {
          STATE.modelState = "paused"; renderStrip();
          line("Model paused — its memory is free again. Tap the dot to resume.");
        } else line("The model could not be paused" + whyNot(d), "err");
        setTimeout(refreshState, 700);
      });
    } else if (STATE.mute) refreshState();
  }
  function claudeTap() {
    var next = !(STATE.claude === true);
    STATE.claude = next; renderStrip();                    // optimistic
    j("/api/claude/escalate", { enabled: next }).then(function (d) {
      if (!d || d.ok === false) { STATE.claude = !next; line("Could not change the Claude switch.", "err"); }
      else STATE.claude = !!d.enabled;
      renderStrip();
    });
  }
  function refreshUpdate() {
    j("/api/update/check").then(function (d) {
      STATE.update = (d && d.update_available && d.latest) ? String(d.latest).replace(/^v/, "") : null;
      renderStrip();
    });
  }

  // ---- overflow menu --------------------------------------------------------
  function closeMenu() { if (POP.menu) { POP.menu.remove(); POP.menu = null; } }
  function openMenu(anchor) {
    if (POP.menu) { closeMenu(); return; }
    var d = document, m = d.createElement("div");
    m.className = "qa-menu";
    var items = [
      ["main", "Open main window", function () { bridge("openMain", { session: SESSION }); }],
      // two presses, not confirm(): the app shows that dialog on the main
      // window, which may be hidden behind this popover
      ["trash", "Clear conversation", clearThread, "Clear — press again"]
    ];
    items.forEach(function (it) {
      var b = d.createElement("button");
      b.type = "button";
      b.innerHTML = svg(it[0], 16) + "<span></span>";
      b.querySelector("span").textContent = it[1];
      b.onclick = function () {
        if (it[3] && !b.getAttribute("data-armed")) {
          b.setAttribute("data-armed", "1");
          b.querySelector("span").textContent = it[3];
          return;
        }
        closeMenu(); it[2]();
      };
      // a held Return is one press, never both
      b.addEventListener("keydown", function (e) {
        if ((e.key === "Enter" || e.key === " ") && e.repeat) e.preventDefault();
      });
      m.appendChild(b);
    });
    POP.root.appendChild(m);
    POP.menu = m;
    anim(m, { opacity: [0, 1], transform: ["translateY(-4px)", "translateY(0px)"] }, { duration: 180, easing: "cubic-bezier(.22,1,.36,1)" });
    setTimeout(function () {
      d.addEventListener("mousedown", function once(ev) {
        if (POP.menu && !POP.menu.contains(ev.target) && ev.target !== anchor) closeMenu();
        if (!POP.menu) d.removeEventListener("mousedown", once);
      });
    }, 0);
  }
  function clearThread() {
    j("/api/sessions/delete", { session: SESSION }).then(function (d) {
      if (!d || !d.ok) { line("Could not clear this conversation.", "err"); return; }
      POP.thread.innerHTML = "";
      emptyState();
      fit();
    });
  }

  // ==========================================================================
  // clipboard  (read via the Swift bridge, then navigator; write the same way)
  // ==========================================================================
  // aux_clip.js loads AFTER this file and installs its own window.__clipDeliver,
  // clobbering anything we define at load time. So hook it lazily, on first use
  // (long after both files ran), and CHAIN to whatever is already there so the
  // Clipboard Actions sheet keeps working.
  function hookClip() {
    if (CLIP.hooked) return;
    CLIP.hooked = true;
    var prev = W.__clipDeliver;
    W.__clipDeliver = function (t) {
      try { if (typeof prev === "function") prev(t); } catch (e) {}
      var ws = CLIP.waiters; CLIP.waiters = [];
      ws.forEach(function (r) { try { r(typeof t === "string" ? t : ""); } catch (e) {} });
    };
  }
  function hasBridge(name) {
    try { return !!(W.webkit && W.webkit.messageHandlers && W.webkit.messageHandlers[name]); }
    catch (e) { return false; }
  }
  function clipRead() {
    if (hasBridge("hermesClip")) {
      hookClip();
      return new Promise(function (resolve) {
        var done = false;
        var fin = function (s) { if (!done) { done = true; resolve(s); } };
        CLIP.waiters.push(fin);
        try { W.webkit.messageHandlers.hermesClip.postMessage({ action: "read" }); }
        catch (e) { fin(null); }
        setTimeout(function () { fin(null); }, 900);
      }).then(function (s) { return (s != null) ? s : clipRead2(); });
    }
    return clipRead2();
  }
  function clipRead2() {
    try {
      if (W.navigator && navigator.clipboard && navigator.clipboard.readText) {
        return navigator.clipboard.readText().then(
          function (t) { return (typeof t === "string") ? t : null; },
          function () { return null; });
      }
    } catch (e) {}
    return Promise.resolve(null);
  }
  function clipWrite(text) {
    if (hasBridge("hermesClipWrite")) {
      try { W.webkit.messageHandlers.hermesClipWrite.postMessage({ action: "write", text: text }); return Promise.resolve(true); }
      catch (e) {}
    }
    try {
      if (W.navigator && navigator.clipboard && navigator.clipboard.writeText) {
        return navigator.clipboard.writeText(text).then(function () { return true; }, function () { return false; });
      }
    } catch (e) {}
    return Promise.resolve(false);
  }

  var CLIP_ERR = {
    empty: "Nothing to act on — the clipboard looks empty.",
    not_text: "That doesn't look like text.",
    too_long: "That selection is too long — trim it and try again.",
    bad_action: "Unknown action.",
    disabled: "Clipboard actions are turned off in settings.",
    model_error: "The model is busy or slow — try again."
  };
  var CLIP_CUT = "Cut off: the text was longer than this action can return, " +
    "so the result above is incomplete. Don't paste it over the original.";

  function runClip(action, label) {
    if (POP.busy) return;
    POP.busy = true; syncGo();
    var src = null;
    clipRead().then(function (t) {
      var text = (typeof t === "string" ? t : "").trim();
      var fromField = false;
      if (!text) {                                  // fall back to what's typed
        text = (POP.input.value || "").trim();
        fromField = !!text && text.charAt(0) !== "/";
        if (!fromField) text = "";
      }
      if (!text) {
        POP.busy = false; syncGo();
        line("Nothing on the clipboard to " + label.toLowerCase() + ".", "err");
        return;
      }
      src = text;
      var head = document.createElement("div");
      head.className = "qa-turn user";
      var hb = document.createElement("div"); hb.className = "qa-b user";
      hb.textContent = label + " · " + text.length.toLocaleString() + " chars" +
        (fromField ? " from the ask field" : "");
      head.appendChild(hb); place(head);
      var pend = busyLine("Running " + label.toLowerCase() + "…");
      return j("/api/clip/transform", { action: action, text: text, source: "menubar" })
        .then(function (d) {
          pend.remove();
          POP.busy = false; syncGo();
          if (d && d.ok) {
            turn(d.result || "", "bot", true);
            // the model hit its output cap — never let a partial proofread
            // pass for the whole text (C22)
            if (d.truncated_output) line(CLIP_CUT, "err");
            return;
          }
          var err = d && d.error;
          if (err === "model_offline" && STATE.modelState === "starting") {
            line("The local model is still starting. Try again in a moment.", "err");
          } else if (err === "model_offline") {
            // named by the strip's own state, so the two never disagree
            var off = STATE.modelState === "offline", held = STATE.modelState === "paused";
            var label2 = held ? "Resume it" : off ? "Start it" : "Wake it";
            var n = document.createElement("div");
            n.className = "qa-line err"; n.setAttribute("role", "alert");
            n.innerHTML = "<span></span>";
            n.querySelector("span").textContent = "The local model is " +
              (held ? "paused" : off ? "not answering" : "asleep") + ".";
            var b = document.createElement("button");
            b.className = "lk"; b.type = "button"; b.textContent = label2;
            b.onclick = function () {
              b.disabled = true; b.textContent = "Starting…";
              startModel(held ? "/api/agent/resume" : "/api/agent/wake",
                "The model could not be " + (held ? "resumed" : off ? "started" : "woken"), function () {
                  b.disabled = false; b.textContent = label2;
                });
            };
            n.appendChild(b);
            place(n);
          } else {
            line(CLIP_ERR[err] || "Could not reach the local model.", "err");
          }
        });
    }).catch(function () {
      POP.busy = false; syncGo();
      line("Could not read the clipboard.", "err");
    });
  }

  // ==========================================================================
  // Ask Claude (quick) — a direct bridge call, rendered as a Claude card
  // ==========================================================================
  function askClaude() {
    if (POP.busy) return;
    var typed = (POP.input.value || "").trim();
    if (typed.charAt(0) === "/") typed = "";
    var go = function (task, note) {
      if (!task) { line("Type a question (or copy some text) first, then ask Claude.", "err"); return; }
      POP.busy = true; syncGo();
      if (typed) { POP.input.value = ""; grow(); setFilter(""); }
      turn(task.length > 400 ? task.slice(0, 400) + "…" : task, "user", false);
      if (note) line(note);
      var card = deepCard({ state: "thinking" });
      j("/api/claude/think", { task: task, depth: "quick" }).then(function (d) {
        POP.busy = false; syncGo();
        if (!d) { fillDeep(card, { ok: false, error: "Could not reach Claude." }); return; }
        fillDeep(card, {
          ok: d.ok !== false && !!(d.text || d.response), refused: d.refused,
          text: d.text || d.response, model: d.model, ms: d.ms,
          error: d.error, reason: d.reason, ts: Date.now() / 1000
        });
      });
    };
    if (typed) { go(typed, null); return; }
    clipRead().then(function (t) {
      var c = (typeof t === "string" ? t : "").trim();
      go(c, c ? "Asked about " + c.length.toLocaleString() + " chars from the clipboard." : null);
    });
  }

  // ==========================================================================
  // action chips
  // ==========================================================================
  function actionList() {
    var cat = STATE.clipCat, acts = [];
    // Labels come from /api/clip/actions when it answers ("Summarize",
    // "Explain", "Rewrite"); the shared clipboard glyph is what says *what*
    // they act on, which keeps three one-tap actions readable at 380px instead
    // of two-and-a-half. The full sentence lives in the tooltip.
    ["summarize", "explain", "rewrite"].forEach(function (k) {
      if (cat && cat.actions && !cat.actions[k]) return;      // catalog says no
      var a = cat && cat.actions && cat.actions[k];
      var label = (a && a.label) || (k.charAt(0).toUpperCase() + k.slice(1));
      acts.push({
        id: "clip:" + k, icon: "clip", label: label,
        title: label + " what's on the clipboard",
        run: function () { runClip(k, label + " clipboard"); }
      });
    });
    acts.push({
      id: "plan", icon: "cal", label: "Plan my day", title: "Ask for a plan for today",
      run: function () { send("Plan my day: what should I focus on today, and in what order?"); }
    });
    if (STATE.claude === true) {
      acts.push({
        id: "claude", icon: "ask", label: "Ask Claude",
        title: "Send what you typed (or the clipboard) straight to Claude",
        run: askClaude
      });
    }
    acts.push({
      id: "main", icon: "main", label: "Continue in main",
      title: "Open this conversation in the main window",
      run: function () { bridge("openMain", { session: SESSION }); }
    });
    return acts;
  }
  function visibleActions() {
    var q = STATE.filter.replace(/^\//, "").trim().toLowerCase();
    return actionList().filter(function (a) {
      return !q || a.label.toLowerCase().indexOf(q) >= 0 || a.id.indexOf(q) >= 0;
    });
  }
  function renderChips() {
    if (!POP.acts) return;
    var d = document, list = visibleActions();
    POP.acts.innerHTML = "";
    if (!list.length) {
      var n = d.createElement("div");
      n.className = "qa-chip"; n.setAttribute("disabled", "");
      n.textContent = "No action matches “" + STATE.filter.replace(/^\//, "") + "”";
      POP.acts.appendChild(n);
    }
    if (STATE.sel >= list.length) STATE.sel = 0;
    list.forEach(function (a, i) {
      var b = d.createElement("button");
      b.type = "button";
      b.className = "qa-chip" + (STATE.filter && i === STATE.sel ? " sel" : "");
      b.innerHTML = svg(a.icon || "ask", 16) + "<span></span>";
      b.querySelector("span").textContent = a.label;
      b.title = a.title || a.label;
      b.onclick = function () {
        if (STATE.filter) { POP.input.value = ""; grow(); setFilter(""); }
        a.run();
      };
      POP.acts.appendChild(b);
    });
    syncFade();
  }
  // fade an edge only when there is really more to scroll to
  function syncFade() {
    var a = POP.acts; if (!a) return;
    try {
      var more = a.scrollWidth - a.clientWidth;
      a.classList.toggle("fade-r", more > 2 && a.scrollLeft < more - 2);
      a.classList.toggle("fade-l", a.scrollLeft > 2);
    } catch (e) {}
  }
  function setFilter(v) {
    STATE.filter = v; STATE.sel = 0; renderChips();
    if (v) POP.acts.scrollLeft = 0;
    fit();
  }

  // ==========================================================================
  // chat
  // ==========================================================================
  function syncGo() {
    // the state bead pulses while — and only while — a local chat turn really
    // runs (never for Ask Claude or a clipboard action)
    if (POP.model) {
      if (POP.busy && POP.job) POP.model.setAttribute("data-turn", "");
      else POP.model.removeAttribute("data-turn");
      if (!!POP.wait !== !!POP.waitShown) renderStrip();
    }
    if (!POP.go) return;
    if (POP.busy && POP.job) {
      // a chat turn is running: the go button is Stop (POST /api/chat/stop,
      // once). Return in the field never stops — only this button does.
      var stopping = POP.stopping === POP.job;
      POP.go.disabled = false;
      POP.go.removeAttribute("data-busy");
      if (!POP.go.getAttribute("data-stop")) POP.stopAt = Date.now();   // it takes Send's place now
      POP.go.setAttribute("data-stop", "1");
      POP.go.setAttribute("aria-disabled", stopping ? "true" : "false");
      POP.go.setAttribute("aria-label", stopping ? "Stopping\u2026" : "Stop");
      POP.go.title = stopping ? "Stopping\u2026" : "Stop this reply";
      POP.go.innerHTML = stopping ? dots() : svg("stop", 16);
      return;
    }
    if (POP.go.getAttribute("data-stop")) {
      POP.go.removeAttribute("data-stop");
      POP.go.removeAttribute("aria-disabled");
      POP.go.setAttribute("aria-label", "Send");
      POP.go.title = "Send (Return)";
    }
    var has = !!(POP.input.value || "").trim();
    POP.go.disabled = POP.busy || !has;
    if (POP.busy) { POP.go.setAttribute("data-busy", "1"); POP.go.innerHTML = dots(); }
    else { POP.go.removeAttribute("data-busy"); POP.go.innerHTML = svg("send", 16); }
  }
  function grow() {
    var t = POP.input; if (!t) return;
    t.style.height = "auto";
    t.style.height = Math.min(t.scrollHeight, 80) + "px";
    fit();
  }

  // one entry point for Return and the go button: "/query" runs the highlighted
  // action, anything else is a message
  function submit() {
    if (STATE.filter) {
      var list = visibleActions();
      if (!list.length) return;
      var a = list[Math.min(STATE.sel, list.length - 1)];
      POP.input.value = ""; grow(); setFilter(""); syncGo();
      a.run();
      return;
    }
    send();
  }

  function send(text) {
    if (POP.busy) return;
    text = (text == null ? (POP.input.value || "") : text).trim();
    if (!text) return;
    STATE.lastPrompt = text;
    try { W.localStorage.setItem("hermes_qa_last", text); } catch (e) {}
    POP.input.value = ""; grow(); setFilter("");
    POP.busy = true; syncGo();
    var mine = turn(text, "user", false);
    var asleep = STATE.modelState === "asleep" || STATE.modelState === "starting" ||
      STATE.modelState === "offline";
    var woke = asleep && !STATE.waking;          // this send is what claims "starting"
    // The chat worker wakes an asleep model itself — never block the send.
    var pend = busyLine(asleep ? "waking the model (~40 s)…" : "thinking…");
    if (asleep) { beginWake(); }
    j("/api/chat", { message: text, session: SESSION }).then(function (d) {
      if (d && d.job && !d.busy) { POP.job = d.job; syncGo(); poll(d.job, pend); return; }
      pend.remove();
      POP.busy = false; syncGo();
      // B11 / E72: no turn started — busy (the main window can hold
      // "menubar" too), refused (agent paused, memory ceiling) or the
      // dashboard unreachable. Nothing was sent, so the message leaves the
      // thread and the text goes back in the box (unless something new was
      // typed meanwhile).
      if (mine && mine.parentNode) mine.parentNode.remove();
      if (woke) STATE.waking = false;
      if (!POP.input.value) { POP.input.value = text; grow(); syncGo(); }
      if (d && d.reply) line(d.reply, d.ok ? "" : "err");
      else line("Could not reach the dashboard.", "err");
      refreshState();
      focusInput();
    });
  }

  function poll(job, pend) {
    var bubble = null, appr = null, answered = null, deep = null, deepSeen = false;
    var flow = null, len = 0, grew = 0, drawn = null, tall = 0;     // the words on their way in
    if (W.hermesFlow && hermesFlow.glide) POP.glide = hermesFlow.glide({
      box: POP.thread, foot: function () { return pend && pend.isConnected && !appr ? pend : null; },
      end: atEnd, live: alive, put: function () { POP.top = POP.thread.scrollTop; }
    });
    var write = function (el, text, whole) {
      if (!W.hermesFlow || !W.hermesMd) { var keep = stick(); el.innerHTML = qaMd(text); keep(); fit(); return; }
      if (!flow) flow = hermesFlow.open(el, {
        render: qaMd, live: alive, sel: function () { return function () {}; },
        around: function (f) { var keep = stick(true); f(); keep(); if (el.offsetHeight !== tall) { tall = el.offsetHeight; fit(); } }
      });
      if (whole || text !== drawn) flow.write(text, whole);
      drawn = text;
    };
    var ensure = function () {
      if (!bubble) {
        bubble = turn("", "bot", true, { reply: true });
        POP.thread.appendChild(pend);       // keep the status line last
      }
      return bubble;
    };
    var finish = function () {
      if (POP.glide) POP.glide.stop();
      POP.glide = null;
      if (flow) flow.close();
      if (pend && pend.parentNode) pend.remove();
      POP.busy = false; POP.job = null; POP.stopping = null; POP.wait = false; syncGo(); fit(); focusInput();
    };
    var loop = function () {
      j("/api/chat/poll?job=" + encodeURIComponent(job)).then(function (d) {
        if (!d) { setTimeout(loop, 1200); return; }
        if (d.gone) {
          finish();
          line("That request was lost (did the dashboard restart?) — ask again.", "err");
          return;
        }
        if (d.stopping && !d.done && POP.stopping !== job) { POP.stopping = job; syncGo(); }   // stopped elsewhere
        // B01: one card per approval_id — a different request replaces it, an
        // answered one is never rebuilt (the poll can lag the click by ~1 s)
        var aid = (d.state === "approval" && d.approval) ? String(d.approval.approval_id || "") : null;
        // an unanswered approval beats everything: while it waits nothing here
        // says a command is running or a reply is being written
        var wait = !d.done && aid !== null && aid !== answered && POP.stopping !== job;
        if (!!POP.wait !== wait) { POP.wait = wait; syncGo(); }
        if (d.text) {
          var b0 = ensure();
          // (the end has a way of its own; a card or a Stop never waits for words)
          if (!d.done) write(b0.querySelector(".md"), W.hermesMd && hermesMd.soFar ? hermesMd.soFar(d.text) : d.text, wait || !!d.stopping);
          b0.classList.toggle("stream", !d.done && !wait);
        }
        if (!d.done && pend && pend.setLabel) {
          var st = d.status ? String(d.status) : "";
          if (st && !/[.…!?]$/.test(st)) st += "…";           // "running web_search" reads as live
          pend.setLabel(wait ? "waiting for your approval…" : (st || (d.text ? "writing…" : "thinking…")));
        }
        if (d.deep && !deep) deep = deepCard(d.deep);
        else if (d.deep && deep) fillDeep(deep, d.deep);
        if (d.deep && d.deep.state !== "thinking") deepSeen = true;

        if (appr && appr.dataset.aid !== aid) { appr.remove(); appr = null; }
        if (aid !== null && !appr && aid !== answered) {
          appr = approvalBox(job, d.approval, function () {
            answered = aid;
            POP.wait = false; syncGo();
            if (appr && appr.dataset.aid === aid) appr = null;   // not a newer card
          });
          appr.dataset.aid = aid;
          if (POP.glide) POP.glide.stop();
          POP.thread.appendChild(pend);
          scrollDown(); fit();
        }

        if (d.done) {
          if (POP.glide) POP.glide.stop();
          var b = ensure(), last = d.reply || d.text || "", md = b.querySelector(".md"), keep = stick();
          b.classList.remove("stream");
          if (flow) flow.end(last); else md.innerHTML = qaMd(last);
          keep();
          if (d.err && !d.stopped) b.classList.add("err");   // a stop is not an error; the reply says so
          if (appr) { appr.remove(); appr = null; }
          finish();
          // A03 / E72: the reply is on screen but not in the conversation —
          // say so, as the main window does, before it is lost on the next open
          if (d.persisted === false) {
            line("This reply could not be saved to the conversation — copy it before closing.", "err");
          }
          STATE.waking = false;                  // the turn is over: the server's answer decides now
          refreshState();
          // the Claude answer can land AFTER the local turn (aux_autoroute runs
          // it in parallel) — keep watching so it is never dropped
          if (d.deep && d.deep.state === "thinking") pollDeep(job, deep);
          else if (!deepSeen && d.deep) fillDeep(deep, d.deep);
          return;
        }
        if (d.text && d.text.length > len) { len = d.text.length; grew = Date.now(); }
        setTimeout(loop, flow && !wait && alive() && Date.now() - grew < 1500 ? 220 : 700);   // small lumps are easier to even out
      });
    };
    loop();
  }
  // The owner's Stop for the running chat turn (one POST per job). The reply
  // — the kept text and the server's stopped line — arrives through poll().
  function qaStop() {
    var job = POP.job;
    if (!job || !POP.busy || POP.stopping === job) return;
    POP.stopping = job; POP.wait = false; syncGo();
    if (W.hermesFlow) hermesFlow.land();
    try {   // a waiting card goes inert at once; the server refuses it too
      POP.thread.querySelectorAll(".qa-appr button").forEach(function (b) { b.disabled = true; });
    } catch (e) {}
    j("/api/chat/stop", { job: job }).then(function (r) {
      if (!r || (r.ok === false && !r.gone)) {
        if (POP.stopping === job) POP.stopping = null;
        // the action still waits, so its card answers again; one whose own
        // answer is out stays off until that comes back
        [].forEach.call(POP.thread.querySelectorAll(".qa-appr .sub button,.qa-appr:not([data-answering]) .row button"),
          function (b) { b.disabled = false; });
        syncGo();
        line("Hermes could not be told to stop \u2014 try again.", "err");
      }
    });
  }
  function pollDeep(job, card) {
    var n = 0;
    var tick = function () {
      if (n++ > 180) return;                       // ≤ 3 min in the popover
      j("/api/claude/autoroute/job?job=" + encodeURIComponent(job)).then(function (d) {
        if (!d || d.gone || !d.deep) return;
        fillDeep(card || (card = deepCard(d.deep)), d.deep);
        if (d.deep.state === "thinking") setTimeout(tick, 1000);
      });
    };
    setTimeout(tick, 1000);
  }

  // E15: bidi and default-ignorable characters in a command are shown as
  // ⟦U+XXXX⟧, so the text read is the text that runs. A COPY of aux_github.js
  // HIDDEN_RE (the mirror of aux_ghchanges.py _GHC_HIDDEN_RE; index.html's
  // streamJob has the same copy) — change all or none
  // (t_e15_approval_multiline.py compares them code point by code point).
  function qaMarkHidden(s) {
    var QA_HIDDEN_RE = null;   // built per call: approvals are rare, and the function stays self-contained
    try {
      QA_HIDDEN_RE = new RegExp("(?:[\\u00ad\\u034f\\u061c\\u115f\\u1160\\u17b4\\u17b5\\u180e\\u200b-\\u200f\\u2028-\\u202e" +
        "\\u2060-\\u206f\\u3164\\uffa0\\ufeff\\ufff0-\\ufffb" +
        "\\u{1bca0}-\\u{1bca3}\\u{1d173}-\\u{1d17a}\\u{e0000}-\\u{e0fff}" +
        "\\x00-\\x08\\x0b\\x0c\\x0e-\\x1f\\x7f-\\x9f]|[\\ufe00-\\ufe0f\\u180b-\\u180d\\u180f]{2,})", "gu");
    } catch (e) {
      try {
        QA_HIDDEN_RE = new RegExp("(?:[\\u00ad\\u034f\\u061c\\u115f\\u1160\\u17b4\\u17b5\\u180e\\u200b-\\u200f\\u2028-\\u202e" +
          "\\u2060-\\u206f\\u3164\\uffa0\\ufeff\\ufff0-\\ufffb" +
          "\\x00-\\x08\\x0b\\x0c\\x0e-\\x1f\\x7f-\\x9f]|[\\ufe00-\\ufe0f\\u180b-\\u180d\\u180f]{2,})", "g");
      } catch (e2) { QA_HIDDEN_RE = null; }
    }
    s = String(s == null ? "" : s);
    if (!QA_HIDDEN_RE) return s;
    return s.replace(QA_HIDDEN_RE, function (m) {
      var out = "";
      Array.from(m).forEach(function (ch) {
        var h = ch.codePointAt(0).toString(16).toUpperCase();
        while (h.length < 4) h = "0" + h;
        out += "\u27e6U+" + h + "\u27e7";
      });
      return out;
    });
  }

  // Review R4: index.html streamJob's `shape`. The body between the
  // SHAPE-BODY markers is THE SAME TEXT there and here — change both or
  // neither (t_s3_shape_copies.py compares the two line by line). A bare CR
  // draws nothing, a run of blanks of 40 characters or 80 columns (U+2800)
  // draws an empty block, 4+ stacked combining marks rise over the lines
  // above: each is marked, as the GitHub sheet does (aux_github.js DL/DX).
  function qaShape(s) {
    // SHAPE-BODY-BEGIN
    var mk = null;
    try { mk = new RegExp("[\\p{Mn}\\p{Me}]{4,}", "gu"); } catch (e) {
      mk = /[\u0300-\u036f\u0483-\u0489\u0591-\u05c7\u0610-\u061a\u064b-\u065f\u0670\u06d6-\u06ed\u0900-\u0903\u093a-\u094f\u0e31-\u0e3a\u0e47-\u0e4e\u0f71-\u0fbc\u1ab0-\u1aff\u1dc0-\u1dff\u20d0-\u20f0\ua670-\ua672\ufe20-\ufe2f]{4,}/g;
    }
    var pl = function (n, w) { return n + " " + w + (n === 1 ? "" : "s"); };
    return String(s).replace(/\r(?!\n)/g, "\u27e6U+000D\u27e7")
      .replace(/[ \t\u00a0\u1680\u2000-\u200a\u202f\u205f\u2800\u3000]{2,}/g, function (m) {
        // the server's C-longline rule (aux_ghchanges.py _ghc_blank_width): a run
        // is marked at 40 blanks OR 80 columns, a tab counting 8 and U+3000 /
        // U+2800 counting 2; the words are the GitHub sheet's (aux_github.js blankWord)
        var sp = 0, tb = 0, cols = 0, i, c;
        for (i = 0; i < m.length; i++) {
          c = m.charAt(i);
          if (c === " ") sp++; else if (c === "\t") tb++;
          cols += c === "\t" ? 8 : (c === "\u3000" || c === "\u2800") ? 2 : 1;
        }
        if (m.length < 40 && cols < 80) return m;
        var ot = m.length - sp - tb, parts = [];
        if (sp) parts.push(pl(sp, "space"));
        if (tb) parts.push(pl(tb, "tab"));
        if (ot) parts.push(pl(ot, "other blank character"));
        return "\u27e6" + (parts.length > 2 ? parts.slice(0, -1).join(", ") + " and " + parts[parts.length - 1] : parts.join(" and ")) + "\u27e7";
      })
      .replace(mk, function (m) { return "\u27e6" + pl(Array.from(m).length, "combining mark") + "\u27e7"; });
    // SHAPE-BODY-END
  }

  function approvalBox(job, a, onGone) {
    var d = document, box = d.createElement("div");
    var raw = String(a.command || a.summary || a.tool || a.name || "a sensitive action");
    // a long command: the thread lands on its LAST lines, right above Approve
    var nl = raw.split("\n").length;
    var long = (nl > 12 || raw.length > 1200) ? "This command is " + nl + " line" + (nl === 1 ? "" : "s") +
      " (" + raw.length + " characters) long \u2014 scroll up and read all of it before you approve." : "";
    // E03 seam: why the Trust policy is asking (permissions.decide()'s reason,
    // carried as approval._policy) — the same quiet line the main window's card
    // shows: text, marked like the command, one line, at most 300 characters.
    var pr = (a._policy && typeof a._policy === "object" && typeof a._policy.reason === "string") ? a._policy.reason : "";
    var pol = pr.trim() ? qaShape(qaMarkHidden(pr)).replace(/\s*[\r\n\u2028\u2029]+\s*/g, " ").trim() : "";
    if (pol.length > 300) pol = pol.slice(0, 299).replace(/[\ud800-\udbff]$/, "") + "\u2026";
    box.className = "qa-appr";
    box.innerHTML = '<div class="h">' + svg("warn", 16) + "<span>Needs your approval</span></div>" +
      (pol ? '<div class="pol"></div>' : "") +
      "<code></code>" + (long ? '<div class="long"></div>' : "") + "<div class=\"row\"></div>" +
      '<div class="sub"><button type="button">Review it in the main window</button></div>';
    if (pol) box.querySelector(".pol").textContent = pol;
    if (long) box.querySelector(".long").textContent = long;
    box.querySelector("code").textContent = qaShape(qaMarkHidden(raw));
    var row = box.querySelector(".row");
    // Approve does nothing until it has been on screen for half a second: a
    // click meant for what stood there before approves nothing. The body
    // between the HOLD-BODY markers is THE SAME TEXT as index.html streamJob's
    // `hold` — change both or neither (t_approve_hold.py compares them).
    var hold = function (b) {
      // HOLD-BODY-BEGIN
      var HOLD = 500, since = null, view = false, lid = false, due = null, wake = 0, tick = 0, io = null;
      var own = false, mouse = null, space = 0, key = null;
      var now = function () { return performance.now(); };
      // when it happened, not when a busy page got round to it
      var at = function (e) { return e && e.timeStamp > 0 ? Math.min(e.timeStamp, now()) : now(); };
      var sight = function (t) {                   // in view with nothing over it: seen since t
        if ((view && !lid) === (since !== null)) return;
        since = since === null ? t : null; clearTimeout(wake);
        b.setAttribute("aria-disabled", "true");
        if (since !== null) wake = setTimeout(function () { b.setAttribute("aria-disabled", "false"); }, t + HOLD - now());
      };
      var cover = function () {                    // a sheet, a pop-out, a menu or a toast over it: no observer tells
        try {
          var r = b.getBoundingClientRect();
          lid = [.1, .5, .9].some(function (x) {
            var e = document.elementFromPoint(r.left + r.width * x, r.top + r.height / 2);
            return !!e && !b.contains(e);
          });
        } catch (e) { lid = false; }
        sight(now());
      };
      var look = function () {                     // drawn, or the window is shown again
        var t = due = now();
        view = false; sight(t);
        if (document.hidden) return;
        try {
          io.disconnect(); io.observe(b);          // reports with the next frame. One that never does, or
          requestAnimationFrame(function () { requestAnimationFrame(function () { if (due === t) { view = true; sight(t); } }); });
        } catch (e) { view = true; sight(t); }     // none at all, must not leave the button dead: from the draw
      };
      // when the last press began; 0: not on this button, so its click does nothing
      var press = function (e) {
        var mine = b.contains(e.target);
        mouse = mine && (own || !(e.detail > 1)) ? at(e) : 0;   // a double click that began elsewhere is not ours
        own = mine;
      };
      var keys = function (e) {                    // Enter clicks as it goes down, Space as it comes up
        var up = e.type === "keyup";
        var bar = e.key === " " || e.code === "Space";      // with Option held the key is a no-break space
        if (bar && !up && !e.repeat) space = b.contains(e.target) ? at(e) : 0;
        if (up ? !bar : e.key !== "Enter") return;
        key = up ? space : e.repeat ? 0 : at(e);
        setTimeout(function () { key = null; }, 0);
      };
      var live = function (f) { return function (e) { if (b.isConnected) f(e); else off(); }; };
      var on = { mousedown: live(press), keydown: live(keys), keyup: live(keys), visibilitychange: live(look) };
      var off = function () {
        Object.keys(on).forEach(function (k) { document.removeEventListener(k, on[k], true); });
        clearInterval(tick);
        if (io) io.disconnect();
      };
      b.setAttribute("aria-disabled", "true");
      try {
        Object.keys(on).forEach(function (k) { document.addEventListener(k, on[k], true); });
        tick = setInterval(live(cover), 100);
        io = new IntersectionObserver(live(function (l) {
          due = null;
          l.forEach(function (e) { view = e.intersectionRatio >= .5; });
          cover();
        }), { threshold: .5 });
      } catch (e) {}
      look();
      return function (e) {                        // true: this press does nothing
        var t = e && e.detail && mouse !== null ? mouse : key === null ? at(e) : key;
        return since === null || t < since + HOLD;
      };
      // HOLD-BODY-END
    };
    [["approve", "Approve", "ok"], ["deny", "Deny", ""]].forEach(function (c) {
      var b = d.createElement("button");
      b.type = "button"; b.textContent = c[1]; if (c[2]) b.className = c[2];
      var early = c[0] === "approve" ? hold(b) : null;
      b.onclick = function (e) {
        if (early && early(e)) return;
        var kbd = d.activeElement === b;           // the card had the keyboard: the field gets it
        row.querySelectorAll("button").forEach(function (x) { x.disabled = true; });
        box.setAttribute("data-answering", "1");
        j("/api/chat/approve", { job: job, choice: c[0], approval_id: a.approval_id || "" }).then(function (r) {
          if (r && r.stale) {                       // B01: that card is no longer the one waiting
            box.remove(); onGone && onGone();
            if (kbd) focusInput();
            line("That approval is no longer waiting — nothing was sent.", "err");
            return;
          }
          if (!r || r.ok === false) {
            box.removeAttribute("data-answering");
            if (POP.stopping !== job) row.querySelectorAll("button").forEach(function (x) { x.disabled = false; });
            line(r && r.error === "owner_only" && r.message ? String(r.message)
              : "That approval could not be recorded — try the main window.", "err");
            return;
          }
          box.remove(); onGone && onGone();
          if (kbd) focusInput();
          line(c[0] === "approve" ? "Approved." : "Denied.");
        });
      };
      row.appendChild(b);
    });
    box.querySelector(".sub button").onclick = function () {
      bridge("openApproval", { job: job });
    };
    place(box, { quiet: true });       // whole at once: what asks for a click is never faded in
    return box;
  }

  // ==========================================================================
  // history
  // ==========================================================================
  function loadHistory() {
    return j("/api/history?session=" + encodeURIComponent(SESSION)).then(function (d) {
      var msgs = (d && d.messages) || [];
      POP.thread.innerHTML = "";
      if (!msgs.length) { emptyState(); return; }
      msgs.slice(-12).forEach(function (m) {                  // ~6 turns
        if (m.role === "user") { turn(m.text || "", "user", false, { quiet: true }); return; }
        if (m.deep) {                                        // an auto-routed Claude answer
          deepCard({ ok: true, text: m.text || "", model: m.deep.model, ms: m.deep.ms, ts: m.ts });
          return;
        }
        var bad = m.err && !m.stopped;                       // a stop is no error here either
        var b = turn(m.text || "", "bot", !bad, { quiet: true });
        if (bad) b.classList.add("err");
      });
      scrollDown(); fit();
    });
  }

  // ==========================================================================
  // build
  // ==========================================================================
  function focusInput() { try { POP.input && POP.input.focus(); } catch (e) {} }

  function buildPopover() {
    var d = document;
    qaApplyTheme();                                  // before first paint
    var st = d.createElement("style"); st.textContent = CSS;
    (d.head || d.documentElement).appendChild(st);
    try {
      W.addEventListener("storage", function (ev) {
        if (!ev || ev.key === "hermes_theme") qaApplyTheme();
      });
    } catch (e) {}
    try {
      W.addEventListener("hermes:claude-escalation", function (ev) {
        var on = ev && ev.detail && typeof ev.detail.enabled === "boolean" ? ev.detail.enabled : null;
        if (on !== null) { STATE.claude = on; renderStrip(); }
      });
    } catch (e) {}

    var root = d.getElementById("qa") || d.body;
    root.textContent = "";
    root.style.cssText = "";
    root.style.position = "relative";
    root.innerHTML =
      '<div class="qa-strip">' +
        '<button class="qa-sbtn qa-model" type="button"><span class="qa-dot"></span><span class="txt"></span></button>' +
        '<button class="qa-sbtn qa-upd" type="button" hidden><span class="qa-dot"></span><span class="v"></span></button>' +
        '<button class="qa-sbtn qa-cl" type="button" aria-pressed="false"><span class="qa-dot"></span>Claude <i>…</i></button>' +
        '<button class="qa-sbtn qa-more" type="button" aria-label="More" title="More">' +
          '<svg viewBox="0 0 24 24" width="16" height="16" fill="currentColor" aria-hidden="true">' +
          '<circle cx="5.5" cy="12" r="1.5"/><circle cx="12" cy="12" r="1.5"/><circle cx="18.5" cy="12" r="1.5"/></svg>' +
        "</button>" +
      "</div>" +
      '<div class="qa-ask"><div class="qa-field">' +
        '<textarea id="qa-in" rows="1" spellcheck="false" placeholder="Ask Hermes — / for actions"></textarea>' +
        '<button class="qa-go" id="qa-go" type="button" aria-label="Send" title="Send (Return)"></button>' +
      "</div></div>" +
      '<div class="qa-acts" id="qa-acts"></div>' +
      '<div class="qa-th" id="qa-th"></div>';

    POP.root = root;
    POP.strip = root.querySelector(".qa-strip");
    POP.ask = root.querySelector(".qa-ask");
    POP.acts = root.querySelector(".qa-acts");
    POP.thread = root.querySelector(".qa-th");
    POP.input = root.querySelector("#qa-in");
    POP.go = root.querySelector("#qa-go");
    POP.model = root.querySelector(".qa-model");
    POP.claude = root.querySelector(".qa-cl");
    POP.upd = root.querySelector(".qa-upd");
    POP.built = true;

    POP.model.onclick = modelTap;
    POP.claude.onclick = claudeTap;
    POP.upd.onclick = function () { bridge("openMain", { session: SESSION }); };
    root.querySelector(".qa-more").onclick = function (e) {
      e.stopPropagation(); openMenu(e.currentTarget);
    };
    // While the field holds a "/…" action query the go button must run the
    // highlighted action, not post "/re" to the model as a message.
    POP.go.onclick = function (e) {
      if (POP.go.getAttribute("data-stop")) {
        // the second click of a double click on Send is not a Stop
        if (e && e.detail > 1 && Date.now() - POP.stopAt < 500) return;
        if (POP.go.getAttribute("aria-disabled") !== "true") qaStop();
        return;
      }
      submit();
    };
    // a held Enter/Space on the button is one Stop (or one send), never a stream
    POP.go.addEventListener("keydown", function (e) {
      if ((e.key === "Enter" || e.key === " " || e.key === "Spacebar") && e.repeat) e.preventDefault();
    });

    POP.input.addEventListener("input", function () {
      STATE.lastTouch = Date.now();
      grow(); syncGo();
      var v = POP.input.value;
      setFilter(v.charAt(0) === "/" ? v : "");
    });
    POP.input.addEventListener("keydown", function (e) {
      STATE.lastTouch = Date.now();
      if (e.key === "Escape") { closeMenu(); bridge("close"); return; }
      var filtering = !!STATE.filter;
      if (filtering && (e.key === "ArrowDown" || e.key === "ArrowUp")) {
        e.preventDefault();
        var n = visibleActions().length; if (!n) return;
        STATE.sel = (STATE.sel + (e.key === "ArrowDown" ? 1 : n - 1)) % n;
        renderChips();
        return;
      }
      if (e.key === "ArrowUp" && !filtering && !(POP.input.value || "").trim()) {
        var last = STATE.lastPrompt;
        if (!last) { try { last = W.localStorage.getItem("hermes_qa_last") || ""; } catch (x) {} }
        if (last) { e.preventDefault(); POP.input.value = last; grow(); syncGo(); }
        return;
      }
      if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); submit(); }
    });
    POP.thread.addEventListener("scroll", function () { STATE.lastTouch = Date.now(); });
    POP.acts.addEventListener("scroll", function () { STATE.lastTouch = Date.now(); syncFade(); });

    // Swift calls this ~150ms after showing the popover — treat it as "opened".
    W.__qaFocus = function () {
      STATE.lastTouch = Date.now();
      focusInput();
      scrollDown();
      refreshState(); refreshUpdate(); refreshClaude();
      fit();
    };

    syncGo();
    renderStrip();
    emptyState();
    anim(root, { opacity: [0, 1] }, { duration: 160, easing: "ease-out" });

    refreshState();
    refreshClaude();
    refreshUpdate();
    loadCatalog();
    loadHistory();
    startPolling();
    try { W.addEventListener("resize", fit); } catch (e) {}
    fit();
  }

  function refreshClaude() {
    j("/api/claude/escalate").then(function (d) {
      STATE.claude = d ? !!d.enabled : null;
      renderStrip();
    });
  }
  function loadCatalog() {
    j("/api/clip/actions").then(function (d) {
      if (d && d.ok && d.actions) STATE.clipCat = d;
      renderChips();
    });
  }
  // Adaptive: 6s while the popover is being used, 30s once it has been idle.
  function startPolling() {
    var tick = function () {
      var idle = (Date.now() - STATE.lastTouch) > 90000;
      var hidden = false;
      try { hidden = document.visibilityState === "hidden"; } catch (e) {}
      if (!hidden) refreshState();
      setTimeout(tick, idle ? 30000 : 6000);
    };
    setTimeout(tick, 6000);
  }

  // ---- entry point (see the note at the top of this IIFE) -------------------
  if (W.__HERMES_QUICKASK__) {
    W.__qaFocus = function () {};                    // safe even if the build throws
    // index.html's two key rules, which this window does not load: a key the
    // input method took is not ours, and WebKit's Tab passes over any control
    // without a tabindex while the Mac's "Keyboard navigation" is off
    W.addEventListener("keydown", function (e) {
      if (e.isComposing || e.keyCode === 229) { e.stopImmediatePropagation(); return; }
      if (e.key !== "Tab" || e.altKey || e.ctrlKey || e.metaKey) return;
      document.querySelectorAll(":is(button,a[href],summary,input,textarea):not([tabindex])")
        .forEach(function (n) { n.setAttribute("tabindex", "0"); });
    }, true);
    try { buildPopover(); } catch (e) { showFatal(e); }
  } else {
    W.hermesQuickAskResume = resumeInMain;
  }
})();
