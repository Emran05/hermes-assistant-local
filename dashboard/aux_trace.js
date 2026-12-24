// aux_trace.js — the "Traces" card for Settings › System & Data.
//
// What it does: picks a time range, shows what the tracing export would
// contain for it (GET /api/trace/summary), and downloads the file in either
// shape (GET /api/trace/export?format=jsonl|otel).
//
// PLACEMENT. Same constraint aux_network.js and aux_promptbudget.js document:
// aux_settings_shell.js builds its rail and its thirteen panels ONCE from a
// PANELS array captured in its IIFE, ensureShell() early-returns on the second
// call, and window.SETTINGS_PANELS is a read-out, not a hook — a module cannot
// register a new Settings panel. So this is a CARD mounted DIRECTLY into
// #sec-system, next to Health (aux_doctor.js), which is where the other
// "what this Mac recorded about itself" surfaces live.
//
// A CAPPED EXPORT IS SAID OUT LOUD. The route stops at its span cap and sets
// X-Hermes-Trace-Truncated (+ -Span-Cap); nothing read those headers, so a
// silently short file looked like a complete one. download() now reads them,
// toasts the cap and leaves a line in the card, which a toast cannot do.
//
// DOWNLOADING. Copied verbatim from index.html's cvExport(): the Swift shell
// (app/main.swift, frozen) registers no WKDownloadDelegate, so an <a download>
// of an attachment is silently dropped inside the app — there we hand the text
// to the `hermesClipWrite` bridge instead, and fall back to a Blob link (real
// browser) and then to navigator.clipboard. The endpoint is a plain GET either
// way, so the URL works on its own if all three fail.
//
// Design laws (CLAUDE.md): zero emoji, 12-hour clock, esc() on every
// interpolation, tabular numerals on every number, explicit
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
  function T(msg, ms) {
    if (typeof toast === "function") { try { toast(msg, ms); return; } catch (e) {} }
  }

  var CARD_ID = "mind-extra-trace";
  var PANEL_ID = "sec-system";
  var SEL = "#" + CARD_ID;
  var MAX_DAYS = 31;                  // must match _TR_MAX_DAYS in aux_trace.py

  var S = {
    range: "today",     // "today" | "7d" | "30d" | "custom"
    from: "",           // YYYY-MM-DD, custom only
    to: "",             // YYYY-MM-DD, custom only
    sum: null,          // the /api/trace/summary payload
    loading: false,
    busy: "",           // "jsonl" | "otel" while a download is in flight
    err: "",
    warn: ""            // last export was capped — a warning, not an error
  };

  // ---- glyph (currentColor stroke; zero emoji) ------
  // A span waterfall: one long bar with two shorter children under it.
  var GLY_TRACE =
    '<svg class="tric" viewBox="0 0 24 24" width="16" height="16" aria-hidden="true">' +
    '<rect x="3" y="4.6" width="18" height="4.2" rx="2.1" fill="none" ' +
    'stroke="currentColor" stroke-width="1.5"/>' +
    '<rect x="6.4" y="10.9" width="10.4" height="3.4" rx="1.7" fill="none" ' +
    'stroke="currentColor" stroke-width="1.5"/>' +
    '<rect x="9.6" y="16.4" width="8" height="3.4" rx="1.7" fill="none" ' +
    'stroke="currentColor" stroke-width="1.5"/></svg>';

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
  // the control inside the card that has the keyboard, as a selector that finds
  // it again after a redraw; "" while the focus is somewhere else
  function focusKey(card) {
    var d = D(), a = d && d.activeElement;
    if (!a || !card || a === card || !card.contains(a)) return "";
    if (a.id) return "#" + a.id;
    var ks = ["data-tr-retry", "data-range", "data-dl", "data-from", "data-to"];
    for (var i = 0; i < ks.length; i++) {
      var v = a.getAttribute(ks[i]);
      if (v != null) return "[" + ks[i] + '="' + String(v).replace(/["\\]/g, "\\$&") + '"]';
    }
    return "h2[tabindex]";
  }

  // ---- pure helpers (exported for the headless harness) --------------------
  function num(n) {
    var v = Number(n);
    if (!isFinite(v)) return "—";
    return v.toLocaleString ? v.toLocaleString("en-US") : String(v);
  }

  function secs(n) {
    var v = Number(n);
    if (!isFinite(v)) return "—";
    return (Math.round(v * 100) / 100).toFixed(2) + "s";
  }

  function pct(n) {
    var v = Number(n);
    if (!isFinite(v)) return "—";
    return Math.round(v) + "%";
  }

  function ymd(d) {
    return d.getFullYear() + "-" +
      ("0" + (d.getMonth() + 1)).slice(-2) + "-" + ("0" + d.getDate()).slice(-2);
  }

  function midnight(str) {
    // local midnight of a YYYY-MM-DD string; the Date(y,m,d) form is local,
    // Date.parse("2026-09-07") is UTC and would shift the range by a timezone.
    var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(str || ""));
    if (!m) return null;
    return new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3])).getTime() / 1000;
  }

  // PURE: the epoch range a state means, or {error} when the custom pair is
  // unusable. `now` is injected so the harness can drive every branch.
  function rangeFor(state, now) {
    now = now || (Date.now() / 1000);
    var day = 86400;
    if (state.range === "7d") return { since: now - 7 * day, until: now };
    if (state.range === "30d") return { since: now - 30 * day, until: now };
    if (state.range === "custom") {
      var a = midnight(state.from), b = midnight(state.to);
      if (a === null || b === null) return { error: "Pick both dates." };
      var until = b + day;                       // the To day, included whole
      if (until > now) until = now;
      if (until <= a) return { error: "The end date must be on or after the start." };
      if (until - a > MAX_DAYS * day) {
        return { error: "At most " + MAX_DAYS + " days per export." };
      }
      return { since: a, until: until };
    }
    var t = new Date();
    return { since: new Date(t.getFullYear(), t.getMonth(), t.getDate()).getTime() / 1000,
             until: now };
  }

  function rangeLabel(state) {
    if (state.range === "7d") return "the last 7 days";
    if (state.range === "30d") return "the last 30 days";
    if (state.range === "custom") return "that range";
    return "today";
  }

  // ---- styles --------------------------------------------------------------
  function CSS() {
    return "<style>" +
      SEL + " .tric{flex:0 0 auto;color:var(--muted)}" +
      SEL + " .trlede{margin:0 0 16px;font-size:13px;line-height:20px;" +
        "color:var(--muted);text-wrap:pretty;max-width:64ch}" +
      // range picker — the system segmented control
      SEL + " .trseg{display:inline-flex;gap:0;padding:2px;margin:0 0 16px;border-radius:var(--radius-sm);" +
        "background:var(--glass-2);box-shadow:inset 0 0 0 1px var(--hairline)}" +
      SEL + " .trseg button{position:relative;min-height:28px;padding:4px 12px;border:0;" +
        "border-radius:var(--radius-xs);font-size:13px;line-height:20px;font-weight:500;cursor:pointer;" +
        "color:var(--muted);background:transparent;" +
        "transition-property:background-color,color;" +
        "transition-duration:150ms;transition-timing-function:ease-out}" +
      // 28px tall: the hit area reaches 40px through the pseudo-element
      SEL + " .trseg button::after{content:\"\";position:absolute;inset:-6px 0}" +
      SEL + " .trseg button:hover{color:var(--ink);background:transparent}" +
      SEL + " .trseg button.is-on{color:var(--ink);font-weight:500;" +
        "background:var(--chip);box-shadow:inset 0 0 0 1px var(--hairline)}" +
      SEL + " .trdates{display:flex;gap:8px;align-items:center;flex-wrap:wrap;" +
        "margin:-8px 0 16px;font-size:12px;color:var(--muted)}" +
      SEL + " .trdates input{min-height:32px;box-sizing:border-box;padding:4px 12px;border-radius:var(--radius-sm);" +
        "border:1px solid var(--field-edge);background:var(--field);" +
        "color:var(--ink);font-size:13px;font-variant-numeric:tabular-nums}" +
      // flat stat cells, never cards inside a card
      SEL + " .trstats{display:grid;grid-template-columns:repeat(auto-fit,minmax(92px,1fr));" +
        "gap:4px 20px;margin:0 0 16px;padding:0 0 16px;" +
        "border-bottom:1px solid var(--hairline)}" +
      SEL + " .trstat b{display:block;font-size:28px;font-weight:500;letter-spacing:0;color:var(--ink);" +
        "font-variant-numeric:tabular-nums;line-height:32px}" +
      SEL + " .trstat span{display:block;font-size:12px;line-height:16px;color:var(--muted);margin-top:4px}" +
      // sentence case, like the figures' labels on every other card
      SEL + " .trstat span::first-letter{text-transform:uppercase}" +
      SEL + " .trstat.is-quiet b{color:var(--muted)}" +
      SEL + " .trline{margin:0 0 16px;font-size:12px;line-height:20px;color:var(--muted);" +
        "font-variant-numeric:tabular-nums;text-wrap:pretty;max-width:72ch}" +
      // Retry: 32px to the eye, 40px to the pointer
      SEL + " button.ghost{position:relative}" +
      SEL + " button.ghost::after{content:'';position:absolute;inset:-5px 0}" +
      SEL + " .trload{display:flex;align-items:center;flex-wrap:wrap;gap:4px 8px;margin:0 0 16px;" +
        "font-size:13px;line-height:20px;color:var(--muted)}" +
      SEL + " .trbar{display:flex;align-items:center;gap:8px;flex-wrap:wrap;margin:0}" +
      SEL + " button.trb{position:relative;padding:4px 12px;border-radius:var(--radius-sm);font-size:13px;" +
        "font-weight:500;cursor:pointer;border:1px solid var(--field-edge);background:var(--field);color:var(--ink);" +
        "min-height:32px;transition-property:opacity,background-color;transition-duration:150ms;" +
        "transition-timing-function:ease-out}" +
      // 32px to the eye, 40px to the pointer (the border is outside the inset)
      SEL + " button.trb::after{content:\"\";position:absolute;inset:-5px 0}" +
      SEL + " button.trb.trb-2{background:var(--field);color:var(--ink);font-weight:500;" +
        "border:1px solid var(--field-edge)}" +
      SEL + " button.trb:hover:not(:disabled){background:var(--chip)}" +
      SEL + " .trerr{margin:12px 0 0;font-size:12px;line-height:16px;color:var(--bad-ink);max-width:72ch}" +
      SEL + " .trwarn{margin:12px 0 0;font-size:12px;line-height:16px;" +
        "color:var(--warn-ink);text-wrap:pretty;max-width:72ch}" +
      SEL + " .trfoot{margin:16px 0 0;padding-top:12px;border-top:1px solid var(--hairline);" +
        "font-size:12px;line-height:20px;color:var(--muted);text-wrap:pretty}" +
      // the rule spans the card, the sentence does not
      SEL + " .trfoot>span:first-child{display:block;max-width:72ch}" +
      SEL + " .trcode{font-family:var(--mono);" +
        "font-size:12px;padding:0 4px;border-radius:4px;background:var(--chip)}" +
      "</style>";
  }

  // ---- markup --------------------------------------------------------------
  function stat(value, label, quiet) {
    return '<div class="trstat' + (quiet ? " is-quiet" : "") + '"><b>' + E(value) +
      "</b><span>" + E(label) + "</span></div>";
  }
  // a counted figure: a zero is quiet, whichever figure it is
  function fig(n, label) { return stat(num(n), label, !Number(n)); }

  function segHTML(state) {
    var opts = [["today", "Today"], ["7d", "7 days"], ["30d", "30 days"],
                ["custom", "Custom"]];
    var out = '<div class="trseg">';
    for (var i = 0; i < opts.length; i++) {
      out += '<button type="button" data-range="' + E(opts[i][0]) + '"' +
        (state.range === opts[i][0] ? ' class="is-on"' : "") + ">" +
        E(opts[i][1]) + "</button>";
    }
    return out + "</div>";
  }

  function datesHTML(state) {
    if (state.range !== "custom") return "";
    return '<div class="trdates"><label>From <input type="date" data-from value="' +
      E(state.from) + '"></label><label>To <input type="date" data-to value="' +
      E(state.to) + '"></label></div>';
  }

  // `turns` from the route is the TOTAL; `turns_synthetic` is the subset that
  // no metrics record explains — Recorder rows clustered on a time gap, i.e.
  // Telegram and CLI work. Shown apart: one is a measured turn with tokens and
  // prefill, the other is an inference from tool calls alone, and adding them
  // up as one number quietly overstates what was actually recorded.
  function statsHTML(state) {
    var s = state.sum;
    // no answer is not a row of empty figures
    if (!s && state.failed) {
      return '<p class="trload" role="status">Could not load the trace summary' +
        '<button type="button" class="ghost" data-tr-retry>Retry</button></p>';
    }
    if (!s) {
      return '<div class="trstats">' + stat("—", "traces", true) +
        stat("—", "turns", true) + stat("—", "inferred turns", true) +
        stat("—", "tool calls", true) + stat("—", "truncations", true) + "</div>";
    }
    var syn = Number(s.turns_synthetic) || 0;
    var real = Math.max(0, (Number(s.turns) || 0) - syn);
    return '<div class="trstats">' +
      fig(s.traces, "traces") + fig(real, "turns") +
      fig(syn, "inferred turns") + fig(s.tool_spans, "tool calls") +
      fig(s.truncations, "truncations") + fig(s.undone, "undone") + "</div>";
  }

  function summaryLine(state) {
    var s = state.sum;
    if (!s) return state.loading ? '<p class="trline">Loading…</p>' : "";
    var bits = [];
    if (s.tokens_in || s.tokens_out) {
      bits.push(num(s.tokens_in) + " tokens in · " + num(s.tokens_out) + " out" +
        (s.turns_estimated_tokens ? " (" + num(s.turns_estimated_tokens) +
          (s.turns_estimated_tokens === 1 ? " turn" : " turns") +
          " estimated from reply length)" : ""));
    }
    if (s.mean_prefill_s != null) bits.push("mean prefill " + secs(s.mean_prefill_s));
    if (s.mean_cached_pct != null) bits.push("mean cached " + pct(s.mean_cached_pct));
    if (Number(s.turns_synthetic)) {
      bits.push(num(s.turns_synthetic) + " inferred from tool calls alone");
    }
    if (!bits.length) {
      var rl = rangeLabel(state);
      return '<p class="trline">Nothing was recorded ' + (rl === "today" ? "" : "in ") + E(rl) + "</p>";
    }
    return '<p class="trline">' + E(bits.join(" · ")) + "</p>";
  }

  // what a new range changes, apart from the range picker itself: a date the
  // owner is still typing in must not be redrawn under the cursor
  function sumHTML(state) { return statsHTML(state) + summaryLine(state); }
  function sayHTML(state) {
    return (state.err ? '<p class="trerr" role="alert">' + E(state.err) + "</p>" : "") +
      (state.warn ? '<p class="trwarn">' + E(state.warn) + "</p>" : "");
  }

  function cardHTML(state) {
    state = state || {};
    var busy = !!state.busy;
    return CSS() + "<h2>" + GLY_TRACE + "Traces</h2>" +
      '<div class="body">' +
      '<p class="trlede">Every turn this Mac ran, as spans: the chat turn with ' +
      "its tokens, prefill and context share, each tool call underneath it, and " +
      "the tool results that were truncated to fit. Assembled from the metrics " +
      "log, the flight recorder and the model server's own log — nothing new is " +
      "collected, and tool arguments never leave this Mac.</p>" +
      segHTML(state) + datesHTML(state) +
      '<div class="trsum">' + sumHTML(state) + "</div>" +
      '<div class="trbar">' +
      '<button type="button" class="trb" data-dl="jsonl"' + (busy ? " disabled" : "") +
      ">" + E(state.busy === "jsonl" ? "Preparing…" : "Download JSONL") + "</button>" +
      '<button type="button" class="trb trb-2" data-dl="otel"' + (busy ? " disabled" : "") +
      ">" + E(state.busy === "otel" ? "Preparing…" : "Download OTLP JSON") + "</button>" +
      "</div>" +
      '<div class="trsay">' + sayHTML(state) + "</div>" +
      '<p class="trfoot"><span>Load the OTLP file into Jaeger, Tempo or OpenObserve, ' +
      'or read the JSONL with <span class="trcode">jq</span>. At most ' +
      MAX_DAYS + " days per export.</span></p></div>";
  }

  // ---- data ----------------------------------------------------------------
  // R2-29: one sequence number per load(). Switching Today -> 30 days -> Today
  // fires three summaries, and whichever ANSWERED last used to win — a slow
  // 30-day count landing after the Today one put 30 days of numbers under the
  // Today button. Only the newest request may write S; an older answer is
  // dropped (and a range error supersedes whatever is still in flight).
  // true: this was the newest, so its answer is the one to draw.
  var loadSeq = 0;

  async function load() {
    var seq = ++loadSeq;
    var r = rangeFor(S);
    if (r.error) { S.sum = null; S.err = r.error; S.failed = false; S.loading = false; return true; }
    S.loading = true;
    var sum = null;
    try {
      var res = await fetch("/api/trace/summary?since=" + encodeURIComponent(r.since.toFixed(3)) +
                            "&until=" + encodeURIComponent(r.until.toFixed(3)));
      var d = await res.json();
      if (d && d.ok) sum = d;
    } catch (e) {}
    if (seq !== loadSeq) return false;    // a newer range was asked for meanwhile
    S.sum = sum; S.err = "";
    S.failed = !sum;                      // drawn with a Retry; a range error is S.err
    S.loading = false;
    return true;
  }

  // ---- download: the cvExport() mechanism, verbatim -------------------------
  function clipBridge() {
    if (typeof cvClipBridge === "function") { try { return cvClipBridge(); } catch (e) {} }
    try {
      return !!(W.webkit && W.webkit.messageHandlers && W.webkit.messageHandlers.hermesClipWrite);
    } catch (e) { return false; }
  }

  async function download(fmt) {
    var r = rangeFor(S);
    if (r.error) { S.err = r.error; paint(); return; }
    var url = "/api/trace/export?since=" + encodeURIComponent(r.since.toFixed(3)) +
              "&until=" + encodeURIComponent(r.until.toFixed(3)) +
              "&format=" + encodeURIComponent(fmt);
    var label = (fmt === "otel") ? "OTLP JSON" : "JSONL";
    var mime = (fmt === "otel") ? "application/json" : "application/x-ndjson";
    var fname = "hermes-trace." + (fmt === "otel" ? "otlp.json" : "jsonl");
    var asked = rangeLabel(S);            // R2-29: the range may change mid-fetch
    var text = "";
    var capped = "";
    S.busy = fmt; S.err = ""; S.warn = ""; paint();
    try {
      var res = await fetch(url);
      if (!res.ok) {
        var msg = "";
        try { msg = plain((await res.json()).error); } catch (e) {}
        if (!msg || msg === "not available") msg = "Not exported: the dashboard hit an error";
        S.busy = ""; S.err = msg; paint(); return;
      }
      text = await res.text();
      var cd = res.headers.get("Content-Disposition") || "";
      var m = cd.match(/filename="([^"]+)"/);
      if (m) fname = m[1];
      // the export stopped at the span cap: the file is a PREFIX of the range,
      // and nothing used to say so once it left the browser
      if (res.headers.get("X-Hermes-Trace-Truncated")) {
        var cap = Number(res.headers.get("X-Hermes-Trace-Span-Cap"));
        capped = "This export stopped at the " +
          (isFinite(cap) && cap > 0 ? num(cap) + "-span" : "span") +
          " cap, so it covers only the start of " + asked +
          " — narrow the range for the rest.";
      }
    } catch (e) {
      S.busy = ""; S.err = "The dashboard did not answer"; paint(); return;
    }
    S.busy = ""; S.warn = capped; paint();
    if (!text.length) { T("Nothing recorded in " + asked + "."); return; }
    // one toast, and the cap is the headline when there is one — a "saved!"
    // toast over a half-complete file is the failure this fixes
    if (capped) T(capped, 6000);
    // The Swift shell (app/main.swift, frozen) registers no WKDownloadDelegate,
    // so an <a download> of an attachment is silently dropped inside the app —
    // copy there, download in a real browser. The endpoint is a plain GET
    // either way, so the URL above works on its own.
    if (clipBridge()) {
      try {
        W.webkit.messageHandlers.hermesClipWrite.postMessage({ action: "write", text: text });
        if (!capped) T("Copied as " + label);
        return;
      } catch (e) {}
    }
    try {
      var d = D();
      var a = d.createElement("a");
      a.href = URL.createObjectURL(new Blob([text], { type: mime }));
      a.download = fname; d.body.appendChild(a); a.click();
      setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
      if (!capped) T("Exported as " + fname);
      return;
    } catch (e) {}
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        await navigator.clipboard.writeText(text);
        if (!capped) T("Copied as " + label);
        return;
      }
    } catch (e) {}
    T("Could not export — open " + url + " to save it.", 5000);
  }

  // ---- wiring --------------------------------------------------------------
  function wire(card) {
    if (!card || !card.querySelectorAll) return;
    Array.prototype.slice.call(card.querySelectorAll("button[data-range]"))
      .forEach(function (b) {
        b.onclick = async function () {
          S.range = b.getAttribute("data-range");
          S.err = "";
          if (S.range === "custom" && !S.from) {
            var t = new Date();
            S.to = ymd(t);
            S.from = ymd(new Date(t.getFullYear(), t.getMonth(), t.getDate() - 6));
          }
          S.sum = null;
          S.failed = false;
          S.loading = true;
          paint();
          if (await load()) paint();
        };
      });
    ["from", "to"].forEach(function (k) {
      var el = card.querySelector("input[data-" + k + "]");
      if (!el) return;
      el.onchange = async function () {
        S[k] = el.value || "";
        S.err = "";
        if (await load()) paintRange();
      };
    });
    wireRetry(card);
    Array.prototype.slice.call(card.querySelectorAll("button[data-dl]"))
      .forEach(function (b) {
        b.onclick = function () { download(b.getAttribute("data-dl")); };
      });
  }

  function wireRetry(card) {
    var rt = card.querySelector("[data-tr-retry]");
    if (rt) rt.onclick = function () {
      // the pressed button is redrawn, and gone while the summary is counted
      mount().then(function () { refocus(card, "[data-tr-retry]"); });
    };
  }

  // the figures and the message of a range picked by date, in place
  function paintRange() {
    var card = D() && D().getElementById(CARD_ID);
    var sum = card && card.querySelector(".trsum"), say = card && card.querySelector(".trsay");
    if (!sum || !say) { paint(); return; }
    sum.innerHTML = sumHTML(S);
    say.innerHTML = sayHTML(S);
    wireRetry(card);
  }

  var relocatedOnce = false;
  var held = "";        // the control the owner was on, until a redraw has it back

  function paint() {
    var d = D(); if (!d) return;
    var panel = d.getElementById(PANEL_ID);
    // No panel yet => wait for the next mindExtras() pass. Deliberately NOT
    // falling back to #view-mind: the shell's relocator would send us to
    // sec-system anyway, and the extra round trip only risks a flash.
    if (!panel) return;
    var body = panel.querySelector(".set-body") || panel;
    var el = d.getElementById(CARD_ID);
    if (!el) {
      el = d.createElement("section");
      el.id = CARD_ID;
      el.className = "card glass set-legacy";
      putInBody(body, el);
    } else if (el.parentNode !== body) {
      try { putInBody(body, el); } catch (e) {}
    }
    held = focusKey(el) || held;
    try { el.innerHTML = cardHTML(S); } catch (e) { return; }
    wire(el);
    // the download buttons are off while a file is prepared: theirs comes after
    if (held && !(S.busy && held.indexOf("data-dl") >= 0)) {
      refocus(el, held);
      held = "";
    }
    if (!relocatedOnce) {
      relocatedOnce = true;
      // one pass so the shell re-indexes its search and drops the panel's
      // "no cards yet" placeholder. Idempotent, and it never touches us (we
      // are not a direct child of #view-mind).
      try { if (typeof W.settingsRelocate === "function") W.settingsRelocate(); } catch (e) {}
    }
  }

  // Before the shell's empty [data-legacy-slot] marker (V02): .set-body is a
  // flex column with gap:15px, and a card placed AFTER that empty div got the
  // gap twice (30px) while every other card in the panel got 15px.
  function putInBody(body, el) {
    var anchor = null;
    try { anchor = body.querySelector ? body.querySelector("[data-legacy-slot]") : null; } catch (e) { anchor = null; }
    if (anchor && anchor.parentNode === body) body.insertBefore(el, anchor);
    else body.appendChild(el);
  }

  var loading = false;

  async function mount() {
    var d = D();
    if (!d || !d.getElementById(PANEL_ID)) return;
    // a read that failed is tried again on every mount; a range error waits
    // for the owner
    if (!S.sum && (S.failed || !S.err) && !loading) {
      loading = true;
      S.failed = false; S.loading = true;
      paint();                       // the dashes shell, so the panel is never
      try { await load(); }          // empty while the summary is counted
      catch (e) { S.failed = true; S.loading = false; }
      loading = false;
    }
    paint();
  }

  // chain window.mindExtras exactly like the other aux settings cards
  var prev = W.mindExtras;
  W.mindExtras = async function () {
    if (typeof prev === "function") { try { await prev(); } catch (e) {} }
    try { await mount(); } catch (e) {}
  };

  // headless-harness surface (also handy from the console)
  W.hermesTrace = {
    cardHTML: cardHTML, CSS: CSS, rangeFor: rangeFor, rangeLabel: rangeLabel,
    midnight: midnight, ymd: ymd, num: num, secs: secs, pct: pct,
    mount: mount, paint: paint, load: load, download: download,
    statsHTML: statsHTML, summaryLine: summaryLine, state: S,
    refresh: async function () {
      S.sum = null; S.err = ""; S.warn = ""; await load(); paint();
    }
  };
})();
