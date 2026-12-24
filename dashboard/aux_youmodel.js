// aux_youmodel.js — "Your model" Mind card (Proactive-Intelligence WS 1.1/1.2).
//
// Auto-served at /aux_youmodel.js, loaded after /expand.js.  Chains onto the
// Mind-extras entry point (window.mindExtras) exactly like aux_trust.js and
// renders one card (#mind-extra-youmodel) into #view-mind grouping the typed
// You-Model files — Goals / Now / Looking for / Interests / Preferences — plus
// the people/*.md cards.  Each §-entry is an editable card; every write goes
// through the existing gated memory API (/api/youmodel/add, /api/memory/save,
// /api/memory/create, /api/memory/delete) — this file owns zero storage.
//
// Reuses index.html globals (esc, HA, animate, revealStagger, sendMsg,
// setView, openChat), all typeof-guarded so a headless render harness never
// throws.  Zero emoji, line SVG only (stroke 1.5), 12-hour time, Motion One.

(function () {
  "use strict";

  // ---- self-hook: chain onto the existing Mind-extras entry point ----------
  var prev = window.mindExtras;
  window.mindExtras = async function () {
    if (typeof prev === "function") { try { await prev(); } catch (e) {} }
    YM.lastErr = null;                 // a new visit starts without the last one's reason
    try { await youModelPanel(); } catch (e) {}
  };

  // The exact chat seed the "Run onboarding" button sends (WS 1.2 entry point).
  var ONBOARD_SEED =
    "Run my You-Model onboarding interview using the you-model-onboarding skill: " +
    "first seed priors from what you already know about me (USER.md, our past sessions), " +
    "then interview me one question at a time — about 8 to 12 questions. After each answer, " +
    "propose the exact memory write and wait for my yes before saving it.";

  // ---- tiny helpers --------------------------------------------------------
  function doc() { return (typeof document !== "undefined") ? document : null; }
  function E(s) { return (typeof esc === "function") ? esc(s) : String(s == null ? "" : s); }
  // Motion goes through the runtime (docs/plans/motion-system-2026-10.md §6.5):
  // index.html's HA() is window.HermesAnim, or ANIM_NULL without aux_anim.js.
  // A() keeps animate()'s call shape (HA().legacy); the runtime lands the last
  // keyframe at once while EITHER reduce switch is on, the window is hidden or
  // the call is quiet. The load-time REDUCE flag it tested only saw the OS one.
  function ha() {
    try { if (typeof HA === "function") return HA(); } catch (e) {}
    return (typeof window !== "undefined" && window.HermesAnim) || null;
  }
  function A(node, kf, opt) {
    var H = ha();
    try { if (H) return H.legacy(node, kf, opt); if (typeof animate === "function") animate(node, kf, opt); } catch (e) {}
  }
  function each(list, cb) {
    if (!list) return;
    try { Array.prototype.slice.call(list).forEach(cb); } catch (e) {}
  }
  // 12-hour timestamp, e.g. "Jul 5, 11:43 PM" (the year when it is not this one)
  function ym12(ts) {
    var n = Number(ts);
    if (!isFinite(n) || n <= 0) return "";
    try {
      var d = new Date(n * 1000), o = { month: "short", day: "numeric" };
      if (d.getFullYear() !== new Date().getFullYear()) o.year = "numeric";
      return d.toLocaleDateString("en-US", o) + ", " +
        d.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit", hour12: true });
    } catch (e) { return ""; }
  }
  function nf(n) { return Number(n || 0).toLocaleString("en-US"); }

  // Why something failed, in words the owner can read: never an exception name
  // or an error code. `_none` = nothing came back.
  var WHY = { conflict: "Hermes updated it meanwhile", locked: "Hermes is writing to it",
              missing: "the file is no longer on disk", exists: "it already exists",
              bad_name: "that name is not allowed", too_big: "the text is too long",
              too_long: "the text is too long", too_many_files: "there are too many memory files" };
  function why(res) {
    if (res._none) return "the dashboard did not answer";
    var t = String(res.hint || WHY[res.error] || "").replace(/\.\s*$/, "");
    if (t) return t;
    t = String(res.error || "").replace(/ ?\(\w*(?:\.\w+|Error|Exception)\)/g, "");
    return / /.test(t) && !/\w(?:Error|Exception)\b/.test(t) && !/^internal:/.test(t) ? t : "the dashboard hit an error";
  }

  // A double-click acts once: a redraw between its clicks puts another row's
  // button (or Remove where Cancel was) under the second. Keyboard clicks have
  // detail 0.
  function again(e) { return !!(e && e.detail > 1); }

  // A template's comment starts with the name its section already carries.
  function hintText(label, hint) {
    var t = String(hint || ""), l = String(label || "").toLowerCase();
    if (l && t.toLowerCase().indexOf(l + " — ") === 0) {
      t = t.slice(l.length + 3);
      t = t.charAt(0).toUpperCase() + t.slice(1);
    }
    return t;
  }

  function isHint(s) {
    s = String(s || "").trim();
    return s.indexOf("<!--") === 0 && s.lastIndexOf("-->") === s.length - 3;
  }
  var DELIM = "\n§\n";   // "\n§\n" — must match aux_memory ENTRY_DELIM

  // ---- line SVG glyphs (stroke 1.5, currentColor) -------------------------
  function ic(kind, cls) {
    var G = {
      model: '<circle cx="12" cy="8" r="3.4"/><path d="M5.4 20a6.8 6.8 0 0 1 13.2 0" stroke-linecap="round"/>' +
        '<path d="M18.6 5.2l2 .6-.6 2M5.4 5.2l-2 .6.6 2" stroke-linecap="round" stroke-linejoin="round"/>',
      plus: '<path d="M12 5.5v13M5.5 12h13" stroke-linecap="round"/>',
      pencil: '<path d="M4 20l1-4L16.5 4.5a2.1 2.1 0 0 1 3 3L8 19l-4 1z" stroke-linejoin="round"/>' +
        '<path d="M14.5 6.5l3 3" stroke-linecap="round"/>',
      x: '<path d="M6.5 6.5l11 11M17.5 6.5l-11 11" stroke-linecap="round"/>',
      check: '<path d="M20 6.5L9.2 17.3 4.5 12.6" stroke-linecap="round" stroke-linejoin="round"/>',
      person: '<circle cx="12" cy="8.4" r="3.1"/><path d="M6 19.4a6.2 6.2 0 0 1 12 0" stroke-linecap="round"/>',
      spark: '<path d="M12 3.5l1.8 5.4 5.4 1.8-5.4 1.8L12 18l-1.8-5.5-5.4-1.8 5.4-1.8z" ' +
        'stroke-linejoin="round"/>'
    };
    return '<svg class="ymic ' + (cls || "") + '" viewBox="0 0 24 24" fill="none" stroke="currentColor" ' +
      'stroke-width="1.5" aria-hidden="true">' + (G[kind] || "") + "</svg>";
  }

  // ---- one-time CSS --------------------------------------------------------
  function injectCss() {
    var d = doc(); if (!d || d.getElementById("ymcss")) return;
    var s = d.createElement("style");
    s.id = "ymcss";
    s.textContent = [
      "#mind-extra-youmodel .ymic{width:16px;height:16px;flex:0 0 auto}",
      "#mind-extra-youmodel h2 .ymic{width:16px;height:16px;color:var(--muted)}",
      ".ym-top{display:flex;align-items:center;gap:12px;flex-wrap:wrap;margin-bottom:4px}",
      ".ym-top .ym-sub{font-size:13px;color:var(--muted);flex:1;min-width:180px;line-height:20px}",
      ".ym-onboard{position:relative;display:inline-flex;align-items:center;gap:8px;font:inherit;font-size:13px;line-height:20px;font-weight:500;",
      "padding:4px 12px;min-height:32px;border-radius:var(--radius-sm);cursor:pointer;color:var(--ink);",
      // a DEFAULT button (homogeneity pass: no soft-tinted primaries)
      "background:var(--field);",
      "border:1px solid var(--field-edge);transition-property:background-color;transition-duration:.15s;transition-timing-function:var(--ease-out)}",
      ".ym-onboard:hover{background:var(--chip)}",
      // 32px to the eye, 40px to the pointer (measured inside the 1px border)
      ".ym-onboard::after,.ym-btn::after{content:\"\";position:absolute;inset:-5px 0}",
      ".ym-empty{padding:24px 16px;text-align:center;background:var(--glass-2);border-radius:var(--radius-sm);",
      "display:flex;flex-direction:column;align-items:center;gap:12px;margin-bottom:12px}",
      ".ym-empty .t{font-size:13px;color:var(--ink);max-width:420px;line-height:20px}",
      ".ym-empty .bx{display:flex;gap:8px;flex-wrap:wrap;justify-content:center}",
      ".ym-sec{border-top:1px solid var(--hairline);padding:12px 0 16px}",
      ".ym-sec:first-of-type{border-top:none;padding-top:8px}",
      ".ym-sechead{display:flex;align-items:center;gap:8px;flex-wrap:wrap}",
      ".ym-sechead .lbl{font-size:13px;line-height:20px;font-weight:500;color:var(--ink);display:inline-flex;align-items:center;gap:8px}",
      ".ym-sechead .cnt{font-size:12px;color:var(--muted);font-variant-numeric:tabular-nums}",
      ".ym-meter{flex:0 1 112px;min-width:72px;height:4px;border-radius:2px;background:var(--hairline);",
      "overflow:hidden;position:relative;margin-left:auto}",
      // the fill scales from the left (compositor only, never a width); the
      // track's radius + overflow:hidden shape both ends, so the fill has none
      ".ym-meter i{position:absolute;inset:0;transform-origin:left center;transform:scaleX(var(--p,0));" +
        "background:color-mix(in srgb,var(--ink) 40%,transparent);transition:transform .3s ease}",
      ".ym-meter.warn i{background:var(--warn)}.ym-meter.bad i{background:var(--bad)}",
      ".ym-meter-n{font-size:12px;color:var(--muted);font-variant-numeric:tabular-nums;white-space:nowrap}",
      ".ym-hint{font-size:12px;color:var(--muted);margin:4px 0 8px;line-height:16px;max-width:72ch}",
      ".ym-rows{display:flex;flex-direction:column;gap:0}",
      ".ym-row{display:flex;align-items:flex-start;gap:8px;padding:8px 0;",
      "border-bottom:1px solid var(--hairline);transition:opacity .2s}",
      ".ym-row:last-child{border-bottom:none}",
      // 6px centres the first line against the 32px row buttons
      ".ym-row .t{flex:1;min-width:0;font-size:13px;line-height:20px;padding:6px 0;word-break:break-word;white-space:pre-wrap}",
      ".ym-row.saving{opacity:.5}",
      ".ym-row input,.ym-add input,.ym-ppl input{flex:1;min-width:0;font:inherit;font-size:13px;padding:4px 12px;",
      "min-height:32px;box-sizing:border-box;border-radius:var(--radius-sm);border:1px solid var(--field-edge);",
      "background:var(--field);color:var(--ink)}",
      ".ym-ib{position:relative;flex:0 0 auto;display:inline-flex;align-items:center;justify-content:center;width:32px;height:32px;",
      "min-height:32px;padding:0;border-radius:var(--radius-sm);border:0;background:transparent;color:var(--muted);cursor:pointer;",
      "transition-property:background-color,color,opacity;transition-duration:.15s;transition-timing-function:var(--ease-out)}",
      ".ym-ib::after{content:\"\";position:absolute;inset:-4px}",
      ".ym-ib:hover{background:var(--chip);color:var(--ink)}",
      ".ym-ib.del:hover{color:var(--bad-ink)}",
      // per-row actions: quiet until hover or keyboard focus (Edit and Remove
      // only: the Save and Cancel of an open editor stay)
      ".ym-row .ym-ib[data-edit],.ym-row .ym-ib[data-rm],.ym-prow .ym-ib[data-pedit],.ym-prow .ym-ib[data-pdel]{opacity:0}",
      ".ym-row:hover .ym-ib,.ym-row:focus-within .ym-ib,.ym-prow:hover .ym-ib,.ym-prow:focus-within .ym-ib{opacity:1}",
      ".ym-add{display:flex;align-items:center;gap:8px;margin-top:8px}",
      ".ym-btn{position:relative;font:inherit;font-size:13px;line-height:20px;font-weight:500;padding:4px 12px;min-height:32px;border-radius:var(--radius-sm);",
      "border:1px solid var(--field-edge);background:var(--field);color:var(--ink);cursor:pointer;",
      "white-space:nowrap;transition:background .15s}",
      ".ym-btn:hover{background:var(--chip)}",
      ".ym-ppl{display:flex;align-items:center;gap:8px;margin-top:8px;flex-wrap:wrap}",
      ".ym-ppl input.nm{flex:0 1 152px}",
      ".ym-prow{display:flex;align-items:flex-start;gap:8px;padding:8px 0;",
      "border-bottom:1px solid var(--hairline)}",
      ".ym-prow .pmain{flex:1;min-width:0}",
      ".ym-prow .pn{font-size:13px;line-height:20px;font-weight:500;color:var(--ink)}",
      ".ym-prow .pv{font-size:13px;line-height:20px;color:var(--muted);word-break:break-word}",
      ".ym-prow .pw{font-size:12px;line-height:16px;color:var(--muted);margin-top:4px}",
      ".ym-pta{width:100%;box-sizing:border-box;min-height:84px;resize:vertical;font-size:12px;line-height:1.5;",
      "font-family:var(--mono);padding:8px 12px;border-radius:var(--radius-sm);",
      "border:1px solid var(--field-edge);background:var(--field);color:var(--ink)}",
      // clear of the name above it, focus ring included
      ".ym-prow .ym-pta{margin-top:8px}",
      ".ym-err{color:var(--bad-ink);font-size:12px;line-height:16px;margin-top:8px}",
      ".ym-err:empty{margin:0}",
      ".ym-fail{display:flex;align-items:center;flex-wrap:wrap;gap:4px 8px;font-size:13px;line-height:20px;color:var(--muted)}",
      ".ym-skel{height:48px;border-radius:var(--radius-sm);margin:8px 0;",
      "background:linear-gradient(90deg,var(--glass-2),var(--glass),var(--glass-2));",
      "background-size:200% 100%;animation:ymsh 1.3s linear infinite}",
      "@keyframes ymsh{0%{background-position:200% 0}100%{background-position:-200% 0}}",
      "@media (prefers-reduced-motion:reduce){.ym-skel{animation:none}.ym-meter i{transition:none}}"
    ].join("\n");
    (d.head || d.body || d.documentElement).appendChild(s);
  }

  // ---- card mount ----------------------------------------------------------
  function mount(grid, bodyHtml, tinyText) {
    var d = doc(); if (!d) return null;
    var old = d.getElementById("mind-extra-youmodel");
    var s = d.createElement("section");
    s.className = "card glass span2" +
      (old && old.classList && old.classList.contains("set-legacy") ? " set-legacy" : "");
    s.id = "mind-extra-youmodel";
    s.innerHTML =
      "<h2>" + ic("model") + "Your model" +
      '<span class="tiny" style="margin-left:auto">' + E(tinyText || "") + "</span></h2>" +
      '<div class="body">' + bodyHtml + "</div>";
    // in the old card's own place: re-homing it from the grid would drop the
    // focus a second time and move the panel under the reader
    if (old && old.parentNode && old.parentNode.replaceChild) old.parentNode.replaceChild(s, old);
    else { if (old && old.remove) old.remove(); grid.appendChild(s); }
    return s;
  }

  // ---- data + entry point --------------------------------------------------
  var YM = { data: null, lastErr: null, drafts: {}, eds: [], saving: {} };
  var CARD = "mind-extra-youmodel";

  // a repaint hands the focus back to the same control, or to the card's
  // heading (aux_watchtower.js's keeper; without it this just draws)
  function keep(draw) {
    if (typeof window.hermesKeepFocus === "function") window.hermesKeepFocus(CARD, draw); else draw();
  }
  function focused() {                 // is the owner in this card at all?
    var d = doc(), c = d && d.getElementById(CARD), a = d && d.activeElement;
    return !!(c && a && c.contains && c.contains(a));
  }
  function focusIn(sel) {
    var d = doc(), c = d && d.getElementById(CARD), n = c && c.querySelector(sel);
    if (!n || n.disabled || !n.focus) return false;
    try { n.focus({ preventScroll: true }); } catch (e) {}
    return true;
  }

  // What is typed in the add fields, and in an open editor, outlives a repaint.
  // Read on every keystroke and redraw: coming back to Settings removes the card
  // (expand.js) before this module runs.
  function readDrafts() {
    var d = doc(), c = d && d.getElementById(CARD);
    if (!c || !c.querySelector || !c.querySelector(".ym-add")) return;
    YM.drafts = {};
    each(c.querySelectorAll(".ym-add"), function (a) {
      var i = a.querySelector("input"), b = a.querySelector("[data-addto]");
      if (i && b && i.value) YM.drafts[b.getAttribute("data-addto")] = i.value;
    });
    each(["nm", "nt"], function (k) {
      var i = c.querySelector(".ym-ppl ." + k);
      if (i && i.value) YM.drafts[k] = i.value;
    });
    YM.eds = [];
    each(c.querySelectorAll("[data-ed]"), function (n) {
      if (n._ed) { n._ed.text = n.value; YM.eds.push(n._ed); }
    });
  }
  function fillDrafts(card) {
    each(card.querySelectorAll(".ym-add"), function (a) {
      var i = a.querySelector("input"), b = a.querySelector("[data-addto]");
      var t = i && b && YM.drafts[b.getAttribute("data-addto")];
      if (t) i.value = t;
    });
    each(["nm", "nt"], function (k) {
      var i = YM.drafts[k] && card.querySelector(".ym-ppl ." + k);
      if (i) i.value = YM.drafts[k];
    });
  }

  // `again`: a re-read after the owner's own change. The card stays as it is
  // until the answer is there; the loading shell is for a first look.
  async function youModelPanel(again) {
    var d = doc(); if (!d) return;
    var grid = d.getElementById("view-mind");
    if (!grid) return;
    injectCss();
    if (!again) {
      readDrafts();
      keep(function () { mount(grid, '<div class="ym-skel"></div><div class="ym-skel"></div>', ""); });
    }
    var data;
    try {
      var r = await fetch("/api/youmodel", { cache: "no-store" });
      data = await r.json();
      if (r.status >= 400) data = null;
    } catch (e) { data = null; }
    if (again) readDrafts();
    // stored now, unless the field was typed in again meanwhile
    var sent = again && again.sent || {};
    each(Object.keys(sent), function (k) {
      if (String(YM.drafts[k] || "").trim() === sent[k]) delete YM.drafts[k];
    });
    if (!data || data.ok === false) { keep(function () { renderError(grid); }); return; }
    YM.data = data;
    keep(function () { render(grid, data); });
  }

  function renderError(grid) {
    var s = mount(grid,
      '<div class="ym-fail" role="alert"><span>Could not load your model</span>' +
      '<button class="ghost" id="ym-retry">Retry</button></div>', "");
    if (!s) return;
    var b = s.querySelector("#ym-retry");
    if (b) b.addEventListener("click", function () {
      try { b.focus({ preventScroll: true }); } catch (e) {}   // WebKit does not focus a clicked button
      youModelPanel().catch(function () {});
    });
  }

  // ---- render ---------------------------------------------------------------
  function meter(used, budget) {
    var pct = budget > 0 ? Math.min(100, Math.round(used / budget * 100)) : 0;
    var cls = pct >= 100 ? "bad" : (pct > 85 ? "warn" : "");
    return '<span class="ym-meter ' + cls + '"><i style="--p:' + (pct / 100) + '"></i></span>' +
      '<span class="ym-meter-n">' + nf(used) + " / " + nf(budget) + "</span>";
  }

  function render(grid, data) {
    var files = data.files || [], people = data.people || [];
    var tiny = data.filled + " of " + data.total + " areas · " +
      people.length + " " + (people.length === 1 ? "person" : "people");

    var h = '<div class="ym-top"><span class="ym-sub">What Hermes knows to think with — ' +
      "goals, current work, standing wants, interests, people. Yours to edit or delete, all local.</span>" +
      '<button class="ym-onboard" id="ym-onboard">Run onboarding</button></div>';

    if (data.empty) {
      h += '<div class="ym-empty">' +
        '<div class="t">Your model is empty — run onboarding so Hermes can start thinking for you.</div>' +
        '<div class="bx"><button class="ym-onboard" id="ym-onboard2">' +
        "Run onboarding</button>" +
        (files.some(function (f) { return !f.exists; })
          ? '<button class="ym-btn" id="ym-seed">Create the empty files</button>' : "") +
        "</div></div>";
    }

    files.forEach(function (f, fi) {
      var real = (f.entries || []).filter(function (e) { return !isHint(e); });
      h += '<div class="ym-sec" data-file="' + E(f.name) + '">' +
        '<div class="ym-sechead"><span class="lbl">' + E(f.label) + "</span>" +
        '<span class="cnt">' + (f.exists ? real.length + (real.length === 1 ? " entry" : " entries")
          : "not created yet") + "</span>" +
        (f.exists ? meter(f.char_used || 0, f.char_budget || 4000) : "") + "</div>" +
        '<div class="ym-hint">' + E(hintText(f.label, f.hint)) + "</div>" +
        '<div class="ym-rows">';
      real.forEach(function (t, i) {
        h += '<div class="ym-row" data-f="' + fi + '" data-i="' + i + '">' +
          '<span class="t">' + E(t) + "</span>" +
          '<button class="ym-ib" data-edit="1" title="Edit">' + ic("pencil") + "</button>" +
          '<button class="ym-ib del" data-rm="1" title="Remove">' + ic("x") + "</button></div>";
      });
      h += "</div>" +
        '<div class="ym-add"><input type="text" maxlength="2000" placeholder="Add to ' +
        E(f.label.toLowerCase()) + '" autocomplete="off">' +
        '<button class="ym-btn" data-addto="' + E(f.name) + '">Add</button></div></div>';
    });

    // People
    h += '<div class="ym-sec" id="ym-people"><div class="ym-sechead">' +
      '<span class="lbl">' + ic("person") + "People</span>" +
      '<span class="cnt">' + people.length + (people.length === 1 ? " card" : " cards") + "</span></div>" +
      '<div class="ym-hint">One card per person — relationship, what they care about, open threads. ' +
      "Lives in memories/people/.</div>" +
      '<div class="ym-rows" id="ym-prows">';
    people.forEach(function (p, i) {
      h += '<div class="ym-prow" data-p="' + i + '">' +
        '<div class="pmain"><div class="pn">' + E(personTitle(p)) + "</div>" +
        '<div class="pv">' + E(p.preview || "") + "</div>" +
        (p.mtime ? '<div class="pw">updated ' + E(ym12(p.mtime)) + "</div>" : "") + "</div>" +
        '<button class="ym-ib" data-pedit="' + i + '" title="Edit card">' + ic("pencil") + "</button>" +
        '<button class="ym-ib del" data-pdel="' + i + '" title="Delete card">' + ic("x") + "</button></div>";
    });
    h += "</div>" +
      '<div class="ym-ppl"><input class="nm" type="text" data-new="name" maxlength="60" placeholder="Name" autocomplete="off">' +
      '<input class="nt" type="text" data-new="note" maxlength="300" placeholder="Who they are to you" autocomplete="off">' +
      '<button class="ym-btn" id="ym-paddb">Add person</button></div></div>';

    h += '<div class="ym-err" id="ym-err" role="alert"></div>';

    var s = mount(grid, h, tiny);
    if (!s) return;
    wire(s, data);
    YM.saving = {};
    fillDrafts(s);
    reopen(s, data);
    readDrafts();
    // every write ends in refresh(), which rebuilds this card — so an error
    // reported a moment ago is shown again on the new card instead of being
    // wiped by it (2026-10-08 audit, P3 Frontend)
    if (YM.lastErr) showErr(YM.lastErr.msg, YM.lastErr.at);
    try {
      if (typeof revealStagger === "function")
        revealStagger(s.querySelectorAll(".ym-row,.ym-prow"), 28);
    } catch (e) {}
    A(s, { opacity: [0, 1], transform: ["translateY(8px)", "translateY(0)"] },
      { duration: 0.25, easing: "ease-out" });
  }

  // ---- error line ----------------------------------------------------------
  // One line, moved into the section it is about (`at`: a file name or
  // "people"), and there until the next change or write.
  function err(msg, at) {
    YM.lastErr = msg ? { msg: msg, at: at || "" } : null;
    showErr(msg, at);
  }
  function showErr(msg, at) {
    var d = doc(); if (!d) return;
    var e = d.getElementById("ym-err");
    if (!e) return;
    var c = d.getElementById(CARD);
    var host = msg && c && c.querySelector && (at === "people" ? c.querySelector("#ym-people")
      : at ? c.querySelector('[data-file="' + at + '"]') : c.querySelector(".body"));
    if (host && host.appendChild && e.parentNode !== host) host.appendChild(e);
    e.textContent = msg || "";
  }

  async function postJSON(url, body) {
    err("");               // a new write supersedes the last error (it is not re-shown)
    var r, j;
    try {
      r = await fetch(url, {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body)
      });
    } catch (e) { return { ok: false, _none: true }; }
    try { j = await r.json(); } catch (e) { j = null; }
    if (!j || typeof j !== "object") j = { ok: false };
    j._status = r.status;
    return j;
  }

  // Re-read after a change. `sels`: where the focus goes on, the first that is
  // there (null when the owner was not in the card); `sent`: {add field: its
  // text that is stored now}.
  function refresh(sels, sent) {
    return youModelPanel({ sent: sent }).then(function () {
      var a = doc().activeElement;
      if (focused() && a.value) return;    // typing on: it stays where it is
      if (sels && (focused() || !a || a === doc().body)) sels.some(focusIn);
    }).catch(function () {});
  }

  // ---- onboarding seed (WS 1.2 entry) ---------------------------------------
  function runOnboarding() {
    try {
      // the interview runs in the chat, which lives on the Agent page
      if (typeof openChat === "function") openChat();
      if (typeof sendMsg === "function") sendMsg(ONBOARD_SEED);
      else err("Chat isn’t available in this view.");
    } catch (e) { err("Could not open the chat."); }
  }

  // ---- writes (all through the gated memory API) -----------------------------
  function fileRow(name) {
    var fs = (YM.data && YM.data.files) || [];
    for (var i = 0; i < fs.length; i++) if (fs[i].name === name) return fs[i];
    return null;
  }

  // rebuild a typed file's content from its full entry list (template preserved)
  // i: the entry it was about; ed: the open editor of an edit; row: its row
  async function saveEntries(f, nextReal, i, ed, row) {
    // one save per file: a second one would carry the version the first replaces,
    // and the card would blame Hermes for it. Free again when the card is redrawn.
    if (YM.saving[f.name]) return;
    YM.saving[f.name] = true;
    if (row) row.classList.add("saving");
    var sec = '[data-file="' + f.name + '"] ', here = focused();
    var hints = (f.entries || []).filter(isHint);
    var all = hints.concat(nextReal);
    var res = await postJSON("/api/memory/save",
      { name: f.name, base_etag: f.etag, content: all.join(DELIM) });
    if (!res.ok) {
      if (res.error !== "conflict") {
        // nothing changed, so nothing is redrawn: an open editor keeps its text
        YM.saving[f.name] = false;
        if (row) row.classList.remove("saving");
        err(res.error === "locked" ? "Hermes is writing to " + f.name + " — try again in a moment."
          : "Could not save " + f.name + ": " + why(res) + ".", f.name);
        return;
      }
      // the editor is opened again on the new file, by reopen(): it says so there
      if (ed) ed[ed.del ? "done" : "clash"] = true;
      if (!ed || ed.del) err(reloaded(f.name), f.name);
      await refresh(here ? [sec + "[data-ed]", sec + ".ym-add input"] : null);
      return;
    }
    if (ed) ed.done = true;
    i = Math.min(i, nextReal.length - 1);
    refresh(here ? [sec + '[data-i="' + i + '"] [data-edit]', sec + ".ym-add input"] : null);
  }

  function reloaded(name) { return "Hermes updated " + name + " meanwhile — reloaded."; }

  async function addEntry(name, text, b) {
    var field = '[data-file="' + name + '"] .ym-add input', here = focused();
    b.disabled = true;
    var res = await postJSON("/api/youmodel/add", { file: name, text: text });
    if (!res.ok) {                       // the text stays in the field
      b.disabled = false;
      err("Not added: " + why(res) + ".", name);
      if (here) focusIn(field);
      return;
    }
    var sent = {}; sent[name] = text;
    refresh(here ? [field] : null, sent);
  }

  async function seedFiles() {
    var here = focused(), res = await postJSON("/api/youmodel/seed", {});
    if (!res.ok) err("Could not create the files: " + why(res) + ".");
    refresh(here ? ["#ym-seed", ".ym-add input"] : null);
  }

  // C127: the card's FILE name has to be ASCII (aux_memory's name rule), the
  // person's name does not. Accents fold to their base letter ("José García" ->
  // jose-garcia, not jos-garc-a), and a name with letters ASCII cannot spell —
  // Li Ming as 李明, Мария — gets a stable hash suffix instead of an empty slug
  // ("Give the person a name first") or a collision with every other name that
  // shares its Latin part. The name itself stays the card's first line.
  var SLUG_FOLD = { "ß": "ss", "æ": "ae", "œ": "oe", "ø": "o", "ł": "l", "đ": "d",
                    "ð": "d", "þ": "th", "ı": "i" };
  function nameHash(s) {                 // FNV-1a, 32 bit, 8 hex digits
    var h = 0x811c9dc5;
    for (var i = 0; i < s.length; i++) {
      h ^= s.charCodeAt(i);
      h = Math.imul(h, 0x01000193) >>> 0;
    }
    return ("0000000" + h.toString(16)).slice(-8);
  }
  function slugify(s) {
    var raw = String(s || "").trim();
    var low = raw.toLowerCase();
    try { low = low.normalize("NFKD").replace(/[\u0300-\u036f]/g, ""); } catch (e) {}
    low = low.replace(/[ßæœøłđðþı]/g, function (c) { return SLUG_FOLD[c] || c; })
      .replace(/['’]/g, "");
    var ascii = low.replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
    // anything left that is a letter or digit outside ASCII was dropped above
    var lossy = /[^\x00-\x7f]/.test(low.replace(/[\s\u2010-\u2015\u00b7.,;:!?()\[\]"“”«»]/g, ""));
    if (!lossy) return ascii.slice(0, 48).replace(/-+$/, "");
    var tag = nameHash(raw.normalize ? raw.normalize("NFC").toLowerCase() : raw.toLowerCase());
    return (ascii ? ascii.slice(0, 39).replace(/-+$/, "") + "-" : "person-") + tag;
  }
  // a card whose slug carries the hash shows the name from its first line
  function personTitle(p) {
    var sl = String(p && p.slug || "");
    var nm = String(p && p.preview || "").split(" — ")[0].trim();
    if (/-[0-9a-f]{8}$/.test(sl) && /[^\x00-\x7f]/.test(nm)) return nm;
    return sl;
  }

  async function addPerson(nameV, noteV) {
    var slug = slugify(nameV);
    if (!slug) { err("Give the person a name first.", "people"); focusIn(".ym-ppl .nm"); return; }
    var content = nameV.trim() + (noteV.trim() ? " — " + noteV.trim() : "");
    var here = focused();
    var res = await postJSON("/api/memory/create",
      { name: "people/" + slug + ".md", content: content });
    if (!res.ok) {                       // both fields keep their text
      if (res.error === "exists") err("A card for “" + nameV.trim() + "” already exists.", "people");
      else { err("Could not create the card: " + why(res) + ".", "people"); return; }
    }
    refresh(here ? [".ym-ppl .nm"] : null, res.ok ? { nm: nameV.trim(), nt: noteV.trim() } : null);
  }

  // the version of a card that is on disk now: the refusal carries it
  async function etagNow(res, name) {
    if (res.current && res.current.etag) return res.current.etag;
    try {
      var data = await (await fetch("/api/youmodel", { cache: "no-store" })).json();
      return (data.people || []).filter(function (x) { return x.name === name; })[0].etag;
    } catch (e) { return ""; }
  }

  async function savePerson(p, content, i, ed) {
    if (ed.busy || ed.done) return;      // a double-click is one save
    // after a conflict the next save writes over Hermes' newer card: asked for,
    // so the click that met the conflict can never be the one that replaces it
    if (ed.over && typeof confirm === "function" &&
        !confirm("Replace Hermes’ version of the card for “" + personTitle(p) + "” with your text?")) return;
    ed.busy = true;
    var here = focused(), res = await postJSON("/api/memory/save",
      { name: p.name, base_etag: ed.etag, content: content });
    ed.busy = false;
    if (res.ok) ed.done = true;
    else if (ed.gone) return;            // cancelled meanwhile: no text left to speak of
    if (!res.ok) {                       // the editor stays open with its text
      var tag = res.error === "conflict" ? await etagNow(res, p.name) : "";
      if (tag) {
        ed.etag = tag;
        ed.over = true;
        err("Hermes updated the card for “" + personTitle(p) + "” meanwhile. Your text is not saved yet; " +
            "saving again replaces Hermes’ version.", "people");
        return;
      }
      err("Could not save the card for “" + personTitle(p) + "”: " + why(res) + ".", "people");
      return;
    }
    refresh(here ? ['[data-pedit="' + i + '"]'] : null);
  }

  async function deletePerson(p, i) {
    if (typeof confirm === "function" &&
        !confirm("Move the card for “" + personTitle(p) + "” to the dashboard trash?")) return;
    var here = focused(), res = await postJSON("/api/memory/delete", { name: p.name });
    if (!res.ok) { err("Could not delete the card: " + why(res) + ".", "people"); return; }
    // to the card that took its place: Edit, never its Delete
    refresh(here ? ['[data-pedit="' + i + '"]', '[data-pedit="' + (i - 1) + '"]', ".ym-ppl .nm"] : null);
  }

  // ---- editors ---------------------------------------------------------------
  function realOf(f) { return (f.entries || []).filter(function (e) { return !isHint(e); }); }

  // Opens an entry's editor in its row. `ed` = {name, i, was, text?, clash?}: the
  // file, the entry and what it said (was null = a new entry), and, when it is
  // opened again after a redraw, what was typed.
  function editEntry(row, f, ed) {
    var i = ed.i, cur = ed.text == null ? ed.was : ed.text;
    // C128: an <input type=text> drops every newline from its value (the
    // HTML value-sanitisation rule), so editing a multi-line entry glued
    // its lines together on save. A multi-line entry edits in a textarea
    // whose value is set as a property; Enter adds a line, Cmd/Ctrl+Enter
    // saves. Single-line entries keep the one-line field.
    var multi = (cur + (ed.was || "")).indexOf("\n") >= 0;
    row.innerHTML = (multi
      ? '<textarea class="ym-pta" data-ed="1" maxlength="2000" style="flex:1;min-width:0"></textarea>'
      : '<input type="text" data-ed="1" maxlength="2000" value="' + E(cur) + '">') +
      '<button class="ym-ib ok" data-sv="1" title="Save">' + ic("check") + "</button>" +
      '<button class="ym-ib" data-cx="1" title="Cancel">' + ic("x") + "</button>";
    var inp = row.querySelector(multi ? "textarea" : "input");
    if (multi) inp.value = cur;
    inp._ed = ed;
    if (ed.text == null) try { inp.focus({ preventScroll: true }); inp.select(); } catch (e) {}
    function stop() {
      inp._ed = null;
      err("");                    // "your text is in its editor" ends with the editor
      refresh(['[data-file="' + f.name + '"] [data-i="' + i + '"] [data-edit]', '[data-file="' + f.name + '"] .ym-add input']);
    }
    function save() {
      var v = (inp.value || "").trim();
      // a lone "§" line (typeable now that the editor is a textarea) is the
      // file's entry delimiter: it would split this entry in two on save —
      // refused like /api/youmodel/add refuses it
      if (("\n" + v + "\n").indexOf(DELIM) >= 0) {
        err("An entry can\u2019t contain a line with only \u00a7 on it.", f.name);
        return;
      }
      if (!v && ed.was == null) { stop(); return; }      // a new entry with nothing in it
      var next = realOf(f);
      if (!v) next.splice(i, 1); else next[i] = v;
      ed.del = !v;                       // emptied: a remove, with no text to give back
      saveEntries(f, next, i, ed, row);
    }
    inp.addEventListener("keydown", function (e) {
      if (e.key === "Enter" && (!multi || e.metaKey || e.ctrlKey)) { e.preventDefault(); if (!e.repeat) save(); }
      if (e.key === "Escape") { e.preventDefault(); stop(); }
    });
    row.querySelector("[data-sv]").addEventListener("click", function (e) { if (!again(e)) save(); });
    row.querySelector("[data-cx]").addEventListener("click", stop);
  }

  // ed = {name, person, etag, text?}: the version of the card the text is about
  function editPerson(row, p, pi, ed) {
    row.innerHTML = '<div class="pmain"><div class="pn">' + E(personTitle(p)) + "</div>" +
      '<textarea class="ym-pta" data-ed="1"></textarea></div>' +
      '<button class="ym-ib ok" data-sv="1" title="Save">' + ic("check") + "</button>" +
      '<button class="ym-ib" data-cx="1" title="Cancel">' + ic("x") + "</button>";
    var ta = row.querySelector("textarea");
    ta.value = ed.text == null ? p.content || "" : ed.text;
    ta._ed = ed;
    if (ed.text == null) try { ta.focus({ preventScroll: true }); } catch (e) {}
    row.querySelector("[data-sv]").addEventListener("click", function (e) {
      if (!again(e)) savePerson(p, ta.value, pi, ed);
    });
    row.querySelector("[data-cx]").addEventListener("click", function () {
      ta._ed = null;
      ed.gone = true;
      err("");
      refresh(['[data-pedit="' + pi + '"]']);
    });
  }

  // After a redraw: every editor that was open is open again, with its text. An
  // entry is found by what it said, never by its place alone, so a save never
  // lands on another one; when it is gone, the text becomes a new entry.
  function reopen(card, data) {
    var eds = YM.eds;
    YM.eds = [];
    each(eds, function (ed) {
      if (ed.done) return;
      if (ed.person) {
        (data.people || []).forEach(function (p, pi) {
          var pr = p.name === ed.name && card.querySelector('[data-p="' + pi + '"]');
          if (pr) editPerson(pr, p, pi, ed);
        });
        return;
      }
      (data.files || []).forEach(function (f, fi) {
        if (f.name !== ed.name) return;
        var real = realOf(f), row = null, note = " Your text is still in its editor, not saved yet.";
        if (ed.was != null && real[ed.i] !== ed.was) ed.i = real.indexOf(ed.was);
        if (ed.was != null && ed.i >= 0)
          row = card.querySelector('.ym-row[data-f="' + fi + '"][data-i="' + ed.i + '"]');
        else {
          if (ed.was != null) {
            ed.clash = true;
            note = " That entry was changed or removed, so your text is in a new entry, not saved yet.";
          }
          ed.was = null;
          ed.i = real.length;
          row = doc().createElement("div");
          row.className = "ym-row";
          card.querySelector('[data-file="' + f.name + '"] .ym-rows').appendChild(row);
        }
        editEntry(row, f, ed);
        if (ed.clash) YM.lastErr = { msg: reloaded(f.name) + note, at: f.name };
        ed.clash = false;
      });
    });
  }

  // ---- wiring ----------------------------------------------------------------
  function wire(card, data) {
    var d = doc(); if (!d) return;
    card.addEventListener("input", function () { readDrafts(); if (YM.lastErr) err(""); });

    // again(): these move up under the second click of a double-click on Restore
    // in the card above, or on "Create the empty files"
    each(["ym-onboard", "ym-onboard2"], function (id) {
      var b = card.querySelector("#" + id);
      if (b) b.addEventListener("click", function (e) { if (!again(e)) runOnboarding(); });
    });
    var sb = card.querySelector("#ym-seed");
    if (sb) sb.addEventListener("click", function (e) {
      if (again(e)) return;
      sb.disabled = true;
      seedFiles();
    });

    // entry edit / remove
    each(card.querySelectorAll(".ym-row"), function (row) {
      var fi = parseInt(row.getAttribute("data-f"), 10);
      var i = parseInt(row.getAttribute("data-i"), 10);
      var f = (data.files || [])[fi];
      if (!f) return;
      var eb = row.querySelector("[data-edit]");
      if (eb) eb.addEventListener("click", function (e) {
        if (!again(e)) editEntry(row, f, { name: f.name, i: i, was: realOf(f)[i] || "" });
      });
      var rb = row.querySelector("[data-rm]");
      if (rb) rb.addEventListener("click", function (e) {
        if (again(e)) return;
        var next = realOf(f);
        next.splice(i, 1);
        saveEntries(f, next, i, null, row);
      });
    });

    // add-entry composers
    each(card.querySelectorAll("[data-addto]"), function (b) {
      var name = b.getAttribute("data-addto");
      var inp = b.parentNode ? b.parentNode.querySelector("input") : null;
      function go() {
        var v = inp && (inp.value || "").trim();
        if (!v || b.disabled) return;
        addEntry(name, v, b);
      }
      b.addEventListener("click", go);
      if (inp) inp.addEventListener("keydown", function (e) {
        if (e.key === "Enter") { e.preventDefault(); if (!e.repeat) go(); }
      });
    });

    // people
    each(card.querySelectorAll("[data-pedit]"), function (b) {
      b.addEventListener("click", function (e) {
        var pi = parseInt(b.getAttribute("data-pedit"), 10), p = (data.people || [])[pi];
        if (!p || again(e)) return;
        var row = b.parentNode;
        if (p.truncated) { err("This card is large — edit it from the memory panel above.", "people"); return; }
        editPerson(row, p, pi, { name: p.name, person: true, etag: p.etag });
      });
    });
    each(card.querySelectorAll("[data-pdel]"), function (b) {
      b.addEventListener("click", function (e) {
        var pi = parseInt(b.getAttribute("data-pdel"), 10), p = (data.people || [])[pi];
        if (p && !again(e)) deletePerson(p, pi);
      });
    });
    var pb = card.querySelector("#ym-paddb");
    if (!pb) return;
    function goPerson(e) {
      if (again(e) || pb.disabled) return;
      var wrap = pb.parentNode;
      var nm = wrap.querySelector(".nm"), nt = wrap.querySelector(".nt");
      pb.disabled = true;   // addPerson refreshes; the button is rebuilt on render
      // ...except when the name is refused before any request (no refresh):
      // it used to stay disabled until the view was reopened (10-08 P3)
      Promise.resolve(addPerson(nm ? nm.value : "", nt ? nt.value : ""))
        .then(function () { pb.disabled = false; }, function () { pb.disabled = false; });
    }
    pb.addEventListener("click", goPerson);
    each(card.querySelectorAll(".ym-ppl input"), function (n) {
      n.addEventListener("keydown", function (e) {
        if (e.key === "Enter") { e.preventDefault(); if (!e.repeat) goPerson(); }
      });
    });
  }

  // expose for the headless render harness / manual invocation
  window.youModelPanel = youModelPanel;
  window.YM_ONBOARD_SEED = ONBOARD_SEED;
})();
