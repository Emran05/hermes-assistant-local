// aux_trust.js — Trust & Permissions panel (P1.3).
//
// Auto-served at /aux_trust.js.  Loaded AFTER /expand.js so it can wrap the
// existing Mind-extras entry point (window.mindExtras) instead of editing
// index.html.  Renders one card (#mind-extra-trust) into #view-mind showing the
// 19 permission classes with a 3-state Auto/Ask/Never control, floor locks, an
// untrusted-policy banner, and recent policy decisions.
//
// Reuses the global helpers defined in index.html: esc(), animate() (Motion
// One), revealStagger(), and REDUCE.  All are typeof-guarded so a headless
// render harness (canned fixtures) never throws.  Zero emoji, bespoke SVG only,
// 12-hour time — per CLAUDE.md design laws.

(function () {
  "use strict";

  // ---- self-hook: chain onto the existing Mind-extras entry point ----------
  var prev = window.mindExtras;
  window.mindExtras = async function () {
    if (typeof prev === "function") { try { await prev(); } catch (e) {} }
    note = null;                       // the view was opened afresh
    try { await trustPanel(); } catch (e) {}
  };

  // ---- tiny helpers --------------------------------------------------------
  function E(s) { return (typeof esc === "function") ? esc(s) : String(s == null ? "" : s); }
  function RM() {
    if (typeof REDUCE !== "undefined") return !!REDUCE;
    try { return !!(window.matchMedia && matchMedia("(prefers-reduced-motion:reduce)").matches); }
    catch (e) { return false; }
  }
  // A save that was refused, kept across the re-render that follows it and drawn
  // beside the control that asked for it (a class row, a pattern's Clear, the
  // banner's Re-trust) until the next change. {at, text}
  var NO_ANSWER = "the dashboard did not answer";      // always after "Not saved: " or the like
  var note = null;
  function noteFor(at) {
    return note && note.at === at ? '<div class="tp-note" role="alert">' + E(note.text) + "</div>" : "";
  }
  var HIT_ERROR = "the dashboard hit an error";
  function why(res) {
    if (!res || !res.error) return NO_ANSWER;
    var t = /^internal: /.test(res.error) ? "not available" : plain(res.error);
    return t === "not available" ? HIT_ERROR : t;
  }
  function doc() { return (typeof document !== "undefined") ? document : null; }
  var CARD = "mind-extra-trust";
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
  // it again after a redraw; "" while the focus is somewhere else
  function quoted(v) { return '"' + String(v == null ? "" : v).replace(/["\\]/g, "\\$&") + '"'; }
  function focusKey(card) {
    var d = doc(), a = d && d.activeElement;
    if (!a || !card || a === card || !card.contains || !card.contains(a)) return "";
    if (a.id) return "#" + a.id;
    // named by the pattern, not its place: after a Clear the next one has moved
    // up into that place
    if (a.getAttribute("data-pfor") != null) return "[data-pfor=" + quoted(a.getAttribute("data-pfor")) + "]";
    if (a.getAttribute("data-more") != null) return "[data-more=" + quoted(a.getAttribute("data-more")) + "]";
    var row = a.closest(".tp-row");
    if (row) return ".tp-row[data-class=" + quoted(row.getAttribute("data-class")) +
      "] b[data-tier=" + quoted(a.getAttribute("data-tier")) + "]";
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
  // iterate an array / NodeList / anything array-like, safely (older WKWebView
  // NodeLists may lack .forEach; slice.call normalizes them).
  function each(list, cb) {
    if (!list) return;
    try { Array.prototype.slice.call(list).forEach(cb); } catch (e) {}
  }

  // absolute 12-hour clock: "3:42 PM" today, "Dec 21, 3:42 PM" any other day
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

  var RISK_LABEL = { critical: "Critical", high: "High", med: "Medium", low: "Low" };
  // one risk scale by name (shared with Shortcuts): Critical --bad, High --warn,
  // everything else neutral
  var RISK_ACCENT = { critical: "var(--bad)", high: "var(--warn)", med: "var(--faint)", low: "var(--faint)" };
  // display order of the groups (a class the server lists late, like GitHub
  // pushes, joins its own group instead of opening a second "High")
  var RISK_RANK = { critical: 0, high: 1, med: 2, low: 3 };
  var TIER_IDX = { auto: 0, ask: 1, never: 2 };
  var LOCK_SVG = '<svg class="tp-lock" viewBox="0 0 24 24" width="12" height="12" aria-hidden="true">' +
    '<rect x="5" y="11" width="14" height="9" rx="2" fill="none" stroke="currentColor" stroke-width="1.5"/>' +
    '<path d="M8 11V8a4 4 0 0 1 8 0v3" fill="none" stroke="currentColor" stroke-width="1.5"/></svg>';
  var SHIELD_SVG = '<svg class="ic tp-shield" viewBox="0 0 24 24" aria-hidden="true">' +
    '<path d="M12 2 4 5v6c0 5 3.4 8.6 8 10 4.6-1.4 8-5 8-10V5z" ' +
    'fill="none" stroke="currentColor" stroke-width="1.5"/>' +
    '<path d="M8.6 12.2l2.2 2.2 4.4-4.6" fill="none" stroke="currentColor" stroke-width="1.5" ' +
    'stroke-linecap="round" stroke-linejoin="round"/></svg>';

  var NEVER_ACK_KEY = "hermes_trust_never_ack";
  function neverAcked() {
    try { return window.localStorage && localStorage.getItem(NEVER_ACK_KEY) === "1"; }
    catch (e) { return false; }
  }
  function markNeverAcked() {
    try { window.localStorage && localStorage.setItem(NEVER_ACK_KEY, "1"); } catch (e) {}
  }

  // ---- one-time CSS --------------------------------------------------------
  function injectCss() {
    var d = doc(); if (!d || d.getElementById("trust-css")) return;
    var s = d.createElement("style");
    s.id = "trust-css";
    s.textContent = [
      "#mind-extra-trust .tp-shield{color:var(--muted)}",
      ".tp-banner{display:flex;align-items:center;gap:12px;padding:8px 12px;border-radius:var(--radius-sm);margin-bottom:16px;",
      "background:color-mix(in srgb,var(--warn) 12%,transparent);border:1px solid color-mix(in srgb,var(--warn) 32%,transparent)}",
      ".tp-banner .tp-btxt{flex:1;font-size:13px;line-height:20px;color:var(--ink)}",
      ".tp-banner .tp-btxt b{font-weight:500;color:var(--warn-ink)}",
      ".tp-warn-ico{width:16px;height:16px;flex:0 0 auto;color:var(--warn)}",
      // 32px to the eye, 40px to the pointer (the border is outside the inset)
      "#mind-extra-trust button{position:relative}#mind-extra-trust button::after{content:\"\";position:absolute;inset:-5px 0}",
      ".tp-hint{font-size:12px;line-height:16px;color:var(--muted);margin:0 0 12px;max-width:72ch}",
      // group heading: sentence case, the severity as a small dot (no rule, no caps)
      ".tp-band{font-size:13px;line-height:20px;font-weight:500;color:var(--ink);",
      "margin:24px 0 4px;padding:0;display:flex;align-items:center;gap:8px}",
      ".tp-band:first-child{margin-top:0}",
      ".tp-band .tp-bdot{width:6px;height:6px;border-radius:50%;flex:0 0 auto;background:var(--rc)}",
      ".tp-band .tp-bn{font-family:var(--mono);font-size:12px;font-weight:400;color:var(--faint);font-variant-numeric:tabular-nums}",
      ".tp-band .tp-brule{display:none}",
      // one height for every rule: two lines of text (20 + 16) and the 32px
      // segment sit in a 64px row; a third line (recent / custom) grows it
      ".tp-row{display:flex;align-items:center;gap:12px;min-height:64px;box-sizing:border-box;padding:8px 0;",
      "border-bottom:1px solid var(--hairline)}",
      ".tp-row:last-child{border-bottom:none}",
      // a quiet neutral dot in the label's column: the band header's dot carries
      // the severity colour; the word stays for assistive tech (.tp-vh inside)
      // and as a tooltip
      ".tp-chip{position:absolute;left:-16px;top:7px;width:6px;height:6px;border-radius:50%;background:var(--faint)}",
      ".tp-main{flex:1;min-width:0}.tp-row .tp-main{padding-left:16px}",
      ".tp-lbl{position:relative;font-size:13px;line-height:20px;font-weight:500;color:var(--ink);display:flex;align-items:baseline;gap:8px;flex-wrap:wrap}",
      ".tp-pc{font-size:12px;font-weight:400;color:var(--faint);font-variant-numeric:tabular-nums}",
      ".tp-desc{font-size:12px;line-height:16px;color:var(--muted);margin-top:0;overflow:hidden;text-overflow:ellipsis}",
      ".tp-recent{font-size:12px;line-height:16px;color:var(--faint);margin-top:0;font-variant-numeric:tabular-nums}",
      // the system segmented control on the grid: a 32px track (radius 8,
      // 2px inset) holding 28px options (radius 6); the chosen one a chip step
      ".tp-seg{position:relative;display:inline-flex;flex:0 0 auto;padding:2px;border-radius:var(--radius-sm);",
      "background:var(--glass-2);box-shadow:inset 0 0 0 1px var(--hairline)}",
      // X5: full-size segment items are 13/500, like the header's
      ".tp-seg b{position:relative;z-index:1;font-weight:500;font-size:13px;line-height:20px;color:var(--muted);",
      "height:28px;box-sizing:border-box;padding:0;width:56px;border-radius:var(--radius-xs);cursor:pointer;display:inline-flex;align-items:center;",
      "justify-content:center;gap:4px;user-select:none;transition-property:color;transition-duration:.15s;",
      "transition-timing-function:var(--ease-out,ease-out)}",
      ".tp-seg b:hover{color:var(--ink)}",
      ".tp-seg b.on{color:var(--ink);font-weight:500}",
      // a chosen Never is drawn like every other chosen option (the chip
      // thumb + inset hairline, --ink); the band dot carries the risk
      // keyboard: the segment is a radio group with one tab stop
      ".tp-seg b:focus{outline:none}",
      ".tp-seg b:focus-visible{outline:2px solid var(--iris);outline-offset:1px;z-index:2}",
      // locked by the safety floor: a disabled control, so dimmer than the
      // live options but still >= 3:1 on the segment in both themes (the old
      // opacity:.45 was ~1.6:1), with the lock glyph at full strength
      ".tp-seg b.tp-off{cursor:not-allowed;color:color-mix(in srgb,var(--muted) 35%,var(--faint))}",
      ".tp-seg b.tp-off:hover{color:color-mix(in srgb,var(--muted) 35%,var(--faint))}",
      // the lock itself is a full-strength muted glyph (>= 3:1 on the segment)
      ".tp-seg b.tp-off .tp-lock{color:var(--muted);flex:0 0 auto;width:12px;height:12px}",
      ".tp-vh{position:absolute;width:1px;height:1px;padding:0;margin:-1px;overflow:hidden;clip:rect(0 0 0 0);white-space:nowrap;border:0}",
      ".tp-thumb{position:absolute;top:2px;left:2px;width:56px;height:calc(100% - 4px);border-radius:var(--radius-xs);",
      "background:var(--chip);box-shadow:inset 0 0 0 1px var(--hairline);",
      "transition-property:transform,box-shadow;transition-duration:.18s;transition-timing-function:var(--ease-out,ease-out);z-index:0}",
      // the reason a save was refused: its own line under the row's controls
      ".tp-row,.tp-prow{flex-wrap:wrap}",
      ".tp-eb,.tp-note{color:var(--bad-ink);font-size:12px;line-height:16px}",
      ".tp-eb{flex:0 0 100%;margin:-4px 0 0;text-align:right}",
      ".tp-eb:empty{display:none}",
      ".tp-prow .tp-note{flex:0 0 100%;margin-top:-4px;text-align:right}",
      ".tp-banner .tp-note{margin-top:4px}",
      ".tp-body-note{margin:0 0 12px}",
      ".tp-sub{font-size:13px;line-height:20px;font-weight:500;color:var(--ink);margin:24px 0 8px;padding:0}",
      ".tp-drow{display:flex;align-items:center;gap:12px;min-height:36px;box-sizing:border-box;padding:8px 0;font-size:12px;line-height:16px;",
      "border-bottom:1px solid var(--hairline)}",
      ".tp-drow:last-child{border-bottom:none}",
      // the date starts at the card's text edge, in a track as wide as the
      // longest one in the list (--tw characters of the mono face); what is
      // left goes to the text, which wraps and is never cut
      ".tp-drow{align-items:baseline;gap:4px 12px}",
      ".tp-drow .tp-badge{min-width:76px;box-sizing:border-box;text-align:center}",
      ".tp-dtime{flex:0 0 auto;color:var(--faint);font-family:var(--mono);font-size:12px;font-variant-numeric:tabular-nums;width:calc(var(--tw)*1ch);white-space:nowrap}",
      // tags: the system tag (20px, 2px 8px, radius 6, 12/500) — neutral
      // --chip + --muted unless the decision is one to notice (--warn/--bad)
      ".tp-badge{flex:0 0 auto;font-size:12px;font-weight:500;line-height:16px;box-sizing:border-box;min-height:20px;",
      "padding:2px 8px;border-radius:var(--radius-xs);color:var(--muted);background:var(--chip)}",
      ".tp-badge[style*=\"--bd:var(--warn)\"]{color:var(--warn-ink);background:color-mix(in srgb,var(--warn) 12%,transparent)}",
      ".tp-badge[style*=\"--bd:var(--bad)\"]{color:var(--bad-ink);background:color-mix(in srgb,var(--bad) 12%,transparent)}",
      ".tp-dkey{flex:0 1 auto;color:var(--ink);max-width:38%;overflow-wrap:anywhere}",
      ".tp-dkey.is-text{flex:1;min-width:0;max-width:none}",      // a policy change: a sentence, no command
      ".tp-dcmd{display:block;color:var(--muted);font-family:var(--mono);font-size:12px;white-space:pre-wrap;overflow-wrap:anywhere}",
      ".tp-dtext{flex:1;min-width:0}",
      // a long command shows its first four lines; the button under it the rest
      // (fitLong: there only while lines are hidden). Its target grows down into
      // the row's own space, not up over the text
      ".tp-dtext.is-long:not(.is-open) .tp-dcmd{display:-webkit-box;-webkit-box-orient:vertical;-webkit-line-clamp:4;overflow:hidden}",
      ".tp-dtext:not(.is-long) .tp-more{display:none}",
      "#mind-extra-trust .tp-more{min-height:0;margin:4px 12px 0 0;padding:4px 0;border:0;background:transparent;color:var(--muted);font-size:12px;line-height:16px}",
      "#mind-extra-trust .tp-more:hover{color:var(--ink)}#mind-extra-trust .tp-more::after{inset:-4px -12px -12px}",
      ".tp-cut{color:var(--muted)}",
      // no room beside the name: the command takes the whole next line
      ":where(.stage[data-room~=\"680\"]) .tp-drow{flex-wrap:wrap}",
      ":where(.stage[data-room~=\"680\"]) .tp-drow .tp-dkey{flex:1;max-width:none}",
      ":where(.stage[data-room~=\"680\"]) .tp-dtext{flex:0 0 100%}",
      ".tp-empty{font-size:12px;line-height:16px;color:var(--muted);padding:8px 0}",
      ".tp-cust{font-size:12px;font-weight:500;padding:2px 8px;line-height:16px;box-sizing:border-box;min-height:20px;",
      "border-radius:var(--radius-xs);color:var(--warn-ink);background:color-mix(in srgb,var(--warn) 12%,transparent)}",
      ".tp-cline{font-size:12px;line-height:16px;color:var(--warn-ink);margin-top:0}",
      ".tp-prow{display:flex;align-items:center;gap:12px;min-height:52px;box-sizing:border-box;padding:8px 0;border-bottom:1px solid var(--hairline)}",
      ".tp-prow:last-child{border-bottom:none}",
      ".tp-pkey{font-size:12px;line-height:20px;font-family:var(--mono);color:var(--ink);overflow:hidden;text-overflow:ellipsis}",
      ".tp-prow button{flex:0 0 auto;min-height:32px}",
      ".tp-skel{height:48px;border-radius:var(--radius-sm);margin:8px 0;",
      "background:linear-gradient(90deg,var(--glass-2),var(--glass),var(--glass-2));",
      "background-size:200% 100%;animation:tpsh 1.3s linear infinite}",
      "@keyframes tpsh{0%{background-position:200% 0}100%{background-position:-200% 0}}",
      "@media (prefers-reduced-motion:reduce){.tp-thumb{transition:none}.tp-skel{animation:none}}",
    ].join("\n");
    (d.head || d.body || d.documentElement).appendChild(s);
  }

  // ---- card mount (redraws the one instance; `loading` = a placeholder) ----
  function mount(grid, bodyHtml, tinyText, loading) {
    var d = doc(); if (!d) return null;
    // the same node on every redraw: taking it out moved the page, and the
    // shell's re-homing of its replacement dropped the focus
    var old = d.getElementById(CARD), s = old || d.createElement("section");
    held = focusKey(old) || held;
    if (!old) { s.className = "card glass span2"; s.id = CARD; }
    s.innerHTML =
      '<h2>' + SHIELD_SVG + "Permissions &amp; Trust" +
      '<span class="tiny" style="margin-left:auto">' + E(tinyText || "") + "</span></h2>" +
      '<div class="body">' + bodyHtml + "</div>";
    if (!old) grid.appendChild(s);
    if (!loading) { fitLong(s); giveBack(s); }
    return s;
  }

  // Which commands are longer than their four lines is measured, not guessed
  // from the text: now, and again whenever the card's width changes (a card in
  // a closed panel has none yet). The heading is watched because nothing done
  // here can change its size.
  var FOLD = 64, fitRO = null;         // four lines of 16px
  function fitLong(card) {
    function fit() {
      var list = Array.prototype.slice.call(card.querySelectorAll(".tp-dtext"));
      var high = list.map(function (t) { return t.querySelector(".tp-dcmd").scrollHeight; });
      list.forEach(function (t, i) { if (high[i]) t.classList.toggle("is-long", high[i] > FOLD + 1); });
    }
    fit();
    if (fitRO) fitRO.disconnect();
    fitRO = null;
    if (typeof ResizeObserver !== "function") return;
    fitRO = new ResizeObserver(fit);
    fitRO.observe(card.querySelector("h2"));
  }

  // ---- entry point ---------------------------------------------------------
  // `after`: the redraw that follows the owner's own save. The card stays as it is
  // until the answer is there: a placeholder is far shorter, and WebKit does not
  // scroll back once the page has jumped up (true, or the policy as it was read
  // when nothing was saved, which is drawn again if this read fails too).
  async function trustPanel(after) {
    var d = doc(); if (!d) return;
    var grid = d.getElementById("view-mind");
    if (!grid) return;
    injectCss();

    // skeleton first, so the card is present while we fetch
    if (!after) mount(grid,
      '<div class="tp-skel"></div><div class="tp-skel"></div><div class="tp-skel"></div>', "", true);

    var data;
    try {
      var r = await fetch("/api/permissions", { cache: "no-store" });
      data = await r.json();
    } catch (e) { data = null; }
    if ((!data || data.ok === false) && after && after.classes) data = after;
    if (!data || data.ok === false) { renderError(grid); return; }
    renderData(grid, data);
  }

  function renderError(grid) {
    var s = mount(grid,
      (note ? '<div class="tp-note tp-body-note" role="alert">' + E(note.text) + "</div>" : "") +
      '<div class="tp-empty" style="font-size:13px;line-height:20px">Could not load permissions' +
      '<button class="ghost" id="tp-retry" style="margin-left:8px">Retry</button></div>', "");
    if (!s) return;
    var b = s.querySelector("#tp-retry");
    if (b) b.addEventListener("click", function () { trustPanel().catch(function () {}); });
  }

  // ---- main render ---------------------------------------------------------
  function renderData(grid, data) {
    var classes = (data && data.classes) || [];
    var trusted = data.trusted !== false;
    var counts = { auto: 0, ask: 0, never: 0 };
    classes.forEach(function (c) { if (counts[c.tier] != null) counts[c.tier]++; });
    var summary = counts.auto + " auto · " + counts.ask + " ask · " + counts.never + " never";
    // C126: pattern-level tiers win over the class tier in decide(), so a
    // class row alone can read "Ask" while one of its patterns auto-runs.
    var overrides = overrideRows(data);
    customCount = overrides.length;
    if (overrides.length) summary += " · " + overrides.length + " custom";

    var html = "";

    // untrusted banner
    if (!trusted) {
      html +=
        '<div class="tp-banner">' +
        '<svg class="tp-warn-ico" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3 2 20h20z" ' +
        'fill="none" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round"/>' +
        '<path d="M12 9v5" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/>' +
        '<circle cx="12" cy="17.3" r="1.05" fill="currentColor"/></svg>' +
        '<span class="tp-btxt">' + (data.policy_error ? brokenText(String(data.policy_error))
          : "<b>Policy changed outside the dashboard.</b> Auto-run is suspended until you review it.") +
        noteFor("banner") + "</span>" +
        // a file that cannot be read has nothing to review, and the server
        // refuses to sign it
        (data.policy_error ? "" : '<button class="primary" id="tp-retrust">Review &amp; re-trust</button>') + "</div>";
    }

    // the refused save's own row is gone from this render: say it at the top
    if (note && !(note.at === "banner" ? !trusted
        : note.at.indexOf("pattern:") === 0
          ? overrides.some(function (o) { return "pattern:" + o.pattern === note.at; })
          : classes.some(function (c) { return "class:" + c.id === note.at; })))
      html += '<div class="tp-note tp-body-note" role="alert">' + E(note.text) + "</div>";

    // subtitle for the defaults-only state
    if (data.exists === false) {
      html += '<div class="tp-hint">Using safe defaults — change any tier to create the policy file. ' +
        "Nothing runs silently until you opt a class into Auto.</div>";
    }

    // class rows grouped by risk band
    var band = null;
    var shown = classes.map(function (c, i) { return { c: c, i: i }; });
    shown.sort(function (a, b) {
      var ra = RISK_RANK[a.c.risk], rb = RISK_RANK[b.c.risk];
      ra = ra == null ? 9 : ra; rb = rb == null ? 9 : rb;
      return ra - rb || a.i - b.i;
    });
    var bandN = {};
    classes.forEach(function (c) { bandN[c.risk] = (bandN[c.risk] || 0) + 1; });
    shown.map(function (x) { return x.c; }).forEach(function (c) {
      if (c.risk !== band) {
        band = c.risk;
        html += '<div class="tp-band" style="--rc:' + (RISK_ACCENT[band] || "var(--faint)") + '">' +
          '<span class="tp-bdot" aria-hidden="true"></span>' + E(RISK_LABEL[band] || band) +
          '<span class="tp-bn">' + bandN[band] + "</span>" +
          '<span class="tp-brule"></span></div>';
      }
      html += classRow(c, overrides.filter(function (o) { return o.class === c.id && !o.invalid; }));
    });

    // every pattern-level tier, with a way to clear it (C126)
    if (overrides.length) {
      html += '<div class="tp-sub">Pattern overrides</div>' +
        '<div class="tp-hint" style="margin:0 0 8px">These win over their class setting above.</div>' +
        overrides.map(overrideRow).join("");
    }

    // recent decisions
    html += '<div class="tp-sub">Recent decisions</div>' + recentList(data.recent || [], classes);

    // footnote
    html += '<div class="tp-hint" style="margin:16px 0 0">This governs the dashboard chat surface. ' +
      "Telegram and CLI keep Hermes’s own manual approvals.</div>";

    var s = mount(grid, html, summary);
    if (!s) return;
    wire(s, classes, data, overrides);

    // staggered reveal (frozen under reduced-motion)
    try {
      if (typeof revealStagger === "function") revealStagger(s.querySelectorAll(".tp-row"), 34);
    } catch (e) {}
  }

  // The policy file is there but is not a policy (permissions.py _load: the
  // last good tiers stay in force, nothing runs by itself).
  function brokenText(err) {
    var at = /line (\d+) column (\d+)/.exec(err);
    return "<b>The policy file cannot be read" + (at ? " (line " + at[1] + ", column " + at[2] + ")" : "") + ".</b> " +
      "Nothing was signed, and auto-run is suspended. " + (/^unreadable/.test(err)
        ? "Nothing can be saved until the file can be read again."
        : "The tiers below are what Hermes uses now; changing one writes the file again from them.");
  }

  function recentText(rc) {
    rc = rc || {};
    var parts = [];
    if (rc.asked) parts.push(rc.asked + " asked");
    if (rc["auto-approved"]) parts.push(rc["auto-approved"] + " auto-run");
    if (rc["auto-denied"]) parts.push(rc["auto-denied"] + " blocked");
    return parts.length ? parts.join(" · ") + " this week" : "";
  }

  // the payload's display rows; an older server only sent `patterns`
  function overrideRows(data) {
    var rows = data && data.pattern_overrides;
    if (Array.isArray(rows)) return rows;
    var pats = (data && data.patterns) || {};
    return Object.keys(pats).map(function (k) {
      return { pattern: k, tier: pats[k], "class": "", class_label: "", effective: pats[k] };
    });
  }

  var TIER_WORD = { auto: "Auto", ask: "Ask", never: "Never" };
  var customCount = 0;     // pattern overrides on the last render, for updateSummary
  function tierWord(t) { return TIER_WORD[t] || String(t || ""); }

  function overrideRow(o, i) {
    var col = o.tier === "auto" ? "--warn" : "--muted";   // Never is a choice, not an alarm
    var note = (o.class_label ? "overrides " + o.class_label +
      (o.class_tier ? " (class: " + tierWord(o.class_tier) + ")" : "") : "no class match — asks");
    if (o.invalid) {
      // C126: a hand-edited key with stray spaces never matches an approval
      col = "--muted";
      note = (o.clamped_by || "never matches") + " · " +
        (o.class_label ? o.class_label + " runs as " + tierWord(o.effective) : "its class decides") +
        " · Clear removes it";
    } else if (o.effective && o.effective !== o.tier)
      note += " · runs as " + tierWord(o.effective) + (o.clamped_by ? " — " + o.clamped_by : "");
    var key = o.invalid ? "\u201c" + o.pattern + "\u201d" : o.pattern;
    return '<div class="tp-prow"' + (o.invalid ? ' data-invalid="1"' : "") + ">" +
      '<span class="tp-badge" style="--bd:var(' + col + ')">' +
      E(o.invalid ? "Ignored" : tierWord(o.tier)) + "</span>" +
      '<div class="tp-main"><div class="tp-pkey"' + (o.invalid ? ' style="white-space:pre"' : "") +
      ">" + E(key) + "</div>" +
      '<div class="tp-desc tiny">' + E(note) + "</div></div>" +
      '<button class="ghost" data-pclear="' + i + '" data-pfor="' + E(o.pattern) + '">Clear</button>' +
      noteFor("pattern:" + o.pattern) + "</div>";
  }

  function classRow(c, ovr) {
    var accent = RISK_ACCENT[c.risk] || "var(--faint)";
    var idx = TIER_IDX[c.tier] != null ? TIER_IDX[c.tier] : 1;
    var autoAllowed = c.auto_allowed !== false;
    var rc = recentText(c.recent);
    ovr = ovr || [];
    var cust = "";
    if (ovr.length) {
      cust = ovr.length + " pattern" + (ovr.length === 1 ? "" : "s") + " set differently: " +
        ovr.map(function (o) { return o.pattern + " → " + tierWord(o.tier); }).join("; ");
    }

    // Each segment is a radio group (keyboard: one tab stop on the chosen
    // option, arrows move between the options, Space/Enter picks). The
    // option's accessible name carries the rule's name.
    var stop = tabStop(c.tier, autoAllowed);
    function segB(tier, label) {
      var name = label + " for " + (c.label || "this class");
      if (tier === "auto" && !autoAllowed) {
        // the reason is a tooltip AND the element's accessible description
        var why = "Auto is locked for " + (c.label || "this class") +
          ": its safety floor is Ask, so it can never run silently.";
        var did = "tp-why-" + String(c.id || "").replace(/[^A-Za-z0-9_-]/g, "_");
        return '<b class="tp-off" data-tier="auto" role="radio" aria-checked="false" tabindex="-1"' +
          ' aria-label="' + E(name + " (locked)") + '" aria-disabled="true" aria-describedby="' + E(did) +
          '" title="' + E(why) + '">' + label + " " + LOCK_SVG +
          '<span class="tp-vh" id="' + E(did) + '">' + E(why) + "</span></b>";
      }
      return '<b data-tier="' + tier + '"' + (c.tier === tier ? ' class="on"' : "") +
        ' role="radio" aria-checked="' + (c.tier === tier ? "true" : "false") + '"' +
        ' tabindex="' + (tier === stop ? "0" : "-1") + '" aria-label="' + E(name) + '">' + label + "</b>";
    }

    return '<div class="tp-row" data-class="' + E(c.id) + '" data-tier="' + E(c.tier) +
      '" data-autoallowed="' + (autoAllowed ? "1" : "0") + '">' +
      '<div class="tp-main">' +
      '<div class="tp-lbl">' +
      // the severity dot sits on the label's own line, in a gutter left of it
      '<span class="tp-chip" style="--rc:' + accent + '" title="' + E((RISK_LABEL[c.risk] || c.risk) + " risk") + '">' +
      '<span class="tp-vh">' + E((RISK_LABEL[c.risk] || c.risk) + " risk") + "</span></span>" +
      E(c.label) +
      '<span class="tp-pc tiny">' + (c.pattern_count || 0) + " pattern" + (c.pattern_count === 1 ? "" : "s") + "</span>" +
      (cust ? '<span class="tp-cust" title="' + E(cust) + '">custom</span>' : "") + "</div>" +
      '<div class="tp-desc tiny">' + E(c.desc) + "</div>" +
      (cust ? '<div class="tp-cline tiny">' + E(cust) + "</div>" : "") +
      (rc ? '<div class="tp-recent tiny">' + E(rc) + "</div>" : "") +
      "</div>" +
      '<div class="tp-seg" role="radiogroup" aria-label="' + E((c.label || "This class") + ": when to run") + '">' +
      '<span class="tp-thumb" style="transform:translateX(' + (idx * 100) + '%)"></span>' +
      segB("auto", "Auto") + segB("ask", "Ask") + segB("never", "Never") +
      "</div>" +
      '<div class="tp-eb" role="alert" data-eb="' + E(c.id) + '">' +
      (note && note.at === "class:" + c.id ? E(note.text) : "") + "</div></div>";
  }

  // Every action hermes_rpc / aux_shortcuts / permissions.py write to the
  // audit log (permissions.audit() lists them). An action missing here used to
  // render as its raw id on a muted badge (R2-16).
  var ACT_BADGE = {
    "auto-approved": ["Auto", "--muted"], "asked": ["Ask", "--muted"],
    "auto-denied": ["Blocked", "--bad"], "user-approve": ["Approved", "--muted"],
    "user-deny": ["Denied", "--bad"], "policy-error": ["Error", "--bad"],
    "policy-change": ["Change", "--muted"],
    "expired": ["Expired", "--muted"], "timeout": ["Timed out", "--warn"],
    "desync-denied": ["Denied (out of sync)", "--bad"],
    "stopped-denied": ["Denied (you stopped)", "--bad"],
    "respond-failed": ["Not delivered", "--bad"],
  };

  // what a policy change was, in the words of the rows above
  function changeText(e, classes) {
    var c = (classes || []).filter(function (x) { return x.id === e["class"]; })[0];
    if (e.op === "set_class") return ((c && c.label) || e["class"] || "A class") + ": " + tierWord(e.tier);
    if (e.op === "set_pattern") return (e.pattern_key || "A pattern") + ": " + tierWord(e.tier);
    if (e.op === "clear_pattern") return (e.pattern_key || "A pattern") + " cleared";
    if (e.op === "retrust") return "Policy re-trusted";
    if (e.op === "reset") return "Policy reset to the defaults";
    if (e.op === "import") return "Policy imported from a configuration file";
    return String(e.op || "Policy changed").replace(/_/g, " ");
  }
  var CMD_KEPT = 2000;                 // CMD_TRUNC in permissions.py
  function recentList(recent, classes) {
    if (!recent || !recent.length) {
      return '<div class="tp-empty">No policy decisions yet — the first time Hermes ' +
        "needs approval, it lands here.</div>";
    }
    recent = recent.slice(0, 8);
    var wide = Math.max.apply(null, recent.map(function (e) { return t12(e.ts).length; }));
    return '<div class="tp-log" style="--tw:' + wide + '">' + recent.map(function (e, i) {
      var meta = ACT_BADGE[e.action] || [e.action || "", "--muted"];
      var change = e.action === "policy-change";
      var key = change ? changeText(e, classes) : (e.pattern_key || e.op || e.action || "");
      // the whole command, line for line; a long one opens (fitLong)
      var raw = change ? "" : String(e.command || ""), cmd = raw.replace(/\s+$/, "");
      // a shortcut's key is its class and an id: the command beside it has its name
      var sc = cmd && /^shortcuts-run:/.test(key) ? key : "";
      if (sc) key = ((classes || []).filter(function (x) { return x.id === "shortcuts-run"; })[0] || {}).label || "shortcuts-run";
      return '<div class="tp-drow">' +
        '<span class="tp-dtime">' + E(t12(e.ts)) + "</span>" +
        '<span class="tp-badge" style="--bd:var(' + meta[1] + ')">' + E(meta[0]) + "</span>" +
        '<span class="tp-dkey' + (change ? " is-text" : "") + '"' + (sc ? ' title="' + E(sc) + '"' : "") + ">" + E(key) + "</span>" +
        (cmd ? '<div class="tp-dtext"><code class="tp-dcmd">' + E(cmd) + "</code>" +
          '<button class="tp-more" data-more="' + i + '" aria-expanded="false">Show all</button>' +
          (raw.length >= CMD_KEPT ? '<span class="tp-cut">The log keeps the first 2,000 characters</span>' : "") +
          "</div>" : "") + "</div>";
    }).join("") + "</div>";
  }

  // ---- interactivity -------------------------------------------------------
  function slideThumb(seg, idx) {
    var thumb = seg.querySelector(".tp-thumb");
    if (!thumb) return;
    var tx = "translateX(" + (idx * 100) + "%)";
    if (RM() || typeof animate !== "function") { thumb.style.transform = tx; return; }
    var a;
    try { a = animate(thumb, { transform: tx }, { duration: 0.18, easing: [0.22, 0.61, 0.36, 1] }); }
    catch (e) { a = null; }
    if (!a) thumb.style.transform = tx;
  }

  // the option that takes the group's one tab stop: the chosen tier, unless
  // it is the floor-locked Auto, then Ask
  function tabStop(tier, autoAllowed) {
    if (TIER_IDX[tier] == null) tier = "ask";
    if (tier === "auto" && !autoAllowed) tier = "ask";
    return tier;
  }

  function setActive(seg, tier) {
    var stop = null;
    each(seg.querySelectorAll("b[data-tier]"), function (b) {
      var t = b.getAttribute("data-tier");
      var off = b.classList && b.classList.contains("tp-off");
      if (t === tier) b.classList.add("on");
      else b.classList.remove("on");
      if (!off) {
        b.setAttribute("aria-checked", t === tier ? "true" : "false");
        if (t === tier) stop = t;
      }
    });
    if (stop == null) stop = "ask";
    each(seg.querySelectorAll("b[data-tier]"), function (b) {
      var off = b.classList && b.classList.contains("tp-off");
      b.setAttribute("tabindex", (!off && b.getAttribute("data-tier") === stop) ? "0" : "-1");
    });
    slideThumb(seg, TIER_IDX[tier] != null ? TIER_IDX[tier] : 1);
  }

  async function postJSON(url, body) {
    var r = await fetch(url, {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    try { return await r.json(); } catch (e) { return { ok: false, error: NO_ANSWER }; }
  }

  // What a re-trust would bless, Autos first. "Review & re-trust" used to POST
  // the moment it was clicked, re-signing an out-of-band edit nobody had seen
  // (C126). When the payload carries `signed` (the last policy the dashboard
  // signed, verified against the sidecar hash) the review is the DIFF against
  // it — what the outside edit changed — plus the already-signed Autos that a
  // re-trust resumes; without one it lists every class tier off its shipped
  // default and every pattern-level tier.
  // `what` (optional) names a single edit about to be saved over an UNTRUSTED
  // policy: every save re-signs the whole file (permissions.py _save), so a
  // Clear or a class change there re-trusts the outside edit too.
  // "ignored": a key with stray spaces (o.invalid) never matches an approval,
  // so it is reviewed as what it is, not counted as an Auto that will run
  var CHANGE_RANK = { auto: 0, ask: 1, removed: 1, ignored: 1, never: 2 };
  function changeTier(o) { return o.invalid ? "ignored" : o.tier; }
  function ignoredNote(o) { return o.invalid ? " \u2014 ignored, never matches" : ""; }
  function own(o, k) { return !!o && Object.prototype.hasOwnProperty.call(o, k); }
  function patLabel(o) {
    return "pattern \u201c" + o.pattern + "\u201d" + (o.class_label ? " (" + o.class_label + ")" : "");
  }
  function retrustSummary(data, overrides, what) {
    var lines = [], resumed = [];
    var classes = (data && data.classes) || [];
    var signed = data && data.signed && typeof data.signed === "object" ? data.signed : null;
    if (signed) {
      var sc = signed.classes || {}, sp = signed.patterns || {}, now = {};
      classes.forEach(function (c) {
        var was = own(sc, c.id) ? sc[c.id] : c["default"];
        if (c.tier !== was)
          lines.push({ t: c.tier, s: c.label + ": " + tierWord(was) + " \u2192 " + tierWord(c.tier) });
        else if (c.tier === "auto") resumed.push(c.label + ": Auto");
      });
      (overrides || []).forEach(function (o) {
        now[o.pattern] = true;
        if (!own(sp, o.pattern))
          lines.push({ t: changeTier(o), s: patLabel(o) + ": " + tierWord(o.tier) + " (new)" +
                       ignoredNote(o) });
        else if (sp[o.pattern] !== o.tier)
          lines.push({ t: changeTier(o), s: patLabel(o) + ": " + tierWord(sp[o.pattern]) +
                       " \u2192 " + tierWord(o.tier) + ignoredNote(o) });
        else if (o.tier === "auto" && !o.invalid) resumed.push(patLabel(o) + ": Auto");
      });
      Object.keys(sp).forEach(function (k) {
        if (!own(now, k))
          lines.push({ t: "removed", s: "pattern \u201c" + k + "\u201d: removed (was " +
                       tierWord(sp[k]) + ")" });
      });
    } else {
      classes.forEach(function (c) {
        if (c.tier !== c["default"])
          lines.push({ t: c.tier, s: c.label + ": " + tierWord(c.tier) +
                       " (default " + tierWord(c["default"]) + ")" });
      });
      (overrides || []).forEach(function (o) {
        lines.push({ t: changeTier(o), s: patLabel(o) + ": " + tierWord(o.tier) + ignoredNote(o) });
      });
    }
    lines.sort(function (a, b) { return (CHANGE_RANK[a.t] || 0) - (CHANGE_RANK[b.t] || 0); });
    var autos = lines.filter(function (l) { return l.t === "auto"; }).length;
    var what_in = signed ? "the changes below" : "everything below";
    var head = (what
      ? "The policy file was changed outside the dashboard. " + what + " saves it, which " +
        "also re-trusts it and puts " + what_in + " into effect"
      : "The policy file was changed outside the dashboard. Re-trusting it puts " +
        what_in + " into effect") +
      (signed ? " (compared with the last policy the dashboard signed)" : "") +
      (autos ? " — including " + autos + " Auto (runs without asking)" : "") + ".";
    var body = lines.length ? lines.map(function (l) { return "\u2022 " + l.s; }).join("\n")
      : (signed ? "Nothing differs from the last signed policy."
                : "Nothing differs from the shipped defaults.");
    if (resumed.length)
      body += "\n\nAuto-run also resumes for what was already signed:\n" +
        resumed.map(function (r) { return "\u2022 " + r; }).join("\n");
    return head + "\n\n" + body + "\n\n" + (what ? "Save and re-trust?" : "Re-trust this policy?");
  }

  // Nothing can be saved over a file that cannot be read, and there is nothing
  // to review: say so at the control and read the policy again (it may be
  // readable by now) instead of asking for a save the server refuses.
  function unreadable(data, at, word) {
    if (!data || !/^unreadable/.test(String(data.policy_error || ""))) return false;
    note = { at: at, text: word + ": the policy file could not be read" };
    trustPanel(data).catch(function () {});
    return true;
  }

  // true when a save may go ahead: always over a trusted policy; over an
  // untrusted one only after the same review "Review & re-trust" shows (fail
  // closed — no confirm(), no save)
  function untrustedSaveOk(data, overrides, what) {
    if (!data || data.trusted !== false) return true;
    try { return typeof confirm === "function" && !!confirm(retrustSummary(data, overrides, what)); }
    catch (e) { return false; }
  }

  // what trustPanel(after) may fall back to: the policy as read, only when the
  // server did not say it saved, or found it changed
  function redraw(res, data) {
    return (!res || (res.ok === false && !res.stale)) && data && data.classes ? data : true;
  }

  // the Shortcuts card prints the tier each shortcut runs under: a saved
  // change to `key` (a class or a pattern; none = the whole file) that can be
  // theirs has it read them again
  function tellShortcuts(key) {
    if (key && String(key).indexOf("shortcuts-run") !== 0) return;
    if (typeof window.shortcutsRefresh === "function") window.shortcutsRefresh();
  }

  function wire(card, classes, data, overrides) {
    var d = doc(); if (!d) return;
    stored = {};
    classes.forEach(function (c) { stored[c.id] = c; });

    var retrust = card.querySelector("#tp-retrust");
    if (retrust) retrust.addEventListener("click", async function () {
      var ok = false;
      try { ok = typeof confirm === "function" && confirm(retrustSummary(data, overrides)); }
      catch (e) { ok = false; }
      if (!ok) return;                 // fail closed: no review, no re-trust
      hold();
      retrust.disabled = true;
      note = null;
      // E115: bind the re-trust to the file this review was built from; the
      // server refuses (409) if it changed since, and the re-render below
      // shows the new file for a fresh review
      var rr = null;
      try { rr = await postJSON("/api/permissions", { op: "retrust", sha: data && data.sha }); }
      catch (e) {}
      if (rr && rr.stale && typeof alert === "function") {
        try { alert("The policy file changed while you were reviewing it. Nothing was re-trusted — review it again."); }
        catch (e) {}
      } else if (!rr || rr.ok === false) {
        note = { at: "banner", text: "Not re-trusted: " + why(rr) };
      } else tellShortcuts();
      trustPanel(redraw(rr, data)).catch(function () {});
    });

    each(card.querySelectorAll(".tp-more"), function (b) {
      b.addEventListener("click", function () {
        var open = b.parentNode.classList.toggle("is-open");
        b.setAttribute("aria-expanded", open ? "true" : "false");
        b.textContent = open ? "Show less" : "Show all";
      });
    });

    each(card.querySelectorAll("[data-pclear]"), function (b) {
      var o = (overrides || [])[Number(b.getAttribute("data-pclear"))];
      if (!o) return;
      b.addEventListener("click", async function (ev) {
        // the second click of a double-click: the row it was aimed at is gone
        // and the next one has moved up under the pointer
        if (ev && ev.detail > 1) return;
        if (unreadable(data, "pattern:" + o.pattern, "Not cleared")) return;
        var rest = (overrides || []).filter(function (x) { return x !== o; });
        if (!untrustedSaveOk(data, rest, "Clearing “" + o.pattern + "”")) return;
        hold();
        b.disabled = true;
        note = null;
        var cr = null;
        try { cr = await postJSON("/api/permissions", { op: "clear_pattern", pattern: o.pattern,
                                                        sha: data && data.sha }); }
        catch (e) {}
        if (!cr || cr.ok === false) note = { at: "pattern:" + o.pattern, text: "Not cleared: " + why(cr) };
        else tellShortcuts(o.pattern);
        trustPanel(redraw(cr, data)).catch(function () {});
      });
    });

    each(card.querySelectorAll(".tp-row"), function (row) {
      var seg = row.querySelector(".tp-seg");
      if (!seg) return;
      each(seg.querySelectorAll("b[data-tier]"), function (b) {
        if (b.classList && b.classList.contains("tp-off")) return;   // floor-locked
        b.addEventListener("click", function () { onPick(row, seg, b, data, overrides); });
      });
      seg.addEventListener("keydown", function (ev) { onSegKey(ev, row, seg, data, overrides); });
    });
  }

  // keyboard for one segment: arrows / Home / End move focus between the
  // options the floor allows (the locked Auto is skipped); Space or Enter
  // picks the focused option through the same path as a click. A held key
  // (KeyboardEvent.repeat) never picks twice.
  function onSegKey(ev, row, seg, data, overrides) {
    if (!ev) return;
    var opts = [];
    each(seg.querySelectorAll("b[data-tier]"), function (b) {
      if (!(b.classList && b.classList.contains("tp-off"))) opts.push(b);
    });
    if (!opts.length) return;
    var d = doc();
    var cur = opts.indexOf(ev.target);
    if (cur < 0 && d) cur = opts.indexOf(d.activeElement);
    var k = ev.key, next = -1;
    if (k === "ArrowRight" || k === "ArrowDown") next = cur < 0 ? 0 : Math.min(opts.length - 1, cur + 1);
    else if (k === "ArrowLeft" || k === "ArrowUp") next = cur < 0 ? 0 : Math.max(0, cur - 1);
    else if (k === "Home") next = 0;
    else if (k === "End") next = opts.length - 1;
    else if (k === " " || k === "Spacebar" || k === "Enter") {
      if (ev.preventDefault) ev.preventDefault();
      if (ev.repeat || cur < 0) return;
      onPick(row, seg, opts[cur], data, overrides);
      return;
    } else return;
    if (ev.preventDefault) ev.preventDefault();
    opts.forEach(function (b, i) { b.setAttribute("tabindex", i === next ? "0" : "-1"); });
    try { opts[next].focus({ focusVisible: true }); } catch (e) {}   // the ring, after a mouse pick too
  }

  var stored = {};     // class id -> its row of the payload, .tier as the server last confirmed it
  var saving = {};     // class id -> true while its save is out
  async function onPick(row, seg, b, data, overrides) {
    var cls = row.getAttribute("data-class");
    var tier = b.getAttribute("data-tier");
    if (saving[cls] || tier === row.getAttribute("data-tier")) return;
    if (unreadable(data, "class:" + cls, "Not saved")) return;

    // over an untrusted policy this save re-signs the whole file — review first
    var untrusted = !!data && data.trusted === false;
    if (untrusted) {
      var after = {
        trusted: false,
        signed: data.signed,
        classes: ((data && data.classes) || []).map(function (c) {
          if (c.id !== cls) return c;
          var n = {}; for (var k in c) n[k] = c[k];
          n.tier = tier;
          return n;
        })
      };
      if (!untrustedSaveOk(after, overrides, "Setting this class to " + tierWord(tier))) return;
    }

    // first-ever Never: confirm (works in the WKWebView JS-dialog fix)
    if (tier === "never" && !neverAcked() && typeof confirm === "function") {
      if (!confirm("Hermes will be refused these actions automatically — set Never?")) {
        return;   // leave state untouched
      }
      markNeverAcked();
    }

    // optimistic
    setActive(seg, tier);
    row.setAttribute("data-tier", tier);
    note = null;                       // a new change: the last refusal is old news
    var card = doc() && doc().getElementById(CARD);
    if (card) {
      each(card.querySelectorAll(".tp-eb"), function (x) { if (x.textContent) x.textContent = ""; });
      each(card.querySelectorAll(".tp-note"), function (x) { if (x.remove) x.remove(); });
    }
    var eb = row.querySelector(".tp-eb");
    if (eb) eb.textContent = "";

    var res;
    saving[cls] = true;                // one save per rule at a time
    seg.setAttribute("aria-busy", "true");
    try { res = await postJSON("/api/permissions", { op: "set_class", "class": cls, tier: tier,
                                                     sha: data && data.sha }); }
    catch (e) { res = null; }
    delete saving[cls];
    seg.setAttribute("aria-busy", "false");

    if (res && res.stale) {
      // E115: the file changed since the review this save was approved on —
      // nothing was saved; re-render so the owner reviews the new file, with
      // the server's reason at the row
      if (res.error) note = { at: "class:" + cls, text: String(res.error) };
      trustPanel(true).catch(function () {});
      return;
    }
    if (!res || res.ok === false) {
      // back to what is stored, read now and not when the option was pressed
      setActive(seg, stored[cls].tier);
      row.setAttribute("data-tier", stored[cls].tier);
      var said = why(res);
      note = { at: "class:" + cls, text: said === HIT_ERROR || said === NO_ANSWER ? "Not saved: " + said : said };
      if (eb) eb.textContent = note.text;
      if (row.isConnected === false) trustPanel(true).catch(function () {});   // redrawn meanwhile
      return;
    }
    stored[cls].tier = tier;
    tellShortcuts(untrusted ? "" : cls);
    // the save re-signed the file: re-render without the untrusted banner
    if (untrusted || row.isConnected === false) { trustPanel(true).catch(function () {}); return; }
    // refresh header summary from the authoritative response
    updateSummary(res.classes);
  }

  function updateSummary(classes) {
    if (!classes || !classes.length) return;
    var d = doc(); if (!d) return;
    var card = d.getElementById(CARD);
    if (!card) return;
    var tiny = card.querySelector("h2 .tiny");
    if (!tiny) return;
    var counts = { auto: 0, ask: 0, never: 0 };
    classes.forEach(function (c) { if (counts[c.tier] != null) counts[c.tier]++; });
    tiny.textContent = counts.auto + " auto · " + counts.ask + " ask · " + counts.never + " never" +
      (customCount ? " · " + customCount + " custom" : "");   // a class change leaves patterns alone
  }

  // expose for the headless render harness / manual invocation
  window.trustPanel = trustPanel;
})();
