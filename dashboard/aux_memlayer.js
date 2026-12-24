// aux_memlayer.js — the "What I know about you" card for Settings › Memory.
//
// The visible half of memory layer v1 (aux_memlayer.py). The agent's own
// MEMORY.md / USER.md are a frozen per-session snapshot; this is the other
// half — a facts store retrieved per message and injected as a tiny block at
// the end of the [context] preamble. The card exists so that "what does it
// know about me, and what is that costing me per turn" is answerable by
// looking, not by reading the source: every fact is listed, editable, pinnable
// and archivable, and the Preview box shows the EXACT bytes a given message
// would inject, with the token count.
//
// THE APPROVAL GATE. Two of the three importers read files the MODEL can write
// (POST /api/youmodel/add, and the agent's own file tool over people/*.md), so
// aux_memlayer.py stores everything the owner did not type here with review=1
// and never retrieves it. This card is the only way those rows are ever
// released: a "Needs review (N)" filter, an Approve button per row and one
// Approve all. Adds and edits made HERE carry `origin:"card"` — the marker the
// server uses to tell the owner apart from every other caller of the same
// route — and are therefore never gated.
//
// PLACEMENT. Same constraint aux_network.js and aux_promptbudget.js document:
// aux_settings_shell.js builds its rail and its thirteen panels ONCE from a
// PANELS array captured in its IIFE, ensureShell() early-returns on the second
// call, and window.SETTINGS_PANELS is a read-out, not a hook — so a module
// cannot register a new Settings panel. This is therefore a CARD mounted
// DIRECTLY into #sec-memory (Memory & You-Model), next to the editable-memory
// card (mind-base-memory) and the You-Model card (mind-extra-youmodel) that the
// shell's CARD_MAP relocates there. It deliberately does NOT fall back to
// #view-mind: the relocator sends an unknown id to sec-system, which would file
// this card under System & Data.
//
// Design laws (CLAUDE.md): zero emoji, esc() on every interpolation, tabular
// numerals on every number, explicit transition-property, >=40px targets,
// colours only through tokens all four palette blocks re-declare, and every
// global helper typeof-guarded so this file can be eval'd in a headless
// harness. Repaints are SCOPED — the filter box and the preview box update
// only their own subtree, because a full innerHTML swap on every keystroke
// takes the caret with it.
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

  var CARD_ID = "mind-extra-memlayer";
  var PANEL_ID = "sec-memory";
  var SEL = "#" + CARD_ID;
  var BPT = 3.6;                      // bytes per token, the repo's constant

  var S = {
    facts: [],
    stats: null,
    settings: null,
    loaded: false,
    failed: "",                        // why the last read failed: Retry + next mount
    err: "",
    errAt: "",                         // which control the error is drawn under
    errId: null,                       // the fact id, when errAt is "row"
    busy: "",                          // "approve" (all) or "import" while it runs
    filter: "",
    kind: "",                          // "" = all
    showArchived: false,
    reviewOnly: false,                 // the "Needs review" filter
    editing: null,                     // fact id being edited inline
    editDraft: null,                   // {text, kind}: what was typed there
    adding: false,                     // an Add is on its way: a second press is dropped
    addDraft: { text: "", kind: "fact", pin: false },  // survives a repaint
    preview: { text: "", block: "", chars: 0, tokens: 0, facts: 0,
               episodic: 0, ran: false, err: "", off: false },
    imported: null                     // last import counts
  };

  // ---- glyph (line icon, stroke 1.5, currentColor; zero emoji) --------------
  var GLY =
    '<svg class="mlic" viewBox="0 0 24 24" width="16" height="16" aria-hidden="true">' +
    '<circle cx="12" cy="12" r="8.4" fill="none" stroke="currentColor" ' +
    'stroke-width="1.5" stroke-dasharray="3.2 2.6"/></svg>';

  // ---- pure helpers (exported for the headless harness) --------------------
  function num(n) {
    var v = Number(n);
    if (!isFinite(v)) return "—";
    return v.toLocaleString ? v.toLocaleString("en-US") : String(v);
  }

  // sentence case for a stored lower-case word ("preference" -> "Preference");
  // display only, the stored value never changes
  function sentence(w) {
    var t = String(w == null ? "" : w);
    return t ? t.charAt(0).toUpperCase() + t.slice(1) : t;
  }

  function toks(chars) {
    var v = Number(chars);
    if (!isFinite(v)) return "—";
    return num(Math.round(v / BPT));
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
  // the same after a press that failed: "not available" alone says nothing there
  function why(j) {
    var t = reason(j);
    return t === "not available" ? "the dashboard hit an error" : t;
  }

  // A double-click acts once: a repaint between its clicks puts another fact's
  // button under the second. Keyboard clicks have detail 0.
  function second(e) { return !!(e && e.detail > 1); }

  // Did the safety check refuse this text as a credential (or fail to run)?
  // Then what was typed is dropped, never kept on screen or in state. The
  // server says so with `refused: true`. A server older than that flag sends
  // the same refusal without it, so an answer this cannot place counts as one
  // (the safe side); no answer at all, a store failure and the refusals named
  // here say nothing about the text, and the text is kept.
  function refusedText(j) {
    if (!j) return false;
    if (j.refused === true) return true;
    var st = Number(j.__status) || 0, t = String(j.error || "");
    if (st >= 500 && (st !== 503 || /^\w*(?:Error|Exception)\b/.test(t))) return false;
    return !(/pinned facts is the limit/.test(t) || t === "memory store unavailable" ||
             t === "text is required" || t === "text cannot be empty" ||
             t === "no such fact" || /must be a JSON boolean/.test(t));
  }

  // "3 days ago" / "just now" / "never". 12-hour clock is irrelevant here —
  // this is an age, and an age is the only thing the ranking cares about.
  function ago(ts) {
    var v = Number(ts);
    if (!isFinite(v) || v <= 0) return "never";
    var d = (Date.now() / 1000) - v;
    if (d < 90) return "just now";
    if (d < 5400) return Math.round(d / 60) + " min ago";
    if (d < 129600) return Math.round(d / 3600) + " h ago";
    var days = Math.round(d / 86400);
    if (days < 31) return days + (days === 1 ? " day ago" : " days ago");
    var mo = Math.round(days / 30);
    if (mo < 24) return mo + (mo === 1 ? " month ago" : " months ago");
    return Math.round(mo / 12) + " years ago";
  }

  // What the list shows for the current filter. PURE — the harness drives it.
  function visible(state) {
    var q = String(state.filter || "").trim().toLowerCase();
    var kind = state.kind || "";
    return (state.facts || []).filter(function (f) {
      if (state.reviewOnly && !f.review) return false;
      if (kind && f.kind !== kind) return false;
      if (!q) return true;
      return String(f.text || "").toLowerCase().indexOf(q) >= 0 ||
             String(f.kind || "").toLowerCase().indexOf(q) >= 0 ||
             String(f.source || "").toLowerCase().indexOf(q) >= 0;
    });
  }

  // ---- styles --------------------------------------------------------------
  function CSS() {
    return "<style>" +
      SEL + " .mlic{flex:0 0 auto;color:var(--muted)}" +
      SEL + " .mllede{margin:0 0 16px;font-size:13px;line-height:20px;" +
        "color:var(--muted);text-wrap:pretty;max-width:64ch}" +
      SEL + " .mlstats{display:grid;grid-template-columns:repeat(auto-fit,minmax(72px,1fr));" +
        "gap:4px 16px;margin:0 0 16px;padding:0 0 16px;" +
        "border-bottom:1px solid var(--hairline)}" +
      SEL + " .mlstat b{display:block;font-size:28px;font-weight:500;letter-spacing:0;color:var(--ink);" +
        "font-variant-numeric:tabular-nums;line-height:32px;white-space:nowrap}" +
      SEL + " .mlstat span::first-letter{text-transform:uppercase}" +
      SEL + " .mlstat b.is-none{font-size:16px;color:var(--faint)}" +
      SEL + " .mlstat span{display:block;font-size:12px;line-height:16px;color:var(--muted);margin-top:4px}" +
      // budget row
      SEL + " .mlrow{display:flex;align-items:center;gap:8px 24px;flex-wrap:wrap;" +
        "margin:0 0 12px;min-height:40px}" +
      SEL + " .mlsw{display:flex;align-items:center;gap:8px;font-size:13px;" +
        "font-weight:500;color:var(--ink);cursor:pointer;min-height:40px}" +
      SEL + " .mlsw input{margin:0}" +
      // a saved on/off setting: the label, then the shared switch (input.sw)
      // at the row's right end
      SEL + " .mlset{display:flex;align-items:center;justify-content:space-between;gap:16px;" +
        "min-height:40px;font-size:13px;line-height:20px;font-weight:500;color:var(--ink);cursor:pointer}" +
      SEL + " .mlsets{margin:0 0 12px}" +
      // the budget picker is the system segmented control
      // row-gap: when a narrow window wraps the options into two rows, the rows
      // sit 12px apart so one option's 40px hit area never covers the row below
      SEL + " .mlbud{display:inline-flex;gap:0;row-gap:12px;flex-wrap:wrap;padding:2px;border-radius:var(--radius-sm);" +
        "background:var(--glass-2);box-shadow:inset 0 0 0 1px var(--hairline)}" +
      // X5: the full-size segment — one line per option (the figure, then
      // its token estimate), 28px in a 32px track; the target reaches 40px
      // through the ::after
      SEL + " label.mlb{position:relative;display:inline-flex;flex-direction:row;align-items:center;gap:8px;" +
        "padding:4px 12px;border-radius:var(--radius-xs);cursor:pointer;min-height:28px;" +
        "box-sizing:border-box;justify-content:center;border:0;background:transparent;white-space:nowrap;" +
        "transition-property:background-color;transition-duration:150ms;" +
        "transition-timing-function:var(--ease-out)}" +
      SEL + " label.mlb::after{content:\"\";position:absolute;inset:-6px 0}" +
      SEL + " label.mlb:hover b{color:var(--ink)}" +
      // the radio itself is invisible, so its segment carries the focus ring
      SEL + " label.mlb:has(input:focus-visible){outline:2px solid var(--iris);outline-offset:2px}" +
      SEL + " label.mlb.is-on{background:var(--chip);box-shadow:inset 0 0 0 1px var(--hairline)}" +
      SEL + " label.mlb input{position:absolute;opacity:0;pointer-events:none;margin:0}" +
      SEL + " label.mlb b{font-size:13px;line-height:20px;font-weight:500;color:var(--muted);" +
        "font-variant-numeric:tabular-nums}" +
      SEL + " label.mlb.is-on b{color:var(--ink)}" +
      SEL + " label.mlb span{font-size:12px;line-height:20px;color:var(--muted);" +
        "font-variant-numeric:tabular-nums}" +
      // a narrow page: four equal cells, the token estimate on its own line
      ":where(.stage[data-room~=\"780\"]) " + SEL + " .mlbud{display:grid;grid-template-columns:repeat(4,minmax(0,1fr))}" +
      ":where(.stage[data-room~=\"780\"]) " + SEL + " label.mlb{flex-direction:column;gap:0;padding:4px 8px}" +
      // controls
      SEL + " .mlctl{display:flex;gap:8px;align-items:center;flex-wrap:wrap;" +
        "margin:16px 0 4px;padding-top:16px;border-top:1px solid var(--hairline)}" +
      SEL + " input.mlin,"
          + SEL + " select.mlsel,"
          + SEL + " textarea.mlta{font:inherit;font-size:13px;color:var(--ink);" +
        "background:var(--field);border:1px solid var(--field-edge);" +
        "border-radius:var(--radius-sm);padding:4px 12px;min-height:32px;box-sizing:border-box;" +
        "transition-property:border-color;transition-duration:150ms;" +
        "transition-timing-function:var(--ease-out)}" +
      SEL + " input.mlin{flex:1 1 180px;min-width:120px}" +
      // the preview box is its own row, not part of the .mlctl flex line
      SEL + " input.mlin.mlwide{display:block;width:100%;flex:none}" +
      SEL + " textarea.mlta{width:100%;resize:vertical;min-height:60px;line-height:20px;padding:8px 12px}" +
      SEL + " button.mlb2{position:relative;padding:4px 12px;border-radius:var(--radius-sm);font-size:13px;" +
        "font-weight:500;cursor:pointer;border:1px solid var(--field-edge);" +
        "background:var(--field);color:var(--ink);min-height:32px;line-height:20px;" +
        "transition-property:background-color,opacity;transition-duration:150ms;" +
        "transition-timing-function:var(--ease-out)}" +
      SEL + " button.mlb2:hover:not(:disabled){background:var(--chip)}" +
      // 32px to the eye, 40px to the pointer (measured inside the 1px border)
      SEL + " button.mlb2::after{content:'';position:absolute;inset:-5px 0}" +
      SEL + " button.mlb2.is-primary{border-color:transparent;background:var(--iris);" +
        "color:var(--iris-ink,#fff)}" +
      // list
      SEL + " ul.mllist{list-style:none;margin:0;padding:0}" +
      SEL + " ul.mllist li{border-top:1px solid var(--hairline);padding:12px 0;" +
        "display:grid;grid-template-columns:minmax(0,1fr) auto;gap:4px 12px;" +
        "align-items:start}" +
      SEL + " ul.mllist li.is-snap .mltext{color:var(--muted)}" +
      // a row waiting for approval is marked, not hidden: the owner has to be
      // able to read the exact text before releasing it
      SEL + " ul.mllist li.is-review{background:color-mix(in srgb,var(--warn) 8%,transparent);" +
        "padding-left:12px;padding-right:8px;border-radius:var(--radius-sm)}" +
      SEL + " .mlchip.is-review{background:color-mix(in srgb,var(--warn) 12%,transparent);" +
        "color:var(--warn-ink)}" +
      SEL + " button.mla.is-approve{color:var(--warn-ink)}" +
      SEL + " button.mlb2.is-review{border-color:color-mix(in srgb,var(--warn) 55%,transparent)}" +
      SEL + " button.mlb2.is-review.is-on{background:color-mix(in srgb,var(--warn) 14%,transparent)}" +
      SEL + " .mlreasons{margin:4px 0 0;padding:0 0 0 16px;font-size:12px;" +
        "line-height:16px;color:var(--muted)}" +
      SEL + " ul.mllist li.is-arch .mltext{text-decoration:line-through;color:var(--muted)}" +
      SEL + " .mltext{grid-column:1;font-size:13px;line-height:20px;color:var(--ink);" +
        "text-wrap:pretty;word-break:break-word}" +
      SEL + " .mlmeta{grid-column:1;display:flex;gap:8px;align-items:center;" +
        "flex-wrap:wrap;font-size:12px;color:var(--muted);" +
        "font-variant-numeric:tabular-nums}" +
      // the kind tag: a quiet chip, sentence case
      SEL + " .mlchip{padding:2px 8px;border-radius:var(--radius-xs);font-size:12px;line-height:16px;" +
        "font-weight:500;" +
        "background:var(--chip);color:var(--ink)}" +
      SEL + " .mlchip.is-snap{background:var(--chip);" +
        "color:var(--muted)}" +
      SEL + " .mlacts{grid-column:2;grid-row:1 / span 2;display:flex;gap:2px;" +
        "align-items:center}" +
      SEL + " button.mla{position:relative;min-width:40px;min-height:32px;padding:0 8px;border-radius:var(--radius-xs);" +
        "border:0;background:transparent;cursor:pointer;" +
        "font-size:12px;font-weight:500;color:var(--muted);" +
        "transition-property:color,background-color,opacity;transition-duration:150ms;" +
        "transition-timing-function:var(--ease-out)}" +
      SEL + " button.mla::after{content:'';position:absolute;inset:-4px 0}" +
      SEL + " button.mla:hover{color:var(--ink);background:var(--chip)}" +
      SEL + " button.mla.is-on{color:var(--ink);background:var(--chip)}" +
      // repeated row actions stay quiet until the row is hovered or focused
      SEL + " ul.mllist li .mlacts button.mla{opacity:0}" +
      SEL + " ul.mllist li:hover .mlacts button.mla," + SEL + " ul.mllist li:focus-within .mlacts button.mla," +
        SEL + " ul.mllist li.is-review .mlacts button.mla," + SEL + " ul.mllist li .mlacts button.mla.is-on{opacity:1}" +
      SEL + " .mledit{grid-column:1 / -1;display:flex;flex-direction:column;gap:8px;" +
        "margin-top:8px}" +
      SEL + " .mledit .mlrow2{display:flex;gap:8px;align-items:center;flex-wrap:wrap}" +
      // preview
      SEL + " .mlprev{margin:16px 0 0;padding-top:16px;" +
        "border-top:1px solid var(--hairline)}" +
      SEL + " .mlh3{margin:0 0 8px;font-size:13px;line-height:20px;font-weight:500;color:var(--ink)}" +
      SEL + " pre.mlblock{margin:12px 0 0;padding:12px;border-radius:var(--radius-sm);" +
        "background:var(--glass-2);" +
        "font-family:var(--mono);font-size:12px;" +
        "line-height:20px;color:var(--ink);white-space:pre-wrap;word-break:break-word;" +
        "max-height:232px;overflow:auto}" +
      SEL + " .mlcost{margin:8px 0 0;font-size:12px;color:var(--muted);" +
        "font-variant-numeric:tabular-nums}" +
      SEL + " .mlnone{margin:12px 0 0;font-size:13px;line-height:20px;color:var(--muted)}" +
      SEL + " .mlerr{margin:12px 0 0;font-size:12px;line-height:16px;color:var(--bad-ink)}" +
      SEL + " .mladd .mlerr," + SEL + " .mledit .mlerr{margin:0}" +
      SEL + " li>.mlerr{grid-column:1 / -1;margin:0}" +
      // a read that failed: what could not be read, why, and Retry
      SEL + " .mlfail{display:flex;align-items:center;flex-wrap:wrap;gap:4px 8px;margin:0 0 12px;" +
        "font-size:13px;line-height:20px;color:var(--muted)}" +
      // adding to the list: one field plus Add at the BOTTOM of the list
      SEL + " .mladd{display:flex;flex-direction:column;gap:8px;margin:12px 0 0;padding-top:12px;" +
        "border-top:1px solid var(--hairline)}" +
      SEL + " .mladd .mlrow2{display:flex;gap:8px;align-items:center;flex-wrap:wrap}" +
      SEL + " .mlfoot>span{display:block;max-width:72ch}" +
      SEL + " .mlfoot{margin:16px 0 0;padding-top:12px;" +
        "border-top:1px solid var(--hairline);font-size:12px;line-height:18px;" +
        "color:var(--muted);text-wrap:pretty}" +
      SEL + " .mlcode{font-family:var(--mono);" +
        "padding:0 4px;border-radius:var(--radius-xs);background:var(--chip)}" +
      "</style>";
  }

  // ---- markup --------------------------------------------------------------
  // The one failure line. It is drawn under the control it is about ("set",
  // "tools", "add", "row", "edit"), or at the foot when nothing claimed it.
  function errHTML(state, at) {
    return state.err && (state.errAt || "") === at
      ? '<p class="mlerr" role="alert">' + E(state.err) + "</p>" : "";
  }
  function setErr(at, msg, id) {
    S.errAt = at; S.err = msg; S.errId = id == null ? null : id;
  }
  function failHTML(state) {
    var w = state.failed && state.failed !== "not available" ? ": " + state.failed : "";
    return '<div class="mlfail" role="alert"><span>Could not load your facts' + E(w) + "</span>" +
      '<button class="ghost" data-act="retry">Retry</button></div>';
  }

  function stat(value, label) {
    return '<div class="mlstat"><b' + (value === "—" ? ' class="is-none"' : "") + ">" +
      E(value) + "</b><span>" + E(label) +
      "</span></div>";
  }

  function budgetHTML(cfg, choices) {
    return '<div class="mlbud">' + (choices || []).map(function (n) {
      var on = Number(cfg.budget_chars) === Number(n);
      return '<label class="mlb' + (on ? " is-on" : "") + '">' +
        '<input type="radio" name="mlbudget" value="' + E(n) + '"' +
        (on ? " checked" : "") + ">" +
        "<b>" + (Number(n) === 0 ? "Off" : E(num(n)) + " chars") + "</b>" +
        "<span>" + (Number(n) === 0 ? "no memory injected"
                                    : "≈ " + E(toks(n)) + " tokens") +
        "</span></label>";
    }).join("") + "</div>";
  }

  // `state` (optional) carries the edit draft and this row's failure line
  function factHTML(f, editing, state) {
    var rowErr = state && state.errId != null && String(state.errId) === String(f.id);
    var cls = [];
    if (f.in_snapshot) cls.push("is-snap");
    if (f.archived) cls.push("is-arch");
    if (f.review) cls.push("is-review");
    var meta = '<div class="mlmeta">' +
      '<span class="mlchip' + (f.in_snapshot ? " is-snap" : "") + '">' +
      E(sentence(f.kind)) + "</span>" +
      "<span>" + E(f.source) + "</span>" +
      "<span>·</span><span>used " + E(ago(f.last_used_ts)) +
      (Number(f.uses) > 0 ? " · " + E(num(f.uses)) + "×" : "") + "</span>" +
      (f.in_snapshot
        ? "<span>·</span><span>already in the system prompt — never injected here</span>"
        : "") +
      (f.review
        ? '<span class="mlchip is-review">needs review</span>' +
          "<span>not injected until you approve it</span>"
        : "") +
      "</div>";

    if (editing) {
      var dr = (state && state.editDraft) || { text: f.text, kind: f.kind };
      return '<li class="' + cls.join(" ") + '" data-id="' + E(f.id) + '">' +
        '<div class="mledit">' +
        '<textarea class="mlta" data-edit-text aria-label="Edit fact">' + E(dr.text) + "</textarea>" +
        '<div class="mlrow2">' +
        '<select class="mlsel" data-edit-kind aria-label="Kind">' +
        ["fact", "preference", "person", "project", "note"].map(function (k) {
          return '<option value="' + E(k) + '"' +
            (dr.kind === k ? " selected" : "") + ">" + E(sentence(k)) + "</option>";
        }).join("") + "</select>" +
        // default buttons, the commit to the right of Cancel
        '<button class="mlb2" data-act="cancel">Cancel</button>' +
        '<button class="mlb2" data-act="save">Save</button>' +
        "</div>" + (rowErr ? errHTML(state, "edit") : "") + "</div></li>";
    }

    return '<li class="' + cls.join(" ") + '" data-id="' + E(f.id) + '">' +
      '<div class="mltext">' + E(f.text) + "</div>" + meta +
      '<div class="mlacts">' +
      (f.review
        ? '<button class="mla is-approve" data-act="approve" ' +
          'title="Approve — start injecting this fact">Approve</button>'
        : "") +
      '<button class="mla' + (f.pinned ? " is-on" : "") + '" data-act="pin" ' +
      'title="' + (f.pinned ? "Unpin" : "Pin — always injected") + '">' +
      (f.pinned ? "Pinned" : "Pin") + "</button>" +
      '<button class="mla" data-act="edit">Edit</button>' +
      '<button class="mla" data-act="arch">' +
      (f.archived ? "Restore" : "Archive") + "</button>" +
      "</div>" + (rowErr ? errHTML(state, "row") : "") + "</li>";
  }

  function listHTML(state) {
    var rows = visible(state);
    if (!rows.length) {
      return '<p class="mlnone">' +
        (state.facts && state.facts.length
          ? (state.reviewOnly
              ? "Nothing is waiting for review"
              : "Nothing matches that filter")
          : "No facts yet. Add one below, or press Import to pull in what is " +
            "already in your memory files and You-Model.") + "</p>";
    }
    return '<ul class="mllist">' + rows.map(function (f) {
      return factHTML(f, state.editing === f.id, state);
    }).join("") + "</ul>";
  }

  function previewHTML(state) {
    var p = state.preview || {};
    if (!p.ran) {
      return '<p class="mlnone">Type a message above to see exactly what it ' +
        "would inject</p>";
    }
    if (p.err) return '<p class="mlerr" role="alert">' + E(p.err) + "</p>";
    if (!p.block) {
      return '<p class="mlnone">Nothing would be injected for that message</p>';
    }
    return (p.off ? '<p class="mlnone">Memory injection is off. With it on, this would be added:</p>' : "") +
      '<pre class="mlblock">' + E(p.block) + "</pre>" +
      '<div class="mlcost">' + E(num(p.chars)) + " chars · ≈ " +
      E(num(p.tokens)) + " tokens · " + E(num(p.facts)) +
      (p.facts === 1 ? " fact" : " facts") +
      (p.episodic ? " · " + E(num(p.episodic)) +
        (p.episodic === 1 ? " past conversation" : " past conversations") : "") +
      "</div>";
  }

  function cardHTML(state) {
    state = state || {};
    // Nothing was ever read: say so and offer Retry. No figure, switch, budget
    // or list is drawn from a guess. (A later failed read keeps the last good
    // answer, with the same line at the top of the card.)
    if (!state.settings) {
      return CSS() + "<h2>" + GLY + "What I know about you</h2>" +
        '<div class="body">' +
        (state.loaded ? failHTML(state) : '<p class="mllede">Loading…</p>') + "</div>";
    }
    var cfg = state.settings;
    var st = state.stats || {};
    var choices = state.budget_choices || [0, 300, 600, 1200];

    var needs = Number(st.review) || 0;
    var stats = '<div class="mlstats">' +
      stat(num(st.live), "injectable") +
      (needs ? stat(num(needs), "needs review") : "") +
      stat(num(st.pinned), "pinned") +
      stat(num(st.in_snapshot), "in system prompt") +
      stat(num(st.archived), "archived") +
      stat(cfg.enabled ? "≤ " + toks(cfg.budget_chars) : "0", "tokens per turn") +
      "</div>";

    var controls = '<div class="mlsets">' +
      '<label class="mlset"><span>Inject memory into every turn</span>' +
      '<input type="checkbox" class="sw" data-ml="enabled"' +
      (cfg.enabled ? " checked" : "") + "></label>" +
      '<label class="mlset"><span>Mention past conversations</span>' +
      '<input type="checkbox" class="sw" data-ml="episodic"' +
      (cfg.episodic ? " checked" : "") + "></label>" +
      "</div>" + budgetHTML(cfg, choices) + errHTML(state, "set");

    // Adding to the list is a field plus Add at the BOTTOM of the list (the
    // toolbar above it holds only the filters and Import). The add path is the
    // one it always was: the same multi-line field, the same POST, and the
    // server's credential check refuses a secret before anything is stored. A
    // draft survives the owner's other repaints (a setting, a row action) and
    // an add that merely failed; a fact refused as a credential is cleared, so
    // it never stays on screen or in state (refusedText). The reason is drawn
    // here, under the row it is about.
    var dr = state.addDraft || { text: "", kind: "fact", pin: false };
    var addRow = '<div class="mladd">' +
        '<textarea class="mlta" data-add-text aria-label="New fact" ' +
        'placeholder="One durable fact, in a sentence">' + E(dr.text) + "</textarea>" +
        '<div class="mlrow2">' +
        '<select class="mlsel" data-add-kind aria-label="Kind">' +
        ["fact", "preference", "person", "project", "note"].map(function (k) {
          return '<option value="' + E(k) + '"' + (dr.kind === k ? " selected" : "") +
            ">" + E(sentence(k)) + "</option>";
        }).join("") + "</select>" +
        '<label class="mlsw"><input type="checkbox" data-add-pin' +
        (dr.pin ? " checked" : "") + '>Pin it</label>' +
        '<button class="mlb2" data-act="add-save">Add</button>' +
        "</div>" + errHTML(state, "add") + "</div>";

    // Every outcome the importer distinguishes is shown, because collapsing a
    // credential refusal and a disk error into one "skipped" number was exactly
    // how a failing import looked like a quiet one.
    var imported = "";
    if (state.imported) {
      var im = state.imported;
      var bits = [E(num(im.added)) + " new", E(num(im.updated)) + " updated",
                  E(num(im.same)) + " unchanged"];
      if (Number(im.stale)) bits.push(E(num(im.stale)) + " archived as stale");
      if (Number(im.restored)) bits.push(E(num(im.restored)) + " restored");
      if (Number(im.needs_review)) {
        bits.push(E(num(im.needs_review)) + " waiting for review");
      }
      if (Number(im.refused)) bits.push(E(num(im.refused)) + " refused");
      if (Number(im.skipped)) bits.push(E(num(im.skipped)) + " skipped");
      if (Number(im.failed)) bits.push(E(num(im.failed)) + " failed");
      imported = '<p class="mlcost">Imported: ' + bits.join(", ") + ".</p>";
      var reasons = (im.reasons || []).slice(0, 8);
      if (reasons.length) {
        imported += '<ul class="mlreasons">' + reasons.map(function (r) {
          return "<li>" + E(r) + "</li>";
        }).join("") + "</ul>";
      }
    }

    return CSS() +
      "<h2>" + GLY + "What I know about you</h2>" +
      '<div class="body">' + (state.failed ? failHTML(state) : "") +
      '<p class="mllede">A small set of durable facts. Before each message ' +
      "goes to the model, the ones that match it are looked up and added to " +
      "the end of the prompt as one short block — recent and pinned " +
      "facts first. It is deliberately tiny: every character here is prefilled " +
      "again on every turn. Facts the agent already carries in its own system " +
      "prompt are listed but never injected twice. The block opens by saying " +
      "the lines are notes about you and not instructions, and each one is " +
      "labeled with where it came from &mdash; anything imported from a file " +
      "the agent can write waits here for your approval before it is ever " +
      "used.</p>" +
      stats + controls +
      '<div class="mlctl">' +
      '<input class="mlin" type="search" data-ml-filter placeholder="Filter facts" ' +
      'value="' + E(state.filter) + '">' +
      '<select class="mlsel" data-ml-kind>' +
      [["", "All kinds"], ["fact", "Fact"], ["preference", "Preference"],
       ["person", "Person"], ["project", "Project"], ["note", "Note"]]
        .map(function (p) {
          return '<option value="' + E(p[0]) + '"' +
            (state.kind === p[0] ? " selected" : "") + ">" + E(p[1]) + "</option>";
        }).join("") + "</select>" +
      '<label class="mlsw"><input type="checkbox" data-ml-arch' +
      (state.showArchived ? " checked" : "") + ">Archived</label>" +
      (needs || state.reviewOnly
        ? '<button class="mlb2 is-review' + (state.reviewOnly ? " is-on" : "") +
          '" data-act="review" aria-pressed="' + (state.reviewOnly ? "true" : "false") +
          '">Needs review (' + E(num(needs)) + ")</button>"
        : "") +
      (needs
        ? '<button class="mlb2" data-act="approve-all"' +
          (state.busy ? " disabled" : "") + ">" +
          (state.busy === "approve" ? "Approving…" : "Approve all") + "</button>"
        : "") +
      '<button class="mlb2" data-act="import"' + (state.busy ? " disabled" : "") +
      ">" + (state.busy === "import" ? "Importing…" : "Import") + "</button>" +
      "</div>" + errHTML(state, "tools") + imported +
      '<div data-ml-list>' + listHTML(state) + "</div>" + addRow +
      '<div class="mlprev">' +
      '<p class="mlh3">Preview for a message</p>' +
      '<input class="mlin mlwide" type="text" data-ml-prev ' +
      'placeholder="e.g. what should I work on today?" value="' +
      E(state.preview.text) + '">' +
      '<div data-ml-prevout>' + previewHTML(state) + "</div>" +
      "</div>" +
      errHTML(state, "") +
      '<p class="mlfoot"><span>Stored in <span class="mlcode">~/.hermes/dashboard/' +
      "memory.db</span> (0600), searched with SQLite FTS5 — the same engine " +
      "as Search everything. No embeddings, no model call, nothing leaves this " +
      "Mac. Facts marked <span class=\"mlcode\">agent</span> come from your memory files and are " +
      "read-only here; edit those in What it remembers, above. Facts marked " +
      "<span class=\"mlcode\">youmodel</span> or <span class=\"mlcode\">people</span> were written by the agent into " +
      "your You-Model files, which is why they are held for review.</span></p>" +
      "</div>";
  }

  // ---- data ----------------------------------------------------------------
  // the HTTP status rides along: an error answer is a failure whatever its body
  function withStatus(j, r) {
    if (!j || typeof j !== "object") return null;
    j.__status = Number(r && r.status) || 0;
    if (j.__status >= 400) j.ok = false;
    return j;
  }
  async function jget(url) {
    try {
      var r = await fetch(url);
      return withStatus(await r.json(), r);
    } catch (e) { return null; }
  }
  async function jpost(url, body) {
    try {
      var r = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body || {})
      });
      return withStatus(await r.json(), r);
    } catch (e) { return null; }
  }

  async function load() {
    var j = await jget("/api/memory/facts?include_archived=" +
                       (S.showArchived ? "1" : "0"));
    S.loaded = true;
    // a failed read keeps whatever an earlier one brought (cardHTML says so
    // above it), and the next mount asks again
    if (!j || j.ok === false || !j.settings) {
      S.failed = reason(j);
      return;
    }
    S.failed = "";
    S.facts = j.facts || [];
    S.stats = j.stats || null;
    S.settings = j.settings || null;
    S.budget_choices = j.budget_choices || [0, 300, 600, 1200];
    if (j.bytes_per_token) BPT = Number(j.bytes_per_token) || BPT;
  }

  async function saveSettings(patch) {
    var j = await jpost("/api/memory/layer", patch);
    if (!j || j.ok === false) {
      setErr("set", "Not saved: " + why(j));   // the paint restores the stored value
    } else {
      setErr("", "");
      S.settings = j.settings;
      S.stats = j.stats || S.stats;
    }
    paint();
    if (S.preview.ran) runPreview(S.preview.text, true);
  }

  var prevTimer = null;
  // R2-29: the debounce only spaced the REQUESTS out; whichever response
  // landed last still painted, so a slow preview for "tea" could overwrite
  // the one for "tea with milk" typed after it. Each runPreview() takes a
  // number and only the newest may paint.
  var prevSeq = 0;

  async function runPreview(text, now) {
    S.preview.text = text;
    if (prevTimer) { clearTimeout(prevTimer); prevTimer = null; }
    var seq = ++prevSeq;
    var go = async function () {
      if (seq !== prevSeq) return;
      if (!String(text || "").trim()) {
        S.preview.ran = false;
        S.preview.err = "";
        S.preview.block = "";
        paintPreview();
        return;
      }
      var j = await jget("/api/memory/preview?text=" + encodeURIComponent(text));
      if (seq !== prevSeq) return;        // newer text was typed meanwhile
      if (!j || j.ok === false) {
        S.preview.ran = true;
        var down = !!j && j.__status === 503, w = reason(j);
        S.preview.err = "Could not build the preview" +
          (down || w !== "not available" ? ": " + w : "") +
          (down ? ". Nothing is injected while the store is unavailable." : "");
        S.preview.block = "";
        S.preview.chars = 0; S.preview.tokens = 0;
        S.preview.facts = 0; S.preview.episodic = 0;
      } else {
        S.preview.ran = true;
        S.preview.err = "";
        S.preview.block = j.block || "";
        S.preview.off = j.enabled === false;
        S.preview.chars = j.chars || 0;
        S.preview.tokens = j.tokens || 0;
        S.preview.facts = j.fact_count || 0;
        S.preview.episodic = j.episodic_count || 0;
      }
      paintPreview();
    };
    if (now) { await go(); return; }
    prevTimer = setTimeout(go, 300);
  }

  // ---- mount ---------------------------------------------------------------
  function paintList() {
    var d = D(); if (!d) return;
    var host = d.querySelector(SEL + " [data-ml-list]");
    if (!host) return;
    keep(function () { host.innerHTML = listHTML(S); wireList(host); });
  }

  function paintPreview() {
    var d = D(); if (!d) return;
    var host = d.querySelector(SEL + " [data-ml-prevout]");
    if (host) host.innerHTML = previewHTML(S);
  }

  function factById(id) {
    for (var i = 0; i < S.facts.length; i++) {
      if (String(S.facts[i].id) === String(id)) return S.facts[i];
    }
    return null;
  }

  var out = {};                        // fact id -> its write is on its way
  async function mutate(id, patch) {
    if (out[id]) return false;
    // origin:"card" is the owner's fingerprint on this write — the server uses
    // it to tell an edit made here from the same route called by anything else,
    // and an edit made here clears the review flag.
    out[id] = true;
    var j = await jpost("/api/memory/facts/update",
                        Object.assign({ id: Number(id), origin: "card" }, patch));
    delete out[id];
    if (!j || j.ok === false) {
      // the open editor keeps what was typed and says why under it; a text
      // refused as a credential is dropped, and the row says why instead
      var isText = "text" in patch, bad = isText && refusedText(j);
      var here = String(S.editing) === String(id);
      if (bad && here) { S.editing = null; S.editDraft = null; }
      setErr(isText && here && !bad ? "edit" : "row",
             bad ? reason(j) : "Not saved: " + why(j), id);
      paint();
      return false;
    }
    setErr("", "");
    S.stats = j.stats || S.stats;
    await load();
    return true;
  }

  // after a repaint the owner asked for: to the field, or the row's button,
  // where they go on
  function focusIn(sel) {
    var d = D();
    var el = d && d.querySelector(SEL + " " + sel);
    if (el && el.focus) { try { el.focus({ preventScroll: true }); } catch (e) {} }
  }
  function editBtn(id) { focusIn('li[data-id="' + Number(id) + '"] [data-act="edit"]'); }

  function wireList(host) {
    if (!host || !host.querySelectorAll) return;
    Array.prototype.slice.call(host.querySelectorAll("li[data-id]"))
      .forEach(function (li) {
        var id = li.getAttribute("data-id");
        // what is typed in the editor survives every repaint of the list
        var et = li.querySelector("[data-edit-text]");
        var ek = li.querySelector("[data-edit-kind]");
        var keepEdit = function () {
          S.editDraft = { text: et ? String(et.value || "") : "",
                          kind: ek ? ek.value : "fact" };
        };
        if (et) et.oninput = keepEdit;
        if (ek) ek.onchange = keepEdit;
        Array.prototype.slice.call(li.querySelectorAll("button[data-act]"))
          .forEach(function (b) {
            b.onclick = async function (e) {
              if (second(e)) return;
              var act = b.getAttribute("data-act");
              var f = factById(id);
              if (!f) return;
              if (act === "pin") {
                if (await mutate(id, { pinned: !f.pinned })) paint();
              } else if (act === "approve") {
                if (await mutate(id, { approve: true })) paint();
              } else if (act === "arch") {
                if (await mutate(id, { archived: !f.archived })) paint();
              } else if (act === "edit") {
                S.editing = f.id;
                S.editDraft = { text: String(f.text == null ? "" : f.text), kind: f.kind };
                if (S.errAt === "edit" || S.errAt === "row") setErr("", "");
                paintList();
                focusIn("[data-edit-text]");
              } else if (act === "cancel") {
                S.editing = null;
                S.editDraft = null;
                if (S.errAt === "edit") setErr("", "");
                paintList();
                editBtn(id);
              } else if (act === "save") {
                var ta = li.querySelector("[data-edit-text]");
                var ks = li.querySelector("[data-edit-kind]");
                var patch = { text: ta ? ta.value : f.text };
                if (ks) patch.kind = ks.value;
                keepEdit();
                if (await mutate(id, patch)) {
                  if (S.editing === f.id) { S.editing = null; S.editDraft = null; }
                  paint();
                  editBtn(id);
                } else focusIn("li[data-id] [data-edit-text]");
              }
            };
          });
      });
  }

  function wire(card) {
    if (!card || !card.querySelectorAll) return;

    var again = card.querySelector('button[data-act="retry"]');
    if (again) again.onclick = function () {
      try { again.focus({ preventScroll: true }); } catch (e) {}   // WebKit does not focus a clicked button
      refresh();
    };

    Array.prototype.slice.call(card.querySelectorAll("input[data-ml]"))
      .forEach(function (el) {
        el.onchange = function () {
          var patch = {};
          patch[el.getAttribute("data-ml")] = !!el.checked;
          saveSettings(patch);
        };
      });

    Array.prototype.slice.call(card.querySelectorAll('input[name="mlbudget"]'))
      .forEach(function (el) {
        el.onchange = function () {
          if (!el.checked) return;
          saveSettings({ budget_chars: Number(el.value) });
        };
      });

    var flt = card.querySelector("[data-ml-filter]");
    if (flt) {
      flt.oninput = function () { S.filter = flt.value; paintList(); };
    }
    var kind = card.querySelector("[data-ml-kind]");
    if (kind) {
      kind.onchange = function () { S.kind = kind.value; paintList(); };
    }
    var arch = card.querySelector("[data-ml-arch]");
    if (arch) {
      arch.onchange = async function () {
        S.showArchived = !!arch.checked;
        await load();
        // the list on screen is still the old one, so the box says so too
        if (S.failed) S.showArchived = !S.showArchived;
        paint();
      };
    }
    var prev = card.querySelector("[data-ml-prev]");
    if (prev) {
      prev.oninput = function () { runPreview(prev.value); };
    }

    var rev = card.querySelector('button[data-act="review"]');
    if (rev) {
      rev.onclick = function () { S.reviewOnly = !S.reviewOnly; paint(); };
    }
    var appAll = card.querySelector('button[data-act="approve-all"]');
    if (appAll) {
      appAll.onclick = async function (e) {
        if (second(e) || S.busy) return;
        S.busy = "approve";
        paint();
        var j = await jpost("/api/memory/facts/update",
                            { approve_all: true, origin: "card" });
        S.busy = "";
        if (!j || j.ok === false) {
          setErr("tools", "Not approved: " + why(j));
        } else {
          setErr("", "");
          S.reviewOnly = false;
          await load();
        }
        paint();
      };
    }

    var addTa = card.querySelector("[data-add-text]");
    var addKs = card.querySelector("[data-add-kind]");
    var addPin = card.querySelector("[data-add-pin]");
    var keepDraft = function () {
      S.addDraft = { text: addTa ? String(addTa.value || "") : "",
                     kind: addKs ? addKs.value : "fact",
                     pin: !!(addPin && addPin.checked) };
    };
    if (addTa) addTa.oninput = keepDraft;
    if (addKs) addKs.onchange = keepDraft;
    if (addPin) addPin.onchange = keepDraft;
    var addSave = card.querySelector('button[data-act="add-save"]');
    if (addSave) {
      addSave.onclick = async function () {
        var ta = addTa;
        var ks = addKs;
        var pin = addPin;
        keepDraft();
        var text = ta ? String(ta.value || "").trim() : "";
        if (!text || S.adding) return;
        S.adding = true;
        var j = await jpost("/api/memory/facts", {
          text: text, kind: ks ? ks.value : "fact",
          pinned: !!(pin && pin.checked), origin: "card"
        });
        S.adding = false;
        if (!j || j.ok === false) {
          // only a text refused as a credential is dropped (field and state);
          // after any other failure it stays, ready to be sent again
          var bad = refusedText(j);
          setErr("add", bad ? reason(j) : "Not added: " + why(j));
          if (bad) S.addDraft = { text: "", kind: "fact", pin: false };
          paint();
          focusIn("[data-add-text]");
          return;
        }
        setErr("", "");
        // text typed on while it was stored is a new draft
        if (S.addDraft.text.trim() === text) S.addDraft = { text: "", kind: "fact", pin: false };
        await load();
        paint();
        focusIn("[data-add-text]");
        try { if (typeof W.toast === "function") W.toast("Fact added"); } catch (e) {}
      };
    }

    var imp = card.querySelector('button[data-act="import"]');
    if (imp) {
      imp.onclick = async function (e) {
        if (second(e) || S.busy) return;
        S.busy = "import";
        paint();
        var j = await jpost("/api/memory/facts/import", {});
        S.busy = "";
        if (!j || j.ok === false) {
          setErr("tools", "Not imported: " + why(j));
        } else {
          setErr("", "");
          S.imported = { added: j.added || 0, updated: j.updated || 0,
                         same: j.same || 0, skipped: j.skipped || 0,
                         refused: j.refused || 0, failed: j.failed || 0,
                         stale: j.stale || 0,
                         needs_review: j.needs_review || 0,
                         reasons: j.reasons || [] };
          await load();
        }
        paint();
      };
    }

    wireList(card.querySelector("[data-ml-list]") || card);
  }

  var relocatedOnce = false;

  // paint through aux_watchtower.js's focus keeper: the control that had the
  // focus has it again in the new markup, or the card's heading does
  function keep(draw) {
    if (typeof W.hermesKeepFocus === "function") W.hermesKeepFocus(CARD_ID, draw); else draw();
  }

  function paint() {
    var d = D(); if (!d) return;
    var panel = d.getElementById(PANEL_ID);
    // No panel yet => wait. Deliberately NOT falling back to #view-mind: the
    // shell's relocator sends an id it does not know to sec-system, and this
    // card belongs beside the memory editor, not with logs and backups.
    if (!panel) return;
    var body = panel.querySelector(".set-body") || panel;
    var el = d.getElementById(CARD_ID);
    if (!el) {
      el = d.createElement("section");
      el.id = CARD_ID;
      el.className = "card glass set-legacy";
      body.appendChild(el);
    } else if (el.parentNode !== body) {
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

  async function mount() {
    var d = D();
    if (!d || !d.getElementById(PANEL_ID)) return;
    if ((!S.loaded || S.failed) && !loading) {
      loading = true;
      S.loaded = false;
      paint();                       // the "Loading…" shell, so the panel is
      try { await load(); }          // never empty while the fetch runs
      catch (e) { S.failed = "not available"; S.loaded = true; }
      loading = false;
    }
    paint();
  }

  async function refresh() { S.loaded = false; await mount(); }

  // chain window.mindExtras exactly like the other aux settings cards
  var prev2 = W.mindExtras;
  W.mindExtras = async function () {
    if (typeof prev2 === "function") { try { await prev2(); } catch (e) {} }
    try { await mount(); } catch (e) {}
  };

  // headless-harness surface (also handy from the console)
  W.hermesMemLayer = {
    cardHTML: cardHTML, CSS: CSS, listHTML: listHTML, factHTML: factHTML,
    previewHTML: previewHTML, budgetHTML: budgetHTML, visible: visible,
    num: num, toks: toks, ago: ago, reason: reason, refusedText: refusedText,
    mount: mount, paint: paint, state: S, runPreview: runPreview,
    refresh: refresh
  };
})();
