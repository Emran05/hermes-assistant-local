// aux_appleapps.js — the "Apple apps" card for Settings › Connections.
//
// Two switches, both OFF by default: Reminders and Notes automation. Turning
// one OFF (the default) means the dashboard never shells out to
// `osascript -e 'tell application "Reminders"/"Notes" ...'` — that call
// LAUNCHES the app and leaves it open, which is exactly what the owner asked
// to stop. Google Calendar (the Google card higher up, aux_google.js) is
// used for calendar/"today" context instead. Turning a switch back on is a
// real trade the card says out loud: the app will open on the next refresh.
//
// PLACEMENT. Same constraint aux_promptbudget.js documents: a module cannot
// register a new Settings panel (aux_settings_shell.js builds its rail once
// from a captured PANELS array). This is therefore a CARD, mounted DIRECTLY
// into #sec-connections (Connections — Accounts and data access), right
// alongside Google/Messages. Never falls back to #view-mind.
//
// Design laws (CLAUDE.md): zero emoji, esc() on every interpolation,
// explicit transition-property, >=40px targets, colours only through the
// tokens all four palette blocks re-declare, every global helper
// typeof-guarded so this file can be eval'd in a headless harness.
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

  var CARD_ID = "mind-extra-appleapps";
  var PANEL_ID = "sec-connections";
  var SEL = "#" + CARD_ID;

  var S = {
    data: null,        // {reminders, notes} last known-good from the server
    loaded: false,
    busy: {},          // {reminders:true} while a toggle POST is in flight
    failed: false,     // the last read did not answer: say so, offer Retry
    err: "",           // why a save was refused...
    errKey: ""         // ...and the switch it belongs to
  };

  var GLY =
    '<svg class="aaic" viewBox="0 0 24 24" width="16" height="16" aria-hidden="true">' +
    '<rect x="3" y="3" width="18" height="18" rx="4.5" fill="none" ' +
    'stroke="currentColor" stroke-width="1.5"/>' +
    '<path d="M9 12.5l2 2 4-4.5" fill="none" stroke="currentColor" ' +
    'stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/></svg>';

  function CSS() {
    return "<style>" +
      SEL + " .aaic{flex:0 0 auto;color:var(--muted)}" +
      SEL + " .aalede{margin:0 0 16px;font-size:13px;line-height:20px;" +
        "color:var(--muted);text-wrap:pretty;max-width:64ch}" +
      SEL + " ul.aarows{list-style:none;margin:0;padding:0}" +
      SEL + " ul.aarows li{border-top:1px solid var(--hairline)}" +
      SEL + " ul.aarows label{display:grid;" +
        "grid-template-columns:minmax(0,1fr) auto;gap:0 12px;" +
        "align-items:center;padding:8px 0;min-height:52px;" +
        "box-sizing:border-box;cursor:pointer}" +
      SEL + " .aaname{grid-column:1;grid-row:1;font-size:13px;line-height:20px;color:var(--ink);font-weight:500}" +
      SEL + " .aadet{grid-column:1;grid-row:2;font-size:12px;color:var(--muted);" +
        "line-height:16px;text-wrap:pretty;margin-top:0}" +
      // the switch: the same geometry and colours as index.html's
      // .wt-tog / .pf-tog (38x22, 18px knob, neutral off track with a
      // contrasting knob, --iris on with an --iris-ink knob)
      SEL + " .aasw{position:relative;flex:0 0 auto;width:38px;height:22px;grid-column:2;" +
        "border-radius:99px;background:color-mix(in srgb,var(--ink) 20%,transparent);cursor:pointer;" +
        "transition-property:background-color;transition-duration:150ms;" +
        "transition-timing-function:ease-out;grid-row:1 / span 2}" +
      SEL + " .aasw.on{background:var(--iris)}" +
      SEL + " .aasw i{position:absolute;top:2px;left:2px;width:18px;" +
        "height:18px;border-radius:50%;background:var(--iris-ink);" +
        "box-shadow:0 1px 3px -1px var(--cast);" +
        "transition-property:transform;transition-duration:150ms;" +
        "transition-timing-function:ease-out}" +
      SEL + " .aasw:not(.on) i{background:color-mix(in srgb,var(--ink) 72%,var(--glass))}" +
      ':root[data-theme="light"] ' + SEL + " .aasw:not(.on) i{background:var(--glass)}" +
      '@media (prefers-color-scheme:light){:root:not([data-theme="dark"]) ' + SEL +
        " .aasw:not(.on) i{background:var(--glass)}}" +
      SEL + " .aasw.on i{transform:translateX(16px)}" +
      // Retry: 32px to the eye, 40px to the pointer
      SEL + " button.ghost{position:relative}" +
      SEL + " button.ghost::after{content:'';position:absolute;inset:-5px 0}" +
      SEL + " .aawarn{margin:12px 0 0;font-size:12px;line-height:16px;" +
        "color:var(--warn-ink);max-width:72ch}" +
      SEL + " .aaerr{margin:0 0 8px;font-size:12px;line-height:16px;" +
        "color:var(--bad-ink)}" +
      SEL + " .aaload{display:flex;align-items:center;flex-wrap:wrap;gap:4px 8px;margin:0;" +
        "font-size:13px;line-height:20px;color:var(--muted)}" +
      "</style>";
  }

  var ROWS = [
    { key: "reminders", name: "Reminders",
      detail: "Widget, pop-out and the Needs-you inbox read Apple Reminders "
              + "via a script that opens the Reminders app." },
    { key: "notes", name: "Notes",
      detail: "The Scratchpad pop-out's “Recent Apple Notes” list "
              + "reads Apple Notes via a script that opens the Notes app." }
  ];

  // a real switch (C94): named after its app, a Tab stop, Enter/Space in
  // wire(); aria-disabled while its POST is in flight
  function switchHTML(key, on, busy, name) {
    return '<span class="aasw' + (on ? " on" : "") + (busy ? " busy" : "") +
      '" data-k="' + E(key) + '" role="switch" tabindex="0" aria-label="' +
      E((name || key) + " automation") + '" aria-checked="' +
      (on ? "true" : "false") + '"' + (busy ? ' aria-disabled="true"' : "") +
      '><i></i></span>';
  }

  function cardHTML(state) {
    state = state || {};
    var d = state.data;
    var anyOn = !!(d && (d.reminders || d.notes));
    var rows = ROWS.map(function (r) {
      var on = !!(d && d[r.key]);
      var busy = !!(state.busy && state.busy[r.key]);
      return "<li><label>" +
        '<span class="aaname">' + E(r.name) + "</span>" +
        switchHTML(r.key, on, busy, r.name) +
        '<span class="aadet">' + E(r.detail) + "</span>" +
        "</label>" +
        (state.err && state.errKey === r.key
          ? '<p class="aaerr" role="alert">' + E(state.err) + "</p>" : "") + "</li>";
    }).join("");
    return CSS() +
      "<h2>" + GLY + "Apple apps</h2>" +
      '<div class="body">' +
      '<p class="aalede">Off by default. Each of these reads its app through ' +
      "a script that macOS treats as opening it — the app launches and stays " +
      "open, even for a background widget refresh. Google Calendar (above) " +
      "covers calendar/task context without that, so both start off.</p>" +
      (d ? '<ul class="aarows">' + rows + "</ul>"
         : state.failed
         ? '<p class="aaload" role="status">Could not load the Apple apps settings' +
           '<button type="button" class="ghost" data-aa-retry>Retry</button></p>'
         : '<p class="aaload">Loading…</p>') +
      (anyOn
        ? '<p class="aawarn">The app for anything switched on here will open ' +
          "the next time its widget or pop-out refreshes."
        : "") +
      "</div>";
  }

  // ---- data ------------------------------------------------------------
  async function jget(url) {
    try { var r = await fetch(url); return await r.json(); }
    catch (e) { return null; }
  }
  async function jpost(url, body) {
    try {
      var r = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body || {})
      });
      return await r.json();
    } catch (e) { return null; }
  }

  async function load() {
    var j = await jget("/api/apple_apps");
    if (!j || j.ok === false) {
      S.failed = true;       // not "loaded": the next mount reads again
      return;
    }
    S.data = { reminders: !!j.reminders, notes: !!j.notes };
    S.failed = false;
    S.err = S.errKey = "";
    S.loaded = true;
  }

  async function flip(key) {
    if (!S.data || S.busy[key]) return;
    var want = !S.data[key];
    S.busy[key] = true;
    S.err = S.errKey = "";
    paint();
    var j = await jpost("/api/apple_apps", (function () {
      var b = {}; b[key] = want; return b;
    })());
    delete S.busy[key];
    if (!j || j.ok === false) {
      var why = j ? plain(j.error) : "";
      // the server's words for an error inside it: no reason to give the owner
      if (why === "not available") why = "the dashboard hit an error.";
      S.err = !j ? "The dashboard did not answer" : "Not saved" + (why ? ": " + why : "");
      S.errKey = key;
      paint();
      return;
    }
    S.data = { reminders: !!j.reminders, notes: !!j.notes };
    paint();
    try {
      if (typeof W.toast === "function") {
        W.toast((key === "reminders" ? "Reminders" : "Notes") +
                (want ? " automation on" : " automation off"));
      }
    } catch (e) {}
  }

  // ---- mount -------------------------------------------------------------
  function wire(card) {
    if (!card || !card.querySelectorAll) return;
    var rt = card.querySelector("[data-aa-retry]");
    if (rt) rt.onclick = function () {
      // the pressed button is redrawn
      mount().then(function () { refocus(card, "[data-aa-retry]"); });
    };
    Array.prototype.slice.call(card.querySelectorAll(".aasw"))
      .forEach(function (el) {
        el.onclick = function () {
          if (el.classList.contains("busy")) return;
          flip(el.getAttribute("data-k"));
        };
        el.onkeydown = function (e) {
          if (e.key !== "Enter" && e.key !== " " && e.key !== "Spacebar") return;
          e.preventDefault();
          if (e.repeat) return;               // a held key flips once, not once per save
          el.onclick();
        };
      });
  }

  var relocatedOnce = false;

  // Before the shell's empty [data-legacy-slot] marker (aux_update.js does
  // the same): a card placed after that empty div gets the flex gap twice
  function putIn(h, el) {
    var anchor = null;
    try { anchor = h.querySelector ? h.querySelector("[data-legacy-slot]") : null; } catch (e) { anchor = null; }
    if (anchor && anchor.parentNode === h) h.insertBefore(el, anchor);
    else h.appendChild(el);
  }

  function paint() {
    var d = D(); if (!d) return;
    var panel = d.getElementById(PANEL_ID);
    if (!panel) return;
    var body = panel.querySelector(".set-body") || panel;
    var el = d.getElementById(CARD_ID);
    if (!el) {
      el = d.createElement("section");
      el.id = CARD_ID;
      el.className = "card glass set-legacy";
      putIn(body, el);
    } else if (el.parentNode !== body) {
      try { putIn(body, el); } catch (e) {}
    }
    // paint() rebuilds the card, so a switch flipped from the keyboard would
    // lose focus to <body> on its own busy/settled repaint — find it again
    var fk = null;
    try {
      var a = d.activeElement;
      if (a && el.contains(a) && a.getAttribute) fk = a.getAttribute("data-k");
    } catch (e) {}
    try { el.innerHTML = cardHTML(S); } catch (e) { return; }
    wire(el);
    if (fk) {
      Array.prototype.slice.call(el.querySelectorAll(".aasw")).forEach(function (sw) {
        if (sw.getAttribute("data-k") === fk) { try { sw.focus({ preventScroll: true }); } catch (e) {} }
      });
    }
    if (!relocatedOnce) {
      relocatedOnce = true;
      try { if (typeof W.settingsRelocate === "function") W.settingsRelocate(); } catch (e) {}
    }
  }

  var loading = false;

  async function mount() {
    var d = D();
    if (!d || !d.getElementById(PANEL_ID)) return;
    if (!S.loaded && !loading) {
      loading = true;
      S.failed = false;
      paint();
      try { await load(); }
      catch (e) { S.failed = true; }
      loading = false;
    }
    paint();
  }

  var prev = W.mindExtras;
  W.mindExtras = async function () {
    if (typeof prev === "function") { try { await prev(); } catch (e) {} }
    try { await mount(); } catch (e) {}
  };

  // headless-harness surface
  W.hermesAppleApps = {
    cardHTML: cardHTML, CSS: CSS, mount: mount, paint: paint, flip: flip,
    state: S, refresh: async function () { S.loaded = false; await mount(); }
  };
})();
