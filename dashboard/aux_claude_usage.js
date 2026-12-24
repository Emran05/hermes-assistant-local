// aux_claude_usage.js — "Claude Usage" widget renderers (P: Claude Max tracker).
//
// Auto-served at /aux_claude_usage.js. Loaded AFTER /expand.js and the other
// aux JS, so these map assignments win. Adds:
//   * WICONS.claude_usage       — bespoke two-tone gauge glyph (widgetIcon)
//   * RENDER.claude_usage       — compact widget body (current 5h window +
//                                 reset countdown + today + 7-day sparkline)
//   * EXPAND_RENDER.claude_usage — pop-out (5h block detail + reset, today/7-day
//                                 chart, per-model, per-project, block history,
//                                 ≈ API-equivalent cost, soft-cap setter).
//
// Reuses global helpers from index.html (esc, kfmt, fmtNum, statGrid, barRows,
// animate, HA) — all typeof-guarded so a headless render harness never throws.
// Motion (docs/plans/motion-system-2026-10.md §8.11): the pop-out's token
// totals count up once per open; the compact body, which the hub refreshes
// every 60 s, never moves. Gauge fills scale from the left, never a width.
// CLAUDE.md laws: zero emoji, bespoke SVG only, 12-hour time, esc() coercion.

(function () {
  "use strict";

  // ---- tiny helpers (guarded so headless eval can't throw) -----------------
  function E(s) { return (typeof esc === "function") ? esc(s) : String(s == null ? "" : s); }
  function KF(n) {
    if (typeof kfmt === "function") return kfmt(n || 0);
    n = +n || 0;                    // the page's own ladder, for a page without it
    for (var i = 0; n >= 1e3 && i < KU.length; i++) {
      var t = (n / Math.pow(1e3, i + 1)).toFixed(1);
      if (+t < 1000 || i === KU.length - 1) return t + KU[i];
    }
    return "" + n;
  }
  var KU = ["k", "M", "B", "T"];
  function NF(n) {
    if (typeof fmtNum === "function") return fmtNum(n == null ? 0 : n);
    return (+n || 0).toLocaleString();
  }
  function money(n) {
    n = +n;
    if (!isFinite(n)) n = 0;
    if (n >= 100) return "$" + Math.round(n).toLocaleString();
    return "$" + n.toFixed(2);
  }
  function t12(sec) {           // epoch seconds -> "3:45 PM" (12-hour)
    if (sec == null) return "";
    try {
      return new Date(sec * 1000).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
    } catch (e) { return ""; }
  }
  function dur(sec) {           // seconds -> "2h 10m"
    sec = Math.max(0, Math.round(sec || 0));
    var h = Math.floor(sec / 3600), m = Math.floor((sec % 3600) / 60);
    if (h > 0) return h + "h " + m + "m";
    if (m > 0) return m + "m";
    return sec + "s";
  }
  function sub(t) {
    return '<div style="font-size:12px;color:var(--muted);font-weight:500;margin:16px 0 8px">' + E(t) + "</div>";
  }
  // a gauge fill: full width, scaled from the left (compositor only); the
  // track's radius + overflow:hidden shape both ends
  function fill(pct, color) {
    return '<i style="display:block;height:100%;transform:scaleX(' + (pct / 100) + ');' +
      'transform-origin:left center;background:' + color + '"></i>';
  }
  function gaugeBar(pct, label, color) {
    pct = Math.max(2, Math.min(100, pct || 0));
    return '<div style="height:4px;border-radius:2px;background:var(--hairline);overflow:hidden;margin:4px 0 8px">' +
      fill(pct, color) + '</div>' +
      '<div class="w-sub" style="font-size:12px;margin-bottom:12px">' + E(label) + "</div>";
  }
  // ---- motion: the pop-out's count-ups ---------------------------------------
  // index.html's HA() is window.HermesAnim, or ANIM_NULL without aux_anim.js
  function ha() {
    try { if (typeof HA === "function") return HA(); } catch (e) {}
    return (typeof window !== "undefined" && window.HermesAnim) || null;
  }
  // KF in the FINAL value's unit on every frame ("0.4M" ... "1.2M", never a
  // "999.9k" on the way), so a counting number keeps one width; the last frame
  // is exactly KF(n), the text the pop-out renders when nothing moves
  function kfIn(n) {
    var fin = KF(n);
    var u = KU.indexOf(fin.slice(-1)), by = Math.pow(1e3, u + 1);
    return function (v) {
      return v === n ? fin : u < 0 ? "" + Math.round(v) : (v / by).toFixed(1) + KU[u];
    };
  }
  // up from 0, once per open: openPop builds a fresh body each time, and
  // nothing re-renders an open pop-out. Instant (the final text) whenever the
  // runtime is not live: either reduce switch, a hidden window, no anime yet.
  function countUp(items) {
    var H = ha();
    if (!H || typeof H.count !== "function") return;
    items.forEach(function (x, i) {
      if (!x.el || !(x.n > 0)) return;
      var f = kfIn(x.n);
      try {
        // the start value now, so no frame shows the final number first; any
        // instant path inside count() writes the final text before a paint
        if (typeof H.live === "function" && H.live()) x.el.textContent = f(0);
        H.count(x.el, x.n, { fmt: f, from: 0, delay: i * 0.06 });
      } catch (e) { x.el.textContent = f(x.n); }
    });
  }

  function famName(f) {
    f = String(f || "");
    return f ? (f.charAt(0).toUpperCase() + f.slice(1)) : "Other";
  }
  // the 7-day bars: the current day in --ink, the six before it one
  // neutral step (the Hub carries no accent at rest); a 12px mono day label under each, counted back from the day
  // the PAYLOAD was built (`gen`, its unix `generated`; the last entry is that
  // day) and not from the browser's clock, so a payload cached across midnight
  // is never labelled a day late. Static: the hub re-renders the
  // card every 60 s and nothing in it moves.
  function cuBars(arr, peak, accent, gen) {
    if (!arr || !arr.length) return "";
    var mx = peak || Math.max.apply(null, arr.concat([1])) || 1;
    var n = arr.length, bars = "", labs = "", now = (typeof gen === "number" && isFinite(gen) && gen > 0) ? new Date(gen * 1000) : new Date();
    for (var i = 0; i < n; i++) {
      var pv = mx > 0 ? Math.max(0, Math.min(1, arr[i] / mx)) : 0, last = i === n - 1;
      var col = last ? accent : "color-mix(in srgb,var(--ink) 22%,transparent)";
      bars += '<div style="flex:1;min-width:0;height:' + Math.max(6, Math.round(pv * 100)) + '%;border-radius:2px 2px 0 0;background:' + col + '"></div>';
      var dt = new Date(now.getFullYear(), now.getMonth(), now.getDate() - (n - 1 - i)), lab = "";
      try { lab = dt.toLocaleDateString([], { weekday: "narrow" }); } catch (e) {}
      labs += '<span style="flex:1;min-width:0;text-align:center;color:' + (last ? "var(--ink)" : "var(--faint)") + '">' + E(lab) + "</span>";
    }
    return '<div class="cu-spark" aria-hidden="true" style="min-width:0">' +
      '<div style="display:flex;align-items:flex-end;gap:4px;height:28px;border-bottom:1px solid var(--hairline)">' + bars + "</div>" +
      '<div style="display:flex;gap:4px;margin-top:4px;font-family:var(--mono);font-size:12px;line-height:16px">' + labs + "</div></div>";
  }

  // ---- bespoke widget icon: a usage gauge -----------------------------------
  if (typeof WICONS !== "undefined") {
    WICONS.claude_usage =
      '<path d="M3.5 17.5a8.5 8.5 0 0 1 17 0" stroke-linecap="round"/>' +
      '<path d="M12 17.5l4.4-5.6" stroke-linecap="round"/>' +
      '<circle cx="12" cy="17.5" r="1.5"/>';
  }
  // the pop-out's description line lives in index.html's WIDGET_DESC (one source)

  // ---- compact widget body --------------------------------------------------
  if (typeof RENDER !== "undefined") {
    RENDER.claude_usage = function (body, data, mslot) {
      var d = data || {};
      if (d.available === false) {
        body.innerHTML = '<div class="hint">' + E(d.reason || "No Claude Code logs found yet.") + "</div>";
        return;
      }
      var w = d.window || {}, t = d.today || {};
      // no accent at rest: today's bar is --ink, the gauge the one neutral meter
      var spark = d.spark || [], peak = d.day_peak || 0, accent = "var(--ink)",
        meterInk = "color-mix(in srgb,var(--ink) 40%,transparent)";

      var resetLine;
      if (w.active && w.reset_at) {
        resetLine = "resets " + t12(w.reset_at) + " · " + dur(w.reset_at - Date.now() / 1000) + " left";
      } else {
        resetLine = "window clear · a new prompt starts one";
      }
      if (mslot) mslot.textContent = (d.block_hours || 5) + "h window";

      var capPct = null;
      if (d.cap && d.cap > 0 && w.total != null) capPct = Math.min(100, Math.round(w.total / d.cap * 100));

      // figure + its unit on the left, the window's cost on the right; the
      // reset line under it; then one row on a hairline: today / 7-day /
      // today's cost as three labelled figures beside the 7-day bars, so the
      // card stays as tall as the tiles it shares a row with
      var h = "";
      h += '<div style="display:flex;align-items:baseline;gap:8px;margin:0">' +
        '<span class="num" style="font-size:28px;font-weight:500;letter-spacing:-.01em;line-height:32px;color:var(--ink)">' + KF(w.total || 0) + "</span>" +
        '<span class="w-sub" style="font-size:12px">tok this 5h</span>' +
        '<span class="num" style="margin-left:auto;font-weight:500;font-size:13px;color:var(--ink)">' + money(w.cost) + "</span></div>";
      h += '<div class="w-sub" style="font-size:12px;line-height:16px;display:flex;align-items:center;gap:8px;margin:4px 0 12px">' +
        '<span style="min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">' + E(resetLine) + "</span>" +
        (w.cache ? '<span class="num" style="margin-left:auto;white-space:nowrap" title="Cached context re-served each message — not new work, mostly free">+' + KF(w.cache) + " cache</span>" : "") + "</div>";

      if (capPct != null) {
        var cc = capPct >= 90 ? "var(--bad)" : capPct >= 70 ? "var(--warn)" : meterInk;
        h += '<div style="height:4px;border-radius:2px;background:var(--hairline);overflow:hidden;margin-bottom:4px">' +
          fill(capPct, cc) + '</div>' +
          '<div class="w-sub" style="font-size:12px;margin-bottom:12px">' + capPct + "% of your " + KF(d.cap) + " soft cap</div>";
      }

      var fig = function (lab, val) {
        return '<div style="min-width:0"><div class="w-sub" style="font-size:12px;line-height:16px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">' + lab + "</div>" +
          '<div class="num" style="font-size:13px;line-height:20px;font-weight:500;color:var(--ink);white-space:nowrap">' + val + "</div></div>";
      };
      h += '<div style="display:grid;grid-template-columns:minmax(0,3fr) minmax(0,2fr);gap:24px;align-items:end;padding-top:12px;border-top:1px solid var(--hairline);margin-top:auto">' +
        '<div style="display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:12px;align-self:start">' +
        fig("Today", KF(t.total || 0)) + fig("7-day", KF(d.week_total || 0)) +
        fig("Cost today", "≈" + money(t.cost || 0)) + "</div>" +
        cuBars(spark, peak, accent, d.generated) + "</div>";

      body.innerHTML = h;
    };
  }

  // ---- rich pop-out ---------------------------------------------------------
  if (typeof EXPAND_RENDER !== "undefined") {
    EXPAND_RENDER.claude_usage = function (el, d) {
      d = d || {};
      if (d.available === false) {
        el.innerHTML = '<div class="hint">' + E(d.reason || "No Claude Code session logs found.") + "</div>";
        return;
      }
      var w = d.window || {}, t = d.today || {}, wk = d.week || {}, accent = "var(--iris)";
      var h = "";

      // --- current 5-hour window hero ---
      var resetLine;
      if (w.active && w.reset_at) {
        resetLine = "Resets " + t12(w.reset_at) + " · " + dur(w.reset_at - Date.now() / 1000) + " remaining";
      } else {
        resetLine = "No active window — your next prompt opens a fresh 5-hour block";
      }
      h += '<div style="display:flex;align-items:baseline;gap:12px;margin:0 0 4px">' +
        '<span class="num" data-cu-count="window" style="font-size:28px;font-weight:500;letter-spacing:-.01em;line-height:32px;color:var(--ink)">' + KF(w.total || 0) + "</span>" +
        '<span style="font-size:13px;color:var(--muted)">tokens · 5-hour window</span>' +
        '<span class="num" style="margin-left:auto;font-weight:500;font-size:14px">' + money(w.cost) + "</span></div>";
      h += '<div class="w-sub" style="display:flex;align-items:center;gap:8px;font-size:12px;margin-bottom:12px">' +
        (w.active ? '<span class="livedot"></span>' : "") + E(resetLine) + "</div>";

      // --- rate-limit gauge: soft cap if set, else vs. own busiest block ---
      if (d.cap && d.cap > 0) {
        var cp = Math.min(100, Math.round((w.total || 0) / d.cap * 100));
        // a gauge is the one neutral meter; --iris stays on the daily chart's
        // today bar, the pop-out's one highlighted series
        var cc = cp >= 90 ? "var(--bad)" : cp >= 70 ? "var(--warn)" : "color-mix(in srgb,var(--ink) 40%,transparent)";
        h += gaugeBar(cp, KF(w.total || 0) + " / " + KF(d.cap) + " soft cap (" + cp + "%)", cc);
      } else if (d.block_peak) {
        var bp = Math.min(100, Math.round((w.total || 0) / d.block_peak * 100));
        h += gaugeBar(bp, "vs your busiest 5-hour block (" + KF(d.block_peak) + " tok) — no official Max cap published", "color-mix(in srgb,var(--ink) 40%,transparent)");
      }

      // --- window breakdown ---
      if (typeof statGrid === "function") {
        h += statGrid([
          ["Input", KF(w.in || 0)], ["Output", KF(w.out || 0)],
          ["Cache read", KF(w.cr || 0)], ["Cache write", KF(w.cc || 0)],
          ["Messages", NF(w.msgs || 0)], ["≈ Cost", money(w.cost)],
        ]);
      }

      // --- today vs 7-day ---
      h += sub("Today vs last 7 days");
      if (typeof statGrid === "function") {
        // wrapped so the two token totals can be found again for the count-up:
        // statGrid renders one .num per pair, in this order (0 today, 3 7-day)
        h += '<div class="cu-totals">' + statGrid([
          ["Today tok", KF(t.total || 0)], ["Today ≈", money(t.cost)], ["Today msgs", NF(t.msgs || 0)],
          ["7-day tok", KF(wk.total || 0)], ["7-day ≈", money(wk.cost)], ["7-day msgs", NF(wk.msgs || 0)],
        ]) + "</div>";
      }

      // --- 7-day daily bar chart ---
      var days = d.days || [];
      if (days.length) {
        var peak = Math.max.apply(null, days.map(function (x) { return x.total; }).concat([1]));
        h += sub("Daily tokens (7 days)");
        h += '<div style="display:flex;align-items:flex-end;gap:8px;height:92px;border-bottom:1px solid var(--hairline)">';
        days.forEach(function (x, i) {
          var hh = Math.max(3, Math.round((x.total / peak) * 100)), last = i === days.length - 1;
          h += '<div class="cu-bar" title="' + E(x.date + " · " + KF(x.total) + " tok") + '" style="flex:1;height:' + hh +
            "%;border-radius:2px 2px 0 0;transform-origin:bottom;background:" +
            (last ? accent : "color-mix(in srgb,var(--ink) 22%,transparent)") + '"></div>';
        });
        h += "</div>";
        h += '<div style="display:flex;gap:8px;margin-top:4px;font-family:var(--mono)">';
        days.forEach(function (x) {
          var dt = new Date((x.date || "") + "T00:00");
          var lab = isNaN(dt.getTime()) ? "" : dt.toLocaleDateString([], { weekday: "short" });
          h += '<div style="flex:1;text-align:center;font-size:12px;color:var(--muted)">' + E(lab) + "</div>";
        });
        h += "</div>";
      }

      // --- per-model ---
      var models = d.models || [];
      if (models.length && typeof barRows === "function") {
        h += sub("By model (7 days)");
        h += barRows(models.map(function (m) {
          return { label: famName(m.family), val: m.total, sub: money(m.cost) };
        }), 96, 60);
      }

      // --- per-project ---
      var projs = d.projects || [];
      if (projs.length && typeof barRows === "function") {
        h += sub("By project (7 days)");
        h += barRows(projs.map(function (p) {
          return { label: p.name, val: p.total, sub: money(p.cost) };
        }), 130, 56);
      }

      // --- block history ---
      var blocks = (d.blocks || []).slice().reverse();
      if (blocks.length) {
        h += sub("Recent 5-hour blocks");
        blocks.forEach(function (b) {
          var day = "";
          try { day = new Date(b.start * 1000).toLocaleDateString([], { month: "short", day: "numeric" }); } catch (e) {}
          h += '<div style="display:flex;align-items:center;gap:8px;padding:8px 0;border-bottom:1px solid var(--hairline);font-size:12px">' +
            (b.active ? '<span class="livedot"></span>' : '<span style="width:6px;flex:0 0 6px"></span>') +
            '<span class="num" style="width:128px;color:var(--muted)">' + E(day + " · " + t12(b.start) + "–" + t12(b.end)) + "</span>" +
            '<span class="num" style="font-weight:500;min-width:52px;text-align:right">' + KF(b.total) + "</span>" +
            '<span class="w-sub" style="flex:1;text-align:right;font-size:12px">' + NF(b.msgs) + " msgs · " + money(b.cost) + "</span></div>";
        });
      }

      // --- totals + cost caveat ---
      h += '<div class="w-sub" style="margin:12px 0 4px;font-size:12px">' +
        NF(d.sessions || 0) + " sessions · " + NF(d.messages || 0) +
        " assistant messages in the last " + (d.scan_days || 8) + " days</div>";
      h += '<div class="w-sub" style="font-size:12px;color:var(--muted);line-height:1.5;margin-bottom:12px;max-width:72ch">' +
        "Cost is <b>≈ API-equivalent</b> (published per-token prices) — your Max plan is a flat subscription, " +
        "so this is what the same tokens would bill on the API, not a charge. Max publishes no hard token limit; the " +
        "5-hour window above is the rolling reset Claude enforces.</div>";

      // --- optional soft-cap setter ---
      h += '<div style="display:flex;align-items:center;gap:8px;margin-bottom:4px">' +
        '<input id="cu-cap" placeholder="Soft cap (tokens / 5h)" ' +
        'style="flex:1;min-width:0" ' +
        'value="' + (d.cap ? E(d.cap) : "") + '">' +
        // a default button: the pop-out's one filled primary is its Ask
        '<button id="cu-cap-go">Save</button></div>';
      h += '<div class="w-sub" id="cu-cap-msg" role="status" style="font-size:12px;min-height:16px"></div>';

      el.innerHTML = h;

      // wire the soft-cap control
      var inp = el.querySelector("#cu-cap"), go = el.querySelector("#cu-cap-go"), msg = el.querySelector("#cu-cap-msg");
      if (go) {
        go.onclick = function () {
          var v = (inp.value || "").trim();
          var cap = v === "" ? null : parseInt(v.replace(/[,_\s]/g, ""), 10);
          if (v !== "" && (isNaN(cap) || cap < 0)) {
            if (msg) msg.textContent = "Enter a whole number of tokens (or clear to remove).";
            return;
          }
          // aria-disabled, not disabled: a disabled button drops the keyboard
          if (go.getAttribute("aria-disabled") === "true") return;
          go.setAttribute("aria-disabled", "true");
          if (msg) msg.textContent = "Saving…";
          var fail = function (t) { go.removeAttribute("aria-disabled"); if (msg) msg.textContent = t; };
          fetch("/api/claude_usage/config", {
            method: "POST", headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ cap: cap })
          }).then(function (r) { return r.json(); }).then(function (x) {
            go.removeAttribute("aria-disabled");
            if (x && x.ok) {
              if (msg) msg.textContent = cap ? ("Soft cap set to " + cap.toLocaleString() + " tokens per 5-hour window.") : "Soft cap cleared.";
            } else fail("Could not save the soft cap");
          }).catch(function () { fail("The dashboard did not answer"); });
        };
      }

      // the token totals: the 5-hour window, today, the last 7 days
      try {
        var tot = el.querySelectorAll ? el.querySelectorAll(".cu-totals .num") : [];
        countUp([
          { el: el.querySelector ? el.querySelector('[data-cu-count="window"]') : null, n: +w.total || 0 },
          { el: tot[0] || null, n: +t.total || 0 },
          { el: tot[3] || null, n: +wk.total || 0 }
        ]);
      } catch (e) {}

      // subtle reveal on the daily bars (the legacy animate() shim, fully guarded)
      try {
        if (typeof animate === "function") {
          var bars = el.querySelectorAll(".cu-bar");
          for (var i = 0; i < bars.length; i++) {
            animate(bars[i], { opacity: [0, 1], transform: ["scaleY(0.35)", "scaleY(1)"] },
              { duration: 0.5, delay: i * 0.035, easing: [0.2, 0.7, 0.3, 1] });
          }
        }
      } catch (e) {}
    };
  }
})();
