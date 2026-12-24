// aux_shortcuts.js — Shortcuts action-bus card (P3.1).
//
// Auto-served at /aux_shortcuts.js.  Loaded AFTER /expand.js so it chains the
// Mind-extras entry point (window.mindExtras) — no index.html surgery beyond
// the one <script> tag.  Renders one card (#mind-extra-shortcuts) into
// #view-mind: every installed macOS Shortcut with an expose toggle + risk
// chip, pending agent-requested approvals (Approve / Deny), a per-shortcut
// Run button that flows through the SAME gated endpoint the agent uses
// (needs_approval -> confirm() -> single-use ticket), and the recent runs
// from the flight recorder.
//
// Reuses index.html globals esc(), animate() (Motion One), revealStagger(),
// REDUCE — all typeof-guarded so a headless node harness never throws.
// Zero emoji, bespoke SVG only, 12-hour time — per CLAUDE.md design laws.

(function () {
  "use strict";

  // ---- self-hook: chain onto the existing Mind-extras entry point ----------
  var prev = window.mindExtras;
  window.mindExtras = async function () {
    if (typeof prev === "function") { try { await prev(); } catch (e) {} }
    try { await shortcutsPanel(); } catch (e) {}
  };

  // ---- tiny helpers ---------------------------------------------------------
  function E(s) { return (typeof esc === "function") ? esc(s) : String(s == null ? "" : s); }
  function doc() { return (typeof document !== "undefined") ? document : null; }
  var CARD = "mind-extra-shortcuts";
  // an exception's name is not a reason: the same three plain ones every card
  // uses; a sentence from the server passes through, without a system error's
  // number and text ("could not save config: [Errno 13] …") or a file's path
  var PATH = "(?:'[~/][^'\\n]*'|\"[~/][^\"\\n]*\"|(?:file://|~)?(?:/[^\\s/'\":;,()]+){2,}/?)";
  function plain(t) {
    t = String(t == null ? "" : t).trim();
    if (/^internal: /.test(t)) return "not available";
    if (/\[Errno -?\d+\]/.test(t)) t = t.replace(/[\s:(—]*(?:\w*(?:Error|Exception):\s*)?\[Errno[^]*$/, "") || "not available";
    t = t.replace(/\(([^)]*)$/, "($1)");               // cut inside a bracket
    t = t.replace(new RegExp("(?::| (?:at|in|to|from))\\s*" + PATH + "\\s*$"), "").replace(new RegExp("(^|[\\s:(])(?:(?:the )?file )?" + PATH, "gi"), "$1a file");
    var m = /(?:^|: |— )(?:\w+\.)*([A-Z]\w+(?:Error|Exception|Timeout|Expired))\b/.exec(t);
    if (!m) return t;
    return /Timeout|Expired/.test(m[1]) ? "timed out"
      : /^(?:URL|Connection)/.test(m[1]) ? "no connection" : "not available";
  }
  // After a redraw the keyboard goes back to the control it was on, else to the
  // card's heading: never to the page body, never away from a place the owner
  // has moved to since, and the page does not scroll.
  function refocus(card, sel) {
    var d = doc(), a = d && d.activeElement;
    if (!card || !card.querySelector) return;
    var h = card.querySelector("h2"), t = sel ? card.querySelector(sel) : null;
    if (a && a !== d.body && a !== d.documentElement && a !== h) return;
    if (t && !t.disabled) t.focus({ preventScroll: true });
    if (!h || (t && d.activeElement === t)) return;
    h.setAttribute("tabindex", "-1");
    h.focus({ preventScroll: true });
  }
  // the control inside the card that has the keyboard, as a selector that finds
  // it again after a redraw; "" while the focus is somewhere else. A request is
  // named by its ticket, so the focus never lands on another one's Approve.
  function quoted(v) { return '"' + String(v == null ? "" : v).replace(/["\\]/g, "\\$&") + '"'; }
  function focusKey(card) {
    var d = doc(), a = d && d.activeElement;
    if (!a || !card || a === card || !card.contains || !card.contains(a)) return "";
    if (a.id) return "#" + a.id;
    var cl = ["sb-tog", "sb-run", "sb-ok", "sb-no"].filter(function (c) { return a.classList.contains(c); })[0];
    var row = cl && a.closest(".sb-row"), ask = cl && a.closest(".sb-pend");
    if (row) return ".sb-row[data-id=" + quoted(row.getAttribute("data-id")) + "] ." + cl;
    if (ask) return ".sb-pend[data-ticket=" + quoted(ask.getAttribute("data-ticket")) + "] ." + cl;
    return "h2[tabindex]";
  }
  var held = "";        // the control the owner was on, until a redraw has it back
  // before a button is switched off for its own request (that drops its focus)
  function hold() { held = focusKey(doc().getElementById(CARD)) || held; }
  function giveBack(card) {
    if (!held) return;
    var sel = held;
    held = "";
    refocus(card, sel);
  }
  function each(list, cb) {
    if (!list) return;
    try { Array.prototype.slice.call(list).forEach(cb); } catch (e) {}
  }
  // "4:10 PM" today, "Dec 21, 4:10 PM" any other day
  var MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  function t12(ts) {
    var n = Number(ts);
    if (!isFinite(n) || n <= 0) return "";
    var d = new Date(n * 1000), h = d.getHours(), m = d.getMinutes();
    var ap = h >= 12 ? "PM" : "AM";
    h = h % 12; if (h === 0) h = 12;
    var t = h + ":" + (m < 10 ? "0" + m : m) + " " + ap, now = new Date();
    if (d.toDateString() === now.toDateString()) return t;
    return MON[d.getMonth()] + " " + d.getDate() +
      (d.getFullYear() !== now.getFullYear() ? ", " + d.getFullYear() : "") + ", " + t;
  }
  async function postJSON(url, body) {
    var r = await fetch(url, {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    try { return await r.json(); } catch (e) { return { ok: false, error: NO_ANSWER }; }
  }

  // risk chips: ONE scale by name, shared with the Trust panel — Critical
  // = --bad, High = --warn, Medium / Low / Unknown a neutral tag.
  var RISK_ACC = { critical: "var(--bad)", high: "var(--warn)", med: "var(--muted)", unknown: "var(--muted)", low: "var(--muted)" };
  var RISK_TXT = { critical: "Critical", high: "High", med: "Medium", unknown: "Unknown", low: "Low" };

  var BOLT_SVG = '<svg class="ic sb-bolt" viewBox="0 0 24 24" aria-hidden="true">' +
    '<path d="M13 2 5 13.4h4.6L8.4 22 19 10.2h-5.2z" ' +
    'fill="none" stroke="currentColor" ' +
    'stroke-width="1.5" stroke-linejoin="round"/></svg>';
  var PLAY_SVG = '<svg viewBox="0 0 24 24" width="12" height="12" aria-hidden="true">' +
    '<path d="M7 4.8v14.4L19.2 12z" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round"/></svg>';

  var STATUS_BADGE = {
    // the receipt of a request, never updated: one that still waits has its own
    // line with Approve and Deny at the top of the card
    done: ["Ran", "--muted"], pending: ["Requested", "--muted"], denied: ["Denied", "--bad"],
    blocked: ["Blocked", "--bad"], expired: ["Expired", "--warn"], error: ["Error", "--bad"],
  };

  // ---- one-time CSS ----------------------------------------------------------
  function injectCss() {
    var d = doc(); if (!d || d.getElementById("shortcuts-css")) return;
    var s = d.createElement("style");
    s.id = "shortcuts-css";
    s.textContent = [
      "#mind-extra-shortcuts .sb-bolt{color:var(--muted)}",
      // 32px to the eye, 40px to the pointer (the border is outside the inset)
      "#mind-extra-shortcuts button{position:relative}#mind-extra-shortcuts button::after{content:\"\";position:absolute;inset:-5px 0}",
      ".sb-hint{font-size:12px;line-height:16px;color:var(--muted);margin:0 0 12px;max-width:72ch}",
      ".sb-pend{display:flex;align-items:center;gap:12px;padding:8px 12px;border-radius:var(--radius-sm);margin:0 0 12px;",
      "background:color-mix(in srgb,var(--warn) 12%,transparent)}",
      ".sb-pend .sb-ptxt{flex:1;font-size:13px;line-height:20px;color:var(--ink)}",
      ".sb-pend .sb-ptxt b{font-weight:500;color:var(--warn-ink)}",
      ".sb-row{display:flex;align-items:center;gap:12px;min-height:64px;box-sizing:border-box;padding:8px 0;border-bottom:1px solid var(--hairline)}",
      // names share one left edge; the risk tag sits after the text
      ".sb-row>*{order:2}.sb-row>.sb-main{order:0}.sb-row>.sb-chip{order:1}",
      ".sb-row:last-child{border-bottom:none}",
      ".sb-row:not(:has(.sb-run))>.sb-chip{margin-right:84px}",
      // the system tag: neutral --chip + --muted; High a warning tag,
      // Critical a --bad one (the one risk scale, by name)
      ".sb-chip{flex:0 0 auto;font-size:12px;font-weight:500;line-height:16px;box-sizing:border-box;min-height:20px;padding:2px 8px;border-radius:var(--radius-xs);",
      "color:var(--muted);background:var(--chip)}",
      ".sb-chip[style*=\"--rc:var(--warn)\"]{color:var(--warn-ink);background:color-mix(in srgb,var(--warn) 12%,transparent)}",
      ".sb-chip[style*=\"--rc:var(--bad)\"]{color:var(--bad-ink);background:color-mix(in srgb,var(--bad) 12%,transparent)}",
      ".sb-main{flex:1;min-width:0}",
      ".sb-name{font-size:13px;line-height:20px;font-weight:500;color:var(--ink);overflow-wrap:anywhere}",
      ".sb-desc{font-size:12px;line-height:16px;color:var(--muted);margin-top:0}",   // wraps when narrow: it can carry "tier: always ask", which must never be cut off
      ".sb-last{font-size:12px;line-height:16px;color:var(--faint);margin-top:0;font-variant-numeric:tabular-nums}",
      // Run takes a fixed 72px slot, and a row without Run keeps that slot
      // empty, so every risk tag shares one right edge down the list
      ".sb-run{flex:0 0 72px;width:72px;box-sizing:border-box;justify-content:center;display:inline-flex;align-items:center;gap:4px;font-size:13px;line-height:20px;font-weight:500;min-height:32px;padding:4px 12px;",
      "border-radius:var(--radius-sm);border:1px solid var(--field-edge);background:var(--field);color:var(--ink);cursor:pointer;",
      "transition-property:background-color;transition-duration:.15s}",
      ".sb-run:hover{background:var(--chip)}",
      // the system switch: the same geometry and colours as index.html's
      // .wt-tog / .pf-tog (38x22 track, 18px knob, neutral off track with a
      // contrasting knob, --iris on with an --iris-ink knob)
      ".sb-tog{position:relative;flex:0 0 auto;width:38px;height:22px;border-radius:99px;cursor:pointer;box-sizing:border-box;",
      "background:color-mix(in srgb,var(--ink) 20%,transparent);transition-property:background-color;transition-duration:150ms;",
      "transition-timing-function:ease-out}",
      ".sb-tog::after{content:\"\";position:absolute;inset:-9px -2px}",
      ".sb-tog .sb-knob{position:absolute;top:2px;left:2px;width:18px;height:18px;border-radius:50%;",
      "background:var(--iris-ink);box-shadow:0 1px 3px -1px var(--cast);transition-property:transform;transition-duration:150ms;",
      "transition-timing-function:ease-out}",
      ".sb-tog:not(.on) .sb-knob{background:color-mix(in srgb,var(--ink) 72%,var(--glass))}",
      ":root[data-theme=\"light\"] .sb-tog:not(.on) .sb-knob{background:var(--glass)}",
      "@media (prefers-color-scheme:light){:root:not([data-theme=\"dark\"]) .sb-tog:not(.on) .sb-knob{background:var(--glass)}}",
      ".sb-tog.on{background:var(--iris)}",
      ".sb-tog.on .sb-knob{transform:translateX(16px)}",
      ".sb-tog:focus-visible{outline:2px solid var(--iris);outline-offset:2px}",
      ".sb-status{font-size:12px;line-height:16px;margin:4px 0;color:var(--muted);white-space:pre-wrap;word-break:break-word;max-width:72ch}",
      ".sb-status.err{color:var(--bad-ink)}",
      // what came of an agent request you answered, where its row was
      ".sb-answer{margin:0 0 12px;font-size:13px;line-height:20px;color:var(--ink);white-space:pre-wrap;overflow-wrap:anywhere;max-width:72ch}",
      ".sb-answer.err{color:var(--bad-ink)}",
      ".sb-answer:empty{display:none}",
      ".sb-sub{font-size:13px;line-height:20px;font-weight:500;color:var(--ink);margin:24px 0 8px;padding:0}",
      ".sb-drow{display:flex;align-items:center;gap:12px;min-height:36px;box-sizing:border-box;padding:8px 0;font-size:12px;line-height:16px;",
      "border-bottom:1px solid var(--hairline)}",
      ".sb-drow:last-child{border-bottom:none}",
      // the date starts at the card's text edge, in a track as wide as the
      // longest one in the list (--tw characters of the mono face); what is
      // left goes to the text, which wraps and is never cut
      ".sb-drow{align-items:baseline}",
      ".sb-drow .sb-badge{min-width:80px;box-sizing:border-box;text-align:center}",
      ".sb-dtime{flex:0 0 auto;color:var(--faint);font-family:var(--mono);font-size:12px;font-variant-numeric:tabular-nums;width:calc(var(--tw)*1ch);white-space:nowrap}",
      ".sb-badge{flex:0 0 auto;font-size:12px;font-weight:500;line-height:16px;box-sizing:border-box;min-height:20px;",
      "padding:2px 8px;border-radius:var(--radius-xs);color:var(--muted);background:var(--chip)}",
      ".sb-badge[style*=\"--bd:var(--warn)\"]{color:var(--warn-ink);background:color-mix(in srgb,var(--warn) 12%,transparent)}",
      ".sb-badge[style*=\"--bd:var(--bad)\"]{color:var(--bad-ink);background:color-mix(in srgb,var(--bad) 12%,transparent)}",
      ".sb-dname{flex:0 1 auto;color:var(--ink);max-width:34%;overflow-wrap:anywhere}",
      ".sb-dsum{flex:1;min-width:0;color:var(--muted);overflow-wrap:anywhere}",
      ".sb-empty{font-size:12px;line-height:16px;color:var(--muted);padding:8px 0}",
      ".sb-skel{height:44px;border-radius:var(--radius-sm);margin:8px 0;",
      "background:linear-gradient(90deg,var(--glass-2),var(--glass),var(--glass-2));",
      "background-size:200% 100%;animation:sbsh 1.3s linear infinite}",
      "@keyframes sbsh{0%{background-position:200% 0}100%{background-position:-200% 0}}",
      "@media (prefers-reduced-motion:reduce){.sb-skel{animation:none}.sb-tog .sb-knob{transition:none}}",
    ].join("\n");
    (d.head || d.body || d.documentElement).appendChild(s);
  }

  // ---- card mount ------------------------------------------------------------
  // redraws the one instance; `loading` = a placeholder
  function mount(grid, bodyHtml, tinyText, loading) {
    var d = doc(); if (!d) return null;
    // the same node on every redraw: taking it out moved the page, and the
    // shell's re-homing of its replacement dropped the focus
    var old = d.getElementById(CARD), s = old || d.createElement("section");
    held = focusKey(old) || held;
    if (!old) { s.className = "card glass span2"; s.id = CARD; }
    s.innerHTML =
      "<h2>" + BOLT_SVG + "Shortcuts" +
      '<span class="tiny" style="margin-left:auto">' + E(tinyText || "") + "</span></h2>" +
      '<div class="body">' + bodyHtml + "</div>";
    if (!old) grid.appendChild(s);
    if (!loading) giveBack(s);
    return s;
  }

  // ---- entry point -----------------------------------------------------------
  async function shortcutsPanel() {
    var d = doc(); if (!d) return;
    var grid = d.getElementById("view-mind");
    if (!grid) return;
    injectCss();
    lastAnswer = null;                 // the view was opened afresh
    mount(grid, '<div class="sb-skel"></div><div class="sb-skel"></div>', "", true);
    await refresh(grid);
    armPoll();
  }

  async function refresh(grid) {
    var data;
    try {
      var r = await fetch("/api/shortcuts", { cache: "no-store" });
      data = await r.json();
    } catch (e) { renderError(grid); return; }
    if (!data || data.ok === false) { renderError(grid); return; }
    renderData(grid, data);
  }

  function renderError(grid) {
    var s = mount(grid,
      '<div class="sb-empty" style="font-size:13px;line-height:20px">Could not load Shortcuts' +
      '<button class="ghost" id="sb-retry" style="margin-left:8px">Retry</button></div>', "");
    if (!s) return;
    var b = s.querySelector("#sb-retry");
    if (b) b.addEventListener("click", function () { shortcutsPanel().catch(function () {}); });
  }

  // ---- render ----------------------------------------------------------------
  function pendingSig(data) {
    return ((data && data.pending) || []).map(function (p) { return p.ticket + (p.tier === "never" ? "!" : ""); }).join(",");
  }

  function renderData(grid, data) {
    var list = (data && data.shortcuts) || [];
    var pending = (data && data.pending) || [];
    var tiny = data.available === false ? "unavailable"
      : (data.exposed_count || 0) + " of " + list.length + " exposed";
    var html = "";

    if (data.available === false) {
      html += '<div class="sb-empty">The macOS <code>shortcuts</code> CLI is not available' +
        (data.error ? " (" + E(plain(data.error)) + ")" : "") + ".</div>";
      mount(grid, html, tiny);
      return;
    }

    html += '<div class="sb-hint">Nothing is agent-runnable until you expose it here. ' +
      "Every run — yours or the agent’s — asks for your approval first.</div>";

    html += '<div class="sb-answer' + (lastAnswer && lastAnswer.isErr ? " err" : "") + '" role="status">' +
      E(lastAnswer ? lastAnswer.text : "") + "</div>";
    pending.forEach(function (p) {
      // set to Never since it was asked: the server refuses an Approve, so there is none
      var never = p.tier === "never";
      html += '<div class="sb-pend" data-ticket="' + E(p.ticket) + '" data-name="' + E(p.name) + '">' +
        '<span class="sb-ptxt"><b>Approval needed:</b> run “' + E(p.name) + "” " +
        "(from " + E(p.source || "agent") + ", expires in " + (p.expires_in || 0) + "s)" +
        (never ? " · blocked by your Trust setting (Never)" : "") + "</span>" +
        (never ? "" : '<button class="primary sb-ok">Approve</button>') +
        '<button class="ghost sb-no">Deny</button></div>';
    });

    if (!list.length) {
      html += '<div class="sb-empty">No Shortcuts installed</div>';
    }
    list.forEach(function (s, i) {
      var risk = s.risk || {};
      var acc = RISK_ACC[risk.level] || "var(--muted)";
      var meta = risk.label || "";
      if (s.missing) meta = "No longer installed" + (meta ? " · " + meta : "");
      var last = s.last_run
        ? "Last: " + t12(s.last_run.ts) + " · " + (s.last_run.status === "pending" ? "requested" : s.last_run.status || "") : "";
      var never = s.exposed && !s.missing && s.tier === "never";
      // the tier the server sent; none for one that is not installed any more
      var tier = !s.exposed || s.missing || s.tier === null ? ""
        : never ? " · blocked by your Trust setting (Never)" : " · tier: always ask";
      html += '<div class="sb-row" data-id="' + E(s.id) + '" data-name="' + E(s.name) + '">' +
        '<span class="sb-chip" style="--rc:' + acc + '">' + E(RISK_TXT[risk.level] || "?") + "</span>" +
        '<div class="sb-main">' +
        '<div class="sb-name">' + E(s.name) + "</div>" +
        '<div class="sb-desc tiny">' + E(meta) + tier + "</div>" +
        (last ? '<div class="sb-last tiny">' + E(last) + "</div>" : "") +
        '<div class="sb-status" role="status" data-st="' + E(s.id) + '"></div>' +
        "</div>" +
        (s.exposed && !s.missing
          ? '<button class="sb-run"' + (never ? ' disabled title="Blocked by your Trust setting (Never)">'
              : ' title="Runs after you confirm">') + PLAY_SVG + "Run</button>"
          : "") +
        // a real switch (C94): named after its shortcut, a Tab stop, Enter/Space
        // in wire() — it used to be an unnamed, unfocusable span
        '<span class="sb-tog' + (s.exposed ? " on" : "") + '" role="switch" tabindex="0" aria-label="' +
        E("Expose " + s.name + " to the agent") + '" aria-checked="' +
        (s.exposed ? "true" : "false") + '" title="' +
        (s.exposed ? "Exposed to the agent (click to remove)" : "Not exposed (click to expose)") +
        '"><span class="sb-knob"></span></span>' +
        "</div>";
    });

    html += '<div class="sb-sub">Recent shortcut runs</div>' + recentList(data.recent || []);
    html += '<div class="sb-hint" style="margin:16px 0 0">The agent can only request runs through ' +
      "here — requests appear above for your approval. Raw <code>shortcuts run</code> in a " +
      "terminal is outside this gate.</div>";

    var card = mount(grid, html, tiny);
    if (!card) return;
    card.setAttribute("data-pending", pendingSig(data));
    wire(card, grid);
    if (lastResult && Date.now() < lastResult.until) setStatus(card, lastResult.id, lastResult.text, lastResult.isErr);
    // a toggle re-renders the whole card: put focus back on the switch that
    // was just flipped instead of dropping it on <body>
    if (refocusTog != null) {
      var want = refocusTog; refocusTog = null;
      each(card.querySelectorAll(".sb-row"), function (row) {
        if (row.getAttribute("data-id") !== want) return;
        var t = row.querySelector(".sb-tog");
        if (t) { try { t.focus({ preventScroll: true }); } catch (e) {} }
      });
    }
    try {
      if (typeof revealStagger === "function") revealStagger(card.querySelectorAll(".sb-row"), 30);
    } catch (e) {}
  }

  function recentList(recent) {
    if (!recent || !recent.length) {
      return '<div class="sb-empty">No shortcut runs yet — every attempt lands here and in the flight recorder</div>';
    }
    recent = recent.slice(0, 8);
    var wide = Math.max.apply(null, recent.map(function (r) { return t12(r.ts).length; }));
    return '<div class="sb-log" style="--tw:' + wide + '">' + recent.map(function (r) {
      var meta = STATUS_BADGE[r.status] || [r.status || "", "--muted"];
      return '<div class="sb-drow">' +
        '<span class="sb-dtime">' + E(t12(r.ts)) + "</span>" +
        '<span class="sb-badge" style="--bd:var(' + meta[1] + ')">' + E(meta[0]) + "</span>" +
        '<span class="sb-dname">' + E(r.name || "") + "</span>" +
        '<span class="sb-dsum">' + E(String(r.summary || "").replace(BY_POLICY, "blocked by your Trust setting (Never)")) + "</span></div>";
    }).join("") + "</div>";
  }

  // ---- interactivity ---------------------------------------------------------
  function setStatus(card, id, text, isErr) {
    var el = card.querySelector('.sb-status[data-st="' + id + '"]');
    if (!el) return;
    el.textContent = text || "";
    el.className = "sb-status" + (isErr ? " err" : "");
  }

  var refocusTog = null;       // id of the switch to re-focus after a re-render

  function wire(card, grid) {
    // expose / unexpose toggles
    each(card.querySelectorAll(".sb-row"), function (row) {
      var id = row.getAttribute("data-id");
      var name = row.getAttribute("data-name");
      var tog = row.querySelector(".sb-tog");
      if (tog) tog.addEventListener("keydown", function (e) {
        if (e.key !== "Enter" && e.key !== " " && e.key !== "Spacebar") return;
        e.preventDefault();
        if (e.repeat) return;                 // a held key flips once, not once per save
        tog.click();
      });
      if (tog) tog.addEventListener("click", async function () {
        // a held Enter repeats: one flip per save, the switch says it is busy
        if (tog.getAttribute("aria-disabled") === "true") return;
        var want = !tog.classList.contains("on");
        var hadFocus = false;                 // read before confirm() can move it
        try { hadFocus = document.activeElement === tog; } catch (e) {}
        if (want && typeof confirm === "function") {
          if (!confirm('Expose “' + name + '” to the agent?\n\nIt still cannot run ' +
            "silently — every run will ask for your approval.")) return;
        }
        tog.classList.toggle("on", want);
        tog.setAttribute("aria-checked", want ? "true" : "false");
        tog.setAttribute("aria-disabled", "true");
        var res = null;
        try { res = await postJSON("/api/shortcuts/config", { id: id, exposed: want, source: "ui" }); }
        catch (e) { res = null; }            // network error: revert below, never stay busy
        tog.removeAttribute("aria-disabled");
        if (!res || res.ok === false) {
          tog.classList.toggle("on", !want);
          tog.setAttribute("aria-checked", want ? "false" : "true");
          var said = (res && plain(res.error)) || NO_ANSWER;
          setStatus(card, id, said === "not available" ? "Not changed: " + HIT_ERROR
            : said === NO_ANSWER ? "Not changed: the dashboard did not answer" : said, true);
          return;
        }
        if (hadFocus) refocusTog = id;
        refresh(grid).catch(function () {});
      });

      // gated run button (same endpoint + ticket flow the agent uses)
      var btn = row.querySelector(".sb-run");
      if (btn) btn.addEventListener("click", async function () {
        hold();
        btn.disabled = true;
        setStatus(card, id, "Requesting…");
        var res;
        try { res = await postJSON("/api/shortcuts/run", { id: id, source: "ui" }); }
        catch (e) { res = { ok: false, error: NO_ANSWER }; }
        if (res && res.needs_approval && res.ticket) {
          var ok = (typeof confirm === "function") &&
            confirm('Run “' + name + '” now?\n\nPermission tier: ask — nothing runs without this confirmation.');
          setStatus(card, id, ok ? "Running…" : "Denying…");
          try { res = await postJSON("/api/shortcuts/run", { ticket: res.ticket, approved: !!ok, source: "ui" }); }
          catch (e) { res = { ok: false, error: NO_ANSWER }; }
        }
        btn.disabled = false;
        giveBack(card);
        showResult(card, grid, id, res);
      });
    });

    // pending agent-requested approvals
    each(card.querySelectorAll(".sb-pend"), function (p) {
      var ticket = p.getAttribute("data-ticket");
      var okB = p.querySelector(".sb-ok"), noB = p.querySelector(".sb-no");
      async function answer(approved) {
        if (approved && typeof confirm === "function") {
          var ask = p.querySelector(".sb-ptxt");       // the request alone, not the buttons' labels
          var nm = ((ask && ask.textContent) || "").trim();
          if (!confirm("Approve this Shortcut run?\n\n" + nm)) return;
        }
        hold();
        if (okB) okB.disabled = true;
        if (noB) noB.disabled = true;
        var res = null;
        try { res = await postJSON("/api/shortcuts/run", { ticket: ticket, approved: approved, source: "ui" }); }
        catch (e) { res = null; }
        var said = res ? resultText(res) : { text: "Your answer may not have been delivered", isErr: true };
        lastAnswer = { text: "“" + (p.getAttribute("data-name") || "Shortcut") + "”: " + said.text, isErr: said.isErr };
        if (!res) {
          // nothing came back: the request may still be waiting, so it can be
          // answered again
          var line = card.querySelector(".sb-answer");
          if (line) { line.textContent = lastAnswer.text; line.className = "sb-answer err"; }
          if (okB) okB.disabled = false;
          if (noB) noB.disabled = false;
          giveBack(card);
          return;
        }
        refresh(grid).catch(function () {});
      }
      // the second click of a double-click may land on the request that moved
      // up into this place: it answers nothing
      if (okB) okB.addEventListener("click", function (ev) { if (!(ev && ev.detail > 1)) answer(true); });
      if (noB) noB.addEventListener("click", function (ev) { if (!(ev && ev.detail > 1)) answer(false); });
    });
  }

  // The run result outlives the refresh that follows it (2026-10-08 P3: the
  // re-render 1.2s later used to wipe an error before it could be read).
  var lastResult = null;       // {id, text, isErr, until}
  var lastAnswer = null;       // {text, isErr}: the last agent request answered here
  var NO_ANSWER = "The dashboard did not answer", HIT_ERROR = "the dashboard hit an error";
  // the server's sentence for a run its policy refuses names the class and the
  // shortcut's id; only a Never does that, and only the owner sets one
  var BY_POLICY = /^blocked by (?:permission )?policy\b[^]*$/;
  function resultText(res) {
    var text, isErr = false;
    if (res.status === "done" || (res.ok && !res.needs_approval && res.status !== "denied")) {
      var out = (res.output || "").trim();
      text = "Ran in " + (res.duration_s || 0) + "s" + (out ? " · " + out.slice(0, 300) : "");
    } else if (res.status === "denied") {
      text = "Denied — nothing was run.";
    } else {
      text = plain(res.error || res.message || "Failed.").slice(0, 300); isErr = true;
      if (text === "not available") text = "Failed: " + HIT_ERROR;   // it may have run: not "not run"
      text = text.replace(BY_POLICY, "Blocked by your Trust setting (Never) — nothing was run.");
    }
    return { text: text, isErr: isErr };
  }
  function showResult(card, grid, id, res) {
    if (!res) { setStatus(card, id, NO_ANSWER, true); return; }
    var said = resultText(res), text = said.text, isErr = said.isErr;
    setStatus(card, id, text, isErr);
    lastResult = { id: id, text: text, isErr: isErr, until: Date.now() + 15000 };
    setTimeout(function () { refresh(grid).catch(function () {}); }, 1200);
  }

  // ---- light poll: surface agent-requested approvals while the card is visible
  // E92 (C88): a hidden window is not polled; a tick skipped while hidden is
  // made up once on visibilitychange.
  var pollTimer = null, pollMissed = false, pollVisWired = false;
  function armPoll() {
    var d = doc(); if (!d) return;
    if (!pollVisWired) {
      pollVisWired = true;
      d.addEventListener("visibilitychange", function () {
        if (d.hidden || !pollMissed || !pollTimer) return;
        pollMissed = false; pollOnce(d);
      });
    }
    if (pollTimer) return;
    pollTimer = setInterval(function () {
      if (d.hidden) { pollMissed = true; return; }
      pollOnce(d);
    }, 10000);
  }
  async function pollOnce(d) {
    var card = d.getElementById(CARD);
    if (!card || !card.isConnected) { clearInterval(pollTimer); pollTimer = null; return; }
    if (card.offsetParent === null) return;      // Mind view not visible
    var data;
    try { data = await (await fetch("/api/shortcuts", { cache: "no-store" })).json(); }
    catch (e) { return; }
    if (!data || data.ok === false) return;
    if (pendingSig(data) !== (card.getAttribute("data-pending") || "")) {
      var grid = d.getElementById("view-mind");
      if (grid) renderData(grid, data);
    }
  }

  // aux_trust.js calls this after a save that can change a shortcut's tier: the
  // card is read again in place, and stays as it is when that read fails
  window.shortcutsRefresh = async function () {
    var d = doc(), card = d && d.getElementById(CARD), grid = d && d.getElementById("view-mind");
    if (!card || !grid || !card.querySelector(".sb-answer")) return;
    var data;
    try { data = await (await fetch("/api/shortcuts", { cache: "no-store" })).json(); }
    catch (e) { return; }
    if (!data || data.ok === false) return;
    if (typeof HA === "function") HA().quiet(function () { renderData(grid, data); });
    else renderData(grid, data);
  };

  // expose for the headless render harness / manual invocation
  window.shortcutsPanel = shortcutsPanel;
})();
