// aux_foryou.js — "For You" Agent-Inbox widget renderers (WS 1.5).
//
// Auto-served at /aux_foryou.js. Loaded AFTER /expand.js so these map
// assignments win. Adds:
//   * WICONS.foryou        — bespoke line compass glyph
//   * RENDER.foryou        — compact widget body: top ranked moves, each with
//                            its why-you line, suggested action, source link
//                            and Useful/Noise buttons (-> /api/foryou/react)
//   * EXPAND_RENDER.foryou — pop-out: the full ranked queue + reaction stats +
//                            a "personalize me" onboarding nudge when
//                            personalized:false
//
// Reuses index.html globals (esc, relTime, wireLinks, animate, askAbout) —
// all typeof-guarded so a headless render harness never throws.
// CLAUDE.md laws: zero emoji, bespoke SVG only, 12-hour times.
// NOTIFY-ONLY: this panel never pings anything; reactions only log.

(function () {
  "use strict";

  // ---- guarded helpers ------------------------------------------------------
  function E(s) { return (typeof esc === "function") ? esc(s) : String(s == null ? "" : s).replace(/[&<>"]/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]; }); }
  function T12(sec) {                     // epoch secs -> "3:45 PM"
    if (sec == null) return "";
    try { return new Date(sec * 1000).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" }); }
    catch (e) { return ""; }
  }
  function REL(sec) {                     // epoch secs -> "3h ago" (guarded)
    if (sec == null) return "";
    if (typeof relTime === "function") { try { return relTime(sec); } catch (e) {} }
    var d = Math.max(0, Date.now() / 1000 - sec);
    if (d < 3600) return Math.max(1, Math.round(d / 60)) + "m ago";
    if (d < 86400) return Math.round(d / 3600) + "h ago";
    return Math.round(d / 86400) + "d ago";
  }
  function WL(el) { if (typeof wireLinks === "function") { try { wireLinks(el); } catch (e) {} } }
  function sub(t) {
    return '<div style="font-size:12px;color:var(--muted);font-weight:500;margin:16px 0 4px">' + E(t) + "</div>";
  }

  // small inline SVG glyphs (bespoke, stroke = currentColor)
  // thumbs: a quiet glyph pair, not two outlined buttons on every row
  var IC_UP = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" aria-hidden="true"><path d="M7 10v10H4.5A1.5 1.5 0 0 1 3 18.5v-7A1.5 1.5 0 0 1 4.5 10zM7 10l4-7a2.5 2.5 0 0 1 2.5 2.5V9h5.2a2 2 0 0 1 2 2.3l-1.2 7a2 2 0 0 1-2 1.7H7" stroke-linecap="round" stroke-linejoin="round"/></svg>';
  var IC_DN = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" aria-hidden="true"><path d="M17 14V4h2.5A1.5 1.5 0 0 1 21 5.5v7a1.5 1.5 0 0 1-1.5 1.5zM17 14l-4 7a2.5 2.5 0 0 1-2.5-2.5V15H5.3a2 2 0 0 1-2-2.3l1.2-7A2 2 0 0 1 6.5 4H17" stroke-linecap="round" stroke-linejoin="round"/></svg>';
  var IC_ARROW = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" style="width:12px;height:12px;display:inline-block;vertical-align:-2px;margin-right:4px;color:var(--muted)"><path d="M5 12h14M13 6l6 6-6 6" stroke-linecap="round" stroke-linejoin="round"/></svg>';

  function reactBtns(mv) {
    var u = E(mv.url || "");
    if (mv.reaction) {
      return '<span class="fy-marked">marked ' + E(mv.reaction) + "</span>";
    }
    return '<button class="fy-react" data-url="' + u + '" data-re="useful" title="Useful — more like this" aria-label="Useful — more like this">' + IC_UP + "</button>" +
      '<button class="fy-react" data-url="' + u + '" data-re="noise" title="Noise — less like this" aria-label="Noise — less like this">' + IC_DN + "</button>";
  }

  function wireReacts(root) {
    if (!root || !root.querySelectorAll) return;
    var btns = root.querySelectorAll(".fy-react");
    for (var i = 0; i < btns.length; i++) {
      (function (btn) {
        btn.onclick = function (ev) {
          if (ev && ev.stopPropagation) ev.stopPropagation();
          var url = btn.getAttribute("data-url"), re = btn.getAttribute("data-re");
          if (!url || !re) return;
          btn.disabled = true;
          fetch("/api/foryou/react", {
            method: "POST", headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ url: url, reaction: re })
          }).then(function (r) { return r.json(); }).then(function (x) {
            var row = btn.parentNode;
            if (x && x.ok && row) {
              row.innerHTML = '<span class="fy-marked">marked ' + E(re) + " — tunes future picks</span>";
            } else { btn.disabled = false; }
          }).catch(function () { btn.disabled = false; });
        };
      })(btns[i]);
    }
  }

  // ---- one-time CSS (headline link grammar, matched to .news-item a) --------
  function fyCss() {
    var d = (typeof document !== "undefined") ? document : null;
    if (!d || d.getElementById("fycss")) return;
    var st = d.createElement("style");
    st.id = "fycss";
    st.textContent =
      ".fy-move{padding:8px 0;border-bottom:1px solid var(--hairline)}" +
      ".fy-list>.fy-move:first-child{padding-top:0}" +
      ".fy-title{color:var(--ink);text-decoration:none;font-weight:500;font-size:13px;line-height:20px;" +
      "transition-property:color;transition-duration:150ms;transition-timing-function:var(--ease-out,ease-out)}" +
      ".fy-title:hover{text-decoration:underline;text-underline-offset:2px;text-decoration-color:color-mix(in srgb,var(--ink) 35%,transparent)}" +
      ".fy-meta{display:flex;align-items:center;gap:8px;margin-top:0;min-height:24px}" +
      ".fy-src{font-size:12px;color:var(--muted);min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}" +
      ".fy-acts{margin-left:auto;display:flex;gap:4px;align-items:center;flex:none}" +
      // a pair of ghost glyph buttons: 24px plates 4px apart, 28x40 targets
      // that meet in the gap and never cover each other, shown on
      // the row's hover and for the keyboard (focus-within), never hover-only
      ".fy-react{position:relative;width:24px;height:24px;min-height:24px;padding:0;border:none;border-radius:6px;" +
      "background:transparent;color:var(--muted);display:inline-flex;align-items:center;justify-content:center;" +
      "opacity:0;transition-property:opacity,background-color,color,scale;transition-duration:.15s;" +
      "transition-timing-function:var(--ease-out,ease-out)}" +
      ".fy-react svg{width:16px;height:16px}" +
      ".fy-react::after{content:\"\";position:absolute;inset:-8px -2px}" +
      ".fy-move:hover .fy-react,.fy-move:focus-within .fy-react,.fy-react:focus-visible{opacity:1}" +
      ".fy-react:hover{background:var(--chip);color:var(--ink);border:none}" +
      // pressed / already marked: the neutral selected step (--chip + an
      // inset hairline), never an accent tint
      ".fy-react:active{background:var(--chip);color:var(--ink)}" +
      ".fy-react:disabled{opacity:1;background:var(--chip);box-shadow:inset 0 0 0 1px var(--hairline);color:var(--ink)}" +
      ".fy-marked{font-size:12px;color:var(--muted);white-space:nowrap}" +
      ".fy-note{font-size:12px;color:var(--muted);line-height:16px;padding-top:12px;max-width:72ch}" +
      // the note or the "moves · updated" line is the card's foot: on the
      // bottom edge (like a tile's foot), so a card stretched by a taller
      // neighbour reads list-then-foot instead of ending in a blank band
      ".w[data-id=\"foryou\"] .fy-foot{padding-top:12px}";
    (d.head || d.documentElement).appendChild(st);
  }

  function scoreBar(score, accent) {
    if (score == null) return "";
    var pct = Math.max(4, Math.min(100, Math.round(score * 100)));
    return '<div title="relevance ' + pct + '%" style="height:4px;border-radius:2px;background:var(--hairline);overflow:hidden;margin:8px 0 0;max-width:160px">' +
      '<i style="display:block;height:100%;width:100%;transform:scaleX(' + (pct / 100) + ');transform-origin:left center;background:' + accent + '"></i></div>';
  }

  function moveCard(mv, compact) {
    fyCss();
    // compact (the Hub card): a little tighter, so one more real pick fits
    var h = '<div class="fy-move">';
    // Plain ink, no underline — these are headlines in a card, exactly like
    // Tech News / News Feed (.news-item a). They were falling through to the
    // UA default link style (blue + underline), which made For You the only
    // widget on the deck that looked like a web page. Still clickable; the
    // underline comes back on hover so the affordance is not lost.
    h += '<div style="min-width:0"><a class="fy-title" href="#" data-url="' + E(mv.url || "") +
      '">' + E(mv.title || "(untitled)") + "</a></div>";
    if (mv.why_you) {
      h += '<div class="w-sub" style="font-size:12px;line-height:16px;margin-top:0;color:var(--muted)">' + E(mv.why_you) + "</div>";
    }
    if (mv.suggested_action) {
      h += '<div style="font-size:12px;line-height:16px;margin-top:4px;color:var(--ink);font-weight:500">' + IC_ARROW + E(mv.suggested_action) + "</div>";
    }
    h += '<div class="fy-meta">' +
      '<span class="fy-src">' + E(mv.source || "") + (mv.ts ? " · " + E(REL(mv.ts)) : "") + "</span>" +
      '<span class="fy-acts">' + reactBtns(mv) + "</span></div>";
    // a relevance meter on every row: the one neutral meter, no accent
    if (!compact) h += scoreBar(mv.score, "color-mix(in srgb,var(--ink) 40%,transparent)");
    h += "</div>";
    return h;
  }

  function nudge(full) {
    return '<div class="hint fy-note">' +
      "Generic picks for now — Hermes has no model of you yet. " +
      (full
        ? 'Run the onboarding interview so these become moves tied to your goals and people. <button id="fy-onboard" style="margin-top:8px;display:block;font-size:13px">Personalize me</button>'
        : "Complete onboarding to personalize.") +
      "</div>";
  }

  // ---- bespoke widget icon: a compass (find your move) ----------------------
  if (typeof WICONS !== "undefined") {
    WICONS.foryou =
      '<circle cx="12" cy="12" r="8.6"/>' +
      '<path d="M15.2 8.8l-1.7 4.4-4.4 1.7 1.7-4.4z" stroke-linejoin="round"/>';
  }
  // the pop-out's description line lives in index.html's WIDGET_DESC (one source)

  // ---- compact widget body ---------------------------------------------------
  if (typeof RENDER !== "undefined") {
    RENDER.foryou = function (body, data, mslot) {
      var d = data || {};
      if (d.available === false) {
        body.innerHTML = '<div class="hint">For You is unavailable</div>';
        return;
      }
      if (mslot) {
        mslot.textContent = d.building ? "thinking"
          : d.personalized ? (d.reasoned ? "personalized" : "matched") : "generic";
      }
      var moves = d.moves || [];
      if (d.building && !moves.length) {
        body.innerHTML = '<div class="hint">Reasoning over the latest world signal for you — first pass lands shortly</div>';
        return;
      }
      if (!moves.length) {
        body.innerHTML = '<div class="hint">' + E(d.note || "No moves matched your model this pass — the loop retries every 2 hours") + "</div>";
        return;
      }
      // Every pick the payload carries goes in the list; fyFit() then shows
      // as many as the card's height holds (never fewer than three), so a card
      // stretched by a taller neighbour fills with real picks instead of a
      // blank band, and the note sits directly under the last one shown.
      var h = '<div class="fy-list">';
      for (var i = 0; i < Math.min(FY_MAX, moves.length); i++) h += moveCard(moves[i], true);
      h += "</div>";
      if (!d.personalized) h += '<div class="w-foot fy-foot" style="margin-top:0;padding-top:0">' + nudge(false) + "</div>";
      else if (d.generated_at) h += '<div class="w-sub w-foot fy-foot" style="margin-top:0;font-size:12px;color:var(--muted)">' + E(d.count || moves.length) + " moves · updated " + E(T12(d.generated_at)) + "</div>";
      body.innerHTML = h;
      WL(body);
      wireReacts(body);
      fyWatch(body);
    };
  }

  // ---- fit the list to the card ------------------------------------------------
  // The card's height is its grid row's, usually set by a taller neighbour.
  // Phase 1 lays the list out with `contain:size` (so the picks add nothing to
  // the row's height) and a floor of the first three picks, letting it take
  // whatever height the row leaves; the picks that end inside that height are
  // the ones that fit. Phase 2 drops the rest and the containment, so the list
  // is exactly those picks and the note follows them. Measured, never guessed:
  // it holds for any widget order and width.
  var FY_MAX = 8, FY_MIN = 3;
  function fyFit(body) {
    var list = body && body.querySelector ? body.querySelector(".fy-list") : null;
    if (!list) return 0;
    var mv = list.children, n = mv.length, i;
    for (i = 0; i < n; i++) mv[i].style.display = "";
    if (n <= FY_MIN) { list.style.contain = ""; list.style.flex = ""; list.style.minHeight = ""; return n; }
    var top = list.getBoundingClientRect().top;
    var floor = mv[FY_MIN - 1].getBoundingClientRect().bottom - top;
    list.style.contain = "size"; list.style.flex = "1 1 auto"; list.style.minHeight = Math.ceil(floor) + "px";
    var room = list.getBoundingClientRect().height, k = 0;
    for (i = 0; i < n; i++) { if (mv[i].getBoundingClientRect().bottom - top <= room + 1) k = i + 1; else break; }
    k = Math.max(Math.min(FY_MIN, n), k);
    for (i = k; i < n; i++) mv[i].style.display = "none";
    list.style.contain = ""; list.style.flex = ""; list.style.minHeight = "";
    return k;
  }
  // re-fit when the card's size changes (a neighbour finished loading, the
  // window was resized); one observer per card, re-armed on each render
  function fyWatch(body) {
    var raf = (typeof requestAnimationFrame === "function") ? requestAnimationFrame : function (f) { return setTimeout(f, 0); };
    var card = body.closest ? body.closest(".w") : null;
    raf(function () { try { fyFit(body); } catch (e) {} });
    if (!card || typeof ResizeObserver !== "function") return;
    if (card.__fyRO) { try { card.__fyRO.disconnect(); } catch (e) {} }
    var last = "";
    card.__fyRO = new ResizeObserver(function () {
      var r = card.getBoundingClientRect(), key = Math.round(r.width) + "x" + Math.round(r.height);
      if (key === last) return;
      last = key;
      raf(function () {
        try { fyFit(body); } catch (e) {}
        var r2 = card.getBoundingClientRect(); last = Math.round(r2.width) + "x" + Math.round(r2.height);
      });
    });
    card.__fyRO.observe(card);
  }
  if (typeof window !== "undefined") window.__fyFit = fyFit;

  // ---- rich pop-out: the full Agent-Inbox queue -------------------------------
  if (typeof EXPAND_RENDER !== "undefined") {
    EXPAND_RENDER.foryou = function (el, d) {
      d = d || {};
      var moves = d.moves || [], rx = d.reactions || {};
      var h = "";
      h += '<div style="display:flex;align-items:baseline;gap:12px;margin:0">' +
        '<span class="num" style="font-size:28px;font-weight:500;letter-spacing:-.01em;line-height:32px;color:var(--ink)">' + moves.length + "</span>" +
        '<span style="font-size:13px;color:var(--muted)">move' + (moves.length === 1 ? "" : "s") + " for you</span>" +
        (d.generated_at ? '<span class="w-sub" style="margin-left:auto;font-size:12px">updated ' + E(T12(d.generated_at)) + " · " + E(REL(d.generated_at)) + "</span>" : "") +
        "</div>";
      h += '<div class="w-sub" style="font-size:12px;margin:4px 0;max-width:72ch">' +
        (d.personalized
          ? (d.reasoned ? "Ranked by your goals, projects and people — each with why it is for you."
            : "Matched to your model lexically" + (d.note ? " (" + E(d.note) + ")" : "") + ".")
          : "Not yet personalized — showing the raw top of the intel feed.") +
        ((rx.useful || rx.noise) ? " · feedback so far: " + (rx.useful || 0) + " useful / " + (rx.noise || 0) + " noise" : "") +
        "</div>";
      if (!d.personalized) h += nudge(true);
      if (moves.length) {
        h += sub(d.personalized ? "Your queue — do / meet / go" : "Top of the world feed");
        for (var i = 0; i < moves.length; i++) {
          var mv = moves[i];
          h += '<div class="fy-xmove" style="display:flex;gap:12px;padding:0">' +
            '<span class="num" style="flex:0 0 16px;text-align:right;color:var(--faint);font-size:12px;line-height:20px;padding-top:8px">' + (i + 1) + "</span>" +
            '<div style="flex:1;min-width:0">' + moveCard(mv, false) + "</div></div>";
          if (mv.matched_goal || mv.matched_person) {
            h += '<div style="margin:8px 0 8px 28px;display:flex;gap:4px;flex-wrap:wrap">' +
              (mv.matched_goal ? '<span class="w-sub" style="font-size:12px;line-height:16px;font-weight:500;background:var(--chip);border-radius:6px;padding:2px 8px;min-width:0;overflow-wrap:anywhere">goal: ' + E(mv.matched_goal) + "</span>" : "") +
              (mv.matched_person ? '<span class="w-sub" style="font-size:12px;line-height:16px;font-weight:500;background:var(--chip);border-radius:6px;padding:2px 8px;min-width:0;overflow-wrap:anywhere">person: ' + E(mv.matched_person) + "</span>" : "") +
              "</div>";
          }
        }
      } else {
        h += '<div class="hint" style="margin-top:8px">' + E(d.note || "Nothing in the queue yet") + "</div>";
      }
      h += '<div class="w-sub" style="font-size:12px;color:var(--muted);line-height:16px;margin-top:12px;max-width:72ch">' +
        "Moves queue here instead of pinging you — the loop re-reasons every ~2 hours and when fresh intel lands. " +
        "Useful/Noise tunes which sources and goals surface next. Nothing here acts on your behalf.</div>";

      el.innerHTML = h;
      WL(el);
      wireReacts(el);

      var ob = el.querySelector ? el.querySelector("#fy-onboard") : null;
      if (ob) {
        ob.onclick = function (ev) {
          if (ev && ev.stopPropagation) ev.stopPropagation();
          if (typeof askAbout === "function") {
            askAbout("Run my onboarding interview: ask me one question at a time about my goals, current projects, what I'm looking for, my interests, and the key people in my life — then save them to GOALS.md, NOW.md, LOOKING-FOR.md, INTERESTS.md and people cards in memory.", true);
            if (typeof closePop === "function") { try { closePop(); } catch (e) {} }
          } else {
            ob.textContent = "Open the chat and ask Hermes to run your onboarding interview.";
          }
        };
      }

      // subtle staggered reveal (Motion One, fully guarded)
      try {
        if (typeof animate === "function" && el.querySelectorAll) {
          var rows = el.querySelectorAll(".fy-xmove");
          for (var k = 0; k < rows.length; k++) {
            animate(rows[k], { opacity: [0, 1], transform: ["translateY(6px)", "translateY(0)"] },
              { duration: 0.4, delay: k * 0.04, easing: [0.2, 0.7, 0.3, 1] });
          }
        }
      } catch (e) {}
    };
  }
})();
