// aux_advisor.js — the model advisor's UI (round 3, C3 "advisor-ui").
//
// Spec: docs/plans/model-advisor-2026-10.md §8 (UI) over the §9 routes that
// aux_advisor.py serves:
//   GET  /api/advisor/state[?bust=1]   hw, limits, answers, questions, result…
//   GET  /api/advisor/rank?uses=&priority=&power=   a PURE re-rank, no writes
//   POST /api/advisor/answers {uses?, priority?, power?, uncensored_ack?}
//
// window.hermesAdvisor = { v:1, step, mountCard(host?), explain(row), fmt, ackText() }
//
//   step      the onboarding "models" step BODY (shared contract 2 of round 3):
//             step.render(ctx) -> html, step.wire(node, ctx), step.save(ctx).
//             aux_onboarding.js keeps rendering its own action row (Download
//             recommended / I'll choose later / Continue) BELOW this body and
//             falls back to its legacy body when `step` is absent or render
//             throws. ctx = {rerun, data, repaint, setErr, getPick, setPick}.
//   mountCard the card at the top of Settings › Models: a table of the models on
//             this Mac (tokens per second, memory, first reply, [Use]), and
//             under it "Find another model". Mounted DIRECTLY into #sec-models
//             as its first card (order:-1), never into #view-mind.
//   explain   the four <dt>/<dd> pairs the model menu's Details panel gains
//             (§8.3) for one /api/models row that carries `advice`.
//   fmt       the pure formatters (numbers, 12-hour time, the plan lines).
//
// THE CARD. Four roots, each painted on its own:
//   card  the table. The rows are the model menu's (index.html keeps them in
//         #model-menu for the whole page life and re-reads /api/models itself),
//         so the card asks for nothing; the figures are GET state's estimates.
//   fold  behind "Find another model": the three questions, then the suggested
//         models that are not on this Mac yet. The Hugging Face search
//         (aux_hfhub.js) is the next card, joined to this one and shown only
//         while the fold is open.
//   how   "How this is worked out", the last line of the fold: this Mac, the
//         estimates, the plans, the models that will not work well, Re-check.
//   step  first-run setup, unchanged by any of that.
//
// WHAT NEVER HAPPENS (§8.4). Nothing here switches, downloads, activates or
// restarts anything on its own. The only request on load is GET state (and
// only once something mounts). Answer changes re-rank through the PURE rank
// route (debounced 150 ms). Every write is an explicit click: the
// acknowledgement checkbox, "Use these answers", [Use] (the model menu's own
// switch path) and the per-plan buttons (Add to model menu, Download behind
// confirm(), Use as background lane).
// The advisor is ADVISORY: the model menu still refuses only fit === "no" and
// a short disk (D7) — the modelDetailsHTML wrapper below only adds text.
//
// UNCENSORED (owner decision): those builds are alternatives only, never the
// Recommended slot (the server guarantees it), and appear only after the
// STORED acknowledgement. Ticking the "Unfiltered research" chip shows the
// server's own acknowledgement copy with a checkbox; checking it POSTs
// {uncensored_ack:true}, and only then does the chip turn on. An uncensored
// alternative's "Use this instead" stays locked until that ack is stored.
//
// RE-RENDERS. A fetch callback re-renders only this module's own nodes
// ([data-adv-root] and its parts) and never calls ctx.repaint() — no repaint
// loops with the onboarding sheet. Rank results replace .adv-res only, so a
// keyboard user's focus in the questionnaire survives every re-rank.
//
// MOTION. Only through window.HermesAnim, transform/opacity only, and only
// after an owner's own action (a re-rank they caused, the acknowledgement
// panel opening). Nothing animates on load, on a state refresh or inside the
// app <header> (the model-menu wrapper is text only).
//
// Design laws (CLAUDE.md): zero emoji, bespoke two-tone SVG, esc() on every
// interpolation, every global typeof-guarded so a headless harness can eval
// this file, explicit transition-property, >=40 px targets, 12-hour times,
// theme tokens inherited from index.html and never re-declared, flat rows.
(function () {
  "use strict";

  var W = (typeof window !== "undefined") ? window
        : (typeof globalThis !== "undefined") ? globalThis : null;
  if (!W) return;

  // id -> the last /api/models row the menu drew (one map, however often this file runs)
  var ROWS = (W.hermesAdvisor && W.hermesAdvisor._rows) || {};

  // ---- the modelDetailsHTML wrapper (§8.3) ----------------------------------
  // Guarded: typeof check, !fn.__adv (a second load never double-wraps), and
  // "loaded later wins" (expand.js's pattern): reassigning the global replaces
  // what loadModels() calls by name. Re-tried at DOMContentLoaded in case a
  // page defines it after this file. Runs before the second-load early return
  // below on purpose, so a reload of this file still fixes a lost wrap.
  function wrapDetails() {
    var fn;
    try { fn = W.modelDetailsHTML; } catch (e) { fn = null; }
    if (typeof fn !== "function" || fn.__adv) return false;
    var wrapped = function (m) {
      var h = fn.apply(this, arguments);
      // the whole /api/models row, for what the menu's markup does not say
      try { if (m && m.id) ROWS[m.id] = m; } catch (e) {}
      try {
        var add = (W.hermesAdvisor && typeof W.hermesAdvisor.explain === "function")
          ? W.hermesAdvisor.explain(m) : "";
        if (add && typeof h === "string" && /<\/dl>\s*$/.test(h)) {
          // a FUNCTION replacer: a string replacement would read "$&", "$`", "$'"
          // or "$1" inside the advice text (a model label, a note) as patterns
          // and duplicate or splice the markup around them
          return h.replace(/<\/dl>\s*$/, function () { return add + "</dl>"; });
        }
      } catch (e) {}
      return h;
    };
    wrapped.__adv = true;
    wrapped.__advOrig = fn;
    try { W.modelDetailsHTML = wrapped; } catch (e) { return false; }
    return true;
  }

  if (W.hermesAdvisor && W.hermesAdvisor.__adv) {
    wrapDetails();            // the file ran twice: keep the first instance and its state
    return;
  }

  function D() { return (typeof document !== "undefined") ? document : null; }
  function E(s) {
    if (typeof esc === "function") { try { return esc(s); } catch (e) {} }
    return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }
  function warnOnce(k, msg) {
    if (warnOnce[k]) return;
    warnOnce[k] = 1;
    try { if (typeof console !== "undefined") console.warn("hermesAdvisor: " + msg); } catch (e) {}
  }
  // the motion runtime, or a stand-in that does nothing (no runtime = no motion)
  var ANULL = { enter: function () { return null; } };
  function A() {
    try {
      var h = W.HermesAnim;
      if (h && typeof h.enter === "function") return h;
    } catch (e) {}
    return ANULL;
  }

  var CARD_ID = "mind-extra-advisor";
  var PANEL_ID = "sec-models";
  var CSS_ID = "adv-css";
  var HF_ID = "mind-extra-hfhub";
  // not "mind-extra-…": expand.js clears those away
  var FOLD_ID = "advisor-fold", HOW_ID = "advisor-how";
  var MENU_MS = 3000;               // how long the model menu may take before its rows are missed
  var DEBOUNCE_MS = 150;
  var STALE_MS = 5 * 60 * 1000;     // the card re-reads state on a Settings visit after this

  // The six uses, mirrored from aux_advisor.py only for the moment before the
  // state answers (the state's own `questions` win as soon as it does).
  var DEFAULT_USES = [
    ["chat", "Everyday chat and writing"], ["agent", "Getting things done on this Mac"],
    ["code", "Coding help"], ["docs", "Long documents and big files"],
    ["vision", "Screenshots and images"], ["uncensored", "Unfiltered research (no refusals)"]];
  var PRIORITIES = [["faster", "Faster replies"], ["balanced", "Balanced"], ["best", "Best answers"]];
  var POWERS = [["ac", "Mostly plugged in"], ["battery", "Often on battery"]];

  // ---- line glyphs: currentColor strokes at 1.5, no fills (homogeneity pass)
  function svg(body, cls) {
    return '<svg class="' + (cls || "adv-ic") + '" viewBox="0 0 24 24" aria-hidden="true" ' +
      'focusable="false">' + body + "</svg>";
  }
  var G = {
    chip: svg('<rect x="6" y="6" width="12" height="12" rx="2" fill="none" stroke="currentColor" stroke-width="1.5"/>' +
      '<rect x="10" y="10" width="4" height="4" rx="1" fill="none" stroke="currentColor" stroke-width="1.5"/>' +
      '<path d="M9 3v3M15 3v3M9 18v3M15 18v3M3 9h3M3 15h3M18 9h3M18 15h3" fill="none" ' +
      'stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/>'),
    unlock: svg('<rect x="5" y="11" width="14" height="9" rx="2" fill="none" stroke="currentColor" stroke-width="1.5"/>' +
      '<path d="M8.5 11V8a3.5 3.5 0 0 1 6.7-1.4" fill="none" stroke="currentColor" ' +
      'stroke-width="1.5" stroke-linecap="round"/>', "adv-ic adv-ic-s"),
    check: svg('<circle cx="12" cy="12" r="9" fill="none" stroke="currentColor" stroke-width="1.5"/>' +
      '<path d="M8 12.4l2.6 2.6L16.2 9" fill="none" stroke="currentColor" stroke-width="1.5" ' +
      'stroke-linecap="round" stroke-linejoin="round"/>', "adv-ic adv-ic-s"),
    tick: svg('<path d="M6.5 12.5l3.6 3.6 7.4-7.6" fill="none" stroke="currentColor" ' +
      'stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/>', "adv-tick"),
    chev: svg('<path d="M9 6l6 6-6 6" fill="none" stroke="currentColor" stroke-width="1.5" ' +
      'stroke-linecap="round" stroke-linejoin="round"/>', "adv-chev")
  };

  // ==========================================================================
  // pure formatters (window.hermesAdvisor.fmt)
  // ==========================================================================
  var NB = " ";
  function num(x) { return typeof x === "number" && isFinite(x); }
  // "36" / "4.5" — the way aux_advisor.py's plan lines quote GB
  // Python's round(): half to even, so a figure here reads exactly like the
  // same figure in the server's own "why" sentence (32.5 -> 32 in both)
  function rint(x) {
    var f = Math.floor(x), d = x - f;
    if (Math.abs(d - 0.5) < 1e-9) return (f % 2 === 0) ? f : f + 1;
    return Math.round(x);
  }
  function gbN(x) {
    if (!num(x)) return "?";
    if (x >= 10) return String(rint(x));
    return String(rint(x * 10) / 10);
  }
  function gb(x) { return gbN(x) + NB + "GB"; }
  function tps(x) { return num(x) ? String(rint(x)) : "?"; }
  function secs(s) {
    if (!num(s)) return "?";
    if (s < 90) return Math.max(1, rint(s)) + NB + "s";
    return rint(s / 60) + NB + "min";
  }
  // tokens -> "25K"; a power-of-two context (131072) reads as 128K. dec: one
  // decimal under 100K ("20.6K"), for the setup prompt.
  function ctxK(t, dec) {
    if (!num(t) || t <= 0) return "typical";
    var k = (t % 1024) ? t / 1000 : t / 1024;
    if (dec && k < 100) return String(Math.round(k * 10) / 10) + "K";
    return String(Math.round(k)) + "K";
  }
  // 12-hour clock, always: "3:04 PM". Accepts a Date, ms or unix seconds.
  function time12(ts) {
    var d = null;
    if (ts instanceof Date) d = ts;
    else if (num(ts)) d = new Date(ts < 1e12 ? ts * 1000 : ts);
    if (!d || isNaN(d.getTime())) return "";
    var h = d.getHours(), m = d.getMinutes(), ap = h < 12 ? "AM" : "PM";
    h = h % 12; if (h === 0) h = 12;
    return h + ":" + (m < 10 ? "0" + m : m) + " " + ap;
  }
  function rnd(x, nd) { var p = Math.pow(10, nd || 0); return Math.round(x * p) / p; }
  function rangeText(r, unit, nd) {
    if (!Array.isArray(r) || r.length < 2 || !num(r[0]) || !num(r[1])) return "";
    return rnd(r[0], nd) + "–" + rnd(r[1], nd) + (unit ? NB + unit : "");
  }
  var BASIS = { "measured-here": "measured here", reference: "measured on the reference Mac",
                formula: "formula" };
  function basisText(b) { return BASIS[b] || (b ? String(b) : ""); }

  // "~49 tok/s short · ~32 in a 25K turn (estimate)" or
  // "41 tok/s measured here in a 25K turn (23 replies)". e = an estimate
  // object or a models_payload `advice` row (same field names).
  function speedLine(e) {
    if (!e || typeof e !== "object") return "";
    var b = e.basis || {}, m = (e.measured && typeof e.measured === "object") ? e.measured : {};
    var k = ctxK(e.turn_ctx);
    if (b.decode === "measured-here" && num(e.decode_turn_tps)) {
      return tps(e.decode_turn_tps) + " tok/s measured here in a " + k + " turn" +
        (m.n_turn ? " (" + m.n_turn + " replies)" : "");
    }
    var parts = [], est = false;
    if (num(e.decode_short_tps)) {
      if (b.decode_short === "measured-here") {
        parts.push(tps(e.decode_short_tps) + " tok/s short, measured here" +
          (m.n_short ? " (" + m.n_short + " replies)" : ""));
      } else { parts.push("~" + tps(e.decode_short_tps) + " tok/s short"); est = true; }
    }
    if (num(e.decode_turn_tps)) { parts.push("~" + tps(e.decode_turn_tps) + " in a " + k + " turn"); est = true; }
    if (!parts.length) return "";
    return parts.join(" · ") + (est ? " (estimate)" : "");
  }
  // "~27 s to read the 20.6K-token setup"
  function wakeLine(e) {
    if (!e || !num(e.prefill_s)) return "";
    var meas = (e.basis || {}).prefill === "measured-here";
    return (meas ? "" : "~") + secs(e.prefill_s) + " to read the " + ctxK(e.prefix_tokens, true) +
      "-token setup" + (meas ? ", measured here" : "");
  }
  // "~26 GB of a 48 GB budget"
  function memLine(e, limit) {
    if (!e || !num(e.resident_gb)) return "";
    var lim = num(limit) ? limit : e.limit_gb;
    return "~" + gb(e.resident_gb) + (num(lim) ? " of a " + gb(lim) + " budget" : " with its cache");
  }
  function laneLabel(l) { return (l && (l.label || l.id)) || "?"; }
  function planHeading(p) {
    if (!p || !p.primary) return "";
    var a = laneLabel(p.primary);
    return p.background ? a + " as the assistant, " + laneLabel(p.background) + " for background work"
      : a + " as the assistant, with no background lane";
  }
  function planKey(p) {
    if (!p || !p.primary) return "";
    return String(p.primary.id || "") + "|" + String((p.background && p.background.id) || "");
  }
  // the model menu's 1.0.3 phrasing, unchanged; without the roster `ram` only
  // the verdict half can be said honestly
  function fitLine(fit, ram, machineGb) {
    var tail = fit === "no" ? " · too big to run here"
      : (fit === "tight" ? " · tight, expect swapping" : "");
    if (num(ram) && num(machineGb) && machineGb > 0) {
      return "needs ~" + ram + NB + "GB · this Mac has " + Math.round(machineGb) + NB + "GB" + tail;
    }
    if (fit === "no") return "too big to run here";
    if (fit === "tight") return "tight on this Mac, expect swapping";
    return "";
  }
  function verdictText(v) {
    return v === "fits" ? "fits" : v === "tight" ? "tight: expect swapping"
      : v === "no" ? "does not fit" : "no estimate";
  }
  function rankQuery(a) {
    a = a || {};
    var uses = Array.isArray(a.uses) ? a.uses : [];
    return "uses=" + encodeURIComponent(uses.join(",")) +
      "&priority=" + encodeURIComponent(a.priority || "balanced") +
      "&power=" + encodeURIComponent(a.power || "auto");
  }
  function plural(n, one, many) { return n + " " + (n === 1 ? one : many); }

  var fmt = { gb: gb, gbN: gbN, tps: tps, secs: secs, ctxK: ctxK, time12: time12,
              rangeText: rangeText, rint: rint, basisText: basisText, speedLine: speedLine,
              wakeLine: wakeLine, memLine: memLine, planHeading: planHeading,
              planKey: planKey, fitLine: fitLine, verdictText: verdictText,
              rankQuery: rankQuery };

  // ==========================================================================
  // state
  // ==========================================================================
  var ST = {
    state: null,        // the last /api/advisor/state answer (ok)
    stateErr: "",       // a failure with nothing to show yet
    recheckErr: "",
    loading: null,      // the in-flight state Promise
    fetchedAt: 0,
    answers: null,      // what the questionnaire shows NOW {uses, priority, power}
    saved: null,        // the stored answers, same shape
    everSaved: false,   // settings.json has an `advisor` with a saved_at
    ackStored: false,   // settings.json advisor.uncensored_ack === true
    ackBusy: false,
    ackErr: "",
    pendingUnc: false,  // the uncensored chip was ticked; the acknowledgement is showing
    result: null,       // the ranking on screen
    rankErr: "",
    rankSeq: 0,
    rankTimer: null,
    rankOut: false,     // a ranking is on its way
    status: "",
    sel: null,          // the plan key the owner picked; null = the Recommended plan
    userPicked: false,
    lastPickKey: "",
    wireSent: { key: "", at: 0 },
    ctx: null,          // the onboarding ctx while the step is on screen
    openData: null,     // the ctx.data of the sheet open this state was read for
    msg: {},            // card: a status line per plan, and "use" {key: [text, bad]}
    busy: "",           // card: the plan action in flight
    saveBusy: false,
    saving: null,       // card: the answers a save is out with
    saveErr: "",
    open: false,        // card: "Find another model"
    how: false,         // card: "How this is worked out"
    using: "",          // card: the id whose [Use] is in flight
    mine: false,        // card: a load that starts now is that [Use]'s
    switchTo: "",       // card: the id the model server is loading
    readErr: "",        // card: the last failed read, on screen while it is asked again
    menuLate: false,    // card: the model menu has no rows and should have
    menuBusy: false,
    visit: 0,           // card: counts the times the page was left
    savedResult: null   // the last ranking of stored answers; rankedFor() says of which
  };

  function ackText() {
    var q = ST.state && ST.state.questions;
    return (q && typeof q.uncensored_ack_text === "string") ? q.uncensored_ack_text : "";
  }
  // The acknowledgement copy for a caller that is about to ASK (the model
  // menu's confirm on an uncensored row): the text if this page already has it,
  // otherwise one read-only GET /api/advisor/state, bounded to 3 s, never
  // rejecting. "" = the server did not say (the caller has its own sentence).
  // The copy carries the part that matters most — the approval gate is a path
  // denylist, not a sandbox — so a confirm must not quote a shorter one just
  // because nobody opened Settings yet.
  function ensureAckText() {
    var t = ackText();
    if (t || ST.state) return Promise.resolve(t);
    return new Promise(function (resolve) {
      var done = false, timer = null;
      function fin() {
        if (done) return;
        done = true;
        if (timer) { try { clearTimeout(timer); } catch (e) {} }
        resolve(ackText());
      }
      try { timer = setTimeout(fin, 3000); } catch (e) { timer = null; }
      try { loadState(false).then(fin, fin); } catch (e) { fin(); }
    });
  }
  function hw() { return (ST.state && ST.state.hw) || {}; }
  function limits() { return (ST.state && ST.state.limits) || (ST.result && ST.result.limits) || {}; }
  function laptop() {
    var q = ST.state && ST.state.questions;
    if (q && typeof q.power_asked === "boolean") return q.power_asked;
    var f = hw().form;
    return f === "laptop" || f === "laptop_fanless";
  }
  function snapAnswers(a) {
    a = a || {};
    var uses = Array.isArray(a.uses) ? a.uses.filter(function (u) { return typeof u === "string"; }) : [];
    return { uses: uses.length ? uses.slice() : ["chat", "agent"],
             priority: typeof a.priority === "string" ? a.priority : "balanced",
             power: (a.power === "ac" || a.power === "battery") ? a.power : null };
  }
  function sameAnswers(a, b) {
    if (!a || !b) return false;
    return a.priority === b.priority && a.power === b.power &&
      a.uses.slice().sort().join(",") === b.uses.slice().sort().join(",");
  }
  // every ranking keeps the answers it was worked out for
  function rankedFor(result, answers) { return !!result && sameAnswers(result.asked, answers); }
  // the body POST /api/advisor/answers accepts: `uncensored` only with the
  // STORED acknowledgement (the server 400s it otherwise)
  function answersBody() {
    var a = snapAnswers(ST.answers);
    if (!ST.ackStored) a.uses = a.uses.filter(function (u) { return u !== "uncensored"; });
    if (!a.uses.filter(function (u) { return u !== "uncensored"; }).length) a.uses = ["chat", "agent"];
    return a;
  }
  // (an uncensored one only while the acknowledgement is stored: withdrawn, it
  // goes at once and not when a new ranking arrives, which may never come)
  function allPlans() {
    var r = ST.result || {}, out = [];
    if (r.recommended) out.push(r.recommended);
    (r.alternatives || []).forEach(function (p) { if (p && p.primary && (!p.uncensored || ST.ackStored)) out.push(p); });
    return out;
  }
  function findPlan(key) {
    var ps = allPlans();
    for (var i = 0; i < ps.length; i++) if (planKey(ps[i]) === key) return ps[i];
    return null;
  }
  function selectedPlan() {
    var r = ST.result || {};
    if (ST.sel) { var p = findPlan(ST.sel); if (p) return p; }
    return r.recommended || null;
  }
  function currentIds() {
    var c = (ST.state && ST.state.current) || {};
    return { active: c.active || null, bg: c.background || null };
  }

  // ---- fetch helpers --------------------------------------------------------
  async function jreq(url, body) {
    var init;
    if (body !== undefined) {
      init = { method: "POST", headers: { "Content-Type": "application/json" },
               body: JSON.stringify(body) };
    }
    var r;
    try { r = await fetch(url, init); }
    catch (e) { return { ok: false, status: 0, data: null, net: true }; }
    var d = null;
    try { d = await r.json(); } catch (e) { d = null; }
    return { ok: !!r.ok && !(d && d.ok === false), status: r.status || 0, data: d };
  }
  // in words the owner can read, never a raw exception name (aux_memlayer.js)
  function plain(x) {
    var t = String(x == null ? "" : x).trim().replace(/\[Errno \d+\] /g, "");
    var m = /(?:^|[:—(] ?)(\w*(?:Error|Exception|Timeout|Expired))\b/.exec(t);
    if (!m) return t;
    return /Timeout|Expired/.test(m[1]) ? "timed out"
      : /^(?:URL|Connection)/.test(m[1]) ? "no connection" : "not available";
  }
  function errOf(r, what) {
    if (r && r.data && Array.isArray(r.data.errors) && r.data.errors.length) return r.data.errors.map(plain).join(" · ");
    if (r && r.data && typeof r.data.error === "string" && r.data.error) return plain(r.data.error);
    if (r && r.net) return "the dashboard did not answer";
    return what + (r && r.status ? " (HTTP " + r.status + ")" : "");
  }
  // the same for an action that was refused
  function actErr(r, what) {
    var why = errOf(r, what);
    return why === "not available" ? "the dashboard hit an error" : why;
  }

  // ---- loading the state (the only request a mount makes) -------------------
  function loadState(bust) {
    if (ST.loading) return ST.loading;
    ST.loading = (async function () {
      var r = await jreq("/api/advisor/state" + (bust ? "?bust=1" : ""));
      ST.loading = null;
      if (r.ok && r.data && r.data.result && typeof r.data.result === "object") {
        applyState(r.data);
        return true;
      }
      var why = (r.status === 404) ? "this dashboard does not have the model advisor yet"
        : errOf(r, "the advisor did not answer");
      if (ST.state) ST.recheckErr = "Could not re-check: " + why + ".";
      else ST.stateErr = ST.readErr = why;
      paintRoots("all");
      return false;
    })();
    return ST.loading;
  }

  function applyState(d) {
    var first = !ST.state;
    ST.state = d;
    ST.stateErr = ""; ST.recheckErr = ""; ST.readErr = "";
    ST.savedResult = d.result;
    d.result.models = d.models;          // every row's figures go with the ranking they were worked out for
    ST.fetchedAt = Date.now();
    var a = d.answers || {};
    ST.ackStored = a.uncensored_ack === true;
    ST.saved = snapAnswers(a);
    if (!ST.ackStored) ST.saved.uses = ST.saved.uses.filter(function (u) { return u !== "uncensored"; });
    ST.everSaved = a.saved_at != null;
    d.result.asked = ST.saved;
    if (first || !ST.answers) ST.answers = snapAnswers(ST.saved);
    if (sameAnswers(answersBody(), ST.saved)) {
      ST.result = d.result;
      ST.rankErr = "";
      reconcilePick(true);
      paintRoots("all");
    } else {
      // the owner has unsaved answers on screen: the state ranked the STORED
      // ones, so keep the questionnaire and re-rank what it shows (Re-check)
      paintRoots("all");
      doRank(false);
    }
  }

  // ---- the onboarding pick (shared contract 2) ------------------------------
  function pickOf(p) {
    var o = { primary: p.primary.id, background: p.background ? p.background.id : null,
              uncensored: !!p.uncensored };
    if (!p.download_unknown && num(p.download_gb)) o.download_gb = p.download_gb;
    return o;
  }
  // the onboarding sheet's step body is in the document (a closed sheet's
  // ctx must not be handed picks by a Settings re-rank hours later)
  function stepLive() {
    var rs = roots();
    for (var i = 0; i < rs.length; i++) if (rs[i].getAttribute("data-adv-root") === "step") return true;
    return false;
  }
  function sendPick(p) {
    var c = ST.ctx;
    if (!c || typeof c.setPick !== "function" || !p || !p.primary) return;
    if (!stepLive()) { ST.ctx = null; return; }
    if (p.uncensored && !ST.ackStored) return;            // never without the STORED ack
    try { c.setPick(pickOf(p)); ST.lastPickKey = planKey(p); }
    catch (e) { warnOnce("setpick", "setPick threw: " + e); }
  }
  // After a new result: a picked plan that is gone falls back to the
  // Recommended one; while the Recommended plan is the pick, a new one is
  // handed to the sheet (first arrival, or answers that changed it).
  function reconcilePick(arrival) {
    var r = ST.result || {};
    // the owner's picked alternative is now THE Recommended plan (answers
    // changed): one selection, shown on the Recommended card, and the sheet
    // already holds exactly that plan, so nothing is re-sent
    if (ST.sel && r.recommended && planKey(r.recommended) === ST.sel) {
      ST.sel = null; ST.userPicked = false;
    }
    if (ST.sel && (!findPlan(ST.sel) || (findPlan(ST.sel).uncensored && !ST.ackStored))) {
      ST.sel = null; ST.userPicked = false;
      if (r.recommended) sendPick(r.recommended);
      return;
    }
    if (ST.sel || !r.recommended) return;
    if (arrival && ST.userPicked) return;
    if (planKey(r.recommended) !== ST.lastPickKey) sendPick(r.recommended);
  }

  // ---- re-ranking (debounced, pure) ----------------------------------------
  function scheduleRank() {
    if (ST.rankTimer) { try { clearTimeout(ST.rankTimer); } catch (e) {} }
    ST.rankTimer = setTimeout(function () { ST.rankTimer = null; doRank(true); }, DEBOUNCE_MS);
  }
  async function doRank(user) {
    var seq = ++ST.rankSeq, asked = answersBody();
    ST.rankOut = true;
    var r = await jreq("/api/advisor/rank?" + rankQuery(asked));
    if (seq !== ST.rankSeq) return;                       // a newer answer is on its way
    ST.rankOut = false;
    if (r.ok && r.data && r.data.result && r.data.result.ok !== false) {
      ST.result = r.data.result;
      ST.result.models = r.data.models;
      ST.result.asked = asked;
      ST.rankErr = "";
      ST.status = statusText(r.data.result);
      if (rankedFor(ST.result, ST.saved)) ST.savedResult = ST.result;
      reconcilePick(false);
    } else {
      ST.rankErr = r.status === 400 ? errOf(r, "Those answers were not accepted")
        : "Could not re-rank: " + errOf(r, "the advisor did not answer") + ".";
    }
    paintRoots("status");
    paintRoots("res", user);
    paintRoots("save");
  }
  function statusText(res) {
    var a = (res && res.answers) || {};
    var labels = {};
    usesList().forEach(function (u) { labels[u[0]] = u[1]; });
    var uses = (a.uses_ranked || a.uses || []).map(function (u) { return labels[u] || u; });
    return "Ranked for " + (uses.join(", ") || "everyday chat") + ".";
  }

  // ==========================================================================
  // markup
  // ==========================================================================
  function usesList() {
    var q = ST.state && ST.state.questions;
    if (q && Array.isArray(q.uses) && q.uses.length) {
      return q.uses.filter(function (u) { return u && typeof u.key === "string"; })
        .map(function (u) { return [u.key, String(u.label || u.key)]; });
    }
    return DEFAULT_USES;
  }

  // a value breaks only BETWEEN its phrases ("On battery, 23%," / "Low Power
  // Mode"), never inside one ("40-/core GPU")
  function phrases(v) {
    return String(v == null ? "" : v).split(/(, | · )/).map(function (p, i) {
      return (i % 2) ? E(p) : '<span class="adv-ph">' + E(p) + "</span>";
    }).join("");
  }
  function statRow(k, v, extra, title) {
    return '<li><span class="adv-k">' + E(k) + '</span><span class="adv-v"' +
      (title ? ' title="' + E(title) + '"' : "") + ">" + phrases(v) +
      (extra ? ' <span class="adv-assumed">' + E(extra) + "</span>" : "") + "</span></li>";
  }
  function detectedRows(ctx) {
    var h = hw(), rows = [];
    if (ST.state) {
      var c = h.chip || {};
      if (c.brand || h.machine_name) {
        rows.push(statRow("Chip", (c.brand || "Unknown chip") +
          (num(c.gpu_cores) ? " · " + c.gpu_cores + "-core GPU" : ""),
          c.cores_source === "assumed" ? "(assumed)" : "",
          c.cores_source === "assumed" ? "GPU core count not detected: the lower " + (c.row || "") +
            " bin is assumed, so estimates err on the slow side." : (c.row ? "chip table row " + c.row : "")));
      }
      if (num(h.ram_gb)) rows.push(statRow("Memory", Math.round(h.ram_gb) + NB + "GB"));
      var gbud = h.gpu_budget || {};
      if (num(gbud.gb)) {
        rows.push(statRow("GPU budget", gb(gbud.gb), gbud.source === "assumed" ? "(assumed)" : "",
          gbud.note || ""));
      }
      if (num(c.bandwidth_gbs)) rows.push(statRow("Bandwidth", Math.round(c.bandwidth_gbs) + NB + "GB/s", "",
        "Apple's published memory bandwidth for this chip"));
      if (num(h.disk_free_gb)) rows.push(statRow("Free disk", gb(h.disk_free_gb)));
      var pw = h.power || {};
      if (laptop() && (pw.source === "ac" || pw.source === "battery")) {
        rows.push(statRow("Power", (pw.source === "battery" ? "On battery" : "Plugged in") +
          (num(pw.pct) ? ", " + pw.pct + "%" : "") + (pw.low_power ? ", Low Power Mode" : "")));
      }
      var form = h.machine_name || ({ laptop: "Laptop", laptop_fanless: "Laptop without a fan",
                                      desktop: "Desktop" })[h.form] || "";
      if (form) rows.push(statRow("Form", form));
      if (h.macos) rows.push(statRow("macOS", h.macos));
    } else {
      var si = (ctx && ctx.data && ctx.data.sysinfo) || {};
      if (si.chip) rows.push(statRow("Chip", si.chip));
      if (num(si.ram_gb)) rows.push(statRow("Memory", Math.round(si.ram_gb) + NB + "GB"));
      if (num(si.disk_free_gb)) rows.push(statRow("Free disk", gb(si.disk_free_gb)));
      if (si.macos) rows.push(statRow("macOS", si.macos));
      if (typeof si.laptop === "boolean") rows.push(statRow("Form", si.laptop ? "Laptop" : "Desktop"));
    }
    return rows.length ? '<ul class="adv-stats">' + rows.join("") + "</ul>" : "";
  }
  function detectedHTML(ctx) {
    var rows = detectedRows(ctx);
    return rows ? '<div class="adv-det"><h3 class="adv-h">' + G.chip + "Detected on this Mac</h3>" + rows + "</div>" : "";
  }

  function segHTML(kind, name, opts, cur, label, uid) {
    var id = "adv-" + kind + "-" + uid;
    return '<div class="adv-qh" id="' + id + '">' + E(label) + "</div>" +
      '<div class="adv-seg" role="radiogroup" aria-labelledby="' + id + '">' +
      opts.map(function (o) {
        return '<label class="adv-seg-o"><input type="radio" name="' + E(name) + '" value="' +
          E(o[0]) + '" data-' + kind + '="' + E(o[0]) + '"' + (o[0] === cur ? " checked" : "") +
          "><span>" + E(o[1]) + "</span></label>";
      }).join("") + "</div>";
  }

  function questionsHTML(uid) {
    if (!ST.state) return "";
    var a = ST.answers || snapAnswers(null);
    var gid = "adv-q1-" + uid;
    var chips = usesList().map(function (u) {
      var on = a.uses.indexOf(u[0]) >= 0 && (u[0] !== "uncensored" || ST.ackStored);
      return '<label class="adv-chip' + (u[0] === "uncensored" ? " adv-chip-unc" : "") + '">' +
        '<input type="checkbox" data-use="' + E(u[0]) + '"' + (on ? " checked" : "") +
        (u[0] === "uncensored" ? ' aria-controls="adv-ack-' + uid + '"' : "") + ">" +
        G.tick + "<span>" + E(u[1]) + "</span></label>";
    }).join("");
    var pw = a.power || ((hw().power || {}).source === "battery" ? "battery" : "ac");
    return '<div class="adv-q">' +
      '<div class="adv-qh" id="' + gid + '">What will you use it for?</div>' +
      '<div class="adv-chips" role="group" aria-labelledby="' + gid + '">' + chips + "</div>" +
      '<div class="adv-ack-slot" data-adv-part="ack" id="adv-ack-' + uid + '">' + ackHTML() + "</div>" +
      segHTML("pri", "adv-pri-" + uid, PRIORITIES, a.priority, "What matters more?", uid) +
      (laptop() ? segHTML("pow", "adv-pow-" + uid, POWERS, pw, "Where do you use it?", uid) : "") +
      "</div>";
  }

  function ackHTML() {
    var on = ST.answers && ST.answers.uses.indexOf("uncensored") >= 0 && ST.ackStored;
    if (!ST.pendingUnc && !on) return "";
    var t = ackText() || "Uncensored models have had their refusal behaviour removed.";
    return '<div class="adv-ack" role="group" aria-label="Uncensored models">' +
      '<p class="adv-ack-t">' + E(t) + "</p>" +
      '<div class="adv-ack-row"><label class="adv-check"><input type="checkbox" data-ack="1"' +
      (ST.ackStored ? " checked" : "") + (ST.ackBusy ? " disabled" : "") + ">" +
      "<span>Show uncensored options</span></label>" +
      (ST.pendingUnc && !ST.ackStored
        ? '<button type="button" class="adv-b" data-adv-act="unc-cancel">Cancel</button>' : "") +
      "</div>" +
      (ST.ackErr ? '<p class="adv-err" role="alert">' + E(ST.ackErr) + "</p>" : "") +
      "</div>";
  }

  function tag(cls, text, title) {
    return '<span class="adv-tag ' + cls + '"' + (title ? ' title="' + E(title) + '"' : "") + ">" +
      E(text) + "</span>";
  }
  function uncChip() {
    return '<span class="adv-unc" title="' + E("No refusals: the approval gate is the only brake") + '">' +
      G.unlock + "Uncensored</span>";
  }
  function ramOf(id, ctx) {
    var fits = ctx && ctx.data && ctx.data.recommendation && ctx.data.recommendation.fits;
    if (!Array.isArray(fits)) return null;
    for (var i = 0; i < fits.length; i++) if (fits[i] && fits[i].id === id) return fits[i].ram;
    return null;
  }

  function laneHTML(role, lane, est, ctx) {
    if (!lane) {
      return '<div class="adv-lane"><span class="adv-lane-r">' + E(role) + "</span>" +
        '<span class="adv-lane-s">' + E("none: briefings and news run on the assistant") + "</span></div>";
    }
    var bits = [];
    if (est) {
      if (num(est.resident_gb)) bits.push("~" + gb(est.resident_gb) + " with its cache");
      var sp = speedLine(est); if (sp) bits.push(sp);
      var wk = wakeLine(est); if (wk) bits.push("first reply after wake " + wk);
    }
    bits.push(lane.downloaded ? "on this Mac" : (num(lane.download_gb) ? "~" + gb(lane.download_gb) + " download" : "download size unknown"));
    var fl = fitLine(lane.fit, ramOf(lane.id, ctx), hw().ram_gb);
    var title = est && est.formula ? [est.formula.resident, est.formula.decode, est.formula.prefill]
      .filter(Boolean).join("\n") : "";
    return '<div class="adv-lane"><span class="adv-lane-r">' + E(role) + "</span>" +
      '<span class="adv-lane-n">' + E(laneLabel(lane)) + "</span>" +
      (lane.uncensored ? uncChip() : "") +
      (lane.verified ? tag("ok", "verified for tools", lane.verified_detail || "")
        : tag("warn", "not yet verified", lane.verified_detail || "not drilled")) +
      '<span class="adv-lane-s"' + (title ? ' title="' + E(title) + '"' : "") + ">" +
      E(bits.join(" · ")) + "</span>" +
      (fl ? '<span class="adv-fit' + (lane.fit === "no" ? " bad" : lane.fit === "tight" ? " warn" : "") +
        '">' + E(fl) + "</span>" : "") + "</div>";
  }

  function totalHTML(p) {
    var free = hw().disk_free_gb;
    if (p.downloaded) return '<p class="adv-total ok">' + E("Everything in this plan is already on this Mac.") + "</p>";
    var need = p.download_unknown && !p.download_gb ? "a download of unknown size"
      : "~" + gb(p.download_gb) + " to download" + (p.download_unknown ? " (plus one of unknown size)" : "");
    var h = '<p class="adv-total">' + E(need + (num(free) ? " · " + gb(free) + " free" : "")) + "</p>";
    if (p.disk_ok === false) {
      h += '<p class="adv-bad">' + E("Not enough free disk: a download must leave 5 GB to spare.") + "</p>";
    }
    return h;
  }

  function badgesHTML(p) {
    var b = Array.isArray(p.badges) ? p.badges : [], out = "";
    if (b.indexOf("tight") >= 0) out += tag("warn", "tight", "Loads, but expect swapping under heavy use");
    if (b.indexOf("slow") >= 0) out += tag("warn", "slow here", "Under 8 tok/s in a typical turn");
    if (p.uncensored) out += uncChip();
    return out;
  }

  function pickHTML(p, key, isRec, uid) {
    var checked = isRec ? !ST.sel : ST.sel === key;
    var locked = p.uncensored && !ST.ackStored;
    var lid = "adv-lock-" + uid + "-" + key.replace(/[^A-Za-z0-9_-]/g, "_");
    return '<label class="adv-pick' + (locked ? " is-locked" : "") + '">' +
      '<input type="radio" name="adv-pick-' + uid + '" value="' + E(key) + '" data-pick="' + E(key) + '"' +
      (checked ? " checked" : "") + (locked ? ' disabled aria-describedby="' + E(lid) + '"' : "") + ">" +
      "<span>" + (isRec ? "Use this plan" : "Use this instead") + "</span></label>" +
      (locked ? '<span class="adv-off" id="' + E(lid) + '">' +
        E("Acknowledge uncensored models first") + "</span>" : "");
  }

  // ---- card: the per-plan buttons -------------------------------------------
  function btn(act, key, label, off, why) {
    var wid = off && why ? "adv-off-" + act + "-" + key.replace(/[^A-Za-z0-9_-]/g, "_") : "";
    var b = '<button type="button" class="adv-b" data-plan-act="' + E(act) +
      '" data-plan="' + E(key) + '"' + (off ? " disabled" : "") +
      (wid ? ' aria-describedby="' + E(wid) + '"' : "") + ">" + E(label) + "</button>";
    // a button and its reason wrap together
    return !wid ? b : '<span class="adv-act">' + b +
      '<span class="adv-off" id="' + E(wid) + '">' + E(why) + "</span></span>";
  }
  // Some model of the plan has no row in the model menu. The menu is the list
  // the page holds: one that was never read has no row, and Add stays.
  function wantsAdd(p) { return lanes(p).some(function (l) { return !liveRow(l.id); }); }
  function wantsLane(p) {
    return !!(p.background && p.background.id && p.background.id !== currentIds().bg);
  }
  // on this Mac: the menu's row knows of a download that ended since the
  // advisor looked
  function laneHere(l) {
    var r = liveRow(l.id);
    return !!l.downloaded || !!(r && r.getAttribute("data-dl") === "1");
  }
  function planHere(p) { return !!p.downloaded || lanes(p).every(laneHere); }
  // what a plan still offers. "Make it the assistant" is [Use] in the table.
  function actsHTML(p, key) {
    var free = hw().disk_free_gb, out = [];
    if (wantsAdd(p)) out.push(btn("add", key, "Add to model menu"));
    if (!planHere(p)) {
      if (lanes(p).some(function (l) { var r = liveRow(l.id); return r && r.getAttribute("data-busy") === "1"; })) {
        out.push(btn("download", key, "Downloading…", true));
      } else {
        var size = (p.download_unknown && !p.download_gb) ? "" : "~" + gb(p.download_gb);
        var label = "Download" + (size || num(free) ? " (" + [size, num(free) ? gb(free) + " free" : ""]
          .filter(Boolean).join(" · ") + ")" : "");
        out.push(btn("download", key, label, p.disk_ok === false,
          p.disk_ok === false ? "not enough free disk (a download must leave 5 GB to spare)" : ""));
      }
    }
    if (wantsLane(p)) out.push(btn("bg", key, "Use " + laneLabel(p.background) + " as background lane"));
    return '<div class="adv-acts">' + out.join("") + "</div>" + msgHTML(key);
  }
  // its words are written into it by sayMsgs: a live region that is itself
  // replaced is not announced
  function msgHTML(key) { return '<p class="adv-msg" role="status" data-msg="' + E(key) + '"></p>'; }

  function recHTML(p, uid, ctx) {
    var key = planKey(p);
    var notes = Array.isArray(p.notes) ? p.notes : [];
    return '<section class="adv-plan adv-rec' + (!ST.sel ? " is-picked" : "") + '" data-plan="' + E(key) + '">' +
      '<div class="adv-plan-top"><span class="adv-eyebrow">' + G.check + E(p.label || "Recommended") + "</span>" +
      badgesHTML(p) + pickHTML(p, key, true, uid) + "</div>" +
      '<h3 class="adv-plan-h">' + E(planHeading(p)) + "</h3>" +
      (p.why ? '<p class="adv-why">' + whyHTML(p.why) + "</p>" : "") +
      laneHTML("Assistant", p.primary, (p.estimates || {}).primary, ctx) +
      laneHTML("Background", p.background, (p.estimates || {}).background, ctx) +
      totalHTML(p) +
      (notes.length ? '<ul class="adv-notes">' + notes.map(function (n) { return "<li>" + E(n) + "</li>"; }).join("") + "</ul>" : "") +
      "</section>";
  }

  function altNums(p) {
    // what the "why" line above already gives is not given again
    var nums = [], why = String(p.why || ""), s = p.summary || {};
    if (num(p.total_gb) && !/ of [\d.]+ GB/.test(why)) nums.push("~" + gb(p.total_gb) + (num(p.limit_gb) ? " of a " + gb(p.limit_gb) + " budget" : ""));
    if (num(s.decode_turn_tps) && !/tok\/s in a typical/.test(why)) nums.push("~" + tps(s.decode_turn_tps) + " tok/s in a " + ctxK(s.turn_ctx) + " turn");
    if (num(s.prefill_s) && !/first reply after wake/.test(why)) nums.push("first reply after wake ~" + secs(s.prefill_s));
    nums.push(p.downloaded ? (nums.length ? "on this Mac" : "On this Mac") : (num(p.download_gb) && p.download_gb > 0 ? "~" + gb(p.download_gb) + " to download" : "download size unknown"));
    return nums;
  }
  function altHTML(p, uid) {
    var key = planKey(p), nums = altNums(p);
    return '<li class="adv-alt' + (ST.sel === key ? " is-picked" : "") + '" data-plan="' + E(key) + '">' +
      '<div class="adv-alt-top"><span class="adv-alt-l">' + E(p.label || "Another option") + "</span>" +
      badgesHTML(p) + (p.verified ? "" : tag("warn", "not yet verified",
        (p.primary && p.primary.verified_detail) || "not drilled")) + "</div>" +
      '<div class="adv-alt-n">' + E(planHeading(p)) + "</div>" +
      (p.why ? '<p class="adv-why">' + whyHTML(p.why) + "</p>" : "") +
      '<p class="adv-alt-s">' + E(nums.join(" · ")) + "</p>" +
      '<div class="adv-alt-pick">' + pickHTML(p, key, false, uid) + "</div>" +
      "</li>";
  }

  function wontHTML(list) {
    if (!Array.isArray(list) || !list.length) return "";
    return '<details class="adv-wont"><summary>' + G.chev +
      E(plural(list.length, "model won't work well here", "models won't work well here")) + "</summary>" +
      wontList(list) + "</details>";
  }
  function wontList(list) {
    return '<ul class="adv-wont-l">' + list.map(function (w) {
      return "<li><b>" + E(w.label || w.id) + "</b>" + (w.uncensored ? uncChip() : "") +
        "<span>" + E(w.reason || "") + "</span></li>";
    }).join("") + "</ul>";
  }

  // the sums behind the figures, for one plan
  function sumsHTML(p, bare) {
    var f = (ST.state && ST.state.formulas) || {}, lim = limits(), rows = [];
    function row(k, code, extra) {
      if (!code && !extra) return;
      rows.push("<dt>" + E(k) + "</dt><dd>" + (code ? "<code>" + E(code) + "</code>" : "") +
        (extra ? "<span>" + E(extra) + "</span>" : "") + "</dd>");
    }
    row("Memory budget", lim.formula || f.limit, bare ? "" : lim.note || "");
    if (p) {
      [["primary", p.primary], ["background", p.background]].forEach(function (pair) {
        var e = (p.estimates || {})[pair[0]], lane = pair[1];
        if (!e || !lane) return;
        var fo = e.formula || {}, b = e.basis || {}, r = e.range || {}, nm = laneLabel(lane);
        row(nm + " · speed in a " + ctxK(e.turn_ctx) + " turn", fo.decode,
          "basis: " + basisText(b.decode) + (rangeText(r.decode, "tok/s", 1) ? " · range " + rangeText(r.decode, "tok/s", 1) : ""));
        row(nm + " · short replies", fo.decode_short,
          "basis: " + basisText(b.decode_short) + (rangeText(r.decode_short, "tok/s", 1) ? " · range " + rangeText(r.decode_short, "tok/s", 1) : ""));
        row(nm + " · first reply after wake", fo.prefill,
          "basis: " + basisText(b.prefill) + (rangeText(r.prefill, "s", 1) ? " · range " + rangeText(r.prefill, "s", 1) : ""));
        row(nm + " · memory with its cache", fo.resident,
          "basis: " + basisText(b.resident) + (rangeText(r.resident, "GB", 1) ? " · range " + rangeText(r.resident, "GB", 1) : ""));
      });
    }
    row("Ranking", f.score, [f.recommended, f.relaxation].filter(Boolean).join(" "));
    return rows.length ? "<dl>" + rows.join("") + "</dl>" : "";
  }
  function howHTML(p) {
    var f = (ST.state && ST.state.formulas) || {};
    return '<details class="adv-how"><summary>' + G.chev + "How we estimate</summary>" +
      '<div class="adv-how-b"><p>' + E("Every figure here is an estimate (marked ~) unless it says measured here. " +
        (f.range ? "Ranges: " + f.range + "." : "")) + "</p>" + sumsHTML(p) + "</div></details>";
  }

  function noneHTML(r) {
    return '<p class="adv-none">' + E("No plan in the catalog fits this Mac" +
      ((r.notes || [])[0] ? ": " + r.notes[0] : ".")) + "</p>";
  }
  function resultHTML(uid, ctx) {
    var r = ST.result;
    if (!r) return "";
    var h = "";
    if (ST.rankErr) h += '<p class="adv-err" role="alert">' + E(ST.rankErr) + "</p>";
    if (r.recommended && r.recommended.primary) h += recHTML(r.recommended, uid, ctx);
    else {
      h += noneHTML(r);
    }
    var alts = (r.alternatives || []).filter(function (p) { return p && p.primary; });
    if (alts.length) {
      h += '<div class="adv-h2">Or use one of these instead</div>' +
        '<ul class="adv-alts">' + alts.map(function (p) { return altHTML(p, uid); }).join("") + "</ul>";
    }
    h += wontHTML(r.wont);
    var planNotes = (r.recommended && r.recommended.notes) || [];
    var notes = (r.notes || []).filter(function (n) { return n && planNotes.indexOf(n) < 0; });
    if (notes.length) {
      h += '<ul class="adv-notes adv-gnotes">' + notes.map(function (n) { return "<li>" + E(n) + "</li>"; }).join("") + "</ul>";
    }
    h += howHTML(r.recommended);
    return h;
  }

  // the time that stands after "Last analyzed"; "" while nothing
  // was analyzed (loading, or the state failed to load) — never the clock
  function lastAnalyzed() {
    if (!ST.state) return "";
    var hwt = hw(), t = Math.max(num(hwt.dynamic_at) ? hwt.dynamic_at : 0, num(hwt.static_at) ? hwt.static_at : 0);
    t = t > 0 ? t : ST.fetchedAt;
    if (!(t > 0)) return "";
    // the time today; "Dec 20, 4:10 PM" on another day, the year when not this one
    var d = new Date(t < 1e12 ? t * 1000 : t), now = new Date();
    if (d.toDateString() === now.toDateString()) return time12(t);
    var o = { month: "short", day: "numeric" };
    if (d.getFullYear() !== now.getFullYear()) o.year = "numeric";
    return d.toLocaleDateString("en-US", o) + ", " + time12(t);
  }
  function lastText() { var t = lastAnalyzed(); return t ? "Last analyzed " + t : ""; }
  // the card's standing promise
  var PROMISE = "Advisory: nothing changes until you click.";
  // the reason in one readable measure, a figure never parted from its unit
  function whyHTML(t) { return E(t).replace(/(\d+ (?:s|GB|tok\/s))(?!\w)/g, '<span style="white-space:nowrap">$1</span>'); }
  function saveBarHTML() {
    if (!ST.state || !ST.answers) return "";
    var dirty = !ST.everSaved || !sameAnswers(answersBody(), ST.saved);
    if (!dirty && !ST.saveErr) return "";
    return '<div class="adv-savebar">' +
      (dirty ? '<button type="button" class="adv-b" data-adv-act="save-answers"' + (ST.saveBusy ? ' aria-disabled="true"' : "") + ">" +
        (ST.saveBusy ? "Saving…" : "Use these answers") + "</button>" +
        '<span class="adv-off">' + E("Keeps them for next time, here and in the model menu.") + "</span>" : "") +
      (ST.saveErr ? '<p class="adv-err" role="alert">' + E(ST.saveErr) + "</p>" : "") + "</div>";
  }

  // the degraded body when the advisor cannot answer: the memory-based
  // recommendation the onboarding state already carries, said plainly; with
  // none, the row every card draws for a read that failed
  function fallbackHTML(ctx) {
    var rec = (ctx && ctx.data && ctx.data.recommendation) || null;
    if (!rec) {
      return '<div class="adv-fail" role="status"><span>' + E("Could not load the model advisor: " + ST.stateErr) + "</span>" +
        '<button type="button" class="ghost" data-adv-act="recheck">Retry</button></div>';
    }
    var h = '<p class="adv-err" role="status">' + E("The model advisor is not available (" + ST.stateErr +
      "), so this is the memory-based recommendation.") + "</p>";
    if (rec.primary) {
      h += '<section class="adv-plan adv-rec is-picked"><h3 class="adv-plan-h">' +
        E((rec.primary_label || rec.primary) + " as the assistant" +
          (rec.background ? ", " + (rec.background_label || rec.background) + " for background work"
            : ", with no background lane")) + "</h3>" +
        (rec.why ? '<p class="adv-why">' + whyHTML(rec.why) + "</p>" : "") + "</section>";
    }
    return h;
  }

  function stepHTML(uid, ctx) {
    if (ST.stateErr && !ST.state) return detectedHTML(ctx) + fallbackHTML(ctx);
    if (!ST.state) {
      var compat = ctx && ctx.data && ctx.data.recommendation && ctx.data.recommendation.advisor;
      if (!ST.result && compat && compat.result && compat.result.recommended) ST.result = compat.result;
      return '<div class="adv-top">' + detectedHTML(ctx) +
        '<p class="adv-wait" role="status">Reading this Mac…</p></div>' +
        '<div class="adv-res" data-adv-part="res">' + resultHTML(uid, ctx) + "</div>";
    }
    return unsupportedHTML() +
      '<div class="adv-top">' + detectedHTML(ctx) + questionsHTML(uid) + "</div>" +
      // outside .adv-res on purpose: a live region that is itself replaced is
      // not announced, so the re-rank status keeps its own stable node
      '<p class="adv-status" role="status" data-adv-part="status">' + E(ST.status) + "</p>" +
      '<div class="adv-res" data-adv-part="res">' + resultHTML(uid, ctx) + "</div>";
  }
  function unsupportedHTML() {
    var h = hw();
    return h.supported === false
      ? '<p class="adv-bad">' + E(h.unsupported_reason || "Local models need Apple silicon.") + "</p>" : "";
  }

  function innerHTML(mode, uid, ctx) {
    return mode === "card" ? cardHTML() : mode === "fold" ? foldHTML(uid)
      : mode === "how" ? howRootHTML() : stepHTML(uid, ctx);
  }
  function rootHTML(mode, ctx) {
    var uid = mode === "step" ? "s" : "c";
    return '<div class="adv" data-adv-root="' + mode + '" data-uid="' + uid + '">' +
      innerHTML(mode, uid, ctx) + "</div>";
  }

  // ==========================================================================
  // the table (Settings › Models)
  // ==========================================================================
  function txt(n) { return n ? String(n.textContent || "").replace(/\s+/g, " ").trim() : ""; }
  function menuRows() {
    var d = D();
    if (!d || typeof d.querySelectorAll !== "function") return [];
    try { return Array.prototype.slice.call(d.querySelectorAll(".mmi[data-id]")); } catch (e) { return []; }
  }
  function estOf(id, plan) {
    var m = (ST.result && ST.result.models) || {}, s = (ST.state && ST.state.models) || {};
    return m[id] || (plan && plan.estimates && plan.estimates.primary) || s[id] || (ROWS[id] && ROWS[id].advice) || {};
  }
  // the models the table shows: what is on this Mac, being downloaded, or
  // failed to download. From the model menu's rows; while the menu has none,
  // from what the advisor knows.
  function listModels() {
    var out = [], rows = menuRows(), seen = {};
    rows.forEach(function (r) {
      var a = function (k) { return r.getAttribute("data-" + k) || ""; }, id = a("id"), m = ROWS[id] || {};
      var o = { id: id, label: txt(r.querySelector(".nm")) || id, active: a("active") === "1", here: a("dl") === "1",
                busy: a("busy") === "1", uncensored: a("uncensored") === "1", fit: a("fit"),
                fitText: txt(r.querySelector(".mmfit")), err: txt(r.querySelector(".mm-dlerr")),
                disk: a("disk") === "short" ? txt(r.querySelector(".mmdisk")) || txt(r.querySelector(".rm2.why")) || "Not enough free disk" : "",
                tested: txt(r.querySelector(".mmunv")), left: m.remaining_gb, solo: (m.advice || {}).verdict_solo,
                jobs: m.lane_only === true };
      if (o.active || o.here || o.busy || o.err) out.push(o);
    });
    if (!rows.length && ST.state) {
      var cur = currentIds(), now = nowPlan();
      var put = function (l, active) {
        if (!l || !l.id || seen[l.id]) return;
        seen[l.id] = 1;
        out.push({ id: l.id, label: laneLabel(l), active: active, here: true, uncensored: l.uncensored === true,
                   fit: l.fit || "", tested: l.verified === false ? "unverified" : "" });
      };
      if (cur.active) put(now && now.primary && now.primary.id === cur.active ? now.primary : { id: cur.active }, true);
      allPlans().forEach(function (p) { lanes(p).forEach(function (l) { if (l.downloaded) put(l, false); }); });
    }
    var plans = allPlans().map(function (p) { return p.primary.id; });
    out.forEach(function (o, i) {
      o.i = i;
      o.plan = allPlans()[plans.indexOf(o.id)] || null;
      o.est = estOf(o.id, o.plan);
      // the model in use, the advisor's plans in their order, the rest from the
      // fastest down, then what is not here yet
      o.at = o.active ? 0 : !o.here ? 3000 : o.plan ? 1 + plans.indexOf(o.id) : 2000 - Math.min(1000, o.est.decode_turn_tps || 0);
    });
    return out.sort(function (a, b) { return (a.at - b.at) || (a.i - b.i); });
  }
  function nowPlan() {
    return (ST.result && ST.result.current) || (ST.state && ST.state.current && ST.state.current.plan) || null;
  }
  function verdict() {
    try { return typeof W.hermesModelState === "function" ? W.hermesModelState() : "awake"; } catch (e) { return "awake"; }
  }

  // one word for what the plan is good at; "Another option" says nothing
  var TAGS = { "Better answers": "Best answers", "Lighter on battery": "Light on battery",
               "Another option": "", Alternative: "", Uncensored: "" };
  function planTag(p) {
    var l = p ? String(p.label || "") : "";
    return Object.prototype.hasOwnProperty.call(TAGS, l) ? TAGS[l] : l;
  }
  // at most one tag, and Uncensored always wins the place
  function oneTag(unc, p) {
    if (unc) return '<span class="adv-tag warn" title="' + E("No refusals: the approval gate is the only brake") + '">Uncensored</span>';
    var t = planTag(p);
    return t ? tag("ok", t) : "";
  }
  // what changes the meaning of the row, on a line of its own; "" for most rows
  function rowNote(o) {
    var failed = /failed (\d+)\/(\d+)/.exec(o.tested), w = wontOf(o.id), warn = [], out;
    if (o.busy) return num(o.left) && o.left > 0 ? ["", gb(o.left) + " to go"] : null;
    if (o.fit === "no") return ["bad", o.fitText || fitLine("no")];
    if (o.err && !o.here) return ["bad", "The download failed: " + plain(o.err).replace(/\.$/, "") + (o.disk ? ". " + capital(o.disk) : "")];
    if (o.fit === "tight") warn.push(o.fitText || fitLine("tight"));
    else if (o.solo === "no") warn.push("Needs more memory than a model may use here (" + gb(limits().limit_gb) + ")");
    else if (o.solo === "tight" || (o.plan && (o.plan.badges || []).indexOf("tight") >= 0)) warn.push("Tight on this Mac, expect swapping");
    // the reason's first words; its figures are in the row, the rest in the title
    if (w && /^(small|slow|vision)$/.test(w.kind)) warn.push(String(w.reason).split(/ \(|: /)[0].replace(/\.$/, ""));
    if (failed) warn.push("Failed the tool test: " + failed[1] + " of " + failed[2]);
    out = warn.concat(o.jobs ? ["For background jobs"] : [], /^unverified/.test(o.tested) ? ["Not yet tested with tools"] : []);
    return out.length ? [warn.length ? "warn" : "", out.join(" · ")] : null;
  }
  function capital(t) { return t.charAt(0).toUpperCase() + t.slice(1); }
  function wontOf(id) { return ((ST.result && ST.result.wont) || []).filter(function (x) { return x && x.id === id && x.reason; })[0]; }
  // the same in full, and where the test is
  function rowTitle(o) {
    var w = wontOf(o.id), out = [];
    if (/^unverified/.test(o.tested)) out.push("Not yet verified for tools (model menu › Details › Drill)");
    if (w) out.push(String(w.reason));
    return out.join("\n");
  }
  function figure(o, k, val, unit, range, nd) {
    var e = o.est, v = e[k];
    if (!num(v)) return '<span role="cell" class="adv-c none"><span aria-hidden="true">–</span><span class="adv-vh">not known</span></span>';
    var b = (e.basis || {})[range], r = rangeText((e.range || {})[range], "", nd), here = b === "measured-here";
    return '<span role="cell" class="adv-c"' + (b || r ? ' title="' + E((here ? "Measured here" : "Estimated") +
      (r ? ", " + r : "")) + '"' : "") + ">" + (here ? "" : "~") + E(val(v)) + (unit ? '<span class="adv-u">' + unit + "</span>" : "") + "</span>";
  }
  function rowHTML(o, v) {
    var n = rowNote(o), t = rowTitle(o), ti = t ? ' title="' + E(t) + '"' : "";
    // the state of the model in use, in the words the model menu has for it
    var loading = v === "starting" && ST.switchTo ? ST.switchTo === o.id : v === "starting" && o.active;
    var word = o.busy ? "Downloading" : loading ? "Starting…"
      : o.active ? (v === "paused" ? "Paused" : v === "offline" ? "Offline" : "In use")
      : o.fit === "no" ? "Too big" : o.jobs && o.here && laneModel() === o.id ? "Background" : "";
    // a model for background jobs: its [Use] is that, never the assistant
    var jobs = o.jobs && o.here;
    var act = word
      ? '<span class="adv-st' + (o.active ? " on" : "") + '" data-mid="' + E(o.id) + '" tabindex="-1">' + E(word) + "</span>"
      : '<button type="button" class="adv-b" data-adv-act="' + (jobs ? "jobs" : "use") + '" data-mid="' + E(o.id) + '" aria-label="' +
        E((o.here ? "Use " : "Retry the download of ") + o.label + (jobs ? " for background jobs" : "")) + '"' + ti + (ST.using || (!o.here && o.disk) ? ' aria-disabled="true"' : "") + ">" +
        (o.here ? "Use" : "Retry") + "</button>";
    var dot = !o.active ? "" : '<span class="pdot ' + (v === "asleep" ? "idle" : v === "paused" ? "paused" : v === "offline" ? "off" : loading ? "busy" : "on") +
      '" aria-hidden="true"' + (v === "asleep" ? ' title="Asleep: it wakes with your next message"' : "") + "></span>";
    return '<div role="row" class="adv-tr' + (o.active ? " on" : "") + '"' + (o.active ? ' aria-current="true"' : "") + ">" +
      '<span role="rowheader" class="adv-nm">' + dot + '<span class="adv-nm-t"' + ti + ">" + E(o.label) + "</span>" + oneTag(o.uncensored, o.plan) +
      (n ? '<span class="adv-note ' + n[0] + '">' + E(capital(n[1])) + "</span>" : "") + "</span>" +
      '<span role="none" class="adv-figs">' + figure(o, "decode_turn_tps", tps, " tok/s", "decode", 0) +
      figure(o, "resident_gb", gb, "", "resident", 1) + figure(o, "prefill_s", secs, " to first reply", "prefill", 0) + "</span>" +
      '<span role="cell" class="adv-do">' + act + "</span></div>";
  }
  var HEADS = [["Tokens per second", "Estimated speed of a typical reply on this Mac"],
               ["Memory", "Estimated memory with its cache"],
               ["First reply", "Time to read the setup before the first reply, once the model is loaded"]];
  var KEY = "~ is an estimate, the rest was measured here. First reply is timed from when the model is loaded, and loading takes about 30–60 s.";
  function failRow(text, act, busy) {
    return '<div class="adv-fail" role="status"><span>' + E(text) + "</span>" +
      '<button type="button" class="ghost" data-adv-act="' + act + '"' + (busy ? ' aria-disabled="true"' : "") + ">Retry</button></div>";
  }
  // the table, then one line for what could not be read
  function tabHTML() {
    var v = verdict(), rows = listModels(), h = "", now = rows.filter(function (o) { return o.active; })[0];
    if (v !== "starting" || (now && now.id === ST.switchTo)) ST.switchTo = "";
    else if (ST.mine) ST.switchTo = ST.using;
    if (rows.length) {
      h = '<div class="adv-t" role="table" aria-label="Models on this Mac"><div role="row" class="adv-tr adv-th">' +
        '<span role="columnheader" class="adv-nm">On this Mac</span><span role="none" class="adv-figs">' +
        HEADS.map(function (c) { return '<span role="columnheader" class="adv-c" title="' + E(c[1]) + '">' + E(c[0]) + "</span>"; }).join("") +
        '</span><span role="columnheader" class="adv-do"><span class="adv-vh">Status</span></span></div>' +
        rows.map(function (o) { return rowHTML(o, v); }).join("") + "</div>" + (ST.state ? '<p class="adv-key">' + E(KEY) + "</p>" : "") + laneHTMLRow();
    }
    h += unsupportedHTML();
    if (!ST.state && ST.readErr) h += failRow("Could not load the figures and suggestions: " + ST.readErr, "recheck", !!ST.loading);
    else if (ST.recheckErr && !(ST.open && ST.how)) h += failRow(ST.recheckErr.replace(/\.$/, ""), "recheck", !!ST.loading);
    if (ST.menuLate) h += failRow("Could not load the list of models", "menu", ST.menuBusy);
    else if (!rows.length && !ST.readErr) {
      h += '<p class="adv-wait" role="status">' + (ST.state && menuRows().length ? "No model is on this Mac yet." : "Reading this Mac…") + "</p>";
    }
    return h;
  }
  var CHEV = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 6l6 6-6 6"/></svg>';
  function moreHTML(act, label, open, ctrl, sub) {
    return '<button type="button" class="adv-more" data-adv-act="' + act + '" aria-expanded="' + (open ? "true" : "false") +
      '" aria-controls="' + ctrl + '">' + CHEV + '<span class="adv-more-n">' + E(label) + "</span>" +
      (sub != null ? '<span class="adv-more-s"></span>' : "") + "</button>";
  }
  // ---- background jobs ------------------------------------------------------
  // The second model server (aux_bglane.py). `W.hermesBgLane` is /api/models'
  // `bg` block, set by the page each time it reads the menu; a Start or a Stop
  // puts its own answer there. Nothing here starts anything but a click.
  function lane() { var b = W.hermesBgLane; return b && typeof b === "object" && b.model && b.state ? b : null; }
  function laneModel() { var b = lane(); return b ? b.next || b.model : ""; }
  function laneRow(id) { return ROWS[id] || { id: id }; }
  function laneName(id) { return laneRow(id).label || String(id).split("/").pop(); }
  // what can be chosen: the models for background jobs that are here, and the
  // one that is set
  function laneChoices() {
    var now = laneModel(), ids = menuRows().map(function (r) { return r.getAttribute("data-id"); }).filter(function (id) {
      var m = laneRow(id);
      return id === now || (m.downloaded && !m.active && (m.role === "background" || m.lane_only === true));
    });
    return ids.indexOf(now) < 0 ? [now].concat(ids) : ids;
  }
  function pairOf(id) { return laneRow(id).as_lane || {}; }
  function laneNote(b, id) {
    var m = laneRow(id), p = pairOf(id), on = b.state === "running", out = [];
    if (b.state === "failed") return ["bad", b.error || "It stopped by itself."];
    if (b.state === "starting") return ["", "Loading, about 30–60 s."];
    if (on && b.next) return ["", laneName(b.model) + " is still running. Stop it, then start " + laneName(b.next) + "."];
    if (on) return ["", "Doing the brief, news and For You. It keeps its memory until you press Stop. Pausing the assistant does not stop it."];
    if (m.downloaded === false) return ["warn", laneName(id) + " is not on this Mac yet. Download it first."];
    out.push(m.active ? "It is the assistant now." : p.text || "");
    if (p.verdict !== "no" && !m.active) out.push("Off until you press Start, also after a restart.");
    return [p.verdict === "no" ? "bad" : p.verdict === "tight" ? "warn" : "", out.join(" ").trim()];
  }
  function laneHTMLRow() {
    var b = lane();
    if (!b) return "";
    var id = laneModel(), m = laneRow(id), n = laneNote(b, id), list = laneChoices(), busy = ST.laneBusy;
    var up = b.state === "running" || b.state === "starting";
    var hold = busy || (!up && (m.downloaded === false || m.active || pairOf(id).verdict === "no"));
    return '<div class="adv-jobs" role="group" aria-label="Background jobs"><span class="adv-nm"><span class="pdot ' +
      (b.state === "running" ? "on" : b.state === "starting" ? "busy" : b.state === "failed" ? "off" : "idle") + '" aria-hidden="true"></span>' +
      '<span class="adv-nm-t">Background jobs</span><span class="adv-st" role="status">' +
      ({ running: "On", starting: "Starting…", failed: "Stopped" }[b.state] || "Off") + "</span>" +
      (n[1] ? '<span class="adv-note ' + n[0] + '">' + E(n[1]) + "</span>" : "") + "</span>" +
      '<span class="adv-jobs-do">' + (list.length > 1
        ? '<select data-lane-pick aria-label="Model for background jobs"' + (busy ? " disabled" : "") + ">" + list.map(function (x) {
          var v = pairOf(x).verdict;
          return '<option value="' + E(x) + '"' + (x === id ? " selected" : "") + (v === "no" && x !== id ? " disabled" : "") + ">" +
            E(laneName(x) + (v === "no" ? " (does not fit)" : "")) + "</option>";
        }).join("") + "</select>" : '<span class="adv-c">' + E(laneName(id)) + "</span>") +
      '<button type="button" class="adv-b" data-lane-btn data-adv-act="' + (up ? "lane-stop" : "lane-start") + '" aria-label="' +
        (up ? "Stop" : "Start") + ' the background model"' + (hold ? ' aria-disabled="true"' : "") + ">" + (up ? "Stop" : "Start") + "</button></span></div>";
  }
  function laneSaid(d) {
    if (!d || !d.model) return;
    var b = W.hermesBgLane || {}, got = { model: d.model, label: laneName(d.model), online: !!d.online, state: d.state, next: d.next || null };
    if (d.error) got.error = d.error;
    W.hermesBgLane = got;
    paintRoots("status");
    if (d.state === "starting") laneWatch();
    else if (b.state !== d.state && typeof W.loadModels === "function") W.loadModels();
  }
  // while it loads, and only while this page can be seen, it is asked again
  function laneWatch() {
    if (ST.laneTimer) return;
    ST.laneTimer = setTimeout(async function () {
      ST.laneTimer = null;
      var b = lane(), d = D(), el = byId(CARD_ID);
      if (!b || b.state !== "starting") return;
      if ((d && d.hidden) || !el || (el.closest && el.closest("[hidden]"))) { laneWatch(); return; }
      var r = await jreq("/api/bg-lane");
      if (r.ok) laneSaid(r.data); else laneWatch();
    }, 3000);
  }
  async function laneAct(what) {
    if (ST.laneBusy) return;
    ST.laneBusy = what;
    setMsg("use", what === "stop" ? "Stopping the background model…" : "", false);
    var r = await jreq("/api/bg-lane", { action: what });
    ST.laneBusy = "";
    if (r.ok) { setMsg("use", "", false); laneSaid(r.data); }
    else setMsg("use", (what === "stop" ? "Not stopped: " : "Not started: ") + actErr(r, "the dashboard did not answer"), true);
    paintRoots("status");
  }
  async function lanePick(id) {
    var m = laneRow(id), p = pairOf(id);
    if (!id || ST.laneBusy || id === laneModel()) return;
    if (p.verdict === "no") { setMsg("use", p.text, true); return; }
    ST.laneBusy = "pick";
    try {
      await setLane({ id: id, label: laneName(id), downloaded: m.downloaded !== false, uncensored: m.uncensored === true }, "use", p.text);
      var r = await jreq("/api/bg-lane");
      if (r.ok) laneSaid(r.data);
    } finally {
      ST.laneBusy = "";
      roots().forEach(function (root) { var t = root.querySelector('[data-adv-part="tab"]'); if (t) t.__h = null; });
      paintRoots("status");      // a refused choice: the list shows what is set
    }
  }

  var FIND = "Suggestions for this Mac, or search Hugging Face";
  function cardHTML() {
    return '<h2 class="adv-vh" tabindex="-1">Models on this Mac</h2><div data-adv-part="tab"></div>' + msgHTML("use") +
      moreHTML("more", "Find another model", ST.open, FOLD_ID, "");
  }
  // something behind the chevron went wrong while it is closed: the row says so
  function hiddenErr() {
    if (ST.open) return "";
    var keys = Object.keys(ST.msg).filter(function (k) { return k !== "use" && ST.msg[k][1]; });
    return ST.ackErr || ST.saveErr || ST.rankErr || (keys.length ? ST.msg[keys[0]][0] : "");
  }
  function paintCard(root) {
    var tab = root.querySelector('[data-adv-part="tab"]'), sub = root.querySelector(".adv-more-s");
    if (!tab || !sub) return;
    var h = tabHTML(), err = hiddenErr();
    if (tab.__h !== h) {
      var fk = focusKey(root);
      tab.innerHTML = tab.__h = h;
      refocus(root, fk);
    }
    if (sub.textContent !== (err || FIND)) sub.textContent = err || FIND;
    sub.classList.toggle("bad", !!err);
  }

  // ==========================================================================
  // behind "Find another model"
  // ==========================================================================
  // a plan with something left to do: a model that is not here, a lane that is
  // not set, a model the menu does not list
  function offers(p) { return !planHere(p) || wantsLane(p) || (menuRows().length > 0 && wantsAdd(p)); }
  // what to know about the recommended one: said under "Suggested for this Mac"
  function recNotes() { return ((ST.result && ST.result.recommended) || {}).notes || []; }
  function sugHTML(p) {
    var key = planKey(p), b = p.badges || [], nums = altNums(p);
    if (!p.verified && !/not yet verified/i.test(p.why || "")) nums.push("not yet verified for tools");
    return '<li class="adv-alt" data-plan="' + E(key) + '"><div class="adv-alt-top"><span class="adv-alt-n">' +
      E(p.background ? planHeading(p) : laneLabel(p.primary)) + "</span>" + oneTag(p.uncensored, p) +
      (b.indexOf("tight") >= 0 ? tag("warn", "tight", "Loads, but expect swapping under heavy use") : "") +
      (b.indexOf("slow") >= 0 ? tag("warn", "slow here", "Under 8 tok/s in a typical turn") : "") + "</div>" +
      (p.why ? '<p class="adv-why">' + whyHTML(p.why) + "</p>" : "") +
      '<p class="adv-alt-s"' + (p.verified ? "" : ' title="' + E((p.primary && p.primary.verified_detail) || "not drilled") + '"') + ">" +
      E(nums.join(" · ")) + "</p>" + actsHTML(p, key) + "</li>";
  }
  function suggestHTML() {
    var r = ST.result;
    if (!r) return "";
    var all = allPlans(), left = all.filter(offers), say = (r.relaxed || []).map(function (x) { return x && x.text; });
    return (ST.rankErr ? '<p class="adv-err" role="alert">' + E(ST.rankErr) + "</p>" : "") +
      '<h3 class="adv-fh" tabindex="-1">Suggested for this Mac</h3>' +
      say.concat(recNotes()).map(function (t) { return t ? '<p class="adv-none">' + E(t) + "</p>" : ""; }).join("") +
      (left.length ? '<ul class="adv-alts">' + left.map(sugHTML).join("") + "</ul>"
        : all.length ? '<p class="adv-none">Every suggestion is already on this Mac, in the list above.</p>' : noneHTML(r));
  }
  function foldHTML(uid) {
    if (!ST.state) return "";              // the failure, or the wait, is under the table
    return '<h3 class="adv-vh" data-adv-h tabindex="-1">What you want from a model</h3>' + questionsHTML(uid) +
      '<div data-adv-part="save">' + saveBarHTML() + "</div>" +
      '<p class="adv-status" role="status" data-adv-part="status">' + E(ST.status) + "</p>" +
      '<div class="adv-sug" data-adv-part="res"></div>';
  }
  // drawn again only when it says something else: a button that is at work, and
  // the focus on it, stay as they are
  function paintSug(root) {
    var node = root.querySelector('[data-adv-part="res"]'), h = node ? suggestHTML() : "", fk;
    if (!node || node.__h === h) return;
    fk = focusKey(root);
    node.innerHTML = node.__h = h;
    sayMsgs(node);
    refocus(root, fk);
  }

  function howRow(k, html, row) {
    return html ? '<div class="adv-hr"' + (row ? ' data-row="' + row + '"' : "") + "><h3>" + E(k) + '</h3><div class="adv-hv">' + html + "</div></div>" : "";
  }
  // why it is suggested, less the "Fits (23 of 48 GB): ..." sentence: the line
  // above already says those figures. With a lane that sentence says more, and
  // a suggestion that is not here yet has its whole reason in the list above.
  function whyRest(p) {
    var t = String(p.why || "");
    if (offers(p)) return "";
    return p.background ? t : t.replace(/(^|\.\s+)Fits\b.*?\.(?=\s|$)\s*/, "$1").trim();
  }
  // one suggestion with its full figures; its first line is what it is good at
  function planText(p) {
    var es = p.estimates || {}, why = whyRest(p), above = recNotes();
    var ns = (p.notes || []).filter(function (n) { return above.indexOf(n) < 0; });
    return laneHTML(planTag(p) || "Another option", p.primary, es.primary, null) +
      (p.background ? laneHTML("Background", p.background, es.background, null) : "") +
      (why ? '<p class="adv-why">' + whyHTML(why) + "</p>" : "") +
      ns.map(function (n) { return '<p class="adv-why">' + E(n) + "</p>"; }).join("");
  }
  function howInner() {
    var cur = nowPlan(), f = (ST.state && ST.state.formulas) || {}, lim = limits(), r = ST.result || {}, ram = hw().ram_gb, h = "";
    if (ST.state) {
      h += howRow("What you run now", cur && cur.primary
        ? "<b>" + E(planHeading(cur)) + "</b>" +
          // the sentence under it already begins with "Fits"
          (/^fits\b/i.test(cur.why || "") && cur.verdict === "fits" ? "" : ' <span class="adv-verdict v-' + E(cur.verdict || "none") + '">' + E(verdictText(cur.verdict)) + "</span>") +
          (cur.why ? '<p class="adv-why">' + whyHTML(cur.why) + "</p>" : "") +
          (cur.background ? "" : '<p class="adv-why">Briefings and news run on the assistant.</p>')
        : '<p class="adv-why">No model is active yet.</p>') +
        howRow("Detected on this Mac", detectedRows(null)) +
        howRow("Memory a model may use", num(lim.limit_gb) ? "<b>" + E(gb(lim.limit_gb) + (num(ram) ? " of " + Math.round(ram) + NB + "GB" : "")) + "</b>" +
          (lim.note ? '<p class="adv-why">' + E(lim.note + ".") + "</p>" : "") : "", "memory-limit") +
        howRow("The figures", '<p class="adv-why">' + E("Every figure is an estimate for this Mac unless it says measured here. Tokens per second is the speed " +
          "in a typical turn, memory includes the cache, and the first reply is the time to read the setup once the model is loaded " +
          "(loading takes about 30–60 s more)." +
          (f.range ? " Ranges: " + f.range + "." : "")) + "</p>") +
        howRow("The suggestions", allPlans().map(function (p) { return '<div class="adv-hp">' + planText(p) + "</div>"; }).join("")) +
        howRow("Will not work well here", (r.wont || []).length ? wontList(r.wont) : "") +
        howRow("Good to know", (r.notes || []).filter(function (n) { return n && n !== lim.note && recNotes().indexOf(n) < 0; }).map(function (n) {
          return '<p class="adv-why">' + E(n) + "</p>"; }).join("")) +
        howRow("The sums", '<div class="adv-how-b">' + sumsHTML(r.recommended, true) + "</div>");
    }
    return h + '<div class="adv-foot"><button type="button" class="adv-b" data-adv-act="recheck"' + (ST.loading ? ' aria-disabled="true"' : "") + ">" +
      (ST.loading ? "Checking…" : "Re-check") + '</button><span class="adv-off">' +
      E((lastText() ? lastText() + ". " : "") + PROMISE) + "</span>" +
      (ST.recheckErr ? '<p class="adv-err" role="alert">' + E(ST.recheckErr) + "</p>" : "") + "</div>";
  }
  function howRootHTML() {
    return moreHTML("how", "How this is worked out", ST.how, HOW_ID) +
      '<div class="adv-howf" id="' + HOW_ID + '"' + (ST.how ? "" : " hidden") + ">" + howInner() + "</div>";
  }

  // ---- painting OUR nodes only ----------------------------------------------
  function focusKey(root) {
    var d = D(), a = d && d.activeElement;
    if (!a || !root.contains || !root.contains(a) || !a.getAttribute) return null;
    var keys = ["data-lane-pick", "data-lane-btn", "data-use", "data-pri", "data-pow", "data-ack", "data-pick", "data-mid", "data-adv-act"];
    for (var i = 0; i < keys.length; i++) {
      var v = a.getAttribute(keys[i]);
      if (v != null) return { k: keys[i], v: v };
    }
    if (a.getAttribute("data-plan-act") != null) {
      return { k: "data-plan-act", v: a.getAttribute("data-plan-act"), plan: a.getAttribute("data-plan") };
    }
    return null;
  }
  function refocus(root, fk) {
    if (!fk) return;
    try {
      var list = root.querySelectorAll("[" + fk.k + "]"), next = null;
      for (var i = 0; i < list.length; i++) {
        if (list[i].getAttribute(fk.k) === fk.v &&
            (fk.plan == null || list[i].getAttribute("data-plan") === fk.plan)) {
          if (!list[i].disabled) list[i].focus({ preventScroll: true });
          return;
        }
        // an action that went: the plan's next one
        if (fk.plan != null && !next && !list[i].disabled && list[i].getAttribute("data-plan") === fk.plan) next = list[i];
      }
      if (next) { next.focus({ preventScroll: true }); return; }
      // the control went with the repaint (saved answers): what stands nearest
      // to where it was takes the focus, never the page's body
      headFocus(root, fk.plan != null);
    } catch (e) {}
  }
  // never a heading that is only there for a screen reader: the focus ring has
  // to be on something that can be seen
  function headFocus(root, plan) {
    if (root.getAttribute("data-adv-root") === "step") return;
    var pow = root.querySelectorAll(".adv-seg input:checked");
    var h = (plan && root.querySelector(".adv-fh")) || pow[pow.length - 1] || root.querySelector(".adv-do .adv-st, .adv-do .adv-b") ||
      root.querySelector("[data-adv-act]");
    if (h) h.focus({ preventScroll: true });
  }
  function roots() {
    var d = D();
    if (!d || typeof d.querySelectorAll !== "function") return [];
    try { return Array.prototype.slice.call(d.querySelectorAll("[data-adv-root]")); }
    catch (e) { return []; }
  }
  // part: "all" | "res" | "ack" | "save" | "status"; animate: the owner caused it
  function paintRoots(part, animate) {
    ensureCSS();
    roots().forEach(function (root) {
      var mode = root.getAttribute("data-adv-root") || "step";
      var uid = root.getAttribute("data-uid") || (mode === "step" ? "s" : "c");
      var ctx = mode === "step" ? ST.ctx : null;
      var fk = focusKey(root);
      try {
        if (mode === "card") { paintCard(root); return; }
        if (mode === "how") { if (part === "all" || part === "res") paintHow(root, fk); return; }
        if (part === "all") {
          root.innerHTML = innerHTML(mode, uid, ctx);
          if (mode === "fold") paintSug(root);
        } else {
          var node = root.querySelector('[data-adv-part="' + part + '"]');
          if (!node) return;
          if (part === "status") { node.textContent = ST.status || ""; return; }
          if (part === "res" && mode === "fold") paintSug(root);
          else node.innerHTML = part === "res" ? resultHTML(uid, ctx) : part === "ack" ? ackHTML() : saveBarHTML();
          if (animate && node.firstElementChild !== undefined) {
            try {
              if (part === "res") A().enter(node, "fade");
              else if (part === "ack" && node.firstElementChild) A().enter(node.firstElementChild, "rise");
            } catch (e) {}
          }
        }
      } catch (e) { warnOnce("paint", "could not render: " + e); return; }
      refocus(root, fk);
    });
  }
  function paintHow(root, fk) {
    var h = howRootHTML();
    if (root.__h === h) return;
    root.innerHTML = root.__h = h;
    refocus(root, fk);
  }

  // ---- interactions (one delegated listener per root) -----------------------
  function onUse(input) {
    var key = input.getAttribute("data-use"), on = !!input.checked;
    var a = ST.answers || (ST.answers = snapAnswers(null));
    if (key === "uncensored") {
      if (on && !ST.ackStored) {
        // the chip does not turn on until the acknowledgement is STORED
        input.checked = false;
        ST.pendingUnc = true; ST.ackErr = "";
        paintRoots("ack", true);
        var r = input.closest ? input.closest("[data-adv-root]") : null;
        var ack = r && r.querySelector('input[data-ack]');
        if (ack) { try { ack.focus(); } catch (e) {} }
        return;
      }
      ST.pendingUnc = false;
    }
    var uses = a.uses.filter(function (u) { return u !== key; });
    if (on) uses.push(key);
    if (!uses.filter(function (u) { return u !== "uncensored"; }).length) {
      // at least one real use: refuse to clear the last one
      input.checked = true;
      return;
    }
    a.uses = canonUses(uses);
    if (key === "uncensored") paintRoots("ack");
    syncChips();
    paintRoots("save");
    scheduleRank();
  }
  function canonUses(xs) {
    var order = usesList().map(function (u) { return u[0]; });
    return order.filter(function (u) { return xs.indexOf(u) >= 0; });
  }
  // every root's chip boxes follow the answers (the step and the card can
  // both be in the DOM; a native toggle only moves the one clicked)
  function syncChips() {
    roots().forEach(function (root) {
      try {
        Array.prototype.slice.call(root.querySelectorAll("input[data-use]")).forEach(function (i) {
          var k = i.getAttribute("data-use");
          var on = ST.answers.uses.indexOf(k) >= 0 && (k !== "uncensored" || ST.ackStored);
          if (!!i.checked !== on) i.checked = on;
        });
      } catch (e) {}
    });
  }
  async function onAck(input) {
    var want = !!input.checked;
    if (ST.ackBusy) { input.checked = !want; return; }
    ST.ackBusy = true; ST.ackErr = "";
    var visit = ST.visit;
    var r = await jreq("/api/advisor/answers", { uncensored_ack: want });
    ST.ackBusy = false;
    if (!r.ok) {
      ST.ackErr = (want ? "Could not store the acknowledgement: " : "Could not withdraw it: ") +
        actErr(r, "the advisor did not answer") + ".";
      paintRoots("ack");
      return;
    }
    var ans = (r.data && r.data.answers) || {};
    ST.ackStored = ans.uncensored_ack === true;
    if (ST.state && ST.state.answers) ST.state.answers.uncensored_ack = ST.ackStored;
    if (ans.saved_at != null) ST.everSaved = true;
    ST.saved = snapAnswers(ans);
    if (!ST.ackStored) ST.saved.uses = ST.saved.uses.filter(function (u) { return u !== "uncensored"; });
    var a = ST.answers || (ST.answers = snapAnswers(null));
    if (ST.ackStored) {
      ST.pendingUnc = false;
      // (it was ticked to try it out, and leaving the page dropped that)
      if (visit === ST.visit && a.uses.indexOf("uncensored") < 0) a.uses = canonUses(a.uses.concat(["uncensored"]));
    } else {
      a.uses = a.uses.filter(function (u) { return u !== "uncensored"; });
      ST.pendingUnc = false;
      // withdrawn: an uncensored pick the sheet already holds goes back to the
      // Recommended plan NOW, not when the re-rank answers (it may never: the
      // sheet tells apply ack_uncensored for an uncensored pick, and apply
      // trusts that flag)
      reconcilePick(false);
      paintRoots("res");
    }
    syncChips();
    paintRoots("ack");
    paintRoots("save");
    scheduleRank();
  }
  function onPick(input) {
    var key = input.getAttribute("data-pick");
    var r = ST.result || {};
    var p = findPlan(key);
    // belt and braces: the radio of an uncensored plan is disabled, and the plan
    // not found, while the acknowledgement is not stored
    if (!p) { input.checked = false; return; }
    var isRec = r.recommended && planKey(r.recommended) === key;
    ST.sel = isRec ? null : key;
    ST.userPicked = !isRec;
    sendPick(p);
    roots().forEach(function (root) {
      try {
        Array.prototype.slice.call(root.querySelectorAll("[data-plan]")).forEach(function (n) {
          if (n.tagName && n.tagName.toLowerCase() === "button") return;
          var mine = n.getAttribute("data-plan") === key;
          if (n.classList) n.classList.toggle("is-picked", mine);
        });
        Array.prototype.slice.call(root.querySelectorAll("input[data-pick]")).forEach(function (i) {
          var on = i.getAttribute("data-pick") === key;
          if (!!i.checked !== on) i.checked = on;
        });
      } catch (e) {}
    });
  }

  function wireRoot(root) {
    if (!root) return;
    if (window.hermesRoom) window.hermesRoom(root, [619, 520, 460, 360, 300]);
    root.onchange = function (ev) {
      var t = ev && ev.target;
      if (!t || !t.getAttribute) return;
      if (t.getAttribute("data-use") != null) return onUse(t);
      if (t.getAttribute("data-ack") != null) return onAck(t);
      if (t.getAttribute("data-pri") != null) {
        if (!t.checked) return;
        (ST.answers || (ST.answers = snapAnswers(null))).priority = t.value || t.getAttribute("data-pri");
        paintRoots("save"); scheduleRank(); return;
      }
      if (t.getAttribute("data-pow") != null) {
        if (!t.checked) return;
        (ST.answers || (ST.answers = snapAnswers(null))).power = t.value || t.getAttribute("data-pow");
        paintRoots("save"); scheduleRank(); return;
      }
      if (t.getAttribute("data-pick") != null) return onPick(t);
      if (t.getAttribute("data-lane-pick") != null) return lanePick(t.value);
    };
    root.onclick = function (ev) {
      var t = ev && ev.target;
      var b = t && t.closest ? t.closest("button") : null;
      if (!b || !root.contains(b) || b.disabled) return;
      var act = b.getAttribute("data-adv-act");
      if (act === "unc-cancel") {
        ST.pendingUnc = false; ST.ackErr = "";
        paintRoots("ack");
        try { var c = root.querySelector('input[data-use="uncensored"]'); if (c) c.focus(); } catch (e) {}
        return;
      }
      if (act === "recheck") { recheck(); return; }
      if (act === "save-answers") { saveAnswersClick(); return; }
      if (act === "more") { setOpen(!ST.open); return; }
      if (act === "how") { ST.how = !ST.how; showHow(); paintRoots("status"); return; }
      if (act === "menu") { menuAgain(); return; }
      if (act === "use") { if (!(ev.detail > 1)) useModel(b.getAttribute("data-mid")); return; }
      if (act === "jobs") { if (!(ev.detail > 1)) lanePick(b.getAttribute("data-mid")); return; }
      if (act === "lane-start" || act === "lane-stop") {
        if (!(ev.detail > 1) && b.getAttribute("aria-disabled") !== "true") laneAct(act.slice(5));
        return;
      }
      var pa = b.getAttribute("data-plan-act");
      // an action that is done leaves the row and the next one takes its place:
      // the second click of a double-click is not a press of that one
      if (pa && !(ev.detail > 1)) planAction(pa, b.getAttribute("data-plan"), b);
    };
  }

  // ==========================================================================
  // the onboarding step (shared contract 2)
  // ==========================================================================
  var step = {
    key: "models",
    title: "Your Mac, and the brain that fits it",
    sub: "Detected on this Mac, then matched to what you want to do. Nothing downloads until you press Download.",
    render: function (ctx) {
      ensureCSS();
      ST.ctx = ctx || null;
      return rootHTML("step", ctx);
    },
    wire: function (node, ctx) {
      if (ctx) ST.ctx = ctx;
      if (!node || typeof node.querySelector !== "function") return;
      var root = (node.getAttribute && node.getAttribute("data-adv-root") != null) ? node
        : node.querySelector('[data-adv-root="step"]');
      if (!root) return;
      wireRoot(root);
      // an owner's earlier pick of an alternative, made before this paint
      try {
        if (!ST.userPicked && ctx && typeof ctx.getPick === "function" && ST.result) {
          var gp = ctx.getPick() || {};
          var k = String(gp.primary || "") + "|" + String(gp.background || "");
          var p = findPlan(k), rec = ST.result.recommended;
          if (p && rec && planKey(rec) !== k && (!p.uncensored || ST.ackStored)) {
            ST.sel = k; ST.userPicked = true; ST.lastPickKey = k;
            paintRoots("res");
          }
        }
      } catch (e) {}
      // A NEW sheet open (a re-run) over a state this page read earlier: the
      // sheet's own state is fresh (open() re-reads it, a new ctx.data each
      // time) and ours may predate a download that finished since — the body
      // would quote "~23 GB to download" next to an action row that says
      // Continue. Re-read once per open (the server re-checks what is local).
      var fresh = !!(ctx && ctx.data && typeof ctx.data === "object" && ST.openData !== ctx.data);
      if (fresh) ST.openData = ctx.data;
      if (!ST.state && !ST.stateErr) {
        loadState(false);
      } else if (fresh && ST.state && !ST.loading) {
        loadState(false);
      }
      if (ST.state && ctx && typeof ctx.getPick === "function") {
        // a sheet whose pick is not the plan this body shows (a re-run over a
        // state this page already has, answers changed in Settings): hand it
        // over once, outside the paint that called us. Idempotent: a pick
        // that already matches sends nothing.
        var sp = selectedPlan(), gk = "";
        try { var g = ctx.getPick() || {}; gk = String(g.primary || "") + "|" + String(g.background || ""); }
        catch (e) { gk = ""; }
        // ...and at most once per plan per second: a sheet whose setPick
        // repaints the body AND declines to keep the pick would otherwise turn
        // render -> wire -> setPick -> render into a timer loop
        if (sp && planKey(sp) !== gk && !(ST.wireSent.key === planKey(sp) && Date.now() - ST.wireSent.at < 1000)) {
          ST.wireSent = { key: planKey(sp), at: Date.now() };
          setTimeout(function () { sendPick(sp); }, 0);
        }
      }
    },
    save: async function () {
      try {
        if (!ST.state || !ST.answers) return {};
        var body = answersBody();
        if (ST.everSaved && sameAnswers(body, ST.saved)) return {};
        var r = await jreq("/api/advisor/answers", body);
        if (r.status === 400) return { err: errOf(r, "The answers were not accepted") };
        if (!r.ok) return {};                          // advisory: never blocks onboarding
        var ans = (r.data && r.data.answers) || body;
        ST.saved = snapAnswers(ans);
        if (!ST.ackStored) ST.saved.uses = ST.saved.uses.filter(function (u) { return u !== "uncensored"; });
        ST.everSaved = true;
        return {};
      } catch (e) { return {}; }
    }
  };

  // ==========================================================================
  // the Settings card: mounting, its folds
  // ==========================================================================
  var CARD = null, HOW = null;       // one element each for the page's life
  function byId(id) { var d = D(); return d && typeof d.getElementById === "function" ? d.getElementById(id) : null; }
  function build(d) {
    var el = d.createElement("section");
    el.id = CARD_ID;
    el.className = "card glass set-legacy";
    el.style.order = "-1";
    // no heading band: its name, for the search field and a screen reader
    el.setAttribute("aria-label", "Models on this Mac");
    el.innerHTML = rootHTML("card", null) +
      '<div class="set-fold adv-fold" id="' + FOLD_ID + '" role="group" aria-label="Find another model" hidden>' +
      rootHTML("fold", null) + '<div data-adv-slot="how"></div></div>';
    HOW = d.createElement("div");
    HOW.innerHTML = rootHTML("how", null);
    Array.prototype.slice.call(el.querySelectorAll("[data-adv-root]")).concat(HOW.firstElementChild || HOW.firstChild).forEach(wireRoot);
    return el;
  }
  function mountCard(host) {
    var d = D();
    if (!d) return null;
    ensureCSS();
    var body = host || null;
    if (!body) {
      var panel = d.getElementById(PANEL_ID);
      // no panel yet => wait for the next mindExtras() pass; deliberately NO
      // #view-mind fallback (the relocator would file us under System & Data)
      if (!panel) return null;
      body = panel.querySelector(".set-body") || panel;
    }
    var el = d.getElementById(CARD_ID) || CARD, first = !el;
    if (first) el = CARD = build(d);
    if (el.parentNode !== body) {
      try { body.insertBefore(el, body.firstChild); } catch (e) {}
    }
    if (first) {
      if (typeof W.hermesCardStays === "function") W.hermesCardStays(el, body);
      try { if (typeof W.settingsRelocate === "function") W.settingsRelocate(); } catch (e) {}
      watchMenu();
    }
    watchLeave();
    sync();
    if (!ST.loading && (!ST.state || Date.now() - ST.fetchedAt > STALE_MS)) {
      if (!ST.state) ST.stateErr = "";
      loadState(false);
    }
    paintRoots("all");
    return el;
  }
  // The fold is two cards: this one's own part, and the Hugging Face search
  // under it. Either may be drawn first, so each calls this once it is there.
  function sync() {
    var el = byId(CARD_ID), hf = byId(HF_ID), fold = byId(FOLD_ID);
    if (!el || !fold) return;
    var b = el.querySelector('[data-adv-act="more"]'), slot = (hf && hf.querySelector('[data-adv-slot="how"]')) || el.querySelector('[data-adv-slot="how"]');
    b.setAttribute("aria-controls", FOLD_ID + (hf ? " " + HF_ID : ""));
    b.setAttribute("aria-expanded", ST.open ? "true" : "false");
    fold.hidden = !ST.open;
    if (hf) { hf.hidden = !ST.open; hf.setAttribute("data-join", "last"); }
    if (hf && ST.open) el.setAttribute("data-join", "first"); else el.removeAttribute("data-join");
    if (HOW && HOW.parentNode !== slot) slot.appendChild(HOW);
    showHow();
  }
  // no repaint: what is being typed or read in the fold stays as it is
  function showHow() {
    var f = HOW && HOW.querySelector("#" + HOW_ID), b = HOW && HOW.querySelector('[data-adv-act="how"]');
    if (!f || !b) return;
    f.hidden = !ST.how;
    b.setAttribute("aria-expanded", ST.how ? "true" : "false");
  }
  function setOpen(on) {
    ST.open = !!on;
    sync();
    paintRoots("status");            // the row's own words
  }
  // The page was left: the next visit starts with the table alone, and answers
  // that were only tried out do not go on ranking it.
  function left() {
    ST.open = ST.how = false;
    if (!stepLive()) {               // the answers are the first-run sheet's too
      // what was said on the card was read there
      ST.ackErr = ""; ST.saveErr = ""; ST.status = "";
      ST.pendingUnc = false;
      ST.visit++;
      // (answers on their way to be saved were not only tried out)
      var keep = ST.saving || ST.saved;
      if (keep && !sameAnswers(answersBody(), keep)) {
        if (ST.rankTimer) { clearTimeout(ST.rankTimer); ST.rankTimer = null; }
        ST.rankSeq++; ST.rankOut = false;
        ST.answers = snapAnswers(keep);
        if (rankedFor(ST.savedResult, keep)) ST.result = ST.savedResult;
      }
      // a ranking of other answers (the last one failed, or the acknowledgement
      // it needed was withdrawn) is not left standing for these: ask again
      if (rankedFor(ST.result, keep)) ST.rankErr = "";
      else if (keep && !ST.rankTimer && !ST.rankOut) scheduleRank();
    }
    sync();
    ST.msg = {};
    roots().forEach(sayMsgs);
    paintRoots("all");
  }
  var leaves = false, watched = false;
  function watchLeave() {
    if (leaves || !W.hermesSetOne || typeof W.hermesSetOne.left !== "function" || !byId(PANEL_ID)) return;
    leaves = true;
    W.hermesSetOne.left(PANEL_ID, left);
  }
  // The model menu's rows are the table's rows. It is re-read by the page
  // itself; whenever it, or the model's state in the pill, is drawn again the
  // table is compared with it, and redrawn only where it differs.
  function watchMenu() {
    if (watched || typeof W.MutationObserver !== "function") return;
    watched = true;
    var m = byId("model-menu"), p = byId("model-pill"), was = verdict();
    if (m) new W.MutationObserver(menuDrawn).observe(m, { childList: true, subtree: true, attributes: true, attributeFilter: ["data-busy", "data-active", "data-dl", "data-disk"] });
    // the pill also tells of every step of a turn, which is nothing to the table
    if (p) new W.MutationObserver(function () {
      var v = verdict();
      if (v !== was) { was = v; menuDrawn(); }
    }).observe(p, { childList: true, subtree: true, attributes: true, attributeFilter: ["class"] });
    // the page reads the menu at once; no rows after a while is a failed read
    if (m && !menuRows().length) setTimeout(function () {
      if (menuRows().length || typeof W.loadModels !== "function") return;
      ST.menuLate = true;
      paintRoots("status");
    }, MENU_MS);
  }
  function menuDrawn() {
    if (menuRows().length) ST.menuLate = false;
    roots().forEach(function (root) {
      var mode = root.getAttribute("data-adv-root");
      if (mode === "card") paintCard(root);
      else if (mode === "fold") paintSug(root);     // what is here now is no longer offered
    });
  }
  async function menuAgain() {
    if (ST.menuBusy) return;
    ST.menuBusy = true;
    paintRoots("status");
    try { await W.loadModels(); } catch (e) {}
    ST.menuBusy = false;
    ST.menuLate = !menuRows().length;
    paintRoots("status");
  }
  function recheck() {
    if (ST.loading) return;
    // the card keeps the failure on screen, with Retry held, until it is answered
    ST.stateErr = "";
    var p = loadState(true);
    paintRoots("all");
    return p;
  }
  async function saveAnswersClick() {
    if (ST.saveBusy) return;
    ST.saveBusy = true; ST.saveErr = "";
    paintRoots("save");
    ST.saving = answersBody();
    var r = await jreq("/api/advisor/answers", ST.saving);
    ST.saveBusy = false; ST.saving = null;
    if (r.ok) {
      var ans = (r.data && r.data.answers) || answersBody();
      ST.saved = snapAnswers(ans);
      if (!ST.ackStored) ST.saved.uses = ST.saved.uses.filter(function (u) { return u !== "uncensored"; });
      ST.everSaved = true;
      // what is on screen, unless the ranking of these answers failed or is on its way
      if (rankedFor(ST.result, ST.saved)) ST.savedResult = ST.result;
    } else {
      ST.saveErr = "Not saved: " + actErr(r, "the advisor did not answer") + ".";
    }
    paintRoots("save");
  }

  function setMsg(key, text, bad) {
    ST.msg[key] = [text, !!bad];
    roots().forEach(function (root) {
      sayMsgs(root);
      if (root.getAttribute("data-adv-root") === "card") paintCard(root);
    });
  }
  function sayMsgs(root) {
    Array.prototype.slice.call(root.querySelectorAll("p[data-msg]")).forEach(function (p) {
      var m = ST.msg[p.getAttribute("data-msg")] || ["", false];
      if (p.textContent !== m[0]) p.textContent = m[0];
      p.classList.toggle("bad", m[1]);
    });
  }
  function ask(text) {
    try { return typeof W.confirm === "function" ? !!W.confirm(text) : false; } catch (e) { return false; }
  }
  // the model menu's row for an id, or null
  function liveRow(id) {
    var d = D();
    if (!d || typeof d.querySelectorAll !== "function") return null;
    try {
      var rows = d.querySelectorAll(".mmi");
      for (var i = 0; i < rows.length; i++) if (rows[i].getAttribute("data-id") === id) return rows[i];
    } catch (e) {}
    return null;
  }
  function lanes(p) { return [p.primary, p.background].filter(function (l) { return l && l.id; }); }

  // A focused button that turns disabled drops focus to <body>, and turning it
  // back on does not return it, so a keyboard user lost their place in
  // Settings on every plan action (motion-overlays-4). Focus goes back to the
  // button — or, if a repaint replaced it, to the same action of the same
  // plan, then that plan's first enabled action, then its part's heading —
  // but only when it is still on <body>: focus the owner moved on purpose is
  // never taken (paintFoot's rule in aux_onboarding.js).
  function planRefocus(button, act, key, mode) {
    var d = D(), a = d && d.activeElement;
    if (a && a !== d.body) return;
    var to = (button && button.isConnected !== false && !button.disabled) ? button : null;
    if (!to) {
      roots().forEach(function (root) {
        if (to || (root.getAttribute("data-adv-root") || "") !== mode) return;
        var list = Array.prototype.slice.call(root.querySelectorAll("button[data-plan-act]")).filter(function (b) {
          return b.getAttribute("data-plan") === key && !b.disabled;
        });
        to = list.filter(function (b) { return b.getAttribute("data-plan-act") === act; })[0] || list[0] || null;
        if (!to) headFocus(root, true);
      });
    }
    if (to) { try { to.focus({ preventScroll: true }); } catch (e) {} }
  }

  async function planAction(act, key, button) {
    var p = findPlan(key);
    if (!p || ST.busy) return;
    ST.busy = act;
    var had = false, mode = "";
    try {
      var d0 = D();
      had = !!(button && d0 && d0.activeElement === button);
      var r0 = button && button.closest ? button.closest("[data-adv-root]") : null;
      mode = r0 ? r0.getAttribute("data-adv-root") || "" : "";
    } catch (e) {}
    try { if (button) button.disabled = true; } catch (e) {}
    try {
      if (act === "add") await actAdd(p, key);
      else if (act === "download") await actDownload(p, key);
      else if (act === "bg") await actBackground(p, key);
    } catch (e) {
      setMsg(key, "That did not work: " + "unexpected error" + ".", true);
    } finally {
      ST.busy = "";
      try { if (button && button.isConnected !== false) button.disabled = false; } catch (e) {}
      try { if (had) planRefocus(button, act, key, mode); } catch (e) {}
    }
    if (act === "add" || act === "download") menuRead();
  }
  // The menu is read again after an add. A plan that is all in it now loses its
  // Add button, and the keyboard goes on to the plan's next action.
  async function menuRead() {
    try { if (typeof W.loadModels === "function") await W.loadModels(); } catch (e) {}
    menuDrawn();
  }
  // [Use]: the model menu's own switch. [Retry]: its own download, for one that
  // failed. The button is held, not disabled, so it keeps the focus.
  async function useModel(id) {
    var o = listModels().filter(function (x) { return x.id === id; })[0], row = liveRow(id), get = !!o && !!o.err && !o.here, got;
    if (!id || ST.using || (get && o.disk)) return;      // (a full disk: the row says so)
    ST.using = id;
    ST.mine = !get && verdict() !== "starting";
    setMsg("use", "", false);
    try {
      if (get) got = typeof W.onModelClick === "function" ? await W.onModelClick(row) : "";
      // a row that left the table since it was drawn still gets its answer
      else got = await actSwitch(o || { id: id, label: txt(row && row.querySelector(".nm")) || id }, "use");
      if (get && got) setMsg("use", "The download of " + o.label + " did not start: " + plain(got) + ".", true);
    } catch (e) {
      setMsg("use", "That did not work: unexpected error.", true);
    }
    ST.using = "";
    ST.mine = false;
    // only a switch that began: a cancelled or refused one leaves the row that
    // is loading as it is
    if (!get && got === true) ST.switchTo = id;
    paintRoots("status");
  }
  async function addOne(id) {
    var r = await jreq("/api/models/add", { id: id });
    return r.ok ? "" : actErr(r, "the model menu did not take it");
  }
  async function actAdd(p, key) {
    var errs = [];
    var ls = lanes(p);
    for (var i = 0; i < ls.length; i++) {
      var e = await addOne(ls[i].id);
      if (e) errs.push(laneLabel(ls[i]) + ": " + e);
    }
    if (errs.length) setMsg(key, "Not added: " + errs.join(" · ") + ".", true);
    else setMsg(key, "In the model menu: " + ls.map(laneLabel).join(" and ") + ".", false);
  }
  async function actDownload(p, key) {
    if (p.disk_ok === false) return;
    var todo = lanes(p).filter(function (l) { return !l.downloaded; });
    if (!todo.length) { setMsg(key, "Everything in this plan is already on this Mac.", false); return; }
    var free = hw().disk_free_gb;
    var size = (p.download_unknown && !p.download_gb) ? "a download of unknown size" : "~" + gb(p.download_gb) + " download";
    if (!ask("Download " + todo.map(laneLabel).join(" and ") + "?\n" + size +
             (num(free) ? " · " + gb(free) + " free" : "") +
             "\nIt keeps downloading in the background — keep the app open. Nothing is switched.")) return;
    var started = [], errs = [];
    for (var i = 0; i < todo.length; i++) {
      var l = todo[i];
      var e = await addOne(l.id);
      if (e) { errs.push(laneLabel(l) + ": " + e); continue; }
      var r = await jreq("/api/models/download", { id: l.id });
      if (r.ok) started.push(laneLabel(l));
      else errs.push(laneLabel(l) + ": " + (r.data && r.data.error === "not enough free disk"
        ? "not enough free disk" : actErr(r, "the download did not start")));
    }
    if (errs.length) setMsg(key, (started.length ? "Downloading " + started.join(" and ") + ". " : "") +
      "Did not start: " + errs.join(" · ") + ".", true);
    else setMsg(key, "Downloading " + started.join(" and ") + ". The list above shows when it is done.", false);
  }
  async function actBackground(p, key) {
    var l = p.background;
    if (l && l.id) await setLane(l, key, "");
  }
  async function setLane(l, key, pair) {
    // bg-model is written whether or not the weights are here, and the lane
    // pulls a missing model itself when it starts (past the dashboard's disk
    // check): say so BEFORE the click is confirmed, not after
    var nm = laneLabel(l), note = " It takes effect the next time the background lane starts." +
      (l.downloaded ? "" : " " + nm + " is not on this Mac yet, so the lane would have to download it when it starts: press Download first.");
    var said = (pair ? "\n\n" + pair + "\n\n" : "") + (pair ? note.trim() : note);
    var body = { background: l.id };
    if (l.uncensored) {
      if (!ask((ackText() || nm + " is an uncensored model.") + "\n\nUse " + nm +
               " as the background lane anyway?" + said)) return;
      body.ack_uncensored = true;
    } else if (!ask("Use " + nm + " for background jobs?" + said)) return;
    var r = await jreq("/api/onboarding/apply", body);
    if (r.status === 409 && r.data && r.data.needs_ack && body.ack_uncensored !== true) {
      // a lane the advisor did not know was uncensored: acknowledge, then ONE retry
      if (!ask((ackText() || nm + " is an uncensored model.") + "\n\nUse " + nm +
               " as the background lane anyway?")) { setMsg(key, "Nothing changed.", false); return; }
      r = await jreq("/api/onboarding/apply", { background: l.id, ack_uncensored: true });
    }
    var ap = (r.data && r.data.applied) || {};
    if (r.ok && (ap.background || ap.background_lane || ap.background_pending)) {
      setMsg(key, ap.background_note ? String(ap.background_note) + "."
        : nm + " is set for background jobs." + note, false);
    } else {
      setMsg(key, "The model for background jobs was not changed: " + actErr(r, "the dashboard refused") + ".", true);
    }
  }
  async function actSwitch(l, key) {
    var nm = laneLabel(l);
    // The row can be stale (drawn from the advisor's state while the menu had
    // none): when the model menu has a LIVE row for this model, its data-* are
    // the truth. Never restart the model server for a model that is already
    // the assistant, and never let the menu turn this button into a download
    // because it does not see the weights yet.
    var live = liveRow(l.id);
    if (live) {
      if (live.getAttribute("data-active") === "1") { setMsg(key, nm + " is already the assistant.", false); return; }
      if (live.getAttribute("data-busy") === "1") { setMsg(key, nm + " is busy (downloading or loading): wait for it to finish.", true); return; }
      if (live.getAttribute("data-dl") !== "1") { setMsg(key, "The model menu does not see " + nm + " on this Mac yet: download it first.", true); return; }
    }
    // the model menu's own switch path (its confirm, the swap overlay, the
    // uncensored acknowledgement) — a row-shaped stand-in, as t_b29 drives it
    if (typeof W.onModelClick === "function") {
      var liveAttr = function (a) { return live ? (live.getAttribute(a) || "") : ""; };
      var fake = {
        dataset: { id: l.id, dl: "1", active: "0", busy: "0",
                   uncensored: (l.uncensored || liveAttr("data-uncensored") === "1") ? "1" : "",
                   fit: (l.fit === "no" || liveAttr("data-fit") === "no") ? "no" : "",
                   disk: liveAttr("data-disk") },
        querySelector: function (s) { return s === ".nm" ? { textContent: nm } : null; }
      };
      return await W.onModelClick(fake);
    }
    var unc = !!l.uncensored;
    var text = "Switch the agent to " + nm + "? The model server restarts (~30–60s to load).";
    if (!ask(unc ? (ackText() || nm + " is an uncensored model.") + "\n\n" + text : text)) return;
    var r = await jreq("/api/models/switch", unc ? { id: l.id, ack_uncensored: true } : { id: l.id });
    if (r.status === 409 && r.data && r.data.needs_ack && !unc) {
      if (!ask((r.data.ack_text || r.data.message || ackText() || nm + " is an uncensored model.") +
               "\n\nSwitch to it anyway?")) { setMsg(key, "The switch was cancelled.", false); return; }
      r = await jreq("/api/models/switch", { id: l.id, ack_uncensored: true });
    }
    if (r.ok) { setMsg(key, "Switching to " + nm + ": the model server is restarting.", false); return true; }
    setMsg(key, "The switch did not start: " + actErr(r, "the dashboard refused") + ".", true);
  }

  // ==========================================================================
  // the model menu's Details panel (§8.3)
  // ==========================================================================
  function explain(row) {
    var a = row && row.advice;
    if (!a || typeof a !== "object") return "";
    var f = a.formula || {}, out = [];
    function pair(k, v, title) {
      if (!v) return;
      out.push("<dt>" + E(k) + "</dt><dd" + (title ? ' title="' + E(title) + '"' : "") + ">" + E(v) + "</dd>");
    }
    pair("Speed here", speedLine(a), [f.decode, f.decode_short].filter(Boolean).join("\n"));
    pair("First reply after wake", wakeLine(a), f.prefill || "");
    pair("Memory with cache", memLine(a, a.limit_gb), f.resident || "");
    pair("Advisor", a.why ? String(a.why) : "",
      "Advisory only: the menu still lets you pick any model that fits this Mac.");
    return out.join("");
  }

  // ==========================================================================
  // CSS (scoped to .adv; tokens come from index.html, never re-declared)
  // ==========================================================================
  function css() {
    var S = ".adv";
    // hermesRoom (index.html) measures: a page of 880px or less; the card's own
    // fold of 520px or less. The rest ask .adv[data-room] the same way.
    var PAGE = ':where(.stage[data-room~="880"]) ', FOLD = S + ':where([data-room~="520"])[data-adv-root="fold"]';
    return [
      // unslop pass (2026-12-21): one size scale (12 meta, 13 body and
      // labels, 14 plan titles, 16 the lead line), weights 400/500, every
      // length on the 4px grid; the 40px hit targets stay.
      S + "{display:flow-root;min-width:0;font-size:13px;line-height:20px;color:var(--ink)}",
      S + " *{box-sizing:border-box}",
      S + " .adv-ic{width:16px;height:16px;flex:0 0 auto;color:var(--muted);vertical-align:-3px}",
      S + " .adv-ic-s{width:12px;height:12px}",
      S + " .adv-top{display:grid;grid-template-columns:minmax(0,1fr);gap:24px 32px;margin:0 0 24px}",
      S + ":where(:not([data-room~=\"619\"])) .adv-top{grid-template-columns:minmax(0,1fr) minmax(0,1fr)}",
      // one label language in the card: small sentence-case sub-headings
      // (.adv-h, .adv-qh, .adv-h2: 13px/500 ink) over muted 12-13px meta
      // (.adv-eyebrow, .adv-alt-l, .adv-k, .adv-lane-r). The first line of
      // each top column sits in the same 20px line box, so "Detected on this
      // Mac" and the first question share a top line.
      S + " .adv-h{display:flex;align-items:center;gap:8px;min-height:20px;margin:0 0 8px;font-size:13px;font-weight:500;" +
        "line-height:20px;color:var(--ink)}",
      // the detected facts: a two-column definition list, a hairline between
      // rows; a value wraps only between its phrases (.adv-ph is nowrap)
      S + " ul.adv-stats{list-style:none;margin:0;padding:0}",
      S + " ul.adv-stats li{display:grid;grid-template-columns:96px minmax(0,1fr);align-items:baseline;gap:12px;padding:8px 0;border-top:1px solid var(--hairline)}",
      S + " ul.adv-stats li:first-child{border-top:0;padding-top:0}",
      S + " .adv-k{font-size:13px;font-weight:400;color:var(--muted)}",
      S + " .adv-v{min-width:0;font-size:13px;font-weight:400;font-variant-numeric:tabular-nums;overflow-wrap:anywhere}",
      S + " .adv-ph{white-space:nowrap}",
      S + ":where([data-room~=\"300\"]) .adv-ph{white-space:normal}",
      S + " .adv-assumed{font-weight:400;color:var(--muted);cursor:help}",
      S + " .adv-qh{margin:16px 0 8px;font-size:13px;line-height:20px;font-weight:500;color:var(--ink)}",
      S + " .adv-q .adv-qh:first-child{margin-top:0;min-height:20px}",
      // the uses: quiet toggle chips in an even two-column grid (one column
      // when the card is narrow). Off = an outline; on = a --chip step with a
      // hairline and a tick.
      S + " .adv-chips{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px}",
      S + ":where([data-room~=\"360\"]) .adv-chips{grid-template-columns:minmax(0,1fr)}",
      S + " .adv-chip{position:relative;display:flex;align-items:center;gap:8px;min-height:40px;padding:4px 12px;" +
        "border-radius:8px;border:0;background:transparent;box-shadow:inset 0 0 0 1px var(--hairline);" +
        "font-size:13px;font-weight:400;line-height:16px;" +
        "color:var(--muted);cursor:pointer;user-select:none;min-width:0;" +
        "transition-property:background-color,box-shadow,color;transition-duration:150ms;transition-timing-function:var(--ease-out,ease-out)}",
      S + " .adv-chip:hover{background:var(--glass-2);color:var(--ink)}",
      S + " .adv-chip input,.adv .adv-seg-o input{position:absolute;opacity:0;width:1px;height:1px;margin:0;pointer-events:none}",
      S + " .adv-chip:has(input:checked){color:var(--ink);box-shadow:inset 0 0 0 1px var(--hairline);background:var(--chip)}",
      S + " .adv-chip:has(input:focus-visible),.adv .adv-seg-o:has(input:focus-visible){outline:2px solid var(--iris);outline-offset:2px}",
      S + " .adv-tick{width:12px;height:12px;flex:0 0 auto;display:none;color:var(--ink)}",
      S + " .adv-chip:has(input:checked) .adv-tick{display:inline-block}",
      // a chosen uncensored use is drawn like every chosen chip; its caution
      // is carried by the Uncensored tag and the acknowledgement text

      // the system segmented control: a tinted track, the chosen segment a
      // --chip step with a hairline, never a solid accent block
      S + " .adv-seg{display:inline-flex;flex-wrap:wrap;padding:2px;gap:2px;border-radius:8px;max-width:100%;" +
        "border:0;background:var(--glass-2);box-shadow:inset 0 0 0 1px var(--hairline)}",
      // X5: the one full-size segment — a 32px track (2px inset) of 28px
      // options at 13/500; the 40px target is the ::after below
      S + " .adv-seg-o{position:relative;display:flex;align-items:center;justify-content:center;min-height:28px;" +
        "padding:0 12px;border-radius:6px;font-size:13px;line-height:20px;font-weight:500;color:var(--muted);cursor:pointer;" +
        "transition-property:background-color,color,box-shadow;transition-duration:150ms;transition-timing-function:var(--ease-out,ease-out)}",
      S + " .adv-seg-o::after{content:\"\";position:absolute;inset:-6px 0}",
      S + " .adv-seg-o:hover{color:var(--ink)}",
      S + " .adv-seg-o:has(input:checked){background:var(--chip);color:var(--ink);font-weight:500;box-shadow:inset 0 0 0 1px var(--hairline)}",
      S + " .adv-ack{margin:12px 0 4px;padding:8px 0 4px 12px;border-left:2px solid color-mix(in srgb,var(--warn) 60%,transparent)}",
      S + " .adv-ack-t{margin:0 0 8px;font-size:12px;line-height:16px;color:var(--muted);text-wrap:pretty;max-width:68ch}",
      S + " .adv-ack-row{display:flex;flex-wrap:wrap;align-items:center;gap:8px 16px}",
      S + " .adv-check{display:inline-flex;align-items:center;gap:8px;min-height:40px;font-size:13px;font-weight:500;cursor:pointer}",
      S + " .adv-check input,.adv .adv-pick input{width:16px;height:16px;margin:0;flex:0 0 auto}",
      // the system button: 32px, its 40px target the ::after below
      S + " .adv-b{position:relative;display:inline-flex;align-items:center;justify-content:center;min-height:32px;padding:4px 12px;border-radius:8px;" +
        "border:1px solid var(--field-edge);background:var(--field);color:var(--ink);font:inherit;font-size:13px;font-weight:500;" +
        "cursor:pointer;-webkit-appearance:none;appearance:none;" +
        "transition-property:background-color,border-color,opacity;transition-duration:150ms;transition-timing-function:var(--ease-out,ease-out)}",
      S + " .adv-b::after,.adv .adv-link::after{content:\"\";position:absolute;inset:-5px 0}",
      S + " .adv-link::after{inset:-4px 0}",
      S + " .adv-b:hover:not(:disabled){background:var(--chip)}",
      // saving: held, not disabled, so it keeps the focus; drawn as disabled is
      S + " .adv-b[aria-disabled]," + S + " .adv-b[aria-disabled]:hover:not(:disabled){background:var(--chip);color:var(--faint);border-color:var(--hairline);cursor:default}",
      S + " .adv-b:focus-visible,.adv .adv-link:focus-visible,.adv summary:focus-visible{outline:2px solid var(--iris);outline-offset:2px}",
      // a quiet inline action: muted, no underline, ink on hover
      S + " .adv-link{position:relative;min-height:32px;padding:0 4px;border:0;background:none;color:var(--muted);font:inherit;font-size:12px;font-weight:500;cursor:pointer}",
      S + " .adv-link:hover:not(:disabled){color:var(--ink)}",
      S + " .adv-off{max-width:72ch;font-size:12px;line-height:16px;color:var(--muted);text-wrap:pretty}",
      S + " .adv-err{max-width:72ch;margin:8px 0 0;font-size:12px;line-height:16px;color:var(--bad-ink);text-wrap:pretty}",
      S + " .adv-fail{display:flex;align-items:center;gap:12px;min-height:32px;font-size:13px;line-height:20px;color:var(--muted)}",
      S + " .adv-fail span{min-width:0;overflow-wrap:anywhere}",
      S + " .adv-bad{max-width:72ch;margin:8px 0 0;font-size:12px;line-height:16px;color:var(--bad-ink);text-wrap:pretty}",
      S + " .adv-wait{margin:0;font-size:12px;color:var(--muted)}",
      S + " .adv-status{margin:0 0 8px;font-size:12px;color:var(--muted);min-height:1em}",
      S + " .adv-status:empty{min-height:0;margin:0}",
      // the plans: flat blocks named by their own label (Recommended, Another
      // option); no coloured rule. In the onboarding step, where a plan is
      // PICKED, the picked one is drawn like every selected option: a --chip
      // step with an inset hairline (homogeneity pass)
      S + " .adv-res{border-top:1px solid var(--hairline);padding-top:24px}",
      S + " .adv-res:empty{display:none}",
      S + " .adv-plan{margin:0 0 8px;padding:0}",
      S + "[data-adv-root=\"step\"] .adv-plan," + S + "[data-adv-root=\"step\"] li.adv-alt{padding:12px;border-radius:8px;" +
        "transition-property:background-color,box-shadow;transition-duration:150ms;transition-timing-function:var(--ease-out,ease-out)}",
      S + "[data-adv-root=\"step\"] .adv-rec.is-picked," + S + "[data-adv-root=\"step\"] li.adv-alt.is-picked{background:var(--chip);" +
        "box-shadow:inset 0 0 0 1px var(--hairline)}",
      S + " .adv-plan-top{display:flex;align-items:center;flex-wrap:wrap;gap:4px 8px;margin:0 0 4px}",
      S + " .adv-plan-top .adv-pick{margin-left:auto}",
      S + " .adv-eyebrow{display:inline-flex;align-items:center;gap:4px;font-size:12px;font-weight:400;color:var(--muted)}",
      S + " .adv-rec .adv-eyebrow{color:var(--ink);font-weight:500}",
      S + " .adv-rec .adv-eyebrow .adv-ic{color:var(--ink)}",
      S + " h3.adv-plan-h{margin:0 0 4px;font-size:14px;font-weight:500;letter-spacing:0;line-height:20px;text-wrap:balance}",
      S + " .adv-why{margin:0 0 8px;font-size:12px;line-height:16px;color:var(--muted);text-wrap:pretty;font-variant-numeric:tabular-nums;max-width:72ch}",
      S + " .adv-lane{display:flex;align-items:baseline;flex-wrap:wrap;gap:4px 8px;padding:8px 0;border-top:1px solid var(--hairline)}",
      S + " .adv-lane-r{flex:0 0 88px;font-size:13px;font-weight:400;color:var(--muted)}",
      S + " .adv-lane-n{font-size:13px;font-weight:500}",
      S + " .adv-lane-s{flex:1 1 100%;padding-left:96px;font-size:12px;line-height:16px;color:var(--muted);font-variant-numeric:tabular-nums;text-wrap:pretty}",
      S + " .adv-lane-r+.adv-lane-s{flex:1 1 0;padding-left:0}",
      S + " .adv-fit{flex:1 1 100%;padding-left:96px;font-size:12px;line-height:16px;color:var(--muted);font-variant-numeric:tabular-nums}",
      S + ":where([data-room~=\"460\"]) :is(.adv-lane-s,.adv-fit){padding-left:0}",
      S + " .adv-fit.warn{color:var(--warn-ink)}" + S + " .adv-fit.bad{color:var(--bad-ink)}",
      // the system tag: 20px (16px line + 2px padding), radius 6, 12px/500, a
      // --chip step with muted words; a caution is a 12% --warn tint with
      // --warn-ink words (the palette's text shade, readable in both themes)
      S + " .adv-tag{display:inline-flex;align-items:center;box-sizing:border-box;min-height:20px;font-size:12px;font-weight:500;line-height:16px;" +
        "padding:2px 8px;border-radius:6px}",
      // 'verified for tools' is a normal state, so it is quiet text, not a status colour
      S + " .adv-tag.ok{color:var(--muted);background:var(--chip)}",
      S + " .adv-tag.warn{color:var(--warn-ink);background:color-mix(in srgb,var(--warn) 12%,transparent)}",
      S + " .adv-unc{display:inline-flex;align-items:center;gap:4px;box-sizing:border-box;min-height:20px;font-size:12px;font-weight:500;line-height:16px;" +
        "padding:2px 8px;border-radius:6px;color:var(--warn-ink);" +
        "background:color-mix(in srgb,var(--warn) 12%,transparent)}",
      S + " .adv-unc .adv-ic{color:var(--warn-ink);width:12px;height:12px;vertical-align:0}",
      S + " .adv-total{max-width:72ch;margin:8px 0 0;font-size:12px;line-height:16px;color:var(--muted);font-variant-numeric:tabular-nums}",
      S + " .adv-total.ok{color:var(--muted)}",
      S + " ul.adv-notes{margin:8px 0 0;padding:0 0 0 16px;font-size:12px;line-height:16px;color:var(--muted)}",
      S + " ul.adv-notes li{max-width:72ch;margin:4px 0;text-wrap:pretty}",
      S + " ul.adv-gnotes{margin:12px 0}",
      S + " .adv-pick{display:inline-flex;align-items:center;gap:8px;min-height:40px;padding:0 4px;font-size:13px;font-weight:500;cursor:pointer}",
      S + " .adv-pick.is-locked{cursor:default;color:var(--faint)}",
      S + " .adv-h2{margin:24px 0 4px;font-size:13px;font-weight:500;color:var(--ink)}",
      S + " ul.adv-alts{list-style:none;margin:0;padding:0}",
      S + " li.adv-alt{margin:8px 0 0;padding:0}",
      // a hairline between alternatives, never a stripe beside them
      S + " li.adv-alt+li.adv-alt{margin-top:16px;border-top:1px solid var(--hairline);padding-top:16px}",
      S + "[data-adv-root=\"step\"] li.adv-alt+li.adv-alt{margin-top:8px;border-top:0;padding-top:12px}",
      S + " .adv-alt-top{display:flex;flex-wrap:wrap;align-items:center;gap:4px 8px}",
      S + " .adv-alt-l{font-size:12px;font-weight:400;color:var(--muted)}",
      S + " .adv-alt-n{margin:4px 0;font-size:13px;font-weight:500;text-wrap:balance}",
      S + " .adv-alt .adv-why{margin:0 0 4px;font-size:12px}",
      S + " .adv-alt-s{max-width:72ch;margin:0;font-size:12px;line-height:16px;color:var(--muted);font-variant-numeric:tabular-nums;text-wrap:pretty}",
      S + " .adv-alt-pick{display:flex;flex-wrap:wrap;align-items:center;gap:4px 8px;margin-top:4px}",
      S + " li.adv-alt.is-picked .adv-alt-n," + S + " .adv-rec.is-picked h3.adv-plan-h{color:var(--ink)}",
      // 12px between rows: each button's 40px target ends before the next one's
      S + " .adv-acts{display:flex;flex-wrap:wrap;align-items:center;gap:12px 8px;margin:12px 0 0}",
      S + " .adv-act{display:inline-flex;flex-wrap:wrap;align-items:center;gap:4px 8px;max-width:100%}",
      S + " .adv-msg{max-width:72ch;margin:8px 0 0;min-height:1em;font-size:12px;line-height:16px;color:var(--muted);text-wrap:pretty}",
      S + " .adv-msg.bad{color:var(--bad-ink)}",
      S + " details.adv-wont," + S + " details.adv-how{margin:16px 0 0;border-top:1px solid var(--hairline)}",
      S + " summary{display:flex;align-items:center;gap:8px;min-height:40px;font-size:13px;font-weight:500;cursor:pointer;list-style:none}",
      S + " summary:hover{color:var(--ink)}",
      S + " summary::-webkit-details-marker{display:none}",
      S + " .adv-chev{width:12px;height:12px;color:var(--muted);transition-property:transform;transition-duration:180ms;" +
        "transition-timing-function:var(--ease-out,cubic-bezier(.22,1,.36,1))}",
      S + " details[open]>summary .adv-chev{transform:rotate(90deg)}",
      S + " ul.adv-wont-l{list-style:none;margin:0 0 8px;padding:0}",
      S + " ul.adv-wont-l li{display:flex;flex-wrap:wrap;align-items:baseline;gap:4px 8px;padding:8px 0;font-size:13px}",
      S + " ul.adv-wont-l b{font-weight:500}",
      S + " ul.adv-wont-l span{flex:1 1 220px;color:var(--muted);text-wrap:pretty}",
      S + " .adv-how-b{padding:0 0 12px}",
      S + " .adv-how-b p{max-width:72ch;margin:0 0 8px;font-size:12px;line-height:16px;color:var(--muted);text-wrap:pretty}",
      S + " .adv-how-b dl{margin:0;display:grid;grid-template-columns:minmax(0,1fr);gap:2px}",
      S + " .adv-how-b dt{margin-top:12px;font-size:12px;font-weight:500;color:var(--ink)}",
      S + " .adv-how-b dd{max-width:72ch;margin:0;font-size:12px;line-height:16px;color:var(--muted)}",
      S + " .adv-how-b code{display:block;margin:4px 0;padding:8px 12px;border-radius:6px;background:var(--glass-2);" +
        "font:12px/16px var(--mono,ui-monospace,SFMono-Regular,Menlo,monospace);color:var(--ink);white-space:pre-wrap;overflow-wrap:anywhere}",
      S + " .adv-none{margin:0 0 12px;font-size:13px;color:var(--muted)}",
      // the verdict is a fact, so a plain tag; only "tight" and "no" are coloured
      S + " .adv-verdict{display:inline-flex;align-items:center;box-sizing:border-box;min-height:20px;font-size:12px;font-weight:500;line-height:16px;padding:2px 8px;border-radius:6px;color:var(--muted);background:var(--chip)}",
      S + " .adv-verdict.v-fits{color:var(--muted);background:var(--chip)}",
      S + " .adv-verdict.v-tight{color:var(--warn-ink);background:color-mix(in srgb,var(--warn) 12%,transparent)}",
      S + " .adv-verdict.v-no{color:var(--bad-ink);background:color-mix(in srgb,var(--bad) 12%,transparent)}",

      // ---- the table (Settings › Models). One grid for the header and every
      // row: 16px of padding, 24px that holds the dot, then the name. The
      // figures are cells of the row, so on a narrow page the same three
      // become one line under the name (at 880px of page and below the longest
      // name and its tag no longer fit beside three columns, and rows would come
      // out in different heights).
      S + " .adv-vh{position:absolute;width:1px;height:1px;margin:-1px;padding:0;overflow:hidden;clip-path:inset(50%);white-space:nowrap}",
      S + "[data-adv-root=\"card\"]{position:relative}",
      S + " .adv-tr{display:grid;grid-template-columns:minmax(0,1fr) 120px 100px 112px 88px;align-items:center;min-height:48px;padding:8px 16px 7px 40px;" +
        "border-top:1px solid var(--hairline);font-size:13px;line-height:20px}",
      S + " .adv-tr.adv-th{min-height:36px;border-top:0;font-size:12px;line-height:16px;color:var(--muted)}",
      S + " .adv-tr.on{background:var(--glass-2)}",
      S + " .adv-figs{display:contents}",
      S + " .adv-c{text-align:right;color:var(--muted);font-variant-numeric:tabular-nums;white-space:nowrap}",
      S + " .adv-u{display:none}",
      S + " .adv-nm{position:relative;display:flex;flex-wrap:wrap;align-items:center;gap:4px 8px;min-width:0}",
      S + " .adv-nm .pdot{position:absolute;left:-24px;top:6px}",
      S + " .adv-nm-t{min-width:0;font-weight:500;color:var(--ink);overflow-wrap:anywhere}",
      S + " .adv-th .adv-nm{font-weight:400}",
      S + " .adv-note{flex:1 1 100%;font-size:12px;line-height:16px;color:var(--muted);overflow-wrap:anywhere}",
      S + " .adv-note.warn{color:var(--warn-ink)}" + S + " .adv-note.bad{color:var(--bad-ink)}",
      S + " .adv-do{text-align:right}",
      S + " .adv-st{color:var(--muted);white-space:nowrap;border-radius:4px}" + S + " .adv-st.on{color:var(--ink)}",
      S + " :is(.adv-st,.adv-fh):focus{outline:none}" + S + " :is(.adv-st,.adv-fh):focus-visible{outline:2px solid var(--iris);outline-offset:4px;border-radius:4px}",
      // background jobs: what it is and does, then the model and its switch
      S + " .adv-jobs{display:flex;flex-wrap:wrap;align-items:center;gap:8px 16px;padding:12px 16px 12px 40px;border-top:1px solid var(--hairline);font-size:13px;line-height:20px}" +
        S + " .adv-jobs>.adv-nm{flex:1 1 280px}" + S + " .adv-jobs .adv-note{max-width:72ch;text-wrap:pretty}",
      S + " .adv-jobs-do{display:flex;align-items:center;gap:12px;min-width:0;margin-left:auto}" +
        S + " .adv-jobs-do select{min-width:0;max-width:240px;min-height:32px;padding:4px 10px;border:1px solid var(--hairline);border-radius:8px;" +
        "background-color:transparent;color:var(--ink);font:inherit;text-overflow:ellipsis}",
      S + " .adv-key{margin:0;padding:8px 16px 8px 40px;border-top:1px solid var(--hairline);font-size:12px;line-height:16px;color:var(--muted);text-wrap:pretty}",
      PAGE + S + " .adv-tr{grid-template-columns:minmax(0,1fr) auto;gap:0 12px;min-height:56px}" +
        PAGE + S + " .adv-tr.adv-th{position:absolute;width:1px;height:1px;min-height:0;padding:0;overflow:hidden;clip-path:inset(50%)}" +
        PAGE + S + " .adv-tr:nth-child(2){border-top:0}" +
        PAGE + S + " .adv-figs{display:flex;flex-wrap:wrap;grid-column:1;grid-row:2;font-size:12px;line-height:16px;margin-top:2px}" +
        // what is not known leaves the line, but stays a cell: a screen reader
        // counts them under the headers
        PAGE + S + " .adv-u{display:inline}" + PAGE + S + " .adv-c.none{position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%)}" +
        PAGE + S + " .adv-tr:not(.adv-th) .adv-c:not(.none)~.adv-c:not(.none)::before{content:\"\\00a0· \";white-space:pre}" +
        PAGE + S + " .adv-do{grid-column:2;grid-row:1/span 2}",
      // what stands under the rows: a read that failed, a wait, a message
      S + "[data-adv-root=\"card\"] :is(.adv-fail,.adv-wait,.adv-bad,.adv-msg:not(:empty)){max-width:none;margin:0;padding:8px 16px 8px 40px;border-top:1px solid var(--hairline)}",
      S + "[data-adv-root=\"card\"] [data-adv-part=\"tab\"]>:is(.adv-fail,.adv-wait,.adv-bad):first-child{border-top:0}",
      S + "[data-adv-root=\"card\"] .adv-fail>button{margin-left:auto;margin-right:-13px}",
      S + "[data-adv-root=\"card\"] .adv-msg:empty{display:none}",
      // the line that opens a fold: the whole of it is the button
      S + " .adv-more{all:unset;box-sizing:border-box;display:flex;flex-wrap:wrap;align-items:center;gap:0 16px;width:100%;min-height:48px;padding:8px 16px 8px 40px;" +
        "position:relative;border-top:1px solid var(--hairline);font-size:13px;line-height:20px;cursor:pointer;" +
        "transition-property:background-color;transition-duration:150ms;transition-timing-function:var(--ease-out,ease-out)}",
      S + " .adv-more:hover{background:var(--glass-2)}",
      S + " .adv-more:focus-visible{outline:2px solid var(--iris);outline-offset:-2px;border-radius:12px}",
      S + " .adv-more svg{position:absolute;left:13px;top:50%;width:16px;height:16px;margin-top:-8px;fill:none;stroke:var(--muted);stroke-width:1.5;" +
        "stroke-linecap:round;stroke-linejoin:round;transition-property:transform;transition-duration:180ms;transition-timing-function:var(--ease-out,ease-out)}",
      S + " .adv-more[aria-expanded=\"true\"] svg{transform:rotate(90deg)}",
      S + " .adv-more-n{font-weight:500}",
      S + " .adv-more-s{margin-left:auto;font-size:12px;line-height:16px;color:var(--muted)}" + S + " .adv-more-s.bad{color:var(--bad-ink)}",
      PAGE + S + " .adv-more{min-height:56px;align-content:center}" + PAGE + S + " .adv-more-s{margin-left:0;flex:1 1 100%}",
      // behind it: the words start under the names. The Hugging Face card is
      // the rest of the same fold.
      "#" + HF_ID + "[hidden]{display:none}",
      "#" + CARD_ID + " .adv-fold{padding:0}",
      S + "[data-adv-root=\"fold\"]{padding:16px 16px 20px 40px}" + S + "[data-adv-root=\"fold\"]:empty{padding:0}",
      S + "[data-adv-root=\"fold\"] .adv-q{display:grid;grid-template-columns:168px minmax(0,1fr);align-items:center;gap:12px 16px}",
      S + "[data-adv-root=\"fold\"] .adv-qh{margin:0;font-weight:400;color:var(--muted)}",
      S + "[data-adv-root=\"fold\"] .adv-qh:first-child{align-self:start;margin-top:6px}",
      // the page's own choice (.set-seg, the rows below the table)
      S + "[data-adv-root=\"fold\"] .adv-seg{justify-self:start;gap:0;border:1px solid var(--field-edge);background:var(--field);box-shadow:none}",
      S + "[data-adv-root=\"fold\"] .adv-seg-o," + S + "[data-adv-root=\"fold\"] .adv-seg-o:has(input:checked){font-weight:400}" + S + "[data-adv-root=\"fold\"] .adv-seg-o{min-height:26px}" +
        S + "[data-adv-root=\"fold\"] .adv-seg-o::after{inset:-8px 0}",
      S + "[data-adv-root=\"fold\"] .adv-chips{display:flex;flex-wrap:wrap;gap:10px 8px}",
      S + "[data-adv-root=\"fold\"] .adv-chip{min-height:32px}",
      S + "[data-adv-root=\"fold\"] .adv-chip::after{content:\"\";position:absolute;inset:-5px 0}",
      S + "[data-adv-root=\"fold\"] .adv-ack-slot{grid-column:2}" + S + "[data-adv-root=\"fold\"] .adv-ack-slot:empty{display:none}",
      S + "[data-adv-root=\"fold\"] .adv-ack{margin:0}",
      S + "[data-adv-root=\"fold\"] .adv-savebar{margin:16px 0 0}",
      S + "[data-adv-root=\"fold\"] .adv-status:not(:empty){margin:12px 0 0}",
      S + " .adv-fh{margin:0 0 8px;font-size:13px;font-weight:500;line-height:20px;color:var(--ink)}",
      S + " .adv-sug{margin-top:20px}",
      S + " .adv-sug .adv-none{max-width:72ch;margin:0 0 8px}" + S + " .adv-sug .adv-none:last-child{margin:0}",
      S + " .adv-sug .adv-alt-n{margin:0}",
      S + " .adv-sug .adv-alt-top{margin:0 0 4px}",
      S + " .adv-sug .adv-msg:empty{display:none}",
      FOLD + " .adv-q{grid-template-columns:minmax(0,1fr);gap:8px}" + FOLD + " .adv-ack-slot{grid-column:1}" +
        FOLD + " .adv-qh:first-child{margin-top:0}" + FOLD + " .adv-qh:not(:first-child){margin-top:8px}",
      // how this is worked out: a name on the left, what is known on the right
      S + " .adv-howf[hidden]{display:none}",
      S + " .adv-howf{padding:0 16px 16px 40px}",
      S + " .adv-hr{display:grid;grid-template-columns:168px minmax(0,1fr);gap:4px 16px;padding:12px 0;border-top:1px solid var(--hairline)}",
      S + " .adv-hr:first-child{border-top:0;padding-top:4px}",
      S + " .adv-hr>h3{margin:0;font-size:13px;font-weight:400;line-height:20px;color:var(--muted)}",
      S + " .adv-hv{min-width:0}" + S + " .adv-hv b{font-weight:500}",
      S + " .adv-hv .adv-why{margin:4px 0 0}" + S + " .adv-hv>.adv-why:first-child{margin-top:2px}",
      S + " .adv-hv ul.adv-stats{display:grid;grid-template-columns:repeat(auto-fit,minmax(240px,1fr));gap:0 24px}",
      S + " .adv-hv ul.adv-stats li{grid-template-columns:80px minmax(0,1fr);padding:0;border:0}",
      S + " .adv-hv .adv-lane{border:0;padding:0}" + S + " .adv-hv .adv-lane+.adv-lane{padding-top:4px}",
      S + " .adv-hv .adv-lane-r{flex-basis:104px}" + S + " .adv-hv .adv-lane-s," + S + " .adv-hp>.adv-why," + S + " .adv-hv .adv-fit{padding-left:112px}",
      S + " .adv-hp+.adv-hp{margin-top:12px}",
      S + " .adv-hv .adv-how-b{padding:0}" + S + " .adv-hv .adv-how-b dt:first-child{margin-top:2px}",
      S + " .adv-hv ul.adv-wont-l{margin:0}" + S + " .adv-hv ul.adv-wont-l li{padding:0 0 4px}",
      S + " .adv-foot{display:flex;flex-wrap:wrap;align-items:center;gap:8px 12px;padding-top:12px;border-top:1px solid var(--hairline)}",
      S + " .adv-foot .adv-err{flex:1 1 100%;margin:0}",
      S + ":where([data-room~=\"520\"]) .adv-hr{grid-template-columns:minmax(0,1fr)}" +
        S + ":where([data-room~=\"520\"]) :is(.adv-hv .adv-lane-s,.adv-hp>.adv-why,.adv-hv .adv-fit){padding-left:0}",
      S + " .adv-savebar{display:flex;flex-wrap:wrap;align-items:center;gap:8px 12px;margin:0 0 24px}",
      S + " .adv-savebar .adv-err{margin:0}",
      "@media (prefers-reduced-motion:reduce){" + S + " *," + S + "[data-adv-root] .adv-plan{transition:none!important}}",
      ":root[data-reduce] " + S + " *{transition:none!important}"
    ].join("\n");
  }
  function ensureCSS() {
    var d = D();
    if (!d || typeof d.getElementById !== "function" || d.getElementById(CSS_ID)) return;
    try {
      var s = d.createElement("style");
      s.id = CSS_ID;
      s.textContent = css();
      (d.head || d.documentElement || d.body).appendChild(s);
    } catch (e) {}
  }

  // ==========================================================================
  // export + wiring into the page
  // ==========================================================================
  W.hermesAdvisor = {
    v: 1,
    __adv: true,
    step: step,
    mountCard: mountCard,
    explain: explain,
    fmt: fmt,
    ackText: ackText,
    ensureAckText: ensureAckText,
    css: css,
    recheck: recheck,
    // the fold, for the Hugging Face card under it
    sync: sync,
    openFold: function () { if (!ST.open) setOpen(true); },
    // a failure in that card ("" when it is over), for the closed fold's line
    failed: function (key, text) {
      if (text) setMsg(key, text, true);
      else if (ST.msg[key]) { delete ST.msg[key]; paintRoots("status"); }
    },
    // headless-harness surface: read-only views of the state
    get state() { return ST.state; },
    get result() { return ST.result; },
    get answers() { return ST.answers ? snapAnswers(ST.answers) : null; },
    get ackStored() { return ST.ackStored; },
    _st: ST,
    _rows: ROWS
  };

  wrapDetails();
  try {
    var dd = D();
    if (dd && dd.readyState === "loading" && dd.addEventListener) {
      dd.addEventListener("DOMContentLoaded", function () { wrapDetails(); }, { once: true });
    }
  } catch (e) {}

  // chain window.mindExtras exactly like the other aux settings cards
  var prev = W.mindExtras;
  W.mindExtras = async function () {
    var before = null;
    try { before = typeof prev === "function" ? prev() : null; } catch (e) {}
    await Promise.all([before, (async function () { return mountCard(); })()].map(function (p) { return Promise.resolve(p).catch(function () {}); }));
    // the page's own chain cleared it and nothing put it back
    try { if (D() && !D().getElementById(CARD_ID)) mountCard(); } catch (e) {}
  };
})();
