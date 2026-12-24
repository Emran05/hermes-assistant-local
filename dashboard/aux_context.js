// aux_context.js — the context meter (the activity panel's foot) and "Long
// conversations" (Settings › Models, last of the three joined rows of "How it
// runs").
//
// TWO SURFACES, ONE MODULE, because they read the same two routes:
//
//  1. THE METER. After every finished chat turn, a chip in the panel's foot
//     reads "24.1k ctx · 96% cached · 1.2 s prefill" — what the conversation
//     now costs to send, how much of it the prefix cache served for free, and
//     the seconds of prefill that bought. It stays hidden until the first turn
//     is measured, because an empty meter is worse than none, and it takes the
//     warning token at 70% of the window and the bad token at 90% — the
//     points where the next turn starts to be at risk of being summarized away.
//
//  2. THE CARD. Its row is one sentence and how full a conversation gets before
//     its earlier part is summarized: 50, 65 or 80%, plus the saved value when
//     it is none of them. A pick saves at once and sends that one number, never
//     what is half typed in a field of the fold. The fold, behind the chevron:
//     the window, the four compression knobs with Apply, the model that does the
//     summarizing, and the last ten requests as a table, so the knobs are set
//     against evidence rather than a feeling. The table spans BOTH model-server
//     lanes and names each row's lane ("chat" for :8080, "background" for the
//     briefing/news lane on :8081) — the meter's chip deliberately does not,
//     since it describes the chat turn that just ended and nothing else.
//
// HOW IT HOOKS THE CHAT WITHOUT EDITING streamJob. index.html's streamJob is a
// top-level function declaration, i.e. a writable property of window, and its
// only caller resolves it as a global at call time. So this module WRAPS it:
//   * the wrapper remembers the job id for the duration of the turn and, in a
//     `finally`, schedules the measurement with setTimeout(0) — after the
//     stream has already returned. The fetch is never awaited by the chat path,
//     so a slow or failed measurement cannot delay a single token.
//   * setAgentState is wrapped the same way, because it is the ONE function
//     streamJob hands every poll's status text to. That is where the gateway's
//     "Compacting context" arrives (kind:"compacting"), and where its emoji is
//     replaced by the plain state line this UI actually uses. The wrapper also
//     latches the observation for the turn, because job["status"] is transient
//     server-side — the next tool.start overwrites it — so the client that
//     watched the whole turn is the honest witness for `compacting=1`.
// Both wrappers are pass-through and fail-safe: any throw inside them is
// swallowed and the original is still called.
//
// PLACEMENT and the row's own markup: as in aux_promptbudget.js. A card in
// #sec-models, never in #view-mind.
//
// Design laws (CLAUDE.md): zero emoji, 12-hour clock, esc() on every
// interpolation, tabular numerals on every number, explicit transition-property,
// 32px controls, colours only through tokens all four palette blocks
// re-declare, and every global helper typeof-guarded so this file can be
// eval'd in a headless harness.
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

  var CARD_ID = "mind-extra-context";
  var PANEL_ID = "sec-models";
  var SEL = "#" + CARD_ID;
  var CHIP_ID = "ctx-chip";
  var NAME = "Long conversations";
  var FOLD_ID = "context-fold";   // not "mind-extra-…": expand.js clears those away
  var STOPS = [0.5, 0.65, 0.8];          // what the row offers for "Compact at"

  var KEYS = ["threshold", "target_ratio", "protect_last_n", "protect_first_n"];

  var LABELS = {
    threshold: "Compact at",
    target_ratio: "Summarize down to",
    protect_last_n: "Keep the last",
    protect_first_n: "Keep the first"
  };
  var HINTS = {
    threshold: "When to compact, as a part of the window: 0.5 is 50%.",
    target_ratio: "How long the summary should be, as a part of that point: 0.2 is 20%.",
    protect_last_n: "Recent messages that are never summarized.",
    protect_first_n: "Opening messages that are never summarized. The system prompt is always kept."
  };

  var S = {
    data: null,        // GET /api/context/compression
    recent: null,      // GET /api/context/recent?n=10
    loaded: false,
    failed: "",        // why the last read failed: Retry, and the next mount asks again
    recentFailed: "",  // the same, for the table alone
    busy: false,       // a save is in flight
    saving: null,      // the segment that save is for (null = it is Apply's)
    at: "",            // where that save was made: "row" or "fold"
    err: "",           // why the last save was refused
    note: "",          // what the last pick in the row came to
    open: false,       // the fold: closed again each time the page is left
    edits: {},         // key -> string, only while the user is typing
    result: null       // {before, after, changed} of the last Apply
  };

  // last measured turn, so a Settings repaint can show it without re-fetching
  var LAST = null;

  // ---- pure helpers (exported for the headless harness) --------------------
  function tok(n) {
    var v = Number(n);
    if (!isFinite(v)) return "—";
    if (Math.abs(v) >= 1000) return (v / 1000).toFixed(1) + "k";
    return String(Math.round(v));
  }
  function full(n) {
    var v = Number(n);
    if (!isFinite(v)) return "—";
    return Math.round(v).toLocaleString();
  }
  function pct(n, nd) {
    var v = Number(n);
    if (!isFinite(v)) return "—";
    return v.toFixed(nd == null ? 0 : nd) + "%";
  }
  function secs(n) {
    var v = Number(n);
    if (!isFinite(v)) return "—";
    return (v >= 10 ? v.toFixed(0) : v.toFixed(1)) + " s";
  }
  // today's requests by the clock, older ones with their date
  function clock(epoch) {
    var v = Number(epoch);
    if (!isFinite(v) || v <= 0) return "—";
    try {
      var d = new Date(v * 1000), n = new Date();
      var t = d.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" });
      if (d.toDateString() === n.toDateString()) return t;
      var o = { month: "short", day: "numeric" };
      if (d.getFullYear() !== n.getFullYear()) o.year = "numeric";
      return d.toLocaleDateString("en-US", o) + ", " + t;
    } catch (e) { return "—"; }
  }

  // Why something failed, in words the owner can read: never a raw exception
  // name, and a setting by the name on its label.
  function reason(j) {
    if (!j) return "the dashboard did not answer";
    var t = String(j.error || "").trim().replace(/\[Errno \d+\] /g, "");
    if (!t) return "not available";
    var m = /(?:^|[:—(] ?)(\w*(?:Error|Exception|Timeout|Expired))\b/.exec(t);
    if (m || /^internal:/.test(t)) {
      m = m || ["", ""];
      return /Timeout|Expired/.test(m[1]) ? "timed out"
           : /^(?:URL|Connection)/.test(m[1]) ? "no connection" : "not available";
    }
    for (var i = 0; i < KEYS.length; i++) {
      if (t.indexOf(KEYS[i] + " ") === 0) return "“" + LABELS[KEYS[i]] + "”" + t.slice(KEYS[i].length);
    }
    return t;
  }

  // 70% of the window is where the next turn starts to be at risk; 90% is
  // where the compressor is about to take the conversation apart.
  function level(pctOfWindow) {
    var v = Number(pctOfWindow);
    if (!isFinite(v)) return "";
    if (v >= 90) return "bad";
    if (v >= 70) return "warn";
    return "";
  }

  // its first part ("24.1k ctx") is what stays when there is little room
  function chipText(m) {
    m = m || {};
    var bits = [tok(m.prompt_tokens) + " ctx"];
    if (m.cache_pct != null) bits.push(pct(m.cache_pct) + " cached");
    if (m.prefill_s != null) bits.push(secs(m.prefill_s) + " prefill");
    return bits.join(" · ");
  }

  function chipTitle(m) {
    m = m || {};
    var L = [];
    L.push("Prompt " + full(m.prompt_tokens) + " tokens of " + full(m.window) +
           (m.pct_of_window != null ? " (" + pct(m.pct_of_window, 1) + " of the window)" : ""));
    if (m.cached_tokens != null) {
      L.push(full(m.cached_tokens) + " served from the prefix cache" +
             (m.cache_pct != null ? " (" + pct(m.cache_pct, 1) + ")" : "") +
             (m.new_tokens != null ? ", " + full(m.new_tokens) + " new" : ""));
    }
    var line3 = [];
    if (m.prefill_s != null) line3.push("Prefill " + secs(m.prefill_s));
    if (m.decode_tps != null) line3.push("decode " + Number(m.decode_tps).toFixed(1) + " tok/s");
    if (m.generated_tokens != null) line3.push(full(m.generated_tokens) + " tokens out");
    if (line3.length) L.push(line3.join(" · "));
    if (m.requests > 1) L.push(m.requests + " model requests in this turn");
    if (m.compacted) L.push("Context was compacted during this turn");
    return L.join("\n");
  }

  function noteText(m) {
    m = m || {};
    if (m.prev_prompt_tokens && m.prompt_tokens) {
      return "Context compacted — prompt went from " + tok(m.prev_prompt_tokens) +
             " to " + tok(m.prompt_tokens) + " tokens";
    }
    return "Context compacted";
  }

  // ---- the chip ------------------------------------------------------------
  function chipCSS() {
    // a read-out among the foot's text: smaller than the pills it is drawn like
    return "#" + CHIP_ID + "{font-variant-numeric:tabular-nums;white-space:nowrap;" +
      "cursor:default;letter-spacing:0;flex:none;display:block;box-sizing:border-box;" +
      "height:24px;min-height:0;padding:0 8px;border-radius:var(--radius-xs,6px);font-size:12px;line-height:22px;" +
      "transition-property:color,border-color;transition-duration:150ms;" +
      "transition-timing-function:var(--ease-out,ease-out)}" +
      "#" + CHIP_ID + "[hidden]{display:none}" +
      "#" + CHIP_ID + ".is-warn{color:var(--warn-ink,var(--warn));" +
      "border-color:color-mix(in srgb,var(--warn) 45%,transparent)}" +
      "#" + CHIP_ID + ".is-bad{color:var(--bad-ink,var(--bad));" +
      "border-color:color-mix(in srgb,var(--bad) 55%,transparent)}" +
      // a number nobody re-measured is dimmed, never left looking fresh
      "#" + CHIP_ID + ".is-stale{opacity:.5;color:var(--muted);" +
      "border-color:var(--hairline)}" +
      ".ctx-note{align-self:center;max-width:88%;margin:0;padding:4px 12px;" +
      "border-radius:var(--radius-xs);border:0;background:var(--glass-2);" +
      "color:var(--muted);font-size:12px;line-height:16px;text-align:center;" +
      "font-variant-numeric:tabular-nums}";
  }

  function ensureChipStyle() {
    var d = D(); if (!d) return;
    if (d.getElementById("ctx-chip-style")) return;
    var st = d.createElement("style");
    st.id = "ctx-chip-style";
    st.textContent = chipCSS();
    (d.head || d.documentElement).appendChild(st);
  }

  function chipEl() {
    var d = D(); if (!d) return null;
    var el = d.getElementById(CHIP_ID);
    if (el) return el;
    // It is about the open conversation and stands with what the assistant is
    // doing now, in the activity panel's foot (aux_agent.js builds it).
    var foot = d.getElementById("agent-hero");
    if (!foot) return null;
    ensureChipStyle();
    el = d.createElement("div");
    el.id = CHIP_ID;
    el.className = "pill";
    el.hidden = true;
    el.setAttribute("aria-live", "polite");
    foot.insertBefore(el, d.getElementById("ag-deepbtn"));
    return el;
  }

  function renderChip(m) {
    var el = chipEl();
    if (!el) return null;
    if (!m || m.found === false || m.prompt_tokens == null) { el.hidden = true; return el; }
    LAST = m;
    var words = chipText(m), cut = words.indexOf(" · ");
    el.textContent = cut < 0 ? words : words.slice(0, cut);
    if (cut >= 0) {
      var more = D().createElement("span");
      more.className = "more";
      more.textContent = words.slice(cut);
      el.appendChild(more);
    }
    el.title = chipTitle(m);
    el.className = "pill" + (level(m.pct_of_window) ? " is-" + level(m.pct_of_window) : "");
    el.hidden = false;
    return el;
  }

  // The number is about ONE conversation. Another one on screen shows its own
  // last number, or none.
  var OF = null, SEEN = Object.create(null);
  function onScreen() {                       // index.html's top-level `session`
    try { return typeof session === "undefined" ? null : session; } catch (e) { return null; }
  }
  function follow() {
    var sid = onScreen(), el = D() && D().getElementById(CHIP_ID);
    if (sid === OF) return;
    OF = sid; LAST = null;
    if (SEEN[sid]) renderChip(SEEN[sid]);
    else if (el) el.hidden = true;
  }

  // The chip asserts a number about the turn that just ended. When a turn
  // cannot be measured, the ONE thing it must not do is keep showing the
  // previous turn's numbers as if they were this turn's — that is a wrong
  // answer, not a missing one. So:
  //   * found === false -> the server looked and there were no rows: say "not
  //     measured" and hand its own `note` over as the tooltip;
  //   * ok === false, or no answer at all -> dim what is there and say the
  //     measurement failed, or stay hidden if there was never a number.
  // Either way the next successful renderChip() clears the state.
  function renderNotMeasured(m) {
    var el = chipEl();
    if (!el) return null;
    LAST = null;
    el.textContent = "ctx not measured";
    el.title = (m && m.note) ? String(m.note)
                             : "No model request is logged for this turn.";
    el.className = "pill is-stale";
    el.hidden = false;
    return el;
  }

  function markStale(why) {
    var el = chipEl();
    if (!el) return null;
    if (!LAST || el.hidden) return el;      // nothing to mislead anyone with
    el.title = (why || "measurement failed") + "\n\nLast measured turn:\n" +
               chipTitle(LAST);
    if (el.className.indexOf("is-stale") < 0) {
      el.className = "pill is-stale";
    }
    return el;
  }

  function renderNote(m) {
    var d = D(); if (!d) return null;
    var msgs = d.getElementById("msgs");
    if (!msgs) return null;
    ensureChipStyle();
    var n = d.createElement("div");
    n.className = "ctx-note";
    n.setAttribute("role", "status");
    n.textContent = noteText(m);
    msgs.appendChild(n);
    msgs.scrollTop = msgs.scrollHeight;
    return n;
  }

  // ---- data ----------------------------------------------------------------
  // null: nothing answered. A refusal, an error status or an answer that is not
  // ours is always {ok: false}, whatever its body says.
  async function answer(r) {
    var j = null;
    try { j = await r.json(); } catch (e) {}
    if (r.ok === false || !j || typeof j !== "object") {
      return { ok: false, error: (j && typeof j.error === "string") ? j.error : "" };
    }
    return j;
  }
  async function jget(url) {
    try {
      return await answer(await fetch(url));
    } catch (e) { return null; }
  }
  async function jpost(url, body) {
    try {
      var r = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body || {})
      });
      return await answer(r);
    } catch (e) { return null; }
  }

  // ---- the turn hook -------------------------------------------------------
  var CUR = null;          // {job, compacting} while a turn is streaming

  async function measure(turn) {
    if (!turn || !turn.job) return;
    var url = "/api/context/turn?job=" + encodeURIComponent(turn.job) +
              (turn.compacting ? "&compacting=1" : "");
    var m = await jget(url);
    var good = !!m && m.ok !== false && m.found !== false;
    // the card's table is now one turn out of date
    if (good && S.loaded) { S.recent = null; S.recentFailed = ""; }
    if (turn.sess) {
      if (good) SEEN[turn.sess] = m;
      else delete SEEN[turn.sess];             // what it said is not this turn's
      if (turn.sess !== onScreen()) return;    // it ended behind another conversation
      follow();
    }
    if (!m || m.ok === false) {
      try {
        markStale(m && m.error ? reason(m) : "measurement failed");
      } catch (e) {}
      return;
    }
    if (m.found === false) {
      try { renderNotMeasured(m); } catch (e) {}
      return;
    }
    try { renderChip(m); } catch (e) {}
    if (m.compacted) { try { renderNote(m); } catch (e) {} }
  }

  function install() {
    var prevSAS = W.setAgentState;
    if (typeof prevSAS === "function" && !prevSAS.__ctxWrapped) {
      var sas = function (txt) {
        var t = txt;
        try {
          if (t && /^\W*compacting context/i.test(String(t))) {
            if (CUR) CUR.compacting = true;
            t = "Compacting context";       // the gateway's text carries an emoji
          }
        } catch (e) { t = txt; }
        return prevSAS.call(this, t);
      };
      sas.__ctxWrapped = true;
      W.setAgentState = sas;
    }

    var prevStream = W.streamJob;
    if (typeof prevStream === "function" && !prevStream.__ctxWrapped) {
      var wrapped = async function (jid, thinking, sess) {
        var mine = { job: jid, compacting: false, sess: sess || onScreen() };
        CUR = mine;
        try {
          return await prevStream.apply(this, arguments);
        } finally {
          if (CUR === mine) CUR = null;
          // AFTER the stream has returned, and never awaited by it: one fetch
          // per job, on its own turn of the event loop.
          try { setTimeout(function () { measure(mine); }, 0); } catch (e) {}
        }
      };
      wrapped.__ctxWrapped = true;
      W.streamJob = wrapped;
    }

    // the two ways another conversation comes on screen
    ["loadHistory", "emptyState"].forEach(function (name) {
      var was = W[name];
      if (typeof was !== "function" || was.__ctxWrapped) return;
      W[name] = function () { try { follow(); } catch (e) {} return was.apply(this, arguments); };
      W[name].__ctxWrapped = true;
    });
  }

  // ---- card styles ---------------------------------------------------------
  function CSS() {
    return "<style>" +
      SEL + " h2," + SEL + " h3{margin:0}" +
      SEL + " .cxlede{margin:12px 0 0;font-size:13px;line-height:20px;" +
        "color:var(--muted);text-wrap:pretty;max-width:72ch}" +
      SEL + " .cxstats{display:flex;flex-wrap:wrap;" +
        "gap:12px 48px;margin:16px 0 0;padding:0 0 12px;" +
        "border-bottom:1px solid var(--hairline)}" +
      SEL + " .cxstat b{display:block;font-size:16px;line-height:24px;font-weight:500;color:var(--ink);" +
        "font-variant-numeric:tabular-nums}" +
      SEL + " .cxstat span{display:block;font-size:12px;line-height:16px;color:var(--muted)}" +
      SEL + " .cxstat.is-soft b{font-size:13px;overflow-wrap:anywhere}" +
      // the four knobs: the shell's .set-row (words left, one column of fields
      // right). The labels are spans, because the whole row is the <label>.
      SEL + " .cxknobs{margin:0 0 4px}" +
      SEL + " .cxknob .set-row-text span{display:block}" +
      // the shared input: 32px, --field on --field-edge (the global focus ring)
      SEL + " .cxknob input{flex:0 0 92px;width:92px;min-height:32px;" +
        "box-sizing:border-box;padding:4px 12px;border-radius:8px;font:inherit;" +
        "font-size:13px;font-variant-numeric:tabular-nums;text-align:right;" +
        "color:var(--ink);background:var(--field);border:1px solid var(--field-edge)}" +
      SEL + " .cxknob input::-webkit-inner-spin-button{margin-left:4px}" +
      // its line stays when there is nothing to preview, so the rows hold still
      SEL + " .cxknob .cxpre{min-height:16px;font-variant-numeric:tabular-nums}" +
      // actions + result
      SEL + " .cxbar{display:flex;align-items:center;gap:12px;flex-wrap:wrap;margin:4px 0 0}" +
      // a per-card Apply is the page's plain button, never the accent. With
      // nothing to change it still answers ("Already set to those values")
      SEL + " button.cxb{position:relative}" +
      // 32px plate, 40px target: ::after is measured from inside the 1px border
      SEL + " button.cxb::after{content:\"\";position:absolute;inset:-5px 0}" +
      SEL + " .cxres{margin:12px 0 0;font-size:12px;line-height:16px;color:var(--ink);" +
        "font-variant-numeric:tabular-nums}" +
      SEL + " .cxres b{font-weight:500}" +
      SEL + " .cxerr{margin:8px 0 0;max-width:72ch;font-size:12px;line-height:16px;" +
        "color:var(--bad-ink,var(--bad));overflow-wrap:anywhere}" +
      // a read that failed: what could not be read, why, and Retry
      SEL + " .cxfail{display:flex;align-items:center;flex-wrap:wrap;gap:4px 8px;margin:0;" +
        "font-size:13px;line-height:20px;color:var(--muted)}" +
      // recent turns
      SEL + " .cxfail button{position:relative}" +
      SEL + " .cxfail button::after{content:\"\";position:absolute;inset:-5px 0}" +
      SEL + " h3.cxh{margin:16px 0 8px;padding-top:16px;font-size:13px;line-height:20px;font-weight:500;" +
        "color:var(--ink);border-top:1px solid var(--hairline)}" +
      SEL + " .cxwrap{overflow-x:auto}" +
      SEL + " table.cxt{border-collapse:collapse;width:100%;font-size:12px;" +
        "font-variant-numeric:tabular-nums}" +
      SEL + " table.cxt th{text-align:right;font-weight:500;color:var(--muted);" +
        "font-size:12px;letter-spacing:0;text-transform:none;" +
        "padding:0 0 8px 12px;white-space:nowrap}" +
      SEL + " table.cxt th:first-child,"
          + SEL + " table.cxt td:first-child{text-align:left;padding-left:0}" +
      SEL + " table.cxt td{text-align:right;padding:8px 0 8px 12px;color:var(--ink);" +
        "border-top:1px solid var(--hairline);white-space:nowrap}" +
      SEL + " table.cxt td.is-warn{color:var(--warn-ink,var(--warn))}" +
      SEL + " table.cxt td.is-bad{color:var(--bad-ink,var(--bad))}" +
      SEL + " table.cxt td.is-muted{color:var(--muted)}" +
      SEL + " .cxfoot{margin:16px 0 0;padding-top:12px;border-top:1px solid var(--hairline);" +
        "font-size:12px;line-height:16px;color:var(--muted);text-wrap:pretty}" +
      // the hairline spans the card, the words keep a reading measure
      SEL + " .cxfoot span.cxm{display:block;max-width:72ch}" +
      SEL + " .cxcode{font-family:var(--mono);font-size:12px;" +
        "overflow-wrap:anywhere;padding:0 4px;border-radius:var(--radius-xs);background:var(--chip)}" +
      "</style>";
  }

  // ---- card markup ---------------------------------------------------------
  function stat(value, label, soft) {
    return '<div class="cxstat' + (soft ? " is-soft" : "") + '"><b>' + E(value) +
      "</b><span>" + E(label) + "</span></div>";
  }

  function knobHTML(key, value, lim, sub) {
    var step = (lim && lim.kind === "int") ? "1" : "0.05";
    return '<label class="set-row cxknob" id="cx-row-' + E(key) + '"><span class="set-row-text">' +
      '<span class="set-row-label">' + E(LABELS[key]) + "</span>" +
      '<span class="set-row-sub">' + E(HINTS[key]) + "</span>" +
      // the live preview line only exists where there is something to preview;
      // "messages" under "Recent messages that are never summarized" would just
      // be the hint said twice
      (sub == null ? "" : '<span class="set-row-sub cxpre" data-pre="' + E(key) + '">' + E(sub) + "</span>") +
      '</span><input type="number" data-k="' + E(key) + '" value="' + E(value) +
      '" min="' + E(lim ? lim.min : "") + '" max="' + E(lim ? lim.max : "") +
      '" step="' + step + '" inputmode="decimal" ' +
      'aria-label="' + E(LABELS[key] + " — " + HINTS[key]) + '"></label>';
  }

  function value(key) {
    if (Object.prototype.hasOwnProperty.call(S.edits, key)) return S.edits[key];
    var v = ((S.data || {}).values || {})[key];
    return v == null ? "" : String(v);
  }

  // Where Hermes summarizes, in tokens: that part of the window, but never
  // before its own minimum, and at one fixed point of a window the minimum does
  // not fit in. aux_context.py (_cx_compact_at) has the rule and sends it. PURE.
  function compactAt(d, thr) {
    var r = d.compact_rule || {}, at = Math.floor(d.window * thr);
    if (!(r.min_tokens > at)) return at;
    return r.min_tokens < d.window ? r.min_tokens
         : Math.max(1, Math.min(Math.floor(d.window * r.small_window_ratio), d.window - 1));
  }
  // ...and what to say where that is not the part of the window that was chosen
  function earliest(d, thr) {
    return compactAt(d, thr) > Math.floor(d.window * thr) ? ", the earliest Hermes allows with this window" : "";
  }

  // What the two ratios in the fields would do, for the card and for every key
  // typed after it. A value the server would refuse (blank, not a number, out
  // of range) has no preview, and neither has a figure that depends on it.
  // Whole tokens are cut, not rounded: that is what Hermes' compressor does.
  function previews() {
    var d = S.data || {}, lim = d.limits || {}, out = { threshold: "", target_ratio: "" };
    function typed(key) {
      var raw = value(key), n = Number(raw), l = lim[key];
      if (String(raw).trim() === "" || !isFinite(n) || n <= 0) return null;
      return l && (n < l.min || n > l.max) ? null : n;
    }
    var thr = typed("threshold"), tgt = typed("target_ratio");
    if (thr === null || !(d.window > 0)) return out;
    out.threshold = "Compacts at " + full(compactAt(d, thr)) + " tokens" + earliest(d, thr);
    if (tgt !== null) out.target_ratio = "About " + full(Math.floor(compactAt(d, thr) * tgt)) + " tokens of summary";
    return out;
  }

  // lane id (as the API sends it) -> what a person calls that lane. "primary"
  // and "bg" are the model servers; the words are the ones the model menu and
  // the README already use for them.
  var LANE_LABEL = {primary: "chat", bg: "background"};

  function laneLabel(lane) {
    return LANE_LABEL[lane] || LANE_LABEL.primary;
  }

  function recentRows(rows, window_) {
    if (!rows || !rows.length) {
      return '<p class="cxlede" style="margin:0">No model requests are logged yet. ' +
             "The table fills in as soon as a conversation — or a briefing — runs.</p>";
    }
    var out = '<div class="cxwrap"><table class="cxt"><thead><tr>' +
      "<th>Time</th><th>Lane</th><th>Prompt</th><th>Cached</th><th>Prefill</th>" +
      "<th>Compacted</th></tr></thead><tbody>";
    for (var i = rows.length - 1; i >= 0; i--) {
      var r = rows[i];
      var lv = level(r.pct_of_window);
      var bg = (r.lane === "bg");
      out += "<tr><td>" + E(clock(r.epoch)) + "</td>" +
        '<td class="' + (bg ? "is-muted" : "") + '">' + E(laneLabel(r.lane)) + "</td>" +
        '<td class="' + (lv ? "is-" + lv : "") + '">' + E(full(r.prompt_tokens)) + "</td>" +
        "<td>" + E(r.cache_pct == null ? "—" : pct(r.cache_pct)) + "</td>" +
        "<td>" + E(r.prefill_s == null ? "—" : secs(r.prefill_s)) + "</td>" +
        '<td class="' + (r.compacted ? "" : "is-muted") + '">' +
        E(r.compacted ? "yes" : "no") + "</td></tr>";
    }
    return out + "</tbody></table></div>";
  }

  // ---- the row -------------------------------------------------------------
  // The choices, and the saved value when it is none of them. PURE.
  function stops(d) {
    var l = (d.limits || {}).threshold || {}, now = Number((d.values || {}).threshold);
    var out = STOPS.filter(function (v) { return !(v < l.min || v > l.max); });
    if (now > 0 && out.indexOf(now) < 0) out.push(now);
    return out.sort(function (a, b) { return a - b; });
  }
  function share(v) { return (Math.round(v * 1000) / 10) + "%"; }
  // Do the choices differ at all? In a small window every one of them comes to
  // the same point, and a control that changes nothing is not drawn. PURE.
  function choice(d) {
    var at = stops(d).map(function (v) { return compactAt(d, v); });
    return !(d.window > 0) || at.some(function (n) { return n !== at[0]; });
  }
  // What the row says of values typed in the fold that Apply has not sent, after
  // the line it already has; "" when there are none. PURE.
  function unsaved(state) {
    var v = (state.data || {}).values || {}, e = state.edits || {};
    return !KEYS.some(function (k) { return k in e && (String(e[k]).trim() === "" || Number(e[k]) !== Number(v[k])); }) ? ""
      : state.note ? " Other changes are not saved yet." : " Changes not saved yet.";
  }

  // The row's second line: what did not go through or could not be read, then
  // what the last pick came to, then what the choice means. PURE.
  function subHTML(state) {
    var out = "";
    function line(text, role) { return '<div class="set-row-sub"' + (role ? ' role="status"' : "") + ">" + E(text) + "</div>"; }
    function bad(text, quiet) { return '<div class="set-row-err' + (quiet ? " quiet" : "") + '" role="alert">' + E(text) + "</div>"; }
    if (state.err) out += bad(state.err);
    if (state.failed) out += bad("Could not load this setting: " + state.failed, 1);
    if (state.busy) out += line("Saving…", 1);
    else if (state.note) out += line(state.note, 1);
    if ((state.data || {}).enabled === false) out += line("Switched off in your Hermes config, so nothing is summarized.");
    var d = state.data || {}, thr = Number((d.values || {}).threshold), min = d.window > 0 ? earliest(d, thr) : "";
    out = out || line(min ? "Earlier messages are summarized at " + full(compactAt(d, thr)) + " tokens" + min + "."
                          : "Earlier messages are summarized once the conversation is this full.");
    // said in the row, because the fields it is about may be behind the chevron
    return state.err || state.busy || !state.data ? out : out.replace(/<\/div>$/, "<span data-unsaved>" + unsaved(state) + "</span></div>");
  }

  // something was not read: what, why, and the button that asks again
  function failHTML(what, why, act) {
    return '<div class="cxfail" role="alert"><span>Could not load ' + E(what) + ": " + E(why) +
      '</span><button type="button" class="ghost" data-act="' + act + '">Retry</button></div>';
  }

  var RETRY = '<button type="button" class="ghost" data-act="retry">Retry</button>';

  function cardHTML(state) {
    state = state || {};
    var d = state.data, ONE = W.hermesSetOne;
    if (!d || d.ok === false) {         // nothing was ever read: say so and offer Retry
      var why = d ? reason(d) : state.failed;
      return CSS() + ONE.row({ name: NAME,
        sub: why ? subHTML({ failed: why }) : '<div class="set-row-sub">Loading…</div>', act: why ? RETRY : "" });
    }

    var lim = d.limits || {};
    var aux = d.auxiliary || {};
    var auxName = String(aux.effective || "—").split("/").pop();

    var h = CSS() + ONE.row({ name: NAME, act: state.failed ? RETRY : "",
      // a wrapper of its own: typing clears a refusal without a repaint
      sub: '<div class="cxsub">' + subHTML(state) + "</div>",
      seg: !choice(d) ? "" : ONE.seg({ name: NAME, value: state.busy && state.saving != null ? state.saving : (d.values || {}).threshold,
                     items: stops(d).map(function (v) { return [v, share(v)]; }) }),
      fold: FOLD_ID, open: state.open }) +
      '<div class="set-fold" id="' + FOLD_ID + '"' + (state.open ? "" : " hidden") + ">";

    h += '<p class="cxlede">A conversation grows until it fills the model\'s ' +
      "window. Before that, the agent summarizes the earlier part and carries on. " +
      "That is called compacting, and details can get lost in it. These four " +
      "settings decide when it happens and how much is kept.</p>" +
      (d.enabled === false ? '<p class="cxlede">It is switched off: <span class="cxcode">compression.enabled</span> is ' +
        'false in <span class="cxcode">config.yaml</span>. The settings are saved all the same, for when it is on.</p>' : "");

    h += '<div class="cxstats">' +
      stat(full(d.window), "Window (tokens)") +
      stat(full(d.compact_at_tokens), "Compacts at") +
      stat(full(d.target_tokens), "Summary target") +
      stat(auxName, "Summarized by", true) +
      "</div>";

    var pre = previews();
    h += '<div class="cxknobs">' +
      knobHTML("threshold", value("threshold"), lim.threshold, pre.threshold) +
      knobHTML("target_ratio", value("target_ratio"), lim.target_ratio, pre.target_ratio) +
      knobHTML("protect_last_n", value("protect_last_n"), lim.protect_last_n) +
      knobHTML("protect_first_n", value("protect_first_n"), lim.protect_first_n) +
      "</div>";

    h += '<div class="cxbar"><button type="button" class="cxb" data-act="apply"' +
      (state.busy ? ' aria-disabled="true"' : "") + ">" +
      (state.busy && state.saving == null ? "Applying…" : "Apply") + "</button>" +
      '<span style="font-size:12px;color:var(--muted)">Applies to ' +
      E(d.applies_to || "new conversations") + "</span></div>";

    // the row above has the alert; said again where the button is
    if (state.err && state.at === "fold") h += '<p class="cxerr">' + E(state.err) + "</p>";

    if (state.result) {
      var r = state.result;
      if (!r.changed) {
        h += '<p class="cxres" role="status">Already set to those values — ' +
          "<b>nothing was written</b>.</p>";
      } else {
        var parts = [];
        for (var i = 0; i < KEYS.length; i++) {
          var k = KEYS[i];
          if (String(r.before[k]) !== String(r.after[k])) {
            parts.push(E(LABELS[k]) + " <b>" + E(r.before[k]) + " &rarr; " +
                       E(r.after[k]) + "</b>");
          }
        }
        h += '<p class="cxres" role="status">' + (parts.join(" · ") || "Saved.") +
          ". The next new conversation uses them; open ones keep what they started with.</p>";
      }
    }

    h += '<h3 class="cxh">Recent turns</h3>' +
      (state.recent ? recentRows(state.recent.turns, d.window)
        : state.recentFailed ? failHTML("the recent turns", state.recentFailed, "retry-recent")
        : '<p class="cxlede" style="margin:0">Loading…</p>');

    h += '<p class="cxfoot"><span class="cxm">Read from the two model servers\' own logs: the ' +
      "chat lane, and the background lane that runs briefings and news. No " +
      "model is started to fill this in. The context figure over the chat " +
      "counts the chat lane only, because it describes the turn you just had. " +
      "The summaries are written by " +
      E(aux.effective || "the main model") +
      (aux.inherits_main ? " (the main model — " : " (") +
      E(aux.inherits_main ? "no auxiliary.compression.model is set)" :
        "set as auxiliary.compression.model)") +
      ". Written to <span class=\"cxcode\">compression</span> in " +
      "<span class=\"cxcode\">config.yaml</span> after a timestamped backup.</span></p>";

    return h + "</div>";
  }

  // ---- mount ---------------------------------------------------------------
  function wire(card) {
    if (!card || !card.querySelectorAll) return;
    Array.prototype.slice.call(card.querySelectorAll("input[data-k]"))
      .forEach(function (el) {
        el.oninput = function () {
          S.edits[el.getAttribute("data-k")] = el.value;
          S.result = null;
          var pre = previews();
          Array.prototype.forEach.call(card.querySelectorAll("[data-pre]"), function (p) {
            p.textContent = pre[p.getAttribute("data-pre")] || "";
          });
          var un = card.querySelector("[data-unsaved]");
          if (un) un.textContent = unsaved(S);
          if (S.err) {                      // it was about the value just changed
            S.err = "";
            var p = card.querySelector("p.cxerr"), sub = card.querySelector(".cxsub");
            if (p && p.parentNode) p.parentNode.removeChild(p);
            if (sub) sub.innerHTML = subHTML(S);
          }
        };
      });
    W.hermesSetOne.wire(card, { pick: pick, more: function (open) { S.open = open; } });
    var b = card.querySelector('button[data-act="apply"]');
    if (b) b.onclick = function () {
      try { b.focus({ preventScroll: true }); } catch (e) {}   // WebKit does not focus a clicked button
      apply();
    };
    var again = card.querySelector('button[data-act="retry"]');
    if (again) again.onclick = function () {
      try { again.focus({ preventScroll: true }); } catch (e) {}
      refresh();
    };
    var rows = card.querySelector('button[data-act="retry-recent"]');
    if (rows) rows.onclick = function () {
      try { rows.focus({ preventScroll: true }); } catch (e) {}
      S.recentFailed = "";
      mount();
    };
  }

  // Which control of the card has the keyboard, as a selector that finds its
  // successor after a repaint.
  function focusKey(el) {
    try {
      var a = D().activeElement;
      if (!a || !el.contains(a) || !a.getAttribute) return "";
      var k = a.getAttribute("data-k"), act = a.getAttribute("data-act"), seg = a.getAttribute("data-seg");
      return k ? 'input[data-k="' + k + '"]' : seg ? 'button[data-seg="' + seg + '"]'
           : act ? 'button[data-act="' + act + '"]' : a.tagName === "H2" ? "h2" : "";
    } catch (e) { return ""; }
  }
  // Put it back. While something is under way the control may be off or not
  // drawn: it is kept for the paint that ends it, and if it is gone by then (a
  // Retry that worked) the card's heading takes the focus, never the page body.
  var pendingFocus = "";
  function refocus(el, key) {
    if (!key) return;
    try {
      var a = D().activeElement;
      if (a && a !== D().body && !el.contains(a) && a.isConnected !== false) { pendingFocus = ""; return; }
      var t = el.querySelector(key);
      if (t && !t.disabled) {
        if (t.tagName === "H2") t.setAttribute("tabindex", "-1");
        pendingFocus = "";
        t.focus({ preventScroll: true });
        return;
      }
      if (S.busy || loading) { pendingFocus = key; return; }
      pendingFocus = "";
      var h = el.querySelector("h2");
      if (h) { h.setAttribute("tabindex", "-1"); h.focus({ preventScroll: true }); }
    } catch (e) {}
  }

  // The field that has the keyboard stays the same element through a repaint. A
  // number field tells nobody where its caret is, so in a new one the next key
  // would land in the wrong place, or replace what was typed so far.
  function redraw(el) {
    var a = D().activeElement, key = a && el.contains(a) && a.getAttribute ? a.getAttribute("data-k") : "";
    el.innerHTML = cardHTML(S);
    var t = key ? el.querySelector('input[data-k="' + key + '"]') : null;
    if (!t) return;
    if (Number(a.value) !== Number(t.value)) a.value = t.value;     // a save changed it
    t.parentNode.replaceChild(a, t);
  }

  var relocatedOnce = false;

  // the card: one element for the page's life. aux_promptbudget.js's
  // hermesCardStays puts it back when the page's own chain clears it
  var node = null;

  function paint() {
    var d = D(); if (!d) return;
    var panel = d.getElementById(PANEL_ID);
    if (!panel) return;
    var body = panel.querySelector(".set-body") || panel;
    var el = d.getElementById(CARD_ID) || node;
    if (!el) {
      el = node = d.createElement("section");
      el.id = CARD_ID;
      el.className = "card glass set-legacy";
      el.setAttribute("data-join", "last");
      // the page was left: the next visit starts with the row as it stands
      W.hermesSetOne.left(PANEL_ID, function () {
        var old = S.err && S.at === "row";                  // a refused pick was seen, and undone
        if (!S.open && !S.note && !S.result && !old) return;
        S.open = false; S.note = ""; S.result = null;
        if (old) S.err = "";
        paint();
      });
      if (typeof W.hermesCardStays === "function") W.hermesCardStays(el, body);
    }
    if (el.parentNode !== body) {
      try { body.appendChild(el); } catch (e) {}
    }
    var held = focusKey(el) || pendingFocus;
    try { redraw(el); } catch (e) { return; }
    wire(el);
    refocus(el, held);
    if (!relocatedOnce) {
      relocatedOnce = true;
      try { if (typeof W.settingsRelocate === "function") W.settingsRelocate(); } catch (e) {}
    }
  }

  async function load() {
    var j = await jget("/api/context/compression");
    S.loaded = true;
    if (j && j.ok !== false && !j.values) j = { ok: false };   // an answer, but not this one
    if (!j || j.ok === false) { S.failed = reason(j); return; }   // what an earlier read brought stays
    S.data = j;
    S.failed = S.err = "";
  }

  async function loadRecent() {
    var j = await jget("/api/context/recent?n=10");
    if (j && j.ok !== false && Array.isArray(j.turns)) { S.recent = j; S.recentFailed = ""; }
    else S.recentFailed = reason(j && j.ok !== false ? {} : j);
  }

  // The row: how full, at once. That one number and nothing else: a field that
  // is half typed in the fold is not this save's business.
  async function pick(v) {
    if (S.busy) return;
    S.saving = Number(v);
    await save({ threshold: Number(v) }, "row");
  }

  // The fold: the four fields.
  async function apply() {
    if (S.busy) return;
    var body = {};
    for (var i = 0; i < KEYS.length; i++) {
      var k = KEYS[i];
      var raw = value(k);
      if (raw === "" || raw == null) continue;
      var n = Number(raw);
      if (!isFinite(n)) { S.err = "Not saved: “" + LABELS[k] + "” must be a number"; S.at = "fold"; paint(); return; }
      body[k] = n;
    }
    S.saving = null;
    await save(body, "fold");
  }

  async function save(body, at) {
    S.busy = true;
    S.at = at;
    S.err = S.note = "";
    S.result = null;
    paint();
    // what this save settles: every field for Apply, "Compact at" for a pick
    var sent = {};
    for (var e in S.edits) if (at === "fold" || e in body) sent[e] = S.edits[e];

    var j = await jpost("/api/context/compression", body);
    S.busy = false;
    S.saving = null;
    if (!j || j.ok === false) {         // the segment is back where it was
      var why = reason(j);
      S.err = "Not saved: " + (why === "not available" ? "the dashboard hit an error" : why);
      paint();
      return;
    }
    if (at === "fold") S.result = { before: j.before, after: j.after, changed: !!j.changed };
    else S.note = j.changed ? "Saved. New conversations use it; open ones keep what they started with."
                            : "That is already the setting in use, so nothing was written.";
    if (j.compression) {
      S.data = j.compression; S.failed = "";
      // a field typed in while the save was out keeps what was typed
      for (e in sent) if (S.edits[e] === sent[e]) delete S.edits[e];
    }
    paint();
  }

  var loading = false;

  async function mount() {
    var d = D();
    if (!d || !d.getElementById(PANEL_ID)) return;
    if (loading) return;
    loading = true;
    try {
      if (!S.loaded || S.failed) {
        S.failed = "";
        paint();
        try { await load(); }
        catch (e) { S.failed = "not available"; S.loaded = true; }
      }
      if (S.data && !S.recent) {
        S.recentFailed = "";
        paint();                       // the settings do not wait for the table
        try { await loadRecent(); }
        catch (e) { S.recentFailed = "not available"; }
      }
    } finally { loading = false; }
    paint();
  }

  async function refresh() { S.loaded = false; S.recent = null; await mount(); }

  // chain window.mindExtras exactly like the other aux settings cards
  var prev = W.mindExtras;
  W.mindExtras = async function () {
    // this card goes in now, not after every card before it has read its own
    var before = null;
    try { before = typeof prev === "function" ? prev() : null; } catch (e) {}
    await Promise.all([before, mount()].map(function (p) { return Promise.resolve(p).catch(function () {}); }));
    // the page's own chain cleared it and nothing put it back
    try { if (D() && !D().getElementById(CARD_ID)) await mount(); } catch (e) {}
  };

  // Wrap now, so the hook exists even if nothing else ever runs — and wrap
  // AGAIN once the DOM is ready. aux_agent.js wraps setAgentState from its own
  // DOMContentLoaded boot, i.e. after this file's body: without the second
  // pass its hero and status dispatch would be handed the gateway's raw
  // "🗜️ Compacting context…" string, emoji and all. Registering the listener
  // here means it fires after aux_agent's (listeners run in registration
  // order), which puts the emoji-stripping wrapper on the outside. Wrapping
  // twice is harmless: the inner pass sees text that is already normalised,
  // and `__ctxWrapped` stops a third.
  try { install(); } catch (e) {}
  try {
    var doc0 = D();
    if (doc0 && doc0.readyState === "loading") {
      doc0.addEventListener("DOMContentLoaded", function () {
        try { install(); } catch (e) {}
      });
    }
    if (typeof W.setTimeout === "function") {
      W.setTimeout(function () { try { install(); } catch (e) {} }, 2000);
    }
  } catch (e) {}

  // headless-harness surface (also handy from the console)
  W.hermesContext = {
    cardHTML: cardHTML, CSS: CSS, chipCSS: chipCSS,
    chipText: chipText, chipTitle: chipTitle, noteText: noteText, level: level,
    tok: tok, full: full, pct: pct, secs: secs, clock: clock,
    recentRows: recentRows, laneLabel: laneLabel,
    renderChip: renderChip, renderNote: renderNote, measure: measure,
    renderNotMeasured: renderNotMeasured, markStale: markStale,
    install: install, mount: mount, paint: paint, apply: apply, pick: pick, state: S,
    last: function () { return LAST; },
    refresh: refresh, reason: reason
  };
})();
