// aux_evals.js — "Test the model", the last row of Settings › Models.
//
// The row says what the last run found and when, and has the button that runs
// it again. Everything else is behind its chevron: which tests failed and why,
// the history, the schedule. The tests are the local eval suite (aux_evals.py):
// nine deterministic cases against the model that is already loaded.
//
// What never waits behind the chevron: results that could not be read (with
// Retry), a run in progress, a run that did not start or did not run, a last
// run that reported an error, why the button is off, a store that cannot be
// opened, and a schedule change that was refused while the fold was closed.
//
// PLACEMENT. aux_settings_shell.js builds its list and its panels ONCE from a
// PANELS array captured in its IIFE, and window.SETTINGS_PANELS is a read-out,
// not a hook, so a module cannot register a panel. This is a CARD, mounted
// DIRECTLY into #sec-models; it deliberately does NOT fall back to #view-mind
// (the shell's relocator sends an unknown id to sec-system, which would file
// the tests under System & Data).
//
// The history chart is aux_mind_drill.js's chart, structurally: same SVG
// idioms, same "nice" rounded y-max, same rounded-top bars, same sparse x-axis
// labels, same 14/30/60-day segmented control. Bars are pass rate per DAY
// (runs bucketed by local date, averaged); the line over them is that day's
// median case latency on its own right-hand scale.
//
// A BAR IS A MEASUREMENT, NOT A ROW COUNT. Two run shapes carry no verdict and
// must never pull a day's bar to the floor: a case that ERRORED never reached
// the model (so it is out of the denominator, and a run where every case
// errored contributes nothing at all), and a SKIPPED day — total 0, the reason
// in `error` — is a row saying the suite did not run. Either way the day is
// drawn as a GAP, which is what "we did not measure this" looks like; a zero
// bar would read as "the model failed everything".
//
// Design laws (CLAUDE.md): zero emoji, bespoke SVG only, 12-hour clock,
// tabular numerals on every number, esc() on every interpolation, explicit
// transition-property, >=40px targets, colours only through tokens all four
// palette blocks re-declare, and every global helper typeof-guarded so this
// file can be eval'd in a headless harness.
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
  function RM() {
    if (typeof REDUCE !== "undefined") return !!REDUCE;
    try {
      return !!(W.matchMedia && W.matchMedia("(prefers-reduced-motion:reduce)").matches);
    } catch (e) { return false; }
  }

  var CARD_ID = "mind-extra-evals";
  var PANEL_ID = "sec-models";
  var SEL = "#" + CARD_ID;

  var S = {
    data: null,      // the GET /api/evals payload
    loaded: false,
    err: "",         // the read that failed
    runErr: "",      // why Run now did not start: said beside the button
    saveErr: {},     // key -> why its save was refused, said beside its control
    queue: [],       // settings pressed while a save is out: sent after it
    sent: null,      // the settings patch that is out now
    days: 14,        // history range
    busy: false,     // a run was just started
    saving: false,
    saves: 0,        // saves answered: a read begun before one knows less than it
    readAt: 0,       // when /api/evals last answered
    notice: "",
    open: false,     // the fold: closed again each time the page is left
    passed: false    // the list of passed tests in it
  };

  // ---- pure formatters (exported for the headless harness) -----------------
  function num(n) {
    var v = Number(n);
    if (!isFinite(v)) return "—";
    return v.toLocaleString ? v.toLocaleString("en-US") : String(v);
  }

  function ms(n) {
    if (n == null || n === "") return "—";
    var v = Number(n);
    if (!isFinite(v) || v < 0) return "—";
    if (v < 1000) return Math.round(v) + " ms";
    return (Math.round(v / 100) / 10).toFixed(1) + " s";
  }

  // One scale for the stat colour AND the bar colour, so a green number can
  // never sit above an amber bar. 8/9 is the neutral bar: the drill's own
  // promotion threshold is 5/6, i.e. one case may fail without alarm.
  function rateTone(rate) {
    var r = Number(rate);
    if (!isFinite(r)) return "";
    if (r >= 1) return "ok";
    if (r >= 0.75) return "";
    if (r >= 0.5) return "warn";
    return "bad";
  }

  function clock(epoch) {
    var v = Number(epoch);
    if (!isFinite(v) || v <= 0) return "—";
    try {
      return new Date(v * 1000).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" });
    } catch (e) { return "—"; }
  }

  // "today at 1:04 PM" / "yesterday at …" / "Sep 3, 1:04 PM" (the year when it
  // is not this one) — 12-hour, always.
  var MN = ["Jan", "Feb", "Mar", "Apr", "May", "Jun",
            "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  function when(epoch, nowMs) {
    var v = Number(epoch);
    if (!isFinite(v) || v <= 0) return "never";
    var d, now;
    try {
      d = new Date(v * 1000);
      now = new Date(nowMs == null ? Date.now() : nowMs);
    } catch (e) { return "—"; }
    var same = function (a, b) {
      return a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth()
        && a.getDate() === b.getDate();
    };
    var y = new Date(now.getTime() - 86400000);
    if (same(d, now)) return "today at " + clock(v);
    if (same(d, y)) return "yesterday at " + clock(v);
    return MN[d.getMonth()] + " " + d.getDate() +
      (d.getFullYear() === now.getFullYear() ? "" : ", " + d.getFullYear()) + ", " + clock(v);
  }

  // Why something failed, in words the owner can read: never a raw exception
  // name (aux_memlayer.js's mapping).
  function plain(x) {
    var t = String(x == null ? "" : x).trim().replace(/\[Errno \d+\] /g, "");
    if (!t) return "not available";
    var m = /(?:^|[:—(] ?)(\w*(?:Error|Exception|Timeout|Expired)|RemoteDisconnected|IncompleteRead|BadStatusLine)\b/.exec(t);
    if (!m) return t;
    return /Timeout|Expired/.test(m[1]) ? "timed out"
      : /^(?:URL|Connection|Remote|Incomplete|BadStatus)/.test(m[1]) ? "no connection" : "not available";
  }
  // ...and for an action that failed, where "not available" would say nothing
  function plainAct(x) {
    var t = plain(x);
    return t === "not available" ? "the dashboard hit an error" : t;
  }

  function hhmm12(h, m) {
    var hr = Number(h), mi = Number(m);
    if (!isFinite(hr)) hr = 0;
    if (!isFinite(mi)) mi = 0;
    var ap = hr < 12 ? "AM" : "PM";
    var h12 = hr % 12; if (h12 === 0) h12 = 12;
    return h12 + ":" + (mi < 10 ? "0" : "") + mi + " " + ap;
  }

  function pad2(n) { return (n < 10 ? "0" : "") + n; }

  function dayKey(epoch) {
    var d = new Date(Number(epoch) * 1000);
    return d.getFullYear() + "-" + pad2(d.getMonth() + 1) + "-" + pad2(d.getDate());
  }

  // PURE: history rows -> one bucket per LOCAL DAY inside the range, oldest
  // first, with an entry for every day so the x-axis is a real calendar and a
  // gap reads as a gap rather than as a shorter bar.
  //
  // `total` is the MEASURED case count (total - errors), so a run that never
  // reached the model neither lowers the rate nor drags the latency line down;
  // a day with nothing measured gets rate null and is drawn as a gap.
  function bucketByDay(history, days, nowMs) {
    var out = [], by = {}, i;
    var now = new Date(nowMs == null ? Date.now() : nowMs);
    var start = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    start.setDate(start.getDate() - (days - 1));
    var first = start.getTime() / 1000;
    for (i = 0; i < (history || []).length; i++) {
      var r = history[i];
      if (!r || !isFinite(Number(r.ts)) || Number(r.ts) < first) continue;
      var k = dayKey(r.ts);
      if (!by[k]) {
        by[k] = { d: k, runs: 0, passed: 0, total: 0, lat: 0, latRuns: 0,
                  errored: 0, skipped: 0, last: null };
      }
      var tot = Number(r.total) || 0;
      var errs = Number(r.errors) || 0;
      var measured = Math.max(0, tot - errs);
      by[k].runs += 1;
      by[k].last = r;
      if (measured > 0) {
        by[k].passed += Number(r.passed) || 0;
        by[k].total += measured;
        by[k].lat += Number(r.median_latency_ms) || 0;
        by[k].latRuns += 1;
      } else if (tot > 0) { by[k].errored += 1; }   // every case errored
      else { by[k].skipped += 1; }                  // the scheduler skipped it
    }
    var cur = new Date(start.getTime());
    for (i = 0; i < days; i++) {
      var key = cur.getFullYear() + "-" + pad2(cur.getMonth() + 1) + "-" + pad2(cur.getDate());
      var b = by[key];
      out.push(b
        ? { d: key, runs: b.runs, rate: b.total ? b.passed / b.total : null,
            passed: b.passed, total: b.total,
            errored: b.errored, skipped: b.skipped,
            median: b.latRuns ? Math.round(b.lat / b.latRuns) : null,
            trigger: (b.last || {}).trigger || "" }
        : { d: key, runs: 0, rate: null, passed: 0, total: 0, errored: 0,
            skipped: 0, median: null, trigger: "" });
      cur.setDate(cur.getDate() + 1);
    }
    return out;
  }

  function dLabel(iso) {
    var p = String(iso || "").split("-");
    var m = MN[(+p[1]) - 1];
    return m ? (m + " " + (+p[2])) : String(iso || "");
  }

  function niceMax(raw) {
    var v = Number(raw);
    if (!isFinite(v) || v <= 0) return 1;
    var p = Math.pow(10, Math.floor(Math.log10(v))), mm = v / p;
    return (mm <= 1 ? 1 : mm <= 1.5 ? 1.5 : mm <= 2 ? 2 : mm <= 2.5 ? 2.5
      : mm <= 3 ? 3 : mm <= 4 ? 4 : mm <= 5 ? 5 : mm <= 7.5 ? 7.5 : 10) * p;
  }

  // ---- the history chart (aux_mind_drill.js's idioms) ----------------------
  function chartHTML(buckets) {
    var withRuns = (buckets || []).filter(function (b) { return b.rate !== null; });
    if (!withRuns.length) {
      var gaps = (buckets || []).filter(function (b) { return b.runs > 0; });
      return '<div class="evhint">' + (gaps.length
        ? "Nothing was measured in the last " + E(String((buckets || []).length)) +
          " days — every run was skipped or could not reach the model."
        : "No test runs recorded in the last " +
          E(String((buckets || []).length)) + " days") + "</div>";
    }
    // axis labels are HTML over the SVG (as Fuel's are), so they stay 12px on
    // screen at any chart width; the two y scales sit in fixed pixel gutters
    // beside the SVG (.evplot: 44px left, 48px right), never in scaled units
    var Wd = 620, H = 156, padL = 0, padR = 0, padT = 12, padB = 22;
    var pct = function (v) { return (v * 100).toFixed(3) + "%"; };
    var xat = function (v) { return "calc(44px + (100% - 92px) * " + v.toFixed(5) + ")"; };
    var ticks = "";
    var plotW = Wd - padL - padR, plotH = H - padT - padB, y0 = padT + plotH;
    var n = buckets.length, slot = plotW / n;
    var barW = Math.max(2, Math.min(22, Math.floor(slot - (n > 20 ? 2 : 8))));
    var latMax = niceMax(withRuns.reduce(function (a, b) {
      return Math.max(a, b.median || 0);
    }, 1));
    var labEvery = Math.max(1, Math.ceil(n / 8));   // 12px labels: at most 8 fit at 900 wide
    var dly = Math.min(40, Math.max(6, Math.round(620 / n)));
    var reduce = RM();

    function roundTop(x, y, w, h, r) {
      r = Math.min(r, h / 2, w / 2);
      return '<path d="M' + x + " " + (y + h) + "v" + (-(h - r)) + "a" + r + " " + r +
        " 0 0 1 " + r + " " + (-r) + "h" + (w - 2 * r) + "a" + r + " " + r + " 0 0 1 " +
        r + " " + r + "v" + (h - r) + 'z"';
    }

    var svg = '<svg class="evchart" viewBox="0 0 ' + Wd + " " + H +
      '" preserveAspectRatio="xMidYMid meet" width="100%" aria-hidden="true">';
    [0, 0.5, 1].forEach(function (f) {
      var gy = y0 - f * plotH;
      svg += '<line x1="' + padL + '" y1="' + gy + '" x2="' + (Wd - padR) + '" y2="' + gy +
        '" stroke="var(--hairline)" stroke-width="1"/>';
      if (f > 0) {
        ticks += '<span class="evtick evtick-y num" style="top:' + pct(gy / H) + '">' +
          Math.round(f * 100) + "%</span>";
        ticks += '<span class="evtick evtick-y evtick-r num" style="top:' + pct(gy / H) + '">' +
          Math.round(latMax * f / 1000 * 10) / 10 + "s</span>";
      }
    });

    // pass-rate bars
    buckets.forEach(function (b, i) {
      var cx = padL + slot * i + slot / 2, bx = cx - barW / 2;
      var lab = dLabel(b.d);
      if (i % labEvery === 0) {
        ticks += '<span class="evtick evtick-x num" style="left:' + xat(cx / Wd) + '">' +
          E(lab) + "</span>";
      }
      // runs but nothing measured (all-error or skipped) is a GAP, not a zero
      if (b.runs === 0 || b.rate === null) return;
      var h = Math.max(1.5, (b.rate || 0) * plotH);
      // a routine day is a neutral --ink step; only a day the owner should
      // notice (under three quarters passed) takes a status colour
      var t = rateTone(b.rate);
      var col = t === "warn" ? "var(--warn)"
        : (t === "bad" ? "var(--bad)" : "color-mix(in srgb,var(--ink) 45%,transparent)");
      var tip = lab + " · " + b.passed + "/" + b.total + " passed · median " +
        ms(b.median) + (b.runs > 1 ? " · " + b.runs + " runs" : "") +
        (b.errored ? " · " + b.errored + " could not reach the model" : "") +
        (b.skipped ? " · " + b.skipped + " skipped" : "");
      svg += '<g class="evgrow"' + (reduce ? "" : ' style="animation-delay:' + (i * dly) + 'ms"') +
        "><title>" + E(tip) + "</title>" +
        roundTop(bx, y0 - h, barW, h, 4) + ' fill="' + col + '"/></g>';
    });

    // median-latency line on the right-hand scale (only over days with runs)
    var pts = [];
    buckets.forEach(function (b, i) {
      if (b.rate === null || !isFinite(Number(b.median))) return;
      pts.push([padL + slot * i + slot / 2, y0 - (b.median / latMax) * plotH]);
    });
    if (pts.length > 1) {
      svg += '<path class="evline" d="M' + pts.map(function (p) {
        return (Math.round(p[0] * 10) / 10) + " " + (Math.round(p[1] * 10) / 10);
      }).join("L") + '" fill="none" stroke="var(--iris)" stroke-width="2" ' +
        'stroke-linecap="round" stroke-linejoin="round"/>';
    }
    pts.forEach(function (p) {
      svg += '<circle cx="' + (Math.round(p[0] * 10) / 10) + '" cy="' +
        (Math.round(p[1] * 10) / 10) + '" r="2.4" fill="var(--iris)"/>';
    });

    svg += '<line x1="' + padL + '" y1="' + y0 + '" x2="' + (Wd - padR) + '" y2="' + y0 +
      '" stroke="var(--hairline)" stroke-width="1"/></svg>';

    return '<div class="evlegend"><span><i style="background:color-mix(in srgb,var(--ink) 45%,transparent)"></i>Pass rate</span>' +
      '<span><i class="evline-key" style="background:var(--iris)"></i>Median time</span>' +
      "</div>" + '<div class="evplot">' + svg +
      '<div class="evticks" aria-hidden="true">' + ticks + "</div></div>" +
      // a bar takes a status colour only on a day to notice, so the legend
      // swatch alone would be a lie — say what the colours mean, once, in words
      '<p class="evcap">A bar is one day\'s pass rate. It turns amber when fewer ' +
      "than three quarters of the tests passed, and red below half. The line is that day's median " +
      "time per test on the right-hand scale. A day that was skipped, or one " +
      "where no test could reach the model, is left blank rather than drawn " +
      "as a zero.</p>";
  }

  function segHTML(days) {
    // a <b role=button tabindex> is a Tab stop in WebKit too, as on the Fuel
    // and Model Mix cards
    return '<span class="evseg" role="group" aria-label="Time range">' + [14, 30, 60].map(function (d) {
      return '<b role="button" tabindex="0" data-days="' + d + '" aria-label="' + d + ' days" aria-pressed="' +
        (d === days) + '"' + (d === days ? ' class="on"' : "") + ">" + d + "d</b>";
    }).join("") + "</span>";
  }

  // ---- styles --------------------------------------------------------------
  function CSS() {
    return "<style>" +
      // unslop pass (2026-12-21): 4px grid, sizes 12/13/14/28, weights 400/500
      // the row's label takes the focus when the control that had it is gone
      SEL + " h2{margin:0}" + SEL + " h2:focus{outline:none}" + SEL + " h2:focus-visible{outline:2px solid var(--iris);outline-offset:2px;border-radius:6px}" +
      SEL + " .evsum{font-variant-numeric:tabular-nums}" +
      // all passed is routine; a real shortfall is the palette's text shade
      SEL + " .evsum .is-warn{color:var(--warn-ink)}" + SEL + " .evsum .is-bad{color:var(--bad-ink)}" +
      SEL + " .evlede{margin:12px 0 0;font-size:13px;line-height:20px;" +
        "color:var(--muted);text-wrap:pretty;max-width:72ch}" +
      SEL + " .evmeta{margin:12px 0 0;font-size:12px;line-height:16px;color:var(--muted);font-variant-numeric:tabular-nums}" +
      // the fold's sections
      SEL + " .set-fold h3{margin:0;font-size:13px;line-height:20px;font-weight:500;color:var(--ink)}" +
      SEL + " .evsch{margin:24px 0 12px}" + SEL + " .evsch .evnote{margin:4px 0 0}" +
      // chart
      SEL + " .evhead{display:flex;align-items:center;justify-content:space-between;" +
        "gap:12px;margin:24px 0 4px}" +
      SEL + " .evseg{display:inline-flex;gap:0;padding:2px;border-radius:8px;" +
        "background:var(--field);border:1px solid var(--field-edge);flex:0 0 auto}" +
      // drawn as the page's own choices are (.set-seg): 32px, 26px items, 13px
      SEL + " .evseg b{position:relative;display:inline-flex;align-items:center;height:26px;font-size:13px;line-height:20px;font-weight:400;color:var(--muted);padding:0 12px;" +
        "border-radius:6px;cursor:pointer;user-select:none;" +
        "font-variant-numeric:tabular-nums;transition-property:color,background-color;" +
        "transition-duration:150ms;transition-timing-function:var(--ease-out,ease-out)}" +
      SEL + " .evseg b::after{content:'';position:absolute;inset:-7px 0}" +
      SEL + " .evseg b:hover{color:var(--ink)}" +
      SEL + " .evseg b:focus-visible{outline:2px solid var(--iris);outline-offset:2px}" +
      SEL + " .evseg b.on{color:var(--ink);background:var(--chip);" +
        "box-shadow:inset 0 0 0 1px var(--hairline)}" +
      SEL + " .evlegend{display:flex;gap:16px;margin:4px 0;font-size:12px;" +
        "color:var(--muted)}" +
      SEL + " .evlegend i{display:inline-block;width:8px;height:8px;border-radius:50%;" +
        "margin-right:4px;vertical-align:middle}" +
      SEL + " .evlegend i.evline-key{height:2px;width:12px;border-radius:1px}" +
      SEL + " .evplot{position:relative;margin:4px 0 0;padding:0 48px 0 44px}" +
      SEL + " .evchart{display:block;margin:0;overflow:visible}" +
      SEL + " .evticks{position:absolute;inset:0;pointer-events:none}" +
      SEL + " .evtick{position:absolute;font-size:12px;line-height:16px;" +
        "font-weight:400;white-space:nowrap;color:var(--muted);font-variant-numeric:tabular-nums}" +
      SEL + " .evtick-y{left:0;width:36px;text-align:right;transform:translateY(-50%)}" +
      SEL + " .evtick-y.evtick-r{left:auto;right:0;width:40px;text-align:left}" +
      SEL + " .evtick-x{bottom:0;transform:translateX(-50%)}" +
      SEL + " .evgrow{transform-origin:center bottom;animation:evgrow .4s var(--ease-out,cubic-bezier(.22,1,.36,1)) both}" +
      "@keyframes evgrow{from{transform:scaleY(0);opacity:0}to{transform:scaleY(1);opacity:1}}" +
      // per-case table
      SEL + " ul.evcases{list-style:none;margin:12px 0 0;padding:0}" +
      SEL + " .evpass{border-top:1px solid var(--hairline)}" + SEL + " .evpass ul.evcases{margin:0}" +
      SEL + " .evpass>summary{display:flex;align-items:center;gap:8px;min-height:40px;font-size:13px;line-height:20px;color:var(--muted);cursor:pointer;list-style:none}" +
      SEL + " .evpass>summary::-webkit-details-marker{display:none}" +
      SEL + " .evpass>summary:hover{color:var(--ink)}" +
      SEL + " .evpass>summary:focus-visible{outline:2px solid var(--iris);outline-offset:-2px;border-radius:6px}" +
      SEL + " .evpass>summary svg{width:16px;height:16px;fill:none;stroke:currentColor;stroke-width:1.5;stroke-linecap:round;stroke-linejoin:round}" +
      SEL + " .evpass[open]>summary svg{transform:rotate(90deg)}" +
      SEL + " ul.evcases li{display:grid;grid-template-columns:16px minmax(0,1fr) auto;" +
        "gap:4px 8px;align-items:start;padding:8px 0;border-top:1px solid var(--hairline)}" +
      SEL + " ul.evcases li .evmark{grid-row:1/span 2;margin-top:2px;width:16px;height:16px}" +
      SEL + " ul.evcases li b{font-size:13px;font-weight:500;color:var(--ink);min-width:0;" +
        "overflow-wrap:anywhere}" +
      SEL + " ul.evcases li .evms{font-size:12px;color:var(--muted);" +
        "font-variant-numeric:tabular-nums;white-space:nowrap}" +
      SEL + " ul.evcases li .evdetail{grid-column:2/span 2;font-size:12px;line-height:16px;" +
        "color:var(--muted);text-wrap:pretty;overflow-wrap:anywhere}" +
      SEL + " ul.evcases li.is-fail .evdetail{color:var(--bad-ink)}" +
      SEL + " ul.evcases li.is-error .evdetail{color:var(--warn-ink)}" +
      // the system warning tag: 20px, radius 6, 12px/500
      SEL + " ul.evcases li .evtag{display:inline-flex;align-items:center;box-sizing:border-box;min-height:20px;" +
        "font-size:12px;font-weight:500;line-height:16px;" +
        "color:var(--warn-ink);background:color-mix(in srgb,var(--warn) 12%,transparent);" +
        "border-radius:6px;padding:2px 8px;margin-left:8px;white-space:nowrap}" +
      // controls
      // the system button: 32px, its 40px target the ::after below
      SEL + " button.evb{position:relative;padding:4px 12px;border-radius:8px;font-size:13px;line-height:20px;font-weight:500;" +
        "cursor:pointer;border:1px solid var(--field-edge);background:var(--field);color:var(--ink);min-height:32px;" +
        "transition-property:background-color,opacity;transition-duration:150ms;transition-timing-function:var(--ease-out,ease-out)}" +
      SEL + " button.evb::after{content:'';position:absolute;inset:-5px 0}" +
      SEL + " button.evb:hover:not(:disabled):not([aria-disabled]){background:var(--chip)}" +
      // running: held, not disabled, so it keeps the focus; drawn as disabled is
      SEL + " button.evb[aria-disabled]{background:var(--field);color:var(--faint);border-color:var(--hairline);cursor:default}" +
      SEL + " .set-one .everr," + SEL + " .evrow .everr{margin:4px 0 0}" +
      // Retry beside "could not refresh": words in the line, its target 40px
      SEL + " .evre{position:relative;display:inline;min-height:0;margin:0 0 0 4px;padding:0;border:0;background:none;color:var(--ink);font:inherit;font-weight:500;text-decoration:underline;text-underline-offset:2px;cursor:pointer}" +
      SEL + " .evre::after{content:'';position:absolute;inset:-12px -8px}" +
      SEL + " .evrow{display:flex;align-items:center;justify-content:space-between;gap:16px;" +
        "padding:12px 0;min-height:40px;box-sizing:border-box;border-top:1px solid var(--hairline)}" +
      SEL + " .evrow .evl{min-width:0}" +
      SEL + " .evrow .evl b{display:block;font-size:13px;font-weight:500;color:var(--ink)}" +
      SEL + " .evrow .evl span{display:block;font-size:12px;line-height:16px;color:var(--muted);" +
        "text-wrap:pretty;margin-top:2px;max-width:72ch}" +
      // the shared switch (index.html .pf-tog/.wt-tog): 38x22 track, 18px knob
      // inset 2px, travel 16px; off = 20% ink track with a contrasting knob
      SEL + " .evsw{position:relative;flex:0 0 auto;width:38px;height:22px;min-height:0;border-radius:99px;" +
        "border:none;box-sizing:border-box;cursor:pointer;padding:0;" +
        "background:color-mix(in srgb,var(--ink) 20%,transparent);" +
        "transition-property:background-color;transition-duration:150ms;" +
        "transition-timing-function:var(--ease-out,ease-out)}" +
      SEL + " .evsw::after{content:'';position:absolute;top:2px;left:2px;width:18px;height:18px;" +
        "border-radius:50%;background:color-mix(in srgb,var(--ink) 72%,var(--glass));" +
        "transition-property:transform;transition-duration:150ms;" +
        "transition-timing-function:var(--ease-out,ease-out)}" +
      ':root[data-theme="light"] ' + SEL + ' .evsw:not([aria-checked="true"])::after{background:var(--glass)}' +
      "@media (prefers-color-scheme:light){:root:not([data-theme=\"dark\"]) " + SEL +
        ' .evsw:not([aria-checked="true"])::after{background:var(--glass)}}' +
      SEL + ' .evsw[aria-checked="true"]{background:var(--iris)}' +
      SEL + ' .evsw[aria-checked="true"]::after{transform:translateX(16px);background:var(--iris-ink,#fff)}' +
      SEL + " .evsw::before{content:'';position:absolute;inset:-9px -2px}" +
      SEL + " input.evtime,select.evsel{font:inherit;font-size:13px;min-height:32px;box-sizing:border-box;" +
        "padding:4px 12px;border-radius:8px;color:var(--ink);background:var(--field);" +
        "border:1px solid var(--field-edge);font-variant-numeric:tabular-nums}" +
      // WebKit's time field is 33px tall on its own: held to the select beside it
      SEL + " input.evtime{height:32px}" +
      SEL + " .evfoot{margin:16px 0 0;padding-top:12px;border-top:1px solid var(--hairline);" +
        "font-size:12px;line-height:16px;color:var(--muted);text-wrap:pretty}" +
      SEL + " .evfoot span{overflow-wrap:anywhere}" +
      // sentences at the card's foot keep a readable measure; the rule above the
      // last one still runs the card's width
      SEL + " .evfoot>span.evm{display:block;max-width:72ch}" +
      SEL + " .everr{max-width:72ch;margin:12px 0 0;font-size:12px;line-height:16px;color:var(--bad-ink);" +
        "text-wrap:pretty}" +
      SEL + " .evnote{max-width:72ch;margin:12px 0 0;font-size:12px;line-height:16px;color:var(--muted);" +
        "text-wrap:pretty}" +
      SEL + " .evhint{margin:12px 0;font-size:12px;line-height:16px;color:var(--muted)}" +
      SEL + " .evcap{margin:8px 0 0;font-size:12px;line-height:16px;color:var(--muted);" +
        "text-wrap:pretty;max-width:64ch}" +
      "@media (prefers-reduced-motion:reduce){" + SEL + " .evgrow{animation:none}" + SEL + " .evseg b{transition:none}}" +
      "</style>";
  }

  // ---- markup --------------------------------------------------------------
  var TICK = '<svg class="evmark" viewBox="0 0 16 16" aria-hidden="true">' +
    '<circle cx="8" cy="8" r="7" fill="none" stroke="var(--muted)" stroke-width="1.5"/>' +
    '<path d="M4.8 8.2 7 10.4l4.2-4.6" fill="none" stroke="var(--muted)" stroke-width="1.5" ' +
    'stroke-linecap="round" stroke-linejoin="round"/></svg>';
  var CROSS = '<svg class="evmark" viewBox="0 0 16 16" aria-hidden="true">' +
    '<circle cx="8" cy="8" r="7" fill="none" stroke="var(--bad)" stroke-width="1.5"/>' +
    '<path d="M5.4 5.4l5.2 5.2M10.6 5.4l-5.2 5.2" fill="none" stroke="var(--bad)" ' +
    'stroke-width="1.5" stroke-linecap="round"/></svg>';
  // the third state: the case never reached the model, so it is neither a tick
  // nor a cross — an amber "unmeasured", the same colour the bar scale uses.
  var BANG = '<svg class="evmark" viewBox="0 0 16 16" aria-hidden="true">' +
    '<circle cx="8" cy="8" r="7" fill="none" stroke="var(--warn)" stroke-width="1.5"/>' +
    '<path d="M8 4.6v4.2" fill="none" stroke="var(--warn)" stroke-width="1.5" ' +
    'stroke-linecap="round"/><circle cx="8" cy="11.4" r="1" fill="var(--warn)"/></svg>';

  var CHEV = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 6l6 6-6 6"/></svg>';
  var FOLD_ID = "evals-fold", NAME = "Test the model";

  function tone(passed, total) {
    if (!total) return "";
    return rateTone(passed / total);
  }

  function sw(act, on, label, disabled) {
    return '<button class="evsw" role="switch" data-act="' + E(act) + '" aria-checked="' +
      (on ? "true" : "false") + '" aria-label="' + E(label) + '"' +
      (disabled ? " disabled" : "") + "></button>";
  }

  function row(title, sub, control, k) {
    var bad = (k && S.saveErr[k]) || "";
    return '<div class="evrow"><div class="evl"><b>' + E(title) + "</b>" +
      (sub ? "<span>" + E(sub) + "</span>" : "") +
      (bad ? '<p class="everr" role="alert">' + E(bad) + "</p>" : "") + "</div>" + control + "</div>";
  }

  // real failures first, then the cases that could not be measured, then the
  // passes — the point of the table is what broke, and "we never got an answer"
  // is a different thing from "the answer was wrong".
  function caseRank(c) { return c.passed ? 2 : (c.error ? 1 : 0); }

  function casesHTML(results) {
    var rows = (results || []).slice();
    if (!rows.length) return "";
    rows.sort(function (a, b) { return caseRank(a) - caseRank(b); });
    var broke = rows.filter(function (c) { return !c.passed; }), fine = rows.filter(function (c) { return c.passed; });
    return (broke.length ? caseList(broke) : "") +
      (fine.length ? '<details class="evpass"' + (S.passed ? " open" : "") + '><summary data-act="passed">' + CHEV +
        (broke.length ? fine.length + " passed" : (fine.length === 1 ? "The one test passed" : "All " + fine.length + " passed")) +
        "</summary>" + caseList(fine) + "</details>" : "");
  }
  function caseList(rows) {
    return '<ul class="evcases">' + rows.map(function (c) {
      var cls = c.passed ? "is-pass" : (c.error ? "is-error" : "is-fail");
      return '<li class="' + cls + '">' +
        (c.passed ? TICK : (c.error ? BANG : CROSS)) +
        "<b>" + E(cap(c.label || c.case)) +
        (c.error && !c.passed ? '<span class="evtag">error</span>' : "") + "</b>" +
        '<span class="evms num">' + E(ms(c.latency_ms)) + "</span>" +
        '<span class="evdetail">' + E(c.detail && (c.error || /^case error: /.test(c.detail)) ? plain(c.detail) : c.detail || "") + "</span></li>";
    }).join("") + "</ul>";
  }

  function scheduleHTML(cfg, d) {
    var t = timeOf(cfg);
    var every = Number(cfg.days) === 1 ? "every day"
      : "every " + Number(cfg.days) + " days";
    return row("Run on a schedule",
               "The tests run " + every + " at " + hhmm12(cfg.at_hour, cfg.at_minute) +
               ", or at the first moment after that when the conditions below are met.",
               sw("enabled", !!cfg.enabled, "Run the tests on a schedule"), "enabled") +
      row("Time of day", "First attempt of the day",
          '<input class="evtime" type="time" data-k="time" value="' + E(t) +
          '" aria-label="Scheduled time">', "at_hour") +
      row("How often", "",
          '<select class="evsel" data-k="days" aria-label="How often">' +
          [1, 2, 3, 7, 14].map(function (n) {
            return '<option value="' + n + '"' + (Number(cfg.days) === n ? " selected" : "") +
              ">" + (n === 1 ? "Every day" : "Every " + n + " days") + "</option>";
          }).join("") + "</select>", "days") +
      row("Only on AC power",
          "On battery the tests are skipped and the day keeps being retried",
          sw("require_ac", !!cfg.require_ac, "Only run on AC power"), "require_ac") +
      row("Wake the model if it is asleep",
          "Off by default: the tests run only when the model is already loaded, so it " +
          "costs nothing until you are plugged in and using it. Waking never happens on " +
          "battery, whatever this is set to.",
          sw("wake_if_ac", !!cfg.wake_if_ac, "Wake the model on AC power"), "wake_if_ac");
  }

  // the stored settings with what was pressed and not answered yet on top, so
  // no repaint flips a control back while its save is on the way
  function shown(state, cfg) {
    var out = {};
    [cfg, state.sent].concat(state.queue || []).forEach(function (p) {
      for (var k in p || {}) out[k] = p[k];
    });
    return out;
  }

  function cap(t) { t = String(t == null ? "" : t); return t.charAt(0).toUpperCase() + t.slice(1); }

  // the row: its name, its second line and what follows it, then its controls
  function rowHTML(under, controls) {
    return '<div class="set-one"><div class="set-row-text"><h2 class="set-row-label">' + NAME + "</h2>" + under + "</div>" + controls + "</div>";
  }

  // what a run is doing: the server names the case by its id, the last run's
  // results have its words
  function doingHTML(d, notice) {
    var note = String(d.note || notice || ""), id = (/^case: (.+)$/.exec(note) || [])[1];
    var c = id && (d.results || []).filter(function (x) { return x.case === id; })[0];
    if (id) return "Running the tests" + (c && c.label ? ": " + E(c.label) : "…");
    return E(cap((note || "Running the tests").replace(/[.…]+$/, ""))) + "…";
  }

  // what the last run found, and when
  function resultHTML(d) {
    var last = d.last;
    // a store that cannot be opened has no history to be missing: say that
    // instead of "not run yet"
    if (!last) return d.store_error ? "Results unavailable" : "Not run yet";
    var total = Number(last.total) || 0, passed = Number(last.passed) || 0, errs = Number(last.errors) || 0;
    var at = " · " + E(when(last.ts));
    // a run with total 0 is the row the scheduler writes when it marked the day
    // done without running — say so, rather than showing "0 of 0 passed"
    if (total === 0) return "Skipped" + (last.error ? ": " + E(last.error) : "") + at;
    if (errs >= total) return '<span class="is-warn">No answer from the model</span>' + at;
    // the score is over what was actually measured, so what was not is said too
    var t = tone(passed, total - errs);
    return "<span" + (t === "warn" || t === "bad" ? ' class="is-' + t + '"' : "") + ">" +
      passed + " of " + (total - errs) + " tests passed</span>" + (errs ? ", " + errs + " got no answer" : "") + at;
  }

  function cardHTML(state) {
    state = state || {};
    var d = state.data;
    if ((!d && state.err) || (d && d.ok === false)) {
      return CSS() + rowHTML('<div class="set-row-sub evsum" role="status">Could not load the test results' +
        (d && d.error ? ": " + E(plain(d.error)) : "") + "</div>",
        '<button type="button" class="ghost" data-act="reload">Retry</button>');
    }
    if (!d) return CSS() + rowHTML('<div class="set-row-sub evsum evskel">Reading the last result…</div>', "");

    var cfg = shown(state, d.settings);
    var last = d.last;
    var total = last ? (Number(last.total) || 0) : 0;
    var errs = last ? (Number(last.errors) || 0) : 0;

    // ---- the row
    var going = state.busy || d.running;
    // wakeable: on AC power, nothing in the way, only the model is not loaded.
    // The press wakes it (force), and nothing else on this card does
    var wake = !going && !d.can_run && d.wakeable === true;
    var held = !going && !d.can_run && !wake;
    var under = '<div class="set-row-sub evsum">' + (going ? doingHTML(d, state.notice) : resultHTML(d)) + "</div>";
    if (held && d.reason) under += '<div class="set-row-sub evwhy" id="evals-why">Cannot run now: ' + E(d.reason) + "</div>";
    if (state.runErr) under += '<p class="everr" role="alert">' + E(state.runErr) + "</p>";
    if (!going && last && last.error && total > 0) under += '<p class="everr">Last run reported: ' + E(plain(last.error)) + "</p>";
    // the store itself, not a run: while this is set the scheduler holds off
    // entirely, because a run it cannot record would repeat every minute
    if (d.store_error) under += '<p class="everr">The test history could not be opened: ' +
      // sqlite's own words, without the exception's name in front of them
      E(String(d.store_error).replace(/^\w*(?:Error|Exception): /, "")) + " — scheduled runs are held until it can be written again.</p>";
    if (state.err) under += '<p class="everr" role="status">Could not refresh: the dashboard did not answer.' +
      '<button type="button" class="evre" data-act="reload">Retry</button></p>';
    // a refused change is said beside its control; with the fold closed, here
    var refused = state.open ? [] : Object.keys(state.saveErr || {});
    if (refused.length) under += '<p class="everr" role="alert">Schedule: ' + E(state.saveErr[refused[0]]) + "</p>";

    var run = '<button type="button" class="evb" data-act="run"' + (wake ? ' data-wake="1"' : "") +
      (going ? ' aria-disabled="true"' : held ? " disabled" + (d.reason ? ' aria-describedby="evals-why"' : "") : "") + ">" +
      (going ? "Running…" : wake ? "Wake and run" : "Run now") + "</button>";
    var more = '<button type="button" class="set-chev" data-act="more" aria-expanded="' + !!state.open + '" aria-controls="' + FOLD_ID +
      '" aria-label="More about ' + NAME + '">' + CHEV + "</button>";

    // ---- behind the chevron
    var fold = '<p class="evlede">Nine short tests of the model in use: six tool calls and three answer formats ' +
      "(strict JSON, a Markdown table, one sentence). No tool is really run and no model is switched.</p>";
    if (wake) fold += '<p class="evnote">The model is not loaded: Wake and run wakes it first, then runs the tests.</p>';
    if (last && total > 0) {
      fold += '<p class="evmeta">' + (last.trigger === "scheduled" ? "Scheduled run" : "Started by hand") +
        (errs < total ? ", median time per test " + E(ms(last.median_latency_ms)) : "") + "</p>";
      fold += casesHTML(d.results || []);
      if (errs > 0 && errs < total) fold += '<p class="evnote">' + E(String(errs)) + " of " + E(String(total)) +
        " tests could not reach the model and are not counted in the score.</p>";
    }
    fold += '<div class="evhead"><h3>History</h3>' + segHTML(state.days) + "</div>" +
      chartHTML(bucketByDay(d.history || [], state.days));
    // On battery: evals_gate() holds the schedule only while "Only on AC power"
    // is on, and no path wakes the model there
    fold += '<div class="evsch"><h3>Schedule</h3><p class="evnote">On battery no scheduled run starts unless you allow it below, and the model is never woken.</p></div>' +
      '<div class="evcfg">' + scheduleHTML(cfg, d) + "</div>";
    fold += '<p class="evfoot"><span class="evm">Results stay on this Mac, in <span>~/.hermes/dashboard/evals.db</span> (0600). ' +
      "The model menu's Drill keeps its own results: a run here never changes a drill badge.</span></p>";

    return CSS() + rowHTML(under, run + more) +
      '<div class="set-fold" id="' + FOLD_ID + '"' + (state.open ? "" : " hidden") + ">" + fold + "</div>";
  }

  // ---- data ----------------------------------------------------------------
  async function jget(url) {
    try {
      var r = await fetch(url, { cache: "no-store" });
      var j = await r.json();
      // a 500's {error} is not a history with no runs in it
      return r.ok === false ? null : j;
    } catch (e) { return null; }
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

  // true when it was answered; without an answer S.data is still the one before
  async function load() {
    var n = S.saves, j = await jget("/api/evals");
    if (!j || typeof j !== "object") {
      S.err = "The dashboard did not answer.";
      S.loaded = !!S.data;      // nothing read yet: Retry, or the next opening, reads again
      return false;
    }
    if (n !== S.saves && S.data && S.data.settings) j.settings = S.data.settings;
    S.data = j;
    S.err = (j.ok === false) ? "Could not load the test results" : "";
    S.loaded = j.ok !== false;
    S.readAt = Date.now();
    return true;
  }

  var pollTimer = null;

  function stopPoll() {
    if (pollTimer && typeof W.clearTimeout === "function") W.clearTimeout(pollTimer);
    pollTimer = null;
  }

  // Until the dashboard says that the run is over. A read without an answer says
  // nothing about it, and what S.data holds then is the state before the run.
  function poll() {
    stopPoll();
    if (typeof W.setTimeout !== "function") return;
    pollTimer = W.setTimeout(async function () {
      pollTimer = null;
      if (!(await load()) || S.data.running) { paint(); poll(); return; }
      S.busy = false;
      // a run that asked no case (its wake failed) left nothing in the history
      if (S.data.run_error) S.runErr = "Did not run: " + plainAct(S.data.run_error);
      paint();
    }, 5000);
  }

  async function runNow(force) {
    if (S.busy) return;
    S.busy = true;
    S.err = "";
    S.runErr = "";
    S.notice = "";
    paint();
    var j = await jpost("/api/evals/run", force ? { force: true } : {});
    if (!j || j.ok === false) {
      S.busy = false;
      S.runErr = "Did not start: " + (j ? plainAct(j.error || j.reason) : "the dashboard did not answer");
      // the model went to sleep since the card was read: offer the wake now
      if (j && j.wakeable === true && S.data) { S.data.can_run = false; S.data.wakeable = true; }
      paint();
      return;
    }
    S.notice = j.note || "";
    paint();
    poll();
  }

  // One save is out at a time. What is pressed meanwhile waits its turn, each
  // control on its own, so a refusal still stands beside the one it is about.
  async function save(patch) {
    var k = Object.keys(patch)[0];
    S.queue = S.queue.filter(function (p) { return !(k in p); }).concat([patch]);
    if (S.saving) return;
    S.saving = true;
    var errs = {};
    while (S.queue.length) {
      S.sent = S.queue.shift();
      k = Object.keys(S.sent)[0];
      var j = await jpost("/api/evals/settings", S.sent);
      S.sent = null;
      delete errs[k];
      if (j && j.ok !== false && j.settings && S.data) { S.data.settings = j.settings; S.saves++; }
      // the stored value goes back in the control
      else errs[k] = "Not saved: " + (j ? plainAct(j.error) : "the dashboard did not answer");
      S.saveErr = errs;
      if (S.open) renewSettings(); else paint();
    }
    S.saving = false;
  }

  function timeOf(cfg) { return pad2(Number(cfg.at_hour) || 0) + ":" + pad2(Number(cfg.at_minute) || 0); }
  // The time is saved when its field is left, or on Enter: a browser tab says
  // `change` at every digit. A time that is not complete is not saved.
  function saveTime(t) {
    var was = timeOf(shown(S, S.data && S.data.settings)), m = /^(\d\d):(\d\d)/.exec(t.value || "");
    if (!m) t.value = was;
    else if (m[0] !== was) save({ at_hour: +m[1], at_minute: +m[2] });
  }

  // ---- mount ---------------------------------------------------------------
  function wire(card) {
    if (!card || !card.querySelectorAll) return;

    Array.prototype.slice.call(card.querySelectorAll(".evseg b")).forEach(function (b) {
      b.onclick = function () {
        var n = +b.getAttribute("data-days");
        if (n && n !== S.days) { S.days = n; paint(); }
      };
      b.onkeydown = function (e) {
        if (e.key !== "Enter" && e.key !== " ") return;
        e.preventDefault();
        if (!e.repeat) b.click();
      };
    });

    Array.prototype.slice.call(card.querySelectorAll("button.evsw")).forEach(function (b) {
      b.onclick = function () {
        if (b.disabled) return;
        var k = b.getAttribute("data-act");
        var on = b.getAttribute("aria-checked") !== "true";
        b.setAttribute("aria-checked", on ? "true" : "false");   // optimistic
        var patch = {}; patch[k] = on;
        save(patch);
      };
    });

    var t = card.querySelector('input[data-k="time"]');
    if (t) {
      t.onblur = function () { saveTime(t); };
      t.onkeydown = function (e) { if (e.key === "Enter" && !e.repeat) saveTime(t); };
    }

    var sel = card.querySelector('select[data-k="days"]');
    if (sel) sel.onchange = function () { save({ days: parseInt(sel.value, 10) || 1 }); };

    // a key that is held presses once: a run that was refused turns the button
    // into the wake, and a switch would go back and forth
    Array.prototype.slice.call(card.querySelectorAll("button")).forEach(function (el) {
      el.onkeydown = function (e) { if (e.repeat && (e.key === "Enter" || e.key === " ")) e.preventDefault(); };
    });

    var b = card.querySelector('button[data-act="run"]');
    if (b) b.onclick = function (e) {
      var wake = b.hasAttribute("data-wake");
      // a refused run turns the button into the wake under the pointer: the
      // second click of a double-click on "Run now" is not a press of it
      if (wake && e && e.detail > 1) return;
      if (b.getAttribute("aria-disabled") !== "true") runNow(wake);
    };

    var rl = card.querySelector('button[data-act="reload"]');
    if (rl) rl.onclick = function () {
      try { rl.focus({ preventScroll: true }); } catch (e) {}   // WebKit does not focus a clicked button
      S.err = ""; S.loaded = false; mount().catch(function () {});
    };

    var ch = card.querySelector('button[data-act="more"]'), fold = card.querySelector(".set-fold");
    if (ch && fold) ch.onclick = function () {
      S.open = !S.open;
      ch.setAttribute("aria-expanded", S.open ? "true" : "false");
      fold.hidden = !S.open;
      if (Object.keys(S.saveErr).length) paint();   // it moves between the row and its control
    };
    var ps = card.querySelector("details.evpass");
    if (ps) ps.ontoggle = function () { S.passed = ps.open; };
  }

  var relocatedOnce = false;

  // The settings rows stay in the page through every repaint. A replaced time
  // field loses what is being typed in it, and a control replaced between the
  // press and the release loses the click: only words and values are renewed.
  function renewRows(old, now) {
    var a = null;
    try { a = D().activeElement; } catch (e) {}
    for (var i = 0; i < old.children.length; i++) {
      var r = old.children[i], n = now.children[i];
      var words = r.querySelector(".evl"), fresh = n.querySelector(".evl").innerHTML;
      if (words.innerHTML !== fresh) words.innerHTML = fresh;
      var c = r.querySelector("button,input,select"), to = n.querySelector("button,input,select");
      if (c.getAttribute("role") === "switch") c.setAttribute("aria-checked", to.getAttribute("aria-checked"));
      else if (c !== a || c.getAttribute("data-k") !== "time") c.value = to.value;
    }
  }
  function renewSettings() {
    var d = D(), el = d && d.getElementById(CARD_ID), old = el && el.querySelector(".evcfg");
    if (!old || !S.data) return;
    var now = d.createElement("div");
    now.innerHTML = scheduleHTML(shown(S, S.data.settings), S.data);
    renewRows(old, now);
  }
  // the whole card, around the rows that stay; false when there are none to
  // keep. What would come out the same is left alone: the fold's chart does not
  // draw itself in again at every poll, and a press on a button is not lost.
  function siblings(el) {
    return Array.prototype.filter.call(el.parentNode.childNodes, function (n) { return n !== el; });
  }
  function around(old, now) {
    // (the page's Tab listener writes a tabindex on every control: not a change)
    var say = function (list) { return list.map(function (n) { return n.outerHTML || n.nodeValue || ""; }).join("").replace(/ tabindex="0"/g, ""); };
    var was = siblings(old), next = siblings(now), body = old.parentNode;
    if (say(was) === say(next)) return;
    was.forEach(function (n) { body.removeChild(n); });
    var at = Array.prototype.indexOf.call(now.parentNode.childNodes, now);
    next.forEach(function (n, i) { if (i < at) body.insertBefore(n, old); else body.appendChild(n); });
  }
  function repaintAround(el, html) {
    var old = el.querySelector(".evcfg"), box = D().createElement("div");
    if (!old) return false;
    box.innerHTML = html;
    var now = box.querySelector(".evcfg");
    if (!now) return false;
    var fold = old.parentNode, fresh = now.parentNode;
    renewRows(old, now);
    around(old, now);
    fold.hidden = fresh.hidden;
    around(fold, fresh);
    return true;
  }

  function paint() {
    var d = D(); if (!d) return;
    var panel = d.getElementById(PANEL_ID);
    // No panel yet => wait. Deliberately NOT falling back to #view-mind: the
    // shell's relocator sends an id it does not know to sec-system, and the
    // eval suite belongs with the model, not with logs and backups.
    if (!panel) return;
    var body = panel.querySelector(".set-body") || panel;
    var el = d.getElementById(CARD_ID);
    if (!el) {
      el = d.createElement("section");
      el.id = CARD_ID;
      el.className = "card glass set-legacy";
      body.appendChild(el);
      if (typeof W.hermesCardStays === "function") W.hermesCardStays(el, body);
    } else if (el.parentNode !== body) {
      try { body.appendChild(el); } catch (e) {}
    }
    // the repaint replaces every control: the one that had the focus gets it
    // back, and the card's heading stands in when it is gone or disabled
    var had = false, focused = null;
    try {
      var a = d.activeElement;
      had = !!(a && a !== el && el.contains(a));
      if (had) ["data-k", "data-act", "data-days"].forEach(function (k) {
        var v = a.getAttribute(k);
        if (v && !focused) focused = "[" + k + '="' + v + '"]';
      });
    } catch (e) {}
    try {
      var html = cardHTML(S);
      if (!repaintAround(el, html)) el.innerHTML = html;
    } catch (e) { return; }
    wire(el);
    if (had) {
      try {
        var again = focused && el.querySelector(focused);
        if (!again || again.disabled || (again.closest(".set-fold") || {}).hidden) { again = el.querySelector("h2"); again.setAttribute("tabindex", "-1"); }
        if (again !== d.activeElement) again.focus({ preventScroll: true });
      } catch (e) {}
    }
    if (!relocatedOnce) {
      relocatedOnce = true;
      try { if (typeof W.settingsRelocate === "function") W.settingsRelocate(); } catch (e) {}
    }
  }

  var loading = false, watched = null;

  // What the card says (asleep, a run going) is true when it is read, so it is
  // read again each time its panel is opened: once, no timer, and the old card
  // stays until the answer is in. `opened` tells that from a Retry.
  async function mount(opened) {
    var d = D(), panel = d && d.getElementById(PANEL_ID);
    if (!panel) return;
    watchPanel(panel);
    if (loading) return;             // that read paints when it is back
    var again = opened === true && S.loaded && !panel.hidden && Date.now() - S.readAt > 2000;
    if (!S.loaded || again) {
      loading = true;
      if (!again || !d.getElementById(CARD_ID)) paint();   // the skeleton, so the panel is never empty
      try {
        // why an earlier press did not start is old news; why a run failed is
        // kept as long as the dashboard has it
        if (await load() && again && !S.busy && !S.data.run_error) S.runErr = "";
      } catch (e) { S.err = "Could not load the test results"; S.loaded = !!S.data; }
      loading = false;
    }
    paint();
    if (S.data && S.data.running && !pollTimer) { S.busy = true; poll(); }
  }
  // going from one Settings panel to this one mounts nothing: it is only shown
  function watchPanel(panel) {
    if (watched === panel || typeof W.MutationObserver !== "function") return;
    watched = panel;
    var opt = { attributes: true, attributeFilter: ["hidden"] }, view = D().getElementById("view-mind");
    try {
      new W.MutationObserver(function () { if (panel.hidden) shut(); else mount(true).catch(function () {}); }).observe(panel, opt);
      if (view) new W.MutationObserver(function () { if (view.hidden) shut(); }).observe(view, opt);
    } catch (e) {}
  }
  // the page was left: the next visit starts with the row alone. A time being
  // typed was left with it: a browser need not say blur for a hidden field.
  function shut() {
    if (!S.open && !S.passed) return;
    var t = D().querySelector("#" + CARD_ID + ' input[data-k="time"]');
    if (t) saveTime(t);
    S.open = S.passed = false;
    paint();
  }

  // chain window.mindExtras exactly like the other aux settings cards
  var prev = W.mindExtras;
  W.mindExtras = async function () {
    var before = null;
    try { before = typeof prev === "function" ? prev() : null; } catch (e) {}
    await Promise.all([before, (async function () { return mount(true); })()].map(function (p) { return Promise.resolve(p).catch(function () {}); }));
    // the page's own chain cleared it and nothing put it back
    try { if (D() && !D().getElementById(CARD_ID)) await mount(true); } catch (e) {}
  };

  // headless-harness surface (also handy from the console). `seed` is the test
  // seam the screenshot harness uses: hand it a payload and it renders it
  // without ever touching /api/evals — or a model.
  W.hermesEvals = {
    cardHTML: cardHTML, CSS: CSS, chartHTML: chartHTML, casesHTML: casesHTML,
    scheduleHTML: scheduleHTML, bucketByDay: bucketByDay, niceMax: niceMax,
    caseRank: caseRank,
    num: num, ms: ms, when: when, clock: clock, hhmm12: hhmm12, tone: tone,
    rateTone: rateTone,
    mount: mount, paint: paint, runNow: runNow, state: S,
    seed: function (payload, days) {
      S.data = payload; S.loaded = true; S.err = ""; S.busy = false;
      if (days) S.days = days;
      paint();
      return S;
    },
    refresh: async function () { S.loaded = false; await mount(); }
  };
})();
