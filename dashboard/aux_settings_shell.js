// aux_settings_shell.js — Settings page shell + relocator (UI-restructure B3).
//
// Auto-served at /aux_settings_shell.js.  Loaded LAST in index.html's aux list
// (immediately BEFORE aux_agent.js) so it wraps the whole window.mindExtras
// chain after every other aux module has appended its card.
//
// What it does — WITHOUT editing any existing aux module or expand.js:
//   1. Injects #set-shell INSIDE the existing #view-mind: div#set-panels with
//      the 14 settings panels, each led by its strip (.set-head.pstrip: title,
//      one-line description, the panel's own actions). The list that opens them
//      (#set-rail: search, 5 groups / 14 sections, the sliding fill, the pause
//      row) goes into the app sidebar's #side-slot. With the sidebar closed the
//      strip's title is the way to the list.
//   2. THE RELOCATOR — moves every legacy Mind card (the 4 static base sections
//      + every [id^="mind-base-"] / [id^="mind-extra-"] card the aux modules
//      render into #view-mind) into its target panel per CARD_MAP.  Unknown ids
//      fall back to the System panel — never dropped.  Cards keep their existing
//      .card.glass markup untouched; only DOM nodes are moved.
//   3. Re-runs the relocation after every mindExtras() chain (expand.js recreates
//      the mind-extra cards each render) AND on a #view-mind childList
//      MutationObserver, so late async mounts are re-homed too.
//   4. Nav switching + spring indicator, hash routing (#settings/<panel>[@row]),
//      a search box (/ shortcut, which opens a closed sidebar) indexing panel + card
//      headings with a flash-ring on the hit, and empty-panel placeholders.
//
// INVARIANTS: idempotent + fail-open (a relocate() exception must never break the
// Mind/Settings view — try/catch everywhere, degrade to today's flat cards).
// Removing this one <script> tag restores today's flat #view-mind exactly.
//
// Design laws (CLAUDE.md): zero emoji (bespoke line SVG only), 12-hour time,
// Motion One animate()+SPRING with a REDUCE fallback, Liquid Glass.  All global
// helpers ($, esc, animate, SPRING, REDUCE, revealStagger, setView) are
// typeof-guarded so a headless render harness never throws.

(function () {
  "use strict";

  // ---- tiny helpers (all guarded for the headless harness) -----------------
  function doc() { return (typeof document !== "undefined") ? document : null; }
  function win() { return (typeof window !== "undefined") ? window : (typeof globalThis !== "undefined" ? globalThis : {}); }
  function E(s) { return (typeof esc === "function") ? esc(s) : String(s == null ? "" : s).replace(/[&<>"]/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]; }); }
  function RM() {
    if (typeof REDUCE !== "undefined") return !!REDUCE;
    try { return !!(win().matchMedia && win().matchMedia("(prefers-reduced-motion:reduce)").matches); } catch (e) { return false; }
  }
  function SP() { return (typeof SPRING !== "undefined") ? SPRING : "cubic-bezier(.22,1,.36,1)"; }
  function ANIM(el, kf, opt) {
    try { if (typeof animate === "function") return animate(el, kf, opt); } catch (e) {}
    try { if (el && el.animate) return el.animate(kf, opt); } catch (e) {}
    return null;
  }
  function each(list, cb) {
    if (!list) return;
    try { Array.prototype.slice.call(list).forEach(cb); } catch (e) {}
  }
  function byId(id) { var d = doc(); return d ? d.getElementById(id) : null; }

  // absolute 12-hour clock, e.g. "3:42 PM"
  function t12(d) {
    try {
      var h = d.getHours(), m = d.getMinutes();
      var ap = h >= 12 ? "PM" : "AM";
      h = h % 12; if (h === 0) h = 12;
      return h + ":" + (m < 10 ? "0" + m : m) + " " + ap;
    } catch (e) { return ""; }
  }

  // ==========================================================================
  // CARD_MAP — every legacy Mind card id → its Settings panel id.
  // Confirmed against the live DOM: these are the ids that actually appear as
  // direct children of #view-mind (4 static base sections + expand.js's three
  // mind-extra cards + one mind-extra card per aux module that mounts into
  // #view-mind).  Any id NOT in this map is relocated to sec-system (fail-open).
  // ==========================================================================
  var CARD_MAP = {
    // static base sections (index.html) --------------------------------------
    "mind-base-hero":      "sec-overview",   // greeting + 4 gstat counters (masthead)
    "mind-base-skills":    "sec-skills",     // #skill-list + category bar
    "mind-base-memory":    "sec-memory",     // aux_memory editor (richest card)
    "mind-base-activity":  "sec-insights",   // spark + tokens in/out + platforms
    // expand.js mindExtras() -------------------------------------------------
    "mind-extra-skills":   "sec-insights",   // skills-in-action leaderboard
    "mind-extra-models":   "sec-insights",   // model-mix donut
    "mind-extra-fuel":     "sec-insights",   // tokens/day + 14/30/60d drills
    // one card per aux module ------------------------------------------------
    "mind-extra-trust":    "sec-permissions",// 17/18-class Auto/Ask/Never matrix
    "mind-extra-shortcuts":"sec-permissions",// action-bus allowlist
    "mind-extra-youmodel": "sec-memory",     // goals/now/looking-for/interests/people
    "mind-extra-watchtower":"sec-proactive", // rules + brief schedule
    "mind-extra-google":   "sec-connections",// Gmail/Calendar status + wizard
    "mind-extra-github":   "sec-github",     // the connector (its one line in Connections is #set-gh-line)
    "mind-extra-config":   "sec-system",     // export/import snapshot
    // Documented future homes (these ids are NOT direct #view-mind children
    // today — aux_promotion's line lives inside the hero's .greet, #cu-cap is a
    // hub-widget input, aux_foryou/aux_messages are hub widgets — so they are
    // not moved by the DOM relocator.  Listed for when a module later mounts a
    // root card into #view-mind under one of these ids.)
    "mind-extra-promotion":"sec-models",
    "mind-extra-usage":    "sec-bridge",
    "mind-extra-foryou":   "sec-proactive",
    "mind-extra-messages": "sec-connections"
  };

  // ==========================================================================
  // Panel + group metadata (order matters — drives rail + panel build).
  // kw: what a panel holds that neither its subtitle nor a card heading says.
  // ==========================================================================
  var PANELS = [
    { id: "sec-overview",    short: "overview",    group: "",            title: "Overview",             sub: "Your assistant at a glance" },
    // Intelligence
    { id: "sec-models",      short: "models",      group: "Intelligence", title: "Models",              sub: "Which model answers, and how it runs", kw: "agent & models model advisor hugging face prompt budget tool output budget context & compaction evals drill memory ceiling" },
    { id: "sec-bridge",      short: "bridge",      group: "Intelligence", title: "Claude Bridge",       sub: "Whether questions may also go to Claude" },
    { id: "sec-memory",      short: "memory",      group: "Intelligence", title: "Memory & You-Model",  sub: "What it remembers about you" },
    { id: "sec-skills",      short: "skills",      group: "Intelligence", title: "Skills",              sub: "The skills Hermes has learned" },
    // Autonomy
    { id: "sec-permissions", short: "permissions", group: "Autonomy",     title: "Permissions & Trust", sub: "What can run without asking" },
    { id: "sec-proactive",   short: "proactive",   group: "Autonomy",     title: "Proactive",           sub: "Briefings, news alerts, watch rules, quiet hours" },
    // World
    { id: "sec-connections", short: "connections", group: "World",        title: "Connections",         sub: "Google, GitHub, Apple apps, network access" },
    { id: "sec-github",      short: "github",      group: "World",        title: "GitHub",              sub: "Code changes Hermes proposes and you approve", kw: "repository repositories repo token key pull request push branch review diff connect" },
    { id: "sec-sources",     short: "sources",     group: "World",        title: "Data & Sources",      sub: "Stocks, coins, feeds, clocks, links, folders, weather", kw: "tickers folder access grant location city" },
    { id: "sec-dictation",   short: "dictation",   group: "World",        title: "Dictation",           sub: "Hold a key and talk, anywhere on this Mac", kw: "microphone speech voice hotkey" },
    // Dashboard
    { id: "sec-appearance",  short: "appearance",  group: "Dashboard",    title: "Appearance & Layout", sub: "Theme, motion, Hub widgets", kw: "light dark customize" },
    { id: "sec-insights",    short: "insights",    group: "Dashboard",    title: "Insights",            sub: "Speed, activity, skill use, model mix, tokens", kw: "usage ram ttft vitals fuel" },
    // System
    { id: "sec-system",      short: "system",      group: "System",       title: "System & Data",       sub: "Health, updates, configuration, traces, code graph", kw: "doctor logs services backup export restore snapshot version channel release jsonl otlp" }
  ];
  // What people may type for a card that its own heading does not say: older
  // names, and what is behind its chevron. A hit goes to that card.
  var CARD_WORDS = {
    "mind-extra-advisor":      "model advisor recommended estimate speed memory uncensored",
    "mind-extra-hfhub":        "browse hugging face download add a model",
    "mind-extra-promptbudget": "prompt budget profile system prompt toolset",
    "mind-extra-toolbudget":   "tool output budget cap",
    "mind-extra-context":      "context compaction compression window",
    "mind-extra-evals":        "evals drill schedule test history cases",
    "mind-extra-github":       "github repositories token key expiry update key disconnect revoke pause writes sandbox pull request ruleset",
    "mind-extra-dictation":    "dictation cleanup dictionary styles recent history permissions"
  };
  // Settings-wide words for one line inside a card: title, the line's own
  // data-row or its fold's id, and the card that holds it when the line is not
  // drawn (yet).
  var LINE_WORDS = [
    { sec: "sec-models", title: "Find another model", row: "advisor-fold", card: "mind-extra-advisor", kw: "suggestions suggested for this mac" },
    { sec: "sec-models", title: "How this is worked out", row: "advisor-how", card: "mind-extra-advisor", kw: "figures detected on this mac re-check" },
    { sec: "sec-models", title: "Memory a model may use", row: "memory-limit", card: "mind-extra-advisor", kw: "memory ceiling memory limit gpu budget" },
    { sec: "sec-github", title: "Waiting for your review", row: "gh-waiting", card: "mind-extra-github", kw: "changes pending approve" },
    { sec: "sec-github", title: "Repositories", row: "gh-repos", card: "mind-extra-github", kw: "repository repo enable remove add" },
    { sec: "sec-github", title: "Recent pushes", row: "gh-pushes", card: "mind-extra-github", kw: "pull request retract" },
    { sec: "sec-github", title: "Update key", row: "gh-key", card: "mind-extra-github", kw: "token renew replace expiry" },
    { sec: "sec-github", title: "Disconnect or revoke the key", row: "gh-fold-key", card: "mind-extra-github", kw: "github token" }
  ];
  // The order of the cards in each panel, whatever order they mount in (they
  // read their own routes, so load order changes from one visit to the next).
  // A card that is not listed keeps its place after the listed ones.
  var CARD_ORDER = {
    "sec-overview":    ["mind-base-hero", "set-glance", "mind-extra-onboarding"],
    "sec-models":      ["mind-extra-advisor", "mind-extra-hfhub", "mind-extra-promptbudget", "mind-extra-toolbudget",
                        "mind-extra-context", "mind-extra-evals"],
    "sec-dictation":   ["mind-extra-dictation"],
    "sec-bridge":      ["set-esc-block"],
    "sec-memory":      ["mind-base-memory", "mind-extra-youmodel", "mind-extra-memlayer"],
    "sec-permissions": ["mind-extra-trust", "mind-extra-shortcuts"],
    "sec-connections": ["mind-extra-google", "set-gh-line", "mind-extra-appleapps", "mind-extra-network"],
    "sec-github":      ["mind-extra-github"],
    "sec-insights":    ["vitals-card", "mind-base-activity", "mind-extra-skills", "mind-extra-models", "mind-extra-fuel"],
    "sec-system":      ["mind-extra-doctor", "mind-extra-update", "mind-extra-config", "mind-extra-trace", "mind-extra-graphify"]
  };
  // Prototype-free: the keys come from location.hash, and on a plain object
  // #settings/__proto__ (or /constructor) resolved to Object.prototype — a
  // "panel" with no id, so every panel was hidden and Settings went blank.
  var PANEL_BY_ID = Object.create(null), PANEL_BY_SHORT = Object.create(null);
  PANELS.forEach(function (p) { PANEL_BY_ID[p.id] = p; PANEL_BY_SHORT[p.short] = p; });
  var DEFAULT_SEC = "sec-overview";

  // One line-icon set for the rail: 24-unit grid, drawn with the 1.5 stroke,
  // round caps and no fill that .set-gly sets (one colour: the text role).
  // Zero emoji, per design law.
  var GLY = {
    // a list, as the page is: four squares are the Hub tab's, two rows above
    "sec-overview":    '<path d="M9 6h11M9 12h11M9 18h11M4.5 6h.01M4.5 12h.01M4.5 18h.01"/>',
    "sec-models":      '<rect x="6" y="6" width="12" height="12" rx="2"/><rect x="9.5" y="9.5" width="5" height="5" rx="1"/><path d="M9 3v3M15 3v3M9 18v3M15 18v3M3 9h3M3 15h3M18 9h3M18 15h3"/>',
    "sec-bridge":      '<circle cx="5.5" cy="16.5" r="2"/><circle cx="18.5" cy="16.5" r="2"/><path d="M5.5 14.5C5.5 8 18.5 8 18.5 14.5"/>',
    "sec-memory":      '<circle cx="12" cy="12" r="2.5"/><circle cx="5.5" cy="6" r="1.75"/><circle cx="18.5" cy="6.5" r="1.75"/><circle cx="17" cy="18" r="1.75"/><path d="M10.2 10.3 6.8 7.2M13.8 10.6l3.3-2.9M13.6 13.9l2.3 2.7"/>',
    "sec-skills":      '<path d="M12 3.5l2.5 5.4 5.9.6-4.4 4 1.3 5.8L12 16.4l-5.3 2.9L8 13.5l-4.4-4 5.9-.6z"/>',
    "sec-permissions": '<path d="M12 3.5 5 6v5c0 4.2 2.9 7.3 7 8.5 4.1-1.2 7-4.3 7-8.5V6z"/><path d="M9 12l2 2 4-4"/>',
    "sec-proactive":   '<path d="M6.5 16.5h11c-1-1-1.5-2.5-1.5-5V10a4 4 0 0 0-8 0v1.5c0 2.5-.5 4-1.5 5z"/><path d="M10.5 19.5a1.5 1.5 0 0 0 3 0"/>',
    "sec-connections": '<path d="M10 14l4-4"/><path d="M13 7.5l1.3-1.3a3.3 3.3 0 0 1 4.7 4.7L17.5 12.4M11 16.5l-1.3 1.3a3.3 3.3 0 0 1-4.7-4.7l1.5-1.5"/>',
    "sec-github":      '<circle cx="7" cy="6" r="2.25"/><circle cx="7" cy="18" r="2.25"/><circle cx="17" cy="8.5" r="2.25"/><path d="M7 8.25v7.5M17 10.75c0 3.4-3.4 4-7.8 5"/>',
    "sec-sources":     '<ellipse cx="12" cy="6" rx="7" ry="2.5"/><path d="M5 6v6c0 1.4 3.1 2.5 7 2.5s7-1.1 7-2.5V6"/><path d="M5 12v6c0 1.4 3.1 2.5 7 2.5s7-1.1 7-2.5v-6"/>',
    "sec-dictation":   '<rect x="9" y="3.5" width="6" height="11" rx="3"/><path d="M5.5 11.5a6.5 6.5 0 0 0 13 0M12 18v2.5"/>',
    "sec-appearance":  '<circle cx="12" cy="12" r="8"/><path d="M12 4v16"/>',
    "sec-insights":    '<path d="M4 4v16h16"/><path d="M8.5 16v-4M12.5 16V9M16.5 16V6"/>',
    "sec-system":      '<rect x="4" y="4" width="16" height="6.5" rx="1.5"/><rect x="4" y="13.5" width="16" height="6.5" rx="1.5"/><path d="M7.5 7.25h.01M7.5 16.75h.01"/>'
  };
  function svg(inner, cls) { return '<svg class="' + (cls || "set-gly") + '" viewBox="0 0 24 24" aria-hidden="true">' + inner + "</svg>"; }
  var SEARCH_GLY = '<svg class="set-gly" viewBox="0 0 24 24" aria-hidden="true"><circle cx="11" cy="11" r="6"/><path d="M20 20l-4-4"/></svg>';
  var PAUSE_TITLE = "Pause the agent — unloads the model, dashboard chat and Telegram pause too";
  var RESUME_TITLE = "Resume the agent — starts the model again";
  var DOWN_GLY = '<svg class="set-gly" viewBox="0 0 24 24" aria-hidden="true"><polyline points="6 9 12 15 18 9"/></svg>';
  var POWER_GLY = '<svg class="set-gly" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3.5v8"/><path d="M7.2 6.4a7 7 0 1 0 9.6 0"/></svg>';

  // ==========================================================================
  // One-time CSS.
  // ==========================================================================
  var NARROW = ':where(.stage[data-room~="560"]) ';          // a page of 560px or less (hermesRoom, index.html)
  function injectCss() {
    var d = doc(); if (!d || d.getElementById("set-shell-css")) return;
    var s = d.createElement("style");
    s.id = "set-shell-css";
    s.textContent = [
      // One readable column centred on the page; its list is in the sidebar.
      // Every length here sits on the 4px grid (unslop pass, 2026-12-21).
      "#set-shell{grid-column:1/-1;min-height:100%;--sac:currentColor}",
      // one icon set: 16px, 1.5 stroke, round joins, the colour of its text role
      ".set-gly{fill:none;stroke:currentColor;stroke-width:1.5;stroke-linecap:round;stroke-linejoin:round}",
      // ---- the list, in the sidebar's #side-slot. When it shows (display) is
      // index.html's: on the Settings page only. Rows are the page tabs' own
      // row, so icons centre on x=36 and labels start at x=52.
      "#set-rail{position:relative;box-sizing:border-box;padding-top:8px;border-top:1px solid var(--hairline)}",
      "#set-rail>*{flex:none}",
      ".set-searchwrap{position:relative;margin:0 0 8px}",
      ".set-searchwrap .set-sicon{position:absolute;left:20px;top:50%;transform:translateY(-50%);width:16px;height:16px;color:var(--muted);pointer-events:none}",
      ".set-searchwrap .set-sicon .set-gly{width:16px;height:16px;display:block}",
      // an outline and no fill: a filled row here is the selected one
      "#set-search{width:100%;box-sizing:border-box;min-height:32px;padding:4px 12px 4px 44px;font-size:13px;border-radius:8px;",
      "background:transparent;color:var(--ink);border:1px solid var(--field-edge);",
      "transition-property:border-color,background-color;transition-duration:150ms;transition-timing-function:var(--ease-out,ease-out)}",
      // 264 = the field's own foot (197) and what stands under the list: in a
      // short window its last result has to end above that, not behind it
      ".set-hits{position:absolute;left:0;right:0;top:calc(100% + 4px);z-index:40;max-height:min(300px,calc(100vh - 224px - var(--strip-h)));overflow:auto;",
      "padding:4px;border-radius:12px;background:var(--raised);border:1px solid var(--edge);box-shadow:var(--float-shadow)}",
      ".set-hits[hidden]{display:none}",
      ".set-hit{display:flex;flex-direction:column;gap:0;padding:8px;border-radius:8px;cursor:pointer}",
      ".set-hit .h-t{font-size:13px;color:var(--ink);font-weight:500}",
      ".set-hit .h-s{font-size:12px;color:var(--muted)}",
      ".set-hit.on,.set-hit:hover{background:var(--chip)}",
      ".set-nohit{padding:8px;font-size:12px;color:var(--muted)}",
      // ---- nav: 32px rows 2px apart, one 16px icon column, labels on one line;
      // a group label sits 24 below the group above it and 8 above its own rows
      "#set-rail>.set-nav{position:relative;flex:1 1 auto;min-height:0;overflow-y:auto;padding:0}",
      ".set-glab{font-size:12px;font-weight:500;line-height:16px;color:var(--muted);padding:24px 8px 8px 20px}",
      // a short window: closer groups, so all 14 rows still fit (measured: with
      // the labels at full height they need a window of 1009), and the shared
      // scroll-end cue at the foot of the list (over the rows, which sit at
      // z-index 1)
      "@media (max-height:1008px){.set-glab{padding-top:12px;padding-bottom:4px}}",
      // below 929 the rows give 2px each (their rule stands after theirs), so the
      // labels are still there in the app's own window, 900 high. Below 897 they
      // go, and a gap stands in for each
      "@media (max-height:896px){.set-glab{visibility:hidden;height:8px;padding:0;overflow:hidden}}",
      // no room for the gaps either (777). 738 high, the usual window at 122%
      // zoom, still shows all 14
      "@media (max-height:776px){.set-glab{height:4px}.set-nav .set-item+.set-item,#side .set-kill{margin-top:0}}",
      ".set-nav>.scue{--scue-c:var(--ground);bottom:0;z-index:2}",
      ".set-item{position:relative;z-index:1;display:flex;align-items:center;gap:8px;width:100%;box-sizing:border-box;min-height:32px;height:32px;",
      "padding:0 8px 0 20px;margin:0;border:0;background:transparent;border-radius:8px;cursor:pointer;box-shadow:none;",
      "font-size:13px;font-weight:400;line-height:20px;color:var(--muted);text-align:left;-webkit-backdrop-filter:none;backdrop-filter:none;",
      "transition-property:color,background-color;transition-duration:150ms;transition-timing-function:var(--ease-out,ease-out)}",
      ".set-item+.set-item{margin-top:2px}",
      "@media (max-height:928px){.set-item{min-height:30px;height:30px}.set-searchwrap{margin-bottom:4px}}",
      ".set-item:hover{color:var(--ink);transform:none;background:var(--glass-2)}",
      ".set-item.on:hover{background:transparent}",
      // (the id: index.html's own ring for a tab is more specific than a class)
      "#set-nav .set-item:focus-visible{outline:2px solid var(--iris);outline-offset:-2px}",
      // one icon colour for every item; the selected row reads by its fill and ink
      ".set-item .set-gly{width:16px;height:16px;flex:0 0 16px;color:var(--muted)}",
      ".set-item.on .set-gly{color:var(--ink)}",
      ".set-item.on{color:var(--ink);font-weight:500}",
      ".set-item .set-ilbl{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}",
      // the selection fill (a --chip step with a hairline) slides between items
      ".set-ind{position:absolute;left:0;right:0;top:0;height:0;z-index:0;border-radius:8px;background:var(--chip);box-shadow:inset 0 0 0 1px var(--hairline);opacity:0}",
      ".set-ind.show{opacity:1}",
      // until it has been placed (nothing has a size while Settings is hidden)
      // the selected row carries the fill itself
      ".set-ind:not(.show)~.set-item.on{background:var(--chip);box-shadow:inset 0 0 0 1px var(--hairline)}",
      // ---- the pause row: one more row in the list's own style at its foot.
      // The state itself is the model row's, right under it: a caption only for
      // a problem.
      ".set-kill{position:relative;display:flex;align-items:flex-start;gap:8px;box-sizing:border-box;min-height:32px;margin-top:4px;padding:6px 8px 6px 20px;",
      "border:0;border-radius:8px;background:transparent;color:var(--muted);cursor:pointer;",
      "transition-property:color,background-color;transition-duration:150ms;transition-timing-function:var(--ease-out,ease-out)}",
      ".set-kill:hover{color:var(--ink);background:var(--glass-2)}",
      ".set-kill:focus-visible{outline:2px solid var(--iris);outline-offset:-2px}",
      ".set-kill .set-gly{width:16px;height:16px;flex:0 0 16px;margin-top:2px}",
      ".set-kill.paused .set-gly{color:var(--warn)}",
      ".set-killtext{flex:1;min-width:0;display:flex;flex-direction:column}",
      ".set-killttl{font-size:13px;line-height:20px}",
      ".set-killcap{font-size:12px;line-height:16px;color:var(--muted);overflow-wrap:anywhere}",
      ".set-killcap:empty{display:none}",
      ".set-kill.err .set-killcap{color:var(--bad-ink)}",
      // ---- panels: one column of at most 880px, centred on the page. The strip
      // spans the page so nothing shows beside it, and takes the column's own
      // side padding so its title starts on the column's left edge.
      "#set-panels{min-width:0;padding:0 0 64px;--set-pad:max(32px,calc((100% - 880px) / 2))}",
      // what is jumped or tabbed to lands below the strip
      "#view-mind{scroll-padding-top:calc(var(--strip-h) + 12px)}",
      ".set-panel{display:block}",
      ".set-panel[hidden]{display:none}",
      // With the sidebar not beside the page the title stands beside its button,
      // where every page has its own.
      "#set-panels .set-head{gap:12px;margin:0;padding-left:var(--set-pad);padding-right:var(--set-pad)}",
      ":root:not([data-side=\"open\"]) #set-panels .set-head{padding-left:var(--strip-room)}",
      ".set-htext{flex:1 1 auto;min-width:0;display:flex;align-items:baseline;gap:12px}",
      // The list is out of sight then: the title is the way to it. The button
      // lies over name and arrow, so its own box is all of the target (the
      // window's drag band is cut by boxes, aux_window.js)
      ".set-name{flex:none;position:relative}",
      "#set-panels .set-list{display:none;position:absolute;inset:-4px;align-items:center;justify-content:flex-end;min-height:0;padding:0 8px 0 0;border:0;border-radius:8px;background:transparent;color:var(--muted)}",
      ".set-list .set-gly{width:12px;height:12px}",
      ":root:not([data-side=\"open\"]) .set-name{padding-right:20px}",
      ":root:not([data-side=\"open\"]) #set-panels .set-list{display:flex}",
      "#set-panels .set-list:hover{background:var(--glass-2);color:var(--ink)}",
      "#set-panels .set-list:active{scale:none}",
      "#set-panels .set-list:focus-visible{outline:2px solid var(--iris);outline-offset:0}",
      ".set-head h2{flex:none;margin:0;font-size:14px;font-weight:500;letter-spacing:0;line-height:20px;color:var(--ink);text-transform:none;white-space:nowrap}",
      // the heading keeps its glyph in the markup (search reads the text) but
      // the title stands on its own
      ".set-head h2 .set-gly{display:none}",
      ".set-sub{min-width:0;margin:0;font-size:13px;line-height:20px;color:var(--muted);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}",
      ".set-head h2:focus{outline:none}.set-head h2:focus-visible{outline:2px solid var(--iris);outline-offset:2px;border-radius:6px}",
      ".set-hact{flex:0 0 auto;display:flex;align-items:center;gap:8px}.set-hact:empty{display:none}",
      ".set-body{display:flex;flex-direction:column;gap:12px;min-width:0;padding:12px var(--set-pad) 0}",
      // relocated legacy cards: neutralize the 2-col grid spans, go full width
      ".set-body>.set-legacy{grid-column:auto!important;width:auto;max-width:none;margin:0}",
      // native row kit — a .set-block counts as a card for markEmpty(), and
      // .set-row-label is what buildSearchIndex() reads for the search index.
      // It sits in the panel column, so it is a panel itself (no nested box).
      ".set-block{border:1px solid var(--edge);border-radius:var(--radius);background:var(--glass);padding:0 16px}",
      // the order of a panel's cards is the DOM's (CARD_ORDER), so Tab and a
      // screen reader follow what is seen
      "#set-panels .set-body>*{order:0!important}",
      ".set-row{display:flex;align-items:center;gap:16px;padding:12px 0;min-height:44px;box-sizing:border-box;min-width:0}",
      ".set-row+.set-row{border-top:1px solid var(--hairline)}",
      ".set-row[hidden]{display:none}.set-row[hidden]+.set-row{border-top:0}",
      ".set-row-text{flex:1 1 auto;min-width:0}",
      ".set-row-label{font-size:13px;font-weight:500;line-height:20px;color:var(--ink)}",
      ".set-row-sub{font-size:12px;color:var(--muted);line-height:16px;margin-top:2px;max-width:72ch;text-wrap:pretty}",
      ".set-row.is-busy{pointer-events:none}",
      ".set-row-sub:empty{display:none}",
      "#set-src-fail .set-row-text{font-size:13px;line-height:20px;color:var(--muted)}",
      ".set-row-err{font-size:12px;color:var(--bad-ink);margin-top:4px;max-width:72ch}",
      ".set-row-err:empty{display:none}",
      ".set-row-err.quiet{color:var(--muted)}",
      ".set-row>button{flex:none}.set-row>button[hidden]{display:none}",
      // A setting on one line: name and one sentence, its control, and a chevron
      // that opens the rest under it. Several such cards in a row are ONE card
      // (data-join: first, mid, last), so a page is a list and not a stack.
      ".set-one{display:flex;align-items:center;gap:16px;min-height:60px;padding:8px 16px;box-sizing:border-box;min-width:0}",
      ".set-one>.set-row-text{flex:1 1 200px}.set-one>:not(.set-row-text){flex:none}",
      // its sentence may use all of the line, and a refusal does not move the name
      ".set-one .set-row-sub,.set-one .set-row-err{max-width:none}.set-one .set-row-err{line-height:16px;margin-top:2px}",
      // 32px to look at, 40px to hit (::after), like the page's buttons
      ".set-chev{position:relative;width:32px;height:32px;padding:0;margin:0 -8px 0 -8px;display:grid;place-items:center;border:0;border-radius:8px;background:none;color:var(--muted);cursor:pointer}",
      ".set-chev::after{content:'';position:absolute;inset:-4px}",
      ".set-chev:hover{background:var(--chip);color:var(--ink)}",
      ".set-chev svg{width:16px;height:16px;fill:none;stroke:currentColor;stroke-width:1.5;stroke-linecap:round;stroke-linejoin:round;transition:transform var(--d-micro) var(--ease-out)}",
      ".set-chev[aria-expanded=\"true\"] svg{transform:rotate(90deg)}",
      ".set-fold{padding:4px 16px 16px;border-top:1px solid var(--hairline)}.set-fold[hidden]{display:none}",
      ".set-seg{display:inline-flex;padding:2px;gap:0;border:1px solid var(--field-edge);border-radius:8px;background:var(--field)}",
      ".set-seg>button{position:relative;height:26px;min-height:0;padding:0 12px;border:0;border-radius:6px;background:none;color:var(--muted);font:inherit;font-size:13px;cursor:pointer;font-variant-numeric:tabular-nums}",
      ".set-seg>button::after{content:'';position:absolute;inset:-7px 0}",
      ".set-seg>button:hover{color:var(--ink)}.set-seg>button[aria-checked=\"true\"]{background:var(--chip);color:var(--ink);box-shadow:inset 0 0 0 1px var(--hairline)}",
      // not to be used now: faint words and a hairline, the chosen one keeps its fill
      ".set-seg[aria-disabled=\"true\"]{border-color:var(--hairline)}.set-seg[aria-disabled=\"true\"]>button{color:var(--faint);cursor:default}",
      ".set-body>.card[data-join=\"first\"]{border-bottom-left-radius:0;border-bottom-right-radius:0}",
      ".set-body>.card[data-join=\"mid\"],.set-body>.card[data-join=\"last\"]{margin-top:-13px;border-top-left-radius:0;border-top-right-radius:0}",
      ".set-body>.card[data-join=\"mid\"]{border-bottom-left-radius:0;border-bottom-right-radius:0}",
      // a narrow page
      NARROW+".set-one{flex-wrap:wrap;gap:8px}"+NARROW+".set-one>.set-row-text{flex-basis:100%}",
      // the control is under the words: it starts where they do, the chevron stays at the edge
      NARROW+".set-one>.set-row-text+button.ghost{margin-left:-13px}"+NARROW+".set-one>.set-chev{margin-left:auto}",
      // a line whose one control is the chevron or a switch has room for both
      NARROW+".set-one>.set-row-text:has(+.set-chev),"+NARROW+".set-one>.set-row-text:has(+.sw){flex-basis:0}",
      // a row's text button ends on the card's padding
      ".set-row>button.ghost:last-child,.set-one>button.ghost:last-child{margin-right:-13px}",
      // a switch whose state could not be read is drawn as neither on nor off
      "#set-esc-tog.unread .wt-knob{transform:translateX(8px)}",
      // Overview > At a glance: one row per fact, each a button to its panel
      "#set-glance .body{padding:4px 8px}",
      ".sg-row{position:relative;display:grid;grid-template-columns:136px minmax(0,1fr) 16px;align-items:center;gap:12px;width:100%;",
      "box-sizing:border-box;min-height:40px;padding:8px;margin:0;border:0;border-radius:8px;background:transparent;",
      "color:var(--ink);font:inherit;font-weight:400;text-align:left;cursor:pointer;-webkit-backdrop-filter:none;backdrop-filter:none;",
      "box-shadow:none;transition-property:background-color;transition-duration:150ms;transition-timing-function:var(--ease-out,ease-out)}",
      // inset hairlines between rows, drawn on a pseudo so the hover fill can keep its radius
      ".sg-row+.sg-row::before{content:\"\";position:absolute;left:8px;right:8px;top:0;height:1px;background:var(--hairline)}",
      ".sg-row:hover{background:var(--chip);transform:none}",
      ".sg-row:hover::before,.sg-row:hover+.sg-row::before{opacity:0}",
      ".sg-row:focus-visible{outline:2px solid var(--iris);outline-offset:-2px}",
      ".sg-k{font-size:13px;font-weight:400;color:var(--muted)}",
      ".sg-v{font-size:13px;color:var(--ink);min-width:0;overflow-wrap:anywhere;font-variant-numeric:tabular-nums}",
      ".sg-v .sg-m{color:var(--muted)}",
      ".sg-v .sg-warn{color:var(--warn-ink)}.sg-v .sg-bad{color:var(--bad-ink)}",
      ".sg-vh{position:absolute;width:1px;height:1px;padding:0;margin:-1px;overflow:hidden;clip:rect(0 0 0 0);white-space:nowrap;border:0}",
      ".sg-row .set-gly{width:16px;height:16px;color:var(--faint);transition-property:color;transition-duration:150ms;transition-timing-function:var(--ease-out,ease-out)}",
      ".sg-row:hover .set-gly{color:var(--muted)}",
      NARROW+".sg-row{grid-template-columns:104px minmax(0,1fr) 16px}",
      // empty placeholder: quiet text, no dashed box
      ".set-empty{display:flex;flex-direction:column;align-items:center;gap:12px;padding:48px 20px;text-align:center;color:var(--muted)}",
      ".set-panel.has-cards .set-empty{display:none}",
      ".set-empty .set-gly{width:28px;height:28px;color:var(--faint)}",
      ".set-empty span{font-size:13px;line-height:20px;max-width:40ch;text-wrap:balance}",
      ".set-empty button[hidden]{display:none}",
      // flash ring on search/anchor hit, over the card joined on below it
      ".set-flash{z-index:1;animation:setflash 1.2s var(--ease-out,ease-out)}",
      "@keyframes setflash{0%{box-shadow:0 0 0 0 color-mix(in srgb,var(--iris) 0%,transparent)}",
      "22%{box-shadow:0 0 0 3px color-mix(in srgb,var(--iris) 55%,transparent)}",
      "100%{box-shadow:0 0 0 0 color-mix(in srgb,var(--iris) 0%,transparent)}}",
      // a line as wide as its card: inside it, where the card does not cut it off
      ".card :is(.set-one,.adv-more,details).set-flash{animation:setflashin 1.2s var(--ease-out,ease-out)}",
      "@keyframes setflashin{0%,100%{box-shadow:inset 0 0 0 0 color-mix(in srgb,var(--iris) 0%,transparent)}",
      "22%{box-shadow:inset 0 0 0 3px color-mix(in srgb,var(--iris) 55%,transparent)}}",
      // a narrow page: the column takes all of it
      ":where(.stage[data-room~=\"720\"]) #set-panels{--set-pad:0px;padding-bottom:48px}",
      "@media (prefers-reduced-motion:reduce){.set-flash{animation:none;outline:2px solid color-mix(in srgb,var(--iris) 55%,transparent);outline-offset:2px}",
      ".card :is(.set-one,.adv-more,details).set-flash{animation:none;outline:2px solid color-mix(in srgb,var(--iris) 55%,transparent);outline-offset:-2px}}"
    ].join("\n");
    (d.head || d.body || d.documentElement).appendChild(s);
  }

  // ==========================================================================
  // Shell injection (idempotent).
  // ==========================================================================
  function ensureShell(host) {
    var d = doc(); if (!d || !host) return false;
    if (d.getElementById("set-shell")) return true;   // already built (or harness-provided)
    injectCss();

    // rail markup ------------------------------------------------------------
    var railInner = '<div class="set-searchwrap"><span class="set-sicon">' + SEARCH_GLY +
      '</span><input id="set-search" type="search" placeholder="Search settings" aria-label="Search settings" autocomplete="off" spellcheck="false" role="combobox" aria-autocomplete="list" aria-controls="set-hits" aria-expanded="false">' +
      '<div class="set-hits" id="set-hits" role="listbox" aria-label="Matching settings" hidden></div></div>' +
      '<div class="set-nav" id="set-nav" role="tablist" aria-orientation="vertical" aria-label="Settings sections">' +
      '<span class="set-ind" id="set-ind" aria-hidden="true"></span>';
    var lastGroup = null;
    PANELS.forEach(function (p) {
      if (p.group && p.group !== lastGroup) railInner += '<div class="set-glab">' + E(p.group) + "</div>";
      lastGroup = p.group;
      railInner += '<button class="set-item" type="button" role="tab" data-sec="' + p.id +
        '" aria-controls="' + p.id + '" aria-selected="' + (p.id === curSec) + '" tabindex="' + (p.id === curSec ? 0 : -1) + '">' +
        svg(GLY[p.id] || "") + '<span class="set-ilbl">' + E(p.title) + "</span></button>";
    });
    railInner += "</div>" +
      '<div class="set-kill" id="set-kill" role="button" tabindex="0" title="' + PAUSE_TITLE + '">' +
      POWER_GLY +
      '<div class="set-killtext"><span class="set-killttl" id="set-killttl">Pause agent</span>' +
      '<span class="set-killcap" id="set-killcap"></span></div></div>' +
      '<div class="sg-vh" id="set-killalert" role="alert"></div>';

    // panels markup ----------------------------------------------------------
    var panelsInner = "";
    PANELS.forEach(function (p) {
      panelsInner +=
        '<section class="set-panel" id="' + p.id +
        '" data-short="' + p.short + '" role="tabpanel" aria-labelledby="' + p.id + '-h"' +
        (p.id === curSec ? "" : " hidden") + ">" +
        // a <div>, not a <header>: inside a section it has no landmark role to
        // lose, and `header` is the app sidebar's name everywhere else
        '<div class="set-head pstrip"><div class="set-htext"><div class="set-name"><h2 id="' + p.id + '-h">' + svg(GLY[p.id] || "") + E(p.title) +
        '</h2><button type="button" class="set-list" title="All sections" aria-label="All sections" aria-controls="side">' + DOWN_GLY + "</button></div>" +
        '<p class="set-sub" title="' + E(p.sub) + '">' + E(p.sub) + "</p></div>" +
        '<div class="set-hact" data-set-hact></div></div>' +
        '<div class="set-body" data-slide>' +
        '<div class="set-empty" role="status">' + svg(GLY[p.id] || "") +
        '<span>Loading…</span><button type="button" class="ghost" data-set-retry hidden>Retry</button></div>' +
        "<div data-legacy-slot></div></div></section>";
    });

    var shell = d.createElement("div");
    shell.id = "set-shell";
    shell.innerHTML =
      '<nav id="set-rail" aria-label="Settings">' + railInner + "</nav>" +
      '<div id="set-panels">' + panelsInner + "</div>";   // the deck is the page's <main> (C104)
    host.appendChild(shell);

    wireRail(shell);
    // into the sidebar, outside #view-mind: the relocator never sees it
    var slot = d.getElementById("side-slot");
    if (slot) slot.appendChild(shell.querySelector("#set-rail"));
    markItems();
    onSide();
    return true;
  }

  // ==========================================================================
  // Nav wiring + panel switching + sliding indicator.
  // ==========================================================================
  var curSec = DEFAULT_SEC;
  var hashLock = false, ownHash = "", shown = false;

  function wireRail(shell) {
    var d = doc(); if (!d) return;
    each(shell.querySelectorAll(".set-item"), function (b) {
      b.addEventListener("click", function () { settingsShow(b.getAttribute("data-sec")); });
      b.addEventListener("keydown", onRailKey);
    });
    // the shared scroll-end cue, when the window is too short for the list
    try { if (typeof win().scrollCue === "function") win().scrollCue(shell.querySelector("#set-nav"), true); } catch (e) {}
    // the window's height moves the rows (group spacing), and a page that comes
    // up shows them for the first time: the fill goes with them, without travel
    try {
      if (typeof win().ResizeObserver === "function")
        new (win().ResizeObserver)(function () { moveIndicator(activeItem(), false); }).observe(shell.querySelector("#set-nav"));
      win().addEventListener("hermes:side", onSide);
    } catch (e) {}
    each(shell.querySelectorAll("[data-set-retry]"), function (b) { b.addEventListener("click", retryLoad); });
    each(shell.querySelectorAll(".set-list"), function (b) { b.addEventListener("click", showList); });
    var kill = shell.querySelector("#set-kill");
    if (kill) {
      kill.addEventListener("click", onKill);
      kill.addEventListener("keydown", function (ev) {
        if (ev && (ev.key === "Enter" || ev.key === " ")) {
          if (ev.preventDefault) ev.preventDefault();
          if (ev.repeat) return;                 // a held key pauses/resumes once
          onKill();
        }
      });
    }
    var search = shell.querySelector("#set-search");
    if (search) {
      search.addEventListener("input", function () { runSearch(search.value); });
      search.addEventListener("keydown", onSearchKey);
      // the cards may have drawn, or redrawn, their lines since the last pass
      search.addEventListener("focus", function () { try { buildSearchIndex(); } catch (e) {} if (search.value) runSearch(search.value); });
      search.addEventListener("blur", function () { setTimeout(hideHits, 140); });
    }
    // reflect the current kill state
    refreshKill();
  }

  function sideIs(state) {
    var d = doc();
    return !!(d && d.documentElement && d.documentElement.getAttribute("data-side") === state);
  }
  // the sidebar came or went, or another page came up in it
  function onSide() {
    var item = activeItem();
    if (sideIs("closed")) hideHits();
    moveIndicator(item, false);
    railInView(item);
  }
  // the strip's title, pressed: the list, with the section on screen in focus
  function showList() {
    var side = win().hermesSide;
    if (side) { side.show(); side.focus(activeItem()); }
    else focusOn(activeItem());
  }

  // one Tab stop for the list: arrows, Home and End move the focus, Enter or
  // Space (a button's own click) opens the panel
  function onRailKey(ev) {
    var k = ev && ev.key, d = doc();
    var step = (k === "ArrowDown" || k === "ArrowRight") ? 1 : (k === "ArrowUp" || k === "ArrowLeft") ? -1 : 0;
    if (!d || (!step && k !== "Home" && k !== "End")) return;
    var items = [];
    each(d.querySelectorAll(".set-item"), function (b) { items.push(b); });
    var i = items.indexOf(ev.currentTarget), n = items.length;
    if (i < 0 || !n) return;
    if (ev.preventDefault) ev.preventDefault();
    var to = items[k === "Home" ? 0 : k === "End" ? n - 1 : (i + step + n) % n];
    items.forEach(function (b) { b.setAttribute("tabindex", b === to ? "0" : "-1"); });
    try { to.focus({ preventScroll: true, focusVisible: true }); } catch (e) {}
    railInView(to);
  }
  function markItems() {
    var d = doc(); if (!d) return;
    each(d.querySelectorAll(".set-item"), function (b) {
      var on = b.getAttribute("data-sec") === curSec;
      b.classList.toggle("on", on);
      b.setAttribute("aria-selected", on ? "true" : "false");
      b.setAttribute("tabindex", on ? "0" : "-1");
    });
  }
  // Keep a row in view by arithmetic on the list's own scroll offset:
  // scrollIntoView would move the page or the view as well.
  function railInView(item) {
    var nav = byId("set-nav"); if (!nav || !item) return;
    try {
      var pad = 32, top = item.offsetTop, h = item.offsetHeight, vh = nav.clientHeight;
      if (vh && h) {
        if (top - pad < nav.scrollTop) nav.scrollTop = Math.max(0, top - pad);
        else if (top + h + pad > nav.scrollTop + vh) nav.scrollTop = top + h + pad - vh;
      }
    } catch (e) {}
  }

  function activeItem() {
    var d = doc(); if (!d) return null;
    return d.querySelector('.set-item[data-sec="' + curSec + '"]');
  }

  // The selection fill travels by transform, never by `top` (a layout
  // property): it stays at top:0 and is translated to the row.
  function moveIndicator(item, animateIt) {
    var ind = byId("set-ind");
    if (!ind || !item) return;
    var top = item.offsetTop, h = item.offsetHeight;
    if (typeof top !== "number" || !isFinite(top) || !h) { ind.classList.remove("show"); return; }
    ind.classList.add("show");
    ind.style.top = "0px";
    var to = "translateY(" + top + "px)";
    if (RM() || animateIt === false || ind.style.height === "0px" || ind.style.height === "") {
      // reduced motion, or the first placement: no travel, just land
      ind.style.height = h + "px"; ind.style.transform = to; return;
    }
    ind.style.height = h + "px";
    var a = ANIM(ind, { transform: "translateY(" + top + "px)" }, { duration: 0.2, easing: SP() });
    if (!a) ind.style.transform = to;
  }

  function settingsShow(secOrShort, rowId) {
    try {
      var d = doc(); if (!d) return;
      var p = PANEL_BY_ID[secOrShort] || PANEL_BY_SHORT[secOrShort];
      // a link from before a card moved to a page of its own opens that page
      if (rowId) PANELS.forEach(function (q) { if ((CARD_ORDER[q.id] || []).indexOf(rowId) >= 0) p = q; });
      var sec = p ? p.id : DEFAULT_SEC;
      var wasSec = curSec;
      curSec = sec;
      // a sidebar over the page (a narrow window) has done its work
      var side = win().hermesSide;
      if (side) side.picked();

      each(d.querySelectorAll(".set-panel"), function (pan) {
        pan.hidden = (pan.id !== sec);
      });
      markItems();

      var item = activeItem();
      moveIndicator(item, true);
      railInView(item);

      // another panel starts at its top; a chosen card or row is gone to from
      // there, at once and before the entrance moves anything
      if (wasSec !== sec) scrollTops();
      dropAim();
      if (rowId) aimAt(sec, rowId, shown && wasSec === sec && !RM());
      shown = true;
      if (sec === "sec-sources") { try { sourcesShown(); } catch (e) {} }
      if (sec === "sec-bridge") escModeRead();

      var panel = byId(sec);
      if (panel) {
        if (!RM()) {
          // the column only: the strip stays where every page has it
          ANIM(panel.querySelector(".set-body"), { opacity: [0, 1], transform: ["translateY(8px)", "none"] }, { duration: 0.28, easing: [0.22, 1, 0.36, 1] });
          try { if (typeof revealStagger === "function") revealStagger(panel.querySelectorAll(".set-legacy,.set-block,.card"), 60); } catch (e) {}
        }
      }

      // hash sync (guarded against feedback)
      hashLock = true;
      try {
        var newHash = "#settings/" + (p ? p.short : "overview") + (rowId ? "@" + rowId : "");
        ownHash = newHash;
        if (win().location && win().location.hash !== newHash) win().location.hash = newHash;
      } catch (e) {}
      setTimeout(function () { hashLock = false; }, 0);

      // Overview shown (from another panel, or not read yet this showing)
      if (sec === "sec-overview" && (wasSec !== sec || !glance.at)) glanceMaybe();
    } catch (e) {}
  }

  // ---- scrolling: #view-mind scrolls, the panel's strip stays over its top ----
  function scrollTops() {
    var v = byId("view-mind");
    if (v) v.scrollTop = 0;
  }
  function findRow(sec, rowId) {
    var panel = byId(sec), el = byId(rowId) || byId(sec + "-" + rowId);
    if (!el && panel && panel.querySelector) {
      try { el = panel.querySelector('[data-row="' + rowId + '"]'); } catch (e) { el = null; }
    }
    return (el && (!panel || !panel.contains || panel.contains(el))) ? el : null;
  }
  // from the layout, not from getBoundingClientRect: the panel's entrance is a
  // transform, and a rect read during it is off by that much
  function layoutTop(el) {
    var y = 0;
    for (; el; el = el.offsetParent) y += el.offsetTop || 0;
    return y;
  }
  // a card goes to the top of what can be seen, below the strip (its middle
  // would be the middle of a long card), a single row to the centre
  function scrollToRow(el, smooth) {
    var sc = byId("view-mind"), panel = byId(curSec);
    if (!sc) return;
    try {
      var head = panel && panel.querySelector(".set-head");
      var h = el.offsetHeight || 0, pad = ((head && head.offsetHeight) || 0) + 12, vh = sc.clientHeight;
      var y = layoutTop(el) - layoutTop(sc) - pad;
      if (el.classList && el.classList.contains("set-row") && h < vh) y -= Math.max(0, (vh - pad - h) / 2);
      y = Math.max(0, Math.round(y));
      if (Math.abs(y - sc.scrollTop) < 2) return;
      if (smooth && sc.scrollTo) sc.scrollTo({ top: y, behavior: "smooth" });
      else sc.scrollTop = y;
    } catch (e) {}
  }
  function flash(el) {
    el.classList.remove("set-flash");
    void (el.offsetWidth);                       // reflow, to restart the animation
    el.classList.add("set-flash");
    setTimeout(function () { el.classList.remove("set-flash"); }, 1300);
  }
  // Cards mount and grow while their own reads come in, which moves the one
  // that was asked for. So the aim is held for a few seconds: a change of the
  // panel's height, or a card mounting, puts it back at the top — until the
  // owner scrolls, presses or types, which always wins.
  var AIM_MS = 15000, aim = null;
  function aimAt(sec, rowId, smooth) {
    var a = aim = { sec: sec, row: rowId, at: Date.now(), hit: false, ro: null };
    aimAgain(smooth);
    // what moved while the smooth scroll owned the scroller is put right once
    // after it, or a card that shifted in that time stays off its mark
    if (smooth) setTimeout(function () { if (aim === a) aimAgain(false); }, 650);
    var w = win(), panel = byId(sec), body = panel && panel.querySelector ? panel.querySelector(".set-body") : null;
    try {
      if (body && typeof w.ResizeObserver === "function") {
        aim.ro = new w.ResizeObserver(function () { aimAgain(false); });
        aim.ro.observe(body);
      }
      ["wheel", "touchstart", "mousedown", "keydown"].forEach(function (t) { w.addEventListener(t, dropAim, { passive: true, capture: true }); });
    } catch (e) {}
  }
  function aimAgain(smooth) {
    if (!aim) return;
    if (aim.sec !== curSec || Date.now() - aim.at > AIM_MS || !settingsActive()) {
      if (aim.sec !== curSec || Date.now() - aim.at > AIM_MS) dropAim();
      return;
    }
    // a smooth scroll that is still running owns the scroller
    if (aim.hit && Date.now() - aim.at < (aim.smooth ? 600 : 0)) return;
    var el = findRow(aim.sec, aim.row);
    if (!el) return;                             // not mounted yet: a later pass finds it
    // opening a fold may redraw its card, so what was asked for is looked up again
    for (var i = 0; i < 5 && openFold(el); i++) el = findRow(aim.sec, aim.row) || el;
    el = lineOf(el);
    scrollToRow(el, smooth);
    if (!aim.hit) { aim.hit = true; aim.smooth = !!smooth; flash(el); }
  }
  // What was asked for may sit in a closed fold (.set-fold, a <details>, a card
  // that only shows behind another card's chevron). Its own button opens it, the
  // outermost first, so the card's state and aria-expanded stay right; once per
  // aim, so a fold the owner closes again stays closed. A card that is merely
  // folded itself is gone to as it is.
  function openFold(el) {
    var panel = byId(aim.sec), shut = null, by = null;
    aim.folds = aim.folds || [];
    for (var n = el; n && n !== panel; n = n.parentNode) {
      var key = n.id || n;
      if (aim.folds.indexOf(key) < 0 && (n.hidden && n.id || n !== el && n.tagName === "DETAILS" && !n.open)) shut = n;
    }
    if (!panel || !shut) return false;
    aim.folds.push(shut.id || shut);
    if (shut.tagName === "DETAILS") { shut.open = true; return true; }
    each(panel.querySelectorAll('[aria-controls][aria-expanded="false"]'), function (b) {
      if (!by && (" " + b.getAttribute("aria-controls") + " ").indexOf(" " + shut.id + " ") >= 0) by = b;
    });
    if (by) by.click();
    return true;
  }
  // a fold that was asked for by its own id: the line that opens it stands
  // right above, and is what the reader knows by name
  function lineOf(el) {
    var by = null;
    each(byId(aim.sec).querySelectorAll("[aria-controls][aria-expanded]"), function (b) {
      if (el.id && b.getAttribute("aria-controls").split(" ")[0] === el.id) by = b;
    });
    return by || el;
  }
  function dropAim() {
    if (!aim) return;
    var w = win(), a = aim;
    aim = null;
    try {
      if (a.ro) a.ro.disconnect();
      ["wheel", "touchstart", "mousedown", "keydown"].forEach(function (t) { w.removeEventListener(t, dropAim, { passive: true, capture: true }); });
    } catch (e) {}
  }

  // ==========================================================================
  // THE RELOCATOR.
  // ==========================================================================
  function relocate() {
    var host = byId("view-mind");
    if (!host) return;
    if (!ensureShell(host)) return;

    // Move every direct-child element of #view-mind that is not the shell into
    // its target panel.  Idempotent: after the first pass the only direct child
    // left is #set-shell, so subsequent passes are no-ops until a module
    // re-appends a card at the root (which they do on every render).
    var kids = [];
    try { kids = Array.prototype.slice.call(host.children); } catch (e) { kids = []; }
    kids.forEach(function (n) {
      if (!n || n.nodeType !== 1) return;
      if (n.id === "set-shell") return;
      if (n.id === "set-shell-css") return;                 // stray style, leave
      if (n.tagName === "STYLE" || n.tagName === "SCRIPT") return;
      var dest = CARD_MAP[n.id] || "sec-system";            // unknown → System, never lost
      var slot = byId(dest);
      if (!slot) slot = byId("sec-system");
      if (!slot) return;
      var anchor = null;
      try { anchor = slot.querySelector ? slot.querySelector("[data-legacy-slot]") : null; } catch (e) { anchor = null; }
      try {
        // anchor lives inside .set-body, not directly under the <section>:
        // insertBefore on the section threw NotFoundError (swallowed below),
        // so no card ever relocated and every panel read "no cards yet".
        if (anchor && anchor.parentNode) anchor.parentNode.insertBefore(n, anchor);
        else slot.appendChild(n);
        if (n.classList) n.classList.add("set-legacy");
      } catch (e) {}
    });

    try { escEnsureRow(); } catch (e) {}   // stays the first row in Claude Bridge
    try { sourcesEnsure(); } catch (e) {}
    // Appearance & Layout's native rows (theme, motion, Hub) — aux_prefs owns them
    try { var hp = win().hermesPrefs; if (hp && typeof hp.mountSettings === "function") hp.mountSettings(); } catch (e) {}
    try { orderCards(); } catch (e) {}
    markEmpty();
    try { buildSearchIndex(); } catch (e) {}
  }

  // Put every panel's cards in CARD_ORDER, all of them inside .set-body and
  // before the legacy slot. Only a card out of place is moved.
  function orderCards() {
    var d = doc(), a = d.activeElement;
    PANELS.forEach(function (p) {
      var panel = byId(p.id), body = panel && panel.querySelector ? panel.querySelector(".set-body") : null;
      if (!body) return;
      // a module that appended to the <section> itself (aux_doctor.js)
      each(panel.children, function (n) {
        if (n === body || !n.classList || !n.classList.contains("card")) return;
        n.classList.add("set-legacy");
        body.appendChild(n);
      });
      var slot = body.querySelector("[data-legacy-slot]"), order = CARD_ORDER[p.id] || [], cards = [];
      each(body.children, function (n, i) {
        if (n === slot || !n.classList || n.classList.contains("set-empty") || n.tagName === "STYLE") return;
        var r = order.indexOf(n.id);
        cards.push({ n: n, k: r < 0 ? 1000 + i : r });
      });
      cards.sort(function (x, y) { return x.k - y.k; });
      var next = slot;
      for (var i = cards.length - 1; i >= 0; i--) {
        var n = cards[i].n;
        if (n.nextElementSibling !== next) {
          body.insertBefore(n, next);
          // moving a node drops the focus inside it
          if (a && a !== d.activeElement && n.contains(a)) { try { a.focus({ preventScroll: true }); } catch (e) {} }
        }
        next = n;
      }
    });
  }

  // toggle .has-cards on each panel so the empty placeholder shows only when a
  // panel truly holds no relocated (or native) card
  function markEmpty() {
    PANELS.forEach(function (p) {
      var panel = byId(p.id);
      if (!panel) return;
      var has = false;
      try {
        var cards = panel.querySelectorAll(".set-legacy,.card,.set-block");
        has = !!(cards && cards.length);
      } catch (e) { has = false; }
      if (panel.classList) panel.classList.toggle("has-cards", has);
      if (!has) paintEmpty(p.id, panel);
    });
  }

  // focus a control, or a heading in its place, without scrolling the page
  function focusOn(el) {
    if (!el) return;
    try {
      if (/^H[1-6]$/.test(el.tagName) && !el.hasAttribute("tabindex")) el.setAttribute("tabindex", "-1");
      el.focus({ preventScroll: true });
    } catch (e) {}
  }

  // A panel with no card: "Loading…" until every module has had its turn, then
  // what went wrong and Retry. Never a claim that nothing is missing.
  var chainDone = false;
  function paintEmpty(id, panel) {
    var box = panel.querySelector(".set-empty"); if (!box) return;
    var say = box.querySelector("span"), b = box.querySelector("[data-set-retry]"), t = "Loading…", bad = false;
    if (id === "sec-bridge" && escRead === "absent") t = "Nothing to set here in this version";
    else if (chainDone && !(id === "sec-bridge" && !escRead)) {
      var why = win().settingsLoadError;
      bad = true; t = "Could not load these settings" + (why ? ": " + why : "");
    }
    if (say && say.textContent !== t) say.textContent = t;
    if (b) { b.hidden = !bad; b.disabled = false; }
  }
  function retryLoad(ev) {
    var w = win(), b = ev && ev.currentTarget, d = doc();
    // this button hides while the read runs: a keyboard user waits on the
    // panel's heading, which stays whatever comes back
    if (b && b.closest && d && d.activeElement === b) focusOn(b.closest(".set-panel").querySelector(".set-head h2"));
    chainDone = false; markEmpty();
    if (escRead === "failed") escReload();
    try {
      if (typeof w.loadCapabilities === "function") w.loadCapabilities();
      else if (typeof w.mindExtras === "function") w.mindExtras();
    } catch (e) {}
  }

  // ==========================================================================
  // Search — auto-index panel + card headings, flash-ring the hit.
  // ==========================================================================
  var registry = win().settingsRegistry = win().settingsRegistry || [];

  // a card heading's title: the h2's OWN text nodes only. A head may also hold
  // its meta line (as-of time) and a ghost button, whose words must not run
  // into the result title ("HealthLast run 4:10 PMRun checks"). Only when the
  // h2 has no text of its own does the first plain child (no button, no
  // control, no meta) stand in for it.
  function headLabel(h) {
    var own = "", kids = h && h.childNodes ? h.childNodes : [];
    for (var i = 0; i < kids.length; i++) if (kids[i].nodeType === 3) own += kids[i].nodeValue || "";
    own = own.replace(/\s+/g, " ").trim();
    if (own) return own;
    for (var j = 0; j < kids.length; j++) {
      var k = kids[j];
      if (k.nodeType !== 1) continue;
      var tag = (k.tagName || "").toLowerCase();
      if (tag === "button" || tag === "input" || tag === "select" || tag === "svg" || tag === "a") continue;
      if (k.matches && k.matches(".tiny,.meta,[class*='meta'],[role=switch],[aria-hidden=true]")) continue;
      var t = (k.textContent || "").replace(/\s+/g, " ").trim();
      if (t) return t;
    }
    return "";
  }

  function cardWords(card) { return (card && CARD_WORDS[card.id]) || ""; }

  var cardSeq = 0;
  function buildSearchIndex() {
    // keep any richer entries modules pushed (marked _pushed); rebuild auto ones
    var kept = [];
    try { for (var i = 0; i < registry.length; i++) if (registry[i] && registry[i]._pushed) kept.push(registry[i]); } catch (e) {}
    var out = kept.slice();
    PANELS.forEach(function (p) {
      var panel = byId(p.id);
      out.push({ sec: p.id, secTitle: p.title, title: p.title, keywords: (p.title + " " + (p.sub || "") + " " + (p.kw || "") + " " + p.group).toLowerCase() });
      if (!panel) return;
      // relocated legacy card headings (their <h2> label)
      try {
        each(panel.querySelectorAll(".set-legacy>h2,.card>h2,.set-block>h2"), function (h) {
          var label = headLabel(h);
          if (!label) return;
          // the hit goes to the card itself, and every word of its head finds it
          var card = h.closest ? h.closest(".set-legacy,.card,.set-block") : h.parentNode;
          if (card && !card.id) card.id = p.id + "-card-" + (++cardSeq);
          out.push({ sec: p.id, secTitle: p.title, title: label.slice(0, 60), row: (card && card.id) || "",
                     keywords: (label + " " + (h.textContent || "").replace(/\s+/g, " ") + " " + cardWords(card)).toLowerCase() });
        });
      } catch (e) {}
      // cards that are one line (.set-one) or a table: no heading band, their
      // name is the line's label or the card's own
      try {
        each(panel.querySelectorAll(".set-body>.card"), function (card) {
          // GitHub's line in Connections only points at its page: the page is the hit
          if (!card.id || card.id === "set-gh-line" || card.querySelector(":scope>h2")) return;
          var name = card.querySelector(".set-one .set-row-label"), own = card.getAttribute("aria-label") || "";
          var label = (own || (name && name.textContent) || "").replace(/\s+/g, " ").trim();
          if (!label) return;
          out.push({ sec: p.id, secTitle: p.title, title: label.slice(0, 60), row: card.id,
                     keywords: (label + " " + (name ? name.textContent + " " : "") + cardWords(card)).toLowerCase() });
          // a card of several lines: each line that has a place of its own
          each(card.querySelectorAll(".set-one .set-row-label"), function (n) {
            var at = n.closest("[data-row]"), t = n.textContent.replace(/\s+/g, " ").trim();
            if (at && t) out.push({ sec: p.id, secTitle: p.title, title: t.slice(0, 60), row: at.getAttribute("data-row"), keywords: t.toLowerCase() });
          });
        });
        LINE_WORDS.forEach(function (l) {
          if (l.sec !== p.id || !byId(l.card)) return;
          out.push({ sec: p.id, secTitle: p.title, title: l.title, keywords: (l.title + " " + l.kw).toLowerCase(),
                     row: findRow(p.id, l.row) ? l.row : l.card });
        });
      } catch (e) {}
      // native settings rows
      try {
        each(panel.querySelectorAll(".set-row"), function (r) {
          var lbl = r.querySelector ? r.querySelector(".set-row-label,.set-row-title,label,h3") : null;
          var label = lbl ? (lbl.textContent || "").trim() : (r.getAttribute && r.getAttribute("data-label")) || "";
          if (!label) return;
          out.push({ sec: p.id, secTitle: p.title, title: label.slice(0, 60), row: r.id || "", keywords: label.toLowerCase() });
        });
      } catch (e) {}
    });
    registry.length = 0;
    Array.prototype.push.apply(registry, out);
    win().settingsRegistry = registry;
  }

  var hitIdx = -1, curHits = [];
  function runSearch(q) {
    q = (q || "").trim().toLowerCase();
    var box = byId("set-hits"); if (!box) return;
    if (q.length < 2) { hideHits(); return; }
    var seen = {}, scored = [];
    registry.forEach(function (e) {
      if (!e || !e.title) return;
      var kw = e.keywords || e.title.toLowerCase();
      var pos = kw.indexOf(q);
      if (pos < 0) return;
      var key = e.sec + "|" + e.title;
      if (seen[key]) return; seen[key] = 1;
      scored.push({ e: e, rank: (kw.indexOf(q) === 0 ? 0 : 1) * 1000 + pos });
    });
    scored.sort(function (a, b) { return a.rank - b.rank; });
    curHits = scored.slice(0, 8).map(function (x) { return x.e; });
    hitIdx = -1;
    if (!curHits.length) {
      box.innerHTML = '<div class="set-nohit" role="status">No matching settings.</div>';
      showHits(box); return;
    }
    box.innerHTML = curHits.map(function (e, i) {
      return '<div class="set-hit" id="set-hit-' + i + '" data-i="' + i + '" role="option" aria-selected="false">' +
        '<span class="h-t">' + E(e.title) + "</span>" +
        '<span class="h-s">' + E(e.secTitle || "") + "</span></div>";
    }).join("");
    each(box.querySelectorAll(".set-hit"), function (h) {
      h.addEventListener("mousedown", function (ev) { if (ev && ev.preventDefault) ev.preventDefault(); });
      h.addEventListener("click", function () { pickHit(Number(h.getAttribute("data-i"))); });
    });
    showHits(box);
    box.scrollTop = 0;                 // a new list starts at its best match
  }
  function showHits(box) {
    box.hidden = false;
    var s = byId("set-search");
    if (s) { s.setAttribute("aria-expanded", "true"); s.removeAttribute("aria-activedescendant"); }
  }
  function pickHit(i) {
    var e = curHits[i]; if (!e) return;
    hideHits();
    var search = byId("set-search"); if (search) search.value = "";
    settingsShow(e.sec, e.row || null);
  }
  function hideHits() {
    var box = byId("set-hits"), s = byId("set-search");
    if (box) box.hidden = true;
    if (s) { s.setAttribute("aria-expanded", "false"); s.removeAttribute("aria-activedescendant"); }
    hitIdx = -1;
  }
  function onSearchKey(ev) {
    var box = byId("set-hits");
    if (!box || box.hidden) {
      // over the page the sidebar itself is what an Esc here is for
      if (ev.key === "Escape" && !sideIs("over")) { var s = byId("set-search"); if (s) s.blur(); }
      return;
    }
    if (ev.key === "ArrowDown" || ev.key === "ArrowUp") {
      if (ev.preventDefault) ev.preventDefault();
      if (!curHits.length) return;
      hitIdx = hitIdx < 0 && ev.key === "ArrowUp" ? curHits.length - 1 : hitIdx + (ev.key === "ArrowDown" ? 1 : -1);
      if (hitIdx < 0) hitIdx = curHits.length - 1;
      if (hitIdx >= curHits.length) hitIdx = 0;
      each(box.querySelectorAll(".set-hit"), function (h) {
        var on = Number(h.getAttribute("data-i")) === hitIdx;
        h.classList.toggle("on", on);
        h.setAttribute("aria-selected", on ? "true" : "false");
        if (!on) return;
        var s = byId("set-search"); if (s) s.setAttribute("aria-activedescendant", h.id);
        // the list scrolls on its own
        if (h.offsetTop < box.scrollTop) box.scrollTop = h.offsetTop - 4;
        else if (h.offsetTop + h.offsetHeight > box.scrollTop + box.clientHeight) box.scrollTop = h.offsetTop + h.offsetHeight + 4 - box.clientHeight;
      });
    } else if (ev.key === "Enter") {
      if (ev.preventDefault) ev.preventDefault();
      pickHit(hitIdx < 0 ? 0 : hitIdx);
    } else if (ev.key === "Escape") {
      if (ev.stopPropagation) ev.stopPropagation();      // this one closed the results, nothing behind them
      hideHits();
    }
  }

  // ==========================================================================
  // Kill switch — pauses/resumes the agent via the existing endpoints.
  // ==========================================================================
  // killBusy: "" | "pause" | "resume"; killErr stays under the title until the
  // next press (the 15 s poll repaints the caption); killSeen = the server has
  // answered once, so a pause we only find already there is never given a time
  var killPaused = false, killBusy = "", pausedAt = null, killErr = "", killSeen = false, killUnread = false;

  function settingsActive() {
    var v = byId("view-mind");
    return !!(v && !v.hidden);
  }

  function refreshKill() {
    var f = win().fetch;
    if (typeof f !== "function") { killBusy = ""; paintKill(); return Promise.resolve(); }
    return f("/api/models", { cache: "no-store" }).then(function (r) {
      if (!r || r.ok === false) throw new Error("not read");
      return r.json();
    }).then(function (d) {
      if (!d || typeof d !== "object") throw new Error("not read");
      var p = !!d.paused, ts = Number(d.paused_at);
      if (!p) pausedAt = null;
      else if (d.paused_at && ts > 0) pausedAt = new Date(ts * 1000);
      else if (killSeen && !killPaused) pausedAt = new Date();     // seen to happen
      if (p !== killPaused) killErr = "";      // it changed since: the refusal is history
      killPaused = p; killSeen = true; killUnread = false; killBusy = ""; paintKill();
    }).catch(function () { killUnread = !killSeen; killBusy = ""; paintKill(); });
  }
  // "4:10 PM" today, "Dec 20, 4:10 PM" otherwise, with the year when not this one
  function whenPaused(t) {
    var now = new Date();
    if (t.toDateString() === now.toDateString()) return t12(t);
    var o = { month: "short", day: "numeric" };
    if (t.getFullYear() !== now.getFullYear()) o.year = "numeric";
    try { return t.toLocaleDateString("en-US", o) + ", " + t12(t); } catch (e) { return t12(t); }
  }

  // index.html's one verdict on the model (awake | asleep | paused | starting |
  // offline), else the pill's class
  function modelState() {
    try {
      var f = win().hermesModelState;
      if (typeof f === "function") return String(f() || "");
    } catch (e) {}
    return pillOffline() ? "offline" : "";
  }
  // offline is the model row's own verdict (index.html's setModel draws
  // `pdot off` when the hub's model_online is false and the model is neither
  // paused nor asleep); read its class rather than asking anything new
  function pillOffline() {
    try {
      var pd = byId("p-model");
      return !!(pd && pd.classList && pd.classList.contains("off"));
    } catch (e) { return false; }
  }

  function paintKill() {
    var kill = byId("set-kill"); if (!kill) return;
    var ttl = byId("set-killttl"), cap = byId("set-killcap"), al = byId("set-killalert");
    kill.classList.toggle("paused", killPaused && !killBusy);
    kill.classList.toggle("err", !!killErr && !killBusy);
    var t = killBusy === "pause" ? "Pausing…" : killBusy === "resume" ? "Resuming…"
      : killPaused ? "Resume agent" : "Pause agent";
    var c = killBusy ? "" : killErr || (killUnread ? "Could not read the state" : "");
    kill.setAttribute("title", killPaused ? RESUME_TITLE + (pausedAt ? " (paused " + whenPaused(pausedAt) + ")" : "") : PAUSE_TITLE);
    if (ttl && ttl.textContent !== t) ttl.textContent = t;
    if (cap && cap.textContent !== c) cap.textContent = c;
    if (al && al.textContent !== killErr) al.textContent = killErr;
  }

  function onKill() {
    if (killBusy) return;
    var w = win(), pausing = !killPaused, out;
    killErr = "";
    // the app's own flow (its confirm, the pill, the overlay) when present
    if (pausing && typeof w.pauseAgent === "function") {
      // true = this row says why it was refused, not the app's toast
      try { out = w.pauseAgent(true); } catch (e) { out = "the page could not send it"; }
    } else if (!pausing && typeof w.resumeAgent === "function") {
      try { out = w.resumeAgent(); } catch (e) { out = "the page could not send it"; }
    } else {
      if (pausing && typeof w.confirm === "function" && !w.confirm("Pause the agent? This unloads the model to free its RAM. Dashboard chat and Telegram replies won't work until you resume.")) return;
      out = safePost(pausing ? "/api/agent/pause" : "/api/agent/resume");
    }
    killBusy = pausing ? "pause" : "resume"; paintKill();
    // false = the owner cancelled, "" = done, a sentence = why it was not
    // (undefined: a helper that does not say; the re-read below tells)
    Promise.resolve(out).then(null, function () { return "the dashboard did not answer"; }).then(function (r) {
      if (r === false) { killBusy = ""; paintKill(); return; }
      if (typeof r === "string" && r) killErr = (pausing ? "Not paused: " : "Not resumed: ") + r;
      else if (r === "" && pausing) { killPaused = true; pausedAt = new Date(); }
      // the sidebar was closed meanwhile, and this row with it
      if (killErr && sideIs("closed") && typeof w.toast === "function") w.toast(killErr, 6000);
      return refreshKill();
    }).catch(function () { killBusy = ""; paintKill(); });
  }
  // '' when the server did it, else its reason
  function safePost(url) {
    var f = win().fetch;
    if (typeof f !== "function") return "the dashboard did not answer";
    return f(url, { method: "POST" }).then(function (r) {
      return r.json().then(null, function () { return null; }).then(function (j) {
        return (r.ok === false || !j || j.ok === false) ? String((j && j.error) || "the dashboard refused it") : "";
      });
    }, function () { return "the dashboard did not answer"; });
  }

  // ==========================================================================
  // Hash routing + / shortcut.
  // ==========================================================================
  function applyHash() {
    if (hashLock) return;
    var h = "";
    try { h = (win().location && win().location.hash) || ""; } catch (e) {}
    // the hashchange our own settingsShow() caused: already on screen
    if (h && h === ownHash && settingsActive()) return;
    var m = /^#settings\/([a-z0-9_-]+)(?:@([a-zA-Z0-9_-]+))?/.exec(h);
    if (!m) return;
    var short = m[1], row = m[2] || null;
    var w = win();
    if (typeof w.setView === "function") { try { if (!settingsActive()) w.setView("mind"); } catch (e) {} }
    // ensure shell exists before showing
    var host = byId("view-mind"); if (host) ensureShell(host);
    settingsShow(short, row);
  }

  function onGlobalKey(ev) {
    try {
      if (ev.key !== "/" || ev.metaKey || ev.ctrlKey || ev.altKey) return;
      var side = win().hermesSide;
      if (!settingsActive() || (side && side.covered())) return;
      var t = ev.target || {};
      var tag = (t.tagName || "").toLowerCase();
      if (tag === "input" || tag === "textarea" || tag === "select" || t.isContentEditable) return;
      var s = byId("set-search"); if (!s) return;
      if (ev.preventDefault) ev.preventDefault();
      if (side) side.show();
      s.focus();
    } catch (e) {}
  }

  // ==========================================================================
  // mindExtras wrap + MutationObserver + re-entrancy-safe scheduler.
  // ==========================================================================
  var observer = null, scheduled = false;

  function runRelocate() {
    var host = byId("view-mind"); if (!host) return;
    if (observer && observer.disconnect) { try { observer.disconnect(); } catch (e) {} }
    try { relocate(); } catch (e) {}
    // re-place the indicator after a relayout
    try { moveIndicator(activeItem(), false); } catch (e) {}
    if (observer && observer.observe) {
      try { if (observer.takeRecords) observer.takeRecords(); observeAll(host); } catch (e) {}
    }
    try { aimAgain(false); } catch (e) {}
  }
  // the view's own children (late cards to re-home) and each panel's column
  // (cards that mount themselves there, in load order)
  function observeAll(host) {
    observer.observe(host, { childList: true });
    each(host.querySelectorAll(".set-body"), function (b) { observer.observe(b, { childList: true }); });
  }
  function scheduleRelocate() {
    if (scheduled) return;
    scheduled = true;
    var raf = win().requestAnimationFrame;
    var run = function () { scheduled = false; runRelocate(); };
    if (typeof raf === "function") { try { raf(run); return; } catch (e) {} }
    setTimeout(run, 16);
  }

  // ==========================================================================
  // Claude Bridge > "Escalate to Claude" — the master switch, first row in the
  // panel.  index.html owns the state (GET/POST /api/claude/escalate) and
  // broadcasts hermes:claude-escalation after every successful POST; we render
  // that state and post flips back through the same helper, so the model menu
  // and aux_agent's per-reply button stay in step with it.
  // The route ships in parallel: when it is absent the row is not rendered at
  // all rather than showing a control that cannot be honoured.
  // ==========================================================================
  function escState() {
    var w = win();
    try { return (typeof w.claudeEscalationState === "function") ? w.claudeEscalationState() : null; }
    catch (e) { return null; }
  }

  // What the last read of the switch said: "ok" (a state is held), "absent"
  // (404: this server has no switch, so no row), "failed" (it did not answer,
  // which must never read as Off), "" (not known yet).
  var escRead = "", escAsking = false;
  function escClassify() {
    var f = win().fetch;
    if (escAsking || typeof f !== "function") return;
    escAsking = true;
    f("/api/claude/escalate", { cache: "no-store" }).then(function (r) { return !!r && r.status === 404; },
                                                          function () { return false; })
      .then(function (gone) {
        escAsking = false;
        if (escState() !== null) return;         // read meanwhile
        escRead = gone ? "absent" : "failed";
        escEnsureRow();
      });
  }
  function escReload() {
    var w = win();
    try { if (typeof w.loadClaudeEscalation === "function") return Promise.resolve(w.loadClaudeEscalation()); } catch (e) {}
    return Promise.resolve();
  }

  // What "on" sends depends on auto_route's mode, which no page sets: read when
  // the switch is on and looked at. "" = not read, and nothing is claimed.
  var escMode = "", escModeBusy = false;
  function escModeRead() {
    var f = win().fetch;
    if (escModeBusy || typeof f !== "function" || escState() !== true || curSec !== "sec-bridge" || !settingsActive()) return;
    escModeBusy = true;
    f("/api/claude/autoroute", { cache: "no-store" }).then(function (r) { return r && r.ok !== false ? r.json() : null; })
      .then(null, function () { return null; })
      .then(function (d) {
        escModeBusy = false;
        escMode = String((d && d.mode) || "");
        if (!escBusy) escPaint(escState());
      });
  }
  function escOnText() {
    var asked = "A question goes to Claude only when you send it with Escalate to Claude or Ask Claude, or when the agent asks Claude itself.";
    return escMode === "auto" ? "Hard questions in chat go to Claude automatically while the local model answers too. You and the agent can also ask Claude directly."
      : escMode === "suggest" ? "Hard questions in chat are marked, not sent. " + asked
      : escMode === "off" ? asked
      : "Questions can go to Claude for deeper reasoning.";
  }

  // on: true | false | null (could not be read: neither on nor off)
  function escPaint(on) {
    var t = byId("set-esc-tog"); if (!t) return;
    var unread = on === null, err = byId("set-esc-err"), rt = byId("set-esc-retry");
    if (t.classList) { t.classList.toggle("on", on === true); t.classList.toggle("unread", unread); }
    try {
      if (unread) { t.removeAttribute("aria-checked"); t.setAttribute("aria-disabled", "true"); }
      else { t.setAttribute("aria-checked", on ? "true" : "false"); if (!escBusy) t.removeAttribute("aria-disabled"); }
    } catch (e) {}
    var sub = byId("set-esc-sub");
    if (sub) sub.textContent = unread ? "" : on
      ? escOnText()
      : "Local model only — no question goes to Claude. Turn this on to let questions reach it.";
    if (rt) {
      var had = !unread && doc().activeElement === rt;
      rt.hidden = !unread;
      if (had) focusOn(t);                        // read: Retry goes, its switch is next to it
    }
    if (err) {
      if (unread) { err.classList.add("quiet"); err.textContent = "Could not read the switch"; }
      else if (err.classList.contains("quiet")) { err.classList.remove("quiet"); err.textContent = ""; }
    }
  }

  // One flip at a time (E28): a second press, click or key while a write is in
  // flight is dropped, so a held key or a double click can never race two
  // POSTs and leave this privacy switch ON. The switch then paints what the
  // SERVER answered (setClaudeEscalation stores its `enabled`), never what we
  // asked for.
  var escBusy = false;
  async function escFlip() {
    if (escBusy) return;
    var w = win(), row = byId("set-esc-row"), err = byId("set-esc-err"), tog = byId("set-esc-tog");
    if (!row || typeof w.setClaudeEscalation !== "function" || escState() === null) return;
    escBusy = true;
    var next = escState() !== true;
    if (row.classList) row.classList.add("is-busy");
    if (tog) { try { tog.setAttribute("aria-busy", "true"); tog.setAttribute("aria-disabled", "true"); } catch (e) {} }
    if (err) err.textContent = "";
    var ok = false;
    try {
      try { ok = await w.setClaudeEscalation(next); } catch (e) { ok = false; }
      // A failed write may still have landed (its answer lost): re-read the
      // server, which also tells every other surface (hermes:claude-escalation).
      if (!ok && typeof w.loadClaudeEscalation === "function") {
        try { await w.loadClaudeEscalation(); } catch (e) {}
      }
    } finally {
      escBusy = false;
      if (row.classList) row.classList.remove("is-busy");
      if (tog) { try { tog.removeAttribute("aria-busy"); } catch (e) {} }
    }
    escPaint(escState());                        // null: the re-read failed too
    // the re-read says whether it was stored: only then is there a failure
    if (!ok && err && escState() !== null && escState() !== next) err.textContent = escNotSaved(w.setClaudeEscalation.why);
  }
  // why: the reason setClaudeEscalation keeps ("" = a refusal with none)
  function escNotSaved(why) {
    return "Not saved: " + (typeof why !== "string" ? "the setting did not change"
      : (why === "" || why === "not available") ? "the dashboard hit an error" : why);
  }

  function escEnsureRow() {
    var d = doc(); if (!d) return;
    var panel = byId("sec-bridge"); if (!panel) return;
    var body = panel.querySelector(".set-body"); if (!body) return;
    var st = escState();
    var block = byId("set-esc-block");
    if (st === null && escRead !== "failed" && !(block && escRead !== "absent")) {   // no switch, or not known yet
      if (block && block.parentNode) { block.parentNode.removeChild(block); markEmpty(); }
      return;
    }
    if (!block) {
      block = d.createElement("div");
      block.className = "set-block";
      block.id = "set-esc-block";
      block.innerHTML =
        '<div class="set-row" id="set-esc-row">' +
          '<div class="set-row-text"><div class="set-row-label">Escalate to Claude</div>' +
          '<div class="set-row-sub" id="set-esc-sub"></div>' +
          '<div class="set-row-err" id="set-esc-err" role="alert"></div></div>' +
          '<button type="button" class="ghost" id="set-esc-retry" hidden>Retry</button>' +
          '<span class="wt-tog" id="set-esc-tog" role="switch" tabindex="0" aria-checked="false" ' +
          'aria-label="Escalate to Claude" aria-describedby="set-esc-err"><span class="wt-knob"></span></span>' +
        "</div>";
      // FIRST thing in the panel (CARD_ORDER)
      var anchor = body.querySelector("[data-legacy-slot]");
      if (anchor) body.insertBefore(block, anchor); else body.appendChild(block);
      var tog = byId("set-esc-tog");
      if (tog) {
        tog.addEventListener("click", escFlip);
        tog.addEventListener("keydown", function (ev) {
          if (ev.key === "Enter" || ev.key === " " || ev.key === "Spacebar") {
            ev.preventDefault();
            if (ev.repeat) return;               // a held key flips once (E28)
            escFlip();
          }
        });
      }
      var rt = byId("set-esc-retry");
      if (rt) rt.addEventListener("click", function () {
        // aria-disabled, not disabled: a disabled button drops the focus
        if (rt.getAttribute("aria-disabled") === "true") return;
        rt.setAttribute("aria-disabled", "true");
        escReload().then(null, function () {}).then(function () { rt.removeAttribute("aria-disabled"); });
      });
      try { buildSearchIndex(); } catch (e) {}
    }
    if (!escBusy) escPaint(st);
    markEmpty();
  }

  // ==========================================================================
  // Overview > "At a glance": short rows, each one real fact and a way to the
  // panel that owns it. Read ONCE each time the Overview is shown — no timer,
  // no polling. Only cheap GETs that never wake a model or run anything heavy
  // (/api/models, /api/needsyou?mark=0, /api/messages, /api/google/status,
  // /api/github/status?scan=0, /api/version when the page has not read it),
  // plus what the page already holds (aux_doctor's last run, aux_update's
  // check). A fact that is missing or whose read failed is not rendered.
  // ==========================================================================
  var glance = { at: 0, seq: 0 };
  var CHEV = '<path d="M9 6l6 6-6 6"/>';
  var GLANCE_GLY = '<svg class="ic" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="8.5" fill="none" stroke="currentColor" stroke-width="1.5"/><path d="M12 7.5V12l3 2" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/></svg>';

  function glanceMaybe() {
    if (!settingsActive() || curSec !== "sec-overview") return;
    glanceLoad();
  }

  function pageState(name) {
    try { var o = win()[name]; return (o && o.state) ? o.state : null; } catch (e) { return null; }
  }

  function glanceLoad() {
    var f = win().fetch;
    if (typeof f !== "function") return;
    var seq = ++glance.seq;
    glance.at = Date.now();
    function get(u) {
      try {
        return f(u, { cache: "no-store" }).then(function (r) {
          if (!r || r.ok === false) return null;
          return r.json();
        }).then(function (j) { return (j && typeof j === "object") ? j : null; },
                function () { return null; });
      } catch (e) { return Promise.resolve(null); }
    }
    var up = pageState("hermesUpdate") || {};
    var verP = (up.ver && up.ver.version) ? Promise.resolve(up.ver) : get("/api/version");
    Promise.all([get("/api/models"), get("/api/needsyou?mark=0"), get("/api/messages"),
                 get("/api/google/status"), get("/api/github/status?scan=0"), verP])
      .then(function (a) {
        if (seq !== glance.seq) return;           // a newer showing owns the card
        var doctor = pageState("hermesDoctor");
        var u = pageState("hermesUpdate") || {};
        renderGlance(glanceRows({
          models: a[0], needsyou: a[1], messages: a[2], google: a[3], github: a[4],
          version: a[5], update: u.check || null, doctor: doctor ? doctor.data : null,
          state: modelState()         // the model row's own verdict
        }));
      }).catch(function () {});
  }

  function plural(n, one, many) { return n + " " + (n === 1 ? one : many); }
  function num(v) { var n = Number(v); return isFinite(n) && n >= 0 ? Math.floor(n) : 0; }

  // PURE: payloads -> [{key, label, html, go, card?}] (html is already escaped;
  // go = a panel id, "hub", or "pop:<widget>" for a pop-out; card = the id of
  // the card the row is about, in the panel it opens)
  function glanceRows(src) {
    src = src || {};
    var rows = [];
    // the assistant: awake / asleep / paused, and the model in use
    var m = src.models;
    if (m && (typeof m.active === "string" || typeof m.paused === "boolean")) {
      // offline = not paused, not asleep, and the model row says the model
      // is not answering: never "Awake" for a model that is down
      var load = !m.paused && src.state === "starting";
      var off = !m.paused && !m.idle_suspended && (src.offline === true || src.state === "offline");
      var st = m.paused ? "Paused" : (load ? "Starting" : (m.idle_suspended ? "Asleep" : (off ? "Offline" : "Awake")));
      var at = m.paused && Number(m.paused_at) > 0 ? " since " + whenPaused(new Date(m.paused_at * 1000)) : "";
      var why = m.paused ? "resume it in the sidebar" : (load ? "loading the model" : (m.idle_suspended ? "wakes on your next message" : (off ? "the model is not answering" : "")));
      var label = "";
      (Array.isArray(m.models) ? m.models : []).forEach(function (r) {
        if (r && r.id === m.active && r.label) label = String(r.label);
      });
      if (!label && m.active) label = String(m.active).split("/").pop();
      rows.push({ key: "assistant", label: "Assistant", go: "sec-models",
        html: '<span class="' + (m.paused ? "sg-warn" : "") + '">' + E(st + at) + "</span>" +
          (why ? '<span class="sg-m"> — ' + E(why) + "</span>" : "") +
          (label ? '<span class="sg-m"> · </span>' + E(label) : "") });
    }
    // what needs the owner
    var ny = src.needsyou;
    if (ny && ny.ok !== false && !ny.building && Array.isArray(ny.now)) {
      var n = ny.now.length, t = num(ny.today_count), l = num(ny.later_count);
      var parts = [];
      if (n) parts.push(n + " now");
      if (t) parts.push(t + " today");
      if (l) parts.push(l + " later");
      rows.push({ key: "needsyou", label: "Needs you", go: "hub",
        html: parts.length ? E(parts.join(" · ")) : '<span class="sg-m">Nothing needs you right now</span>' });
    }
    // connections that need action
    var issues = [], known = 0;
    // only what the owner must fix is amber; a source never connected is a
    // choice, said in plain muted text
    function issue(text, card, go) { issues.push({ text: text, card: card, go: go || "sec-connections", warn: !/not connected$/.test(text) }); }
    var msg = src.messages;
    if (msg && typeof msg.available === "boolean") {
      known++;
      if (!msg.available) issue(msg.reason && /Full Disk Access/i.test(String(msg.reason))
        ? "Messages needs Full Disk Access" : "Messages not syncing", "", "pop:messages");   // no card there: its pop-out has the steps
    }
    var g = src.google;
    if (g && typeof g.connected === "boolean") {
      known++;
      if (g.needs_reauth) issue("Google needs signing in again", "mind-extra-google");
      else if (!g.connected) issue("Google not connected", "mind-extra-google");
    }
    var gh = src.github;
    if (gh && typeof gh.connected === "boolean") {
      known++;
      if (!gh.connected) issue("GitHub not connected", "mind-extra-github", "sec-github");
      else if (Array.isArray(gh.attention) && gh.attention.length) issue("GitHub needs attention", "mind-extra-github", "sec-github");
    }
    // the row opens what it warns about first
    var first = issues.filter(function (x) { return x.warn; })[0] || issues[0];
    if (first)
      rows.push({ key: "connections", label: "Connections", go: first.go, card: first.card,
        html: issues.map(function (x) {
          return '<span class="' + (x.warn ? "sg-warn" : "sg-m") + '">' + E(x.text) + "</span>";
        }).join('<span class="sg-m"> · </span>') });
    else if (known === 3)
      rows.push({ key: "connections", label: "Connections", go: "sec-connections",
        html: '<span class="sg-m">Nothing needs action</span>' });
    // the last health check the page already ran (never run from here)
    var doc_ = src.doctor;
    if (doc_ && doc_.summary && typeof doc_.summary === "object") {
      var s = doc_.summary, fl = num(s.fail), wn = num(s.warn), ps = num(s.pass);
      var when = "";
      try {
        var D = win().hermesDoctor;
        if (doc_.generated && D && typeof D.fmtWhen === "function") when = D.fmtWhen(doc_.generated);
      } catch (e) {}
      rows.push({ key: "health", label: "Health check", go: "sec-system", card: "mind-extra-doctor",
        html: E(ps + " pass") + '<span class="sg-m"> · </span>' +
          '<span class="' + (wn ? "sg-warn" : "") + '">' + E(wn + " warn") + "</span>" +
          '<span class="sg-m"> · </span><span class="' + (fl ? "sg-bad" : "") + '">' + E(fl + " fail") + "</span>" +
          (when ? '<span class="sg-m"> · ' + E("checked " + when) + "</span>" : "") });
    }
    // installed version, and whether an update is known
    var v = src.version;
    if (v && typeof v.version === "string" && v.version) {
      var uc = src.update, tail = "";
      if (uc && !uc.error && uc.update_available === true && uc.latest)
        tail = '<span class="sg-m"> · </span><span class="sg-warn">' + E(String(uc.latest) + " available") + "</span>";
      else if (uc && !uc.error && uc.update_available === false)
        tail = '<span class="sg-m"> · up to date</span>';
      rows.push({ key: "version", label: "Version", go: "sec-system", card: "mind-extra-update", html: E(v.version) + tail +
        '<span class="sg-m"> · local-first, on your Mac</span>' });
    }
    return rows;
  }

  function glanceTarget(go) {
    if (go === "hub") return "the Hub";
    if (go === "pop:messages") return "Messages";
    var p = PANEL_BY_ID[go];
    return p ? p.title : "";
  }

  function renderGlance(rows) {
    var d = doc(); if (!d) return;
    var panel = byId("sec-overview"); if (!panel) return;
    var body = panel.querySelector(".set-body"); if (!body) return;
    var card = byId("set-glance");
    if (!rows || !rows.length) {
      if (card && card.parentNode) { card.parentNode.removeChild(card); markEmpty(); }
      return;
    }
    if (!card) {
      card = d.createElement("section");
      card.className = "card glass span2";
      card.id = "set-glance";
      card.setAttribute("aria-labelledby", "set-glance-h");
    }
    card.innerHTML = '<h2 id="set-glance-h">' + GLANCE_GLY + "At a glance</h2>" +
      '<div class="body">' + rows.map(function (r) {
        return '<button type="button" class="sg-row" data-glance="' + E(r.key) + '" data-go="' + E(r.go) + '" data-card="' + E(r.card || "") + '">' +
          '<span class="sg-k">' + E(r.label) + '</span><span class="sg-v">' + r.html +
          '<span class="sg-vh">, open ' + E(glanceTarget(r.go)) + "</span></span>" +
          svg(CHEV) + "</button>";
      }).join("") + "</div>";
    // right after the Overview's headline card, else first in the panel
    var hero = byId("mind-base-hero");
    var after = (hero && hero.parentNode === body) ? hero.nextSibling : body.firstChild;
    if (card.parentNode !== body || (hero && hero.parentNode === body && card.previousSibling !== hero)) {
      if (after !== card) body.insertBefore(card, after);
    }
    each(card.querySelectorAll(".sg-row"), function (b) {
      b.addEventListener("click", function (ev) {
        var go = b.getAttribute("data-go"), w = win(), kbd = doc().activeElement === b;
        if (/^pop:/.test(go)) { if (ev && ev.stopPropagation) ev.stopPropagation(); if (typeof w.openPop === "function") w.openPop(go.slice(4)); return; }
        if (go === "hub") { try { if (typeof w.setView === "function") w.setView("hub"); } catch (e) {} if (kbd) focusOn(byId("tab-hub")); return; }
        settingsShow(go, b.getAttribute("data-card") || null);
        // the row is now in a hidden panel: go on from the rail item it opened
        if (kbd) focusOn(activeItem());
      });
    });
    markEmpty();
    try { buildSearchIndex(); } catch (e) {}
  }

  // ==========================================================================
  // Data & Sources — what the Hub's data widgets are set to, and where each is
  // changed. Read off the hub payload the page already holds (window.lastHub);
  // only the folder grants, when their widget is off the Hub, need a GET.
  // Nothing is saved from here: Edit opens the pop-out that edits it, and a
  // source with no editor in the app names its key in settings.json.
  // ==========================================================================
  function names(list, pick) {
    var out = [];
    (Array.isArray(list) ? list : []).forEach(function (x) {
      var n = String(pick(x) || "").trim();
      if (n && out.indexOf(n) < 0) out.push(n);
    });
    return out;
  }
  function coinName(c) {
    var s = String((c && c.id) || "").replace(/-/g, " ");
    return s.charAt(0).toUpperCase() + s.slice(1);
  }
  // The server lists what is SET: `feeds` (the addresses' hosts) beside the
  // stories, and one row per coin, priced or not. One not restarted since the
  // update sends stories without `feeds`, and drops a coin with no price: what
  // it shows is not the list, so the row counts it and names nothing.
  function oldServer(ws) {
    var r = ws && ws.rss && ws.rss.data;
    return !!(r && Array.isArray(r.items) && !Array.isArray(r.feeds));
  }
  function onHub(n, one, many) { return [n + " " + (n === 1 ? one : many) + " on the Hub now"]; }
  var SOURCES = [
    { id: "set-src-stocks",  label: "Stocks", widget: "markets", title: "Markets", pop: "markets", none: "No stocks set",
      read: function (x) { return Array.isArray(x.quotes) ? names(x.quotes, function (q) { return q && q.symbol; }) : null; } },
    { id: "set-src-coins",   label: "Coins", widget: "crypto", title: "Crypto", key: "coins", none: "No coins set",
      read: function (x, ws) {
        if (!Array.isArray(x.coins)) return null;
        return oldServer(ws) ? onHub(x.coins.length, "coin", "coins") : names(x.coins, coinName);
      } },
    { id: "set-src-feeds",   label: "News feeds", widget: "rss", title: "News Feed", key: "rss_feeds", none: "No feeds set",
      read: function (x) {
        if (Array.isArray(x.feeds)) return names(x.feeds, String);
        return Array.isArray(x.items) && !x.error ? onHub(x.items.length, "story", "stories") : null;
      } },
    { id: "set-src-clocks",  label: "World clocks", widget: "worldclock", title: "World Clock", key: "timezones", none: "No clocks set",
      read: function (x) { return Array.isArray(x.zones) ? names(x.zones, function (z) { return z && z.label; }) : null; } },
    { id: "set-src-links",   label: "Quick links", widget: "quicklinks", title: "Quick Links", pop: "quicklinks", none: "No links set",
      read: function (x) { return Array.isArray(x.links) ? names(x.links, function (l) { return l && l.label; }) : null; } },
    { id: "set-src-folders", label: "Folders", widget: "folders", title: "Folder Access", pop: "folders", none: "No folder shared",
      read: function (x) { return Array.isArray(x.dirs) ? names(x.dirs, function (p) { return String(p).replace(/^\/Users\/[^/]+(?=\/|$)/, "~"); }) : null; } },
    { id: "set-src-weather", label: "Weather city", widget: "weather", title: "Weather", pop: "weather", none: "No city set",
      read: function (x) { return x.city ? [String(x.city)] : (x.configured === false ? [] : null); } }
  ];
  var srcTried = false;                         // a hub read ended and there is no hub
  var srcFolders = null;                        // /api/access, when the widget is off the Hub

  // The hub is read by the page's own renderHub and refreshHub, and the second
  // hands a first load to the first without waiting for it. So the rows follow
  // the reads themselves, whoever asked: every one that ends repaints them, and
  // "could not load" is said only when no read is left and no hub came.
  var hubReads = 0;
  function watchHub(name) {
    var w = win(), prev = w[name];
    if (typeof prev !== "function") return;
    w[name] = function () {
      var p = prev.apply(this, arguments);
      hubReads++;
      var done = function () {
        hubReads--;
        if (w.lastHub && w.lastHub.widgets) srcTried = false; else if (!hubReads) srcTried = true;
        sourcesPaint();
      };
      Promise.resolve(p).then(done, function (e) { done(); throw e; });
      return p;
    };
  }

  // PURE: the hub's widgets (and the folder grants) -> {row id: sentence}
  function sourceTexts(widgets, folders) {
    var out = {};
    SOURCES.forEach(function (s) {
      var w = widgets ? widgets[s.widget] : null, x = w ? w.data : (s.widget === "folders" ? folders : null), v = null;
      if (!x && !widgets) { out[s.id] = srcTried ? "" : "Loading…"; return; }   // said once, above the rows
      if (!x && !w && s.widget !== "folders") { out[s.id] = "The " + s.title + " widget is not on your Hub"; return; }
      try { v = x && typeof x === "object" ? s.read(x, widgets) : null; } catch (e) { v = null; }
      if (x && x.error && v && !v.length) v = null;                // a failed fetch, not an empty list
      out[s.id] = v === null ? "Could not read" : !v.length ? s.none
        : v.slice(0, 8).join(", ") + (v.length > 8 ? " and " + (v.length - 8) + " more" : "");
    });
    return out;
  }

  function sourcesEnsure() {
    var d = doc(), panel = byId("sec-sources"), body = panel && panel.querySelector ? panel.querySelector(".set-body") : null;
    if (!d || !body || byId("set-sources")) return;
    var block = d.createElement("div");
    block.className = "set-block";
    block.id = "set-sources";
    block.innerHTML = '<div class="set-row" id="set-src-fail" hidden><div class="set-row-text" role="status"></div>' +
      '<button type="button" class="ghost" data-src-retry>Retry</button></div>' + SOURCES.map(function (s) {
      return '<div class="set-row" id="' + s.id + '"><div class="set-row-text"><div class="set-row-label">' + E(s.label) + "</div>" +
        '<div class="set-row-sub" data-src>Loading…</div>' +
        (s.key ? '<div class="set-row-sub">Edited in ~/.hermes/dashboard/settings.json, under ' + E(s.key) + "</div>" : "") + "</div>" +
        (s.pop ? '<button type="button" class="ghost" data-pop="' + s.pop + '" aria-label="Edit ' + E(s.label.toLowerCase()) + '">Edit</button>' : "") + "</div>";
    }).join("");
    body.insertBefore(block, body.querySelector("[data-legacy-slot]"));
    each(block.querySelectorAll("[data-pop]"), function (b) {
      b.addEventListener("click", function (ev) {
        if (ev && ev.stopPropagation) ev.stopPropagation();
        // a double click on Retry: its row goes, and an Edit moves under the second
        if (ev && ev.detail > 1) return;
        var w = win();
        if (typeof w.openPop !== "function") return;
        w.openPop(b.getAttribute("data-pop"));
        sourcesAfterPop();
      });
    });
    var rt = block.querySelector("[data-src-retry]");
    rt.addEventListener("click", function () {
      // aria-disabled, not disabled: a disabled button drops the focus
      if (rt.getAttribute("aria-disabled") === "true") return;
      rt.textContent = "Retrying…";
      sourcesShown();
    });
    sourcesPaint();
  }
  // values only: the rows stay, so a focused Edit keeps its focus
  function sourcesPaint() {
    var hub = win().lastHub, t = sourceTexts(hub && hub.widgets, srcFolders);
    var fail = byId("set-src-fail"), bad = srcTried && !(hub && hub.widgets);
    if (fail) {
      var say = fail.querySelector("[role=status]"), rt = fail.querySelector("[data-src-retry]"), had = !bad && doc().activeElement === rt;
      fail.hidden = !bad;
      if ((say.textContent !== "") !== bad) say.textContent = bad ? "Could not load the sources" : "";
      if (hubReads) rt.setAttribute("aria-disabled", "true");
      else { rt.removeAttribute("aria-disabled"); rt.textContent = "Retry"; }
      if (had) focusOn(fail.parentNode.querySelector("[data-pop]"));   // Retry goes: on to the first Edit
    }
    SOURCES.forEach(function (s) {
      var row = byId(s.id), v = row && row.querySelector("[data-src]");
      if (v && v.textContent !== t[s.id]) v.textContent = t[s.id];
    });
  }
  function sourcesShown() {
    sourcesEnsure();
    var w = win(), hub = w.lastHub, f = w.fetch;
    if (!(hub && hub.widgets) && !hubReads && typeof w.refreshHub === "function") w.refreshHub();
    if (!(hub && hub.widgets && hub.widgets.folders) && typeof f === "function") {
      f("/api/access", { cache: "no-store" }).then(function (r) { return r && r.ok !== false ? r.json() : null; })
        .then(null, function () { return null; })
        .then(function (j) { srcFolders = (j && Array.isArray(j.dirs)) ? j : { error: 1 }; sourcesPaint(); });
    }
    sourcesPaint();
  }
  // the pop-out may have changed the value: read the hub once when it closes
  function sourcesAfterPop() {
    var w = win(), pop = byId("wpop");
    if (!pop || typeof w.MutationObserver !== "function") return;
    var mo = new w.MutationObserver(function () {
      if (!pop.hidden) return;
      mo.disconnect();
      var p = null;
      try { p = typeof w.refreshHub === "function" ? w.refreshHub() : null; } catch (e) {}
      Promise.resolve(p).then(sourcesShown, sourcesShown);
    });
    mo.observe(pop, { attributes: true, attributeFilter: ["hidden"] });
  }

  // here and not in install(): the page's first read starts at DOMContentLoaded
  watchHub("renderHub"); watchHub("refreshHub");

  function install() {
    var w = win();
    // wrap the whole mindExtras chain — our relocate runs AFTER every module.
    var prev = w.mindExtras;
    w.mindExtras = async function () {
      // a switch that could not be read is read again each time Settings opens
      if (escRead === "failed") escReload();
      if (typeof prev === "function") { try { await prev(); } catch (e) {} }
      chainDone = true;
      try { runRelocate(); } catch (e) {}
      // mindExtras runs once per opening of Settings (loadCapabilities): a new
      // showing of the Overview reads its facts again
      try { if (Date.now() - glance.at > 2000) glanceMaybe(); } catch (e) {}
      escModeRead();
    };

    // safety net for async late mounts
    var host = byId("view-mind");
    if (host && typeof w.MutationObserver === "function") {
      try {
        observer = new w.MutationObserver(function () { scheduleRelocate(); });
        observeAll(host);
      } catch (e) { observer = null; }
    }

    // events
    try {
      if (w.addEventListener) {
        w.addEventListener("hashchange", applyHash);
        w.addEventListener("keydown", onGlobalKey, true);
      }
    } catch (e) {}

    // relocation + hash entry (the shell itself is already built, below)
    try { if (host) { ensureShell(host); runRelocate(); } } catch (e) {}
    // Claude-escalation row: render whatever state index.html already has, then
    // stay live on the broadcast (which also fires after its own first fetch).
    try {
      escEnsureRow();
      if (w.addEventListener) w.addEventListener("hermes:claude-escalation", function () {
        try { if (escState() === null) escClassify(); else escRead = "ok"; escEnsureRow(); escModeRead(); } catch (e) {}
      });
      if (typeof w.loadClaudeEscalation === "function") w.loadClaudeEscalation();
    } catch (e) {}
    try { applyHash(); } catch (e) {}
    // set the initial indicator/active state
    try {
      markItems();
      moveIndicator(activeItem(), false);
    } catch (e) {}

    // keep the kill switch honest while Settings is on screen
    try {
      if (w.setInterval) w.setInterval(function () {
        try {
          var vis = (doc() && doc().visibilityState) ? doc().visibilityState === "visible" : true;
          if (vis && settingsActive() && !killBusy) refreshKill();
        } catch (e) {}
      }, 15000);
    } catch (e) {}
    // ...and the moment the model row's bead changes
    try {
      var pd = byId("p-model"), MO = w.MutationObserver;
      if (pd && typeof MO === "function") {
        new MO(function () {
          try {
            if (killBusy) return;
            // paused or resumed from the model menu: read it, or the row would
            // offer the opposite action until the next poll
            if (killSeen && (modelState() === "paused") !== killPaused && settingsActive()) refreshKill();
          } catch (e) {}
        })
          .observe(pd, { attributes: true, attributeFilter: ["class"] });
      }
    } catch (e) {}
  }

  // ==========================================================================
  // A setting on one line (.set-one): the markup and the keyboard its cards
  // share. The state, the save and the words are each card's own.
  //   row({name, sub, act, seg, fold, open})      sub, act and seg are markup
  //   seg({name, items: [[value, text, spoken]], value, off})
  //   wire(card, {pick: function (value), more: function (open)})
  //              no `more`: the card has several folds and opens them itself
  //   once       a keydown handler: a key that is held presses once
  //   left(sec, fn)  fn runs each time the page `sec` goes off the screen
  // ==========================================================================
  function oneRow(o) {
    return '<div class="set-one"><div class="set-row-text"><h2 class="set-row-label">' + E(o.name) + "</h2>" + (o.sub || "") + "</div>" +
      (o.act || "") + (o.seg || "") +
      (o.fold ? '<button type="button" class="set-chev" data-act="more" aria-label="' + E("More about " + o.name) +
        '" aria-controls="' + E(o.fold) + '" aria-expanded="' + (o.open ? "true" : "false") +
        '"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 6l6 6-6 6"/></svg></button>' : "") + "</div>";
  }
  // One tab stop, on the chosen option (the first one while none is chosen).
  function oneSeg(o) {
    var on = o.items.map(function (i) { return String(i[0]) === String(o.value); }).indexOf(true);
    return '<div class="set-seg" role="radiogroup" aria-label="' + E(o.name) + '"' + (o.off ? ' aria-disabled="true"' : "") + ">" +
      o.items.map(function (i, n) {
        return '<button type="button" role="radio" data-seg="' + E(i[0]) + '" aria-checked="' + (n === on ? "true" : "false") +
          '" tabindex="' + (n === Math.max(on, 0) ? "0" : "-1") + '"' + (i[2] ? ' aria-label="' + E(i[2]) + '"' : "") +
          (o.off ? ' aria-disabled="true"' : "") + ">" + E(i[1]) + "</button>";
      }).join("") + "</div>";
  }
  // a key that is held presses once
  function oncePerPress(ev) {
    if (ev.repeat && (ev.key === "Enter" || ev.key === " ")) ev.preventDefault();
  }
  function oneWire(card, o) {
    each(card.querySelectorAll(".set-seg"), function (g) {
      var bs = Array.prototype.slice.call(g.querySelectorAll('[role="radio"]'));
      function stop(to) { bs.forEach(function (b) { b.setAttribute("tabindex", b === to ? "0" : "-1"); }); }
      // arrows, Home and End move the focus and nothing else: a pick saves
      g.addEventListener("keydown", function (ev) {
        var i = bs.indexOf(ev.target), k = ev.key;
        if (i < 0 || ev.metaKey || ev.ctrlKey || ev.altKey) return;
        oncePerPress(ev);
        var to = k === "ArrowRight" || k === "ArrowDown" ? Math.min(bs.length - 1, i + 1)
               : k === "ArrowLeft" || k === "ArrowUp" ? Math.max(0, i - 1)
               : k === "Home" ? 0 : k === "End" ? bs.length - 1 : -1;
        if (to < 0) return;
        ev.preventDefault();
        stop(bs[to]);
        bs[to].focus({ focusVisible: true });   // WebKit draws no ring for a script's focus after a mouse press
      });
      // left without a pick: Tab comes back to the chosen option
      g.addEventListener("focusout", function (ev) {
        if (g.contains(ev.relatedTarget)) return;
        stop(bs.filter(function (b) { return b.getAttribute("aria-checked") === "true"; })[0] || bs[0]);
      });
      bs.forEach(function (b) {
        b.addEventListener("click", function () {
          try { b.focus({ preventScroll: true }); } catch (e) {}   // WebKit does not focus a clicked button
          if (b.getAttribute("aria-disabled") !== "true" && b.getAttribute("aria-checked") !== "true") o.pick(b.getAttribute("data-seg"));
        });
      });
    });
    var chev = card.querySelector(".set-chev"), fold = card.querySelector(".set-fold");
    if (!chev || !fold || !o.more) return;
    chev.addEventListener("keydown", oncePerPress);
    // no repaint: what is being typed in the fold stays as it is
    chev.addEventListener("click", function () {
      var open = fold.hidden;
      fold.hidden = !open;
      chev.setAttribute("aria-expanded", open ? "true" : "false");
      o.more(open);
    });
  }
  function oneLeft(sec, fn) {
    var MO = win().MutationObserver;
    each([byId(sec), byId("view-mind")], function (n) {
      if (n && MO) new MO(function () { if (n.hidden) fn(); }).observe(n, { attributes: true, attributeFilter: ["hidden"] });
    });
  }

  // ==========================================================================
  // Public surface (also lets the headless harness drive it).
  // ==========================================================================
  var W = win();
  W.settingsShow = settingsShow;
  W.settingsRelocate = function () { try { runRelocate(); } catch (e) {} };
  W.settingsEnsureShell = function () { var h = byId("view-mind"); if (h) ensureShell(h); };
  W.SETTINGS_CARD_MAP = CARD_MAP;
  W.SETTINGS_PANELS = PANELS;
  W.settingsGlanceRows = glanceRows;
  W.settingsSourceTexts = sourceTexts;
  W.hermesSetOne = { row: oneRow, seg: oneSeg, wire: oneWire, left: oneLeft, once: oncePerPress };

  // boot ---------------------------------------------------------------------
  // The list and the panels are built as this script runs, not at
  // DOMContentLoaded: opened on Settings, or on a link into it, the page is
  // never drawn with an empty sidebar slot or the wrong section.
  try {
    var linked = /^#settings\/([a-z0-9_-]+)/.exec((W.location && W.location.hash) || "");
    if (linked && PANEL_BY_SHORT[linked[1]]) curSec = PANEL_BY_SHORT[linked[1]].id;
    W.settingsEnsureShell();
  } catch (e) {}
  try {
    if (typeof document !== "undefined" && document.readyState === "loading" && document.addEventListener) {
      document.addEventListener("DOMContentLoaded", install, { once: true });
    } else {
      install();
    }
  } catch (e) { try { install(); } catch (e2) {} }
})();
