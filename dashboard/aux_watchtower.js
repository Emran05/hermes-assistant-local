// aux_watchtower.js — Watchtower management card + hub signal lane (P2.1).
//
// Auto-served at /aux_watchtower.js.  Loaded AFTER /expand.js and the other aux
// JS so it can wrap the existing Mind-extras entry point (window.mindExtras)
// instead of editing index.html.  Renders one card (#mind-extra-watchtower)
// into #view-mind: rule CRUD, a test-rule live preview, per-rule precision
// meters, useful/noise reactions, mute, and quiet-hours/cap/brief controls.
//
// Reuses global helpers from index.html: esc(), animate() (Motion One),
// revealStagger(), REDUCE — all typeof-guarded so a headless render harness
// never throws.  Zero emoji, bespoke SVG only, 12-hour time (CLAUDE.md laws).

(function () {
  "use strict";

  // ---- self-hook: chain onto the existing Mind-extras entry point ----------
  var prev = window.mindExtras;
  window.mindExtras = async function () {
    if (typeof prev === "function") { try { await prev(); } catch (e) {} }
    try { await watchtowerPanel(); } catch (e) {}
  };

  // ---- tiny helpers --------------------------------------------------------
  function E(s) { return (typeof esc === "function") ? esc(s) : String(s == null ? "" : s); }
  function doc() { return (typeof document !== "undefined") ? document : null; }
  function RM() {
    if (typeof REDUCE !== "undefined") return !!REDUCE;
    try { return !!(window.matchMedia && matchMedia("(prefers-reduced-motion:reduce)").matches); }
    catch (e) { return false; }
  }
  function each(list, cb) {
    if (!list) return;
    try { Array.prototype.slice.call(list).forEach(cb); } catch (e) {}
  }
  function num(v, d) { var n = Number(v); return isFinite(n) ? n : (d == null ? 0 : d); }

  // ---- focus across a repaint (shared: the other Settings cards look it up as
  // window.hermesKeepFocus and just draw when it is not there) ---------------
  // A repaint throws away every control of a card, the focused one included,
  // and the keyboard would fall back to the page body. keepFocus(id, draw) runs
  // draw() and gives the focus to the same control in the new markup. While
  // that control is missing or disabled (a save in flight, the loading shell)
  // the card's heading holds it and the next repaint hands it back. Nothing is
  // touched when the focus was outside #id, and nothing scrolls.
  var held = {};                       // id -> {at: heading, path}
  var ROW_KEYS = ["data-id", "data-i", "data-p", "data-file"];
  function attrSel(n, v) { return "[" + n + '="' + String(v).replace(/["\\]/g, "\\$&") + '"]'; }
  function focusPath(root, el) {
    var sel = "", at = el.attributes || [], i, k, up;
    for (i = 0; i < at.length; i++) {
      k = at[i].name;
      if (k === "id" || k === "name" || k.indexOf("data-") === 0 || (k === "value" && el.type === "radio"))
        sel += attrSel(k, at[i].value);
    }
    var row = "";
    for (up = el.parentNode; up && up !== root && !row; up = up.parentNode)
      for (i = 0; i < ROW_KEYS.length; i++)
        if (up.getAttribute && up.getAttribute(ROW_KEYS[i]) != null)
          row += attrSel(ROW_KEYS[i], up.getAttribute(ROW_KEYS[i]));
    var tag = String(el.tagName).toLowerCase();
    if (!sel && !row && tag !== "h2" && tag !== "summary") return "";
    return (row ? row + " " : "") + tag + sel;
  }
  function focusTo(el) {
    if (!el || el.disabled) return false;
    try { el.focus({ preventScroll: true }); } catch (e) {}
    return doc().activeElement === el;
  }
  function headOf(root) {
    var card = root && root.closest ? root.closest(".card") : null;
    var h = (card || root) && (card || root).querySelector("h2");
    if (h) h.setAttribute("tabindex", "-1");
    return h;
  }
  function keepFocus(id, draw) {
    var d = doc(), root = d && d.getElementById(id), a = d && d.activeElement, h = held[id];
    var path = null, caret = null;
    delete held[id];
    if (h && a === h.at) path = h.path;
    else if (root && root.contains && a && a !== root && root.contains(a)) {
      path = focusPath(root, a);
      try { if (a.selectionStart != null) caret = [a.selectionStart, a.selectionEnd]; } catch (e) {}
    }
    draw();
    root = d && d.getElementById(id);
    if (path == null || !root) return;
    if (!h && d.activeElement === a && root.contains(a)) return;      // it was not redrawn
    var to = null;
    try { to = path ? root.querySelector(path) : null; } catch (e) {}
    if (focusTo(to)) {
      if (caret) { try { to.setSelectionRange(caret[0], caret[1]); } catch (e) {} }
      return;
    }
    var hd = headOf(root);
    if (focusTo(hd)) held[id] = { at: hd, path: path };
  }
  window.hermesKeepFocus = keepFocus;

  // absolute 12-hour clock, e.g. "3:42 PM"
  function t12(ts) {
    var n = Number(ts);
    if (!isFinite(n) || n <= 0) return "";
    var d = new Date(n * 1000), h = d.getHours(), m = d.getMinutes();
    var ap = h >= 12 ? "PM" : "AM";
    h = h % 12; if (h === 0) h = 12;
    return h + ":" + (m < 10 ? "0" + m : m) + " " + ap;
  }
  // the clock alone for today, else "Dec 21, 4:10 PM" (the year when it is not
  // this one): a fire can be days old
  function when12(ts) {
    var t = t12(ts); if (!t) return "";
    var d = new Date(Number(ts) * 1000), n = new Date();
    if (d.toDateString() === n.toDateString()) return t;
    var o = { month: "short", day: "numeric" };
    if (d.getFullYear() !== n.getFullYear()) o.year = "numeric";
    return d.toLocaleDateString("en-US", o) + ", " + t;
  }
  function pct(v) {
    var n = Number(v);
    if (!isFinite(n)) return "?";
    return (n >= 0 ? "+" : "") + n.toFixed(1) + "%";
  }

  var TYPE_META = {
    ticker_move:   { label: "Stock move", cat: "markets" },
    index_move:    { label: "Index move", cat: "markets" },
    crypto_move:   { label: "Crypto move", cat: "markets" },
    system_metric: { label: "System metric", cat: "system" },
    rss_keyword:   { label: "News keyword", cat: "news" },
    email_important: { label: "Important email", cat: "comms" },
    calendar_gap:  { label: "Calendar gap", cat: "life" },
    agent_run_done: { label: "Agent run done", cat: "agent" },
  };
  function typeGlyph(cat) {
    // icons take the text role (the row's --muted), never a colour of their own
    var c = "currentColor";
    if (cat === "markets")
      return svg('<path d="M3 16l5-5 4 4 8-9" fill="none" stroke="' + c +
        '" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/>' +
        '<path d="M17 6h4v4" fill="none" stroke="' + c +
        '" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/>');
    if (cat === "system")
      return svg('<rect x="7" y="7" width="10" height="10" rx="2" fill="none" stroke="' + c +
        '" stroke-width="1.5"/><path d="M10 3v3M14 3v3M10 18v3M14 18v3M3 10h3M3 14h3M18 10h3M18 14h3" ' +
        'stroke="' + c + '" stroke-width="1.5" stroke-linecap="round"/>');
    if (cat === "news")
      return svg('<rect x="4" y="4" width="16" height="16" rx="2" fill="none" stroke="' + c +
        '" stroke-width="1.5"/><path d="M7 9h10M7 12h10M7 15h6" stroke="' + c +
        '" stroke-width="1.5" stroke-linecap="round"/>');
    return svg('<circle cx="12" cy="12" r="8" fill="none" stroke="' + c + '" stroke-width="1.5"/>' +
      '<path d="M12 8v4l3 2" fill="none" stroke="' + c + '" stroke-width="1.5" stroke-linecap="round"/>');
  }
  function svg(inner) {
    return '<svg class="wt-glyph" viewBox="0 0 24 24" width="16" height="16" aria-hidden="true">' +
      inner + "</svg>";
  }
  var EYE_SVG = '<svg class="ic wt-eye" viewBox="0 0 24 24" aria-hidden="true">' +
    '<path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7-10-7-10-7z" fill="none" ' +
    'stroke="currentColor" stroke-width="1.5"/>' +
    '<circle cx="12" cy="12" r="3.2" fill="none" ' +
    'stroke="currentColor" stroke-width="1.5"/></svg>';

  // Which entries are longer than their six lines is measured, not guessed from
  // the text (a link's address is not shown): now, and again whenever the
  // card's width changes (a card in a closed panel has none yet). The heading
  // is watched because nothing done here can change its size.
  var FOLD = 108, fitRO = null;        // six lines of 18px
  function fitLong(card) {
    function fit() {
      var list = Array.prototype.slice.call(card.querySelectorAll(".wt-fb"));
      var high = list.map(function (b) { return b.querySelector(".wt-fx").scrollHeight; });
      list.forEach(function (b, i) { if (high[i]) b.classList.toggle("is-long", high[i] > FOLD + 1); });
    }
    fit();
    if (fitRO) fitRO.disconnect();
    fitRO = null;
    if (typeof ResizeObserver !== "function") return;
    fitRO = new ResizeObserver(fit);
    fitRO.observe(card.querySelector("h2"));
  }

  // ---- one-time CSS --------------------------------------------------------
  function injectCss() {
    var d = doc(); if (!d || d.getElementById("watchtower-css")) return;
    var s = d.createElement("style");
    s.id = "watchtower-css";
    s.textContent = [
      "#mind-extra-watchtower .wt-eye{color:var(--muted)}",
      // one column of full-width rows: a name (and a muted hint) on the
      // left, then any time field, then the switch at the row's right end, so
      // every switch in the card shares one right-aligned column. No boxes.
      ".wt-controls{display:flex;flex-direction:column;margin:0}",
      ".wt-master{margin-bottom:16px;padding-bottom:8px;border-bottom:1px solid var(--hairline)}",
      // the two master switches lead by size, not weight
      ".wt-master .wt-ctl-t label{font-size:14px}",
      // one row height for every control row (a label and a hint line fit in it)
      ".wt-ctl{display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:0 16px;min-height:48px;",
      "padding:4px 0;border-bottom:1px solid var(--hairline);box-sizing:border-box}",
      ".wt-master .wt-ctl{padding:8px 0}",
      ".wt-master .wt-ctl:last-child{border-bottom:none}",
      // X11: a master that is off leaves its rows stored but inactive. The
      // row reads in the quiet text roles and its switch takes the off track
      // with the knob left where the stored value puts it, so the panel no
      // longer spends the accent on switches that send nothing. Keyboard and
      // the stored value are untouched; the shared switch rule stays in
      // index.html (this only scopes to the dependent rows).
      ".wt-mnote{color:var(--muted)}",
      ".wt-mnote[hidden]{display:none}",
      ".wt-dep.wt-idle label,.wt-dep.wt-idle .wt-lbl{color:var(--muted)}",
      ".wt-dep.wt-idle .wt-ctl-h,.wt-dep.wt-idle .wt-sub,.wt-dep.wt-idle .wt-mtxt{color:var(--faint)}",
      ".wt-dep.wt-idle .wt-inp{color:var(--muted)}",   // a stored time stays readable (4.5:1) while idle
      ".wt-dep.wt-idle .wt-tog.on{background:color-mix(in srgb,var(--ink) 20%,transparent)}",
      ".wt-dep.wt-idle .wt-tog.on .wt-knob{background:color-mix(in srgb,var(--ink) 72%,var(--glass))}",
      ":root[data-theme=\"light\"] .wt-dep.wt-idle .wt-tog.on .wt-knob{background:#fff}",
      "@media (prefers-color-scheme:light){:root:not([data-theme=\"dark\"]) .wt-dep.wt-idle .wt-tog.on .wt-knob{background:#fff}}",
      ".wt-ctl-t{flex:1 1 0;min-width:0;display:flex;flex-direction:column;gap:0}",
      ".wt-ctl label{display:block;font-size:13px;line-height:20px;font-weight:500;color:var(--ink);margin:0}",
      ".wt-ctl-h{font-size:12px;line-height:16px;color:var(--muted)}",
      ".wt-ctl .wt-row2{display:flex;align-items:center;justify-content:flex-end;gap:8px;flex:0 0 auto}",
      // fields and switches each keep one right-aligned column: a row with no
      // switch holds the switch's slot (38px + the 8px gap) empty
      ".wt-ctl .wt-row2.wt-nosw{padding-right:46px}",
      // the card's one re-run (Preview brief) sits at the head's right as a
      // quiet ghost button; 24px tall with a 40px target so the head stays 44px
      "#mind-extra-watchtower>h2 .wt-headbtn{position:relative;min-height:24px;height:24px;padding:2px 8px;margin:-2px -8px -2px 0;",
      "border:0;background:transparent;color:var(--muted);font-size:13px;line-height:20px;font-weight:500}",
      "#mind-extra-watchtower>h2 .wt-headbtn::after{content:\"\";position:absolute;inset:-8px 0}",
      "#mind-extra-watchtower>h2 .wt-headbtn:hover:not(:disabled){background:var(--chip);color:var(--ink)}",
      ".wt-inp,.wt-sel{background:var(--field);border:1px solid var(--field-edge);border-radius:var(--radius-sm);",
      "color:var(--ink);font-size:13px;line-height:20px;padding:4px 8px;min-height:32px;box-sizing:border-box;",
      "min-width:0;width:100%;font-family:inherit}",
      ".wt-inp.wt-time{width:120px;font-variant-numeric:tabular-nums}",
      ".wt-inp.wt-nn{width:72px;font-variant-numeric:tabular-nums;text-align:right}",
      ".wt-inp.wt-nn::-webkit-inner-spin-button{margin-left:4px}",   // WebKit draws it against the digits
      ".wt-band{font-size:13px;line-height:20px;font-weight:500;color:var(--ink);",
      "margin:24px 0 8px;display:flex;align-items:center;gap:8px}",
      ".wt-band .wt-brule{display:none}",
      ".wt-row{display:flex;align-items:center;flex-wrap:wrap;gap:0 12px;min-height:48px;padding:4px 0;box-sizing:border-box;border-bottom:1px solid var(--hairline)}",
      ".wt-row:last-child{border-bottom:none}",
      ".wt-gl{flex:0 0 auto;width:16px;height:16px;display:flex;align-items:center;",
      "justify-content:center;color:var(--muted)}",
      ".wt-main{flex:1;min-width:0}",
      ".wt-lbl{font-size:13px;line-height:20px;font-weight:500;color:var(--ink);overflow:hidden;text-overflow:ellipsis;white-space:nowrap}",
      ".wt-sub{font-size:12px;line-height:16px;color:var(--muted);font-variant-numeric:tabular-nums}",
      ".wt-meter{flex:0 0 auto;width:84px}",
      ".wt-meter .wt-mtrack{height:4px;border-radius:2px;background:var(--hairline);overflow:hidden}",
      // the fill scales from the left (transform, never a width); the track's
      // radius + overflow:hidden shape both ends
      ".wt-meter .wt-mfill{height:100%;background:var(--muted);transform-origin:left center;transform:scaleX(var(--p,0))}",
      ".wt-meter .wt-mtxt{font-size:12px;line-height:16px;color:var(--muted);margin-top:4px;text-align:right;font-variant-numeric:tabular-nums}",
      // .wt-tog is now the SAME switch as aux_prefs' .pf-tog — the canonical
      // rule (38x22, 18px knob, on = --iris, knob = --iris-ink, 150ms on
      // background-color/transform only) lives in index.html. This module used
      // to paint it green on a 16px knob at 180ms; re-declaring anything here
      // would win on source order and re-fork the two implementations.

      ".wt-icobtn{position:relative;flex:0 0 auto;width:32px;height:32px;min-height:32px;border-radius:var(--radius-sm);border:0;",
      "background:transparent;color:var(--muted);cursor:pointer;display:inline-flex;align-items:center;",
      "justify-content:center;padding:0;transition-property:background-color,color;transition-duration:150ms;",
      "transition-timing-function:var(--ease-out)}",
      ".wt-icobtn::after{content:\"\";position:absolute;inset:-4px}",
      ".wt-icobtn:hover{color:var(--ink);background:var(--chip)}",
      ".wt-icobtn.wt-danger:hover{color:var(--bad-ink);background:var(--chip)}",
      // the composer: fields on the card itself, no box around them
      ".wt-add{margin-top:0}",
      ".wt-add .wt-fields{display:flex;flex-wrap:wrap;gap:12px;margin:12px 0}",
      ".wt-add .wt-fld{display:flex;flex-direction:column;gap:4px}",
      ".wt-add .wt-fld label{font-size:12px;line-height:16px;font-weight:400;color:var(--muted)}",
      ".wt-add .wt-actions{display:flex;gap:8px;align-items:center;margin-top:4px}",
      ".wt-btn{position:relative;font-family:inherit;font-size:13px;line-height:20px;font-weight:500;padding:4px 12px;min-height:32px;border-radius:var(--radius-sm);cursor:pointer;",
      "border:1px solid var(--field-edge);background:var(--field);color:var(--ink);",
      "transition-property:background-color;transition-duration:150ms;transition-timing-function:var(--ease-out)}",
      ".wt-btn:hover:not(:disabled){background:var(--chip)}",
      // 32px to the eye, 40px to the pointer (measured inside the 1px border)
      ".wt-add .wt-btn::after{content:\"\";position:absolute;inset:-5px 0}",
      // "Add watch" is a DEFAULT button (homogeneity pass: no soft-tinted
      // primaries). It keeps its .primary class, so this rule overrides
      // index.html's solid button.primary: the --field fill with the page ink
      // (never --iris-ink, which is only for a SOLID accent fill — V41)
      ".wt-btn.primary{background:var(--field);border-color:var(--field-edge);color:var(--ink);font-weight:500}",
      ".wt-btn.primary:hover:not(:disabled){background:var(--chip);border-color:var(--field-edge);color:var(--ink);filter:none}",
      ".wt-preview{margin-top:12px;font-size:12px;line-height:18px;border-radius:var(--radius-sm);padding:12px;",
      "background:var(--glass-2);white-space:pre-wrap;color:var(--muted)}",
      // the brief preview answers a button in the card head, so it is drawn
      // first in the body, right under the head; a Test now result is drawn
      // under the composer's buttons (placePreview moves the one node)
      ".wt-preview.wt-pv-top{margin:0 0 16px}",
      ".wt-preview b{color:var(--ink)}",
      ".wt-preview .wt-yes{color:var(--ok-ink)}.wt-preview .wt-no{color:var(--muted)}",
      // Recent fires is a logbook: the date at the card's text edge (mono, in a
      // track as wide as the longest one in the list: --tw characters), the
      // entry, then the reactions; hairlines between entries
      ".wt-fire{display:grid;grid-template-columns:auto minmax(0,1fr) auto;column-gap:16px;padding:8px 0;",
      "font-size:13px;line-height:20px;align-items:start;border-bottom:1px solid var(--hairline)}",
      ".wt-fire:last-child{border-bottom:none}",
      ".wt-fire .wt-ft{color:var(--muted);font-family:var(--mono);font-size:12px;line-height:20px;",
      "font-variant-numeric:tabular-nums;width:calc(var(--tw)*1ch);white-space:nowrap}",
      ".wt-fire .wt-fb{flex:1;min-width:0}",
      ".wt-fire .wt-fl{color:var(--ink);font-weight:500;overflow-wrap:anywhere}",
      // a digest keeps its lines; a long one shows the first six, the button
      // under it the rest (cut by height: WebKit's line clamp pulls the last
      // hidden link up onto the cut line). fitLong: there only while lines are
      // hidden. Its target grows down into the row's own space, not up over a link
      ".wt-fire .wt-fx{color:var(--muted);font-size:12px;line-height:18px;white-space:pre-line;overflow:hidden;text-overflow:ellipsis;overflow-wrap:anywhere}",
      ".wt-fire .wt-fx.is-bad{color:var(--bad-ink)}",
      ".wt-fb.is-long:not(.is-open) .wt-fx{max-height:" + FOLD + "px}",
      ".wt-fb:not(.is-long) .wt-more{display:none}",
      ".wt-more{position:relative;min-height:0;margin-top:4px;padding:4px 0;border:0;background:transparent;color:var(--muted);font-size:12px;line-height:16px}",
      ".wt-more:hover{color:var(--ink)}.wt-more::after{content:\"\";position:absolute;inset:-4px -12px -12px}",
      ".wt-fire .wt-fx a.wt-lnk{color:var(--ink);text-decoration:underline;text-decoration-color:var(--hairline);text-underline-offset:2px}",
      ".wt-fire .wt-fx a.wt-lnk:hover{text-decoration-color:currentColor}",
      ".wt-fire .wt-react{display:flex;gap:4px;flex:0 0 auto}",
      // per-row reactions: quiet, shown on row hover and keyboard focus; a
      // reaction already given stays visible
      ".wt-react .wt-rb{font-size:12px;line-height:16px;font-weight:500;padding:4px 8px;min-height:24px;border-radius:var(--radius-xs);border:0;",
      "background:var(--chip);color:var(--muted);cursor:pointer;opacity:0;",
      "transition-property:opacity,background-color,color;transition-duration:150ms;transition-timing-function:var(--ease-out)}",
      ".wt-fire:hover .wt-rb,.wt-fire:focus-within .wt-rb{opacity:1}",
      // once one is given both stay, so the pair keeps its place at the edge:
      // the given one filled, the other quiet
      ".wt-react.is-marked .wt-rb{opacity:1;background:transparent}.wt-react.is-marked .wt-rb:hover{background:var(--chip)}",
      ".wt-react .wt-rb:hover{color:var(--ink)}",
      // a reaction already given is drawn selected like every other selected
      // option (--chip + inset hairline, the page ink); its label names it
      ".wt-react.is-marked .wt-rb.on-useful,.wt-react.is-marked .wt-rb.on-noise{opacity:1;color:var(--ink);background:var(--chip);box-shadow:inset 0 0 0 1px var(--hairline)}",
      ".wt-empty{font-size:13px;line-height:20px;color:var(--muted);padding:8px 0}",
      ".wt-eb{color:var(--bad-ink);font-size:12px;line-height:16px;margin:4px 0;min-height:0}",
      // what happened to the last change, on its own line inside that row
      ".wt-rowerr{flex:1 0 100%;margin:0 0 4px}",
      ".wt-rowerr.is-note{color:var(--muted)}",
      // the wrap that quiet hours swallow: its one home is the Evening wrap row
      ".wt-evewarn{flex:1 0 100%;margin:0 0 4px;font-size:12px;line-height:16px;color:var(--muted)}.wt-evewarn:empty{display:none}",
      ".wt-fire .wt-rowerr{grid-column:2 / -1;margin:4px 0 0}",
      ".wt-hint{font-size:12px;color:var(--muted);margin:16px 0 0;padding-top:12px;border-top:1px solid var(--hairline);line-height:18px}",
      ".wt-hint>span{display:block;max-width:72ch}",
      ".wt-skel{height:48px;border-radius:var(--radius-sm);margin:8px 0;",
      "background:linear-gradient(90deg,var(--glass-2),var(--glass),var(--glass-2));",
      "background-size:200% 100%;animation:wtsh 1.3s linear infinite}",
      "@keyframes wtsh{0%{background-position:200% 0}100%{background-position:-200% 0}}",
      ".wt-glyph{display:block}",
      // C94: the switches are focusable now; the shared focus rule in
      // index.html does not list .wt-tog, so the ring is added here (outline
      // only — the switch's geometry/colour/motion stay in index.html)
      ".wt-tog:focus-visible{outline:2px solid var(--iris);outline-offset:2px}",
      "@media (prefers-reduced-motion:reduce){.wt-skel{animation:none}}",   // toggle: see index.html
    ].join("\n");
    (d.head || d.body || d.documentElement).appendChild(s);
  }

  // ---- card mount (replaces any existing instance) -------------------------
  function mount(grid, bodyHtml, tinyText, headExtra) {
    var d = doc(); if (!d) return null;
    var old = d.getElementById("mind-extra-watchtower");
    keepDraft(old);
    var s = d.createElement("section");
    s.className = "card glass span2" +
      (old && old.classList && old.classList.contains("set-legacy") ? " set-legacy" : "");
    s.id = "mind-extra-watchtower";
    s.innerHTML =
      '<h2 aria-labelledby="wt-ttl">' + EYE_SVG + '<span id="wt-ttl">Watchtower</span>' +
      '<span class="tiny" style="margin-left:auto">' + E(tinyText || "") + "</span>" +
      (headExtra || "") + "</h2>" +
      '<div class="body">' + bodyHtml + "</div>";
    // in the old card's own place: re-homing it from the grid would drop the
    // focus a second time and move the panel under the reader
    if (old && old.parentNode && old.parentNode.replaceChild) old.parentNode.replaceChild(s, old);
    else { if (old && old.remove) old.remove(); grid.appendChild(s); }
    return s;
  }

  // ---- entry point ---------------------------------------------------------
  async function watchtowerPanel() {
    var d = doc(); if (!d) return;
    var grid = d.getElementById("view-mind");
    if (!grid) return;
    injectCss();
    // the loading shell is for a first look: a re-read after the owner's own
    // change keeps the card until the answer is there
    var on = d.getElementById("mind-extra-watchtower");
    if (!on || !on.querySelector(".wt-controls")) keepFocus("mind-extra-watchtower", function () {
      mount(grid, '<div class="wt-skel"></div><div class="wt-skel"></div><div class="wt-skel"></div>', "");
    });

    var data;
    try {
      var r = await fetch("/api/watchtower", { cache: "no-store" });
      data = await r.json();
    } catch (e) { data = null; }
    var bad = !data || data.ok === false || r.status >= 400;
    keepFocus("mind-extra-watchtower", function () {
      if (bad) renderError(grid); else renderData(grid, data);
    });
  }

  function renderError(grid) {
    var s = mount(grid,
      '<div class="wt-empty" role="alert">Could not load Watchtower ' +
      '<button class="ghost" id="wt-retry" style="margin-left:8px">Retry</button></div>', "");
    if (!s) return;
    var b = s.querySelector("#wt-retry");
    if (b) b.addEventListener("click", function () { watchtowerPanel().catch(function () {}); });
  }

  function countText(rules) {
    return rules.length + (rules.length === 1 ? " rule · " : " rules · ") +
      rules.filter(function (r) { return r.enabled; }).length + " on";
  }

  // ---- main render ---------------------------------------------------------
  function renderData(grid, data) {
    var rules = data.rules || [];
    var stats = data.stats || {};
    var brief = data.brief || {};
    var qh = data.quiet_hours || {};
    var tiny = countText(rules);

    // #wt-preview: one node, first in the body until a Test now result moves it
    var html = '<div class="wt-preview wt-pv-top" id="wt-preview" style="display:none"></div>';
    if (data.config_error)
      html += '<div class="wt-eb" role="alert" data-wt-cfgerr="1">watchtower.json is ' +
        E(String(data.config_error).replace(/ ?\(\w*(?:Error|Exception)\)/, "")) +
        " — every push is held and both switches read as off. " +
        // an UNREADABLE file is never written over (the save answers 503)
        (/^unreadable/.test(String(data.config_error))
          ? "Nothing can be saved until the file can be read again."
          : "Saving any switch keeps the broken file aside and writes a fresh one.") + "</div>";
    html += masterHtml(data.master || {});
    html += controlsHtml(brief, qh, data.daily_cap, data.midday || {}, data.breaking || {},
      data.evening || {}, data.web_research || {}, data.evening_warning);
    html += '<div class="wt-band">Watches<span class="wt-brule"></span></div>';
    html += rulesHtml(rules, stats);
    html += '<div class="wt-band">Add a watch<span class="wt-brule"></span></div>';
    html += composerHtml();
    html += '<div class="wt-band">Recent fires<span class="wt-brule"></span></div>';
    html += recentHtml(data.recent || []);
    html += '<div class="wt-hint"><span>Watchtower only notifies — it never runs a tool, never acts, ' +
      "and delivers to your Telegram home channel only. The two switches up top silence all " +
      "daily briefings, or all news and watch alerts, in one flip; quiet hours, per-rule cooldown, and a " +
      "daily cap keep the rest polite.</span></div>";

    var s = mount(grid, html, tiny,
      '<button class="wt-btn ghost wt-headbtn" id="wt-preview-brief">Preview brief</button>');
    if (!s) return;
    syncDeps(s);
    fitLong(s);
    marks = {};
    (data.recent || []).forEach(function (r) { marks[r.ts] = r.reaction || ""; });
    wire(s, rules, brief);
    try {
      if (typeof revealStagger === "function") revealStagger(s.querySelectorAll(".wt-row"), 30);
    } catch (e) {}
  }

  function masterHtml(master) {
    var bOn = master.briefings !== false;
    var nOn = master.news !== false;
    return '<div class="wt-controls wt-master">' +
      '<div class="wt-ctl"><div class="wt-ctl-t"><label>Daily briefings</label>' +
      '<span class="wt-ctl-h">morning · midday · evening</span>' +
      masterNote("briefs", bOn, "Off — the schedule below is kept but nothing is sent") +
      '</div><div class="wt-row2">' +
      toggle("wt-master-briefs", bOn, "Daily briefings") + "</div></div>" +
      '<div class="wt-ctl"><div class="wt-ctl-t"><label>News updates</label>' +
      '<span class="wt-ctl-h">breaking · every watch · hourly feed fetch</span>' +
      masterNote("news", nOn, "Off — alerts and watches are kept but nothing is sent") +
      '</div><div class="wt-row2">' +
      toggle("wt-master-news", nOn, "News updates") + "</div></div></div>";
  }

  // X11: one muted line under a master that is off, saying why the rows it
  // gates look inactive (syncDeps shows/hides it on every flip)
  function masterNote(key, on, text) {
    return '<span class="wt-ctl-h wt-mnote" data-wt-note="' + key + '"' + (on ? " hidden" : "") +
      ">" + E(text) + "</span>";
  }
  function dep(k) { return ' wt-dep" data-wt-dep="' + k + '"'; }

  function controlsHtml(brief, qh, cap, midday, breaking, evening, research, eveWarning) {
    var briefOn = brief.enabled !== false;
    var h = num(brief.hour, 8), m = num(brief.minute, 0);
    var hh = (h < 10 ? "0" : "") + h, mm = (m < 10 ? "0" : "") + m;
    var midOn = midday.enabled !== false;
    var mh = num(midday.hour, 15), mmin = num(midday.minute, 0);
    var mhh = (mh < 10 ? "0" : "") + mh, mmm = (mmin < 10 ? "0" : "") + mmin;
    var brkOn = breaking.enabled !== false;
    var brkQuiet = breaking.override_quiet !== false;
    var eveOn = evening.enabled !== false;
    var eh = num(evening.hour, 18), emin = num(evening.minute, 0);
    var ehh = (eh < 10 ? "0" : "") + eh, emm = (emin < 10 ? "0" : "") + emin;
    return '<div class="wt-controls">' +
      '<div class="wt-ctl' + dep("briefs") + '><div class="wt-ctl-t"><label>Morning brief</label></div><div class="wt-row2">' +
      '<input class="wt-inp wt-time" type="time" id="wt-brief-time" aria-label="Morning brief time" value="' + E(hh + ":" + mm) +
      '">' + toggle("wt-brief-on", briefOn, "Morning brief") + "</div></div>" +
      '<div class="wt-ctl' + dep("briefs") + '><div class="wt-ctl-t"><label>Midday pulse</label></div><div class="wt-row2">' +
      '<input class="wt-inp wt-time" type="time" id="wt-mid-time" aria-label="Midday pulse time" value="' + E(mhh + ":" + mmm) +
      '" title="11:00 AM to 5:59 PM. Sends only when something noteworthy changed">' +
      toggle("wt-mid-on", midOn, "Midday pulse") + "</div></div>" +
      '<div class="wt-ctl' + dep("briefs") + '><div class="wt-ctl-t"><label>Evening wrap</label></div><div class="wt-row2">' +
      '<input class="wt-inp wt-time" type="time" id="wt-eve-time" aria-label="Evening wrap time" value="' + E(ehh + ":" + emm) +
      '" title="4:00 PM to 11:59 PM. Short end-of-day wrap; sends only when noteworthy">' +
      toggle("wt-eve-on", eveOn, "Evening wrap") + "</div>" +
      '<div class="wt-evewarn" id="wt-eve-warn" role="status">' + E(eveWarning || "") + "</div></div>" +
      '<div class="wt-ctl' + dep("news") + '><div class="wt-ctl-t"><label>Breaking alerts</label>' +
      '<span class="wt-ctl-h">cap ' + E(String(num(breaking.daily_cap, 5))) + "/day</span></div>" +
      '<div class="wt-row2">' + toggle("wt-brk-on", brkOn, "Breaking alerts") + "</div></div>" +
      '<div class="wt-ctl' + dep("news") + '><div class="wt-ctl-t"><label title="On: urgent alerts page you even during quiet hours">' +
      "Can override quiet hours</label>" +
      '<span class="wt-ctl-h">breaking alerts only</span></div>' +
      '<div class="wt-row2">' + toggle("wt-brk-quiet", brkQuiet, "Breaking alerts can override quiet hours") +
      "</div></div>" +
      // C50: opt-in, off by default — an unattended agent that sends search
      // queries to several third-party engines every hour while News is on
      '<div class="wt-ctl' + dep("news") + '><div class="wt-ctl-t"><label>Agent web research</label>' +
      '<span class="wt-ctl-h" title="Hourly, while News updates are on: ' +
      'the agent runs web searches (web search only, no other tools) to add AI news to the brief">' +
      "hourly · web search only</span></div><div class=\"wt-row2\">" +
      toggle("wt-research-on", research.enabled === true, "Agent web research") + "</div></div>" +
      '<div class="wt-ctl"><div class="wt-ctl-t"><label>Quiet hours</label></div><div class="wt-row2 wt-nosw">' +
      '<input class="wt-inp wt-time" type="time" id="wt-qh-start" aria-label="Quiet hours start" value="' + E(qh.start || "22:00") + '">' +
      '<span class="wt-ctl-h">to</span>' +
      '<input class="wt-inp wt-time" type="time" id="wt-qh-end" aria-label="Quiet hours end" value="' + E(qh.end || "07:00") + '"></div></div>' +
      '<div class="wt-ctl"><div class="wt-ctl-t"><label>Daily cap</label></div><div class="wt-row2 wt-nosw">' +
      '<input class="wt-inp wt-nn" id="wt-cap" type="number" aria-label="Daily cap" min="1" max="200" value="' +
      E(String(num(cap, 20))) + '">' +
      "</div></div></div>";
  }

  // C94: a named, focusable switch (Space/Enter flip it — see wireSwitch)
  function toggle(id, on, name) {
    return '<span class="wt-tog' + (on ? " on" : "") + '" id="' + id +
      '" role="switch" tabindex="0" aria-label="' + E(name || "") +
      '" aria-checked="' + (on ? "true" : "false") + '"><span class="wt-knob"></span></span>';
  }

  function rulesHtml(rules, stats) {
    if (!rules.length)
      return '<div class="wt-empty">No watches yet — add one below to get a heads-up when something moves</div>';
    return rules.map(function (r) { return ruleRow(r, stats[r.id] || {}); }).join("");
  }

  function ruleRow(r, st) {
    var meta = TYPE_META[r.type] || { label: r.type, cat: "agent" };
    var fired = num(st.fired, 0);
    var prec = st.precision;
    var meterPct = (typeof prec === "number") ? Math.round(prec * 100) : 0;
    var meterTxt = fired ? (meterPct + "% useful") : "no fires";
    var subs = [];
    subs.push(E(meta.label));
    subs.push("cooldown " + E(String(num(r.cooldown_min, 0))) + "m");
    if (fired) subs.push(fired + " fired");
    if (st.last_fired) subs.push("last " + E(when12(st.last_fired)));
    return '<div class="wt-row' + dep("news") + ' data-id="' + E(r.id) + '">' +
      '<span class="wt-gl">' + typeGlyph(meta.cat) + "</span>" +
      '<div class="wt-main"><div class="wt-lbl">' + E(r.label) + "</div>" +
      '<div class="wt-sub">' + subs.join(" · ") + "</div></div>" +
      '<div class="wt-meter"><div class="wt-mtrack"><div class="wt-mfill" style="--p:' +
      (meterPct / 100) + '"></div></div><div class="wt-mtxt">' + E(meterTxt) + "</div></div>" +
      toggle("wt-tog-" + E(r.id), r.enabled, "Watch: " + (r.label || meta.label)) +
      '<button class="wt-icobtn" data-mute="' + E(r.id) + '" title="Mute (disable + mark noise)" aria-label="Mute ' + E(r.label) + '">' +
      muteSvg() + "</button>" +
      '<button class="wt-icobtn wt-danger" data-del="' + E(r.id) + '" title="Delete" aria-label="Delete ' + E(r.label) + '">' +
      xSvg() + "</button></div>";
  }

  function muteSvg() {
    return '<svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true">' +
      '<path d="M5 9v6h4l5 4V5L9 9H5z" fill="none" stroke="currentColor" stroke-width="1.5" ' +
      'stroke-linejoin="round"/><path d="M17 9l4 6M21 9l-4 6" stroke="currentColor" ' +
      'stroke-width="1.5" stroke-linecap="round"/></svg>';
  }
  function xSvg() {
    return '<svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true">' +
      '<path d="M6 6l12 12M18 6L6 18" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/></svg>';
  }

  var LIVE_TYPES = ["ticker_move", "index_move", "crypto_move", "system_metric", "rss_keyword"];

  // What is typed in "Add a watch" outlives every redraw of the card (Mute,
  // Delete, a failed read) and a change of type, for the page's life; an Add
  // that worked empties the fields it sent. {type, v: {type: {field id: value}}}
  var draft = null;
  function keepDraft(card) {
    var f = card && card.querySelector("#wt-fields"), t = f && f.__type;
    if (!t) return;
    var v = {};
    each(f.querySelectorAll(".wt-inp,.wt-sel"), function (el) { v[el.id] = el.value; });
    var sel = card.querySelector("#wt-type");
    draft = draft || { v: {} };
    draft.type = (sel && sel.value) || t;
    draft.v[t] = v;
  }
  // the chosen type and what its fields hold now, to compare
  function typed(card) {
    keepDraft(card);
    return draft ? JSON.stringify([draft.type, draft.v[draft.type]]) : "";
  }
  // the fields of the chosen type, with what was typed in them before
  function drawFields() {
    var d = doc(), sel = d.getElementById("wt-type"), f = d.getElementById("wt-fields");
    if (!f) return;
    var t = sel ? sel.value : "ticker_move", v = (draft && draft.v[t]) || {};
    f.innerHTML = fieldsHtml(t);
    f.__type = t;
    each(f.querySelectorAll(".wt-inp,.wt-sel"), function (el) { if (v[el.id] != null) el.value = v[el.id]; });
  }

  function composerHtml() {
    var opts = LIVE_TYPES.map(function (t) {
      return '<option value="' + t + '"' + (draft && draft.type === t ? " selected" : "") + ">" + E((TYPE_META[t] || {}).label || t) + "</option>";
    }).join("");
    return '<div class="wt-add">' +
      '<div class="wt-fld"><label for="wt-type">Type</label>' +
      '<select class="wt-sel" id="wt-type" style="max-width:220px">' + opts + "</select></div>" +
      '<div class="wt-fields" id="wt-fields"></div>' +
      '<div class="wt-eb" id="wt-add-eb" role="alert"></div>' +
      '<div class="wt-actions">' +
      '<button class="wt-btn" id="wt-test">Test now</button>' +
      '<button class="wt-btn primary" id="wt-add">Add watch</button></div></div>';
  }

  function fieldsHtml(type) {
    function fld(inner) { return '<div class="wt-fld">' + inner + "</div>"; }
    function txt(id, label, val, ph, w) {
      return fld("<label for='" + id + "'>" + E(label) + "</label><input class='wt-inp' id='" + id + "' value='" +
        E(val || "") + "' placeholder='" + E(ph || "") + "' style='width:" + (w || 120) + "px'>");
    }
    // `lo`: the server keeps a number between this and 100
    function nn(id, label, val, lo) {
      return fld("<label for='" + id + "'>" + E(label) + "</label><input class='wt-inp' id='" + id +
        "' type='number' min='" + lo + "' max='100' step='any' value='" + E(String(val)) + "' style='width:80px'>");
    }
    function sel(id, label, options, cur) {
      var o = options.map(function (x) {
        return "<option value='" + x[0] + "'" + (x[0] === cur ? " selected" : "") + ">" + E(x[1]) + "</option>";
      }).join("");
      return fld("<label for='" + id + "'>" + E(label) + "</label><select class='wt-sel' id='" + id + "'>" + o + "</select>");
    }
    var dir = [["any", "any direction"], ["up", "up only"], ["down", "down only"]];
    if (type === "ticker_move")
      return txt("wt-p-symbol", "Symbol", "NVDA", "NVDA", 100) +
        nn("wt-p-threshold", "Threshold %", 5, 0.1) + sel("wt-p-direction", "Direction", dir, "any");
    if (type === "index_move")
      return sel("wt-p-symbol", "Index", [["SPY", "S&P 500 (SPY)"], ["QQQ", "Nasdaq (QQQ)"],
        ["DIA", "Dow (DIA)"], ["IWM", "Russell (IWM)"]], "SPY") +
        nn("wt-p-threshold", "Threshold %", 2, 0.1) + sel("wt-p-direction", "Direction", dir, "any");
    if (type === "crypto_move")
      return txt("wt-p-coin", "Coin id", "bitcoin", "bitcoin", 120) +
        nn("wt-p-threshold", "Threshold %", 5, 0.1) + sel("wt-p-direction", "Direction", dir, "any");
    if (type === "system_metric")
      return sel("wt-p-metric", "Metric", [["ram_pct", "RAM %"], ["cpu_pct", "CPU %"],
        ["disk_pct", "Disk %"], ["battery_pct", "Battery %"]], "ram_pct") +
        sel("wt-p-op", "When", [[">", "above"], ["<", "below"]], ">") + nn("wt-p-value", "Value %", 90, 0);
    if (type === "rss_keyword")
      return txt("wt-p-keywords", "Keywords (comma)", "outage, acquires", "outage, acquires", 200) +
        txt("wt-p-sections", "Sections (comma, optional)", "", "Tech, World", 160);
    return "";
  }

  // The server clamps a number it cannot use (an empty threshold became a 0.1%
  // watch), so Add and Test stop here instead and say what fits.
  function numberErr(card) {
    var t = card.querySelector("#wt-p-threshold"), el = t || card.querySelector("#wt-p-value");
    if (!el) return "";
    var v = String(el.value || "").trim(), n = Number(v), lo = t ? 0.1 : 0;
    return v !== "" && n >= lo && n <= 100 ? "" : "Enter a " + (t ? "threshold" : "value") + " from " + lo + " to 100";
  }

  function readParams(card, type) {
    function v(id) { var el = card.querySelector("#" + id); return el ? el.value : ""; }
    if (type === "ticker_move" || type === "index_move")
      return { symbol: v("wt-p-symbol").trim(), threshold_pct: Number(v("wt-p-threshold")),
        direction: v("wt-p-direction") };
    if (type === "crypto_move")
      return { coin: v("wt-p-coin").trim(), threshold_pct: Number(v("wt-p-threshold")),
        direction: v("wt-p-direction") };
    if (type === "system_metric")
      return { metric: v("wt-p-metric"), op: v("wt-p-op"), value: Number(v("wt-p-value")) };
    if (type === "rss_keyword") {
      var kws = v("wt-p-keywords").split(",").map(function (s) { return s.trim(); }).filter(Boolean);
      var secs = v("wt-p-sections").split(",").map(function (s) { return s.trim(); }).filter(Boolean);
      return { keywords: kws, sections: secs };
    }
    return {};
  }

  // ---- Markdown links in a fired brief (V09) --------------------------------
  // A brief carries feed titles: THIRD-PARTY text. `[text](url)` becomes a
  // link showing only the text, and only when the URL is an absolute http(s)
  // URL that index.html's httpUrl() accepts. The href is never the URL: it is
  // "#", the normalised URL rides in data-url and opens via window.open after
  // a second httpUrl() check (wireRecentLinks, the wireLinks() pattern) — a
  // raw <a href> would be a navigation the app shell hands to macOS, which
  // opens ANY scheme. A label holds no brackets, a URL no parentheses or
  // whitespace; anything else, and everything around a link, is escaped text.
  // escape here does not depend on index.html's esc() having loaded
  function EX(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }
  function U(u) { return (typeof httpUrl === "function") ? httpUrl(u) : ""; }
  var MD_LINK = /\[([^\[\]\n]{1,300})\]\(([^()\s]{1,2048})\)/g;
  function linkify(txt) {
    txt = String(txt == null ? "" : txt);
    var out = "", last = 0, m;
    MD_LINK.lastIndex = 0;
    while ((m = MD_LINK.exec(txt))) {
      var u = /^https?:\/\//i.test(m[2]) ? U(m[2]) : "";
      if (!u || !/^https?:\/\//i.test(u) || !m[1].trim()) continue;
      out += EX(txt.slice(last, m.index)) +
        '<a href="#" class="wt-lnk" data-url="' + EX(u) + '">' + EX(m[1]) + "</a>";
      last = m.index + m[0].length;
    }
    return out + EX(txt.slice(last));
  }
  function wireRecentLinks(card) {
    var as = card && card.querySelectorAll ? card.querySelectorAll(".wt-fx a.wt-lnk[data-url]") : [];
    for (var i = 0; i < as.length; i++) {
      as[i].onclick = function (e) {
        if (e) { e.preventDefault(); e.stopPropagation(); }
        var u = U(this.getAttribute("data-url"));
        if (u && /^https?:\/\//i.test(u)) window.open(u, "_blank", "noopener");
      };
    }
  }

  // why an entry was not sent (aux_watchtower.py writes these codes)
  var NOT_SENT = { quiet_hours: "quiet hours", daily_cap: "daily cap reached",
    not_noteworthy: "nothing noteworthy", deliver_failed: "Telegram delivery failed" };

  function recentHtml(recent) {
    if (!recent || !recent.length)
      return '<div class="wt-empty">No fires yet — when a watch trips, it lands here and on your phone</div>';
    recent = recent.slice(0, 12);
    var wide = Math.max.apply(null, recent.map(function (r) { return when12(r.ts).length; }));
    function mark(r, k, word) {
      var on = r.reaction === k;
      return '<button class="wt-rb' + (on ? " on-" + k : "") + '" data-react="' + k + '" data-ts="' + E(String(r.ts)) +
        '" aria-pressed="' + (on ? "true" : "false") + '">' + word + "</button>";
    }
    return '<div class="wt-log" style="--tw:' + wide + '">' + recent.map(function (r) {
      var when = when12(r.ts);
      var body;
      if (r.suppressed) {
        var code = String(r.suppressed);
        body = '<div class="wt-fl">' + E(r.label) + '</div><div class="wt-fx' + (code === "deliver_failed" ? " is-bad" : "") +
          '">Not sent: ' + E(NOT_SENT[code] || code.replace(/_/g, " ")) + "</div>";
      } else {
        var txt = (r.text || "").split("\n").slice(1).join("\n").trim() || r.label;
        body = '<div class="wt-fl">' + E(r.label) + '</div><div class="wt-fx">' + linkify(txt) + "</div>" +
          '<button class="wt-more" data-more="' + E(String(r.ts)) + '" aria-expanded="false">Show all</button>';
      }
      var react = r.suppressed ? "" :
        '<div class="wt-react' + (r.reaction === "useful" || r.reaction === "noise" ? " is-marked" : "") + '">' +
        mark(r, "useful", "Useful") + mark(r, "noise", "Noise") + "</div>";
      return '<div class="wt-fire"><span class="wt-ft">' + E(when) + '</span>' +
        '<div class="wt-fb">' + body + "</div>" + react + "</div>";
    }).join("") + "</div>";
  }

  // ---- networking ----------------------------------------------------------
  async function postJSON(url, body) {
    var r = await fetch(url, {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    var j; try { j = await r.json(); } catch (e) { j = null; }
    if (!j || typeof j !== "object") j = { ok: false, error: "" };
    j.__status = r.status;
    return j;
  }
  function op(o) { return postJSON("/api/watchtower", o); }
  // op() that answers null when nothing came back, and the one test for "that
  // did not save": no answer, ok:false or an HTTP error
  function send(o) {
    return op(o).catch(function () { return null; }).then(function (r) {
      // a wrap inside quiet hours can never be sent: both saves that can change
      // that answer it, and the Evening wrap row shows the latest answer
      if ((o.op === "set_evening" || o.op === "set_quiet_hours") && !failed(r)) {
        var w = doc().getElementById("wt-eve-warn");
        if (w) w.textContent = r.warning || "";
      }
      return r;
    });
  }
  function failed(r) { return !r || r.ok === false || r.__status >= 400; }
  // Why, in words the owner can read: never a raw exception name.
  function reason(r) {
    if (!r) return "the dashboard did not answer";
    var t = String(r.error || "").replace(/ ?\(\w*(?:Error|Exception)\b[^)]*\)/g, "").trim();
    // "PermissionError: …", "internal: KeyError: …", "could not be read — OSError: …"
    var m = /(?:^|[:\u2014] )(\w*(?:Error|Exception|Timeout|Expired))\b/.exec(t);
    if (!t || (!m && /^internal: /.test(t))) return "not available";
    if (!m) return t;
    return /Timeout|Expired/.test(m[1]) ? "timed out"
         : /^(?:URL|Connection)/.test(m[1]) ? "no connection" : "not available";
  }

  // the same after "Not saved: ", where "not available" alone says nothing
  function whyNot(r) {
    var t = reason(r);
    return t === "not available" ? "the dashboard hit an error" : t;
  }

  // A button is off while its request is out; one that had the focus gets it
  // back, unless the owner has moved on.
  function busy(b, on) {
    var d = doc();
    if (on) b.__wtHad = d.activeElement === b;
    b.disabled = on;
    if (!on && b.__wtHad && (!d.activeElement || d.activeElement === d.body)) focusTo(b);
  }

  // ---- interactivity -------------------------------------------------------
  var marks = {};                      // an entry's ts -> the reaction the server holds
  function wire(card, rules, brief) {
    var d = doc(); if (!d) return;
    wireRecentLinks(card);

    // master toggles — one flip silences a whole family of pushes; every
    // state the master shows (optimistic, reverted, stored) re-marks its rows
    each2(["#wt-master-briefs", "#wt-master-news"], function (sel) {
      var m = card.querySelector(sel);
      if (m) m.__wtSync = function () { syncDeps(card); };
    });
    wireSwitch(card, card.querySelector("#wt-master-briefs"),
      function (on) { return { op: "set_master", briefings: on }; },
      function (r) { return r.master && r.master.briefings; });
    wireSwitch(card, card.querySelector("#wt-master-news"),
      function (on) { return { op: "set_master", news: on }; },
      function (r) { return r.master && r.master.news; });

    // brief toggle + time
    wireSwitch(card, card.querySelector("#wt-brief-on"),
      function (on) { return { op: "set_brief", enabled: on }; },
      function (r) { return r.brief && r.brief.enabled; });
    wireTime(card.querySelector("#wt-brief-time"), "set_brief",
      function (r) { return r.brief; }, "The brief");

    // midday pulse toggle + time
    wireSwitch(card, card.querySelector("#wt-mid-on"),
      function (on) { return { op: "set_midday", enabled: on }; },
      function (r) { return r.midday && r.midday.enabled; });
    wireTime(card.querySelector("#wt-mid-time"), "set_midday",
      function (r) { return r.midday; }, "The midday pulse runs 11:00 AM to 5:59 PM");

    // evening wrap toggle + time
    wireSwitch(card, card.querySelector("#wt-eve-on"),
      function (on) { return { op: "set_evening", enabled: on }; },
      function (r) { return r.evening && r.evening.enabled; });
    wireTime(card.querySelector("#wt-eve-time"), "set_evening",
      function (r) { return r.evening; }, "The evening wrap runs 4:00 PM to 11:59 PM");

    // breaking alerts toggle + quiet-hours override
    wireSwitch(card, card.querySelector("#wt-brk-on"),
      function (on) { return { op: "set_breaking", enabled: on }; },
      function (r) { return r.breaking && r.breaking.enabled; });
    wireSwitch(card, card.querySelector("#wt-brk-quiet"),
      function (on) { return { op: "set_breaking", override_quiet: on }; },
      function (r) { return r.breaking && r.breaking.override_quiet; });

    // agent web research (C50) — off unless turned on here
    wireSwitch(card, card.querySelector("#wt-research-on"),
      function (on) { return { op: "set_web_research", enabled: on }; },
      function (r) { return r.web_research && r.web_research.enabled; });

    // quiet hours: one POST saves both ends, so both go back together
    var st = card.querySelector("#wt-qh-start"), en = card.querySelector("#wt-qh-end");
    wireField(st && en ? [st, en] : [], function (v) {
      return { op: "set_quiet_hours", start: v[0], end: v[1] };
    }, function (r) {
      var q = r.quiet_hours || {};
      return { v: [q.start, q.end] };
    });

    // daily cap
    var cap = card.querySelector("#wt-cap");
    wireField(cap ? [cap] : [], function (v) { return { op: "set_daily_cap", n: Number(v[0]) }; },
      function (r, v) {
        var n = typeof r.daily_cap === "number" ? String(r.daily_cap) : v[0];
        return { v: [n], note: Number(n) !== Number(v[0]) ? "The cap is 1 to 200 a day; saved as " + n : "" };
      }, true);

    // preview brief (safe, dry — never sends)
    var pv = card.querySelector("#wt-preview-brief");
    if (pv) pv.addEventListener("click", async function () {
      busy(pv, true); pv.textContent = "…";
      try {
        var r = await fetch("/api/brief/preview", { cache: "no-store" });
        var j = await r.json();
        if (r.status >= 400 && j) j.ok = false;
        showBriefPreview(card, j);
      } catch (e) { showBriefPreview(card, null); }
      pv.textContent = "Preview brief"; busy(pv, false);
    });

    // per-rule toggles / mute / delete
    each(card.querySelectorAll(".wt-row"), function (row) {
      var id = row.getAttribute("data-id");
      wireSwitch(card, row.querySelector(".wt-tog"),
        function (on) { return { op: "toggle_rule", id: id, enabled: on }; }, null, function (on) {
          rules.forEach(function (r) { if (r.id === id) r.enabled = on; });
          var n = card.querySelector("h2 .tiny");
          if (n) n.textContent = countText(rules);
        });
    });
    // Mute and Delete: one write per watch at a time (aria-busy, because
    // `disabled` would drop the keyboard's place), and never on the second
    // click of a double-click, which may land on the row that moved up
    function rowAct(b, o, word) {
      var row = b.parentNode;
      row.setAttribute("aria-busy", "true");
      rowMsg(b, "");
      send(o).then(function (r) {
        if (!failed(r)) { watchtowerPanel().catch(function () {}); return; }
        // a re-render would wipe the reason, and nothing changed to redraw
        row.removeAttribute("aria-busy");
        rowMsg(b, word + ": " + whyNot(r));
      });
    }
    function off(b, ev) { return (ev && ev.detail > 1) || b.parentNode.getAttribute("aria-busy") === "true"; }
    each(card.querySelectorAll("[data-mute]"), function (b) {
      b.addEventListener("click", function (ev) {
        if (!off(b, ev)) rowAct(b, { op: "mute_rule", id: b.getAttribute("data-mute") }, "Not muted");
      });
    });
    each(card.querySelectorAll("[data-del]"), function (b) {
      b.addEventListener("click", function (ev) {
        if (off(b, ev)) return;
        var okDel = (typeof confirm !== "function") || confirm("Delete this watch?");
        if (okDel) rowAct(b, { op: "delete_rule", id: b.getAttribute("data-del") }, "Not deleted");
      });
    });

    // a long digest opens in place; so does one whose hidden link gets the focus
    each(card.querySelectorAll(".wt-more"), function (b) {
      var fb = b.parentNode;
      function open(on) {
        if (on) fb.classList.add("is-open"); else fb.classList.remove("is-open");
        b.setAttribute("aria-expanded", on ? "true" : "false");
        b.textContent = on ? "Show less" : "Show all";
      }
      b.addEventListener("click", function () { open(b.getAttribute("aria-expanded") !== "true"); });
      each(fb.querySelectorAll("a.wt-lnk"), function (a) {
        var fx = a.parentNode;
        a.addEventListener("focus", function () { if (a.offsetTop >= fx.offsetTop + fx.clientHeight) open(true); });
      });
    });

    // reactions
    each(card.querySelectorAll(".wt-rb"), function (b) {
      b.addEventListener("click", function () {
        var reaction = b.getAttribute("data-react");
        var ts = Number(b.getAttribute("data-ts"));
        var pair = b.parentNode.querySelectorAll(".wt-rb");
        function show(which) {
          var any = false;
          each(pair, function (x) {
            var k = x.getAttribute("data-react"), on = k === which;
            any = any || on;
            if (on) x.classList.add("on-" + k); else x.classList.remove("on-" + k);
            x.setAttribute("aria-pressed", on ? "true" : "false");
          });
          if (any) b.parentNode.classList.add("is-marked"); else b.parentNode.classList.remove("is-marked");
        }
        show(reaction);
        rowMsg(b, "");
        send({ op: "mark_reaction", ts: ts, reaction: reaction }).then(function (r) {
          if (!failed(r)) { marks[ts] = reaction; return; }
          if (!b.classList.contains("on-" + reaction)) return;
          show(marks[ts]);       // read now, not when it was pressed: another press may have been out
          rowMsg(b, "Not recorded: " + whyNot(r));
        });
      });
    });

    // composer
    var typeSel = card.querySelector("#wt-type");
    if (typeSel) typeSel.addEventListener("change", function () { keepDraft(card); drawFields(); hidePreview(card); numberOk(); });
    drawFields();
    // "Enter a threshold from…" goes as soon as the number fits, or its field is gone
    function numberOk() {
      var eb = card.querySelector("#wt-add-eb");
      if (eb && /^Enter a /.test(eb.textContent || "") && !numberErr(card)) addErr(card, "");
    }
    var addBox = card.querySelector(".wt-add");
    if (addBox) addBox.addEventListener("input", numberOk);
    function badNumber() {
      var t = numberErr(card);
      addErr(card, t);
      if (t) hidePreview(card);
      return !!t;
    }

    var testBtn = card.querySelector("#wt-test");
    if (testBtn) testBtn.addEventListener("click", async function () {
      if (badNumber()) return;
      var rule = { type: typeSel.value, params: readParams(card, typeSel.value) };
      busy(testBtn, true);
      var r = await send({ op: "test_rule", rule: rule });
      busy(testBtn, false);
      if (failed(r)) { addErr(card, "Not tested: " + whyNot(r)); hidePreview(card); return; }
      showTest(card, r);
    });

    var addBtn = card.querySelector("#wt-add");
    if (addBtn) addBtn.addEventListener("click", async function () {
      if (badNumber()) return;
      var rule = { type: typeSel.value, params: readParams(card, typeSel.value) }, sent = typed(card);
      busy(addBtn, true);
      var r = await send({ op: "add_rule", rule: rule });
      busy(addBtn, false);
      var now = d.getElementById("mind-extra-watchtower") || card;     // redrawn meanwhile (a Mute)
      if (failed(r)) { addErr(now, "Not added: " + whyNot(r)); return; }
      // added: the next one starts afresh, unless it is being typed already
      if (typed(now) === sent) keepFocus("mind-extra-watchtower", function () {
        delete draft.v[rule.type];
        var ts = d.getElementById("wt-type");
        if (ts) ts.value = LIVE_TYPES[0];
        drawFields();
      });
      watchtowerPanel().catch(function () {});
    });
  }

  // B24: a switch flips at once, then follows the server. A failed write
  // (network error, 4xx/5xx, ok:false — e.g. an unreadable watchtower.json)
  // puts it back and says so, instead of showing a state that was never
  // saved; a saved write takes the value the server stored (pick). One write
  // per switch at a time. C94: Space/Enter flip a focused switch.
  // `saved(on)`: called with the state the server confirmed
  function wireSwitch(card, el, body, pick, saved) {
    if (!el) return;
    el.addEventListener("click", function () {
      if (el.getAttribute("aria-busy") === "true") return;
      var on = !el.classList.contains("on");
      setTog(el, on);
      el.setAttribute("aria-busy", "true");
      rowMsg(el, "");
      send(body(on)).then(function (r) {
        el.removeAttribute("aria-busy");
        if (failed(r)) {
          setTog(el, !on);
          rowMsg(el, "Not saved: " + whyNot(r));
          return;
        }
        var stored = pick ? pick(r) : undefined;
        if (typeof stored === "boolean") setTog(el, stored);
        if (saved) saved(typeof stored === "boolean" ? stored : on);
        // a save over a broken watchtower.json wrote a fresh one: drop the banner
        if (card.querySelector("[data-wt-cfgerr]")) watchtowerPanel().catch(function () {});
      });
    });
    el.addEventListener("keydown", function (ev) {
      var k = ev && ev.key;
      if (k !== " " && k !== "Enter" && k !== "Spacebar") return;
      if (ev.preventDefault) ev.preventDefault();
      // E28: one flip per press.  A held key auto-repeats, and every repeat
      // that arrived after a write landed flipped the switch again — the end
      // state was the parity of the presses.  Repeats are ignored, and so is
      // any key while this switch's write is still out.
      if (ev.repeat) return;
      if (el.getAttribute("aria-busy") === "true") return;
      el.click();
    });
  }

  function setTog(el, on) {
    if (!el) return;
    if (on) el.classList.add("on"); else el.classList.remove("on");
    el.setAttribute("aria-checked", on ? "true" : "false");
    if (typeof el.__wtSync === "function") el.__wtSync();
  }
  function each2(list, fn) { for (var i = 0; i < list.length; i++) fn(list[i]); }
  // X11: rows a master gates read as inactive while it is off. Only a class
  // and the note's `hidden` change; no stored value, focus or key handling.
  function syncDeps(card) {
    if (!card || !card.querySelector) return;
    var mb = card.querySelector("#wt-master-briefs"), mn = card.querySelector("#wt-master-news");
    var off = { briefs: !!mb && !mb.classList.contains("on"), news: !!mn && !mn.classList.contains("on") };
    each2(card.querySelectorAll(".wt-dep"), function (row) {
      if (off[row.getAttribute("data-wt-dep")]) row.classList.add("wt-idle");
      else row.classList.remove("wt-idle");
    });
    each2(card.querySelectorAll(".wt-mnote"), function (n) {
      if (off[n.getAttribute("data-wt-note")]) n.removeAttribute("hidden");
      else n.setAttribute("hidden", "");
    });
  }
  // A stored value the owner types: one time, the two quiet hours (`els` is
  // saved in one POST), the daily cap. What the server holds is remembered
  // here, from the loaded card and from every answer, so a save that did not
  // happen puts it back instead of leaving a time on screen that nothing will
  // use. A time field changes on every key, so it saves on blur or Enter
  // (`onChange` for the number field, whose stepper has no blur); an empty or
  // unchanged value sends nothing. `stored(r, sent)` -> {v: [...], note}.
  function wireField(els, body, stored, onChange) {
    if (!els.length) return;
    function read() { return els.map(function (el) { return String(el.value || "").trim(); }); }
    function put(v) { each2(els, function (el) { var x = v[els.indexOf(el)]; if (el.value !== x) el.value = x; }); }
    function same(a, b) { return a.join("|") === b.join("|"); }
    var held = read(), seq = 0, out = null;
    function save() {
      var v = read();
      if (v.indexOf("") >= 0) { put(held); return; }
      if (same(v, out || held)) return;           // nothing new to send
      var n = ++seq;
      out = v;
      rowMsg(els[0], "");
      send(body(v)).then(function (r) {
        var ok = !failed(r), got = ok ? stored(r, v) : null;
        if (ok) held = got.v.map(function (x, i) { return x == null ? v[i] : String(x); });
        if (n !== seq) return;                    // a newer save will answer
        out = null;
        if (!same(read(), v)) return;             // edited since: that edit saves next
        put(held);
        if (!ok) rowMsg(els[0], "Not saved: " + whyNot(r));
        else if (got.note) rowMsg(els[0], got.note, true);
      });
    }
    each2(els, function (el) {
      el.addEventListener("input", function () { rowMsg(el, ""); });
      el.addEventListener("blur", save);
      if (onChange) el.addEventListener("change", save);
      el.addEventListener("keydown", function (ev) { if (ev && ev.key === "Enter" && !ev.repeat) save(); });
    });
  }
  // A schedule time. The ops clamp the hour to a window (midday 11-17, evening
  // 16-23) and still answer ok:true, so a typed 6:00 AM evening silently became
  // 4:00 PM while the field kept showing 6:00: the stored time is written back
  // and the row says so.
  function wireTime(el, opName, pick, windowTxt) {
    wireField(el ? [el] : [], function (v) {
      var p = v[0].split(":");
      return { op: opName, hour: Number(p[0]), minute: Number(p[1]) };
    }, function (r, v) {
      var c = pick(r) || {};
      if (typeof c.hour !== "number") return { v: v };
      var t = two(c.hour) + ":" + two(num(c.minute, 0));
      return { v: [t], note: t !== v[0] ? windowTxt + "; saved as " + clock12(t) : "" };
    });
  }
  function two(n) { return (n < 10 ? "0" : "") + n; }
  function clock12(t) {
    var h = Number(t.slice(0, 2));
    return (h % 12 || 12) + t.slice(2) + (h < 12 ? " AM" : " PM");
  }
  // The one line under a row that says what happened to its last change. A
  // failure stays until the row is changed again; `note` is the quiet form for
  // a save that worked but was adjusted.
  function rowMsg(el, msg, note) {
    var row = el, d = doc(), i;
    while (row && row.classList && !(row.classList.contains("wt-ctl") ||
           row.classList.contains("wt-row") || row.classList.contains("wt-fire"))) row = row.parentNode;
    if (!row || !row.classList || !d) return;
    var old = row.querySelectorAll(".wt-rowerr");
    for (i = 0; i < old.length; i++) old[i].remove();
    if (!msg) return;
    var eb = d.createElement("div");
    eb.className = "wt-eb wt-rowerr" + (note ? " is-note" : "");
    eb.setAttribute("role", note ? "status" : "alert");
    eb.textContent = msg;
    row.appendChild(eb);
  }
  function addErr(card, msg) {
    var eb = card.querySelector("#wt-add-eb"); if (!eb) return;
    eb.textContent = msg || "";
  }
  function hidePreview(card) {
    var p = card.querySelector("#wt-preview"); if (p) p.style.display = "none";
  }
  // the result shows where the owner pressed: the brief preview first in the
  // body (under the head's button), a Test now result under the composer
  function placePreview(card, p, top) {
    try {
      if (top) {
        var body = card.querySelector(".body");
        if (body && body.firstChild !== p) body.insertBefore(p, body.firstChild);
        p.classList.add("wt-pv-top");
      } else {
        var add = card.querySelector(".wt-add");
        if (add && p.parentNode !== add) add.appendChild(p);
        p.classList.remove("wt-pv-top");
      }
    } catch (e) {}
  }
  function revealPreview(p) {
    try { if (p.scrollIntoView) p.scrollIntoView({ block: "nearest" }); } catch (e) {}
  }
  function showTest(card, r) {
    var p = card.querySelector("#wt-preview"); if (!p) return;
    placePreview(card, p, false);
    p.style.display = "";
    if (r.would_fire) {
      p.innerHTML = '<span class="wt-yes"><b>Would fire now.</b></span>\n' + E(r.text || "");
    } else {
      var c = r.context || {}, why = (c.error && reason(c)) || c.reason || c.note || "conditions not met";
      p.innerHTML = '<span class="wt-no"><b>Would not fire right now</b> — ' + E(why) + ".</span>" +
        (r.live === false ? "\n(This trigger type is not live yet — it will stay quiet until enabled.)" : "");
    }
    revealPreview(p);
  }
  function showBriefPreview(card, j) {
    var p = card.querySelector("#wt-preview"); if (!p) return;
    placePreview(card, p, true);
    p.style.display = "";
    if (!j || j.ok === false) {
      p.textContent = "Could not build the preview: " + reason(j);
      revealPreview(p);
      return;
    }
    var secs = (j && j.sections) || {};
    var order = [["foryou", "For you"], ["day", "Your day"], ["world", "World front page"],
      ["ai", "AI & Labs"], ["underground", "Underground signal"], ["lookahead", "Look-ahead"]];
    var out = order.map(function (kv) {
      var s = secs[kv[0]] || {};
      var lines = (s.lines && s.lines.length) ? s.lines.slice(0, 4).join("\n") : (s.note || "nothing yet");
      return "<b>" + E(kv[1]) + "</b>\n" + E(lines);
    }).join("\n\n");
    p.innerHTML = out + "\n\n<span class='wt-no'>(preview only — the morning push and the Briefing widget " +
      "get the full brief)</span>";
    revealPreview(p);
  }

  // expose for the headless render harness / manual invocation
  window.watchtowerPanel = watchtowerPanel;
})();
