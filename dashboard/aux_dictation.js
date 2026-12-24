// aux_dictation.js — Settings › Dictation, one card of five lines.
//
// The first line is the state: is the "Hermes Dictation" helper built and
// running, and what to do next. Then how transcripts are cleaned up, the per-app
// styles and replacements, whether the words are kept, what was dictated today,
// and privacy and permissions. Explanations sit behind each line's chevron; the
// two sentences that say what happens to the sound do not.
//
// Never behind a chevron: a failed read (with Retry), a save that was refused,
// what is missing to start it, a permission the helper reports as denied, the
// helper's own note, and rules that were changed but not saved.
//
// The line's markup, its segments and their keyboard are hermesSetOne, from the
// shell (which also makes the panel this card waits for).
//
// PLACEMENT. aux_settings_shell.js builds its panels ONCE from a PANELS array
// captured in its IIFE and window.SETTINGS_PANELS is a read-out, not a hook, so
// this is a CARD mounted directly into #sec-dictation. It deliberately does NOT
// fall back to #view-mind: the shell's relocator files an id it does not know
// under System & Data.
//
// THE STATUS IS THE HELPER'S CLAIM, NOT OURS. Every permission dot comes from
// POST /api/dictation/status, sent by the process that actually holds (or does
// not hold) the grant. When the heartbeat is older than 90s the server says
// running:false and this card says "not running" — a stale claim is worse than
// no claim, because the whole point of the card is to be believed.
//
// Design laws (CLAUDE.md): zero emoji, 12-hour clock, esc() on every
// interpolation, tabular numerals on every number, explicit transition-property,
// >=40px targets, colours only through tokens all four palette blocks
// re-declare, and every global helper typeof-guarded so this file can be eval'd
// in a headless harness.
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

  var CARD_ID = "mind-extra-dictation";
  var PANEL_ID = "sec-dictation";
  var SEL = "#" + CARD_ID;

  var S = {
    data: null,      // the GET /api/dictation payload
    loaded: false,
    failed: "",      // why the last read failed: Retry, and the next mount asks again
    busy: false,
    err: "",
    errAt: "",       // which control the error is drawn under
    savedAt: "",     // ...and the "Saved" line
    dict: null,      // [[from, to], ...] — the editor's working copy
    styles: null,    // [[bundle, style], ...]
    dirty: false,
    rulesOut: false, // a save that carries the rules has not been answered yet
    open: false,     // the rules disclosure — survives repaints, so a repaint
                     // (a save, a row added) never collapses what the user opened
    folds: {},       // ...and so do the lines' folds: clean | today | how
    saved: 0         // timestamp of the last successful save, for the "Saved" line
  };

  // ---- glyph (line icon, stroke 1.5, currentColor; zero emoji) --------------
  var CHEV = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 6l6 6-6 6"/></svg>';

  // ---- pure helpers (exported for the headless harness) --------------------

  function num(n) {
    var v = Number(n);
    if (!isFinite(v)) return "—";
    return v.toLocaleString ? v.toLocaleString("en-US") : String(v);
  }

  function ms(n) {
    var v = Number(n);
    if (!isFinite(v)) return "—";
    if (v >= 1000) return (Math.round(v / 100) / 10).toFixed(1) + " s";
    return Math.round(v) + " ms";
  }

  // Why something failed, in words the owner can read. A raw exception name
  // is never one of them.
  function reason(j) {
    if (!j) return "the dashboard did not answer";
    var t = String(j.error || "").replace(/ ?\(\w*(?:Error|Exception)\b[^)]*\)/g, "").trim();
    // "PermissionError: …", "internal: KeyError: …", "could not be read — OSError: …"
    var m = /(?:^|[:\u2014] )(\w*(?:Error|Exception|Timeout|Expired))\b/.exec(t);
    if (!t || (!m && /^internal: /.test(t))) return "not available";
    if (!m) return t;
    return /Timeout|Expired/.test(m[1]) ? "timed out"
         : /^(?:URL|Connection)/.test(m[1]) ? "no connection" : "not available";
  }

  // the same for an action: it did not go through, so nothing is "not available"
  function refused(j) {
    var why = reason(j);
    return why === "not available" ? "the dashboard hit an error" : why;
  }

  // 12-hour, per the design law. Seconds are never shown — nobody reads them.
  function clock(ts) {
    var v = Number(ts);
    if (!isFinite(v) || v <= 0) return "";
    try {
      return new Date(v * 1000).toLocaleTimeString("en-US",
        { hour: "numeric", minute: "2-digit" });
    } catch (e) { return ""; }
  }

  // the clock alone for today, else "Dec 21, 4:10 PM" (the year when it is not
  // this one): the kept window is days long
  function when(ts) {
    var t = clock(ts); if (!t) return "";
    var d = new Date(Number(ts) * 1000), n = new Date();
    if (d.toDateString() === n.toDateString()) return t;
    var o = { month: "short", day: "numeric" };
    if (d.getFullYear() !== n.getFullYear()) o.year = "numeric";
    return d.toLocaleDateString("en-US", o) + ", " + t;
  }

  function ago(sec) {
    var v = Number(sec);
    if (!isFinite(v) || v < 0) return "";
    if (v < 60) return Math.round(v) + " s ago";
    if (v < 3600) return Math.round(v / 60) + " min ago";
    return Math.round(v / 3600) + " h ago";
  }

  // PURE. The one sentence the header says, derived from the payload alone —
  // the harness drives every branch without a helper or a dashboard.
  function headline(d) {
    if (!d) return { word: "checking", tone: "unknown", detail: "" };
    var inst = d.install || {};
    if (!inst.built) {
      return { word: "not built", tone: "unknown",
               detail: "the helper has not been compiled on this Mac yet" };
    }
    if (d.running) {
      var bits = [];
      if (d.status && d.status.engine) bits.push(d.status.engine);
      if (d.status && d.status.hotkey) bits.push("hold " + d.status.hotkey);
      return { word: "running", tone: "ok", detail: bits.join(" · ") };
    }
    if (d.stale) {
      return { word: "not running", tone: "warn",
               detail: "last heard from it " + ago(d.age_s) };
    }
    return { word: "not running", tone: "warn",
             detail: "built, but it has never checked in — launch it once" };
  }

  // PURE. A permission dot is three-state and NEVER guesses: unknown is a real,
  // shown state, because "we have not been told" and "denied" are different
  // problems with different fixes.
  function dotTone(v) {
    if (v === "granted") return "ok";
    if (v === "denied") return "bad";
    return "unknown";
  }

  // PURE. What a running helper still has to be allowed before a held key gives
  // any text, by its name in System Settings. macOS never says that Accessibility
  // was refused: the helper then reports "unknown" and its key does nothing. The
  // on-device speech model is a download, not a permission.
  function blocked(st) {
    st = st || {};
    return [st.mic === "denied" ? "Microphone" : "",
      st.accessibility && st.accessibility !== "granted" ? "Accessibility" : "",
      st.speech === "denied" && st.engine && !/^SpeechAnalyzer/.test(st.engine) ? "Speech Recognition" : ""].filter(Boolean);
  }

  function rowsFromMap(map) {
    var out = [], k;
    if (!map) return out;
    for (k in map) if (Object.prototype.hasOwnProperty.call(map, k)) out.push([k, map[k]]);
    out.sort(function (a, b) { return a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0; });
    return out;
  }

  function mapFromRows(rows) {
    var out = {}, i, k;
    for (i = 0; i < (rows || []).length; i++) {
      k = String(rows[i][0] || "").trim();
      if (!k) continue;
      out[k] = String(rows[i][1] == null ? "" : rows[i][1]).trim();
    }
    return out;
  }

  // ---- CSS ----------------------------------------------------------------
  function CSS() {
    return "<style>" +
      // the page is one card of lines; a hairline between them, whatever fold is open
      SEL + " .set-one~.set-one," + SEL + " details.dcadv," + SEL + " details.dcadv~.set-one{border-top:1px solid var(--hairline)}" +
      SEL + " h2," + SEL + " h3.set-row-label{margin:0}" +
      SEL + " h2.set-row-label{display:flex;align-items:center;gap:8px}" +
      SEL + " h2:focus{outline:none}" + SEL + " h2:focus-visible{outline:2px solid var(--iris);outline-offset:2px;border-radius:6px}" +
      // the name and the sentence are spans where the line is a <summary> or a <label>
      SEL + " .set-row-label," + SEL + " .set-row-sub{display:block}" + SEL + " .set-row-sub{font-variant-numeric:tabular-nums}" +
      // the state's own dot. A routine state is not news: the working one takes a
      // neutral dot; only a state to act on colours it
      SEL + " .dcdot{flex:none;width:6px;height:6px;border-radius:50%;background:var(--faint)}" +
      SEL + " .dcdot.is-ok{background:var(--muted)}" +
      SEL + " .dcdot.is-warn{background:var(--warn)}" +
      SEL + " .dcdot.is-bad{background:var(--bad)}" +
      // what a line says under itself: steps, a denied permission, an error
      SEL + " .dcsay{padding:0 16px 12px}" + SEL + " .dcsay>*{margin:0}" + SEL + " .dcsay:empty{display:none}" +
      // permissions
      SEL + " .dcperms{display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));" +
        "gap:0 24px;margin:0}" +
      SEL + " .dcperm{display:flex;align-items:center;gap:8px;padding:8px 0;" +
        "border-bottom:1px solid var(--hairline);min-height:40px;box-sizing:border-box}" +
      SEL + " .dcperm i{width:6px;height:6px;border-radius:50%;flex:0 0 auto}" +
      SEL + " .dcperm.is-ok i{background:var(--muted)}" +
      SEL + " .dcperm.is-bad i{background:var(--bad)}" +
      SEL + " .dcperm.is-unknown i{background:var(--faint)}" +
      SEL + " .dcperm b{font-size:13px;font-weight:500;color:var(--ink)}" +
      SEL + " .dcperm span{font-size:12px;color:var(--muted);margin-left:auto;" +
        "text-transform:lowercase}" +
      // build block
      SEL + " .dcbuild{padding:12px;border-radius:var(--radius-sm);" +
        "background:var(--glass-2)}" +
      SEL + " .dcbuild p{margin:0 0 8px;font-size:12px;line-height:18px;" +
        "color:var(--muted);text-wrap:pretty}" +
      SEL + " .dcbuild p:last-child{margin-bottom:0}" +
      SEL + " code.dccode{font-family:var(--mono);" +
        "font-size:12px;padding:2px 4px;border-radius:var(--radius-xs);" +
        "background:var(--field);color:var(--ink)}" +
      // section heads
      SEL + " h3.dch3{margin:24px 0 8px;font-size:13px;line-height:20px;" +
        "color:var(--ink);font-weight:500}" +
      // disclosure — the two editors are long and most people never touch them,
      // so the card stays one screen tall until they do
      SEL + " details.dcadv > summary{list-style:none;cursor:pointer}" +
      SEL + " details.dcadv > summary::-webkit-details-marker{display:none}" +
      SEL + " details.dcadv > summary:hover .set-chev{color:var(--ink)}" +
      SEL + " details.dcadv > summary:focus-visible{outline:2px solid var(--iris);outline-offset:-2px;border-radius:8px}" +
      SEL + " details.dcadv[open] > summary .set-chev svg{transform:rotate(90deg)}" +
      SEL + " .set-fold h3.dch3:first-child{margin-top:8px}" +
      // the three ways to clean up, in words
      SEL + " dl.dcways{display:grid;grid-template-columns:max-content minmax(0,1fr);gap:8px 16px;margin:12px 0 0;font-size:12px;line-height:16px}" +
      SEL + " dl.dcways dt{color:var(--ink);font-weight:500}" + SEL + " dl.dcways dd{margin:0;max-width:72ch;color:var(--muted);text-wrap:pretty}" +
      // editors
      SEL + " ul.dcrows{list-style:none;margin:0;padding:0}" +
      SEL + " ul.dcrows li{display:grid;gap:8px;align-items:center;padding:4px 0;" +
        "border-top:1px solid var(--hairline)}" +
      SEL + " ul.dcrows li:first-child{border-top:0}" +
      SEL + " ul.dcrows.dcdict li{grid-template-columns:minmax(0,1fr) 14px minmax(0,1fr) 32px}" +
      SEL + " ul.dcrows.dcstyles li{grid-template-columns:minmax(0,1fr) 132px 32px}" +
      SEL + " ul.dcrows .dcarrow{font-size:12px;color:var(--muted);text-align:center}" +
      SEL + " .dcinput{width:100%;box-sizing:border-box;min-height:32px;padding:4px 12px;line-height:20px;" +
        "border-radius:var(--radius-sm);font-size:13px;color:var(--ink);" +
        "border:1px solid var(--field-edge);" +
        "background:var(--field)}" +
      // an icon button: 32x32, the 40px target kept by the ::after
      SEL + " button.dcx{position:relative;justify-content:center;width:32px;min-width:32px;height:32px;min-height:32px;padding:0;border-radius:var(--radius-sm);border:0;" +
        "cursor:pointer;background:transparent;color:var(--muted);font-size:16px;" +
        "line-height:1;transition-property:color,background-color;" +
        "transition-duration:150ms;transition-timing-function:var(--ease-out)}" +
      SEL + " button.dcx::after{content:\"\";position:absolute;inset:-4px}" +
      SEL + " button.dcx:hover{color:var(--bad-ink);" +
        "background:var(--chip)}" +
      SEL + " .dcempty{font-size:13px;line-height:20px;color:var(--muted);margin:0;padding:8px 0}" +
      // a saved on/off setting: the line is the switch's label
      SEL + " label.dctog{cursor:pointer}" +
      SEL + " .dcmean{margin:12px 0 0;font-size:12px;line-height:16px;color:var(--muted);font-variant-numeric:tabular-nums}" +
      // recent
      SEL + " ul.dcrecent{list-style:none;margin:8px 0 0;padding:0}" +
      // when | app | words, and what was said under the app, whole. The date is
      // mono, so --dw (the longest one, in ch) is exactly its column
      SEL + " ul.dcrecent li{display:grid;grid-template-columns:max-content minmax(0,1fr) max-content;" +
        "align-items:baseline;gap:4px 12px;padding:8px 0;" +
        "border-top:1px solid var(--hairline);font-size:12px;line-height:16px;color:var(--muted);" +
        "font-variant-numeric:tabular-nums}" +
      SEL + " ul.dcrecent .dcwhen{white-space:nowrap;font-family:var(--mono);font-size:12px;min-width:var(--dw,8ch)}" +
      SEL + " ul.dcrecent .dcapp{color:var(--ink);font-weight:500;overflow-wrap:anywhere}" +
      SEL + " ul.dcrecent .dcmeta{white-space:nowrap}" +
      SEL + " ul.dcrecent .dctext{grid-column:2/-1;max-width:72ch;overflow-wrap:anywhere}" +
      // bar + footer
      SEL + " .dcbar{display:flex;align-items:center;gap:12px;flex-wrap:wrap;margin:12px 0 0}" +
      // Save is a DEFAULT button (homogeneity pass: a per-card commit is never
      // a filled accent); with nothing to commit it takes the quiet disabled look
      SEL + " button.dcb{position:relative;padding:4px 12px;border-radius:var(--radius-sm);font-size:13px;line-height:20px;" +
        "font-weight:500;cursor:pointer;border:1px solid var(--field-edge);background:var(--field);color:var(--ink);" +
        "min-height:32px;transition-property:background-color,opacity;transition-duration:150ms;" +
        "transition-timing-function:var(--ease-out)}" +
      SEL + " button.dcb:hover:not(:disabled){background:var(--chip)}" +
      SEL + " button.dcadd{position:relative;background:var(--field);color:var(--ink);" +
        "border:1px solid var(--field-edge);padding:4px 12px;min-height:32px;line-height:20px;" +
        "border-radius:var(--radius-sm);font-size:13px;font-weight:500;cursor:pointer}" +
      SEL + " button.dcadd:hover{background:var(--chip)}" +
      // 32px to the eye, 40px to the pointer (measured inside the 1px border)
      SEL + " button.dcb::after," + SEL + " button.dcadd::after{content:'';position:absolute;inset:-5px 0}" +
      SEL + " .dcok{font-size:12px;color:var(--muted)}" +
      SEL + " .set-row-text .dcerr{margin:4px 0 0}" + SEL + " .set-row-text .dcok{display:block;margin:4px 0 0}" +
      SEL + " .dcerr{max-width:72ch;margin:12px 0 0;font-size:12px;line-height:16px;color:var(--bad-ink)}" +
      SEL + " .dcfoot{margin:12px 0 0;font-size:12px;line-height:18px;" +
        "color:var(--muted);text-wrap:pretty}" +
      SEL + " .dcfoot span.dcm{display:block;max-width:72ch}" +
      "</style>";
  }

  // ---- markup -------------------------------------------------------------

  function permHTML(label, value) {
    var tone = dotTone(value);
    return '<div class="dcperm is-' + tone + '"><i></i><b>' + E(label) + "</b>" +
      "<span>" + E(value || "unknown") + "</span></div>";
  }

  // the ways to clean up: what the line says while one is chosen, and all three
  // in the fold
  var WAYS = [
    ["off", "Off", "Types exactly what was heard."],
    ["rules", "Rules", "Takes out filler words, doubled words and false starts; adds sentence case and punctuation. Instant, no model."],
    ["model", "Model", "The rules first, then a short pass by a model that is already awake on this Mac. Never wakes one, and falls back to the rules."]
  ];
  function waysHTML(cleanup) {
    return W.hermesSetOne.seg({ name: "Cleanup", items: WAYS.map(function (w) { return w.slice(0, 2); }), value: cleanup });
  }

  // one line: its name, a sentence, what stands under that, its control, and
  // the name the settings search goes to it by
  function line(tag, label, sub, more, control, row) {
    return '<div class="set-one"' + (row ? ' data-row="' + row + '"' : "") + '><div class="set-row-text"><' + tag + ' class="set-row-label">' + label + "</" + tag + ">" +
      (sub ? '<div class="set-row-sub">' + sub + "</div>" : "") + (more || "") + "</div>" + (control || "") + "</div>";
  }
  function chev(state, key, name) {
    return '<button type="button" class="set-chev" data-fold="' + key + '" aria-expanded="' + !!(state.folds || {})[key] +
      '" aria-controls="dictation-' + key + '" aria-label="More about ' + E(name) + '">' + CHEV + "</button>";
  }
  function fold(state, key, html) {
    return '<div class="set-fold" id="dictation-' + key + '"' + ((state.folds || {})[key] ? "" : " hidden") + ">" + html + "</div>";
  }

  function dictHTML(rows) {
    if (!rows.length) {
      return '<p class="dcempty">No replacements yet. Add one for a name or a ' +
        "command the transcriber keeps mishearing.</p>";
    }
    var out = '<ul class="dcrows dcdict">', i;
    for (i = 0; i < rows.length; i++) {
      out += "<li>" +
        '<input class="dcinput" data-dict="from" data-i="' + i + '" value="' +
          E(rows[i][0]) + '" placeholder="heard as" spellcheck="false">' +
        '<span class="dcarrow">to</span>' +
        '<input class="dcinput" data-dict="to" data-i="' + i + '" value="' +
          E(rows[i][1]) + '" placeholder="written as" spellcheck="false">' +
        '<button class="dcx" type="button" data-drop="dict" data-i="' + i +
          '" aria-label="Remove this replacement">&times;</button>' +
        "</li>";
    }
    return out + "</ul>";
  }

  function stylesHTML(rows, styles) {
    if (!rows.length) {
      return '<p class="dcempty">No per-app styles. Everything is cleaned as prose.</p>';
    }
    var out = '<ul class="dcrows dcstyles">', i, j;
    for (i = 0; i < rows.length; i++) {
      out += "<li>" +
        '<input class="dcinput" data-style="bundle" data-i="' + i + '" value="' +
          E(rows[i][0]) + '" placeholder="com.apple.Notes" spellcheck="false">' +
        '<select class="dcinput" data-style="style" data-i="' + i + '">';
      for (j = 0; j < styles.length; j++) {
        out += '<option value="' + E(styles[j]) + '"' +
          (rows[i][1] === styles[j] ? " selected" : "") + ">" + E(styles[j]) + "</option>";
      }
      out += "</select>" +
        '<button class="dcx" type="button" data-drop="style" data-i="' + i +
          '" aria-label="Remove this app style">&times;</button>' +
        "</li>";
    }
    return out + "</ul>";
  }

  function recentHTML(rows, keep) {
    if (!rows.length) {
      return '<p class="dcempty">Nothing dictated in the kept window</p>';
    }
    var w = Math.max.apply(null, rows.map(function (x) { return when(x.ts).length; }));
    var out = '<ul class="dcrecent" style="--dw:' + w + 'ch">', i, r;
    for (i = 0; i < rows.length; i++) {
      r = rows[i];
      out += "<li><span class=\"dcwhen\">" + E(when(r.ts)) + "</span>" +
        '<span class="dcapp">' + E(r.app || "unknown app") + "</span>" +
        '<span class="dcmeta">' + E(num(r.words)) + " words · " + E(r.mode || "") + "</span>" +
        (keep && r.text ? '<span class="dctext">' + E(r.text) + "</span>" : "") + "</li>";
    }
    return out + "</ul>";
  }

  // a save that failed, under the control it was about ("cleanup", "rules",
  // "history"); anything unplaced goes to the foot of the card
  function errHTML(state, at) {
    return state.err && (state.errAt || "") === at
      ? '<p class="dcerr" role="alert">' + E(state.err) + "</p>" : "";
  }
  // ...and one that worked, in the same place (the rules' own is in their bar)
  function savedHTML(state, at) {
    return state.saved && !state.err && (state.savedAt || "rules") === at
      ? '<span class="dcok" role="status">Saved ' + E(clock(state.saved / 1000)) + "</span>" : "";
  }

  // nothing was ever read: say so and offer Retry (the next mount asks again)
  function failHTML(why) {
    return '<div class="set-one dcfail"><div class="set-row-text"><h2 class="set-row-label">Dictation</h2>' +
      '<div class="set-row-sub" role="alert">Could not load the dictation settings: ' + E(why) + "</div></div>" +
      '<button type="button" class="ghost" data-act="retry">Retry</button></div>';
  }

  function cap(t) { return t.charAt(0).toUpperCase() + t.slice(1); }

  function cardHTML(state) {
    state = state || {};
    var d = state.data;
    if (!d || d.ok === false) {
      return CSS() + (d ? failHTML(reason(d)) : state.failed ? failHTML(state.failed) : line("h2", "Dictation", "Loading…"));
    }

    var inst = d.install || {};
    var st = d.status || {};
    var set = d.settings || {};
    var styles = d.styles || ["prose", "casual", "verbatim"];
    var head = headline(d);
    var today = d.today || {};
    var dictRows = state.dict || rowsFromMap(set.dictionary);
    var styleRows = state.styles || rowsFromMap(set.app_styles);
    var key = st.hotkey || set.hotkey || "the hotkey";
    var open = '<code class="dccode">' + E(inst.launch_cmd || 'open "app/build/Hermes Dictation.app"') + "</code>";
    var note = inst.launch_note ? "<p>" + E(inst.launch_note) + "</p>" : "";

    // --- the state, and what to do about it
    var off = d.running ? blocked(st) : [];
    var html = CSS() + line("h2", '<i class="dcdot is-' + E(off.length ? "warn" : head.tone) + '"></i><span><span class="sg-vh">Dictation: </span>' + E(cap(head.word)) + "</span>",
      off.length ? "It cannot take dictation: allow " + E(off.join(" and ")) + " in System Settings › Privacy &amp; Security."
        : d.running ? "Hold " + E(key) + " and talk; let go and the text lands where your cursor is."
        : !inst.built ? "Dictation needs its helper app. Build it on this Mac, then open it."
          : E(cap(head.detail)) + ".",
      // the helper's own words, as it sent them
      d.running && st.note ? '<p class="dcerr">' + E(st.note) + "</p>" : "");
    var say = "";
    if (!inst.built) {
      say = '<div class="dcbuild"><p>Build it, from the repository: <code class="dccode">' + E(inst.build_cmd || "bash app/build-dictation.sh") + "</code></p>" +
        "<p>Then run " + open + "</p>" + note + "</div>";
    } else if (!d.running) {
      say = '<div class="dcbuild"><p>Launch it: ' + open + "</p>" + note + "</div>";
    }
    // the helper's own report, never our guess: in sight when one was denied
    var perms = '<div class="dcperms">' + permHTML("Microphone", st.mic) + permHTML("Accessibility", st.accessibility) +
      permHTML("Speech model", st.speech) + "</div>";
    var denied = [st.mic, st.accessibility, st.speech].some(function (v) { return dotTone(v) === "bad"; });
    if (denied) say += perms;
    html += '<div class="dcsay">' + say + "</div>";

    // --- cleanup
    var way = WAYS.filter(function (w) { return w[0] === set.cleanup; })[0];
    html += line("h3", "Cleanup", way ? way[2] : "", errHTML(state, "cleanup") + savedHTML(state, "cleanup"),
      waysHTML(set.cleanup) + chev(state, "clean", "Cleanup"), "dict-cleanup") +
      fold(state, "clean", '<dl class="dcways">' + WAYS.map(function (w) { return "<dt>" + w[1] + "</dt><dd>" + w[2] + "</dd>"; }).join("") + "</dl>");

    // --- per-app styles + dictionary, behind one disclosure
    var nStyles = styleRows.length, nDict = dictRows.length;
    html += '<details class="dcadv" data-row="dict-styles"' + (state.open ? " open" : "") + "><summary class=\"set-one\">" +
      '<span class="set-row-text"><b class="set-row-label">Styles and replacements</b><span class="set-row-sub">' +
      E(num(nStyles)) + (nStyles === 1 ? " app, " : " apps, ") + E(num(nDict)) + (nDict === 1 ? " replacement" : " replacements") +
      '<span data-unsaved' + (state.dirty ? "" : " hidden") + ">, changes not saved yet</span></span>" +
      (state.open ? "" : errHTML(state, "rules")) + '</span><span class="set-chev" aria-hidden="true">' + CHEV + "</span></summary>" +
      '<div class="set-fold">';

    html += '<h3 class="dch3">Per-app style</h3>' +
      stylesHTML(styleRows, styles) +
      '<div class="dcbar"><button class="dcadd" type="button" data-add="style">' +
      "Add an app</button></div>";

    html += '<h3 class="dch3">Dictionary</h3>' +
      dictHTML(dictRows) +
      '<div class="dcbar"><button class="dcadd" type="button" data-add="dict">' +
      "Add a replacement</button></div>";

    html += '<div class="dcbar">' +
      '<button class="dcb" type="button" data-act="save"' +
      (state.busy || state.rulesOut || !state.dirty ? " disabled" : "") + ">" +
      (state.busy || state.rulesOut ? "Saving…" : "Save changes") + "</button>" +
      (state.dirty ? "" : savedHTML(state, "rules")) +
      "</div>" + (state.open ? errHTML(state, "rules") : "") + "</div></details>";

    // --- what is kept. The line is the switch's own label
    var days = Number(set.history_days);
    html += '<label class="set-one dctog" data-row="dict-keep"><span class="set-row-text"><b class="set-row-label">Keep what was dictated</b>' +
      '<span class="set-row-sub">Off by default. When on, the words stay on this Mac' + (days > 0 ? " for " + E(num(days)) + (days === 1 ? " day" : " days") : "") +
      "; the counts below are kept either way.</span></span>" +
      '<input type="checkbox" class="sw" data-keep' + (set.keep_history ? " checked" : "") + "></label>" +
      '<div class="dcsay">' + errHTML(state, "history") + savedHTML(state, "history") + "</div>";

    var n = Number(today.dictations) || 0;
    html += line("h3", "Recent dictations", n ? E(num(n)) + " today, " + E(num(today.words || 0)) + (Number(today.words) === 1 ? " word" : " words") : "None today", "",
      chev(state, "today", "Recent dictations"), "dict-recent") +
      fold(state, "today", (today.mean_ms == null ? "" : '<p class="dcmean">Mean round trip today ' + E(ms(today.mean_ms)) + "</p>") +
        recentHTML(d.recent || [], !!set.keep_history));

    // --- what happens to the sound: said here, not behind the chevron
    html += line("h3", "Privacy and permissions", "Speech becomes text on this Mac: the audio never leaves it and no recording is kept. " +
      "On macOS 26, macOS downloads Apple's speech model once per language.", "", chev(state, "how", "Privacy and permissions"), "dict-privacy");
    html += fold(state, "how", (denied ? "" : perms) +
      (st.engine || st.version ? '<p class="dcmean">' + [st.engine ? "Speech engine " + E(st.engine) : "", st.version ? "Helper v" + E(st.version) : ""].filter(Boolean).join(" · ") + "</p>" : "") +
      '<p class="dcfoot"><span class="dcm">' +
      E(inst.rebuild_note || "") + " Microphone and Accessibility are granted in " +
      "System Settings › Privacy &amp; Security; the helper asks for them the " +
      "first time you use it. Transcription runs on device and the cleanup " +
      "model, when it is used at all, is the local lane on this Mac. One thing " +
      "does reach the network: on macOS 26, the first time you dictate in a " +
      "language whose speech model is not on this Mac yet, macOS downloads that " +
      "model from Apple — once, and no audio or text is sent. The helper says so " +
      "in its menu while it happens.</span></p>");

    // a save that belongs to no line above
    var loose = errHTML(state, "");
    return html + (loose ? '<div class="dcsay">' + loose + "</div>" : "");
  }

  // ---- data ---------------------------------------------------------------

  // the answer; an error status is a failure whatever its body says
  async function checked(r) {
    var d = await r.json();
    return d && typeof d === "object" && r.status >= 400 ? Object.assign({}, d, { ok: false }) : d;
  }
  function jget(path) {
    if (typeof j === "function") { try { return j(path); } catch (e) {} }
    return fetch(path, { headers: { Accept: "application/json" } })
      .then(checked);
  }

  function jpost(path, body) {
    if (typeof j === "function") { try { return j(path, body); } catch (e) {} }
    return fetch(path, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body || {})
    }).then(checked);
  }

  async function load() {
    var d = await jget("/api/dictation");
    S.loaded = true;
    if (!d || typeof d !== "object" || d.ok === false) {
      S.failed = reason(d);             // what an earlier read brought stays
      return S.data;
    }
    S.data = d;
    S.failed = "";
    if (!S.dirty && !S.rulesOut) {      // edited, or on its way: not the server's older copy
      S.dict = rowsFromMap((S.data.settings || {}).dictionary);
      S.styles = rowsFromMap((S.data.settings || {}).app_styles);
    }
    return S.data;
  }

  async function save(patch) {
    // Only a save that CARRIES the rules settles them.  The cleanup radio and
    // the history switch save one key each; clearing `dirty` there let load()
    // replace the editor with the server's copy, throwing away every unsaved
    // dictionary and per-app row (2026-10-08 audit, P3).
    var rules = !!patch && ("dictionary" in patch || "app_styles" in patch);
    var at = rules ? "rules" : ("cleanup" in patch) ? "cleanup"
           : ("keep_history" in patch) ? "history" : "";
    // settled as it is sent: a row edited while the save is out is dirty again.
    // load() leaves the editor alone for either, whichever save called it: this
    // one can still be refused, and then the editor has the only copy
    if (rules) { S.dirty = false; S.rulesOut = true; }
    S.busy = true; S.err = ""; S.saved = 0; paint();
    var res = null;
    try { res = await jpost("/api/dictation/settings", patch); } catch (e) {}
    if (rules) S.rulesOut = false;
    if (!res || typeof res !== "object" || res.ok === false) {
      // the repaint below puts the control back to the stored value
      if (rules) S.dirty = true;
      S.errAt = at;
      S.err = "Not saved: " + refused(res);
    } else {
      S.saved = Date.now();
      S.savedAt = at;
      // saved: a re-read that fails now is not a failed save. The card shows
      // what was stored, and the next mount reads again.
      if (S.data && S.data.settings) Object.assign(S.data.settings, patch);
      try { await load(); } catch (e) { S.failed = reason(null); }
    }
    S.busy = false;
    paint();
  }

  // ---- wiring -------------------------------------------------------------

  function focusIn(sel) {
    var d = D(), el = d && d.querySelector(SEL + " " + sel);
    if (!el || !el.focus) return false;
    try { el.focus({ preventScroll: true }); } catch (e) {}
    return true;
  }
  function rowField(which, i) {
    return "[data-" + which + '="' + (which === "dict" ? "from" : "bundle") + '"][data-i="' + i + '"]';
  }

  function wire(card) {
    var d = D(); if (!d || !card) return;

    var again = card.querySelector('button[data-act="retry"]');
    if (again) again.onclick = function () {
      try { again.focus({ preventScroll: true }); } catch (e) {}   // WebKit does not focus a clicked button
      refresh();
    };

    W.hermesSetOne.wire(card, { pick: function (way) { save({ cleanup: way }); } });

    Array.prototype.slice.call(card.querySelectorAll("button[data-fold]")).forEach(function (el) {
      el.onkeydown = W.hermesSetOne.once;
      el.onclick = function () {
        var k = el.getAttribute("data-fold"), box = d.getElementById("dictation-" + k);
        S.folds[k] = !S.folds[k];
        el.setAttribute("aria-expanded", S.folds[k] ? "true" : "false");
        if (box) box.hidden = !S.folds[k];
      };
    });

    var keep = card.querySelector("input[data-keep]");
    if (keep) keep.onchange = function () { save({ keep_history: !!keep.checked }); };

    Array.prototype.slice.call(card.querySelectorAll("input[data-dict]"))
      .forEach(function (el) {
        el.oninput = function () {
          var i = Number(el.getAttribute("data-i"));
          var col = el.getAttribute("data-dict") === "from" ? 0 : 1;
          if (!S.dict || !S.dict[i]) return;
          S.dict[i][col] = el.value;
          S.dirty = true;
          markDirty(card);
        };
      });

    Array.prototype.slice.call(card.querySelectorAll("[data-style]"))
      .forEach(function (el) {
        el.oninput = el.onchange = function () {
          var i = Number(el.getAttribute("data-i"));
          var col = el.getAttribute("data-style") === "bundle" ? 0 : 1;
          if (!S.styles || !S.styles[i]) return;
          S.styles[i][col] = el.value;
          S.dirty = true;
          markDirty(card);
        };
      });

    Array.prototype.slice.call(card.querySelectorAll("button[data-drop]"))
      .forEach(function (el) {
        el.onclick = function (ev) {
          // the second half of a double-click falls on the row that moved up
          if (ev && ev.detail > 1) return;
          var i = Number(el.getAttribute("data-i"));
          var which = el.getAttribute("data-drop");
          var rows = which === "dict" ? S.dict : S.styles;
          if (!rows || i < 0 || i >= rows.length) return;
          rows.splice(i, 1);
          S.dirty = true;
          S.open = true;
          paint();
          // to the row that took its place, never its Remove button: a held
          // Enter would take that row too
          focusIn(rowField(which, Math.min(i, rows.length - 1))) ||
            focusIn('[data-add="' + which + '"]');
        };
      });

    Array.prototype.slice.call(card.querySelectorAll("button[data-add]"))
      .forEach(function (el) {
        el.onclick = function (ev) {
          if (ev && ev.detail > 1) return;      // one double-click, one row
          if (el.getAttribute("data-add") === "dict") {
            S.dict = (S.dict || []).concat([["", ""]]);
          } else {
            S.styles = (S.styles || []).concat([["", "prose"]]);
          }
          S.dirty = true;
          S.open = true;
          paint();
          var w = el.getAttribute("data-add");
          focusIn(rowField(w, (w === "dict" ? S.dict : S.styles).length - 1));
        };
      });

    var det = card.querySelector("details.dcadv");
    if (det) det.ontoggle = function () {
      if (S.open === !!det.open) return;
      S.open = !!det.open;
      // a refused save is said beside its button, or on the line when that is folded
      if (S.err && S.errAt === "rules") paint();
    };

    var b = card.querySelector('button[data-act="save"]');
    if (b) {
      b.onclick = function () {
        save({ dictionary: mapFromRows(S.dict), app_styles: mapFromRows(S.styles) });
      };
    }
  }

  // Enable Save without repainting — a repaint on every keystroke would move
  // the caret out of the field the user is typing in.
  function markDirty(card) {
    var b = card.querySelector('button[data-act="save"]');
    if (b && !S.rulesOut) { b.disabled = false; b.textContent = "Save changes"; }
    var u = card.querySelector("[data-unsaved]");
    if (u) u.hidden = false;
  }

  var relocatedOnce = false;

  // paint through aux_watchtower.js's focus keeper: the control that had the
  // focus has it again in the new markup, or the card's heading does
  function keep(draw) {
    if (typeof W.hermesKeepFocus === "function") W.hermesKeepFocus(CARD_ID, draw); else draw();
  }

  // the card: one element for the page's life. aux_promptbudget.js's
  // hermesCardStays puts it back when the page's own chain clears it
  var node = null;

  function paint() {
    var d = D(); if (!d) return;
    var panel = d.getElementById(PANEL_ID);
    // No panel yet => wait. Deliberately NOT falling back to #view-mind: the
    // shell's relocator sends an id it does not know to sec-system.
    if (!panel) return;
    var body = panel.querySelector(".set-body") || panel;
    var el = d.getElementById(CARD_ID) || node;
    if (!el) {
      el = node = d.createElement("section");
      el.id = CARD_ID;
      el.className = "card glass set-legacy";
      el.setAttribute("aria-label", "Dictation");   // its first line says the state
      if (typeof W.hermesCardStays === "function") W.hermesCardStays(el, body);
      W.hermesSetOne.left(PANEL_ID, shut);
    }
    if (el.parentNode !== body) {
      try { body.appendChild(el); } catch (e) {}
    }
    keep(function () {
      try { el.innerHTML = cardHTML(S); } catch (e) { return; }
      wire(el);
    });
    if (!relocatedOnce) {
      relocatedOnce = true;
      try { if (typeof W.settingsRelocate === "function") W.settingsRelocate(); } catch (e) {}
    }
  }

  var loading = false;

  // the page was left: the next visit starts with the lines alone. What was
  // typed in a fold and not saved is still there, and its line says so.
  function shut() {
    if (!S.open && !Object.keys(S.folds).some(function (k) { return S.folds[k]; })) return;
    S.open = false; S.folds = {};
    paint();
  }

  async function mount() {
    var d = D();
    if (!d || !d.getElementById(PANEL_ID)) return;
    if ((!S.loaded || S.failed) && !loading) {
      loading = true;
      S.failed = "";
      paint();                        // the "checking…" shell, so the panel is
      try { await load(); }           // never empty while the fetch runs
      catch (e) { S.failed = reason(null); S.loaded = true; }
      loading = false;
    }
    paint();
  }

  async function refresh() { S.loaded = false; S.dirty = false; await mount(); }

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

  // headless-harness surface (also handy from the console)
  W.hermesDictation = {
    cardHTML: cardHTML, CSS: CSS, headline: headline, dotTone: dotTone, blocked: blocked,
    rowsFromMap: rowsFromMap, mapFromRows: mapFromRows,
    num: num, ms: ms, clock: clock, ago: ago,
    mount: mount, paint: paint, save: save, state: S,
    refresh: refresh
  };
})();
